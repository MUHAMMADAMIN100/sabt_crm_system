/**
 * «Игра» (04.12.2026): награда (медаль с лентами) — перенос один в один из макета Badge.dc.html
 * (viewBox 64×64). Уровень различается не только цветом, но и формой контура:
 * бронза — круг, серебро — 16 граней, золото — розетка. Закрытая — серая, с замком.
 */
import { memo, useMemo } from 'react'
import type { AchievementView } from '@/types/game'
import '@/lib/game/motion.css'

export type BadgeIcon = AchievementView['icon']
export type BadgeTier = AchievementView['tier']

export interface BadgeProps {
  /** Знак в центре. По умолчанию star. */
  icon?: BadgeIcon
  /** bronze / silver / gold. По умолчанию gold. */
  tier?: BadgeTier
  /** Ещё не получена: серая, с замком. */
  locked?: boolean
  /** Сторона в px. По умолчанию 56. */
  size?: number
  /** aria-label; по умолчанию «Награда, золотая[, ещё не получена]». */
  label?: string
  className?: string
}

const n2 = (v: number) => Math.round(v * 100) / 100
const circ = (cx: number, cy: number, r: number) => 'M' + n2(cx - r) + ' ' + cy + ' a' + r + ' ' + r + ' 0 1 0 ' + n2(2 * r) + ' 0 a' + r + ' ' + r + ' 0 1 0 ' + n2(-2 * r) + ' 0 Z'

// Знаки в сетке 24×24 (центр 12,12): fill — заливка цветом знака, stroke — линии, cut — «прорезь» цветом медали.
const ICONS: Record<BadgeIcon, { fill?: string; stroke?: string; cut?: string }> = {
  check: { stroke: 'M5.6 12.6 L10.1 17 L18.6 7.6' },
  flame: {
    fill: 'M12 2.4 C12.9 6 17.8 8.4 17.8 14 A5.8 5.8 0 0 1 6.2 14 C6.2 11.1 7.7 9.5 8.9 8.4 C8.9 10.5 9.9 11.8 11.1 12.1 C10.5 8.5 11.5 5 12 2.4 Z',
    cut: 'M12 13.1 C13.7 14.6 14.5 15.7 14.5 17 A2.5 2.5 0 0 1 9.5 17 C9.5 15.7 10.5 14.4 12 13.1 Z',
  },
  clock: { stroke: circ(12, 12, 8.6) + ' M12 7 V12 L15.4 14.2' },
  target: { stroke: circ(12, 12, 8.6) + ' ' + circ(12, 12, 4.8), fill: circ(12, 12, 1.8) },
  users: { stroke: 'M2.6 20.4 v-1.6 a4 4 0 0 1 4 -4 h4.8 a4 4 0 0 1 4 4 v1.6 ' + circ(9, 7.4, 4) + ' M21.4 20.4 v-1.6 a4 4 0 0 0 -3 -3.9 M15.8 3.5 a4 4 0 0 1 0 7.8' },
  scroll: { stroke: 'M8 20.6 h11.4 a2 2 0 0 0 2 -2 v-2 H10 v2 a2 2 0 1 1 -4 0 V5.4 a2 2 0 1 0 -4 0 v3 h4 M18.8 16.6 V5.4 a2 2 0 0 0 -2 -2 H4 M10 8 h5.6 M10 11.6 h5.6' },
  star: {
    fill: 'M12 2.8 L14.75 8.4 L20.9 9.3 L16.45 13.65 L17.5 19.8 L12 16.9 L6.5 19.8 L7.55 13.65 L3.1 9.3 L9.25 8.4 Z',
    stroke: 'M12 2.8 L14.75 8.4 L20.9 9.3 L16.45 13.65 L17.5 19.8 L12 16.9 L6.5 19.8 L7.55 13.65 L3.1 9.3 L9.25 8.4 Z',
  },
  drop: {
    fill: 'M12 2.6 C12 2.6 5.6 9.4 5.6 14.4 a6.4 6.4 0 0 0 12.8 0 C18.4 9.4 12 2.6 12 2.6 Z',
    cut: 'M8.6 14.6 a1.3 2 0 1 0 2.6 0 a1.3 2 0 1 0 -2.6 0 Z',
  },
  share: { fill: circ(18.1, 5.2, 3.1) + ' ' + circ(6, 12, 3.1) + ' ' + circ(18.1, 18.8, 3.1), stroke: 'M8.6 13.4 L15.4 17.4 M15.4 6.6 L8.6 10.6' },
  chat: { stroke: 'M7.9 20 A9 9 0 1 0 4 16.1 L2.2 21.8 Z', fill: circ(8.15, 12, 1.25) + ' ' + circ(12, 12, 1.25) + ' ' + circ(15.85, 12, 1.25) },
  compass: { stroke: circ(12, 12, 9), fill: 'M16.3 7.7 L14.1 14.1 L7.7 16.3 L9.9 9.9 Z', cut: circ(12, 12, 1.1) },
  chest: {
    stroke: 'M3.4 11 V9.2 a4.6 4.6 0 0 1 4.6 -4.6 h8 a4.6 4.6 0 0 1 4.6 4.6 V11 M3.4 11 H20.6 V18.4 a1.6 1.6 0 0 1 -1.6 1.6 H5 a1.6 1.6 0 0 1 -1.6 -1.6 Z',
    fill: 'M9.8 9 h4.4 v5.6 h-4.4 Z', cut: 'M11.4 10.8 h1.2 v2 h-1.2 Z',
  },
}

