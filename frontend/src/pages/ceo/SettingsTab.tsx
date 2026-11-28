// «Настройки» (CEO_SPEC §4.7): нормы индексов (цель и баллы показателей,
// сумма баллов каждого индекса — 100), пороги цвета и напоминания. Новые
// нормы действуют с текущей недели: отправленные недели хранят свой снимок.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Loader2, RotateCcw } from 'lucide-react'
import { SkeletonCard } from '@/components/ui'
import { ErrorCard } from '@/pages/sales/salesUi'
import { errorText } from '@/components/sales/leadUtils'
import { WEEKDAY_OPTIONS, numInput, parseNum } from '@/lib/ceo'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import type { CeoIndicatorMeta, CeoNorms, CeoReminderKey, CeoReminders, CeoSettingsView } from '@/types/ceo'
import { MUTED, Section } from './ceoUi'

type Group = 'leader' | 'growth'
type Draft = Record<Group, Record<string, { target: string; weight: string }>>

const REMINDER_LABEL: Record<CeoReminderKey, string> = {
  plan: 'План недели — если плана нет',
  checkin: 'Чек-ин недели — если не отправлен',
  repeat: 'Повтор про чек-ин — если всё ещё не отправлен',
}

function toDraft(n: CeoNorms): Draft {
  const conv = (items: Record<string, { target: number; weight: number }>) =>
    Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { target: numInput(v.target), weight: String(v.weight) }]))
  return { leader: conv(n.leader), growth: conv(n.growth) }
}

export default function SettingsTab() {
  const q = useQuery({ queryKey: ceoKeys.settings, queryFn: () => ceoApi.settings(), staleTime: 60_000 })
  if (!q.data) {
    return q.isPending
      ? <SkeletonCard />
      : <ErrorCard text={errorText(q.error, 'Не удалось загрузить настройки.')} onRetry={() => q.refetch()} />
  }
  // Ключ — сохранённое состояние: после сохранения форма собирается заново.
  return <SettingsForm key={JSON.stringify([q.data.norms, q.data.reminders])} data={q.data} />
}

function SettingsForm({ data }: { data: CeoSettingsView }) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Draft>(() => toDraft(data.norms))
  const [good, setGood] = useState(String(data.norms.thresholds.good))
  const [warn, setWarn] = useState(String(data.norms.thresholds.warn))
  const [rem, setRem] = useState<CeoReminders>(data.reminders)
  const [saving, setSaving] = useState<'save' | 'reset' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const sum = (g: Group) => Object.values(draft[g]).reduce((s, v) => s + (Number(parseNum(v.weight)) || 0), 0)
  const sums = { leader: sum('leader'), growth: sum('growth') }
  const sumsOk = sums.leader === 100 && sums.growth === 100

  const setItem = (g: Group, key: string, patch: Partial<{ target: string; weight: string }>) =>
    setDraft(d => ({ ...d, [g]: { ...d[g], [key]: { ...d[g][key], ...patch } } }))
  const setSlot = (k: CeoReminderKey, patch: Partial<CeoReminders[CeoReminderKey]>) =>
    setRem(r => ({ ...r, [k]: { ...r[k], ...patch } }))

  const after = (res: CeoSettingsView, text: string) => {
    qc.setQueryData(ceoKeys.settings, res)
    // Нормы меняют индексы текущей недели — перечитываем всё кабинета.
    qc.invalidateQueries({ queryKey: ceoKeys.all })
    toast.success(text)
  }

  const buildNorms = (): CeoNorms | string => {
    const out: any = { leader: {}, growth: {} }
    for (const g of ['leader', 'growth'] as Group[]) {
      for (const [k, v] of Object.entries(draft[g])) {
        const target = parseNum(v.target)
        const weight = parseNum(v.weight)
        if (target == null || Number.isNaN(target) || target <= 0) return 'Цель каждого показателя — число больше нуля'
        if (weight == null || Number.isNaN(weight) || !Number.isInteger(weight) || weight < 0) return 'Баллы — целые числа от 0 до 100'
        out[g][k] = { target, weight }
      }
    }
    const gN = parseNum(good)
    const wN = parseNum(warn)
    if (gN == null || wN == null || !Number.isInteger(gN) || !Number.isInteger(wN) || wN < 1 || gN > 100 || wN >= gN) {
      return 'Пороги цвета: целые числа от 1 до 100, «внимание» меньше «в норме»'
    }
    out.thresholds = { good: gN, warn: wN }
    return out as CeoNorms
  }

  const save = async () => {
    setError(null)
    const norms = buildNorms()
    if (typeof norms === 'string') { setError(norms); return }
    if (!sumsOk) { setError('Сумма баллов каждого индекса должна быть 100'); return }
    setSaving('save')
    try {
      after(await ceoApi.saveSettings({ norms, reminders: rem }), 'Настройки сохранены')
    } catch (e: unknown) {
      setError(errorText(e, 'Не удалось сохранить настройки'))
    } finally {
      setSaving(null)
    }
  }
  const reset = async () => {
    setError(null)
    setSaving('reset')
    try {
      after(await ceoApi.saveSettings({ resetNorms: true }), 'Нормы вернулись к значениям по умолчанию')
    } catch (e: unknown) {
      setError(errorText(e, 'Не удалось вернуть нормы'))
    } finally {
      setSaving(null)
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void save() }} className="flex flex-col gap-4">
      <p className={clsx('text-sm', MUTED)}>Новые нормы действуют с текущей недели, отправленные недели не пересчитываются.</p>

      {(['leader', 'growth'] as Group[]).map(g => (
        <NormsTable key={g} title={g === 'leader' ? 'Индекс руководителя' : 'Индекс развития'} group={g}
          meta={data.indicators[g]} draft={draft[g]} sum={sums[g]} onChange={(k, p) => setItem(g, k, p)} />
      ))}

      <Section title="Пороги цвета">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Threshold id="ceo-th-good" label="«В норме» (зелёный) — от" value={good} onChange={setGood} />
          <Threshold id="ceo-th-warn" label="«Внимание» (жёлтый) — от" value={warn} onChange={setWarn} />
        </div>
        <p className={clsx('text-xs', MUTED)}>Ниже порога «внимание» — «отстаю» (красный). Порог «в норме» — пунктир цели на графике.</p>
      </Section>

      <Section title="Напоминания">
        <ul className="flex flex-col">
          {(['plan', 'checkin', 'repeat'] as CeoReminderKey[]).map(k => (
            <li key={k} className="flex flex-col gap-2 border-t border-surface-200 py-3 first:border-t-0 first:pt-0 dark:border-surface-700">
              <label className="flex min-h-[44px] items-center gap-3">
                <input type="checkbox" className="h-5 w-5" checked={rem[k].enabled} onChange={e => setSlot(k, { enabled: e.target.checked })} />
                <span className="text-sm font-semibold text-surface-900 dark:text-surface-50">{REMINDER_LABEL[k]}</span>
              </label>
              <div className="flex flex-wrap gap-2 pl-8">
                <label className="sr-only" htmlFor={`ceo-rem-${k}-day`}>День</label>
                <select id={`ceo-rem-${k}-day`} className="input min-h-[44px] w-auto text-base sm:text-sm" value={rem[k].day}
                  disabled={!rem[k].enabled} onChange={e => setSlot(k, { day: Number(e.target.value) })}>
                  {WEEKDAY_OPTIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
                <label className="sr-only" htmlFor={`ceo-rem-${k}-time`}>Время</label>
                <input id={`ceo-rem-${k}-time`} type="time" className="input min-h-[44px] w-auto text-base sm:text-sm" value={rem[k].time}
                  disabled={!rem[k].enabled} onChange={e => setSlot(k, { time: e.target.value })} />
              </div>
            </li>
          ))}
        </ul>
        <label className="flex min-h-[44px] items-center gap-3 border-t border-surface-200 pt-3 dark:border-surface-700">
          <input type="checkbox" className="h-5 w-5" checked={rem.telegram} onChange={e => setRem(r => ({ ...r, telegram: e.target.checked }))} />
          <span className="text-sm text-surface-900 dark:text-surface-50">Дублировать в Telegram</span>
        </label>
        <p className={clsx('text-xs', MUTED)}>Время — по Душанбе. Напоминания проверяются раз в час: 17:30 придёт в 18:00.</p>
      </Section>

      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={!!saving || !sumsOk} className="btn-primary min-h-[48px] sm:min-h-[40px]">
          {saving === 'save' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Сохранить
        </button>
        <button type="button" onClick={() => void reset()} disabled={!!saving || data.isDefaultNorms} className="btn-secondary min-h-[48px] sm:min-h-[40px]">
          {saving === 'reset' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />}
          Вернуть нормы по умолчанию
        </button>
      </div>
      {!sumsOk && <p className={clsx('-mt-2 text-xs', MUTED)}>Сохранить можно, когда сумма баллов каждого индекса — ровно 100.</p>}
    </form>
  )
}

