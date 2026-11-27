import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { projectsApi, contentPlanApi, storiesApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { projColor, storiesDailyTarget } from '@/pages/smm/smmShared'
import { igDone, pubDone, tiktokPending } from '@/pages/smm/tiktok'
import { Film, Image as ImageIcon, Palette, Camera, Scissors, Info, ChevronLeft, ChevronRight, X, Check, Minus, Plus, AlertTriangle, MoreHorizontal, CalendarDays, RotateCcw, Ban, Copy, Paperclip, History as HistoryIcon, ChevronUp, ChevronDown, Instagram, Music2 } from 'lucide-react'
import { startOfMonth, endOfMonth, eachDayOfInterval, getDay, isToday, isSameDay, addMonths, format, subDays, addDays, differenceInCalendarDays } from 'date-fns'
import { ru } from 'date-fns/locale'
import clsx from 'clsx'
import { DayPicker } from 'react-day-picker'
import 'react-day-picker/dist/style.css'
import toast from 'react-hot-toast'
import { useOwnTasks, OwnDayTasks, OwnMark, OwnPopover, OwnBox, CellLines, CellPlus, CellBadge, ownLines, type CellLine } from './OwnTasks'
import { Ring, Metric } from './DaySummary'
import { useHistoryOverlay } from '@/lib/navMemory'
import ShootActors from '@/components/casting/ShootActors'
import { serverMessage } from '@/lib/taskCabinet'

const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const dk = (d: Date) => format(d, 'yyyy-MM-dd')

/** Дневная норма сторис проекта на дату — единая формула (месяц / дни месяца). */
function dailyTarget(p: any, date: Date = new Date()): number { return storiesDailyTarget(p, date) }

/** Месячная норма сторис проекта: явная, либо дневная × дни месяца. */
function monthlyTarget(p: any, date: Date): number {
  const sd = (p as any)?.smmData || {}
  const m = (p as any)?.storiesPerMonth ?? sd.storiesPerMonth
  if (m != null && Number.isFinite(Number(m))) return Math.max(0, Number(m))
  const dim = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  return dailyTarget(p, date) * dim
}

/** Русское склонение по числу. */
function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10, h = n % 100
  if (d === 1 && h !== 11) return one
  if (d >= 2 && d <= 4 && (h < 10 || h >= 20)) return few
  return many
}

/** Этап карточки подготовки. Старые карточки поля не имеют — там этап
 *  выводим из типа родителя, как было до появления монтажа. */
const prepStageOf = (e: any): 'shoot' | 'edit' | 'design' =>
  e?.prepStage === 'edit' ? 'edit'
    : e?.prepStage === 'design' ? 'design'
    : e?.parentKind === 'post' ? 'design' : 'shoot'

const PREP_INFO = {
  shoot:  { Icon: Camera,   tag: 'Съёмка', group: 'shoot'  as const, descLabel: 'Что снять',   fallback: 'Съёмка' },
  edit:   { Icon: Scissors, tag: 'Монтаж', group: 'edit'   as const, descLabel: 'Что смонтировать', fallback: 'Монтаж рилса' },
  design: { Icon: Palette,  tag: 'Дизайн', group: 'design' as const, descLabel: 'Описание',    fallback: 'Дизайн макета' },
}

/** Мета задачи: иконка, ярлык, цветовая группа, подпись описания. */
function taskInfo(e: any): { Icon: any; tag: string; group: 'reel' | 'maket' | 'shoot' | 'edit' | 'design'; descLabel: string } {
  if (e.kind === 'shoot') {
    const { Icon, tag, group, descLabel } = PREP_INFO[prepStageOf(e)]
    return { Icon, tag, group, descLabel }
  }
  if (e.contentType === 'reel' || e.contentType === 'video') return { Icon: Film, tag: 'Рилс', group: 'reel', descLabel: 'Сценарий' }
  return { Icon: ImageIcon, tag: 'Макет', group: 'maket', descLabel: 'Описание' }
}
function taskTitle(e: any): string {
  if (e.kind === 'shoot') return (e.title && e.title.trim()) || PREP_INFO[prepStageOf(e)].fallback
  return (e.topic && e.topic.trim()) || 'Без названия'
}
// Сделано: вышло в Instagram и, если нужен, в TikTok (14.11.2026).
const isDone = (e: any) => pubDone(e)
const isCancelled = (e: any) => e.status === 'cancelled'
/** Дата из YYYY-MM-DD в «12 сент». */
const shortDay = (d?: string | null) => (d ? format(new Date(d + 'T00:00:00'), 'd MMM', { locale: ru }) : '')

// Цвета типов (иконка/ярлык): Рилс — синий, Макет — янтарный, Съёмка — лаймовый, Дизайн — фуксия.
const GROUP_CLS: Record<string, string> = {
  reel: 'text-blue-500 dark:text-blue-400 bg-blue-500/12',
  maket: 'text-amber-500 dark:text-amber-400 bg-amber-500/12',
  shoot: 'text-lime-600 dark:text-lime-400 bg-lime-500/12',
  design: 'text-fuchsia-500 dark:text-fuchsia-400 bg-fuchsia-500/12',
  edit: 'text-violet-500 dark:text-violet-400 bg-violet-500/12',
}

/**
 * Панель дня SMM-специалиста: мини-календарь месяца с цифрами по типам
 * (Рилс/Макет/Сторис разными цветами) + детали выбранного дня — задачи
 * (отметка «готово» + модалка с инфо) и сторис (степпер по проектам).
 */
