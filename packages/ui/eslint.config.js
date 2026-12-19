// SPDX-License-Identifier: Apache-2.0
import { base } from '@vrata/eslint-config/base';
import { react } from '@vrata/eslint-config/react';

export default [{ ignores: ['dist/**', 'coverage/**'] }, ...base, ...react];
