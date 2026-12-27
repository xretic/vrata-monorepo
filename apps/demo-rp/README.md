# Integrate your app with Vrata

There are two ways, and this app shows both:

| | Vrata's pages (steps 1 to 6) | [Your own forms](#your-own-forms) |
|---|---|---|
| What people see | they go to Vrata and come back | only your pages |
| Who sees the password | Vrata only | **your server too** |
| Signing in once for several apps, social login, passkeys | yes | no |
| You write | a link and a callback | forms, a backend, CSRF protection |

Prefer Vrata's pages unless you need your own.

## Vrata's pages

This small Next.js app signs people in through Vrata with the authorization code flow and PKCE.
All of the integration is in [`src/server/vrata.ts`](src/server/vrata.ts); it uses
[`openid-client`](https://github.com/panva/openid-client), which checks everything that has to be
checked. Any certified OpenID Connect library works the same way.

## 1. Register the application

In the console open **Applications → Add application** and choose an app that runs on a server.

| Setting | Value for this app |
|---|---|
| Client ID | `demo-rp` |
| Redirect URI | `https://demo.localhost/auth/callback` |
| Address after sign-out | `https://demo.localhost/` |
| Grant types | authorization code, refresh token |

Addresses are compared character by character. Wildcards don't exist. The client secret is shown
once; keep it on the server.

## 2. Send the browser to Vrata

`startSignIn()` makes a new `state`, `nonce` and PKCE verifier for every sign-in, keeps them on the
server and redirects to Vrata. PKCE (`S256`) is required for every client, with or without a secret.

## 3. Take the answer

`finishSignIn()` exchanges the code for tokens. The library refuses an answer whose `state`,
`nonce`, `iss`, signature, audience or lifetime is wrong. Identify people by `sub`, never by
e-mail address: an address can change hands.

## 4. Keep the session on the server

The browser gets a random ID in a `__Host-` cookie and never sees a token
([`src/server/session.ts`](src/server/session.ts)). The demo keeps sessions in memory; use your
database or cache.

## 5. Refresh

Ask for `offline_access` with `prompt=consent` to get a refresh token. **Each refresh token works
once.** Keep the new one from every answer and never send two refreshes at the same time: Vrata
takes the second use of a token for theft and signs the person out everywhere in your app.

## 6. Sign out

End your own session, then send the browser to the address from `signOutUrl()`. Otherwise the next
click on "Sign in" needs no password.

## Your own forms

Your page sends the form to your backend, and your backend calls Vrata
([`src/server/headless.ts`](src/server/headless.ts)). The browser never talks to Vrata. Every endpoint, answer and
error is in [flows.md, section 9](../../docs/architecture/flows.md).

**Before you choose this:** the passwords of your users pass through your server. If somebody breaks into it, they
can read the passwords typed there. With Vrata's pages they can't.

### 1. Let the application use it

An administrator does this once through the management API; the console has no page for it yet:

1. Create the application as in step 1 above. It must have a secret: an app that lives only in the browser can't
   use this way.
2. `PUT /v1/realms/{realm}/clients/{clientId}/headless` with `{ "enabled": true }`.
3. `PUT /v1/realms/{realm}/clients/{clientId}/email-links` with the pages of your site that links in e-mails open:
   `{ "verifyEmailUri": "https://…", "resetPasswordUri": "https://…" }`. With `null` they open Vrata's pages.

### 2. Keep the secret on the server

**The secret is what proves who you are.** It belongs to one application of one organization, so there is no
organization to send and none to fake: Vrata creates and signs in users only in the organization of the secret.

- Read it from a secret store or a file. Never put it into a page, a mobile app, a repository or a log.
- Never call this API from the browser. Vrata refuses requests with an `Origin` header.
- If it leaks, rotate it at once: `POST /v1/realms/{realm}/clients/{clientId}/secret`. The old one stops
  working.

### 3. Protect your forms

Vrata can't see whether a request to **your** backend came from your page. Without a check another site can sign
somebody in to an account of its own (CSRF). This app takes only JSON whose `Origin` header is its own address and
sets a `SameSite=Lax` cookie; the CSRF tokens of your framework do the job too.

Never write the bodies of these requests to a log: they have passwords and one-time tokens.

### 4. Sign in

1. Make a new PKCE verifier for every attempt and keep it on the server.
2. `POST {issuer}/api/v1/sign-in` with HTTP Basic `client_id:client_secret`. `user_ip` is the address of the person,
   from **your** proxy. Take the entry your proxy added, not one the browser can write: the limits against password
   guessing count it. Your server must be reachable only through that proxy.
3. On `403 insufficient_authorization` ask for the code of the authenticator app and send it with the
   `auth_session` to `sign-in/totp`. Keep `auth_session` in the session on your server.
4. Redeem the `authorization_code` within 60 seconds (`redeemCode()`), without `redirect_uri`.
5. **Check the ID token**: `iss` is exactly the address of your organization, `aud` is your client ID, it hasn't
   expired and the signature is right. A library does it. If you skip `iss` and `aud`, a user of another organization
   could get in.
6. Start your own session under a new ID.

### 5. Registration and forgotten passwords

Show the answers as they are. `check_inbox` comes whether or not the address has an account; don't add a hint that
tells the difference.

**An address counts only when it is confirmed.** People can sign in before they confirm it, and then the ID token says
`"email_verified": false`. Check that before you use `email` for anything, and never look up an existing account by an
unconfirmed address: somebody could have typed yours.

The links in e-mails end in `#token=…`. A browser doesn't send that part to any server, so a script of your page reads
it, removes it from the address bar and posts it with the password
([`account-form.tsx`](src/app/account/[form]/account-form.tsx)). Load no scripts of others on these pages. Confirming an
address needs the password too: this way nobody can confirm an account that a stranger registered with their address.

### 6. Limits

Your application may send 100 requests in 10 seconds of each kind: sign-ins of people who used the same address before;
other sign-ins, registrations and links; codes and reset requests. Each person has limits of their own on top. If
strangers flood your public form, others are refused with them, so slow down floods in front of it.

On `429` and `503` wait as long as `Retry-After` says. Don't retry a wrong password by yourself: it counts as another
attempt.

### 7. Refresh and sign out

Refresh as in step 5 above. To sign out, end your session and revoke the refresh token (`revoke()`). Vrata has no
browser session for these sign-ins, so there is nowhere to send the browser.

## Settings

| Variable | Meaning |
|---|---|
| `VRATA_ENV` | `development` or `test`; the demo refuses `production` |
| `VRATA_PUBLIC_AUTH_URL` | where Vrata is, for example `https://auth.localhost` |
| `VRATA_PUBLIC_DEMO_URL` | where this app is, for example `https://demo.localhost` |
| `VRATA_DEMO_REALM` | realm to sign in to (default `default`) |
| `VRATA_DEMO_CLIENT_ID` | default `demo-rp` |
| `VRATA_DEMO_CLIENT_SECRET_FILE` | path to a file with the client secret |
