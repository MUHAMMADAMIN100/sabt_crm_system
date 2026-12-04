// Мелочи интерфейса страниц бизнесов (04.12.2026, владелец: «плавно, без лагов»):
// полоса прогресса на transform, клавиатура для radiogroup
// и переход между экранами с View Transitions.
import { useMemo, type CSSProperties, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { gameTransition } from '@/lib/game/gameMotion'

/**
 * Полоса прогресса: заливка двигается через transform: scaleX (только transform —
 * без пересчёта раскладки), плавно 600 мс; при «уменьшить движение» — сразу.
 */
export function ScaleBar({ pct, color, height = 5, className, style }: {
  pct: number; color: string; height?: number; className?: string; style?: CSSProperties
}) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0)) / 100
  return (
    <span aria-hidden className={['block overflow-hidden', className].filter(Boolean).join(' ')}
      style={{ height, borderRadius: height / 2, background: 'var(--track)', ...style }}>
      <span className="gm-bar-fill block h-full" style={{ background: color, transform: `scaleX(${v})`, borderRadius: height / 2 }} />
    </span>
  )
}

/**
 * Стрелки в radiogroup из кнопок role="radio": ←/↑ — предыдущий, →/↓ — следующий,
 * Home/End — крайние; выбор и фокус переезжают вместе (как у настоящих радиокнопок).
 * Кнопкам — tabIndex={on ? 0 : -1} (если ничего не выбрано — 0 у первой).
 */
export function radioKeyDown(e: KeyboardEvent<HTMLElement>, index: number, count: number, pick: (i: number) => void) {
  let next = -1
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % count
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index - 1 + count) % count
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = count - 1
  if (next < 0) return
  e.preventDefault()
  pick(next)
  const group = e.currentTarget.closest('[role="radiogroup"]')
  const items = group ? Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')) : []
  items[next]?.focus()
}
export const rovingTab = (on: boolean, index: number, anyOn: boolean) => (on || (!anyOn && index === 0) ? 0 : -1)

/** Переход между экранами игры: общий gameTransition (View Transitions, если можно). */
export function useGameNavigate() {
  const navigate = useNavigate()
  return useMemo(() => gameTransition(navigate), [navigate])
}
