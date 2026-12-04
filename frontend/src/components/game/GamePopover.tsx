/**
 * «Игра» (04.12.2026, владелец: «при нажатии на объект игры информация открывается маленьким окном
 * прямо над ним»): одно общее окно для здания, NPC, дома, карточки «Схемы», статуса, цифры.
 *
 * - Окно над объектом по центру, хвостик-стрелка к объекту; сверху не хватает места — снизу;
 *   по горизонтали прижато к краям экрана с отступом 8 px (хвостик — над центром объекта).
 * - Позиция по getBoundingClientRect; пока окно открыто — цикл requestAnimationFrame (пишем стили,
 *   только если что-то сдвинулось), поэтому окно едет за картой при перемещении и зуме, при
 *   прокрутке и смене размера. Объект ушёл за край экрана или исчез — окно закрывается.
 * - Слой: popover="auto" (верхний слой браузера, закрытие нажатием мимо) там, где он есть;
 *   иначе position: fixed + закрытие по нажатию снаружи. Esc закрывает.
 * - role="dialog" + aria-label; при открытии фокус в окно, при закрытии — обратно на объект.
 * - Рендер в document.fullscreenElement (иначе в полноэкранном режиме окна не видно) или в body.
 * - Появление: opacity + translateY(4px) + scale(.98) → норма за 160 мс; при «меньше движения» — сразу.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './gamePopover.css'

export interface PopState<T> { el: HTMLElement; data: T }

/** Состояние окна: какой объект и что показать. toggle по тому же объекту — закрыть. */
export function useGamePopover<T>(): {
  pop: PopState<T> | null
  open: (el: HTMLElement, data: T) => void
  close: () => void
  toggle: (el: HTMLElement, data: T) => void
} {
  const [pop, setPop] = useState<PopState<T> | null>(null)
  const cur = useRef<PopState<T> | null>(null)
  cur.current = pop
  // Окно закрылось нажатием мимо (popover="auto") прямо на свой же объект — его click не должен
  // тут же открыть окно снова: это «закрыть».
  const last = useRef<{ el: HTMLElement; t: number } | null>(null)
  const close = useCallback(() => {
    const p = cur.current
    if (p) last.current = { el: p.el, t: Date.now() }
    cur.current = null
    setPop(null)
  }, [])
  const open = useCallback((el: HTMLElement, data: T) => {
    last.current = null
    const p = { el, data }
    cur.current = p
    setPop(p)
  }, [])
  const toggle = useCallback((el: HTMLElement, data: T) => {
    const p = cur.current
    if (p && p.el === el) { close(); return }
    const l = last.current
    if (!p && l && l.el === el && Date.now() - l.t < 400) { last.current = null; return }
    open(el, data)
  }, [open, close])
  return { pop, open, close, toggle }
}

const GAP = 10
const EDGE = 8
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function fullscreenHost(): Element | null {
  if (typeof document === 'undefined') return null
  return document.fullscreenElement ?? document.body
}

export default function GamePopover({ anchor, onClose, label, children, width = 264, className }: {
  anchor: HTMLElement | null
  onClose: () => void
  label: string
  children: ReactNode
  /** Ширина окна, px (по умолчанию 264). */
  width?: number
  /** Добавляется к корню окна (например 'gm' — переменные страниц бизнеса). */
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLSpanElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [host, setHost] = useState<Element | null>(fullscreenHost)

  useEffect(() => {
    const sync = () => setHost(fullscreenHost())
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !anchor) return
    let closed = false
    const done = () => {
      if (closed) return
      closed = true
      closeRef.current()
    }
    const native = typeof el.showPopover === 'function'
    if (native) {
      el.setAttribute('popover', 'auto')
      try { el.showPopover() } catch { /* уже открыт или нет поддержки */ }
    }

    // ---- позиция: каждый кадр, писать только при изменении ----
    let raf = 0
    let last = ''
    let focused = false
    const place = () => {
      raf = requestAnimationFrame(place)
      if (!anchor.isConnected) { done(); return }
      const r = anchor.getBoundingClientRect()
      const vw = window.innerWidth, vh = window.innerHeight
      if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw || (r.width === 0 && r.height === 0)) { done(); return }
      const pw = el.offsetWidth, ph = el.offsetHeight
      const key = `${r.left}|${r.top}|${r.width}|${r.height}|${vw}|${vh}|${pw}|${ph}`
      if (key === last) return
      last = key
      const cx = r.left + r.width / 2
      const left = Math.max(EDGE, Math.min(cx - pw / 2, vw - pw - EDGE))
      let top = r.top - ph - GAP
      let side: 'top' | 'bottom' = 'top'
      if (top < EDGE) {
        side = 'bottom'
        top = r.bottom + GAP
      }
      top = Math.max(EDGE, Math.min(top, vh - ph - EDGE))
      el.style.left = `${Math.round(left)}px`
      el.style.top = `${Math.round(top)}px`
      if (el.dataset.side !== side) el.dataset.side = side
      if (arrow.current) arrow.current.style.left = `${Math.round(Math.max(14, Math.min(cx - left, pw - 14)))}px`
      if (!focused) {
        focused = true
        const first = el.querySelector<HTMLElement>(FOCUSABLE)
        ;(first ?? el).focus({ preventScroll: true })
      }
    }
    place()

    // ---- закрытие: Esc, нажатие мимо (без popover API), light dismiss (с ним) ----
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      done()
    }
    const onOutside = (e: PointerEvent) => {
      const t = e.target as Node | null
      if (t && (el.contains(t) || anchor.contains(t))) return
      done()
    }
    const onToggle = (e: Event) => {
      if ((e as ToggleEvent).newState !== 'closed') return
      // событие приходит асинхронно — если окно уже снова открыто (другой объект), не закрываем
      try { if (el.matches(':popover-open')) return } catch { /* нет :popover-open */ }
      done()
    }
    el.addEventListener('keydown', onKey)
    if (native) el.addEventListener('toggle', onToggle)
    else document.addEventListener('pointerdown', onOutside, true)

    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('keydown', onKey)
      if (native) {
        el.removeEventListener('toggle', onToggle)
        try { el.hidePopover() } catch { /* уже закрыт */ }
      } else {
        document.removeEventListener('pointerdown', onOutside, true)
      }
      // Фокус был в окне (Esc, кнопка внутри) — вернуть на объект; если человек нажал
      // в другое место, фокус уже там — не трогаем.
      const a = document.activeElement
      if (anchor.isConnected && (!a || a === document.body || el.contains(a))) anchor.focus({ preventScroll: true })
      delete el.dataset.side
      last = ''
    }
  }, [anchor, host])

  if (!anchor || !host) return null
  return createPortal(
    <div ref={ref} role="dialog" aria-label={label} tabIndex={-1}
      className={['g-popover', className].filter(Boolean).join(' ')} style={{ width }}>
      {children}
      <span ref={arrow} aria-hidden="true" className="g-popover-arrow" />
    </div>,
    host,
  )
}
