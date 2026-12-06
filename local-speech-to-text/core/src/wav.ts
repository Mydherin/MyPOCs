import type { FileHandle } from 'node:fs/promises'
import { AppError } from './errors.ts'

export interface WavInfo {
  sampleRate: number
  channels: number
  frames: number
}

const IEEE_FLOAT = 3
const MAX_CHUNKS = 16

function invalid(reason: string): AppError {
  return new AppError(422, 'INVALID_AUDIO', `El audio no es un WAV válido: ${reason}.`)
}

async function readExactly(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length)
  const { bytesRead } = await file.read(buffer, 0, length, position)
  if (bytesRead !== length) throw invalid('está truncado')
  return buffer
}

/**
 * Comprueba que el archivo es un WAV PCM float de 32 bits completo, sin bytes que
 * falten ni sobren, y devuelve su formato. Solo lee las cabeceras.
 */
export async function inspectWav(file: FileHandle, size: number): Promise<WavInfo> {
  const riff = await readExactly(file, 0, 12)
  if (riff.toString('latin1', 0, 4) !== 'RIFF' || riff.toString('latin1', 8, 12) !== 'WAVE') {
    throw invalid('no tiene cabecera RIFF/WAVE')
  }
  if (riff.readUInt32LE(4) + 8 !== size) throw invalid('el tamaño declarado no coincide con el real')

  let format: { sampleRate: number; channels: number } | undefined
  let dataBytes: number | undefined
  let position = 12
  for (let count = 0; position < size; count++) {
    if (count >= MAX_CHUNKS) throw invalid('tiene demasiados bloques')
    const header = await readExactly(file, position, 8)
    const type = header.toString('latin1', 0, 4)
    const length = header.readUInt32LE(4)
    const body = position + 8
    if (body + length > size) throw invalid('está truncado')

    if (type === 'fmt ') {
      if (format || length < 16) throw invalid('el formato no es correcto')
      const fmt = await readExactly(file, body, 16)
      const channels = fmt.readUInt16LE(2)
      const sampleRate = fmt.readUInt32LE(4)
      if (fmt.readUInt16LE(0) !== IEEE_FLOAT || fmt.readUInt16LE(14) !== 32) {
        throw invalid('debe ser PCM float de 32 bits')
      }
      if (channels < 1 || channels > 2) throw invalid('debe tener uno o dos canales')
      if (sampleRate < 8_000 || sampleRate > 192_000) {
        throw invalid('la frecuencia de muestreo está fuera de rango')
      }
      if (
        fmt.readUInt16LE(12) !== channels * 4 ||
        fmt.readUInt32LE(8) !== sampleRate * channels * 4
      ) {
        throw invalid('el formato no es coherente')
      }
      format = { sampleRate, channels }
    } else if (type === 'data') {
      if (dataBytes !== undefined) throw invalid('tiene más de un bloque de datos')
      dataBytes = length
    }
    position = body + length + (length % 2)
  }

  if (!format || dataBytes === undefined) throw invalid('faltan el formato o los datos')
  const frames = dataBytes / (format.channels * 4)
  if (!Number.isInteger(frames) || frames === 0) throw invalid('no contiene muestras completas')
  return { ...format, frames }
}