const TIERS: Record<BadgeTier, { main: string; dark: string; light: string; ink: string; stripe: string; ru: string }> = {
  bronze: { main: '#C98545', dark: '#8A5528', light: '#E3AE7A', ink: '#4A2810', stripe: '#C98545', ru: 'бронзовая' },
  silver: { main: '#C9D3DE', dark: '#8A97A6', light: '#EEF2F6', ink: '#3A4553', stripe: '#C9D3DE', ru: 'серебряная' },
  gold: { main: '#FBBF24', dark: '#B7791F', light: '#FDE68A', ink: '#6B3F06', stripe: '#FBBF24', ru: 'золотая' },
}

// Контур медали: бронза — круг, серебро — 16 граней, золото — розетка (форма отличает уровень без цвета).
const RIMS: Record<BadgeTier, string> = {
  bronze: circ(32, 27, 21.4),
  silver: 'M36.21 5.82 L44 9.04 L49.96 15 L53.18 22.79 L53.18 31.21 L49.96 39 L44 44.96 L36.21 48.18 L27.79 48.18 L20 44.96 L14.04 39 L10.82 31.21 L10.82 22.79 L14.04 15 L20 9.04 L27.79 5.82 Z',
  gold: 'M32 7 Q36.8 2.87 39.65 8.52 Q45.67 6.55 46.14 12.86 Q52.45 13.33 50.48 19.35 Q56.13 22.2 52 27 Q56.13 31.8 50.48 34.65 Q52.45 40.67 46.14 41.14 Q45.67 47.45 39.65 45.48 Q36.8 51.13 32 47 Q27.2 51.13 24.35 45.48 Q18.33 47.45 17.86 41.14 Q11.55 40.67 13.52 34.65 Q7.87 31.8 12 27 Q7.87 22.2 13.52 19.35 Q11.55 13.33 17.86 12.86 Q18.33 6.55 24.35 8.52 Q27.2 2.87 32 7 Z',
}

const sparkle = (x: number, y: number, s: number) =>
  'M' + x + ' ' + (y - s) + ' Q' + x + ' ' + y + ' ' + (x + s) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y + s) +
  ' Q' + x + ' ' + y + ' ' + (x - s) + ' ' + y + ' Q' + x + ' ' + y + ' ' + x + ' ' + (y - s) + ' Z'

