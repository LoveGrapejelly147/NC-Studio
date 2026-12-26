import { invertedEffects } from '@codemirror/commands'
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'

// CodeMirror stores one code unit per line break. Keep its original spelling separately,
// including the final newline, and restore it with the corresponding undo transaction.
const restore = StateEffect.define<readonly string[]>()
const endings = StateField.define<readonly string[]>({
  create: () => [],
  update(current, tr) {
    const saved = tr.effects.filter((e) => e.is(restore)).at(-1)
    if (saved) return saved.value
    if (!tr.docChanged) return current
    let next: string[] | undefined
    let cursor = 0
    tr.changes.iterChanges((from, to, _a, _b, inserted) => {
      const start = tr.startState.doc.lineAt(from).number - 1
      const end = tr.startState.doc.lineAt(to).number - 1
      const added = inserted.lines - 1
      if (start === end && !added) return
      next ??= []
      for (let i = cursor; i < start; i++) next.push(current[i] ?? '\n')
      for (let i = 0; i < added; i++) {
        next.push(current[start + Math.min(i, Math.max(0, end - start - 1))] ?? current[start - 1] ?? current[0] ?? '\n')
      }
      cursor = end
    })
    return next ? next.concat(current.slice(cursor)) : current
  }
})

export function preserveLineEndings(text: string): Extension {
  return [
    endings.init(() => text.match(/\r\n?|\n/g) ?? []),
    invertedEffects.of((tr) => {
      const before = tr.startState.field(endings)
      return tr.docChanged && before !== tr.state.field(endings) ? [restore.of(before)] : []
    })
  ]
}

export function programText(state: EditorState) {
  const separators = state.field(endings)
  let i = 0
  return state.doc.toString().replace(/\n/g, () => separators[i++] ?? '\n')
}
