// План недели (CEO_SPEC §4.2): три приоритета — название, «Работает на»
// (результат «Компаса» месяца недели) и задача: привязать существующую или
// создать новую с дедлайном в эту неделю (POST /tasks). Плюс план часов на
// стратегию. Сохраняет PUT /ceo/week/plan.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui'
import { errorText } from '@/components/sales/leadUtils'
import { tasksApi } from '@/services/api.service'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { DEPT_NAME, isDeptKey } from '@/lib/goals'
import { addDays, dushanbeIso, numInput, parseNum, shortDay, weekRangeLabel } from '@/lib/ceo'
import type { CeoOptionsView, CeoWeekView } from '@/types/ceo'
import { MUTED, NumberField } from './ceoUi'
import { applyWeek, taskStatusWord } from './WeekTab'

const NEW_TASK = '__new__'

type Slot = {
  id?: string
  title: string
  keyResultId: string
  /** '' — без задачи, NEW_TASK — создать новую, иначе id задачи. */
  task: string
  newDate: string
  newAssignee: string
}

export default function PlanSheet({ open, onClose, week, queryKey }: {
  open: boolean
  onClose: () => void
  week: CeoWeekView
  queryKey: readonly unknown[]
}) {
  return (
    <Modal open={open} onClose={onClose} title={`План недели · ${weekRangeLabel(week.weekStart, week.today)}`} size="lg" closeOnBackdropClick={false}>
      <PlanBody key={week.weekStart} week={week} queryKey={queryKey} onClose={onClose} />
    </Modal>
  )
}

/** Дедлайн новой задачи по умолчанию — пятница недели (или сегодня, если пятница прошла). */
function defaultDeadline(week: CeoWeekView): string {
  const friday = addDays(week.weekStart, 4)
  if (week.today > friday && week.today <= week.weekEnd) return week.today
  return friday
}

