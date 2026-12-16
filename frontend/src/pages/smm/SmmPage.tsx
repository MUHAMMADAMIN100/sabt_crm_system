// СММ — календарь производства в минималистичном стиле (как Notion). Виды
// Месяц / Неделя / День + таб «Сторисы» (мини-календари по проектам). Публикации
// (зелёные) и съёмки (янтарные, со временем). Статус публикации: опубликовано —
// ярко + галочка, нет — бледно. Drag-перенос на другой день.
import { useMemo, useState, useRef, useEffect, useLayoutEffect, createContext, useContext, Fragment, type ReactNode, type DragEvent as RDragEvent, type TouchEvent as RTouchEvent } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import {
  addDays, addMonths, startOfWeek, endOfWeek, startOfMonth, endOfMonth, format, isSameDay,
} from 'date-fns'
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Loader2, Camera, X, Check, CheckCircle2, RotateCcw, Search, Film, AlignLeft, Image as ImageIcon, Circle, Inbox, Settings, CalendarRange, ExternalLink, CheckSquare, Palette, Scissors, Sparkles, Instagram, Music2, Send } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { contentPlanApi, projectsApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { isProductionOnly } from '@/lib/permissions'
import AutoPlanModal, { type AutoRules } from './AutoPlanModal'
import { tiktokPending } from './tiktok'
import { useHistoryOverlay } from '@/lib/navMemory'
import ShootActors from '@/components/casting/ShootActors'
import { usePatchUrl } from '@/lib/urlState'

export type Ev = {
  id: string; itemId?: string; shootId?: string; kind: 'shoot' | 'publication'; date: string
  projectId: string; projectName: string
  title?: string; time?: string | null; location?: string | null; note?: string | null
  contentType?: string; topic?: string | null; scriptText?: string | null; status?: string; assigneeName?: string | null
  taskId?: string | null; taskStatus?: string | null; durationMin?: number | null
  count?: number // фактически опубликовано за день (сторис) — для заливки статуса на странице «Сторисы»
  // Производная задача подготовки (авто под рилс/пост): reelId — id родителя (для линии-связки),
  // reelDate — дата публикации родителя, parentKind — тип родителя ('reel'→съёмка, 'post'→дизайн).
  derived?: boolean; reelId?: string; reelDate?: string | null; parentKind?: string | null
  // Этап подготовки: 'shoot' — съёмка, 'edit' — монтаж, 'design' — макет.
  // У рилса карточек подготовки две (съёмка и монтаж), тип родителя их не различает.
  prepStage?: 'shoot' | 'edit' | 'design' | null
  // Где снимаем (09.11.2026): студия, у клиента или другое место; location — подпись.
  placeKind?: PlaceKind | null
  // TikTok (14.11.2026): нужен ли он публикации и когда отметили «выложено».
  tiktok?: boolean; tiktokAt?: string | null
  /** Проект выходит и в Telegram-канале (16.12.2026) — только подсказка. */
  telegram?: boolean
}
// Статус дня по сторис на странице «Сторисы»: сделано (цель достигнута) / частично / не сделано.
export type SDay = 'done' | 'partial' | 'none'
const SDAY_COLOR: Record<SDay, string> = { done: '#4bc98a', partial: '#e8b04b', none: '#eb5b5b' }
const SDAY_LABEL: Record<SDay, string> = { done: 'сделано', partial: 'частично', none: 'не сделано' }
// Где снимаем (09.11.2026): пусто — студия, '@client' — адрес клиента с
// вкладки «Клиент», иначе — вписанное место. Так же на сервере
// (backend/src/common/shoot-place.ts).
const CLIENT_PLACE = '@client'
type PlaceKind = 'studio' | 'client' | 'other'
const placeKindOf = (v?: string | null): PlaceKind => {
  const t = (v || '').trim()
  return !t ? 'studio' : t === CLIENT_PLACE ? 'client' : 'other'
}
/** Подпись и вид места после правки — как их отдаёт календарь. */
const placePatch = (raw: string | null) => {
  const k = placeKindOf(raw)
  return { placeKind: k, location: k === 'studio' ? null : k === 'client' ? 'У клиента' : (raw || '').trim() }
}
/** Сохранённое место у события календаря (там подпись и вид). */
const rawPlaceOf = (e: Ev): string | null => {
  const k = e.placeKind || (e.location ? 'other' : 'studio')
  return k === 'client' ? CLIENT_PLACE : k === 'other' ? (e.location || null) : null
}
function plural(n: number, one: string, few: string, many: string) {
  const d = n % 10, h = n % 100
  if (d === 1 && h !== 11) return one
  if (d >= 2 && d <= 4 && (h < 10 || h >= 20)) return few
  return many
}
/** Что меняют у съёмки из её окна: день, время, место. */
type ShootPatch = { publishDate?: string; publishTime?: string | null; shootPlace?: string | null }
const DEFAULT_DUR = 60 // длительность съёмки по умолчанию (мин)
const DUR_OPTIONS = [30, 60, 90, 120, 180] // варианты длительности в модалке
const fmtDur = (m: number) => m % 60 === 0 ? `${m / 60}ч` : m < 60 ? `${m}м` : `${Math.floor(m / 60)}ч ${m % 60}м`
const addMinToTime = (t: string, add: number) => { const p = /^(\d{1,2}):(\d{2})/.exec(t); if (!p) return t; const tot = +p[1] * 60 + +p[2] + add; return `${String(Math.floor(tot / 60) % 24).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}` }

/** «Сделано» для публикации: опубликовано ИЛИ связанная задача выполнена. */
// Сделано; у публикации — ещё и в TikTok, если он нужен (14.11.2026).
const isDone = (e: Ev) => (e.status === 'published' || e.taskStatus === 'done') && !tiktokPending(e)
type Proj = {
  id: string; name: string; startDate?: string | null; endDate?: string | null; cycleStartDay?: number | null; cycleAnchor?: string | null; normReels?: number | null; normPosts?: number | null
  // Авторасстановка: специалисты проекта, «мой ли проект» (для «Мои / Все») и сохранённые правила.
  specialistIds?: string[]; mine?: boolean; autoPlan?: AutoRules | null
  /** Адрес съёмок из карточки проекта — подсказка у «Места» съёмки. */
  shootAddress?: string | null
  /** На паузе (16.12.2026): в общем календаре проекта нет. */
  paused?: boolean; pausedAt?: string | null
}
type CalData = { from: string; to: string; events: Ev[]; projects: Proj[]; backlog: Ev[] }
type View = 'month' | 'week' | 'day' | 'stories'

// ─── мягкая палитра (Notion-стиль), адаптивная к теме ─────────────────
// Иконка по типу контента — тип виден сразу, без чтения текста.
const TYPE_ICON: Record<string, any> = {
  reel: Film, video: Film, design: ImageIcon, story: Circle,
  post: AlignLeft, ad: AlignLeft, carousel: ImageIcon, other: AlignLeft,
}

// Этап задачи подготовки. Легаси-карточки поля не имеют — там этап выводим
// из типа родителя, как было до появления монтажа.
export type PrepStage = 'shoot' | 'edit' | 'design'
export const prepStageOf = (e: { prepStage?: string | null; parentKind?: string | null }): PrepStage =>
  e.prepStage === 'edit' ? 'edit'
    : e.prepStage === 'design' ? 'design'
    : e.parentKind === 'post' ? 'design' : 'shoot'

// Задача подготовки (kind 'shoot'): съёмка (Camera), монтаж (Scissors), дизайн (Palette).
// parentIcon — иконка родителя (для карточки в модалке), forWhat — «рилса»/«поста».
const PREP_META = {
  shoot:  { label: 'Съёмка', Icon: Camera,   parentIcon: Film,      forWhat: 'рилса', verb: 'Снять',        doneLabel: 'Снято' },
  edit:   { label: 'Монтаж', Icon: Scissors, parentIcon: Film,      forWhat: 'рилса', verb: 'Смонтировать', doneLabel: 'Смонтировано' },
  design: { label: 'Дизайн', Icon: Palette,  parentIcon: ImageIcon, forWhat: 'поста', verb: 'Сделать',      doneLabel: 'Готово' },
} as const
/** Монтаж в умном календаре не показываем (решение владельца 11.10.2026):
 *  это дело видеографа и монтажёра, карточка живёт в кабинете монтажёра.
 *  Сами задачи монтажа создаются и назначаются как раньше — здесь их только
 *  не рисуем, чтобы разгрузить календарь. */
const isEditPrep = (e: Ev) => e.kind === 'shoot' && prepStageOf(e) === 'edit'
function prepMeta(e: { prepStage?: string | null; parentKind?: string | null }) {
  return PREP_META[prepStageOf(e)]
}

// Цвет проекта — стабильный по projectId; средние тона читаются в обеих темах.
// Палитра максимально разнесённых оттенков (14 шт.) — по кругу цветового тона.
// Серого нет — он у проектов на паузе (17.12.2026); палитра как в smmShared.ts.
const PROJ_COLORS = ['#e0865a', '#d9b74a', '#a7c14f', '#5fbd80', '#3fb6a0', '#4aa6cf', '#6f8bea', '#9a7be0', '#c77be0', '#e07ac0', '#e07a90', '#d0616a', '#c08a5a', '#7cc35e']
// Цвет назначается по позиции проекта в отсортированном списке — так у разных
// проектов цвета гарантированно разные (пока их не больше длины палитры),
// а не «по хешу», где случались совпадения. Реестр заполняет assignProjectColors.
const _projColorMap = new Map<string, string>()
export function assignProjectColors(ids: string[]): void {
  const uniq = [...new Set(ids.map(String))].sort()
  _projColorMap.clear()
  uniq.forEach((id, i) => _projColorMap.set(id, PROJ_COLORS[i % PROJ_COLORS.length]))
}
function projColor(id: string): string {
  const mapped = _projColorMap.get(String(id))
  if (mapped) return mapped
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return PROJ_COLORS[h % PROJ_COLORS.length]
}
// Мягкая заливка пилюли в цвет проекта (тон проступает над фоном страницы).
function projFill(id: string): { background: string; color: string } {
  const c = projColor(id)
  return { background: `color-mix(in srgb, ${c} 16%, transparent)`, color: c }
}

const TYPE_LABEL: Record<string, string> = {
  reel: 'Reel', story: 'Сторис', post: 'Пост', design: 'Макет',
  ad: 'Реклама', video: 'Видео', carousel: 'Карусель', other: 'Контент',
}

// ─── категории для точек (таб «Сторисы») ──────────────────────────────
// ─── фильтр по типу в шапке: Reels · Макет · Съёмка · Одноразовые задачи ──
// «Одноразовые задачи» = всё, что относится к проекту «Одноразовые съёмки».
type FKind = 'reel' | 'design' | 'shoot' | 'edit' | 'designprep' | 'oneoff'
// «Монтаж» в фильтре нет: карточки монтажа в этом календаре не показываются (см. isEditPrep).
const FKINDS: FKind[] = ['reel', 'design', 'shoot', 'designprep', 'oneoff']
const FKIND_LABEL: Record<FKind, string> = { reel: 'Reels', design: 'Макет', shoot: 'Съёмка', edit: 'Монтаж', designprep: 'Дизайн', oneoff: 'Одноразовые задачи' }
const FKIND_ICON: Record<FKind, any> = { reel: Film, design: ImageIcon, shoot: Camera, edit: Scissors, designprep: Palette, oneoff: CheckSquare }
const ONEOFF_RE = /одноразов/i
function matchesFKind(e: Ev, k: FKind): boolean {
  if (k === 'oneoff') return ONEOFF_RE.test(e.projectName || '')
  if (k === 'reel') return e.kind === 'publication' && (e.contentType === 'reel' || e.contentType === 'video')
  // Задачи подготовки (kind 'shoot') различаются этапом: съёмка / монтаж / дизайн.
  if (k === 'shoot') return e.kind === 'shoot' && prepStageOf(e) === 'shoot'
  if (k === 'edit') return e.kind === 'shoot' && prepStageOf(e) === 'edit'
  if (k === 'designprep') return e.kind === 'shoot' && prepStageOf(e) === 'design'
  return e.kind === 'publication' && e.contentType === 'design'
}
// Какой фильтр «раскрывает» задачу подготовки (делает её не-призраком).
const PREP_FKIND: Record<PrepStage, FKind> = { shoot: 'shoot', edit: 'edit', design: 'designprep' }
const prepFKind = (e: { prepStage?: string | null; parentKind?: string | null }): FKind => PREP_FKIND[prepStageOf(e)]

// Контекст выделения: клик по событию подсвечивает его пару (съёмка↔рилс) и линию,
// остальное гасится; двойной клик открывает карточку. reel = id рилс-события активной пары.
// ids/reel — «в фокусе» пара (наведение имеет приоритет над кликом); active — есть ли фокус вообще
// (в покое линии бледные). onHover — навёл/увёл курсор с карточки.
type SelState = { ids: Set<string>; reel: string | null; active: boolean; onSelect: (e: Ev | null) => void; onHover: (e: Ev | null) => void; ghosts?: Set<string> }
const SelCtx = createContext<SelState>({ ids: new Set(), reel: null, active: false, onSelect: () => {}, onHover: () => {} })

// Линии-связки убраны: связь «съёмка → её выход» теперь пишется числом прямо на
// карточке подготовки. Для этого карточке нужен её родитель — ищем по itemId.
type PubState = { byItem: Map<string, Ev>; today: string; soon: string }
const PubCtx = createContext<PubState>({ byItem: new Map(), today: '', soon: '' })

// ─── helpers ──────────────────────────────────────────────────────────
export function monthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  const s = new Date(y, m - 1, 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
/** Телефон. Календарь-сетка на такой ширине не работает (7 колонок по 50px,
 *  карточки в 16px, перенос — нативным drag&drop, которого на тач-устройствах
 *  просто нет), поэтому ниже 640px рисуем отдельный планировщик. */
function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const on = () => setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const todayIso = () => new Date().toLocaleDateString('en-CA')

function parseTime(t?: string | null): { h: number; m: number } | null {
  if (!t) return null
  const m = /^(\d{1,2})(?::(\d{2}))?/.exec(String(t).trim())
  if (!m) return null
  const h = +m[1], mm = m[2] ? +m[2] : 0
  if (h < 0 || h > 23) return null
  return { h, m: mm }
}
function matchSearch(e: Ev, q: string): boolean {
  if (!q) return true
  const hay = [e.projectName, e.topic, e.title, e.location, e.contentType, TYPE_LABEL[e.contentType || ''], e.assigneeName]
    .filter(Boolean).join(' ').toLowerCase()
  return hay.includes(q.toLowerCase())
}

type Cell = { label: number; inMonth: boolean; iso: string | null }
export function buildCells(ym: string): Cell[] {
  const [y, m] = ym.split('-').map(Number)
  const startWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const daysInMonth = new Date(y, m, 0).getDate()
  const prevDays = new Date(y, m - 1, 0).getDate()
  const total = Math.ceil((startWeekday + daysInMonth) / 7) * 7
  const out: Cell[] = []
  for (let i = 0; i < total; i++) {
    const dn = i - startWeekday + 1
    if (dn < 1) out.push({ label: prevDays + dn, inMonth: false, iso: null })
    else if (dn > daysInMonth) out.push({ label: dn - daysInMonth, inMonth: false, iso: null })
    else out.push({ label: dn, inMonth: true, iso: `${ym}-${String(dn).padStart(2, '0')}` })
  }
  return out
}

const DOW = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const MAX_PER_DAY = 4
// 'yyyy-MM' → Date (1-е число) — для непрерывного скролла месяцев.
const ymToDate = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1) }
const HOUR_PX = 50
const VIEWS: { k: View; label: string }[] = [
  { k: 'month', label: 'Месяц' }, { k: 'week', label: 'Неделя' }, { k: 'day', label: 'День' },
]

// ── Адрес страницы (08.11.2026, вторая волна «Назад») ──
// Вид, фильтры по проектам и типам и показанная дата живут в адресе с заменой
// шага: вернулись «Назад» — календарь там же, шагов истории не прибавилось.
// Встроенный календарь (вкладка «Контент-план» карточки проекта) пишет свои
// ключи с буквой «c», чтобы не путаться с ключами карточки; фильтра по
// проекту там в адресе нет — проект и так один.
type UrlKeys = { view: string; type: string; date: string; proj: string | null }
const URL_KEYS: UrlKeys = { view: 'view', type: 'type', date: 'd', proj: 'p' }
const URL_KEYS_EMBEDDED: UrlKeys = { view: 'cview', type: 'ctype', date: 'cd', proj: null }
// «Сторисы» — давно своя страница, в адресе такого вида быть не может.
const URL_VIEWS: readonly string[] = ['month', 'week', 'day']
/** 'ГГГГ-ММ-ДД' из адреса → дата; кривое или несуществующее число — null. */
function parseUrlDay(v: string | null): Date | null {
  const m = v ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null
  if (!m) return null
  const y = +m[1], mo = +m[2], d = +m[3]
  const dt = new Date(y, mo - 1, d)
  return y >= 2000 && y <= 2100 && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : null
}
const parseUrlList = (v: string | null): string[] => (v ? v.split(',').filter(Boolean) : [])

// ═══════════════════════════════════════════════════════════════════════
/** Наблюдателю авторасстановку не предлагаем — пустая карта «нечего расставлять». */
const NO_AUTO = new Map<string, number>()
/** Отказ сервера по правилам (27.11.2026) — например, продюсер ставит съёмку
 *  в прошлое или позже выхода рилса: его текст понятнее общего «не удалось».
 *  При сбое (не 400/403) — общий текст. */
const refusalText = (e: any, fallback: string): string => {
  const st = e?.response?.status
  const m = e?.response?.data?.message
  return (st === 400 || st === 403) && typeof m === 'string' && m.trim() ? m : fallback
}
/** Кто правит умный календарь (основной или второй ролью) — как на сервере. */
const SMM_EDIT_ROLES = ['admin', 'founder', 'smm_director', 'smm_specialist', 'producer']
/** Руководство СММ — правит любой проект. */
const SMM_MGMT_ROLES = ['admin', 'founder', 'smm_director']