export default function SmmSpecialistDashboard() {
  const user = useAuthStore(s => s.user)
  const qc = useQueryClient()
  const [cursor, setCursor] = useState(() => new Date())
  const [sel, setSel] = useState(() => new Date())
  const [openId, setOpenId] = useState<string | null>(null)
  const [dayOpen, setDayOpen] = useState(false)
  // Просрочка, закрытая в этой сессии: строка не исчезает, а остаётся
  // зачёркнутой — видно, что сделал, и можно снять отметку, если промахнулся.
  // После перезагрузки страницы сделанное уходит из блока (как в кабинете
  // производства), иначе за 75 дней он зарос бы закрытыми задачами.
  const [keep, setKeep] = useState<Set<string>>(() => new Set())
  const [pendingStory, setPendingStory] = useState<Record<string, number>>({})

  const from = dk(startOfMonth(cursor))
  const to = dk(endOfMonth(cursor))
  const selKey = dk(sel)
  const todayKey = dk(new Date())
  // Свои задачи специалиста — ставит себе сам, прямо в дне календаря.
  const own = useOwnTasks(todayKey)
  // Окошко своих задач у клетки дня (компьютер) и курсор в строке ввода,
  // когда день открыт кнопкой «+ Своя задача» (телефон).
  const [ownPop, setOwnPop] = useState<{ day: string; el: HTMLElement } | null>(null)
  const [ownFocus, setOwnFocus] = useState(false)
  const addOwnToday = (ev: { currentTarget: HTMLElement }) => {
    const now = new Date()
    setCursor(now); setSel(now); setPendingStory({})
    if (window.matchMedia('(max-width: 639px)').matches) { setOwnFocus(true); setDayOpen(true); return }
    // Окошко — прямо под нажатой кнопкой, а не у клетки на другом конце экрана.
    setOwnPop({ day: dk(now), el: ev.currentTarget })
  }

  const { data: projectsList } = useQuery({ queryKey: ['projects'], queryFn: () => projectsApi.list() })
  // Смена месяца не обнуляет экран (08.11.2026): пока грузится новый месяц,
  // держим прошлый, а календарь бледнеет и не нажимается — иначе можно было
  // открыть день и отметить сторис по ещё не пришедшим цифрам.
  const calQ = useQuery({ queryKey: ['smm-calendar', from, to], queryFn: () => contentPlanApi.smmCalendar({ from, to }), placeholderData: keepPreviousData })
  const storiesQ = useQuery({ queryKey: ['stories-my-month', from, to], queryFn: () => storiesApi.my(from, to), placeholderData: keepPreviousData })
  const cal = calQ.data
  const myStories = storiesQ.data
  const stale = calQ.isPlaceholderData || storiesQ.isPlaceholderData
  // Наведение на стрелку — соседний месяц грузим заранее: к нажатию он готов.
  const prefetchMonth = (delta: number) => {
    const c = addMonths(cursor, delta)
    const f = dk(startOfMonth(c)), t = dk(endOfMonth(c))
    qc.prefetchQuery({ queryKey: ['smm-calendar', f, t], queryFn: () => contentPlanApi.smmCalendar({ from: f, to: t }) })
    qc.prefetchQuery({ queryKey: ['stories-my-month', f, t], queryFn: () => storiesApi.my(f, t) })
  }
  // Просрочки ищем шире текущего месяца: задача могла «повиснуть» в прошлом.
  const overdueFrom = useMemo(() => dk(subDays(new Date(), 75)), [])
  const { data: overdueCal } = useQuery({
    queryKey: ['smm-calendar-overdue', overdueFrom, todayKey],
    queryFn: () => contentPlanApi.smmCalendar({ from: overdueFrom, to: todayKey }),
  })

  // Личный кабинет — ТОЛЬКО свои проекты (назначен специалистом, участник или
  // менеджер). Все проекты агентства специалист видит в разделе «СММ», здесь
  // же панель дня показывает его собственную работу — см. canMark.
  const myProjects = useMemo(
    () => (projectsList || []).filter((p: any) => !p.isArchived && (p.projectType || 'SMM') === 'SMM'),
    [projectsList],
  )
  const isMgmt = ['admin', 'founder', 'smm_director'].includes(user?.role || '')
  const canMark = (p: any) => isMgmt ||
    p.members?.some((m: any) => m.id === user?.id) ||
    p.managerId === user?.id || p.manager?.id === user?.id ||
    (Array.isArray(p.smmData?.smmSpecialistIds) && p.smmData.smmSpecialistIds.includes(user?.id))
  // Свои проекты: по ним показываем задачи, считаем мини-месяц и отмечаем сторис.
  const mine = useMemo(() => myProjects.filter((p: any) => canMark(p)), [myProjects, user?.id, isMgmt])
  const myProjectIds = useMemo(() => new Set(mine.map((p: any) => p.id)), [mine])
  const trackedProjects = useMemo(
    () => mine.filter((p: any) => !p.storiesArchived && dailyTarget(p) > 0),
    [mine],
  )

  // Контент-события (мои проекты): публикации (рилс/макет) + задачи подготовки (съёмка/дизайн).
  const contentByDay = useMemo(() => {
    const map: Record<string, any[]> = {}
    for (const e of (cal?.events || [])) {
      if (!myProjectIds.has(e.projectId) || !e.date) continue
      const isPub = e.kind === 'publication' && e.contentType !== 'story'
      const isShoot = e.kind === 'shoot'
      if (!isPub && !isShoot) continue
      ;(map[e.date] ||= []).push(e)
    }
    return map
  }, [cal, myProjectIds])

  // Сторис по дням (мои логи): dateKey -> projectId -> count.
  const storyByDay = useMemo(() => {
    const map: Record<string, Record<string, number>> = {}
    for (const s of (myStories || [])) {
      if (!myProjectIds.has(s.projectId)) continue
      ;(map[s.date] ||= {})[s.projectId] = (map[s.date]?.[s.projectId] || 0) + (s.storiesCount || s.count || 0)
    }
    return map
  }, [myStories, myProjectIds])

  const counts = (dstr: string) => {
    const ev = contentByDay[dstr] || []
    const reel = ev.filter(e => e.kind === 'publication' && (e.contentType === 'reel' || e.contentType === 'video')).length
    const maket = ev.filter(e => e.kind === 'publication' && e.contentType === 'design').length
    const shoot = ev.filter(e => e.kind === 'shoot').length
    const story = Object.values(storyByDay[dstr] || {}).reduce((a, b) => a + b, 0)
    return { reel, maket, shoot, story }
  }

  // Просроченное: задача прошлых дней, которую не отметили готовой.
  const overdue = useMemo(() => {
    const list = (overdueCal?.events || []).filter((e: any) => {
      if (!e.date || e.date >= todayKey || !myProjectIds.has(e.projectId)) return false
      if (isCancelled(e)) return false
      if (isDone(e) && !keep.has(e.id)) return false
      return (e.kind === 'publication' && e.contentType !== 'story') || e.kind === 'shoot'
    })
    return list.sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)))
  }, [overdueCal, myProjectIds, todayKey, keep])
  // В плитке, заголовке и на календаре — только несделанное.
  const overdueOpen = useMemo(() => overdue.filter((e: any) => !isDone(e)), [overdue])

  const overdueByDay = useMemo(() => {
    const m: Record<string, number> = {}
    for (const e of overdueOpen) m[e.date] = (m[e.date] || 0) + 1
    return m
  }, [overdueOpen])

  // Цифры месяца для сводки: сторис факт/норма и сданные рилсы.
  const monthStories = useMemo(
    () => Object.values(storyByDay).reduce((sum, byProject) => sum + Object.values(byProject).reduce((a, b) => a + b, 0), 0),
    [storyByDay],
  )
  const monthStoriesTarget = useMemo(
    () => trackedProjects.reduce((sum: number, p: any) => sum + monthlyTarget(p, cursor), 0),
    [trackedProjects, cursor],
  )
  const reelsDone = useMemo(
    () => Object.values(contentByDay).flat().filter((e: any) =>
      e.kind === 'publication' && (e.contentType === 'reel' || e.contentType === 'video') && isDone(e)).length,
    [contentByDay],
  )

  // ── Мутации ──
  const markMut = useMutation({
    mutationFn: (v: { itemId: string; done: boolean }) => contentPlanApi.smartUpdate(v.itemId, { status: v.done ? 'planned' : 'published' }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['smm-calendar', from, to] })
      const prev = qc.getQueryData<any>(['smm-calendar', from, to])
      const patch = (old: any) => old
        ? { ...old, events: old.events.map((e: any) => e.itemId === v.itemId ? { ...e, status: v.done ? 'planned' : 'published' } : e) }
        : old
      qc.setQueryData<any>(['smm-calendar', from, to], patch)
      qc.setQueriesData({ queryKey: ['smm-calendar-overdue'] }, patch)
      return { prev }
    },
    // Отказ сервера или обрыв связи — говорим об этом (27.11.2026): раньше
    // галочка молча возвращалась, и человек думал, что отметил.
    onError: (e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-calendar', from, to], ctx.prev); toast.error(serverMessage(e, 'Отметка не сохранилась — попробуйте ещё раз')) },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      qc.invalidateQueries({ queryKey: ['smm-calendar-overdue'] })
    },
  })
  // Галочка = Instagram: снимаем/ставим статус по НЕМУ, а не по «сделано
  // целиком» — иначе при ждущем TikTok галочку было бы не снять.
  const toggleDone = (e: any) => { if (e.itemId) markMut.mutate({ itemId: e.itemId, done: igDone(e) }) }
  const tiktokMut = useMutation({
    mutationFn: (v: { itemId: string; on: boolean }) => contentPlanApi.smartUpdate(v.itemId, { tiktok: v.on }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['smm-calendar', from, to] })
      const prev = qc.getQueryData<any>(['smm-calendar', from, to])
      patchEvent(v.itemId, e => ({ ...e, tiktokAt: v.on ? todayKey : null }))
      return { prev }
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-calendar', from, to], ctx.prev); toast.error('Не удалось отметить TikTok') },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      qc.invalidateQueries({ queryKey: ['smm-calendar-overdue'] })
    },
  })
  const toggleTiktok = (e: any) => { if (e.itemId) tiktokMut.mutate({ itemId: e.itemId, on: !e.tiktokAt }) }

  const refetchCal = () => {
    qc.invalidateQueries({ queryKey: ['smm-calendar'] })
    qc.invalidateQueries({ queryKey: ['smm-calendar-overdue'] })
  }
  // Перенос и отмена — тоже оптимистично, как галочка: кэш меняется сразу,
  // сервер догоняет; при ошибке возвращаем снимок.
  const patchEvent = (itemId: string, fn: (e: any) => any) => {
    const patch = (old: any) => old ? { ...old, events: old.events.map((e: any) => e.itemId === itemId ? fn(e) : e) } : old
    qc.setQueryData<any>(['smm-calendar', from, to], patch)
    qc.setQueriesData({ queryKey: ['smm-calendar-overdue'] }, patch)
  }
  const snapshotCal = async () => {
    await qc.cancelQueries({ queryKey: ['smm-calendar', from, to] })
    return { prev: qc.getQueryData<any>(['smm-calendar', from, to]) }
  }
  const rollbackCal = (ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-calendar', from, to], ctx.prev) }
  // Перенос: дата меняется, статус возвращается в «запланировано».
  const moveMut = useMutation({
    mutationFn: (v: { itemId: string; date: string }) =>
      contentPlanApi.smartUpdate(v.itemId, { publishDate: v.date, status: 'planned' }),
    onMutate: async (v) => {
      const ctx = await snapshotCal()
      patchEvent(v.itemId, e => ({ ...e, date: v.date, status: 'planned' }))
      return ctx
    },
    onError: (e, _v, ctx) => { rollbackCal(ctx); toast.error(serverMessage(e, 'Перенос не сохранился — попробуйте ещё раз')) },
    onSettled: refetchCal,
  })
  // Отмена: задача уходит из просрочек, но выполненной НЕ считается.
  const cancelMut = useMutation({
    mutationFn: (v: { itemId: string; cancel: boolean }) =>
      contentPlanApi.smartUpdate(v.itemId, { status: v.cancel ? 'cancelled' : 'planned' }),
    onMutate: async (v) => {
      const ctx = await snapshotCal()
      patchEvent(v.itemId, e => ({ ...e, status: v.cancel ? 'cancelled' : 'planned' }))
      return ctx
    },
    onError: (e, _v, ctx) => { rollbackCal(ctx); toast.error(serverMessage(e, 'Не сохранилось — попробуйте ещё раз')) },
    onSettled: refetchCal,
  })
  const moveTo = (e: any, d: Date) => { if (e.itemId) moveMut.mutate({ itemId: e.itemId, date: dk(d) }) }
  const setCancelled = (e: any, cancel: boolean) => { if (e.itemId) cancelMut.mutate({ itemId: e.itemId, cancel }) }

  const storyMut = useMutation({
    mutationFn: (v: { projectId: string; storiesCount: number }) =>
      storiesApi.upsert({ projectId: v.projectId, date: selKey, storiesCount: v.storiesCount }),
    // Не сохранилось (27.11.2026) — убираем набранное число и говорим об этом:
    // раньше счётчик продолжал показывать его, будто сторис отмечены. Если за
    // это время нажали ещё раз, на экране уже другое число — его не трогаем.
    onError: (e, v) => {
      setPendingStory(prev => {
        if (prev[v.projectId] !== v.storiesCount) return prev
        const next = { ...prev }
        delete next[v.projectId]
        return next
      })
      toast.error(serverMessage(e, 'Сторис не сохранились — попробуйте ещё раз'))
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['stories-my-month'] })
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      qc.invalidateQueries({ queryKey: ['stories-check'] })
      qc.invalidateQueries({ queryKey: ['stories'] })
    },
  })
  const storyCountOf = (pid: string) => (pid in pendingStory ? pendingStory[pid] : (storyByDay[selKey]?.[pid] || 0))
  const setStory = (pid: string, next: number) => {
    const target = dailyTarget(myProjects.find((p: any) => p.id === pid), sel)
    // Сервер режет всё выше 30 — выше и не даём, иначе введённое тихо терялось.
    const n = Math.max(0, Math.min(30, next))
    setPendingStory(prev => ({ ...prev, [pid]: n }))
    storyMut.mutate({ projectId: pid, storiesCount: n })
  }

  // Смена месяца: курсор + выбранный день (сегодня, если месяц текущий).
  const goMonth = (delta: number) => {
    const nc = addMonths(cursor, delta)
    setCursor(nc)
    const now = new Date()
    setSel(nc.getMonth() === now.getMonth() && nc.getFullYear() === now.getFullYear() ? now : startOfMonth(nc))
    setPendingStory({})
  }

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

  // Кнопка создания в нижней панели ведёт сюда с ?day=today: открываем
  // сегодняшний день сразу, чтобы отметить сторис в одно касание. Следим за
  // параметром, а не только за первым открытием: если специалист уже был на
  // «Панели», страница не перемонтируется и окно раньше не открывалось.
  const [dayParams, setDayParams] = useSearchParams()
  const dayParam = dayParams.get('day')
  useEffect(() => {
    if (dayParam !== 'today') return
    setSel(new Date())
    setDayOpen(true)
    const next = new URLSearchParams(dayParams); next.delete('day')
    setDayParams(next, { replace: true })
  }, [dayParam]) // eslint-disable-line react-hooks/exhaustive-deps

  // Окно дня: Esc закрывает, но только если поверх не открыта панель задачи —
  // иначе одно нажатие схлопнуло бы оба слоя. Страница под окном не листается.
  useEffect(() => {
    if (!dayOpen) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !openId) setDayOpen(false)
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [dayOpen, openId])

  // ── Мини-календарь ──
  const monthStart = startOfMonth(cursor)
  const days = eachDayOfInterval({ start: monthStart, end: endOfMonth(cursor) })
  const pad = (getDay(monthStart) + 6) % 7

  const selEvents = (contentByDay[selKey] || []).slice().sort((a, b) => {
    // публикации выше задач подготовки; внутри — по названию
    const order = (e: any) => (e.kind === 'shoot' ? 1 : 0)
    // Одинаковые названия у разных проектов («Пост 1») — добиваем проектом
    // и id, чтобы порядок не плавал после отметки.
    return order(a) - order(b) || taskTitle(a).localeCompare(taskTitle(b), 'ru')
      || String(a.projectName || '').localeCompare(String(b.projectName || ''), 'ru')
      || String(a.id).localeCompare(String(b.id))
  })
  // Отменённые остаются в списке, но из счёта убраны: это не работа на день.
  const selActive = selEvents.filter((e: any) => !isCancelled(e))
  const selDone = selActive.filter(isDone).length
  // Свои задачи дня — в том же счёте, что и задачи контент-плана.
  const ownSel = own.of(selKey)
  const dayTotal = selActive.length + ownSel.length
  const dayDone = selDone + ownSel.filter(t => t.done).length
  const navList: any[] = (() => {
    const seen = new Set<string>()
    return [...overdue, ...selEvents].filter((x: any) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
  })()
  const openIdx = openId ? navList.findIndex((x: any) => x.id === openId) : -1
  const openEvent = openIdx >= 0 ? navList[openIdx] : null

  // Сводка выбранного дня: что ещё не закрыто.
  const tasksLeft = dayTotal - dayDone
  const storiesLeft = trackedProjects.filter((p: any) => storyCountOf(p.id) < dailyTarget(p, sel)).length
  // Остаток по сторис за выбранный день: сколько всего нужно и сколько уже есть
  // (перевыполнение по одному проекту не закрывает норму другого — поэтому min).
  const storiesNeed = trackedProjects.reduce((sum: number, p: any) => sum + dailyTarget(p, sel), 0)
  const storiesDid = trackedProjects.reduce((sum: number, p: any) => sum + Math.min(storyCountOf(p.id), dailyTarget(p, sel)), 0)
  const storiesRest = Math.max(0, storiesNeed - storiesDid)
  const summary = [
    tasksLeft > 0 ? `${tasksLeft} ${plural(tasksLeft, 'задача', 'задачи', 'задач')}` : null,
    storiesLeft > 0 ? `сторис по ${storiesLeft} ${plural(storiesLeft, 'проекту', 'проектам', 'проектам')}` : null,
  ].filter(Boolean)

  // Телефон: цифры в ячейку не помещаются (≈35px полезной ширины), поэтому
  // тип показываем точкой, а объём — её размером. Точка на каждую задачу не
  // годится: в день бывает по 5–7 задач, ряд упирается в предел и дни
  // перестают отличаться.
  const dotSize = (n: number) => (n >= 5 ? 'w-2 h-2' : n >= 3 ? 'w-1.5 h-1.5' : 'w-1 h-1')

  // Строки клетки на компьютере (решение владельца 11.10.2026): публикации
  // дня — рилсы и макеты — названиями, следом свои задачи. Сторис остаются
  // числом. Задачи подготовки (съёмка, дизайн) в клетку не выносим — их и
  // раньше там не было.
  const cellLines = (key: string): CellLine[] => {
    const pubs = (contentByDay[key] || [])
      .filter((e: any) => e.kind === 'publication' && !isCancelled(e))
      .sort((a: any, b: any) => taskTitle(a).localeCompare(taskTitle(b), 'ru')
        || String(a.projectName || '').localeCompare(String(b.projectName || ''), 'ru')
        || String(a.id).localeCompare(String(b.id)))
      .map((e: any): CellLine => ({
        key: e.id,
        kind: e.contentType === 'reel' || e.contentType === 'video' ? 'reel' : 'maket',
        proj: e.projectName,
        text: taskTitle(e),
        state: isDone(e) ? 'done' : key < todayKey ? 'late' : 'open',
      }))
    return [...pubs, ...ownLines(own.of(key))]
  }

  return (
    <div className="space-y-4">
      {/* Сводка дня */}
      {/* Шапка как в кабинете производства: слева кольцо и день, справа
          цифры в одну строку. На телефоне цифры уходят вниз во всю ширину. */}
      <div className={clsx('card transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <Ring done={dayDone} total={dayTotal} />
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-extrabold text-surface-900 dark:text-surface-100 first-letter:uppercase leading-tight">
                {isToday(sel) ? 'Сегодня' : format(sel, 'EEEE, d MMMM', { locale: ru })}
              </h2>
              <p className="text-xs text-surface-400 dark:text-surface-500 mt-0.5">
                {summary.length ? `Осталось: ${summary.join(' · ')}` : 'Всё закрыто — задач и сторис на этот день не осталось'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end sm:shrink-0">
          {overdue.length > 0 && (
            <Metric value={String(overdueOpen.length)} label="просрочено" tone="danger" />
          )}
          <Metric
            value={`${monthStories}/${monthStoriesTarget}`}
            label={`сторис за ${format(cursor, 'LLLL', { locale: ru })}`}
            bar={monthStoriesTarget > 0 ? Math.min(1, monthStories / monthStoriesTarget) : 0}
          />
          <Metric value={String(reelsDone)} label="рилсов сдано" tone={reelsDone > 0 ? 'ok' : undefined} />
          </div>
        </div>
      </div>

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
            const c = counts(key)
            const late = overdueByDay[key] || 0
            // День, где все задачи закрыты, — зелёная галочка у числа: сделанное
            // видно прямо в календаре, не открывая день.
            const dayEv = contentByDay[key] || []
            const ownDay = own.of(key)
            const ownLeft = ownDay.filter(t => !t.done).length
            const allDone = (dayEv.length > 0 || ownDay.length > 0) && ownLeft === 0
              && dayEv.every((e: any) => isDone(e) || isCancelled(e))
            // Норма сторис именно на этот день: она зависит от числа дней в месяце.
            const storyTarget = trackedProjects.reduce((sum: number, p: any) => sum + dailyTarget(p, d), 0)
            const isSel = isSameDay(d, sel)
            const t = isToday(d)
            const openDay = () => { setSel(d); setPendingStory({}); setOwnFocus(false); setDayOpen(true) }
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
                  'group min-h-[66px] sm:min-h-[104px] rounded-xl border p-1.5 flex flex-col sm:gap-1 text-left transition cursor-pointer',
                  // «Сегодня» и «выбранный день» — два РАЗНЫХ сигнала, иначе они
                  // сливаются: раньше и там и там была акцентная рамка, и стоило
                  // открыть другой день, как сегодняшний переставал читаться.
                  // Сегодня — акцентная рамка с мягким ореолом (заливки нет),
                  // выбранный день — пунктирный контур внутри ячейки.
                  isSel ? 'bg-surface-100 dark:bg-surface-800/70' : 'bg-surface-50 dark:bg-surface-800/40',
                  t ? 'border-primary-500 ring-[3px] ring-primary-500/20'
                    : late > 0 ? 'border-red-300 dark:border-red-800/70'
                    : 'border-surface-100 dark:border-surface-700/60 hover:border-surface-300 dark:hover:border-surface-600',
                  isSel && 'outline-dashed outline-2 outline-offset-[-3px] outline-surface-400 dark:outline-surface-500',
                )}
              >
                <span className="flex items-center justify-between leading-none">
                  <span className="flex items-center gap-1">
                    {key >= todayKey && (
                      <CellPlus today={t} label={`Поставить себе задачу на ${format(d, 'd MMMM', { locale: ru })}`}
                        onClick={ev => setOwnPop({ day: key, el: ev.currentTarget })} />
                    )}
                    {allDone && <Check size={11} strokeWidth={3} className="text-emerald-500 dark:text-emerald-400" />}
                  </span>
                  <span className={clsx('text-[11px] font-bold', t ? 'text-primary-600 dark:text-primary-400' : 'text-surface-400 dark:text-surface-500')}>{format(d, 'd')}</span>
                </span>

                {/* Телефон: точка на тип, размер по объёму, снизу сторис за день. */}
                <span className="sm:hidden mt-auto w-full">
                  <span className="flex items-center gap-[3px] h-2">
                    {late > 0 && <i className={clsx('rounded-full bg-red-500 shrink-0', dotSize(late))} />}
                    {c.reel > 0 && <i className={clsx('rounded-full bg-primary-500 shrink-0', dotSize(c.reel))} />}
                    {c.maket > 0 && <i className={clsx('rounded-full bg-amber-500 shrink-0', dotSize(c.maket))} />}
                    {c.shoot > 0 && <i className={clsx('rounded-full bg-lime-500 shrink-0', dotSize(c.shoot))} />}
                    {ownDay.length > 0 && <OwnMark done={ownLeft === 0} className={dotSize(ownDay.length)} />}
                  </span>
                  {storyTarget > 0 && (
                    <span className="block h-[3px] rounded-full bg-surface-200 dark:bg-surface-700 mt-[3px] overflow-hidden">
                      <i className="block h-full rounded-full bg-green-500"
                        style={{ width: `${Math.round(Math.min(1, c.story / storyTarget) * 100)}%` }} />
                    </span>
                  )}
                </span>

                {/* Компьютер: рилсы, публикации и свои задачи — названиями,
                    сторис — числом. Просроченное красным, сделанное зачёркнуто. */}
                <CellLines lines={cellLines(key)} />
                {c.story > 0 && (
                  <span title="Сторис за день" className="hidden sm:inline-block self-start mt-auto text-[9.5px] font-semibold px-1.5 py-[3px] rounded leading-none bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">С {c.story}</span>
                )}
              </div>
            )
          })}
        </div>
        {/* Что значат метки в клетках. */}
        <div className="hidden sm:flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-3 text-[11px] text-surface-400 dark:text-surface-500">
          <span className="inline-flex items-center gap-1.5"><CellBadge kind="reel" /> рилс</span>
          <span className="inline-flex items-center gap-1.5"><CellBadge kind="maket" /> публикация</span>
          <span className="inline-flex items-center gap-1.5"><OwnBox /> своя задача</span>
          <span className="inline-flex items-center gap-1.5"><span className="text-[9.5px] font-semibold px-1.5 py-[3px] rounded leading-none bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">С 7</span> сторис за день</span>
          <span><span className="font-medium text-red-500 dark:text-red-400">красным</span> — просрочено</span>
        </div>
        <p className="sm:hidden mt-2.5 flex items-center justify-center gap-1.5 text-[11.5px] text-surface-400 dark:text-surface-500">
          <OwnMark /> своя задача · нажмите на день, чтобы поставить
        </p>
      </div>

      {/* Просроченное */}
      {overdue.length > 0 && (
        <div className="card border-red-200/70 dark:border-red-900/40">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-red-500 dark:text-red-400 mb-2">
            <AlertTriangle size={13} /> Просрочено · {overdueOpen.length}
          </div>
          <div className="space-y-2">
            {overdue.map(e => (
              <TaskRow key={e.id} e={e}
                onToggle={() => { if (!isDone(e)) setKeep(prev => new Set(prev).add(e.id)); toggleDone(e) }}
                onToggleTiktok={() => { if (!isDone(e)) setKeep(prev => new Set(prev).add(e.id)); toggleTiktok(e) }}
                onInfo={() => setOpenId(e.id)}
                onMove={d => moveTo(e, d)} onCancel={c => setCancelled(e, c)}
                late={isDone(e) ? undefined : Math.max(1, differenceInCalendarDays(new Date(todayKey + 'T00:00:00'), new Date(e.date + 'T00:00:00')))} />
            ))}
          </div>
        </div>
      )}

      {/* Детали дня — модальное окно, открывается кликом по дню в календаре */}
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
              <span className="text-xs text-surface-400 dark:text-surface-500">{dayDone}/{dayTotal} задач</span>
              <button onClick={closeDay} title="Закрыть"
                className="ml-auto w-8 h-8 shrink-0 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 flex items-center justify-center self-center"><X size={15} /></button>
            </div>
            {/* Окно дня, открытое до прихода месяца (с клавиатуры, «Назад»), —
                тоже без нажатий: степпер сторис стоял бы на нуле и затёр бы отметку. */}
            <div className={clsx('flex-1 min-h-0 overflow-y-auto overscroll-contain border-t border-surface-100 dark:border-surface-800 px-4 sm:px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] transition-opacity', stale && 'opacity-60 pointer-events-none')} aria-busy={stale}>
        <div className="text-[11px] font-bold uppercase tracking-wide text-surface-400 dark:text-surface-500 mb-2">Задачи</div>
        {/* Свои задачи — такие же задачи дня: строка ввода и они сами стоят
            здесь же, в «Задачах», а не отдельным блоком. */}
        <OwnDayTasks dayKey={selKey} todayKey={todayKey} own={own} autoFocus={ownFocus} />
        {selEvents.length === 0 ? (
          ownSel.length === 0
            ? <p className="text-sm text-surface-400 dark:text-surface-500 text-center py-6">На этот день задач нет</p>
            : null
        ) : (
          <div className="space-y-2">
            {selEvents.map(e => (
              <TaskRow key={e.id} e={e} onToggle={() => toggleDone(e)} onToggleTiktok={() => toggleTiktok(e)} onInfo={() => setOpenId(e.id)}
                onMove={d => moveTo(e, d)} onCancel={c => setCancelled(e, c)} />
            ))}
          </div>
        )}

        {/* Сторис за выбранный день */}
        {trackedProjects.length > 0 && (
          <>
            <div className="flex items-baseline gap-2 mt-5 mb-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wide text-surface-400 dark:text-surface-500">
                Сторис {isToday(sel) ? 'сегодня' : `за ${format(sel, 'd MMM', { locale: ru })}`}
              </span>
              <span className={clsx('ml-auto text-xs font-bold',
                storiesRest === 0 ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400')}>
                {storiesRest === 0 ? 'всё отмечено' : `осталось ${storiesRest} из ${storiesNeed}`}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-surface-200 dark:bg-surface-700 overflow-hidden mb-3">
              <div className="h-full rounded-full bg-green-500 transition-all"
                style={{ width: `${storiesNeed > 0 ? Math.round((storiesDid / storiesNeed) * 100) : 0}%` }} />
            </div>
            <div className="space-y-2">
              {trackedProjects.map((p: any) => (
                <StoryRow
                  key={p.id}
                  name={p.name}
                  color={projColor(p.id)}
                  count={storyCountOf(p.id)}
                  target={dailyTarget(p, sel)}
                  onSet={n => setStory(p.id, n)}
                />
              ))}
            </div>
          </>
        )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Окошко своих задач у клетки дня — только на компьютере. */}
      {ownPop && (
        <OwnPopover anchor={ownPop.el} dayKey={ownPop.day} todayKey={todayKey} own={own} onClose={() => setOwnPop(null)} />
      )}

      {/* Модалка задачи */}
      {openEvent && (
        <TaskPanel
          e={openEvent}
          pos={openIdx + 1}
          total={navList.length}
          onPrev={() => { if (openIdx > 0) setOpenId(navList[openIdx - 1].id) }}
          onNext={() => { if (openIdx < navList.length - 1) setOpenId(navList[openIdx + 1].id) }}
          onClose={() => setOpenId(null)}
          onToggle={() => toggleDone(openEvent)}
          onToggleTiktok={() => toggleTiktok(openEvent)}
          onMove={d => { moveTo(openEvent, d); toast.success(`Перенесено на ${format(d, 'd MMMM', { locale: ru })}`) }}
          onCancel={c => { setCancelled(openEvent, c); toast.success(c ? 'Задача отменена' : 'Задача возвращена в работу') }}
        />
      )}
    </div>
  )
}

