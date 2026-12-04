/**
 * «Игра» (04.12.2026): плавность без лагов — правила владельца «сделай более анимированно,
 * чтобы всё плавно было, без лагов». Здесь общие хуки движения для страниц игры:
 *
 * - usePauseWhenHidden(ref) — карта вне экрана или вкладка скрыта → класс game-paused,
 *   CSS ставит все анимации внутри на паузу (lib/game/motion.css);
 * - useCountUp(value, ms) — число плавно «докручивается» до нового значения за 600 мс
 *   (requestAnimationFrame, ease-out); на первом показе — сразу итог, без «бега от нуля»;
 * - useRise(value) — событие «стало больше» (для «+N опыта», салюта, прыжка здания);
 * - gameTransition(navigate) — переход между экранами игры через View Transitions,
 *   если браузер умеет; иначе — обычный переход;
 * - <CountUp>, <PopUp>, <Salute> — готовые кусочки для событий.
 *
 * Всё учитывает prefers-reduced-motion: без движения, сразу итог.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { NavigateFunction, NavigateOptions, To } from 'react-router-dom'
import './motion.css'

/** Человек просил меньше движения (настройка системы). */
export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/**
 * Пауза анимаций, когда их не видно: вкладка скрыта или элемент ушёл за край экрана.
 * Вешает класс game-paused на сам элемент (className у него должен быть постоянным —
 * React перезаписывает атрибут целиком, только если строка класса меняется).
 */
export function usePauseWhenHidden(ref: RefObject<HTMLElement>, className = 'game-paused'): void {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let offscreen = false
    const apply = () => {
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
      el.classList.toggle(className, hidden || offscreen)
    }
    let io: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((entries) => {
        const last = entries[entries.length - 1]
        if (last) offscreen = !last.isIntersecting
        apply()
      })
      io.observe(el)
    }
    document.addEventListener('visibilitychange', apply)
    apply()
    return () => {
      io?.disconnect()
      document.removeEventListener('visibilitychange', apply)
      el.classList.remove(className)
    }
  }, [ref, className])
}

const easeOut = (p: number) => 1 - Math.pow(1 - p, 3)

/**
 * Плавный счётчик: при смене value число за ms докручивается от показанного к новому
 * (rAF, ease-out). Первый показ — сразу value. Возвращает дробное число — округляет вызывающий.
 */
export function useCountUp(value: number, ms = 600): number {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0
  const [shown, setShown] = useState(target)
  const cur = useRef(target)
  useEffect(() => {
    const from = cur.current
    if (from === target) return
    const hasRaf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    if (!hasRaf || ms <= 0 || prefersReducedMotion()) {
      cur.current = target
      setShown(target)
      return
    }
    let id = 0
    let t0 = -1
    const tick = (now: number) => {
      if (t0 < 0) t0 = now
      const p = Math.min(1, (now - t0) / ms)
      const v = p >= 1 ? target : from + (target - from) * easeOut(p)
      cur.current = v
      setShown(v)
      if (p < 1) id = window.requestAnimationFrame(tick)
    }
    id = window.requestAnimationFrame(tick)
    // прервали на полпути (новое значение или уход со страницы) — следующий счёт начнётся с показанного
    return () => window.cancelAnimationFrame(id)
  }, [target, ms])
  return shown
}

export interface RiseEvent {
  /** На сколько выросло. */
  delta: number
  /** Ключ события (для key={…} — новая анимация на каждое событие). */
  key: number
}

/**
 * Событие «значение выросло» — живёт ms (по умолчанию 1,6 с, как pop-up), потом null.
 * На первом показе и при уменьшении события нет. Одно событие — одна анимация.
 */
export function useRise(value: number | null | undefined, ms = 1600): RiseEvent | null {
  const prev = useRef(value)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [ev, setEv] = useState<RiseEvent | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  useEffect(() => {
    const p = prev.current
    prev.current = value
    if (value == null || p == null || !(value > p)) return
    const e = { delta: value - p, key: Date.now() }
    setEv(e)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setEv(null), ms)
  }, [value, ms])
  return ev
}

type VTDoc = {
  startViewTransition?: (cb: () => void | Promise<void>) => {
    finished?: Promise<unknown>; ready?: Promise<unknown>; updateCallbackDone?: Promise<unknown>
  }
}

/** Браузер умеет View Transitions и человек не просил меньше движения. */
export function canViewTransition(): boolean {
  if (typeof document === 'undefined') return false
  return typeof (document as unknown as VTDoc).startViewTransition === 'function' && !prefersReducedMotion()
}

/**
 * Переход между экранами игры через View Transitions API (document.startViewTransition).
 * Без поддержки (или при «меньше движения») — обычный navigate. Отказы перехода
 * (пропущен, прерван новым) глушим: это не ошибка, а журнал ошибок CRM ловит unhandledrejection.
 */
export function gameTransition(navigate: NavigateFunction): (to: To, options?: NavigateOptions) => void {
  return (to, options) => {
    if (!canViewTransition()) { navigate(to, options); return }
    const doc = document as unknown as VTDoc
    try {
      const vt = doc.startViewTransition!(async () => {
        flushSync(() => { navigate(to, options) })
        // ленивая страница могла показать заглушку — даём React один такт дорисовать новый экран
        await new Promise<void>((r) => setTimeout(r, 0))
      })
      const quiet = () => undefined
      vt?.finished?.catch(quiet)
      vt?.ready?.catch(quiet)
      vt?.updateCallbackDone?.catch(quiet)
    } catch {
      navigate(to, options)
    }
  }
}

const ruNum = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

/** Число, которое плавно докручивается при смене (по умолчанию «12 300» с неразрывными пробелами). */
export function CountUp({ value, format, ms }: { value: number; format?: (n: number) => ReactNode; ms?: number }) {
  const v = useCountUp(value, ms)
  return <>{format ? format(v) : ruNum.format(Math.round(v))}</>
}

/**
 * Всплывающее «+N» (класс pop-up, 1,6 с). Декоративное: число и так есть рядом.
 * Ставить внутрь элемента с position: relative; key — ключ события.
 */
export function PopUp({ children, style, className }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  if (prefersReducedMotion()) return null
  return (
    <span aria-hidden="true" className={['pop-up g-pop', className].filter(Boolean).join(' ')} style={style}>
      {children}
    </span>
  )
}

const SPARKS = Array.from({ length: 12 }, (_, i) => ({
  a: i * 30,
  d: i % 2 ? 58 : 82,
  c: ['#FBBF24', '#2DD4BF', '#F9A8D4', '#FDE68A'][i % 4],
}))

/** Салют над Цитаделью при улучшении: 12 искр разлетаются за 1 с (только transform и opacity). */
export function Salute({ x, y, style }: { x: number; y: number; style?: CSSProperties }) {
  if (prefersReducedMotion()) return null
  return (
    <span aria-hidden="true" className="g-salute" style={{ left: x, top: y, ...style }}>
      {SPARKS.map((s) => (
        <i key={s.a} style={{ '--a': s.a + 'deg', '--d': -s.d + 'px', background: s.c } as CSSProperties} />
      ))}
    </span>
  )
}
