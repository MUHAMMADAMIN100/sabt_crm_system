// Окно над зданием бизнес-стройки в «Моём городе» (05.12.2026, решения владельца):
// «Сделано N из M» с полосой; «Сообщить о результате» — маленькая форма (число, у дома-продукта
// числа нет — «Улучшение готово»; короткая заметка; «Отправить»); мои заявки по зданию со статусом.
// Мэру — своя цифра: −1 / +1 / вписать (POST /game/fact). Сотрудник сам цифры не меняет.
import { useEffect, useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Minus, Plus, Send } from 'lucide-react'
import { gameApi, gameKeys } from '@/services/game.api'
import type { FactRequest, MyProjectTown } from '@/types/game'
import { Bar, FOCUS, errorText } from './gameUi'
import { requestAmount } from './RequestsInbox'
import { isMoneyBuild } from './design/me/meLogic'

type Build = MyProjectTown['buildings'][number]

const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(',', '.').replace(/\s/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

const STATUS: Record<FactRequest['status'], { text: string; color: string }> = {
  pending: { text: 'ждёт', color: 'var(--g-gold-text)' },
  approved: { text: 'принято', color: 'var(--g-ok)' },
  rejected: { text: 'отклонено', color: 'var(--g-late)' },
}

function useRefreshGame() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: gameKeys.me })
    qc.invalidateQueries({ queryKey: gameKeys.world })
  }
}

