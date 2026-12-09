// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  oneOf,
  optional,
  port,
  publicOrigin,
  secret,
  secretText,
  text,
  withDefault,
} from './fields.js';
import {
  defineConfig,
  formatProblems,
  loadConfig,
  type ConfigProblem,
  type Environment,
} from './load.js';
import type { Secret } from './secret.js';

// Obviously fake, generated at runtime (tests rules): used to prove values never leak.
const SENTINEL = `sentinel${String(Date.now())}x`.padEnd(24, 'x');

const spec = defineConfig({
  service: 'test-service',
  fields: {
    VRATA_PUBLIC_AUTH_URL: publicOrigin(),
    VRATA_DATABASE_NAME: text(),
    VRATA_DATABASE_PASSWORD: secret(secretText(16)),
    PORT: withDefault(port(), '3000'),
    LOG_LEVEL: optional(oneOf(['info', 'debug'])),
  },
  check: (values) =>
    values.VRATA_DATABASE_NAME === 'forbidden'
      ? [{ variable: 'VRATA_DATABASE_NAME', message: 'must not be "forbidden"' }]
      : [],
  build: (values, { vrataEnv }) => ({
    vrataEnv,
    publicAuthUrl: values.VRATA_PUBLIC_AUTH_URL,
    database: { name: values.VRATA_DATABASE_NAME, password: values.VRATA_DATABASE_PASSWORD },
    port: values.PORT,
    logLevel: values.LOG_LEVEL,
  }),
});

const files = new Map<string, string>();
function readFile(path: string): string {
  const content = files.get(path);
  if (content === undefined) {
    throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
  }
  return content;
}

files.set('/run/secrets/pg', `${SENTINEL}\n`);
files.set('/run/secrets/empty', '\n');
files.set('/run/secrets/placeholder', 'change-me-change-me\n');

const production: Environment = {
  VRATA_ENV: 'production',
  VRATA_PUBLIC_AUTH_URL: 'https://auth.corp.internal',
  VRATA_DATABASE_NAME: 'vrata',
  VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/pg',
};

function load(env: Environment) {
  return loadConfig(spec, { env, readFile });
}

function problemsOf(env: Environment): readonly ConfigProblem[] {
  const result = load(env);
  if (result.ok) throw new Error('expected configuration problems');
  return result.problems;
}

function variables(env: Environment): string[] {
  return problemsOf(env).map((problem) => problem.variable);
}

