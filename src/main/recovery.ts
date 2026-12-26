import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'

// Names in the draft body are display metadata, never file-system locations.
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const draftSchema = z.object({
  id: z.string().regex(idPattern),
  name: z.string(),
  source: z.string(),
  projectSource: z.string(),
  text: z.string(),
  project: z.string()
})
const storedSchema = draftSchema.extend({ updatedAt: z.number().int().nonnegative() })

/** Serialize updates per document, so closing or saving cannot race an older background write. */
export function createRecoveryStore(folder: string) {
  const pending = new Map<string, Promise<void>>()
  const active = new Set<string>()
  function schedule(id: string, op: () => Promise<void>) {
    const prev = pending.get(id) ?? Promise.resolve()
    const next = prev.then(op, op).finally(() => {
      if (pending.get(id) === next) pending.delete(id)
    })
    pending.set(id, next)
    return next
  }
  const discard = (key: unknown) => {
    const id = draftSchema.shape.id.parse(key)
    active.delete(id)
    return schedule(id, async () => {
      try {
        await unlink(join(folder, id + '.json'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    })
  }
  return {
    save(value: unknown) {
      const draft = draftSchema.parse(value)
      const { id } = draft
      const updatedAt = Date.now()
      active.add(id)
      return schedule(id, async () => {
        await mkdir(folder, { recursive: true })
        const temporary = join(folder, randomUUID() + '.tmp')
        try {
          await writeFile(temporary, JSON.stringify({ ...draft, updatedAt }), { flag: 'wx', flush: true })
          await rename(temporary, join(folder, id + '.json'))
        } catch (error) {
          await unlink(temporary).catch(() => undefined)
          throw error
        }
      })
    },
    async list() {
      await Promise.allSettled(pending.values())
      const files = await readdir(folder, { withFileTypes: true }).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        return []
      })
      const found: z.infer<typeof storedSchema>[] = []
      for (const file of files) {
        const id = file.name.slice(0, -5)
        if (!file.isFile() || !file.name.endsWith('.json') || !idPattern.test(id)) continue
        try {
          const record = storedSchema.parse(JSON.parse(await readFile(join(folder, file.name), 'utf8')))
          if (id === record.id) found.push(record)
        } catch {
          // A damaged snapshot stays on disk and cannot prevent restoring a different tab.
        }
      }
      return found.sort((a, b) => b.updatedAt - a.updatedAt)
    },
    discard,
    async discardActive() {
      await Promise.all([...active].map(discard))
      await Promise.all(pending.values())
    }
  }
}
