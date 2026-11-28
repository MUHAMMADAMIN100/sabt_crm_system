// Чек-ин недели (CEO_SPEC §4.2): авто-поля «из CRM» с расшифровкой, ручные
// цифры, отметки приоритетов и выводы. Черновик сохраняется сам с задержкой
// (PATCH /ceo/week/checkin), а индексы вверху листа — из ответа сервера:
// формулу фронт не дублирует. Закрыли вкладку — недосланное уходит запросом
// keepalive и лежит в браузере, пока сервер его не принял.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { ChevronDown, Loader2, Minus, Plus } from 'lucide-react'
import { Modal } from '@/components/ui'
import { errorText } from '@/components/sales/leadUtils'
import { useAuthStore } from '@/store/auth.store'
import { num, numInput, parseNum, sentLabel, weekRangeLabel, whenLabel } from '@/lib/ceo'
import { ceoApi } from '@/services/ceo.api'
import type { CeoAutoField, CeoCheckinBody, CeoSourceItem, CeoWeekView } from '@/types/ceo'
import { FOCUS, IndexNumber, MUTED, NumberField } from './ceoUi'
import { PriorityRow, applyWeek, taskStatusWord } from './WeekTab'

type NumKey = 'strategyHours' | 'learningHours' | 'mentorMeetings' | 'sleepHours' | CeoAutoField
type TextKey = 'win' | 'lesson' | 'stopDoing' | 'nextFocus'
type Patch = Omit<CeoCheckinBody, 'weekStart'>

/** Пределы — как в class-validator на сервере (CeoCheckinDto). */
const LIMITS: Record<NumKey, { max: number; int: boolean }> = {
  strategyHours: { max: 100, int: false },
  workHours: { max: 100, int: false },
  learningHours: { max: 100, int: false },
  sleepHours: { max: 14, int: false },
  mentorMeetings: { max: 50, int: true },
  oneOnOnePlanned: { max: 100, int: true },
  oneOnOneHeld: { max: 100, int: true },
  delegated: { max: 500, int: true },
  fires: { max: 500, int: true },
}
const NUM_KEYS = Object.keys(LIMITS) as NumKey[]
const TEXT_KEYS: TextKey[] = ['win', 'lesson', 'stopDoing', 'nextFocus']
const TEXT_LABEL: Record<TextKey, string> = {
  win: 'Главная победа',
  lesson: 'Главный урок',
  stopDoing: 'Что перестаю делать',
  nextFocus: 'Фокус следующей недели',
}
const AUTO_LABEL: Record<CeoAutoField, { label: string; suffix: string }> = {
  workHours: { label: 'Рабочие часы', suffix: 'ч' },
  oneOnOnePlanned: { label: '1:1 запланировано', suffix: '' },
  oneOnOneHeld: { label: '1:1 проведено', suffix: '' },
  delegated: { label: 'Задач делегировано', suffix: '' },
  fires: { label: 'Пожары и эскалации', suffix: '' },
}
const SAVE_DELAY = 800
const STALE_MS = 24 * 3600 * 1000
const inputId = (k: string) => `ceo-ci-${k}`

export default function CheckinSheet({ open, onClose, week, queryKey }: {
  open: boolean
  onClose: () => void
  week: CeoWeekView
  queryKey: readonly unknown[]
}) {
  return (
    <Modal open={open} onClose={onClose} title={`Чек-ин · ${weekRangeLabel(week.weekStart, week.today)}`} size="lg" closeOnBackdropClick={false}>
      {/* Ключ — неделя: другая неделя — новый черновик. */}
      <CheckinBody key={week.weekStart} week={week} queryKey={queryKey} onClose={onClose} />
    </Modal>
  )
}

function fromServer(week: CeoWeekView): Record<NumKey | TextKey, string> {
  const f = {} as Record<NumKey | TextKey, string>
  for (const k of NUM_KEYS) f[k] = numInput(week.values[k])
  for (const k of TEXT_KEYS) f[k] = week.values[k] ?? ''
  return f
}

