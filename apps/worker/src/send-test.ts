// SPDX-License-Identifier: Apache-2.0
// Sends one test e-mail with the worker's own settings, so an operator can check the API key and
// the sender domain before a user needs them:
//
//   pnpm mail:test you@acme.com                                            development
//   docker compose -f compose.prod.yaml run --rm worker dist/send-test.js you@acme.com

import { loadConfigOrExit, workerConfig } from '@vrata/config';
import { randomToken } from '@vrata/crypto';
import { sendTest } from './email/send-test.js';
import { createMailTransport } from './email/transport.js';

const config = loadConfigOrExit(workerConfig);
const transport = createMailTransport(config.mail, config.vrataEnv);
process.exitCode = await sendTest(process.argv.slice(2), {
  transport,
  provider: config.mail.provider.kind,
  eventId: `test-${randomToken()}`,
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
});
await transport.close();
