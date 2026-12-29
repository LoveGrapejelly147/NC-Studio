import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, type MenuItemConstructorOptions } from 'electron'
import { DEFAULT_LANGUAGE, LANGUAGES, isLanguage, translate, type Language, type MessageKey, type Params } from '../i18n'
import { CHANNELS, type MenuCommand, type OpenedFile, type SaveProjectRequest } from '../preload/api'
import appIcon from '../../build/icon.png?asset'
import { parseOpenedFile, parseSaveProjectRequest } from './ipcInput'
import { deleteLibrary, listLibraries, saveLibrary } from './libraries'
import { addRecent, hasRecent, listRecent, loadRecent, removeRecent } from './recent'
import { setValidationLanguage } from '../core/config/load'
import { readProgramFile, writeProgramText } from './programText'
import { createRecoveryStore } from './recovery'
import { createTrustedPaths } from './trustedPaths'

app.commandLine.appendSwitch('disable-background-networking')
if (process.platform === 'win32') app.setAppUserModelId('cn.ncstudio.training.desktop')
// Preserve an explicit profile for portable and automated runs.
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), 'NC-Studio-Training'))

const PROJECT_EXTENSION = 'cncsim'
const PROGRAM_EXTENSIONS = ['nc', 'tap', 'ngc', 'cnc', 'min', 'txt', 'iso', 'mpf', 'eia', 'ptp']
const isMac = process.platform === 'darwin'

// The renderer owns the language choice and reports it on start and on every change.
let language: Language = DEFAULT_LANGUAGE
/** The window reports unsaved program changes, so closing it can ask first. */
let dirty = false
const trusted = createTrustedPaths(hasRecent)
const drafts = createRecoveryStore(join(app.getPath('userData'), 'recovery'))

const t = (key: MessageKey, params?: Params) => translate(language, key, params)

