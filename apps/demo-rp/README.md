# Integrate your site with Vrata

You build the pages and the backend; Vrata keeps the accounts. A page sends its form to your backend, and your
backend calls Vrata ([`src/server/headless.ts`](src/server/headless.ts)). The browser never talks to Vrata, and your
users never see a page of ours. Every endpoint, answer and error is in
[flows.md, section 9](../../docs/architecture/flows.md).

**Know this first:** the passwords of your users pass through your server. If somebody breaks into it, they can read
the passwords typed there. You need a backend: a site or a phone app without one can't use Vrata by itself.

## 1. Register your site

In the console open **Applications → Add application**.

| Setting | Value for this app |
|---|---|
| Client ID | `demo-rp` |
| Page that confirms an email address | `https://demo.localhost/account/verify-email` |
| Page that sets a new password | `https://demo.localhost/account/reset-password` |

Links in e-mails lead to these two pages of **your** site, and nowhere else. The client secret is shown once.

## 2. Keep the secret on the server

**The secret is what proves who you are.** It belongs to one site of one organization, so there is no
organization to send and none to fake: Vrata creates and signs in users only in the organization of the secret.

- Read it from a secret store or a file. Never put it into a page, a mobile app, a repository or a log.
- Never call this API from the browser. Vrata refuses requests with an `Origin` header.
- If it leaks, open the application in the console and create a new one at once. The old one stops working.

## 3. Protect your forms

Vrata can't see whether a request to **your** backend came from your page. Without a check another site can sign
somebody in to an account of its own (CSRF). This app takes only JSON whose `Origin` header is its own address and
sets a `SameSite=Lax` cookie; the CSRF tokens of your framework do the job too.

Never write the bodies of these requests to a log: they have passwords and one-time tokens.

## 4. Sign in

1. Make a new PKCE verifier for every attempt and keep it on the server.
2. `POST {issuer}/api/v1/sign-in` with HTTP Basic `client_id:client_secret`. `user_ip` is the address of the person,
   from **your** proxy. Take the entry your proxy added, not one the browser can write: the limits against password
   guessing count it. Your server must be reachable only through that proxy.
3. On `403 insufficient_authorization` ask for the code of the authenticator app and send it with the
   `auth_session` to `sign-in/totp`. Keep `auth_session` in the session on your server.
4. Redeem the `authorization_code` at the token endpoint within 60 seconds, without `redirect_uri`
   (`redeemCode()` in [`src/server/vrata.ts`](src/server/vrata.ts)).
5. **Check the ID token**: `iss` is exactly the address of your organization, `aud` is your client ID, it hasn't
   expired and the signature is right. A library does it; this app uses
   [`openid-client`](https://github.com/panva/openid-client). If you skip `iss` and `aud`, a user of another
   organization could get in.
6. Start your own session under a new ID ([`src/server/session.ts`](src/server/session.ts)). The browser gets a random
   ID in a `__Host-` cookie and never sees a token. The demo keeps sessions in memory; use your database or cache.

Identify people by `sub`, never by e-mail address: an address can change hands.

## 5. Registration and forgotten passwords

Show the answers as they are. `check_inbox` comes whether or not the address has an account; don't add a hint that
tells the difference.

**An address counts only when it is confirmed.** People can sign in before they confirm it, and then the ID token says
`"email_verified": false`. Check that before you use `email` for anything, and never look up an existing account by an
unconfirmed address: somebody could have typed yours.

The links in e-mails end in `#token=…`. A browser doesn't send that part to any server, so a script of your page reads
it, removes it from the address bar and posts it with the password
([`account-form.tsx`](src/app/account/[form]/account-form.tsx)). Load no scripts of others on these pages. Confirming an
address needs the password too: this way nobody can confirm an account that a stranger registered with their address.

## 6. Limits

Your site may send 100 requests in 10 seconds of each kind: sign-ins of people who used the same address before;
other sign-ins, registrations and links; codes and reset requests. Each person has limits of their own on top. If
strangers flood your public form, others are refused with them, so slow down floods in front of it.

On `429` and `503` wait as long as `Retry-After` says. Don't retry a wrong password by yourself: it counts as another
attempt.

## 7. Refresh and sign out

Ask for `offline_access` at sign-in to get a refresh token. **Each refresh token works once.** Keep the new one from
every answer and never send two refreshes at the same time: Vrata takes the second use of a token for theft and signs
the person out everywhere in your app.

To sign out, end your session and revoke the refresh token (`revoke()`). Vrata has no browser session of your users,
so there is nowhere to send the browser.

## Settings

| Variable | Meaning |
|---|---|
| `VRATA_ENV` | `development` or `test`; the demo refuses `production` |
| `VRATA_PUBLIC_AUTH_URL` | where Vrata is, for example `https://auth.localhost` |
| `VRATA_PUBLIC_DEMO_URL` | where this app is, for example `https://demo.localhost` |
| `VRATA_DEMO_REALM` | the organization (default `default`) |
| `VRATA_DEMO_CLIENT_ID` | default `demo-rp` |
| `VRATA_DEMO_CLIENT_SECRET_FILE` | path to a file with the client secret |
