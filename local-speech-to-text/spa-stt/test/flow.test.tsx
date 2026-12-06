import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../src/api/queries'
import type { NewRecording } from '../src/api/types'
import type { CapturedAudio } from '../src/audio/recorder'
import { createAppRouter } from '../src/router'
import { useRecorderStore } from '../src/state/recorder-store'

const LIMITS = { maxDurationSeconds: 900, maxAudioBytes: 1e9, maxTranscriptBytes: 1000 }

const AUDIO: CapturedAudio = {
  blob: new Blob(['audio sintético'], { type: 'audio/wav' }),
  sampleRate: 48_000,
  channels: 1,
  frames: 48_000,
  durationSeconds: 1,
  capture: {
    startedAt: '2026-12-01T10:00:00.000Z',
    wallClockSeconds: 1,
    capturedFrames: 48_000,
    stopReason: 'user',
    requestedSettings: {
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    appliedSettings: {},
    incidents: [],
    userAgent: 'test',
  },
}

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const json = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }))
let respondToSave: () => Promise<Response>

function savedRequests(): { metadata: NewRecording; audio: File }[] {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => {
      const form = init?.body as FormData
      return {
        metadata: JSON.parse(form.get('metadata') as string) as NewRecording,
        audio: form.get('audio') as File,
      }
    })
}

function renderApp(path = '/') {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }))
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

const revokeObjectURL = vi.fn()
const DRAFT_ID = '00000000-0000-4000-8000-000000000001'

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('scrollTo', vi.fn())
  URL.createObjectURL = () => 'blob:test'
  URL.revokeObjectURL = revokeObjectURL
  fetchMock.mockReset()
  fetchMock.mockImplementation((url, init) => {
    if (init?.method === 'POST') return respondToSave()
    if (url.endsWith('/config')) return json({ limits: LIMITS })
    return json({ items: [], invalid: [] })
  })
  respondToSave = () => json({ id: savedRequests().at(-1)?.metadata.id }, 201)
  useRecorderStore.setState(useRecorderStore.getInitialState(), true)
})
afterEach(cleanup)

function openDraft() {
  useRecorderStore.setState({
    phase: 'review',
    draft: { id: DRAFT_ID, audio: AUDIO, url: 'blob:test' },
  })
  renderApp()
  return screen.findByLabelText('Transcripción de Claude')
}

function paste(field: HTMLElement, text: string) {
  fireEvent.paste(field, { clipboardData: { getData: () => text } })
}