// Built-in role menus (fileMenu, viewMenu…) always show Electron's English labels,
// so every item is listed here with a role for the behavior and a translated label.
function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: t('menu.file'),
      submenu: [
        { label: t('menu.newProgram'), accelerator: 'CmdOrCtrl+N', click: (_item, win) => sendCommand(win, 'new') },
        {
          label: t('menu.openProgram'),
          accelerator: 'CmdOrCtrl+O',
          click: (_item, win) => void openProgramFromMenu(win instanceof BrowserWindow ? win : undefined)
        },
        {
          label: t('menu.openRecent'),
          submenu: recentMenu()
        },
        { label: t('menu.examples'), click: (_item, win) => sendCommand(win, 'start:examples') },
        { label: t('menu.exercises'), click: (_item, win) => sendCommand(win, 'start:exercises') },
        { type: 'separator' },
        { label: t('menu.save'), accelerator: 'CmdOrCtrl+S', click: (_item, win) => sendCommand(win, 'save') },
        { label: t('menu.saveAs'), accelerator: 'CmdOrCtrl+Shift+S', click: (_item, win) => sendCommand(win, 'saveAs') },
        { label: t('menu.saveProject'), accelerator: 'CmdOrCtrl+Alt+S', click: (_item, win) => sendCommand(win, 'saveProject') },
        { type: 'separator' },
        { label: t('menu.closeTab'), accelerator: 'CmdOrCtrl+W', click: (_item, win) => sendCommand(win, 'closeTab') },
        {
          label: t('menu.home'),
          accelerator: 'CmdOrCtrl+Shift+H',
          click: (_item, win) => {
            if (win instanceof BrowserWindow) win.webContents.send(CHANNELS.showStart)
          }
        },
        { type: 'separator' },
        isMac ? { role: 'close', label: t('menu.closeWindow'), accelerator: 'CmdOrCtrl+Shift+W' } : { role: 'quit', label: t('menu.quit') }
      ]
    },
    {
      label: t('menu.view'),
      submenu: [
        { label: t('layout.machine'), accelerator: 'CmdOrCtrl+1', click: (_item, win) => sendCommand(win, 'layout:machine') },
        { label: t('layout.model'), accelerator: 'CmdOrCtrl+2', click: (_item, win) => sendCommand(win, 'layout:model') },
        {
          label: t('menu.views'),
          submenu: [
            // No accelerator: on macOS a one-key menu shortcut would take the F key away from the program editor
            { label: `${t('view.fit')}  (F)`, click: (_item, win) => sendCommand(win, 'view:fit') },
            { type: 'separator' },
            { label: t('menu.viewIso'), click: (_item, win) => sendCommand(win, 'view:iso') },
            { label: t('menu.viewTop'), click: (_item, win) => sendCommand(win, 'view:top') },
            { label: t('menu.viewFront'), click: (_item, win) => sendCommand(win, 'view:front') },
            { label: t('menu.viewSide'), click: (_item, win) => sendCommand(win, 'view:side') }
          ]
        },
        { label: t('menu.learn'), click: (_item, win) => sendCommand(win, 'learn') },
        { type: 'separator' },
        { role: 'reload', label: t('menu.reload') },
        { role: 'forceReload', label: t('menu.forceReload') },
        { role: 'toggleDevTools', label: t('menu.toggleDevTools') },
        { type: 'separator' },
        { role: 'resetZoom', label: t('menu.resetZoom') },
        { role: 'zoomIn', label: t('menu.zoomIn') },
        { role: 'zoomOut', label: t('menu.zoomOut') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('menu.toggleFullscreen') }
      ]
    },
    {
      label: t('menu.window'),
      submenu: [
        { role: 'minimize', label: t('menu.minimize') },
        ...(isMac ? [{ role: 'zoom' as const, label: t('menu.zoom') }] : []),
        { role: 'close', label: t('menu.closeWindow'), accelerator: 'CmdOrCtrl+Shift+W' }
      ]
    },
    {
      label: t('menu.settings'),
      submenu: [
        {
          label: t('menu.language'),
          // Each language is listed in its own name, so it can be found from any UI language.
          submenu: LANGUAGES.map((l) => ({
            label: l.label,
            type: 'radio' as const,
            checked: l.code === language,
            click: () => applyLanguage(l.code)
          }))
        }
      ]
    },
    {
      role: 'help',
      label: t('menu.help'),
      submenu: [
        { label: t('menu.tour'), click: (_item, win) => sendCommand(win, 'tour') },
        { label: t('menu.shortcuts'), click: (_item, win) => sendCommand(win, 'shortcuts') }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function sendCommand(win: Electron.BaseWindow | undefined, command: MenuCommand): void {
  if (win instanceof BrowserWindow) win.webContents.send(CHANNELS.menuCommand, command)
}

async function saveProgram(win: BrowserWindow | undefined, file: OpenedFile, saveAs: boolean): Promise<OpenedFile | null> {
  let path = file.path
  if (file.createNew || saveAs || !trusted.has(path) || !existsSync(dirname(path))) {
    const opts = {
      title: t('dialog.saveProgram'),
      defaultPath: isAbsolute(path) ? path : file.name,
      filters: [
        { name: t('dialog.filterCnc'), extensions: PROGRAM_EXTENSIONS },
        { name: t('dialog.filterAll'), extensions: ['*'] }
      ]
    }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    path = r.filePath
  }
  await writeProgramText(path, file.text, file.path, file.createNew)
  trusted.grant(path)
  addRecent(path)
  recentChanged()
  return { name: basename(path), path, text: file.text }
}

function recentMenu(): MenuItemConstructorOptions[] {
  const items = listRecent()
  if (!items.length) return [{ label: t('menu.noRecent'), enabled: false }]
  return [
    ...items.map((i) => ({
      label: i.name,
      sublabel: i.path,
      enabled: !i.missing,
      click: (_item: Electron.MenuItem, win: Electron.BaseWindow | undefined) => {
        void readProgram(i.path).then((file) => {
          if (file && win instanceof BrowserWindow) win.webContents.send(CHANNELS.fileOpened, file)
        })
      }
    })),
    { type: 'separator' },
    { label: t('menu.clearRecent'), click: () => clearRecent() }
  ]
}

/** Recent list changed: rebuild the menu and refresh the start screen. */
function recentChanged(): void {
  buildMenu()
  const items = listRecent()
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(CHANNELS.recentChanged, items)
}

function clearRecent(): void {
  for (const i of listRecent()) removeRecent(i.path)
  recentChanged()
}

/**
 * Reads a program (or a project and its program) from disk and records it as recent; null if it is gone.
 * Only for paths the user chose (dialog, recent list): they become trusted for saving.
 */
async function readProgram(path: string): Promise<OpenedFile | null> {
  if (!existsSync(path)) {
    recentChanged()
    return null
  }
  trusted.grant(path)
  addRecent(path)
  recentChanged()
  if (extname(path).toLowerCase() !== `.${PROJECT_EXTENSION}`) return { name: basename(path), path, ...await readProgramFile(path) }

  // Project: the renderer validates it; here only its program path is needed
  const projectText = await readFile(path, 'utf8')
  let program = ''
  try {
    const p = (JSON.parse(projectText) as { program?: unknown }).program
    if (typeof p === 'string') program = resolve(dirname(path), p)
  } catch {
    // invalid JSON: reported by the renderer's validation
  }
  const found = program !== '' && existsSync(program)
  if (found) trusted.grant(program)
  return {
    name: program ? basename(program) : basename(path),
    path: program,
    ...(found ? await readProgramFile(program) : { text: '' }),
    project: { path, text: projectText, programMissing: !found }
  }
}

async function saveProject(win: BrowserWindow | undefined, req: SaveProjectRequest, saveAs: boolean): Promise<string | null> {
  let path = req.projectPath
  if (req.createNew || saveAs || !trusted.has(path)) {
    const opts = {
      title: t('dialog.saveProject'),
      defaultPath: join(dirname(req.programPath), `${basename(req.programPath, extname(req.programPath))}.${PROJECT_EXTENSION}`),
      filters: [{ name: t('dialog.filterProject'), extensions: [PROJECT_EXTENSION] }]
    }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (r.canceled || !r.filePath) return null
    path = r.filePath
  }
  // Relative with "/" so the project keeps working when the folder moves or opens on another OS
  const program = relative(dirname(path), req.programPath).split(sep).join('/')
  if (resolve(path).toLowerCase() === resolve(req.programPath).toLowerCase()) throw new Error('工程与 NC 文件不能使用同一路径')
  await writeFile(path, `${JSON.stringify({ ...req.project, program }, null, 2)}\n`, { encoding: 'utf8', flag: req.createNew ? 'wx' : 'w' })
  trusted.grant(path)
  addRecent(path)
  recentChanged()
  return path
}

/** Language picked in the native menu: rebuild the menu and tell every window. */
function applyLanguage(lang: Language): void {
  if (lang === language) return
  language = lang
  setValidationLanguage(lang)
  buildMenu()
  for (const w of BrowserWindow.getAllWindows()) {
    w.setTitle(t('app.name'))
    w.webContents.send(CHANNELS.languageChanged, lang)
  }
}

async function chooseProgram(win: BrowserWindow | undefined): Promise<OpenedFile | null> {
  const opts = {
    title: t('dialog.openProgram'),
    properties: ['openFile'] as Array<'openFile'>,
    filters: [
      { name: t('dialog.filterCncOrProject'), extensions: [...PROGRAM_EXTENSIONS, PROJECT_EXTENSION] },
      { name: t('dialog.filterCnc'), extensions: PROGRAM_EXTENSIONS },
      { name: t('dialog.filterProject'), extensions: [PROJECT_EXTENSION] },
      { name: t('dialog.filterAll'), extensions: ['*'] }
    ]
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const path = r.filePaths[0]
  if (r.canceled || !path) return null
  return readProgram(path)
}

async function openProgramFromMenu(win: BrowserWindow | undefined): Promise<void> {
  const target = win ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const file = await chooseProgram(target)
  if (file && target) target.webContents.send(CHANNELS.fileOpened, file)
}

function createWindow(): BrowserWindow {
  const { width: workW, height: workH } = screen.getPrimaryDisplay().workAreaSize
  const width = Math.min(1400, workW - 24)
  const height = Math.min(880, workH - 24)
  const win = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(840, width),
    minHeight: Math.min(540, height),
    title: t('app.name'),
    backgroundColor: '#101417',
    // Packaged builds take the icon from the installer; this covers dev mode and the Linux window
    icon: appIcon,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      spellcheck: false,
      sandbox: true
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, url) => {
    const page = (u: string) => u.split('#')[0]
    if (page(url) !== page(win.webContents.getURL())) e.preventDefault()
  })
  win.once('ready-to-show', () => win.show())
  win.on('close', (e) => {
    if (!dirty) return
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: t('dialog.unsavedClose'),
      buttons: [t('dialog.discard'), t('common.cancel')],
      defaultId: 1,
      cancelId: 1
    })
    e.preventDefault()
    if (choice === 0) {
      dirty = false
      // Only the drafts touched by this run. Deferred recovery files stay intact.
      void drafts.discardActive().finally(() => win.destroy()).catch(() => undefined)
    }
  })

  // electron-vite sets ELECTRON_RENDERER_URL in dev mode (Vite server with hot reload).
  const devUrl = !app.isPackaged && process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

