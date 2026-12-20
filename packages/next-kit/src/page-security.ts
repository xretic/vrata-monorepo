// SPDX-License-Identifier: Apache-2.0
// SEC-WEB-01, SEC-WEB-02: what every page of the Next.js apps is sent with. Caddy sets some of
// these headers too; the apps set them as well so that they do not depend on the proxy in front.

export interface PageSecurityOptions {
  /** `next dev`: React needs `eval`, the error overlay inline styles, hot reload a web socket. */
  readonly development: boolean;
  /** Unpredictable and new for every request; made in `proxy.ts`. */
  readonly nonce: string;
}

export interface PageSecurity {
  /** Headers for the app itself. Next.js reads the nonce for its own scripts from the CSP. */
  readonly request: Headers;
  readonly response: Readonly<Record<string, string>>;
}

/** Where server components find the nonce and the address of the page. */
const NONCE_HEADER = 'x-nonce';
const PATH_HEADER = 'x-vrata-path';

export function contentSecurityPolicy({ nonce, development }: PageSecurityOptions): string {
  // A value outside the CSP grammar could add directives of its own.
  if (!/^[A-Za-z0-9+/_-]{22,}={0,2}$/.test(nonce)) throw new TypeError('nonce is not base64');
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${development ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data:",
    `connect-src 'self'${development ? ' ws:' : ''}`,
    "font-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join('; ');
}

const HEADERS = {
  // SEC-WEB-03. Pages have it from Next.js anyway; redirects and route handlers do not.
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
} as const;

const HSTS = 'max-age=63072000; includeSubDomains; preload';

/**
 * For `proxy.ts`. It only sets headers: authorization never happens there (ADR-0013). The
 * values it hands to the app replace whatever the browser sent under the same names.
 */
export function pageSecurity(
  request: { readonly headers: Headers; readonly url: string },
  options: PageSecurityOptions,
): PageSecurity {
  const policy = contentSecurityPolicy(options);
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.set(NONCE_HEADER, options.nonce);
  headers.set(PATH_HEADER, `${pathname}${search}`);
  headers.set('Content-Security-Policy', policy);
  return {
    request: headers,
    response: {
      ...HEADERS,
      ...(options.development ? {} : { 'Strict-Transport-Security': HSTS }),
      'Content-Security-Policy': policy,
    },
  };
}
