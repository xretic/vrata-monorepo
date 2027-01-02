// SPDX-License-Identifier: Apache-2.0
// F0.7: every rule for frontend code in .dependency-cruiser.cjs stops the import it is about.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { cruise } from 'dependency-cruiser';
import config from '../../../.dependency-cruiser.cjs';

/** [file, what it imports, the rule that must stop it; none for an import that is fine] */
const IMPORTS = [
	[
		'apps/login/src/shared/up.ts',
		'apps/login/src/entities/user/index.ts',
		'fsd-shared-imports-down',
	],
	[
		'apps/login/src/entities/user/up.ts',
		'apps/login/src/features/save/index.ts',
		'fsd-entities-imports-down',
	],
	[
		'apps/console/src/features/save/up.ts',
		'apps/console/src/widgets/menu/index.ts',
		'fsd-features-imports-down',
	],
	[
		'apps/console/src/widgets/menu/up.ts',
		'apps/console/src/_pages/home/index.ts',
		'fsd-widgets-imports-down',
	],
	[
		'apps/console/src/_pages/home/up.ts',
		'apps/console/src/_app/providers.ts',
		'fsd-_pages-imports-down',
	],
	['apps/console/src/_app/up.ts', 'apps/console/src/app/page.ts', 'fsd-_app-imports-down'],
	[
		'apps/login/src/features/save/across.ts',
		'apps/login/src/features/load/index.ts',
		'fsd-no-cross-slice',
	],
	[
		'apps/login/src/_pages/home/deep.ts',
		'apps/login/src/features/save/model.ts',
		'fsd-public-api',
	],
	[
		'apps/login/src/features/save/server.ts',
		'apps/login/src/server/idp.ts',
		'server-code-from-routes-only',
	],
	[
		'apps/login/src/_pages/home/db.ts',
		'packages/db/src/index.ts',
		'frontend-no-server-internals',
	],
	['apps/login/src/_pages/home/fine.ts', 'apps/login/src/features/save/index.ts', undefined],
	['apps/login/src/features/save/index.ts', 'apps/login/src/features/save/model.ts', undefined],
	['apps/login/src/app/page.ts', 'apps/login/src/server/idp.ts', undefined],
];

/** The same by the name of a package, which is how everybody imports one: it leads to `dist`. */
const PACKAGE_IMPORTS = [
	['apps/login/src/_pages/home/named.ts', 'db', 'frontend-no-server-internals'],
	['packages/domain/src/named.ts', 'db', 'domain-is-pure'],
	['apps/worker/src/named.ts', 'db', undefined],
];

const home = process.cwd();
let folder;
let violations;

before(async () => {
	folder = mkdtempSync(path.join(tmpdir(), 'vrata-import-rules-'));
	const write = (file, text) => {
		mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
		writeFileSync(path.join(folder, file), text);
	};
	for (const [, to] of IMPORTS) write(to, 'export const value = 1;\n');
	for (const [from, to] of IMPORTS) {
		const target = path.posix.relative(path.posix.dirname(from), to);
		write(from, `export { value } from './${target}';\n`);
	}
	for (const [from, name] of PACKAGE_IMPORTS) {
		write(`packages/${name}/dist/index.js`, 'export const value = 1;\n');
		write(
			`packages/${name}/package.json`,
			JSON.stringify({
				name: `@vrata/${name}`,
				type: 'module',
				exports: { '.': './dist/index.js' },
			}),
		);
		write(from, `export { value } from '@vrata/${name}';\n`);
	}
	mkdirSync(path.join(folder, 'node_modules/@vrata'), { recursive: true });
	for (const name of new Set(PACKAGE_IMPORTS.map(([, one]) => one)))
		symlinkSync(
			path.join(folder, 'packages', name),
			path.join(folder, 'node_modules/@vrata', name),
			'junction',
		);
	process.chdir(folder);
	const { options, forbidden } = config;
	const { output } = await cruise(['apps', 'packages'], {
		...options,
		ruleSet: { forbidden },
		validate: true,
	});
	violations = output.summary.violations;
});
after(() => {
	process.chdir(home);
	rmSync(folder, { recursive: true, force: true });
});

const ALL = [
	...IMPORTS,
	...PACKAGE_IMPORTS.map(([from, name, rule]) => [from, `packages/${name}/dist/index.js`, rule]),
];
for (const [from, to, rule] of ALL) {
	test(`${rule ?? 'no rule'}: ${from}`, () => {
		const names = violations
			.filter((found) => found.from === from && found.to === to)
			.map((found) => found.rule.name);
		if (rule === undefined) assert.deepEqual(names, []);
		else assert.ok(names.includes(rule), `got ${JSON.stringify(names)}`);
	});
}
