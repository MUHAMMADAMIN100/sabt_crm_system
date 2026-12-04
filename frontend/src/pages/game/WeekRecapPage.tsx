// «Игра» — «Итоги недели» (/game/week, 04.12.2026, docs/GAME_SPEC.md §1, макет
// WeekRecap): чек-ин кабинета CEO как «конец хода». Только существующий API
// /ceo/week: черновик — ceoApi.checkin (индексы берём из ответа сервера после
// каждого сохранения, формулу фронт не дублирует), план следующей недели —
// ceoApi.savePlan, «Закрыть неделю» — ceoApi.submit. Блоки «Команда за неделю»
// и «Цитадель» — из /game/team и /game/ceo. Главная цель владельца (04.12.2026) —
// внимание всем проектам: блоки «Куда ушло ваше внимание» (доля против цели) и
// «Куда двигаются проекты» — из /game/world (portfolio). Только основателю.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Castle, Check, Circle, Clock, Compass, Eye, Flag, Flame,
  Globe2, Loader2, Lock, Minus, MessageCircle, Moon, Pause, Plus, Sparkles, Star, TrendingUp, Users, X, Zap,
} from 'lucide-react'
import { Modal } from '@/components/ui'
import Npc from '@/components/game/Npc'
import Building from '@/components/game/Building'
import { useAuthStore } from '@/store/auth.store'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { gameApi, gameKeys } from '@/services/game.api'
import { addDays, isYmd, num, numInput, parseNum, sentLabel, shortDay, weekRangeLabel } from '@/lib/ceo'
import { mondayOf, pluralRu } from '@/lib/goals'
import { money } from '@/pages/finance/finlib'
import { errorText } from '@/components/sales/leadUtils'
import type { CeoCheckinBody, CeoIndexPart, CeoIndexResult, CeoWeekView } from '@/types/ceo'
import type { BuildingKind, CeoTownView, PortfolioTown, TeamView } from '@/types/game'
import {
  Bar, CountNumber, FOCUS, FounderGate, GAME_QUERY, GOLD_TEXT, GameError, GameSkeleton, IndexRing, MUTED, PraiseDialog, ZoneWord,
  byGender, sharesPct, zoneOf, type PraiseTarget,
} from './founderKit'

type Patch = Omit<CeoCheckinBody, 'weekStart'>

/** Опыт основателя — правила ТЗ (docs/GAME_SPEC.md §4); итог в игре считает сервер. */
const CEO_XP = { priority: 30, oneOnOne: 20, delegated: 15, recap: 25, leader70: 50, strategyHour: 5 } as const
/** Пределы — как в CeoCheckinDto на сервере. */
const LIMIT = { strategyHours: 100, sleepHours: 14 } as const
const TEXT_MAX = 2000
const TITLE_MAX = 200
const SAVE_DELAY = 800
const STALE_MS = 24 * 3600 * 1000
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const ENERGY_WORD = ['', 'на нуле', 'мало сил', 'средне', 'хорошо', 'полон сил']
/** Где взят показатель индекса: ваше число или CRM. */
const PART_SRC: Record<string, string> = {
  priorities: 'план', strategyShare: 'вы + CRM', oneOnOne: 'CRM', delegated: 'CRM', fires: 'CRM',
  learningHours: 'вы', mentorMeetings: 'вы', reflection: 'вы', energy: 'вы', sleepHours: 'вы',
}
const PART_UNIT: Record<string, string> = { strategyShare: ' %', oneOnOne: ' %', learningHours: ' ч', sleepHours: ' ч' }
const SCENE_KINDS: BuildingKind[] = ['hall', 'tower', 'library']
const SCENE_COLORS = ['#FBBF24', '#2DD4BF', '#A78BFA']

const id = {
  hours: 'wr-hours', sleep: 'wr-sleep', win: 'wr-win', lesson: 'wr-lesson', energy: 'wr-energy-1',
  slot: (i: number) => `wr-next-${i}`, close: 'wr-close',
}
const focusEl = (elId: string) => document.getElementById(elId)?.focus()

export default function WeekRecapPage() {
  return <FounderGate><WeekRecap /></FounderGate>
}

function WeekRecap() {
  const [params] = useSearchParams()
  const raw = params.get('week')
  const week = isYmd(raw) ? mondayOf(raw) : ''
  const key = ceoKeys.week(week || 'current')
  const wq = useQuery({ queryKey: key, queryFn: () => ceoApi.week(week || undefined), staleTime: 60_000 })

  if (!wq.data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <h1 className="page-title">Итоги недели</h1>
        {wq.isPending
          ? <GameSkeleton blocks={[180, 360, 220]} />
          : <GameError error={wq.error} fallback="Не удалось загрузить неделю." onRetry={() => wq.refetch()} />}
      </div>
    )
  }
  // Ключ — неделя: другая неделя — новый черновик.
  return <Recap key={wq.data.weekStart} week={wq.data} queryKey={key} />
}

// ─── Черновик чек-ина: очередь правок → PATCH /ceo/week/checkin ─────────

/**
 * Тот же порядок, что в листе чек-ина кабинета (CheckinSheet): правки копятся
 * и уходят с задержкой, ответ сервера (с пересчитанными индексами) — сразу в
 * кэш недели. Недосланное лежит в localStorage под тем же ключом, что у
 * кабинета, и при закрытии вкладки уходит запросом keepalive.
 */
function useCheckinDraft(week: CeoWeekView, queryKey: readonly unknown[]) {
  const qc = useQueryClient()
  const userId = useAuthStore(s => s.user?.id) || ''
  const ws = week.weekStart
  const storeKey = `ceo-checkin:${userId}:${ws}`
  const pending = useRef<Patch>({})
  const inflight = useRef<Patch>({})
  const chain = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)
  // Сервер отклонил последнюю правку (4xx) — неделю с несохранённым не закрываем.
  const failed = useRef(false)
  const keyRef = useRef(queryKey)
  keyRef.current = queryKey
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveErr, setSaveErr] = useState<string | null>(null)
  const [, bump] = useState(0)

  const persist = useCallback(() => {
    try {
      if (Object.keys(pending.current).length) localStorage.setItem(storeKey, JSON.stringify({ at: Date.now(), patch: pending.current }))
      else localStorage.removeItem(storeKey)
    } catch { /* приватный режим — без запасной копии */ }
  }, [storeKey])

  const apply = useCallback((res: CeoWeekView) => {
    qc.setQueryData(keyRef.current, res)
    qc.invalidateQueries({ queryKey: ceoKeys.widget })
    qc.invalidateQueries({ queryKey: ['ceo', 'trend'] })
  }, [qc])

  const doFlush = useCallback(async () => {
    const body = pending.current
    if (!Object.keys(body).length) return
    pending.current = {}
    inflight.current = body
    if (alive.current) { setState('saving'); setSaveErr(null) }
    try {
      const res = await ceoApi.checkin({ weekStart: ws, ...body })
      apply(res)
      persist()
      failed.current = false
      if (alive.current) setState('saved')
    } catch (e: any) {
      if (!e?.response) {
        // Нет связи: недосланное — обратно в очередь (свежий ввод главнее).
        pending.current = { ...body, ...pending.current }
        persist()
        if (alive.current) { setState('error'); setSaveErr('Нет связи — черновик сохранится, когда она появится') }
      } else {
        failed.current = true
        persist()
        if (alive.current) { setState('error'); setSaveErr(errorText(e, 'Не удалось сохранить черновик')) }
      }
    } finally {
      inflight.current = {}
      if (alive.current) bump(n => n + 1)
    }
  }, [ws, apply, persist])

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    chain.current = chain.current.then(doFlush, doFlush)
    return chain.current
  }, [doFlush])

  const queue = useCallback((patch: Patch, delay = SAVE_DELAY) => {
    pending.current = { ...pending.current, ...patch }
    persist()
    bump(n => n + 1)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { void flush() }, delay)
  }, [persist, flush])

  // Недосланное с прошлого раза (закрыли без связи) — дошлём сразу.
  const [restored] = useState<Patch | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) || 'null')
      if (saved && typeof saved.at === 'number' && Date.now() - saved.at < STALE_MS && saved.patch && typeof saved.patch === 'object') return saved.patch as Patch
      if (saved) localStorage.removeItem(storeKey)
    } catch { /* нет доступа к хранилищу */ }
    return null
  })
  useEffect(() => {
    if (restored && Object.keys(restored).length) queue(restored, 0)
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

  // Ушли со страницы — досылаем черновик.
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; void flush() }
  }, [flush])

  const local: Patch = { ...inflight.current, ...pending.current }
  const busy = (k: keyof Patch) => k in pending.current || k in inflight.current
  return {
    queue, flush, apply, state, saveErr, local, busy, restored,
    hasPending: () => Object.keys(pending.current).length > 0,
    hasFailed: () => failed.current,
  }
}

