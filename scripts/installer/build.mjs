// SPDX-License-Identifier: GPL-3.0-or-later
// Run after electron-builder --win --x64 --dir --publish never.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    publish: { type: 'string', default: 'never' }, input: { type: 'string' }, output: { type: 'string' }, nsis: { type: 'string' },
    'generate-only': { type: 'boolean' },
  },
})
assert.equal(values.publish, 'never', 'Publishing is disabled.')
assert.equal(process.platform, 'win32', 'Build on Windows with Node 22 or above.')
const here = import.meta.dirname
const project = resolve(here, '../..')
const work = join(here, 'work')
const input = resolve(values.input ?? join(project, 'dist/win-unpacked'))
const output = resolve(values.output ?? join(project, 'dist/NC-Studio-0.7.0-win-x64-setup.exe'))
const license = join(project, 'LICENSE')
const manifestName = 'NC-Studio-Contents.sha256'
const uninstaller = 'Uninstall.exe'

function safe(value) {
  assert(!/["$\r\n*?<>|]/u.test(value), 'Invalid NSIS input: ' + value)
  return value
}
function isInside(parent, path) {
  const rel = relative(parent, path)
  return rel !== '' && !rel.startsWith('..') && !rel.includes(':')
}
assert(isInside(project, output) && /\.exe$/i.test(output), 'Keep the output .exe in this project.')
assert(!isInside(input, output) && !isInside(input, work), 'Do not include build output in the payload.')
assert(!lstatSync(input).isSymbolicLink() && lstatSync(input).isDirectory(), 'Invalid input directory.')
mkdirSync(work, { recursive: true })

async function hash(file) {
  const h = createHash('sha256')
  for await (const block of createReadStream(file)) h.update(block)
  return h.digest('hex')
}

const files = new Map()
const subdirs = []
function enumerate(dir) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name)
    const rel = safe(relative(input, full))
    const stat = lstatSync(full)
    assert(!stat.isSymbolicLink(), 'Link in payload: ' + rel)
    if (stat.isDirectory()) {
      subdirs.push(rel)
      enumerate(full)
    } else {
      assert(stat.isFile(), 'Unexpected payload entry: ' + rel)
      files.set(rel, full)
    }
  }
}
enumerate(input)
const main = [...files.keys()].filter(f => dirname(f) === '.' && /\.exe$/i.test(f))
assert.equal(main.length, 1, 'Expected exactly one application EXE in win-unpacked.')
const executable = main[0]
assert(!/^(CNC Simulator|electron)\.exe$/i.test(executable), 'Refusing the unmodified upstream application.')
assert(files.has('resources\\app.asar'), 'Missing Electron app.asar.')
assert(!files.has('resources\\app-update.yml'), 'Remove the update configuration before building.')
for (const number of ['O1001', 'O1002', 'O2001']) {
  for (const ext of ['nc', 'cncsim']) {
    const prefix = 'resources\\examples\\' + number + '_'
    assert([...files.keys()].some(f => f.startsWith(prefix) && f.endsWith('.' + ext)), 'Missing ' + prefix + '*.' + ext)
  }
}

for (const name of [manifestName, uninstaller, 'NC-Studio-GPL.txt', 'NC-Studio-About.txt']) {
  assert(!existsSync(join(input, name)), 'Reserved installer name already in payload: ' + name)
}
const about = join(work, 'NC-Studio-About.txt')
writeFileSync(about, '\uFEFF' + [
  '数控实训室 NC Studio 0.7.0 · Windows x64',
  '启动程序 / Start: ' + executable,
  '卸载程序 / Uninstall: ' + uninstaller,
  '请将自己的程序和工程保存在安装目录以外。卸载时保留用户新增和修改的文件。',
  'Keep your own projects outside this folder. Added and modified files are kept on uninstall.',
  '',
  '2026-12-31 修改。V0.7.0 P7 开发预览，新增多轮廓、连续工序、英制教学输出和双面余壁分析。国产目标尚未锁版，禁止实机使用。',
  'Modified version of CNC Simulator with Simplified Chinese localization and an offline installer.',
  'Upstream: CNC Simulator v0.23.0 by Ismael Figueiredo',
  'https://github.com/ismael-figueiredo/cnc-simulator/tree/0c30eca35b4b492fc6e0a3ed63b16216d58d3fe0',
  'GPL-3.0-or-later. See NC-Studio-GPL.txt. Provided without warranty.',
  '仅用于教学仿真，结果不能替代实机校验。For training only. Verify independently before machining.',
  '',
].join('\r\n'))
files.set('NC-Studio-GPL.txt', license)
files.set('NC-Studio-About.txt', about)
const digests = new Map()
for (const [rel, full] of files) digests.set(rel, await hash(full))
const manifest = join(work, manifestName)
writeFileSync(manifest, [...digests].map(([file, digest]) => digest + '  ' + file + '\r\n').join(''))
const identity = await hash(manifest)
const maxRelative = Math.max(...[...files.keys(), manifestName, uninstaller].map(s => s.length))
assert(maxRelative < 224, 'Payload nesting exceeds the supported Windows path length.')

