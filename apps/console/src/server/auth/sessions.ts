// SPDX-License-Identifier: Apache-2.0
// Signing in, using a session, signing out. Everything it needs is passed in, so the tests run
// the real rules against a store in memory.
import 'server-only';

import { safeReturnPath } from '@vrata/next-kit';
import { z } from 'zod';
import type { OidcClient } from './oidc';
import type { Seal } from './seal';
import { isSessionId, type Session, type SessionStore } from './session-store';

/** How long a person may take at the idp before starting again. */
export const SIGN_IN_SECONDS = 60 * 60;
/** Refresh a little early, so that a token does not expire on its way to admin-api. */
const REFRESH_MARGIN_SECONDS = 30;
const WAIT_STEP_MS = 100;
const WAIT_STEPS = 60;
/** Discovery, the refresh itself and writing the answer, each at its timeout, and some spare. */
const REFRESH_NEEDS_MS = 15_000;

const signInState = z.object({
  state: z.string(),
  nonce: z.string(),
  codeVerifier: z.string(),
  returnTo: z.string(),
});

/** `unavailable`: the session may still be good, but nobody could check or refresh it. */
export type Access =
  | {
      readonly state: 'active';
      readonly id: string;
      readonly subject: string;
      readonly accessToken: string;
    }
  | { readonly state: 'signed-out' | 'unavailable' };

export interface SessionsDeps {
  readonly oidc: OidcClient;
  readonly store: SessionStore;
  readonly seal: Seal;
  readonly now?: () => number;
  readonly wait?: (ms: number) => Promise<void>;
}

export type Sessions = ReturnType<typeof createSessions>;

export function createSessions({
  oidc,
  store,
  seal,
  now = Date.now,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: SessionsDeps) {
  // Requests of one page arrive together: in this process they share one refresh.
  const refreshing = new Map<string, Promise<Session | 'signed-out' | 'unavailable'>>();

  const isFresh = (session: Session) =>
    session.accessTokenExpiresAt - REFRESH_MARGIN_SECONDS > now() / 1_000;

  /**
   * The idp takes a refresh token once and revokes everything if it sees it again (SEC-PROT-05),
   * so only the holder of the lock sends it; the others wait for the new tokens.
   */
  async function refresh(id: string): Promise<Session | 'signed-out' | 'unavailable'> {
    for (let step = 0; step < WAIT_STEPS; step += 1) {
      const lease = await store.lock(id);
      // Read after taking the lock: another instance may have just finished.
      const session = await store.read(id);
      if (session === undefined || isFresh(session)) {
        if (lease !== undefined) await store.unlock(id, lease);
        return session ?? 'signed-out';
      }
      if (lease === undefined) {
        await wait(WAIT_STEP_MS);
        continue;
      }
      // Valkey was slow: another instance could get the lock before we are done.
      if (lease.expiresAt - now() < REFRESH_NEEDS_MS) return 'unavailable';
      const result = await sendRefresh(id, session);
      await store.unlock(id, lease);
      return result;
    }
    return 'unavailable';
  }

  /** Whatever happens here, a refresh token that the idp may have seen is never kept. */
  async function sendRefresh(
    id: string,
    session: Session,
  ): Promise<Session | 'signed-out' | 'unavailable'> {
    const result = await oidc.refresh(session);
    if (!result.ok) {
      if (result.reason === 'not-sent') return 'unavailable';
      await store.delete(id);
      return 'signed-out';
    }
    try {
      return (await store.update(id, result.session)) ? result.session : 'signed-out';
    } catch (error) {
      await store.delete(id);
      throw error;
    }
  }

  async function revoke(session: Session): Promise<void> {
    try {
      await oidc.revoke(session);
    } catch {
      console.error('console session: the idp did not revoke the refresh token');
    }
  }

  async function read(id: unknown): Promise<Access> {
    if (!isSessionId(id)) return { state: 'signed-out' };
    try {
      let session: Session | 'signed-out' | 'unavailable' | undefined = await store.read(id);
      if (session === undefined) return { state: 'signed-out' };
      if (!isFresh(session)) {
        let running = refreshing.get(id);
        if (running === undefined) {
          running = refresh(id).finally(() => refreshing.delete(id));
          refreshing.set(id, running);
        }
        session = await running;
      }
      if (typeof session === 'string') return { state: session };
      return { state: 'active', id, subject: session.subject, accessToken: session.accessToken };
    } catch {
      // Valkey is away. Fail closed, and never log the error: it can hold the session ID.
      console.error('console session: the store or the idp failed');
      return { state: 'unavailable' };
    }
  }

  return {
    read,

    async startSignIn(returnTo: unknown) {
      const { url, signIn } = await oidc.start();
      const state = { ...signIn, returnTo: safeReturnPath(returnTo, ['/realms/']) ?? '/' };
      const expiresAt = new Date(now() + SIGN_IN_SECONDS * 1_000);
      return { url, cookie: await seal.seal('sign-in', state, expiresAt) };
    },

    /** `undefined`: the answer does not belong to a sign-in started in this browser. */
    async finishSignIn(search: string, cookie: string | undefined, previousId: unknown) {
      if (cookie === undefined) return undefined;
      const started = await seal.open('sign-in', cookie, signInState);
      if (started === undefined) return undefined;
      const session = await oidc.finish(search, started);
      // SEC-SESS-02: always a new ID; whatever was in the browser before stops working. Its
      // refresh token is not revoked: the idp keeps one grant per browser session and client, so
      // that would end the new session as well.
      if (isSessionId(previousId)) await store.delete(previousId);
      const id = oidc.newSessionId();
      await store.create(id, session);
      return { id, returnTo: safeReturnPath(started.returnTo, ['/realms/']) ?? '/' };
    },

    /**
     * Signs out here and says where to sign out at the idp, which is needed in any case: with
     * the idp's session alive, the next person at this computer is one click from being the
     * administrator. Throws only if the idp's address cannot be found.
     */
    async signOut(id: unknown): Promise<URL> {
      if (isSessionId(id)) await end(id);
      return oidc.endSessionUrl();
    },

    /** admin-api refused a fresh token: the session is of no use any more. */
    drop: end,
  };

  async function end(id: string): Promise<void> {
    try {
      const session = await store.read(id);
      await store.delete(id);
      // The refresh token outlives the session otherwise.
      if (session !== undefined) await revoke(session);
    } catch {
      // The caller forgets the ID; the entry itself expires.
      console.error('console session: the store failed, the session was not deleted');
    }
  }
}
