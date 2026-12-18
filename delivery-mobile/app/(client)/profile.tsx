import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { type Href, useRouter } from 'expo-router';
import {
  Bike,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  Lock,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  UserPlus,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { extractErrorMessage } from '@/api/axios.client';
import {
  linkGoogleApi,
  refreshTokensApi,
  resendVerificationApi,
  unlinkProviderApi,
} from '@/api/endpoints/auth.api';
import {
  createDeliveryProfileApi,
  getDeliveryConfigApi,
  getDeliveryProfileApi,
} from '@/api/endpoints/delivery.api';
import { uploadImageToS3Api } from '@/api/endpoints/uploads.api';
import { updateUserApi } from '@/api/endpoints/users.api';
import {
  GoogleBrandIcon,
  SocialAuthButtons,
} from '@/components/auth/SocialAuthButtons';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useRiderDiscountQuota } from '@/hooks/useRiderDiscountQuota';
import { getStoredTokens } from '@/storage/tokenStorage';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { VehicleType } from '@/types/delivery.types';
import {
  isGoogleAuthCancelledError,
  requestGoogleAuth,
} from '@/utils/googleAuth';
import { validatePhoneNumber } from '@/utils/phone';

const VEHICLES: { value: VehicleType; label: string }[] = [
  { value: 'MOTO', label: 'Motocicleta' },
  { value: 'BICYCLE', label: 'Bicicleta' },
  { value: 'CAR', label: 'Automóvil' },
];

