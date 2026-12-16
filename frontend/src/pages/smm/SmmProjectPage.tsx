import { useMemo, useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, ChevronLeft, ChevronRight, Calendar, Film, Image as ImageIcon, Camera, Users, Eye, Heart, Target, Pencil, Check, Plus, Minus, TrendingUp, TrendingDown, Gift, FileText, X, Printer, MoreVertical, Archive, MapPin, Music2, Instagram, Pause, Play, Send } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { contentPlanApi, projectsApi, usersApi } from '@/services/api.service'
import { useAuthStore } from '@/store/auth.store'
import { Avatar, Modal } from '@/components/ui'
import { DatePicker } from '@/components/ui/DatePicker'
import { assignProjectColors, projColor, cycleBoundsFor, fmtCycleRange, countPlaced, type SmmProj } from './smmShared'
import SmmPage from './SmmPage'
import ClientPaymentRow from './ClientPaymentRow'
import ClientAccountCard from './ClientAccountCard'
import { BackLink } from '@/lib/navMemory'
import { useUrlState } from '@/lib/urlState'
import { isProductionOnly } from '@/lib/permissions'
import { pubDone, tiktokCaption, tiktokHistoryLine, tiktokPendingText, type TiktokChange } from './tiktok'
import QuickTaskSheet from '@/components/tasks/QuickTaskSheet'
import { serverMessage } from '@/lib/taskCabinet'
import { dayMonth, dushanbeToday } from '@/lib/taskDue'
import { PAUSED_COLOR } from './SmmProjectCard'

type Ev = { projectId: string; kind?: string; contentType?: string; status?: string; count?: number; date?: string }
// mine — «мой проект» для смотрящего (менеджер, участник, назначенный специалист).
type CalData = { projects: (SmmProj & { mine?: boolean })[]; backlog: Ev[]; events: Ev[] }
type MKey = 'subs' | 'reach' | 'eng' | 'leads'
type MPoint = { ym: string; subs: number | null; reach: number | null; eng: number | null; leads: number | null }
type SmmSpec = { id: string; name: string; avatar: string | null; role: string }
type CrewField = 'videographerIds' | 'videoEditorIds'
type CrewOut = 'videographers' | 'videoEditors'
/** Строки «команда производства» в карточке проекта. Порядок = порядок
 *  работы над рилсом: сняли → смонтировали (и макеты постов).
 *  «Монтажёр-дизайнер» (18.11.2026) — одна строка на монтаж и дизайн: сервер
 *  отдаёт объединение videoEditorIds ∪ designerIds и пишет список в оба ключа. */
const CREW_ROWS: { field: CrewField; out: CrewOut; label: string; roles?: string[] }[] = [
  // Видеографа за проектом закрепляет только руководитель видеографии: съёмки
  // по умолчанию его, и раздавать их — его работа (решение владельца, 18.09).
  { field: 'videographerIds', out: 'videographers', label: 'Видеограф', roles: ['admin', 'founder'] },
  { field: 'videoEditorIds',  out: 'videoEditors',  label: 'Монтажёр-дизайнер' },
]

type SmmProfile = { ownerName: string | null; keyDate: string | null; keyDateNote: string | null; collabSince: string | null; preferences: string | null; shootAddress?: string | null; shootMapUrl?: string | null; shootContact?: string | null; metrics: MPoint[]; smmSpecialistIds?: string[]; smmSpecialists?: SmmSpec[]; tiktok?: boolean; telegram?: boolean }
  // TikTok с дня изменения (17.11.2026): история переключений (новые сверху) и
  // сколько прошлых публикаций ещё ждут отметки TikTok.
  & { tiktokHistory?: TiktokChange[]; tiktokPending?: number }
  & Partial<Record<CrewField, string[]>> & Partial<Record<CrewOut, SmmSpec[]>>
  & { crewCandidates?: Partial<Record<CrewOut, SmmSpec[]>> }
  // Кто закроет этап, если на проекте никого не назначали — подстановка с сервера.
  & { crewDefaults?: Partial<Record<CrewOut, SmmSpec>> }
  // Ответственный менеджер по продажам (назначает владелец).
  & { salesManager?: SmmSpec | null }
  // Ссылка на страницу клиента (видна всем) и можно ли смотреть логин/пароль.
  & { pageUrl?: string | null; canSeeAccess?: boolean }