export default function ProjectBuildPop({ town, b, mine }: { town: MyProjectTown; b: Build; mine: FactRequest[] }) {
  const fact = num(b.fact), plan = num(b.plan)
  const pct = plan > 0 ? Math.min(100, Math.round(fact / plan * 100)) : fact > 0 ? 100 : 0
  const [open, setOpen] = useState(false)
  const own = mine.filter(r => r.townId === town.townId && r.buildingId === b.id)
  // Денежное здание (старое «выручка», единица «с.»): в игре без сумм — только процент, цифры не вписываются (п.15).
  const money = isMoneyBuild(b)
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex min-w-0 flex-col">
        <b className="truncate text-[15px] font-semibold">{b.name}</b>
        <span className="truncate text-xs text-surface-300">{town.name}</span>
      </span>
      {town.isMayor && !money ? (
        <MayorFact town={town} b={b} pct={pct} />
      ) : money ? (
        <>
          <span className="flex items-baseline gap-1 text-[13px] text-surface-300">
            Готово<span className="ml-auto font-semibold text-surface-50">{pct}%</span>
          </span>
          <Bar pct={pct} color={town.color} height={6} label={`${b.name}: ${pct}%`} />
        </>
      ) : (
        <>
          <span className="flex items-baseline gap-1 text-[13px] text-surface-300">
            Сделано <b className="text-surface-50">{fact}</b> из {plan}{b.unit ? ` ${b.unit}` : ''}
            <span className="ml-auto font-semibold text-surface-50">{pct}%</span>
          </span>
          <Bar pct={pct} color={town.color} height={6} label={`${b.name}: ${fact} из ${plan}`} />
        </>
      )}
      {!town.isMayor && !money && (open
        ? <ReportForm town={town} b={b} onDone={() => setOpen(false)} />
        : (
          <button type="button" onClick={() => setOpen(true)} title={town.mayorName ? `Заявку подтвердит ${town.mayorName}` : 'Заявку подтвердит основатель'}
            className={`btn-primary min-h-[44px] lg:min-h-[36px] self-start px-3 text-[13px] ${FOCUS}`}>
            <Send aria-hidden="true" className="h-4 w-4" />Сообщить о результате
          </button>
        ))}
      {own.length > 0 && (
        <ul aria-label="Мои заявки" className="m-0 flex list-none flex-col gap-1 border-t border-surface-700 p-0 pt-1.5">
          {own.slice(0, 5).map(r => {
            const st = STATUS[r.status] ?? STATUS.pending
            const tip = [r.note, r.reason ? `Причина: ${r.reason}` : '', r.decidedByName ? `Решил: ${r.decidedByName}` : ''].filter(Boolean).join(' · ')
            return (
              <li key={r.id} title={tip || undefined} className="flex items-baseline gap-2 text-xs">
                <b className="text-surface-50">{requestAmount(r)}</b>
                {r.note && <span className="min-w-0 flex-1 truncate text-surface-300">{r.note}</span>}
                <span className="ml-auto flex-none font-semibold" style={{ color: st.color }}>{st.text}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** «Сообщить о результате»: число (у дома-продукта — «Улучшение готово»), заметка, «Отправить». */
function ReportForm({ town, b, onDone }: { town: MyProjectTown; b: Build; onDone: () => void }) {
  const refresh = useRefreshGame()
  const level = b.mode === 'level'
  const [val, setVal] = useState('1')
  const [note, setNote] = useState('')
  const id = useId()
  const send = useMutation({
    mutationFn: () => gameApi.createRequest({ townId: town.townId, buildingId: b.id, delta: level ? 1 : num(val), note: note.trim() }),
    onSuccess: () => { toast.success('Заявка отправлена'); refresh(); onDone() },
    onError: (e: unknown) => toast.error(errorText(e, 'Не удалось отправить заявку')),
  })
  const delta = level ? 1 : num(val)
  return (
    <form aria-label="Сообщить о результате" className="flex flex-col gap-1.5" onSubmit={e => { e.preventDefault(); if (delta > 0) send.mutate() }}>
      {level ? (
        <b className="text-[13px] font-semibold text-[color:var(--g-ok)]">Улучшение готово</b>
      ) : (
        <span className="flex items-center gap-1.5">
          <label htmlFor={id} className="text-[13px] text-surface-300">Сделали</label>
          <input id={id} inputMode="decimal" autoComplete="off" value={val} onChange={e => setVal(e.target.value)} autoFocus
            aria-label={`Сколько сделали${b.unit ? ', ' + b.unit : ''}`}
            className={`input h-11 lg:h-9 w-[84px] text-center text-[15px] font-bold tabular-nums ${FOCUS}`} />
          {b.unit && <span className="text-[13px] text-surface-300">{b.unit}</span>}
        </span>
      )}
      <input value={note} onChange={e => setNote(e.target.value)} maxLength={200} autoFocus={level}
        placeholder="Заметка" aria-label="Заметка: что сделали"
        className={`input h-11 lg:h-9 text-[13px] ${FOCUS}`} />
      <span className="flex gap-1.5">
        <button type="submit" disabled={send.isPending || delta <= 0} aria-busy={send.isPending}
          className={`btn-primary min-h-[44px] lg:min-h-[36px] flex-1 px-3 text-[13px] ${FOCUS}`}>Отправить</button>
        <button type="button" onClick={onDone} className={`btn-secondary min-h-[44px] lg:min-h-[36px] px-3 text-[13px] ${FOCUS}`}>Отмена</button>
      </span>
    </form>
  )
}

/** Цифра мэра: −1 / +1 / вписать число (сохраняется сразу; Enter или уход из поля). */
function MayorFact({ town, b, pct }: { town: MyProjectTown; b: Build; pct: number }) {
  const refresh = useRefreshGame()
  const fact = num(b.fact), plan = num(b.plan)
  const [val, setVal] = useState(String(fact))
  const [dirty, setDirty] = useState(false)
  const id = useId()
  useEffect(() => { if (!dirty) setVal(String(fact)) }, [fact, dirty])
  const save = useMutation({
    mutationFn: (n: number) => gameApi.setFact({ townId: town.townId, buildingId: b.id, fact: n }),
    onSuccess: () => { setDirty(false); refresh() },
    onError: (e: unknown) => { setDirty(false); setVal(String(fact)); toast.error(errorText(e, 'Не удалось сохранить цифру')) },
  })
  const commit = (n: number) => {
    const v = Math.max(0, n)
    setVal(String(v))
    if (v !== fact) { setDirty(true); save.mutate(v) } else setDirty(false)
  }
  const btn = `flex h-11 w-11 lg:h-9 lg:w-9 flex-none items-center justify-center rounded-lg border border-surface-600 bg-surface-700 text-surface-50 disabled:opacity-50 ${FOCUS}`
  return (
    <div role="group" aria-label={`Сделано в «${b.name}»`} title="Вы мэр: цифра сохраняется сразу" className="flex flex-col gap-1.5">
      <span className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={id} className="text-[13px] text-surface-300">Сделано</label>
        <button type="button" onClick={() => commit(num(val) - 1)} disabled={save.isPending || num(val) <= 0} aria-label="Минус один" title="−1" className={btn}>
          <Minus aria-hidden="true" className="h-4 w-4" />
        </button>
        <input id={id} inputMode="decimal" autoComplete="off" value={val} disabled={save.isPending}
          aria-label={`Сделано: вписать число, план ${plan}${b.unit ? ' ' + b.unit : ''}`}
          onChange={e => { setVal(e.target.value); setDirty(true) }}
          onBlur={() => { if (dirty && !save.isPending) commit(num(val)) }}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); commit(num(val)) }
            if (e.key === 'Escape') { setDirty(false); setVal(String(fact)) }
          }}
          className={`input h-11 lg:h-9 w-[72px] text-center text-[15px] font-bold tabular-nums ${FOCUS}`} />
        <button type="button" onClick={() => commit(num(val) + 1)} disabled={save.isPending} aria-label="Плюс один" title="+1" className={btn}>
          <Plus aria-hidden="true" className="h-4 w-4" />
        </button>
        <span className="text-[13px] text-surface-300">из {plan}</span>
        <span className="ml-auto text-xs font-semibold text-surface-50">{pct}%</span>
      </span>
      <Bar pct={pct} color={town.color} height={6} label={`${b.name}: ${fact} из ${plan}`} />
    </div>
  )
}
