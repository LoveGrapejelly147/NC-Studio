import { useEffect, useMemo, useRef, useState } from 'react'
import type { RecoveryApi } from '../preload/api'
import type { CopySource } from './documentStart'
import type { Program } from './types'
import { projectData, type Setup } from './project'

/** Track NC content separately from setup edits; saving one should not silence prompts for the other. */
export function useDocumentDraft(
  api: RecoveryApi | undefined, program: Program, copy: CopySource | undefined, machineId: string, controlId: string,
  setup: Setup, projectPath: string | null, textDirty: boolean, binding?:Parameters<typeof projectData>[3]
) {
  const [id] = useState(() => copy?.draftId ?? crypto.randomUUID())
  const data = useMemo(() => projectData(machineId, controlId, setup,binding), [machineId, controlId, setup,binding])
  const signature = useMemo(() => JSON.stringify(data), [data])
  const [saved, markSaved] = useState(copy?.projectSource || copy?.draftId ? '' : signature)
  const dirty = textDirty || saved !== signature
  const wrote = useRef(false)
  const reported = useRef(false)
  useEffect(() => {
    if (!api) return
    const failure = () => {
      if (!reported.current) window.alert('无法更新恢复副本。请手动保存 NC 和工程，并检查用户数据目录。')
      reported.current = true
    }
    if (!dirty) {
      if (wrote.current) void api.discard(id).catch(failure)
      wrote.current = false
      return
    }
    const persist = () => {
      wrote.current = true
      void api.save({
        id,
        source: copy?.source || program.path,
        projectSource: copy?.projectSource || projectPath || '',
        name: program.name,
        text: program.text,
        project: JSON.stringify({ ...data, program: program.name })
      }).catch(failure)
    }
    // Save the first changed revision immediately. Subsequent key presses are coalesced.
    if (!wrote.current) persist()
    else {
      const timer = setTimeout(persist, 180)
      return () => clearTimeout(timer)
    }
  }, [api, copy, data, dirty, id, program, projectPath])

  function discard() {
    if (api) void api.discard(id).catch(() => window.alert('未能删除恢复副本。'))
  }
  return { dirty, discard, savedProject: () => markSaved(signature) }
}
