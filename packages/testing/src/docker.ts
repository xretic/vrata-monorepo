// SPDX-License-Identifier: Apache-2.0
// Throwaway containers through the `docker` command. The `testcontainers` package would do the
// same with some sixty transitive packages, two of them with install scripts (ssh2,
// cpu-features) that strictDepBuilds blocks.

import { execFile, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const START_TIMEOUT_MS = 60_000;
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

let available: boolean | undefined;

/**
 * Whether a Docker engine answers. Container tests use `describe.skipIf(!dockerAvailable())`,
 * so a laptop without Docker can still run the rest; `pnpm test` then prints a warning, and
 * fails instead when it runs in CI (scripts/test.mjs).
 */
export function dockerAvailable(): boolean {
  available ??=
    spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
      stdio: 'ignore',
      timeout: 10_000,
    }).status === 0;
  return available;
}

export async function startContainer(options: ContainerOptions): Promise<Container> {
  const started = await docker([
    'run',
    '--detach',
    '--rm',
    '--label=org.vrata.test=1',
    `--publish=127.0.0.1::${String(options.port)}`,
    ...Object.entries(options.mounts).map(
      ([from, to]) => `--mount=type=bind,src=${from},dst=${to},readonly`,
    ),
    ...Object.entries(options.env ?? {}).map(([name, value]) => `--env=${name}=${value}`),
    options.image,
    ...(options.command ?? []),
  ]);
  if (!started.ok) throw new Error(`docker run ${options.image} failed: ${started.stderr}`);
  const id = started.stdout.trim();

  const exec = (command: readonly string[]) => docker(['exec', id, ...command]);
  const stop = async () => {
    await docker(['rm', '--force', '--volumes', id]);
  };
  try {
    await waitUntilReady(id, options, exec);
    const published = await docker(['port', id, String(options.port)]);
    const port = Number(/^127\.0\.0\.1:(\d+)$/m.exec(published.stdout)?.[1]);
    if (!Number.isInteger(port)) throw new Error(`no published port: ${published.stdout}`);
    return { port, exec, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function waitUntilReady(
  id: string,
  { image, ready }: ContainerOptions,
  exec: Container['exec'],
): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!(await exec(ready)).ok) {
    if (Date.now() > deadline) {
      const { stdout, stderr } = await docker(['logs', '--tail=50', id]);
      throw new Error(`${image} did not become ready:\n${stdout}${stderr}`);
    }
    await delay(POLL_INTERVAL_MS);
  }
}

function docker(args: readonly string[]): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile('docker', args, { encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ ok: error === null, stdout, stderr });
    });
  });
}
