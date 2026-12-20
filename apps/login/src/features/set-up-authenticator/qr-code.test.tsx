// SPDX-License-Identifier: Apache-2.0
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QrCode } from './qr-code';

describe('QrCode', () => {
  it('SEC-WEB-01: is plain SVG: no inline style, no outside resource, no readable secret', () => {
    const svg = renderToStaticMarkup(
      <QrCode value="otpauth://totp/Vrata:a?secret=FAKESECRET" label="QR code" />,
    );
    expect(svg).toContain('aria-label="QR code"');
    expect(svg).not.toMatch(/style=|href|url\(|FAKESECRET/);
  });
});