export default function ProfileScreen() {
  const router = useRouter();
  const colors = useAppTheme();
  const queryClient = useQueryClient();
  const { user, isAuthenticated, setSession, updateUserState, logout } =
    useAuthStore();

  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [vehicleType, setVehicleType] = useState<VehicleType>('MOTO');
  const [plate, setPlate] = useState('');
  const [applyingRider, setApplyingRider] = useState(false);
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [googleLinkBusy, setGoogleLinkBusy] = useState(false);

  useEffect(() => {
    setName(user?.name ?? '');
    setPhone(user?.phone ?? '');
  }, [user?._id, user?.name, user?.phone]);

  const { data: deliveryConfig } = useQuery({
    queryKey: ['delivery-config'],
    queryFn: async () => {
      try {
        return await getDeliveryConfigApi();
      } catch {
        return { applicationsEnabled: false };
      }
    },
    enabled: Boolean(isAuthenticated && user?.role === 'CLIENT'),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const riderApplicationsEnabled = Boolean(
    deliveryConfig?.applicationsEnabled ??
      process.env.EXPO_PUBLIC_RIDER_APPLICATIONS_ENABLED === 'true',
  );

  const { data: deliveryProfile, refetch: refetchDeliveryProfile } = useQuery({
    queryKey: ['delivery-profile', user?._id],
    queryFn: async () => {
      try {
        return await getDeliveryProfileApi();
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response
          ?.status;
        if (status === 404) return null;
        throw err;
      }
    },
    enabled: Boolean(
      isAuthenticated &&
        user &&
        user.role !== 'ADMIN' &&
        (user.role === 'DELIVERY' || riderApplicationsEnabled),
    ),
    retry: false,
  });

  const { data: riderQuota } = useRiderDiscountQuota();

  if (!isAuthenticated || !user) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.bg }}
        contentContainerStyle={styles.guestContent}
      >
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View
            style={[styles.guestIcon, { backgroundColor: colors.primarySoft }]}
          >
            <UserIcon size={28} color={colors.primary} strokeWidth={2.1} />
          </View>
          <Text style={[styles.guestTitle, { color: colors.text }]}>
            Tu Cuenta DeliveryPro
          </Text>
          <Text style={[styles.guestSub, { color: colors.textSecondary }]}>
            Inicia sesión o regístrate para pedir a domicilio y guardar tus
            direcciones favoritas.
          </Text>

          <Button
            title="Iniciar Sesión"
            size="lg"
            fullWidth
            leftIcon={<LogIn size={18} color="#FFFFFF" strokeWidth={2.2} />}
            onPress={() => router.push('/(auth)/login')}
          />
          <Button
            title="Crear Cuenta Nueva"
            size="lg"
            variant="outline"
            fullWidth
            leftIcon={
              <UserPlus size={18} color={colors.text} strokeWidth={2} />
            }
            onPress={() => router.push('/(auth)/register')}
          />

          <SocialAuthButtons mode="login" />
        </View>
      </ScrollView>
    );
  }

  const handlePickAvatar = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast.warning('Permiso requerido para elegir una foto de tu galería');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.55,
        base64: true,
      });

      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];

      setUploadingAvatar(true);
      const dataUrlFallback = asset.base64
        ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
        : undefined;

      let finalAvatarUrl = dataUrlFallback;
      try {
        const uploaded = await uploadImageToS3Api(
          {
            uri: asset.uri,
            fileName: asset.fileName,
            mimeType: asset.mimeType,
            fileSize: asset.fileSize,
          },
          'avatars',
        );
        // Igual que en Web: priorizamos DataURL compacto para evitar 403 si S3 es privado
        finalAvatarUrl = dataUrlFallback || uploaded.url;
      } catch {
        if (!dataUrlFallback) {
          throw new Error('No se pudo subir la imagen');
        }
      }

      const updated = await updateUserApi(user._id, {
        avatarUrl: finalAvatarUrl,
      });
      updateUserState({ avatarUrl: updated.avatarUrl || finalAvatarUrl });
      toast.success('¡Foto de perfil actualizada!');
    } catch (error) {
      toast.error('No se pudo cambiar la foto', {
        description: extractErrorMessage(error),
      });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!name.trim()) {
      toast.warning('El nombre no puede estar vacío');
      return;
    }
    if (phone.trim()) {
      const phoneErr = validatePhoneNumber(phone);
      if (phoneErr) {
        toast.warning(phoneErr);
        return;
      }
    }
    if (newPassword && newPassword.length < 6) {
      toast.warning('La nueva contraseña debe tener mínimo 6 caracteres');
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await updateUserApi(user._id, {
        name: name.trim(),
        phone: phone.trim() || undefined,
        password: newPassword ? newPassword : undefined,
      });
      updateUserState({
        name: updated.name,
        phone: updated.phone,
        authProviders: updated.authProviders ?? user.authProviders,
      });
      setNewPassword('');
      toast.success('Datos actualizados correctamente');
    } catch (error) {
      toast.error('No se pudo guardar el perfil', {
        description: extractErrorMessage(error),
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const rotateToDeliverySession = async () => {
    const { refreshToken } = await getStoredTokens();
    if (refreshToken) {
      const rotated = await refreshTokensApi(refreshToken);
      await setSession(rotated, { ...user, role: 'DELIVERY' });
    } else {
      updateUserState({ role: 'DELIVERY' });
    }
  };

  const handleApplyAsRider = async () => {
    const cleanPhone = (phone.trim() || user.phone || '').trim();
    const phoneErr = validatePhoneNumber(cleanPhone);
    if (phoneErr) {
      toast.warning(phoneErr);
      return;
    }

    setApplyingRider(true);
    try {
      const cleanPlate = plate.trim().toUpperCase() || undefined;
      const created = await createDeliveryProfileApi({
        vehicleType,
        plate: cleanPlate,
        licensePlate: cleanPlate,
        phone: cleanPhone,
      });
      queryClient.setQueryData(['delivery-profile', user._id], created);

      if (created.status === 'APPROVED') {
        await rotateToDeliverySession();
        toast.success('¡Ya eres Socio Repartidor!');
      } else {
        toast.success('Solicitud enviada para aprobación del Administrador');
      }
    } catch (error) {
      toast.error('No se pudo enviar la postulación', {
        description: extractErrorMessage(error),
      });
    } finally {
      setApplyingRider(false);
    }
  };

  const handleCheckApproval = async () => {
    setCheckingApproval(true);
    try {
      const { data: fresh } = await refetchDeliveryProfile();
      if (fresh?.status === 'APPROVED') {
        await rotateToDeliverySession();
        toast.success('¡Solicitud aprobada! Ya puedes abrir el Portal Rider');
      } else if (fresh?.status === 'REJECTED') {
        toast.warning(
          fresh.rejectionReason || 'Tu solicitud fue rechazada por el admin.',
        );
      } else {
        toast.info('Tu solicitud aún está pendiente de revisión.');
      }
    } catch (error) {
      toast.error('No pudimos verificar el estado', {
        description: extractErrorMessage(error),
      });
    } finally {
      setCheckingApproval(false);
    }
  };

  const providers = user.authProviders ?? ['local'];
  const hasGoogleLinked = Boolean(
    user.googleId || providers.includes('google'),
  );
  const canUnlinkGoogle = hasGoogleLinked && providers.length > 1;

  const handleLinkGoogle = async () => {
    setGoogleLinkBusy(true);
    try {
      const credentials = await requestGoogleAuth('link');
      const res = await linkGoogleApi(credentials);
      updateUserState(res.user);
      toast.success('Cuenta de Google vinculada', {
        description: 'Ahora también puedes iniciar sesión con Google.',
      });
    } catch (error) {
      if (isGoogleAuthCancelledError(error)) {
        toast.info('Vinculación cancelada');
      } else {
        toast.error('No se pudo vincular Google', {
          description: extractErrorMessage(error),
        });
      }
    } finally {
      setGoogleLinkBusy(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setGoogleLinkBusy(true);
    try {
      const res = await unlinkProviderApi('google');
      updateUserState(res.user);
      toast.success('Cuenta de Google desvinculada');
    } catch (error) {
      toast.error('No se pudo desvincular Google', {
        description: extractErrorMessage(error),
      });
    } finally {
      setGoogleLinkBusy(false);
    }
  };

  const initials = user.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        {/* Cabecera de Usuario + Avatar S3 */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.profileRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cambiar foto de perfil"
              onPress={() => void handlePickAvatar()}
              style={styles.avatarWrap}
            >
              {user.avatarUrl ? (
                <Image
                  source={{ uri: user.avatarUrl }}
                  style={styles.avatarImg}
                />
              ) : (
                <View
                  style={[
                    styles.avatarFallback,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Text style={styles.avatarInitials}>{initials}</Text>
                </View>
              )}

              <View
                style={[styles.cameraBadge, { backgroundColor: colors.text }]}
              >
                <Camera size={12} color={colors.surface} strokeWidth={2.2} />
              </View>
            </Pressable>

            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.userName, { color: colors.text }]}>
                {user.name}
              </Text>
              <Text style={[styles.userEmail, { color: colors.textSecondary }]}>
                {user.email}
              </Text>

              <View style={styles.badgesRow}>
                <RoleBadge role={user.role} />
                {user.isEmailVerified ? (
                  <Badge variant="success" icon={ShieldCheck}>
                    Verificado
                  </Badge>
                ) : (
                  <Pressable
                    onPress={async () => {
                      try {
                        await resendVerificationApi({ email: user.email });
                        router.push({
                          pathname: '/(auth)/verify-email',
                          params: { email: user.email, channel: 'email' },
                        });
                      } catch (err) {
                        toast.error(extractErrorMessage(err));
                      }
                    }}
                  >
                    <Badge variant="warning" icon={MailCheck}>
                      Verificar correo
                    </Badge>
                  </Pressable>
                )}
              </View>
            </View>
          </View>

          {uploadingAvatar ? (
            <Text style={[styles.uploadingHint, { color: colors.primary }]}>
              Subiendo y optimizando foto de perfil...
            </Text>
          ) : null}
        </View>

        {/* Acceso Rápido Panel Admin o Programa de Socios Mensajeros */}
        {user.role === 'ADMIN' ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.primaryBorder,
              },
            ]}
          >
            <View style={styles.riderHead}>
              <ShieldCheck size={20} color={colors.primary} strokeWidth={2.2} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Panel Administrativo Activo
              </Text>
            </View>
            <Text style={[styles.riderSub, { color: colors.textSecondary }]}>
              Confirma pedidos, gestiona productos, categorías, cupones y
              solicitudes de repartidores desde tu celular.
            </Text>
            <Button
              title="Entrar al Panel Admin"
              variant="primary"
              size="md"
              fullWidth
              leftIcon={<ShieldCheck size={17} color="#FFFFFF" strokeWidth={2.2} />}
              onPress={() => router.push('/admin' as Href)}
            />
          </View>
        ) : user.role === 'DELIVERY' ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.secondarySoft,
                borderColor: colors.secondaryBorder,
              },
            ]}
          >
            <View style={styles.riderHead}>
              <Bike size={20} color={colors.secondary} strokeWidth={2.2} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Portal de Socio Repartidor Activo
              </Text>
            </View>
            <Text style={[styles.riderSub, { color: colors.textSecondary }]}>
              Tienes {riderQuota?.remaining ?? 4} de{' '}
              {riderQuota?.monthlyLimit ?? 4} pedidos con -10% de descuento este
              mes, además de acceso completo a entregas.
            </Text>
            <Button
              title="Entrar al Portal Repartidor"
              variant="secondary"
              size="md"
              fullWidth
              leftIcon={<Bike size={17} color="#FFFFFF" strokeWidth={2.2} />}
              onPress={() => router.push('/(delivery)')}
            />
          </View>
        ) : user.role === 'CLIENT' && !riderApplicationsEnabled ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.riderHead}>
              <Lock size={18} color={colors.textMuted} strokeWidth={2.2} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                ¿Quieres repartir con DeliveryPro?
              </Text>
              <Badge variant="neutral">Próximamente</Badge>
            </View>
            <Text style={[styles.riderSub, { color: colors.textSecondary }]}>
              Las postulaciones para repartidores están temporalmente cerradas
              mientras despachamos con nuestro equipo propio. Pronto abriremos
              convocatorias.
            </Text>
            <Button
              title="Postularme como Repartidor · Próximamente"
              size="md"
              variant="outline"
              fullWidth
              disabled
              leftIcon={
                <Lock size={15} color={colors.textMuted} strokeWidth={2.1} />
              }
              onPress={() => undefined}
            />
          </View>
        ) : deliveryProfile?.status === 'PENDING' ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: colors.warningSoft,
                borderColor: colors.warningBorder,
              },
            ]}
          >
            <View style={styles.riderHead}>
              <Clock size={19} color={colors.warning} strokeWidth={2.2} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Postulación de Repartidor en Revisión
              </Text>
            </View>
            <Text style={[styles.riderSub, { color: colors.textSecondary }]}>
              Un administrador está revisando tu vehículo (
              {deliveryProfile.vehicleType}). Si ya te aprobaron, pulsa abajo
              para activar tu Portal Rider al instante.
            </Text>
            <Button
              title="Verificar Aprobación"
              size="md"
              variant="outline"
              fullWidth
              loading={checkingApproval}
              leftIcon={
                <RefreshCw size={15} color={colors.text} strokeWidth={2.1} />
              }
              onPress={() => void handleCheckApproval()}
            />
          </View>
        ) : user.role === 'CLIENT' ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.riderHead}>
              <Bike size={19} color={colors.primary} strokeWidth={2.2} />
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                ¿Quieres repartir con DeliveryPro?
              </Text>
            </View>
            <Text style={[styles.riderSub, { color: colors.textSecondary }]}>
              Gana el 100% de cada domicilio entregado y recibe 10% de descuento
              en 4 compras personales al mes.
            </Text>

            <View style={styles.vehicleRow}>
              {VEHICLES.map((v) => {
                const active = vehicleType === v.value;
                return (
                  <Pressable
                    key={v.value}
                    onPress={() => setVehicleType(v.value)}
                    style={[
                      styles.vehicleBtn,
                      {
                        backgroundColor: active
                          ? colors.primarySoft
                          : colors.surfaceMuted,
                        borderColor: active
                          ? colors.primary
                          : colors.borderStrong,
                      },
                    ]}
                  >
                    {v.value === 'CAR' ? (
                      <Car
                        size={16}
                        color={active ? colors.primary : colors.textSecondary}
                        strokeWidth={2}
                      />
                    ) : (
                      <Bike
                        size={16}
                        color={active ? colors.primary : colors.textSecondary}
                        strokeWidth={2}
                      />
                    )}
                    <Text
                      style={[
                        styles.vehicleLabel,
                        { color: active ? colors.primaryText : colors.text },
                      ]}
                    >
                      {v.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {vehicleType !== 'BICYCLE' ? (
              <Input
                label="Placa del vehículo"
                value={plate}
                onChangeText={(t) => setPlate(t.toUpperCase())}
                autoCapitalize="characters"
                placeholder="Ej. ABC12D"
              />
            ) : null}

            <Button
              title="Postularme como Repartidor"
              size="md"
              fullWidth
              loading={applyingRider}
              onPress={() => void handleApplyAsRider()}
            />
          </View>
        ) : null}

        {/* Formulario de Datos Personales */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Datos personales y seguridad
          </Text>

          <Input label="Nombre completo" value={name} onChangeText={setName} />

          <Input
            label="Celular de contacto"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="Ej. 300 123 4567"
          />

          <Input
            label="Cambiar contraseña (opcional)"
            value={newPassword}
            onChangeText={setNewPassword}
            isPassword
            placeholder="Dejar en blanco para mantener actual"
          />

          <Button
            title="Guardar Cambios"
            size="md"
            fullWidth
            loading={savingProfile}
            leftIcon={
              <CheckCircle2 size={17} color="#FFFFFF" strokeWidth={2.2} />
            }
            onPress={() => void handleSaveProfile()}
          />
        </View>

        {/* Cuentas Vinculadas (Google OAuth) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Cuentas vinculadas
          </Text>
          <View
            style={[
              styles.linkedRow,
              {
                backgroundColor: colors.surfaceMuted,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.linkedLeft}>
              <View
                style={[
                  styles.linkedIconBox,
                  {
                    backgroundColor: colors.isDark ? colors.surface : '#FFFFFF',
                    borderColor: colors.borderStrong,
                  },
                ]}
              >
                <GoogleBrandIcon size={20} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.linkedTitle, { color: colors.text }]}>
                  Google
                </Text>
                <Text
                  style={[styles.linkedSub, { color: colors.textSecondary }]}
                >
                  {hasGoogleLinked
                    ? canUnlinkGoogle
                      ? 'Conectada a tu cuenta'
                      : 'Único método activo (define contraseña para desvincular)'
                    : 'Inicia sesión rápido con un toque'}
                </Text>
              </View>
            </View>

            {hasGoogleLinked ? (
              <Button
                title="Desvincular"
                size="sm"
                variant="outline"
                disabled={!canUnlinkGoogle}
                loading={googleLinkBusy}
                onPress={() => void handleUnlinkGoogle()}
              />
            ) : (
              <Button
                title="Vincular"
                size="sm"
                variant="primary"
                loading={googleLinkBusy}
                onPress={() => void handleLinkGoogle()}
              />
            )}
          </View>
        </View>

        <Button
          title="Cerrar Sesión"
          variant="danger"
          size="lg"
          fullWidth
          leftIcon={<LogOut size={18} color="#FFFFFF" strokeWidth={2.2} />}
          onPress={async () => {
            await logout();
            queryClient.clear();
            toast.info('Sesión cerrada');
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  guestContent: {
    padding: 16,
    gap: 14,
  },
  guestIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  guestTitle: {
    fontFamily: FONTS.heading,
    fontSize: 21,
    textAlign: 'center',
  },
  guestSub: {
    fontFamily: FONTS.sans,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 4,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 32,
    gap: 14,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrap: {
    width: 72,
    height: 72,
    position: 'relative',
  },
  avatarImg: {
    width: 72,
    height: 72,
    borderRadius: 999,
  },
  avatarFallback: {
    width: 72,
    height: 72,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#FFFFFF',
    fontFamily: FONTS.heading,
    fontSize: 24,
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 26,
    height: 26,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userName: {
    fontFamily: FONTS.heading,
    fontSize: 18.5,
  },
  userEmail: {
    fontFamily: FONTS.sans,
    fontSize: 13,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  uploadingHint: {
    fontFamily: FONTS.sansSemi,
    fontSize: 12,
  },
  sectionTitle: {
    fontFamily: FONTS.headingSemi,
    fontSize: 16,
  },
  riderHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  riderSub: {
    fontFamily: FONTS.sans,
    fontSize: 13,
    lineHeight: 19,
  },
  vehicleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  vehicleBtn: {
    flex: 1,
    borderRadius: 13,
    borderWidth: 1.4,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 4,
  },
  vehicleLabel: {
    fontFamily: FONTS.sansSemi,
    fontSize: 11.5,
  },
  linkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  linkedLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  linkedIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkedTitle: {
    fontFamily: FONTS.sansBold,
    fontSize: 14,
  },
  linkedSub: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 1,
  },
});
