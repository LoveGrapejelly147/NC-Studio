import { readFile, writeFile } from 'node:fs/promises'
import { isUtf8 } from 'node:buffer'
import type { OpenedFile } from '../preload/api'

type Encoding = 'utf8' | 'utf8-bom' | 'utf16le' | 'utf16be' | 'latin1'
type ProgramContent = Pick<OpenedFile, 'text' | 'encodingOptions'>
const encodings = new Map<string, Encoding>()

/** The untagged legacy path returns alternatives. The window must ask which one to import as a copy. */
export function decodeProgram(bytes: Buffer): ProgramContent & { encoding: Encoding } {
  const utf16 = bytes.length % 2 === 0 && bytes.length >= 2
    ? bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf16be' : null
    : null
  if (utf16) {
    const body = Buffer.from(bytes.subarray(2))
    return { encoding: utf16, text: (utf16 === 'utf16be' ? body.swap16() : body).toString('utf16le') }
  }
  if (isUtf8(bytes) && !bytes.includes(0)) {
    const text = bytes.toString('utf8')
    return text.startsWith('\ufeff') ? { text: text.slice(1), encoding: 'utf8-bom' } : { text, encoding: 'utf8' }
  }
  const text = bytes.toString('latin1')
  const encodingOptions: NonNullable<ProgramContent['encodingOptions']> = []
  // Use strict decoders so an unavailable interpretation cannot silently replace bytes.
  for (const label of ['GB18030', 'Big5', 'Windows-1252', 'UTF-16LE', 'UTF-16BE']) {
    if (label.startsWith('UTF-16') && !bytes.includes(0)) continue
    try {
      const decoded = new TextDecoder(label, { fatal: true }).decode(bytes)
      if (!decoded.includes('\0')) encodingOptions.push({ label, text: decoded })
    } catch {
      // Not valid in this encoding.
    }
  }
  encodingOptions.push({ label: 'Latin-1', text })
  return { text, encoding: 'latin1', encodingOptions }
}

/** Interactive opens always use this function to receive the preview alternatives. */
export async function readProgramFile(path: string): Promise<ProgramContent> {
  const { encoding, ...content } = decodeProgram(await readFile(path))
  encodings.set(path, encoding)
  return content
}

/** Round-trip helper for legacy Latin-1 files with a known encoding. */
export async function readProgramText(path: string): Promise<string> {
  return (await readProgramFile(path)).text
}

export async function writeProgramText(path: string, text: string, source: string, createNew = false): Promise<void> {
  let encoding = encodings.get(source) ?? 'utf8'
  if (encoding === 'latin1' && Buffer.from(text, 'latin1').toString('latin1') !== text) encoding = 'utf8'
  const bytes = encoding === 'utf16be' || encoding === 'utf16le'
    ? Buffer.from('\ufeff' + text, 'utf16le')
    : Buffer.from(encoding === 'utf8-bom' ? '\ufeff' + text : text, encoding === 'latin1' ? 'latin1' : 'utf8')
  await writeFile(path, encoding === 'utf16be' ? bytes.swap16() : bytes, { flag: createNew ? 'wx' : 'w' })
  encodings.set(path, encoding)
}
