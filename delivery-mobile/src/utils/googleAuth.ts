import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import {
  getGoogleClientId,
  isValidGoogleRedirectUri,
  resolveOAuthBridgeUrl,
} from '@/config/env';
import type { GoogleAuthPayload } from '@/types/auth.types';

const GOOGLE_GIS_SRC = 'https://accounts.google.com/gsi/client';
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const PENDING_GOOGLE_OAUTH_KEY = 'deliverypro_pending_google_oauth_v1';
const PENDING_OAUTH_TTL_MS = 10 * 60 * 1000;
const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export type GoogleOAuthMode = 'login' | 'link';

export interface PendingGoogleOAuthSession {
  nonce: string;
  mode: GoogleOAuthMode;
  createdAt: number;
}

let activeWaiter: {
  nonce: string;
  resolve: (url: string) => void;
} | null = null;

let consumedNonce: string | null = null;
let memoryPendingSession: PendingGoogleOAuthSession | null = null;

export class GoogleAuthCancelledError extends Error {
  readonly isCancelled = true;

  constructor(
    message = 'Cancelaste el inicio de sesión con Google antes de continuar.',
  ) {
    super(message);
    this.name = 'GoogleAuthCancelledError';
  }
}

export function isGoogleAuthCancelledError(error: unknown): boolean {
  return (
    error instanceof GoogleAuthCancelledError ||
    Boolean(
      error &&
        typeof error === 'object' &&
        'isCancelled' in error &&
        (error as { isCancelled?: boolean }).isCancelled === true,
    )
  );
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleErrorResponse {
  type?: string;
  message?: string;
}

interface GoogleOAuth2Client {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (response: GoogleTokenResponse) => void;
        error_callback?: (error: GoogleErrorResponse) => void;
      }) => GoogleOAuth2Client;
    };
  };
}

interface BrowserScriptLike {
  src: string;
  async: boolean;
  defer: boolean;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  addEventListener: (
    event: 'load' | 'error',
    cb: () => void,
    options?: { once?: boolean },
  ) => void;
}

interface BrowserDocumentLike {
  querySelector: (selector: string) => BrowserScriptLike | null;
  createElement: (tag: 'script') => BrowserScriptLike;
  head: {
    appendChild: (node: BrowserScriptLike) => void;
  };
}

interface BrowserGlobalLike {
  google?: GoogleIdentityGlobal;
  document?: BrowserDocumentLike;
  crypto?: {
    getRandomValues?: (arr: Uint8Array) => Uint8Array;
    randomUUID?: () => string;
  };
}

function encodeUtf8Bytes(input: string): number[] {
  const encoded = encodeURIComponent(input);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i += 1) {
    const ch = encoded[i];
    if (ch === '%') {
      bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(ch.charCodeAt(0));
    }
  }
  return bytes;
}

function decodeUtf8Bytes(bytes: number[]): string {
  let pct = '';
  for (let i = 0; i < bytes.length; i += 1) {
    pct += `%${bytes[i].toString(16).padStart(2, '0')}`;
  }
  return decodeURIComponent(pct);
}

/**
 * Codificador Base64URL puro compatible con Hermes (Android/iOS), Web y Jest
 * sin depender de Buffer ni atob/btoa globales.
 */
export function encodeBase64Url(input: string): string {
  const bytes = encodeUtf8Bytes(input);
  let output = '';

  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i] ?? 0;
    const hasB2 = i + 1 < bytes.length;
    const hasB3 = i + 2 < bytes.length;
    const b2 = hasB2 ? bytes[i + 1] : 0;
    const b3 = hasB3 ? bytes[i + 2] : 0;

    const triplet = (b1 << 16) | (b2 << 8) | b3;
    output += BASE64_CHARS[(triplet >> 18) & 63];
    output += BASE64_CHARS[(triplet >> 12) & 63];
    if (hasB2) output += BASE64_CHARS[(triplet >> 6) & 63];
    if (hasB3) output += BASE64_CHARS[triplet & 63];
  }

  return output.replace(/\+/g, '-').replace(/\//g, '_');
}

