// «Быстрые цифры» здания (04.12.2026, владелец: «меньше кликов»): у здания с ручной цифрой
// (source.type === 'manual') — «Сделано N из M», кнопки «−1» / «+1» и поле «вписать число».
// Сохраняется сразу (через 0,6 с после последнего нажатия или по Enter / уходу из поля) —
// страница шлёт тот же PUT /game/world, без режима правки. У зданий из CRM цифра только
// для чтения — «считается из CRM». Для Namo, Sabt и Samad это главный способ двигать прогресс.
// Один компонент — в карточке здания на карте и в «Схеме».
import { useEffect, useId, useRef, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { TownBuilding } from '@/types/game'
import { num, sourceLabel } from './townLib'

const DELAY = 600

export default function QuickFact({ b, pct, saving = false, onSave, compact = false }: {
  b: Pick<TownBuilding, 'id' | 'name' | 'fact' | 'plan' | 'unit' | 'source'>
  /** Процент плана (считает compute). */
  pct: number
  saving?: boolean
  /** Новая цифра «сделано» (только у ручных зданий). */
  onSave: (fact: number) => void
  /** Узкая карточка (схема): без подписи источника. */
  compact?: boolean
}) {
  const manual = b.source.type === 'manual'
  const fact = num(b.fact)
  const [val, setVal] = useState(String(fact))
  const [dirty, setDirty] = useState(false)
  const timer = useRef(0)
  const pending = useRef<number | null>(null)
  const saveRef = useRef(onSave)
  saveRef.current = onSave
  const id = useId()

  // Цифра поменялась снаружи (сервер, другая правка) — подхватить, пока человек не печатает.
  useEffect(() => { if (!dirty) setVal(String(fact)) }, [fact, dirty])
  // Ушли со здания до сохранения — дописать сразу.
  useEffect(() => () => {
    window.clearTimeout(timer.current)
    if (pending.current != null) saveRef.current(pending.current)
  }, [])

  const commit = (n: number) => {
    window.clearTimeout(timer.current)
    pending.current = null
    setDirty(false)
    const v = Math.max(0, Math.round(n * 100) / 100)
    setVal(String(v))
    if (v !== fact) saveRef.current(v)
  }
  const bump = (d: number) => {
    const n = Math.max(0, num(val) + d)
    setVal(String(n))
    setDirty(true)
    pending.current = n
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => commit(n), DELAY)
  }

  const plan = num(b.plan)
  if (!manual) {
    return (
      <div className="flex flex-col gap-0.5">
        <div className="flex items-baseline gap-1.5">
          <span className="text-[13px] text-[var(--muted)]">Сделано <b className="text-lg font-bold tabular-nums text-[var(--text)]">{fact}</b> из {plan} {b.unit}</span>
          <span className="ml-auto text-xs font-semibold text-[var(--muted)]">{pct}%</span>
        </div>
        <span className="text-xs leading-4 text-[var(--muted)]">{compact ? 'считается из CRM' : `Цифра: ${sourceLabel(b.source)} — считается из CRM`}</span>
      </div>
    )
  }
  const btn = 'flex h-11 w-11 flex-none items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--card-2)] text-[var(--text)] hover:border-[var(--ring)] disabled:opacity-50 lg:h-9 lg:w-9'
  return (
    <div role="group" aria-label={`Сделано в «${b.name}»`} className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={id} className="text-[13px] text-[var(--muted)]">Сделано</label>
        <button type="button" onClick={() => bump(-1)} disabled={num(val) <= 0} aria-label="Минус один" title="−1" className={btn}>
          <Minus size={16} aria-hidden />
        </button>
        <input id={id} inputMode="decimal" autoComplete="off" value={val}
          aria-label={`Сделано: вписать число, план ${plan} ${b.unit}`}
          onChange={e => { setVal(e.target.value); setDirty(true); pending.current = num(e.target.value) }}
          onBlur={() => { if (dirty) commit(num(val)) }}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); commit(num(val)) }
            if (e.key === 'Escape') { window.clearTimeout(timer.current); pending.current = null; setDirty(false); setVal(String(fact)) }
          }}
          className="gm-field h-11 w-[84px] text-center text-base font-bold tabular-nums lg:h-9" />
        <button type="button" onClick={() => bump(1)} aria-label="Плюс один" title="+1" className={btn}>
          <Plus size={16} aria-hidden />
        </button>
        <span className="text-[13px] text-[var(--muted)]">из {plan} {b.unit}</span>
        <span className="ml-auto text-xs font-semibold text-[var(--muted)]">{pct}%</span>
      </div>
      <span role="status" className="text-xs leading-4 text-[var(--muted)]">
        {saving ? 'Сохраняю…' : dirty ? 'Сохранится через секунду' : compact ? 'вписывает основатель' : 'Цифру вписывает основатель — сохраняется сразу'}
      </span>
    </div>
  )
}