// ─── План следующей недели: три хода → PUT /ceo/week/plan ──────────────

function useNextPlan(week: CeoWeekView) {
  const qc = useQueryClient()
  const nextWs = addDays(week.weekStart, 7)
  const nkey = ceoKeys.week(nextWs)
  const nq = useQuery({ queryKey: nkey, queryFn: () => ceoApi.week(nextWs), staleTime: 60_000 })
  const [slots, setSlots] = useState<string[] | null>(null)
  const prios = nq.data?.priorities ?? []
  const server = [0, 1, 2].map(i => prios[i]?.title ?? '')
  const view = slots ?? server
  const dirty = slots != null && slots.some((t, i) => t.trim() !== server[i])
  const filled = view.filter(t => t.trim()).length

  const save = useMutation({
    mutationFn: (titles: string[]) => ceoApi.savePlan({
      weekStart: nextWs,
      // Связь приоритета с КР «Компаса» и задачей сохраняем: сервер иначе её обнулит.
      priorities: titles
        .map((t, i) => ({ t: t.trim(), prev: prios[i] }))
        .filter(x => x.t)
        .map(x => ({ id: x.prev?.id, title: x.t, keyResultId: x.prev?.keyResultId ?? null, taskId: x.prev?.taskId ?? null })),
    }),
    onSuccess: (res, titles) => {
      qc.setQueryData(nkey, res)
      qc.invalidateQueries({ queryKey: ceoKeys.widget })
      qc.invalidateQueries({ queryKey: gameKeys.ceo })
      // Пока шёл запрос, могли допечатать — тогда ввод не трогаем.
      setSlots(prev => (prev && prev.some((t, i) => t !== titles[i]) ? prev : null))
    },
  })

  const setSlot = (i: number, text: string) => setSlots(prev => {
    const next = [...(prev ?? server)]
    next[i] = text
    return next
  })
  const fillFirstEmpty = (text: string) => {
    const at = view.findIndex(t => !t.trim())
    if (at >= 0) { setSlot(at, text); setTimeout(() => focusEl(id.slot(at)), 0) }
  }
  return { nextWs, nq, view, dirty, filled, setSlot, fillFirstEmpty, save, saveNow: () => save.mutateAsync(view) }
}

// ─── Страница ───────────────────────────────────────────────────────────

