/**
 * «Игра» (04.12.2026): батарейка энергии над персонажем — главная цель владельца
 * «управлять командой и её энергией». Цвет — по уровню с сервера (EnergyView.level):
 * high — зелёная, mid — жёлтая, low — красная; заполнение — по value 0–100.
 * Рядом — процент (не мельче 12 px). Подложка тёмная, чтобы читалась и на карте, и в карточке.
 * Анимация только transform (scaleX заливки); при «уменьшить движение» — общий запрет в index.css.
 */
import { memo } from 'react'
import type { EnergyView } from '@/types/game'

export interface EnergyBatteryProps {
  /** Энергия 0–100. */
  value: number
  /** Уровень с сервера — цвет батарейки. */
  level: EnergyView['level']
  /** Высота значка батарейки в px (ширина = size·2). По умолчанию 14. */
  size?: number
  /** aria-label; по умолчанию «Энергия 21%». */
  label?: string
  className?: string
}

/** Цвета уровней: заливка и подпись (контраст на тёмной подложке ≥ 4.5). */
export const ENERGY_COLOR: Record<EnergyView['level'], { fill: string; text: string; word: string }> = {
  high: { fill: '#4ADE80', text: '#86EFAC', word: 'бодрость' },
  mid: { fill: '#FBBF24', text: '#FCD34D', word: 'средне' },
  low: { fill: '#F87171', text: '#FCA5A5', word: 'на нуле' },
}

function EnergyBattery({ value, level, size = 14, label, className }: EnergyBatteryProps) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
  const c = ENERGY_COLOR[level] ?? ENERGY_COLOR.mid
  const h = Math.max(10, size)
  const w = h * 2
  // Корпус 0…w-3 по ширине, «плюс» — 3 px справа; внутренний отступ 2 px.
  // Заливка — полная ширина и scaleX: смена заряда плавная и без перерисовки вёрстки.
  const fullW = Math.max(0, w - 3 - 4 - 2)
  const font = Math.max(12, Math.round(h * 0.86))
  return (
    <span
      role="img"
      aria-label={label ?? `Энергия ${v}%`}
      title={label ?? `Энергия ${v}%`}
      className={['inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5', className].filter(Boolean).join(' ')}
      style={{ background: 'rgba(17,24,33,.86)', height: h + 6, lineHeight: 1 }}
    >
      <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: 'block', flex: 'none' }}>
        <rect x="0.75" y="0.75" width={w - 4.5} height={h - 1.5} rx={h * 0.22} fill="none" stroke="rgba(243,245,248,.75)" strokeWidth="1.5" />
        <rect x={w - 3} y={h * 0.3} width="2.4" height={h * 0.4} rx="0.8" fill="rgba(243,245,248,.75)" />
        <rect x="3" y="3" width={fullW} height={h - 6} rx={Math.max(0.5, h * 0.12)} fill={c.fill}
          style={{ transform: `scaleX(${v / 100})`, transformBox: 'fill-box', transformOrigin: 'left center', transition: 'transform .6s cubic-bezier(0.22,1,0.36,1)' }} />
      </svg>
      <span aria-hidden="true" style={{ color: c.text, fontSize: font, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{v}%</span>
    </span>
  )
}

/** memo: батарейки стоят в каждой карточке и на карте — перерисовка только при смене заряда. */
export default memo(EnergyBattery)
