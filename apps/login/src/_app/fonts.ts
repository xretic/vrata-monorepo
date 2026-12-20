// SPDX-License-Identifier: Apache-2.0
// next/font downloads the files at build time and serves them from our origin, so the browser
// never contacts a third party (SEC-WEB-01: font-src 'self'). Both fonts: SIL OFL 1.1.
import { Golos_Text, JetBrains_Mono } from 'next/font/google';

const sans = Golos_Text({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  variable: '--vrata-font-sans',
});
const mono = JetBrains_Mono({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  variable: '--vrata-font-mono',
  preload: false,
});

export const fontVariables = `${sans.variable} ${mono.variable}`;
