// SPDX-License-Identifier: Apache-2.0
// Loads a service configuration from the environment and fails fast with a list of problems.
// Problems name variables and say what was expected; they never contain a value (SEC-DATA-03).

import { readFileSync } from 'node:fs';
import { containsPlaceholder, containsReservedName } from './example-values.js';
import { VRATA_ENVS, type Field, type FieldContext, type VrataEnv } from './fields.js';
import { Secret } from './secret.js';

export interface ConfigProblem {
  readonly variable: string;
  readonly message: string;
}

export type LoadResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problems: readonly ConfigProblem[] };

export type Environment = Readonly<Record<string, string | undefined>>;

export interface LoadOptions {
  readonly env: Environment;
  /** Reads a `*_FILE` secret. Injected so tests never touch real secret files. */
  readonly readFile: (path: string) => string;
}

/** `T` appears only in return position of `Field<T>`, so every field fits `Field<unknown>`. */
export type Fields = Readonly<Record<string, Field<unknown>>>;

export type FieldValues<F extends Fields> = {
  readonly [K in keyof F]: F[K] extends Field<infer T> ? T : never;
};

export interface ConfigSpec<F extends Fields, T> {
  /** Service name, used in problem output. */
  readonly service: string;
  readonly fields: F;
  /** Cross-field rules, run only when every field is valid. */
  readonly check?: (values: FieldValues<F>, context: FieldContext) => readonly ConfigProblem[];
  /** Shapes the validated values into the service's config object. */
  readonly build: (values: FieldValues<F>, context: FieldContext) => T;
}

/** Identity helper that gives a spec its full type. */
export function defineConfig<F extends Fields, T>(spec: ConfigSpec<F, T>): ConfigSpec<F, T> {
  return spec;
}

const MESSAGES = {
  required: 'is required',
  bothForms: 'set either the variable or its _FILE form, not both',
  inlineSecretInProduction:
    'secrets must come from the _FILE form in production (SEC-DATA-04: no secrets in environment variables)',
  unreadable: 'file could not be read',
  emptyFile: 'file is empty',
  placeholder:
    'contains a placeholder from the example configuration; set a real value (SEC-DATA-04)',
  reservedName:
    'names a reserved or local host (example.*, *.test, *.localhost, 127.x); set the real public name (SEC-DATA-04)',
} as const;

/** Treats an empty string as unset: compose renders `${X:-}` as an empty value. */
function read(env: Environment, name: string): string | undefined {
  const value = env[name];
  return value === '' ? undefined : value;
}

function errorCode(error: unknown): string | undefined {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return undefined;
}

function parseVrataEnv(env: Environment, problems: ConfigProblem[]): VrataEnv {
  const raw = read(env, 'VRATA_ENV');
  const value = VRATA_ENVS.find((candidate) => candidate === raw);
  if (value !== undefined) return value;
  problems.push({
    variable: 'VRATA_ENV',
    message: raw === undefined ? MESSAGES.required : `must be one of: ${VRATA_ENVS.join(', ')}`,
  });
  // Fail closed: check everything else with the strictest rules.
  return 'production';
}

type RawValue =
  | {
      readonly kind: 'value';
      readonly raw: string;
      /** The variable the value came from (`X` or `X_FILE`), for problem messages. */
      readonly variable: string;
    }
  | { readonly kind: 'unset' }
  /** A problem was already recorded. */
  | { readonly kind: 'invalid' };

const UNSET: RawValue = { kind: 'unset' };
const INVALID: RawValue = { kind: 'invalid' };

/** Finds the raw value of one field, or records why it cannot be used. */
function rawValue(
  name: string,
  spec: Field<unknown>,
  context: FieldContext,
  options: LoadOptions,
  problems: ConfigProblem[],
): RawValue {
  const inline = read(options.env, name);
  if (spec.source === 'inline') {
    return inline === undefined ? UNSET : { kind: 'value', raw: inline, variable: name };
  }

  const fileVariable = `${name}_FILE`;
  const path = read(options.env, fileVariable);
  if (inline !== undefined && path !== undefined) {
    problems.push({ variable: name, message: MESSAGES.bothForms });
    return INVALID;
  }
  if (inline !== undefined) {
    if (context.vrataEnv === 'production') {
      problems.push({ variable: name, message: MESSAGES.inlineSecretInProduction });
      return INVALID;
    }
    return { kind: 'value', raw: inline, variable: name };
  }
  if (path === undefined) return UNSET;

  let content: string;
  try {
    content = options.readFile(path).trim();
  } catch (error) {
    const code = errorCode(error);
    problems.push({
      variable: fileVariable,
      message: code === undefined ? MESSAGES.unreadable : `${MESSAGES.unreadable} (${code})`,
    });
    return INVALID;
  }
  if (content === '') {
    problems.push({ variable: fileVariable, message: MESSAGES.emptyFile });
    return INVALID;
  }
  return { kind: 'value', raw: content, variable: fileVariable };
}

