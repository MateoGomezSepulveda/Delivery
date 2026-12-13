import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FolderKanban, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  createCategoryApi,
  deleteCategoryApi,
  getCategoriesApi,
  updateCategoryApi,
} from '@/api/endpoints/categories.api';
import { extractErrorMessage } from '@/api/axios.client';
import type { Category } from '@/types/catalog.types';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

export function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['categories'],
    queryFn: () => getCategoriesApi({ limit: 50 }),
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

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['categories'] });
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
      refresh();
      setIsOpen(false);
      toast.success(editing ? 'Categoría actualizada' : 'Categoría creada');
    },
    onError: (err) =>
      toast.error('No se pudo guardar', { description: extractErrorMessage(err) }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCategoryApi(id),
    onSuccess: () => {
      refresh();
      toast.success('Categoría eliminada');
    },
    onError: (err) =>
      toast.error('No se pudo eliminar', { description: extractErrorMessage(err) }),
  });

  const open = (c: Category | null) => {
    setEditing(c);
    setName(c?.name ?? '');
    setDescription(c?.description ?? '');
    setIsOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            Categorías ({categories.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Organiza tu catálogo de productos
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => open(null)}
          leftIcon={<Plus className="w-4 h-4" />}
          className="shrink-0"
        >
          <span className="sm:hidden">Nueva</span>
          <span className="hidden sm:inline">Nueva categoría</span>
        </Button>
      </div>

      {/* Buscador estilo mobile */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar categoría..."
          className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-10 pr-9 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
        />
        {search && (
          <button
            type="button"
            aria-label="Limpiar búsqueda"
            onClick={() => setSearch('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm text-slate-500">Cargando...</p>
      ) : categories.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
          <div className="h-12 w-12 rounded-2xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 mx-auto flex items-center justify-center">
            <FolderKanban className="w-6 h-6" />
          </div>
          <p className="font-heading font-bold text-slate-900 dark:text-white">
            No hay categorías
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Crea categorías para agrupar tus productos en el catálogo.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {categories.map((c) => (
            <div
              key={c._id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex items-center gap-3 shadow-sm"
            >
              <div className="h-11 w-11 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                <FolderKanban className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-heading font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                  {c.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                  {c.description || 'Sin descripción'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label={`Editar categoría ${c.name}`}
                  onClick={() => open(c)}
                  className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-orange-300 hover:text-orange-600 transition-colors cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Eliminar categoría ${c.name}`}
                  onClick={() => {
                    if (window.confirm(`¿Eliminar "${c.name}"?`))
                      deleteMutation.mutate(c._id);
                  }}
                  className="h-9 w-9 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={editing ? 'Editar categoría' : 'Nueva categoría'}
        size="sm"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) {
              toast.warning('El nombre es obligatorio');
              return;
            }
            saveMutation.mutate();
          }}
        >
          <Input label="Nombre" value={name} onChange={(e) => setName(e.target.value)} />
          <Input
            label="Descripción"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsOpen(false)}
              className="w-full sm:w-auto"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={saveMutation.isPending}
              className="w-full sm:w-auto"
            >
              Guardar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
