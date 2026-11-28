import * as Linking from 'expo-linking';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { extractErrorMessage } from '@/api/axios.client';
import { linkGoogleApi, loginWithGoogleApi } from '@/api/endpoints/auth.api';
import { setStoredTokens } from '@/storage/tokenStorage';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import {
  clearPendingGoogleOAuth,
  getPendingGoogleOAuth,
  isGoogleAuthCancelledError,
  isNonceAlreadyConsumed,
  notifyGoogleOAuthCallbackUrl,
  parseGoogleBridgeCallbackUrl,
  reconstructCallbackUrlFromParams,
} from '@/utils/googleAuth';

WebBrowser.maybeCompleteAuthSession();

export default function OAuthCallbackScreen() {
  const router = useRouter();
  const colors = useAppTheme();
  const params = useLocalSearchParams();
  const linkingUrl = Linking.useURL();
  const { isAuthenticated, user, setSession, updateUserState } = useAuthStore();
  const handledRef = useRef(false);

  useEffect(() => {
    WebBrowser.maybeCompleteAuthSession();
    if (handledRef.current) return;

    const candidateUrl =
      (linkingUrl &&
      (linkingUrl.includes('access_token=') ||
        linkingUrl.includes('id_token=') ||
        linkingUrl.includes('error='))
        ? linkingUrl
        : null) ??
      reconstructCallbackUrlFromParams(
        params as Record<string, string | string[] | undefined>,
      );

    if (!candidateUrl) {
      const timer = setTimeout(() => {
        if (isAuthenticated) {
          router.replace(
            user?.role === 'ADMIN'
              ? ('/admin' as Href)
              : user?.role === 'DELIVERY'
                ? '/(delivery)'
                : '/(client)',
          );
        } else {
          router.replace('/(auth)/login');
        }
      }, 450);
      return () => clearTimeout(timer);
    }

    handledRef.current = true;

    // 1) Si `requestGoogleAuthNative` sigue activo esperando, entrégale la URL directamente
    const deliveredToWaiter = notifyGoogleOAuthCallbackUrl(candidateUrl);
    if (deliveredToWaiter) {
      return;
    }

    // 2) Si Expo Go / Android recargó la ruta o `openAuthSessionAsync` cerró antes,
    //    completamos la autenticación aquí mismo validando el nonce guardado.
    void (async () => {
      try {
        const pending = await getPendingGoogleOAuth();
        if (!pending) {
          if (isAuthenticated) {
            router.replace(
              user?.role === 'ADMIN'
                ? ('/admin' as Href)
                : user?.role === 'DELIVERY'
                  ? '/(delivery)'
                  : '/(client)',
            );
          } else {
            router.replace('/(auth)/login');
          }
          return;
        }

        if (isNonceAlreadyConsumed(pending.nonce)) {
          return;
        }

        const credentials = parseGoogleBridgeCallbackUrl(
          candidateUrl,
          pending.nonce,
        );
        await clearPendingGoogleOAuth(pending.nonce);

        if (pending.mode === 'link') {
          const linked = await linkGoogleApi(credentials);
          updateUserState(linked.user);
          toast.success('Cuenta de Google vinculada', {
            description: 'Ahora también puedes iniciar sesión con Google.',
          });
          router.replace('/(client)/profile');
          return;
        }

        const response = await loginWithGoogleApi(credentials);
        await setStoredTokens({
          accessToken: response.access_token,
          refreshToken: response.refresh_token,
        });
        await setSession(
          {
            access_token: response.access_token,
            refresh_token: response.refresh_token,
          },
          response.user,
        );

        if (response.isNewUser) {
          toast.success(`¡Bienvenido a DeliveryPro, ${response.user.name}!`, {
            description: !response.user.phone?.trim()
              ? 'Registra tu número de celular desde Perfil o en el checkout antes de pedir.'
              : 'Tu cuenta fue creada y verificada automáticamente con Google.',
          });
        } else if (response.linkedExistingAccount) {
          toast.success('¡Google vinculado a tu cuenta!', {
            description: `Sesión iniciada como ${response.user.name}.`,
          });
        } else {
          toast.success(`¡Bienvenido de nuevo, ${response.user.name}!`, {
            description: !response.user.phone?.trim()
              ? 'Recuerda registrar tu número de celular antes de confirmar un pedido.'
              : 'Sesión iniciada con Google.',
          });
        }

        router.replace(
          response.user.role === 'ADMIN'
            ? ('/admin' as Href)
            : response.user.role === 'DELIVERY'
              ? '/(delivery)'
              : '/(client)',
        );
      } catch (error) {
        if (isGoogleAuthCancelledError(error)) {
          toast.info('Inicio de sesión cancelado');
        } else {
          toast.error('No se pudo completar el inicio de sesión con Google', {
            description: extractErrorMessage(error),
          });
        }
        router.replace('/(auth)/login');
      }
    })();
  }, [
    isAuthenticated,
    linkingUrl,
    params,
    router,
    setSession,
    updateUserState,
    user?.role,
  ]);

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[styles.title, { color: colors.text }]}>
        Completando inicio de sesión con Google...
      </Text>
      <Text style={[styles.sub, { color: colors.textSecondary }]}>
        Validando tu cuenta en DeliveryPro
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  title: {
    fontFamily: FONTS.headingSemi,
    fontSize: 17,
    textAlign: 'center',
  },
  sub: {
    fontFamily: FONTS.sans,
    fontSize: 13.5,
    textAlign: 'center',
  },
});
