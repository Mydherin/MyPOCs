import { describe, expect, it } from 'vitest'
import { applyEdit, replaceSelection, toDisplay } from '../src/lib/verbatim'

describe('texto exacto', () => {
  it('muestra los saltos de línea como lo hace un textarea', () => {
    expect(toDisplay('a\r\nb\rc\n')).toBe('a\nb\nc\n')
  })

  it('inserta texto en la selección sin cambiar los saltos de línea', () => {
    expect(replaceSelection('', 0, 0, ' a\r\nb ')).toBe(' a\r\nb ')
    expect(replaceSelection('uno\r\ndos\r\ntres', 4, 7, 'X\r\nY')).toBe('uno\r\nX\r\nY\r\ntres')
  })

  it.each([
    ['añadir al final', 'uno\r\ndos', 'uno\ndos.', 'uno\r\ndos.'],
    ['borrar un salto', 'uno\r\ndos\r\ntres', 'unodos\ntres', 'unodos\r\ntres'],
    ['borrar todo', 'uno\r\ndos', '', ''],
    ['repetir letras', 'aa\r\naa', 'aaa\naa', 'aaa\r\naa'],
    ['texto sin CR', ' uno\n', ' uno\n\n', ' uno\n\n'],
  ])('una edición solo cambia lo necesario: %s', (_name, raw, next, expected) => {
    expect(applyEdit(raw, next)).toBe(expected)
    expect(toDisplay(applyEdit(raw, next))).toBe(next)
  })
})
