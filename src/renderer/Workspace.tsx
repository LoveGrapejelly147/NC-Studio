import {Compare,ReadOnly,title as configTitle,type Request} from './compat/Compare'
import {digest} from '../core/compat/digest'
import {bind,profile} from '../core/compat/profiles'
import {identify} from './lessons/locate'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref
} from 'react'
import {
  compareParts,
  holderOf,
  keepStockOnTable,
  type SimulationInput,
  stockFromPath,
  toolMount,
  workZero,
  type Control,
  type Diagnostic,
  type Exercise,
  type Move,
  type Machine,
  type Stock,
  type Tool,
  type ToolLibrary,
  type ToolOffsets,
  type WorkOffsets,
  isLathe,
  machineKind,
  radialTools as radialToolsOf,
  tableLayout,
} from '@core/index'
import { Classroom } from './lessons/Classroom'
import { useClassroom } from './lessons/useClassroom'
import type { Snapshot } from './lessons/process'
import type { MenuCommand } from '../preload/api'
import { EXERCISES, isExample, type BundledConfigs, type Program } from './bundled'
import { MillTraining, MillExtras } from './training/MillTraining'
import { LatheTraining } from './training/LatheTraining'
import { LatheExtras } from './training/LatheExtras'
import { Interlock, StopKey, teachingMachine, useInterlock } from './training/Interlock'
import type { TrainingProps } from './training/types'
import { TracePanel, type TraceChoice } from './components/TracePanel'
import type { SurfaceTrace } from './surfaceTrace'
import { CodeView } from './components/CodeView'
import { ProgramEditor, type EditorHandle } from './components/ProgramEditor'
import { CncModal } from './components/CncModal'
import { Player, type PanelState, type Strip } from './components/Player'
import { toolColor } from './toolColors'
import { PositionAll } from './components/PositionPanel'
import { GROUPS, groupOf, SoftKeys, type Screen } from './components/SoftKeys'
import { MdiKeypad } from './components/MdiKeypad'
import { OperatorPanel } from './components/OperatorPanel'
import { StatusHeader } from './components/StatusHeader'
import { StockEditor } from './components/StockEditor'
import { ToolEditor } from './components/ToolEditor'
import { ToolOffsetsEditor } from './components/ToolOffsetsEditor'
import { WorkOffsetsEditor } from './components/WorkOffsetsEditor'
import { PATH_COLORS, Viewport3D } from './components/Viewport3D'
import type { ViewKind } from './views'
import { ViewToolbar } from './components/ViewToolbar'
import { FeatureTree } from './components/FeatureTree'
import { AlarmLine } from './components/AlarmLine'
import { diagnosticText } from '@i18n/diagnosticText'
import { alarmText, machineText } from '@i18n/machineText'
import { useI18n } from './i18n'
import { useCodePanel } from './useCodePanel'
import { useDocumentDraft } from './useDocumentDraft'
import { useDisplayOptions } from './useDisplayOptions'
import { usePlayback } from './usePlayback'
import { collisionsOf, fixtureHitAt, holderHitAt } from './collisions'
import { Messages } from './components/Messages'
import { ControlBlock, MachineBlock, ProjectBlock, StockBlock, stockSummary, ToolOffsetsBlock, ToolsBlock, WorkOffsetsBlock } from './components/SetupBlocks'
import { documentStart, templateTexts, type DocInit } from './documentStart'
import { lineMarks, sortDiagnostics } from './messages'
import { simulationInput } from './simulationInput'
import { ExerciseCard, type ExerciseCheck } from './components/ExerciseCard'
import { explainLine, helpForWord } from './help'
import { useLibraries } from './libraries'
import { readFlag, storage, usePlatform, writeFlag } from './platform'
import { defaultSetup, offsetsFor, projectData, type Setup } from './project'
import { createSimulator } from './simulation'
import { renderPart, thumbKey, writeThumb } from './thumbnail'
import { distanceToGo, formatTime, operations, pointAlong, positionAlong, stopTimes, type Overrides } from './playback'



const NO_MOVES: readonly Move[] = []

const overridesOf = (p: PanelState): Overrides => ({ feed: p.feed / 100, rapid: p.rapid / 100, spindle: p.spindle / 100 })

/** Page titles as the control shows them. */
const PAGE_TITLES: Record<Screen, string> = {
  pos: 'POSITION (ALL)',
  prog: 'PROGRAM',
  graph: 'PROGRAM CHECK',
  offset: 'OFFSET',
  work: 'WORK COORDINATES',
  msg: 'ALARM MESSAGE',
  setting: 'SYSTEM'
}
const ORTHO_KEY = 'cncsim.ortho'

/** Machine (one control screen with soft keys) or 3D model (program, 3D view, feature panel). */
export type Layout = 'machine' | 'model'

/** What the tab strip and the status bar show about a document. */
export interface DocState {
  title: string
  dirty: boolean
  /** Project (.cncsim) or a program alone (.nc). */
  kind: 'project' | 'program'
}

/** Commands the shell forwards to the document in front (menus, keyboard). */
export interface WorkspaceHandle {
  command: (command: MenuCommand) => void
  /** Asks before throwing away unsaved edits; true when the tab may close. */
  canClose: () => boolean
}

interface Props {
  onCopy:(init:DocInit)=>void
  init: DocInit
  cfg: BundledConfigs
  /** Only the tab in front draws the 3D view, plays and takes keys. */
  active: boolean
  layout: Layout
  learn: boolean
  onLearn: (on: boolean) => void
  /** HELP key: the shell shows the tour. */
  onHelp: () => void
  onState: (state: DocState) => void
  ref?: Ref<WorkspaceHandle>
}

