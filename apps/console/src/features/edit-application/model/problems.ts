// SPDX-License-Identifier: Apache-2.0
import { clientKind, redirectUriProblem, type RedirectUriProblem } from '../../../entities/client';
import type { DraftState } from './draft-store';

export interface DraftProblems {
  readonly nameMissing: boolean;
  /** The application signs people in but has nowhere to send them. */
  readonly noUris: boolean;
  readonly uris: ReadonlyMap<number, RedirectUriProblem | 'duplicate'>;
}

export function draftProblems({
  saved,
  name,
  uris,
}: Pick<DraftState, 'saved' | 'name' | 'uris'>): DraftProblems {
  const problems = new Map<number, RedirectUriProblem | 'duplicate'>();
  const seen = new Set<string>();
  for (const { key, value } of uris) {
    const problem = seen.has(value) ? 'duplicate' : redirectUriProblem(value);
    if (problem !== undefined) problems.set(key, problem);
    seen.add(value);
  }
  return {
    nameMissing: name.trim() === '',
    noUris: clientKind(saved) !== 'service' && uris.length === 0,
    uris: problems,
  };
}

export function canSave({ nameMissing, noUris, uris }: DraftProblems): boolean {
  return !nameMissing && !noUris && uris.size === 0;
}