ipcMain.handle(CHANNELS.setLanguage, (_e, lang: unknown) => {
  if (isLanguage(lang)) applyLanguage(lang)
})

ipcMain.handle(CHANNELS.exportLesson, async (event, kind: unknown, data: unknown) => {
  if ((kind !== 'lesson' && kind !== 'answer' && kind !== 'report' && kind !== 'cam') || typeof data!=='string' || data.length>4_000_000) throw Error('导出内容无效或超过限制。')
  const win=BrowserWindow.fromWebContents(event.sender)
  if(!win) return false
  const suffix=kind==='cam'?'nccam':kind==='report'?'txt':'json'
  const label=kind==='cam'?'CAM 工艺工程':kind==='report'?'实训复盘报告':kind==='lesson'?'课堂练习包':'实训答卷'
  const picked=await dialog.showSaveDialog(win,{title:'导出'+label,defaultPath:label+'.'+suffix,filters:[{name:label,extensions:[suffix]}]})
  if(picked.canceled||!picked.filePath) return false
  if(extname(picked.filePath).toLowerCase()!=='.'+suffix)throw Error('请保留指定文件扩展名。')
  await writeFile(picked.filePath,(suffix==='txt'?'\uFEFF':'')+data,{encoding:'utf8',flag:'wx'})
  return true
})
ipcMain.handle(CHANNELS.listDrafts, () => drafts.list())
ipcMain.handle(CHANNELS.saveDraft, (_e, draft: unknown) => drafts.save(draft))
ipcMain.handle(CHANNELS.discardDraft, (_e, id: unknown) => drafts.discard(id))
ipcMain.handle(CHANNELS.openFile, (e) => chooseProgram(BrowserWindow.fromWebContents(e.sender) ?? undefined))
ipcMain.handle(CHANNELS.saveFile, (e, value: unknown, saveAs: unknown) => {
  const file = parseOpenedFile(value)
  return file ? saveProgram(BrowserWindow.fromWebContents(e.sender) ?? undefined, file, saveAs === true) : null
})
ipcMain.handle(CHANNELS.saveProject, (e, value: unknown, saveAs: unknown) => {
  const req = parseSaveProjectRequest(value)
  return req ? saveProject(BrowserWindow.fromWebContents(e.sender) ?? undefined, req, saveAs === true) : null
})
ipcMain.handle(CHANNELS.listLibraries, () => listLibraries())
ipcMain.handle(CHANNELS.saveLibrary, (_e, id: unknown, json: unknown) => {
  if (typeof id === 'string' && typeof json === 'string') return saveLibrary(id, json)
})
ipcMain.handle(CHANNELS.deleteLibrary, (_e, id: unknown) => {
  if (typeof id === 'string') return deleteLibrary(id)
})
ipcMain.handle(CHANNELS.setDirty, (_e, value: unknown) => {
  dirty = value === true
})
ipcMain.handle(CHANNELS.listRecent, () => listRecent())
// Only files on the recent list: any other path would let the window read the whole disk
ipcMain.handle(CHANNELS.openRecent, (_e, path: unknown) => (typeof path === 'string' && hasRecent(path) ? readProgram(path) : null))
ipcMain.handle(CHANNELS.removeRecent, (_e, path: unknown) => {
  if (typeof path === 'string') removeRecent(path)
  recentChanged()
  return listRecent()
})

void app.whenReady().then(async () => {
  setValidationLanguage(language)
  session.defaultSession.setSpellCheckerEnabled(false)
  session.defaultSession.setSpellCheckerLanguages([])
  if (app.isPackaged) {
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_request, callback) => callback({ cancel: true })
    )
  }
  await loadRecent()
  buildMenu()
  if (isMac) app.dock?.setIcon(appIcon)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
