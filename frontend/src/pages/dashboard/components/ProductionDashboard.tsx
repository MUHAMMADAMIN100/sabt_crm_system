// Кабинет производства — видеограф и монтажёр-дизайнер (до 18.11.2026 —
// три роли: видеограф, монтажёр, дизайнер).
//
// Один компонент на все роли намеренно: показываем не «задачи роли», а то,
// что назначено ЛИЧНО человеку (content_plan_items.assigneeId). Поэтому
// «Видеограф / Монтажёр» второй ролью видит и съёмки, и монтаж в одном
// списке — ярлык у каждой карточки свой, и разделять кабинеты не нужно.
//
// Строение повторяет кабинет СММ-специалиста: цифры дня, мини-месяц,
// модальное окно дня, просрочка. Но ячейка календаря другая: у этих людей
// задача всегда одного вида, и точки по ТИПАМ ничего не говорят. Вместо них
// точки-прогресс — одна на задачу: зелёная сделана, цвет роли в работе,
// красный контур просрочена. Видно и объём дня, и сколько уже закрыто.
import { useMemo, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import {
  startOfMonth, endOfMonth, eachDayOfInterval, getDay, isToday,
  addMonths, format, subDays, differenceInCalendarDays,
} from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  Camera, Scissors, Palette, Film, Image as ImageIcon,
  ChevronLeft, ChevronRight, AlertTriangle, X, Plus,
} from 'lucide-react'
import clsx from 'clsx'
import toast from 'react-hot-toast'
import { contentPlanApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { TaskPanel, TaskRow } from './SmmSpecialistDashboard'
import { useOwnTasks, OwnDayTasks, OwnMark, OwnPopover, OwnBox, CellLines, CellPlus, CellBadge, ownLines, type CellLine } from './OwnTasks'
import { useHistoryOverlay } from '@/lib/navMemory'

const dk = (d: Date) => format(d, 'yyyy-MM-dd')
const WEEK = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']

type Item = {
  id: string; projectId: string; projectName: string
  stage: 'shoot' | 'edit' | 'design' | null
  topic: string | null; status: string; date: string
  time: string | null; durationMin: number | null
  contentType?: string | null
  parentId: string | null; parentTopic: string | null; parentType: string | null
  parentDate: string | null; scriptText: string | null
  caption?: string | null; fileLink?: string | null
  assigneeId?: string | null; assigneeName?: string | null
  /** Только у монтажа: съёмка этого рилса — снята ли, на какой день стоит. */
  shoot?: { done: boolean; date: string | null; doneAt: string | null } | null
}

/** Карточка → событие календаря, каким его ждёт панель задачи из кабинета
 *  СММ. Панель одна на оба кабинета, чтобы дизайнер видел то же, что и
 *  специалист: описание, подпись, файл, историю. */
function toEvent(it: Item) {
  return {
    id: it.id, itemId: it.id,
    kind: it.stage ? 'shoot' : 'publication',
    prepStage: it.stage, parentKind: it.parentType,
    contentType: it.contentType === 'reel' ? 'reel' : 'design',
    title: it.parentTopic, topic: it.topic,
    projectId: it.projectId, projectName: it.projectName,
    date: it.date, time: it.time, durationMin: it.durationMin, reelDate: it.parentDate,
    status: it.status, scriptText: it.scriptText, caption: it.caption ?? null, fileLink: it.fileLink ?? null,
  }
}

/** Ярлык, иконка и цвет по этапу. Карточка без этапа — это публикация,
 *  назначенная лично (пока такого не бывает, но пусть не ломается). */
// rgb — для тепловой заливки ячейки (насыщенность считается от числа задач,
// поэтому цвет задаётся инлайном, а не классом).
const STAGE = {
  shoot:  { label: 'Съёмка', Icon: Camera,   cls: 'text-lime-600 dark:text-lime-400 bg-lime-500/12',          rgb: '132,204,22' },
  edit:   { label: 'Монтаж', Icon: Scissors, cls: 'text-violet-500 dark:text-violet-400 bg-violet-500/12',    rgb: '139,92,246' },
  design: { label: 'Дизайн', Icon: Palette,  cls: 'text-fuchsia-500 dark:text-fuchsia-400 bg-fuchsia-500/12', rgb: '217,70,239' },
} as const

type Meta = { label: string; Icon: any; cls: string; rgb: string }
function meta(it: Item): Meta {
  if (it.stage && STAGE[it.stage]) return STAGE[it.stage]
  return it.contentType === 'reel'
    ? { label: 'Рилс', Icon: Film, cls: 'text-blue-500 dark:text-blue-400 bg-blue-500/12', rgb: '59,130,246' }
    : { label: 'Макет', Icon: ImageIcon, cls: 'text-amber-500 dark:text-amber-400 bg-amber-500/12', rgb: '245,158,11' }
}

/** Название: у карточки подготовки оно у родителя («Reels #4»), у своей — своё. */
const titleOf = (it: Item) =>
  (it.parentTopic && it.parentTopic.trim()) || (it.topic && it.topic.trim()) || 'Без названия'
const isDone = (it: Item) => it.status === 'published'

/** «сегодня», «вчера», «завтра» или «12 окт». */
const dayWord = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`)
  const diff = differenceInCalendarDays(d, new Date())
  return diff === 0 ? 'сегодня' : diff === 1 ? 'завтра' : diff === -1 ? 'вчера' : format(d, 'd MMM', { locale: ru })
}
/** Монтаж ждёт съёмку: 1 — рилс ещё не снят (такие задачи идут ниже снятых). */
const waitsShoot = (it: Item) => (it.stage === 'edit' && it.shoot && !it.shoot.done ? 1 : 0)
/** Пометка на задаче монтажа (вариант 2, решение владельца 11.10.2026):
 *  монтажёр видит, снят ли рилс, — монтаж из умного календаря убран, и
 *  передача «видеограф → монтажёр» живёт здесь. */
function shootNote(it: Item) {
  if (it.stage !== 'edit' || !it.shoot || isDone(it)) return null
  const s = it.shoot
  return s.done ? (
    <span className="inline-block px-2 py-0.5 rounded-md text-[11.5px] font-semibold bg-green-500/15 text-green-700 dark:text-green-400">
      Снято{s.doneAt ? ` ${dayWord(s.doneAt)}` : ''} — можно монтировать
    </span>
  ) : (
    <span className="inline-block px-2 py-0.5 rounded-md text-[11.5px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400">
      Ещё не снято{s.date ? ` · съёмка ${dayWord(s.date)}` : ''}
    </span>
  )
}
const isCancelled = (it: Item) => it.status === 'cancelled'

/** Съёмки одного проекта в один день и в одно время — один выезд
 *  (09.11.2026): в окне дня и в клетке это одна строка, и одна галочка
 *  закрывает все. Остальные карточки идут как были, по одной. Порядок —
 *  как во входе: группа стоит на месте своей первой съёмки. */
function groupShoots(list: Item[]): Item[][] {
  const out: Item[][] = []
  const byKey = new Map<string, Item[]>()
  for (const it of list) {
    if (it.stage !== 'shoot' || isCancelled(it)) { out.push([it]); continue }
    const key = `${it.projectId}|${it.date}|${it.time || ''}`
    const g = byKey.get(key)
    if (g) g.push(it)
    else { const ng = [it]; byKey.set(key, ng); out.push(ng) }
  }
  return out
}
const groupTitle = (g: Item[]) => g.length === 1 ? titleOf(g[0])
  : `${g.length} ${plural(g.length, 'рилс', 'рилса', 'рилсов')}: ${g.map(titleOf).join(', ')}`

function plural(n: number, one: string, few: string, many: string) {
  const d = n % 10, h = n % 100
  if (d === 1 && h !== 11) return one
  if (d >= 2 && d <= 4 && (h < 10 || h >= 20)) return few
  return many
}

export default function ProductionDashboard() {
  const user = useAuthStore(s => s.user)
  const qc = useQueryClient()
  const [cursor, setCursor] = useState(() => new Date())
  const [sel, setSel] = useState(() => new Date())
  const [openId, setOpenId] = useState<string | null>(null)
  // День открывается модальным окном — на телефоне снизу, на компьютере по
  // центру, как в кабинете СММ-специалиста. Раньше на компьютере вместо окна
  // был список под календарём; владелец попросил сделать у всех одинаково
  // (12.10.2026).
  const [dayOpen, setDayOpen] = useState(false)
  // Escape закрывает окно дня; если поверх открыта панель задачи — сначала её
  // (панель слушает клавишу сама). Страница под окном не листается.
  useEffect(() => {
    if (!dayOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !openId) setDayOpen(false) }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [dayOpen, openId])
  // Просрочка, закрытая в этой сессии: строка не исчезает, а остаётся
  // зачёркнутой — так видно, что именно сделал, и можно снять отметку,
  // если промахнулся. После перезагрузки страницы сделанное уходит из блока.
  const [keep, setKeep] = useState<Set<string>>(() => new Set())

  const from = dk(startOfMonth(cursor))
  const to = dk(endOfMonth(cursor))
  const selKey = dk(sel)
  const todayKey = dk(new Date())
  // Свои задачи сотрудника — ставит себе сам, прямо в дне календаря.
  const own = useOwnTasks(todayKey)
  // Окошко своих задач у клетки дня (компьютер) и курсор в строке ввода,
  // когда день открыт кнопкой «+ Своя задача» (телефон).
  const [ownPop, setOwnPop] = useState<{ day: string; el: HTMLElement } | null>(null)
  const [ownFocus, setOwnFocus] = useState(false)
  // Закрываем оба слоя разом: панель задачи открыта поверх окна дня и без
  // него остаётся висеть без списка, из которого её открыли.
  const closeDay = () => { setDayOpen(false); setOpenId(null); setOwnFocus(false) }

  // «Назад» закрывает окно дня и панель задачи (08.11.2026). Ушли из окна
  // дальше (в проект, в задачу) — при возврате оно снова открыто на том же дне.
  useHistoryOverlay('day', dayOpen ? dk(sel) : null, v => {
    if (v) { const d = new Date(`${v}T00:00:00`); setSel(d); setCursor(d); setDayOpen(true) }
    else { setDayOpen(false); setOwnFocus(false) }
  })
  useHistoryOverlay('task', openId, v => setOpenId(v))
  const addOwnToday = (ev: { currentTarget: HTMLElement }) => {
    const now = new Date()
    setCursor(now); setSel(now)
    if (window.matchMedia('(max-width: 639px)').matches) { setOwnFocus(true); setDayOpen(true); return }
    // Окошко — прямо под нажатой кнопкой, а не у клетки на другом конце экрана.
    setOwnPop({ day: dk(now), el: ev.currentTarget })
  }

  // Основного видеографа назначает руководитель видеографии (основатель и
  // админ — запасной ключ). Передать же СВОЮ съёмку может сам исполнитель:
  // ради этого всё и затевалось — основной отдаёт напарнику то, что не
  // успевает. Оба правила проверяются и на сервере.
  const canManage = ['admin', 'founder']
    .some(r => r === user?.role || r === user?.secondaryRole)
  const isVideo = ['videographer']
    .some(r => r === user?.role || r === user?.secondaryRole)
  const { data: assignees } = useQuery({
    queryKey: ['shoot-assignees'],
    queryFn: () => contentPlanApi.shootAssignees(),
    enabled: canManage || isVideo,
    staleTime: 5 * 60_000,
  })
  const candidates = (assignees?.candidates ?? []) as { id: string; name: string; avatar?: string | null }[]
  const defaultVideographerId: string | null = assignees?.defaultId ?? null
  /** Съёмку передаёт её исполнитель или тот, кто распоряжается съёмками. */
  const canGiveItem = (it: Item) => it.stage === 'shoot' && (canManage || it.assigneeId === user?.id)

  // Смена месяца не обнуляет экран (08.11.2026): пока грузится новый месяц,
  // держим прошлый, а календарь бледнеет и не нажимается — чтобы не отметить
  // задачу по ещё не пришедшему месяцу.
  const { data, isPlaceholderData: stale, isLoading, isError } = useQuery({
    queryKey: ['my-work', from, to],
    queryFn: () => contentPlanApi.myWork(from, to),
    placeholderData: keepPreviousData,
  })
  // Наведение на стрелку — соседний месяц грузим заранее: к нажатию он готов.
  const prefetchMonth = (n: number) => {
    const c = addMonths(cursor, n)
    const f = dk(startOfMonth(c)), t = dk(endOfMonth(c))
    qc.prefetchQuery({ queryKey: ['my-work', f, t], queryFn: () => contentPlanApi.myWork(f, t) })
  }
  // Просрочку ищем шире месяца: задача могла повиснуть в прошлом.
  const overdueFrom = useMemo(() => dk(subDays(new Date(), 90)), [])
  const { data: pastData, isLoading: pastLoading, isError: pastError } = useQuery({
    queryKey: ['my-work-overdue', overdueFrom, todayKey],
    queryFn: () => contentPlanApi.myWork(overdueFrom, todayKey),
  })
  // Пока задачи не пришли или не загрузились, «всё в срок» и «задач нет» не
  // пишем (27.11.2026): без связи кабинет выглядел так, будто работы нет.
  const loadFailed = isError && !data
  const overdueUnknown = !pastData && (pastLoading || pastError)

  const items: Item[] = data?.items ?? []
  const byDay = useMemo(() => {
    const m: Record<string, Item[]> = {}
    for (const it of items) if (it.date) (m[it.date] ||= []).push(it)
    return m
  }, [items])

  const overdue = useMemo(() => {
    const list = (pastData?.items ?? []) as Item[]
    return list
      .filter(it => it.date && it.date < todayKey && (!isDone(it) || keep.has(it.id)) && !isCancelled(it))
      .sort((a, b) => a.date.localeCompare(b.date) || a.projectName.localeCompare(b.projectName, 'ru') || a.id.localeCompare(b.id))
  }, [pastData, todayKey, keep])
  // В счётчике и на календаре — только несделанное; закрытое в этой сессии
  // считаем отдельно для строки «сегодня закрыто N».
  const overdueOpen = useMemo(() => overdue.filter(it => !isDone(it)), [overdue])
  const closedToday = overdue.length - overdueOpen.length
  const overdueByDay = useMemo(() => {
    const m: Record<string, number> = {}
    for (const it of overdueOpen) m[it.date] = (m[it.date] || 0) + 1
    return m
  }, [overdueOpen])

  const todayItems = byDay[todayKey] || []
  // Свои задачи считаем вместе с производственными: день у человека один.
  const ownToday = own.of(todayKey)
  const ownTodayLeft = ownToday.filter(t => !t.done).length
  // Съёмки одного проекта за день считаем одной задачей — как в списке дня.
  const todayGroups = groupShoots(todayItems)
  const todayLeft = todayGroups.filter(g => g.some(it => !isDone(it) && !isCancelled(it))).length + ownTodayLeft
  // Отменённые в счёт не идут: это не работа на день (27.11.2026).
  const todayTotal = todayGroups.filter(g => g.some(it => !isCancelled(it))).length + ownToday.length
  const monthDone = items.filter(isDone).length

  // Оптимистичные мутации: галочка и перенос меняют кэш СРАЗУ, сервер
  // догоняет. Раньше интерфейс ждал сохранение и полную перезагрузку двух
  // списков — с задержкой до Railway это выглядело как «ничего не нажалось».
  const KEY_MONTH = ['my-work', from, to] as const
  const KEY_OVER = ['my-work-overdue', overdueFrom, todayKey] as const
  const snapshot = async () => {
    await qc.cancelQueries({ queryKey: ['my-work'] })
    await qc.cancelQueries({ queryKey: ['my-work-overdue'] })
    return { month: qc.getQueryData<any>(KEY_MONTH), over: qc.getQueryData<any>(KEY_OVER) }
  }
  const patchItem = (id: string, fn: (it: Item) => Item) => {
    const patch = (old: any) => old ? { ...old, items: (old.items || []).map((it: Item) => it.id === id ? fn(it) : it) } : old
    qc.setQueryData<any>(KEY_MONTH, patch)
    qc.setQueryData<any>(KEY_OVER, patch)
  }
  const rollback = (ctx: any) => {
    if (ctx?.month) qc.setQueryData(KEY_MONTH, ctx.month)
    if (ctx?.over) qc.setQueryData(KEY_OVER, ctx.over)
  }
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['my-work'] })
    qc.invalidateQueries({ queryKey: ['my-work-overdue'] })
  }
  // Сервер отказал — говорим почему (27.11.2026): раньше отметка или перенос
  // молча возвращались назад, и это выглядело как «ничего не нажалось».
  // Текст сервера берём только у отказа по правилам (400/403/404) — при сбое
  // он технический. Один id — пачка отказов (выезд на несколько рилсов) даёт
  // одно сообщение.
  const failed = (e: any, fallback: string) => {
    const st = e?.response?.status
    const m = e?.response?.data?.message
    const refused = (st === 400 || st === 403 || st === 404) && typeof m === 'string' && !!m.trim()
    toast.error(refused ? m : fallback, { id: 'my-work-error' })
  }
  const toggle = useMutation({
    mutationFn: (v: { id: string; done: boolean }) => contentPlanApi.myWorkUpdate(v.id, { done: v.done }),
    onMutate: async (v) => {
      const ctx = await snapshot()
      patchItem(v.id, it => ({ ...it, status: v.done ? 'published' : 'planned' }))
      return ctx
    },
    onError: (e, _v, ctx) => { rollback(ctx); failed(e, 'Отметка не сохранилась — попробуйте ещё раз') },
    onSettled: refresh,
  })
  const setDefault = useMutation({
    mutationFn: (uid: string | null) => contentPlanApi.setDefaultVideographer(uid),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['shoot-assignees'] }); refresh() },
    onError: e => failed(e, 'Не удалось сохранить основного видеографа'),
  })
  // Передача съёмки: карточка уходит из моего кабинета — убираем её из
  // списков сразу, не дожидаясь ответа.
  const give = useMutation({
    mutationFn: (v: { id: string; userId: string | null }) => contentPlanApi.reassignShoot(v.id, v.userId),
    onMutate: async (v) => {
      const ctx = await snapshot()
      if (v.userId !== user?.id) {
        const drop = (old: any) => old ? { ...old, items: (old.items || []).filter((it: Item) => it.id !== v.id) } : old
        qc.setQueryData<any>(KEY_MONTH, drop)
        qc.setQueryData<any>(KEY_OVER, drop)
      }
      return ctx
    },
    // Карточка исчезает из кабинета — подтверждаем словами, что она ушла, а не пропала.
    onSuccess: (_d, v) => { if (v.userId !== user?.id) toast.success('Съёмка передана') },
    onError: (e, _v, ctx) => { rollback(ctx); failed(e, 'Не удалось передать съёмку') },
    onSettled: refresh,
  })
  const move = useMutation({
    mutationFn: (v: { id: string; date: string }) => contentPlanApi.myWorkUpdate(v.id, { date: v.date }),
    onMutate: async (v) => {
      const ctx = await snapshot()
      patchItem(v.id, it => ({ ...it, date: v.date, status: 'planned' }))
      return ctx
    },
    onError: (e, _v, ctx) => { rollback(ctx); failed(e, 'Не удалось перенести задачу') },
    onSettled: refresh,
  })

  const days = eachDayOfInterval({ start: startOfMonth(cursor), end: endOfMonth(cursor) })
  const pad = (getDay(startOfMonth(cursor)) + 6) % 7
  const goMonth = (n: number) => setCursor(c => addMonths(c, n))
  // Порядок строго детерминирован: время → проект → название → id. Без
  // этого после отметки строки менялись местами — сервер отдавал задачи
  // одной даты в том порядке, в каком они лежат в базе, а он плавает.
  // Окно переноса исполнителя: от сегодня до дня выхода публикации.
  const windowOf = (it: Item) => ({ min: todayKey, max: it.parentDate })
  const selItems = (byDay[selKey] || []).slice().sort((a, b) =>
    waitsShoot(a) - waitsShoot(b)                       // снятые рилсы — первыми
    || (a.time || '99').localeCompare(b.time || '99')
    || a.projectName.localeCompare(b.projectName, 'ru')
    || titleOf(a).localeCompare(titleOf(b), 'ru')
    || a.id.localeCompare(b.id))
  // Панель листает стрелками тот список, из которого её открыли: день или просрочку.
  const navList: Item[] = dayOpen ? selItems : overdue
  const openIdx = openId ? navList.findIndex(it => it.id === openId) : -1
  const ownSel = own.of(selKey)
  // Строки клетки на компьютере (решение владельца 11.10.2026): задачи дня
  // названиями — съёмка, монтаж, дизайн — и следом свои задачи.
  const cellLines = (key: string): CellLine[] => {
    const prod = groupShoots((byDay[key] || [])
      .filter(it => !isCancelled(it))
      .sort((a, b) => (a.time || '99').localeCompare(b.time || '99')
        || a.projectName.localeCompare(b.projectName, 'ru') || a.id.localeCompare(b.id)))
      .map((g): CellLine => {
        const it = g[0]
        return {
          key: it.id,
          kind: it.stage || (it.contentType === 'reel' ? 'reel' : 'maket'),
          proj: it.projectName,
          text: g.length > 1 ? `${g.length} ${plural(g.length, 'рилс', 'рилса', 'рилсов')}` : titleOf(it),
          state: g.every(isDone) ? 'done' : it.date < todayKey ? 'late' : 'open',
        }
      })
    return [...prod, ...ownLines(own.of(key))]
  }
  // Подсказка под календарём — только те метки, что есть в этом месяце.
  const legendKinds = (['shoot', 'edit', 'design'] as const).filter(k => items.some(it => it.stage === k))
  const KIND_LABEL = { shoot: 'съёмка', edit: 'монтаж', design: 'дизайн' } as const
  const selGroups = groupShoots(selItems)
  const selDoneN = selGroups.filter(g => g.every(isDone)).length + ownSel.filter(t => t.done).length
  const selTotalN = selGroups.filter(g => g.some(it => !isCancelled(it))).length + ownSel.length
  const openItem = openIdx >= 0 ? navList[openIdx] : null

  return (
    <div className="space-y-4">
      {/* Сводка дня */}
      <div className={clsx('card transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-lg font-bold">Сегодня</h1>
            <p className="text-[12.5px] text-surface-500 dark:text-surface-400">
              {isLoading ? 'Загружаем задачи…'
                : loadFailed ? 'Задачи не загрузились — проверьте интернет и обновите страницу'
                : todayLeft > 0
                ? `Осталось: ${todayLeft} ${plural(todayLeft, 'задача', 'задачи', 'задач')}${ownTodayLeft > 0 ? `, из них своих — ${ownTodayLeft}` : ''}`
                : todayTotal > 0 ? 'Всё на сегодня сделано' : 'На сегодня задач нет'}
            </p>
          </div>
          {/* На телефоне три плитки в ряд — в два ряда третья стояла одна. */}
          <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            <Tile value={overdueUnknown ? '—' : String(overdueOpen.length)}
              label={overdueOpen.length > 0 || overdueUnknown ? 'просрочено' : 'просрочено · всё в срок'}
              tone={overdueUnknown ? undefined : overdueOpen.length > 0 ? 'bad' : 'ok'} />
            <Tile value={String(monthDone)} label={`сдано за ${format(cursor, 'LLLL', { locale: ru })}`} tone={monthDone > 0 ? 'ok' : undefined} />
            <Tile value={String(todayTotal)} label="задач сегодня" />
          </div>
        </div>
      </div>

      {/* Кто отвечает за съёмки по умолчанию. Видит только тот, кто ими
          распоряжается; смена сразу переносит будущие незакрытые съёмки. */}
      {canManage && candidates.length > 0 && (
        <div className="card flex flex-wrap items-center gap-2.5 py-2.5">
          <span className="text-[12.5px] text-surface-500 dark:text-surface-400">Съёмки по умолчанию на</span>
          <select
            value={defaultVideographerId ?? ''}
            onChange={e => setDefault.mutate(e.target.value || null)}
            disabled={setDefault.isPending}
            className="input py-1 px-2 text-sm font-semibold min-h-0 w-auto"
          >
            <option value="">— не выбран —</option>
            {candidates.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <span className="text-[11.5px] text-surface-400 dark:text-surface-500">
            {setDefault.isPending ? 'сохраняем…'
              : setDefault.data?.moved
                ? `перенесено съёмок: ${setDefault.data.moved}`
                : 'новые съёмки закрепляются за ним; он передаёт, если не успевает'}
          </span>
        </div>
      )}

      {/* Мини-месяц */}
      <div className="card">
        {/* На телефоне месяц со стрелками — слева: по центру правая стрелка
            уходила под кнопку «+» (320 px). */}
        <div className="relative flex items-center justify-start sm:justify-center gap-2 sm:gap-4 mb-3">
          <button type="button" onClick={() => goMonth(-1)} onPointerEnter={() => prefetchMonth(-1)} onFocus={() => prefetchMonth(-1)} title="Прошлый месяц" aria-label="Прошлый месяц" className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 hover:bg-surface-200 dark:hover:bg-surface-700 flex items-center justify-center"><ChevronLeft size={16} /></button>
          <b className="text-sm font-bold capitalize min-w-[110px] sm:min-w-[130px] text-center">{format(cursor, 'LLLL yyyy', { locale: ru })}</b>
          <button type="button" onClick={() => goMonth(1)} onPointerEnter={() => prefetchMonth(1)} onFocus={() => prefetchMonth(1)} title="Следующий месяц" aria-label="Следующий месяц" className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 hover:bg-surface-200 dark:hover:bg-surface-700 flex items-center justify-center"><ChevronRight size={16} /></button>
          {/* Своя задача на сегодня — в одно нажатие, не открывая день вручную. */}
          <button type="button" onClick={addOwnToday} title="Поставить себе задачу на сегодня" aria-label="Своя задача на сегодня"
            className="absolute right-0 top-0 h-9 sm:h-8 min-w-[36px] justify-center px-2 sm:px-3 rounded-lg border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/40 text-[12.5px] font-bold flex items-center gap-1.5">
            <Plus size={15} /><span className="hidden sm:inline">Своя задача</span>
          </button>
        </div>
        <div className={clsx('grid grid-cols-7 gap-1.5 transition-opacity', stale && 'opacity-60 pointer-events-none')} aria-busy={stale}>
          {WEEK.map(w => <div key={w} className="text-center text-[9.5px] font-bold uppercase text-surface-400 dark:text-surface-500 pb-1">{w}</div>)}
          {Array.from({ length: pad }).map((_, i) => <div key={`p${i}`} />)}
          {days.map(d => {
            const key = dk(d)
            const list = byDay[key] || []
            const late = overdueByDay[key] || 0
            const t = isToday(d)
            // Отменённые в точках не показываем — это не работа на день.
            const dots = list.filter(it => !isCancelled(it))
            const MAX_DOTS = 8
            // Свои задачи — кружком, чтобы не путать с квадратами производства.
            const ownDots = own.of(key)
            const openDay = () => { setSel(d); setOwnFocus(false); setDayOpen(true) }
            // Клетка — не <button>: внутри неё своя кнопка «+», а кнопку в
            // кнопку вкладывать нельзя.
            return (
              <div
                key={key}
                role="button"
                tabIndex={0}
                data-own-cell={key}
                onClick={openDay}
                onKeyDown={ev => {
                  if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openDay() }
                }}
                className={clsx(
                  'group min-h-[58px] sm:min-h-[104px] rounded-xl border p-1.5 flex flex-col sm:gap-1 text-left transition cursor-pointer bg-surface-50 dark:bg-surface-800/40',
                  // Сегодня — рамка с ореолом; выбранный день не подсвечиваем: его
                  // показывает открытое окно.
                  t ? 'border-primary-500 ring-[3px] ring-primary-500/20'
                    : late > 0 ? 'border-red-300 dark:border-red-800/70'
                    : 'border-surface-100 dark:border-surface-700/60 hover:border-surface-300 dark:hover:border-surface-600',
                )}
              >
                <span className="flex items-center justify-between leading-none">
                  <span className="flex items-center gap-1">
                    {key >= todayKey && (
                      <CellPlus today={t} label={`Поставить себе задачу на ${format(d, 'd MMMM', { locale: ru })}`}
                        onClick={ev => setOwnPop({ day: key, el: ev.currentTarget })} />
                    )}
                  </span>
                  <span className={clsx('text-[11px] font-bold', t ? 'text-primary-600 dark:text-primary-400' : 'text-surface-400 dark:text-surface-500')}>{format(d, 'd')}</span>
                </span>
                {/* Компьютер: задачи дня и свои задачи — названиями. */}
                <CellLines lines={cellLines(key)} />
                {/* Точки-прогресс: одна на задачу. Цвет роли — в работе, красный
                    контур — просрочена, серая — уже сделана. У съёмок цвет роли
                    лаймовый, поэтому «сделано» НЕ зелёное: иначе день в работе
                    выглядел бы закрытым. Больше восьми — «+N». */}
                {(dots.length > 0 || ownDots.length > 0) && (
                  <span className="sm:hidden mt-auto flex flex-wrap items-center gap-[3px]">
                    {dots.slice(0, MAX_DOTS).map(it => {
                      const done = isDone(it)
                      const lateOne = !done && it.date < todayKey
                      return (
                        <i key={it.id} className={clsx('w-[7px] h-[7px] rounded-[2px] shrink-0',
                          done && 'bg-surface-300 dark:bg-surface-600',
                          lateOne && 'border-[1.5px] border-red-500')}
                          style={!done && !lateOne ? { background: `rgb(${meta(it).rgb})` } : undefined} />
                      )
                    })}
                    {dots.length > MAX_DOTS && <span className="text-[9px] font-bold leading-none text-surface-400">+{dots.length - MAX_DOTS}</span>}
                    {ownDots.slice(0, 4).map(t => <OwnMark key={t.id} done={t.done} className="w-[7px] h-[7px]" />)}
                  </span>
                )}
              </div>
            )
          })}
        </div>
        {/* Что значат метки в клетках. */}
        <div className="hidden sm:flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-3 text-[11px] text-surface-400 dark:text-surface-500">
          {legendKinds.map(k => (
            <span key={k} className="inline-flex items-center gap-1.5"><CellBadge kind={k} /> {KIND_LABEL[k]}</span>
          ))}
          <span className="inline-flex items-center gap-1.5"><OwnBox /> своя задача</span>
          <span><span className="font-medium text-red-500 dark:text-red-400">красным</span> — просрочено</span>
        </div>
        <p className="sm:hidden mt-2.5 flex items-center justify-center gap-1.5 text-[11.5px] text-surface-400 dark:text-surface-500">
          <OwnMark /> своя задача · нажмите на день, чтобы поставить
        </p>
      </div>

      {/* Детали дня — модальное окно по клику на день: на телефоне снизу, на
          компьютере по центру, как в кабинете СММ. */}
      {dayOpen && createPortal(
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4">
          <div className="absolute inset-0 bg-black/60" onClick={closeDay} />
          <div role="dialog" aria-label="Задачи дня"
            className="relative w-full sm:max-w-2xl max-h-[88vh] sm:max-h-[85vh] flex flex-col bg-white dark:bg-surface-900 rounded-t-[22px] sm:rounded-2xl sm:border border-surface-200 dark:border-surface-700 shadow-2xl">
            <div className="sm:hidden pt-2 pb-1"><div className="w-10 h-[5px] rounded-full bg-surface-300 dark:bg-surface-600 mx-auto" /></div>
            <div className="flex items-baseline gap-2.5 px-4 sm:px-5 pt-3 sm:pt-4 pb-3">
              <h2 className="text-base font-bold text-surface-900 dark:text-surface-100 first-letter:uppercase">
                {isToday(sel) ? 'Сегодня' : format(sel, 'd MMMM, EEEE', { locale: ru })}
              </h2>
              <span className="text-xs text-surface-400 dark:text-surface-500">
                {selDoneN}/{selTotalN} {plural(selTotalN, 'задача', 'задачи', 'задач')}
              </span>
              <button onClick={closeDay} title="Закрыть"
                className="ml-auto w-8 h-8 shrink-0 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 flex items-center justify-center self-center"><X size={15} /></button>
            </div>
            {/* Окно дня, открытое до прихода месяца («Назад», клавиатура), — тоже без нажатий. */}
            <div className={clsx('flex-1 min-h-0 overflow-y-auto overscroll-contain border-t border-surface-100 dark:border-surface-800 px-4 sm:px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] transition-opacity', stale && 'opacity-60 pointer-events-none')} aria-busy={stale}>
              <div className="text-[11px] font-bold uppercase tracking-wide text-surface-400 dark:text-surface-500 mb-2">Задачи</div>
              <OwnDayTasks dayKey={selKey} todayKey={todayKey} own={own} autoFocus={ownFocus} />
              {selItems.length === 0 ? (
                ownSel.length === 0
                  ? <p className="text-sm text-surface-400 dark:text-surface-500 text-center py-6">На этот день задач нет</p>
                  : null
              ) : (
                <div className="space-y-2">
                  {selGroups.map(g => {
                    const it = g[0]
                    if (g.length === 1) return (
                      <TaskRow key={it.id} e={toEvent(it)} canCancel={false} moveWindow={windowOf(it)} note={shootNote(it)}
                        showAssignee={canManage && it.stage === 'shoot'} assigneeName={it.assigneeName}
                        onToggle={() => toggle.mutate({ id: it.id, done: !isDone(it) })}
                        onInfo={() => setOpenId(it.id)}
                        onMove={d => move.mutate({ id: it.id, date: dk(d) })} />
                    )
                    // Выезд на несколько рилсов: одна строка, одна галочка на все.
                    const allDone = g.every(isDone)
                    const lastDay = g.map(x => x.parentDate).filter((x): x is string => !!x).sort()[0] ?? null
                    return (
                      <TaskRow key={it.id} e={{ ...toEvent(it), title: groupTitle(g), status: allDone ? 'published' : 'planned' }}
                        canCancel={false} moveWindow={{ min: todayKey, max: lastDay }}
                        showAssignee={canManage} assigneeName={it.assigneeName}
                        onToggle={() => g.forEach(x => { if (isDone(x) === allDone) toggle.mutate({ id: x.id, done: !allDone }) })}
                        onInfo={() => setOpenId(it.id)}
                        onMove={d => g.forEach(x => move.mutate({ id: x.id, date: dk(d) }))} />
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Просрочки нет — тревожный блок не показываем вовсе (решение владельца,
          вариант «тихо и чисто»): одна спокойная строка под календарём. */}
      {overdueOpen.length === 0 && !overdueUnknown && (
        <p className="text-[12.5px] text-center text-surface-500 dark:text-surface-400 -mt-1">
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">✓ Просрочки нет</span>
          {closedToday > 0 && <> · сегодня закрыто {closedToday}</>}
        </p>
      )}

      {/* Просроченное */}
      {overdueOpen.length > 0 && (
        <div className="card border-red-200/70 dark:border-red-900/40">
          <h2 className="text-sm font-bold mb-1 flex items-center gap-2 text-red-600 dark:text-red-400">
            <AlertTriangle size={15} /> Просрочено · {overdueOpen.length}
          </h2>
          <div className="space-y-2">
            {overdue.map(it => (
              <TaskRow key={it.id} e={toEvent(it)} canCancel={false} moveWindow={windowOf(it)} note={shootNote(it)}
                showAssignee={canManage && it.stage === 'shoot'} assigneeName={it.assigneeName}
                late={isDone(it) ? undefined : Math.max(1, differenceInCalendarDays(new Date(todayKey + 'T00:00:00'), new Date(it.date + 'T00:00:00')))}
                onToggle={() => {
                  const done = !isDone(it)
                  if (done) setKeep(prev => new Set(prev).add(it.id))
                  toggle.mutate({ id: it.id, done })
                }}
                onInfo={() => setOpenId(it.id)}
                onMove={d => move.mutate({ id: it.id, date: dk(d) })} />
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] text-surface-400 text-center pb-2">
        {/* Про передачу пишем, только когда есть кому: один видеограф кнопки «Передать» не видит. */}
        {isVideo && candidates.some(u => u.id !== user?.id)
          ? 'Показаны задачи, назначенные лично вам — съёмку можно передать напарнику в карточке задачи'
          : 'Показаны задачи, назначенные лично вам'}
      </p>

      {/* Окошко своих задач у клетки дня — только на компьютере. */}
      {ownPop && (
        <OwnPopover anchor={ownPop.el} dayKey={ownPop.day} todayKey={todayKey} own={own} onClose={() => setOwnPop(null)} />
      )}

      {/* Панель задачи — та же, что у СММ-специалиста. Отменять задачу
          исполнитель не может (canCancel=false), переносить свою — может. */}
      {openItem && (
        <TaskPanel
          e={toEvent(openItem)}
          pos={openIdx + 1}
          total={navList.length}
          onPrev={() => { if (openIdx > 0) setOpenId(navList[openIdx - 1].id) }}
          onNext={() => { if (openIdx < navList.length - 1) setOpenId(navList[openIdx + 1].id) }}
          onClose={() => setOpenId(null)}
          onToggle={() => toggle.mutate({ id: openItem.id, done: !isDone(openItem) })}
          onMove={d => move.mutate({ id: openItem.id, date: dk(d) })}
          onCancel={() => {}}
          canCancel={false}
          showFile={false}
          emptyDescHint="Описания пока нет — спросите у СММ-специалиста проекта."
          moveWindow={{ min: todayKey, max: openItem.parentDate }}
          // «Передать» — только когда есть кому: пока видеограф один, кнопки нет.
          assign={canGiveItem(openItem) && candidates.some(u => u.id !== openItem.assigneeId) ? {
            name: openItem.assigneeName,
            // Текущего исполнителя в списке нет: передать самому себе — пустое действие.
            candidates: candidates.filter(u => u.id !== openItem.assigneeId),
            onPick: uid => { setOpenId(null); give.mutate({ id: openItem.id, userId: uid }) },
          } : undefined}
        />
      )}
    </div>
  )
}

function Tile({ value, label, tone }: { value: string; label: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className="rounded-xl bg-surface-50 dark:bg-surface-800/40 border border-surface-100 dark:border-surface-700/60 px-2.5 sm:px-3 py-2 min-w-0 sm:min-w-[92px]">
      <b className={clsx('block text-[17px] font-bold tabular-nums leading-none',
        tone === 'bad' ? 'text-red-500 dark:text-red-400' : tone === 'ok' ? 'text-emerald-500 dark:text-emerald-400' : '')}>{value}</b>
      <span className="block text-[10px] text-surface-500 dark:text-surface-400 mt-1">{label}</span>
    </div>
  )
}