/** Отметка площадки в строке задачи: квадрат как у галочки, внутри знак
 *  Instagram или TikTok; вышло — зелёный. */
function PlatformMark({ kind, on, disabled, onClick }: { kind: 'ig' | 'tt'; on: boolean; disabled?: boolean; onClick: () => void }) {
  const name = kind === 'ig' ? 'Instagram' : 'TikTok'
  const Icon = kind === 'ig' ? Instagram : Music2
  return (
    <button type="button" disabled={disabled} aria-pressed={on}
      onClick={ev => { ev.stopPropagation(); onClick() }}
      title={on ? `Выложено в ${name} — снять отметку` : `Выложено в ${name}`}
      aria-label={on ? `${name}: выложено, снять отметку` : `Отметить: выложено в ${name}`}
      className={clsx('w-[26px] h-[26px] rounded-lg border-2 flex items-center justify-center shrink-0 transition',
        on ? 'bg-green-500 border-green-500 text-white' : 'border-surface-300 dark:border-surface-600 text-surface-400 dark:text-surface-500 hover:border-green-500')}>
      <Icon size={13} strokeWidth={2.2} />
    </button>
  )
}

/** Кнопка площадки в окне задачи. */
function PanelPlatformBtn({ name, Icon, on, disabled, onClick }: { name: string; Icon: any; on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={on}
      title={on ? `Выложено в ${name} — нажмите, чтобы снять отметку` : `Отметить: выложено в ${name}`}
      className={clsx('flex-1 min-w-0 h-[50px] sm:h-[42px] rounded-[14px] sm:rounded-xl text-[14px] sm:text-[13.5px] font-bold flex items-center justify-center gap-1.5 sm:gap-2 px-2 transition disabled:opacity-40 whitespace-nowrap',
        on ? 'border border-green-500/45 bg-green-500/10 text-green-600 dark:text-green-400'
          : 'bg-green-500 hover:bg-green-600 text-white')}>
      <Icon size={16} strokeWidth={2.2} className="shrink-0" />
      <span className="truncate">{name}</span>
      {on && <Check size={15} strokeWidth={3} className="shrink-0" />}
    </button>
  )
}

