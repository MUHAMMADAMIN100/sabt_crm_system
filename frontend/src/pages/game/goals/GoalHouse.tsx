import { memo } from 'react'
import { Clock, X } from 'lucide-react'
import BuildingArt from '@/components/game/art/BuildingArt'
import type { Goal } from '@/services/game-goals.api'
import './goals.css'

/**
 * «Личное развитие» (05.12.2026): дом цели. Растёт от отметок «Сделал сегодня»:
 * участок → фундамент → стены → крыша → почти готово → флаг (stage 0–5).
 * Ждёт одобрения — пунктирный участок с часами; отклонена — пунктир с крестиком.
 */
export const GOAL_STAGE_RU = ['Участок', 'Фундамент', 'Стены', 'Крыша', 'Почти готово', 'Флаг поднят'] as const

// Свои цвета, не как у зданий магазина (SHOP_STYLES): дом цели не путается с купленной «Студией».
const KIND_ART = {
  personal: { kind: 'studio', color: '#A3E635' },
  business: { kind: 'office', color: '#FBBF24' },
} as const

export function goalStage(goal: Pick<Goal, 'status' | 'stage'>): number {
  if (goal.status === 'done') return 5
  return Math.max(0, Math.min(5, Math.round(Number(goal.stage) || 0)))
}

/** Подсказка к дому (data-tip): что это и что дальше. */
export function goalHouseTip(goal: Pick<Goal, 'status' | 'stage' | 'reason'>): string {
  if (goal.status === 'pending') return 'Ждёт одобрения основателя. После одобрения начнётся стройка.'
  if (goal.status === 'rejected') return goal.reason ? `Не одобрена: ${goal.reason}` : 'Не одобрена основателем.'
  const s = goalStage(goal)
  if (s >= 5) return 'Дом построен — цель достигнута!'
  return `${GOAL_STAGE_RU[s]}. Каждый день «Сделал сегодня» — и дом растёт дальше.`
}

export interface GoalHouseProps {
  goal: Pick<Goal, 'title' | 'kind' | 'status' | 'stage' | 'checkedToday' | 'reason'>
  /** Сторона в px. По умолчанию 120. */
  size?: number
  /** Счётчик радости: меняется при отметке — дом подрастает, летит «+1 день». 0 — без анимации. */
  joy?: number
  className?: string
}

function DashedLot({ size, rejected, label }: { size: number; rejected: boolean; label: string }) {
  const Icon = rejected ? X : Clock
  return (
    <span className="relative inline-flex" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" className="absolute inset-0">
        <polygon points="60,58 108,82 60,106 12,82" fill="rgba(148,163,184,.08)"
          stroke={rejected ? '#FB923C' : '#94A3B8'} strokeWidth="2" strokeDasharray="6 5" strokeLinejoin="round" />
      </svg>
      <span className="absolute left-1/2 flex -translate-x-1/2 items-center justify-center rounded-full bg-white/90 ring-1 ring-surface-300 dark:bg-surface-800/90 dark:ring-surface-600"
        style={{ top: size * 0.5, width: size * 0.3, height: size * 0.3 }} aria-hidden="true">
        <Icon size={Math.round(size * 0.17)} className={rejected ? 'text-orange-400' : 'gl-wait text-surface-500 dark:text-surface-300'} />
      </span>
    </span>
  )
}

function GoalHouse({ goal, size = 120, joy = 0, className }: GoalHouseProps) {
  const tip = goalHouseTip(goal)
  const label = `${goal.title}. ${tip}`
  if (goal.status === 'pending' || goal.status === 'rejected') {
    return (
      <span className={`gl-house ${className ?? ''}`} data-tip={tip}>
        <DashedLot size={size} rejected={goal.status === 'rejected'} label={label} />
      </span>
    )
  }
  const stage = goalStage(goal)
  const art = KIND_ART[goal.kind] ?? KIND_ART.personal
  return (
    <span className={`gl-house ${className ?? ''}`} data-tip={tip}>
      <span key={joy} className={joy ? 'gl-grow inline-flex' : 'inline-flex'}>
        {stage === 0
          ? <BuildingArt empty size={size} label={label} />
          : (
            <BuildingArt kind={art.kind} color={art.color} size={size} label={label} lot
              level={stage >= 5 ? 5 : stage} scaffold={stage < 5} goldGlow={stage >= 5}
              lit={goal.checkedToday || stage >= 5} smoke={goal.checkedToday && stage < 5} />
          )}
      </span>
      {joy > 0 && <span key={`xp${joy}`} className="gl-xp" aria-hidden="true">+1 день</span>}
    </span>
  )
}

export default memo(GoalHouse)
