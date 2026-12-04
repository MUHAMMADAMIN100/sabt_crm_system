// Окно «Закрепить» (04.12.2026, GAME_SPEC §5): кто, задача, сколько времени
// (часы/дни), сколько даст плана и живой прогноз — compute() с будущей задачей.
// «Закрепить» = POST /game/assign: сервер создаёт настоящую задачу CRM
// (исполнитель — выбранный, дедлайн = сейчас + время) и связь со зданием.
import { useMemo, useState } from 'react'
import { ArrowUp, CircleDot, Star, AlertTriangle } from 'lucide-react'
import { Modal } from '@/components/ui'
import Npc from '@/components/game/Npc'
import type { Job, TownBuilding, WorldView } from '@/types/game'
import type { GameAssignBody } from '@/services/game.api'
import { calcWorld, type WorldCalc } from './townCalc'
import { radioKeyDown, rovingTab } from './townUi'
import { genitive, lowerRole, num } from './townLib'

export interface AssignDraft {
  townId: string
  buildingId: string
  userId: string | null
  title: string
  amount: string
  unit: 'h' | 'd'
  units: string
}

interface Props {
  draft: AssignDraft
  world: WorldView
  /** Города с правками основателя (план, факт) — прогноз считаем по ним. */
  towns: WorldView['towns']
  calc: WorldCalc
  busy: boolean
  onChange: (d: AssignDraft) => void
  onClose: () => void
  onSave: (body: GameAssignBody) => void
}

/** Тело POST /game/assign из черновика окна; null — не заполнено. */
export function assignBody(d: AssignDraft): GameAssignBody | null {
  const amount = num(d.amount)
  const title = d.title.trim()
  if (!d.userId || !(amount > 0) || !title) return null
  return {
    townId: d.townId, buildingId: d.buildingId, userId: d.userId, title,
    amount, unit: d.unit, units: Math.max(0, num(d.units)),
  }
}