// Never trust on-disk file lists during removal. Embed only validated relative
// names and their build-time digests directly into the uninstaller.
const lines = [
  '!define SETUP_EXE "' + safe(output) + '"',
  '!define APP_EXE "' + safe(executable) + '"',
  '!define GPL "' + safe(license) + '"',
  '!define UNINSTALLER "' + uninstaller + '"',
  '!define MANIFEST "' + manifestName + '"',
  '!define MANIFEST_HASH "' + identity + '"',
  '!define MAX_ROOT ' + (245 - maxRelative),
  '!macro DeployFiles',
]
let current = ''
for (const [rel, full] of [...files, [manifestName, manifest]]) {
  const folder = dirname(rel)
  if (folder !== current) {
    const suffix = folder === '.' ? '' : '\\' + folder
    lines.push('  SetOutPath "$INSTDIR' + suffix + '"', '  IfErrors InstallFailed')
    current = folder
  }
  lines.push('  File "/oname=' + basename(rel) + '" "' + safe(full) + '"', '  IfErrors InstallFailed')
}
lines.push('!macroend', '!macro CheckFolders')
for (const dir of subdirs) {
  lines.push('  StrCpy $R0 "$INSTDIR\\' + dir + '"', '  Call un.CheckFolder')
}
lines.push('!macroend', '!macro RemoveFiles')
for (const rel of [executable, ...[...files.keys()].filter(f => f !== executable)]) {
  lines.push('  StrCpy $R0 "$INSTDIR\\' + rel + '"', '  StrCpy $R1 "' + digests.get(rel) + '"', '  Call un.RemoveFile')
}
for (const dir of subdirs.reverse()) lines.push('  RMDir "$INSTDIR\\' + dir + '"')
lines.push('!macroend', '')
writeFileSync(join(work, 'payload.nsh'), '\uFEFF' + lines.join('\r\n'))
process.stdout.write(JSON.stringify({ input, executable, payloadFiles: files.size - 2, manifest, manifestSha256: identity }) + '\n')

if (!values['generate-only']) {
  const cache = process.env.ELECTRON_BUILDER_CACHE ?? join(project, '.cache/builder')
  let nsis = values.nsis ? resolve(values.nsis) : (existsSync(cache) ? readdirSync(cache, { recursive: true }) : [])
    .filter(f => /(^|\\)makensis\.exe$/i.test(f))
    .map(f => join(cache, f))
    .find(f => existsSync(join(dirname(f), 'Include/MUI2.nsh')))
  if (!nsis && !values.nsis) {
    const { getMakeNsisPath } = await import('../../node_modules/app-builder-lib/out/toolsets/windows.js')
    nsis = (await getMakeNsisPath()).path
  }
  assert(nsis, 'Specify the local NSIS compiler with --nsis <path-to-makensis.exe>.')
  const nsisRoot = [dirname(nsis), resolve(dirname(nsis), '..')].find(p => existsSync(join(p, 'Include/MUI2.nsh')))
  assert(nsisRoot, 'Cannot locate NSIS Include/MUI2.nsh.')
  assert(!existsSync(output), 'Output exists. Preserve prior builds with a new --output path.')
  mkdirSync(dirname(output), { recursive: true })
  const result = spawnSync(nsis, ['-V3', '-INPUTCHARSET', 'UTF8', 'setup.nsi'], {
    cwd: here, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, NSISDIR: nsisRoot, TEMP: work, TMP: work },
  })
  if (result.error) throw result.error
  assert.equal(result.status, 0, 'NSIS compilation failed.')
  assert(lstatSync(output).isFile() && lstatSync(output).size > 0, 'No installer produced.')
  process.stdout.write(JSON.stringify({ output, sha256: await hash(output) }) + '\n')
}
