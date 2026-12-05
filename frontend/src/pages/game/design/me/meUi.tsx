/**
 * «Мой город» — общие мелочи экрана: иконки из макетов (ICON),
 * значок, полоса прогресса (заливка едет transform), переключатель «телефон / компьютер».
 */
import { useSyncExternalStore, type CSSProperties } from 'react'

/** Иконки макета EmployeeTown (линия 24×24). */
export const ICON = {
  castle: 'M3 21h18 M5 21V9l3 2V7l4-3 4 3v4l3-2v12 M10 21v-4h4v4',
  briefcase: 'M3 7h18v13H3z M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M3 12h18',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z M4 19V5 M8 7h7',
  star: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  up: 'M3 17l6-6 4 4 8-8 M15 7h6v6', down: 'M3 7l6 6 4-4 8 8 M15 17h6v-6', flat: 'M3 12h18 M15 6l6 6-6 6',
  check: 'M5 12l5 5 9-10', dash: 'M6 12h12', dot: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z',
  users: 'M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8z M2 21v-1a6 6 0 0 1 12 0v1 M16 3.1a4 4 0 0 1 0 7.8 M22 21v-1a6 6 0 0 0-4-5.7',
  wallet: 'M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7l12-4v4 M16 13h2',
  lock: 'M6 11h12v10H6z M9 11V8a3 3 0 0 1 6 0v3',
  bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.5 1 2.5h6c0-1 .4-1.9 1-2.5A6 6 0 0 0 12 3z',
  drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  heat: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z M12 9v6',
  leaf: 'M5 19c0-8 5-14 15-14 0 10-6 15-14 15 M5 19c3-4 6-7 10-9',
  scroll: 'M8 4h10a2 2 0 0 1 2 2v1h-4 M8 4a2 2 0 0 0-2 2v12a2 2 0 0 1-2 2h11a2 2 0 0 0 2-2V7 M4 20a2 2 0 0 1-2-2v-1h4 M10 9h5 M10 13h5',
  cap: 'M2 9l10-5 10 5-10 5z M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5 M22 9v6',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-5h4v5',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M12 11.5v1',
  pin: 'M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z M12 8a2 2 0 1 0 0 4a2 2 0 1 0 0-4z',
  flag: 'M5 21V4 M5 4h12l-2 4 2 4H5',
  flame: 'M12 2C12.8 5.6 18 8 18 14a6 6 0 0 1-12 0c0-2.8 1.4-4.6 2.8-5.8.2 1.8 1 3 2.2 3.6C10.8 8.4 11.2 5 12 2z',
  hammer: 'M14 6l4 4 M3 21l9-9 M12.5 5.5l3-3 6 6-3 3z',
  chevron: 'M6 9l6 6 6-6',
}

/** Линейная иконка 24×24. */
export function Ico({ d, size = 16, sw = 2, fill = 'none', stroke = 'currentColor', style, className }: {
  d: string; size?: number; sw?: number; fill?: string; stroke?: string; style?: CSSProperties; className?: string
}) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={className}
      style={{ flex: 'none', fill, stroke, strokeWidth: sw, strokeLinecap: 'round', strokeLinejoin: 'round', ...style }}>
      <path d={d} />
    </svg>
  )
}

/** Подписка на media query (без window — всегда false). */
function mq(q: string) {
  const subscribe = (cb: () => void) => {
    if (typeof window === 'undefined' || !window.matchMedia) return () => {}
    const m = window.matchMedia(q)
    m.addEventListener?.('change', cb)
    return () => m.removeEventListener?.('change', cb)
  }
  const snap = () => (typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(q).matches)
  return { subscribe, snap }
}
const PHONE = mq('(max-width: 767px)')
const SHORT = mq('(max-height: 699px)')

/** Телефон — ширина окна меньше 768 px (макет MobileEmployee). */
export function useIsPhone(): boolean {
  return useSyncExternalStore(PHONE.subscribe, PHONE.snap, () => false)
}

/** Низкий экран (меньше 700 px по высоте) — человечек в углу меньше, чтобы не закрывать карту. */
export function useIsShort(): boolean {
  return useSyncExternalStore(SHORT.subscribe, SHORT.snap, () => false)
}

/** Сундук дня (телефон): закрытый с замком или открытый с лучами и монетами. */
export function ChestMob({ open }: { open: boolean }) {
  const p = open ? {
    glowR: 26, rays: 'M32 18 V4 M22 19 L15 8 M42 19 L49 8 M17 23 L8 18 M47 23 L56 18',
    inside: 'M10 28 L14 21 H50 L54 28 Z', loot: 'M22 24 a3 2 0 1 0 6 0 a3 2 0 1 0 -6 0 Z M30 23 a3 2 0 1 0 6 0 a3 2 0 1 0 -6 0 Z M37 25 a3 2 0 1 0 6 0 a3 2 0 1 0 -6 0 Z',
    lid: 'M14 21 L17 5 H47 L50 21 Z', lidBand: 'M19 21 L21.5 5 H25 L23 21 Z M41 21 L39 5 H42.5 L45 21 Z', lock: 'M0 0', key: 'M0 0',
  } : {
    glowR: 0, rays: 'M0 0', inside: 'M0 0', loot: 'M0 0',
    lid: 'M10 28 v-7 a10 10 0 0 1 10 -10 h24 a10 10 0 0 1 10 10 v7 Z', lidBand: 'M16 11.6 h4 v16.4 h-4 Z M44 11.6 h4 v16.4 h-4 Z',
    lock: 'M27.5 25 h9 v10 a2 2 0 0 1 -2 2 h-5 a2 2 0 0 1 -2 -2 Z', key: 'M30.8 28.5 a1.2 1.2 0 1 0 2.4 0 a1.2 1.2 0 1 0 -2.4 0 Z M31.4 29 h1.2 v4 h-1.2 Z',
  }
  return (
    <span aria-hidden="true" className={open ? 'gm-chest-open' : undefined} style={{ position: 'relative', flex: 'none', width: 64, height: 56, display: 'block' }}>
      <svg width="64" height="56" viewBox="0 0 64 56" style={{ display: 'block', overflow: 'visible' }}>
        <circle cx="32" cy="24" r={p.glowR} style={{ fill: 'var(--gm-gold)', opacity: 0.2 }} />
        <ellipse cx="32" cy="50" rx="24" ry="4" fill="#000000" opacity={0.25} />
        <path d={p.rays} className={open ? 'gm-twinkle' : undefined} style={{ fill: 'none', stroke: 'var(--gm-gold)', strokeWidth: 2.2, strokeLinecap: 'round' }} />
        <path d={p.inside} style={{ fill: 'var(--gm-chest-c)' }} />
        <path d={p.loot} style={{ fill: 'var(--gm-gold)' }} />
        <path d="M10 28 h44 v17 a3 3 0 0 1 -3 3 h-38 a3 3 0 0 1 -3 -3 Z" style={{ fill: 'var(--gm-chest-b)' }} />
        <path d="M10 33 h44 v3 h-44 Z M16 28 h4 v20 h-4 Z M44 28 h4 v20 h-4 Z" style={{ fill: 'var(--gm-band)' }} />
        <path d={p.lid} style={{ fill: 'var(--gm-chest-a)' }} />
        <path d={p.lidBand} style={{ fill: 'var(--gm-band)' }} />
        <path d={p.lock} style={{ fill: 'var(--gm-band)' }} />
        <path d={p.key} style={{ fill: 'var(--gm-chest-c)' }} />
      </svg>
    </span>
  )
}
