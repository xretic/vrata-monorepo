// SPDX-License-Identifier: Apache-2.0

/** Soft background with readable text of the same hue. Text or an icon always says it too. */
export type Tone = 'neutral' | 'green' | 'blue' | 'amber' | 'violet' | 'rose';

export const TONES: Readonly<Record<Tone, string>> = {
  neutral: 'bg-muted text-muted-foreground',
  green: 'bg-green-soft text-green-strong',
  blue: 'bg-blue-soft text-blue-strong',
  amber: 'bg-amber-soft text-amber-strong',
  violet: 'bg-violet-soft text-violet-strong',
  rose: 'bg-rose-soft text-rose-strong',
};
