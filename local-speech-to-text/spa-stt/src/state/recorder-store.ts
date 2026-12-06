import { create } from 'zustand'
import type { Incident, Limits } from '../api/types'
import { startRecorder, type CapturedAudio, type Recorder } from '../audio/recorder'

export type Phase = 'idle' | 'starting' | 'recording' | 'stopping' | 'review'

/** Últimos niveles que muestra el medidor: 6 segundos. */
export const LEVEL_HISTORY = 60

export interface Draft {
  /** Se crea una vez y se repite en cada intento, para que reintentar no duplique la prueba. */
  id: string
  audio: CapturedAudio
  url: string
}

interface RecorderState {
  phase: Phase
  error: string | null
  seconds: number
  maxSeconds: number
  levels: number[]
  incidents: Incident[]
  draft: Draft | null
  transcript: string
  /** El proyecto y la rama se mantienen de una prueba a la siguiente. */
  project: string
  gitBranch: string
  lastSavedId: string | null
  start: (limits: Limits) => Promise<void>
  stop: () => void
  discard: () => void
  /** Cambia el identificador para guardar el borrador como una prueba distinta. */
  saveAsNew: () => void
  completeSave: (id: string) => void
  setTranscript: (value: string) => void
  setProject: (value: string) => void
  setGitBranch: (value: string) => void
}

/** Vive fuera de React: cambiar de página no interrumpe la grabación. */
let recorder: Recorder | null = null

const emptySession = {
  error: null,
  seconds: 0,
  levels: [] as number[],
  incidents: [] as Incident[],
  draft: null,
  transcript: '',
}

export const useRecorderStore = create<RecorderState>()((set, get) => {
  const clearDraft = (extra: Partial<RecorderState> = {}) => {
    const { draft } = get()
    if (draft) URL.revokeObjectURL(draft.url)
    set({ ...emptySession, phase: 'idle', ...extra })
  }

  return {
    ...emptySession,
    phase: 'idle',
    maxSeconds: 0,
    project: '',
    gitBranch: '',
    lastSavedId: null,

    async start(limits) {
      if (get().phase !== 'idle') return
      set({ ...emptySession, phase: 'starting', lastSavedId: null })
      try {
        const started = await startRecorder(limits, {
          onProgress: ({ seconds, peak }) =>
            set((state) => ({ seconds, levels: [...state.levels, peak].slice(-LEVEL_HISTORY) })),
          onIncident: (incident) =>
            set((state) => ({ incidents: [...state.incidents, incident] })),
          onStopping: () => set({ phase: 'stopping' }),
          onFinished: (audio) => {
            recorder = null
            const draft = { id: crypto.randomUUID(), audio, url: URL.createObjectURL(audio.blob) }
            set({ phase: 'review', draft })
          },
          onFailed: (error) => {
            recorder = null
            set({ ...emptySession, phase: 'idle', error: error.message })
          },
        })
        // Si el micrófono se desconecta enseguida, la grabación ya puede haber terminado.
        if (get().phase === 'starting') {
          recorder = started
          set({ phase: 'recording', maxSeconds: started.maxSeconds })
        }
      } catch (error) {
        set({
          ...emptySession,
          phase: 'idle',
          error: error instanceof Error ? error.message : 'No se ha podido iniciar la grabación.',
        })
      }
    },

    stop() {
      recorder?.stop()
    },

    discard() {
      if (get().phase === 'review') clearDraft()
    },

    saveAsNew() {
      const { draft } = get()
      if (draft) set({ draft: { ...draft, id: crypto.randomUUID() } })
    },

    completeSave(id) {
      if (get().draft?.id === id) clearDraft({ lastSavedId: id })
    },

    setTranscript: (transcript) => set({ transcript }),
    setProject: (project) => set({ project }),
    setGitBranch: (gitBranch) => set({ gitBranch }),
  }
})