// ── Строка задачи (день и просрочки) ──
/** Выпадающее меню, привязанное к кнопке, но нарисованное ПОВЕРХ страницы.
 *  Обычный absolute обрезается прокручиваемым родителем — окном дня или телом
 *  панели задачи, — и меню уезжает под край. Здесь координаты считаются от
 *  кнопки, меню рендерится в body и при нехватке места снизу открывается вверх. */
function AnchoredMenu({ anchorRef, open, onClose, width = 236, children }: {
  anchorRef: RefObject<HTMLElement | null>
  open: boolean
  onClose: () => void
  width?: number
  children: ReactNode
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return
    const r = anchorRef.current.getBoundingClientRect()
    const h = boxRef.current?.offsetHeight || 280
    let top = r.bottom + 6
    if (top + h + 8 > window.innerHeight) top = Math.max(8, r.top - h - 6)
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8))
    setPos({ top, left })
  }, [open, anchorRef, width])

  if (!open) return null
  return createPortal(
    <>
      <div className="fixed inset-0 z-[90]" onClick={ev => { ev.stopPropagation(); onClose() }} />
      <div
        ref={boxRef}
        onClick={ev => ev.stopPropagation()}
        style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }}
        className="fixed z-[91] rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 shadow-xl p-1.5 max-h-[60vh] overflow-y-auto"
      >
        {children}
      </div>
    </>,
    document.body,
  )
}

