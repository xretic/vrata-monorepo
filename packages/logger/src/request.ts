// SPDX-License-Identifier: Apache-2.0
// Fields for one request log line. Only the route template is logged, never the raw URL: query
// strings carry authorization codes, tokens and e-mail addresses (SEC-DATA-03).

export interface RequestLogInput {
  readonly method: string;
  /** Route template from the router, for example `/realms/:realm/token`. */
  readonly routeTemplate: string | undefined;
  readonly statusCode: number;
  readonly durationMs: number;
}

export interface RequestLogFields {
  readonly method: string;
  readonly route: string;
  readonly status: number;
  readonly duration_ms: number;
}

/** Unmatched requests are logged as `(unmatched)`, so attacker-chosen paths never reach logs. */
export function requestLogFields(input: RequestLogInput): RequestLogFields {
  const template = input.routeTemplate;
  return {
    method: input.method.toUpperCase(),
    route: template === undefined || template.includes('?') ? '(unmatched)' : template,
    status: input.statusCode,
    duration_ms: Math.round(input.durationMs),
  };
}
