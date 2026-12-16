import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { getBearerHeaders } from './agentApi';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

export const PRIMARY_AGENCY_EMAIL = 'contact.motionexa@gmail.com';

const GMAIL_BRIDGE_APP_NAME = 'motionexa-gmail-oauth-bridge';

function getIsolatedGmailBridgeAuth(): Auth {
  const existing = getApps().find((a) => a.name === GMAIL_BRIDGE_APP_NAME);
  const bridgeApp: FirebaseApp = existing || initializeApp(firebaseConfig, GMAIL_BRIDGE_APP_NAME);
  return getAuth(bridgeApp);
}

/**
 * Starts Google's official OAuth 2.0 consent popup specifically hinted for contact.motionexa@gmail.com
 * on an isolated in-memory Firebase Auth instance so the CEO's primary Motionexa OS login
 * (bbhanu427@gmail.com) is NEVER replaced or disrupted.
 *
 * The OAuth access token is NEVER persisted in localStorage or sessionStorage; it is returned
 * in memory to be immediately transferred to the server-side AES-256-GCM vault.
 */
export async function requestGmailOAuthToken(
  expectedEmail = PRIMARY_AGENCY_EMAIL
): Promise<{ accessToken: string; signedInEmail: string }> {
  const bridgeAuth = getIsolatedGmailBridgeAuth();
  await setPersistence(bridgeAuth, inMemoryPersistence);

  const provider = new GoogleAuthProvider();
  for (const scope of GMAIL_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    login_hint: expectedEmail,
    prompt: 'select_account consent',
  });

  try {
    const result = await signInWithPopup(bridgeAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || '';
    const signedInEmail = (result.user.email || '').trim().toLowerCase();

    if (!accessToken) {
      throw new Error('Google did not return a Gmail access token. Please allow popups and try again.');
    }

    return { accessToken, signedInEmail };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const rawMsg = err instanceof Error ? err.message : String(err || '');

    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      rawMsg.toLowerCase().includes('access_denied')
    ) {
      throw new Error(
        `Google sign-in was closed or blocked (Error 403: access_denied). Because project "${firebaseConfig.projectId}" is in Testing mode, add "${expectedEmail}" under Google Cloud Console → Google Auth Platform → Audience → Test users, save, and click Connect Gmail again.`
      );
    }
    throw err;
  } finally {
    // Always clear the temporary bridge auth session immediately
    await signOut(bridgeAuth).catch(() => {});
  }
}

/**
 * Opens Meta's official OAuth 2.0 popup directly to Meta's authorization URL (never a container route)
 * and listens strictly on exact same-origin postMessage + popup.closed fallback polling.
 */
export async function startMetaInstagramOAuthPopup(
  onStatusCheck: () => Promise<void>
): Promise<{ ok: boolean; username?: string; error?: string }> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/integrations/instagram/oauth/url', {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    return {
      ok: false,
      error: data.error || 'Meta Instagram OAuth is not configured yet.',
    };
  }

  const popup = window.open(data.url, 'motionexa_meta_oauth_popup', 'width=640,height=740');
  if (!popup) {
    return {
      ok: false,
      error: 'Popup was blocked by your browser. Please allow popups for this site and try again.',
    };
  }

  return new Promise((resolve) => {
    let settled = false;
    let pollTimer: number | null = null;

    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const finish = (outcome: { ok: boolean; username?: string; error?: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(outcome);
    };

    const handleMessage = (event: MessageEvent) => {
      // Strict exact same-origin check + popup source verification
      if (event.origin !== window.location.origin) return;
      if (event.source !== popup) return;

      if (event.data?.type === 'META_OAUTH_SUCCESS') {
        finish({ ok: true, username: String(event.data.username || '') });
      } else if (event.data?.type === 'META_OAUTH_ERROR') {
        finish({ ok: false, error: String(event.data.error || 'Meta authorization failed.') });
      }
    };

    window.addEventListener('message', handleMessage);

    pollTimer = window.setInterval(async () => {
      if (!popup.closed) return;
      cleanup();
      if (!settled) {
        settled = true;
        await onStatusCheck().catch(() => {});
        resolve({
          ok: false,
          error: 'Authorization window was closed. Refreshed Instagram connection status.',
        });
      }
    }, 500);
  });
}
