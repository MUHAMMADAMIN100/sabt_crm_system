// «Игра» v3 (05.12.2026): выезжающий лист — справа на компьютере (420 px), снизу на весь экран
// на телефоне. Лист человека в «Команде», магазин наград, управление наградами основателя.
// Движение только transform/opacity (240 мс), при prefers-reduced-motion — без анимации.
// Рисуется в полноэкранный элемент, если он есть (иначе — в body), чтобы работать и в «На весь экран».
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import '../game.css'
import './rewards.css'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export interface GameSheetProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  /** Подпись для чтения с экрана, если title — не строка. */
  label?: string
  /** Справа от заголовка (значок, чип). */
  head?: ReactNode
  children: ReactNode
  width?: number
}

export default function GameSheet({ open, onClose, title, label, head, children, width = 420 }: GameSheetProps) {
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const hid = useId()

  useEffect(() => {
    if (open) {
      opener.current = document.activeElement as HTMLElement | null
      setMounted(true)
      let r2 = 0
      const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setShown(true)) })
      return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2) }
    }
    setShown(false)
    const t = setTimeout(() => setMounted(false), 260)
    return () => clearTimeout(t)
  }, [open])

  // Фокус внутрь при открытии, назад — при закрытии.
  useEffect(() => {
    if (!open || !mounted) return
    const el = panel.current
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el
    first?.focus({ preventScroll: true })
    return () => { opener.current?.focus?.({ preventScroll: true }) }
  }, [open, mounted])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // Esc сначала гасит подсказку (GameTip ставит defaultPrevented) — лист тогда не закрываем.
      if (e.key === 'Escape') { if (e.defaultPrevented) return; e.stopPropagation(); closeRef.current(); return }
      if (e.key === 'Tab' && panel.current) {
        const list = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(x => x.offsetParent !== null || x === document.activeElement)
        if (!list.length) return
        const a = list[0], b = list[list.length - 1]
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus() }
        else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus() }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])

  if (!mounted || typeof document === 'undefined') return null
  const host = (document.fullscreenElement as HTMLElement | null) ?? document.body
  return createPortal(
    <div className="gsh-wrap game-root" data-shown={shown ? 'true' : undefined}>
      <div className="gsh-back" aria-hidden="true" onClick={onClose} />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={label ? undefined : hid} aria-label={label}
        tabIndex={-1} className="gsh-panel" style={{ ['--gsh-w' as string]: `${width}px` }}>
        <div className="gsh-head">
          <h2 id={hid} className="gsh-title">{title}</h2>
          {head}
          <button type="button" onClick={onClose} aria-label="Закрыть" className="gsh-x">
            <X aria-hidden="true" size={18} />
          </button>
        </div>
        <div className="gsh-body">{children}</div>
      </div>
    </div>,
    host,
  )
}
