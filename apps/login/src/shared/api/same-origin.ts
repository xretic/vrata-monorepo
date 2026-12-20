// SPDX-License-Identifier: Apache-2.0

/**
 * SEC-WEB-06: the idp sends the browser to a path on its own origin, which is also ours
 * (ADR-0008). Anything else is refused, so a wrong answer can never become an open redirect or
 * a `javascript:` URL. The answer is the whole URL: the path alone, if it starts with `//`,
 * would be read as another host.
 */
export function sameOriginUrl(target: string, origin: string): string | undefined {
  let url: URL;
  try {
    url = new URL(target, origin);
  } catch {
    return undefined;
  }
  return url.origin === origin ? url.href : undefined;
}
