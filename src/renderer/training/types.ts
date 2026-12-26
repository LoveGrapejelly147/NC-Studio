import type { Machine, Move, Vec3, Diagnostic } from '@core/index'
import type { Setup } from '../project'

export interface TrainingProps {
  stoppedBy?: Diagnostic
  machine: Machine
  setup: Setup
  moves: readonly Move[]
  index: number
  fraction: number
  playing: boolean
  lines: readonly string[]
  stockZero: Vec3
  apply: (setup: Setup, aligned?: boolean) => void
  seekMove: (index: number) => void
  pause: () => void
  setBlock: (reason: string) => void
  power: boolean
  homed: boolean
  doorOpen: boolean
  estop: boolean
  clamped: boolean
  manualTip: Vec3 | null
  setManualTip: (p: Vec3 | null) => void
  manualTool?: number
  setManualTool?: (slot: number) => void
}
