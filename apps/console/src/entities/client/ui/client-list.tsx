// SPDX-License-Identifier: Apache-2.0
import type { ClientResponse } from '@vrata/contracts/admin';
import { applicationHref } from '../../../shared/lib/links';
import { ListLink } from '../../../shared/ui/list-link';
import { clientKind } from '../model/kind';
import { ClientPicture } from './client-picture';

export interface ClientListProps {
  readonly realm: string;
  readonly clients: readonly ClientResponse[];
}

export function ClientList({ realm, clients }: ClientListProps) {
  return (
    <ul className="flex flex-col gap-0.5">
      {clients.map((client) => (
        <ListLink
          key={client.clientId}
          href={applicationHref(realm, client.clientId)}
          picture={<ClientPicture kind={clientKind(client)} />}
        >
          <span>{client.name}</span>
          <span className="font-mono text-sm font-normal text-muted-foreground">
            {client.clientId}
          </span>
        </ListLink>
      ))}
    </ul>
  );
}
