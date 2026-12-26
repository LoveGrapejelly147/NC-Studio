import { createRef } from 'react'
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProgramEditor, type EditorHandle } from '../../src/renderer/components/ProgramEditor'
import { EncodingPreview, RecoveryList } from '../../src/renderer/components/DocumentDialogs'
import { useDocumentDraft } from '../../src/renderer/useDocumentDraft'
import { documentStart } from '../../src/renderer/documentStart'
import { loadBundled } from '../../src/renderer/bundled'
import { useI18n } from '../../src/renderer/i18n'
import { renderApp } from './render'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

function Language() {
  const { setLang } = useI18n()
  return <button onClick={() => setLang('zh-CN')}>简体中文</button>
}
const zh = () => fireEvent.click(screen.getByText('简体中文'))

describe('T02-02 program editor', () => {
  it('allows search and undoing a deletion without normalizing mixed line breaks', () => {
    const ref = createRef<EditorHandle>()
    const raw = 'O1\r\n(中文)\rG21;\nM30;'
    const change = vi.fn()
    const { container } = renderApp(<><Language /><ProgramEditor ref={ref} text={raw} onEdit={change} fontSize={14} /></>)
    zh()
    expect(container.querySelector('.cm-lineNumbers')).toBeTruthy()
    expect(ref.current?.getText()).toBe(raw)
    ref.current?.deleteLine()
    expect(ref.current?.getText()).toBe('(中文)\rG21;\nM30;')
    fireEvent.click(screen.getByRole('button', { name: '撤销' }))
    expect(ref.current?.getText()).toBe(raw)
    fireEvent.click(screen.getByRole('button', { name: '重做' }))
    expect(ref.current?.getText()).toBe('(中文)\rG21;\nM30;')
    ref.current?.insert('(crash-试切)\n')
    expect(change).toHaveBeenLastCalledWith('(crash-试切)\r(中文)\rG21;\nM30;')
    fireEvent.click(screen.getByRole('button', { name: '查找' }))
    expect(screen.getByPlaceholderText('查找')).toBeTruthy()
  })
  it('displays the selected legacy text and waits for an explicit import', () => {
    const accept = vi.fn()
    const file = { path: 'old.tap', name: 'old.tap', text: '', encodingOptions: [{ label: 'Latin-1', text: 'old' }, { label: 'GB18030', text: '(中文)' }] }
    renderApp(<><Language /><EncodingPreview file={file} accept={accept} close={vi.fn()} /></>)
    zh()
    expect(screen.getByText('old')).toBeTruthy()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'GB18030' } })
    expect(screen.getByText('(中文)')).toBeTruthy()
    expect(accept).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('按此编码导入'))
    expect(accept).toHaveBeenCalledWith('(中文)')
  })
})

describe('T02-06 documents', () => {
  it('shows the source, recovery timestamp and separate actions for each tab', () => {
    const restore = vi.fn()
    const draft = { name: 'O1.nc', source: '原版/O1.nc', projectSource: '原版/阶梯轴.cncsim', text: '变更', updatedAt: Date.now(), project: '{}', id: crypto.randomUUID() }
    const { container } = renderApp(<><Language /><RecoveryList drafts={[draft]} restore={restore} discard={vi.fn()} close={vi.fn()} /></>)
    zh()
    expect(screen.getByText(draft.projectSource)).toBeTruthy()
    expect(container.querySelector('time')?.dateTime).toBe(new Date(draft.updatedAt).toISOString())
    fireEvent.click(screen.getByText('恢复副本'))
    expect(restore).toHaveBeenCalledWith(draft)
    const cfg = loadBundled('zh-CN')
    const copy = { source: draft.source, projectSource: draft.projectSource, draftId: draft.id }
    const init = { kind: 'project' as const, program: { path: '', name: draft.name, text: draft.text }, projectPath: '', copy,
      project: { format: 'cnc-simulator-project' as const, version: 1 as const, machine: 'romi-gl300', control: 'fanuc-0i-tf-system-b', program: draft.name } }
    const opened = documentStart(init, cfg, [], {} as Parameters<typeof documentStart>[3])
    expect(opened).toMatchObject({ projectPath: null, program: { path: '', text: draft.text }, dirty: true, mode: 'edit' })
  })
  it('does not clear pending setup edits when only NC was saved', () => {
    vi.useFakeTimers()
    const api = { save: vi.fn(() => Promise.resolve()), discard: vi.fn(() => Promise.resolve()), list: vi.fn(() => Promise.resolve([])) }
    const setup = { stock: null, tools: null, toolOffsets: {}, workOffsets: {} }
    const changed = { ...setup, workOffsets: { G54: { Z: 2 } } }
    const program = { path: 'p.nc', name: 'p.nc', text: 'G21;' }
    const { result, rerender } = renderHook(({ modified, textDirty }) =>
      useDocumentDraft(api, program, undefined, 'romi-gl300', 'fanuc-0i-tf-system-b', modified ? changed : setup, 'p.cncsim', textDirty),
      { initialProps: { modified: false, textDirty: false } })
    expect(api.save).not.toHaveBeenCalled()
    rerender({ modified: true, textDirty: true })
    expect(api.save).toHaveBeenCalledTimes(1)
    rerender({ modified: true, textDirty: false })
    expect(result.current.dirty).toBe(true)
    expect(api.discard).not.toHaveBeenCalled()
    act(() => result.current.savedProject())
    expect(result.current.dirty).toBe(false)
    expect(api.discard).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(300) })
    expect(api.save).toHaveBeenCalledTimes(1)
  })
})
