/**
 * «Игра» (04.12.2026, владелец: «видно, кто на работе, на перерыве или дома»): статус по «Сменам» —
 * цветная точка и короткое слово. На карте — только точка (слово в title / aria-label),
 * в списках — точка и слово. «На работе» мягко пульсирует (только opacity), при
 * prefers-reduced-motion — без движения.
 */
import type { CityHouse, CrmStatus } from '@/types/game'
import { tip as tipAttrs } from '@/lib/game/tips'
import '@/lib/game/motion.css'

export type Presence = CityHouse['presence']

export const PRESENCE_META: Record<Presence, { word: string; color: string; icon?: string }> = {
  working: { word: 'на работе', color: '#4ADE80' },
  break: { word: 'перерыв', color: '#FBBF24', icon: '☕' },
  away: { word: 'дома', color: '#94A3B8' },
  off: { word: 'выходной', color: '#64748B' },
  vacation: { word: 'в отпуске', color: '#60A5FA' },
}

/** Статус смены из CRM (TeamView, свой город) → статус игры. */
export function presenceFromCrm(status: CrmStatus['status'] | null | undefined): Presence {
  switch (status) {
    case 'working': return 'working'
    case 'paused': return 'break'
    case 'off': return 'off'
    case 'vacation': case 'sick': return 'vacation'
    default: return 'away'
  }
}

/** Сводка «На работе 8 · перерыв 1 · дома 3» (пустые части не пишем). */
export function presenceSummary(list: { presence: Presence }[]): string {
  const n = (p: Presence) => list.filter(x => x.presence === p).length
  const parts = [
    `На работе ${n('working')}`,
    n('break') ? `перерыв ${n('break')}` : '',
    n('away') ? `дома ${n('away')}` : '',
    n('vacation') ? `в отпуске ${n('vacation')}` : '',
    n('off') ? `выходной ${n('off')}` : '',
  ]
  return parts.filter(Boolean).join(' · ')
}

/** Чужим (не себе и не основателю) отпуск и больничный не различаем — «отдыхает» (как activityPublic). */
const RESTING = { word: 'отдыхает', tip: ['Отдыхает', 'Сегодня не работает.'] as [string, string] }

export default function PresenceDot({ presence, word = false, text, size = 8, className, vague = false }: {
  presence: Presence
  /** Показать слово рядом с точкой (списки). */
  word?: boolean
  /** Чужой человек: отпуск / больничный — «отдыхает», без причины. */
  vague?: boolean
  /** Подробнее для подсказки: «пришёл в 09:05 — вовремя». */
  text?: string | null
  size?: number
  className?: string
}) {
  const base = PRESENCE_META[presence] ?? PRESENCE_META.away
  const rest = vague && presence === 'vacation'
  const m = rest ? { ...base, word: RESTING.word } : base
  const tip = text && !rest ? `${m.word}: ${text}` : m.word
  // v3: подсказка слоем GameTip (наведение, фокус, долгий тап) — «что это» по «Сменам»
  const ta = rest ? tipAttrs(RESTING.tip)
    : text ? tipAttrs([m.word.charAt(0).toUpperCase() + m.word.slice(1), text]) : tipAttrs(`st.${presence}`)
  return (
    <span className={['inline-flex flex-none items-center gap-1.5 whitespace-nowrap', className].filter(Boolean).join(' ')}
      {...ta} role="img" aria-label={`Статус: ${tip}`}>
      <span aria-hidden="true" className="relative inline-flex flex-none" style={{ width: size, height: size }}>
        {presence === 'working' && (
          <span className="g-presence-pulse absolute inset-0 rounded-full" style={{ background: m.color }} />
        )}
        <span className="relative inline-block h-full w-full rounded-full"
          style={{ background: m.color, boxShadow: '0 0 0 2px rgba(0,0,0,.35)' }} />
      </span>
      {word && (
        <span aria-hidden="true" className="text-xs font-semibold leading-4" style={{ color: presence === 'working' ? 'var(--g-ok, #4ADE80)' : presence === 'break' ? 'var(--g-gold-text, #FCD34D)' : 'rgb(var(--surf-400))' }}>
          {m.icon ? `${m.icon} ` : ''}{m.word}
        </span>
      )}
    </span>
  )
}
