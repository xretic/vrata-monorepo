// SPDX-License-Identifier: Apache-2.0
// The idp's interaction API (docs/architecture/routing-and-origins.md), as the steps use it.
// An interface, so that the development preview and tests can stand in for the idp.
import {
  interactionRedirect,
  registerAccepted,
  totpEnrollment,
  type InteractionRedirect,
  type PasswordLoginRequest,
  type RegisterAccepted,
  type RegisterRequest,
  type TotpEnrollment,
} from '@vrata/contracts/interaction';
import { postJson } from './post-json';
import type { ApiResult } from './result';

export interface InteractionApi {
  signIn(input: PasswordLoginRequest): Promise<ApiResult<InteractionRedirect>>;
  register(input: RegisterRequest): Promise<ApiResult<RegisterAccepted>>;
  confirmCode(code: string): Promise<ApiResult<InteractionRedirect>>;
  startAuthenticator(): Promise<ApiResult<TotpEnrollment>>;
  consent(): Promise<ApiResult<InteractionRedirect>>;
  abort(): Promise<ApiResult<InteractionRedirect>>;
}

export function httpInteractionApi(realm: string, uid: string): InteractionApi {
  const base =
    `/realms/${encodeURIComponent(realm)}/interaction/${encodeURIComponent(uid)}/api` as const;
  return {
    signIn: (input) => postJson(`${base}/password`, input, interactionRedirect),
    register: (input) => postJson(`${base}/register`, input, registerAccepted),
    confirmCode: (code) => postJson(`${base}/totp`, { code }, interactionRedirect),
    startAuthenticator: () => postJson(`${base}/totp/enroll`, {}, totpEnrollment),
    consent: () => postJson(`${base}/consent`, {}, interactionRedirect),
    abort: () => postJson(`${base}/abort`, {}, interactionRedirect),
  };
}
