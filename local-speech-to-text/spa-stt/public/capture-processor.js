/**
 * Captura las muestras en el hilo de audio, que no depende de que la pestaña esté
 * visible. Las envía entrelazadas en bloques y espera la confirmación de cada uno: si
 * la página deja de responder, se detiene antes de acumular sin límite o perder audio.
 */

// Señal mínima (-60 dBFS) justo antes de un corte, para no confundirlo con un silencio.
const DROPOUT_MIN_LEVEL = 0.001
// Cuánto conserva cada muestra el nivel reciente: se olvida en menos de 2 ms.
const LEVEL_DECAY = 0.9

class CaptureProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.channels = processorOptions.channels
    this.chunkFrames = processorOptions.chunkFrames
    this.maxFrames = processorOptions.maxFrames
    this.maxPending = processorOptions.maxPending
    this.dropoutFrames = processorOptions.dropoutFrames
    this.totalFrames = 0
    this.zeroFrames = 0
    this.recentLevel = 0
    this.pending = 0
    this.ended = false
    this.resetChunk()
    this.port.onmessage = ({ data }) => {
      if (data.type === 'ack') this.pending -= 1
      else if (data.type === 'stop') this.finish('stopped')
    }
  }

  resetChunk() {
    this.chunk = new Float32Array(this.chunkFrames * this.channels)
    this.filled = 0
    this.peak = 0
    this.dropoutFrame = null
  }

  /**
   * Si el navegador no entrega el audio a tiempo, rellena el hueco con ceros. Se
   * reconoce porque la señal pasa de golpe a cero exacto, sin atenuarse.
   */
  detectDropout(level) {
    if (level > 0) {
      this.recentLevel = Math.max(level, this.recentLevel * LEVEL_DECAY)
      this.zeroFrames = 0
      return
    }
    // Durante el hueco se conserva el nivel que había justo antes.
    this.zeroFrames += 1
    if (this.zeroFrames !== this.dropoutFrames) return
    if (this.recentLevel >= DROPOUT_MIN_LEVEL) {
      this.dropoutFrame ??= this.totalFrames + 1 - this.zeroFrames
    }
    this.recentLevel = 0
  }

  flush() {
    if (this.filled === 0) return
    const samples =
      this.filled === this.chunkFrames
        ? this.chunk
        : this.chunk.slice(0, this.filled * this.channels)
    this.port.postMessage(
      {
        type: 'chunk',
        samples: samples.buffer,
        startFrame: this.totalFrames - this.filled,
        frames: this.filled,
        peak: this.peak,
        dropoutFrame: this.dropoutFrame,
      },
      [samples.buffer],
    )
    this.pending += 1
    this.resetChunk()
  }

  finish(reason) {
    if (this.ended) return
    this.ended = true
    this.flush()
    this.port.postMessage({ type: 'end', reason, totalFrames: this.totalFrames })
  }

  process(inputs) {
    if (this.ended) return false
    const input = inputs[0]
    // Sin canales no hay audio que guardar. La página detecta el hueco con el reloj.
    if (!input || input.length === 0) return true

    const frames = input[0].length
    for (let frame = 0; frame < frames; frame++) {
      let frameLevel = 0
      for (let channel = 0; channel < this.channels; channel++) {
        const sample = input[channel][frame]
        this.chunk[this.filled * this.channels + channel] = sample
        const level = Math.abs(sample)
        if (level > frameLevel) frameLevel = level
      }
      if (frameLevel > this.peak) this.peak = frameLevel
      this.detectDropout(frameLevel)
      this.filled += 1
      this.totalFrames += 1
      if (this.totalFrames === this.maxFrames) {
        this.finish('limit')
        return false
      }
      if (this.filled === this.chunkFrames) {
        this.flush()
        if (this.pending >= this.maxPending) {
          this.finish('overflow')
          return false
        }
      }
    }
    return true
  }
}

registerProcessor('capture-processor', CaptureProcessor)
