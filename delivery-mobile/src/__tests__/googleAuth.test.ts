jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

import {
  isValidGoogleRedirectUri,
  resolveOAuthBridgeUrl,
} from '@/config/env';
import {
  buildGoogleOAuthUrl,
  decodeBase64Url,
  encodeBase64Url,
  GoogleAuthCancelledError,
  isGoogleAuthCancelledError,
  parseGoogleBridgeCallbackUrl,
  reconstructCallbackUrlFromParams,
} from '@/utils/googleAuth';

describe('googleAuth OAuth helpers & bridge parsing', () => {
  it('encodes and decodes Base64URL payloads with UTF-8 characters', () => {
    const original = JSON.stringify({
      returnUrl: 'exp://192.168.1.7:8082/--/oauth-callback',
      nonce: 'n0nc3_t3st-123',
      note: 'DeliveryPro Bogotá + café',
    });

    const encoded = encodeBase64Url(original);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(decodeBase64Url(encoded)).toBe(original);
  });

  it('builds a valid Google OAuth 2.0 URL with embedded state', () => {
    const url = buildGoogleOAuthUrl({
      clientId: '12345.apps.googleusercontent.com',
      bridgeUrl: 'https://api.deliverypro.com/api/v1/auth/oauth/bridge',
      returnUrl: 'deliverypro://oauth-callback',
      nonce: 'nonce-abc',
    });

    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    expect(parsed.searchParams.get('client_id')).toBe(
      '12345.apps.googleusercontent.com',
    );
    expect(parsed.searchParams.get('redirect_uri')).toBe(
      'https://api.deliverypro.com/api/v1/auth/oauth/bridge',
    );
    expect(parsed.searchParams.get('response_type')).toBe('token');
    expect(parsed.searchParams.get('scope')).toBe('openid email profile');
    expect(parsed.searchParams.get('prompt')).toBe('select_account');

    const rawState = parsed.searchParams.get('state');
    expect(rawState).toBeTruthy();
    const decodedState = JSON.parse(decodeBase64Url(rawState!));
    expect(decodedState).toEqual({
      returnUrl: 'deliverypro://oauth-callback',
      nonce: 'nonce-abc',
    });
  });

  it('parses access_token from bridge callback URL and verifies CSRF nonce', () => {
    const state = encodeBase64Url(
      JSON.stringify({
        returnUrl: 'exp://192.168.1.7:8082/--/oauth-callback',
        nonce: 'expected-nonce-99',
      }),
    );

    const callbackUrl = `exp://192.168.1.7:8082/--/oauth-callback?access_token=ya29.token_ok&state=${encodeURIComponent(state)}`;
    const result = parseGoogleBridgeCallbackUrl(
      callbackUrl,
      'expected-nonce-99',
    );

    expect(result).toEqual({
      accessToken: 'ya29.token_ok',
      idToken: undefined,
    });
  });

  it('rejects callback URLs with mismatched CSRF nonce', () => {
    const state = encodeBase64Url(
      JSON.stringify({
        returnUrl: 'deliverypro://oauth-callback',
        nonce: 'attacker-nonce',
      }),
    );

    const callbackUrl = `deliverypro://oauth-callback?access_token=ya29.stolen&state=${encodeURIComponent(state)}`;

    expect(() =>
      parseGoogleBridgeCallbackUrl(callbackUrl, 'legit-nonce'),
    ).toThrow(/seguridad de Google no coincide/i);
  });

  it('throws GoogleAuthCancelledError when user denies access', () => {
    const callbackUrl =
      'deliverypro://oauth-callback?error=access_denied&error_description=User%20cancelled';

    try {
      parseGoogleBridgeCallbackUrl(callbackUrl, 'any-nonce');
      fail('Expected GoogleAuthCancelledError');
    } catch (err) {
      expect(err).toBeInstanceOf(GoogleAuthCancelledError);
      expect(isGoogleAuthCancelledError(err)).toBe(true);
    }
  });

  it('normalizes bridge URLs and validates Google redirect_uri constraints', () => {
    expect(
      resolveOAuthBridgeUrl('https://demo.trycloudflare.com/'),
    ).toBe('https://demo.trycloudflare.com/api/v1/auth/oauth/bridge');

    expect(
      resolveOAuthBridgeUrl('https://demo.trycloudflare.com/api/v1'),
    ).toBe('https://demo.trycloudflare.com/api/v1/auth/oauth/bridge');

    expect(
      resolveOAuthBridgeUrl(
        'https://demo.trycloudflare.com/api/v1/auth/oauth/bridge',
      ),
    ).toBe('https://demo.trycloudflare.com/api/v1/auth/oauth/bridge');

    expect(
      resolveOAuthBridgeUrl('', 'http://localhost:3000/api/v1'),
    ).toBe('http://localhost:3000/api/v1/auth/oauth/bridge');

    expect(
      isValidGoogleRedirectUri(
        'https://demo.trycloudflare.com/api/v1/auth/oauth/bridge',
      ),
    ).toBe(true);
    expect(
      isValidGoogleRedirectUri('http://localhost:3000/api/v1/auth/oauth/bridge'),
    ).toBe(true);
    expect(
      isValidGoogleRedirectUri(
        'http://192.168.1.7:3000/api/v1/auth/oauth/bridge',
      ),
    ).toBe(false);
  });

  it('reconstructs callback URL from Expo Router search params for deep-link fallback', () => {
    const state = encodeBase64Url(
      JSON.stringify({
        returnUrl: 'exp://192.168.1.7:8082/--/oauth-callback',
        nonce: 'deep-nonce-7',
      }),
    );

    const rebuilt = reconstructCallbackUrlFromParams({
      access_token: 'ya29.from_router_params',
      state,
    });

    expect(rebuilt).toBeTruthy();
    expect(parseGoogleBridgeCallbackUrl(rebuilt!, 'deep-nonce-7')).toEqual({
      accessToken: 'ya29.from_router_params',
      idToken: undefined,
    });

    expect(reconstructCallbackUrlFromParams({})).toBeNull();
  });
});
