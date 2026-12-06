/**
 * Un <textarea> convierte CRLF y CR en LF. Estas funciones permiten editar el texto que
 * muestra sin cambiar los saltos de línea del texto original.
 */
export function toDisplay(raw: string): string {
  return raw.replace(/\r\n?/g, '\n')
}

/** Convierte una posición del texto mostrado en la del original. */
function toRawOffset(raw: string, displayOffset: number): number {
  let offset = 0
  for (let shown = 0; shown < displayOffset && offset < raw.length; shown++) {
    offset += raw.startsWith('\r\n', offset) ? 2 : 1
  }
  return offset
}

/** Sustituye una selección del texto mostrado por otro texto, que se inserta tal cual. */
export function replaceSelection(
  raw: string,
  start: number,
  end: number,
  inserted: string,
): string {
  return raw.slice(0, toRawOffset(raw, start)) + inserted + raw.slice(toRawOffset(raw, end))
}

/** Aplica un cambio hecho en el <textarea> sin tocar el resto del texto original. */
export function applyEdit(raw: string, nextDisplay: string): string {
  if (!raw.includes('\r')) return nextDisplay
  const display = toDisplay(raw)
  const shortest = Math.min(display.length, nextDisplay.length)
  let prefix = 0
  while (prefix < shortest && display[prefix] === nextDisplay[prefix]) prefix++
  let suffix = 0
  while (
    suffix < shortest - prefix &&
    display[display.length - 1 - suffix] === nextDisplay[nextDisplay.length - 1 - suffix]
  ) {
    suffix++
  }
  return replaceSelection(
    raw,
    prefix,
    display.length - suffix,
    nextDisplay.slice(prefix, nextDisplay.length - suffix),
  )
}