describe('guardar una prueba', () => {
  it('envía el texto pegado sin cambios, junto al audio y el contexto', async () => {
    const field = await openDraft()
    const text = '  Haz un «pull request».\r\n\r\n\tY un deploy…\n '
    paste(field, text)
    await userEvent.type(screen.getByLabelText('Proyecto (opcional)'), 'MyPOCs')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }))
    await screen.findByText('Prueba guardada')

    expect(savedRequests()).toHaveLength(1)
    const [request] = savedRequests()
    expect(request?.metadata).toEqual({
      id: DRAFT_ID,
      transcript: text,
      context: { project: 'MyPOCs', gitBranch: null },
      capture: AUDIO.capture,
    })
    expect(request?.audio.size).toBe(AUDIO.blob.size)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test')
    expect(useRecorderStore.getState()).toMatchObject({ draft: null, transcript: '' })
  })

  it('si falla, conserva todo y reintenta con el mismo identificador', async () => {
    const field = await openDraft()
    fireEvent.change(field, { target: { value: 'Hola' } })
    respondToSave = () => Promise.reject(new TypeError('Failed to fetch'))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }))
    expect((await screen.findByRole('alert')).textContent).toContain('No se puede conectar')
    expect(useRecorderStore.getState()).toMatchObject({
      transcript: 'Hola',
      draft: { id: DRAFT_ID, audio: AUDIO },
    })

    // El borrador y el error siguen ahí después de visitar el catálogo.
    await userEvent.click(screen.getByRole('link', { name: 'Catálogo' }))
    await screen.findByText('Todavía no hay pruebas')
    await userEvent.click(screen.getByRole('link', { name: 'Volver a la grabación' }))

    respondToSave = () => json({ id: DRAFT_ID }, 200)
    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    await screen.findByText('Prueba guardada')
    expect(savedRequests().map(({ metadata }) => metadata.id)).toEqual([DRAFT_ID, DRAFT_ID])
  })

  it('no envía dos veces la prueba si se visita el catálogo mientras se guarda', async () => {
    const field = await openDraft()
    fireEvent.change(field, { target: { value: 'Hola' } })
    const pending = Promise.withResolvers<Response>()
    respondToSave = () => pending.promise
    await userEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }))
    await userEvent.click(screen.getByRole('link', { name: 'Catálogo' }))
    await userEvent.click(await screen.findByRole('link', { name: 'Volver a la grabación' }))

    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Guardando…' })
    expect(button.disabled).toBe(true)
    pending.resolve(Response.json({ id: DRAFT_ID }, { status: 201 }))
    await screen.findByText('Prueba guardada')
    expect(savedRequests()).toHaveLength(1)
  })

  it('ante un conflicto, permite guardarla como una prueba nueva', async () => {
    const field = await openDraft()
    fireEvent.change(field, { target: { value: 'Hola' } })
    respondToSave = () => json({ code: 'ID_CONFLICT', message: 'Ya existe.' }, 409)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Convertir en una prueba nueva' }),
    )
    respondToSave = () => json({ id: savedRequests().at(-1)?.metadata.id }, 201)
    await userEvent.click(screen.getByRole('button', { name: 'Guardar prueba' }))
    await screen.findByText('Prueba guardada')
    const ids = savedRequests().map(({ metadata }) => metadata.id)
    expect(ids[0]).toBe(DRAFT_ID)
    expect(ids[1]).not.toBe(DRAFT_ID)
  })

  it('no guarda sin transcripción y pide confirmación antes de descartar', async () => {
    const field = await openDraft()
    fireEvent.change(field, { target: { value: ' \n' } })
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar prueba' })
    expect(save.disabled).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(useRecorderStore.getState().draft).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Sí, descartar la grabación' }))
    await screen.findByText('Listo para grabar')
  })

  it('el navegador avisa antes de cerrar la página con una grabación sin guardar', async () => {
    await openDraft()
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(document.title).toContain('Sin guardar')
  })
})

describe('estados de la aplicación', () => {
  it('no deja empezar si el core no responde y permite volver a conectar', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderApp()
    await screen.findByText('El core no está disponible', {}, { timeout: 5_000 })
    const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Empezar a grabar' })
    expect(start.disabled).toBe(true)

    fetchMock.mockImplementation(() => json({ limits: LIMITS }))
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(start.disabled).toBe(false))
  })

  it('muestra las pruebas dañadas aparte de las válidas', async () => {
    fetchMock.mockImplementation(() =>
      json({ items: [], invalid: [{ name: 'prueba-x', reason: 'Falta el audio' }] }),
    )
    renderApp('/catalogo')
    await screen.findByText('prueba-x')
    expect(screen.getByRole('status').textContent).toContain('Falta el audio')
  })

  it('no reproduce pruebas guardadas durante una grabación', async () => {
    fetchMock.mockImplementation(() =>
      json({
        id: DRAFT_ID,
        createdAt: '2026-12-01T10:00:00.000Z',
        context: { project: null, gitBranch: null },
        audio: { durationSeconds: 1, sampleRate: 48_000, channels: 1, bytes: 10 },
        capture: AUDIO.capture,
        transcriptText: ' línea 1\nlínea 2 ',
      }),
    )
    useRecorderStore.setState({ phase: 'recording' })
    renderApp(`/catalogo/${DRAFT_ID}`)
    await screen.findByText(/Podrás escuchar el audio/)
    expect(document.querySelector('audio')).toBeNull()
    expect(document.querySelector('.whitespace-pre-wrap')?.textContent).toBe(' línea 1\nlínea 2 ')
  })
})