describe('loadConfig', () => {
  it('loads a valid production configuration', () => {
    const result = load(production);
    if (!result.ok) throw new Error(formatProblems('test', result.problems));
    expect(result.value.publicAuthUrl).toBe('https://auth.corp.internal');
    expect(result.value.database.password.reveal()).toBe(SENTINEL);
    expect(result.value.port).toBe(3000);
    expect(result.value.logLevel).toBeUndefined();
    expect(result.value.vrataEnv).toBe('production');
  });

  it('SEC-DATA-04: reads X_FILE and trims the trailing newline', () => {
    const result = load(production);
    expect(result.ok && result.value.database.password.reveal()).toBe(SENTINEL);
  });

  it('SEC-DATA-04: refuses an inline secret in production', () => {
    const env = {
      ...production,
      VRATA_DATABASE_PASSWORD_FILE: undefined,
      VRATA_DATABASE_PASSWORD: SENTINEL,
    };
    expect(variables(env)).toEqual(['VRATA_DATABASE_PASSWORD']);
    expect(problemsOf(env)[0]?.message).toMatch(/_FILE form in production/);
  });

  it('SEC-DATA-04: accepts an inline secret in development', () => {
    const result = load({
      ...production,
      VRATA_ENV: 'development',
      VRATA_DATABASE_PASSWORD_FILE: undefined,
      VRATA_DATABASE_PASSWORD: SENTINEL,
    });
    expect(result.ok).toBe(true);
  });

  it('SEC-DATA-04: refuses X and X_FILE together', () => {
    expect(variables({ ...production, VRATA_DATABASE_PASSWORD: SENTINEL })).toEqual([
      'VRATA_DATABASE_PASSWORD',
    ]);
  });

  it('SEC-DATA-04: refuses an unreadable or empty X_FILE', () => {
    const missing = problemsOf({ ...production, VRATA_DATABASE_PASSWORD_FILE: '/nope' });
    expect(missing).toEqual([
      { variable: 'VRATA_DATABASE_PASSWORD_FILE', message: 'file could not be read (ENOENT)' },
    ]);
    expect(
      variables({ ...production, VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/empty' }),
    ).toEqual(['VRATA_DATABASE_PASSWORD_FILE']);
  });

  it('SEC-DATA-04: refuses example placeholders in production, inline or in files', () => {
    expect(variables({ ...production, VRATA_DATABASE_NAME: 'change-me' })).toEqual([
      'VRATA_DATABASE_NAME',
    ]);
    expect(
      variables({ ...production, VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/placeholder' }),
    ).toEqual(['VRATA_DATABASE_PASSWORD_FILE']);
  });

  it('SEC-DATA-04: accepts the same placeholders in development', () => {
    const result = load({
      ...production,
      VRATA_ENV: 'development',
      VRATA_DATABASE_NAME: 'change-me',
      VRATA_DATABASE_PASSWORD_FILE: '/run/secrets/placeholder',
    });
    expect(result.ok).toBe(true);
  });

  it('SEC-DATA-04: refuses reserved names in public URLs in production', () => {
    for (const url of ['https://auth.localhost', 'https://auth.example.com', 'https://idp.test']) {
      expect(variables({ ...production, VRATA_PUBLIC_AUTH_URL: url })).toEqual([
        'VRATA_PUBLIC_AUTH_URL',
      ]);
    }
    const dev = load({
      ...production,
      VRATA_ENV: 'development',
      VRATA_PUBLIC_AUTH_URL: 'https://auth.localhost',
    });
    expect(dev.ok).toBe(true);
  });

  it('SEC-DATA-03: problems and their formatted output never contain the value', () => {
    const envs: Environment[] = [
      { ...production, VRATA_DATABASE_PASSWORD_FILE: undefined, VRATA_DATABASE_PASSWORD: SENTINEL },
      { ...production, VRATA_DATABASE_PASSWORD: SENTINEL },
      { ...production, VRATA_PUBLIC_AUTH_URL: `https://${SENTINEL}.corp.internal/path` },
      { ...production, PORT: SENTINEL },
      { ...production, LOG_LEVEL: SENTINEL },
      {
        ...production,
        VRATA_ENV: 'development',
        VRATA_DATABASE_PASSWORD_FILE: undefined,
        VRATA_DATABASE_PASSWORD: 'short',
      },
    ];
    for (const env of envs) {
      const problems = problemsOf(env);
      expect(JSON.stringify(problems).includes(SENTINEL)).toBe(false);
      expect(formatProblems('test', problems).includes(SENTINEL)).toBe(false);
      expect(JSON.stringify(problems).includes('short"')).toBe(false);
    }
  });

  it('SEC-DATA-03: the loaded config does not print secrets', () => {
    const result = load(production);
    expect(result.ok && JSON.stringify(result.value).includes(SENTINEL)).toBe(false);
  });

  it('reports every problem at once', () => {
    const env = { VRATA_ENV: 'production', PORT: '0' };
    expect(variables(env).sort()).toEqual(
      [
        'PORT',
        'VRATA_DATABASE_NAME',
        'VRATA_DATABASE_PASSWORD (or VRATA_DATABASE_PASSWORD_FILE)',
        'VRATA_PUBLIC_AUTH_URL',
      ].sort(),
    );
  });

  it('missing or unknown VRATA_ENV is a problem and the strictest rules apply', () => {
    const missing = {
      ...production,
      VRATA_ENV: undefined,
      VRATA_DATABASE_PASSWORD_FILE: undefined,
      VRATA_DATABASE_PASSWORD: SENTINEL,
    };
    expect(variables(missing)).toEqual(['VRATA_ENV', 'VRATA_DATABASE_PASSWORD']);
    expect(variables({ ...production, VRATA_ENV: 'prod' })).toEqual(['VRATA_ENV']);
  });

  it('treats an empty string as unset', () => {
    expect(variables({ ...production, VRATA_DATABASE_NAME: '' })).toEqual(['VRATA_DATABASE_NAME']);
    const result = load({ ...production, PORT: '' });
    expect(result.ok && result.value.port).toBe(3000);
  });

  it('runs cross-field checks only when every field is valid', () => {
    expect(variables({ ...production, VRATA_DATABASE_NAME: 'forbidden' })).toEqual([
      'VRATA_DATABASE_NAME',
    ]);
    expect(variables({ ...production, VRATA_DATABASE_NAME: 'forbidden', PORT: '0' })).toEqual([
      'PORT',
    ]);
  });

  it('returns a deeply frozen config', () => {
    const result = load(production);
    if (!result.ok) throw new Error('expected a valid configuration');
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.database)).toBe(true);
    const password: Secret = result.value.database.password;
    expect(Object.isFrozen(password)).toBe(true);
  });

  it('a default that does not parse is a bug and throws', () => {
    const broken = defineConfig({
      service: 'broken',
      fields: { PORT: withDefault(port(), 'not-a-port') },
      build: (values) => values,
    });
    expect(() => loadConfig(broken, { env: { VRATA_ENV: 'test' }, readFile })).toThrow(
      'Invalid default for PORT',
    );
  });
});