function CheckinBody({ week, queryKey, onClose }: { week: CeoWeekView; queryKey: readonly unknown[]; onClose: () => void }) {
  const qc = useQueryClient()
  const userId = useAuthStore(s => s.user?.id) || ''
  const ws = week.weekStart
  const storeKey = `ceo-checkin:${userId}:${ws}`

  const [form, setForm] = useState(() => fromServer(week))
  const [fieldErr, setFieldErr] = useState<Partial<Record<NumKey, string>>>({})
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  // Что ещё не ушло на сервер и что сейчас в пути: такие поля не
  // перезаписываем ответом сервера, иначе пропал бы свежий ввод.
  const pending = useRef<Patch>({})
  const inflight = useRef<Set<string>>(new Set())
  const inflightBody = useRef<Patch>({})
  // Ключ кэша меняется ссылкой на каждой отрисовке — держим последний в ref,
  // чтобы колбэки (и досылка при закрытии) не пересоздавались.
  const keyRef = useRef(queryKey)
  keyRef.current = queryKey
  const chain = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)

  const persist = useCallback(() => {
    try {
      if (Object.keys(pending.current).length) localStorage.setItem(storeKey, JSON.stringify({ at: Date.now(), patch: pending.current }))
      else localStorage.removeItem(storeKey)
    } catch { /* приватный режим — живём без запасной копии */ }
  }, [storeKey])

  const doFlush = useCallback(async () => {
    const body = pending.current
    const keys = Object.keys(body)
    if (!keys.length) return
    pending.current = {}
    inflightBody.current = body
    keys.forEach(k => inflight.current.add(k))
    if (alive.current) { setState('saving'); setSaveErr(null) }
    try {
      const res = await ceoApi.checkin({ weekStart: ws, ...body })
      applyWeek(qc, keyRef.current, res)
      persist()
      if (alive.current) setState('saved')
    } catch (e: any) {
      if (!e?.response) {
        // Нет связи: вернём недосланное в очередь (свежий ввод — главнее).
        pending.current = mergePatch(body, pending.current)
        persist()
        if (alive.current) { setState('error'); setSaveErr('Нет связи — черновик сохранится, когда она появится') }
      } else {
        persist()
        if (alive.current) { setState('error'); setSaveErr(errorText(e, 'Не удалось сохранить черновик')) }
      }
    } finally {
      keys.forEach(k => inflight.current.delete(k))
      inflightBody.current = {}
    }
  }, [ws, qc, persist])

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    chain.current = chain.current.then(doFlush, doFlush)
    return chain.current
  }, [doFlush])

  const queue = useCallback((patch: Patch, delay = SAVE_DELAY) => {
    pending.current = mergePatch(pending.current, patch)
    persist()
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush() }, delay)
  }, [persist, flush])

  // Недосланное с прошлого раза (вкладку закрыли без связи) — дошлём сразу.
  useEffect(() => {
    let saved: Patch | null = null
    try {
      const raw = JSON.parse(localStorage.getItem(storeKey) || 'null')
      // Старше суток — не досылаем: за это время могли поправить с другого устройства.
      if (raw && typeof raw.at === 'number' && Date.now() - raw.at < STALE_MS && raw.patch && typeof raw.patch === 'object') saved = raw.patch
      else if (raw) localStorage.removeItem(storeKey)
    } catch { saved = null }
    if (saved && Object.keys(saved).length) {
      setForm(f => {
        const next = { ...f }
        for (const k of NUM_KEYS) if (k in saved!) next[k] = numInput((saved as any)[k])
        for (const k of TEXT_KEYS) if (k in saved!) next[k] = (saved as any)[k] ?? ''
        return next
      })
      queue(saved, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Свернули приложение — отправляем сейчас; закрывают страницу — keepalive.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void flush() }
    const onLeave = () => {
      const body = pending.current
      if (Object.keys(body).length) ceoApi.checkinOnLeave({ weekStart: ws, ...body })
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onLeave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onLeave)
    }
  }, [flush, ws])

  // Лист закрыли — досылаем черновик.
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; void flush() }
  }, [flush])

  // Сервер пересчитал (ответ, правка с телефона, сокет): подтягиваем поля,
  // которые человек сейчас не правит.
  useEffect(() => {
    setForm(prev => {
      let changed = false
      const next = { ...prev }
      const busy = (k: string) => k in pending.current || inflight.current.has(k) || document.activeElement?.id === inputId(k) || !!fieldErr[k as NumKey]
      for (const k of NUM_KEYS) {
        if (busy(k)) continue
        const v = week.values[k]
        if (parseNum(prev[k]) !== (v ?? null)) { next[k] = numInput(v); changed = true }
      }
      for (const k of TEXT_KEYS) {
        if (busy(k)) continue
        const v = week.values[k] ?? ''
        if (prev[k].trim() !== v.trim()) { next[k] = v; changed = true }
      }
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week])

  const setNum = (k: NumKey, text: string) => {
    setForm(f => ({ ...f, [k]: text }))
    const n = parseNum(text)
    const lim = LIMITS[k]
    let err: string | null = null
    if (n != null && Number.isNaN(n)) err = 'Нужно число'
    else if (n != null && (n < 0 || n > lim.max)) err = `От 0 до ${lim.max}`
    else if (n != null && lim.int && !Number.isInteger(n)) err = 'Целое число'
    setFieldErr(e => ({ ...e, [k]: err ?? undefined }))
    if (err) return
    // Пустое авто-поле — вернуть значение CRM (null на сервере значит именно это).
    queue({ [k]: n } as Patch)
  }
  const setText = (k: TextKey, text: string) => {
    setForm(f => ({ ...f, [k]: text }))
    queue({ [k]: text.trim() ? text : null } as Patch, 1200)
  }
  const resetAuto = (k: CeoAutoField) => {
    setFieldErr(e => ({ ...e, [k]: undefined }))
    // Сброс отменяет и ещё не отправленную правку этого поля.
    const p = { ...pending.current } as any
    delete p[k]
    pending.current = p
    queue({ resetFields: [k] }, 0)
  }

  // Ещё не подтверждённое сервером (в очереди и в пути) — поверх его данных.
  const local = mergePatch(inflightBody.current, pending.current)
  const energy = 'energy' in local ? local.energy ?? null : week.values.energy
  const firesExcluded = local.firesExcluded ?? week.firesExcluded
  const firesAdded = local.firesAdded ?? week.firesAdded
  const prioDone = (id: string) => local.priorities?.find(p => p.id === id)?.done
  // Перерисовка после queue(): значения выше читаются из pending.
  const [, bump] = useState(0)
  const queueNow = (patch: Patch) => { queue(patch, 300); bump(n => n + 1) }

  const submit = async () => {
    if (Object.values(fieldErr).some(Boolean)) { toast.error('Исправьте поля с ошибкой'); return }
    setSubmitting(true)
    try {
      await flush()
      if (Object.keys(pending.current).length) throw new Error('offline')
      const res = await ceoApi.submit(ws)
      applyWeek(qc, keyRef.current, res)
      toast.success('Чек-ин отправлен')
      onClose()
    } catch (e: unknown) {
      toast.error(errorText(e, 'Не удалось отправить чек-ин. Проверьте связь и попробуйте ещё раз.'))
    } finally {
      if (alive.current) setSubmitting(false)
    }
  }

  const submitted = week.status === 'submitted'

  return (
    <div className="flex flex-col gap-5">
      {/* Индексы держатся сверху листа и меняются по ходу ввода. */}
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center gap-4 border-b border-surface-200 bg-surface-50 px-5 py-2.5 dark:border-surface-700 dark:bg-surface-800">
        <span className="flex items-baseline gap-1.5 text-sm">
          <span className={MUTED}>Руководитель</span>
          <IndexNumber value={week.leader.value} color={week.leader.color} className="text-lg" />
        </span>
        <span className="flex items-baseline gap-1.5 text-sm">
          <span className={MUTED}>Развитие</span>
          <IndexNumber value={week.growth.value} color={week.growth.color} className="text-lg" />
        </span>
        <span role="status" className={clsx('ml-auto text-xs', state === 'error' ? 'text-red-500' : MUTED)}>
          {state === 'saving' ? 'Сохраняем…' : state === 'saved' ? 'Черновик сохранён' : state === 'error' ? 'Не сохранено' : ''}
        </span>
      </div>
      {saveErr && <p role="alert" className="-mt-2 text-sm text-red-500">{saveErr}</p>}
      {week.warnings.length > 0 && (
        <ul className="-mt-2 flex flex-col gap-1 text-[13px] text-amber-700 dark:text-amber-400">
          {week.warnings.map(w => <li key={w}>{w}</li>)}
        </ul>
      )}

      {week.priorities.length > 0 && (
        <Group title="Приоритеты недели">
          <ul className="flex flex-col">
            {week.priorities.map(p => (
              <PriorityRow key={p.id} p={p} done={prioDone(p.id)}
                onToggle={done => queueNow({ priorities: [{ id: p.id, done }] })} />
            ))}
          </ul>
        </Group>
      )}

      <Group title="Время" hint="Рабочие часы — из «Смен», правило то же, что там.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <NumberField id={inputId('strategyHours')} label="Часы на стратегию (факт)" suffix="ч" value={form.strategyHours}
            onChange={v => setNum('strategyHours', v)} error={fieldErr.strategyHours}
            hint={week.strategyHoursPlan != null ? `план ${num(week.strategyHoursPlan)} ч` : undefined} />
          <AutoField k="workHours" week={week} value={form.workHours} error={fieldErr.workHours}
            onChange={v => setNum('workHours', v)} onReset={() => resetAuto('workHours')}
            emptyText="смен нет — введите вручную" />
        </div>
      </Group>

      <Group title="Команда">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <AutoField k="oneOnOnePlanned" week={week} value={form.oneOnOnePlanned} error={fieldErr.oneOnOnePlanned}
            onChange={v => setNum('oneOnOnePlanned', v)} onReset={() => resetAuto('oneOnOnePlanned')} />
          <AutoField k="oneOnOneHeld" week={week} value={form.oneOnOneHeld} error={fieldErr.oneOnOneHeld}
            onChange={v => setNum('oneOnOneHeld', v)} onReset={() => resetAuto('oneOnOneHeld')} />
          <AutoField k="delegated" week={week} value={form.delegated} error={fieldErr.delegated}
            onChange={v => setNum('delegated', v)} onReset={() => resetAuto('delegated')} />
          <AutoField k="fires" week={week} value={form.fires} error={fieldErr.fires}
            onChange={v => setNum('fires', v)} onReset={() => resetAuto('fires')}
            renderItems={items => (
              <FireList items={items} excluded={firesExcluded}
                onToggle={id => queueNow({ firesExcluded: firesExcluded.includes(id) ? firesExcluded.filter(x => x !== id) : [...firesExcluded, id] })} />
            )}
            after={(
              <Stepper label="Добавить пожар" value={firesAdded} max={100}
                onChange={v => queueNow({ firesAdded: v })} />
            )} />
        </div>
      </Group>

      <Group title="Развитие и восстановление" hint="Обучение и встречи с ментором — пока вручную: журнал развития появится позже.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <NumberField id={inputId('learningHours')} label="Часы обучения" suffix="ч" value={form.learningHours}
            onChange={v => setNum('learningHours', v)} error={fieldErr.learningHours} />
          <NumberField id={inputId('mentorMeetings')} label="Встречи с ментором и сильными людьми" decimal={false} value={form.mentorMeetings}
            onChange={v => setNum('mentorMeetings', v)} error={fieldErr.mentorMeetings} />
          <NumberField id={inputId('sleepHours')} label="Сон в среднем за ночь" suffix="ч" value={form.sleepHours}
            onChange={v => setNum('sleepHours', v)} error={fieldErr.sleepHours}
            after={(
              <span className="flex gap-1">
                <SmallBtn label="Меньше на полчаса" onClick={() => setNum('sleepHours', numInput(Math.max(0, (parseNum(form.sleepHours) || 0) - 0.5)))}><Minus size={14} aria-hidden="true" /></SmallBtn>
                <SmallBtn label="Больше на полчаса" onClick={() => setNum('sleepHours', numInput(Math.min(14, (parseNum(form.sleepHours) || 0) + 0.5)))}><Plus size={14} aria-hidden="true" /></SmallBtn>
              </span>
            )} />
        </div>
        <div className="flex flex-col gap-1">
          <span id="ceo-energy" className="label mb-0">Энергия за неделю</span>
          <div role="group" aria-labelledby="ceo-energy" className="grid max-w-sm grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map(n => {
              const on = energy === n
              return (
                <button key={n} type="button" aria-pressed={on} onClick={() => queueNow({ energy: on ? null : n })}
                  className={clsx(
                    'min-h-[44px] rounded-lg border text-base font-semibold tabular-nums transition-colors',
                    on
                      ? 'border-surface-900 bg-surface-900 text-white dark:border-surface-50 dark:bg-surface-50 dark:text-surface-900'
                      : 'border-surface-300 bg-white text-surface-700 hover:border-surface-400 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-200',
                    FOCUS,
                  )}>
                  {n}
                </button>
              )
            })}
          </div>
          <span className={clsx('text-xs', MUTED)}>1 — на нуле, 5 — полон сил</span>
        </div>
      </Group>

      <Group title="Выводы недели" hint="«Победа» и «Урок» вместе дают баллы рефлексии.">
        {TEXT_KEYS.map(k => (
          <div key={k}>
            <label htmlFor={inputId(k)} className="label">{TEXT_LABEL[k]}</label>
            <textarea id={inputId(k)} rows={2} maxLength={2000} value={form[k]} onChange={e => setText(k, e.target.value)}
              className="input min-h-[64px] resize-y py-2 text-base sm:text-sm" />
          </div>
        ))}
      </Group>

      {submitted ? (
        <p className={clsx('text-center text-sm', MUTED)}>
          Отправлено в {sentLabel(week.submittedAt, ws)}. Правки сохраняются сами; индексы считаются по нормам той недели.
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <button type="button" onClick={submit} disabled={submitting} className="btn-primary min-h-[52px] text-base">
            {submitting && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Отправить
          </button>
          <p className={clsx('text-center text-xs', MUTED)}>Отправка фиксирует цифры, индексы и нормы этой недели. Черновик сохраняется сам.</p>
        </div>
      )}
    </div>
  )
}

