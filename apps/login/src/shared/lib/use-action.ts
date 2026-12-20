// SPDX-License-Identifier: Apache-2.0
'use client';

import { useState } from 'react';
import type { ApiFailure, ApiResult } from '../api/result';

export interface Action {
  readonly busy: boolean;
  readonly failure: ApiFailure | undefined;
  readonly run: <T>(
    call: () => Promise<ApiResult<T>>,
    onSuccess: (value: T) => void,
  ) => Promise<void>;
}

/** Runs one API call at a time and keeps its failure for the form (no double submit, F1.3). */
export function useAction(onFailure?: (failure: ApiFailure) => void): Action {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiFailure>();
  return {
    busy,
    failure,
    run: async (call, onSuccess) => {
      if (busy) return;
      setBusy(true);
      setFailure(undefined);
      const result = await call();
      if (result.ok) {
        onSuccess(result.value);
      } else {
        setFailure(result);
        onFailure?.(result);
      }
      setBusy(false);
    },
  };
}