function PlanBody({ week, queryKey, onClose }: { week: CeoWeekView; queryKey: readonly unknown[]; onClose: () => void }) {
  const qc = useQueryClient()
  const opts = useQuery({
    queryKey: ceoKeys.options(week.weekStart),
    queryFn: () => ceoApi.options(week.weekStart),
    staleTime: 60_000,
  })
  const [slots, setSlots] = useState<Slot[]>(() => {
    const s: Slot[] = week.priorities.map(p => ({
      id: p.id, title: p.title, keyResultId: p.keyResultId || '', task: p.taskId || '', newDate: defaultDeadline(week), newAssignee: '',
    }))
    while (s.length < 3) s.push({ title: '', keyResultId: '', task: '', newDate: defaultDeadline(week), newAssignee: '' })
    return s
  })
  const [hours, setHours] = useState(numInput(week.strategyHoursPlan))
  const [hoursErr, setHoursErr] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const set = (i: number, patch: Partial<Slot>) => setSlots(v => v.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  const save = async () => {
    setError(null)
    const h = parseNum(hours)
    if (h != null && (Number.isNaN(h) || h < 0 || h > 100)) { setHoursErr('От 0 до 100'); return }
    setHoursErr(null)
    const filled = slots.map((s, i) => ({ s, i })).filter(x => x.s.title.trim())
    for (const { s } of filled) {
      if (s.task === NEW_TASK && (s.newDate < week.weekStart || s.newDate > week.weekEnd)) {
        setError('Дедлайн новой задачи — в пределах этой недели'); return
      }
    }
    setSaving(true)
    try {
      // Сначала задачи: созданную сразу привязываем к строке, чтобы повтор
      // после ошибки не завёл её второй раз.
      const taskIds: Record<number, string> = {}
      for (const { s, i } of filled) {
        if (s.task !== NEW_TASK) continue
        const created = await tasksApi.create({
          title: s.title.trim(),
          kind: 'task',
          scope: 'business',
          priority: 'medium',
          deadline: dushanbeIso(s.newDate, '18:00'),
          ...(s.newAssignee ? { assigneeId: s.newAssignee, assigneeIds: [s.newAssignee] } : {}),
        })
        if (!created?.id) throw new Error('task')
        taskIds[i] = created.id
        set(i, { task: created.id })
      }
      const res = await ceoApi.savePlan({
        weekStart: week.weekStart,
        priorities: filled.map(({ s, i }) => {
          const taskId = taskIds[i] ?? (s.task && s.task !== NEW_TASK ? s.task : null)
          return { ...(s.id ? { id: s.id } : {}), title: s.title.trim(), keyResultId: s.keyResultId || null, taskId }
        }),
        strategyHoursPlan: h,
      })
      applyWeek(qc, queryKey, res)
      if (Object.keys(taskIds).length) {
        qc.invalidateQueries({ queryKey: ['calendar'] })
        qc.invalidateQueries({ queryKey: ['tasks'] })
        qc.invalidateQueries({ queryKey: ceoKeys.options(week.weekStart) })
      }
      toast.success('План недели сохранён')
      onClose()
    } catch (e: unknown) {
      setError(errorText(e, 'Не удалось сохранить план'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void save() }} className="flex flex-col gap-5">
      <p className={clsx('-mt-1 text-[13px]', MUTED)}>Три главных дела недели. Задача стала «выполнена» — приоритет отметится сам.</p>
      {slots.map((s, i) => (
        <SlotEditor key={s.id || `new-${i}`} n={i + 1} slot={s} week={week} options={opts.data} loading={opts.isPending}
          onChange={patch => set(i, patch)} />
      ))}
      {opts.isError && <p className="text-xs text-red-500">{errorText(opts.error, 'Не удалось загрузить результаты «Компаса» и задачи.')}</p>}

      <NumberField label="Часы на стратегию — план" suffix="ч" value={hours} onChange={setHours} error={hoursErr}
        hint="Цель по умолчанию — 30 % рабочих часов." />

      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <button type="submit" disabled={saving} className="btn-primary min-h-[52px] text-base">
        {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Сохранить план
      </button>
    </form>
  )
}

function SlotEditor({ n, slot, week, options, loading, onChange }: {
  n: number
  slot: Slot
  week: CeoWeekView
  options?: CeoOptionsView
  loading: boolean
  onChange: (patch: Partial<Slot>) => void
}) {
  const base = `ceo-plan-${n}`
  const current = week.priorities.find(p => p.id === slot.id)
  const krs = options?.keyResults ?? []
  // Привязанный раньше результат или задача может не попасть в списки
  // (другой месяц, задача уже выполнена) — показываем их всё равно.
  const extraKr = current?.keyResult && !krs.some(k => k.id === current.keyResult!.id) ? current.keyResult : null
  const tasks = options?.tasks ?? []
  const extraTask = current?.task && !tasks.some(t => t.id === current.task!.id) ? current.task : null
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-surface-200 bg-surface-50 p-3 dark:border-surface-700 dark:bg-surface-900">
      <legend className="sr-only">Приоритет {n}</legend>
      <div>
        <label htmlFor={`${base}-title`} className="label">Приоритет {n}</label>
        <input id={`${base}-title`} className="input min-h-[44px] text-base sm:text-sm" maxLength={200} value={slot.title}
          placeholder={n === 1 ? 'Например: закрыть найм SMM-директора' : 'Название'}
          onChange={e => onChange({ title: e.target.value })} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`${base}-kr`} className="label">Работает на</label>
          <select id={`${base}-kr`} className="input min-h-[44px] w-full text-base sm:text-sm" value={slot.keyResultId}
            onChange={e => onChange({ keyResultId: e.target.value })} disabled={loading && !krs.length}>
            <option value="">— не привязан</option>
            {extraKr && <option value={extraKr.id}>{extraKr.title}</option>}
            {krs.map(k => (
              <option key={k.id} value={k.id}>
                {k.level === 'company' ? k.title : `${isDeptKey(k.department) ? DEPT_NAME[k.department] : 'Отдел'}: ${k.title}`}
              </option>
            ))}
          </select>
          {!loading && !krs.length && !extraKr && <p className={clsx('mt-1 text-xs', MUTED)}>В «Компасе» на этот месяц результатов нет.</p>}
        </div>
        <div className="min-w-0">
          <label htmlFor={`${base}-task`} className="label">Задача</label>
          <select id={`${base}-task`} className="input min-h-[44px] w-full text-base sm:text-sm" value={slot.task}
            onChange={e => onChange({ task: e.target.value })}>
            <option value="">— без задачи</option>
            <option value={NEW_TASK}>+ Создать новую задачу</option>
            {extraTask && <option value={extraTask.id}>{extraTask.title} ({taskStatusWord(extraTask.status)})</option>}
            {tasks.map(t => (
              <option key={t.id} value={t.id}>{t.title}{t.assigneeName ? ` — ${t.assigneeName}` : ''}</option>
            ))}
          </select>
        </div>
      </div>
      {slot.task === NEW_TASK && (
        <div className="grid grid-cols-1 gap-3 rounded-lg bg-surface-100 p-3 sm:grid-cols-2 dark:bg-surface-800">
          <p className={clsx('text-xs sm:col-span-2', MUTED)}>Задача получит название приоритета.</p>
          <div>
            <label htmlFor={`${base}-date`} className="label">Срок (до {shortDay(week.weekEnd)})</label>
            <input id={`${base}-date`} type="date" className="input min-h-[44px] w-full text-base sm:text-sm" value={slot.newDate}
              min={week.weekStart} max={week.weekEnd} onChange={e => onChange({ newDate: e.target.value })} />
          </div>
          <div>
            <label htmlFor={`${base}-who`} className="label">Исполнитель</label>
            <select id={`${base}-who`} className="input min-h-[44px] w-full text-base sm:text-sm" value={slot.newAssignee}
              onChange={e => onChange({ newAssignee: e.target.value })}>
              <option value="">Я сам</option>
              {(options?.people ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        </div>
      )}
    </fieldset>
  )
}
