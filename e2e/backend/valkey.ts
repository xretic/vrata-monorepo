// SPDX-License-Identifier: Apache-2.0
// The few Valkey commands that the console uses, over the real protocol (RESP3), with the same
// limits as the production ACL: one user, and only keys under `vrata:`.
import { createServer, type Server } from 'node:net';

const OK = '+OK\r\n';
const NIL = '_\r\n';
const bulk = (value: string) => `$${String(Buffer.byteLength(value))}\r\n${value}\r\n`;
const WELCOME = `%2\r\n${bulk('server')}${bulk('valkey')}${bulk('proto')}:3\r\n`;

/** Takes one command off the front of the buffer; `undefined` if it has not fully arrived. */
function take(buffer: Buffer): { command: string[]; rest: Buffer } | undefined {
  let at = 0;
  const line = () => {
    const end = buffer.indexOf('\r\n', at);
    if (end < 0) return undefined;
    const text = buffer.toString('utf8', at, end);
    at = end + 2;
    return text;
  };
  const count = line();
  if (count === undefined) return undefined;
  const command: string[] = [];
  for (let index = 0; index < Number(count.slice(1)); index += 1) {
    const length = line();
    if (length === undefined) return undefined;
    const end = at + Number(length.slice(1));
    if (buffer.length < end + 2) return undefined;
    command.push(buffer.toString('utf8', at, end));
    at = end + 2;
  }
  return { command, rest: buffer.subarray(at) };
}

export function createValkey(user: string, password: string): Server {
  const entries = new Map<string, { value: string; expiresAt: number }>();
  const live = (key: string) => {
    const entry = entries.get(key);
    return entry !== undefined && entry.expiresAt > Date.now() ? entry : undefined;
  };
  const run = (name: string, args: string[]): string => {
    const [key = '', value = ''] = args;
    if (name === 'INFO') return bulk('redis_version:7.2.4\r\nloading:0\r\n');
    if (name === 'CLIENT' || name === 'SELECT') return OK;
    if (name === 'PING') return '+PONG\r\n';
    if (!key.startsWith('vrata:')) return '-NOPERM no permissions to access the key\r\n';
    switch (name) {
      case 'GET':
        return live(key) === undefined ? NIL : bulk(live(key)?.value ?? '');
      case 'SET': {
        const [, , px, ttl, when] = args;
        if (px !== 'PX' || (when !== 'NX' && when !== 'XX')) return '-ERR syntax error\r\n';
        if ((live(key) !== undefined) !== (when === 'XX')) return NIL;
        entries.set(key, { value, expiresAt: Date.now() + Number(ttl) });
        return OK;
      }
      case 'PEXPIRE': {
        const entry = live(key);
        if (entry !== undefined) entry.expiresAt = Date.now() + Number(value);
        return `:${entry === undefined ? '0' : '1'}\r\n`;
      }
      case 'DEL':
        return `:${entries.delete(key) ? '1' : '0'}\r\n`;
      default:
        return `-NOPERM no permissions to run '${name}'\r\n`;
    }
  };
  return createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let signedIn = false;
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (let next = take(buffer); next !== undefined; next = take(buffer)) {
        buffer = Buffer.from(next.rest);
        const [name = '', ...args] = next.command;
        // HELLO 3 AUTH <user> <password>
        if (name.toUpperCase() === 'HELLO') {
          signedIn = args[0] === '3' && args[2] === user && args[3] === password;
          socket.write(signedIn ? WELCOME : '-WRONGPASS invalid username-password pair\r\n');
        } else {
          socket.write(
            signedIn ? run(name.toUpperCase(), args) : '-NOAUTH Authentication required.\r\n',
          );
        }
      }
    });
  });
}
