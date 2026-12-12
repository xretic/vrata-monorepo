// SPDX-License-Identifier: Apache-2.0
import type * as Config from '@vrata/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testConfig } from './test-support/fixtures.js';

// Hoisted with vi.mock; the fixture is imported lazily because it imports @vrata/config itself.
const { loadConfigOrExit } = vi.hoisted(() => ({
  loadConfigOrExit: vi.fn((): ReturnType<typeof testConfig> => {
    throw new Error('replaced in the test');
  }),
}));

vi.mock('@vrata/config', async (importOriginal) => ({
  ...(await importOriginal<typeof Config>()),
  loadConfigOrExit,
}));

/** The import loads the whole application; on a busy CI runner that alone can take seconds. */
const IMPORT_TIMEOUT_MS = 30_000;

describe('bootstrapIdp without a config', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(
    'loads the validated idp configuration from the environment',
    async () => {
      const { bootstrapIdp } = await import('./bootstrap.js');
      const { idpConfig } = await import('@vrata/config');
      loadConfigOrExit.mockReturnValueOnce(testConfig());
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

      const server = await bootstrapIdp({ extensions: [], handleSignals: false });
      await server.close();

      expect(loadConfigOrExit).toHaveBeenCalledWith(idpConfig);
    },
    IMPORT_TIMEOUT_MS,
  );
});
