// insertText dispatches a native input event that updates v-model and preserves Undo.
// Callers retain their model-only fallback for browsers without the editing command.
export function insertTextareaText(element, text, start, end) {
  if (!element || element.readOnly || element.disabled || element.composing) return false
  const document = element.ownerDocument
  if (!document?.execCommand) return false
  const from = Number.isInteger(start) ? start : element.value.length
  element.focus({ preventScroll: true })
  element.setSelectionRange(from, Number.isInteger(end) ? end : from)
  try {
    return document.execCommand('insertText', false, text)
  } catch {
    return false
  }
}
