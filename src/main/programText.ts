import { readFile, writeFile } from 'node:fs/promises'
import { isUtf8 } from 'node:buffer'

// Keep the original encoding of older western programs, unless the edit needs UTF-8.
// A newly created file always uses UTF-8. Never truncate Chinese comments to one byte.
const legacy = new Set<string>()

export async function readProgramText(path: string): Promise<string> {
  const bytes = await readFile(path)
  if (isUtf8(bytes)) {
    legacy.delete(path)
    return bytes.toString('utf8')
  }
  legacy.add(path)
  return bytes.toString('latin1')
}

export async function writeProgramText(path: string, text: string, source: string): Promise<void> {
  const useLegacy = legacy.has(source) && Buffer.from(text, 'latin1').toString('latin1') === text
  await writeFile(path, text, useLegacy ? 'latin1' : 'utf8')
  if (useLegacy) legacy.add(path)
  else legacy.delete(path)
}
