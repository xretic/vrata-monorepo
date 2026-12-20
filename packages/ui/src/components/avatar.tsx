// SPDX-License-Identifier: Apache-2.0
import { cn } from '../lib/cn.js';
import { TONES, type Tone } from './tone.js';

const COLOURS: readonly Tone[] = ['green', 'blue', 'amber', 'violet', 'rose'];

/** One or two letters: "Alice Novak" is AN, "alice@example.test" is A. */
export function initialsOf(name: string): string {
  const words = name.split('@', 1)[0]?.trim().split(/\s+/) ?? [];
  const ends = words.length > 1 ? [words[0], words.at(-1)] : words;
  return ends.map((word) => /^./u.exec(word ?? '')?.[0].toUpperCase() ?? '').join('');
}

export interface AvatarProps {
  readonly name: string;
  /** Decides the colour, so a person keeps it when the name changes. */
  readonly id: string;
  readonly size?: 'default' | 'lg' | undefined;
}

/** A person's initials. No picture is loaded from anywhere. */
export function Avatar({ name, id, size = 'default' }: AvatarProps) {
  const sum = Array.from(id).reduce((total, letter) => total + (letter.codePointAt(0) ?? 0), 0);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex flex-none items-center justify-center rounded-full font-semibold',
        size === 'lg' ? 'size-14 text-xl' : 'size-10 text-sm',
        TONES[COLOURS[sum % COLOURS.length] ?? 'green'],
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
