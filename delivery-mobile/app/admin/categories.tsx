import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FolderKanban,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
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
  createCategoryApi,
  deleteCategoryApi,
  getCategoriesApi,
  updateCategoryApi,
} from '@/api/endpoints/categories.api';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/store/useToastStore';
import { FONTS, useAppTheme } from '@/theme/colors';
import type { Category } from '@/types/catalog.types';

function confirmDelete(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    const g = globalThis as unknown as {
      window?: { confirm?: (msg: string) => boolean };
    };
    if (g.window?.confirm?.(`${title}\n\n${message}`)) {
      onConfirm();
    }
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'Eliminar', style: 'destructive', onPress: onConfirm },
  ]);
}

export default function AdminCategoriesScreen() {
  const colors = useAppTheme();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const { data, isLoading, isRefetching, refetch } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: () => getCategoriesApi({ limit: 100 }),
  });

  const categories = useMemo(() => {
    const list = data?.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description ?? '').toLowerCase().includes(q),
    );
  }, [data?.data, search]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-categories'] });
    void queryClient.invalidateQueries({ queryKey: ['categories'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-products'] });
    void queryClient.invalidateQueries({ queryKey: ['products'] });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
      };
      return editing
        ? updateCategoryApi(editing._id, payload)
        : createCategoryApi(payload);
    },
    onSuccess: () => {
      invalidateAll();
      setModalOpen(false);
      setEditing(null);
      setName('');
      setDescription('');
      toast.success(editing ? 'Categoría actualizada' : 'Categoría creada');
    },
    onError: (err) => {
      toast.error('No se pudo guardar la categoría', {
        description: extractErrorMessage(err),
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCategoryApi(id),
    onSuccess: () => {
      invalidateAll();
      toast.info('Categoría eliminada');
    },
    onError: (err) => {
      toast.error('No se pudo eliminar la categoría', {
        description: extractErrorMessage(err),
      });
    },
  });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description ?? '');
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!name.trim() || name.trim().length < 2) {
      toast.warning('El nombre debe tener al menos 2 caracteres');
      return;
    }
    saveMutation.mutate();
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.topRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.screenTitle, { color: colors.text }]}>
              Categorías ({categories.length})
            </Text>
            <Text style={[styles.screenSub, { color: colors.textSecondary }]}>
              Organiza tu catálogo de productos
            </Text>
          </View>
          <Button
            title="Nueva"
            size="sm"
            leftIcon={<Plus size={15} color="#FFFFFF" strokeWidth={2.4} />}
            onPress={openCreate}
          />
        </View>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.borderStrong },
          ]}
        >
          <Search size={16} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Buscar categoría..."
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
              <X size={16} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {isLoading ? (
          <View style={styles.listStack}>
            {[1, 2, 3].map((k) => (
              <Skeleton key={k} height={84} borderRadius={18} />
            ))}
          </View>
        ) : categories.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title="No hay categorías"
            description="Crea categorías para agrupar tus productos en el catálogo."
            actionLabel="Crear categoría"
            onAction={openCreate}
          />
        ) : (
          <View style={styles.listStack}>
            {categories.map((cat) => (
              <View
                key={cat._id}
                style={[
                  styles.card,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.catIcon,
                    { backgroundColor: colors.primarySoft },
                  ]}
                >
                  <FolderKanban
                    size={19}
                    color={colors.primary}
                    strokeWidth={2.1}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={[styles.catName, { color: colors.text }]}>
                    {cat.name}
                  </Text>
                  <Text
                    numberOfLines={2}
                    style={[styles.catDesc, { color: colors.textSecondary }]}
                  >
                    {cat.description || 'Sin descripción'}
                  </Text>
                </View>

                <View style={styles.cardActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Editar ${cat.name}`}
                    onPress={() => openEdit(cat)}
                    style={[
                      styles.iconBtn,
                      {
                        backgroundColor: colors.surfaceMuted,
                        borderColor: colors.borderStrong,
                      },
                    ]}
                  >
                    <Pencil size={15} color={colors.text} strokeWidth={2.1} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Eliminar ${cat.name}`}
                    onPress={() =>
                      confirmDelete(
                        'Eliminar categoría',
                        `¿Seguro que deseas eliminar "${cat.name}"?`,
                        () => deleteMutation.mutate(cat._id),
                      )
                    }
                    style={[
                      styles.iconBtn,
                      {
                        backgroundColor: colors.dangerSoft,
                        borderColor: colors.dangerBorder,
                      },
                    ]}
                  >
                    <Trash2 size={15} color={colors.danger} strokeWidth={2.1} />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Modal Crear / Editar Categoría */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable
            style={styles.modalDismiss}
            onPress={() => setModalOpen(false)}
          />
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {editing ? 'Editar Categoría' : 'Nueva Categoría'}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>

            <Input
              label="Nombre"
              value={name}
              onChangeText={setName}
              placeholder="Ej. Quesos y Charcutería"
            />

            <Input
              label="Descripción (opcional)"
              value={description}
              onChangeText={setDescription}
              placeholder="Descripción breve de la categoría"
              multiline
              numberOfLines={3}
            />

            <View style={styles.modalBtns}>
              <View style={{ flex: 1 }}>
                <Button
                  title="Cancelar"
                  variant="outline"
                  size="md"
                  fullWidth
                  onPress={() => setModalOpen(false)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  title={editing ? 'Guardar' : 'Crear'}
                  variant="primary"
                  size="md"
                  fullWidth
                  loading={saveMutation.isPending}
                  onPress={handleSave}
                />
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  screenTitle: { fontFamily: FONTS.heading, fontSize: 20 },
  screenSub: { fontFamily: FONTS.sans, fontSize: 12.5, marginTop: 1 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 14,
  },
  listStack: { gap: 10 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  catIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catName: { fontFamily: FONTS.headingSemi, fontSize: 15 },
  catDesc: { fontFamily: FONTS.sans, fontSize: 12, marginTop: 2, lineHeight: 16 },
  cardActions: { flexDirection: 'row', gap: 7 },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.6)',
    justifyContent: 'flex-end',
  },
  modalDismiss: { flex: 1 },
  modalSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    padding: 18,
    gap: 13,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontFamily: FONTS.heading, fontSize: 18 },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 4 },
});