/** Строка задачи. Экспортирована: её же использует кабинет производства
 *  (видеограф / монтажёр / дизайнер) — там canCancel=false и задано окно
 *  переноса, потому что исполнитель двигает карточку только от сегодня до
 *  дня выхода и не отменяет задачи. */
export function TaskRow({ e, onToggle, onToggleTiktok, onInfo, onMove, onCancel, late, canCancel = true, moveWindow, assigneeName, showAssignee, note, readOnly = false }: {
  e: any; onToggle: () => void; onInfo: () => void
  /** «Выложено в TikTok» (14.11.2026). Задано и TikTok нужен — вместо одной
   *  галочки две отметки: Instagram и TikTok (вариант А). */
  onToggleTiktok?: () => void
  /** Только смотреть («Контроль» у менеджеров по продажам): без галочки и меню. */
  readOnly?: boolean
  onMove?: (d: Date) => void; onCancel?: (cancel: boolean) => void; late?: number
  canCancel?: boolean
  moveWindow?: { min: string; max?: string | null }
  /** Имя исполнителя в строке — кабинет руководителя видеографии: видно,
   *  кто снимает, а нераспределённые бросаются в глаза. */
  assigneeName?: string | null
  showAssignee?: boolean
  /** Пометка под строкой — кабинет монтажёра: «снято» / «ещё не снято». */
  note?: ReactNode
}) {
  const { Icon, tag, group } = taskInfo(e)
  const [menu, setMenu] = useState(false)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const done = isDone(e)
  const cancelled = isCancelled(e)
  const canAct = !readOnly && !!e.itemId && !!onMove
  const showCancel = canCancel && !!onCancel
  const twoMarks = !!e.tiktok && !!onToggleTiktok
  const tomorrow = addDays(new Date(), 1)
  // «На завтра» — только если завтра ещё внутри окна переноса.
  const tomorrowOk = !moveWindow?.max || dk(tomorrow) <= moveWindow.max
  // Окно переноса закрыто (27.11.2026): день выхода публикации уже прошёл,
  // сервер такой перенос не примет — кнопки переноса не показываем.
  const todayOk = !moveWindow?.max || dk(new Date()) <= moveWindow.max
  // «закрыто 12 сент, план был 19 авг» — показываем, только если закрыли не в срок.
  const closedLate = done && e.changedAt && e.date && e.changedAt !== e.date

  const pick = (fn: () => void) => () => { setMenu(false); fn() }

  return (
    <div data-task-row onClick={onInfo} className={clsx('relative flex items-center gap-3 rounded-xl border px-3 py-2.5 transition cursor-pointer hover:border-surface-300 dark:hover:border-surface-600',
      cancelled ? 'bg-surface-50 dark:bg-surface-800/40 border-surface-100 dark:border-surface-700/60 opacity-60'
        : late ? 'bg-red-50/50 dark:bg-red-900/10 border-red-200/70 dark:border-red-900/40'
        : done ? 'bg-green-50/60 dark:bg-green-900/10 border-green-200/60 dark:border-green-800/40'
        : 'bg-surface-50 dark:bg-surface-800/50 border-surface-100 dark:border-surface-700/60')}>

      {cancelled ? (
        <span className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-surface-400 dark:text-surface-500" title="Задача отменена"><Ban size={15} /></span>
      ) : twoMarks ? (
        <div className="flex gap-1.5 shrink-0">
          <PlatformMark kind="ig" on={igDone(e)} disabled={readOnly || !e.itemId} onClick={onToggle} />
          <PlatformMark kind="tt" on={!!e.tiktokAt} disabled={readOnly || !e.itemId} onClick={onToggleTiktok!} />
        </div>
      ) : (
        <button onClick={ev => { ev.stopPropagation(); onToggle() }} disabled={readOnly || !e.itemId} title="Отметить готовой"
          className={clsx('w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition',
            done ? 'bg-green-500 border-green-500' : 'border-surface-300 dark:border-surface-600 hover:border-green-500')}>
          <Check size={13} className={clsx('text-white transition-opacity', done ? 'opacity-100' : 'opacity-0')} strokeWidth={3} />
        </button>
      )}

      {/* С двумя отметками на телефоне значок типа прячем — иначе название
          сжимается до пары букв (тип и так виден в окне задачи). */}
      <div className={clsx('w-8 h-8 rounded-lg shrink-0 items-center justify-center', twoMarks ? 'hidden sm:flex' : 'flex', GROUP_CLS[group])}><Icon size={16} /></div>

      <div className="min-w-0 flex-1 overflow-hidden">
        <p className={clsx('text-[13.5px] font-semibold truncate',
          done || cancelled ? 'line-through text-surface-400 dark:text-surface-500' : 'text-surface-900 dark:text-surface-100')}>{taskTitle(e)}</p>
        {/* На телефоне мета в одну строку: ярлык типа скрыт (он понятен по иконке),
            название проекта обрезается, число дней опоздания не сжимается. */}
        <div className="flex items-center gap-2 mt-0.5 flex-nowrap sm:flex-wrap overflow-hidden">
          <span className={clsx('text-[9.5px] font-extrabold uppercase px-1.5 py-0.5 rounded shrink-0 hidden sm:inline-block', GROUP_CLS[group])}>{tag}</span>
          <span className="inline-flex items-center gap-1 text-[11px] text-surface-400 dark:text-surface-500 min-w-0 truncate">
            <i className="w-1.5 h-1.5 rounded-full inline-block shrink-0" style={{ background: projColor(e.projectId) }} />
            <span className="truncate">{e.projectName}</span>
          </span>
          {late ? (
            <span className="text-[11px] font-bold text-red-500 dark:text-red-400 shrink-0">
              <span className="hidden sm:inline">срок был {shortDay(e.date)} · </span>
              {late} {plural(late, 'день', 'дня', 'дней')}
            </span>
          ) : null}
          {cancelled && (
            <span className="text-[11px] font-semibold text-surface-400 dark:text-surface-500 shrink-0">отменено</span>
          )}
          {/* Вышло на одной площадке — подсказка, чего ещё ждём. */}
          {twoMarks && !cancelled && igDone(e) && tiktokPending(e) && (
            <span className="text-[11px] font-bold text-amber-500 dark:text-amber-400 shrink-0"><span className="hidden sm:inline">Instagram ✓ · </span>ждём TikTok</span>
          )}
          {twoMarks && !cancelled && !igDone(e) && !!e.tiktokAt && (
            <span className="text-[11px] font-bold text-amber-500 dark:text-amber-400 shrink-0"><span className="hidden sm:inline">TikTok ✓ · </span>ждём Instagram</span>
          )}
          {showAssignee && (
            <span className={clsx('text-[11px] font-semibold shrink-0 hidden sm:inline',
              assigneeName ? 'text-surface-500 dark:text-surface-400' : 'text-amber-600 dark:text-amber-400')}>
              {assigneeName || 'не распределена'}
            </span>
          )}
          {closedLate && (
            <span className="text-[11px] font-semibold text-green-600 dark:text-green-400 shrink-0 hidden sm:inline">
              закрыто {shortDay(e.changedAt)}, план был {shortDay(e.date)}
            </span>
          )}
        </div>
        {note ? <div className="mt-1.5">{note}</div> : null}
      </div>

      {/* Быстрое действие: перенести просрочку на сегодня. */}
      {canAct && !!late && !done && !cancelled && todayOk && (
        <button onClick={ev => { ev.stopPropagation(); onMove!(new Date()) }}
          className="text-[11.5px] font-bold text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20 rounded-lg px-2.5 py-1.5 shrink-0 whitespace-nowrap hover:bg-primary-100 dark:hover:bg-primary-900/40">
          <span className="hidden sm:inline">На </span>сегодня
        </button>
      )}

      {canAct ? (
        <button ref={menuBtnRef} onClick={ev => { ev.stopPropagation(); setMenu(v => !v) }} title="Ещё"
          className="w-8 h-8 rounded-lg border border-surface-200 dark:border-surface-600 bg-surface-100 dark:bg-surface-700/60 text-surface-400 hover:text-primary-600 hover:border-primary-400 flex items-center justify-center shrink-0 transition">
          <MoreHorizontal size={16} />
        </button>
      ) : (
        <button onClick={ev => { ev.stopPropagation(); onInfo() }} title="Подробнее"
          className="w-8 h-8 rounded-lg border border-surface-200 dark:border-surface-600 bg-surface-100 dark:bg-surface-700/60 text-surface-400 hover:text-primary-600 hover:border-primary-400 flex items-center justify-center shrink-0 transition">
          <Info size={16} />
        </button>
      )}

      <AnchoredMenu anchorRef={menuBtnRef} open={menu} onClose={() => setMenu(false)}>
            {!cancelled && !done && todayOk && (
              <>
                <p className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-surface-400 dark:text-surface-500">Перенести</p>
                <button onClick={pick(() => onMove!(new Date()))} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800">
                  <CalendarDays size={14} className="text-surface-400" /> На сегодня
                </button>
                {tomorrowOk && (
                  <button onClick={pick(() => onMove!(tomorrow))} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800">
                    <CalendarDays size={14} className="text-surface-400" /> На завтра, {format(tomorrow, 'd MMMM', { locale: ru })}
                  </button>
                )}
                <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800 cursor-pointer">
                  <CalendarDays size={14} className="text-surface-400" /> Выбрать дату
                  <input type="date" min={moveWindow?.min} max={moveWindow?.max || undefined} className="ml-auto w-[104px] bg-transparent text-base text-surface-500 dark:text-surface-400 outline-none"
                    onChange={ev => { const v = ev.target.value; if (v) { setMenu(false); onMove!(new Date(v + 'T00:00:00')) } }} />
                </label>
                <div className="h-px bg-surface-100 dark:bg-surface-800 my-1.5 mx-2" />
              </>
            )}
            <button onClick={pick(onInfo)} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800">
              <Info size={14} className="text-surface-400" /> Подробнее
            </button>
            {showCancel && (cancelled ? (
              <button onClick={pick(() => onCancel!(false))} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20">
                <RotateCcw size={14} /> Вернуть в работу
              </button>
            ) : (
              <button onClick={pick(() => onCancel!(true))} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                <Ban size={14} /> Отменить задачу
              </button>
            ))}
      </AnchoredMenu>
    </div>
  )
}