function Recap({ week, queryKey }: { week: CeoWeekView; queryKey: readonly unknown[] }) {
  const qc = useQueryClient()
  const draft = useCheckinDraft(week, queryKey)
  const plan = useNextPlan(week)
  const gq = useQuery({ queryKey: gameKeys.ceo, queryFn: gameApi.ceo, ...GAME_QUERY })
  const tq = useQuery({ queryKey: gameKeys.team, queryFn: gameApi.team, ...GAME_QUERY })
  const wq = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, ...GAME_QUERY })
  const [praise, setPraise] = useState<PraiseTarget | null>(null)
  const [closedInfo, setClosedInfo] = useState<{ gain: number; streak: number } | null>(null)
  const [closing, setClosing] = useState(false)
  const [announce, setAnnounce] = useState('')

  // Поля формы — строки ввода; сервер подтягиваем, если поле сейчас не правят.
  const fromServer = () => ({
    strategyHours: numInput(week.values.strategyHours),
    sleepHours: numInput(week.values.sleepHours),
    win: week.values.win ?? '',
    lesson: week.values.lesson ?? '',
  })
  const [form, setForm] = useState(() => {
    const f = fromServer()
    const r = draft.restored
    if (r) {
      if ('strategyHours' in r) f.strategyHours = numInput(r.strategyHours)
      if ('sleepHours' in r) f.sleepHours = numInput(r.sleepHours)
      if ('win' in r) f.win = r.win ?? ''
      if ('lesson' in r) f.lesson = r.lesson ?? ''
    }
    return f
  })
  const [fieldErr, setFieldErr] = useState<{ strategyHours?: string; sleepHours?: string }>({})
  useEffect(() => {
    setForm(prev => {
      const s = fromServer()
      const next = { ...prev }
      let changed = false
      for (const k of ['strategyHours', 'sleepHours', 'win', 'lesson'] as const) {
        const elId = k === 'strategyHours' ? id.hours : k === 'sleepHours' ? id.sleep : k === 'win' ? id.win : id.lesson
        if (draft.busy(k) || document.activeElement?.id === elId || (k in fieldErr && (fieldErr as any)[k])) continue
        const same = k === 'win' || k === 'lesson' ? prev[k].trim() === s[k].trim() : parseNum(prev[k]) === parseNum(s[k])
        if (!same) { next[k] = s[k]; changed = true }
      }
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week])

  const setNum = (k: 'strategyHours' | 'sleepHours', text: string) => {
    setForm(f => ({ ...f, [k]: text }))
    const n = parseNum(text)
    let err: string | undefined
    if (n != null && Number.isNaN(n)) err = 'Нужно число'
    else if (n != null && (n < 0 || n > LIMIT[k])) err = `От 0 до ${LIMIT[k]}`
    setFieldErr(e => ({ ...e, [k]: err }))
    if (err) return
    draft.queue({ [k]: n } as Patch)
  }
  const stepNum = (k: 'strategyHours' | 'sleepHours', step: number) => {
    const cur = parseNum(form[k])
    const base = cur == null || Number.isNaN(cur) ? 0 : cur
    const v = Math.max(0, Math.min(LIMIT[k], Math.round((base + step) * 2) / 2))
    setNum(k, numInput(v))
  }
  const setText = (k: 'win' | 'lesson', text: string) => {
    setForm(f => ({ ...f, [k]: text }))
    draft.queue({ [k]: text.trim() ? text : null } as Patch, 1200)
  }
  const energy = 'energy' in draft.local ? draft.local.energy ?? null : week.values.energy
  const setEnergy = (n: number) => draft.queue({ energy: energy === n ? null : n }, 300)

  const submitted = week.status === 'submitted'
  const leader = week.leader
  const growth = week.growth
  const hoursNum = parseNum(form.strategyHours)
  const numbersDone = hoursNum != null && !Number.isNaN(hoursNum) && energy != null && parseNum(form.sleepHours) != null
  const reflDone = !!form.win.trim() && !!form.lesson.trim()
  const pendingGain = submitted ? 0 : CEO_XP.recap + ((leader.value ?? 0) >= 70 ? CEO_XP.leader70 : 0)

  const closeWeek = async () => {
    if (fieldErr.strategyHours || fieldErr.sleepHours) { toast.error('Исправьте поля с ошибкой'); return }
    setClosing(true)
    try {
      if (plan.dirty) await plan.saveNow()
      await draft.flush()
      if (draft.hasPending()) throw new Error('offline')
      if (draft.hasFailed()) {
        toast.error(draft.saveErr || 'Последняя правка не сохранилась — исправьте её и закройте неделю ещё раз')
        return
      }
      const res = await ceoApi.submit(week.weekStart)
      draft.apply(res)
      qc.invalidateQueries({ queryKey: gameKeys.ceo })
      qc.invalidateQueries({ queryKey: gameKeys.me })
      qc.invalidateQueries({ queryKey: gameKeys.city })
      const gain = CEO_XP.recap + ((res.leader.value ?? 0) >= 70 ? CEO_XP.leader70 : 0)
      setClosedInfo({ gain, streak: res.streak })
      setAnnounce(`Неделя закрыта: +${gain} опыта`)
    } catch (e: unknown) {
      toast.error(errorText(e, 'Не удалось закрыть неделю. Проверьте связь и попробуйте ещё раз.'))
    } finally {
      setClosing(false)
    }
  }

  const game = gq.data
  const today = week.today
  const todayLabel = `${WEEKDAYS[new Date(`${today}T00:00:00Z`).getUTCDay()]}, ${shortDay(today)}`

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <Banner week={week} game={game} todayLabel={todayLabel}
        steps={[
          ['Ваши цифры', numbersDone, id.hours],
          ['Победа и урок', reflDone, id.win],
          ['Ходы следующей недели', plan.filled === 3, id.slot(0)],
          ['Закрыть неделю', submitted, id.close],
        ]} />

      {week.isFuture && (
        <p role="status" className="card text-sm text-surface-700 dark:text-surface-200">
          Эта неделя ещё не началась — итоги подводятся в её конце. <Link to="/game/week" className={clsx('font-semibold underline underline-offset-2', FOCUS)}>Текущая неделя</Link>
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Что знаете только вы */}
        <Panel title="Что знаете только вы" sub="остальное — из CRM" labelId="wr-you-h"
          aside={<SaveState state={draft.state} />}>
          {draft.saveErr && <p role="alert" className="text-sm text-red-500">{draft.saveErr}</p>}
          <Field icon={<Compass size={16} aria-hidden="true" />} title="Часы на стратегию" titleId="wr-hours-l" sub="индекс руководителя"
            part={leader.parts.find(p => p.key === 'strategyShare')}>
            <Stepper inputId={id.hours} labelId="wr-hours-l" value={form.strategyHours} unit="ч" disabled={week.isFuture}
              onChange={v => setNum('strategyHours', v)} onStep={d => stepNum('strategyHours', d)} step={1}
              lessLabel="Меньше часов на стратегию" moreLabel="Больше часов на стратегию" error={fieldErr.strategyHours} />
            <p className={clsx('text-xs', MUTED)}>
              {week.strategyHoursPlan != null ? `План — ${num(week.strategyHoursPlan)} ч. ` : ''}+{CEO_XP.strategyHour} опыта за час
            </p>
          </Field>

          <Field icon={<Zap size={16} aria-hidden="true" />} title="Энергия" titleId="wr-energy-l" sub="индекс развития"
            part={growth.parts.find(p => p.key === 'energy')}>
            <div role="group" aria-labelledby="wr-energy-l" className="grid max-w-xs grid-cols-5 gap-1.5">
              {[1, 2, 3, 4, 5].map(n => {
                const on = energy === n
                const lit = energy != null && n <= energy
                return (
                  <button key={n} id={`wr-energy-${n}`} type="button" aria-pressed={on} disabled={week.isFuture}
                    aria-label={`Энергия ${n} из 5 — ${ENERGY_WORD[n]}`} onClick={() => setEnergy(n)}
                    className={clsx(
                      'flex min-h-[44px] items-center justify-center rounded-lg border disabled:opacity-50',
                      on ? 'border-amber-400 bg-amber-50 dark:bg-amber-400/15' : 'border-surface-300 hover:border-surface-400 dark:border-surface-600',
                      FOCUS,
                    )}>
                    <Star size={22} aria-hidden="true" className={lit ? 'text-amber-500 dark:text-amber-300' : 'text-surface-400 dark:text-surface-500'}
                      fill={lit ? 'currentColor' : 'none'} />
                  </button>
                )
              })}
            </div>
            <p className={clsx('text-xs', MUTED)}>{energy ? `${energy} из 5 — ${ENERGY_WORD[energy]}` : '1 — на нуле, 5 — полон сил'}</p>
          </Field>

          <Field icon={<Moon size={16} aria-hidden="true" />} title="Сон в среднем за ночь" titleId="wr-sleep-l" sub="индекс развития"
            part={growth.parts.find(p => p.key === 'sleepHours')}>
            <Stepper inputId={id.sleep} labelId="wr-sleep-l" value={form.sleepHours} unit="ч" disabled={week.isFuture}
              onChange={v => setNum('sleepHours', v)} onStep={d => stepNum('sleepHours', d)} step={0.5}
              lessLabel="Меньше сна, на полчаса" moreLabel="Больше сна, на полчаса" error={fieldErr.sleepHours} />
          </Field>

          <Field icon={<BookOpen size={16} aria-hidden="true" />} title="Итоги недели" titleId="wr-refl-l" sub="оба поля — баллы рефлексии"
            part={growth.parts.find(p => p.key === 'reflection')}>
            <div className="flex flex-col gap-1">
              <label htmlFor={id.win} className="label mb-0">Победа недели</label>
              <textarea id={id.win} rows={2} maxLength={TEXT_MAX} value={form.win} disabled={week.isFuture}
                onChange={e => setText('win', e.target.value)} placeholder="Что получилось лучше всего?"
                className="input min-h-[64px] resize-y py-2 text-base sm:text-sm" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={id.lesson} className="label mb-0">Урок недели</label>
              <textarea id={id.lesson} rows={2} maxLength={TEXT_MAX} value={form.lesson} disabled={week.isFuture}
                onChange={e => setText('lesson', e.target.value)} placeholder="Что сделаю иначе?"
                className="input min-h-[64px] resize-y py-2 text-base sm:text-sm" />
            </div>
          </Field>
          <Link to={`/ceo?checkin=1${week.weekStart ? `&week=${week.weekStart}` : ''}`}
            className={clsx('inline-flex min-h-[44px] items-center gap-1 self-start text-[13px] font-semibold text-surface-700 underline-offset-2 hover:underline lg:min-h-[32px] dark:text-surface-200', FOCUS)}>
            Обучение, ментор и цифры из CRM — в полном чек-ине<ArrowRight size={13} aria-hidden="true" />
          </Link>
        </Panel>

        {/* Индексы недели */}
        <Panel title="Индексы недели" sub={submitted ? 'отправлено' : 'пересчитываются после каждого сохранения'} labelId="wr-idx-h">
          <MainMove week={week} energy={energy} form={form} planFilled={plan.filled} submitted={submitted} pendingGain={pendingGain} />
          <Gauge title="Индекс руководителя" index={leader} />
          <Gauge title="Индекс развития" index={growth} />
          {week.warnings.length > 0 && (
            <ul className="flex flex-col gap-1 text-[13px] text-amber-700 dark:text-amber-400">
              {week.warnings.map(w => <li key={w}>{w}</li>)}
            </ul>
          )}
        </Panel>

        {/* Опыт недели */}
        <Panel title="Опыт недели" sub="итоги хода" labelId="wr-xp-h">
          <XpBlock week={week} hours={hoursNum} game={game} gameLoading={gq.isPending} submitted={submitted} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <AttentionBlock portfolio={wq.data?.portfolio} loading={wq.isPending} error={wq.error} onRetry={() => wq.refetch()} />
        <MomentumBlock portfolio={wq.data?.portfolio} loading={wq.isPending} error={wq.error} onRetry={() => wq.refetch()} />
      </div>

      <TeamWeek team={tq.data} loading={tq.isPending} error={tq.error} onRetry={() => tq.refetch()}
        onPraise={p => setPraise(p)} />

      <div className="grid gap-4 lg:grid-cols-3">
        <NextMoves week={week} plan={plan} />
        <CitadelWeek game={game} loading={gq.isPending} error={gq.error} onRetry={() => gq.refetch()} />
        <section aria-labelledby="wr-end-h" className="card flex flex-col gap-3">
          <h2 id="wr-end-h" className="text-base font-semibold text-surface-900 dark:text-surface-50">Конец хода</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {([
              ['Ваши цифры', numbersDone],
              ['Победа и урок', reflDone],
              [`Ходы следующей недели — ${plan.filled} из 3`, plan.filled === 3],
            ] as [string, boolean][]).map(([label, ok]) => (
              <li key={label} className={clsx('flex items-center gap-2', ok ? 'text-surface-900 dark:text-surface-50' : MUTED)}>
                {ok ? <Check size={16} aria-hidden="true" className="text-green-600 dark:text-green-400" /> : <Circle size={16} aria-hidden="true" />}
                {label}<span className="sr-only">{ok ? ' — готово' : ' — ещё нет'}</span>
              </li>
            ))}
          </ul>
          {submitted ? (
            <div className="flex flex-col gap-1.5">
              <button id={id.close} type="button" disabled
                className="flex min-h-[56px] w-full flex-col items-center justify-center rounded-xl border border-green-500/60 bg-green-50 px-4 text-green-800 dark:bg-green-400/10 dark:text-green-300">
                <b className="text-base">Неделя закрыта</b>
                <span className="text-xs">Недель подряд с итогами: {week.streak}</span>
              </button>
              <p className={clsx('text-center text-xs', MUTED)}>
                Отправлено {sentLabel(week.submittedAt, week.weekStart) ? `в ${sentLabel(week.submittedAt, week.weekStart)}` : ''}. Правки сохраняются сами; индексы — по нормам той недели.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <button id={id.close} type="button" onClick={closeWeek} disabled={closing || week.isFuture}
                className={clsx('flex min-h-[56px] w-full flex-col items-center justify-center rounded-xl bg-amber-400 px-4 text-amber-950 hover:bg-amber-300 disabled:opacity-60', FOCUS)}>
                <b className="inline-flex items-center gap-2 text-base">
                  {closing && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}Закрыть неделю
                </b>
                <span className="text-xs">+{pendingGain} опыта · серия станет {week.streak + 1}</span>
              </button>
              <p className={clsx('text-center text-xs', MUTED)}>Отправка фиксирует цифры, индексы и нормы этой недели. Черновик сохраняется сам.</p>
            </div>
          )}
        </section>
      </div>

      <div role="status" aria-live="polite" className="sr-only">{announce}</div>

      <Modal open={!!closedInfo} onClose={() => setClosedInfo(null)} title="Неделя закрыта" size="sm">
        {closedInfo && (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-base font-semibold text-surface-900 dark:text-surface-50">
              +{closedInfo.gain} опыта · {closedInfo.streak} {pluralRu(closedInfo.streak, 'неделя', 'недели', 'недель')} подряд с итогами
            </p>
            <p className="text-surface-700 dark:text-surface-200">
              Индекс руководителя {leader.value == null ? '—' : Math.round(leader.value)} · индекс развития {growth.value == null ? '—' : Math.round(growth.value)}
            </p>
            {game && (
              <div className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2">
                  <b className="text-surface-900 dark:text-surface-50">{game.me.level.title}, ур. {game.me.level.level}</b>
                  <span className={clsx('text-xs tabular-nums', MUTED)}>{game.me.level.into} из {game.me.level.need}</span>
                </span>
                <Bar pct={game.me.level.pct} color="#FBBF24" />
              </div>
            )}
            <p className={clsx('text-xs', MUTED)}>Опыт — это звания и украшения города. Зарплату и KPI игра не меняет.</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setClosedInfo(null)} className={clsx('btn-secondary min-h-[44px]', FOCUS)}>Посмотреть итоги</button>
              <Link to="/game/ceo" className={clsx('btn-primary min-h-[44px]', FOCUS)}>
                <Castle size={16} aria-hidden="true" />В мой город
              </Link>
            </div>
          </div>
        )}
      </Modal>

      <PraiseDialog target={praise} onClose={() => setPraise(null)} />
    </div>
  )
}

