// SPDX-License-Identifier: Apache-2.0
'use client';

import {
	AddIcon,
	Arch,
	buttonClasses,
	EmptyState,
	initialsOf,
	OrganizationIcon,
	SeparatorIcon,
} from '@vrata/ui';
import Link from 'next/link';
import { useId } from 'react';
import { useTranslations } from 'use-intl';
import type { ReceivedInvitation } from '../../entities/member';
import { RoleBadge } from '../../entities/role';
import { InvitationCard } from '../../features/answer-invitation';
import type { OpenRealm } from '../../shared/lib/administrator';
import { Page } from '../../shared/ui/page';
import {
	NEW_ORGANIZATION_HREF,
	ORGANIZATIONS_HREF,
	pictureHref,
	sectionHref,
} from '../../shared/lib/links';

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
		<Page width="narrow">
			<div className="flex flex-wrap items-start gap-x-6 gap-y-4">
				<div className="min-w-0 flex-1 basis-72">
					<h1>{t('title')}</h1>
					<p className="mt-1 max-w-[60ch] text-muted-foreground">{t('text')}</p>
				</div>
				{canCreate && realms.length > 0 && create}
			</div>
			{invitations.length > 0 && (
				<section aria-labelledby={invitationsId} className="mt-6">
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
				<div className="mt-6 rounded-xl border border-border bg-background shadow-raised">
					<EmptyState
						level={2}
						icon={OrganizationIcon}
						title={t('emptyTitle')}
						text={canCreate ? t('emptyText') : t(why, { email })}
					>
						{canCreate ? create : undefined}
					</EmptyState>
				</div>
			) : (
				<ul className="mt-6 divide-y divide-border overflow-clip rounded-xl border border-border bg-background shadow-raised">
					{realms.map(({ slug, displayName, avatar, roles }) => (
						<li key={slug}>
							<Link
								href={sectionHref(slug, 'applications')}
								className="flex min-h-18 items-center gap-4 px-4 py-3.5 transition-colors duration-150 -outline-offset-2 hover:bg-surface motion-reduce:transition-none sm:px-5"
							>
								<Arch src={pictureHref(avatar)}>
									{initialsOf(displayName).slice(0, 1)}
								</Arch>
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="font-medium wrap-anywhere">{displayName}</span>
									<span className="font-mono text-sm wrap-anywhere text-muted-foreground">
										{slug}
									</span>
								</span>
								{roles?.[0] !== undefined && <RoleBadge role={roles[0]} />}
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
		</Page>
	);
}
