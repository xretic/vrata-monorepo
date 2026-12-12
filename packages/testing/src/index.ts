// SPDX-License-Identifier: Apache-2.0
// Public API of @vrata/testing. For tests only: dependency-cruiser refuses it in shipped code.
export { dockerAvailable } from './docker.js';
export { startPostgres, type DatabaseRole, type SqlResult, type TestPostgres } from './postgres.js';
export { startValkey, type TestValkey } from './valkey.js';