export default function AssignDialog({ draft, world, towns, calc, busy, onChange, onClose, onSave }: Props) {
  const [tried, setTried] = useState(false)
  const town = towns.find(t => t.id === draft.townId)
  const b: TownBuilding | undefined = town?.buildings.find(x => x.id === draft.buildingId)
  const ti = towns.findIndex(t => t.id === draft.townId)
  const cur = calc.towns[ti]?.buildings.find(x => x.b.id === draft.buildingId)
  const body = assignBody(draft)
  const who = calc.workers.find(w => w.id === draft.userId) ?? null
  const set = (p: Partial<AssignDraft>) => onChange({ ...draft, ...p })

  const nowText = !cur ? '' : cur.state === 'ready' ? 'Сейчас: план выполнен, можно улучшить'
    : cur.state === 'eta' ? `Сейчас: улучшится через ${cur.etaShort} — ${cur.etaDay}`
      : cur.state === 'short' ? `Сейчас: после работ ${cur.after} из ${num(b?.plan)}`
        : 'Сейчас: здесь никто не работает'

  // Живой прогноз: добавляем будущую задачу в очередь человека и считаем заново.
  const forecast = useMemo(() => {
    if (!who) return { text: 'Выберите, кто будет делать', tone: 'muted' as const, load: '' }
    if (!(num(draft.amount) > 0)) return { text: 'Впишите, сколько это займёт', tone: 'muted' as const, load: '' }
    const future: Job = {
      id: '__new', npc: who.id, b: draft.buildingId, title: draft.title, amount: num(draft.amount),
      unit: draft.unit, units: num(draft.units), late: false, deadline: null,
    }
    const t2 = towns.map(t => t.id === draft.townId ? { ...t, jobs: [...t.jobs, future] } : t)
    const R2 = calcWorld(world.team, t2)
    const nb = R2.towns[ti]?.buildings.find(x => x.b.id === draft.buildingId)
    const w2 = R2.workers.find(w => w.id === who.id)
    const load = w2 ? `У ${genitive(who.name)} очередь станет ${R2.fmt(w2.hours)} — освободится ${w2.freeDay}` : ''
    if (nb?.state === 'eta') return { text: `Здание улучшится через ${nb.etaShort} — ${nb.etaDay}`, tone: 'ok' as const, load }
    if (nb?.state === 'ready') return { text: 'Здание уже можно улучшить', tone: 'gold' as const, load }
    if (nb) return { text: `После работ будет ${nb.after} из ${num(nb.b.plan)} — не хватит ещё ${nb.missing}`, tone: 'text' as const, load }
    return { text: '', tone: 'muted' as const, load }
  }, [who, draft, towns, world.team, ti])

  const tone = {
    ok: { color: 'var(--ok)', bg: 'var(--ok-soft)', border: 'var(--line)', Icon: ArrowUp },
    gold: { color: 'var(--gold-text)', bg: 'var(--gold-soft)', border: 'var(--gold-line)', Icon: Star },
    text: { color: 'var(--text)', bg: 'var(--card-2)', border: 'var(--line)', Icon: AlertTriangle },
    muted: { color: 'var(--muted)', bg: 'var(--card-2)', border: 'var(--line)', Icon: CircleDot },
  }[forecast.tone]
  const amountN = num(draft.amount)
  const deadlineHint = amountN > 0
    ? `Задача появится в «Задачах» у человека со сроком через ${amountN} ${draft.unit === 'h' ? 'ч' : 'дн.'}`
    : 'Задача появится в «Задачах» у человека — как любая другая'

  const save = () => {
    setTried(true)
    if (body && !busy) onSave(body)
  }
  const missing = !draft.userId ? 'Выберите сотрудника' : !draft.title.trim() ? 'Впишите задачу' : !(amountN > 0) ? 'Впишите время больше нуля' : ''

  return (
    <Modal open onClose={onClose} title={`Закрепить за «${b?.name ?? ''}»`} size="lg" closeOnBackdropClick={false}>
      <div className="gm flex flex-col gap-4">
        <p className="m-0 text-[13px] text-[var(--muted)]">Кто делает, сколько это займёт и что даст зданию</p>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-xs text-[var(--muted)]">Сотрудник</legend>
          <div role="radiogroup" aria-label="Сотрудник" className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {calc.workers.map((w, i) => {
              const on = draft.userId === w.id
              return (
                <button key={w.id} type="button" role="radio" aria-checked={on} onClick={() => set({ userId: w.id })}
                  tabIndex={rovingTab(on, i, !!draft.userId)}
                  onKeyDown={e => radioKeyDown(e, i, calc.workers.length, k => set({ userId: calc.workers[k].id }))}
                  aria-label={`${w.name}, ${lowerRole(w.roleLabel)}: ${w.queueText}`}
                  className="flex flex-col items-center gap-0.5 rounded-xl border-2 px-0.5 pb-1.5 pt-2"
                  style={{ borderColor: on ? 'var(--ring)' : 'transparent', background: on ? 'var(--card-2)' : 'transparent' }}>
                  <span aria-hidden><Npc look={w.look} size={40} /></span>
                  <span className="text-[13px] font-semibold leading-4 text-[var(--text)]">{w.name}</span>
                  <span className="whitespace-nowrap text-xs leading-4" style={{ color: w.free ? 'var(--ok)' : w.late ? 'var(--late)' : 'var(--muted)' }}>
                    {w.free ? w.queueText : calc.fmt(w.hours)}
                  </span>
                </button>
              )
            })}
          </div>
        </fieldset>

        <label className="flex flex-col gap-1.5 text-xs text-[var(--muted)]" htmlFor="gm-assign-title">
          Задача
          <input id="gm-assign-title" type="text" className="gm-field h-11" value={draft.title} maxLength={200}
            onChange={e => set({ title: e.target.value })} />
        </label>

        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-1.5">
            <span id="gm-assign-time" className="text-xs text-[var(--muted)]">Сколько времени</span>
            <div className="flex items-center gap-2">
              <input type="text" inputMode="decimal" aria-labelledby="gm-assign-time" autoFocus
                className="gm-field h-11 w-[76px] text-lg font-bold" value={draft.amount}
                onChange={e => set({ amount: e.target.value })} />
              <div role="radiogroup" aria-label="Единица времени" className="flex rounded-[10px] bg-[var(--card-2)] p-[3px]">
                {([['h', 'часов'], ['d', 'дней']] as const).map(([u, label], i) => (
                  <button key={u} type="button" role="radio" aria-checked={draft.unit === u} onClick={() => set({ unit: u })}
                    tabIndex={draft.unit === u ? 0 : -1}
                    onKeyDown={e => radioKeyDown(e, i, 2, k => set({ unit: k === 0 ? 'h' : 'd' }))}
                    className="h-[38px] rounded-lg px-3 text-sm font-semibold"
                    style={{ background: draft.unit === u ? 'var(--accent)' : 'transparent', color: draft.unit === u ? '#FFFFFF' : 'var(--text)' }}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span id="gm-assign-units" className="text-xs text-[var(--muted)]">Сколько это даст плана</span>
            <div className="flex items-center gap-2">
              <input type="text" inputMode="decimal" aria-labelledby="gm-assign-units" placeholder="0"
                className="gm-field h-11 w-[76px] text-lg font-bold" value={draft.units}
                onChange={e => set({ units: e.target.value })} />
              <span className="text-sm">{b?.unit || 'единиц'}</span>
            </div>
          </div>
        </div>

        <div role="status" className="flex items-start gap-3 rounded-[14px] border p-3.5"
          style={{ background: tone.bg, borderColor: tone.border }}>
          <span aria-hidden className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-[var(--card)]" style={{ color: tone.color }}>
            <tone.Icon size={18} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <b className="text-base font-bold leading-[22px]" style={{ color: tone.color }}>{forecast.text}</b>
            {nowText && <span className="text-[13px] leading-[18px] text-[var(--muted)]">{nowText}</span>}
            {forecast.load && <span className="text-[13px] leading-[18px]">{forecast.load}</span>}
          </span>
        </div>

        <p className="m-0 text-xs leading-4 text-[var(--muted)]">{deadlineHint}</p>
        {tried && missing && <p role="alert" className="m-0 text-[13px] font-semibold text-[var(--late)]">{missing}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-11 rounded-[10px] border border-[var(--line)] px-4 text-sm font-medium">Отмена</button>
          <button type="button" onClick={save} aria-disabled={!body || busy}
            className="h-11 rounded-[10px] bg-[var(--accent)] px-5 text-sm font-semibold text-white"
            style={{ opacity: body && !busy ? 1 : 0.55 }}>
            {busy ? 'Закрепляю…' : 'Закрепить'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