/** Новые поля поверх старых; отметки приоритетов — слиянием по id. */
function mergePatch(a: Patch, b: Patch): Patch {
  const out: Patch = { ...a, ...b }
  if (a.priorities || b.priorities) {
    const m = new Map<string, boolean>()
    for (const p of a.priorities || []) m.set(p.id, p.done)
    for (const p of b.priorities || []) m.set(p.id, p.done)
    out.priorities = [...m].map(([id, done]) => ({ id, done }))
  }
  if (a.resetFields || b.resetFields) {
    out.resetFields = [...new Set([...(a.resetFields || []), ...(b.resetFields || [])])]
    // Сброс после правки побеждает её, правка после сброса — сброс.
    for (const k of b.resetFields || []) delete (out as any)[k]
    for (const k of Object.keys(b)) if (k in LIMITS) out.resetFields = out.resetFields.filter(f => f !== k)
    if (!out.resetFields.length) delete out.resetFields
  }
  return out
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h3 className="text-[15px] font-semibold text-surface-900 dark:text-surface-50">{title}</h3>
        {hint && <p className={clsx('text-xs', MUTED)}>{hint}</p>}
      </div>
      {children}
    </section>
  )
}

function SmallBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={clsx('flex h-11 w-11 items-center justify-center rounded-lg border border-surface-300 text-surface-600 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-300 dark:hover:bg-surface-700', FOCUS)}>
      {children}
    </button>
  )
}

