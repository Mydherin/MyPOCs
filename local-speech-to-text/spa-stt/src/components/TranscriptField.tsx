import { useRef, type ClipboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { applyEdit, replaceSelection, toDisplay } from '../lib/verbatim'

/** Campo que conserva el texto pegado tal cual, incluidos los saltos de línea CRLF. */
export function TranscriptField({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = event.clipboardData.getData('text/plain')
    // Sin CR, el navegador ya conserva el texto y permite deshacer el pegado.
    if (!pasted.includes('\r')) return
    event.preventDefault()
    const { selectionStart, selectionEnd } = event.currentTarget
    flushSync(() => onChange(replaceSelection(value, selectionStart, selectionEnd, pasted)))
    const caret = selectionStart + toDisplay(pasted).length
    ref.current?.setSelectionRange(caret, caret)
  }

  return (
    <div>
      <label htmlFor="transcript" className="font-semibold">
        Transcripción de Claude
      </label>
      <p id="transcript-help" className="mt-1 mb-2 text-sm text-muted">
        Pégala tal como la ha escrito Claude, sin corregirla. Se guardará exactamente igual.
      </p>
      <textarea
        ref={ref}
        id="transcript"
        aria-describedby="transcript-help"
        className="field min-h-44 resize-y leading-relaxed"
        value={toDisplay(value)}
        onChange={(event) => onChange(applyEdit(value, event.target.value))}
        onPaste={handlePaste}
        disabled={disabled}
        required
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        translate="no"
      />
    </div>
  )
}