// ─── Шапка ──────────────────────────────────────────────────────────────

function Banner({ week, game, todayLabel, steps }: {
  week: CeoWeekView
  game: CeoTownView | undefined
  todayLabel: string
  steps: [string, boolean, string][]
}) {
  const submitted = week.status === 'submitted'
  const prios = week.priorities.slice(0, 3)
  const scene = prios.map(p => `${p.title} — ${p.done ? 'построено' : 'строится'}`).join('; ')
  return (
    <header className="relative overflow-hidden rounded-2xl border border-surface-200 bg-gradient-to-br from-[#1B2333] to-[#121A26] p-4 text-white dark:border-surface-700 sm:p-5">
      <div className="relative z-10 flex flex-col gap-3 lg:max-w-[62%]">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
          <Flag size={14} aria-hidden="true" />Конец хода · кабинет CEO
        </span>
        <h1 className="page-title !text-white">Итоги недели {weekRangeLabel(week.weekStart, week.today)}</h1>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/10 px-2.5"><CalendarDays size={13} aria-hidden="true" />Сегодня {todayLabel}</span>
          <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-amber-400/20 px-2.5 text-amber-200">
            <Flame size={13} aria-hidden="true" />Недель подряд с итогами: {week.streak}{submitted ? '' : ` → станет ${week.streak + 1}`}
          </span>
          <span className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/10 px-2.5"><Clock size={13} aria-hidden="true" />5–10 минут</span>
        </div>
        <ol aria-label="Шаги итогов недели" className="flex flex-wrap gap-x-4 gap-y-2">
          {steps.map(([label, done, target], i) => (
            <li key={label}>
              <button type="button" onClick={() => focusEl(target)}
                className={clsx('inline-flex min-h-[44px] items-center gap-2 rounded-lg pr-2 text-[13px] lg:min-h-[32px]', done ? 'text-white' : 'text-slate-300', FOCUS)}>
                <span aria-hidden="true" className={clsx('flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold', done ? 'bg-green-400 text-green-950' : 'bg-white/15 text-white')}>
                  {done ? <Check size={13} /> : i + 1}
                </span>
                {label}<span className="sr-only">{done ? ' — готово' : ''}</span>
              </button>
            </li>
          ))}
        </ol>
        <Link to="/game/ceo" className={clsx('inline-flex min-h-[44px] items-center gap-1.5 self-start rounded-lg border border-white/25 px-3 text-[13px] font-semibold hover:bg-white/10', FOCUS)}>
          <Castle size={16} aria-hidden="true" />В мой город
        </Link>
      </div>
      {/* Сцена: стройки недели (приоритеты) и вы рядом. */}
      <div role="img" aria-label={scene ? `Ваши стройки недели: ${scene}` : 'Стройки недели: приоритетов нет'}
        className="pointer-events-none absolute bottom-0 right-2 hidden h-[150px] w-[360px] lg:block">
        <div aria-hidden="true" className="relative h-full w-full">
          <svg width="360" height="150" viewBox="0 0 360 150" className="absolute inset-0">
            <path d="M30 120 L180 62 L330 120 L180 178 Z" fill="#1C2533" stroke="rgba(255,255,255,.10)" />
          </svg>
          {prios.map((p, i) => {
            const pos = [[60, 40], [150, 10], [240, 40]][i]
            return (
              <span key={p.id} className="absolute" style={{ left: pos[0], top: pos[1] }}>
                <Building kind={SCENE_KINDS[i]} color={SCENE_COLORS[i]} level={p.done ? 3 : 1} lit night ready={p.done} size={80} label={p.title} />
              </span>
            )
          })}
          {game && (
            <span className="absolute left-[166px] top-[84px]">
              <Npc look={game.me.look} size={40} bob label={game.me.name} />
            </span>
          )}
        </div>
      </div>
    </header>
  )
}

// ─── Мелкие части ───────────────────────────────────────────────────────

