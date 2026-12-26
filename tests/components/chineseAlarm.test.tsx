import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Diagnostic } from '../../src/core'
import { translate } from '../../src/i18n'
import { AlarmLine } from '../../src/renderer/components/AlarmLine'
import { Messages } from '../../src/renderer/components/Messages'
import { useI18n } from '../../src/renderer/i18n'
import { renderApp } from './render'

afterEach(cleanup)

function SwitchLanguage() {
  const { setLang } = useI18n()
  return (
    <>
      <button onClick={() => setLang('zh-CN')}>简体中文</button>
      <button onClick={() => setLang('en')}>English</button>
    </>
  )
}

describe('Simplified Chinese alarms', () => {
  it('switches the banner and the message list together and keeps the alarm target', () => {
    const onGo = vi.fn()
    const alarm: Diagnostic = {
      line: 4,
      code: 'unknown-g-code',
      severity: 'alarm',
      params: { code: 'G999' },
      alarm: { code: 'PS0010', message: 'IMPROPER G-CODE', stops: true }
    }
    renderApp(
      <>
        <SwitchLanguage />
        <AlarmLine alarm={alarm} onGo={onGo} />
        <Messages diagnostics={[alarm]} issues={[]} collisions={[]} chuckCollisions={[]} onDiagnostic={onGo} onMove={() => undefined} />
      </>
    )
    expect(screen.getAllByText(/IMPROPER G-CODE/)).toHaveLength(2)
    fireEvent.click(screen.getByText('简体中文'))
    expect(screen.getAllByText('PS0010')).toHaveLength(2)
    expect(screen.getAllByText(/G 代码不正确/)).toHaveLength(2)
    expect(screen.queryByText(/IMPROPER G-CODE/)).toBeNull()
    const list = screen.getByRole('button', { name: /PS0010.*L5.*G999/ })
    const detail = translate('zh-CN', 'diag.unknown-g-code', alarm.params)
    expect(detail).toMatch(/\p{Script=Han}/u)
    expect(detail).toContain('G999')
    expect(list.textContent).toContain(detail)
    fireEvent.click(list)
    fireEvent.click(screen.getByRole('button', { name: /ALM.*PS0010/ }))
    expect(onGo).toHaveBeenCalledTimes(2)
    expect(onGo).toHaveBeenNthCalledWith(1, alarm)
    expect(onGo).toHaveBeenNthCalledWith(2, alarm)
    fireEvent.click(screen.getByText('English'))
    expect(screen.getAllByText(/IMPROPER G-CODE/)).toHaveLength(2)
    expect(screen.queryByText(/G 代码不正确/)).toBeNull()
  })
})
