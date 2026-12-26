import { useState } from 'react'
import type { Draft, OpenedFile } from '../../preload/api'
import { useI18n } from '../i18n'
import { Dialog } from './Dialog'
import './documentTools.css'

export type SavedDraft = Draft & { updatedAt: number }

export function EncodingPreview({ file, accept, close }: { file: OpenedFile; accept: (text: string) => void; close: () => void }) {
  const { lang, t } = useI18n()
  const zh = lang === 'zh-CN'
  const options = file.encodingOptions ?? []
  const [label, choose] = useState(options[0]?.label)
  const text = options.find((o) => o.label === label)?.text ?? ''
  const binary = text.includes('\0')
  return (
    <Dialog
      title={zh ? '无法确定文件编码' : 'Unknown file encoding'}
      className="encoding-preview"
      onClose={close}
      footer={<>
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn primary" disabled={binary || !options.length} onClick={() => accept(text)}>
          {zh ? '按此编码导入' : 'Import with this encoding'}
        </button>
      </>}
    >
      <div className="document-scroll">
        <b>{file.name}</b>
        <p>{zh ? '检查预览中的注释，确认后另存为新的 UTF-8 文件。原文件将保留。' : 'Check the comments. Import as a new UTF-8 file and keep the original.'}</p>
        <label>{zh ? '编码' : 'Encoding'}
          <select value={label} onChange={(e) => choose(e.target.value)}>
            {options.map((o) => <option key={o.label}>{o.label}</option>)}
          </select>
        </label>
        <pre>{binary ? (zh ? '该编码含空字符，请选择其他编码。' : 'Contains NUL characters. Select another encoding.') : text.slice(0, 2400)}</pre>
      </div>
    </Dialog>
  )
}

export function RecoveryList({ drafts, restore, discard, close }: {
  drafts: SavedDraft[]
  restore: (draft: SavedDraft) => void
  discard: (id: string) => void
  close: () => void
}) {
  const { lang } = useI18n()
  const zh = lang === 'zh-CN'
  return (
    <Dialog
      title={zh ? '发现未保存的恢复副本' : 'Unsaved recovery copies'}
      className="recovery-list"
      onClose={close}
      footer={<button type="button" className="btn" onClick={close}>{zh ? '下次启动再处理' : 'Remind me next time'}</button>}
    >
      <div className="document-scroll">
        <p>{zh ? '恢复时会新建标签页。请按 Ctrl+Alt+S 另存程序和工程，原件将保留。' : 'Open as a new tab. Press Ctrl+Alt+S to save the program and project as new files.'}</p>
        {drafts.map((d) => (
          <article key={d.id}>
            <strong>{d.name}</strong>
            <time dateTime={new Date(d.updatedAt).toISOString()}>{new Date(d.updatedAt).toLocaleString(lang)}</time>
            <div>{d.projectSource}</div>
            <div>{d.source || (zh ? '未命名程序' : 'Untitled program')}</div>
            <div className="recovery-buttons">
              <button type="button" className="btn primary" onClick={() => restore(d)}>{zh ? '恢复副本' : 'Restore copy'}</button>
              <button type="button" className="btn" onClick={() => {
                if (window.confirm(zh ? '确定永久删除该恢复副本？' : 'Permanently delete this recovery copy?')) discard(d.id)
              }}>{zh ? '删除副本' : 'Delete copy'}</button>
            </div>
          </article>
        ))}
      </div>
    </Dialog>
  )
}