/** Перенос renderVals() макета. */
export function badgeVals(pr: BadgeProps) {
  const iconKey: BadgeIcon = pr.icon && ICONS[pr.icon] ? pr.icon : 'star'
  const tierKey: BadgeTier = pr.tier && TIERS[pr.tier] ? pr.tier : 'gold'
  const locked = !!pr.locked
  let size = Math.trunc(Number(pr.size))
  if (!(size > 0)) size = 56
  const ic = ICONS[iconKey], t = TIERS[tierKey]
  const c = locked
    ? { main: '#4B5361', dark: '#343A46', light: '#566070', ink: '#262B33', stripe: '#4B5361', ribbonL: '#3A404B', ribbonR: '#30353F' }
    : { main: t.main, dark: t.dark, light: t.light, ink: t.ink, stripe: t.stripe, ribbonL: '#2F5D8A', ribbonR: '#244A70' }
  let label = pr.label || ('Награда, ' + t.ru)
  if (locked && !pr.label) label += ', ещё не получена'
  return {
    label, size, ...c,
    rimD: RIMS[tierKey],
    rimStroke: locked ? '#5B6474' : 'none', rimStrokeW: locked ? 0.9 : 0,
    ringOp: locked ? 0.5 : 0.42,
    shineOp: locked ? 0.08 : 0.34,
    shadowOp: locked ? 0.14 : 0.22,
    iconOp: locked ? 0.7 : 1,
    iconFill: ic.fill || null, iconStroke: ic.stroke || null, iconCut: ic.cut || null,
    sparkD: !locked && tierKey === 'gold' ? sparkle(54.2, 7.4, 3.6) + ' ' + sparkle(9.6, 10.8, 2.6) : null,
    locked,
  }
}

// Плавность (04.12.2026): React.memo + useMemo — медаль не пересчитывается без смены пропсов. badgeVals не менялась.
function Badge(props: BadgeProps) {
  const { icon, tier, locked, size, label } = props
  const v = useMemo(() => badgeVals({ icon, tier, locked, size, label }), [icon, tier, locked, size, label])
  return (
    <svg
      role="img"
      aria-label={v.label}
      width={v.size}
      height={v.size}
      viewBox="0 0 64 64"
      className={props.className}
      style={{ display: 'block', overflow: 'visible' }}
    >
      <ellipse cx="32" cy="61.6" rx="13" ry="2" fill="#000000" opacity={v.shadowOp} />
      <path d="M21 36 L29 40 L25.5 61 L21.8 57.6 L17.5 59.5 Z" fill={v.ribbonL} />
      <path d="M43 36 L35 40 L38.5 61 L42.2 57.6 L46.5 59.5 Z" fill={v.ribbonR} />
      <path d="M24 38 L26 38 L23 56.9 L21 56.9 Z M40 38 L38 38 L41 56.9 L43 56.9 Z" fill={v.stripe} />
      <path d={v.rimD} fill={v.dark} stroke={v.rimStroke} strokeWidth={v.rimStrokeW} strokeLinejoin="round" />
      <circle cx="32" cy="27" r="18.6" fill={v.light} />
      <circle cx="32" cy="27" r="16.6" fill={v.main} />
      <circle cx="32" cy="27" r="14.4" fill="none" stroke={v.dark} strokeWidth="0.9" opacity={v.ringOp} />
      <ellipse cx="25.2" cy="19.4" rx="7.4" ry="3.2" transform="rotate(-38 25.2 19.4)" fill="#FFFFFF" opacity={v.shineOp} />
      <circle cx="39.6" cy="14.8" r="1.2" fill="#FFFFFF" opacity={v.shineOp} />
      <g transform="translate(21.68 16.68) scale(0.86)" opacity={v.iconOp}>
        {v.iconFill && <path d={v.iconFill} fill={v.ink} />}
        {v.iconStroke && (
          <path d={v.iconStroke} fill="none" stroke={v.ink} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {v.iconCut && <path d={v.iconCut} fill={v.main} />}
      </g>
      {v.sparkD && <path d={v.sparkD} fill="#FDE68A" />}
      {v.locked && (
        <>
          <path d={circ(47, 45.2, 7.8)} fill="#22262E" stroke="#6B7484" strokeWidth="1.2" />
          <path d="M44.9 43.6 v-2 a2.1 2.1 0 0 1 4.2 0 v2" fill="none" stroke="#D5DBE3" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M44.4 43.4 h5.2 a1 1 0 0 1 1 1 v4.2 a1 1 0 0 1 -1 1 h-5.2 a1 1 0 0 1 -1 -1 v-4.2 a1 1 0 0 1 1 -1 Z" fill="#D5DBE3" />
          <path d={circ(47, 46.1, 0.75)} fill="#22262E" />
        </>
      )}
    </svg>
  )
}

export default memo(Badge)
