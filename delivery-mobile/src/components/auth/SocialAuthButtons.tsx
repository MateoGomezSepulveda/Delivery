import * as Haptics from 'expo-haptics';
import { type Href, useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { extractErrorMessage } from '@/api/axios.client';
import { loginWithGoogleApi } from '@/api/endpoints/auth.api';
import { setStoredTokens } from '@/storage/tokenStorage';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { SocialAuthResponse } from '@/types/auth.types';
import {
  isGoogleAuthCancelledError,
  requestGoogleAuth,
} from '@/utils/googleAuth';

export function GoogleBrandIcon({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <Path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <Path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <Path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </Svg>
  );
}

interface SocialAuthButtonsProps {
  disabled?: boolean;
  mode?: 'login' | 'register';
}

export function SocialAuthButtons({
  disabled = false,
  mode = 'login',
}: SocialAuthButtonsProps) {
  const router = useRouter();
  const colors = useAppTheme();
  const setSession = useAuthStore((s) => s.setSession);
  const [isLoading, setIsLoading] = useState(false);

  const finishSocialSession = async (response: SocialAuthResponse) => {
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

    if (response.user.role === 'ADMIN') {
      router.replace('/admin' as Href);
    } else if (response.user.role === 'DELIVERY') {
      router.replace('/(delivery)');
    } else {
      router.replace('/(client)');
    }
  };

  const handleGooglePress = async () => {
    if (disabled || isLoading) return;

    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
        () => undefined,
      );
    }

    setIsLoading(true);
    try {
      const credentials = await requestGoogleAuth('login');
      const response = await loginWithGoogleApi(credentials);
      await finishSocialSession(response);
    } catch (error) {
      if (isGoogleAuthCancelledError(error)) {
        toast.info('Inicio de sesión cancelado', {
          description:
            error instanceof Error
              ? error.message
              : 'Cerraste la ventana de Google antes de continuar.',
        });
      } else {
        toast.error('No se pudo iniciar sesión con Google', {
          description: extractErrorMessage(error),
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const isBusy = disabled || isLoading;
  const label =
    mode === 'register' ? 'Registrarse con Google' : 'Continuar con Google';

  return (
    <View style={styles.container}>
      <View style={styles.dividerRow} accessibilityRole="none">
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        <Text style={[styles.dividerText, { color: colors.textMuted }]}>
          o continúa con
        </Text>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: isBusy, busy: isLoading }}
        disabled={isBusy}
        onPress={() => void handleGooglePress()}
        style={({ pressed }) => [
          styles.googleButton,
          {
            backgroundColor: colors.isDark ? colors.surfaceMuted : '#FFFFFF',
            borderColor: colors.borderStrong,
            opacity: isBusy ? 0.6 : pressed ? 0.88 : 1,
          },
        ]}
      >
        {isLoading ? (
          <ActivityIndicator size="small" color={colors.text} />
        ) : (
          <GoogleBrandIcon size={20} />
        )}
        <Text style={[styles.googleText, { color: colors.text }]}>{label}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12,
  },
  googleButton: {
    minHeight: 50,
    borderRadius: 16,
    borderWidth: 1.2,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    shadowColor: '#0F172A',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  googleText: {
    fontFamily: FONTS.sansSemi,
    fontSize: 15,
  },
});