export default function SmmPage({ embeddedProjectId }: { embeddedProjectId?: string } = {}) {
  const navigate = useNavigate()
  // Раздел: 'smm' — обычный СММ-календарь, 'dev' — тот же календарь, но
  // с проектами «Разработки» (провайдер стоит на роутах /dev/*).
  const user = useAuthStore(s => s.user)
  // Менеджер по продажам календарь только смотрит (решение владельца
  // 11.10.2026): не перетаскивает, не отмечает, не правит карточки и цикл.
  // 15.11.2026: «только смотрит» — каждый, у кого НИ основная, НИ вторая роль
  // не правит СММ (дизайнер со второй ролью МП попадает в раздел, но сервер
  // его правки отклонит). Правят: руководство, СММ-специалист, продюсер.
  const myRoles = [user?.role, (user as any)?.secondaryRole].filter(Boolean) as string[]
  const readOnly = !myRoles.some(r => SMM_EDIT_ROLES.includes(r))
  // Руководство СММ правит любой проект; специалист — только свои (ниже).
  const smmMgmt = myRoles.some(r => SMM_MGMT_ROLES.includes(r))
  // Полная очистка контента стирает и вышедшие публикации — только админ и
  // основатель (28.11.2026), сервер держит то же правило.
  const canClearContent = myRoles.some(r => r === 'admin' || r === 'founder')
  const isProducer = myRoles.includes('producer')
  // Продюсер (09.11.2026): производство — съёмки и дизайн — двигает и правит
  // как СММ-специалист, публикации (рилсы, посты) только смотрит. Сервер
  // держит то же правило.
  const prodOnly = isProductionOnly(user?.role, (user as any)?.secondaryRole)
  // Съёмки видят видеографы и продюсер всегда (продюсер их организует,
  // 09.11.2026); остальные — только когда выбран проект (фильтр по плитке).
  const isVideographer = ['videographer', 'video_editor', 'producer'].includes(user?.role ?? '')
    || ['videographer', 'video_editor', 'producer'].includes((user as any)?.secondaryRole ?? '')
  const isPhone = useIsPhone()
  // Начальные вид, дата и фильтры — из адреса (см. URL_KEYS), дальше адрес —
  // зеркало состояния (эффект ниже).
  const [urlParams] = useSearchParams()
  const patchUrl = usePatchUrl()
  const K = embeddedProjectId ? URL_KEYS_EMBEDDED : URL_KEYS
  const [view, setView] = useState<View>(() => {
    const v = urlParams.get(K.view)
    return v && URL_VIEWS.includes(v) ? v as View : 'month'
  })
  const [cursor, setCursor] = useState(() => parseUrlDay(urlParams.get(K.date)) ?? new Date())
  // Счётчик явной навигации (стрелки/«Сегодня») — по нему непрерывный месячный вид прокручивается к месяцу.
  const [scrollSeq, setScrollSeq] = useState(0)
  // Фильтр по проектам — множественный выбор (пусто = все проекты).
  // Во встроенном режиме (страница проекта) сразу выбираем этот проект — чтобы
  // показывались подсветка цикла и его съёмки.
  const [selProjects, setSelProjects] = useState<Set<string>>(() => embeddedProjectId
    ? new Set([embeddedProjectId])
    : new Set(K.proj ? parseUrlList(urlParams.get(K.proj)) : []))
  const [search, setSearch] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const toggleProject = (id: string) => setSelProjects(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    return next
  })
  // Фильтр по типу в шапке (пусто = все типы).
  const [selTypes, setSelTypes] = useState<Set<FKind>>(() =>
    new Set(parseUrlList(urlParams.get(K.type)).filter((k): k is FKind => (FKINDS as string[]).includes(k))))
  const toggleType = (k: FKind) => setSelTypes(prev => {
    const next = new Set(prev)
    if (next.has(k)) next.delete(k); else next.add(k)
    return next
  })
  const clearTypes = () => setSelTypes(new Set())

  // Зеркало в адресе: состояние — источник правды, адрес догоняет его одной
  // заменой шага и только по своим ключам. Почему не наоборот: на телефоне
  // типы меняют в шторке, а шторка — свой шаг истории (useHistoryOverlay);
  // закрыли её — история вернулась на шаг ниже, где в адресе ещё старый
  // фильтр, и зеркало тут же дописывает туда текущий. И лента месяца/недели
  // сообщает видимый месяц из прокрутки — запись адреса из устаревшего
  // замыкания тут ничего не затрёт.
  const urlWant = useMemo(() => {
    const w: Record<string, string | null> = {
      [K.view]: view === 'month' ? null : view,
      [K.type]: FKINDS.filter(k => selTypes.has(k)).join(',') || null,
      [K.date]: isSameDay(cursor, new Date()) ? null : iso(cursor),
    }
    if (K.proj) w[K.proj] = [...selProjects].join(',') || null
    return w
  }, [K, view, selTypes, cursor, selProjects])
  useEffect(() => {
    const diff = Object.keys(urlWant).filter(k => urlParams.get(k) !== urlWant[k])
    if (diff.length === 0) return
    if (diff.some(k => k !== K.date)) { patchUrl(urlWant); return }
    // Сменилась только дата — значит, листают ленту: пишем, когда прокрутка
    // замрёт, а не на каждом месяце (каждая запись адреса — перерисовка страницы).
    const t = window.setTimeout(() => patchUrl(urlWant), 400)
    return () => window.clearTimeout(t)
  }, [K, urlWant, urlParams, patchUrl])

  // Телефон всегда показывает месяц (планировщик): «День» из адреса, открытого
  // на телефоне, не должен сужать загрузку до одного дня.
  const dataView: View = isPhone ? 'month' : view
  const { from, to } = useMemo(() => {
    if (dataView === 'day') return { from: iso(cursor), to: iso(cursor) }
    if (dataView === 'stories') return { from: iso(startOfMonth(cursor)), to: iso(endOfMonth(cursor)) }
    // Месяц И неделя — непрерывные ленты: грузим ШИРОКОЕ окно ±1 год (по году курсора). Ключ меняется
    // редко (только при переходе через год), поэтому задачи есть сразу во всей ленте, без подзагрузки
    // на каждый месяц/неделю — иначе они «выскакивают» и лента прыгает.
    const y = cursor.getFullYear()
    return { from: iso(new Date(y - 1, 0, 1)), to: iso(new Date(y + 1, 11, 31)) }
  }, [dataView, cursor])

  // Ключ кэша один на всех: и запрос, и оптимистичные правки. Раньше правки
  // адресовались в ['smm-calendar', from, to] — в ключ, которого нет:
  // карточка «оживала» только после ответа сервера. Второй элемент 'smm'
  // остался с тех пор, как календарь обслуживал и раздел «Разработка»:
  // так ключ совпадает со страницами проектов и окном авторасстановки.
  const calKey = useMemo(() => ['smm-calendar', 'smm', from, to], [from, to])

  const { data, isLoading } = useQuery<CalData>({
    queryKey: calKey,
    queryFn: () => contentPlanApi.smmCalendar({ from, to }),
    placeholderData: keepPreviousData,
  })

  // «Мои проекты / Все»: SMM-специалист по умолчанию видит только свои проекты
  // (менеджер, участник или назначенный специалист) — решение владельца 06.10.2026.
  const isSpecialist = user?.role === 'smm_specialist' || (user as any)?.secondaryRole === 'smm_specialist'
  const [scope, setScopeState] = useState<'mine' | 'all'>(() => {
    try { const v = localStorage.getItem('smmScope'); if (v === 'mine' || v === 'all') return v } catch { /* нет доступа */ }
    return isSpecialist ? 'mine' : 'all'
  })
  // Смена «Мои / Все» сбрасывает фильтр по проектам: иначе мог остаться выбранным проект вне списка.
  const setScope = (v: 'mine' | 'all') => {
    setScopeState(v); setSelProjects(new Set())
    try { localStorage.setItem('smmScope', v) } catch { /* нет доступа */ }
  }
  const rawProjects = data?.projects ?? []
  const mineIds = new Set(rawProjects.filter(p => p.mine).map(p => p.id))
  // Право править карточку (15.11.2026, так же проверяет сервер): руководство —
  // везде; продюсер — производство (съёмки, монтаж, дизайн) в любом проекте;
  // СММ-специалист — только свои проекты (projects[].mine из smm-calendar).
  const canEditProject = (pid: string) => !readOnly && !prodOnly && (smmMgmt || mineIds.has(pid))
  const canEditEv = (e: Ev) => {
    if (readOnly) return false
    if (smmMgmt) return true
    if (e.kind === 'shoot' && isProducer) return true
    if (prodOnly) return false
    return mineIds.has(e.projectId)
  }
  // Только раздел СММ: тот же календарь в «Разработке» живёт по-старому.
  // Проекты на паузе (16.12.2026) в календаре не видны — и в счёт «Мои / Все» не идут.
  const liveProjects = rawProjects.filter(p => !p.paused)
  const liveMine = liveProjects.filter(p => mineIds.has(p.id)).length
  const showScope = !embeddedProjectId && liveMine > 0 && liveMine < liveProjects.length
  const mineOnly = showScope && scope === 'mine'
  const inScope = (pid: string) => !mineOnly || mineIds.has(pid)
  // Встроенный режим: показываем только выбранный проект (ограничиваем данные у истока).
  // Сторис проекта на паузе сервер присылает (их ведёт «Архив историй»), но в
  // календаре проекта на паузе нет совсем (16.12.2026).
  const pausedIds = new Set(rawProjects.filter(p => p.paused).map(p => p.id))
  const allEvents = (data?.events ?? []).filter(e => (embeddedProjectId ? e.projectId === embeddedProjectId : !pausedIds.has(e.projectId)) && inScope(e.projectId) && !isEditPrep(e))
  // Проект на паузе (16.12.2026) в общем календаре не показываем — его карточек
  // сервер и так не присылает; на странице самого проекта он остаётся.
  const projects = rawProjects.filter(p => (embeddedProjectId ? p.id === embeddedProjectId : !p.paused) && inScope(p.id))
  const backlog = (data?.backlog ?? []).filter(b => (!embeddedProjectId || b.projectId === embeddedProjectId) && inScope(b.projectId) && !isEditPrep(b))
  // Проекты из адреса, которых в списке нет (архив, чужая ссылка, режим «Мои»),
  // убираем при первой загрузке: иначе календарь пустой без видимой причины.
  const urlProjChecked = useRef(!!embeddedProjectId)
  useEffect(() => {
    if (urlProjChecked.current || !data) return
    urlProjChecked.current = true
    const known = new Set(projects.map(p => p.id))
    setSelProjects(prev => [...prev].every(id => known.has(id)) ? prev : new Set([...prev].filter(id => known.has(id))))
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
  const today = todayIso()
  // Родитель карточки подготовки: по нему берём дату выхода и понимаем, вышел ли он.
  const pubByItem = useMemo(() => {
    const m = new Map<string, Ev>()
    for (const e of allEvents) if (e.kind === 'publication' && e.itemId) m.set(e.itemId, e)
    return m
  }, [allEvents])
  const soonIso = useMemo(() => iso(addDays(new Date(), 1)), [])

  // Назначаем каждому проекту свой цвет по индексу — все id из проектов,
  // событий и бэклога, чтобы у любого проекта цвет был уникальным.
  // Берём ВСЕ проекты из ответа, а не отфильтрованные: иначе при «Мои / Все»
  // у проекта менялся бы цвет.
  const projIds = useMemo(() => {
    const s = new Set<string>()
    for (const p of data?.projects ?? []) s.add(String(p.id))
    for (const e of data?.events ?? []) if (e.projectId) s.add(String(e.projectId))
    for (const b of data?.backlog ?? []) if (b.projectId) s.add(String(b.projectId))
    return [...s].sort()
  }, [data])
  useMemo(() => assignProjectColors(projIds), [projIds.join(',')])

  const qc = useQueryClient()
  const [detail, setDetail] = useState<Ev | null>(null)
  const openDetail = (e: Ev) => setDetail(e) // двойной клик — карточка (съёмки тоже открываются как обычно)
  // Фокус пары (съёмка↔рилс): наведение имеет приоритет над кликом. В покое (нет фокуса) линии бледные.
  const [sel, setSel] = useState<string | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const onSelect = (e: Ev | null) => setSel(e ? e.id : null)
  const onHover = (e: Ev | null) => setHoverId(e ? e.id : null)
  const focus = hoverId ?? sel
  const selInfo = useMemo<{ ids: Set<string>; reel: string | null }>(() => {
    const e0 = focus ? allEvents.find(x => x.id === focus) : null
    if (!e0) return { ids: new Set(), reel: null }
    const ids = new Set<string>([e0.id])
    let reel: string | null = null
    if (e0.kind === 'shoot' && e0.reelId) { reel = `item:${e0.reelId}`; ids.add(reel) }        // клик по съёмке → её рилс
    else if (e0.kind === 'publication' && e0.itemId) {                                          // клик по рилсу → его съёмка
      const shoot = allEvents.find(x => x.kind === 'shoot' && x.reelId === e0.itemId)
      if (shoot) { ids.add(shoot.id); reel = e0.id }
    }
    return { ids, reel }
  }, [focus, allEvents])
  // { done } — Instagram (статус), { tiktok } — «выложено в TikTok» (14.11.2026).
  const markBody = (ev: Ev, v: { done?: boolean; tiktok?: boolean }) =>
    v.tiktok !== undefined ? { tiktok: v.tiktok } : { status: v.done ? 'published' : 'planned' }
  const markMut = useMutation({
    mutationFn: ({ ev, done, tiktok }: { ev: Ev; done?: boolean; tiktok?: boolean; keepOpen?: boolean }) =>
      ev.itemId
        ? contentPlanApi.smartUpdate(ev.itemId, markBody(ev, { done, tiktok }))
        : Promise.reject(new Error('Съёмку из старой доски отметить нельзя')),
    // Галочка должна срабатывать мгновенно: правим кэш на месте и закрываем
    // карточку, запрос уходит фоном. Снимая отметку, гасим и статус задачи —
    // иначе isDone() продолжал бы считать её выполненной.
    onMutate: async ({ ev, done, tiktok, keepOpen }) => {
      // Отметки площадок в окне публикации — окно остаётся открытым, чтобы
      // отметить вторую площадку сразу.
      if (!keepOpen) setDetail(null)
      await qc.cancelQueries({ queryKey: calKey })
      const prev = qc.getQueryData<CalData>(calKey)
      qc.setQueryData<CalData>(calKey, old => old ? {
        ...old,
        events: old.events.map(x => x.itemId && x.itemId === ev.itemId
          ? (tiktok !== undefined
            ? { ...x, tiktokAt: tiktok ? format(new Date(), 'yyyy-MM-dd') : null }
            : { ...x, status: done ? 'published' : 'planned', taskStatus: done ? 'done' : null })
          : x),
      } : old)
      return { prev }
    },
    onError: (_e, _v, ctx: any) => {
      if (ctx?.prev) qc.setQueryData(calKey, ctx.prev)
      toast.error('Не удалось обновить')
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }) },
  })
  // Длительность съёмки: оптимистично меняем в кэше — карточка сразу меняет высоту.
  const durMut = useMutation({
    mutationFn: ({ itemId, min }: { itemId: string; min: number }) => contentPlanApi.smartUpdate(itemId, { durationMin: min }),
    onMutate: async ({ itemId, min }) => {
      const key = calKey
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<CalData>(key)
      qc.setQueryData<CalData>(key, old => old ? { ...old, events: old.events.map(e => e.itemId === itemId ? { ...e, durationMin: min } : e) } : old)
      return { prev, key }
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev); toast.error('Не удалось изменить длительность') },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }) },
  })
  // Время и место съёмки из окна съёмки (07.11.2026): накануне СММ ставит
  // время, а если снимают не по адресу проекта — другое место.
  const shootMut = useMutation({
    mutationFn: ({ itemId, patch }: { itemId: string; patch: ShootPatch }) =>
      contentPlanApi.smartUpdate(itemId, patch),
    onMutate: async ({ itemId, patch }) => {
      const key = calKey
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<CalData>(key)
      const upd = (e: Ev): Ev => e.itemId !== itemId ? e : {
        ...e,
        // Отменённой съёмке назначили день — она снова в работе (так и на сервере).
        ...(patch.publishDate ? { date: patch.publishDate, ...(e.status === 'cancelled' ? { status: 'planned' } : {}) } : {}),
        ...('publishTime' in patch ? { time: patch.publishTime ?? null } : {}),
        ...('shootPlace' in patch ? placePatch(patch.shootPlace ?? null) : {}),
      }
      qc.setQueryData<CalData>(key, old => old ? { ...old, events: old.events.map(upd) } : old)
      return { prev, key }
    },
    onError: (e: any, _v: any, ctx: any) => { if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev); toast.error(refusalText(e, 'Не удалось сохранить съёмку')) },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }) },
  })
  const shootAddressOf = (pid: string) => rawProjects.find(p => p.id === pid)?.shootAddress ?? null
  // «Снять вместе» (09.11.2026): другие съёмки проекта — на тот же день,
  // время и место. Один заход в студию вместо нескольких.
  const togetherMut = useMutation({
    mutationFn: async ({ ids, date, time, place }: { ids: string[]; date: string; time: string | null; place: string | null }) => {
      for (const id of ids) await contentPlanApi.smartUpdate(id, { publishDate: date, publishTime: time, shootPlace: place })
    },
    onMutate: async ({ ids, date, time, place }) => {
      const key = calKey
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<CalData>(key)
      const set = new Set(ids)
      qc.setQueryData<CalData>(key, old => old ? {
        ...old,
        events: old.events.map(e => e.itemId && set.has(e.itemId) ? { ...e, date, time, ...placePatch(place) } : e),
      } : old)
      return { prev, key }
    },
    onSuccess: (_d, v) => toast.success(v.ids.length === 1 ? 'Съёмка перенесена' : `Перенесено съёмок: ${v.ids.length}`),
    onError: (e: any, _v: any, ctx: any) => { if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev); toast.error(refusalText(e, 'Не удалось перенести съёмки')) },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }) },
  })
  /** Другие съёмки того же проекта в пределах двух недель, ещё не снятые и
   *  не позже выхода своего рилса, — их можно снять в тот же день. */
  const togetherFor = (d: Ev): Ev[] => {
    if (d.kind !== 'shoot' || !d.itemId || !d.date || prepStageOf(d) !== 'shoot' || d.date < today) return []
    const base = new Date(`${d.date}T00:00:00`).getTime()
    return (data?.events ?? []).filter(x => x.kind === 'shoot' && !!x.itemId && x.itemId !== d.itemId
      && x.projectId === d.projectId && prepStageOf(x) === 'shoot' && !!x.date && x.date !== d.date && x.date >= today
      && !isDone(x) && x.status !== 'cancelled'
      && Math.abs(new Date(`${x.date}T00:00:00`).getTime() - base) <= 14 * 864e5
      && (!x.reelDate || x.reelDate >= d.date))
      .sort((a, b) => a.date.localeCompare(b.date))
  }
  // Сохранение названия/описания позиции (из окна события) — оптимистично, чтобы
  // подпись на карточке обновилась сразу.
  const saveInfoMut = useMutation({
    mutationFn: ({ itemId, patch }: { itemId: string; patch: { topic?: string; scriptText?: string | null } }) =>
      contentPlanApi.update(itemId, patch),
    onMutate: async ({ itemId, patch }) => {
      const key = calKey
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<CalData>(key)
      qc.setQueryData<CalData>(key, old => old ? {
        ...old,
        events: old.events.map(e => e.itemId === itemId ? { ...e, ...patch } : e),
        backlog: old.backlog.map(b => b.itemId === itemId ? { ...b, ...patch } : b),
      } : old)
      return { prev, key }
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev); toast.error('Не удалось сохранить') },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }) },
  })

  // Настройки проекта — день старта месячного цикла. Открывается по шестерёнке
  // на плитке «Не запланировано», сохраняет в project.smmData.cycleStartDay.
  const [projSettings, setProjSettings] = useState<Proj | null>(null)
  const openProjSettings = (id: string) => {
    // Наблюдателю, продюсеру и специалисту чужого проекта настройки цикла не
    // открываем — ведём на страницу проекта.
    if (!canEditProject(id)) { navigate(`/smm/projects/${id}`); return }
    const p = projects.find(x => x.id === id)
    if (p) setProjSettings(p)
  }
  const cycleMut = useMutation({
    mutationFn: async ({ id, day, normReels, normPosts, anchor }: { id: string; day: number | null; normReels: number | null; normPosts: number | null; anchor: string | null }) => {
      await projectsApi.setSmmCycle(id, { day, normReels, normPosts, anchor })
      // Довести незапланированные заготовки ровно до нормы (только при сохранении).
      await contentPlanApi.smartGenerate({ projectId: id, reels: normReels ?? 0, posts: normPosts ?? 0 })
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }); toast.success('Цикл проекта сохранён'); setProjSettings(null) },
    onError: () => toast.error('Не удалось сохранить цикл'),
  })
  const clearMut = useMutation({
    mutationFn: (id: string) => contentPlanApi.smartClear(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }); toast.success('Контент проекта очищен') },
    onError: () => toast.error('Не удалось очистить'),
  })

  const dragRef = useRef<Ev | null>(null)
  const [dragOverKey, setDragOverKey] = useState<string | null>(null)
  // Оптимистичный перенос: правим кэш ПРЯМО на месте — событие мгновенно
  // переезжает на дату (и уходит из «Не запланировано»), фоновый запрос лишь
  // сохраняет. Никакого рефетча/затемнения; при ошибке — откат.
  const moveMut = useMutation({
    // time: undefined — не трогаем время; string — ставим час; null — снимаем (всё-день).
    mutationFn: ({ ev, dateStr, time }: { ev: Ev; dateStr: string | null; time?: string | null }) =>
      ev.itemId
        ? contentPlanApi.smartUpdate(ev.itemId, { publishDate: dateStr, ...(time !== undefined ? { publishTime: time } : {}) })
        : contentPlanApi.updateShootSession(ev.shootId!, { date: dateStr, ...(time !== undefined ? { time } : {}) }),
    onMutate: async ({ ev, dateStr, time }) => {
      const key = calKey
      await qc.cancelQueries({ queryKey: key })
      const prev = qc.getQueryData<CalData>(key)
      qc.setQueryData<CalData>(key, old => {
        if (!old) return old
        let events = old.events.filter(e => e.id !== ev.id)
        const backlog = old.backlog.filter(b => b.id !== ev.id)
        if (dateStr) {
          events.push({ ...ev, date: dateStr, ...(time !== undefined ? { time } : {}) })  // на дату (+час)
          // Рилс/пост без задач подготовки поставили на дату → бэк заведёт их сам:
          // у рилса съёмку (X−2) и монтаж (X−1), у поста дизайн (X−1). Добавляем в
          // кэш сразу, иначе они появятся только после полного рефетча (±1 год ≈
          // 3–4 с). После рефетча temp заменяется реальными карточками.
          if (ev.itemId && ev.kind !== 'shoot' && (ev.contentType === 'reel' || ev.contentType === 'design')) {
            const parentKind = ev.contentType === 'reel' ? 'reel' : 'post'
            const stages: { stage: PrepStage; days: number }[] = parentKind === 'reel'
              ? [{ stage: 'shoot', days: 2 }, { stage: 'edit', days: 1 }]
              : [{ stage: 'design', days: 1 }]
            for (const st of stages) {
              const hasPrep = old.events.some(e => e.kind === 'shoot' && e.reelId === ev.itemId && prepStageOf(e) === st.stage)
                || old.backlog.some(e => e.kind === 'shoot' && e.reelId === ev.itemId && prepStageOf(e) === st.stage)
              if (hasPrep) continue
              const [yy, mm, dd] = dateStr.split('-').map(Number)
              let x1 = iso(new Date(yy, mm - 1, dd - st.days))
              const cyc = projCycle(ev.projectId)               // не раньше начала цикла
              if (cyc && x1 < cyc.start) x1 = cyc.start
              events.push({
                id: `opt-${st.stage}-${ev.itemId}`, kind: 'shoot', date: x1,
                projectId: ev.projectId, projectName: ev.projectName,
                reelId: ev.itemId, derived: true, parentKind, prepStage: st.stage, title: ev.topic ?? null,
                topic: PREP_META[st.stage].label, time: null, durationMin: ev.durationMin ?? null, status: 'planned',
              })
            }
          }
        } else {
          // Обратно в корзину. Вышедшую публикацию — нет (16.12.2026): сервер её
          // в «Не запланировано» не показывает, она просто уходит с календаря.
          if (!(ev.kind === 'publication' && ev.status === 'published')) backlog.push({ ...ev, date: undefined, time: null })
          // Возврат рилса в корзину → бэк удаляет его авто-съёмку; убираем её из кэша
          // сразу (иначе съёмка «висит» на календаре до полного рефетча ±1 год ≈ 3–4 с).
          if (ev.itemId && ev.kind !== 'shoot') events = events.filter(e => !(e.kind === 'shoot' && e.reelId === ev.itemId))
        }
        return { ...old, events, backlog }
      })
      return { prev, key }
    },
    onError: (e, _vars, ctx: any) => {
      if (ctx?.prev) qc.setQueryData(ctx.key, ctx.prev)
      toast.error(refusalText(e, 'Не удалось поставить дату'))
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['smm-calendar'] }) },
  })
  // Окно текущего цикла проекта — за его пределы перетаскивать нельзя.
  // null — у проекта нет цикла, ограничения нет.
  const [dragRange, setDragRange] = useState<{ start: string; end: string } | null>(null)
  const [dragDuration, setDragDuration] = useState<number>(DEFAULT_DUR) // длительность перетаскиваемой задачи
  const projCycle = (projectId: string): { start: string; end: string } | null => {
    const p = rawProjects.find(x => x.id === projectId)
    if (!p?.cycleStartDay) return null
    return activeCycle(p.cycleStartDay, p.cycleAnchor, new Date())
  }
  // Сбрасываем подсветку ограничения по окончании любого перетаскивания.
  useEffect(() => {
    const clear = () => setDragRange(null)
    document.addEventListener('dragend', clear)
    return () => document.removeEventListener('dragend', clear)
  }, [])

  // Съёмку ограничивает цикл проекта так же, как рилс/публикацию — только внутри активного цикла.
  const cycleFor = (e: Ev) => projCycle(e.projectId)
  // Чужую карточку (не свой проект) не переносим: сервер откажет (15.11.2026).
  const onDragStartEv = (e: Ev) => {
    if (!canEditEv(e)) { dragRef.current = null; return }
    dragRef.current = e; setDragOverKey(null); setDragRange(cycleFor(e)); setDragDuration(e.durationMin || DEFAULT_DUR)
  }
  // Перенос на день (всё-день) — снимаем время (публикация возвращается наверх).
  const onDropDate = (dateStr: string) => {
    const e = dragRef.current
    dragRef.current = null
    setDragOverKey(null); setDragRange(null)
    if (!e) return
    if (e.date === dateStr && !e.time) return
    // Публикации — только внутри цикла проекта; съёмки — куда угодно.
    const range = cycleFor(e)
    if (range && (dateStr < range.start || dateStr > range.end)) return
    const refId = e.itemId ?? e.shootId
    if (!refId) return
    moveMut.mutate({ ev: e, dateStr, time: null })
  }
  // Перенос в часовой слот — ставим время съёмки на этот день.
  const onDropTime = (dateStr: string, time: string) => {
    const e = dragRef.current
    dragRef.current = null
    setDragOverKey(null); setDragRange(null)
    if (!e) return
    if (e.date === dateStr && e.time === time) return
    const range = cycleFor(e)
    if (range && (dateStr < range.start || dateStr > range.end)) return
    const refId = e.itemId ?? e.shootId
    if (!refId) return
    moveMut.mutate({ ev: e, dateStr, time })
  }
  // Сброс события ИЗ календаря в корзину — убираем дату (возврат в «Не запланировано»).
  const onDropBacklog = () => {
    const e = dragRef.current
    dragRef.current = null
    setDragOverKey(null); setDragRange(null)
    if (!e || !e.date) return
    const refId = e.itemId ?? e.shootId
    if (!refId) return
    moveMut.mutate({ ev: e, dateStr: null })
  }

  // Основной вид: проект + поиск + без сторис. Авто-съёмки (kind='shoot' со связью reelId — приходят
  // с бэкенда отдельными позициями) видят видеографы всегда, остальные — только при выбранном проекте.
  // Съёмка — реальная позиция контент-плана, двигается независимо от рилса.
  // Скрытая съёмка, которую надо раскрыть, потому что в фокусе (навели/кликнули на её рилс).
  // null почти всегда → mainEvents не пересчитывается на каждый hover, только при реальном раскрытии.
  const revealShootId = useMemo(() => {
    for (const id of selInfo.ids) {
      const e = allEvents.find(x => x.id === id)
      if (e && e.kind === 'shoot' && e.reelId && !isVideographer && !selProjects.has(e.projectId) && !selTypes.has(prepFKind(e))) return id
    }
    return null
  }, [selInfo, allEvents, isVideographer, selProjects, selTypes])
  const mainEvents = useMemo(() => allEvents.filter(e => {
    // Съёмку из активной пары (наведение/клик по рилсу) показываем ВСЕГДА — даже если она скрыта:
    // так при наведении на рилс видно, когда его съёмка (без выбора проекта).
    if (e.kind === 'shoot' && e.id === revealShootId) return true
    // Задачи подготовки (Съёмка/Дизайн) больше НЕ прячем полностью: оставляем в
    // потоке как бледные «призраки» (резервируют слоты по порядку, подсветка при
    // наведении). Бледность считается в ghostShootIds. Раньше тут был return false.
    return (selProjects.size === 0 || selProjects.has(e.projectId))
      && (selTypes.size === 0 || FKINDS.some(k => selTypes.has(k) && matchesFKind(e, k)))
      && matchSearch(e, search)
      && !(e.kind === 'publication' && e.contentType === 'story')
  }), [allEvents, selProjects, selTypes, search, isVideographer, revealShootId])
  // «Призраки» — задачи подготовки, которые показываем бледно (не выбран проект,
  // не видеограф, не включён фильтр «Съёмка»). При наведении на родителя — ярко.
  const ghostShootIds = useMemo(() => {
    const s = new Set<string>()
    for (const e of allEvents) {
      if (e.kind === 'shoot' && e.reelId && !isVideographer && !selProjects.has(e.projectId) && !selTypes.has(prepFKind(e))) s.add(e.id)
    }
    return s
  }, [allEvents, isVideographer, selProjects, selTypes])

  const mainByDate = useMemo(() => {
    const map = new Map<string, Ev[]>()
    for (const e of mainEvents) {
      if (!map.has(e.date)) map.set(e.date, [])
      map.get(e.date)!.push(e)
    }
    // Порядок: сперва события со временем (по возрастанию), затем «весь день» (без времени) — в конце дня.
    // При равном времени съёмка идёт раньше публикации.
    const tmin = (e: Ev) => { const t = parseTime(e.time); return t ? t.h * 60 + t.m : 9999 }
    for (const arr of map.values()) arr.sort((a, b) => {
      const d = tmin(a) - tmin(b)
      if (d) return d
      return a.kind === b.kind ? 0 : a.kind === 'shoot' ? -1 : 1
    })
    return map
  }, [mainEvents])

  // Месячные циклы выбранных проектов — лента на календаре. Показываем только
  // для выбранных проектов, у которых задан день старта цикла.
  const cycles = useMemo(() => {
    // ТЕКУЩИЙ цикл — тот, в котором находится сегодня. Один цикл во всех
    // месяцах (его дни), остальное не подсвечивается. Двигается сам с датой.
    const ref = new Date()
    const out: { id: string; name: string; color: string; start: string; end: string }[] = []
    // Линии рисуем только когда выбран РОВНО ОДИН проект. При нескольких
    // полосы идут стопкой: чей цикл где начинается, всё равно не прочитать,
    // а высота ячейки уходит на них вместо публикаций. На странице проекта
    // календарь встроенный и сам выбирает свой проект, поэтому там линия
    // остаётся (решение владельца, сентябрь 2026).
    if (selProjects.size !== 1) return out
    for (const p of projects) {
      if (!selProjects.has(p.id) || !p.cycleStartDay) continue
      const { start, end } = activeCycle(p.cycleStartDay, p.cycleAnchor, ref)
      out.push({ id: p.id, name: p.name, color: projColor(p.id), start, end })
    }
    return out
  }, [projects, selProjects])

  // «Не запланировано» — ЯЧЕЙКА НА КАЖДЫЙ проект (даже пустую показываем),
  // внутри — карточки без даты (минус уже брошенные, с учётом поиска).
  const backlogGroups = useMemo(() => {
    const filtered = backlog.filter(b => matchSearch(b, search))
    const byProj = new Map<string, Ev[]>()
    for (const b of filtered) { if (!byProj.has(b.projectId)) byProj.set(b.projectId, []); byProj.get(b.projectId)!.push(b) }
    // Показываем ВСЕ проекты — выбранный подсвечивается, остальные приглушаются
    // (клик по плитке фильтрует календарь, но плитки не прячем).
    return projects.map(p => ({ id: p.id, name: p.name, items: byProj.get(p.id) ?? [], norm: (p.normReels ?? 0) + (p.normPosts ?? 0) }))
  }, [backlog, search, projects])

  // Авторасстановка: сколько публикаций проекту осталось поставить в цикле —
  // до нормы (если задана) или все незапланированные. В виде «День» данные
  // есть только за день, поэтому там считаем по «Не запланировано».
  const autoNeed = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of projects) {
      // Расставлять можно только свои проекты (руководство — любые).
      if (!canEditProject(p.id)) { m.set(p.id, 0); continue }
      const bl = backlog.filter(b => b.projectId === p.id && b.kind === 'publication')
      const cyc = projCycle(p.id)
      let need = bl.length
      if (cyc && dataView !== 'day') {
        const sched = allEvents.filter(e => e.projectId === p.id && e.kind === 'publication' && e.contentType !== 'story'
          && e.date >= cyc.start && e.date <= cyc.end)
        const sr = sched.filter(e => e.contentType === 'reel').length
        const br = bl.filter(b => b.contentType === 'reel').length
        const nr = (p.normReels ?? 0) > 0 ? Math.max(0, (p.normReels ?? 0) - sr) : br
        const np = (p.normPosts ?? 0) > 0 ? Math.max(0, (p.normPosts ?? 0) - (sched.length - sr)) : bl.length - br
        need = nr + np
      }
      m.set(p.id, need)
    }
    return m
  }, [projects, backlog, allEvents, dataView])
  const [autoProj, setAutoProj] = useState<string | null>(null)
  const autoWindow = (projectId: string) => {
    const cyc = projCycle(projectId)
    return cyc ?? { start: todayIso(), end: iso(addDays(new Date(), 30)) }
  }
  const autoModal = autoProj ? (
    <AutoPlanModal key={autoProj} projectId={autoProj}
      window={autoWindow(autoProj)} hasCycle={!!projCycle(autoProj)}
      color={projColor(autoProj)} isPhone={isPhone}
      busyWho={isSpecialist ? 'у вас' : 'у специалиста'}
      onClose={() => setAutoProj(null)} />
  ) : null

  const monthStr = format(cursor, 'yyyy-MM')
  const cells = useMemo(() => buildCells(monthStr), [monthStr])

  const title = view === 'day'
    ? cursor.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })
    : view === 'week'
      ? `${startOfWeek(cursor, { weekStartsOn: 1 }).toLocaleDateString('ru-RU', { day: 'numeric' })}–${endOfWeek(cursor, { weekStartsOn: 1 }).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`
      : monthTitle(monthStr)

  const step = (dir: number) => setCursor(c =>
    view === 'week' ? addDays(c, dir * 7) : view === 'day' ? addDays(c, dir) : addMonths(c, dir))

  const weekDays = useMemo(() => {
    if (view === 'week') { const s = startOfWeek(cursor, { weekStartsOn: 1 }); return Array.from({ length: 7 }, (_, i) => addDays(s, i)) }
    if (view === 'day') return [cursor]
    return []
  }, [view, cursor])

  // Галочка в списке дня: у публикации с TikTok — по шагам: Instagram, затем
  // TikTok; снятие — снимает Instagram (TikTok снимают в окне публикации).
  const listMark = (e: Ev, done: boolean) => (
    done && e.tiktok && e.status === 'published' && !e.tiktokAt ? { ev: e, tiktok: true } : { ev: e, done }
  )
  // Окно события — одно на телефон и компьютер.
  const eventModal = detail && (
    <EventModal key={detail.id} e={detail} marking={markMut.isPending} onClose={() => setDetail(null)} readOnly={!canEditEv(detail)}
      onMark={done => {
        const keep = detail.kind === 'publication' && !!detail.tiktok
        markMut.mutate({ ev: detail, done, keepOpen: keep })
        if (keep) setDetail(d => d ? { ...d, status: done ? 'published' : 'planned', taskStatus: done ? 'done' : null } : d)
      }}
      onTiktok={on => {
        markMut.mutate({ ev: detail, tiktok: on, keepOpen: true })
        setDetail(d => d ? { ...d, tiktokAt: on ? format(new Date(), 'yyyy-MM-dd') : null } : d)
      }}
      onDuration={detail.itemId ? (min => { durMut.mutate({ itemId: detail.itemId!, min }); setDetail(d => d ? { ...d, durationMin: min } : d) }) : undefined}
      onSaveInfo={detail.itemId ? (patch => { saveInfoMut.mutate({ itemId: detail.itemId!, patch }); setDetail(d => d ? { ...d, ...patch } : d) }) : undefined}
      projectAddress={shootAddressOf(detail.projectId)}
      onShoot={detail.itemId ? (patch => {
        shootMut.mutate({ itemId: detail.itemId!, patch })
        setDetail(d => d ? {
          ...d,
          ...(patch.publishDate ? { date: patch.publishDate, ...(d.status === 'cancelled' ? { status: 'planned' } : {}) } : {}),
          ...('publishTime' in patch ? { time: patch.publishTime ?? null } : {}),
          ...('shootPlace' in patch ? placePatch(patch.shootPlace ?? null) : {}),
        } : d)
      }) : undefined}
      together={togetherFor(detail)} togetherBusy={togetherMut.isPending}
      onTogether={ids => {
        if (!detail.date || !ids.length) return
        togetherMut.mutate({ ids, date: detail.date, time: detail.time ?? null, place: rawPlaceOf(detail) })
      }}
      onUnschedule={() => { if (detail.date) moveMut.mutate({ ev: detail, dateStr: null }); setDetail(null) }}
      onOpenParent={detail.reelId && pubByItem.get(detail.reelId) ? () => setDetail(pubByItem.get(detail.reelId!)!) : undefined} />
  )

  // ── Телефон: вместо сетки-календаря отдельный планировщик (вариант Б,
  //    решение владельца 21.09.2026). Данные, фильтры и мутации те же —
  //    меняется только способ показать и потрогать. ──
  if (isPhone && view !== 'stories') return (
    <>
      <MobilePlanner
        cursor={cursor} setCursor={setCursor} cells={cells} byDate={mainByDate} today={today}
        backlogGroups={backlogGroups} selTypes={selTypes} toggleType={toggleType} clearTypes={clearTypes}
        loading={isLoading}
        onOpen={openDetail}
        onMark={(e, done) => markMut.mutate(listMark(e, done))}
        onMove={(e, dateStr) => moveMut.mutate({ ev: e, dateStr, time: null })}
        cycleOf={cycleFor}
        onSettings={openProjSettings}
        autoNeed={readOnly || prodOnly ? NO_AUTO : autoNeed} onAuto={setAutoProj} readOnly={readOnly} canEdit={canEditEv}
        scope={scope} setScope={setScope} showScope={showScope} />

      {autoModal}

      {eventModal}

      {projSettings && (
        <ProjectCycleModal p={projSettings} saving={cycleMut.isPending} clearing={clearMut.isPending}
          onClose={() => setProjSettings(null)}
          onSave={(day, normReels, normPosts, anchor) => cycleMut.mutate({ id: projSettings.id, day, normReels, normPosts, anchor })}
          onClear={canClearContent ? () => clearMut.mutate(projSettings.id) : undefined}
          onOpen={() => navigate(`/smm/projects/${projSettings.id}`)} />
      )}
    </>
  )

  return (
    // Календарные виды: страница на всю высоту (flex-колонка) — календарь растягивается на всё
    // свободное место, чтобы при сворачивании бэклога снизу не оставалось пустоты. Сторисы — обычный поток.
    <div
      // Наблюдатель карточки не перетаскивает: гасим начало любого drag внутри страницы.
      // Продюсеру — только карточки производства (съёмки, дизайн).
      onDragStartCapture={readOnly ? (ev => ev.preventDefault()) : prodOnly ? (ev => {
        const id = (ev.target as HTMLElement).closest?.('[data-ev]')?.getAttribute('data-ev')
        const e = id ? allEvents.find(x => x.id === id) : null
        if (!e || !canEditEv(e)) ev.preventDefault()
      }) : undefined}
      className={view === 'stories' ? 'space-y-5' : ('flex flex-col gap-5 min-h-0 ' + (embeddedProjectId ? 'h-[calc(100vh-15rem)] min-h-[540px]' : 'h-[calc(100vh-2rem)] lg:h-[calc(100vh-3rem)]'))}>
      {/* Навигация по разделу «Разработка» — в сайдбаре (DEV_SUBNAV),
          in-page полосы табов нет (убрана как дубль). */}
      {/* ── шапка ── */}
      <header className="flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="page-title">{title}</h1>
          <div className="relative">
            <button onClick={() => setFilterOpen(o => !o)}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-gray-300">
              {selTypes.size === 0
                ? 'Все типы'
                : selTypes.size === 1
                  ? FKIND_LABEL[[...selTypes][0]]
                  : `${selTypes.size} типа`}
              <ChevronDown size={14} className="text-gray-400" />
            </button>
            {filterOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setFilterOpen(false)} />
                <div className="absolute left-0 top-full mt-1 z-40 w-56 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg p-1">
                  <button onClick={() => clearTypes()}
                    className={'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] text-left hover:bg-gray-100 dark:hover:bg-gray-800 ' + (selTypes.size === 0 ? 'font-semibold' : '')}>
                    Все типы {selTypes.size === 0 && <Check size={14} className="ml-auto text-gray-400 shrink-0" />}
                  </button>
                  {FKINDS.map(k => {
                    const Ic = FKIND_ICON[k]
                    return (
                      <button key={k} onClick={() => toggleType(k)}
                        className={'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] text-left hover:bg-gray-100 dark:hover:bg-gray-800 ' + (selTypes.has(k) ? 'font-semibold' : '')}>
                        <Ic size={14} className="text-gray-400 shrink-0" />
                        <span className="truncate">{FKIND_LABEL[k]}</span>
                        {selTypes.has(k) && <Check size={14} className="ml-auto text-gray-400 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-800/70 p-0.5">
            {VIEWS.map(v => (
              <button key={v.k} onClick={() => setView(v.k)}
                className={'px-3 py-1.5 text-[13px] font-semibold rounded-md transition ' + (view === v.k ? 'bg-white dark:bg-gray-900 shadow-sm text-gray-900 dark:text-gray-100' : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')}>
                {v.label}
              </button>
            ))}
          </div>
          <button onClick={() => { setCursor(new Date()); setScrollSeq(s => s + 1) }} className="text-[13px] font-semibold px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800">Сегодня</button>
          <div className="flex items-center gap-0.5">
            <button onClick={() => { step(-1); setScrollSeq(s => s + 1) }} className="w-8 h-8 grid place-items-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"><ChevronLeft size={17} /></button>
            <button onClick={() => { step(1); setScrollSeq(s => s + 1) }} className="w-8 h-8 grid place-items-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"><ChevronRight size={17} /></button>
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="flex justify-center py-24"><Loader2 className="animate-spin text-gray-400" /></div>
      ) : (
        <>
          <BacklogPanel groups={backlogGroups} activeIds={selProjects} onPick={toggleProject}
            onSettings={openProjSettings} wide={!!embeddedProjectId}
            autoNeed={readOnly || prodOnly ? NO_AUTO : autoNeed} onAuto={setAutoProj}
            scope={scope} setScope={setScope} showScope={showScope}
            onDragStart={onDragStartEv} onDrop={onDropBacklog}
            over={dragOverKey === 'backlog'} setOver={v => setDragOverKey(v ? 'backlog' : null)} />
          <PubCtx.Provider value={{ byItem: pubByItem, today, soon: soonIso }}>
          <SelCtx.Provider value={{ ids: selInfo.ids, reel: selInfo.reel, active: focus != null, onSelect, onHover, ghosts: ghostShootIds }}>
          {view === 'month' ? (
            <MonthScrollView initialMonth={monthStr} commandMonth={monthStr} commandSeq={scrollSeq}
              byDate={mainByDate} today={today} cycles={cycles} dragRange={dragRange}
              onOpen={openDetail} onDragStart={onDragStartEv} onDropDate={onDropDate}
              onVisibleMonth={ym => setCursor(c => format(c, 'yyyy-MM') === ym ? c : ymToDate(ym))}
              dragOverKey={dragOverKey} setDragOverKey={setDragOverKey} />
          ) : view === 'week' ? (
            <WeekScrollView initialDay={cursor} commandDay={cursor} commandSeq={scrollSeq}
              events={mainEvents} dragRange={dragRange} dragDuration={dragDuration}
              onOpen={openDetail} onDragStart={onDragStartEv} onDropDate={onDropDate} onDropTime={onDropTime}
              onVisibleDay={d => setCursor(c => isSameDay(c, d) ? c : d)}
              dragOverKey={dragOverKey} setDragOverKey={setDragOverKey} />
          ) : (
            <TimeGridView days={weekDays} events={mainEvents} onOpen={openDetail} dragRange={dragRange} dragDuration={dragDuration}
              onDragStart={onDragStartEv} onDropDate={onDropDate} onDropTime={onDropTime} dragOverKey={dragOverKey} setDragOverKey={setDragOverKey} />
          )}
          </SelCtx.Provider>
          </PubCtx.Provider>
        </>
      )}

      {eventModal}

      {projSettings && (
        <ProjectCycleModal p={projSettings} saving={cycleMut.isPending} clearing={clearMut.isPending}
          onClose={() => setProjSettings(null)}
          onSave={(day, normReels, normPosts, anchor) => cycleMut.mutate({ id: projSettings.id, day, normReels, normPosts, anchor })}
          onClear={canClearContent ? () => clearMut.mutate(projSettings.id) : undefined}
          onOpen={() => navigate(`/smm/projects/${projSettings.id}`)} />
      )}

      {autoModal}
    </div>
  )
}

// ─── окно «Цикл проекта» — день старта цикла (1..31) + норма (рилсы/посты) ─
function ProjectCycleModal({ p, saving, clearing, onClose, onSave, onClear, onOpen }: {
  p: Proj; saving: boolean; clearing: boolean; onClose: () => void
  onSave: (day: number | null, normReels: number | null, normPosts: number | null, anchor: string | null) => void
  onClear?: () => void; onOpen: () => void
}) {
  const [day, setDay] = useState<number | null>(p.cycleStartDay ?? null)
  const [reels, setReels] = useState<number>(p.normReels ?? 0)
  const [posts, setPosts] = useState<number>(p.normPosts ?? 0)
  const accent = projColor(p.id)
  // Начало цикла: этот месяц (0) или прошлый (1). Дефолт — этот месяц; если у
  // проекта уже сохранён якорь прошлого месяца, показываем его выбранным.
  const todayRef = new Date()
  const initLast = p.cycleStartDay != null ? cycleAnchorIso(p.cycleStartDay, todayRef, 1) : null
  const [anchorBack, setAnchorBack] = useState<0 | 1>(p.cycleAnchor && p.cycleAnchor === initLast ? 1 : 0)
  const thisAnchor = day != null ? cycleAnchorIso(day, todayRef, 0) : null
  const lastAnchor = day != null ? cycleAnchorIso(day, todayRef, 1) : null
  const thisWin = thisAnchor ? cycleBoundsFor(new Date(thisAnchor + 'T00:00:00'), day!) : null
  const lastWin = lastAnchor ? cycleBoundsFor(new Date(lastAnchor + 'T00:00:00'), day!) : null
  const chosenAnchor = day == null ? null : (anchorBack === 0 ? thisAnchor : lastAnchor)
  const hint = day == null
    ? 'Цикл не задан — на календаре период не подсвечивается.'
    : day === 1
      ? 'Цикл: с 1-го по конец каждого месяца.'
      : `Цикл: с ${day}-го по ${day - 1}-е следующего месяца (сдвигается каждый месяц).`
  const clamp = (n: number) => Math.max(0, Math.min(999, Math.trunc(n) || 0))
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-xl w-full max-w-sm p-5 max-h-[88vh] overflow-y-auto" onClick={ev => ev.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-1">
          <span style={projFill(p.id)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold">
            <CalendarRange size={12} /> Цикл проекта
          </span>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>
        <h3 className="text-lg font-bold">{p.name}</h3>
        <button type="button" onClick={onOpen}
          className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">
          <ExternalLink size={15} /> Открыть проект
        </button>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1.5 mt-3">День старта цикла</p>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 31 }, (_, i) => i + 1).map(n => {
            const on = day === n
            return (
              <button key={n} type="button" onClick={() => setDay(on ? null : n)}
                className={'h-8 grid place-items-center rounded-full text-[13px] transition ' + (on ? 'font-bold text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800')}
                style={on ? { background: accent } : undefined}>{n}</button>
            )
          })}
        </div>
        <div className="mt-2 text-[12px] font-medium" style={day != null ? { color: accent } : undefined}>{hint}</div>
        {day != null && (
          <>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1.5 mt-4">Начало цикла</p>
            <div className="flex flex-col gap-1.5">
              {([[0, thisWin, 'Этот месяц'], [1, lastWin, 'Прошлый месяц']] as const).map(([back, win, label]) => {
                const on = anchorBack === back
                return (
                  <button key={back} type="button" onClick={() => setAnchorBack(back)}
                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition"
                    style={on ? { borderColor: accent, background: accent + '14' } : { borderColor: 'rgba(120,120,130,0.28)' }}>
                    <span className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded-full border-2 grid place-items-center shrink-0" style={{ borderColor: on ? accent : '#9ca3af' }}>
                        {on && <span className="w-1.5 h-1.5 rounded-full" style={{ background: accent }} />}
                      </span>
                      <span className="text-[13px] font-medium">{label}</span>
                    </span>
                    <span className="text-[12px] text-gray-500 dark:text-gray-400 font-medium">{win && fmtCycleShort(win)}</span>
                  </button>
                )
              })}
            </div>
          </>
        )}
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1.5 mt-4">Норма за цикл</p>
        <div className="grid grid-cols-2 gap-2.5">
          {([['Рилсы', reels, setReels], ['Посты', posts, setPosts]] as const).map(([label, val, set]) => (
            <div key={label}>
              <label className="block text-xs text-gray-500 mb-1">{label}</label>
              <div className="flex items-center rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
                <button type="button" onClick={() => set(clamp(val - 1))} className="w-8 h-9 grid place-items-center text-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">−</button>
                <input type="number" min={0} value={val} onChange={e => set(clamp(Number(e.target.value)))}
                  className="flex-1 w-full text-center text-[15px] font-bold bg-transparent outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" />
                <button type="button" onClick={() => set(clamp(val + 1))} className="w-8 h-9 grid place-items-center text-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">+</button>
              </div>
            </div>
          ))}
        </div>
        {/* Текст предупреждения — про то, что удаляется на самом деле (27.11.2026):
            раньше он обещал «Доску это не затронет», а про вышедшие публикации молчал. */}
        {onClear && (
        <button disabled={clearing} onClick={() => { if (window.confirm(`Удалить ВЕСЬ контент проекта «${p.name}»?\n\nПропадут все рилсы, посты, съёмки, монтаж и макеты — и запланированные, и уже вышедшие, вместе с их задачами. Вернуть будет нельзя.`)) onClear() }}
          className="mt-4 text-xs font-medium text-red-500/80 hover:text-red-500 disabled:opacity-60">
          Очистить контент проекта
        </button>
        )}
        <div className="flex items-center justify-between gap-2 mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
          <button onClick={() => { setDay(null); setReels(0); setPosts(0) }} className="text-xs font-medium text-gray-400 hover:text-gray-600">Сбросить</button>
          <div className="flex items-center gap-2">
            <button onClick={onClose} className="text-sm font-semibold px-3 py-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">Отмена</button>
            <button disabled={saving} onClick={() => onSave(day, reels || null, posts || null, chosenAnchor)}
              className="flex items-center gap-1.5 rounded-lg bg-[#3f7a58] text-white px-4 py-2 text-sm font-semibold hover:brightness-110 disabled:opacity-60">
              <Check size={15} /> Сохранить
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ─── МЕСЯЦ ─────────────────────────────────────────────────────────────
// Границы цикла, в который попадает опорная дата ref, по дню старта anchor.
// Напр. anchor=10, ref=15 сен → 10 сен … 9 окт. Подсвечивается один цикл того
// месяца, что открыт — не «весь календарь».
function cycleBoundsFor(ref: Date, anchor: number): { start: string; end: string } {
  const dim = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
  const y = ref.getFullYear(), m = ref.getMonth(), d = ref.getDate()
  const anchorThis = Math.min(anchor, dim(y, m))
  let sy = y, sm = m
  if (d < anchorThis) { sm -= 1; if (sm < 0) { sm = 11; sy -= 1 } }
  const sAnchor = Math.min(anchor, dim(sy, sm))
  const start = new Date(sy, sm, sAnchor)
  const nAnchor = Math.min(anchor, dim(start.getFullYear(), start.getMonth() + 1))
  const end = new Date(start.getFullYear(), start.getMonth() + 1, nAnchor)
  end.setDate(end.getDate() - 1)
  return { start: iso(start), end: iso(end) }
}
// ISO даты дня-старта в месяце ref со сдвигом monthsBack (0 = этот, 1 = прошлый).
function cycleAnchorIso(day: number, ref: Date, monthsBack = 0): string {
  const d = new Date(ref.getFullYear(), ref.getMonth() - monthsBack, 1)
  const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  return iso(new Date(d.getFullYear(), d.getMonth(), Math.min(day, dim)))
}
// Активный цикл: если есть якорь и сегодня раньше него — цикл от якоря
// (планируем предстоящий); иначе — цикл, содержащий сегодня.
function activeCycle(day: number, anchorIso: string | null | undefined, ref: Date): { start: string; end: string } {
  if (anchorIso && /^\d{4}-\d{2}-\d{2}$/.test(anchorIso) && iso(ref) < anchorIso) return cycleBoundsFor(new Date(anchorIso + 'T00:00:00'), day)
  return cycleBoundsFor(ref, day)
}
// Раскладка пересекающихся по времени событий дня по «дорожкам» (Google-стиль):
// кластер взаимно пересекающихся делит ширину дня поровну (lane / cols).
function layoutDayEvents(evs: { id: string; start: number; end: number }[]): Map<string, { lane: number; cols: number }> {
  const sorted = [...evs].sort((a, b) => a.start - b.start || a.end - b.end)
  const res = new Map<string, { lane: number; cols: number }>()
  let cluster: { id: string; lane: number }[] = []
  let laneEnds: number[] = []
  let clusterEnd = -1
  const flush = () => {
    const cols = laneEnds.length || 1
    for (const c of cluster) res.set(c.id, { lane: c.lane, cols })
    cluster = []; laneEnds = []; clusterEnd = -1
  }
  for (const e of sorted) {
    if (cluster.length && e.start >= clusterEnd) flush()  // разрыв — новый кластер
    let lane = laneEnds.findIndex(end => end <= e.start)
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(e.end) } else laneEnds[lane] = e.end
    cluster.push({ id: e.id, lane })
    clusterEnd = Math.max(clusterEnd, e.end)
  }
  flush()
  return res
}
const _MON_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
function fmtCycleShort(w: { start: string; end: string }): string {
  const s = new Date(w.start + 'T00:00:00'), e = new Date(w.end + 'T00:00:00')
  return `${s.getDate()} ${_MON_SHORT[s.getMonth()]} → ${e.getDate()} ${_MON_SHORT[e.getMonth()]}`
}

// Одна дневная клетка непрерывной недельной ленты. Начало месяца (1-е число) помечается
// коротким названием месяца в клетке — так месяцы «связаны» без дублей дней на стыке.
function DayCell({ d, evs, isToday, blocked, droppable, cycles, onOpen, onDragStart, onDropDate, dragOverKey, setDragOverKey }: {
  d: Date; evs: Ev[]; isToday: boolean; blocked: boolean; droppable: boolean
  cycles: { id: string; name: string; color: string; start: string; end: string }[]
  onOpen: (e: Ev) => void; onDragStart: (e: Ev) => void; onDropDate: (dateStr: string) => void
  dragOverKey: string | null; setDragOverKey: (k: string | null) => void
}) {
  const dISO = iso(d)
  const isFirst = d.getDate() === 1
  const weekend = d.getDay() === 0 || d.getDay() === 6
  const covering = cycles.filter(cy => dISO >= cy.start && dISO <= cy.end)
  return (
    <div data-daymonth={dISO.slice(0, 7)}
      onDragOver={droppable ? (ev => { ev.preventDefault(); if (dragOverKey !== dISO) setDragOverKey(dISO) }) : undefined}
      onDragLeave={droppable ? (() => setDragOverKey(dragOverKey === dISO ? null : dragOverKey)) : undefined}
      onDrop={droppable ? (() => onDropDate(dISO)) : undefined}
      className={'min-h-[148px] border-b border-r border-gray-100 dark:border-gray-800/80 last:border-r-0 p-1 flex flex-col gap-0.5 transition-opacity duration-300 '
        + (blocked ? 'opacity-40 ' : '')
        + (dragOverKey === dISO ? 'ring-1 ring-inset ring-gray-400 ' : '')
        + (isToday ? 'bg-[#eb5757]/[0.06]' : weekend ? 'bg-gray-50/50 dark:bg-white/[0.015]' : '')}>
      {covering.length > 0 && (
        <div className="-mx-1 -mt-1 mb-0.5 flex flex-col gap-[1px]">
          {covering.map(cy => {
            const isStart = dISO === cy.start
            const isEnd = dISO === cy.end
            return (
              <div key={cy.id} title={`${cy.name} · текущий цикл ${cy.start} → ${cy.end}`}
                className="h-[2px]"
                style={{
                  background: cy.color,
                  marginLeft: isStart ? 4 : 0, marginRight: isEnd ? 4 : 0,
                  borderTopLeftRadius: isStart ? 999 : 0, borderBottomLeftRadius: isStart ? 999 : 0,
                  borderTopRightRadius: isEnd ? 999 : 0, borderBottomRightRadius: isEnd ? 999 : 0,
                }} />
            )
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-1">
        {isFirst
          ? <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 capitalize truncate px-0.5">{d.toLocaleDateString('ru-RU', { month: 'short' })}</span>
          : <span />}
        <span className={'text-[12px] font-semibold px-1 shrink-0 ' + (isToday ? 'bg-[#eb5757] text-white rounded-full w-[20px] h-[20px] grid place-items-center' : 'text-gray-500 dark:text-gray-400')}>{d.getDate()}</span>
      </div>
      {evs.map(e => <EventChip key={e.id} e={e} onOpen={onOpen} onDragStart={onDragStart} />)}
    </div>
  )
}

function MonthScrollView({ initialMonth, commandMonth, commandSeq, byDate, today, cycles, dragRange, onOpen, onDragStart, onDropDate, onVisibleMonth, dragOverKey, setDragOverKey }: {
  initialMonth: string; commandMonth: string; commandSeq: number
  byDate: Map<string, Ev[]>; today: string
  cycles: { id: string; name: string; color: string; start: string; end: string }[]
  dragRange: { start: string; end: string } | null
  onOpen: (e: Ev) => void; onDragStart: (e: Ev) => void; onDropDate: (d: string) => void
  onVisibleMonth: (ym: string) => void
  dragOverKey: string | null; setDragOverKey: (k: string | null) => void
}) {
  const sel = useContext(SelCtx)
  const scrollRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null) // липкая шапка дней недели — её высоту вычитаем при прокрутке
  const mondayOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 })
  // Сразу предзагружаем БОЛЬШОЙ запас недель (~7 мес. назад / ~13 вперёд), чтобы при обычном скролле
  // ничего не подгружалось на лету — иначе контент «выскакивает» и лента дёргается.
  const rangeAround = (mon: Date, before = 32, after = 56) => Array.from({ length: before + after + 1 }, (_, i) => addDays(mon, (i - before) * 7))
  const [weeks, setWeeks] = useState<Date[]>(() => rangeAround(mondayOf(ymToDate(initialMonth))))
  const prependHRef = useRef<number | null>(null) // scrollHeight до добавления недель сверху (компенсация прыжка)
  const visibleRef = useRef(initialMonth)
  const lastReported = useRef(initialMonth) // последний месяц, о котором сообщили родителю (для дебаунса заголовка)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const tickingRef = useRef(false)
  const pendingScroll = useRef<string | null>(iso(mondayOf(ymToDate(initialMonth)))) // ISO понедельника недели, к которой прокрутиться
  const dimmedMonthRef = useRef<string | null>(null) // месяц «в фокусе» (остальные приглушены)
  const returnRef = useRef<null | 'up' | 'down'>(null)
  const [returnBtn, setReturnBtn] = useState<null | 'up' | 'down'>(null) // кнопка «вернуться к сегодня» + направление стрелки

  // Прокрутить к отложенной неделе, если её строка уже в DOM.
  const scrollToPending = () => {
    const wk = pendingScroll.current
    if (!wk) return
    const el = scrollRef.current
    const t = el?.querySelector(`[data-week="${wk}"]`) as HTMLElement | null
    if (el && t) { el.scrollTop = Math.max(0, t.offsetTop - (headerRef.current?.offsetHeight ?? 0)); pendingScroll.current = null }
  }

  // Приглушаем дни НЕ активного месяца (фокус на месяце, к которому проскроллили) — прямыми стилями,
  // без ре-рендера (иначе лента дёргается). Обновляем только при смене активного месяца.
  const applyDim = (month: string) => {
    if (dimmedMonthRef.current === month) return
    dimmedMonthRef.current = month
    scrollRef.current?.querySelectorAll('[data-daymonth]').forEach(c => {
      (c as HTMLElement).style.opacity = (c as HTMLElement).dataset.daymonth === month ? '' : '0.5'
    })
  }

  // Прокрутка к сегодняшней неделе (кнопка «вернуться»).
  const goToToday = () => {
    const mon = mondayOf(new Date())
    pendingScroll.current = iso(mon)
    setWeeks(ws => ws.some(w => iso(w) === iso(mon)) ? ws : rangeAround(mon))
    scrollToPending()
  }

  // После любой смены списка недель: компенсируем прыжок при добавлении сверху + отложенная прокрутка.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (prependHRef.current != null) {
      el.scrollTop += el.scrollHeight - prependHRef.current
      prependHRef.current = null
    }
    scrollToPending()
    dimmedMonthRef.current = null; applyDim(visibleRef.current) // приглушить и вновь добавленные недели
  }, [weeks])

  // Маунт — прокрутка к initialMonth.
  useLayoutEffect(() => { scrollToPending() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Чистка таймера дебаунса при размонтировании.
  useEffect(() => () => clearTimeout(settleTimer.current), [])

  // Внешняя навигация (стрелки / «Сегодня») — прокрутка к неделе нужного месяца.
  useEffect(() => {
    if (commandSeq === 0) return
    const targetMon = mondayOf(ymToDate(commandMonth))
    const wkIso = iso(targetMon)
    pendingScroll.current = wkIso
    visibleRef.current = commandMonth; lastReported.current = commandMonth // чтобы прокрутка не «сообщала» месяц заново
    setWeeks(ws => ws.some(w => iso(w) === wkIso) ? ws : rangeAround(targetMon))
    scrollToPending() // если неделя уже в списке — прокрутится сразу; иначе сработает layout-effect выше
  }, [commandSeq]) // eslint-disable-line react-hooks/exhaustive-deps

  const handle = () => {
    const el = scrollRef.current
    if (!el) return
    const T = 800, BATCH = 26 // догружаем только у самого края и сразу большим пакетом (редко, без «шторма» подгрузок)
    if (el.scrollTop <= T) {
      prependHRef.current = el.scrollHeight
      setWeeks(ws => [...Array.from({ length: BATCH }, (_, i) => addDays(ws[0], -(BATCH - i) * 7)), ...ws])
    } else if (el.scrollTop + el.clientHeight >= el.scrollHeight - T) {
      setWeeks(ws => [...ws, ...Array.from({ length: BATCH }, (_, i) => addDays(ws[ws.length - 1], (i + 1) * 7))])
    }
    // активный месяц = тот, что занимает БОЛЬШУЮ часть видимой области (как в Notion — фокус
    // переключается, когда новый месяц становится преобладающим, а не когда старый полностью ушёл).
    const hh = headerRef.current?.offsetHeight ?? 0
    const vTop = el.scrollTop + hh, vBot = el.scrollTop + el.clientHeight
    const area: Record<string, number> = {}
    for (const w of Array.from(el.querySelectorAll('[data-week]')) as HTMLElement[]) {
      const vis = Math.min(w.offsetTop + w.offsetHeight, vBot) - Math.max(w.offsetTop, vTop)
      if (vis > 0) { const m = w.dataset.month as string; area[m] = (area[m] || 0) + vis }
    }
    let cur = visibleRef.current, best = -1
    for (const m in area) { if (area[m] > best) { best = area[m]; cur = m } }
    visibleRef.current = cur
    if (cur) applyDim(cur) // фокус на активном месяце (прямые стили, без ре-рендера)
    // Кнопка «вернуться к сегодня»: стрелка вниз, если сегодня ниже; вверх, если выше. Прячем на текущем месяце.
    const todayM = today.slice(0, 7)
    const want: null | 'up' | 'down' = !cur || cur === todayM ? null : (cur < todayM ? 'down' : 'up')
    if (want !== returnRef.current) { returnRef.current = want; setReturnBtn(want) }
    // Заголовок меняется МГНОВЕННО при пересечении месяца (без дебаунса).
    if (cur && cur !== lastReported.current) { lastReported.current = cur; onVisibleMonth(cur) }
  }
  const onScroll = () => {
    if (tickingRef.current) return
    tickingRef.current = true
    requestAnimationFrame(() => { tickingRef.current = false; handle() })
  }

  return (
    <div className="relative flex-1 min-h-0">
      <div ref={scrollRef} onScroll={onScroll} onClick={() => sel.onSelect(null)}
        className="relative border-t border-gray-200 dark:border-gray-800 overflow-y-auto h-full"
        style={{ overflowAnchor: 'none' }}>
        {/* общая шапка дней недели — липкая сверху */}
        <div ref={headerRef} className="grid grid-cols-7 sticky top-0 z-20 bg-surface-100 dark:bg-surface-900">
          {DOW.map((d, i) => (
            <div key={d} className={'px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide border-b border-gray-200 dark:border-gray-800 ' + (i >= 5 ? 'text-gray-400/70' : 'text-gray-400')}>{d}</div>
          ))}
        </div>
        {weeks.map(w => {
          const wkIso = iso(w)
          const month = format(addDays(w, 3), 'yyyy-MM') // «главный» месяц недели = месяц её четверга
          const days = Array.from({ length: 7 }, (_, i) => addDays(w, i))
          return (
            <div key={wkIso} data-week={wkIso} data-month={month} className="grid grid-cols-7">
              {days.map(d => {
                const dISO = iso(d)
                const blocked = !!(dragRange && (dISO < dragRange.start || dISO > dragRange.end))
                return (
                  <DayCell key={dISO} d={d} evs={byDate.get(dISO) ?? []} isToday={dISO === today}
                    blocked={blocked} droppable={!blocked} cycles={cycles}
                    onOpen={onOpen} onDragStart={onDragStart} onDropDate={onDropDate}
                    dragOverKey={dragOverKey} setDragOverKey={setDragOverKey} />
                )
              })}
            </div>
          )
        })}
      </div>
      {/* Плавающая кнопка «вернуться к сегодня» — видна, когда проскроллил в другой месяц. */}
      {returnBtn && (
        <button onClick={goToToday}
          className="absolute left-1/2 -translate-x-1/2 bottom-3 z-30 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold text-white bg-[#eb5757] shadow-lg hover:brightness-110 transition">
          {returnBtn === 'up' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          Сегодня
        </button>
      )}
    </div>
  )
}

// ─── НЕДЕЛЯ / ДЕНЬ ─────────────────────────────────────────────────────
function TimeGridView({ days, events, dragRange, dragDuration, onOpen, onDragStart, onDropDate, onDropTime, dragOverKey, setDragOverKey }: {
  days: Date[]; events: Ev[]; onOpen: (e: Ev) => void
  dragRange: { start: string; end: string } | null
  dragDuration: number
  onDragStart: (e: Ev) => void; onDropDate: (dateStr: string) => void
  onDropTime: (dateStr: string, time: string) => void
  dragOverKey: string | null; setDragOverKey: (k: string | null) => void
}) {
  const sel = useContext(SelCtx)
  const now = new Date()
  const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')
  // Подсветка конкретного слота под курсором + подсказка времени.
  const [hover, setHover] = useState<{ key: string; h: number; min: number } | null>(null)
  // Раскрытые дни в строке «Весь день» (клик «ещё N» показывает все события).
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({})
  const toggleDay = (k: string) => setOpenDays(o => ({ ...o, [k]: !o[k] }))
  // Сетка (для отсчёта позиции) и смещение захвата: где ВНУТРИ карточки схватили —
  // чтобы drop считался по ВЕРХУ карточки (её корпусу), а не по курсору мыши.
  const gridRef = useRef<HTMLDivElement>(null)
  const grabOffsetRef = useRef(0)
  useEffect(() => {
    const clear = () => { setHover(null); grabOffsetRef.current = 0 }
    document.addEventListener('dragend', clear); document.addEventListener('drop', clear)
    return () => { document.removeEventListener('dragend', clear); document.removeEventListener('drop', clear) }
  }, [])
  // Вне окна цикла (при перетаскивании) день не принимает drop.
  const dayBlocked = (d: Date) => !!(dragRange && (dayKey(d) < dragRange.start || dayKey(d) > dragRange.end))
  const dropProps = (d: Date) => dayBlocked(d) ? {} : ({
    onDragOver: (ev: RDragEvent) => { ev.preventDefault(); if (dragOverKey !== dayKey(d)) setDragOverKey(dayKey(d)) },
    onDrop: () => onDropDate(dayKey(d)),
  })
  // Время по ВЕРХУ карточки относительно сетки (учитывая, за какое место схватили),
  // снап к 30 мин. День берётся из ячейки под курсором.
  const cardTopTime = (ev: RDragEvent): { h: number; min: number } => {
    const g = gridRef.current
    if (!g) return { h: startHour, min: 0 }
    const gTop = g.getBoundingClientRect().top + 10 // +10 = paddingTop сетки (начало startHour:00)
    const rel = Math.max(0, (ev.clientY - grabOffsetRef.current) - gTop)
    const slot = Math.max(0, Math.min((endHour - startHour) * 2, Math.round((rel / HOUR_PX) * 2)))
    const abs = startHour * 60 + slot * 30
    return { h: Math.floor(abs / 60), min: abs % 60 }
  }
  const timeDropProps = (d: Date) => dayBlocked(d) ? {} : ({
    onDragOver: (ev: RDragEvent) => { ev.preventDefault(); const { h, min } = cardTopTime(ev); setHover(cur => (cur && cur.key === dayKey(d) && cur.h === h && cur.min === min) ? cur : { key: dayKey(d), h, min }) },
    onDrop: (ev: RDragEvent) => { const { h, min } = cardTopTime(ev); setHover(null); onDropTime(dayKey(d), `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`) },
  })

  // Съёмки в сетке — любые события со временем (публикации, поставленные на час, и shoot-сессии).
  const timed = events.filter(e => parseTime(e.time))
  const startHour = 8, endHour = 23
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i)
  const nowVisible = days.some(d => isSameDay(d, now)) && now.getHours() >= startHour && now.getHours() <= endHour
  const nowTop = (now.getHours() - startHour + now.getMinutes() / 60) * HOUR_PX
  const todayIdx = days.findIndex(d => isSameDay(d, now)) // индекс колонки «сегодня» (−1, если недели нет сегодня)
  const TODAY_TINT = 'rgba(235,87,87,0.06)' // лёгкая заливка колонки текущего дня (V4)

  const allDayFor = (d: Date) => events.filter(e => e.date === dayKey(d) && !parseTime(e.time))
  const timedFor = (d: Date, h: number) => timed.filter(e => e.date === dayKey(d) && parseTime(e.time)!.h === h)
  const cols = `54px repeat(${days.length}, minmax(0,1fr))`
  // Раскладка пересекающихся событий по дням (дорожки → делят ширину дня).
  const layouts = new Map<string, Map<string, { lane: number; cols: number }>>()
  for (const d of days) {
    const key = dayKey(d)
    const dayEvs = timed.filter(e => e.date === key).map(e => { const t = parseTime(e.time)!; const start = t.h * 60 + t.m; return { id: e.id, start, end: start + (e.durationMin || DEFAULT_DUR) } })
    layouts.set(key, layoutDayEvents(dayEvs))
  }

  return (
    <div className="border-t border-gray-200 dark:border-gray-800 overflow-y-auto flex-1 min-h-0" onClick={() => sel.onSelect(null)}>
      {/* шапка + «Весь день» — липкие сверху; общий скролл с сеткой ⇒ колонки одной ширины, линии ровные */}
      <div className="sticky top-0 z-30 bg-surface-100 dark:bg-surface-900">
      {/* headers */}
      <div className="grid border-b border-gray-100 dark:border-gray-800/80" style={{ gridTemplateColumns: cols }}>
        <div className="text-[10px] text-gray-400 flex items-center px-2">GMT+5</div>
        {days.map(d => {
          const isToday = isSameDay(d, now)
          return (
            <div key={dayKey(d)} className={'px-2 py-2 text-center border-l border-gray-100 dark:border-gray-800/80 transition-opacity ' + (dayBlocked(d) ? 'opacity-40' : '')}
              style={isToday ? { background: TODAY_TINT } : undefined}>
              <span className={'text-[11px] mr-1.5 ' + (isToday ? 'text-[#eb5757] font-medium' : 'text-gray-400')}>{d.toLocaleDateString('ru-RU', { weekday: 'short' })}</span>
              {isToday
                ? <span className="inline-grid place-items-center align-middle w-[22px] h-[22px] rounded-full bg-[#eb5757] text-white text-[13px] font-semibold">{d.getDate()}</span>
                : <span className="text-[15px] font-semibold text-gray-500 dark:text-gray-300">{d.getDate()}</span>}
            </div>
          )
        })}
      </div>

      {/* all-day */}
      <div className="grid border-b border-gray-200 dark:border-gray-800" style={{ gridTemplateColumns: cols }}>
        <div className="text-[10px] text-gray-400 text-right pr-2 pt-1.5">Весь день</div>
        {days.map(d => {
          const items = allDayFor(d)
          const over = dragOverKey === dayKey(d)
          const open = !!openDays[dayKey(d)]
          const collapsible = items.length > MAX_PER_DAY
          const visible = collapsible && !open ? items.slice(0, MAX_PER_DAY) : items
          const isToday = isSameDay(d, now)
          return (
            <div key={dayKey(d)} {...dropProps(d)}
              style={isToday ? { background: TODAY_TINT } : undefined}
              className={'border-l border-gray-100 dark:border-gray-800/80 p-1 flex flex-col gap-1 min-h-[34px] transition-opacity ' + (over ? 'ring-1 ring-inset ring-gray-400 ' : '') + (dayBlocked(d) ? 'opacity-40' : '')}>
              {visible.map(e => <EventChip key={e.id} e={e} onOpen={onOpen} onDragStart={onDragStart} />)}
              {collapsible && (
                <button type="button" onClick={() => toggleDay(dayKey(d))}
                  className="text-[10px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 px-1 text-left font-medium">
                  {open ? 'свернуть' : `ещё ${items.length - MAX_PER_DAY}`}
                </button>
              )}
            </div>
          )
        })}
      </div>
      </div>

      {/* сетка времени — скроллится внутри общего контейнера, поэтому её колонки совпадают с шапкой */}
      <div ref={gridRef} className="relative grid" style={{ gridTemplateColumns: cols, gridTemplateRows: `repeat(${hours.length}, ${HOUR_PX}px)`, paddingTop: 10 }}>
          {/* V4 — заливка колонки текущего дня на всю высоту (позади ячеек, не мешает drop) */}
          {todayIdx >= 0 && (
            <div className="pointer-events-none" style={{ gridColumn: todayIdx + 2, gridRow: `1 / ${hours.length + 1}`, background: TODAY_TINT }} />
          )}
          {hours.map((h, hi) => (
            <Fragment key={h}>
              <div className="text-[11px] text-gray-400 text-right pr-2 relative -top-[7px]" style={{ gridColumn: 1, gridRow: hi + 1 }}>{String(h).padStart(2, '0')}:00</div>
              {days.map((d, di) => {
                const glow = !!(hover && hover.key === dayKey(d) && hover.h === h)
                return (
                  <div key={`${h}-${dayKey(d)}`} {...timeDropProps(d)}
                    className={'border-l border-t border-gray-100 dark:border-gray-800/70 relative transition-opacity ' + (dayBlocked(d) ? 'opacity-40' : '')}
                    style={{ gridColumn: di + 2, gridRow: hi + 1 }}>
                    {/* линия получаса — час делится на два 30-мин окошка */}
                    <div className="absolute left-0 right-0 border-t border-dashed border-gray-100 dark:border-gray-800/50 pointer-events-none" style={{ top: HOUR_PX / 2 }} />
                    {/* подсветка на ВСЮ длительность задачи (сколько слотов займёт) */}
                    {glow && (
                      <>
                        <div className="absolute left-0.5 right-0.5 rounded-md pointer-events-none z-[3]"
                          style={{ top: (hover!.min / 60) * HOUR_PX + 1, height: Math.max(HOUR_PX / 2, (dragDuration / 60) * HOUR_PX) - 2, boxShadow: 'inset 0 0 0 2px #8b7bf0, 0 0 12px rgba(139,123,240,.45)', background: 'rgba(139,123,240,.10)' }} />
                        <div className="absolute left-1/2 z-[6] px-2 py-0.5 rounded-md text-[11px] font-bold text-white pointer-events-none whitespace-nowrap"
                          style={{ top: (hover!.min / 60) * HOUR_PX, transform: 'translate(-50%,-120%)', background: '#8b7bf0', boxShadow: '0 4px 12px rgba(0,0,0,.4)' }}>
                          {String(h).padStart(2, '0')}:{String(hover!.min).padStart(2, '0')}–{addMinToTime(`${String(h).padStart(2, '0')}:${String(hover!.min).padStart(2, '0')}`, dragDuration)} · {fmtDur(dragDuration)}
                        </div>
                      </>
                    )}
                    {timedFor(d, h).map(s => {
                      const mm = parseTime(s.time)!.m
                      // Пересекающиеся события делят ширину дня (дорожки).
                      const lay = layouts.get(dayKey(d))?.get(s.id) ?? { lane: 0, cols: 1 }
                      const leftPct = (lay.lane / lay.cols) * 100
                      const widthPct = 100 / lay.cols
                      const dur = s.durationMin || DEFAULT_DUR // высота карточки = длительность
                      return (
                        <div key={s.id} data-ev={s.id} data-proj={s.projectId} data-reel={s.reelId ? `item:${s.reelId}` : undefined}
                          onClick={ev => { ev.stopPropagation(); sel.onSelect(s) }} onDoubleClick={ev => { ev.stopPropagation(); onOpen(s) }} onMouseEnter={() => sel.onHover(s)} onMouseLeave={() => sel.onHover(null)} draggable={!!(s.itemId || s.shootId)}
                          onDragStart={(ev) => { grabOffsetRef.current = (ev.nativeEvent as DragEvent).offsetY || 0; onDragStart(s) }}
                          className="absolute rounded-md px-1.5 py-1 overflow-hidden cursor-grab active:cursor-grabbing z-[2] transition hover:brightness-110"
                          style={{ top: (mm / 60) * HOUR_PX + 1, height: Math.max(20, (dur / 60) * HOUR_PX - 2), left: `calc(${leftPct}% + 1px)`, width: `calc(${widthPct}% - 2px)`, opacity: (sel.ids.size > 0 && !sel.ids.has(s.id)) ? 0.24 : 1, ...projFill(s.projectId), boxShadow: s.reelId ? (sel.ids.has(s.id) ? '0 2px 8px rgba(0,0,0,.5)' : '0 1px 3px rgba(0,0,0,.35)') : (sel.ids.has(s.id) ? `inset 0 0 0 2px ${projColor(s.projectId)}, 0 2px 8px rgba(0,0,0,.5)` : `inset 0 0 0 1px color-mix(in srgb, ${projColor(s.projectId)} 60%, transparent), 0 1px 3px rgba(0,0,0,.35)`), ...(s.reelId ? { outline: `${sel.ids.has(s.id) ? 2.5 : 2}px dashed ${projColor(s.projectId)}`, outlineOffset: '-2px' } : {}) }}>
                          <div className="flex items-center gap-1 text-[12px] font-medium leading-tight"><Camera size={11} className="shrink-0" /><span className="truncate">{s.projectName || s.title}</span></div>
                          <div className="text-[11px] opacity-75 truncate mt-0.5">{s.time}–{addMinToTime(s.time!, dur)} · 🎬 Команда видеографов{s.location ? ` · ${s.location}` : ''}</div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </Fragment>
          ))}
          {nowVisible && todayIdx >= 0 && (
            <>
              {/* линия текущего времени — только в колонке «сегодня» */}
              <div className="absolute z-[7] pointer-events-none" style={{ top: nowTop + 10, left: `calc(54px + ${todayIdx} * (100% - 54px) / ${days.length})`, width: `calc((100% - 54px) / ${days.length})`, height: 2, background: '#eb5757', borderRadius: 2 }} />
              {/* точка на левом крае колонки */}
              <div className="absolute z-[8] pointer-events-none" style={{ top: nowTop + 10, left: `calc(54px + ${todayIdx} * (100% - 54px) / ${days.length})`, width: 8, height: 8, borderRadius: 999, background: '#eb5757', transform: 'translate(-50%,-50%)' }} />
              {/* Красная «таблетка» со временем в левом жёлобе — перекрывает метку часа, если время рядом с ним. */}
              <div className="absolute z-20 text-[10px] font-bold px-1 rounded pointer-events-none" style={{ top: nowTop + 10, left: 3, transform: 'translateY(-50%)', color: '#fff', background: '#eb5757' }}>
                {now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
              </div>
            </>
          )}
      </div>
    </div>
  )
}

// ─── НЕДЕЛЯ — ГОРИЗОНТАЛЬНАЯ бесконечная лента дней ────────────────────
// Часы фиксированы слева (sticky), дни идут колонками вправо, скролл вбок листает недели непрерывно.
function WeekScrollView({ initialDay, commandDay, commandSeq, events, dragRange, dragDuration, onOpen, onDragStart, onDropDate, onDropTime, onVisibleDay, dragOverKey, setDragOverKey }: {
  initialDay: Date; commandDay: Date; commandSeq: number
  events: Ev[]
  dragRange: { start: string; end: string } | null
  dragDuration: number
  onOpen: (e: Ev) => void; onDragStart: (e: Ev) => void; onDropDate: (dateStr: string) => void
  onDropTime: (dateStr: string, time: string) => void; onVisibleDay: (d: Date) => void
  dragOverKey: string | null; setDragOverKey: (k: string | null) => void
}) {
  const sel = useContext(SelCtx)
  const now = new Date()
  const dayKey = (d: Date) => format(d, 'yyyy-MM-dd')
  const mondayOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 })
  const startHour = 8, endHour = 23
  const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i)
  const HEADER_H = 46, COL_W = 150, GUT_W = 54, PAD = 10
  const TODAY_TINT = 'rgba(235,87,87,0.06)'
  const nowTop = (now.getHours() - startHour + now.getMinutes() / 60) * HOUR_PX

  const [hover, setHover] = useState<{ key: string; h: number; min: number } | null>(null)
  const rangeDays = (center: Date, before = 21, after = 42) => {
    const start = addDays(mondayOf(center), -before)
    return Array.from({ length: before + after + 1 }, (_, i) => addDays(start, i))
  }
  const [days, setDays] = useState<Date[]>(() => rangeDays(initialDay))

  const scrollRef = useRef<HTMLDivElement>(null)
  const hoursTopRef = useRef<HTMLDivElement>(null) // маркер начала часов (startHour:00) — база для времени при drop
  const grabOffsetRef = useRef(0)
  const prependRef = useRef(0) // сколько колонок добавлено слева (для компенсации scrollLeft; ширина фикс.)
  const visibleRef = useRef(dayKey(mondayOf(initialDay)))
  const lastReported = useRef(visibleRef.current)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const tickingRef = useRef(false)
  const returnRef = useRef<null | 'left' | 'right'>(null)
  const [returnBtn, setReturnBtn] = useState<null | 'left' | 'right'>(null)
  const pendingScroll = useRef<string | null>(dayKey(mondayOf(initialDay)))

  useEffect(() => {
    const clear = () => { setHover(null); grabOffsetRef.current = 0 }
    document.addEventListener('dragend', clear); document.addEventListener('drop', clear)
    return () => { document.removeEventListener('dragend', clear); document.removeEventListener('drop', clear) }
  }, [])

  const dayBlocked = (d: Date) => !!(dragRange && (dayKey(d) < dragRange.start || dayKey(d) > dragRange.end))
  const dropProps = (d: Date) => dayBlocked(d) ? {} : ({
    onDragOver: (ev: RDragEvent) => { ev.preventDefault(); if (dragOverKey !== dayKey(d)) setDragOverKey(dayKey(d)) },
    onDrop: () => onDropDate(dayKey(d)),
  })
  // Время по ВЕРХУ карточки (с учётом захвата), снап 30 мин. День — из колонки под курсором.
  const cardTopTime = (ev: RDragEvent): { h: number; min: number } => {
    const g = hoursTopRef.current
    if (!g) return { h: startHour, min: 0 }
    const rel = Math.max(0, (ev.clientY - grabOffsetRef.current) - g.getBoundingClientRect().top)
    const slot = Math.max(0, Math.min((endHour - startHour) * 2, Math.round((rel / HOUR_PX) * 2)))
    const abs = startHour * 60 + slot * 30
    return { h: Math.floor(abs / 60), min: abs % 60 }
  }
  const timeDropProps = (d: Date) => dayBlocked(d) ? {} : ({
    onDragOver: (ev: RDragEvent) => { ev.preventDefault(); const { h, min } = cardTopTime(ev); setHover(cur => (cur && cur.key === dayKey(d) && cur.h === h && cur.min === min) ? cur : { key: dayKey(d), h, min }) },
    onDrop: (ev: RDragEvent) => { const { h, min } = cardTopTime(ev); setHover(null); onDropTime(dayKey(d), `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`) },
  })

  const timed = events.filter(e => parseTime(e.time))
  const allDayFor = (d: Date) => events.filter(e => e.date === dayKey(d) && !parseTime(e.time))
  // Строка «Весь день» (Вариант A): высота подстраивается под ВИДИМЫЕ дни (visMax) — при скролле
  // вбок растёт/уменьшается; до MAX_AD задач + «ещё N» при переполнении; клик разворачивает всю строку.
  const [allDayOpen, setAllDayOpen] = useState(false)
  const [visMax, setVisMax] = useState(0)
  const visMaxRef = useRef(0)
  const MAX_AD = 4, AD_ROW = 21, AD_CAP = 8
  // Кол-во событий «весь день» по дате (для быстрого подсчёта видимого максимума при скролле).
  const adCountMap = new Map<string, number>()
  for (const e of events) if (!parseTime(e.time)) adCountMap.set(e.date, (adCountMap.get(e.date) || 0) + 1)
  const recomputeVisMax = () => {
    const el = scrollRef.current
    if (!el) return
    const vLeft = el.scrollLeft + GUT_W, vRight = el.scrollLeft + el.clientWidth
    let m = 0
    for (const c of Array.from(el.querySelectorAll('[data-day]')) as HTMLElement[]) {
      if (c.offsetLeft + COL_W > vLeft && c.offsetLeft < vRight) m = Math.max(m, adCountMap.get(c.dataset.day as string) || 0)
    }
    if (m !== visMaxRef.current) { visMaxRef.current = m; setVisMax(m) }
  }
  const adRows = allDayOpen ? Math.min(visMax, AD_CAP) + 1 : (visMax > MAX_AD ? MAX_AD + 1 : visMax) // +1 ряд под кнопку «свернуть»
  const alldayH = Math.max(26, adRows * AD_ROW + 6)
  const timedFor = (d: Date, h: number) => timed.filter(e => e.date === dayKey(d) && parseTime(e.time)!.h === h)
  const layoutFor = (d: Date) => {
    const key = dayKey(d)
    const dayEvs = timed.filter(e => e.date === key).map(e => { const t = parseTime(e.time)!; const start = t.h * 60 + t.m; return { id: e.id, start, end: start + (e.durationMin || DEFAULT_DUR) } })
    return layoutDayEvents(dayEvs)
  }

  const scrollToPending = () => {
    const k = pendingScroll.current
    if (!k) return
    const el = scrollRef.current
    const t = el?.querySelector(`[data-day="${k}"]`) as HTMLElement | null
    if (el && t) { el.scrollLeft = Math.max(0, t.offsetLeft - GUT_W); pendingScroll.current = null }
  }
  // Добавили колонки слева → компенсируем scrollLeft (ширина колонки фикс.), чтобы лента не прыгала.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (prependRef.current) { el.scrollLeft += prependRef.current * COL_W; prependRef.current = 0 }
    scrollToPending()
    recomputeVisMax()
  }, [days])
  useLayoutEffect(() => { scrollToPending() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Высота строки «Весь день» под видимые дни — пересчёт при смене данных.
  useLayoutEffect(() => { recomputeVisMax() }, [events]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(settleTimer.current), [])

  // Навигация (стрелки / «Сегодня») — прокрутка к нужной неделе.
  useEffect(() => {
    if (commandSeq === 0) return
    const k = dayKey(mondayOf(commandDay))
    pendingScroll.current = k
    visibleRef.current = k; lastReported.current = k
    setDays(ds => ds.some(d => dayKey(d) === k) ? ds : rangeDays(commandDay))
    scrollToPending()
  }, [commandSeq]) // eslint-disable-line react-hooks/exhaustive-deps

  const handle = () => {
    const el = scrollRef.current
    if (!el) return
    const T = 700, BATCH = 14
    if (el.scrollLeft <= T) {
      prependRef.current += BATCH
      setDays(ds => [...Array.from({ length: BATCH }, (_, i) => addDays(ds[0], -(BATCH - i))), ...ds])
    } else if (el.scrollLeft + el.clientWidth >= el.scrollWidth - T) {
      setDays(ds => [...ds, ...Array.from({ length: BATCH }, (_, i) => addDays(ds[ds.length - 1], i + 1))])
    }
    // видимая неделя = понедельник первой видимой колонки (левый край после жёлоба)
    const x = el.scrollLeft + GUT_W + 4
    let leftDay = visibleRef.current
    for (const c of Array.from(el.querySelectorAll('[data-day]')) as HTMLElement[]) {
      if (c.offsetLeft <= x) leftDay = c.dataset.day as string
    }
    const [ly, lm, ld] = leftDay.split('-').map(Number)
    const cur = dayKey(mondayOf(new Date(ly, lm - 1, ld)))
    visibleRef.current = cur
    // Кнопка «Сегодня» — если сегодня вне видимой области.
    const todayK = dayKey(now)
    const todayEl = el.querySelector(`[data-day="${todayK}"]`) as HTMLElement | null
    let want: null | 'left' | 'right' = null
    if (todayEl) {
      if (todayEl.offsetLeft + COL_W < el.scrollLeft + GUT_W) want = 'left'
      else if (todayEl.offsetLeft > el.scrollLeft + el.clientWidth) want = 'right'
    } else want = dayKey(days[0]) > todayK ? 'left' : 'right'
    if (want !== returnRef.current) { returnRef.current = want; setReturnBtn(want) }
    // Заголовок недели меняется МГНОВЕННО при смене недели (без дебаунса).
    if (cur !== lastReported.current) {
      lastReported.current = cur
      const [y, m, dd] = cur.split('-').map(Number)
      onVisibleDay(new Date(y, m - 1, dd))
    }
    recomputeVisMax() // высота «Весь день» под видимые сейчас дни
  }
  const onScroll = () => {
    if (tickingRef.current) return
    tickingRef.current = true
    requestAnimationFrame(() => { tickingRef.current = false; handle() })
  }
  const goToToday = () => {
    const k = dayKey(mondayOf(now))
    pendingScroll.current = k
    setDays(ds => ds.some(d => dayKey(d) === k) ? ds : rangeDays(now))
    scrollToPending()
  }

  return (
    <div className="relative flex-1 min-h-0">
      <div ref={scrollRef} onScroll={onScroll} onClick={() => sel.onSelect(null)}
        className="relative border-t border-gray-200 dark:border-gray-800 overflow-auto h-full"
        style={{ overflowAnchor: 'none' }}>
        <div className="flex" style={{ width: 'max-content' }}>
          {/* ЖЁЛОБ ЧАСОВ — фиксирован слева */}
          <div className="sticky left-0 z-30 bg-surface-100 dark:bg-surface-900 border-r border-gray-200 dark:border-gray-800" style={{ flex: `0 0 ${GUT_W}px` }}>
            <div className="sticky top-0 z-40 bg-surface-100 dark:bg-surface-900 border-b border-gray-200 dark:border-gray-800" style={{ height: HEADER_H + alldayH }}>
              <div className="text-[10px] text-gray-400 flex items-center px-2" style={{ height: HEADER_H }}>GMT+5</div>
              {visMax > MAX_AD ? (
                <button type="button" onClick={() => setAllDayOpen(o => !o)}
                  className="w-full text-[10px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 flex items-start justify-end gap-0.5 pr-1.5 pt-1 transition-colors" style={{ height: alldayH }}>
                  Весь день <ChevronDown size={11} className={'mt-[1px] transition-transform ' + (allDayOpen ? 'rotate-180' : '')} />
                </button>
              ) : (
                <div className="text-[10px] text-gray-400 text-right pr-2 pt-1" style={{ height: alldayH }}>Весь день</div>
              )}
            </div>
            <div style={{ paddingTop: PAD }}>
              <div ref={hoursTopRef} />
              {hours.map(h => (
                <div key={h} className="text-[11px] text-gray-400 text-right pr-2 relative -top-[7px]" style={{ height: HOUR_PX }}>{String(h).padStart(2, '0')}:00</div>
              ))}
            </div>
          </div>

          {/* КОЛОНКИ ДНЕЙ */}
          {days.map(d => {
            const key = dayKey(d)
            const isToday = isSameDay(d, now)
            const blocked = dayBlocked(d)
            const lay = layoutFor(d)
            const weekend = d.getDay() === 0 || d.getDay() === 6 // сб/вс — слегка выделяем колонку (как в Notion)
            const nowHere = isToday && now.getHours() >= startHour && now.getHours() <= endHour
            const adItems = allDayFor(d)
            const adVisible = allDayOpen || adItems.length <= MAX_AD ? adItems : adItems.slice(0, MAX_AD)
            const adHidden = adItems.length - adVisible.length
            return (
              <div key={key} data-day={key}
                className={'border-r border-gray-100 dark:border-gray-800/80 shrink-0 ' + (!isToday && weekend ? 'bg-gray-100/60 dark:bg-white/[0.025]' : '')}
                style={{ width: COL_W, ...(isToday ? { background: TODAY_TINT } : {}) }}>
                {/* header */}
                <div className={'sticky top-0 z-20 bg-surface-100 dark:bg-surface-900 border-b border-gray-100 dark:border-gray-800/80 px-1 flex items-center justify-center gap-1.5 transition-opacity ' + (blocked ? 'opacity-40' : '')}
                  style={{ height: HEADER_H }}>
                  <span className={'text-[11px] ' + (isToday ? 'text-[#eb5757] font-medium' : 'text-gray-400')}>{d.toLocaleDateString('ru-RU', { weekday: 'short' })}</span>
                  {isToday
                    ? <span className="inline-grid place-items-center w-[22px] h-[22px] rounded-full bg-[#eb5757] text-white text-[13px] font-semibold">{d.getDate()}</span>
                    : <span className="text-[15px] font-semibold text-gray-500 dark:text-gray-300">{d.getDate()}</span>}
                  {d.getDate() === 1 && <span className="text-[9px] font-bold text-[#eb5757] uppercase">{d.toLocaleDateString('ru-RU', { month: 'short' })}</span>}
                </div>
                {/* all-day */}
                <div {...dropProps(d)}
                  className={'sticky z-10 bg-surface-100 dark:bg-surface-900 border-b border-gray-200 dark:border-gray-800 p-1 flex flex-col gap-1 overflow-y-auto transition-opacity ' + (dragOverKey === key ? 'ring-1 ring-inset ring-gray-400 ' : '') + (blocked ? 'opacity-40' : '')}
                  style={{ top: HEADER_H, height: alldayH }}>
                  {adVisible.map(e => <EventChip key={e.id} e={e} onOpen={onOpen} onDragStart={onDragStart} />)}
                  {adHidden > 0 && (
                    <button type="button" onClick={() => setAllDayOpen(true)}
                      className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 text-left px-0.5 shrink-0">ещё {adHidden}</button>
                  )}
                  {allDayOpen && adItems.length > MAX_AD && (
                    <button type="button" onClick={() => setAllDayOpen(false)}
                      className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 text-left px-0.5 shrink-0">свернуть</button>
                  )}
                </div>
                {/* сетка часов */}
                <div className={'relative transition-opacity ' + (blocked ? 'opacity-40' : '')} style={{ paddingTop: PAD }}>
                  {hours.map(h => {
                    const glow = !!(hover && hover.key === key && hover.h === h)
                    return (
                      <div key={h} {...timeDropProps(d)} className="border-t border-gray-100 dark:border-gray-800/70 relative" style={{ height: HOUR_PX }}>
                        <div className="absolute left-0 right-0 border-t border-dashed border-gray-100 dark:border-gray-800/50 pointer-events-none" style={{ top: HOUR_PX / 2 }} />
                        {glow && (<>
                          <div className="absolute left-0.5 right-0.5 rounded-md pointer-events-none z-[3]" style={{ top: (hover!.min / 60) * HOUR_PX + 1, height: Math.max(HOUR_PX / 2, (dragDuration / 60) * HOUR_PX) - 2, boxShadow: 'inset 0 0 0 2px #8b7bf0, 0 0 12px rgba(139,123,240,.45)', background: 'rgba(139,123,240,.10)' }} />
                          <div className="absolute left-1/2 z-[6] px-2 py-0.5 rounded-md text-[11px] font-bold text-white pointer-events-none whitespace-nowrap" style={{ top: (hover!.min / 60) * HOUR_PX, transform: 'translate(-50%,-120%)', background: '#8b7bf0', boxShadow: '0 4px 12px rgba(0,0,0,.4)' }}>
                            {String(h).padStart(2, '0')}:{String(hover!.min).padStart(2, '0')}–{addMinToTime(`${String(h).padStart(2, '0')}:${String(hover!.min).padStart(2, '0')}`, dragDuration)} · {fmtDur(dragDuration)}
                          </div>
                        </>)}
                        {timedFor(d, h).map(s => {
                          const mm = parseTime(s.time)!.m
                          const l = lay.get(s.id) ?? { lane: 0, cols: 1 }
                          const leftPct = (l.lane / l.cols) * 100, widthPct = 100 / l.cols
                          const dur = s.durationMin || DEFAULT_DUR
                          const on = sel.ids.has(s.id), dim = sel.ids.size > 0 && !on
                          return (
                            <div key={s.id} data-ev={s.id} data-proj={s.projectId} data-reel={s.reelId ? `item:${s.reelId}` : undefined}
                              onClick={ev => { ev.stopPropagation(); sel.onSelect(s) }} onDoubleClick={ev => { ev.stopPropagation(); onOpen(s) }} onMouseEnter={() => sel.onHover(s)} onMouseLeave={() => sel.onHover(null)} draggable={!!(s.itemId || s.shootId)}
                              onDragStart={(ev) => { grabOffsetRef.current = (ev.nativeEvent as DragEvent).offsetY || 0; onDragStart(s) }}
                              className="absolute rounded-md px-1.5 py-1 overflow-hidden cursor-grab active:cursor-grabbing z-[2] transition hover:brightness-110"
                              style={{ top: (mm / 60) * HOUR_PX + 1, height: Math.max(20, (dur / 60) * HOUR_PX - 2), left: `calc(${leftPct}% + 1px)`, width: `calc(${widthPct}% - 2px)`, opacity: dim ? 0.24 : 1, ...projFill(s.projectId), boxShadow: s.reelId ? (on ? '0 2px 8px rgba(0,0,0,.5)' : '0 1px 3px rgba(0,0,0,.35)') : (on ? `inset 0 0 0 2px ${projColor(s.projectId)}, 0 2px 8px rgba(0,0,0,.5)` : `inset 0 0 0 1px color-mix(in srgb, ${projColor(s.projectId)} 60%, transparent), 0 1px 3px rgba(0,0,0,.35)`), ...(s.reelId ? { outline: `${on ? 2.5 : 2}px dashed ${projColor(s.projectId)}`, outlineOffset: '-2px' } : {}) }}>
                              <div className="flex items-center gap-1 text-[12px] font-medium leading-tight"><Camera size={11} className="shrink-0" /><span className="truncate">{s.projectName || s.title}</span></div>
                              <div className="text-[11px] opacity-75 truncate mt-0.5">{s.time}–{addMinToTime(s.time!, dur)} · 🎬{s.location ? ` ${s.location}` : ''}</div>
                            </div>
                          )
                        })}
                      </div>
                    )
                  })}
                  {nowHere && (<>
                    <div className="absolute left-0 right-0 z-[7] pointer-events-none" style={{ top: nowTop + PAD, height: 2, background: '#eb5757', borderRadius: 2 }} />
                    <div className="absolute z-[8] pointer-events-none" style={{ top: nowTop + PAD, left: 0, width: 8, height: 8, borderRadius: 999, background: '#eb5757', transform: 'translate(-50%,-50%)' }} />
                  </>)}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {returnBtn && (
        <button onClick={goToToday}
          className="absolute bottom-3 z-30 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[12px] font-semibold text-white bg-[#eb5757] shadow-lg hover:brightness-110 transition"
          style={returnBtn === 'left' ? { left: 12 } : { right: 12 }}>
          {returnBtn === 'left' ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
          Сегодня
        </button>
      )}
    </div>
  )
}

// ─── СТРАНИЦА «СТОРИСЫ» — мини-календари по проектам, дни в цвет статуса ─
export function StoriesTab({ projects, cells, statusByProject, today, monthLabel, activeIds, onPick }: {
  projects: { id: string; name: string }[]; cells: Cell[]; statusByProject: Map<string, Map<string, SDay>>
  today: string; monthLabel: string; activeIds: Set<string>; onPick: (id: string) => void
}) {
  const EMPTY: Map<string, SDay> = new Map()
  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <h2 className="text-[13px] font-semibold text-gray-500">Готовность сторис · {monthLabel}</h2>
        <div className="flex flex-wrap gap-3 text-[11px] text-gray-500">
          {(['done', 'partial', 'none'] as SDay[]).map(s => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: SDAY_COLOR[s] }} />{SDAY_LABEL[s]}
            </span>
          ))}
        </div>
      </div>
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {projects.map(p => (
          <MiniCalendar key={p.id} name={p.name} cells={cells} statusMap={statusByProject.get(p.id) ?? EMPTY} today={today}
            active={activeIds.has(p.id)} onClick={() => onPick(p.id)} />
        ))}
      </div>
    </div>
  )
}

// ─── панель «Не запланировано» ─────────────────────────────────────────
/** «Мои проекты / Все» — что показывает календарь SMM-специалисту. */
function ScopeSwitch({ scope, setScope, big = false }: { scope: 'mine' | 'all'; setScope: (v: 'mine' | 'all') => void; big?: boolean }) {
  return (
    <span className="inline-flex shrink-0 rounded-lg bg-gray-100 dark:bg-gray-800/70 p-0.5">
      {([['mine', 'Мои проекты'], ['all', 'Все']] as const).map(([k, label]) => (
        <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}
          className={(big ? 'h-9 px-3 text-[13px] ' : 'h-7 px-2.5 text-[12px] ') + 'rounded-md font-semibold transition ' + (scope === k
            ? 'bg-white dark:bg-gray-900 shadow-sm text-gray-900 dark:text-gray-100'
            : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')}>
          {label}
        </button>
      ))}
    </span>
  )
}

function BacklogPanel({ groups, activeIds, onPick, onSettings, onDragStart, onDrop, over, setOver, wide = false, autoNeed, onAuto, scope, setScope, showScope }: {
  groups: { id: string; name: string; items: Ev[]; norm: number }[]; activeIds: Set<string>; onPick: (id: string) => void
  onSettings: (id: string) => void
  onDragStart: (e: Ev) => void; onDrop: () => void; over: boolean; setOver: (v: boolean) => void
  /** Широкий режим (страница проекта): карточка на всю ширину, слоты крупнее (иконка+название). */
  wide?: boolean
  /** Авторасстановка: сколько публикаций проекта осталось поставить; кнопка «Расставить». */
  autoNeed: Map<string, number>; onAuto: (projectId: string) => void
  scope: 'mine' | 'all'; setScope: (v: 'mine' | 'all') => void; showScope: boolean
}) {
  // Панель сворачивается в одну строку-кнопку, чтобы отдать место календарю (запоминаем выбор).
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('smmBacklogOpen') === '1' } catch { return false } })
  const total = groups.reduce((s, g) => s + g.items.length, 0)
  const toggle = () => setOpen(o => { const n = !o; try { localStorage.setItem('smmBacklogOpen', n ? '1' : '0') } catch { /* ignore */ } return n })
  return (
    <div
      onDragOver={e => { e.preventDefault(); if (!over) setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={() => { setOver(false); onDrop() }}
      className={'rounded-xl border px-2.5 py-1.5 transition shrink-0 ' + (over
        ? 'border-gray-400 dark:border-gray-500 bg-gray-100/50 dark:bg-gray-800/50'
        : 'border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/40')}>
      {/* Заголовок-переключатель: клик сворачивает/разворачивает панель */}
      <div className="flex items-center gap-2">
        <button type="button" onClick={toggle}
          className="flex-1 min-w-0 flex items-center gap-2 py-1 text-[11px] font-bold uppercase tracking-wide text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors">
          <Inbox size={13} className="shrink-0" />
          <span>Не запланировано</span>
          {total > 0 && <span className="text-gray-400/70 font-semibold normal-case">· {total}</span>}
          <ChevronDown size={14} className={'ml-auto shrink-0 transition-transform ' + (open ? 'rotate-180' : '')} />
        </button>
        {showScope && <ScopeSwitch scope={scope} setScope={setScope} />}
      </div>
      {open && (groups.length === 0 ? (
        <div className="text-[12.5px] text-gray-400 px-1 py-2">Нет SMM-проектов.</div>
      ) : (
      <div className={'grid gap-2 overflow-y-auto pr-0.5 mt-1.5 ' + (wide ? 'max-h-[320px]' : 'max-h-[176px]')}
        style={{ gridTemplateColumns: wide ? '1fr' : 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        {groups.map(g => {
          const c = projColor(g.id)
          const active = activeIds.has(g.id)
          const dim = activeIds.size > 0 && !active
          return (
            <div key={g.id} className={'rounded-lg p-1.5 transition-opacity ' + (dim ? 'opacity-35 hover:opacity-100' : '')}
              style={{ border: `1px solid color-mix(in srgb, ${c} ${active ? 85 : 40}%, transparent)`, background: `color-mix(in srgb, ${c} ${active ? 14 : 8}%, transparent)` }}>
              <div className="flex items-center gap-1.5 mb-1.5">
                <button type="button" onClick={() => onPick(g.id)} title={active ? 'Убрать из фильтра' : 'Добавить в фильтр (можно несколько)'}
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-[11.5px] font-semibold cursor-pointer" style={{ color: c }}>
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: c }} />
                  <span className="truncate text-left">{g.name}</span>
                </button>
                <span className="text-[11px] text-gray-400 font-medium shrink-0 tabular-nums"
                  title={g.norm > 0 ? `Всего за цикл ${g.norm} · в корзине ${g.items.length}` : undefined}>
                  {g.norm > 0 ? `${g.norm}/${g.items.length}` : g.items.length}
                </span>
                <button type="button" onClick={() => onSettings(g.id)} title="Настройки проекта — день старта цикла"
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 shrink-0">
                  <Settings size={13} />
                </button>
              </div>
              <div className={wide ? 'grid gap-2 min-h-[20px]' : 'flex flex-wrap gap-1 min-h-[20px]'}
                style={wide ? { gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' } : undefined}>
                {g.items.length === 0
                  ? <span className="text-[11px] text-gray-400/60">—</span>
                  : g.items.map(it => <BacklogCard key={it.id} e={it} onDragStart={onDragStart} wide={wide} />)}
              </div>
              {(autoNeed.get(g.id) ?? 0) > 0 && (
                <button type="button" onClick={() => onAuto(g.id)}
                  title="Расставить публикации проекта по правилам: дни, время, съёмка"
                  className={'mt-1.5 w-full rounded-md font-semibold inline-flex items-center justify-center gap-1 bg-primary-600 text-white hover:bg-primary-700 transition ' + (wide ? 'h-9 text-[13px]' : 'h-7 text-[11.5px]')}>
                  <Sparkles size={wide ? 14 : 12} className="shrink-0" /> Расставить {autoNeed.get(g.id)}
                </button>
              )}
            </div>
          )
        })}
      </div>
      ))}
    </div>
  )
}

function BacklogCard({ e, onDragStart, wide = false }: { e: Ev; onDragStart: (e: Ev) => void; wide?: boolean }) {
  const type = e.contentType || 'other'
  const prep = e.kind === 'shoot' ? prepMeta(e) : null
  const Ic = prep ? prep.Icon : (TYPE_ICON[type] || AlignLeft)
  const label = prep ? prep.label : (TYPE_LABEL[type] || 'Контент')
  const name = prep ? (e.title?.trim() || label) : (e.topic?.trim() || label)
  if (wide) {
    // Страница проекта: слот иконка+название, одинакового размера (заполняет ячейку сетки minmax 170px).
    return (
      <span draggable onDragStart={() => onDragStart(e)}
        style={projFill(e.projectId)}
        className="inline-flex items-center gap-2 h-[34px] min-w-0 px-2.5 rounded-lg text-[12.5px] font-semibold cursor-grab active:cursor-grabbing transition hover:brightness-110"
        title={`${label}${e.topic ? ` · ${e.topic}` : ''}`}>
        <Ic size={14} className="shrink-0" />
        <span className="truncate">{name}</span>
      </span>
    )
  }
  return (
    <span draggable onDragStart={() => onDragStart(e)}
      style={projFill(e.projectId)}
      className="inline-flex items-center justify-center w-6 h-6 rounded-md cursor-grab active:cursor-grabbing transition hover:brightness-110"
      title={`${label}${e.topic ? ` · ${e.topic}` : ''}`}>
      <Ic size={13} className="shrink-0" />
    </span>
  )
}

// ─── компоненты ────────────────────────────────────────────────────────
function EventChip({ e, onOpen, onDragStart }: { e: Ev; onOpen?: (e: Ev) => void; onDragStart?: (e: Ev) => void }) {
  const sel = useContext(SelCtx)
  const on = sel.ids.has(e.id), dim = sel.ids.size > 0 && !on
  const canDrag = !!(e.itemId || e.shootId) // авто-съёмки — content_plan_item (itemId), ручные — shoot_sessions (shootId)
  const grab = canDrag ? ' cursor-grab active:cursor-grabbing' : ' cursor-pointer'
  const type = e.contentType || 'other'
  const prep = e.kind === 'shoot' ? prepMeta(e) : null
  const Ic = prep ? prep.Icon : (TYPE_ICON[type] || AlignLeft)
  const done = e.kind === 'publication' && isDone(e)
  // Подпись карточки — название позиции (topic); у задачи подготовки — название её родителя (e.title).
  const label = prep ? (e.title?.trim() || e.projectName || prep.label) : (e.topic?.trim() || `${TYPE_LABEL[type] || 'Контент'} · ${e.projectName}`)
  // Дата выхода на карточке подготовки: число дня публикации её рилса или поста.
  // Красное — выход завтра или сегодня, прочерк — выход ещё не поставлен в
  // календарь, галочка — публикация уже вышла.
  const pub = useContext(PubCtx)
  const showOut = e.kind === 'shoot' && !!e.reelId
  const parentPub = showOut && e.reelId ? pub.byItem.get(e.reelId) : undefined
  const parentDone = !!parentPub && isDone(parentPub)
  const outDate = parentPub?.date ?? e.reelDate ?? null
  const outHot = !parentDone && !!outDate && outDate <= pub.soon
  // Съёмка, монтаж и дизайн рисуются как обычные карточки (решение владельца,
  // 23.09.2026). Раньше они были «призраками» на 0.26 и просто не читались —
  // в потоке дня их не было видно. Приглушаем только то, что не попало в
  // выбранную цепочку: это подсветка связей, а не постоянное состояние.
  const op = on ? 1 : dim ? 0.24 : 1
  return (
    <span data-ev={e.id} data-proj={e.projectId} data-reel={e.reelId ? `item:${e.reelId}` : undefined}
          onClick={ev => { ev.stopPropagation(); sel.onSelect(e) }} onDoubleClick={ev => { ev.stopPropagation(); onOpen?.(e) }}
          onMouseEnter={() => sel.onHover(e)} onMouseLeave={() => sel.onHover(null)}
          draggable={canDrag} onDragStart={() => onDragStart?.(e)}
          style={{ opacity: op, ...projFill(e.projectId), ...(e.reelId ? { outline: `${on ? 2 : 1}px dashed ${projColor(e.projectId)}`, outlineOffset: `-${on ? 2 : 1}px` } : {}), ...(on && !e.reelId ? { boxShadow: `inset 0 0 0 1.5px ${projColor(e.projectId)}` } : {}) }}
          className={'flex items-center gap-1 rounded px-1.5 py-[2px] text-[11px] font-medium leading-tight truncate transition hover:brightness-110 ' + grab}
          title={prep
            ? `${prep.label} · ${e.title || e.projectName}${e.time ? ` · ${e.time}` : ''}${e.location ? ` · ${e.location}` : ''}`
            : `${TYPE_LABEL[type] || 'Контент'} · ${e.projectName}${e.topic ? ` · ${e.topic}` : ''}${done ? ' · сделано' : ''}`}>
      {done ? <CheckCircle2 size={12} className="shrink-0 text-emerald-500" /> : <Ic size={11} className="shrink-0" />}
      {e.kind === 'shoot' && e.time && <span className="font-semibold shrink-0">{e.time}</span>}
      <span className={'truncate min-w-0' + (done ? ' line-through opacity-70' : '')}>{label}</span>
      {showOut && (
        <span title={parentDone ? 'Публикация уже вышла' : outDate ? `Выход ${outDate}` : 'Выход ещё не запланирован'}
          className={'ml-auto shrink-0 inline-flex items-center rounded px-1 text-[8.5px] font-extrabold tabular-nums border '
            + (parentDone
              ? 'text-emerald-600 dark:text-emerald-400 border-emerald-400/60 bg-emerald-500/10'
              : !outDate
                ? 'text-gray-400 border-gray-400/50 bg-gray-400/10'
                : outHot
                  ? 'text-red-500 dark:text-red-400 border-red-400/60 bg-red-500/10'
                  : 'text-primary-600 dark:text-primary-400 border-primary-400/60 bg-primary-500/10')}>
          {parentDone ? <Check size={9} strokeWidth={3} /> : outDate ? Number(outDate.slice(8, 10)) : '—'}
        </span>
      )}
    </span>
  )
}

// Мини-календарь проекта на странице «Сторисы»: день красится по статусу сторис (Вариант B —
// насыщенная заливка + число в цвет). Точки убраны. statusMap: дата → статус (только «плановые» дни).
function MiniCalendar({ name, cells, statusMap, today, active, onClick }: {
  name: string; cells: Cell[]; statusMap: Map<string, SDay>; today: string; active?: boolean; onClick?: () => void
}) {
  const counts: Record<SDay, number> = { done: 0, partial: 0, none: 0 }
  statusMap.forEach(v => { counts[v]++ })
  return (
    <div role="button" tabIndex={0} onClick={onClick}
      className={'text-left rounded-xl border p-2.5 transition cursor-pointer '
        + (active ? 'border-gray-400 dark:border-gray-500' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300')}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[13px] font-semibold truncate">{name}</span>
        <span className="flex gap-2 text-[10px] font-bold tabular-nums shrink-0">
          {(['done', 'partial', 'none'] as SDay[]).filter(s => counts[s] > 0).map(s => (
            <span key={s} className="inline-flex items-center gap-1" style={{ color: SDAY_COLOR[s] }}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: SDAY_COLOR[s] }} />{counts[s]}
            </span>
          ))}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {DOW.map(d => <span key={d} className="text-[9px] text-gray-300 dark:text-gray-600 text-center">{d[0]}</span>)}
        {cells.map((c, i) => {
          const st = c.iso ? statusMap.get(c.iso) : undefined
          const isToday = c.iso === today
          const col = st ? SDAY_COLOR[st] : null
          return (
            <div key={i} title={st ? SDAY_LABEL[st] : undefined}
              className={'h-[34px] rounded-md flex items-center justify-center ' + (c.inMonth ? '' : 'opacity-30')}
              style={col
                ? { background: `color-mix(in srgb, ${col} 42%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${col} 72%, transparent)` }
                : (isToday ? { boxShadow: 'inset 0 0 0 1.5px rgba(150,155,170,.45)' } : undefined)}>
              <span className={'text-[11px] leading-none ' + (col ? 'font-bold text-white' : (isToday ? 'font-bold text-gray-600 dark:text-gray-200' : 'text-gray-400'))}>{c.label}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const STATUS_LABEL: Record<string, string> = {
  planned: 'Запланировано', preparing: 'Подготовка', in_production: 'В производстве',
  on_review: 'На проверке', on_approval: 'На согласовании', approved: 'Утверждено',
  published: 'Опубликовано', cancelled: 'Отменено',
}
function fmtDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })
}

function EventModal({ e, onClose, onMark, onTiktok, marking, onUnschedule, onDuration, onSaveInfo, onOpenParent, onShoot, projectAddress, readOnly = false, together = [], togetherBusy = false, onTogether }: {
  readOnly?: boolean; e: Ev; onClose: () => void; onMark: (done: boolean) => void; marking: boolean; onUnschedule: () => void
  /** «Выложено в TikTok» (14.11.2026): у публикации, где TikTok нужен. */
  onTiktok?: (on: boolean) => void
  onDuration?: (min: number) => void; onSaveInfo?: (patch: { topic?: string; scriptText?: string | null }) => void; onOpenParent?: () => void
  onShoot?: (patch: ShootPatch) => void; projectAddress?: string | null
  /** «Снять вместе»: другие съёмки проекта, которые можно перенести на этот день. */
  together?: Ev[]; togetherBusy?: boolean; onTogether?: (itemIds: string[]) => void
}) {
  const isShoot = e.kind === 'shoot'
  // День, время и место правятся только у съёмки под рилс (не монтаж, не дизайн).
  const shootEdit = !readOnly && !!onShoot && isShoot && !!e.itemId && prepStageOf(e) === 'shoot'
  // Где снимаем (09.11.2026): студия по умолчанию, у клиента или другое место.
  const curKind: PlaceKind = e.placeKind || (e.location ? 'other' : 'studio')
  const [placeKind, setPlaceKind] = useState<PlaceKind>(curKind)
  const [place, setPlace] = useState(curKind === 'other' ? (e.location || '') : '')
  const savePlace = () => { const v = place.trim(); if (onShoot && v && (curKind !== 'other' || v !== (e.location || ''))) onShoot({ shootPlace: v }) }
  const pickPlace = (k: PlaceKind) => {
    setPlaceKind(k)
    if (!onShoot || (k === curKind && k !== 'other')) return
    if (k === 'studio') onShoot({ shootPlace: null })
    else if (k === 'client') onShoot({ shootPlace: CLIENT_PLACE })
    else if (place.trim()) onShoot({ shootPlace: place.trim() })
  }
  const [picked, setPicked] = useState<Set<string>>(() => new Set(together.map(x => x.itemId!)))
  const pickedIds = together.map(x => x.itemId!).filter(id => picked.has(id))
  const type = e.contentType || 'other'
  const done = isDone(e)
  const prep = isShoot ? prepMeta(e) : null
  const Ic = prep ? prep.Icon : (TYPE_ICON[type] || AlignLeft)
  const PIcon = prep?.parentIcon ?? Film   // иконка родителя (рилс/пост) для карточки
  const canEdit = !readOnly && !isShoot && !!onSaveInfo
  const [topic, setTopic] = useState(e.topic || '')
  const [desc, setDesc] = useState(e.scriptText || '')
  const saveTopic = () => { const v = topic.trim(); if (onSaveInfo && v && v !== (e.topic || '')) onSaveInfo({ topic: v }) }
  const saveDesc = () => { if (onSaveInfo && desc !== (e.scriptText || '')) onSaveInfo({ scriptText: desc.trim() || null }) }
  // Закрытие по Esc; портал в body — backdrop на весь вьюпорт (иначе fixed обрезается трансформ-предком).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const inp = 'w-full bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-gray-400 dark:focus:border-gray-500'
  const lab = 'text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1.5'
  // Вышедшая публикация в «Не запланировано» не попадает (16.12.2026): кнопка
  // честно говорит, что она уйдёт с календаря.
  const outPub = !isShoot && e.status === 'published'
  const returnBtn = !readOnly && e.date ? (
    <button onClick={onUnschedule}
      title={outPub ? 'Публикация уже вышла: уйдёт с календаря и в «Не запланировано» не появится' : 'Снять с даты — в «Не запланировано»'}
      className="w-full flex items-center justify-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 py-2.5 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
      <Inbox size={15} /> {outPub ? 'Убрать с календаря' : 'Вернуть'}
    </button>
  ) : null
  // Съёмку, монтаж и дизайн тоже отмечают выполненными. Раньше кнопки здесь
  // не было вовсе: в списке дня галочка есть, а откроешь карточку — отметить
  // нечем. Операция та же, что в кабинете производства, — статус «выполнено».
  // Ручная съёмка из старой доски (shoot_sessions) — без записи контент-плана:
  // отметить её нечем, только перенести дату. Раньше кнопка слала запрос
  // «smart-item/undefined» и сервер падал (журнал ошибок, 03.12.2026).
  const primaryBtn = readOnly ? null : !e.itemId ? (
    <p className="text-xs leading-snug text-gray-500 dark:text-gray-400">Это съёмка из старой доски проектов — отметить её выполненной нельзя, можно только перенести дату.</p>
  ) : (done ? (
    <button disabled={marking} onClick={() => onMark(false)}
      className="w-full flex items-center justify-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 py-2.5 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-60">
      <RotateCcw size={15} /> В работу
    </button>
  ) : (
    <button disabled={marking} onClick={() => onMark(true)}
      className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#3f7a58] text-white py-2.5 text-sm font-semibold hover:brightness-110 disabled:opacity-60">
      <Check size={15} /> {prep ? prep.doneLabel : 'Сделано'}
    </button>
  ))
  const both = returnBtn && primaryBtn
  // Публикация с TikTok (вариант А, 14.11.2026): вместо одной кнопки «Сделано» —
  // две отметки площадок; вышло — зелёная рамка с галочкой (нажать — снять).
  const platformBtn = (name: string, Icon: any, on: boolean, act: () => void) => (
    <button key={name} disabled={marking} onClick={act} aria-pressed={on}
      title={on ? `Выложено в ${name} — нажмите, чтобы снять отметку` : `Отметить: выложено в ${name}`}
      className={'w-full flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold disabled:opacity-60 ' + (on
        ? 'border border-emerald-500/45 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
        : 'bg-[#3f7a58] text-white hover:brightness-110')}>
      <Icon size={15} /> {name} {on && <Check size={15} />}
    </button>
  )
  const platforms = !readOnly && e.kind === 'publication' && e.tiktok && onTiktok ? (
    <div className="grid grid-cols-2 gap-2 mt-4">
      {platformBtn('Instagram', Instagram, e.status === 'published', () => onMark(e.status !== 'published'))}
      {platformBtn('TikTok', Music2, !!e.tiktokAt, () => onTiktok(!e.tiktokAt))}
    </div>
  ) : null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-xl w-full max-w-sm p-5 max-h-[88vh] overflow-y-auto" onClick={ev => ev.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-2.5">
          <span style={projFill(e.projectId)} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold">
            <Ic size={12} /> {prep ? prep.label : (TYPE_LABEL[type] || 'Контент')}
          </span>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
        </div>
        <p className="text-xs text-gray-400 mb-3">{e.projectName || '—'}</p>

        {canEdit ? (
          <div className="space-y-3">
            <div>
              <p className={lab}>Название</p>
              <input value={topic} onChange={ev => setTopic(ev.target.value)} onBlur={saveTopic} placeholder="Название позиции…" className={inp} />
            </div>
            <div>
              <p className={lab}>Описание</p>
              <textarea value={desc} onChange={ev => setDesc(ev.target.value)} onBlur={saveDesc} rows={3} placeholder="Идея, референсы, что снять…" className={inp + ' resize-y leading-relaxed'} />
            </div>
          </div>
        ) : (
          <>
            {/* Карточка родителя: открывает сам рилс/пост. Раньше это был
                просто блок со стрелкой — выглядел кнопкой и ничего не делал.
                Стрелку рисуем только когда переход и правда возможен. */}
            <button type="button" disabled={!onOpenParent} onClick={onOpenParent}
              className={'w-full text-left flex items-center gap-3 mt-1 rounded-xl border px-3 py-2.5 ' + (onOpenParent ? 'transition hover:brightness-110 active:brightness-95' : 'cursor-default')}
              style={{ background: `color-mix(in srgb, ${projColor(e.projectId)} 12%, transparent)`, borderColor: `color-mix(in srgb, ${projColor(e.projectId)} 30%, transparent)` }}>
              <span className="w-9 h-9 rounded-lg grid place-items-center shrink-0"
                style={{ background: `color-mix(in srgb, ${projColor(e.projectId)} 22%, transparent)`, color: projColor(e.projectId) }}><PIcon size={16} /></span>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold truncate text-gray-900 dark:text-gray-100">{e.title?.trim() || (prep ? prep.forWhat : '—')}</div>
                <div className="text-[11.5px] text-gray-400">Публикация {prep?.forWhat}{e.reelDate ? ` · ${fmtDate(e.reelDate)}` : ''}</div>
              </div>
              {onOpenParent && <span className="shrink-0" style={{ color: projColor(e.projectId) }}>→</span>}
            </button>

            {/* Плитки: когда сделать/снять · длительность */}
            <div className="grid grid-cols-2 gap-2 mt-3">
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 px-3 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{prep?.verb}</div>
                {shootEdit ? (
                  // День съёмки можно поменять здесь же — и на телефоне,
                  // где перетаскивания нет (09.11.2026).
                  <input type="date" value={e.date || ''} min={todayIso()} max={e.reelDate || undefined}
                    onChange={ev => { const v = ev.target.value; if (v && v !== e.date) onShoot!({ publishDate: v }) }}
                    aria-label="День съёмки"
                    className="w-full min-w-0 bg-transparent text-sm font-bold mt-0.5 tabular-nums outline-none cursor-pointer" />
                ) : (
                  <div className="text-sm font-bold mt-0.5 tabular-nums">{e.date ? fmtDate(e.date) : '—'}</div>
                )}
              </div>
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 px-3 py-2">
                <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Длительность</div>
                <div className="text-sm font-bold mt-0.5">{fmtDur(e.durationMin || DEFAULT_DUR)}</div>
              </div>
            </div>

            {/* Описание родителя — что делать (только чтение, длинное скроллится внутри) */}
            <div className="mt-4">
              <p className={lab}>Описание {prep?.forWhat}</p>
              {e.scriptText?.trim() ? (
                <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3 py-2.5 text-sm leading-relaxed whitespace-pre-wrap max-h-[148px] overflow-y-auto">{e.scriptText}</div>
              ) : (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-700 px-3 py-2.5 text-[12.5px] text-gray-400">У {prep?.forWhat} пока нет описания — добавьте его, открыв {e.parentKind === 'post' ? 'сам пост' : 'сам рилс'}.</div>
              )}
            </div>

            {shootEdit && (
              <div className="mt-4 space-y-3">
                <div>
                  <p className={lab}>Время съёмки</p>
                  <div className="flex items-center gap-2">
                    <input type="time" step={900} value={e.time || ''}
                      onChange={ev => onShoot!({ publishTime: ev.target.value || null })}
                      className={inp + ' w-[130px] tabular-nums'} aria-label="Время съёмки" />
                    {e.time
                      ? <button type="button" onClick={() => onShoot!({ publishTime: null })} className="text-[12.5px] font-semibold text-gray-400 hover:text-gray-600">Убрать время</button>
                      : <span className="text-[12px] text-gray-400 leading-snug">Укажите накануне до 18:00 — видеограф получит его в Telegram</span>}
                  </div>
                </div>
                <div>
                  <p className={lab}>Где снимаем</p>
                  <div className="flex gap-1.5">
                    {(['studio', 'client', 'other'] as const).map(k => (
                      <button key={k} type="button" onClick={() => pickPlace(k)} aria-pressed={placeKind === k}
                        className={'flex-1 rounded-lg border py-2 text-[13px] font-semibold transition ' + (placeKind === k
                          ? 'text-white border-transparent'
                          : 'border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800')}
                        style={placeKind === k ? { background: projColor(e.projectId) } : undefined}>
                        {k === 'studio' ? 'Студия' : k === 'client' ? 'У клиента' : 'Другое'}
                      </button>
                    ))}
                  </div>
                  {placeKind === 'other' && (
                    <input value={place} onChange={ev => setPlace(ev.target.value)} onBlur={savePlace} autoFocus={!place}
                      onKeyDown={ev => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur() }}
                      maxLength={300} placeholder="Адрес или название места" className={inp + ' mt-2'} />
                  )}
                  <p className="text-[11.5px] text-gray-400 mt-1">
                    {placeKind === 'studio' ? 'Наша студия — адрес не нужен.'
                      : placeKind === 'client' ? (projectAddress ? `Адрес клиента: ${projectAddress}` : 'Адрес клиента не указан — добавьте его на вкладке «Клиент» проекта.')
                      : 'Это место видеограф получит в Telegram.'}
                  </p>
                </div>
                {together.length > 0 && onTogether && e.date && (
                  <div>
                    <p className={lab}>Снять вместе · ещё {together.length} {plural(together.length, 'съёмка', 'съёмки', 'съёмок')} {e.projectName}</p>
                    <div className="space-y-1.5">
                      {together.map(x => {
                        const on = picked.has(x.itemId!)
                        return (
                          <button key={x.id} type="button" aria-pressed={on}
                            onClick={() => setPicked(prev => { const n = new Set(prev); if (n.has(x.itemId!)) n.delete(x.itemId!); else n.add(x.itemId!); return n })}
                            className="w-full flex items-center gap-2.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-left">
                            <span className={'w-5 h-5 rounded-md grid place-items-center shrink-0 ' + (on ? 'bg-[#3f7a58] text-white' : 'border-2 border-gray-300 dark:border-gray-600')}>
                              {on && <Check size={12} strokeWidth={3} />}
                            </span>
                            <span className="text-sm font-semibold flex-1 min-w-0 truncate">{x.title?.trim() || 'Съёмка'}</span>
                            <span className="text-[12px] text-gray-400 shrink-0">сейчас {fmtDate(x.date)}</span>
                          </button>
                        )
                      })}
                    </div>
                    <button type="button" disabled={!pickedIds.length || togetherBusy} onClick={() => onTogether(pickedIds)}
                      className="mt-2 w-full rounded-lg py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
                      style={{ background: projColor(e.projectId) }}>
                      {togetherBusy ? 'Переношу…' : `Перенести ${pickedIds.length} ${plural(pickedIds.length, 'съёмку', 'съёмки', 'съёмок')} на ${fmtDate(e.date)}`}
                    </button>
                    <p className="text-[11.5px] text-gray-400 mt-1">Время и место — как у этой съёмки.</p>
                  </div>
                )}
              </div>
            )}

            {!shootEdit && (e.location || e.note) && (
              <div className="space-y-1.5 text-sm mt-3">
                {e.location && <Row k="Место" v={e.location} />}
                {e.note && <Row k="Заметка" v={e.note} />}
              </div>
            )}

            {/* «Актёры» из кастинга (17.11.2026) — только у съёмки. Блок сам
                решает по роли, показываться ли и можно ли править. */}
            {isShoot && !!e.itemId && prepStageOf(e) === 'shoot' && (
              <div className="mt-4 empty:hidden">
                <ShootActors contentItemId={e.itemId} readOnly={readOnly} />
              </div>
            )}
          </>
        )}

        {onDuration && !readOnly && (
          <div className="my-4">
            <p className={lab}>{isShoot ? 'Изменить длительность' : 'Длительность съёмки'}</p>
            <div className="flex flex-wrap gap-1.5">
              {DUR_OPTIONS.map(m => {
                const on = (e.durationMin || DEFAULT_DUR) === m
                return (
                  <button key={m} type="button" onClick={() => onDuration(m)}
                    className={'text-[12px] font-semibold px-2.5 py-1 rounded-lg border transition ' + (on ? 'text-white' : 'text-gray-500 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800')}
                    style={on ? { background: projColor(e.projectId), borderColor: projColor(e.projectId) } : undefined}>{fmtDur(m)}</button>
                )
              })}
            </div>
          </div>
        )}

        {platforms}
        {e.kind === 'publication' && e.telegram && (
          <p className="mt-3 flex items-center gap-1.5 text-[13px] text-gray-500 dark:text-gray-400">
            <Send size={14} aria-hidden="true" /> Выложить и в Telegram-канал проекта
          </p>
        )}
        {platforms ? (returnBtn && <div className="mt-2">{returnBtn}</div>) : (returnBtn || primaryBtn) && (
          <div className={(both ? 'grid grid-cols-2 gap-2' : 'space-y-2') + ' mt-4'}>
            {returnBtn}{primaryBtn}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-gray-400 shrink-0">{k}</span>
      <span className="font-medium text-right">{v}</span>
    </div>
  )
}


// ═══════════════════════════════════════════════════════════════════════
// Планировщик для телефона (вариант Б: месяц сверху, дела дня снизу).
//
// Почему отдельный компонент, а не адаптив поверх десктопной сетки:
// на телефоне ломается не вёрстка, а способ работы. Перенос карточки был
// сделан нативным HTML5 drag&drop, которого в мобильных браузерах нет
// вообще, — то есть главное действие СММ-щика было недоступно. Здесь
// перенос идёт «выбрал → указал день», и это единственный способ,
// который работает пальцем.
// ═══════════════════════════════════════════════════════════════════════
function MobilePlanner({
  cursor, setCursor, cells, byDate, today, backlogGroups,
  selTypes, toggleType, clearTypes, loading,
  onOpen, onMark, onMove, cycleOf, onSettings,
  autoNeed, onAuto, scope, setScope, showScope, readOnly = false, canEdit,
}: {
  /** Наблюдатель: без отметок и переноса. */
  readOnly?: boolean
  /** Можно ли двигать и отмечать эту карточку (продюсеру — только производство). */
  canEdit?: (e: Ev) => boolean
  cursor: Date; setCursor: (f: (d: Date) => Date) => void
  cells: { label: number; inMonth: boolean; iso: string | null }[]
  byDate: Map<string, Ev[]>; today: string
  backlogGroups: { id: string; name: string; items: Ev[]; norm: number }[]
  selTypes: Set<FKind>; toggleType: (k: FKind) => void; clearTypes: () => void
  loading: boolean
  onOpen: (e: Ev) => void
  onMark: (e: Ev, done: boolean) => void
  onMove: (e: Ev, dateStr: string | null) => void
  cycleOf: (e: Ev) => { start: string; end: string } | null
  onSettings: (projectId: string) => void
  /** Авторасстановка: сколько публикаций проекта осталось поставить; открыть планировщик. */
  autoNeed: Map<string, number>; onAuto: (projectId: string) => void
  scope: 'mine' | 'all'; setScope: (v: 'mine' | 'all') => void; showScope: boolean
}) {
  const monthStr = format(cursor, 'yyyy-MM')
  // Выбранный день — это показанная дата страницы (она в адресе): после
  // «Назад» открыт тот же день (08.11.2026). Без даты в адресе — сегодня.
  const [selDay, setSelDay] = useState<string>(() => iso(cursor))
  // Переключили месяц — выбираем сегодня (если оно тут) либо первое число.
  useEffect(() => {
    setSelDay(prev => prev.slice(0, 7) === monthStr
      ? prev
      : (today.slice(0, 7) === monthStr ? today : `${monthStr}-01`))
  }, [monthStr, today])
  // И обратно: выбранный день отдаём наверх — оттуда он попадает в адрес.
  // День всегда внутри показанного месяца, так что месяц от этого не меняется.
  useEffect(() => {
    setCursor(c => iso(c) === selDay ? c : new Date(`${selDay}T00:00:00`))
  }, [selDay]) // eslint-disable-line react-hooks/exhaustive-deps

  const [sheet, setSheet] = useState<'none' | 'backlog' | 'filter'>('none')
  // «Назад» на телефоне закрывает шторки «Не запланировано» и «Фильтр»
  // (08.11.2026), а не уводит из календаря.
  useHistoryOverlay('smm-sheet', sheet === 'none' ? null : sheet, v => setSheet(v === 'backlog' || v === 'filter' ? v : 'none'))
  const [backlogProj, setBacklogProj] = useState<string | null>(null)
  // Режим переноса: выбранная карточка ждёт, на какой день её поставить.
  const [moving, setMoving] = useState<Ev | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const range = moving ? cycleOf(moving) : null
  const allowed = (d: string | null) => !!d && (!range || (d >= range.start && d <= range.end))

  // Смахивание по сетке — соседний месяц.
  const swipeRef = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (ev: RTouchEvent) => {
    const t = ev.touches[0]
    swipeRef.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (ev: RTouchEvent) => {
    const s = swipeRef.current
    swipeRef.current = null
    if (!s) return
    const t = ev.changedTouches[0]
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) setCursor(c => addMonths(c, dx < 0 ? 1 : -1))
  }

  // Долгое нажатие на карточке = перенести. Обычный тап открывает карточку,
  // поэтому после срабатывания долгого нажатия гасим следующий клик.
  const pressRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const firedRef = useRef(false)
  const canEditEv = (e: Ev) => (canEdit ? canEdit(e) : !readOnly)
  const pressStart = (e: Ev) => {
    if (!canEditEv(e)) return
    firedRef.current = false
    pressRef.current = setTimeout(() => {
      firedRef.current = true
      setMoving(e); setPending(null); setSheet('none')
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(12)
    }, 500)
  }
  const pressEnd = () => { if (pressRef.current) clearTimeout(pressRef.current); pressRef.current = null }
  useEffect(() => () => { if (pressRef.current) clearTimeout(pressRef.current) }, [])

  const dayEvents = byDate.get(selDay) ?? []
  const backlogAll = backlogGroups.flatMap(g => g.items)
  const backlogList = backlogProj ? (backlogGroups.find(g => g.id === backlogProj)?.items ?? []) : backlogAll

  const titleOf = (e: Ev) => e.kind === 'shoot'
    ? `${prepMeta(e).label} «${e.title || e.topic || 'без названия'}»`
    : (e.topic || TYPE_LABEL[e.contentType || 'other'] || 'Публикация')
  const IconOf = (e: Ev) => e.kind === 'shoot' ? prepMeta(e).Icon : (TYPE_ICON[e.contentType || 'other'] || AlignLeft)

  /** Карточка дела: иконка типа, подпись, проект, отметка «сделано». */
  const EventRow = ({ e }: { e: Ev }) => {
    const Icon = IconOf(e)
    const done = isDone(e)
    const color = projColor(e.projectId)
    return (
      <div
        onTouchStart={() => pressStart(e)}
        onTouchEnd={pressEnd}
        onTouchMove={pressEnd}
        onClick={() => { if (firedRef.current) { firedRef.current = false; return } onOpen(e) }}
        className="flex items-center gap-3 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2.5 min-h-[62px] select-none"
        style={{ borderLeft: `3px solid ${done ? '#9aa1ad' : color}` }}
      >
        <span className="w-8 h-8 shrink-0 rounded-xl flex items-center justify-center"
          style={{ background: `color-mix(in srgb, ${color} 16%, transparent)` }}>
          <Icon size={16} style={{ color }} />
        </span>
        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
          <span className={`text-sm font-semibold truncate ${done ? 'line-through text-gray-400 dark:text-gray-500' : 'text-gray-900 dark:text-gray-100'}`}>
            {titleOf(e)}
          </span>
          <span className="text-xs text-gray-500 dark:text-gray-400 truncate">
            {e.time ? `${e.time.slice(0, 5)} · ` : ''}{e.projectName}
            {e.kind === 'shoot' && e.reelDate ? ` · выход ${e.reelDate.slice(8, 10)}.${e.reelDate.slice(5, 7)}` : ''}
          </span>
        </span>
        {e.itemId && canEditEv(e) && (
          <button
            onClick={ev => { ev.stopPropagation(); onMark(e, !done) }}
            aria-label={done ? 'Снять отметку' : 'Отметить выполненной'}
            className={`w-8 h-8 shrink-0 rounded-full border flex items-center justify-center ${done
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
              : 'border-gray-300 dark:border-gray-600 text-transparent'}`}>
            <Check size={16} />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 h-[calc(100dvh-7rem)] min-h-0 select-none">

      {/* Перенос: пока он идёт, шапка говорит, что мы двигаем и куда можно */}
      {moving ? (
        <div className="shrink-0 rounded-2xl border border-primary-500/40 bg-primary-500/10 px-3 py-2.5 flex items-center gap-3">
          <span className="flex-1 min-w-0">
            <span className="block text-[11px] text-gray-500 dark:text-gray-400">Переносим</span>
            <span className="block text-sm font-semibold truncate text-gray-900 dark:text-gray-100">{titleOf(moving)}</span>
          </span>
          <button onClick={() => { setMoving(null); setPending(null) }}
            className="h-9 px-3 rounded-xl border border-gray-300 dark:border-gray-600 text-sm text-gray-600 dark:text-gray-300">
            Отмена
          </button>
        </div>
      ) : (
        <div className="shrink-0 flex items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight flex-1 min-w-0 truncate">{monthTitle(monthStr)}</h1>
          {loading && <Loader2 size={16} className="animate-spin text-gray-400 shrink-0" />}
          <button onClick={() => setSheet('filter')} aria-label="Фильтр по типам"
            className={`w-11 h-11 shrink-0 rounded-xl border flex items-center justify-center ${selTypes.size
              ? 'border-primary-500 text-primary-600 dark:text-primary-400'
              : 'border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400'}`}>
            <CalendarRange size={18} />
          </button>
          <button onClick={() => { setCursor(() => new Date()); setSelDay(today) }}
            className="h-11 px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200">
            Сегодня
          </button>
        </div>
      )}

      {/* Месяц: клетки 50px, события — цветные полоски. Смахивание меняет месяц */}
      <div className="shrink-0" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="grid grid-cols-7 mb-1">
          {['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(d => (
            <span key={d} className="text-center text-[11px] text-gray-400 dark:text-gray-500">{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-[2px]">
          {cells.map((c, i) => {
            const evs = c.iso ? (byDate.get(c.iso) ?? []) : []
            const isToday = c.iso === today
            const isSel = c.iso === selDay
            const isPending = c.iso === pending
            const blocked = !!moving && !allowed(c.iso)
            return (
              <button key={i} disabled={!c.iso || blocked}
                onClick={() => { if (!c.iso) return; if (moving) setPending(c.iso); else setSelDay(c.iso) }}
                className={`h-[50px] rounded-xl flex flex-col items-center pt-1.5 gap-1 transition-colors
                  ${isPending ? 'ring-2 ring-primary-500 bg-primary-500/10' : isSel && !moving ? 'ring-2 ring-primary-500/70' : ''}
                  ${moving && allowed(c.iso) && !isPending ? 'bg-emerald-500/10 ring-1 ring-emerald-500/30' : ''}
                  ${blocked ? 'opacity-25' : ''}`}>
                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[13px] font-semibold
                  ${isToday ? 'bg-[#eb5757] text-white' : c.inMonth ? 'text-gray-700 dark:text-gray-200' : 'text-gray-300 dark:text-gray-600'}`}>
                  {c.label}
                </span>
                <span className="flex gap-[2px] h-[3px]">
                  {evs.slice(0, 3).map(e => (
                    <span key={e.id} className="w-3 h-[3px] rounded-sm"
                      style={{ background: isDone(e) ? '#9aa1ad' : projColor(e.projectId) }} />
                  ))}
                </span>
              </button>
            )
          })}
        </div>
        {!moving && <p className="text-center text-[11px] text-gray-400 dark:text-gray-500 mt-1.5">Смахните влево-вправо, чтобы листать месяцы</p>}
        {moving && <p className="text-center text-[11px] text-gray-400 dark:text-gray-500 mt-1.5">Зелёные дни — окно цикла проекта. Нажмите день.</p>}
      </div>

      {/* Дела выбранного дня */}
      <div className="flex-1 min-h-0 overflow-y-auto border-t border-gray-100 dark:border-gray-800 pt-2.5">
        <div className="flex items-baseline gap-2 mb-2">
          <span className="text-[15px] font-bold first-letter:uppercase">
            {new Date(`${selDay}T00:00:00`).toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric' })}
          </span>
          <span className="text-xs text-gray-400 dark:text-gray-500">
            {dayEvents.length ? `${dayEvents.length} ${dayEvents.length === 1 ? 'дело' : dayEvents.length < 5 ? 'дела' : 'дел'}` : 'пусто'}
          </span>
        </div>
        {dayEvents.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 py-6 text-center">На этот день ничего не запланировано</p>
        ) : (
          <div className="flex flex-col gap-2 pb-2">
            {dayEvents.map(e => <EventRow key={e.id} e={e} />)}
          </div>
        )}
      </div>

      {/* Подтверждение переноса либо вход в «Не запланировано» */}
      {moving ? (
        <div className="shrink-0 flex flex-col gap-2">
          <button disabled={!pending} onClick={() => { if (!pending) return; onMove(moving, pending); setSelDay(pending); setMoving(null); setPending(null) }}
            className={`w-full min-h-[52px] rounded-2xl text-[15px] font-bold ${pending
              ? 'bg-primary-600 text-white'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500'}`}>
            {pending
              ? `Поставить на ${new Date(`${pending}T00:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`
              : 'Выберите день в календаре'}
          </button>
          {moving.date && (
            <button onClick={() => { onMove(moving, null); setMoving(null); setPending(null) }}
              className="w-full h-11 rounded-2xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-600 dark:text-gray-300">
              Убрать из календаря
            </button>
          )}
        </div>
      ) : (
        <button onClick={() => setSheet('backlog')}
          className="shrink-0 w-full min-h-[52px] rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3.5 flex items-center gap-2.5">
          <ChevronUp size={16} className="text-gray-400" />
          <span className="flex-1 text-left text-sm font-semibold">Не запланировано</span>
          <span className="min-w-[26px] h-6 px-2 rounded-full bg-[#eb5757] text-white text-xs font-bold flex items-center justify-center">
            {backlogAll.length}
          </span>
        </button>
      )}

      {/* Нижний лист: «Не запланировано» или фильтр по типам */}
      {sheet !== 'none' && createPortal(
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/45" onClick={() => setSheet('none')}>
          <div onClick={ev => ev.stopPropagation()}
            className="rounded-t-3xl border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 max-h-[78dvh] flex flex-col">
            <div className="py-2 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-600" />
            </div>

            {sheet === 'backlog' ? (
              <>
                <div className="px-4 pb-2 flex items-center gap-2 shrink-0">
                  <span className="text-[17px] font-bold flex-1">Не запланировано</span>
                  {showScope
                    ? <ScopeSwitch big scope={scope} setScope={setScope} />
                    : <span className="text-xs text-gray-400">{backlogList.length}</span>}
                </div>
                <div className="px-4 pb-3 flex gap-2 overflow-x-auto shrink-0">
                  <button onClick={() => setBacklogProj(null)}
                    className={`h-9 px-3 rounded-full text-[13px] font-semibold whitespace-nowrap ${!backlogProj
                      ? 'bg-primary-500/15 text-primary-600 dark:text-primary-400'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
                    Все {backlogAll.length}
                  </button>
                  {backlogGroups.map(g => (
                    <button key={g.id} onClick={() => setBacklogProj(g.id === backlogProj ? null : g.id)}
                      className={`h-9 px-3 rounded-full text-[13px] flex items-center gap-2 whitespace-nowrap ${g.id === backlogProj
                        ? 'bg-primary-500/15 text-primary-600 dark:text-primary-400'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
                      <span className="w-2 h-2 rounded-full" style={{ background: projColor(g.id) }} />
                      {g.name} {g.items.length}
                    </button>
                  ))}
                </div>
                <div className="px-4 pb-4 overflow-y-auto flex flex-col gap-2">
                  {/* Авторасстановка: выбран проект — его публикации ставятся разом по правилам. */}
                  {backlogProj && (autoNeed.get(backlogProj) ?? 0) > 0 && (
                    <button type="button" onClick={() => { setSheet('none'); onAuto(backlogProj) }}
                      className="w-full min-h-[52px] rounded-2xl bg-primary-600 text-white text-[15px] font-bold inline-flex items-center justify-center gap-2">
                      <Sparkles size={16} className="shrink-0" />
                      Расставить {autoNeed.get(backlogProj)} по правилам
                    </button>
                  )}
                  {!backlogProj && [...autoNeed.values()].some(n => n > 0) && (
                    <p className="text-[12px] text-gray-400 dark:text-gray-500">
                      Выберите проект сверху — его публикации можно расставить разом по правилам.
                    </p>
                  )}
                  {backlogList.length === 0 ? (
                    <p className="text-sm text-gray-400 py-8 text-center">Здесь пусто — всё разложено по дням</p>
                  ) : backlogList.map(b => {
                    const Icon = IconOf(b)
                    const color = projColor(b.projectId)
                    return (
                      <button key={b.id} onClick={() => { if (!canEditEv(b)) return; setMoving(b); setPending(null); setSheet('none') }}
                        className="flex items-center gap-3 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2.5 min-h-[60px] text-left">
                        <span className="w-8 h-8 shrink-0 rounded-xl flex items-center justify-center"
                          style={{ background: `color-mix(in srgb, ${color} 16%, transparent)` }}>
                          <Icon size={16} style={{ color }} />
                        </span>
                        <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                          <span className="text-sm font-semibold truncate">{titleOf(b)}</span>
                          <span className="text-xs text-gray-500 dark:text-gray-400 truncate">{b.projectName}</span>
                        </span>
                        <CalendarRange size={17} className="text-gray-400 shrink-0" />
                      </button>
                    )
                  })}
                  {!readOnly && (
                    <p className="text-[11px] text-gray-400 dark:text-gray-500 pt-1">
                      Нажмите карточку — дальше выберите день в календаре.
                    </p>
                  )}
                  {backlogGroups.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
                      {backlogGroups.map(g => (
                        <button key={g.id} onClick={() => { setSheet('none'); onSettings(g.id) }}
                          className="h-9 px-3 rounded-xl border border-gray-200 dark:border-gray-700 text-[12px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                          <Settings size={13} /> {g.name} {g.items.length}/{g.norm}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="px-4 pb-3 flex items-center gap-2 shrink-0">
                  <span className="text-[17px] font-bold flex-1">Показывать</span>
                  {selTypes.size > 0 && (
                    <button onClick={clearTypes} className="text-[13px] text-primary-600 dark:text-primary-400 font-semibold">Все типы</button>
                  )}
                </div>
                <div className="px-4 pb-6 overflow-y-auto flex flex-col gap-1.5">
                  {FKINDS.map(k => {
                    const Icon = FKIND_ICON[k]
                    const on = selTypes.size === 0 || selTypes.has(k)
                    return (
                      <button key={k} onClick={() => toggleType(k)}
                        className="flex items-center gap-3 min-h-[52px] px-3 rounded-2xl border border-gray-200 dark:border-gray-700">
                        <Icon size={17} className="text-gray-500 dark:text-gray-400 shrink-0" />
                        <span className="flex-1 text-left text-sm font-medium">{FKIND_LABEL[k]}</span>
                        {on && <Check size={17} className="text-primary-600 dark:text-primary-400 shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>, document.body)}
    </div>
  )
}
