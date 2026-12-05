/**
 * «Команда» v3 (05.12.2026, п.10): лист человека — справа 420 px на компьютере, снизу на весь
 * экран на телефоне. Сверху вниз: шапка (человечек, имя, где сейчас, уровень, серия), «Сейчас»
 * (задача в работе), действия — «Похвалить», «Дать задачу», «1:1»; монеты и бонус монетами;
 * «Подробнее» — энергия с причинами, часы недели, лучшая серия.
 * v3.1: оснащения и приборов дома (свет, вода, тепло, сад) нет — их убрали во всей игре.
 * Зарплаты и сумм денег здесь нет (п.4, п.15). Отметки — только основатель (сервер проверяет).
 */
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { CalendarDays, Flame, Layers, Scale, Star, UserPlus } from 'lucide-react'
import Npc from '@/components/game/art/NpcArt'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import { gameApiV3, gameKeys } from '@/services/game.api'
import type { TeamView } from '@/types/game'
import { errorText, plural } from '../../gameUi'
import GameSheet from '../../rewards/GameSheet'
import { Coin, TIP_COINS, TIP_ENERGY, TIP_LEVEL, TIP_STREAK, coinsWord, tp } from '../../rewards/rewardUi'

type Person = TeamView['people'][number]

const byG = (g: 'm' | 'f' | null | undefined, m: string, f: string) => (g === 'f' ? f : m)
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

export interface PersonSheetProps {
  person: Person | null
  free: boolean
  starred: boolean
  onClose: () => void
  onPraise: (p: Person) => void
}

export default function PersonSheet({ person, free, starred, onClose, onPraise }: PersonSheetProps) {
  // Последний человек остаётся в листе, пока тот уезжает.
  const last = useRef<Person | null>(null)
  if (person) last.current = person
  const p = person ?? last.current
  return (
    <GameSheet open={!!person} onClose={onClose} title={p?.name ?? ''} label={p ? `${p.name}: действия` : 'Человек'}>
      {p && <Body p={p} free={free} starred={starred} onPraise={onPraise} />}
    </GameSheet>
  )
}

function Body({ p, free, starred, onPraise }: {
  p: Person; free: boolean; starred: boolean; onPraise: (p: Person) => void
}) {
  const c = p.crm
  const presence = presenceFromCrm(c?.status)
  const act = p.activity
  const e = p.energy
  const late = c?.mood === 'late'
  const w = (m: string, f: string) => byG(p.gender, m, f)
  return (
    <>
      {/* шапка */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 56, height: 64, borderRadius: 16, background: 'rgb(var(--surf-700))', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden' }}>
          <Npc look={p.look} size={56} label={p.name} />
        </span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <PresenceDot presence={presence} word />
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <span {...TIP_LEVEL} tabIndex={0} className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', background: 'var(--g-gold-soft)', color: 'var(--g-gold-text)' }}>ур. {p.level.level}</span>
            <span {...TIP_STREAK} tabIndex={0} className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 3, color: p.streak > 0 ? '#FB923C' : undefined }}>
              <Flame aria-hidden="true" size={12} fill="currentColor" />{p.streak}<span className="sr-only"> {plural(p.streak, 'день', 'дня', 'дней')} серии</span>
            </span>
            {p.coins != null && (
              <span {...TIP_COINS} tabIndex={0} className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Coin size={13} />{p.coins}<span className="sr-only"> {coinsWord(p.coins)}</span>
              </span>
            )}
            {free && <span className="gsh-auto" style={{ fontSize: 12, lineHeight: '22px', padding: '0 8px', background: 'rgba(74,222,128,.16)', color: '#4ADE80' }} {...tp('Свободен', 'Нет задач в работе — можно дать задачу.')}>{w('свободен', 'свободна')}</span>}
          </span>
        </span>
      </div>

      {/* сейчас */}
      <section className="gsh-sec" aria-labelledby="gsh-now-h">
        <h3 id="gsh-now-h" className="gsh-h">Сейчас</h3>
        {act && act.state === 'work' && (act.task || act.kind) ? (
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, lineHeight: '19px' }}>
            {act.color && <i aria-hidden="true" style={{ flex: 'none', width: 10, height: 10, borderRadius: '50%', background: act.color }} />}
            <span style={{ minWidth: 0 }}>
              {act.task ? <b style={{ fontWeight: 600 }}>{act.task.title}</b> : <b style={{ fontWeight: 600 }}>{act.text}</b>}
              {act.task && <span className="gsh-muted"> · {act.kindLabel ?? act.text}{act.townName ? ` · ${act.townName}` : ''}</span>}
            </span>
          </span>
        ) : (
          <span className="gsh-muted" style={{ fontSize: 14 }}>{act && act.state !== 'work' ? act.text : 'Ничего в работе'}</span>
        )}
      </section>

      {/* действия */}
      <section className="gsh-sec" aria-label="Действия">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
          {starred ? (
            <span className="gsh-btn" style={{ borderColor: 'var(--g-gold-line)', color: 'var(--g-gold-text)', fontSize: 13 }}>Звезда ✓</span>
          ) : (
            <button type="button" className="gsh-btn" data-main={free ? undefined : ''} onClick={() => onPraise(p)} aria-label={`Похвалить: ${p.name}`}>
              <Star aria-hidden="true" size={16} />Похвалить
            </button>
          )}
          <Link to={`/employees/week?issue=1&assignee=${encodeURIComponent(p.id)}`} className="gsh-btn" data-main={free ? '' : undefined}
            aria-label={`Дать задачу: ${p.name} — откроется «Выдать задачу»`}>
            <UserPlus aria-hidden="true" size={16} />Задачу
          </Link>
          <Link to="/ceo?tab=week" className="gsh-btn" aria-label={`Встреча 1:1 с сотрудником ${p.name} — запланировать в кабинете CEO`}
            {...tp('1:1', 'Запланировать встречу в кабинете CEO.')}>
            <CalendarDays aria-hidden="true" size={16} />1:1
          </Link>
        </div>
        <CoinsGrant p={p} />
      </section>

      {/* подробнее */}
      <details className="gsh-sec" style={{ border: '1px solid rgb(var(--surf-700))', borderRadius: 12, padding: '0 10px' }}>
        <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>Подробнее</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 10, fontSize: 13, lineHeight: '18px' }}>
          {e && (
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span {...TIP_ENERGY} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <EnergyBattery value={e.value} level={e.level} size={12} />
                <b style={{ color: ENERGY_COLOR[e.level]?.text }}>Энергия — {ENERGY_COLOR[e.level]?.word ?? 'средне'}</b>
              </span>
              {e.reasons.length > 0 && <span className="gsh-muted">{cap(e.reasons.join(', '))}</span>}
              {e.advice && <span style={{ color: 'var(--g-gold-text)', fontWeight: 600 }}>Совет: {e.advice}</span>}
            </span>
          )}
          {p.util.weekHours != null && <span>Неделя: <b>{p.util.weekHours} ч</b></span>}
          <span>Лучшая серия: <b>{p.bestStreak} {plural(p.bestStreak, 'день', 'дня', 'дней')}</b></span>
          <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Link to="/tasks" className="gsh-btn gsh-btn-sm" aria-label={`Задачи — разгрузить или перераспределить: ${p.name}`}>
              <Layers aria-hidden="true" size={15} />Задачи
            </Link>
            {late && (
              <Link to="/employees/activity" className="gsh-btn gsh-btn-sm" aria-label={`Решить по опозданию: ${p.name} — откроется журнал активности`}>
                <Scale aria-hidden="true" size={15} />{w('Опоздал', 'Опоздала')}{c?.lateMin != null ? ` на ${c.lateMin} мин` : ''}
              </Link>
            )}
          </span>
        </div>
      </details>
    </>
  )
}

