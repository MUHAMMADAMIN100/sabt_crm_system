// Взгляд основателя «сверху» (04.12.2026, поправка владельца: «чтобы моё внимание
// уделялось всем проектам, я явно видел сверху, куда всё двигается и как, и лучше
// управлял командой и её энергией»). Общие кусочки карты бизнесов и города:
// стрелка движения, кольцо внимания, люди с батарейками энергии.
import { ArrowRight, PauseCircle, TrendingDown, TrendingUp } from 'lucide-react'
import EnergyBattery from '@/components/game/EnergyBattery'
import type { EnergyView, PortfolioTown } from '@/types/game'

type Momentum = PortfolioTown['momentum']
type Attention = PortfolioTown['attention']

export const MOMENTUM: Record<Momentum['dir'], { word: string; color: string; Icon: typeof TrendingUp }> = {
  up: { word: 'ускоряется', color: 'var(--ok)', Icon: TrendingUp },
  flat: { word: 'ровно', color: 'var(--accent-text)', Icon: ArrowRight },
  down: { word: 'замедляется', color: 'var(--late)', Icon: TrendingDown },
  stopped: { word: 'стоит', color: 'var(--late)', Icon: PauseCircle },
}

/** Стрелка движения: ↑ ускоряется / → ровно / ↓ замедляется / ⏸ стоит — и текст сервера. */
export function MomentumLine({ m, compact = false }: { m: Momentum; compact?: boolean }) {
  const k = MOMENTUM[m.dir] ?? MOMENTUM.flat
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs leading-4" title={m.text}>
      <span className="inline-flex h-5 flex-none items-center gap-1 rounded-[5px] px-1.5 font-bold"
        style={{ color: k.color, background: 'var(--card-2)' }}>
        <k.Icon size={13} aria-hidden />{k.word}
      </span>
      {!compact && <span className="min-w-0 truncate text-[var(--muted)]">{m.text}</span>}
    </span>
  )
}

/** Бизнес без внимания основателя: не трогал ни разу, неделю и дольше, или меньше половины цели. */
export function attentionWarn(a: Attention): boolean {
  return a.daysSince === null || a.daysSince >= 7 || (a.target > 0 && a.share < a.target * 0.5)
}

/**
 * Кольцо внимания: дуга — доля внимания основателя за неделю, засечка — цель.
 * Цвет: норма — зелёный, мало — золото, «давно без внимания» — оранжевый.
 */
export function AttentionRing({ a, size = 36 }: { a: Attention; size?: number }) {
  const r = size / 2 - 3, c = 2 * Math.PI * r
  const share = Math.max(0, Math.min(100, a.share)), target = Math.max(0, Math.min(100, a.target))
  const warn = attentionWarn(a)
  const color = a.daysSince === null || a.daysSince >= 7 ? 'var(--late)' : warn ? 'var(--gold)' : 'var(--ok)'
  const ang = (target / 100) * 2 * Math.PI - Math.PI / 2
  const tx = size / 2 + Math.cos(ang) * r, ty = size / 2 + Math.sin(ang) * r
  return (
    <span role="img" aria-label={`Внимание: ${share}% при цели ${target}%`} className="relative inline-flex flex-none items-center justify-center" style={{ width: size, height: size }}>
      <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute left-0 top-0">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={4} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round"
          strokeDasharray={`${(share / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        {target > 0 && <circle cx={tx} cy={ty} r={2.6} fill="var(--text)" stroke="var(--bg)" strokeWidth={1} />}
      </svg>
      <span aria-hidden className="relative text-xs font-bold leading-none tabular-nums">{share}</span>
    </span>
  )
}

/** Строка внимания: кольцо + текст сервера («9 дней без вашего внимания»). */
export function AttentionLine({ a, size = 36 }: { a: Attention; size?: number }) {
  const warn = attentionWarn(a)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <AttentionRing a={a} size={size} />
      <span className="flex min-w-0 flex-col text-xs leading-4">
        <span className="text-[var(--muted)]">ваше внимание</span>
        <span className="font-semibold" style={{ color: warn ? (a.daysSince === null || a.daysSince >= 7 ? 'var(--late)' : 'var(--gold-text)') : 'var(--text)' }}>{a.text}</span>
      </span>
    </span>
  )
}

/** Уровень энергии по числу — те же пороги, что у сервера (game.logic energyOf: 70 / 40). */
export function energyLevel(v: number): EnergyView['level'] {
  return v >= 70 ? 'high' : v >= 40 ? 'mid' : 'low'
}

/** Люди бизнеса с батарейками энергии (до max, остальные — «ещё N»). */
export function TeamEnergy({ team, max = 4 }: { team: PortfolioTown['team']; max?: number }) {
  if (!team.length) return <span className="text-xs leading-4 text-[var(--muted)]">Никто не работает</span>
  const shown = team.slice(0, max)
  return (
    <ul aria-label="Люди и их энергия" className="m-0 flex list-none flex-wrap gap-x-2.5 gap-y-1 p-0">
      {shown.map(p => (
        <li key={p.userId} className="inline-flex items-center gap-1 whitespace-nowrap text-xs leading-4" title={`${p.name}: ${p.share}% задач недели здесь, энергия ${p.energy}%`}>
          <EnergyBattery value={p.energy} level={energyLevel(p.energy)} size={11} label={`${p.name}: энергия ${p.energy}%`} />
          <span>{p.name}</span>
        </li>
      ))}
      {team.length > max && <li className="text-xs leading-4 text-[var(--muted)]">ещё {team.length - max}</li>}
    </ul>
  )
}

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
/** «12 300 с.» */
export const somoni = (n: number) => `${nf.format(Math.round(Number(n) || 0))} с.`
/** «за декабрь» по ym «2026-12». */
export function monthOf(ym: string): string {
  const m = Number(ym.slice(5, 7))
  const NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
  return m >= 1 && m <= 12 ? `за ${NOM[m - 1]}` : ''
}
