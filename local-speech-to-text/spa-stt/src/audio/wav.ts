export const WAV_HEADER_BYTES = 58
export const BYTES_PER_SAMPLE = 4

export interface PcmFormat {
  sampleRate: number
  channels: number
}

/** Cabecera de un WAV PCM float de 32 bits, el mismo formato que usa Web Audio. */
export function createWavHeader(
  { sampleRate, channels }: PcmFormat,
  frames: number,
): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(WAV_HEADER_BYTES)
  const view = new DataView(header.buffer)
  const blockAlign = channels * BYTES_PER_SAMPLE
  const dataBytes = frames * blockAlign
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeText(0, 'RIFF')
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 18, true)
  view.setUint16(20, 3, true) // IEEE float
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true)
  view.setUint16(36, 0, true)
  writeText(38, 'fact')
  view.setUint32(42, 4, true)
  view.setUint32(46, frames, true)
  writeText(50, 'data')
  view.setUint32(54, dataBytes, true)
  return header
}

/** Los bloques ya están en el orden de bytes del WAV en x64 y ARM (little-endian). */
export function createWavBlob(format: PcmFormat, frames: number, chunks: ArrayBuffer[]): Blob {
  const blob = new Blob([createWavHeader(format, frames), ...chunks], { type: 'audio/wav' })
  const expected = WAV_HEADER_BYTES + frames * format.channels * BYTES_PER_SAMPLE
  if (blob.size !== expected) {
    throw new Error(`El WAV ocupa ${blob.size} bytes y debería ocupar ${expected}`)
  }
  return blob
}

/** Muestras por canal que caben en los límites de duración y tamaño. */
export function maxFramesFor(
  { sampleRate, channels }: PcmFormat,
  limits: { maxDurationSeconds: number; maxAudioBytes: number },
): number {
  return Math.min(
    Math.floor(limits.maxDurationSeconds * sampleRate),
    Math.floor((limits.maxAudioBytes - WAV_HEADER_BYTES) / (channels * BYTES_PER_SAMPLE)),
  )
}