export function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bytes: number[] = [];

  for (let i = 0; i < normalized.length; i += 4) {
    const c1 = BASE64_CHARS.indexOf(normalized[i] ?? '');
    const c2 = BASE64_CHARS.indexOf(normalized[i + 1] ?? '');
    const c3 =
      i + 2 < normalized.length ? BASE64_CHARS.indexOf(normalized[i + 2]) : -1;
    const c4 =
      i + 3 < normalized.length ? BASE64_CHARS.indexOf(normalized[i + 3]) : -1;

    if (c1 < 0 || c2 < 0) {
      throw new Error('Cadena Base64URL inválida.');
    }

    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) {
      bytes.push(((c2 & 15) << 4) | (c3 >> 2));
    }
    if (c4 >= 0 && c3 >= 0) {
      bytes.push(((c3 & 3) << 6) | c4);
    }
  }

  return decodeUtf8Bytes(bytes);
}

export function generateOAuthNonce(): string {
  const g = globalThis as unknown as BrowserGlobalLike;
  if (typeof g.crypto?.randomUUID === 'function') {
    return g.crypto.randomUUID();
  }
  if (typeof g.crypto?.getRandomValues === 'function') {
    const buf = new Uint8Array(16);
    g.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface GoogleOAuthStatePayload {
  returnUrl: string;
  nonce: string;
  mode?: GoogleOAuthMode;
}

export function buildGoogleOAuthUrl(params: {
  clientId: string;
  bridgeUrl: string;
  returnUrl: string;
  nonce: string;
  mode?: GoogleOAuthMode;
}): string {
  const statePayload: GoogleOAuthStatePayload = {
    returnUrl: params.returnUrl,
    nonce: params.nonce,
    ...(params.mode ? { mode: params.mode } : {}),
  };
  const encodedState = encodeBase64Url(JSON.stringify(statePayload));

  const query = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.bridgeUrl,
    response_type: 'token',
    scope: 'openid email profile',
    prompt: 'select_account',
    state: encodedState,
  });

  return `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`;
}

export function parseGoogleBridgeCallbackUrl(
  callbackUrl: string,
  expectedNonce: string,
): GoogleAuthPayload {
  const hashIndex = callbackUrl.indexOf('#');
  const queryIndex = callbackUrl.indexOf('?');

  const rawQuery =
    queryIndex >= 0
      ? callbackUrl.slice(
          queryIndex + 1,
          hashIndex > queryIndex ? hashIndex : undefined,
        )
      : '';
  const rawHash = hashIndex >= 0 ? callbackUrl.slice(hashIndex + 1) : '';

  const queryParams = new URLSearchParams(rawQuery);
  const hashParams = new URLSearchParams(rawHash);

  const readParam = (key: string): string | null =>
    hashParams.get(key) ?? queryParams.get(key);

  const errorCode = readParam('error');
  if (errorCode) {
    if (errorCode === 'access_denied') {
      throw new GoogleAuthCancelledError(
        'Cancelaste el permiso de acceso con Google.',
      );
    }
    const description = readParam('error_description');
    throw new Error(
      description || `Google rechazó la autenticación (${errorCode}).`,
    );
  }

  const rawState = readParam('state');
  if (!rawState) {
    throw new Error(
      'La respuesta de Google no incluye estado de seguridad (state). Intenta de nuevo.',
    );
  }

  let parsedState: Partial<GoogleOAuthStatePayload>;
  try {
    parsedState = JSON.parse(
      decodeBase64Url(rawState),
    ) as Partial<GoogleOAuthStatePayload>;
  } catch {
    throw new Error(
      'No se pudo validar la sesión de seguridad devuelta por Google.',
    );
  }

  if (!parsedState.nonce || parsedState.nonce !== expectedNonce) {
    throw new Error(
      'La verificación de seguridad de Google no coincide. Intenta nuevamente.',
    );
  }

  const accessToken = readParam('access_token')?.trim() || undefined;
  const idToken = readParam('id_token')?.trim() || undefined;

  if (!accessToken && !idToken) {
    throw new Error(
      'Google no devolvió un token de acceso válido. Intenta nuevamente.',
    );
  }

  return { accessToken, idToken };
}

export function reconstructCallbackUrlFromParams(
  params: Record<string, string | string[] | undefined>,
): string | null {
  const keys = [
    'access_token',
    'id_token',
    'code',
    'state',
    'error',
    'error_description',
  ];
  const search = new URLSearchParams();
  let hasAny = false;

  for (const key of keys) {
    const raw = params[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === 'string' && value.trim()) {
      search.set(key, value.trim());
      hasAny = true;
    }
  }

  if (!hasAny) return null;
  return `deliverypro://oauth-callback?${search.toString()}`;
}

