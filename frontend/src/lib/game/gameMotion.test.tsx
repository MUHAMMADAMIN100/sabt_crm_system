import { act, render, renderHook } from '@testing-library/react'
import { useRef } from 'react'
import type { NavigateFunction } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { gameTransition, useCountUp, usePauseWhenHidden, useRise } from './gameMotion'

// «Игра» · плавность (04.12.2026): счётчик чисел, событие «стало больше», пауза вне экрана,
// переход View Transitions с проверкой поддержки. Всё — с учётом prefers-reduced-motion.

function setReduced(on: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (q: string) => ({
      matches: on && q.includes('reduce'), media: q, onchange: null,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
    }),
  })
}

afterEach(() => {
  delete (window as unknown as { matchMedia?: unknown }).matchMedia
  vi.useRealTimers()
})

describe('useCountUp', () => {
  it('на первом показе — сразу значение, без «бега от нуля»', () => {
    const { result } = renderHook(() => useCountUp(1234))
    expect(result.current).toBe(1234)
  })

  it('при «меньше движения» новое значение — сразу', () => {
    setReduced(true)
    const { result, rerender } = renderHook(({ v }) => useCountUp(v), { initialProps: { v: 10 } })
    rerender({ v: 42 })
    expect(result.current).toBe(42)
  })

  it('докручивает число по кадрам requestAnimationFrame с замедлением к концу', () => {
    setReduced(false)
    const frames: FrameRequestCallback[] = []
    const raf = window.requestAnimationFrame
    const caf = window.cancelAnimationFrame
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => { frames.push(cb); return frames.length }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = (() => undefined) as typeof window.cancelAnimationFrame
    try {
      const { result, rerender } = renderHook(({ v }) => useCountUp(v, 600), { initialProps: { v: 0 } })
      rerender({ v: 100 })
      const frame = (t: number) => act(() => { frames.shift()?.(t) })
      frame(1000) // старт
      frame(1300) // половина времени — ease-out уже больше половины пути
      expect(result.current).toBeGreaterThan(50)
      expect(result.current).toBeLessThan(100)
      frame(1600)
      expect(result.current).toBe(100)
      expect(frames).toHaveLength(0)
    } finally {
      window.requestAnimationFrame = raf
      window.cancelAnimationFrame = caf
    }
  })
})

describe('useRise', () => {
  it('событие — только когда значение выросло, и гаснет через ms', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(({ v }) => useRise(v, 1000), { initialProps: { v: 5 as number | null } })
    expect(result.current).toBeNull()
    rerender({ v: 3 })
    expect(result.current).toBeNull()
    rerender({ v: 8 })
    expect(result.current?.delta).toBe(5)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(result.current).toBeNull()
  })
})

describe('usePauseWhenHidden', () => {
  it('вешает game-paused, пока вкладка скрыта', () => {
    let state: DocumentVisibilityState = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    function Probe() {
      const ref = useRef<HTMLDivElement>(null)
      usePauseWhenHidden(ref)
      return <div ref={ref} data-testid="map" className="g-map" />
    }
    try {
      const { getByTestId, unmount } = render(<Probe />)
      const el = getByTestId('map')
      expect(el.classList.contains('game-paused')).toBe(false)
      state = 'hidden'
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(el.classList.contains('game-paused')).toBe(true)
      state = 'visible'
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(el.classList.contains('game-paused')).toBe(false)
      expect(el.classList.contains('g-map')).toBe(true)
      unmount()
    } finally {
      delete (document as unknown as { visibilityState?: unknown }).visibilityState
    }
  })
})

describe('gameTransition', () => {
  it('без View Transitions — обычный переход', () => {
    const navigate = vi.fn()
    gameTransition(navigate as unknown as NavigateFunction)('/game/me')
    expect(navigate).toHaveBeenCalledWith('/game/me', undefined)
  })

  it('с View Transitions — переход внутри document.startViewTransition', async () => {
    setReduced(false)
    const navigate = vi.fn()
    const box: { update?: () => unknown } = {}
    const svt = vi.fn((cb: () => unknown) => {
      box.update = cb
      return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve() }
    })
    Object.defineProperty(document, 'startViewTransition', { configurable: true, writable: true, value: svt })
    try {
      gameTransition(navigate as unknown as NavigateFunction)('/game/rules', { replace: true })
      expect(svt).toHaveBeenCalledTimes(1)
      expect(navigate).not.toHaveBeenCalled()
      await act(async () => { await box.update?.() })
      expect(navigate).toHaveBeenCalledWith('/game/rules', { replace: true })
    } finally {
      delete (document as unknown as { startViewTransition?: unknown }).startViewTransition
    }
  })

  it('при «меньше движения» — без анимации перехода', () => {
    setReduced(true)
    const navigate = vi.fn()
    const svt = vi.fn()
    Object.defineProperty(document, 'startViewTransition', { configurable: true, writable: true, value: svt })
    try {
      gameTransition(navigate as unknown as NavigateFunction)('/game/city')
      expect(svt).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenCalledWith('/game/city', undefined)
    } finally {
      delete (document as unknown as { startViewTransition?: unknown }).startViewTransition
    }
  })
})