function Panel({ title, sub, labelId, aside, children }: { title: string; sub?: string; labelId: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={labelId} className="card flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 id={labelId} className="text-base font-semibold text-surface-900 dark:text-surface-50">{title}</h2>
        {sub && <span className={clsx('text-xs', MUTED)}>{sub}</span>}
        {aside && <span className="ml-auto">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

function SaveState({ state }: { state: 'idle' | 'saving' | 'saved' | 'error' }) {
  return (
    <span role="status" className={clsx('text-xs', state === 'error' ? 'text-red-500' : MUTED)}>
      {state === 'saving' ? 'Сохраняем…' : state === 'saved' ? 'Черновик сохранён' : state === 'error' ? 'Не сохранено' : ''}
    </span>
  )
}

/** «+12 из 25» — сколько поле даёт индексу сейчас (баллы сервера). */
function GainBadge({ part }: { part?: CeoIndexPart }) {
  if (!part) return null
  const full = part.points != null && part.points >= part.weight
  return (
    <span title="Сколько это поле даёт индексу сейчас и максимум"
      className={clsx('shrink-0 rounded-md px-1.5 text-xs font-bold leading-5 tabular-nums',
        full ? 'bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300')}>
      {part.points == null ? 'нет данных' : `+${num(part.points)}`}<span className="font-normal"> из {num(part.weight, 0)}</span>
    </span>
  )
}

function Field({ icon, title, titleId, sub, part, children }: {
  icon: ReactNode
  title: string
  titleId: string
  sub: string
  part?: CeoIndexPart
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2 border-t border-surface-200 pt-3 first:border-t-0 first:pt-0 dark:border-surface-700">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-100 text-surface-700 dark:bg-surface-700 dark:text-surface-200">{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <b id={titleId} className="text-sm text-surface-900 dark:text-surface-50">{title}</b>
          <span className={clsx('text-xs', MUTED)}>{sub}</span>
        </span>
        <GainBadge part={part} />
      </div>
      {children}
    </div>
  )
}

function Stepper({ inputId, labelId, value, unit, onChange, onStep, step, lessLabel, moreLabel, error, disabled }: {
  inputId: string
  labelId: string
  value: string
  unit: string
  onChange: (v: string) => void
  onStep: (d: number) => void
  step: number
  lessLabel: string
  moreLabel: string
  error?: string
  disabled?: boolean
}) {
  const btn = clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-surface-300 text-surface-700 hover:bg-surface-100 disabled:opacity-50 dark:border-surface-600 dark:text-surface-200 dark:hover:bg-surface-700', FOCUS)
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <button type="button" aria-label={lessLabel} onClick={() => onStep(-step)} disabled={disabled} className={btn}><Minus size={16} aria-hidden="true" /></button>
        <input id={inputId} aria-labelledby={labelId} inputMode="decimal" autoComplete="off" value={value} disabled={disabled}
          aria-invalid={!!error} aria-describedby={error ? `${inputId}-err` : undefined}
          onChange={e => onChange(e.target.value)}
          className="input min-h-[44px] w-20 text-center text-base tabular-nums sm:text-sm" />
        <button type="button" aria-label={moreLabel} onClick={() => onStep(step)} disabled={disabled} className={btn}><Plus size={16} aria-hidden="true" /></button>
        <span className={clsx('text-sm', MUTED)}>{unit}</span>
      </div>
      {error && <p id={`${inputId}-err`} role="alert" className="text-xs text-red-500">{error}</p>}
    </div>
  )
}

/** «25 % из 30 %», «2 из 3»; рефлексия — словами (как в кабинете CEO). */
function partValue(p: CeoIndexPart): string {
  if (p.value == null) return 'нет данных'
  if (p.key === 'reflection') return p.value > 0 ? 'заполнена' : 'не заполнена'
  const u = PART_UNIT[p.key] ?? ''
  return `${num(p.value)}${u} из ${num(p.target)}${u}`
}

function Gauge({ title, index }: { title: string; index: CeoIndexResult }) {
  const zone = zoneOf(index.color, index.value)
  // «Было → стало» с момента открытия страницы: видно, что сдвинула ваша правка.
  const start = useRef(index.value)
  const changed = start.current != null && index.value != null && Math.round(start.current) !== Math.round(index.value)
  const hid = useId()
  return (
    <div role="group" aria-labelledby={hid} className="flex flex-col gap-2 rounded-xl border border-surface-200 p-3 dark:border-surface-700">
      <div className="flex items-center gap-3">
        <IndexRing value={index.value} zone={zone} size={84} stroke={8} />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={hid} className="text-sm font-semibold text-surface-900 dark:text-surface-50">
            {title}<span className="sr-only">: {index.value == null ? 'мало данных' : `${Math.round(index.value)} из 100`}</span>
          </h3>
          <ZoneWord zone={zone} />
          {changed && (
            <span aria-live="polite" className="inline-flex w-fit items-center gap-1 rounded-md bg-surface-100 px-1.5 text-xs font-semibold tabular-nums text-surface-800 dark:bg-surface-700 dark:text-surface-100">
              <TrendingUp size={12} aria-hidden="true" />{Math.round(start.current!)} → {Math.round(index.value!)}
            </span>
          )}
        </div>
      </div>
      <ul aria-label="Из чего сложен индекс" className="flex flex-col">
        {index.parts.map(p => (
          <li key={p.key} className="flex items-center gap-2 border-t border-surface-200 py-1.5 text-[13px] first:border-t-0 dark:border-surface-700">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-surface-800 dark:text-surface-100">
                {p.label} <span className={clsx('text-xs', MUTED)}>· {PART_SRC[p.key] ?? 'CRM'}</span>
              </span>
              <span className={clsx('text-xs', MUTED)}>{partValue(p)}</span>
            </span>
            <span className="flex w-20 shrink-0 flex-col items-end gap-1">
              <span className="text-xs tabular-nums text-surface-900 dark:text-surface-50"><b>{p.points == null ? '—' : num(p.points)}</b> из {num(p.weight, 0)}</span>
              <Bar pct={p.ratio == null ? 0 : p.ratio * 100} color={p.ratio == null ? '#64748B' : p.ratio >= 0.7 ? '#4ADE80' : p.ratio >= 0.5 ? '#FBBF24' : '#F87171'} className="w-full" />
            </span>
          </li>
        ))}
      </ul>
      {index.lowData && <p className={clsx('text-xs', MUTED)}>Мало данных: заполнено меньше половины баллов индекса.</p>}
    </div>
  )
}

function MainMove({ week, energy, form, planFilled, submitted, pendingGain }: {
  week: CeoWeekView
  energy: number | null
  form: { strategyHours: string; sleepHours: string; win: string; lesson: string }
  planFilled: number
  submitted: boolean
  pendingGain: number
}) {
  const refl = week.growth.parts.find(p => p.key === 'reflection')
  let text: string
  let target: string | null
  let btn: string
  if (!form.win.trim() || !form.lesson.trim()) {
    text = `Запишите победу и урок недели${refl ? ` — до +${num(refl.weight, 0)} к индексу развития` : ''}`
    target = form.win.trim() ? id.lesson : id.win; btn = 'Записать'
  } else if (energy == null) {
    text = 'Отметьте энергию за неделю — это часть индекса развития'; target = id.energy; btn = 'Отметить'
  } else if (parseNum(form.strategyHours) == null) {
    text = `Впишите часы на стратегию — +${CEO_XP.strategyHour} опыта за час`; target = id.hours; btn = 'Вписать'
  } else if (planFilled < 3) {
    text = `Наметьте три хода следующей недели — сейчас ${planFilled} из 3`; target = id.slot(Math.min(planFilled, 2)); btn = 'Наметить'
  } else if (!submitted) {
    text = `Закройте неделю — +${pendingGain} опыта и серия итогов ${week.streak + 1}`; target = id.close; btn = 'К закрытию'
  } else {
    text = 'Неделя закрыта. Главные ходы недели сделаны.'; target = null; btn = ''
  }
  return (
    <div role="note" aria-label="Главный ход" className="flex flex-col gap-2 rounded-xl border border-amber-400/60 bg-amber-50 p-3 sm:flex-row sm:items-center dark:bg-amber-400/10">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={clsx('text-xs font-semibold', GOLD_TEXT)}>Главный ход</span>
        <span className="text-[13px] text-surface-800 dark:text-surface-100">{text}</span>
      </span>
      {target && (
        <button type="button" onClick={() => focusEl(target!)}
          className={clsx('inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-lg bg-amber-400 px-3 text-[13px] font-bold text-amber-950 hover:bg-amber-300', FOCUS)}>
          {btn}<ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

type XpState = 'got' | 'pending' | 'locked' | 'zero'

function XpBlock({ week, hours, game, gameLoading, submitted }: {
  week: CeoWeekView
  hours: number | null
  game: CeoTownView | undefined
  gameLoading: boolean
  submitted: boolean
}) {
  const v = week.values
  const L = week.leader.value ?? 0
  const doneP = week.priorities.filter(p => p.done)
  const held = v.oneOnOneHeld ?? 0
  const planned = v.oneOnOnePlanned ?? 0
  const deleg = v.delegated ?? 0
  const h = hours != null && !Number.isNaN(hours) ? Math.floor(hours) : 0
  const rows: { key: string; icon: ReactNode; label: string; sub: string; math: string; val: number; st: XpState }[] = [
    { key: 'prio', icon: <Flag size={15} />, label: 'Приоритеты недели', sub: doneP.length ? `«${doneP[0].title}»` : 'пока ни одного', math: `${doneP.length} × ${CEO_XP.priority}`, val: doneP.length * CEO_XP.priority, st: doneP.length ? 'got' : 'zero' },
    { key: 'meet', icon: <MessageCircle size={15} />, label: 'Встречи 1:1', sub: planned > held ? `ещё ${planned - held} в плане` : held ? 'все встречи проведены' : 'встреч нет', math: `${held} × ${CEO_XP.oneOnOne}`, val: held * CEO_XP.oneOnOne, st: held ? 'got' : 'zero' },
    { key: 'deleg', icon: <Users size={15} />, label: 'Делегировано задач', sub: 'из CRM', math: `${deleg} × ${CEO_XP.delegated}`, val: deleg * CEO_XP.delegated, st: deleg ? 'got' : 'zero' },
    { key: 'strat', icon: <Compass size={15} />, label: 'Часы на стратегию', sub: 'по вашим часам слева', math: `${h} × ${CEO_XP.strategyHour}`, val: h * CEO_XP.strategyHour, st: h ? 'got' : 'zero' },
    { key: 'recap', icon: <BookOpen size={15} />, label: 'Итоги недели', sub: submitted ? 'начислено' : 'после «Закрыть неделю»', math: '', val: CEO_XP.recap, st: submitted ? 'got' : 'pending' },
    { key: 'lead', icon: <Star size={15} />, label: 'Индекс руководителя 70+', sub: L >= 70 ? (submitted ? `начислено — индекс ${Math.round(L)}` : `есть: ${Math.round(L)} — при закрытии`) : `сейчас ${Math.round(L)} — не хватает ${Math.ceil(70 - L)}`, math: '', val: CEO_XP.leader70, st: L >= 70 ? (submitted ? 'got' : 'pending') : 'locked' },
  ]
  const got = rows.filter(r => r.st === 'got').reduce((s, r) => s + r.val, 0)
  const pend = rows.filter(r => r.st === 'pending').reduce((s, r) => s + r.val, 0)
  const ST: Record<XpState, { icon: ReactNode; text: string; val: string; tint: string }> = {
    got: { icon: <Check size={14} aria-hidden="true" className="text-green-600 dark:text-green-400" />, text: 'получено', val: 'text-surface-900 dark:text-surface-50', tint: 'bg-green-100 text-green-700 dark:bg-green-400/15 dark:text-green-300' },
    pending: { icon: <Clock size={14} aria-hidden="true" className={GOLD_TEXT} />, text: 'после закрытия недели', val: GOLD_TEXT, tint: 'bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300' },
    locked: { icon: <Lock size={14} aria-hidden="true" className={MUTED} />, text: 'пока не открыто', val: MUTED, tint: 'bg-surface-100 text-surface-500 dark:bg-surface-700 dark:text-surface-400' },
    zero: { icon: <Circle size={10} aria-hidden="true" className={MUTED} />, text: 'на этой неделе нет', val: MUTED, tint: 'bg-surface-100 text-surface-500 dark:bg-surface-700 dark:text-surface-400' },
  }
  const me = game?.me
  const final = got + pend
  return (
    <>
      <ul className="flex flex-col">
        {rows.map(r => {
          const s = ST[r.st]
          return (
            <li key={r.key} className="flex items-center gap-2 border-t border-surface-200 py-1.5 first:border-t-0 dark:border-surface-700">
              <span aria-hidden="true" className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', s.tint)}>{r.icon}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[13px] text-surface-800 dark:text-surface-100">{r.label}</span>
                <span className={clsx('truncate text-xs', r.st === 'pending' ? GOLD_TEXT : MUTED)} title={r.sub}>{r.sub}</span>
              </span>
              {r.math && <span className={clsx('hidden shrink-0 text-xs tabular-nums sm:inline', MUTED)}>{r.math}</span>}
              <span className={clsx('w-12 shrink-0 text-right text-sm font-bold tabular-nums', s.val)}>{r.val && r.st !== 'zero' ? `+${r.val}` : '0'}</span>
              <span className="flex w-4 shrink-0 justify-center">{s.icon}<span className="sr-only">{s.text}</span></span>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-col gap-0.5 rounded-xl bg-surface-50 p-3 dark:bg-surface-900/40">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm text-surface-700 dark:text-surface-200">Итог недели</span>
          <CountNumber value={got} prefix="+" className="text-xl font-bold text-surface-900 dark:text-surface-50" />
          {pend > 0 && <span className={clsx('text-xs font-semibold', GOLD_TEXT)}>→ +{final} после закрытия</span>}
        </span>
        {me && (
          <span className={clsx('text-xs', MUTED)}>
            Прошлая неделя +{me.lastWeekXp} · {final >= me.lastWeekXp ? `эта больше на ${final - me.lastWeekXp}` : `эта меньше на ${me.lastWeekXp - final}`}{submitted ? '' : ' после закрытия'}
          </span>
        )}
      </div>
      {me ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="flex h-11 w-9 shrink-0 items-end justify-center overflow-hidden rounded-lg bg-surface-100 dark:bg-surface-700">
              <Npc look={me.look} size={38} label={me.name} />
            </span>
            <span className="flex min-w-0 flex-col">
              <b className="text-sm text-surface-900 dark:text-surface-50">{me.level.title}, ур. {me.level.level}</b>
              <span className={clsx('text-xs', MUTED)}>
                {me.level.into} из {me.level.need} опыта{me.level.nextTitle ? ` · до звания «${me.level.nextTitle}» ${me.level.levelsToNextTitle} ${pluralRu(me.level.levelsToNextTitle ?? 0, 'уровень', 'уровня', 'уровней')}` : ''}
              </span>
            </span>
          </div>
          <Bar pct={me.level.pct} color="#FBBF24" label={`Уровень ${me.level.level}: ${me.level.into} из ${me.level.need} опыта`} />
        </div>
      ) : gameLoading ? (
        <div className="h-12 animate-pulse rounded-xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-800" />
      ) : null}
      <p className={clsx('text-xs', MUTED)}>Опыт — это звания и украшения города. Зарплату и KPI игра не меняет.</p>
    </>
  )
}

// ─── Портфель: внимание основателя и движение проектов ──────────────────

function PortfolioShell({ id: hid, title, sub, loading, error, onRetry, empty, children }: {
  id: string
  title: string
  sub: string
  loading: boolean
  error: unknown
  onRetry: () => void
  empty: boolean
  children: ReactNode
}) {
  return (
    <section aria-labelledby={hid} className="card flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 id={hid} className="text-base font-semibold text-surface-900 dark:text-surface-50">{title}</h2>
        <span className={clsx('text-xs', MUTED)}>{sub}</span>
        <Link to="/game/world" className={clsx('ml-auto inline-flex min-h-[44px] items-center gap-1 text-[13px] font-semibold text-surface-700 hover:text-surface-900 lg:min-h-[32px] dark:text-surface-200 dark:hover:text-white', FOCUS)}>
          <Globe2 size={14} aria-hidden="true" />Все проекты
        </Link>
      </div>
      {loading
        ? <div aria-busy="true" aria-label="Загрузка" className="h-36 animate-pulse rounded-xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-800" />
        : error
          ? <GameError error={error} fallback="Не удалось загрузить портфель." onRetry={onRetry} />
          : empty
            ? <p className={clsx('text-sm', MUTED)}>Бизнесы ещё не настроены — заведите их на карте «Все проекты».</p>
            : children}
    </section>
  )
}

/** «Куда ушло ваше внимание»: доля ваших действий по бизнесу против цели; без внимания — подсвечено. */
function AttentionBlock({ portfolio, loading, error, onRetry }: {
  portfolio: PortfolioTown[] | undefined
  loading: boolean
  error: unknown
  onRetry: () => void
}) {
  const list = portfolio ?? []
  const share = sharesPct(list.map(t => t.attention.share))
  const target = sharesPct(list.map(t => t.attention.target))
  const missed = list.filter((t, i) => t.attention.points === 0 || share[i] === 0)
  return (
    <PortfolioShell id="wr-att-h" title="Куда ушло ваше внимание" sub="доля ваших действий за неделю против цели"
      loading={!portfolio && loading} error={!portfolio ? error : null} onRetry={onRetry} empty={!!portfolio && list.length === 0}>
      {missed.length > 0 && (
        <p role="note" className="flex items-start gap-1.5 rounded-xl border border-orange-400/60 bg-orange-50 p-2.5 text-[13px] text-orange-900 dark:bg-orange-400/10 dark:text-orange-200">
          <Eye size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          Без вашего внимания на этой неделе: {missed.map(t => t.name).join(', ')}
        </p>
      )}
      <ul className="flex flex-col gap-2.5">
        {list.map((t, i) => {
          const none = t.attention.points === 0 || share[i] === 0
          const low = !none && share[i] < target[i] / 2
          const days = t.attention.daysSince
          return (
            <li key={t.townId}
              className={clsx('flex flex-col gap-1 rounded-xl px-2.5 py-2', none ? 'border border-orange-400/60 bg-orange-50/60 dark:bg-orange-400/5' : 'border border-transparent')}>
              <span className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                <b className="text-surface-900 dark:text-surface-50">{t.name}</b>
                {t.kind === 'agency' && <span className={clsx('text-xs', MUTED)}>основной бизнес</span>}
                <span className="ml-auto tabular-nums">
                  <b className={none ? 'text-orange-700 dark:text-orange-300' : low ? 'text-amber-800 dark:text-amber-300' : 'text-surface-900 dark:text-surface-50'}>{share[i]}%</b>
                  <span className={MUTED}> · цель {target[i]}%</span>
                </span>
              </span>
              <span role="img" aria-label={`${t.name}: ${share[i]}% вашего внимания при цели ${target[i]}%`}
                className="relative block h-2.5 rounded-full bg-surface-200 dark:bg-surface-700">
                <span className="block h-full w-full origin-left rounded-full"
                  style={{ transform: `scaleX(${Math.min(100, share[i]) / 100})`, background: none ? '#FB923C' : low ? '#FBBF24' : '#4ADE80', transition: 'transform .6s cubic-bezier(0.22,1,0.36,1)' }} />
                <span aria-hidden="true" className="absolute -top-0.5 h-3.5 w-0.5 rounded bg-surface-900 dark:bg-surface-50" style={{ left: `calc(${Math.min(100, target[i])}% - 1px)` }} />
              </span>
              <span className={clsx('text-xs', none ? 'font-semibold text-orange-800 dark:text-orange-200' : MUTED)}>
                {none
                  ? (days != null ? `${days} ${pluralRu(days, 'день', 'дня', 'дней')} без вашего внимания` : 'на этой неделе без вашего внимания')
                  : t.attention.text}
              </span>
            </li>
          )
        })}
      </ul>
      <p className={clsx('text-xs', MUTED)}>Внимание — ваши действия в CRM: задача 3 очка, встреча 3, приоритет недели 5, комментарий 1.</p>
    </PortfolioShell>
  )
}

const MOMENTUM: Record<PortfolioTown['momentum']['dir'], { icon: ReactNode; word: string; tone: string }> = {
  up: { icon: <ArrowUpRight size={20} aria-hidden="true" />, word: 'ускоряется', tone: 'bg-green-100 text-green-700 dark:bg-green-400/15 dark:text-green-300' },
  flat: { icon: <ArrowRight size={20} aria-hidden="true" />, word: 'ровно', tone: 'bg-surface-100 text-surface-700 dark:bg-surface-700 dark:text-surface-200' },
  down: { icon: <ArrowDownRight size={20} aria-hidden="true" />, word: 'замедляется', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' },
  stopped: { icon: <Pause size={20} aria-hidden="true" />, word: 'стоит', tone: 'bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300' },
}

/** «Куда двигаются проекты»: стрелка движения, задачи недели против прошлой. */
function MomentumBlock({ portfolio, loading, error, onRetry }: {
  portfolio: PortfolioTown[] | undefined
  loading: boolean
  error: unknown
  onRetry: () => void
}) {
  const list = portfolio ?? []
  return (
    <PortfolioShell id="wr-mom-h" title="Куда двигаются проекты" sub="эта неделя против прошлой"
      loading={!portfolio && loading} error={!portfolio ? error : null} onRetry={onRetry} empty={!!portfolio && list.length === 0}>
      <ul className="flex flex-col">
        {list.map(t => {
          const m = MOMENTUM[t.momentum.dir] ?? MOMENTUM.flat
          const word = t.momentum.dir === 'stopped' && t.momentum.daysIdle > 0
            ? `стоит ${t.momentum.daysIdle} ${pluralRu(t.momentum.daysIdle, 'день', 'дня', 'дней')}`
            : m.word
          return (
            <li key={t.townId} className="flex items-center gap-3 border-t border-surface-200 py-2 first:border-t-0 dark:border-surface-700">
              <span role="img" aria-label={`${t.name}: ${word}`} className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', m.tone)}>{m.icon}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                  <b className="text-surface-900 dark:text-surface-50">{t.name}</b>
                  <span className={clsx('text-xs font-semibold', t.momentum.dir === 'stopped' ? 'text-orange-700 dark:text-orange-300' : t.momentum.dir === 'up' ? 'text-green-700 dark:text-green-400' : MUTED)}>{word}</span>
                </span>
                <span className={clsx('text-xs', MUTED)}>{t.momentum.text}</span>
                {t.milestone && <span className="text-xs text-surface-700 dark:text-surface-200">Веха: {t.milestone}</span>}
              </span>
              <span className="shrink-0 text-right text-xs tabular-nums">
                <b className="text-sm text-surface-900 dark:text-surface-50">{t.momentum.doneWeek}</b>
                <span className={MUTED}> / {t.momentum.doneLastWeek}</span>
                <span className={clsx('block', MUTED)}>задач: эта / прошлая</span>
              </span>
            </li>
          )
        })}
      </ul>
    </PortfolioShell>
  )
}

// ─── Команда за неделю ──────────────────────────────────────────────────

function TeamWeek({ team, loading, error, onRetry, onPraise }: {
  team: TeamView | undefined
  loading: boolean
  error: unknown
  onRetry: () => void
  onPraise: (p: PraiseTarget) => void
}) {
  const body = (() => {
    if (!team) {
      return loading
        ? <div className="h-32 animate-pulse rounded-xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-800" />
        : <GameError error={error} fallback="Не удалось загрузить команду." onRetry={onRetry} />
    }
    const people = team.people
    const grew = people.filter(p => p.weekXp > p.lastWeekXp)
      .sort((a, b) => (b.weekXp - b.lastWeekXp) - (a.weekXp - a.lastWeekXp)).slice(0, 3)
    const help = people.filter(p => p.late > 0 || (p.streak === 0 && p.bestStreak > 0))
      .sort((a, b) => b.late - a.late).slice(0, 4)
    const lates = people.filter(p => (p.crm?.lateMonth ?? 0) > 0).sort((a, b) => (b.crm!.lateMonth - a.crm!.lateMonth))
    const vac = people.filter(p => p.crm?.status === 'vacation')
    const U = team.utilities
    const utilText = [
      U.noLight.length ? `без света (нет ИИ): ${U.noLight.join(', ')}` : null,
      U.noWater.length ? `без воды (нет Telegram): ${U.noWater.join(', ')}` : null,
      U.noGarden.length ? `переработки: ${U.noGarden.join(', ')}` : null,
    ].filter(Boolean).join(' · ') || 'Во всех домах свет, вода и сад в порядке'
    const upN = people.filter(p => p.trend === 'up').length
    return (
      <>
        <p className={clsx('text-xs', MUTED)}>
          Каждый — к себе прошлому, без рейтинга · растут {upN} из {people.length}
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-surface-700 dark:text-surface-200">Выросли к себе</h3>
            {grew.length === 0 ? <p className={clsx('text-sm', MUTED)}>Пока никто не обогнал свою прошлую неделю.</p> : (
              <ul className="grid gap-2 sm:grid-cols-3">
                {grew.map((p, k) => (
                  <li key={p.id} className="flex flex-col gap-2 rounded-xl border border-surface-200 p-2.5 dark:border-surface-700">
                    <div className="flex items-center gap-2">
                      <span aria-hidden="true"><Npc look={p.look} size={38} bob delay={`${(k * 0.4).toFixed(1)}s`} label={p.name} /></span>
                      <span className="flex min-w-0 flex-col">
                        <b className="truncate text-[13px] text-surface-900 dark:text-surface-50">{p.name}</b>
                        <span className="text-xs font-semibold text-green-700 dark:text-green-400">+{p.weekXp - p.lastWeekXp} к прошлой</span>
                      </span>
                    </div>
                    {p.streak > 0 && <span className={clsx('w-fit rounded-md bg-amber-100 px-1.5 text-xs font-semibold leading-5 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300')}>серия {p.streak} дн.</span>}
                    <button type="button" onClick={() => onPraise({ id: p.id, name: p.name, gender: p.gender })} aria-label={`Похвалить: ${p.name}`}
                      className={clsx('inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-amber-400/60 text-xs font-semibold text-amber-800 hover:bg-amber-50 lg:min-h-[36px] dark:text-amber-300 dark:hover:bg-amber-400/10', FOCUS)}>
                      <Star size={13} aria-hidden="true" />Похвалить
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-surface-700 dark:text-surface-200">Серия прервалась, есть просрочки</h3>
            {help.length === 0 ? <p className={clsx('text-sm', MUTED)}>Просрочек нет, серии целы.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {help.map(p => (
                  <li key={p.id} className="flex items-center gap-2 rounded-xl border border-surface-200 p-2.5 dark:border-surface-700">
                    <span aria-hidden="true"><Npc look={p.look} size={34} label={p.name} /></span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b className="truncate text-[13px] text-surface-900 dark:text-surface-50">{p.name}</b>
                      <span className="text-xs text-orange-700 dark:text-orange-300">
                        {p.late > 0 ? `${p.late} ${pluralRu(p.late, 'просрочка', 'просрочки', 'просрочек')}` : `серия прервалась, лучшая — ${p.bestStreak}`}
                      </span>
                    </span>
                    <Link to="/ceo?tab=week" aria-label={`Назначить 1:1: ${p.name}`}
                      className={clsx('inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-surface-300 px-2.5 text-xs font-semibold text-surface-800 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)}>
                      <MessageCircle size={13} aria-hidden="true" />1:1
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div role="group" aria-label="Из CRM за неделю" className="flex flex-col gap-2 rounded-xl bg-surface-50 p-3 text-xs dark:bg-surface-900/40">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-semibold text-surface-700 dark:text-surface-200"><Clock size={13} aria-hidden="true" />Опоздания в месяце</span>
            {lates.length === 0 ? <span className={MUTED}>никто не опаздывал</span> : lates.map(p => (
              <span key={p.id} className="rounded-md bg-white px-1.5 leading-6 text-surface-800 dark:bg-surface-800 dark:text-surface-100">
                {p.name} {p.crm!.lateMonth}{p.crm!.lateNotice ? ` · ${byGender(p.gender, 'предупредил', 'предупредила')}` : ''}
              </span>
            ))}
            {vac.length > 0 && (
              <>
                <span className="ml-2 font-semibold text-surface-700 dark:text-surface-200">В отпуске</span>
                {vac.map(p => <span key={p.id} className="rounded-md bg-white px-1.5 leading-6 text-surface-800 dark:bg-surface-800 dark:text-surface-100">{p.name}</span>)}
              </>
            )}
            <span className={clsx('ml-auto', MUTED)}>решение по штрафу — в «Активности»; игра не штрафует</span>
          </div>
          {team.energy && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 font-semibold text-surface-700 dark:text-surface-200"><Zap size={13} aria-hidden="true" />Энергия команды</span>
              <span className="text-surface-800 dark:text-surface-100">в среднем {Math.round(team.energy.avg)}%</span>
              {team.energy.low.length > 0
                ? <span className="font-semibold text-red-700 dark:text-red-300">на нуле: {team.energy.low.map(x => people.find(p => p.id === x)?.name ?? x).join(', ')}</span>
                : <span className="text-green-700 dark:text-green-400">никто не на нуле</span>}
              <Link to="/game/team?show=lowEnergy" className={clsx('ml-auto inline-flex min-h-[44px] items-center font-semibold text-surface-700 underline-offset-2 hover:underline lg:min-h-[28px] dark:text-surface-200', FOCUS)}>Подробно</Link>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-semibold text-surface-700 dark:text-surface-200"><Sparkles size={13} aria-hidden="true" />Коммуналка команды</span>
            <span className="text-surface-800 dark:text-surface-100">{utilText}</span>
          </div>
        </div>
      </>
    )
  })()
  return (
    <section aria-labelledby="wr-team-h" className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="wr-team-h" className="flex-1 text-base font-semibold text-surface-900 dark:text-surface-50">Команда за неделю</h2>
        <Link to="/game/team" className={clsx('inline-flex min-h-[44px] items-center gap-1 text-[13px] font-semibold text-surface-700 hover:text-surface-900 lg:min-h-[32px] dark:text-surface-200 dark:hover:text-white', FOCUS)}>
          Города команды<ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
      {body}
    </section>
  )
}

// ─── Ходы следующей недели ──────────────────────────────────────────────

function NextMoves({ week, plan }: { week: CeoWeekView; plan: ReturnType<typeof useNextPlan> }) {
  const sugg = useMemo(
    () => week.priorities.filter(p => !p.done && !plan.view.some(t => t.trim() === p.title)).map(p => p.title),
    [week.priorities, plan.view],
  )
  const full = plan.filled >= 3
  return (
    <section aria-labelledby="wr-next-h" className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 id="wr-next-h" className="flex-1 text-base font-semibold text-surface-900 dark:text-surface-50">Ходы следующей недели</h2>
        <span className={clsx('text-xs tabular-nums', MUTED)}>{weekRangeLabel(plan.nextWs, week.today)} · {plan.filled} из 3</span>
      </div>
      {plan.nq.isPending ? (
        <div className="h-36 animate-pulse rounded-xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-800" />
      ) : plan.nq.isError ? (
        <GameError error={plan.nq.error} fallback="Не удалось загрузить план следующей недели." onRetry={() => plan.nq.refetch()} />
      ) : (
        <>
          <p className={clsx('text-xs', MUTED)}>Три главных дела — они станут приоритетами (строителями) следующей недели.</p>
          <ol className="flex flex-col gap-2">
            {plan.view.map((t, i) => (
              <li key={i} className="flex items-center gap-2">
                <span aria-hidden="true" className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold', t.trim() ? 'bg-amber-400 text-amber-950' : 'bg-surface-100 text-surface-600 dark:bg-surface-700 dark:text-surface-300')}>{i + 1}</span>
                <input id={id.slot(i)} type="text" value={t} maxLength={TITLE_MAX} aria-label={`Ход ${i + 1} следующей недели`}
                  placeholder={i === 0 ? 'Самое важное дело недели' : 'Ещё одно главное дело'}
                  onChange={e => plan.setSlot(i, e.target.value)}
                  className="input min-h-[44px] min-w-0 flex-1 text-base sm:text-sm" />
                {t && (
                  <button type="button" onClick={() => plan.setSlot(i, '')} aria-label={`Очистить ход ${i + 1}`}
                    className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-surface-700', FOCUS)}>
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ol>
          {sugg.length > 0 && !full && (
            <div role="group" aria-label="Подсказки: незакрытые приоритеты этой недели" className="flex flex-wrap gap-1.5">
              {sugg.map(s => (
                <button key={s} type="button" onClick={() => plan.fillFirstEmpty(s)} aria-label={`Перенести: ${s}`}
                  className={clsx('inline-flex min-h-[44px] max-w-full items-center gap-1 rounded-lg border border-dashed border-surface-300 px-2.5 text-xs text-surface-700 hover:bg-surface-100 lg:min-h-[32px] dark:border-surface-600 dark:text-surface-200 dark:hover:bg-surface-700', FOCUS)}>
                  <Plus size={13} aria-hidden="true" /><span className="truncate">Перенести: {s}</span>
                </button>
              ))}
            </div>
          )}
          {plan.save.isError && <p role="alert" className="text-xs text-red-500">{errorText(plan.save.error, 'Не удалось сохранить ходы. Проверьте связь и попробуйте ещё раз.')}</p>}
          <button type="button" disabled={!plan.dirty || plan.save.isPending}
            onClick={() => plan.save.mutate(plan.view, { onSuccess: () => toast.success('Ходы следующей недели сохранены') })}
            className={clsx('btn-secondary min-h-[44px] self-start', FOCUS)}>
            {plan.save.isPending && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {plan.dirty ? 'Сохранить ходы' : 'Ходы сохранены'}
          </button>
        </>
      )}
    </section>
  )
}

// ─── Цитадель ───────────────────────────────────────────────────────────

function CitadelWeek({ game, loading, error, onRetry }: { game: CeoTownView | undefined; loading: boolean; error: unknown; onRetry: () => void }) {
  const c = game?.clan.citadel
  return (
    <section aria-labelledby="wr-cit-h" className="card flex flex-col gap-3">
      <h2 id="wr-cit-h" className="flex items-center gap-1.5 text-base font-semibold text-surface-900 dark:text-surface-50">
        <Castle size={17} aria-hidden="true" className={GOLD_TEXT} />Цитадель за неделю
      </h2>
      {!c ? (
        loading
          ? <div className="h-36 animate-pulse rounded-xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-800" />
          : <GameError error={error} fallback="Не удалось загрузить Цитадель." onRetry={onRetry} />
      ) : (
        <>
          <p className="text-sm text-surface-800 dark:text-surface-100">
            Ур. {c.level} «{c.name}»{c.nextLevel != null ? ` → ур. ${c.nextLevel} «${c.nextName}»` : ' — максимум'}
          </p>
          {c.fund && (
            <div className="flex flex-col gap-1">
              <span className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="text-surface-700 dark:text-surface-200">{c.fund.accountName}</span>
                <span className="tabular-nums"><b className="text-surface-900 dark:text-surface-50">{money(c.fund.saved)}</b> <span className={MUTED}>из {money(c.fund.need)}</span></span>
              </span>
              <Bar pct={c.fund.need ? (c.fund.saved / c.fund.need) * 100 : 0} color="#FBBF24"
                label={`Фонд: ${money(c.fund.saved)} из ${money(c.fund.need)}`} />
              {c.fund.etaPlan && <span className={clsx('text-xs', MUTED)}>{c.fund.etaPlan}</span>}
            </div>
          )}
          {c.req.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {c.req.map(r => (
                <li key={r.key} className="flex flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-surface-800 dark:text-surface-100">{r.name}</span>
                    <span className={clsx('tabular-nums', MUTED)}>{r.pct}% · {r.etaText}</span>
                  </span>
                  <Bar pct={r.pct} color={r.key === 'gold' ? '#FBBF24' : r.key === 'bricks' ? '#F08A6C' : '#A78BFA'} />
                </li>
              ))}
            </ul>
          )}
          <p className={clsx('text-xs', MUTED)}>
            {c.ready ? 'Требования выполнены — Цитадель можно улучшить в главном городе.' : c.bottleneck ? `Узкое место — ${c.bottleneck.toLowerCase()}. ${c.etaText}` : c.etaText}
          </p>
          {!c.configured && <p className="text-xs text-amber-700 dark:text-amber-400">Счёт фонда не выбран — выберите его в настройках игры.</p>}
          <Link to="/game/city" className={clsx('inline-flex min-h-[44px] items-center gap-1 self-start text-[13px] font-semibold text-surface-700 hover:text-surface-900 lg:min-h-[32px] dark:text-surface-200 dark:hover:text-white', FOCUS)}>
            Открыть главный город<ArrowRight size={13} aria-hidden="true" />
          </Link>
        </>
      )}
    </section>
  )
}