async function savePendingGoogleOAuth(
  session: PendingGoogleOAuthSession,
): Promise<void> {
  memoryPendingSession = session;
  consumedNonce = null;
  try {
    await AsyncStorage.setItem(
      PENDING_GOOGLE_OAUTH_KEY,
      JSON.stringify(session),
    );
  } catch {
    // Fallback en memoria si AsyncStorage falla
  }
}

export async function getPendingGoogleOAuth(): Promise<PendingGoogleOAuthSession | null> {
  let candidate = memoryPendingSession;

  if (!candidate) {
    try {
      const raw = await AsyncStorage.getItem(PENDING_GOOGLE_OAUTH_KEY);
      if (raw) {
        candidate = JSON.parse(raw) as PendingGoogleOAuthSession;
      }
    } catch {
      candidate = null;
    }
  }

  if (!candidate?.nonce) return null;
  if (Date.now() - candidate.createdAt > PENDING_OAUTH_TTL_MS) {
    await clearPendingGoogleOAuth();
    return null;
  }
  return candidate;
}

export async function clearPendingGoogleOAuth(nonceToMarkConsumed?: string): Promise<void> {
  if (nonceToMarkConsumed) {
    consumedNonce = nonceToMarkConsumed;
  }
  memoryPendingSession = null;
  try {
    await AsyncStorage.removeItem(PENDING_GOOGLE_OAUTH_KEY);
  } catch {
    // Ignorar error de limpieza
  }
}

export function isNonceAlreadyConsumed(nonce: string): boolean {
  return consumedNonce === nonce;
}

/**
 * Entrega la URL de retorno desde `app/oauth-callback.tsx` a una llamada activa
 * de `requestGoogleAuthNative`. Retorna `true` si había un oyente esperando.
 */
export function notifyGoogleOAuthCallbackUrl(callbackUrl: string): boolean {
  if (!activeWaiter) return false;
  const waiter = activeWaiter;
  activeWaiter = null;
  waiter.resolve(callbackUrl);
  return true;
}

function isOAuthCallbackUrl(url: string): boolean {
  return (
    url.includes('oauth-callback') ||
    url.includes('access_token=') ||
    url.includes('id_token=') ||
    (url.includes('state=') && url.includes('error='))
  );
}

let googleScriptPromise: Promise<void> | null = null;

function loadGoogleIdentityScriptWeb(): Promise<void> {
  const g = globalThis as unknown as BrowserGlobalLike;
  const doc = g.document;

  if (!doc) {
    return Promise.reject(new Error('Entorno de navegador no disponible.'));
  }

  if (g.google?.accounts?.oauth2) {
    return Promise.resolve();
  }

  if (googleScriptPromise) {
    return googleScriptPromise;
  }

  googleScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = doc.querySelector(`script[src="${GOOGLE_GIS_SRC}"]`);

    if (existing) {
      if (g.google?.accounts?.oauth2) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          googleScriptPromise = null;
          reject(
            new Error(
              'No se pudo cargar Google Identity Services. Verifica tu conexión o desactiva bloqueadores de anuncios.',
            ),
          );
        },
        { once: true },
      );
      return;
    }

    const script = doc.createElement('script');
    script.src = GOOGLE_GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      googleScriptPromise = null;
      reject(
        new Error(
          'No se pudo cargar Google Identity Services. Verifica tu conexión o desactiva bloqueadores de anuncios.',
        ),
      );
    };
    doc.head.appendChild(script);
  });

  return googleScriptPromise;
}

async function requestGoogleAuthWeb(clientId: string): Promise<GoogleAuthPayload> {
  await loadGoogleIdentityScriptWeb();

  const g = globalThis as unknown as BrowserGlobalLike;
  const oauth2 = g.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error(
      'No se pudo inicializar la ventana de Google. Recarga la página e intenta de nuevo.',
    );
  }

  return new Promise<GoogleAuthPayload>((resolve, reject) => {
    let settled = false;

    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      prompt: 'select_account',
      callback: (response) => {
        if (settled) return;
        settled = true;

        if (response.error || !response.access_token) {
          if (response.error === 'access_denied') {
            reject(
              new GoogleAuthCancelledError(
                'Cancelaste el acceso con tu cuenta de Google.',
              ),
            );
            return;
          }
          reject(
            new Error(
              response.error_description ||
                'No se completó el acceso con Google.',
            ),
          );
          return;
        }

        resolve({ accessToken: response.access_token });
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;

        if (err.type === 'popup_closed') {
          reject(
            new GoogleAuthCancelledError(
              'Cerraste la ventana de Google antes de continuar.',
            ),
          );
          return;
        }
        if (err.type === 'popup_failed_to_open') {
          reject(
            new Error(
              'El navegador bloqueó la ventana emergente de Google. Permite popups para continuar.',
            ),
          );
          return;
        }
        reject(
          new Error(
            err.message ||
              'No se pudo completar el inicio de sesión con Google.',
          ),
        );
      },
    });

    client.requestAccessToken({ prompt: 'select_account' });
  });
}

