// SPDX-License-Identifier: Apache-2.0
import type { InteractionErrorCode, WeakPassword } from '@vrata/contracts/interaction';

/** `unavailable`: no answer, or one that does not match the contract. */
export type ApiErrorCode = InteractionErrorCode | 'unavailable';

export interface ApiFailure {
  readonly ok: false;
  readonly error: ApiErrorCode;
  /** Only with `weak_password`. */
  readonly reason?: WeakPassword['reason'];
}

export type ApiResult<T> = { readonly ok: true; readonly value: T } | ApiFailure;
