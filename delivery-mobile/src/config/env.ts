import Constants from 'expo-constants';
import { NativeModules, Platform } from 'react-native';

function extractHostFromAnyExpoSource(): string | null {
  const candidates: Array<string | undefined | null> = [
    Constants.expoConfig?.hostUri,
    (Constants as unknown as { expoGoConfig?: { debuggerHost?: string } })
      .expoGoConfig?.debuggerHost,
    (
      Constants as unknown as {
        manifest2?: {
          extra?: {
            expoGo?: { debuggerHost?: string };
            expoClient?: { hostUri?: string };
          };
        };
      }
    ).manifest2?.extra?.expoGo?.debuggerHost,
    (
      Constants as unknown as {
        manifest2?: { extra?: { expoClient?: { hostUri?: string } } };
      }
    ).manifest2?.extra?.expoClient?.hostUri,
    (NativeModules as { SourceCode?: { scriptURL?: string } })?.SourceCode
      ?.scriptURL,
  ];

  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const withoutProto = raw.replace(/^[a-zA-Z]+:\/\//, '');
    const hostPort = withoutProto.split('/')[0] ?? '';
    const host = hostPort.split(':')[0]?.trim();
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return host;
    }
  }

  return null;
}

export function resolveApiBaseUrl(): string {
  // En navegador local (Expo Web http://localhost:8082), conectar al Docker local en localhost:3000
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const webHost = window.location?.hostname;
    if (webHost === 'localhost' || webHost === '127.0.0.1') {
      return `http://${webHost}:3000/api/v1`;
    }
  }

  // Prioridad 1 (nativo): IP LAN detectada en tiempo real desde el servidor Metro conectado al teléfono
  const liveHost = extractHostFromAnyExpoSource();
  if (liveHost && /^\d+\.\d+\.\d+\.\d+$/.test(liveHost)) {
    return `http://${liveHost}:3000/api/v1`;
  }

  // Prioridad 2: Variable explícita de entorno (.env)
  const explicitUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (explicitUrl) {
    return explicitUrl.replace(/\/+$/, '');
  }

  if (liveHost) {
    return `http://${liveHost}:3000/api/v1`;
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:3000/api/v1';
  }

  return 'http://localhost:3000/api/v1';
}

export function resolveWsBaseUrl(): string {
  const apiBase = resolveApiBaseUrl();
  const explicitWs = process.env.EXPO_PUBLIC_WS_URL?.trim();
  if (
    explicitWs &&
    !apiBase.includes('192.168.') &&
    !apiBase.includes('localhost') &&
    !apiBase.includes('127.0.0.1')
  ) {
    return explicitWs.replace(/\/+$/, '');
  }
  return apiBase.replace(/\/api\/v\d+\/?$/, '');
}

function getExpoExtraValue(key: 'googleClientId' | 'oauthBridgeUrl'): string {
  const extra = Constants.expoConfig?.extra as
    | Record<string, unknown>
    | undefined;
  const val = extra?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function getGoogleClientId(): string {
  return (
    process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID?.trim() ||
    getExpoExtraValue('googleClientId') ||
    ''
  );
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(getGoogleClientId());
}

/**
 * Normaliza la URL del endpoint puente `/api/v1/auth/oauth/bridge` en el backend
 * para el flujo Google OAuth en Android / iOS (Expo Go o Development Build).
 */
export function resolveOAuthBridgeUrl(
  explicitOverride?: string,
  apiBaseOverride?: string,
): string {
  const rawExplicit = (
    explicitOverride !== undefined
      ? explicitOverride
      : process.env.EXPO_PUBLIC_OAUTH_BRIDGE_URL?.trim() ||
        getExpoExtraValue('oauthBridgeUrl')
  )?.trim();

  if (rawExplicit) {
    const clean = rawExplicit.replace(/\/+$/, '');
    if (clean.endsWith('/auth/oauth/bridge')) {
      return clean;
    }
    if (/\/api\/v\d+$/.test(clean)) {
      return `${clean}/auth/oauth/bridge`;
    }
    return `${clean}/api/v1/auth/oauth/bridge`;
  }

  const apiBase = (apiBaseOverride ?? resolveApiBaseUrl()).replace(/\/+$/, '');
  return `${apiBase}/auth/oauth/bridge`;
}

/**
 * Google OAuth 2.0 (Web Client ID) solo acepta redirect_uri con HTTPS público
 * o `http://localhost` / `http://127.0.0.1` (rechaza IPs LAN privadas como 192.168.x.x).
 */
export function isValidGoogleRedirectUri(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.startsWith('https://')) return true;
  if (
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export const API_BASE_URL = resolveApiBaseUrl();
export const WS_BASE_URL = resolveWsBaseUrl();
export const GOOGLE_CLIENT_ID = getGoogleClientId();
