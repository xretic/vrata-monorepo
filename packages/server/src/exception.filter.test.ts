// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { errorBody } from './exception.filter.js';

describe('errorBody', () => {
  it.each([
    [400, 'invalid_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [413, 'request_too_large'],
    [429, 'rate_limited'],
    [503, 'service_unavailable'],
  ])('maps %i to %s', (status, error) => {
    expect(errorBody(status)).toEqual({ error });
  });

  it('collapses unknown client errors to invalid_request', () => {
    expect(errorBody(418)).toEqual({ error: 'invalid_request' });
  });

  it('collapses unknown server errors to server_error', () => {
    expect(errorBody(502)).toEqual({ error: 'server_error' });
  });
});
