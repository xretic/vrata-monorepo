// SPDX-License-Identifier: Apache-2.0
'use client';

import { AddIcon, buttonClasses, OrganizationIcon, SeparatorIcon } from '@vrata/ui';
import Link from 'next/link';
import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { RoleName, type ReceivedInvitation } from '../../entities/member';
import { InvitationCard } from '../../features/answer-invitation';
import type { OpenRealm } from '../../shared/lib/administrator';
import { NEW_ORGANIZATION_HREF, ORGANIZATIONS_HREF, sectionHref } from '../../shared/lib/links';

export interface OrganizationsPageProps {
	readonly realms: readonly OpenRealm[];
	/** Where the list goes on; null at its end. */
	readonly next: string | null;
	readonly invitations: readonly ReceivedInvitation[];
	readonly canCreate: boolean;
	/** Of the person who is signed in, for whoever is going to invite them. */
	readonly email: string | undefined;
	/** Until then they can neither create an organization nor see an invitation. */
	readonly emailVerified: boolean;
}

export function OrganizationsPage({
	realms,
	next,
	invitations,
	canCreate,
	email = '',
	emailVerified,
}: OrganizationsPageProps) {
	const t = useTranslations('organizations');
	const invitationsId = useId();
	const why = emailVerified ? 'emptyInvited' : 'emptyUnconfirmed';
	const create = (
		<Link href={NEW_ORGANIZATION_HREF} className={buttonClasses()}>
			<AddIcon className="size-5" />
			{t('create')}
		</Link>
	);
	return (
		<main className="mx-auto max-w-3xl px-5 py-8 lg:py-12">
			<div className="flex flex-wrap items-start gap-x-6 gap-y-4">
				<div className="min-w-0 flex-1 basis-72">
					<h1>{t('title')}</h1>
					<p className="mt-2 max-w-[60ch] text-muted-foreground">{t('text')}</p>
				</div>
				{canCreate && realms.length > 0 && create}
			</div>
			{invitations.length > 0 && (
				<section aria-labelledby={invitationsId} className="mt-9">
					<h2 id={invitationsId} className="mb-4">
						{t('invitations')}
					</h2>
					<ul className="flex flex-col gap-3">
						{invitations.map((invitation) => (
							<InvitationCard key={invitation.id} invitation={invitation} />
						))}
					</ul>
				</section>
			)}
			{realms.length === 0 ? (
				<section className="mt-9 rounded-xl border border-dashed border-input px-6 py-12 text-center">
					<OrganizationIcon className="mx-auto size-9 text-muted-foreground" />
					<h2 className="mt-4">{t('emptyTitle')}</h2>
					<p className="mx-auto mt-2 mb-6 max-w-[48ch] wrap-anywhere text-muted-foreground">
						{canCreate ? t('emptyText') : t(why, { email })}
					</p>
					{canCreate && create}
				</section>
			) : (
				<ul className="mt-9 divide-y divide-border border-y border-border">
					{realms.map(({ slug, displayName, role }) => (
						<li key={slug}>
							<Link
								href={sectionHref(slug, 'applications')}
								className="-mx-3 flex min-h-16 items-center gap-4 rounded-ui px-3 py-3.5 hover:bg-muted"
							>
								<OrganizationIcon className="size-6 flex-none text-muted-foreground" />
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="font-medium wrap-anywhere">{displayName}</span>
									<span className="font-mono text-sm wrap-anywhere text-muted-foreground">
										{slug}
									</span>
								</span>
								{role !== null && <RoleName role={role} />}
								<SeparatorIcon className="size-4 flex-none text-muted-foreground" />
							</Link>
						</li>
					))}
				</ul>
			)}
			{next !== null && (
				<Link
					href={`${ORGANIZATIONS_HREF}?after=${encodeURIComponent(next)}`}
					className={`${buttonClasses({ variant: 'outline' })} mt-6`}
				>
					{t('nextPage')}
				</Link>
			)}
		</main>
	);
}
