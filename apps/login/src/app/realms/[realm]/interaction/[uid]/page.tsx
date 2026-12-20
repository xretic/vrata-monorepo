// SPDX-License-Identifier: Apache-2.0
import { realmSlug } from '@vrata/contracts/admin';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { LiveInteractionPage } from '../../../../../_pages/interaction';
import { readInteraction } from '../../../../../server/idp';

const path = z.object({ realm: realmSlug, uid: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) });

export default async function Page({ params }: PageProps<'/realms/[realm]/interaction/[uid]'>) {
  const parsed = path.safeParse(await params);
  if (!parsed.success) notFound();
  const { realm, uid } = parsed.data;
  const interaction = await readInteraction(realm, uid);
  if (interaction.state === 'unknown-realm') notFound();
  return (
    <LiveInteractionPage
      key={uid}
      realm={realm}
      uid={uid}
      details={interaction.state === 'open' ? interaction.details : undefined}
    />
  );
}
