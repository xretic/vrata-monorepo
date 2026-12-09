// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { getLogContext, runWithLogContext } from './context.js';
import { requestLogFields } from './request.js';

describe('log context', () => {
  it('is empty outside a request', () => {
    expect(getLogContext()).toEqual({});
  });

  it('carries fields through async work and merges nested contexts', async () => {
    await runWithLogContext({ request_id: 'r-1', realm: 'default' }, async () => {
      await Promise.resolve();
      expect(getLogContext()).toEqual({ request_id: 'r-1', realm: 'default' });
      runWithLogContext({ client_id: 'demo-rp' }, () => {
        expect(getLogContext()).toEqual({
          request_id: 'r-1',
          realm: 'default',
          client_id: 'demo-rp',
        });
      });
      expect(getLogContext()).toEqual({ request_id: 'r-1', realm: 'default' });
    });
    expect(getLogContext()).toEqual({});
  });

  it('keeps concurrent requests apart', async () => {
    const seen: string[] = [];
    await Promise.all(
      ['a', 'b'].map((id) =>
        runWithLogContext({ request_id: id }, async () => {
          await new Promise((resolve) => setImmediate(resolve));
          seen.push(getLogContext().request_id ?? '');
        }),
      ),
    );
    expect(seen.sort()).toEqual(['a', 'b']);
  });
});

describe('requestLogFields', () => {
  it('logs the route template, method, status and rounded duration', () => {
    expect(
      requestLogFields({
        method: 'post',
        routeTemplate: '/realms/:realm/token',
        statusCode: 200,
        durationMs: 12.6,
      }),
    ).toEqual({ method: 'POST', route: '/realms/:realm/token', status: 200, duration_ms: 13 });
  });

  it('SEC-DATA-03: never logs a raw URL with a query string', () => {
    const fields = requestLogFields({
      method: 'GET',
      routeTemplate: '/cb?code=abc&state=xyz',
      statusCode: 302,
      durationMs: 1,
    });
    expect(fields.route).toBe('(unmatched)');
    expect(
      requestLogFields({ method: 'GET', routeTemplate: undefined, statusCode: 404, durationMs: 1 })
        .route,
    ).toBe('(unmatched)');
  });
});