// ── Строка сторис: точки нормы + счётчик ──
function StoryRow({ name, color, count, target, onSet }: {
  name: string; color: string; count: number; target: number; onSet: (n: number) => void
}) {
  const full = count >= target
  const over = count > target
  const total = Math.max(target, count)
  const label = over ? `сверх нормы ${count - target}`
    : full ? 'норма закрыта'
    : `осталось ${target - count} из ${target}`
  return (
    <div className={clsx('flex items-center gap-3 rounded-xl border px-3 py-2',
      full ? 'bg-green-50/60 dark:bg-green-900/10 border-green-200/60 dark:border-green-800/40'
        : 'bg-surface-50 dark:bg-surface-800/50 border-surface-100 dark:border-surface-700/60')}>
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
      <div className="min-w-0 flex-1">
        <p className={clsx('text-[13.5px] font-semibold truncate', full ? 'text-surface-500 dark:text-surface-400' : 'text-surface-800 dark:text-surface-200')}>{name}</p>
        <p className={clsx('text-[11px] font-semibold leading-tight',
          over ? 'text-primary-600 dark:text-primary-400'
            : full ? 'text-green-600 dark:text-green-400'
            : 'text-amber-600 dark:text-amber-500')}>{label}</p>
      </div>
      {/* Точки = норма. Нажатие ставит это число, нажатие по последней горящей — снимает.
          Длинные нормы прячем на узком экране, чтобы строка не ломалась. */}
      {total <= 8 && (
        <div className={clsx('gap-1.5 shrink-0', total <= 2 ? 'flex' : 'hidden min-[420px]:flex')}>
          {Array.from({ length: total }, (_, i) => i + 1).map(i => (
            <button key={i} onClick={() => onSet(i === count ? i - 1 : i)}
              title={`Отметить ${i}`} aria-label={`Отметить ${i}`}
              className={clsx('w-[22px] h-[22px] rounded-full border-2 transition hover:scale-110',
                i > count ? 'border-amber-300 dark:border-amber-700/70 bg-transparent'
                  : i > target ? 'bg-primary-500 border-primary-500'
                  : 'bg-green-500 border-green-500')} />
          ))}
        </div>
      )}
      <div className="flex items-center gap-0.5 shrink-0 bg-surface-100 dark:bg-surface-700/60 rounded-lg p-0.5 border border-surface-200 dark:border-surface-600/50">
        <button onClick={() => onSet(count - 1)} disabled={count <= 0} aria-label="Убрать одну сторис"
          className="w-6 h-6 rounded-md flex items-center justify-center text-surface-500 dark:text-surface-300 hover:bg-white dark:hover:bg-surface-600 disabled:opacity-30"><Minus size={13} /></button>
        <span className="min-w-[22px] text-center text-[13px] font-bold tabular-nums text-surface-900 dark:text-surface-100">{count}</span>
        <button onClick={() => onSet(count + 1)} aria-label="Добавить одну сторис"
          className="w-6 h-6 rounded-md flex items-center justify-center text-surface-500 dark:text-surface-300 hover:bg-white dark:hover:bg-surface-600"><Plus size={13} /></button>
      </div>
    </div>
  )
}

/** Запись журнала в человеческую фразу. */
function historyText(h: any): string {
  if (h.kind === 'move') return `перенесено с ${shortDay(h.from) || '—'} на ${shortDay(h.to) || 'без даты'}`
  if (h.kind === 'tiktok') return h.to ? 'выложено в TikTok' : 'отметка TikTok снята'
  if (h.kind === 'status') {
    if (h.to === 'published') return 'отмечено готовым'
    if (h.to === 'cancelled') return 'задача отменена'
    if (h.from === 'published') return 'отметка снята'
    if (h.from === 'cancelled') return 'возвращена в работу'
    return `статус: ${h.to}`
  }
  return 'изменение'
}

// ── Панель задачи: справа на компьютере, снизу на телефоне ──
/** Панель задачи. Экспортирована: её же использует кабинет производства
 *  (видеограф / монтажёр / дизайнер) — там canCancel=false, потому что
 *  отменить задачу может руководство, а не исполнитель. */
