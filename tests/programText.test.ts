import { mkdtemp, readFile, unlink, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readProgramText, writeProgramText } from '../src/main/programText'

describe('local NC files', () => {
  it('round-trips Chinese comments, line breaks and older Latin-1 programs without truncation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cncsim-'))
    const path = join(dir, '阶梯轴.nc')
    const text = '%\r\nO1001 (粗车 外圆)\r\nM30\r\n%\r\n'
    try {
      await writeProgramText(path, text, '')
      expect(await readProgramText(path)).toBe(text)
      const old = Buffer.from('%\n(Cabeçote)\nM30\n%', 'latin1')
      await writeFile(path, old)
      await writeProgramText(path, await readProgramText(path), path)
      expect(await readFile(path)).toEqual(old)
      await writeProgramText(path, text, path)
      expect(await readProgramText(path)).toEqual(text)
    } finally {
      await unlink(path)
      await rmdir(dir)
    }
  })
})