function displayName(name: string, spec: Field<unknown>): string {
  return spec.source === 'secret' ? `${name} (or ${name}_FILE)` : name;
}

/** Freezes the config object and everything in it, so no code can change configuration. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    if (!(value instanceof Secret)) {
      for (const child of Object.values(value)) deepFreeze(child);
    }
  }
  return value;
}

/**
 * Validates `options.env` against `spec`. Never throws for invalid configuration: returns every
 * problem at once so an operator can fix them in one go.
 */
export function loadConfig<F extends Fields, T>(
  spec: ConfigSpec<F, T>,
  options: LoadOptions,
): LoadResult<Readonly<T>> {
  const problems: ConfigProblem[] = [];
  const vrataEnv = parseVrataEnv(options.env, problems);
  const context: FieldContext = { vrataEnv };
  const values: Record<string, unknown> = {};

  for (const [name, fieldSpec] of Object.entries(spec.fields)) {
    const found = rawValue(name, fieldSpec, context, options, problems);
    if (found.kind === 'invalid') continue;
    if (found.kind === 'unset') {
      if (fieldSpec.defaultValue !== undefined) {
        const parsedDefault = fieldSpec.parse(fieldSpec.defaultValue, context);
        // A default that does not parse is a bug in the spec, not an operator mistake.
        if (parsedDefault === undefined) throw new Error(`Invalid default for ${name}`);
        values[name] = parsedDefault;
      } else if (fieldSpec.required) {
        problems.push({ variable: displayName(name, fieldSpec), message: MESSAGES.required });
      } else {
        values[name] = undefined;
      }
      continue;
    }

    if (vrataEnv === 'production') {
      if (containsPlaceholder(found.raw)) {
        problems.push({ variable: found.variable, message: MESSAGES.placeholder });
        continue;
      }
      if (fieldSpec.publicName && containsReservedName(found.raw)) {
        problems.push({ variable: found.variable, message: MESSAGES.reservedName });
        continue;
      }
    }

    const parsed: unknown = fieldSpec.parse(found.raw, context);
    if (parsed === undefined) {
      problems.push({ variable: found.variable, message: `must be ${fieldSpec.expected}` });
      continue;
    }
    values[name] = parsed;
  }

  if (problems.length > 0) return { ok: false, problems };

  const typed = values as FieldValues<F>;
  const crossField = spec.check?.(typed, context) ?? [];
  if (crossField.length > 0) return { ok: false, problems: crossField };
  return { ok: true, value: deepFreeze(spec.build(typed, context)) };
}

/** Human-readable problem list. Contains variable names and expectations, never values. */
export function formatProblems(service: string, problems: readonly ConfigProblem[]): string {
  const lines = problems.map((problem) => `  - ${problem.variable}: ${problem.message}`);
  return `Invalid configuration for ${service} (${String(problems.length)} problem(s)):\n${lines.join('\n')}\n`;
}

function fromProcess<F extends Fields, T>(
  spec: ConfigSpec<F, T>,
  options: Partial<LoadOptions>,
): LoadResult<Readonly<T>> {
  return loadConfig(spec, {
    env: options.env ?? process.env,
    readFile: options.readFile ?? ((path) => readFileSync(path, 'utf8')),
  });
}

/**
 * For a service's `main.ts`: loads from `process.env`, or prints the problems and exits with
 * status 1. Secret files are read with `readFileSync`.
 */
export function loadConfigOrExit<F extends Fields, T>(
  spec: ConfigSpec<F, T>,
  options: Partial<LoadOptions> = {},
): Readonly<T> {
  const result = fromProcess(spec, options);
  if (result.ok) return result.value;
  process.stderr.write(formatProblems(spec.service, result.problems));
  process.exit(1);
}

/** The same for code that runs while handling a request, where exiting would be wrong. */
export function loadConfigOrThrow<F extends Fields, T>(
  spec: ConfigSpec<F, T>,
  options: Partial<LoadOptions> = {},
): Readonly<T> {
  const result = fromProcess(spec, options);
  if (result.ok) return result.value;
  throw new Error(formatProblems(spec.service, result.problems));
}
