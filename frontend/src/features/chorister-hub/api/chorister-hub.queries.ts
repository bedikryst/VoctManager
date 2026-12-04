// chorister-hub/api/chorister-hub.queries.ts
import { useSuspenseQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';

import { toastApiError } from '@/shared/api/errors';
import { useArtistPreview } from '@/app/providers/ArtistPreviewProvider';
import { PREVIEW_QUERY_OPTIONS } from '@/shared/api/queryPolicy';
import { choristerHubKeys } from './chorister-hub.query-keys';
import { ChoristerHubService } from './chorister-hub.service';
import type {
  DocumentCategoryDTO,
  DocumentCategoryCreateDTO,
  DocumentCategoryUpdateDTO,
  DocumentFileDTO,
  DocumentUpdateDTO,
} from '../types/chorister-hub.dto';

const CATEGORIES_STALE = 5 * 60 * 1000;
const METRICS_STALE = 10 * 60 * 1000;

/**
 * The member a read is about: the caller normally, the previewed member inside
 * `/panel/artists/:id/preview`. One hook so the three reads below cannot end up
 * describing two different people on the same card.
 */
const usePreviewedArtistId = (): string | null => {
  const { isPreview, artist } = useArtistPreview();
  return isPreview ? (artist?.id ?? null) : null;
};

export const useDocumentCategories = () => {
  const previewId = usePreviewedArtistId();

  return useSuspenseQuery({
    queryKey: previewId
      ? choristerHubKeys.preview.categories(previewId)
      : choristerHubKeys.categories.list(),
    queryFn: () => ChoristerHubService.getCategories(previewId ?? undefined),
    staleTime: CATEGORIES_STALE,
    ...(previewId ? PREVIEW_QUERY_OPTIONS : {}),
  });
};

export const useArtistMetrics = () => {
  const previewId = usePreviewedArtistId();

  return useSuspenseQuery({
    queryKey: previewId
      ? choristerHubKeys.preview.artistMetrics(previewId)
      : choristerHubKeys.artistMetrics.mine(),
    queryFn: () => ChoristerHubService.getArtistMetrics(previewId ?? undefined),
    staleTime: METRICS_STALE,
    ...(previewId ? PREVIEW_QUERY_OPTIONS : {}),
  });
};

export const useMyEnsemble = () => {
  const previewId = usePreviewedArtistId();

  return useSuspenseQuery({
    queryKey: previewId
      ? choristerHubKeys.preview.myEnsemble(previewId)
      : choristerHubKeys.myEnsemble.mine(),
    queryFn: () => ChoristerHubService.getMyEnsemble(previewId ?? undefined),
    staleTime: METRICS_STALE,
    ...(previewId ? PREVIEW_QUERY_OPTIONS : {}),
  });
};

export const useCreateCategory = () => {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: ChoristerHubService.createCategory,
    onMutate: async (dto: DocumentCategoryCreateDTO) => {
      await queryClient.cancelQueries({ queryKey: choristerHubKeys.categories.all });
      const previous = queryClient.getQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
      );
      const optimistic: DocumentCategoryDTO = {
        id: `optimistic-${Date.now()}`,
        slug: '',
        documents: [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...dto,
      };
      queryClient.setQueryData<DocumentCategoryDTO[]>(choristerHubKeys.categories.list(), (old) => [
        ...(old ?? []),
        optimistic,
      ]);
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(choristerHubKeys.categories.list(), ctx.previous);
      }
      toastApiError(err, t, { fallbackDescription: t('chorister_hub.toast.category_create_error', 'Category creation failed.') });
    },
    onSuccess: () => {
      toast.success(t('chorister_hub.toast.category_created', 'Category created.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: choristerHubKeys.categories.all });
    },
  });
};

export const useUpdateCategory = () => {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: DocumentCategoryUpdateDTO }) =>
      ChoristerHubService.updateCategory(id, dto),
    onMutate: async ({ id, dto }) => {
      await queryClient.cancelQueries({ queryKey: choristerHubKeys.categories.all });
      const previous = queryClient.getQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
      );
      queryClient.setQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
        (old) => old?.map((cat) => (cat.id === id ? { ...cat, ...dto } : cat)) ?? [],
      );
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(choristerHubKeys.categories.list(), ctx.previous);
      }
      toastApiError(err, t, { fallbackDescription: t('chorister_hub.toast.category_update_error', 'Category update failed.') });
    },
    onSuccess: () => {
      toast.success(t('chorister_hub.toast.category_updated', 'Category updated.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: choristerHubKeys.categories.all });
    },
  });
};

