// SPDX-License-Identifier: Apache-2.0
// B1.20: the OpenAPI document describes exactly the routes that exist, with their permission and
// status, and the committed file is the current one. After an API change run
// `pnpm --filter @vrata/admin-api openapi` and commit the file: its diff shows what clients get.
import { RequestMethod } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { createLogger } from '@vrata/logger';
import { describe, expect, it } from 'vitest';
import { createAdminApiApp } from './bootstrap.js';
import { fakeServices } from './manage/test-services.js';
import { OPERATIONS, openApiDocument } from './openapi.js';

interface Route {
  readonly method: string;
  readonly path: string;
  readonly permission: unknown;
  readonly status: number;
}

/** Every route under the admin guard, from the metadata Nest itself routes by. */
async function realRoutes(): Promise<Route[]> {
  const { app } = await createAdminApiApp(
    createLogger({ service: 'admin-api-test', level: 'fatal' }),
    { extensions: [] },
    {
      auth: {
        verify: () => Promise.reject(new Error('unused')),
        findRoles: () => Promise.resolve([]),
      },
      services: fakeServices().services,
    },
  );
  const routes: Route[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      if (typeof metatype !== 'function') continue;
      const prototype = metatype.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const meta = (key: string): unknown => Reflect.getMetadata(key, handler);
        const permission = meta('vrata:admin-permission');
        if (permission === undefined) continue;
        const method = RequestMethod[meta('method') as number] ?? '';
        const parts = [Reflect.getMetadata('path', metatype) as string, meta('path') as string];
        const path = parts
          .flatMap((part) => part.split('/'))
          .filter((part) => part !== '')
          .map((part) => (part.startsWith(':') ? `{${part.slice(1)}}` : part))
          .join('/');
        const status = meta('__httpCode__') as number | undefined;
        routes.push({
          method: method.toLowerCase(),
          path: `/v1/${path}`,
          permission,
          status: status ?? (method === 'POST' ? 201 : 200),
        });
      }
    }
  }
  await app.close();
  return routes;
}

const sorted = (routes: readonly Route[]) =>
  routes.map((r) => `${r.method} ${r.path} ${String(r.permission)} ${String(r.status)}`).sort();

/** Every `$ref` in the document, with the object it points to. */
function references(document: unknown): [string, unknown][] {
  const found: [string, unknown][] = [];
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') {
        const target = value
          .slice(2)
          .split('/')
          .reduce<unknown>((at, part) => (at as Record<string, unknown>)[part], document);
        found.push([value, target]);
      } else visit(value);
    }
  };
  visit(document);
  return found;
}

describe('OpenAPI document', () => {
  it('lists every route with its permission and status, and no other', async () => {
    const real = await realRoutes();
    expect(real.length).toBeGreaterThan(10);
    expect(sorted(OPERATIONS)).toEqual(sorted(real));
    expect(new Set(OPERATIONS.map((operation) => operation.id)).size).toBe(OPERATIONS.length);
  });

  it('points only to schemas and responses that exist', () => {
    const found = references(openApiDocument());
    expect(found.length).toBeGreaterThan(OPERATIONS.length);
    expect(found.filter(([, target]) => target === undefined)).toEqual([]);
  });

  it('closes requests and leaves answers open for new fields', () => {
    const { schemas } = openApiDocument()['components'] as { schemas: Record<string, object> };
    expect(schemas['ClientCreate']).toHaveProperty('additionalProperties', false);
    expect(JSON.stringify(schemas['ClientCreated'])).not.toContain('additionalProperties');
  });

  it('is committed as openapi.json', async () => {
    const text = `${JSON.stringify(openApiDocument(), null, 2)}\n`;
    await expect(text).toMatchFileSnapshot('../openapi.json');
  });
});
