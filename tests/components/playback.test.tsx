import { act, renderHook } from '@testing-library/react'
import { startTransition } from 'react'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModalState, Move, SimulationResult } from '../../src/core'
import { useFrameClock } from '../../src/renderer/useFrameClock'
import { usePlayback } from '../../src/renderer/usePlayback'

const state = { spindleOn: true, feedPerMinute: true } as ModalState
const move = (line: number): Move => ({ kind: 'feed', line, points: [[0, 0, 0], [10, 0, 0]], durationS: 2, toolRadius: 0, state }) as unknown as Move
const result = (end?: SimulationResult['end']): SimulationResult => ({ moves: [move(3), move(4)], diagnostics: [], finished: !!end, totalTimeS: 4, tools: [], variables: [], ...(end ? { end } : {}) })
const options = { speed: 1, singleBlock: false, optionalStop: false, breakpoints: new Set<number>() }
const overrides = { feed: 1, rapid: 1, spindle: 1 }

describe('feed hold with a pending animation frame (D06-04)', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('does not request another frame when advance synchronously unmounts the clock', () => {
    const pending: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => pending.push(cb) - 1)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const advance = vi.fn(() => unmount())
    const { unmount } = renderHook(() => { useFrameClock(true, advance) })
    act(() => pending.shift()?.(0))
    act(() => pending.shift()?.(500))
    expect(advance).toHaveBeenCalledWith(0.5)
    expect(pending).toHaveLength(0)
  })

  function running(opts = options) {
    const frames = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
    function frame(ts: number) {
      const next = [...frames.values()]
      frames.clear()
      expect(next).toHaveLength(1)
      next[0]?.(ts)
    }
    const { result: hook, unmount } = renderHook(() => usePlayback(opts))
    act(() => hook.current.load(result(), overrides))
    act(() => hook.current.togglePlay())
    act(() => frame(100))
    act(() => frame(1600))
    expect(hook.current.time).toBe(1.5)
    return { hook, frame, frames, unmount }
  }

  it('drops a late callback even after resuming, and permits timestamp zero', () => {
    const { hook, frame, frames, unmount } = running()
    const stale = [...frames.values()][0]
    expect(stale).toBeDefined()
    act(() => hook.current.pause())
    act(() => hook.current.togglePlay())
    act(() => stale?.(3500))
    expect(hook.current.time).toBe(1.5)
    act(() => frame(0))
    act(() => frame(250))
    act(() => frame(150))
    act(() => frame(500))
    expect(hook.current.time).toBe(2)
    unmount()
    expect(frames.size).toBe(0)
  })

  it('keeps a seek or newly loaded program in the same batch as a hold', () => {
    const { hook, frame, unmount } = running()
    act(() => {
      startTransition(() => frame(2250))
      flushSync(() => {
        hook.current.seek(3)
        hook.current.pause()
      })
    })
    expect(hook.current).toMatchObject({ playing: false, time: 3, index: 1 })
    act(() => hook.current.togglePlay())
    const replacement = result()
    act(() => {
      hook.current.load(replacement, overrides)
      hook.current.pause()
    })
    expect(hook.current.timeline?.result).toBe(replacement)
    expect(hook.current).toMatchObject({ playing: false, time: 0, index: -1 })
    unmount()
  })

  it('retimes the displayed point when changing feed in the same batch', () => {
    const { hook, frame, unmount } = running()
    act(() => {
      startTransition(() => frame(2250))
      flushSync(() => {
        hook.current.retime({ ...overrides, feed: 0.5 })
        hook.current.pause()
      })
    })
    expect(hook.current).toMatchObject({ playing: false, time: 3, fraction: 0.75, index: 0 })
    unmount()
  })

  it('preserves single block stops and does not carry the old clock into an isolated move', () => {
    const { hook, frame, unmount } = running({ ...options, singleBlock: true })
    act(() => frame(2600))
    expect(hook.current).toMatchObject({ playing: false, time: 2 })
    act(() => hook.current.togglePlay())
    act(() => frame(3000))
    act(() => hook.current.runMove(0))
    act(() => frame(8000))
    expect(hook.current).toMatchObject({ playing: true, time: 0, index: 0 })
    act(() => frame(11000))
    expect(hook.current).toMatchObject({ playing: false, index: 0, fraction: 1 })
    unmount()
  })

  it('never crosses a breakpoint or restarts from the end on a pending hold', () => {
    const { hook, frame, unmount } = running({ ...options, breakpoints: new Set([4]) })
    act(() => frame(2600))
    expect(hook.current).toMatchObject({ playing: false, time: 2 })
    act(() => hook.current.togglePlay())
    act(() => frame(3000))
    act(() => {
      frame(6000)
      flushSync(() => hook.current.togglePlay())
    })
    expect(hook.current).toMatchObject({ playing: false, time: 2 })
    unmount()
  })

  for (const action of ['pause', 'togglePlay'] as const) {
    it.each([1704, 2250, 4500])(`${action} pins the last displayed point across frame %i`, (ts) => {
      const { hook, frame, frames, unmount } = running()
      act(() => {
        // Force the pending frame into a lower priority lane than the discrete hold input.
        startTransition(() => frame(ts))
        flushSync(() => hook.current[action]())
        expect(hook.current).toMatchObject({ playing: false, time: 1.5, index: 0 })
      })
      expect(hook.current).toMatchObject({ playing: false, time: 1.5, index: 0, fraction: 0.75 })
      expect(frames.size).toBe(0)
      act(() => hook.current.togglePlay())
      act(() => frame(8000))
      expect(hook.current.time).toBe(1.5)
      act(() => frame(8250))
      expect(hook.current.time).toBe(1.75)
      unmount()
    })
  }
})

describe('playback end', () => {
  it('is reached at the end of a finished program, not before and not while running', () => {
    const { result: hook } = renderHook(() => usePlayback(options))
    act(() => hook.current.load(result({ line: 6, code: 'M30', state: { ...state, spindleOn: false } }), overrides))
    expect(hook.current.ended).toBe(false)
    act(() => hook.current.seek(2))
    expect(hook.current.ended).toBe(false)
    act(() => hook.current.seek(4))
    expect(hook.current.ended).toBe(true)
    act(() => hook.current.seek(0))
    expect(hook.current.ended).toBe(false)
  })

  it('never ends a program that stopped before its end code', () => {
    const { result: hook } = renderHook(() => usePlayback(options))
    act(() => hook.current.load(result(), overrides))
    act(() => hook.current.seek(4))
    expect(hook.current.ended).toBe(false)
  })
})
