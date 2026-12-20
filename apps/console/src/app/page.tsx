// SPDX-License-Identifier: Apache-2.0
import { redirect } from 'next/navigation';
import { sectionHref } from '../shared/lib/links';

export default function Page() {
  redirect(sectionHref('default', 'applications'));
}