export function TaskPanel({ e, pos, total, onPrev, onNext, onClose, onToggle, onToggleTiktok, onMove, onCancel, canCancel = true, showFile = true, moveWindow, assign, readOnly = false, emptyDescHint }: {
  e: any; pos: number; total: number
  /** Что написать при пустом описании. Исполнителю (кабинет производства)
   *  его не заполнить — там своя подсказка (27.11.2026). */
  emptyDescHint?: string
  /** «Выложено в TikTok» (14.11.2026): задано и TikTok нужен — две кнопки. */
  onToggleTiktok?: () => void
  /** Только смотреть: без отметки, переноса и отмены. */
  readOnly?: boolean
  onPrev: () => void; onNext: () => void; onClose: () => void
  onToggle: () => void; onMove: (d: Date) => void; onCancel: (cancel: boolean) => void
  canCancel?: boolean
  /** Ссылка на файл. В кабинете производства её не показываем (решение владельца). */
  showFile?: boolean
  /** Окно переноса (ISO-даты). Задано — вместо быстрых кнопок и нативного
   *  поля показываем встроенный календарь, где дни вне окна погашены:
   *  исполнитель двигает задачу только от сегодня до дня выхода публикации. */
  moveWindow?: { min: string; max?: string | null }
  /** Передача съёмки. Задано — в панели появляется строка «Исполнитель» с
   *  кнопкой; даём её только руководителю видеографии (см. canReassignShoot
   *  на сервере), остальные видят имя без кнопки. */
  assign?: {
    name?: string | null
    candidates: { id: string; name: string; avatar?: string | null }[]
    onPick: (userId: string | null) => void
  }
}) {
  const { tag, group, descLabel } = taskInfo(e)
  const done = isDone(e)
  const cancelled = isCancelled(e)
  const canAct = !readOnly && !!e.itemId
  const twoMarks = !!e.tiktok && !!onToggleTiktok
  const desc = (e.scriptText && String(e.scriptText).trim()) || ''
  const caption = (e.caption && String(e.caption).trim()) || ''
  // Ссылку открываем только http(s): поле заполняют руками, javascript:-ссылка не должна пройти.
  const fileHref = typeof e.fileLink === 'string' && /^https?:\/\//i.test(e.fileLink.trim()) ? e.fileLink.trim() : null
  const todayKey = dk(new Date())
  const lateDays = !done && !cancelled && e.date && e.date < todayKey
    ? differenceInCalendarDays(new Date(todayKey + 'T00:00:00'), new Date(e.date + 'T00:00:00')) : 0
  // Окно переноса исполнителя закрыто (27.11.2026): день выхода публикации
  // прошёл, переносить некуда — кнопок переноса нет, вместо них подсказка.
  const windowClosed = !!moveWindow?.max && moveWindow.max < todayKey
  const canMove = canAct && !done && !cancelled && !windowClosed

  const [picking, setPicking] = useState(false)
  const [giving, setGiving] = useState(false)
  const giveBtnRef = useRef<HTMLButtonElement>(null)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState(false)
  const [menu, setMenu] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [drag, setDrag] = useState(0)
  const startY = useRef<number | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)

  // Переключились на другую задачу — сбрасываем раскрытые части.
  useEffect(() => { setPicking(false); setMenu(false); setShowHistory(false); setCopied(false); setGiving(false) }, [e.id])

  // Esc закрывает, стрелки листают задачи дня. Пока печатают в поле даты — не мешаем.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (ev.key === 'Escape') onClose()
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); onNext() }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); onPrev() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onNext, onPrev])

  // Клик мимо панели закрывает её. Клик по другой задаче — не закрывает,
  // а переключает: строка помечена data-task-row и её обработчик сам сменит
  // открытую задачу. На телефоне тем же способом срабатывает затемнение.
  useEffect(() => {
    const onDown = (ev: MouseEvent) => {
      const t = ev.target as Element | null
      if (!t || typeof t.closest !== 'function') return
      if (panelRef.current?.contains(t)) return
      if (t.closest('[data-task-row]')) return
      onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  // На телефоне окно поверх страницы — страница под ним не должна прокручиваться.
  useEffect(() => {
    if (!window.matchMedia('(max-width: 639px)').matches) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const { data: history } = useQuery({
    queryKey: ['item-history', e.itemId],
    queryFn: () => contentPlanApi.itemHistory(e.itemId),
    enabled: !!e.itemId,
  })

  const move = (d: Date) => { setPicking(false); onMove(d) }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(caption)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Не удалось скопировать')
    }
  }

  const fullDay = (d?: string | null) => (d ? format(new Date(d + 'T00:00:00'), 'd MMMM, EEEEEE', { locale: ru }) : 'без даты')
  const whenLabel = e.kind === 'shoot' ? tag.toLowerCase() : 'публикация'

  const status = cancelled ? { text: 'Отменено', cls: 'bg-surface-100 dark:bg-surface-800 text-surface-500 border-surface-200 dark:border-surface-700' }
    : done ? { text: 'Готово', cls: 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800/60' }
    : lateDays > 0 ? { text: `Просрочено · ${lateDays} ${plural(lateDays, 'день', 'дня', 'дней')}`, cls: 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border-red-200 dark:border-red-900/60' }
    : { text: 'В работе', cls: 'bg-surface-50 dark:bg-surface-800 text-surface-500 dark:text-surface-400 border-surface-200 dark:border-surface-700' }

  const swipe = {
    onTouchStart: (ev: React.TouchEvent) => { startY.current = ev.touches[0].clientY },
    onTouchMove: (ev: React.TouchEvent) => { if (startY.current != null) setDrag(Math.max(0, ev.touches[0].clientY - startY.current)) },
    onTouchEnd: () => { if (drag > 90) onClose(); setDrag(0); startY.current = null },
  }
  const iconBtn = 'rounded-[14px] sm:rounded-xl border border-surface-200 dark:border-surface-700 text-surface-500 dark:text-surface-400 hover:bg-surface-50 dark:hover:bg-surface-800 flex items-center justify-center shrink-0 transition'

  return createPortal(
    <div className="fixed inset-0 z-[80] sm:inset-auto sm:top-0 sm:right-0 sm:bottom-0 sm:w-[470px] sm:max-w-full">
      {/* Затемнение только на телефоне: на компьютере список задач остаётся кликабельным. */}
      <div className="sm:hidden absolute inset-0 bg-black/60" onClick={onClose} />

      <div ref={panelRef} role="dialog" aria-label={taskTitle(e)}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
        className={clsx('absolute inset-x-0 bottom-0 max-h-[88vh] flex flex-col bg-white dark:bg-surface-900 rounded-t-[22px] shadow-2xl',
          'sm:static sm:h-full sm:max-h-none sm:rounded-none sm:border-l sm:border-surface-200 sm:dark:border-surface-700',
          !drag && 'transition-transform duration-200')}>

        {/* Компьютер: навигация по задачам дня */}
        <div className="hidden sm:flex items-center gap-2 px-4 py-3 border-b border-surface-100 dark:border-surface-800">
          <button onClick={onPrev} disabled={pos <= 1} title="Предыдущая задача (↑)" className={clsx(iconBtn, 'w-8 h-8 disabled:opacity-30')}><ChevronUp size={16} /></button>
          <button onClick={onNext} disabled={pos >= total} title="Следующая задача (↓)" className={clsx(iconBtn, 'w-8 h-8 disabled:opacity-30')}><ChevronDown size={16} /></button>
          <span className="text-[12.5px] font-semibold text-surface-500 dark:text-surface-400">{pos} из {total}</span>
          <button onClick={onClose} title="Закрыть (Esc)" className="ml-auto w-8 h-8 rounded-lg bg-surface-100 dark:bg-surface-800 text-surface-500 hover:text-surface-800 dark:hover:text-surface-200 flex items-center justify-center"><X size={15} /></button>
        </div>

        {/* Шапка: на телефоне за неё можно потянуть вниз, чтобы закрыть */}
        <div className="px-4 sm:px-5 pb-3 sm:pt-4 touch-none sm:touch-auto" {...swipe}>
          <div className="sm:hidden pt-2 pb-2"><div className="w-10 h-[5px] rounded-full bg-surface-300 dark:bg-surface-600 mx-auto" /></div>
          <div className="flex items-center gap-1.5">
            <span className={clsx('text-[10px] font-extrabold uppercase tracking-wide px-2 py-[3px] rounded-md', GROUP_CLS[group])}>{tag}</span>
            <span className={clsx('text-[10px] font-extrabold uppercase tracking-wide px-2 py-[2px] rounded-md border', status.cls)}>{status.text}</span>
            <button onClick={onClose} title="Закрыть" className="sm:hidden ml-auto w-[30px] h-[30px] rounded-full bg-surface-100 dark:bg-surface-800 text-surface-500 flex items-center justify-center"><X size={14} /></button>
          </div>
          <h3 className="mt-2 text-[20px] sm:text-[21px] font-extrabold leading-tight tracking-tight text-surface-900 dark:text-surface-100 [text-wrap:balance]">{taskTitle(e)}</h3>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap text-[13px] text-surface-500 dark:text-surface-400">
            <i className="w-[7px] h-[7px] rounded-full inline-block" style={{ background: projColor(e.projectId) }} />
            <b className="font-semibold text-surface-800 dark:text-surface-200">{e.projectName}</b>
            <span>· {whenLabel}</span>
            <button onClick={() => canMove && setPicking(v => !v)}
              disabled={!canMove}
              title={canMove ? 'Перенести на другую дату' : undefined}
              className="font-semibold text-primary-600 dark:text-primary-400 border-b border-dashed border-primary-300 dark:border-primary-700 disabled:text-surface-700 dark:disabled:text-surface-300 disabled:border-transparent">
              {fullDay(e.date)}{e.kind === 'shoot' && e.time ? `, ${e.time}` : ''}
            </button>
          </div>
          {e.kind === 'shoot' && e.reelDate && (
            <p className="mt-1 text-[12px] text-surface-400 dark:text-surface-500">
              для {group === 'design' ? 'поста' : 'рилса'} · публикация {shortDay(e.reelDate)}
            </p>
          )}
          {windowClosed && canAct && !done && !cancelled && (
            <p className="mt-1 text-[12px] text-surface-400 dark:text-surface-500">
              День выхода уже прошёл — перенести может СММ-специалист проекта.
            </p>
          )}
          {picking && moveWindow && (
            <MoveCalendar current={e.date || null} min={moveWindow.min} max={moveWindow.max || null} onPick={move} />
          )}
          {picking && !moveWindow && (
            <div className="mt-3 flex items-center gap-2 flex-wrap rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 p-2">
              <button onClick={() => move(new Date())} className="h-9 px-3 rounded-lg bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-[12.5px] font-semibold text-surface-700 dark:text-surface-200">Сегодня</button>
              <button onClick={() => move(addDays(new Date(), 1))} className="h-9 px-3 rounded-lg bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-[12.5px] font-semibold text-surface-700 dark:text-surface-200">Завтра</button>
              <input type="date" defaultValue={e.date || undefined}
                onChange={ev => { const v = ev.target.value; if (v) move(new Date(v + 'T00:00:00')) }}
                className="ml-auto h-9 px-2 rounded-lg bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-sm text-surface-700 dark:text-surface-200" />
            </div>
          )}
        </div>

        {/* Содержимое прокручивается, кнопки внизу остаются на месте */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain border-t border-surface-100 dark:border-surface-800 px-4 sm:px-5 py-3.5 space-y-4">
          <section>
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-surface-400 dark:text-surface-500 mb-1.5">{descLabel}</p>
            {desc ? (
              <p className="text-[14.5px] sm:text-[14px] leading-relaxed whitespace-pre-wrap text-surface-800 dark:text-surface-200">{desc}</p>
            ) : (
              <p className="text-[13px] italic text-surface-400 dark:text-surface-500">{emptyDescHint || 'Описание пока не заполнено — добавьте его в контент-плане проекта.'}</p>
            )}
          </section>

          {/* «Актёры» из кастинга (17.11.2026) — у съёмки: видеограф видит,
              кого ждать, СММ-специалист приглашает и отмечает ответы. */}
          {e.kind === 'shoot' && prepStageOf(e) === 'shoot' && !!e.itemId && (
            <div className="empty:hidden">
              <ShootActors contentItemId={e.itemId} readOnly={readOnly} />
            </div>
          )}

          {assign && (
            <section className="relative">
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-surface-400 dark:text-surface-500 mb-1.5">Исполнитель</p>
              <div className="flex items-center gap-2.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 px-3 py-2">
                <span className={clsx('text-[13.5px] font-semibold flex-1 min-w-0 truncate',
                  assign.name ? 'text-surface-800 dark:text-surface-200' : 'text-surface-400 dark:text-surface-500')}>
                  {assign.name || 'Не распределена'}
                </span>
                <button ref={giveBtnRef} onClick={() => setGiving(v => !v)}
                  className="shrink-0 text-[12px] font-bold px-3 py-1.5 rounded-lg border border-primary-300 dark:border-primary-700 text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 hover:bg-primary-100 dark:hover:bg-primary-900/40">
                  Передать
                </button>
              </div>
              <AnchoredMenu anchorRef={giveBtnRef} open={giving} onClose={() => setGiving(false)} width={240}>
                <p className="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-surface-400 dark:text-surface-500">Видеографы</p>
                {assign.candidates.length === 0 ? (
                  <p className="px-2.5 py-2 text-[13px] text-surface-400">Некому передать</p>
                ) : assign.candidates.map(u => (
                  <button key={u.id} onClick={() => { setGiving(false); assign.onPick(u.id) }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800">
                    <span className="truncate">{u.name}</span>
                  </button>
                ))}
              </AnchoredMenu>
            </section>
          )}

          {caption && (
            <section>
              <div className="flex items-center mb-1.5">
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-surface-400 dark:text-surface-500">Подпись к публикации</p>
                <button onClick={copy}
                  className="ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 text-[12px] font-bold hover:bg-primary-100 dark:hover:bg-primary-900/40">
                  {copied ? <Check size={13} strokeWidth={3} /> : <Copy size={13} />}{copied ? 'Скопировано' : 'Копировать'}
                </button>
              </div>
              <p className="text-[14.5px] sm:text-[14px] leading-relaxed whitespace-pre-wrap text-surface-800 dark:text-surface-200">{caption}</p>
            </section>
          )}

          {showFile && fileHref && (
            <a href={fileHref} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2.5 h-11 px-3 rounded-xl border border-surface-200 dark:border-surface-700 hover:bg-surface-50 dark:hover:bg-surface-800 text-[13px]">
              <Paperclip size={15} className="text-surface-400 shrink-0" />
              <span className="flex-1 min-w-0 truncate font-semibold text-surface-800 dark:text-surface-200">{fileHref.replace(/^https?:\/\//i, '')}</span>
              <span className="text-[12.5px] font-bold text-primary-600 dark:text-primary-400 shrink-0">Открыть</span>
            </a>
          )}

          {Array.isArray(history) && history.length > 0 && (
            <section className="border-t border-dashed border-surface-200 dark:border-surface-700 pt-1">
              <button onClick={() => setShowHistory(v => !v)} className="w-full flex items-center gap-2 h-10 text-[13px] text-surface-500 dark:text-surface-400">
                <HistoryIcon size={14} className="shrink-0" />
                <b className="font-semibold text-surface-800 dark:text-surface-200">История</b>
                <span className="truncate">· {historyText(history[0])}</span>
                <ChevronDown size={14} className={clsx('ml-auto shrink-0 transition-transform', showHistory && 'rotate-180')} />
              </button>
              {showHistory && (
                <div className="space-y-1.5 pb-1">
                  {history.map((h: any, i: number) => (
                    <div key={i} className="flex items-baseline gap-2 text-[12px]">
                      <span className="text-surface-400 dark:text-surface-500 tabular-nums shrink-0">{h.at}</span>
                      <span className="text-surface-700 dark:text-surface-300 min-w-0">{historyText(h)}</span>
                      {h.who && <span className="text-surface-400 dark:text-surface-500 ml-auto shrink-0">{h.who}</span>}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Действия. На телефоне отступ под полоску айфона. */}
        <div className="flex items-center gap-2 px-4 sm:px-5 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] sm:pb-3.5 border-t border-surface-100 dark:border-surface-800">
          {cancelled && !canCancel ? (
            // Исполнитель отменённую задачу не возвращает (27.11.2026): кнопка
            // «Вернуть в работу» у него была, но ничего не делала.
            <p className="flex-1 py-2 text-center text-[13px] text-surface-500 dark:text-surface-400">
              Задача отменена — делать её не нужно.
            </p>
          ) : cancelled ? (
            <button onClick={() => onCancel(false)} disabled={!canAct}
              className="flex-1 h-[50px] sm:h-[42px] rounded-[14px] sm:rounded-xl border border-primary-200 dark:border-primary-800 text-primary-600 dark:text-primary-400 text-[15px] sm:text-[13.5px] font-bold flex items-center justify-center gap-2">
              <RotateCcw size={15} /> Вернуть в работу
            </button>
          ) : twoMarks ? (
            // Две площадки (14.11.2026): вышло — зелёная рамка с галочкой
            // (нажать — снять), не вышло — зелёная кнопка «Выложено в …».
            <>
              <PanelPlatformBtn name="Instagram" Icon={Instagram} on={igDone(e)} disabled={!canAct} onClick={onToggle} />
              <PanelPlatformBtn name="TikTok" Icon={Music2} on={!!e.tiktokAt} disabled={!canAct} onClick={onToggleTiktok!} />
            </>
          ) : (
            <button onClick={onToggle} disabled={!canAct}
              className={clsx('flex-1 h-[50px] sm:h-[42px] rounded-[14px] sm:rounded-xl text-[15px] sm:text-[13.5px] font-bold flex items-center justify-center gap-2 transition disabled:opacity-40',
                done ? 'border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300'
                  : 'bg-green-500 hover:bg-green-600 text-white')}>
              {done ? 'Снять отметку' : (<><Check size={16} strokeWidth={3} /><span className="sm:hidden">Готово</span><span className="hidden sm:inline">Отметить готовым</span></>)}
            </button>
          )}

          {canMove && (
            <button onClick={() => setPicking(v => !v)} title="Перенести"
              className={clsx(iconBtn, twoMarks ? 'w-[50px] h-[50px] sm:w-[42px] sm:h-[42px]' : 'w-[50px] h-[50px] sm:w-auto sm:h-[42px] sm:px-3.5 gap-1.5', picking && 'border-primary-400 text-primary-600 dark:text-primary-400')}>
              {/* С двумя площадками места мало — только значок. */}
              <CalendarDays size={17} />{!twoMarks && <span className="hidden sm:inline text-[13px] font-semibold">Перенести</span>}
            </button>
          )}

          {canAct && !done && canCancel && (
            <div className="relative shrink-0">
              <button ref={moreBtnRef} onClick={() => setMenu(v => !v)} title="Ещё" className={clsx(iconBtn, 'w-[50px] h-[50px] sm:w-[42px] sm:h-[42px]')}>
                <MoreHorizontal size={17} />
              </button>
              <AnchoredMenu anchorRef={moreBtnRef} open={menu} onClose={() => setMenu(false)} width={210}>
                    {cancelled ? (
                      <button onClick={() => { setMenu(false); onCancel(false) }} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20">
                        <RotateCcw size={14} /> Вернуть в работу
                      </button>
                    ) : (
                      <button onClick={() => { setMenu(false); onCancel(true) }} className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Ban size={14} /> Отменить задачу
                      </button>
                    )}
              </AnchoredMenu>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}


/** Календарь переноса в окне «от min до max». Дни вне окна погашены и не
 *  нажимаются, день выхода подписан «выход», сегодня помечено точкой (стиль
 *  rdp-custom из index.css). Один месяц, стрелки — если окно переходит
 *  через границу месяца. */
function MoveCalendar({ current, min, max, onPick }: {
  current: string | null; min: string; max: string | null; onPick: (d: Date) => void
}) {
  const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
  const minD = parse(min)
  const maxD = max ? parse(max) : null
  const cur = current ? parse(current) : undefined
  const disabled: any[] = [{ before: minD }]
  if (maxD) disabled.push({ after: maxD })
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  const oneDay = !!maxD && same(minD, maxD)
  const DayBtn = (props: any) => {
    const { day, modifiers: _m, ...rest } = props
    const isOut = !!maxD && same(day.date, maxD)
    return (
      <button {...rest} style={{ ...rest.style, position: 'relative' }}>
        {rest.children}
        {isOut && <span className="absolute left-0 right-0 bottom-[1px] text-[7px] font-extrabold uppercase tracking-wide leading-none text-emerald-600 dark:text-emerald-400 pointer-events-none">выход</span>}
      </button>
    )
  }
  const hint = oneDay
    ? `Перенести можно только на ${format(minD, 'd MMMM', { locale: ru })} — это день выхода.`
    : maxD
      ? `Можно с ${format(minD, 'd MMMM', { locale: ru })} по ${format(maxD, 'd MMMM', { locale: ru })} — до выхода публикации.`
      : `Можно с ${format(minD, 'd MMMM', { locale: ru })}, в прошлое — нельзя.`
  return (
    <div className="mt-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/60 p-1.5">
      <DayPicker
        mode="single"
        selected={cur}
        onSelect={d => { if (d) onPick(d) }}
        defaultMonth={cur ?? minD}
        startMonth={minD}
        endMonth={maxD ?? undefined}
        disabled={disabled}
        locale={ru as any}
        weekStartsOn={1}
        showOutsideDays
        captionLayout="label"
        className="rdp-custom rdp-min rdp-move p-1 text-sm"
        modifiers={{ release: maxD ? [maxD] : [] }}
        modifiersClassNames={{ release: 'rdp-release' }}
        components={{ DayButton: DayBtn }}
      />
      <p className="px-2 pb-1 text-[11px] text-surface-500 dark:text-surface-400">{hint}</p>
    </div>
  )
}
