import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bike,
  CheckCircle2,
  MailCheck,
  Phone,
  Search,
  Shield,
  Users as UsersIcon,
  X,
  XCircle,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { extractErrorMessage } from '@/api/axios.client';
import {
  getDeliveryProfilesAdminApi,
  reviewDeliveryProfileAdminApi,
} from '@/api/endpoints/delivery.api';
import { changeUserRoleApi, getAllUsersApi } from '@/api/endpoints/users.api';
import { Badge, RoleBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAuthStore } from '@/store/useAuthStore';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { UserRole } from '@/types/api.types';
import type { DeliveryProfileUserPopulated } from '@/types/delivery.types';

type UsersTabKey = 'ALL' | 'RIDER_REQUESTS' | 'CLIENT' | 'DELIVERY' | 'ADMIN';

const ROLES: UserRole[] = ['CLIENT', 'DELIVERY', 'ADMIN'];

export default function AdminUsersScreen() {
  const colors = useAppTheme();
  const queryClient = useQueryClient();
  const currentUserId = useAuthStore((s) => s.user?._id);

  const [tab, setTab] = useState<UsersTabKey>('ALL');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const {
    data: usersRes,
    isLoading: loadingUsers,
    isRefetching: refetchingUsers,
    refetch: refetchUsers,
  } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => getAllUsersApi({ limit: 100 }),
  });

  const {
    data: riderProfiles = [],
    isLoading: loadingProfiles,
    isRefetching: refetchingProfiles,
    refetch: refetchProfiles,
  } = useQuery({
    queryKey: ['admin-delivery-profiles'],
    queryFn: () => getDeliveryProfilesAdminApi(),
  });

  const pendingProfiles = useMemo(
    () => riderProfiles.filter((p) => p.status === 'PENDING'),
    [riderProfiles],
  );

  const filteredUsers = useMemo(() => {
    const list = usersRes?.data ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((u) => {
      if (tab === 'CLIENT' || tab === 'DELIVERY' || tab === 'ADMIN') {
        if (u.role !== tab) return false;
      }
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [search, tab, usersRes?.data]);

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: UserRole }) =>
      changeUserRoleApi(userId, role),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      toast.success(`Rol de ${updated.name} actualizado a ${updated.role}`);
    },
    onError: (err) => {
      toast.error('No se pudo cambiar el rol', {
        description: extractErrorMessage(err),
      });
    },
    onSettled: () => setBusyId(null),
  });

  const reviewMutation = useMutation({
    mutationFn: ({
      profileId,
      status,
    }: {
      profileId: string;
      status: 'APPROVED' | 'REJECTED';
    }) =>
      reviewDeliveryProfileAdminApi(profileId, {
        status,
        ...(status === 'REJECTED'
          ? { rejectionReason: 'Solicitud no aprobada por el administrador.' }
          : {}),
      }),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin-delivery-profiles'],
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      toast.success(
        vars.status === 'APPROVED'
          ? 'Repartidor aprobado y activado'
          : 'Solicitud rechazada',
      );
    },
    onError: (err) => {
      toast.error('No se pudo revisar la solicitud', {
        description: extractErrorMessage(err),
      });
    },
    onSettled: () => setBusyId(null),
  });

  const tabs: { key: UsersTabKey; label: string }[] = [
    { key: 'ALL', label: `Todos (${usersRes?.data?.length ?? 0})` },
    {
      key: 'RIDER_REQUESTS',
      label: `Solicitudes Rider (${pendingProfiles.length})`,
    },
    { key: 'CLIENT', label: 'Clientes' },
    { key: 'DELIVERY', label: 'Repartidores' },
    { key: 'ADMIN', label: 'Admins' },
  ];

  const handleRefresh = () => {
    void refetchUsers();
    void refetchProfiles();
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refetchingUsers || refetchingProfiles}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={styles.scrollContent}
      >
        <View>
          <Text style={[styles.screenTitle, { color: colors.text }]}>
            Usuarios y Repartidores
          </Text>
          <Text style={[styles.screenSub, { color: colors.textSecondary }]}>
            Gestiona roles y aprueba solicitudes de repartidores
          </Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={[
                  styles.tabPill,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.borderStrong,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.tabText,
                    { color: active ? '#FFFFFF' : colors.text },
                  ]}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {tab !== 'RIDER_REQUESTS' ? (
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
              },
            ]}
          >
            <Search size={16} color={colors.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar por nombre, correo o celular..."
              placeholderTextColor={colors.textMuted}
              style={[styles.searchInput, { color: colors.text }]}
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <X size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {tab === 'RIDER_REQUESTS' ? (
          loadingProfiles ? (
            <View style={styles.listStack}>
              {[1, 2].map((k) => (
                <Skeleton key={k} height={140} borderRadius={18} />
              ))}
            </View>
          ) : pendingProfiles.length === 0 ? (
            <EmptyState
              icon={Bike}
              title="Sin solicitudes pendientes"
              description="Cuando un cliente se postule como repartidor aparecerá aquí para que lo apruebes o rechaces."
            />
          ) : (
            <View style={styles.listStack}>
              {pendingProfiles.map((profile) => {
                const u =
                  typeof profile.userId === 'object' && profile.userId !== null
                    ? (profile.userId as DeliveryProfileUserPopulated)
                    : null;
                const isBusy =
                  reviewMutation.isPending && busyId === profile._id;

                return (
                  <View
                    key={profile._id}
                    style={[
                      styles.card,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.warningBorder,
                      },
                    ]}
                  >
                    <View style={styles.userRow}>
                      <View
                        style={[
                          styles.avatarFallback,
                          { backgroundColor: colors.secondary },
                        ]}
                      >
                        <Bike size={19} color="#FFFFFF" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.userName, { color: colors.text }]}>
                          {u?.name || 'Solicitante'}
                        </Text>
                        <Text
                          style={[
                            styles.userEmail,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {u?.email || ''}
                        </Text>
                        <Text
                          style={[
                            styles.vehicleMeta,
                            { color: colors.primaryText },
                          ]}
                        >
                          Vehículo: {profile.vehicleType}
                          {profile.plate || profile.licensePlate
                            ? ` · Placa ${profile.plate || profile.licensePlate}`
                            : ''}
                        </Text>
                      </View>
                      <Badge variant="warning">Pendiente</Badge>
                    </View>

                    <View style={styles.reviewBtns}>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="Aprobar"
                          variant="primary"
                          size="sm"
                          fullWidth
                          loading={isBusy}
                          leftIcon={
                            <CheckCircle2 size={14} color="#FFFFFF" />
                          }
                          onPress={() => {
                            setBusyId(profile._id);
                            reviewMutation.mutate({
                              profileId: profile._id,
                              status: 'APPROVED',
                            });
                          }}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          title="Rechazar"
                          variant="outline"
                          size="sm"
                          fullWidth
                          disabled={isBusy}
                          leftIcon={<XCircle size={14} color={colors.danger} />}
                          textStyle={{ color: colors.danger }}
                          onPress={() => {
                            setBusyId(profile._id);
                            reviewMutation.mutate({
                              profileId: profile._id,
                              status: 'REJECTED',
                            });
                          }}
                        />
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )
        ) : loadingUsers ? (
          <View style={styles.listStack}>
            {[1, 2, 3].map((k) => (
              <Skeleton key={k} height={110} borderRadius={18} />
            ))}
          </View>
        ) : filteredUsers.length === 0 ? (
          <EmptyState
            icon={UsersIcon}
            title="No se encontraron usuarios"
            description="Prueba con otro término de búsqueda o cambia el filtro de rol."
          />
        ) : (
          <View style={styles.listStack}>
            {filteredUsers.map((u) => {
              const initials = u.name
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();
              const isSelf = u._id === currentUserId;
              const isBusy = roleMutation.isPending && busyId === u._id;

              return (
                <View
                  key={u._id}
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.userRow}>
                    {u.avatarUrl ? (
                      <Image
                        source={{ uri: u.avatarUrl }}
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

                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.nameLine}>
                        <Text
                          numberOfLines={1}
                          style={[styles.userName, { color: colors.text }]}
                        >
                          {u.name}
                        </Text>
                        <RoleBadge role={u.role} />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.userEmail,
                          { color: colors.textSecondary },
                        ]}
                      >
                        {u.email}
                      </Text>

                      <View style={styles.metaBadges}>
                        {u.phone ? (
                          <View style={styles.inlineMeta}>
                            <Phone size={11} color={colors.textMuted} />
                            <Text
                              style={[
                                styles.metaSmall,
                                { color: colors.textMuted },
                              ]}
                            >
                              {u.phone}
                            </Text>
                          </View>
                        ) : null}
                        {u.isEmailVerified ? (
                          <View style={styles.inlineMeta}>
                            <MailCheck size={11} color={colors.success} />
                            <Text
                              style={[
                                styles.metaSmall,
                                { color: colors.success },
                              ]}
                            >
                              Verificado
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </View>

                  {!isSelf ? (
                    <View
                      style={[
                        styles.roleBar,
                        { borderTopColor: colors.border },
                      ]}
                    >
                      <View style={styles.roleLabelWrap}>
                        <Shield size={12} color={colors.textMuted} />
                        <Text
                          style={[
                            styles.roleLabel,
                            { color: colors.textMuted },
                          ]}
                        >
                          Rol:
                        </Text>
                      </View>
                      <View style={styles.roleChips}>
                        {ROLES.map((r) => {
                          const active = u.role === r;
                          return (
                            <Pressable
                              key={r}
                              disabled={active || isBusy}
                              onPress={() => {
                                setBusyId(u._id);
                                roleMutation.mutate({
                                  userId: u._id,
                                  role: r,
                                });
                              }}
                              style={[
                                styles.roleChip,
                                {
                                  backgroundColor: active
                                    ? colors.primarySoft
                                    : colors.surfaceMuted,
                                  borderColor: active
                                    ? colors.primary
                                    : colors.borderStrong,
                                  opacity: isBusy ? 0.5 : 1,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.roleChipText,
                                  {
                                    color: active
                                      ? colors.primaryText
                                      : colors.textSecondary,
                                  },
                                ]}
                              >
                                {r}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 12,
  },
  screenTitle: { fontFamily: FONTS.heading, fontSize: 20 },
  screenSub: { fontFamily: FONTS.sans, fontSize: 12.5, marginTop: 1 },
  tabsRow: { gap: 8, paddingRight: 8 },
  tabPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  tabText: { fontFamily: FONTS.sansSemi, fontSize: 12.5 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  searchInput: { flex: 1, fontFamily: FONTS.sans, fontSize: 14 },
  listStack: { gap: 10 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 10,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  avatarImg: {
    width: 44,
    height: 44,
    borderRadius: 999,
  },
  avatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: '#FFFFFF',
    fontFamily: FONTS.heading,
    fontSize: 16,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  userName: { fontFamily: FONTS.headingSemi, fontSize: 14.5, flex: 1 },
  userEmail: { fontFamily: FONTS.sans, fontSize: 12 },
  vehicleMeta: { fontFamily: FONTS.sansBold, fontSize: 12, marginTop: 2 },
  metaBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 3 },
  inlineMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaSmall: { fontFamily: FONTS.sansMedium, fontSize: 11.5 },
  roleBar: {
    borderTopWidth: 1,
    paddingTop: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  roleLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  roleLabel: { fontFamily: FONTS.sansSemi, fontSize: 11.5 },
  roleChips: { flexDirection: 'row', gap: 6 },
  roleChip: {
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  roleChipText: { fontFamily: FONTS.sansBold, fontSize: 11 },
  reviewBtns: { flexDirection: 'row', gap: 8 },
});
