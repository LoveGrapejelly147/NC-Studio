import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, unlink, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createRecoveryStore } from '../src/main/recovery'
import { decodeProgram, readProgramFile, writeProgramText } from '../src/main/programText'
import { parseProgram } from '../src/core/program/parse'
import { parseOpenedFile, parseSaveProjectRequest } from '../src/main/ipcInput'

const draft = (name: string) => ({
  id: randomUUID(), name, text: '%\r\n(初稿)\n', source: name, projectSource: name + '.cncsim',
  project: JSON.stringify({ format: 'cnc-simulator-project', version: 1, program: name, machine: 'romi-gl300', control: 'fanuc-0i-tf-system-b' })
})

async function temporary(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'nc-edit-'))
  try {
    await run(dir)
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name))
    await rmdir(dir)
  }
}

describe('T02-02 desktop file formats', () => {
  const text = '%\r\nO0001 (圆弧)\rG90;\nM30;\r\n%'
  it.each([
    ['原文.NC', Buffer.from(text)],
    ['包含标记.TAP', Buffer.from('\ufeff' + text)],
    ['试验.TXT', Buffer.from('\ufeff' + text, 'utf16le')],
    ['大端序.nc', Buffer.from('\ufeff' + text, 'utf16le').swap16()]
  ] as const)('preserves line endings, text and encoding for %s', async (name, source) => {
    await temporary(async (dir) => {
      const input = join(dir, name)
      const output = join(dir, '副本' + name)
      await writeFile(input, source)
      const file = await readProgramFile(input)
      expect(file).toEqual({ text })
      await writeProgramText(output, file.text, input)
      expect(await readFile(output)).toEqual(source)
    })
  })
  it('parses CR-only and mixed line endings with matching physical line numbers', () => {
    expect(parseProgram(text, 'parentheses').blocks.map((b) => b.line)).toEqual([1, 2, 3])
  })
  it('offers distinct interpretations for GBK bytes without guessing and writing', () => {
    const gbk = Buffer.from([0x28,0xd6,0xd0,0xce,0xc4,0x29,0x0d,0x0a])
    const options = decodeProgram(gbk).encodingOptions
    expect(options).toContainEqual({ label: 'GB18030', text: '(中文)\r\n' })
    expect(options).toContainEqual({ label: 'Latin-1', text: gbk.toString('latin1') })
    expect(decodeProgram(Buffer.from([0xfe])).encodingOptions).toEqual([{ label: 'Windows-1252', text: 'þ' }, { label: 'Latin-1', text: 'þ' }])
  })
})

describe('T02-06 desktop recovery', () => {
  it('isolates tabs, keeps the latest revision and rejects path traversal', async () => {
    await temporary(async (dir) => {
      const store = createRecoveryStore(dir)
      const first = draft('主程序.nc')
      const second = draft('另一工程.nc')
      const changed = { ...first, text: '(改后)\r\n' }
      await Promise.all([store.save(first), store.save(second), store.save(changed)])
      await writeFile(join(dir, randomUUID() + '.json'), '{')
      const afterCrash = createRecoveryStore(dir)
      const recovered = await afterCrash.list()
      expect(recovered).toHaveLength(2)
      expect(recovered.every((d) => d.updatedAt > 0 && d.updatedAt <= Date.now())).toBe(true)
      expect(recovered.find((d) => d.id === changed.id)).toMatchObject(changed)
      expect(recovered.find((d) => d.id === second.id)).toMatchObject(second)
      expect(() => store.save({ ...first, id: '../other' })).toThrow()
      expect(() => store.discard('../other')).toThrow()
      await afterCrash.save(changed)
      await afterCrash.discardActive()
      expect(await afterCrash.list()).toMatchObject([second])
      await Promise.all([afterCrash.save(second), afterCrash.discard(second.id)])
      expect(await afterCrash.list()).toEqual([])
    })
  })
  it('never overwrites an existing path during recovery or transcoding', async () => {
    await temporary(async (dir) => {
      const path = join(dir, '已有文件.nc')
      await writeFile(path, 'old')
      await expect(writeProgramText(path, '新', '', true)).rejects.toMatchObject({ code: 'EEXIST' })
      expect(await readFile(path, 'utf8')).toBe('old')
      const out = join(dir, '另存.nc')
      await writeProgramText(out, '已恢复', '', true)
      expect(await readFile(out, 'utf8')).toBe('已恢复')
    })
  })
  it('preserves create-new flags while removing unrelated IPC fields', () => {
    expect(parseOpenedFile({ name: 'new', path: '', text: '恢复', createNew: true, force: true })).toEqual({ name: 'new', path: '', text: '恢复', createNew: true })
    expect(parseSaveProjectRequest({ project: {}, programPath: 'saved.nc', projectPath: '', createNew: true })?.createNew).toBe(true)
  })
})