export const useDeleteCategory = () => {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: ChoristerHubService.deleteCategory,
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: choristerHubKeys.categories.all });
      const previous = queryClient.getQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
      );
      queryClient.setQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
        (old) => old?.filter((cat) => cat.id !== id) ?? [],
      );
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(choristerHubKeys.categories.list(), ctx.previous);
      }
      toastApiError(err, t, { fallbackDescription: t('chorister_hub.toast.category_delete_error', 'Category deletion failed.') });
    },
    onSuccess: () => {
      toast.success(t('chorister_hub.toast.category_deleted', 'Category removed.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: choristerHubKeys.categories.all });
    },
  });
};

export const useUploadDocument = () => {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: ({ categoryId, formData }: { categoryId: string; formData: FormData }) =>
      ChoristerHubService.uploadDocument(categoryId, formData),
    onMutate: async ({ categoryId, formData }) => {
      await queryClient.cancelQueries({ queryKey: choristerHubKeys.categories.all });
      const previous = queryClient.getQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
      );
      const file = formData.get('file') instanceof File ? (formData.get('file') as File) : null;
      const optimisticDoc: DocumentFileDTO = {
        id: `optimistic-doc-${Date.now()}`,
        title: file ? file.name : '...',
        description: '',
        file_url: '',
        file_size_bytes: file ? file.size : 0,
        mime_type: file ? file.type : 'application/pdf',
        allowed_roles: [],
        order: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      queryClient.setQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
        (old) =>
          old?.map((cat) =>
            cat.id === categoryId
              ? { ...cat, documents: [...cat.documents, optimisticDoc] }
              : cat,
          ) ?? [],
      );
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(choristerHubKeys.categories.list(), ctx.previous);
      }
      toastApiError(err, t, { fallbackDescription: t('chorister_hub.toast.document_upload_error', 'Document upload failed.') });
    },
    onSuccess: () => {
      toast.success(t('chorister_hub.toast.document_uploaded', 'Document uploaded.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: choristerHubKeys.categories.all });
    },
  });
};

interface UpdateDocumentVariables {
  readonly categoryId: string;
  readonly documentId: string;
  readonly patch: DocumentUpdateDTO;
}

/** Renames a document or moves it to another category, the row moving with it at once. */
export const useUpdateDocument = () => {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: ({ categoryId, documentId, patch }: UpdateDocumentVariables) =>
      ChoristerHubService.updateDocument(categoryId, documentId, patch),
    onMutate: async ({ categoryId, documentId, patch }) => {
      await queryClient.cancelQueries({ queryKey: choristerHubKeys.categories.all });
      const previous = queryClient.getQueryData<DocumentCategoryDTO[]>(choristerHubKeys.categories.list());
      const moved = previous
        ?.find((cat) => cat.id === categoryId)
        ?.documents.find((doc) => doc.id === documentId);
      if (moved) {
        const edited = { ...moved, title: patch.title ?? moved.title };
        const target = patch.category_id ?? categoryId;
        queryClient.setQueryData<DocumentCategoryDTO[]>(
          choristerHubKeys.categories.list(),
          (old) =>
            old?.map((cat) => {
              const kept = cat.documents.filter((doc) => doc.id !== documentId);
              if (cat.id === target) {
                return {
                  ...cat,
                  documents: cat.id === categoryId
                    ? cat.documents.map((doc) => (doc.id === documentId ? edited : doc))
                    : [...kept, edited],
                };
              }
              return cat.id === categoryId ? { ...cat, documents: kept } : cat;
            }) ?? [],
        );
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(choristerHubKeys.categories.list(), ctx.previous);
      }
      toastApiError(err, t, { fallbackDescription: t('chorister_hub.toast.document_update_error', 'Nie udało się zapisać dokumentu.') });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: choristerHubKeys.categories.all });
    },
  });
};

export const useDeleteDocument = () => {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return useMutation({
    mutationFn: ({ categoryId, documentId }: { categoryId: string; documentId: string }) =>
      ChoristerHubService.deleteDocument(categoryId, documentId),
    onMutate: async ({ categoryId, documentId }) => {
      await queryClient.cancelQueries({ queryKey: choristerHubKeys.categories.all });
      const previous = queryClient.getQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
      );
      queryClient.setQueryData<DocumentCategoryDTO[]>(
        choristerHubKeys.categories.list(),
        (old) =>
          old?.map((cat) =>
            cat.id === categoryId
              ? { ...cat, documents: cat.documents.filter((d) => d.id !== documentId) }
              : cat,
          ) ?? [],
      );
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(choristerHubKeys.categories.list(), ctx.previous);
      }
      toastApiError(err, t, { fallbackDescription: t('chorister_hub.toast.document_delete_error', 'Document deletion failed.') });
    },
    onSuccess: () => {
      toast.success(t('chorister_hub.toast.document_deleted', 'Document removed.'));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: choristerHubKeys.categories.all });
    },
  });
};