/** Руководство СММ — правит любой проект (основной или второй ролью). */
const MGMT_ROLES = ['founder', 'admin', 'smm_director']
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const MON_SHORT = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек']
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const METRICS: { key: MKey; label: string; color: string; Icon: any }[] = [
  { key: 'subs', label: 'Подписчики', color: '#10b981', Icon: Users },
  { key: 'reach', label: 'Охват', color: '#3b82f6', Icon: Eye },
  { key: 'eng', label: 'Вовлечённость', color: '#8b5cf6', Icon: Heart },
  { key: 'leads', label: 'Заявки', color: '#e0a63a', Icon: Target },
]
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fmtNum = (n: number) => n.toLocaleString('ru-RU')
const specWord = (n: number) => { const a = n % 10, b = n % 100; if (a === 1 && b !== 11) return 'специалист'; if (a >= 2 && a <= 4 && (b < 10 || b >= 20)) return 'специалиста'; return 'специалистов' }
const mLabel = (ym: string) => { const [y, m] = ym.split('-'); return `${MONTHS[+m - 1] ?? ''} ${y}` }
const mShort = (ym: string) => (MONTHS[+ym.split('-')[1] - 1] ?? '').slice(0, 3)
const fmtDate = (v?: string | null) => v ? new Date(v + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'
const inp = 'bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg px-3 py-2 text-sm outline-none focus:border-gray-400 dark:focus:border-gray-500'
const card = 'rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5'
const secLabel = 'text-[11px] font-bold uppercase tracking-wider text-gray-400'
const fRow = 'flex items-center justify-between gap-3 h-[46px] border-b border-gray-100 dark:border-gray-800 last:border-0'
const editIn = 'bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg h-8 px-2.5 text-sm outline-none focus:border-gray-400 dark:focus:border-gray-500'

// Универсальный график метрики: сетка + оси + подписи месяцев + точки + тултип (в интерактиве).
// labeled — для отчёта: подписи значений и месяцев на первой и последней точке («было → стало»).
function MetricChart({ data, color, w = 480, h = 190, axes = true, interactive = true, labeled = false }: {
  data: { ym: string; value: number }[]; color: string; w?: number; h?: number; axes?: boolean; interactive?: boolean; labeled?: boolean
}) {
  const [hi, setHi] = useState<number | null>(null)
  const ref = useRef<SVGSVGElement>(null)
  if (data.length < 2) return <div style={{ height: h }} className="flex items-center justify-center text-sm text-gray-400">Мало данных — добавь ещё месяц</div>
  const pl = labeled ? 12 : axes ? 46 : 8, pr = labeled ? 12 : axes ? 14 : 8, pt = labeled ? 26 : axes ? 16 : 8, pb = labeled ? 22 : axes ? 28 : 8
  const iw = w - pl - pr, ih = h - pt - pb
  const vals = data.map(d => d.value)
  let mn = Math.min(...vals), mx = Math.max(...vals)
  if (mn === mx) { mn -= 1; mx += 1 }
  const rp = (mx - mn) * 0.14; mn = Math.floor(mn - rp); mx = Math.ceil(mx + rp)
  const X = (i: number) => pl + i * iw / (data.length - 1)
  const Y = (v: number) => pt + ih - (v - mn) / (mx - mn) * ih
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(d.value).toFixed(1)}`).join(' ')
  const area = `${line} L ${X(data.length - 1).toFixed(1)} ${(pt + ih).toFixed(1)} L ${X(0).toFixed(1)} ${(pt + ih).toFixed(1)} Z`
  const gv = [0, 0.5, 1].map(t => Math.round(mn + (mx - mn) * t))
  const step = Math.max(1, Math.ceil(data.length / 7))
  const cur = interactive ? (hi ?? data.length - 1) : data.length - 1
  const onMove = interactive ? (e: { clientX: number }) => { const r = ref.current!.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width * w; setHi(Math.max(0, Math.min(data.length - 1, Math.round((px - pl) / (iw / (data.length - 1)))))) } : undefined
  return (
    <svg ref={ref} viewBox={`0 0 ${w} ${h}`} className="w-full text-gray-400 dark:text-gray-500 select-none touch-none" onMouseMove={onMove} onMouseLeave={interactive ? () => setHi(null) : undefined}>
      {axes && gv.map((tv, i) => { const yy = Y(tv); return (
        <g key={i}>
          <line x1={pl} y1={yy} x2={w - pr} y2={yy} stroke="currentColor" strokeOpacity="0.14" />
          <text x={pl - 8} y={yy + 3} textAnchor="end" fontSize="10" fill="currentColor">{fmtNum(tv)}</text>
        </g>
      ) })}
      <path d={area} fill={color + '22'} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      {axes && data.map((d, i) => (i % step === 0 || i === data.length - 1)
        ? <text key={i} x={X(i)} y={h - 9} textAnchor="middle" fontSize="10" fill="currentColor">{mShort(d.ym)}</text> : null)}
      {data.map((d, i) => <circle key={i} cx={X(i)} cy={Y(d.value)} r={(labeled && (i === 0 || i === data.length - 1)) ? 3.6 : (i === cur ? 4 : 2.4)} fill={color} />)}
      {labeled && (() => {
        const f = data[0], l = data[data.length - 1], yr = (ym: string) => ym.slice(0, 4)
        return (
          <g>
            <text x={X(0)} y={Y(f.value) - 9} fontSize="12" fontWeight="700" fill="#111827" textAnchor="start">{fmtNum(f.value)}</text>
            <text x={X(0)} y={h - 6} fontSize="9.5" fill="#9ca3af" textAnchor="start">{mShort(f.ym)} {yr(f.ym)}</text>
            <text x={X(data.length - 1)} y={Y(l.value) - 9} fontSize="12" fontWeight="700" fill="#111827" textAnchor="end">{fmtNum(l.value)}</text>
            <text x={X(data.length - 1)} y={h - 6} fontSize="9.5" fill="#9ca3af" textAnchor="end">{mShort(l.ym)} {yr(l.ym)}</text>
          </g>
        )
      })()}
      {interactive && hi != null && (() => {
        const d = data[hi], hx = X(hi), hy = Y(d.value), tw = 104, tx = Math.max(2, Math.min(w - tw - 2, hx - tw / 2)), ty = Math.max(2, hy - 46)
        return (
          <g>
            <line x1={hx} y1={pt} x2={hx} y2={pt + ih} stroke="currentColor" strokeOpacity="0.28" strokeDasharray="3 3" />
            <rect x={tx} y={ty} width={tw} height={36} rx="7" fill="#111827" stroke="#374151" />
            <text x={tx + tw / 2} y={ty + 14} textAnchor="middle" fontSize="10.5" fill="#9ca3af">{mShort(d.ym)} {d.ym.split('-')[0]}</text>
            <text x={tx + tw / 2} y={ty + 28} textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">{fmtNum(d.value)}</text>
          </g>
        )
      })()}
    </svg>
  )
}

// Кастомный месяц-пикер (Вариant A): стрелки года + сетка 12 месяцев. Тёмный, popover в body.
function MonthPicker({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const anchorRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const valid = /^\d{4}-\d{2}$/.test(value)
  const selY = valid ? +value.slice(0, 4) : null
  const selM = valid ? +value.slice(5, 7) - 1 : null
  const [viewY, setViewY] = useState(selY ?? new Date().getFullYear())
  useEffect(() => { if (open) setViewY(selY ?? new Date().getFullYear()) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return
    const r = anchorRef.current.getBoundingClientRect(), W = 264, H = popRef.current?.offsetHeight || 236
    let left = r.left; if (left + W + 8 > window.innerWidth) left = Math.max(8, r.right - W)
    let top = r.bottom + 4; if (top + H + 8 > window.innerHeight) top = Math.max(8, r.top - H - 4)
    setPos({ top, left })
  }, [open])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (popRef.current?.contains(t) || anchorRef.current?.contains(t)) return; setOpen(false) }
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onScroll = () => setOpen(false)
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onEsc); window.addEventListener('scroll', onScroll, true)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onEsc); window.removeEventListener('scroll', onScroll, true) }
  }, [open])
  const nowY = new Date().getFullYear(), nowM = new Date().getMonth()
  return (
    <div ref={anchorRef} className={'relative ' + (className ?? '')}>
      <button type="button" onClick={() => setOpen(o => !o)} className={inp + ' w-full flex items-center gap-2 text-left'}>
        <Calendar size={14} className="text-gray-400 shrink-0" />
        <span className={'flex-1 truncate ' + (valid ? '' : 'text-gray-400')}>{valid ? `${MONTHS[selM!]} ${selY}` : 'Выберите месяц'}</span>
      </button>
      {open && createPortal(
        <div ref={popRef} className="fixed z-[200] bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 rounded-xl shadow-xl p-3" style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: 264 }}>
          <div className="flex items-center justify-between mb-2.5 px-1">
            <button type="button" onClick={() => setViewY(y => y - 1)} className="w-8 h-8 grid place-items-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"><ChevronLeft size={17} /></button>
            <span className="text-sm font-bold text-surface-900 dark:text-surface-100">{viewY}</span>
            <button type="button" onClick={() => setViewY(y => y + 1)} className="w-8 h-8 grid place-items-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"><ChevronRight size={17} /></button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MON_SHORT.map((mo, i) => {
              const sel = selY === viewY && selM === i, isNow = viewY === nowY && i === nowM
              return (
                <button key={i} type="button" onClick={() => { onChange(`${viewY}-${String(i + 1).padStart(2, '0')}`); setOpen(false) }}
                  className={'py-2.5 rounded-lg text-[13px] font-medium transition ' + (sel ? 'bg-primary-600 text-white font-bold' : 'bg-surface-100 dark:bg-surface-700/60 text-surface-700 dark:text-surface-200 hover:bg-surface-200 dark:hover:bg-surface-700') + (isNow && !sel ? ' ring-1 ring-inset ring-primary-500' : '')}>
                  {mo}
                </button>
              )
            })}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

// Логотип WeBrand (инлайн SVG) — для печатного отчёта клиенту.
function WeBrandLogo({ height = 30 }: { height?: number }) {
  return (
    <svg viewBox="0 0 436 91" style={{ height, width: 'auto', display: 'block' }} fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="WeBrand">
      <path d="M85.0763 88.0513C84.5342 89.1439 83.4189 89.8351 82.198 89.8351H59.4197C57.6552 89.8351 56.221 88.4137 56.2073 86.6516L55.9534 53.9781C55.9265 50.516 51.1865 49.5454 49.7977 52.7177L34.3901 87.912C33.8787 89.0802 32.7233 89.8351 31.4468 89.8351H8.60091C6.90704 89.8351 5.50421 88.5215 5.39516 86.8332L0.00680036 3.41496C-0.112659 1.56558 1.35701 0 3.21255 0H25.689C27.4752 0 28.9184 1.45526 28.9012 3.23916L28.5494 39.8903C28.5161 43.3528 33.2393 44.405 34.6825 41.2567L52.7359 1.87283C53.259 0.731737 54.4002 0 55.6568 0H70.5118C72.253 0 73.6772 1.38542 73.7231 3.12383L74.6975 40.0335C74.7887 43.4882 79.5327 44.3769 80.8711 41.19L97.3446 1.96733C97.8451 0.775492 99.0128 0 100.307 0H123.59C125.973 0 127.527 2.50048 126.469 4.63306L85.0763 88.0513Z" fill="url(#wb0)" />
      <path fillRule="evenodd" clipRule="evenodd" d="M142.514 89.8349C124.864 89.8349 112.645 80.9501 112.645 64.7753C112.645 47.2335 125.996 32.0838 145.117 32.0838C158.694 32.0838 170.687 40.399 170.687 57.1434C170.687 59.7735 170.354 62.6824 169.961 64.8947C169.708 66.3162 168.441 67.2812 166.995 67.2812H132.898C132.835 67.2812 132.784 67.3322 132.784 67.3951C132.784 68.1925 136.065 74.2296 143.985 74.2296C146.769 74.2296 149.886 73.7997 152.412 73.0326C154.312 72.4558 156.629 73.1329 157.469 74.9305L160.898 82.2741C161.579 83.7328 161.079 85.4868 159.633 86.1974C154.454 88.7427 148.15 89.8349 142.514 89.8349ZM134.708 54.2958H152.697V53.954C152.697 52.3593 150.774 47.6891 144.325 47.6891C138.894 47.6891 135.386 51.9037 134.708 54.2958Z" fill="url(#wb1)" />
      <path d="M157.788 25.6672C164.912 25.6672 170.687 19.9214 170.687 12.8336C170.687 5.74579 164.912 0 157.788 0C150.665 0 144.89 5.74579 144.89 12.8336C144.89 19.9214 150.665 25.6672 157.788 25.6672Z" fill="url(#wb2)" />
      <path d="M204.824 73.1159C206.351 75.0025 209.406 75.9907 211.562 75.9907C215.963 75.9907 219.647 72.9363 219.647 67.4563C219.647 62.0662 215.963 59.0118 211.562 59.0118C209.406 59.0118 206.351 60.0899 204.824 61.9764V73.1159ZM204.824 89.1964H188.654V29.2764H204.824V50.3877C208.238 46.2553 212.64 44.7281 217.041 44.7281C227.732 44.7281 236.176 53.0827 236.176 67.4563C236.176 82.3689 227.552 90.2744 217.041 90.2744C212.64 90.2744 208.507 88.7472 204.824 84.6148V89.1964ZM259.237 89.1964H243.067V45.8061H259.237V50.5673C261.932 47.4231 267.592 44.5484 272.533 44.5484V60C271.724 59.7305 270.377 59.5508 268.85 59.5508C265.436 59.5508 261.034 60.4492 259.237 62.6052V89.1964ZM320.204 89.1964H304.033V85.064C301.608 88.1184 296.308 90.2744 290.917 90.2744C284.449 90.2744 276.005 85.8725 276.005 75.9907C276.005 65.2105 284.449 62.1561 290.917 62.1561C296.577 62.1561 301.698 63.9528 304.033 66.9173V62.4256C304.033 59.3712 301.249 57.0355 295.948 57.0355C291.906 57.0355 287.324 58.6525 283.91 61.2577L278.43 51.286C284.27 46.6146 292.355 44.7281 298.913 44.7281C309.693 44.7281 320.204 48.5011 320.204 62.9646V89.1964ZM297.655 79.7637C300.171 79.7637 302.955 78.9552 304.033 77.428V75.0025C302.955 73.4753 300.171 72.6668 297.655 72.6668C294.96 72.6668 291.996 73.5651 291.996 76.2602C291.996 78.9552 294.96 79.7637 297.655 79.7637ZM375.595 89.1964H359.425V65.2105C359.425 60.7187 357 59.0118 353.137 59.0118C349.453 59.0118 347.567 60.8984 346.219 62.4256V89.1964H330.049V45.8061H346.219V50.747C348.735 47.8723 353.496 44.7281 361.132 44.7281C371.194 44.7281 375.595 50.8368 375.595 58.383V89.1964ZM430.073 89.1964H413.903V84.6148C410.22 88.7472 406.087 90.2744 401.686 90.2744C391.175 90.2744 382.551 82.3689 382.551 67.4563C382.551 53.0827 390.995 44.7281 401.686 44.7281C406.087 44.7281 410.489 46.2553 413.903 50.3877V29.2764H430.073V89.1964ZM407.165 75.9907C409.321 75.9907 412.376 74.9126 413.903 73.0261V61.8866C412.376 60 409.321 59.0118 407.165 59.0118C402.764 59.0118 399.08 62.0662 399.08 67.4563C399.08 72.8464 402.764 75.9907 407.165 75.9907Z" fill="#0D131F" />
      <defs>
        <linearGradient id="wb0" x1="87.592" y1="0" x2="85.3489" y2="89.8352" gradientUnits="userSpaceOnUse"><stop stopColor="#3068D8" /><stop offset="1" stopColor="#275ACF" /></linearGradient>
        <linearGradient id="wb1" x1="87.592" y1="0" x2="85.3489" y2="89.8352" gradientUnits="userSpaceOnUse"><stop stopColor="#3068D8" /><stop offset="1" stopColor="#275ACF" /></linearGradient>
        <linearGradient id="wb2" x1="87.592" y1="0" x2="85.3489" y2="89.8352" gradientUnits="userSpaceOnUse"><stop stopColor="#3068D8" /><stop offset="1" stopColor="#275ACF" /></linearGradient>
      </defs>
    </svg>
  )
}

export default function SmmProjectPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const user = useAuthStore(s => s.user)
  // Роли — основная и вторая (15.11.2026), как проверяет сервер.
  const myRoles = [(user as any)?.role, (user as any)?.secondaryRole].filter(Boolean) as string[]
  const isMgmt = myRoles.some(r => MGMT_ROLES.includes(r))
  // Переименование проекта идёт через общий PATCH /projects/:id (право projects.edit),
  // где smm_specialist не проходит — поэтому у имени более узкий набор ролей.
  const canRename = isMgmt

  const now = new Date()
  // С прошлого месяца по следующий (16.12.2026): цикл с 15-го, 20-го и т. п.
  // захватывает два месяца, а «Запланировано в календаре» считается по циклу.
  // «Выполнение плана» по-прежнему за этот месяц (фильтр по monthPref ниже).
  const from = iso(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const to = iso(new Date(now.getFullYear(), now.getMonth() + 2, 0))
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const monthPref = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const monthTitle = `${MONTHS[now.getMonth()]} ${now.getFullYear()}`
  // Только этот проект (19.10.2026): раньше страница грузила календарь всех
  // SMM-проектов за месяц, чтобы показать цифры одного.
  const { data, isLoading } = useQuery<CalData & { colorIds?: string[] }>({
    queryKey: ['smm-calendar', 'project', id, from, to],
    queryFn: () => contentPlanApi.smmCalendar({ from, to, projectId: id }),
    enabled: !!id,
  })
  const { data: profile } = useQuery<SmmProfile>({ queryKey: ['smm-profile', id], queryFn: () => projectsApi.getSmmProfile(id!), enabled: !!id })
  // Править может руководство СММ — любой проект, СММ-специалист — только
  // свой (projects[].mine из smm-calendar), 15.11.2026: раньше кнопки правки
  // видел специалист любого проекта, а сервер теперь такие правки отклоняет.
  const isMine = !!data?.projects?.find(p => p.id === id)?.mine
  const canEdit = isMgmt || (myRoles.includes('smm_specialist') && isMine)
  // Продюсер (09.11.2026) правит в карточке «О клиенте» только то, что для
  // съёмок: адрес, карту и контакт на месте. Остальное — СММ-специалиста.
  const canEditShootInfo = canEdit || isProductionOnly((user as any)?.role, (user as any)?.secondaryRole)

  const saveMut = useMutation({
    mutationFn: (patch: Partial<SmmProfile>) => projectsApi.setSmmProfile(id!, patch as any),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['smm-profile', id] }); toast.success('Сохранено') },
    // Причину отказа сервера показываем как есть (27.11.2026): «не ваш
    // проект», «ссылка должна начинаться с https://» — иначе непонятно, что поправить.
    onError: (e) => toast.error(serverMessage(e, 'Не удалось сохранить')),
  })
  // TikTok у проекта: по умолчанию дублируем (14.11.2026). Включает и
  // выключает SMM-специалист своего проекта и руководство SMM (17.11.2026) —
  // те же, кто правит профиль; продюсер — нет. Действует с дня изменения.
  const canTiktok = canEdit
  const [tiktokHistOpen, setTiktokHistOpen] = useState(false)
  // «+ Задача команде» — SMM-специалисту своего проекта (17.11.2026).
  const canDelegate = myRoles.includes('smm_specialist') && isMine
  const [taskSheetOpen, setTaskSheetOpen] = useState(false)
  const tiktokMut = useMutation({
    mutationFn: (on: boolean) => projectsApi.setSmmProfile(id!, { tiktok: on } as any),
    onMutate: async (on) => {
      await qc.cancelQueries({ queryKey: ['smm-profile', id] })
      const prev = qc.getQueryData<SmmProfile>(['smm-profile', id])
      qc.setQueryData(['smm-profile', id], (old: any) => ({ ...(old || {}), tiktok: on }))
      return { prev }
    },
    // Сервер решает, кому можно (403 — его текст покажем как есть).
    onError: (e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-profile', id], ctx.prev); toast.error(serverMessage(e, 'Не удалось сохранить')) },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['smm-profile', id] })
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      qc.invalidateQueries({ queryKey: ['content-plan'] })
    },
  })
  // Telegram-канал (16.12.2026, заявка Навруза): отметка «выходит и там».
  // Правят те же, кто TikTok; на KPI не влияет.
  const telegramMut = useMutation({
    mutationFn: (on: boolean) => projectsApi.setSmmProfile(id!, { telegram: on } as any),
    onMutate: async (on) => {
      await qc.cancelQueries({ queryKey: ['smm-profile', id] })
      const prev = qc.getQueryData<SmmProfile>(['smm-profile', id])
      qc.setQueryData(['smm-profile', id], (old: any) => ({ ...(old || {}), telegram: on }))
      return { prev }
    },
    onError: (e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-profile', id], ctx.prev); toast.error(serverMessage(e, 'Не удалось сохранить')) },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['smm-profile', id] })
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
    },
  })
  const cycleMut = useMutation({
    mutationFn: async (patch: { day?: number | null; normReels?: number | null; normPosts?: number | null; storiesPerMonth?: number | null }) => {
      const res = await projectsApi.setSmmCycle(id!, patch)
      // Подняли норму — недостающие заготовки сразу в «Не запланировано»
      // (28.11.2026). Лишние здесь не удаляем; норма уже сохранена, поэтому
      // сбой этого шага не показываем ошибкой.
      await contentPlanApi.smartGenerate({ projectId: id!, reels: patch.normReels ?? 0, posts: patch.normPosts ?? 0, addOnly: true }).catch(() => undefined)
      return res
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['smm-calendar'] }); toast.success('Сохранено') },
    // Цикл мог сохраниться и без заготовок — перечитываем карточку и при ошибке.
    onError: (e) => { qc.invalidateQueries({ queryKey: ['smm-calendar'] }); toast.error(serverMessage(e, 'Не удалось сохранить')) },
  })
  const renameMut = useMutation({
    mutationFn: (name: string) => projectsApi.update(id!, { name }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['smm-calendar'] }); setNameEditing(false); toast.success('Название обновлено') },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Не удалось переименовать'),
  })
  // «Завершить сотрудничество» = архивировать проект (status=archived → уходит из
  // активного списка и календаря SMM, история сохраняется, можно вернуть из «Архива»).
  const archiveMut = useMutation({
    mutationFn: () => projectsApi.archive(id!),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['smm-calendar'] }); qc.invalidateQueries({ queryKey: ['smm-archived'] }); toast.success('Сотрудничество завершено — проект в архиве'); navigate('/smm/projects', { replace: true }) },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Не удалось завершить'),
  })
  // Проект на паузе (16.12.2026, заявка Навруза): серый, в общем календаре его
  // нет, авторасстановка пропускает. Ставит и снимает тот, кто правит проект.
  const pauseMut = useMutation({
    mutationFn: (paused: boolean) => projectsApi.setPaused(id!, paused),
    onSuccess: (_r, paused) => {
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      toast.success(paused ? 'Проект на паузе — в календаре его не видно' : 'Пауза снята — проект снова в календаре')
    },
    onError: (e) => toast.error(serverMessage(e, 'Не удалось сохранить')),
  })

  const projects = data?.projects ?? []
  const backlog = data?.backlog ?? []
  const events = data?.events ?? []
  const info = useMemo(() => {
    assignProjectColors(data?.colorIds ?? projects.map(p => p.id))
    const p = projects.find(x => x.id === id)
    if (!p) return null
    const norm = (p.normReels ?? 0) + (p.normPosts ?? 0)
    const left = backlog.filter(b => b.projectId === p.id).length
    const cycle = p.cycleStartDay ? cycleBoundsFor(new Date(), p.cycleStartDay) : null
    // Сколько рилсов и постов реально стоит на датах цикла (16.12.2026). Раньше
    // считали «норма − всё в «Не запланировано»», и туда попадали готовые
    // съёмки: у Sabt было «5 из 11», а в декабре стоял 0 новых публикаций.
    const placed = countPlaced(events, p.id, cycle ?? { start: `${monthPref}-01`, end: `${monthPref}-31` })
    return { p, color: p.paused ? PAUSED_COLOR : projColor(p.id), norm, left, placed, cycle }
  }, [projects, backlog, events, id, data?.colorIds, monthPref])
  const p = info?.p

  // ── Цикл (редактирование) ──
  const [cycEditing, setCycEditing] = useState(false)
  // Правка — в отдельном окне (вариант А, 10.10.2026): карточка остаётся как была.
  const saveCycle = (v: { day: number | null; reels: number; posts: number; spm: number }) => {
    cycleMut.mutate({ day: v.day, normReels: v.reels, normPosts: v.posts, storiesPerMonth: v.spm })
    setCycEditing(false)
  }

  // ── О клиенте (редактирование) ──
  // ── Имя проекта (inline) ──
  const [nameEditing, setNameEditing] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const saveName = () => {
    const v = nameDraft.trim()
    if (!v) { toast.error('Название не может быть пустым'); return }
    if (v === p?.name) { setNameEditing(false); return }
    renameMut.mutate(v)
  }

  const [cliEditing, setCliEditing] = useState(false)
  const [draft, setDraft] = useState({ ownerName: '', keyDate: '', keyDateNote: '', collabSince: '', preferences: '', shootAddress: '', shootMapUrl: '', shootContact: '' })
  useEffect(() => {
    if (profile && !cliEditing) setDraft({
      ownerName: profile.ownerName ?? '', keyDate: profile.keyDate ?? '', keyDateNote: profile.keyDateNote ?? '',
      collabSince: profile.collabSince ?? '', preferences: profile.preferences ?? '',
      shootAddress: profile.shootAddress ?? '', shootMapUrl: profile.shootMapUrl ?? '', shootContact: profile.shootContact ?? '',
    })
  }, [profile, cliEditing])
  const saveClient = () => {
    // Ссылку на карту часто вставляют без https:// — дописываем сами.
    const map = draft.shootMapUrl.trim()
    const mapUrl = map && !/^https?:\/\//i.test(map) ? `https://${map}` : map
    const shoot = { shootAddress: draft.shootAddress.trim() || null, shootMapUrl: mapUrl || null, shootContact: draft.shootContact.trim() || null }
    saveMut.mutate(canEdit ? {
      ownerName: draft.ownerName || null, keyDate: draft.keyDate || null, keyDateNote: draft.keyDateNote || null, collabSince: draft.collabSince || null, preferences: draft.preferences || null,
      ...shoot,
    } : shoot)
    setCliEditing(false)
  }

  // ── Метрики ──
  const metrics = profile?.metrics ?? []
  const [selM, setSelM] = useState<MKey>('subs')
  const [addYm, setAddYm] = useState(monthPref)
  const [addV, setAddV] = useState<Record<MKey, string>>({ subs: '', reach: '', eng: '', leads: '' })
  const series = (k: MKey) => metrics.map(m => ({ ym: m.ym, value: m[k] })).filter(x => x.value != null) as { ym: string; value: number }[]
  const latest = (k: MKey) => { const s = series(k); const a = s[s.length - 1], b = s[s.length - 2]; return { cur: a ? a.value : null, prev: b ? b.value : null, ym: a ? a.ym : null } }
  const addMetrics = () => {
    if (!/^\d{4}-\d{2}$/.test(addYm)) return
    const g = (s: string) => { const v = parseInt(s, 10); return Number.isFinite(v) ? v : undefined }
    const map = new Map<string, MPoint>(metrics.map(m => [m.ym, { ...m }]))
    const row = map.get(addYm) ?? { ym: addYm, subs: null, reach: null, eng: null, leads: null }
    ;(['subs', 'reach', 'eng', 'leads'] as MKey[]).forEach(k => { const v = g(addV[k]); if (v !== undefined) row[k] = v })
    map.set(addYm, row)
    saveMut.mutate({ metrics: [...map.values()].sort((a, b) => a.ym < b.ym ? -1 : 1) })
    setAddV({ subs: '', reach: '', eng: '', leads: '' })
  }

  // ── Отчёт ──
  const [reportOpen, setReportOpen] = useState(false)
  // ── Вкладки страницы: обзор / аналитика / клиент / контент-план ──
  // Вкладка — в адресе (?tab=) с заменой шага (08.11.2026): отдельным шагом
  // «Назад» она не считается, но при возврате на карточку открыта та же.
  // Другой проект — другой адрес без ?tab, то есть «Обзор».
  const [tab, setTab] = useUrlState('tab', 'overview', ['overview', 'analytics', 'client', 'plan'] as const)
  // ── Меню ⋯ в шапке + подтверждение завершения сотрудничества ──
  const [menuOpen, setMenuOpen] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState(false)
  // Esc закрывает меню ⋯ (17.12.2026): при проверке в Chrome меню не
  // закрывалось клавишей — только нажатием рядом.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen])

  // ── SMM-специалист проекта ──
  // Назначает руководство SMM; сам специалист видит назначенных, но не меняет.
  // Выбор — специалисты и руководитель SMM: свои проекты он ведёт как
  // специалист (30.10.2026).
  // 27.11.2026: руководитель SMM тоже назначает специалиста здесь — сервер ему
  // это разрешал и раньше (так работает перетаскивание на «Схеме SMM»), но на
  // телефоне схему не перетащить, и назначить было негде. Списка /users у
  // него нет — людей берём из схемы нагрузки (те же, кого принимает сервер).
  const canListUsers = myRoles.some(r => ['admin', 'founder'].includes(r))
  const canAssignSpec = isMgmt
  const { data: specUsersTop } = useQuery<SmmSpec[]>({
    queryKey: ['users', 'smm_specialist', 'smm_director'],
    queryFn: async () => {
      const [specs, leads] = await Promise.all([usersApi.list('smm_specialist'), usersApi.list('smm_director')])
      return [...(specs || []), ...(leads || []).filter((u: any) => u.isActive !== false)]
    },
    enabled: canAssignSpec && canListUsers,
  })
  const { data: specLoad } = useQuery<{ specialists?: SmmSpec[] }>({
    queryKey: ['smm-specialist-load'],
    queryFn: () => projectsApi.smmSpecialistLoad(),
    enabled: canAssignSpec && !canListUsers,
  })
  const specialistUsers: SmmSpec[] | undefined = canListUsers ? specUsersTop : specLoad?.specialists
  const [specOpen, setSpecOpen] = useState(false)
  const assignedSpecs = profile?.smmSpecialists ?? []
  const assignedIds = new Set(profile?.smmSpecialistIds ?? [])
  // Отдельная мутация с ОПТИМИСТИЧНЫМ обновлением кэша профиля — галочка и чипы
  // меняются мгновенно, не дожидаясь ответа сервера/рефетча.
  const specMut = useMutation({
    mutationFn: (ids: string[]) => projectsApi.setSmmProfile(id!, { smmSpecialistIds: ids }),
    onMutate: async (ids: string[]) => {
      await qc.cancelQueries({ queryKey: ['smm-profile', id] })
      const prev = qc.getQueryData<SmmProfile>(['smm-profile', id])
      const resolved = ids
        .map(uid => prev?.smmSpecialists?.find(s => s.id === uid) || specialistUsers?.find(s => s.id === uid))
        .filter((s): s is SmmSpec => !!s)
      qc.setQueryData(['smm-profile', id], (old: any) => ({ ...(old || {}), smmSpecialistIds: ids, smmSpecialists: resolved }))
      return { prev }
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-profile', id], ctx.prev); toast.error('Не удалось сохранить') },
    onSettled: () => qc.invalidateQueries({ queryKey: ['smm-profile', id] }),
  })
  // ── Ответственный менеджер по продажам ──
  // Назначает только владелец — как в «Схеме менеджеров»; остальные видят имя.
  const canAssignManager = (user as any)?.role === 'founder'
  const { data: managerLoad } = useQuery<{ managers: { id: string; name: string; avatar: string | null }[] }>({
    queryKey: ['smm-manager-load'],
    queryFn: () => projectsApi.smmManagerLoad(),
    enabled: canAssignManager,
  })
  const [mgrOpen, setMgrOpen] = useState(false)
  const salesManager = profile?.salesManager ?? null
  const mgrMut = useMutation({
    mutationFn: (managerId: string | null) => projectsApi.setSmmManager(id!, managerId),
    onMutate: async (managerId: string | null) => {
      await qc.cancelQueries({ queryKey: ['smm-profile', id] })
      const prev = qc.getQueryData<SmmProfile>(['smm-profile', id])
      const next = managerId ? managerLoad?.managers.find(m => m.id === managerId) : undefined
      qc.setQueryData(['smm-profile', id], (old: any) => ({
        ...(old || {}),
        salesManager: next ? { id: next.id, name: next.name, avatar: next.avatar, role: 'sales_manager_smm' } : null,
      }))
      return { prev }
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-profile', id], ctx.prev); toast.error('Не удалось сохранить') },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['smm-profile', id] })
      qc.invalidateQueries({ queryKey: ['smm-manager-load'] })
      qc.invalidateQueries({ queryKey: ['smm-control'] })
    },
  })
  // Производственная команда проекта: кто снимает, монтирует и рисует. От
  // этого зависит, в чей кабинет попадёт карточка подготовки. Назначает и
  // СММ-специалист — распределить работу по своему проекту его задача.
  // 15.11.2026: специалист — только в своём проекте, продюсер — в любом
  // (производство), обе роли считаются — так же проверяет сервер.
  const canAssignCrew = canEditShootInfo
  const crewMut = useMutation({
    // Приведение нужно из-за вычисляемого ключа: TS не сопоставляет его с
    // конкретными полями dto, хотя набор ключей ограничен типом CrewField.
    mutationFn: (v: { field: CrewField; ids: string[] }) =>
      projectsApi.setSmmProfile(id!, { [v.field]: v.ids } as Partial<Record<CrewField, string[]>>),
    onMutate: async (v: { field: CrewField; ids: string[] }) => {
      await qc.cancelQueries({ queryKey: ['smm-profile', id] })
      const prev = qc.getQueryData<SmmProfile>(['smm-profile', id])
      const out = CREW_ROWS.find(r => r.field === v.field)!.out
      const pool = [...(prev?.[out] ?? []), ...(prev?.crewCandidates?.[out] ?? [])]
      const resolved = v.ids.map(uid => pool.find(s => s.id === uid)).filter((s): s is SmmSpec => !!s)
      qc.setQueryData(['smm-profile', id], (old: any) => ({ ...(old || {}), [v.field]: v.ids, [out]: resolved }))
      return { prev }
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) qc.setQueryData(['smm-profile', id], ctx.prev); toast.error('Не удалось сохранить') },
    onSettled: () => qc.invalidateQueries({ queryKey: ['smm-profile', id] }),
  })
  const toggleCrew = (field: CrewField, out: CrewOut, uid: string) => {
    const cur = new Set(profile?.[field] ?? [])
    if (cur.has(uid)) cur.delete(uid); else cur.add(uid)
    crewMut.mutate({ field, ids: [...cur] })
  }

  const toggleSpec = (uid: string) => {
    const next = new Set(assignedIds)
    if (next.has(uid)) next.delete(uid); else next.add(uid)
    specMut.mutate([...next])
  }

  if (isLoading) return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-gray-400" /></div>
  if (!info || !p) return (
    <div className="space-y-4">
      <BackLink fallback="/smm/projects" fallbackLabel="Проекты" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700" icon={<ChevronLeft size={16} />} />
      <p className="text-gray-400">Проект не найден.</p>
    </div>
  )

  const { color, norm, left, placed, cycle } = info

  // Выполнение плана (из событий календаря этого месяца). Запрос шире месяца
  // (ради цикла), поэтому месяц отбираем здесь.
  const myEv = events.filter(e => e.projectId === p.id && (e.date ?? '').startsWith(monthPref))
  const isPub = (e: Ev) => e.kind === 'publication'
  // Вышло — в Instagram и, если нужен, в TikTok (14.11.2026).
  const done = (e: Ev) => pubDone(e)
  const reelsDone = myEv.filter(e => isPub(e) && (e.contentType === 'reel' || e.contentType === 'video') && done(e)).length
  const postsDone = myEv.filter(e => isPub(e) && e.contentType === 'design' && done(e)).length
  const storyByDate = new Map<string, number>()
  myEv.filter(e => isPub(e) && e.contentType === 'story').forEach(e => { if (e.date) storyByDate.set(e.date, (storyByDate.get(e.date) ?? 0) + (e.count ?? 0)) })
  const storiesTotal = [...storyByDate.values()].reduce((a, b) => a + b, 0)
  const reelsNorm = p.normReels ?? 0, postsNorm = p.normPosts ?? 0
  const spm = p.storiesPerMonth ?? null
  const pct = (a: number, b: number) => b > 0 ? Math.min(100, Math.round(a / b * 100)) : 0

  // Печать отчёта: имя PDF-файла = WeBrand-(проект) - дата-дата (через document.title перед print).
  const dmy = (isoStr: string) => { const [y, m, d] = isoStr.split('-'); return `${d}.${m}.${y}` }
  // Без цикла — календарный месяц (запрос календаря теперь шире месяца).
  const rangeStart = cycle ? cycle.start : `${monthPref}-01`, rangeEnd = cycle ? cycle.end : iso(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  const reportFile = `WeBrand-${p.name.replace(/[\\/:*?"<>|]+/g, '').trim()} - ${dmy(rangeStart)}-${dmy(rangeEnd)}`
  const printReport = () => {
    const prev = document.title
    document.title = reportFile
    const restore = () => { document.title = prev; window.removeEventListener('afterprint', restore) }
    window.addEventListener('afterprint', restore)
    window.print()
    setTimeout(restore, 1500)
  }

  const selMeta = METRICS.find(m => m.key === selM)!
  const selLatest = latest(selM)
  const selDelta = selLatest.cur != null && selLatest.prev != null ? selLatest.cur - selLatest.prev : null

  // Период для отчёта: «1—30 сентября 2026» (один месяц) или «1 сен — 5 окт 2026».
  const reportPeriod = (() => {
    if (!cycle) return `${monthTitle}`
    const s = new Date(cycle.start + 'T00:00:00'), e = new Date(cycle.end + 'T00:00:00')
    if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear())
      return `${s.getDate()}—${e.getDate()} ${MONTHS_GEN[s.getMonth()]} ${e.getFullYear()}`
    return `${s.getDate()} ${MON_SHORT[s.getMonth()].toLowerCase()} — ${e.getDate()} ${MON_SHORT[e.getMonth()].toLowerCase()} ${e.getFullYear()}`
  })()
  // Бейдж роста: 0 — нейтральный (без стрелки), плюс — зелёный ↗, минус — красный ↘.
  const deltaBadge = (d: number | null) => {
    if (d == null) return <span className="text-[11px] text-gray-400 font-medium">нет данных</span>
    if (d === 0) return <span className="text-[11px] text-gray-400 font-semibold">без изменений</span>
    const up = d > 0
    return <span className={'inline-flex items-center gap-0.5 text-[11px] font-bold ' + (up ? 'text-emerald-600' : 'text-red-500')}>{up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{(up ? '+' : '−') + fmtNum(Math.abs(d))} за месяц</span>
  }

  const editBtn = (onEdit: () => void, allowed = canEdit) => allowed ? (
    <button onClick={onEdit} className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"><Pencil size={13} /> Изменить</button>
  ) : null
  const editActions = (onSave: () => void, onCancel: () => void) => (
    <div className="flex gap-2">
      <button onClick={onCancel} className="text-[12px] font-semibold px-3 py-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">Отмена</button>
      <button onClick={onSave} disabled={cycleMut.isPending || saveMut.isPending} className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-lg bg-[#3f7a58] text-white hover:brightness-110 disabled:opacity-60"><Check size={14} /> Сохранить</button>
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <BackLink fallback="/smm/projects" fallbackLabel="Проекты" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700" icon={<ChevronLeft size={16} />} />
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {canDelegate && (
            <button type="button" onClick={() => setTaskSheetOpen(true)} className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 min-h-[44px] lg:min-h-0 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">
              <Plus size={16} /> Задача команде
            </button>
          )}
          <button onClick={() => setReportOpen(true)} className="inline-flex items-center gap-2 text-sm font-bold px-4 py-2 rounded-xl bg-[#3068D8] text-white hover:brightness-110"><FileText size={16} /> Получить отчёт</button>
          {(canRename || canEdit) && (
            <div className="relative">
              <button onClick={() => setMenuOpen(o => !o)} aria-label="Ещё действия" aria-expanded={menuOpen} className="p-2 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800" title="Ещё"><MoreVertical size={18} /></button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 mt-1 z-50 w-64 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl py-1">
                    {canEdit && (
                      <button onClick={() => { setMenuOpen(false); pauseMut.mutate(!p.paused) }} disabled={pauseMut.isPending}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-60">
                        {p.paused ? <><Play size={15} /> Снять с паузы</> : <><Pause size={15} /> Поставить на паузу</>}
                      </button>
                    )}
                    {canRename && (
                      <button onClick={() => { setMenuOpen(false); setConfirmArchive(true) }} className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                        <Archive size={15} /> Завершить сотрудничество
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {/* Имя проекта + вкладки — на одной линии (общий нижний бордер) */}
      <div className="flex items-end justify-between gap-6 flex-wrap border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-3 pb-2.5 shrink-0">
          <span className="w-4 h-4 rounded-full shrink-0" style={{ background: color }} />
          {nameEditing ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setNameEditing(false) }}
                className="page-title bg-transparent border-b-2 border-gray-300 dark:border-gray-600 focus:border-[#3f7a58] outline-none px-0.5 min-w-[220px]"
              />
              <button onClick={saveName} disabled={renameMut.isPending || !nameDraft.trim()} className="p-1.5 rounded-lg bg-[#3f7a58] text-white hover:brightness-110 disabled:opacity-60" title="Сохранить">{renameMut.isPending ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}</button>
              <button onClick={() => setNameEditing(false)} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" title="Отмена"><X size={16} /></button>
            </div>
          ) : (
            <>
              <h1 className="page-title">{p.name}</h1>
              {canRename && (
                <button onClick={() => { setNameDraft(p.name); setNameEditing(true) }} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800" title="Переименовать проект"><Pencil size={15} /></button>
              )}
            </>
          )}
        </div>

        {/* Табы проекта: на mobile свайп без видимого скроллбара */}
        <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {([
            ['overview', 'Обзор'],
            ['analytics', 'Аналитика'],
            ['client', 'Клиент'],
            ['plan', 'Контент-план'],
          ] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={'px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition whitespace-nowrap ' + (tab === k ? 'border-primary-600 text-gray-900 dark:text-gray-100' : 'border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-200')}>
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* На паузе (16.12.2026) — плашка над вкладками проекта. */}
      {p.paused && (
        <div role="status" className="flex items-center gap-3 flex-wrap rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 px-4 py-3">
          <Pause size={18} className="shrink-0 text-gray-500 dark:text-gray-400" aria-hidden="true" />
          <p className="flex-1 min-w-[200px] text-sm text-gray-600 dark:text-gray-300">
            <span className="font-semibold text-gray-800 dark:text-gray-100">{p.pausedAt ? `На паузе с ${dayMonth(p.pausedAt, dushanbeToday())}.` : 'На паузе.'}</span>{' '}
            В общем календаре проекта нет, авторасстановка его не трогает.
          </p>
          {canEdit && (
            <button type="button" onClick={() => pauseMut.mutate(false)} disabled={pauseMut.isPending}
              className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 min-h-[44px] lg:min-h-0 rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800 disabled:opacity-60">
              {pauseMut.isPending ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Снять с паузы
            </button>
          )}
        </div>
      )}

      {/* ОБЗОР — цикл/норма + выполнение плана */}
      {tab === 'overview' && (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 items-start">
        <div className={card}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className={secLabel}>Цикл и норма</h2>
            {editBtn(() => setCycEditing(true))}
          </div>
          {cycEditing && (
            <CycleNormModal name={p.name} color={color} daysInMonth={daysInMonth}
              initial={{ day: p.cycleStartDay ?? null, reels: p.normReels ?? 0, posts: p.normPosts ?? 0, spm: p.storiesPerMonth ?? 20 }}
              onClose={() => setCycEditing(false)} onSave={saveCycle} />
          )}
          <div>
            {/* SMM-специалист проекта — кто ведёт проект (влияет на его личный кабинет). */}
            <div className={fRow + ' relative'}>
              <span className="text-sm text-gray-500">SMM-специалист</span>
              <div className="flex items-center gap-2 min-w-0">
                {assignedSpecs.length === 0 ? (
                  <span className="text-sm text-gray-400">Не назначен</span>
                ) : assignedSpecs.length === 1 ? (
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Avatar name={assignedSpecs[0].name} src={assignedSpecs[0].avatar || undefined} size={20} />
                    <span className="text-sm font-semibold truncate max-w-[160px]">{assignedSpecs[0].name}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <span className="flex -space-x-2">
                      {assignedSpecs.slice(0, 3).map(s => (
                        <span key={s.id} className="ring-2 ring-white dark:ring-gray-900 rounded-full">
                          <Avatar name={s.name} src={s.avatar || undefined} size={20} />
                        </span>
                      ))}
                    </span>
                    <span className="text-sm font-semibold whitespace-nowrap">{assignedSpecs.length} {specWord(assignedSpecs.length)}</span>
                  </span>
                )}
                {canAssignSpec && (
                  <div className="relative shrink-0">
                    <button
                      onClick={() => setSpecOpen(o => !o)}
                      className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 max-[399px]:min-h-[36px] max-[399px]:min-w-[36px] max-[399px]:justify-center rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                    >
                      {/* На узком телефоне «Изменить» — значком: иначе имя резалось до «С…». */}
                      <Pencil size={12} /> <span className={clsx(assignedSpecs.length > 0 && 'max-[399px]:sr-only')}>{assignedSpecs.length ? 'Изменить' : 'Назначить'}</span>
                    </button>
                    {specOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setSpecOpen(false)} />
                        <div className="absolute right-0 mt-1 z-50 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl py-1.5 max-h-72 overflow-y-auto">
                          <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">SMM-специалисты</div>
                          {!specialistUsers?.length ? (
                            <p className="px-3 py-3 text-sm text-gray-400">Нет специалистов</p>
                          ) : specialistUsers.map(u => {
                            const on = assignedIds.has(u.id)
                            return (
                              <button
                                key={u.id}
                                onClick={() => toggleSpec(u.id)}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
                              >
                                <Avatar name={u.name} src={u.avatar || undefined} size={26} />
                                <span className="flex-1 min-w-0 flex flex-col">
                                  <span className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{u.name}</span>
                                  {u.role === 'smm_director' && <span className="text-[11px] text-gray-400">Руководитель SMM</span>}
                                </span>
                                <span className={'w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ' + (on ? 'bg-[#3f7a58] border-[#3f7a58]' : 'border-gray-300 dark:border-gray-600')}>
                                  {on && <Check size={13} className="text-white" />}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
            {/* Ответственный менеджер по продажам — виден всем, меняет владелец. */}
            <div className={fRow + ' relative'}>
              <span className="text-sm text-gray-500">Менеджер</span>
              <div className="flex items-center gap-2 min-w-0">
                {salesManager ? (
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Avatar name={salesManager.name} src={salesManager.avatar || undefined} size={20} />
                    <span className="text-sm font-semibold truncate max-w-[160px]">{salesManager.name}</span>
                  </span>
                ) : (
                  <span className="text-sm text-gray-400">Не назначен</span>
                )}
                {canAssignManager && (
                  <div className="relative shrink-0">
                    <button onClick={() => setMgrOpen(o => !o)} className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 max-[399px]:min-h-[36px] max-[399px]:min-w-[36px] max-[399px]:justify-center rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
                      <Pencil size={12} /> <span className={clsx(salesManager && 'max-[399px]:sr-only')}>{salesManager ? 'Изменить' : 'Назначить'}</span>
                    </button>
                    {mgrOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setMgrOpen(false)} />
                        <div className="absolute right-0 mt-1 z-50 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl py-1.5 max-h-72 overflow-y-auto">
                          <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">Менеджеры по продажам</div>
                          {!managerLoad?.managers?.length ? (
                            <p className="px-3 py-3 text-sm text-gray-400">Нет менеджеров</p>
                          ) : managerLoad.managers.map(u => {
                            const on = salesManager?.id === u.id
                            return (
                              <button
                                key={u.id}
                                // У проекта один менеджер: повторный выбор снимает назначение.
                                onClick={() => { setMgrOpen(false); mgrMut.mutate(on ? null : u.id) }}
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
                              >
                                <Avatar name={u.name} src={u.avatar || undefined} size={26} />
                                <span className="text-sm font-medium text-gray-800 dark:text-gray-100 flex-1 truncate">{u.name}</span>
                                <span className={'w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ' + (on ? 'bg-[#3f7a58] border-[#3f7a58]' : 'border-gray-300 dark:border-gray-600')}>
                                  {on && <Check size={13} className="text-white" />}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
            {/* Когда клиент должен заплатить — срок из «Финансов» (12.10.2026).
                Строку видят владелец, админ и ответственный менеджер проекта;
                остальным она не приходит. */}
            <ClientPaymentRow projectId={id!} />
            {/* Видеографа и монтажёра-дизайнера здесь НЕ показываем (решение
                владельца, 23.09.2026): специалист каждой роли в агентстве один,
                съёмка, монтаж и дизайн уходят ему сами, и одинаковые строки
                в карточке ничего не сообщали. Логика назначения на месте —
                вернуть строки (CREW_ROWS: «Видеограф», «Монтажёр-дизайнер»)
                можно этим же блоком, когда появится второй видеограф или
                монтажёр-дизайнер. Компонент CrewRow и toggleCrew для этого
                оставлены. */}
            <div className={fRow}><span className="text-sm text-gray-500">День старта цикла</span>
              <span className="text-sm font-semibold text-right">{p.cycleStartDay ? `${p.cycleStartDay}-е число` : '—'}</span>
            </div>
            <div className={fRow}><span className="text-sm text-gray-500">Текущий цикл</span>
              <span className="text-sm font-semibold text-right">{cycle ? fmtCycleRange(cycle.start, cycle.end) : '—'}</span></div>
            <div className={fRow}><span className="text-sm text-gray-500">Норма за цикл</span>
              <span className="inline-flex items-center gap-3 text-sm font-semibold" style={{ color }}><span className="inline-flex items-center gap-1"><Film size={15} /> {p.normReels ?? 0}</span><span className="inline-flex items-center gap-1"><ImageIcon size={15} /> {p.normPosts ?? 0}</span></span>
            </div>
            <div className={fRow}><span className="text-sm text-gray-500">Сторис в месяц</span>
              <span className="text-sm font-semibold text-right">{p.storiesPerMonth != null ? (p.storiesPerMonth > 0 ? <>{p.storiesPerMonth} <span className="text-gray-400 font-medium text-[12.5px]">· ≈ {Math.max(1, Math.round(p.storiesPerMonth / daysInMonth))}/день</span></> : '0') : '—'}</span>
            </div>
            <div className={fRow}><span className="text-sm text-gray-500">Запланировано в календаре</span><span className="text-sm font-semibold text-right">{norm > 0 ? `${placed} из ${norm}` : '—'}</span></div>
            <div className={fRow}><span className="text-sm text-gray-500">Осталось в «Не запланировано»</span><span className="text-sm font-semibold text-right">{left}</span></div>
          </div>
        </div>

        {/* Правая колонка: выполнение плана и аккаунт клиента. На телефоне
            колонка «растворяется», и аккаунт встаёт первым (макет 19.10.2026). */}
        <div className="contents lg:flex lg:flex-col lg:gap-4">
        {(profile?.pageUrl || profile?.canSeeAccess) && (
          <div className="order-first lg:order-none">
            <ClientAccountCard projectId={id!} pageUrl={profile?.pageUrl ?? null} canSeeAccess={!!profile?.canSeeAccess} />
          </div>
        )}
        {/* Выполнение плана */}
        <div className={card}>
          <h2 className={secLabel + ' mb-3'}>Выполнение плана · {monthTitle}</h2>
          <div className="space-y-3">
            <PlanBar icon={<Film size={14} />} label="Рилсы" done={reelsDone} total={reelsNorm} color="#10b981" />
            <PlanBar icon={<ImageIcon size={14} />} label="Посты" done={postsDone} total={postsNorm} color="#3b82f6" />
            <div>
              <div className="flex justify-between text-sm mb-1.5"><span className="text-gray-500 inline-flex items-center gap-1.5"><Camera size={14} /> Сторис за месяц</span><span className="font-bold tabular-nums">{storiesTotal}{spm ? ` / ${spm}` : ''}</span></div>
              <div className="h-[7px] rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct(storiesTotal, spm ?? storiesTotal)}%`, background: '#8b5cf6' }} /></div>
            </div>
          </div>
        </div>
        {/* Где публикуем (17.11.2026): Instagram — всегда; TikTok включает и
            выключает SMM-специалист проекта или руководство. Изменение
            действует с этого дня — прошлые публикации остаются как были. */}
        {profile && (() => {
          const tiktokOn = profile.tiktok !== false
          const telegramOn = profile.telegram === true
          const history = profile.tiktokHistory ?? []
          const today = dushanbeToday()
          const pendingText = tiktokPendingText(profile.tiktokPending)
          return (
            <div className={card}>
              <h2 className={secLabel + ' mb-1'}>Где публикуем</h2>
              <div className="flex items-center gap-3.5 min-h-[56px] border-b border-gray-100 dark:border-gray-800">
                <Instagram size={22} className="shrink-0 text-gray-700 dark:text-gray-200" aria-hidden="true" />
                <span className="flex-1 min-w-0 text-[15px] font-medium">Instagram</span>
                <span className="text-sm text-gray-500">всегда</span>
              </div>
              <div className="flex items-center gap-3.5 min-h-[56px]">
                <Music2 size={22} className="shrink-0 text-gray-700 dark:text-gray-200" aria-hidden="true" />
                <span id={`tiktok-label-${id}`} className="flex-1 min-w-0 text-[15px] font-medium">TikTok</span>
                {canTiktok ? (
                  <button type="button" role="switch" aria-checked={tiktokOn} aria-labelledby={`tiktok-label-${id}`}
                    disabled={tiktokMut.isPending} onClick={() => tiktokMut.mutate(!tiktokOn)}
                    // Видимый переключатель 52×30, область нажатия — больше 44 px.
                    className={clsx("relative w-[52px] h-[30px] rounded-full transition shrink-0 disabled:opacity-60 after:absolute after:-inset-2 after:content-['']",
                      tiktokOn ? 'bg-[#3f7a58]' : 'bg-gray-300 dark:bg-gray-600')}>
                    <span className={clsx('absolute top-1 w-[22px] h-[22px] rounded-full bg-white shadow transition-all',
                      tiktokOn ? 'left-[26px]' : 'left-1')} />
                  </button>
                ) : (
                  <span className={tiktokOn ? 'text-sm font-semibold text-gray-700 dark:text-gray-200' : 'text-sm text-gray-400'}>
                    {tiktokOn ? 'да' : 'нет'}
                  </span>
                )}
              </div>
              <p className="text-[13px] leading-relaxed text-gray-500">
                {tiktokCaption(tiktokOn, history, today, canTiktok)}{pendingText && ` ${pendingText}`}
              </p>
              {history.length > 0 && (
                <>
                  <button type="button" aria-expanded={tiktokHistOpen} onClick={() => setTiktokHistOpen(o => !o)}
                    className="mt-1 min-h-[44px] lg:min-h-[36px] text-[13px] font-medium text-primary-600 dark:text-primary-300 hover:underline">
                    История изменений
                  </button>
                  {tiktokHistOpen && (
                    <ul className="flex flex-col gap-1.5 pb-1 text-[13px] text-gray-500">
                      {history.map((h, i) => <li key={`${h.from}-${i}`}>{tiktokHistoryLine(h, today)}</li>)}
                    </ul>
                  )}
                </>
              )}
              {/* Telegram-канал (16.12.2026): по умолчанию выключен. */}
              <div className="flex items-center gap-3.5 min-h-[56px] mt-1 border-t border-gray-100 dark:border-gray-800">
                <Send size={22} className="shrink-0 text-gray-700 dark:text-gray-200" aria-hidden="true" />
                <span id={`telegram-label-${id}`} className="flex-1 min-w-0 text-[15px] font-medium">Telegram-канал</span>
                {canTiktok ? (
                  <button type="button" role="switch" aria-checked={telegramOn} aria-labelledby={`telegram-label-${id}`}
                    disabled={telegramMut.isPending} onClick={() => telegramMut.mutate(!telegramOn)}
                    className={clsx("relative w-[52px] h-[30px] rounded-full transition shrink-0 disabled:opacity-60 after:absolute after:-inset-2 after:content-['']",
                      telegramOn ? 'bg-[#3f7a58]' : 'bg-gray-300 dark:bg-gray-600')}>
                    <span className={clsx('absolute top-1 w-[22px] h-[22px] rounded-full bg-white shadow transition-all',
                      telegramOn ? 'left-[26px]' : 'left-1')} />
                  </button>
                ) : (
                  <span className={telegramOn ? 'text-sm font-semibold text-gray-700 dark:text-gray-200' : 'text-sm text-gray-400'}>
                    {telegramOn ? 'да' : 'нет'}
                  </span>
                )}
              </div>
              {telegramOn && <p className="text-[13px] leading-relaxed text-gray-500">Рилсы и посты выкладываем и в Telegram-канал.</p>}
            </div>
          )
        })()}
        </div>
      </div>
      )}

      {/* АНАЛИТИКА — метрики по месяцам + запись */}
      {tab === 'analytics' && (
      <div className={card + ' max-w-3xl'}>
        <h2 className={secLabel + ' mb-3'}>Метрики · история по месяцам</h2>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {METRICS.map(m => (
            <button key={m.key} onClick={() => setSelM(m.key)}
              className={'inline-flex items-center gap-1.5 text-[12.5px] font-semibold rounded-lg px-3 py-1.5 border transition ' + (selM === m.key ? 'bg-gray-100 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white' : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300')}>
              <span className="w-2 h-2 rounded-full" style={{ background: m.color }} />{m.label}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-3 flex-wrap">
          <span className="text-4xl font-extrabold tabular-nums leading-none" style={{ color: selMeta.color }}>{selLatest.cur != null ? fmtNum(selLatest.cur) : '—'}</span>
          {selDelta != null && (
            <span className="inline-flex items-center gap-1 text-[13px] font-bold px-2.5 py-1 rounded-lg mb-0.5"
              style={selDelta >= 0 ? { color: selMeta.color, background: selMeta.color + '22' } : { color: '#ef4444', background: '#ef444422' }}>
              {selDelta >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
              {(selDelta >= 0 ? '+' : '−') + fmtNum(Math.abs(selDelta))}{selLatest.prev ? ` · ${(selDelta / selLatest.prev * 100).toFixed(1)}%` : ''}
            </span>
          )}
          <span className="ml-auto self-end text-xs text-gray-400">{selLatest.ym ? `${selMeta.label} · на ${mLabel(selLatest.ym)}` : 'нет данных'}</span>
        </div>
        <div className="mt-3"><MetricChart data={series(selM)} color={selMeta.color} h={170} /></div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          {METRICS.map(m => {
            const l = latest(m.key); const dd = l.cur != null && l.prev != null ? l.cur - l.prev : null
            return (
              <button key={m.key} onClick={() => setSelM(m.key)}
                className={'text-left rounded-xl px-2.5 py-2 border transition ' + (selM === m.key ? 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800/60' : 'border-gray-100 dark:border-gray-800 hover:border-gray-200 dark:hover:border-gray-700')}>
                <span className="flex items-center gap-1.5 text-[10.5px] text-gray-500"><span className="w-1.5 h-1.5 rounded-full" style={{ background: m.color }} />{m.label}</span>
                <span className="block text-[15px] font-extrabold tabular-nums mt-0.5">{l.cur != null ? fmtNum(l.cur) : '—'}</span>
                {dd != null && <span className={'block text-[10.5px] font-bold ' + (dd >= 0 ? 'text-emerald-600' : 'text-red-500')}>{(dd >= 0 ? '+' : '−') + fmtNum(Math.abs(dd))}</span>}
              </button>
            )
          })}
        </div>

        {canEdit && (
          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800">
            <p className={secLabel + ' mb-2'}>Записать метрики за месяц</p>
            <MonthPicker value={addYm} onChange={setAddYm} className="mb-2 max-w-[220px]" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {METRICS.map(m => (
                <input key={m.key} type="number" inputMode="numeric" placeholder={m.label} value={addV[m.key]} onChange={e => setAddV(v => ({ ...v, [m.key]: e.target.value }))} className={inp + ' w-full'} />
              ))}
            </div>
            <button onClick={addMetrics} disabled={saveMut.isPending} className="w-full mt-2 inline-flex items-center justify-center gap-1 py-2.5 rounded-lg bg-[#3f7a58] text-white text-sm font-semibold hover:brightness-110 disabled:opacity-60"><Plus size={15} /> Записать за месяц</button>
          </div>
        )}
      </div>
      )}

      {/* КЛИЕНТ — профиль клиента */}
      {tab === 'client' && (
      <div className="max-w-2xl">
        <div className={card}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className={secLabel}>О клиенте</h2>
            {cliEditing ? editActions(saveClient, () => setCliEditing(false)) : editBtn(() => setCliEditing(true), canEditShootInfo)}
          </div>
          <div>
            <div className={fRow}><span className="text-sm text-gray-500 shrink-0">Владелец бизнеса</span>
              {cliEditing && canEdit
                ? <input value={draft.ownerName} onChange={e => setDraft(d => ({ ...d, ownerName: e.target.value }))} placeholder="Имя" className={editIn + ' w-52 text-right'} />
                : <span className="text-sm font-semibold text-right">{profile?.ownerName || '—'}</span>}
            </div>
            <div className={fRow}><span className="text-sm text-gray-500 shrink-0">Значимый день</span>
              {cliEditing && canEdit
                ? <span className="flex items-center gap-2 flex-1 min-w-0 justify-end"><DatePicker value={draft.keyDate} onChange={v => setDraft(d => ({ ...d, keyDate: v }))} placeholder="дата" className="w-[150px] shrink-0" /><input value={draft.keyDateNote} onChange={e => setDraft(d => ({ ...d, keyDateNote: e.target.value }))} placeholder="Комментарий" className={editIn + ' flex-1 min-w-0'} /></span>
                : <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-right">{profile?.keyDate ? <><Gift size={14} style={{ color }} />{fmtDate(profile.keyDate)}{profile.keyDateNote ? ` · ${profile.keyDateNote}` : ''}</> : '—'}</span>}
            </div>
            <div className={fRow}><span className="text-sm text-gray-500 shrink-0">Сотрудничаем с</span>
              {cliEditing && canEdit
                ? <DatePicker value={draft.collabSince} onChange={v => setDraft(d => ({ ...d, collabSince: v }))} placeholder="дата" className="w-[170px]" />
                : <span className="text-sm font-semibold text-right">{fmtDate(profile?.collabSince)}</span>}
            </div>
            {/* Для съёмок (07.11.2026): уходит видеографу и продюсеру в Telegram
                и на страницу сценария. Если съёмка в другом месте — его
                указывают в самой съёмке. */}
            <div className={fRow}><span className="text-sm text-gray-500 shrink-0">Адрес для съёмок</span>
              {cliEditing
                ? <input value={draft.shootAddress} onChange={e => setDraft(d => ({ ...d, shootAddress: e.target.value }))} placeholder="ул. Айни, 61" maxLength={300} className={editIn + ' flex-1 min-w-0 max-w-[16rem] text-right'} />
                : <span className="text-sm font-semibold text-right min-w-0 truncate" title={profile?.shootAddress || undefined}>{profile?.shootAddress || '—'}</span>}
            </div>
            <div className={fRow}><span className="text-sm text-gray-500 shrink-0">Ссылка на карту</span>
              {cliEditing
                ? <input value={draft.shootMapUrl} onChange={e => setDraft(d => ({ ...d, shootMapUrl: e.target.value }))} placeholder="2gis.tj/… или maps.google.com/…" inputMode="url" maxLength={500} className={editIn + ' flex-1 min-w-0 max-w-[16rem] text-right'} />
                : profile?.shootMapUrl
                  ? <a href={profile.shootMapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-right min-w-0 truncate hover:underline" style={{ color }}><MapPin size={14} className="shrink-0" /> Открыть карту</a>
                  : <span className="text-sm font-semibold text-right">—</span>}
            </div>
            <div className={fRow}><span className="text-sm text-gray-500 shrink-0">Контакт на месте</span>
              {cliEditing
                ? <input value={draft.shootContact} onChange={e => setDraft(d => ({ ...d, shootContact: e.target.value }))} placeholder="Имя, телефон" maxLength={200} className={editIn + ' flex-1 min-w-0 max-w-[16rem] text-right'} />
                : <span className="text-sm font-semibold text-right min-w-0 truncate" title={profile?.shootContact || undefined}>{profile?.shootContact || '—'}</span>}
            </div>
            <div className="h-[112px] pt-2.5 flex flex-col gap-1.5">
              <span className="text-sm text-gray-500">Предпочтения</span>
              {cliEditing && canEdit
                ? <textarea value={draft.preferences} onChange={e => setDraft(d => ({ ...d, preferences: e.target.value }))} placeholder="Тон, что любят/не любят, правила согласования…" className={inp + ' flex-1 w-full resize-none leading-relaxed'} />
                : (profile?.preferences ? <p className="flex-1 overflow-auto text-sm leading-relaxed whitespace-pre-wrap">{profile.preferences}</p> : <p className="flex-1 text-sm text-gray-400">—</p>)}
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Контент-план проекта — Умный календарь, ограниченный этим проектом (DnD «Не запланировано» → даты) */}
      {tab === 'plan' && id && (p.paused
        ? <p className="text-sm text-gray-500 py-10 text-center">Проект на паузе — календарь скрыт. Снимите паузу, чтобы планировать публикации.</p>
        : <SmmPage embeddedProjectId={id} />)}

      {/* Подтверждение завершения сотрудничества (архив) */}
      {confirmArchive && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onClick={e => { if (e.target === e.currentTarget) setConfirmArchive(false) }}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md p-5">
            <div className="flex items-center gap-3 mb-3">
              <span className="w-10 h-10 rounded-xl grid place-items-center bg-red-50 dark:bg-red-900/20 text-red-500 shrink-0"><Archive size={20} /></span>
              <h3 className="text-lg font-bold">Завершить сотрудничество?</h3>
            </div>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">Проект «{p.name}» уйдёт в архив: пропадёт из активного списка и календаря SMM, перестанет считаться в норме. История (метрики, контент, профиль) сохранится — проект можно вернуть из «Архива».</p>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setConfirmArchive(false)} className="text-sm font-semibold px-4 py-2.5 rounded-xl text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">Отмена</button>
              <button onClick={() => archiveMut.mutate()} disabled={archiveMut.isPending} className="inline-flex items-center gap-2 text-sm font-bold px-5 py-2.5 rounded-xl bg-red-600 text-white hover:brightness-110 disabled:opacity-60">{archiveMut.isPending ? <Loader2 size={15} className="animate-spin" /> : <Archive size={15} />} Завершить</button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Отчёт — печатная страница для клиента */}
      {reportOpen && createPortal(
        <div id="smmrep">
          <style>{`@media print{ @page{margin:0} body>*:not(#smmrep){display:none!important} #smmrep .rov{position:static!important;background:#fff!important;padding:0!important;display:block!important;overflow:visible!important} #smmrep .rdoc{box-shadow:none!important;border:0!important;max-width:100%!important;border-radius:0!important;padding:14mm!important} #smmrep .noprint{display:none!important} }`}</style>
          <div className="rov fixed inset-0 z-[60] bg-black/70 overflow-auto flex justify-center py-8 px-4" onClick={e => { if (e.target === e.currentTarget) setReportOpen(false) }}>
            <div className="rdoc relative bg-white text-gray-900 rounded-2xl w-full max-w-3xl p-9 shadow-2xl">
              <button onClick={() => setReportOpen(false)} className="noprint absolute top-4 right-4 text-gray-300 hover:text-gray-600"><X size={20} /></button>

              {/* Шапка — симметричная, по центру листа */}
              <div className="flex flex-col items-center text-center pb-5 border-b border-gray-200">
                <WeBrandLogo height={32} />
                <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-[#3068D8] mt-4">Отчёт по проекту</p>
                <h3 className="text-2xl font-extrabold mt-1.5">{p.name}</h3>
                <p className="text-[13px] text-gray-500 mt-1">{reportPeriod}</p>
              </div>

              {/* Метрики — единая карточка: число + рост + график */}
              <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mt-6 mb-3">Ключевые метрики · {monthTitle}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {METRICS.map(m => {
                  const s = series(m.key); const l = latest(m.key)
                  const d = l.cur != null && l.prev != null ? l.cur - l.prev : null
                  return (
                    <div key={m.key} className="rounded-xl border border-gray-200 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] text-gray-500 font-semibold uppercase tracking-wide"><m.Icon size={13} style={{ color: m.color }} />{m.label}</span>
                        {deltaBadge(d)}
                      </div>
                      <div className="mt-1.5">
                        <span className="text-[26px] font-extrabold tabular-nums leading-none">{l.cur != null ? fmtNum(l.cur) : '—'}</span>
                      </div>
                      <div className="mt-2 text-gray-500"><MetricChart data={s} color={m.color} w={330} h={128} axes={false} interactive={false} labeled /></div>
                    </div>
                  )
                })}
              </div>

              {/* Выполнение плана (без дисциплины) */}
              <div className="rounded-xl border border-gray-200 p-4 mt-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-3">Выполнение плана · {monthTitle}</p>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-gray-700">
                  <span className="inline-flex items-center gap-2"><Film size={15} className="text-gray-400" /> Рилсы <b className="text-gray-900 tabular-nums">{reelsDone}/{reelsNorm}</b></span>
                  <span className="inline-flex items-center gap-2"><ImageIcon size={15} className="text-gray-400" /> Посты <b className="text-gray-900 tabular-nums">{postsDone}/{postsNorm}</b></span>
                  <span className="inline-flex items-center gap-2"><Camera size={15} className="text-gray-400" /> Сторис <b className="text-gray-900 tabular-nums">{storiesTotal}{spm ? `/${spm}` : ''}</b> <span className="text-gray-400">за месяц</span></span>
                </div>
              </div>
              {(profile?.ownerName || profile?.collabSince || profile?.preferences) && (
                <div className="rounded-xl border border-gray-200 p-4 mt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-2">Клиент</p>
                  <p className="text-sm text-gray-700">{profile?.ownerName || '—'}{profile?.collabSince ? ` · сотрудничаем с ${fmtDate(profile.collabSince)}` : ''}{profile?.preferences ? <> · <span className="text-gray-600">{profile.preferences}</span></> : ''}</p>
                </div>
              )}

              {/* Подвал */}
              <div className="flex items-center justify-between gap-3 mt-7 pt-4 border-t border-gray-200 text-[11px] text-gray-400">
                <span className="font-semibold text-gray-500">WeBrand — digital-агентство</span>
                <span>Сформировано {fmtDate(iso(now))}</span>
              </div>

              <div className="noprint flex justify-end mt-5">
                <button onClick={printReport} className="inline-flex items-center gap-2 text-sm font-bold px-5 py-2.5 rounded-xl bg-[#3068D8] text-white hover:brightness-110"><Printer size={16} /> Печать / Сохранить PDF</button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* «+ Задача команде»: быстрая форма с уже выбранным проектом. */}
      {canDelegate && (
        <QuickTaskSheet open={taskSheetOpen} onClose={() => setTaskSheetOpen(false)} projectId={id ?? null} />
      )}
    </div>
  )
}

/** Окно «Цикл и норма» (вариант А, 10.10.2026): день старта — на сетке чисел,
 *  сразу видно, какой получится цикл; рилсы, посты и сторис — кнопками − и +.
 *  Раньше поля появлялись прямо в карточке, и строки прыгали. */
function CycleNormModal({ name, color, initial, daysInMonth, onClose, onSave }: {
  name: string; color: string; daysInMonth: number
  initial: { day: number | null; reels: number; posts: number; spm: number }
  onClose: () => void
  onSave: (v: { day: number | null; reels: number; posts: number; spm: number }) => void
}) {
  const [day, setDay] = useState<number | null>(initial.day)
  const [reels, setReels] = useState(initial.reels)
  const [posts, setPosts] = useState(initial.posts)
  const [spm, setSpm] = useState(initial.spm)
  const cyc = day ? cycleBoundsFor(new Date(), day) : null
  const perDay = spm > 0 ? Math.max(1, Math.round(spm / daysInMonth)) : 0
  const stepBtn = 'w-11 h-11 grid place-items-center text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
  // Сторис ограничены 0–100, как на сервере.
  const row = (label: ReactNode, value: number, set: (n: number) => void, by: number, max: number) => (
    <div className="flex items-center gap-3">
      <span className="flex-1 min-w-0 text-[15px] text-gray-800 dark:text-gray-100">{label}</span>
      <span className="inline-flex items-center rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden shrink-0">
        <button type="button" aria-label="Меньше" onClick={() => set(Math.max(0, value - by))} className={stepBtn}><Minus size={16} /></button>
        <b className="min-w-[48px] text-center text-[17px] tabular-nums">{value}</b>
        <button type="button" aria-label="Больше" onClick={() => set(Math.min(max, value + by))} className={stepBtn}><Plus size={16} /></button>
      </span>
    </div>
  )
  return (
    <Modal open onClose={onClose} title={`Цикл и норма — ${name}`} size="md">
      <div className="space-y-5">
        <div className="space-y-2.5">
          <span className="block text-[12.5px] font-semibold text-gray-500">День старта цикла</span>
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: 31 }, (_, i) => i + 1).map(n => {
              const on = day === n
              return (
                <button key={n} type="button" aria-pressed={on} onClick={() => setDay(on ? null : n)}
                  className={'h-11 rounded-xl text-[15px] transition ' + (on
                    ? 'font-bold text-white'
                    : 'font-medium bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-700')}
                  style={on ? { background: color } : undefined}>
                  {n}
                </button>
              )
            })}
          </div>
          <span className="block text-[13.5px] font-medium" style={cyc ? { color } : undefined}>
            {cyc ? `Цикл: ${fmtCycleRange(cyc.start, cyc.end)}` : 'Цикл не задан — выберите день старта.'}
          </span>
        </div>

        <div className="space-y-2.5">
          <span className="block text-[12.5px] font-semibold text-gray-500">Норма за цикл</span>
          {row('Рилсы', reels, setReels, 1, 99)}
          {row('Посты', posts, setPosts, 1, 99)}
          {row(<>Сторис в месяц{perDay > 0 && <span className="text-gray-400 text-[13px]"> · ≈ {perDay} в день</span>}</>, spm, setSpm, 5, 100)}
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-3.5 border-t border-gray-100 dark:border-gray-800">
          <button type="button" onClick={onClose}
            className="min-h-[46px] px-4 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800">
            Отмена
          </button>
          <button type="button" onClick={() => onSave({ day, reels, posts, spm })}
            className="min-h-[46px] px-5 rounded-xl bg-[#3f7a58] text-white text-[15px] font-semibold inline-flex items-center gap-1.5 hover:brightness-110">
            <Check size={16} /> Сохранить
          </button>
        </div>
      </div>
    </Modal>
  )
}

function PlanBar({ icon, label, done, total, color }: { icon: ReactNode; label: string; done: number; total: number; color: string }) {
  const pct = total > 0 ? Math.min(100, Math.round(done / total * 100)) : 0
  return (
    <div>
      <div className="flex justify-between text-sm mb-1.5"><span className="text-gray-500 inline-flex items-center gap-1.5">{icon} {label}</span><span className="font-bold tabular-nums">{done} / {total}</span></div>
      <div className="h-[7px] rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} /></div>
    </div>
  )
}

/** Строка назначения исполнителя этапа. Устроена как «SMM-специалист»:
 *  показывает назначенных, а по кнопке открывает список кандидатов.
 *  Кандидатов отдаёт профиль проекта — список /users закрыт ролями, а
 *  назначать команду должен и СММ-специалист. */
function CrewRow({ label, assigned, fallback, candidates, canAssign, onToggle, rowCls }: {
  label: string
  assigned: SmmSpec[]
  /** Кто закроет этап, если на проекте никого не назначали: главный видеограф
   *  или единственный в агентстве монтажёр-дизайнер. Работа и так уходит ему —
   *  показываем его, а не «Не назначен». */
  fallback?: SmmSpec | null
  candidates: SmmSpec[]
  canAssign: boolean
  onToggle: (uid: string) => void
  rowCls: string
}) {
  const [open, setOpen] = useState(false)
  const ids = new Set(assigned.map(a => a.id))
  return (
    <div className={rowCls + ' relative'}>
      <span className="text-sm text-gray-500">{label}</span>
      <div className="flex items-center gap-2 min-w-0">
        {assigned.length === 0 ? (
          fallback ? (
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Avatar name={fallback.name} src={fallback.avatar || undefined} size={20} />
              <span className="text-sm font-semibold truncate max-w-[160px] text-gray-500 dark:text-gray-400">{fallback.name}</span>
              <span className="text-[11px] text-gray-400 whitespace-nowrap">по умолчанию</span>
            </span>
          ) : (
            <span className="text-sm text-gray-400">Не назначен</span>
          )
        ) : assigned.length === 1 ? (
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <Avatar name={assigned[0].name} src={assigned[0].avatar || undefined} size={20} />
            <span className="text-sm font-semibold truncate max-w-[160px]">{assigned[0].name}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <span className="flex -space-x-2">
              {assigned.slice(0, 3).map(s => (
                <span key={s.id} className="ring-2 ring-white dark:ring-gray-900 rounded-full">
                  <Avatar name={s.name} src={s.avatar || undefined} size={20} />
                </span>
              ))}
            </span>
            <span className="text-sm font-semibold whitespace-nowrap">{assigned.length} чел.</span>
          </span>
        )}
        {canAssign && (
          <div className="relative shrink-0">
            <button
              onClick={() => setOpen(o => !o)}
              className="inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 max-[399px]:min-h-[36px] max-[399px]:min-w-[36px] max-[399px]:justify-center rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              <Pencil size={12} /> <span className={clsx((assigned.length > 0 || !!fallback) && 'max-[399px]:sr-only')}>{assigned.length || fallback ? 'Изменить' : 'Назначить'}</span>
            </button>
            {open && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
                <div className="absolute right-0 mt-1 z-50 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl py-1.5 max-h-72 overflow-y-auto">
                  <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">{label}</div>
                  {!candidates.length ? (
                    <p className="px-3 py-3 text-sm text-gray-400">Нет подходящих сотрудников</p>
                  ) : candidates.map(u => {
                    const on = ids.has(u.id)
                    return (
                      <button
                        key={u.id}
                        onClick={() => onToggle(u.id)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
                      >
                        <Avatar name={u.name} src={u.avatar || undefined} size={26} />
                        <span className="text-sm font-medium text-gray-800 dark:text-gray-100 flex-1 truncate">{u.name}</span>
                        <span className={'w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ' + (on ? 'bg-[#3f7a58] border-[#3f7a58]' : 'border-gray-300 dark:border-gray-600')}>
                          {on && <Check size={13} className="text-white" />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}


