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

describe('bootstrapAdminApi defaults', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it(
    'reads the environment, logs to stdout and installs SIGTERM and SIGINT handlers',
    async () => {
      const { bootstrapAdminApi } = await import('./bootstrap.js');
      const { adminApiConfig } = await import('@vrata/config');
      loadConfigOrExit.mockReturnValueOnce(testConfig());
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const before = { term: process.listeners('SIGTERM'), int: process.listeners('SIGINT') };

      const server = await bootstrapAdminApi({ extensions: [] });
      const added = {
        term: process.listeners('SIGTERM').filter((listener) => !before.term.includes(listener)),
        int: process.listeners('SIGINT').filter((listener) => !before.int.includes(listener)),
      };
      for (const listener of added.term) process.removeListener('SIGTERM', listener);
      for (const listener of added.int) process.removeListener('SIGINT', listener);
      await server.close();

      expect(loadConfigOrExit).toHaveBeenCalledWith(adminApiConfig);
      expect(added.term).toHaveLength(1);
      expect(added.int).toHaveLength(1);
    },
    IMPORT_TIMEOUT_MS,
  );
});
