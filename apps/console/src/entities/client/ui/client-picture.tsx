// SPDX-License-Identifier: Apache-2.0
import { IconTile, PublicAppIcon, ServerAppIcon, ServiceIcon, type IconTileProps } from '@vrata/ui';
import type { ClientKind } from '../model/kind';

/** One icon and colour per kind, the same in the list, on the page and in the form. */
export const CLIENT_PICTURES: Readonly<Record<ClientKind, Pick<IconTileProps, 'icon' | 'tone'>>> = {
  server: { icon: ServerAppIcon, tone: 'green' },
  public: { icon: PublicAppIcon, tone: 'blue' },
  service: { icon: ServiceIcon, tone: 'violet' },
};

export interface ClientPictureProps extends Pick<IconTileProps, 'size'> {
  readonly kind: ClientKind;
}

export function ClientPicture({ kind, size }: ClientPictureProps) {
  return <IconTile {...CLIENT_PICTURES[kind]} size={size} />;
}
