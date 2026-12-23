// SPDX-License-Identifier: Apache-2.0
import { metrics } from '@opentelemetry/api';

type MailOutcome = 'sent' | 'skipped' | 'failed';

export interface MailMetrics {
  count(kind: string, outcome: MailOutcome): void;
}

/** `vrata.email.messages` by kind and outcome; never an address, a user or a realm. */
export function otelMailMetrics(): MailMetrics {
  const messages = metrics.getMeter('vrata-worker').createCounter('vrata.email.messages', {
    description: 'E-mails by kind and outcome',
  });
  return {
    count: (kind, outcome) => {
      messages.add(1, { kind, outcome });
    },
  };
}
