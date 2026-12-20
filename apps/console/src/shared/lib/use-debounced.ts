// SPDX-License-Identifier: Apache-2.0
'use client';

import { useEffect, useState } from 'react';

/** The value after it has not changed for `delay` ms, so typing does not send a request per key. */
export function useDebounced<T>(value: T, delay = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, delay);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delay]);
  return settled;
}
