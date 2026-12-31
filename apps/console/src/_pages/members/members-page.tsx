// SPDX-License-Identifier: Apache-2.0
'use client';

import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { Invitation, Member } from '../../entities/member';
import {
	InviteForm,
	LeaveOrganization,
	MemberList,
	OpenInvitations,
} from '../../features/manage-members';
import type { OpenRealm } from '../../shared/lib/administrator';
import { Trail } from '../../shared/ui/trail';

export interface MembersPageProps {
	readonly realm: OpenRealm;
	readonly ownId: string;
	readonly members: readonly Member[];
	/** Only owners see them. */
	readonly invitations: readonly Invitation[];
}

export function MembersPage({ realm, ownId, members, invitations }: MembersPageProps) {
	const t = useTranslations('members');
	const { slug, canManageMembers: canManage } = realm;
	return (
		<main className="mx-auto max-w-[1180px] px-5 py-8 lg:px-12 lg:py-10">
			<Trail realm={slug} section="members" />
			<h1>{t('title')}</h1>
			<p className="mt-2 max-w-[65ch] text-muted-foreground">{t('text')}</p>
			<div className="mt-9 grid items-start gap-12 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-16">
				<div className="flex min-w-0 flex-col gap-12">
					<Part title={t('people')}>
						<MemberList
							realm={slug}
							members={members}
							ownId={ownId}
							canManage={canManage}
						/>
					</Part>
					{invitations.length > 0 && (
						<Part title={t('open')}>
							<OpenInvitations realm={slug} invitations={invitations} />
						</Part>
					)}
					{realm.role !== null && (
						<div>
							<LeaveOrganization realm={slug} name={realm.displayName} />
						</div>
					)}
				</div>
				{canManage && (
					<div className="min-w-0 rounded-xl border border-border bg-surface p-6">
						<Part title={t('inviteTitle')}>
							<InviteForm realm={slug} />
						</Part>
					</div>
				)}
			</div>
		</main>
	);
}

function Part({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	const id = useId();
	return (
		<section aria-labelledby={id}>
			<h2 id={id} className="mb-4">
				{title}
			</h2>
			{children}
		</section>
	);
}
