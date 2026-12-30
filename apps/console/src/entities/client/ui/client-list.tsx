// SPDX-License-Identifier: Apache-2.0
import type { ClientResponse } from '@vrata/contracts/admin';
import { applicationHref } from '../../../shared/lib/links';
import { ListLink } from '../../../shared/ui/list-link';
import { clientKind } from '../model/kind';
import { CLIENT_PICTURES } from './client-picture';

export interface ClientListProps {
	readonly realm: string;
	readonly clients: readonly ClientResponse[];
}

export function ClientList({ realm, clients }: ClientListProps) {
	return (
		<ul className="flex flex-col gap-0.5">
			{clients.map((client) => {
				const Picture = CLIENT_PICTURES[clientKind(client)];
				return (
					<ListLink
						key={client.clientId}
						href={applicationHref(realm, client.clientId)}
						picture={<Picture className="size-5 flex-none text-muted-foreground" />}
					>
						<span>{client.name}</span>
						<span className="font-mono text-sm font-normal text-muted-foreground">
							{client.clientId}
						</span>
					</ListLink>
				);
			})}
		</ul>
	);
}
