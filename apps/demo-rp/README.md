# Integrate your app with Vrata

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

## Settings

| Variable | Meaning |
|---|---|
| `VRATA_ENV` | `development` or `test`; the demo refuses `production` |
| `VRATA_PUBLIC_AUTH_URL` | where Vrata is, for example `https://auth.localhost` |
| `VRATA_PUBLIC_DEMO_URL` | where this app is, for example `https://demo.localhost` |
| `VRATA_DEMO_REALM` | realm to sign in to (default `default`) |
| `VRATA_DEMO_CLIENT_ID` | default `demo-rp` |
| `VRATA_DEMO_CLIENT_SECRET_FILE` | path to a file with the client secret |
