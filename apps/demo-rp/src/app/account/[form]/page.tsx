// SPDX-License-Identifier: Apache-2.0
import { notFound } from 'next/navigation';
import { AccountForm } from './account-form';
import { FORMS, isFormName } from './forms';

/** Our own pages: nothing here comes from Vrata, and the browser never goes there. */
export default async function Page({ params }: PageProps<'/account/[form]'>) {
	const { form } = await params;
	if (!isFormName(form)) notFound();
	return (
		<div className="mx-auto max-w-md rounded-xl border border-border bg-background p-6 shadow-raised sm:p-8">
			<h1 className="mb-6">{FORMS[form].title}</h1>
			<AccountForm key={form} name={form} />
		</div>
	);
}
