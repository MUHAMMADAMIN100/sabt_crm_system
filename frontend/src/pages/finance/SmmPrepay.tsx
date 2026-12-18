// Оплата SMM вперёд на несколько месяцев со скидкой (решение владельца
// 17.12.2026, макет утверждён). Переключатель «За <месяц> / За несколько
// месяцев» в окне «Отметить оплату» и форма оплаты вперёд: месяцы, скидка,
// сумма, счёт, дата. Деньги — одной операцией, доход месяца оплаты.

import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { financeApi } from '@/services/api.service'
import { apiErr, money, parseAmount, todayISO } from './finlib'
import {
  PREPAY_DISCOUNTS, PREPAY_MONTH_CHOICES, amountWithDiscount, pctLabel, prepayCalc, prepayEndYm,
  prepayPeriod, prepayShort,
} from './smmPrepay'
import { isFirstPeriodCycle } from './smmFirstPeriod'

/** Можно ли платить вперёд с этой строки SMM: тариф есть, за цикл ещё ничего
 *  не получено (остаток частичной оплаты закрывают обычной оплатой).
 *  18.12.2026: не с первого неполного месяца — оплата вперёд считает каждый
 *  месяц по полному тарифу; первый месяц оплачивают отдельно, вперёд — со
 *  следующего. */
export function canPrepay(row: any): boolean {
  const got = Array.isArray(row?.receivedParts)
    ? row.receivedParts
    : [row?.part1, row?.part2].filter((p: any) => p && p.status === 'received')
  if (row?.project && isFirstPeriodCycle(row.project, row.cycleYm)) return false
  return Number(row?.project?.tariff) > 0 && got.length === 0
}

/** «За декабрь | За несколько месяцев». */
export function PrepayToggle({ monthName, on, onChange }: { monthName: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="fin-segments fin-prepay-toggle" role="group" aria-label="За какой срок оплата">
      <button type="button" className={!on ? 'active' : ''} aria-pressed={!on} onClick={() => onChange(false)}>За {monthName}</button>
      <button type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={() => onChange(true)}>За несколько месяцев</button>
    </div>
  )
}

/** Тело и низ окна в режиме «За несколько месяцев» (шапку рисует окно). */
export function PrepayForm({ project, startYm, accounts, onClose, onSaved }: {
  project: { id: string; name: string; tariff: number | string }
  startYm: string
  accounts: any[]
  onClose: () => void
  onSaved: () => void
}) {
  const tariff = Number(project.tariff) || 0
  const [months, setMonths] = useState<number>(3)
  const [amount, setAmount] = useState(String(tariff * 3))
  const [accountId, setAccountId] = useState<string>(() => accounts[0]?.id ?? '')
  const [date, setDate] = useState(todayISO())
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!accountId && accounts.length) setAccountId(accounts[0].id) }, [accounts, accountId])

  const amt = parseAmount(amount)
  const calc = prepayCalc(tariff, months, Number.isFinite(amt) ? amt : 0)
  const today = todayISO()
  const futureDate = !!date && date > today
  // Какая кнопка скидки горит: сумма ровно равна «полная цена − N%».
  const activePct = PREPAY_DISCOUNTS.find((p) => Number.isFinite(amt) && Math.abs(amountWithDiscount(calc.full, p) - amt) < 0.005)

  function pickMonths(n: number) {
    // Сохраняем выбранную скидку: 10% от 3 месяцев → 10% от 6.
    const pct = activePct ?? 0
    setMonths(n)
    setAmount(String(amountWithDiscount(tariff * n, pct)))
  }

  const problem = !(amt > 0) ? 'Не понял сумму'
    : calc.over ? `Больше полной цены ${money(calc.full)}`
    : !accountId ? (accounts.length ? 'Выберите счёт' : 'Счета ещё не загрузились')
    : !date ? 'Укажите дату'
    : futureDate ? 'Дата оплаты не может быть позже сегодняшней'
    : null

  async function save() {
    if (problem || busy) return
    setBusy(true)
    try {
      const res = await financeApi.prepaySmm({ projectId: project.id, startYm, months, amount: amt, accountId, date })
      const period = prepayShort(res?.fromYm ?? startYm, res?.toYm ?? prepayEndYm(startYm, months))
      toast.success(`Оплачено вперёд: ${period} · ${money(amt)} — ${project.name}`)
      onSaved()
      onClose()
    } catch (e) { toast.error(apiErr(e)); setBusy(false) }
  }

  return (
    <>
      <div className="modal-body fin-prepay">
        <div className="field">
          <label id="fin-prepay-months">Сколько месяцев</label>
          <div className="fin-segments" role="group" aria-labelledby="fin-prepay-months">
            {PREPAY_MONTH_CHOICES.map((n) => (
              <button key={n} type="button" className={months === n ? 'active' : ''} aria-pressed={months === n} onClick={() => pickMonths(n)}>{n}</button>
            ))}
          </div>
          <span className="mini muted">{prepayPeriod(startYm, months)}</span>
        </div>
        <div className="field">
          <label id="fin-prepay-disc">Скидка</label>
          <div className="fin-segments" role="group" aria-labelledby="fin-prepay-disc">
            {PREPAY_DISCOUNTS.map((p) => (
              <button key={p} type="button" className={activePct === p ? 'active' : ''} aria-pressed={activePct === p}
                onClick={() => setAmount(String(amountWithDiscount(calc.full, p)))}>
                {p === 0 ? 'без скидки' : `${p}%`}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label htmlFor="fin-prepay-amount">Получено, сомони</label>
          <input id="fin-prepay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!(amt > 0) || calc.over} />
        </div>
        <div className="fin-prepay-sum num" aria-live="polite">
          <div><span className="muted">Полная цена · {months} × {money(tariff)}</span><span>{money(calc.full)}</span></div>
          {calc.discount > 0.005 && !calc.over && (
            <div><span className="muted">Скидка</span><span className="pos">− {money(calc.discount)} ({pctLabel(calc.pct)})</span></div>
          )}
          <div><span className="muted">Выходит в месяц</span><span>{money(calc.perMonth)}</span></div>
        </div>
        <div className="form-grid">
          <div className="field"><label htmlFor="fin-prepay-acc">На счёт</label>
            <select id="fin-prepay-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </div>
          <div className="field"><label htmlFor="fin-prepay-date">Дата оплаты</label><input id="fin-prepay-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
      </div>
      <div className="modal-foot">
        {problem && <span className="mini neg modal-foot-hint" role="status">{problem}</span>}
        <button className="btn ghost" onClick={onClose}>Отмена</button>
        <button className="btn primary" disabled={busy || !!problem} onClick={save}>Подтвердить</button>
      </div>
    </>
  )
}