function Threshold({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} className="input min-h-[44px] w-24 text-base tabular-nums sm:text-sm" inputMode="numeric" value={value}
        onChange={e => onChange(e.target.value)} />
    </div>
  )
}

function NormsTable({ title, group, meta, draft, sum, onChange }: {
  title: string
  group: Group
  meta: CeoIndicatorMeta[]
  draft: Record<string, { target: string; weight: string }>
  sum: number
  onChange: (key: string, patch: Partial<{ target: string; weight: string }>) => void
}) {
  const ok = sum === 100
  return (
    <Section title={title} action={(
      <span role="status" className={clsx('text-sm tabular-nums', ok ? MUTED : 'font-semibold text-red-600 dark:text-red-400')}>
        сумма баллов {sum} из 100
      </span>
    )}>
      <ul className="flex flex-col">
        {meta.map(m => {
          const d = draft[m.key]
          if (!d) return null
          const base = `ceo-norm-${group}-${m.key}`
          // Рефлексия — «заполнена или нет»: цель у неё не число.
          const fixedTarget = m.key === 'reflection'
          return (
            <li key={m.key} className="flex flex-col gap-2 border-t border-surface-200 py-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:gap-4 dark:border-surface-700">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-surface-900 dark:text-surface-50">{m.label}</p>
                <p className={clsx('text-xs', MUTED)}>{m.hint}</p>
              </div>
              <div className="flex items-end gap-3">
                <div>
                  <label htmlFor={fixedTarget ? undefined : `${base}-t`} className="label text-xs">Цель{m.targetUnit ? `, ${m.targetUnit}` : ''}</label>
                  {fixedTarget ? (
                    <p className="flex min-h-[44px] items-center text-sm text-surface-700 dark:text-surface-200">заполнена</p>
                  ) : (
                    <input id={`${base}-t`} className="input min-h-[44px] w-24 text-base tabular-nums sm:text-sm" inputMode="decimal" value={d.target}
                      onChange={e => onChange(m.key, { target: e.target.value })} />
                  )}
                </div>
                <div>
                  <label htmlFor={`${base}-w`} className="label text-xs">Баллы</label>
                  <input id={`${base}-w`} className="input min-h-[44px] w-20 text-base tabular-nums sm:text-sm" inputMode="numeric" value={d.weight}
                    onChange={e => onChange(m.key, { weight: e.target.value })} />
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
