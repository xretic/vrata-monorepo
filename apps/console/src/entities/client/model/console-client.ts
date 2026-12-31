// SPDX-License-Identifier: Apache-2.0
/** The `system` realm has one application, this console. The installation writes it (SEC-API-02). */
export const isConsoleClient = (realm: string): boolean => realm === 'system';