// ─── бонус монетами ─────────────────────────────────────────────────────────

function CoinsGrant({ p }: { p: Person }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [n, setN] = useState('10')
  const [why, setWhy] = useState('')
  const coins = Math.round(Number(n) || 0)
  const ok = coins >= 1 && coins <= 100 && why.trim().length > 0
  const grant = useMutation({
    mutationFn: () => gameApiV3.grantCoins({ userId: p.id, coins, reason: why.trim() }),
    onSuccess: v => {
      toast.success(`${p.name}: +${coins} ${coinsWord(coins)}`)
      qc.setQueryData<TeamView>(gameKeys.team, t => (t ? { ...t, people: t.people.map(x => (x.id === p.id ? { ...x, coins: v.balance } : x)) } : t))
      qc.invalidateQueries({ queryKey: gameKeys.team })
      setOpen(false); setWhy('')
    },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось наградить')),
  })
  if (!open) {
    return (
      <button type="button" className="gsh-btn gsh-btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}
        {...tp('Бонус монетами', 'От 1 до 100 монет с причиной. Человек увидит причину. Это не деньги.')}>
        <Coin size={15} />Бонус монетами
      </button>
    )
  }
  return (
    <form aria-label={`Бонус монетами: ${p.name}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }} onSubmit={e => { e.preventDefault(); if (ok) grant.mutate() }}>
      <span style={{ display: 'flex', gap: 6 }}>
        <input className="gsh-input" inputMode="numeric" value={n} onChange={e => setN(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Сколько монет, от 1 до 100" style={{ width: 72, textAlign: 'center' }} />
        <input className="gsh-input" value={why} onChange={e => setWhy(e.target.value)} maxLength={200} autoFocus placeholder="За что" aria-label="За что" />
      </span>
      <span style={{ display: 'flex', gap: 6 }}>
        <button type="submit" className="gsh-btn gsh-btn-sm" data-main="" disabled={!ok || grant.isPending} aria-busy={grant.isPending} style={{ flex: 1 }}>Наградить</button>
        <button type="button" className="gsh-btn gsh-btn-sm" onClick={() => setOpen(false)}>Отмена</button>
      </span>
    </form>
  )
}