function Stepper({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className={MUTED}>{label}</span>
      <SmallBtn label={`${label}: меньше`} onClick={() => onChange(Math.max(0, value - 1))}><Minus size={14} aria-hidden="true" /></SmallBtn>
      <span className="w-6 text-center font-semibold tabular-nums text-surface-900 dark:text-surface-50" aria-live="polite">{value}</span>
      <SmallBtn label={`${label}: больше`} onClick={() => onChange(Math.min(max, value + 1))}><Plus size={14} aria-hidden="true" /></SmallBtn>
    </div>
  )
}

/** Авто-поле: число из CRM (можно поправить) и «из чего посчитано». */
function AutoField({ k, week, value, error, onChange, onReset, emptyText, renderItems, after }: {
  k: CeoAutoField
  week: CeoWeekView
  value: string
  error?: string
  onChange: (v: string) => void
  onReset: () => void
  emptyText?: string
  renderItems?: (items: CeoSourceItem[]) => ReactNode
  after?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const a = week.auto[k]
  const meta = AUTO_LABEL[k]
  const mark = a.manual
    ? <>изменено вручную{a.auto != null && <> · в CRM {num(a.auto)}</>} · <button type="button" onClick={onReset} className={clsx('inline-flex min-h-[32px] items-center font-semibold text-surface-700 underline-offset-2 hover:underline dark:text-surface-200', FOCUS)}>вернуть</button></>
    : a.auto == null ? (emptyText || 'нет данных в CRM — введите вручную') : 'из CRM'
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <NumberField id={inputId(k)} label={meta.label} suffix={meta.suffix || undefined} decimal={k === 'workHours'} value={value}
        onChange={onChange} error={error} hint={mark} />
      {after}
      {a.items.length > 0 && (
        <div>
          <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
            className={clsx('inline-flex min-h-[44px] items-center gap-1 text-[13px] font-semibold text-surface-600 hover:text-surface-900 lg:min-h-[32px] dark:text-surface-300 dark:hover:text-white', FOCUS)}>
            <ChevronDown size={14} aria-hidden="true" className={clsx('transition-transform', open && 'rotate-180')} />
            Из чего посчитано ({a.items.length})
          </button>
          {open && (renderItems ? renderItems(a.items) : <SourceList items={a.items} />)}
        </div>
      )}
    </div>
  )
}

