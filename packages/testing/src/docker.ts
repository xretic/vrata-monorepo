// SPDX-License-Identifier: Apache-2.0
// Throwaway containers through the `docker` command. The `testcontainers` package would do the
// same with some sixty transitive packages, two of them with install scripts (ssh2,
// cpu-features) that strictDepBuilds blocks.

import { execFile, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { randomToken } from '@vrata/crypto';

const START_TIMEOUT_MS = 60_000;
/** `docker run` may have to pull the image first. */
const RUN_TIMEOUT_MS = 150_000;
const COMMAND_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 200;

export interface CommandResult {
  readonly ok: boolean;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Container {
  /** Port on 127.0.0.1 that reaches the container's service port. */
  readonly port: number;
  /** Runs a command inside the container; a non-zero exit is a result, not an exception. */
  exec(command: readonly string[]): Promise<CommandResult>;
  stop(): Promise<void>;
}

export interface ContainerOptions {
  readonly image: string;
  /** The service's port inside the container; published on a random loopback port. */
  readonly port: number;
  /** Host path → container path, mounted read-only. */
  readonly mounts: Readonly<Record<string, string>>;
  readonly env?: Readonly<Record<string, string>>;
  readonly command?: readonly string[];
  /** Run inside the container until it succeeds. */
  readonly ready: readonly string[];
}

/**
 * Whether container tests run. scripts/test.mjs asks Docker once per `pnpm test` and passes the
 * answer on as VRATA_TEST_DOCKER, so an engine that dies later makes the tests fail instead of
 * skipping them. Without that answer (Vitest started directly) Docker is asked here; in CI "no"
 * is an error, so a green CI run always includes the container tests.
 */
export function decideDocker(
  env: { readonly answer: string | undefined; readonly ci: string | undefined },
  probe: () => boolean,
): boolean {
  if (env.answer !== undefined) return env.answer === '1';
  if (probe()) return true;
  if (env.ci !== undefined && env.ci !== '') {
    throw new Error('No Docker engine in CI: the container tests cannot run.');
  }
  return false;
}

let available: boolean | undefined;

/** For `describe.skipIf(!dockerAvailable())`, the only allowed way to skip a container test. */
export function dockerAvailable(): boolean {
  available ??= decideDocker(
    { answer: process.env['VRATA_TEST_DOCKER'], ci: process.env['CI'] },
    () =>
      spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
        stdio: 'ignore',
        timeout: 10_000,
      }).status === 0,
  );
  return available;
}

export async function startContainer(options: ContainerOptions): Promise<Container> {
  // Chosen before the start, so a container that was created but never started can be removed.
  const name = `vrata-test-${randomToken()}`;
  const run = [
    'run',
    '--detach',
    `--name=${name}`,
    '--label=org.vrata.test=1',
    `--publish=127.0.0.1::${String(options.port)}`,
    ...Object.entries(options.mounts).map(
      ([from, to]) => `--mount=type=bind,src=${from},dst=${to},readonly`,
    ),
    ...Object.entries(options.env ?? {}).map(([name, value]) => `--env=${name}=${value}`),
    options.image,
    ...(options.command ?? []),
  ];
  const remove = () => docker(['rm', '--force', '--volumes', name]);
  const exec = (command: readonly string[]) => docker(['exec', name, ...command]);
  try {
    const started = await docker(run, RUN_TIMEOUT_MS);
    if (!started.ok) throw new Error(`docker run ${options.image} failed: ${started.stderr}`);
    await waitUntilReady(name, options, exec);
    const published = await docker(['port', name, String(options.port)]);
    const port = Number(/^127\.0\.0\.1:(\d+)$/m.exec(published.stdout)?.[1]);
    if (!Number.isInteger(port)) throw new Error(`no published port: ${published.stdout}`);
    const stop = async () => {
      const removed = await remove();
      if (!removed.ok) throw new Error(`docker rm ${name} failed: ${removed.stderr}`);
    };
    return { port, exec, stop };
  } catch (error) {
    // Its result does not matter here: the first error says what went wrong.
    await remove();
    throw error;
  }
}

async function waitUntilReady(
  name: string,
  { image, ready }: ContainerOptions,
  exec: Container['exec'],
): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!(await exec(ready)).ok) {
    // A container that already exited (a broken init script) will never become ready.
    const state = await docker(['inspect', '--format={{.State.Running}}', name]);
    if (state.stdout.trim() !== 'true' || Date.now() > deadline) {
      const { stdout, stderr } = await docker(['logs', '--tail=50', name]);
      throw new Error(`${image} did not become ready:\n${stdout}${stderr}`);
    }
    await delay(POLL_INTERVAL_MS);
  }
}

function docker(args: readonly string[], timeout = COMMAND_TIMEOUT_MS): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile('docker', args, { encoding: 'utf8', timeout }, (error, stdout, stderr) => {
      resolve({ ok: error === null, stdout, stderr });
    });
  });
}
