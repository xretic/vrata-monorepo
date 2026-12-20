// SPDX-License-Identifier: Apache-2.0

/** The name with its sign: a gate standing ajar. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 text-lg font-semibold">
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 flex-none">
        <path className="fill-green-soft" d="M3 2h18v20H3z" />
        <path className="fill-primary" d="M3 2l11 3v14L3 22z" />
        <path className="fill-brass" d="M10.5 10.5h1.8v3.5h-1.8z" />
      </svg>
      Vrata
    </span>
  );
}
