// SPDX-License-Identifier: Apache-2.0
// The base preset only: this package is test code, starts local HTTP servers and never ships.
import { base } from '@vrata/eslint-config/base';

export default [{ ignores: ['.tmp/**', 'playwright-report/**', 'test-results/**'] }, ...base];