/** One open document: its program, machine, setup and simulation, shown in the machine or 3D model layout. */
export function Workspace(props:Props){
  const {t}=useI18n()
  const [start]=useState(()=>documentStart(props.init,props.cfg,EXERCISES,templateTexts(t)))
  const announce=props.onState
  useEffect(()=>{
    if(start.problem)announce({title:'只读 · '+start.program.name,dirty:false,kind:'project'})
  },[start,announce])
  return start.problem?<ReadOnly {...props} start={start}/>:<WorkDocument {...props} start={start}/>
}
function WorkDocument({ init, cfg, active, layout, learn, onLearn, onHelp, onState, ref, onCopy, start }: Props & {start:ReturnType<typeof documentStart>}) {
  const { lang, t, l } = useI18n()
  const platform = usePlatform()
  // Everything the document starts with comes from what was opened
  const {machineId,controlId}=start
  const machine = cfg.machines.find((m) => m.id === machineId)
  const control = cfg.controls.find((c) => c.id === controlId)
  const [program, setProgram] = useState<Program>(start.program)
  // EDIT: the text is in CodeMirror (read it with editor.current.getText()); MEM: read-only run screen
  const [mode, setMode] = useState<'mem' | 'edit'>(start.mode)
  const [savedText, setSavedText] = useState<string | null>(start.dirty ? null : start.program.text)
  const textDirty = savedText !== program.text
  const editor = useRef<EditorHandle>(null)
  /** Bumped on each edit: the path is recomputed a moment after typing stops. */
  const [editTick, setEditTick] = useState(0)
  // Stock, tools and work offsets: from the open project, or the machine's defaults
  const [setup, setSetup] = useState<Setup>(start.setup)
  /** The .cncsim file the setup came from, or null for a program opened alone. */
  const [projectPath, setProjectPath] = useState<string | null>(start.projectPath)
  const copy = 'copy' in init ? init.copy : undefined
  const original=init.kind==='project'?init.project.binding:undefined
  const [entry]=useState(()=>original??(machine&&control?bind(machine,control):undefined))
  const [panel, setPanel] = useState<PanelState>({ singleBlock: false, optionalStop: false, blockSkip: entry?.skip??false, feed: 100, rapid: 100, spindle: 100 })
  const binding=useMemo(()=>entry?{...entry,skip:panel.blockSkip}:undefined,[entry,panel.blockSkip])
  const savedBinding=original||init.kind==='new'||init.kind==='program'?binding:undefined
  const [preview,setPreview]=useState<{src:Request;dest:Request}>()
  const [runId,setRunId]=useState('')
  const draft = useDocumentDraft(platform.recovery, program, copy, machineId, controlId, setup, projectPath, textDirty,savedBinding)
  const dirty = draft.dirty
  // One worker for the tab's lifetime: closing the tab stops it
  const [simulator] = useState(createSimulator)
  useEffect(() => simulator.dispose, [simulator])
  const [busy, setBusy] = useState(false)
  // Operator panel: single block, M01, block delete and overrides, as on the machine
  /** Lines where playback stops before running them. */
  const [breakpoints, setBreakpoints] = useState<ReadonlySet<number>>(() => new Set())
  const { fontSize, codeWidth, changeFont, startResize, resetWidth } = useCodePanel()
  const [stale, setStale] = useState(false)
  const [trace, setTrace] = useState<TraceChoice | null>(null)
  const [side, setSide] = useState<'status' | 'job' | 'trace' | 'diagnostics' | 'lab'>(teachingMachine(machineId) ? 'lab' : 'status')
  const [hidden, setHidden] = useState({ code: false, view: false, side: false, time: false })
  function reveal(next: typeof side) {
    setSide(next)
    setHidden(h => ({ ...h, side: false }))
  }
  /** Page of the machine layout picked with the soft keys. */
  const [screen, setScreen] = useState<Screen>('graph')
  const [view, setView] = useState<{ kind: ViewKind; n: number }>({ kind: 'iso', n: 0 })
  /** Orthographic camera (as in CAD programs) or perspective; kept for the next documents. */
  const [ortho, setOrtho] = useState(() => readFlag(storage, ORTHO_KEY, true))
  /** Operation picked in the feature tree (highlighted in 3D), -1 for none. */
  const [selectedOp, setSelectedOp] = useState(-1)
  /** An MDI key was pressed outside EDIT: the title bar says to switch mode. */
  const [mdiNotice, setMdiNotice] = useState(false)
  /** Picture of the finished part (top of the feature tree, and the recent files list). */
  const [partThumb, setPartThumb] = useState<string | null>(null)
  /** 3D view: show the stock as the whole program leaves it, wherever playback is. */
  const [follow, setFollow] = useState(false)
  /** Measuring session in the 3D view, 0 when off (each new session starts with no points). */
  const [measuring, setMeasuring] = useState(0)
  /** Guided exercise open, and the result of its last check. */
  const [exercise, setExercise] = useState<{ id: string; exercise: Exercise } | null>(start.exercise)
  const [exerciseCheck, setExerciseCheck] = useState<ExerciseCheck | null>(null)
  const [speed, setSpeed] = useState(20)
  const { display, changeDisplay } = useDisplayOptions()
  const libraries = useLibraries()
  const [editingTools, setEditingTools] = useState(false)
  const [editingStock, setEditingStock] = useState(false)
  const [editingOffsets, setEditingOffsets] = useState(false)
  const [editingToolOffsets, setEditingToolOffsets] = useState(false)

  const lines = useMemo(() => program.text.split(/\r\n?|\n/), [program])
  /** First block of the program (skips the % leader and blank lines): where RESET puts the cursor. */
  const startLine = useMemo(() => Math.max(0, lines.findIndex((l) => l.trim() !== '' && l.trim() !== '%')), [lines])
  // Simulated in the worker as soon as the tab opens (below), then played back like the control does
  const playback = usePlayback({ speed, singleBlock: panel.singleBlock, optionalStop: panel.optionalStop, breakpoints })
  const { timeline: tl, time, playing, atReset, index, fraction, runState, ended, seek, seekMove, jumpToLine } = playback
  const rig = useInterlock(machineId, playback.pause, index)
  const classroom=useClassroom(init.kind==='project'&&!!init.classroom,index)
  const locked=classroom.active?.mode==='独立考核'
  const inputRevision=useMemo(()=>digest([program.text,binding,setup]),[program.text,binding,setup])
  const snapshot:Snapshot={inputRevision,runId,binding,file:program.name,text:program.text,setup,machine:machineId,control:controlId,skip:panel.blockSkip}
  function allowRun(full=true) {
    if (stale || busy || mode !== 'mem') return false
    const ok=rig.auto()
    classroom.run(ok,rig.blocked,full&&(atReset||ended),snapshot)
    if(ok)return true
    reveal('lab')
    return false
  }
  function togglePlay() {
    if (playing) playback.pause()
    else if (allowRun()) playback.togglePlay()
  }
  function step(dir: -1 | 1) {
    if (dir > 0 && !allowRun()) return
    rig.clearManual()
    playback.step(dir)
  }
  const result = tl?.result ?? null
  const moves = result?.moves ?? NO_MOVES
  function invalidateRun() {
    simulator.cancel()
    playback.pause()
    setStale(true)
    setBusy(false)
    setTrace(null)
  }
  function traceLine(line: number) {
    setTrace({ line })
    setSelectedOp(-1)
    reveal('trace')
    jumpToLine(line)
  }
  function tracePoint(surface: SurfaceTrace) {
    const k = surface.candidates.at(-1)
    setTrace({ line: k === undefined ? -1 : moves[k]?.line ?? -1, surface, focus: k })
    setSelectedOp(-1)
    reveal('trace')
    if (k !== undefined) seekMove(k)
  }
  const highlightedMoves = useMemo(() => {
    if (!trace) return undefined
    if (trace.focus !== undefined) return [trace.focus]
    return tl?.movesByLine.get(trace.line)
  }, [trace, tl])
  const move = moves[index]
  // At the end of the program the screen shows the end block and the state it left (spindle stopped):
  // the blocks after the last move make no move of their own
  const programEnd = ended ? result?.end : undefined
  const shown = move && programEnd ? { ...move, line: programEnd.line, state: programEnd.state } : move
  const position = move ? positionAlong(moves[index - 1], move, fraction) : undefined
  const machinePosition = move ? positionAlong(moves[index - 1], move, fraction, (m) => m.machinePosition) : undefined

  // ---- actions (simulation is recomputed in event handlers, not in effects) ----
  /**
   * Simulates in the worker: the window stays responsive on long programs. Until the answer comes
   * the previous result stays on screen, with "Simulating…" over the 3D view.
   */
  function simulateWith(p: Program | null, m: Machine | undefined, c: Control | undefined, s: Setup = setup, pn: PanelState = panel) {
    const input = p && m && c ? simulationInput(p.text, m, c, cfg.alarmCatalogs, s, pn.blockSkip) : null
    if (!input) {
      simulator.cancel()
      setBusy(false)
      playback.clear()
      return
    }
    setBusy(true)
    setStale(true)
    setPartThumb(null)
    setTrace(null)
    setSelectedOp(-1)
    playback.pause()
    void simulator.run(input).then((result) => {
      setBusy(false)
      setRunId(crypto.randomUUID())
      setStale(false)
      if (result.diagnostics.some(d => d.severity !== 'info')) reveal('diagnostics')
      playback.load(result, overridesOf(pn))
    }).catch(()=>{setBusy(false);setStale(true);playback.clear();window.alert('计算失败，请检查程序和配置。')})
  }
  /** The program with the text being edited, if any. */
  function currentProgram(): Program {
    if (mode !== 'edit' || !editor.current) return program
    return { ...program, text: editor.current.getText() }
  }
  /** Asks before throwing away unsaved edits. */
  function canDiscard(): boolean {
    if (!dirty) return true
    if (!window.confirm(t('dialog.unsavedDiscard', { name: program.name }))) return false
    draft.discard()
    return true
  }
  async function saveProject(saveAs: boolean) {
    const current = currentProgram()
    if (!machine || !control) return
    const data = projectData(machine.id, control.id, setup,savedBinding)
    let p = current
    // On the desktop the project points to the program file, so a new or edited program is saved first
    if (platform.projectNeedsProgramFile && (textDirty || !p.path || p.path.startsWith('example:'))) {
      const saved = await save(false)
      if (!saved) return
      p = saved
    }
    const createNew = !!(copy||original) && (!projectPath||saveAs)
    try {
      const path = await platform.saveProject({ project: data, projectPath, program: p, createNew }, saveAs)
      if (path) {
        setProjectPath(path)
        draft.savedProject()
        if (!platform.projectNeedsProgramFile) setSavedText(p.text)
      }
    } catch {
      window.alert(createNew ? '工程未保存，请选择一个尚不存在的新文件。' : '工程保存失败，请检查路径和写入权限。')
    }
  }
  /** Saves the program; returns it with its new name and path, or null if cancelled. */
  async function save(saveAs: boolean): Promise<Program | null> {
    const createNew = !!(copy||original) && (!program.path||saveAs)
    try {
      const r = await platform.saveProgram({ ...currentProgram(), createNew }, saveAs)
      if (!r) return null
      const p = { name: r.name, path: r.path, text: r.text }
      setProgram((current) => ({ ...p, text: current.text }))
      setSavedText(p.text)
      return p
    } catch {
      window.alert(createNew ? '程序未保存，请选择一个尚不存在的新文件。' : '程序保存失败，请检查路径和写入权限。')
      return null
    }
  }
  /** The MDI keys only type in EDIT, as on the control: elsewhere the screen asks for it for a moment. */
  function askEdit() {
    setMdiNotice(true)
    setTimeout(() => setMdiNotice(false), 2500)
  }
  /** An MDI key: a letter starts a new word (with a space), EOB ends the block. */
  function mdiType(key: string) {
    const ed = editor.current
    if (mode !== 'edit' || !ed) {
      askEdit()
      return
    }
    if (key === 'EOB') ed.insert(control?.fileFormat?.eob === 'semicolon' ? ';\n' : '\n')
    else if (/^[A-Z]$/.test(key) && !/[\s([]$|^$/.test(ed.textBeforeCursor())) ed.insert(` ${key}`)
    else ed.insert(key)
  }
  /** EDIT, like on the control: a running program stops (it only runs in MEM). */
  function startEdit() {
    playback.pause()
    if(mode!=='edit')classroom.record('编辑','EDIT · 程序键入',{ran:''})
    setMode('edit')
  }
  function edited(text: string) {
    invalidateRun()
    setProgram((p) => ({ ...p, text }))
    setEditTick((n) => n + 1)
  }
  /** MEM: take the edited text and run it, like switching the control from EDIT to MEM. */
  function runMem() {
    const p = currentProgram()
    if (p !== program) setProgram(p)
    if(classroom.active&&mode==='edit'){
      let detail='待复核 · 源字不唯一'
      try{
        const source=identify(p.text,classroom.active.lesson.part)
        detail=source.cuts.map(w=>'第 '+String(w.line)+' 行 '+w.raw).join(' · ')
      }catch{ /* The teacher must resolve ambiguity. */ }
      classroom.record('程序重算',detail,{ran:''})
    }
    if(mode!=='mem')classroom.record('自动','MEM · 重新计算',{ran:''})
    setMode('mem')
    simulateWith(p, machine, control)
  }
  function compare(m=machine,c=control){
    if(locked||!machine||!control||!m||!c)return
    const p=currentProgram()
    const src={program:p,machine,control,setup}
    const dest={program:p,machine:m,control:c,setup:m.id===machine.id?setup:defaultSetup(m,cfg.libraries)}
    setPreview({src,dest})
  }
  function changeMachine(id:string) {
    const m=cfg.machines.find(x=>x.id===id)
    const c=cfg.controls.find(x=>x.id===m?.defaultControl)
    if(m&&c)compare(m,c)
  }
  function changeControl(id:string) {
    const c=cfg.controls.find(x=>x.id===id)
    if(c)compare(machine,c)
  }
  function applyStock(stock: Stock) {
    // The stock is only drawn for now (no material removal), so the simulation stays as is
    classroom.setupChanged({...snapshot,setup:{...setup,stock}})
    setSetup({ ...setup, stock })
    setEditingStock(false)
  }
  function applyOffsets(workOffsets: WorkOffsets, keepStock: boolean) {
    // As on the machine, the stock stays clamped where it is: a changed zero moves the cut, not the part
    const stock = setup.stock && keepStock ? keepStockOnTable(setup.stock, setup.workOffsets, workOffsets) : setup.stock
    const s = { ...setup, workOffsets, stock }
    classroom.setupChanged({...snapshot,setup:s})
    setSetup(s)
    setEditingOffsets(false)
    simulateWith(currentProgram(), machine, control, s)
  }
  function applyTools(lib: ToolLibrary) {
    // New offset numbers are measured from the tools; the ones already in the table stay as they are
    const s = { ...setup, tools: lib, toolOffsets: offsetsFor(lib, machine, setup.toolOffsets) }
    classroom.setupChanged({...snapshot,setup:s})
    setSetup(s)
    setEditingTools(false)
    simulateWith(currentProgram(), machine, control, s)
  }
  function applyToolOffsets(toolOffsets: ToolOffsets) {
    const s = { ...setup, toolOffsets }
    classroom.setupChanged({...snapshot,setup:s})
    setSetup(s)
    setEditingToolOffsets(false)
    simulateWith(currentProgram(), machine, control, s)
  }


  // ---- operator panel ----
  function changePanel(change: Partial<PanelState>) {
    const next = { ...panel, ...change }
    setPanel(next)
    // Block delete changes which blocks run: simulate again
    if (change.blockSkip !== undefined && change.blockSkip !== panel.blockSkip) simulateWith(currentProgram(), machine, control, setup, next)
    // Overrides change the times: same point of the program on the new timeline
    else if (change.feed !== undefined || change.rapid !== undefined || change.spindle !== undefined) playback.retime(overridesOf(next))
  }
  const toggleBreakpoint = useCallback((line: number) => {
    setBreakpoints((b) => {
      const next = new Set(b)
      if (!next.delete(line)) next.add(line)
      return next
    })
  }, [])


  // The tab opens on RESET with its program simulated, like the control after loading it
  const simulateOnOpen = useEffectEvent(() => simulateWith(program, machine, control, setup))
  // Starting the worker run is the effect; the state it sets at once only marks the tab as simulating
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => simulateOnOpen(), [])
  // Menus and keys reach only the tab in front (the shell forwards them)
  useImperativeHandle(ref, () => ({
    command: (command: MenuCommand) => {
      if (command === 'save' || command === 'saveAs') void save(command === 'saveAs')
      else if (command === 'saveProject') void saveProject(false)
      else if (command.startsWith('view:')) setView((v) => ({ kind: command.slice(5) as ViewKind, n: v.n + 1 }))
    },
    canClose: canDiscard
  }))
  // The tab strip shows the name, the unsaved mark and whether this is a project
  useEffect(() => onState({ title: program.name, dirty, kind: projectPath ? 'project' : 'program' }), [program.name, dirty, projectPath, onState])
  // While editing, the path, messages and alarms follow the text: recomputed (at RESET)
  // a moment after typing stops, so the view never shows a program that is no longer there
  const refreshFromEditor = useEffectEvent(() => {
    if (mode === 'edit') simulateWith(currentProgram(), machine, control)
  })
  useEffect(() => {
    if (!editTick) return
    const id = setTimeout(refreshFromEditor, 700)
    return () => clearTimeout(id)
  }, [editTick])

  // ---- derived lists ----
  const diagnostics = useMemo(() => sortDiagnostics(result?.diagnostics ?? []), [result])
  const marks = useMemo(() => lineMarks(diagnostics), [diagnostics])
  const hits = useMemo(() => new Set(tl?.movesByLine.keys() ?? []), [tl])

  /** A diagnostic on a line without moves (e.g. the alarm block) goes to where the machine stopped. */
  const jumpToDiagnostic = useCallback(
    (d: Diagnostic) => {
      if (tl?.movesByLine.has(d.line)) jumpToLine(d.line)
      else if (d.moveIndex !== undefined) {
        if (d.moveIndex > 0) seekMove(d.moveIndex - 1)
        else seek(0)
      }
    },
    [tl, jumpToLine, seekMove, seek]
  )
  const stoppedBy = result?.stoppedBy

    const shownAxes = machine ? machine.axes.map((a) => a.name) : ['X', 'Y', 'Z']
  const kind = machine && machineKind(machine)
  const lathe = isLathe(machine)
  const toGo = move && position ? distanceToGo(moves, index, position) : undefined
  const maxRpm = machine?.spindles.find((s) => s.type !== 'live')?.maxRpm ?? 0
  const maxLiveRpm = machine?.spindles.find((s) => s.type === 'live')?.maxRpm ?? 0

  // ---- tool in the spindle, holder and possible holder collisions ----
  const activeTool = rig.props.manualTool ?? move?.state.tool ?? (rig.teaching && lathe ? 1 : undefined)
  const toolTip = !lathe && rig.teaching && !activeTool ? null : rig.props.manualTip ?? (move ? pointAlong(move, fraction) : null)
  const libraryTool = setup.tools?.tools.find(x => x.number === activeTool)
  // A T word without a library entry still gets a body, sized by the compensation radius
  const currentTool: Tool | undefined =
    libraryTool ?? (move && move.state.tool > 0 ? { number: move.state.tool, name: '', type: 'flat-endmill', diameter: Math.max(1, move.toolRadius * 2), length: 40 } : undefined)
  const holder = currentTool ? holderOf(currentTool, setup.tools, lathe) : undefined
  const mount = currentTool ? toolMount(currentTool, holder, lathe) : 'axial'
  // Where the stock's work offset puts its zero in the drawing frame
  const stockZero = useMemo(() => workZero(setup.workOffsets, setup.stock?.workOffset ?? 'G54', lathe), [setup, lathe])
  /** The vise is drawn (and can be hidden) only when the stock sits in one on this machine's table. */
  const hasVise = useMemo(() => !!machine && !!setup.stock && !!tableLayout(machine, setup.stock, setup.workOffsets, stockZero)?.vise, [machine, setup, stockZero])
  const allCollisions = useMemo(() => collisionsOf(result?.moves ?? [], setup, stockZero, lathe, machine), [result, setup, stockZero, lathe, machine])
  const collisions = allCollisions.holder
  const chuckCollisions = allCollisions.fixture
  const colliding = holderHitAt(allCollisions, move)
  const chuckHit = fixtureHitAt(allCollisions, move, 'chuck')
  const tailstockHit = fixtureHitAt(allCollisions, move, 'tailstock')
  const ballTools = useMemo(() => new Set(setup.tools?.tools.filter((x) => x.type === 'ball-endmill').map((x) => x.number) ?? []), [setup.tools])
  /** Lathe live tools whose axis points at the spindle axis: they mill and drill the side of the bar. */
  const radialTools = useMemo(() => (lathe ? radialToolsOf(setup.tools) : new Set<number>()), [setup.tools, lathe])
  /** Stock wrapping what the program cuts, offered in the stock editor. */
  const programStock = useMemo(() => stockFromPath(result?.moves ?? [], lathe), [result, lathe])
  // C angle: from the tip in polar interpolation (C is not tracked as an angle there), else the C position
  const spindleAngle = move ? (move.state.polar && toolTip ? Math.atan2(toolTip[1], toolTip[0]) : ((position?.C ?? 0) * Math.PI) / 180) : 0
  // The spindle turns while it is on (M03/M04 until M05), also in feed hold and single block stops,
  // as on the machine; faster with the speed and the spindle override (drawn slowed down)
  const drawnRate = (rpm: number) => Math.min(14, Math.max(1.2, (rpm * panel.spindle) / 100 / 250))
  const spinRate = shown?.state.spindleOn && !shown.state.liveToolOn ? (shown.state.spindleCcw ? -1 : 1) * drawnRate(shown.state.spindleSpeed) : 0
  // The tool turns with the spindle on machining centers, and with the live tool (S2) on lathes
  const toolSpinRate = lathe ? (shown?.state.liveToolOn ? drawnRate(shown.state.liveToolSpeed) : 0) : spinRate
  // Learning mode: help for a word on this control, and the words of the block at the cursor
  const help = useCallback((word: string) => helpForWord(word, control, l), [control, l])
  const helpLine = shown?.line ?? (atReset ? startLine : -1)
  const blockHelp = useMemo(() => (learn && helpLine >= 0 ? explainLine(lines[helpLine] ?? '', control, l) : []), [learn, helpLine, lines, control, l])
  // Guided exercise: the solution machined on the same setup, and the check of the student's program
  // Both run in workers of their own, so neither blocks the window nor replaces the main simulation
  const [exerciseSims] = useState(() => ({ reference: createSimulator(), check: createSimulator() }))
  useEffect(
    () => () => {
      exerciseSims.reference.dispose()
      exerciseSims.check.dispose()
    },
    [exerciseSims]
  )
  const referenceInput = useMemo(
    () => (exercise && machine && control ? simulationInput(exercise.exercise.solution, machine, control, cfg.alarmCatalogs, setup) : null),
    [exercise, machine, control, cfg, setup]
  )
  /** The solution's moves, kept with the input they came from (a changed setup makes them stale). */
  const [solved, setSolved] = useState<{ input: SimulationInput; moves: readonly Move[] } | null>(null)
  useEffect(() => {
    if (!referenceInput) return
    void exerciseSims.reference.run(referenceInput).then((r) => setSolved({ input: referenceInput, moves: r.moves }))
  }, [referenceInput, exerciseSims])
  const reference = solved && solved.input === referenceInput ? solved.moves : NO_MOVES
  // After each simulation, a picture of the finished part, a moment later so the screen comes first
  useEffect(() => {
    const stock = setup.stock
    if (stale || busy || !result?.moves.length || !stock) return
    const id = setTimeout(() => {
      const url = renderPart({ moves: result.moves, stock, zero: stockZero, lathe, ballTools, radialTools })
      if (!url) return
      setPartThumb(url)
      const path = projectPath ?? program.path
      if (path && !dirty) writeThumb(thumbKey('path06', path), url)
    }, 400)
    return () => clearTimeout(id)
  }, [result, stale, busy, dirty, setup.stock, stockZero, lathe, ballTools, radialTools, projectPath, program.path])
  async function checkExercise() {
    const stock = setup.stock
    if (!exercise || !machine || !control || !stock || !referenceInput) return
    const fresh = solved?.input === referenceInput ? solved.moves : null
    const [solution, r] = await Promise.all([
      fresh ?? exerciseSims.reference.run(referenceInput).then((x) => x.moves),
      exerciseSims.check.run(simulationInput(currentProgram().text, machine, control, cfg.alarmCatalogs, setup))
    ])
    if (!fresh) setSolved({ input: referenceInput, moves: solution })
    const d = compareParts(solution, r.moves, stock, stockZero, lathe, ballTools)
    const alarms = r.diagnostics.filter((x) => x.severity === 'alarm').length
    const tol = exercise.exercise.tolerance
    setExerciseCheck({ ...d, finished: r.finished, alarms, ok: !d.review && r.finished && !alarms && d.left <= tol && d.gouge <= tol })
  }
  const messageCount = diagnostics.length + cfg.issues.length + collisions.length + chuckCollisions.length
  const ops = useMemo(() => (tl ? operations(tl) : []), [tl])
  const currentOp = index < 0 ? -1 : ops.findIndex((o) => o.first <= index && index <= o.last)
  const highlightOp = selectedOp >= 0 ? ops[selectedOp] : undefined
  const toolNames = useMemo(() => new Map(setup.tools?.tools.map((x) => [x.number, l(x.name)]) ?? []), [setup.tools, l])
  // Timeline under the slider: tools in color, and where the run stops, alarms or may collide
  const strip = useMemo<Strip | undefined>(() => {
    if (!tl) return undefined
    const toolLabel = (tool: number) => (tool > 0 ? `T${String(tool).padStart(2, '0')} ${toolNames.get(tool) ?? ''}`.trim() : '—')
    return {
      segments: ops.map((o) => ({ start: o.start, end: o.end, color: toolColor(o.tool), title: t('strip.tool', { tool: toolLabel(o.tool), time: formatTime(o.end - o.start) }) })),
      marks: [
        ...stopTimes(tl, { optionalStop: true, breakpoints }).map((at) => ({ at, kind: 'stop' as const, title: t('strip.stop') })),
        ...[...collisions, ...chuckCollisions].map((c) => ({ at: tl.cumulative[c.moveIndex] ?? 0, kind: 'collision' as const, title: `${t('strip.collision')} · L${c.line + 1}` })),
        ...(stoppedBy ? [{ at: tl.total, kind: 'alarm' as const, title: `${t('strip.alarm')} · L${stoppedBy.line + 1}` }] : [])
      ]
    }
  }, [tl, ops, toolNames, breakpoints, collisions, chuckCollisions, stoppedBy, t])

  // Operator panel keys from the keyboard, outside text fields and dialogs: Space is cycle start or
  // feed hold, Esc is RESET, S toggles single block
  const onPanelKey = useEffectEvent((e: KeyboardEvent) => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey) return
    const el = e.target instanceof HTMLElement ? e.target : null
    if (preview || classroom.open || el?.closest('input, textarea, select, [contenteditable="true"], .modal-backdrop,dialog')) return
    if (e.key === ' ') {
      // A focused button already answers Space by itself
      if (el?.closest('button') || mode === 'edit' || !result?.moves.length) return
      togglePlay()
    } else if (e.key === 'Escape') {
      // Esc leaves the measure tool first, then is RESET
      if (measuring) setMeasuring(0)
      else seek(0)
    }
    else if (e.key.toLowerCase() === 's') changePanel({ singleBlock: !panel.singleBlock })
    // F: zoom to fit, as in CAD programs
    else if (e.key.toLowerCase() === 'f') setView((v) => ({ kind: 'fit', n: v.n + 1 }))
    else return
    e.preventDefault()
  })
  useEffect(() => {
    window.addEventListener('keydown', onPanelKey)
    return () => window.removeEventListener('keydown', onPanelKey)
  }, [])

  // ---- pieces of the screen, laid out by the 3D model or the machine layout ----
  const programPanel = (modalArea: boolean, chrome = true) => (
      <section className="panel">
        {chrome && (
        <div className="panel-title">
          <span className="file" title={`${program.name} · ${t('program.lines', { count: lines.length })}`}>
            {dirty && <span className="dirty" title={t('program.unsaved')}>● </span>}
            {program.name}
            {isExample(program.path) && <span className="tag">{t('start.example')}</span>}
          </span>
          <span className="modes" role="group">
            <button className={`btn tiny ${mode === 'edit' ? 'on' : ''}`} title={t('mode.editHint')} onClick={startEdit}>EDIT</button>
            <button className={`btn tiny ${mode === 'mem' ? 'on' : ''}`} title={t('mode.memHint')} onClick={runMem}>MEM</button>
          </span>
          <button className="btn tiny icon-btn" title={t('program.saveHint')} aria-label={t('program.saveHint')} onClick={() => void save(false)}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M2 1.5h9.5L14.5 4.5V14a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V2a.5.5 0 0 1 .5-.5Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
              <path d="M4.5 1.5v4h6v-4M4 14.5V9.5h8v5" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          </button>
          <span className="zoom">
            <button className={`btn tiny icon-btn ${learn ? 'on' : ''}`} aria-pressed={learn} title={t('learn.hint')} aria-label={t('learn.hint')} onClick={() => onLearn(!learn)}>
              {/* An open book: learning mode */}
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="M8 3.5C6.5 2.5 4 2.3 1.5 2.8v10c2.5-.5 5-.3 6.5.7 1.5-1 4-1.2 6.5-.7v-10C12 2.3 9.5 2.5 8 3.5Zm0 0v10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
              </svg>
            </button>
            <button className="btn tiny" title={t('code.smaller')} aria-label={t('code.smaller')} onClick={() => changeFont(-0.5)}>A−</button>
            <button className="btn tiny" title={t('code.larger')} aria-label={t('code.larger')} onClick={() => changeFont(0.5)}>A+</button>
          </span>
        </div>
        )}
        {/* Like the control: the modal state (F, S, T, active codes and cycle) above the running program */}
        {mode === 'mem' && modalArea && <CncModal move={shown} ended={programEnd?.code} />}
        {mode === 'edit' ? (
          <ProgramEditor ref={editor} text={program.text} fontSize={fontSize} onEdit={edited} help={learn ? help : undefined}
            onSaveNC={() => void save(false)} onSaveProject={() => void saveProject(false)} />
        ) : (
          <CodeView
            lines={lines}
            currentLine={shown?.line ?? (atReset ? startLine : -1)}
            alarmLine={stoppedBy?.line ?? -1}
            marks={marks}
            hits={hits}
            fontSize={fontSize}
            state={runState}
            onZoom={changeFont}
            onLineClick={layout === 'model' ? traceLine : jumpToLine}
            breakpoints={breakpoints}
            onToggleBreakpoint={toggleBreakpoint}
            help={learn ? help : undefined}
          />
        )}
        {learn && mode === 'mem' && (
          <div className="help-bar" aria-live="polite">
            {blockHelp.length ? (
              blockHelp.map((w) => (
                <p key={w.word}>
                  <b>{w.word}</b> {w.text}
                </p>
              ))
            ) : (
              <p className="muted">{t('learn.empty')}</p>
            )}
          </div>
        )}
      </section>
  )
  const training: TrainingProps | null = machine && (rig.teaching || side === 'lab') ? {
    stoppedBy, machine, setup, moves, index, fraction, playing, lines, stockZero, ...rig.props, pause: playback.pause,
    seekMove: k => { rig.clearManual(); seekMove(k) },
    apply: (next,aligned) => {
      classroom.setupChanged({...snapshot,setup:next},!!aligned && !rig.blocked)
      setSetup(next); simulateWith(currentProgram(), machine, control, next)
    }
  } : null
  const labContent = training ? (lathe ? <LatheTraining {...training}/> : <MillTraining {...training}/>) : null
  const stage = (
    <div className={`stage ${measuring ? 'measuring' : ''}`}>
      {machine && (
        <Viewport3D
          extras={training && rig.teaching && display.holding ? (lathe ? <LatheExtras {...training}/> : <MillExtras {...training}/>) : null}
          machine={machine}
          stock={setup.stock}
          workOffsets={setup.workOffsets}
          result={result}
          index={index}
          toolTip={toolTip}
          toolRadius={move?.toolRadius ?? 0}
          tool={currentTool}
          holder={holder}
          mount={mount}
          colliding={colliding}
          machineView={display.machineView}
          spindleAngle={spindleAngle}
          spinRate={spinRate}
          toolSpinRate={toolSpinRate}
          machining={display.machining}
          ballTools={ballTools}
          radialTools={radialTools}
          chuckHit={chuckHit}
          tailstockHit={tailstockHit}
          showRapids={display.rapids}
          showStock={display.stock}
          showHolding={display.holding}
          showVise={display.vise}
          showTailstock={display.tailstock}
          view={view}
          follow={follow}
          measuring={measuring}
          ortho={ortho}
          finished={display.finished}
          traceMoves={highlightedMoves}
          onSurface={layout === 'model' && !stale && !busy ? tracePoint : undefined}
          highlight={highlightOp ? { first: highlightOp.first, last: highlightOp.last } : null}
        />
      )}
      <ViewToolbar
        lathe={lathe}
        onView={(kind) => setView((v) => ({ kind, n: v.n + 1 }))}
        hasVise={hasVise}
        hasTailstock={!!machine?.tailstock && setup.stock?.shape === 'cylinder'}
        display={display}
        onDisplay={changeDisplay}
        ortho={ortho}
        onOrtho={(on) => {
          setOrtho(on)
          writeFlag(storage, ORTHO_KEY, on)
        }}
        follow={follow}
        onFollow={setFollow}
        measuring={!!measuring}
        onMeasure={() => setMeasuring(measuring ? 0 : Date.now())}
      />
      {/* 3D model: the position stays in a corner of the view */}
      {layout === 'model' && position && (
        <div className="stage-dro">
          {shownAxes.map((ax) => (
            <span key={ax}>
              <b>{ax}</b> {position[ax as keyof typeof position].toFixed(3)}
            </span>
          ))}
          {move && <span className="muted">{t('position.blockValue', { line: move.line + 1, move: index + 1, total: moves.length })}</span>}
        </div>
      )}
      <div className="legend">
        <span><i style={{ borderColor: PATH_COLORS.feed }} />{t('legend.programmed')}</span>
        <span><i style={{ borderColor: PATH_COLORS.center }} />{t('legend.center')}</span>
        <span><i style={{ borderColor: PATH_COLORS.rapid }} />{t('legend.rapid')}</span>
      </div>
      {mode === 'edit' && <div className="edit-note">{t('view.editNote')}</div>}
      {(busy || stale) && <div className="busy-note" role="status">{stale ? '旧结果已过期 · 等待重新计算' : t('sim.running')}</div>}
      {exercise && (
        <ExerciseCard
          exercise={exercise.exercise}
          reference={reference}
          lathe={lathe}
          zero={stockZero}
          check={exerciseCheck}
          onCheck={() => void checkExercise()}
          onClose={() => setExercise(null)}
        />
      )}
    </div>
  )
  /** simOnly: the machine screen's bar (speed, timeline); its operator panel has the machine's keys. */
  const playerBar = (simOnly: boolean) => (
    <Player
      time={time}
      total={tl?.total ?? 0}
      playing={playing}
      speed={speed}
      disabled={!result?.moves.length}
      runDisabled={mode === 'edit' || busy || stale}
      onSeek={at => {classroom.record('定位','拖动时间轴',{ran:''});rig.clearManual(); seek(at) }}
      onTogglePlay={togglePlay}
      onStep={step}
      onSpeed={setSpeed}
      panel={panel}
      onPanel={changePanel}
      strip={strip}
      simOnly={simOnly}
    />
  )
  /** bare: without the heading, under the feature tree's Messages node. */
  const messages = (bare: boolean) => (
    <Messages
      bare={bare}
      issues={cfg.issues}
      diagnostics={diagnostics}
      lines={lines}
      collisions={collisions}
      chuckCollisions={chuckCollisions}
      onDiagnostic={jumpToDiagnostic}
      onMove={seekMove}
    />
  )

  return (
    <div className={`workspace ${active ? 'active' : ''}`} hidden={!active}>
      {active&&preview&&!locked&&<Compare {...preview} cfg={cfg} skip={panel.blockSkip} path={projectPath} onCopy={onCopy}
        close={()=>setPreview(undefined)} jump={(line,column)=>{
          setPreview(undefined);setHidden(h=>({...h,code:false}))
          if(mode==='edit')requestAnimationFrame(()=>editor.current?.locate(line,column))
          else traceLine(line-1)
        }}/>}
      {
        layout === 'model' ? (
          <main className="wb" data-index={index} data-playing={playing} data-stale={stale || busy} style={{ '--code-w': `${codeWidth}px` } as CSSProperties}>
            <nav className="wb-bar" aria-label="工作台布局">
              {([['code', '程序'], ['view', '工件'], ['side', '侧栏'], ['time', '时间轴']] as const).map(([id, label]) =>
                <button key={id} aria-pressed={!hidden[id]} onClick={() => setHidden(h => ({ ...h, [id]: !h[id] }))}>{label}</button>)}
              <button onClick={() => { resetWidth(); setHidden({ code: false, view: false, side: false, time: false }) }}>复位布局</button>
              {machine&&control&&<span className="ncd-id" title={configTitle(machine,control)}>
                {machine.name.split(' · ')[0]} · {machine.turret?.type==='changer'?'刀库':'刀架'} {machine.turret?.positions??'—'} · {control.name.split(' — ')[0]} · {profile(control).codeSystem} · 06.1</span>}
              <span className="wb-spacer" />
              <button className="ncd-trigger" disabled={locked} onClick={()=>compare()}>{locked?'考核已锁定':'比较控制器'}</button>
              {rig.teaching&&<button className="lc-launch" onClick={()=>{playback.pause();classroom.setOpen(true)}}>{classroom.active?classroom.active.mode+' · 交卷':'实训课堂'}</button>}
              {rig.teaching && <>
                <button className="rig-text" onClick={() => reveal('lab')} title={rig.blocked || rig.state.message}>{rig.blocked || (playing ? '实训中' : '联锁就绪')}</button>
                <StopKey rig={rig}/>
              </>}
              {stale ? <strong>旧结果已过期</strong> : <span>{index + 1} / {moves.length} 段</span>}
              <button className={messageCount ? 'wb-alert' : ''} onClick={() => reveal('diagnostics')}>诊断 {messageCount}</button>
            </nav>
            {classroom.open&&machine&&rig.teaching&&<Classroom c={classroom} part={lathe?'L01':'M01'} machine={machine} cfg={cfg}
              snapshot={snapshot} moves={moves} ended={ended&&!!result?.finished&&!stoppedBy} ready={mode==='mem'&&!stale&&!busy&&!!result}
              rig={rig.state.history} practice={()=>{classroom.setOpen(false);reveal('lab')}}
              jump={line=>{classroom.setOpen(false);setHidden(h=>({...h,code:false}));traceLine(line)}}
              apply={s=>{
                const next={...program,text:s.text}
                classroom.record('对照练习','修改副本的目标程序段与偏置',{ran:'',aligned:false})
                classroom.setupChanged(s)
                setProgram(next);setSetup(s.setup);simulateWith(next,machine,control,s.setup)
                classroom.setOpen(false);reveal('lab')
              }}/>}
            {classroom.active&&<div className="lc-strip">
              <b>{classroom.active.lesson.title}</b>
              {lathe && !!setup.toolOffsets['2']?.lessonDiameterShift && <span>教学偏置 Ø {setup.toolOffsets['2'].lessonDiameterShift} mm</span>}
              {classroom.active.mode==='独立考核'?'考核进行中，提交后查看复盘':!classroom.active.aligned?'请上电、回参考点并在实训栏完成对刀。':ended?'请打开课堂，测量并交卷。':'请从起点自动运行至终点。'}
              <button onClick={()=>{playback.pause();classroom.setOpen(true)}}>查看任务</button></div>}
            <div className="wb-body">
              <aside className="wb-code" hidden={hidden.code}>{programPanel(true)}</aside>
              {!hidden.code && <div className="splitter" role="separator" aria-orientation="vertical" aria-label={t('layout.resize')} title={t('layout.resize')} onPointerDown={(e) => startResize(e, 1)} />}
              <section className="panel view" hidden={hidden.view}>
                <AlarmLine alarm={stoppedBy} onGo={jumpToDiagnostic} />
                {stage}
              </section>
              <aside className="wb-sidebar panel" hidden={hidden.side}>
                <nav className="wb-tabs">
                  {([['status','状态'],['job','工程'],['lab','实训'],['trace','追踪'],['diagnostics','诊断']] as const).map(([id,label]) =>
                    <button key={id} aria-pressed={side === id} onClick={() => reveal(id)}>{label}</button>)}
                </nav>
                <div className="wb-scroll" hidden={side !== 'lab'}>
                  {rig.teaching && <Interlock rig={rig} playing={playing}/>}
                  {labContent}
                </div>
                <div className="wb-scroll" hidden={side !== 'status'}>
                  <div className="wb-readout">
                    <div className="wb-row"><strong>{lathe ? '车削' : '铣削'}</strong><span>{programEnd?.code ?? (playing ? '运行' : atReset ? '待机' : '保持')}</span></div>
                    <table><thead><tr><th>轴</th><th>工件坐标</th><th>机床坐标</th></tr></thead>
                      <tbody>{shownAxes.map(ax => <tr key={ax}><th>{ax}</th>
                        <td>{position?.[ax as keyof typeof position]?.toFixed(3) ?? '—'}</td>
                        <td>{machinePosition?.[ax as keyof typeof machinePosition]?.toFixed(3) ?? '—'}</td></tr>)}</tbody>
                    </table>
                    <div>T{move?.state.tool ?? '—'} · {toolNames.get(move?.state.tool ?? 0)}</div>
                    <div>F {shown?.state.feed ?? 0} · S {shown?.state.spindleSpeed ?? 0}</div>
                  </div>
                  <div className="wb-rates">
                    {([['feed','进给'],['rapid','快移'],['spindle','主轴']] as const).map(([key,label]) => <label key={key}>{label}倍率
                      <input type="range" min={key === 'spindle' ? 50 : 10} max={key === 'rapid' ? 100 : key === 'spindle' ? 120 : 150} step={key === 'rapid' ? 5 : 10} value={panel[key]} onChange={e => changePanel({ [key]: Number(e.target.value) })} />
                      <output>{panel[key]}%</output></label>)}
                  </div>
                  <p className="wb-guide">点选程序行查看各次执行。点选加工表面追踪材料去除记录。</p>
                </div>
                {side === 'trace' && <div className="wb-scroll"><TracePanel source={program.path || program.name} lines={lines} moves={moves} index={index} choice={trace}
                  select={(k, isolate) => {
                    if (mode === 'edit' || stale || busy) return
                    setTrace(prev => ({ ...prev, line: moves[k]?.line ?? -1, focus: k }))
                    rig.clearManual()
                    if (isolate) {
                      if (allowRun(false)) playback.runMove(k)
                    } else seekMove(k)
                  }} clear={() => setTrace(null)} /></div>}
                {side === 'diagnostics' && <div className="wb-scroll tree-messages">{stale || busy ? <p>旧结果已过期，等待重新计算</p> : messages(true)}</div>}
                <div className="wb-scroll" hidden={side !== 'job'}>
              <FeatureTree
                program={program.name}
                machine={machineText(machine?.name ?? '', lang)}
                control={machineText(control?.name ?? '', lang)}
                stock={stockSummary(t, setup.stock)}
                offsets={Object.keys(setup.workOffsets)}
                tools={setup.tools?.tools.map((x) => ({ number: x.number, name: l(x.name) })) ?? []}
                operations={ops}
                current={currentOp}
                selected={selectedOp}
                messages={messageCount}
                alarm={!!stoppedBy || chuckCollisions.length > 0}
                messageList={messages(true)}
                preview={stale||busy?null:partThumb}
                onStock={() => setEditingStock(true)}
                onOffsets={() => setEditingOffsets(true)}
                onTools={() => setEditingTools(true)}
                onToolOffsets={() => setEditingToolOffsets(true)}
                onOperation={(k) => {
                  const op = ops[k]
                  if (!op) return
                  setTrace(null)
                  setSelectedOp(k === selectedOp ? -1 : k)
                  seek(op.start + 1e-6)
                }}
              />
                </div>
              </aside>
              {hidden.view && hidden.code && hidden.side && <button className="btn" onClick={() => setHidden(h => ({ ...h, view: false }))}>展开工件视图</button>}
            </div>
            <footer className="wb-player" hidden={hidden.time}>{playerBar(false)}</footer>
          </main>
        ) : (
          // Machine screen: the control's display with its soft keys and MDI keys, over the operator panel
          <main className="machine-panel" style={{ '--code-w': `${codeWidth}px` } as CSSProperties}>
            {rig.teaching && <div className="rig-head"><StopKey rig={rig}/><span>{rig.blocked || '联锁就绪'} · 编程工作台的实训栏提供上电与回零操作</span><div hidden>{labContent}</div></div>}
            <div className="mp-top">
              <div className="mp-display">
                <div className="mp-screen">
                  <AlarmLine alarm={stoppedBy} onGo={jumpToDiagnostic} />
                  <div className="cnc-title">
                    <b>{machineText(PAGE_TITLES[screen], lang)}</b>
                    <span className="spacer" />
                    {mdiNotice && <span className="mdi-notice">{t('mdi.needEdit')}</span>}
                    <span className={`mode-box ${mode}`}>{mode === 'edit' ? 'EDIT' : 'MEM'}</span>
                    <span className={playing ? 'on' : ''}>{runState === 'start' ? 'STRT' : runState === 'hold' ? 'HOLD' : '****'}</span>
                    {stoppedBy ? <span className="alm">ALM</span> : <span>***</span>}
                  </div>
                  {(screen === 'graph' || screen === 'prog') && (
                    <StatusHeader
                      move={shown}
                      position={position}
                      machinePosition={machinePosition}
                      distanceToGo={toGo}
                      axes={shownAxes}
                      maxRpm={maxRpm}
                      maxLiveRpm={maxLiveRpm}
                      feedOverride={panel.feed}
                      rapidOverride={panel.rapid}
                      spindleOverride={panel.spindle}
                    />
                  )}
                  <div className={`mp-body ${screen === 'prog' ? 'full' : ''}`}>
                    {screen !== 'prog' && (
                      <section className="panel mp-page">
                        {screen === 'graph' ? (
                          stage
                        ) : (
                          <div className="mp-scroll">
                            {screen === 'pos' && (
                              <PositionAll
                                position={position}
                                machinePosition={machinePosition}
                                distanceToGo={toGo}
                                axes={shownAxes}
                                block={move ? t('position.blockValue', { line: move.line + 1, move: index + 1, total: moves.length }) : '—'}
                                runTime={formatTime(time)}
                                cycleTime={formatTime(tl?.total ?? 0)}
                              />
                            )}
                            {screen === 'msg' && (
                              <>
                                {stoppedBy && (
                                  <div className="alarm-detail">
                                    <b>{stoppedBy.alarm?.code ?? t('severity.alarm')}</b>
                                    {stoppedBy.alarm?.message && <span className="machine-msg">{alarmText(stoppedBy, lang)}</span>}
                                    <span>{diagnosticText(stoppedBy, lang)}</span>
                                    <button className="btn tiny" onClick={() => jumpToDiagnostic(stoppedBy)}>
                                      {t('alarm.line', { line: stoppedBy.line + 1 })} →
                                    </button>
                                  </div>
                                )}
                                {messages(false)}
                              </>
                            )}
                            {screen === 'offset' && <ToolOffsetsBlock offsets={setup.toolOffsets} lathe={lathe} onEdit={() => setEditingToolOffsets(true)} />}
                            {screen === 'work' && <WorkOffsetsBlock offsets={setup.workOffsets} onEdit={() => setEditingOffsets(true)} />}
                            {screen === 'setting' && (
                              <>
                                <ProjectBlock path={projectPath} onSave={() => void saveProject(false)} />
                                {machine && <MachineBlock machine={machine} />}
                                {control && <ControlBlock control={control} machine={machine} />}
                                <StockBlock stock={setup.stock} onEdit={() => setEditingStock(true)} />
                                <ToolsBlock tools={setup.tools} onEdit={() => setEditingTools(true)} />
                              </>
                            )}
                          </div>
                        )}
                      </section>
                    )}
                    {screen !== 'prog' && (
                      <div className="splitter" role="separator" aria-orientation="vertical" aria-label={t('layout.resize')} title={t('layout.resize')} onPointerDown={(e) => startResize(e, -1)} />
                    )}
                    {programPanel(false, false)}
                  </div>
                </div>
                <SoftKeys group={groupOf(screen)} screen={screen} onScreen={setScreen} />
              </div>
              <MdiKeypad
                current={groupOf(screen)}
                onFunction={(k) => setScreen(GROUPS[k].page)}
                alarm={!!stoppedBy || chuckCollisions.length > 0}
                messages={messageCount}
                onReset={() => seek(0)}
                onStep={(n) => {
                  for (let k = 0; k < Math.abs(n); k++) step(n > 0 ? 1 : -1)
                }}
                onHelp={onHelp}
                onType={mdiType}
                onCancel={() => (mode === 'edit' ? editor.current?.backspace() : askEdit())}
                onDeleteBlock={() => (mode === 'edit' ? editor.current?.deleteLine() : askEdit())}
              />
            </div>
            <OperatorPanel
              mode={mode}
              onMode={(m) => (m === 'edit' ? startEdit() : runMem())}
              playing={playing}
              disabled={!result?.moves.length || mode === 'edit'}
              onCycleStart={() => {
                if (!playing) togglePlay()
              }}
              onFeedHold={() => {
                if (playing) togglePlay()
              }}
              panel={panel}
              onPanel={changePanel}
            />
            {playerBar(true)}
          </main>
        )
      }
      <footer className="status-bar">
        <span className={`file-kind ${projectPath ? 'project' : 'program'}`} title={t(projectPath ? 'file.projectHint' : 'file.programHint')}>
          {t(projectPath ? 'file.project' : 'file.program')}
        </span>
        <label title={t('status.machineHint')}>
          {t('header.machine')}
          <select disabled={locked} value={machineId} onChange={(e) => changeMachine(e.target.value)}>
            {cfg.machines.map((m) => (
              <option key={m.id} value={m.id}>{machineText(m.name, lang)}</option>
            ))}
          </select>
        </label>
        <label>
          {t('header.control')}
          <select disabled={locked} value={controlId} onChange={(e) => changeControl(e.target.value)}>
            {cfg.controls
              .filter((c) => c.machineType === kind || c.id === controlId)
              .map((c) => (
                <option key={c.id} value={c.id}>{machineText(c.name, lang)}</option>
              ))}
          </select>
        </label>
        <span title={t('status.toolsHint')}>
          {t('tools.title')}: {setup.tools ? l(setup.tools.name) : t('tools.none')}
        </span>
        {busy && <span className="busy">{t('sim.running')}</span>}
      </footer>
      {editingStock && machine && (
        <StockEditor
          stock={setup.stock}
          machineDefault={defaultSetup(machine, []).stock}
          lathe={kind === 'lathe'}
          fromProgram={programStock}
          workOffsets={Object.keys(setup.workOffsets)}
          onApply={applyStock}
          onClose={() => setEditingStock(false)}
        />
      )}
      {editingOffsets && machine && (
        <WorkOffsetsEditor
          stockOffset={setup.stock?.workOffset ?? 'G54'}
          offsets={setup.workOffsets}
          axes={machine.axes.filter((a) => a.type === 'linear' && ['X', 'Y', 'Z'].includes(a.name)).map((a) => a.name)}
          extended={kind === 'mill'}
          onApply={applyOffsets}
          onClose={() => setEditingOffsets(false)}
        />
      )}
      {editingToolOffsets && (
        <ToolOffsetsEditor
          offsets={setup.toolOffsets}
          measured={offsetsFor(setup.tools, machine)}
          lathe={lathe}
          onApply={applyToolOffsets}
          onClose={() => setEditingToolOffsets(false)}
        />
      )}
      {editingTools && (
        <ToolEditor
          tools={setup.tools}
          bundled={cfg.libraries}
          user={libraries.user}
          onSaveLibrary={libraries.save}
          onDeleteLibrary={libraries.remove}
          onApply={applyTools}
          onClose={() => setEditingTools(false)}
        />
      )}
    </div>
  )
}
