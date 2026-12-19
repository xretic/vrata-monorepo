// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { next } from '@vrata/eslint-config/next';
import { react } from '@vrata/eslint-config/react';

export default [{ ignores: ['.next/**', 'next-env.d.ts'] }, ...base, ...react, ...next];
