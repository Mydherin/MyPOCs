import {
  QueryClient,
  queryOptions,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query'
import { useRecorderStore } from '../state/recorder-store'
import { ApiError, getCatalog, getLimits, getRecording, saveRecording } from './client'
import type { Recording } from './types'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // El core es local: se puede usar aunque el equipo no tenga conexión a internet.
      queries: {
        networkMode: 'always',
        retry: (failures, error) =>
          failures < 1 && error instanceof ApiError && error.code === 'UNREACHABLE',
      },
      mutations: { networkMode: 'always', retry: false },
    },
  })
}

export const limitsQuery = queryOptions({
  queryKey: ['limits'],
  queryFn: getLimits,
  staleTime: Infinity,
})

export const catalogQuery = queryOptions({
  queryKey: ['recordings'],
  queryFn: getCatalog,
})

export const recordingQuery = (id: string) =>
  queryOptions({
    queryKey: ['recordings', id],
    queryFn: () => getRecording(id),
  })

/**
 * El estado se lee de la caché de mutaciones y no del componente. Así se conserva si
 * el usuario visita el catálogo durante el guardado y no se envía dos veces.
 */
export function useSaveDraft(draftId: string) {
  const queryClient = useQueryClient()
  const mutationKey = ['save-recording', draftId]
  const { mutate } = useMutation<Recording>({
    mutationKey,
    mutationFn: () => {
      const { draft, transcript, project, gitBranch } = useRecorderStore.getState()
      if (draft?.id !== draftId) throw new Error('La grabación ya no está disponible.')
      return saveRecording(
        {
          id: draft.id,
          transcript,
          context: { project: project.trim() || null, gitBranch: gitBranch.trim() || null },
          capture: draft.audio.capture,
        },
        draft.audio.blob,
      )
    },
    onSuccess: (recording) => {
      useRecorderStore.getState().completeSave(recording.id)
      return queryClient.invalidateQueries({ queryKey: catalogQuery.queryKey })
    },
  })
  const last = useMutationState({
    filters: { mutationKey, exact: true },
    select: ({ state }) => ({ status: state.status, error: state.error }),
  }).at(-1)
  return { save: () => mutate(), isSaving: last?.status === 'pending', error: last?.error ?? null }
}
