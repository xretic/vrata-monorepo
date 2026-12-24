// SPDX-License-Identifier: Apache-2.0
// The connection handling of createDatabase against a local server that speaks just enough of the
// PostgreSQL protocol to accept a connection and then drop it.
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { Secret } from '@vrata/config';
import { randomToken } from '@vrata/crypto';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDatabase, type DatabaseHandle } from '../src/client.js';

const message = (type: string, body: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeInt32BE(body.length + 4);
  return Buffer.concat([Buffer.from(type), length, body]);
};
const READY = message('Z', Buffer.from('T'));

let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

async function fakePostgres(): Promise<{ port: number; sockets: Socket[] }> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    let started = false;
    socket.on('error', () => undefined);
    socket.on('data', () => {
      // Startup: AuthenticationOk. Every query: an empty, successful command.
      socket.write(
        started
          ? Buffer.concat([message('C', Buffer.from('BEGIN\0')), READY])
          : Buffer.concat([message('R', Buffer.alloc(4)), READY]),
      );
      started = true;
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  stop = () =>
    new Promise((done) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => {
        done();
      });
    });
  return { port: (server.address() as AddressInfo).port, sockets };
}

function connect(port: number, onConnectionError: (error: Error) => void): DatabaseHandle {
  return createDatabase(
    {
      host: '127.0.0.1',
      port,
      name: 'vrata',
      user: 'vrata_idp',
      password: new Secret(randomToken()),
    },
    { onConnectionError },
  );
}

describe('createDatabase', () => {
  it('survives losing the connection between two queries of a transaction', async () => {
    const { port, sockets } = await fakePostgres();
    const lost = vi.fn();
    const database = connect(port, lost);
    // An error event nobody listens to would fail this test run as an uncaught exception.
    await expect(
      database.db.transaction(async (tx) => {
        sockets[0]?.destroy();
        await vi.waitFor(() => {
          expect(lost).toHaveBeenCalledOnce();
        });
        await tx.execute(sql`select 1`);
      }),
    ).rejects.toThrow();
    await database.close();
  });

  it('reports a lost idle connection once and keeps working', async () => {
    const { port, sockets } = await fakePostgres();
    const lost = vi.fn();
    const database = connect(port, lost);
    await database.ping();
    sockets[0]?.destroy();
    await vi.waitFor(() => {
      expect(lost).toHaveBeenCalled();
    });
    expect(lost.mock.calls[0]?.[0]).not.toHaveProperty('client');
    await database.ping();
    expect(lost).toHaveBeenCalledOnce();
    expect(sockets).toHaveLength(2);
    await database.close();
  });

  it('ping rejects when nothing listens', async () => {
    const database = connect(1, () => undefined);
    await expect(database.ping()).rejects.toThrow();
    await database.close();
  });
});
