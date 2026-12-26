import { createRef } from 'react'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXERCISES, loadBundled } from '../../src/renderer/bundled'
import { ExerciseCard } from '../../src/renderer/components/ExerciseCard'
import { ShortcutsDialog } from '../../src/renderer/components/HelpMenu'
import { ProgramEditor, type EditorHandle } from '../../src/renderer/components/ProgramEditor'
import { ControlBlock, MachineBlock, ToolsBlock } from '../../src/renderer/components/SetupBlocks'
import { SoftKeys } from '../../src/renderer/components/SoftKeys'
import { useI18n } from '../../src/renderer/i18n'
import { renderApp } from './render'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

function Languages() {
  const { setLang } = useI18n()
  return (
    <>
      <button onClick={() => setLang('zh-CN')}>简体中文</button>
      <button onClick={() => setLang('en')}>English</button>
    </>
  )
}

const changeToChinese = () => fireEvent.click(screen.getByText('简体中文'))

describe('Chinese editor and machine panels', () => {
  it('translates CodeMirror search and go-to-line without losing unsaved edits or undo history', () => {
    const ref = createRef<EditorHandle>()
    const { container } = renderApp(
      <>
        <Languages />
        <ProgramEditor ref={ref} text="M30" fontSize={14} onEdit={() => undefined} />
      </>
    )
    const key = (key: string, keyCode: number, altKey = false) => {
      const content = container.querySelector('.cm-content')
      if (!content) throw new Error('CodeMirror is missing')
      fireEvent.keyDown(content, { key, keyCode, ctrlKey: true, altKey })
    }
    ref.current?.insert('G90\n')
    expect(ref.current?.getText()).toBe('G90\nM30')
    key('f', 70)
    expect(screen.getByPlaceholderText('Find')).toBeTruthy()
    changeToChinese()
    expect(screen.getByPlaceholderText('查找')).toBeTruthy()
    expect(screen.getByPlaceholderText('替换')).toBeTruthy()
    expect(screen.getByText('全部替换')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    key('g', 71, true)
    expect(screen.getByText(/跳转到行/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '跳转' })).toBeTruthy()
    expect(ref.current?.getText()).toBe('G90\nM30')
    key('z', 90)
    expect(ref.current?.getText()).toBe('M30')
  })

  it('uses real machine axes, macro names and localized holder names, preserving IDs in English', () => {
    const cfg = loadBundled('zh-CN')
    const machine = cfg.machines.find((m) => m.id === 'romi-d600')
    const control = cfg.controls.find((c) => c.id === 'fanuc-0i-mf-romi-d')
    const tools = cfg.libraries.find((lib) => lib.id === 'machining-center')
    if (!machine || !control || !tools) throw new Error('Missing milling setup')
    const { container } = renderApp(
      <>
        <Languages />
        <MachineBlock machine={machine} />
        <ControlBlock control={control} machine={machine} />
        <ToolsBlock tools={tools} onEdit={() => undefined} />
      </>
    )
    expect(container.textContent).toContain('mill-xyz')
    expect(container.textContent).toContain('bt40-shell-mill')
    changeToChinese()
    expect(container.textContent).toContain('X/Y/Z 轴')
    expect(container.textContent).toContain('FANUC Macro B')
    expect(container.textContent).toContain('BT40 套式铣刀杆 Ø22')
    expect(container.textContent).not.toContain('bt40-shell-mill')
    fireEvent.click(screen.getByText('English'))
    expect(container.textContent).toContain('bt40-shell-mill')
  })

  it('keeps physical key labels and gives their Chinese meanings', () => {
    const select = vi.fn()
    renderApp(
      <>
        <Languages />
        <SoftKeys group="OFS/SET" screen="offset" onScreen={select} />
        <ShortcutsDialog onClose={() => undefined} />
      </>
    )
    changeToChinese()
    expect(screen.getByText('CYCLE START / FEED HOLD（循环启动 / 进给保持）')).toBeTruthy()
    expect(screen.getByText('RESET（复位）')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'WORK（工件坐标系）' }))
    expect(select).toHaveBeenCalledWith('work')
  })

  it.each([['cylinder', '车削工件轮廓图'], ['block', '铣削工件俯视图']])('labels the %s exercise drawing', (shape, label) => {
    // The DOM test checks accessible labels only. It does not evaluate canvas rendering.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const exercise = EXERCISES.find((item) => item.exercise.stock.shape === shape)?.exercise
    if (!exercise) throw new Error('Missing exercise')
    renderApp(
      <>
        <Languages />
        <ExerciseCard exercise={exercise} reference={[]} lathe={shape === 'cylinder'} zero={[0, 0, 0]} check={null} onCheck={() => undefined} onClose={() => undefined} />
      </>
    )
    changeToChinese()
    expect(screen.getByRole('img', { name: label })).toBeTruthy()
  })
})