function itemMeta(i: CeoSourceItem): string {
  if (i.kind === 'shift') return i.hours != null ? `${num(i.hours)} ч` : ''
  const parts = [i.person, whenLabel(i.at)]
  if (i.kind === 'meeting') parts.push(i.status === 'cancelled' ? 'отменена' : i.held ? 'проведена' : 'ещё не прошла')
  else if (i.status) parts.push(taskStatusWord(i.status))
  return parts.filter(Boolean).join(' · ')
}

function SourceList({ items }: { items: CeoSourceItem[] }) {
  return (
    <ul className="mt-1 flex flex-col rounded-lg border border-surface-200 dark:border-surface-700">
      {items.map(i => (
        <li key={`${i.kind}-${i.id}`} className="border-t border-surface-200 px-3 py-2 text-sm first:border-t-0 dark:border-surface-700">
          {i.kind === 'shift' ? (
            <span className="text-surface-800 dark:text-surface-100">{i.title}</span>
          ) : (
            <Link to={`/tasks/${i.id}`} className={clsx('break-words text-surface-800 underline-offset-2 hover:underline dark:text-surface-100', FOCUS)}>{i.title}</Link>
          )}
          <span className={clsx('block text-xs', MUTED)}>{itemMeta(i)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Пожары: у каждого — «не пожар» (в число не входит). */
function FireList({ items, excluded, onToggle }: { items: CeoSourceItem[]; excluded: string[]; onToggle: (id: string) => void }) {
  return (
    <ul className="mt-1 flex flex-col rounded-lg border border-surface-200 dark:border-surface-700">
      {items.map(i => {
        const off = excluded.includes(i.id)
        return (
          <li key={i.id} className="flex items-center gap-2 border-t border-surface-200 px-3 py-1.5 first:border-t-0 dark:border-surface-700">
            <div className="min-w-0 flex-1">
              <Link to={`/tasks/${i.id}`} className={clsx('break-words text-sm underline-offset-2 hover:underline', off ? 'text-surface-400 line-through dark:text-surface-500' : 'text-surface-800 dark:text-surface-100', FOCUS)}>
                {i.title}
              </Link>
              <span className={clsx('block text-xs', MUTED)}>{itemMeta(i)}</span>
            </div>
            <button type="button" aria-pressed={off} onClick={() => onToggle(i.id)}
              className={clsx('btn-ghost min-h-[44px] shrink-0 px-2 text-xs lg:min-h-[32px]', off && 'font-semibold')}>
              {off ? 'Вернуть в пожары' : 'Не пожар'}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
