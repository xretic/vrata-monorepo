// SPDX-License-Identifier: Apache-2.0
import type { ClientResponse } from '@vrata/contracts/admin';
import { applicationHref } from '../../../shared/lib/links';
import { ListLink } from '../../../shared/ui/list-link';

export interface ClientListProps {
  readonly realm: string;
  readonly clients: readonly ClientResponse[];
}

export function ClientList({ realm, clients }: ClientListProps) {
  return (
    <ul className="flex flex-col gap-0.5">
      {clients.map(({ clientId, name }) => (
        <ListLink key={clientId} href={applicationHref(realm, clientId)}>
          <span>{name}</span>
          <span className="font-mono text-sm font-normal text-muted-foreground">{clientId}</span>
        </ListLink>
      ))}
    </ul>
  );
}