async function requestGoogleAuthNative(
  clientId: string,
  mode: GoogleOAuthMode,
): Promise<GoogleAuthPayload> {
  const bridgeUrl = resolveOAuthBridgeUrl();

  if (!isValidGoogleRedirectUri(bridgeUrl)) {
    throw new Error(
      'Google OAuth en celular requiere una URL HTTPS pública (o http://localhost:3000 con adb reverse). Configura EXPO_PUBLIC_OAUTH_BRIDGE_URL en delivery-mobile/.env y regístrala como URI de redirección autorizada en Google Cloud Console.',
    );
  }

  const returnUrl = Linking.createURL('oauth-callback');
  const nonce = generateOAuthNonce();
  const authUrl = buildGoogleOAuthUrl({
    clientId,
    bridgeUrl,
    returnUrl,
    nonce,
    mode,
  });

  await savePendingGoogleOAuth({
    nonce,
    mode,
    createdAt: Date.now(),
  });

  let capturedCallbackUrl: string | null = null;
  let resolveLateCallback: ((url: string) => void) | null = null;

  const lateCallbackPromise = new Promise<string>((resolve) => {
    resolveLateCallback = resolve;
  });

  const deliverUrl = (incomingUrl: string) => {
    if (!incomingUrl || !isOAuthCallbackUrl(incomingUrl)) return;
    if (!capturedCallbackUrl) {
      capturedCallbackUrl = incomingUrl;
      resolveLateCallback?.(incomingUrl);
    }
  };

  activeWaiter = {
    nonce,
    resolve: deliverUrl,
  };

  const linkingSub = Linking.addEventListener('url', (event) => {
    deliverUrl(event.url);
  });

  try {
    const result = await WebBrowser.openAuthSessionAsync(authUrl, returnUrl);

    if (result.type === 'success' && result.url) {
      await clearPendingGoogleOAuth(nonce);
      return parseGoogleBridgeCallbackUrl(result.url, nonce);
    }

    // En Android Chrome Custom Tabs + Expo Go, al pulsar "Volver a DeliveryPro"
    // `openAuthSessionAsync` suele emitir `dismiss` unos milisegundos antes de que
    // llegue el evento Linking o se monte `app/oauth-callback.tsx`.
    if (!capturedCallbackUrl) {
      await Promise.race([
        lateCallbackPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 900)),
      ]);
    }

    if (capturedCallbackUrl) {
      await clearPendingGoogleOAuth(nonce);
      return parseGoogleBridgeCallbackUrl(capturedCallbackUrl, nonce);
    }

    if (result.type === 'cancel' || result.type === 'dismiss') {
      throw new GoogleAuthCancelledError(
        'Cerraste la ventana de Google antes de continuar.',
      );
    }

    throw new Error('No se pudo completar la autenticación con Google.');
  } finally {
    linkingSub.remove();
    if (activeWaiter?.nonce === nonce) {
      activeWaiter = null;
    }
  }
}

/**
 * Ejecuta el flujo oficial de Google OAuth 2.0 tanto en Expo Web (popup GIS)
 * como en Android/iOS (Chrome Custom Tabs / ASWebAuthenticationSession + puente `/auth/oauth/bridge`).
 */
export async function requestGoogleAuth(
  mode: GoogleOAuthMode = 'login',
): Promise<GoogleAuthPayload> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error(
      'El inicio de sesión con Google aún no está configurado (falta EXPO_PUBLIC_GOOGLE_CLIENT_ID).',
    );
  }

  if (Platform.OS === 'web') {
    return requestGoogleAuthWeb(clientId);
  }

  return requestGoogleAuthNative(clientId, mode);
}
