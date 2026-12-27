import { useEffect } from 'react'

export function useFrameClock(playing: boolean, advance: (seconds: number) => void): void {
  useEffect(() => {
    if (!playing) {
      return
    }
    let active = true
    let frameId: number | null = null
    let lastTimestamp: number | null = null

    function schedule(): void {
      if (active) {
        frameId = requestAnimationFrame(tick)
      }
    }

    function tick(timestamp: number): void {
      if (!active) {
        return
      }
      frameId = null
      if (lastTimestamp === null) {
        lastTimestamp = timestamp
      } else if (timestamp > lastTimestamp) {
        const delta = (timestamp - lastTimestamp) / 1000
        lastTimestamp = timestamp
        advance(delta)
      }
      schedule()
    }

    schedule()
    return () => {
      active = false
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
        frameId = null
      }
    }
  }, [playing, advance])
}
