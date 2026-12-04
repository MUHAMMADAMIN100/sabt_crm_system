// «Игра» (04.12.2026): общие кусочки страниц игры — числа и склонения,
// «коммуналка», иконки ресурсов, полоска прогресса, масштаб карты,
// состояния загрузки и ошибки, вкладки игры на телефоне и блок «Подробнее».
// Только для pages/game.
import { useEffect, useId, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { useLocation } from 'react-router-dom'
import { ChevronDown, HelpCircle, RefreshCw } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import GameLink from '@/lib/game/GameLink'
import { GAME_SUBNAV, gameLinkActive, gameLinkVisible, useGameBiz } from '@/lib/game/gameNav'
import type { CitadelView, NpcLook, Utilities } from '@/types/game'
import { autoInstallGameTips } from '@/components/game/GameTip'
import { useInGameShell } from '@/components/game/GameHud'
import { tip, type TipArg } from '@/lib/game/tips'
import '@/lib/game/motion.css'

// Подсказки игры (05.12.2026, п.1): один слой на всё приложение — ставится при первой загрузке
// любой страницы игры (все они берут что-то из gameUi) и работает только на /game/*.
autoInstallGameTips()
export { tip, tipText, TIP, type TipArg, type TipKey } from '@/lib/game/tips'
export { Term } from '@/components/game/GameTip'

export const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'

/** Слово по числу: plural(3, 'кирпич', 'кирпича', 'кирпичей') → «кирпича». */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(Math.trunc(Number(n) || 0)), m100 = a % 100, m10 = a % 10
  return m100 >= 11 && m100 <= 14 ? many : m10 === 1 ? one : m10 >= 2 && m10 <= 4 ? few : many
}

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
/** «12 300» — с неразрывными пробелами. */
export const fmtN = (n: number) => nf.format(Math.round(Number(n) || 0))

/** Текст ошибки сервера по-человечески. */
export function errorText(e: unknown, fallback: string): string {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message
  if (Array.isArray(m)) return m.filter(x => typeof x === 'string').join('. ') || fallback
  if (typeof m === 'string' && m) return m
  return fallback
}

/** Когда было событие ленты: «сегодня, 14:05», «вчера, 09:12», «2 дек.». */
export function whenText(at: string, now = Date.now()): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const day = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()
  const diff = Math.round((day(new Date(now)) - day(d)) / 86_400_000)
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  if (diff <= 0) return `сегодня, ${hm}`
  if (diff === 1) return `вчера, ${hm}`
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

/** Персонаж без своей внешности (строители, пустые места). */
export const NEUTRAL_LOOK: NpcLook = {
  skin: '#E0AC83', hair: '#2F3A4A', hairStyle: 'short', shirt: '#94A3B8', pants: '#2B3445', acc: 'none', tie: false,
}

// ---------- Коммуналка ----------

export type UtilKey = 'ai' | 'tg' | 'shift' | 'rest'

/** Как называется «услуга», откуда берётся и как её включить (docs/GAME_SPEC.md §2, §10). */
export const UTIL_META: Record<UtilKey, {
  name: string; what: string; on: string; off: string; fix: string; src: string; color: string; icon: string
  link: { to: string; label: string } | null
}> = {
  ai: {
    name: 'Свет', what: 'ИИ-помощник', on: 'ИИ-помощник подключён', off: 'окна тёмные',
    fix: 'Откройте ИИ-помощника в CRM и спросите что-нибудь по работе — дом загорится.',
    src: 'Есть право на ИИ-помощника, и им пользовались за последние 7 дней.',
    color: '#FBBF24', icon: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.5 1 2.5h6c0-1 .2-1.7 1-2.5A6 6 0 0 0 12 3z',
    link: { to: '/ai', label: 'Открыть ИИ-помощника' },
  },
  tg: {
    name: 'Вода', what: 'Telegram', on: 'Telegram привязан', off: 'колодец пересох',
    fix: 'Привяжите Telegram в профиле — задачи и напоминания будут приходить сразу.',
    src: 'Telegram привязан к боту CRM.',
    color: '#38BDF8', icon: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z',
    link: { to: '/profile', label: 'Открыть профиль' },
  },
  shift: {
    name: 'Тепло', what: 'смена', on: 'смена сегодня открыта', off: 'труба холодная',
    fix: 'Нажмите «Начать работу» вверху экрана — из трубы пойдёт дым.',
    src: 'Смена сегодня открыта в «Сменах». В отпуске и в выходной не считается.',
    color: '#FB923C', icon: 'M5 21V12h6v9 M3 21h18 M7.5 9c0-2 2-2 2-4 M11.5 8.5c0-2 2-2 2-4',
    link: null,
  },
  rest: {
    name: 'Сад', what: 'без переработок', on: 'без переработок', off: 'сад завял',
    fix: 'За неделю больше 45 часов — отдохните, и сад зацветёт снова.',
    src: 'В «Сменах» за неделю пн–вс не больше 45 часов. Опыт за переработку не даётся.',
    color: '#4ADE80', icon: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15z M5 19l8-8',
    link: null,
  },
}
export const UTIL_KEYS: UtilKey[] = ['ai', 'tg', 'shift', 'rest']

export interface UtilItem {
  key: UtilKey
  name: string
  /** true — есть, false — нет, null — «не сегодня» (отпуск, выходной). */
  state: boolean | null
  text: string
}

/** Четыре «услуги» дома с текстом для людей. */
export function utilItems(u: Utilities): UtilItem[] {
  return UTIL_KEYS.map(key => {
    const m = UTIL_META[key], v = u[key]
    const hours = key === 'rest' && v === false && u.weekHours != null ? ` (${fmtN(u.weekHours)} ч за неделю)` : ''
    const text = v == null ? `${m.name}: не сегодня` : v ? `${m.name} — ${m.on}` : `${m.name} — ${m.off}${hours}`
    return { key, name: m.name, state: v, text }
  })
}

/** Иконка «услуги» (линия 24×24). */
export function UtilIcon({ k, size = 16, color }: { k: UtilKey; size?: number; color?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" style={{ flex: 'none' }}
      fill="none" stroke={color ?? UTIL_META[k].color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d={UTIL_META[k].icon} />
    </svg>
  )
}

// ---------- Ресурсы клана ----------

// Иконки и цвета ресурсов — общие с полосой ресурсов (components/game/ResourceBar).
export { RES_COLOR, ResourceIcon } from '@/components/game/ResourceBar'

// ---------- Мелочи интерфейса ----------

/**
 * Полоска прогресса (role="progressbar" — скринридер объявит значение). Плавность 04.12.2026:
 * заливка сдвигается transform (класс g-fill), а не шириной — при новом значении плавно
 * доезжает за 600 мс на видеокарте, без перерисовки страницы. Конец полосы скруглён, как был.
 */
export function Bar({ pct, color, label, height = 6, className }: {
  pct: number; color?: string; label: string; height?: number; className?: string
}) {
  const v = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className={['g-bar', className].filter(Boolean).join(' ')}
      style={{ '--g-fill': color, blockSize: height } as CSSProperties}
    >
      <span className="g-fill g-bar-fill" style={{ transform: `translateX(${v - 100}%)` }} />
    </div>
  )
}

/** Средний процент требований следующего уровня Цитадели (100 — построено). */
export function citadelPct(c: CitadelView): number {
  if (!c.nextLevel || !c.req.length) return 100
  return Math.round(c.req.reduce((a, q) => a + q.pct, 0) / c.req.length)
}

/** Звёзды битвы месяца (0–3). */
export function Stars({ n, size = 16 }: { n: number; size?: number }) {
  return (
    <span role="img" aria-label={`${n} ${plural(n, 'звезда', 'звезды', 'звёзд')} из 3`} className="inline-flex gap-px">
      {[0, 1, 2].map(i => (
        <svg key={i} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
          <path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"
            fill={i < n ? '#FBBF24' : 'transparent'} stroke={i < n ? '#B45309' : 'rgb(var(--surf-400))'} strokeWidth={1.5} />
        </svg>
      ))}
    </span>
  )
}

/**
 * Масштаб «доски» карты под ширину контейнера (min…1) и сама ширина. Если
 * доска в min не помещается, страница обрезает её края по центру. На ширине
 * телефона подписи на доске прячутся (их читают карточки под картой).
 */
export function useFitScale(ref: RefObject<HTMLElement>, boardW: number, min = 0.3): { scale: number; width: number } {
  const [fit, setFit] = useState({ scale: 1, width: boardW })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = () => {
      const w = el.clientWidth
      if (w > 0) setFit({ scale: Math.max(min, Math.min(1, w / boardW)), width: w })
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, boardW, min])
  return fit
}

/** Скелет страницы игры, пока идёт загрузка. */
export function GameSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-4">
      <div className="skeleton h-14 w-full" />
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="skeleton h-[360px] w-full lg:h-[560px] lg:flex-1" />
        <div className="flex flex-col gap-3 lg:w-[352px]">
          <div className="skeleton h-40" />
          <div className="skeleton h-28" />
          <div className="skeleton h-28" />
        </div>
      </div>
    </div>
  )
}

/**
 * Значок «?» (владелец 05.12.2026: пояснений на экране нет — только в подсказках). Подсказку
 * показывает слой GameTip: мышь — сразу при наведении, клавиатура — по фокусу, палец — тап
 * (переключает) или долгий тап. Текст: `text` (+ заголовок `t`) или ключ из lib/game/tips (`k`).
 * Зона нажатия — 44×44 на телефоне и 32×32 на компьютере (невидимая рамка вокруг значка).
 */
export function Hint({ text, t, k, size = 14, className, style }: {
  text?: string; t?: string; k?: TipArg; size?: number; className?: string; style?: CSSProperties
}) {
  const a = k != null ? tip(k) : tip(t ? [t, text ?? ''] : (text ?? ''))
  const label = a['data-tip-t'] ? `${a['data-tip-t']}: ${a['data-tip']}` : a['data-tip']
  return (
    <button type="button" aria-label={`Подсказка. ${label}`} data-tip-toggle="" {...a}
      className={`relative inline-flex flex-none cursor-help items-center justify-center rounded-full border-0 bg-transparent p-0 opacity-60 before:absolute before:-inset-[15px] before:content-[''] hover:opacity-100 lg:before:-inset-[9px] ${FOCUS} ${className ?? ''}`}
      style={style}>
      <HelpCircle aria-hidden="true" size={size} />
    </button>
  )
}

/** Ошибка загрузки — с понятным действием. */
export function GameError({ onRetry, retrying }: { onRetry: () => void; retrying?: boolean }) {
  return (
    <section role="alert" className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center"
      {...tip(['Нет связи', 'Проверьте интернет и нажмите «Обновить». Данные CRM от этого не пострадали.'])}>
      <h2 className="font-semibold text-surface-900 dark:text-surface-50">Не удалось загрузить игру</h2>
      <button type="button" onClick={onRetry} disabled={retrying} className="btn-secondary mt-2 min-h-[44px]">
        <RefreshCw aria-hidden="true" className={retrying ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
        Обновить
      </button>
    </section>
  )
}

// ---------- Навигация и «Подробнее» (владелец 04.12.2026: «проще, а не сложно») ----------

/**
 * Вкладки игры — только на телефоне (lg:hidden): на компьютере те же разделы — в подменю
 * «Игры» бокового меню. Основателю: Бизнесы · Команда · Главный город; сотруднику:
 * Мой город · (Бизнесы — если он в команде бизнеса) · Главный город; справа — маленькая ссылка «Правила». Список — общий
 * с меню (lib/game/gameNav).
 */
export function GameTabs({ className }: { className?: string }) {
  // v3.1: внутри оболочки игры вкладки — в её панели, здесь не дублируем.
  const inShell = useInGameShell()
  const user = useAuthStore(s => s.user)
  const { pathname } = useLocation()
  // Пункт «Бизнесы» для команды бизнеса (who:'member') — по /game/me, как в меню (п.5).
  const biz = useGameBiz(user, true)
  const tabs = GAME_SUBNAV.filter(l => l.tab && gameLinkVisible(l, user, { biz }))
  if (inShell || !tabs.length) return null
  const onRules = pathname === '/game/rules'
  return (
    <nav aria-label="Разделы игры" className={['flex w-full min-w-0 items-center gap-2 lg:hidden', className].filter(Boolean).join(' ')}>
      <ul className="m-0 flex min-w-0 flex-1 list-none gap-1 overflow-x-auto rounded-xl border border-surface-200 bg-surface-50 p-1 dark:border-surface-700 dark:bg-surface-800">
        {tabs.map(t => {
          const on = gameLinkActive(t, pathname)
          return (
            <li key={t.to} className="flex-none">
              <GameLink to={t.to} aria-current={on ? 'page' : undefined}
                className={`inline-flex min-h-[40px] items-center whitespace-nowrap rounded-lg px-2.5 text-[13px] font-semibold ${on ? 'bg-primary-600 text-white' : 'text-surface-600 dark:text-surface-300'} ${FOCUS}`}>
                {t.label}
              </GameLink>
            </li>
          )
        })}
      </ul>
      <GameLink to="/game/rules" aria-current={onRules ? 'page' : undefined}
        className={`inline-flex min-h-[44px] flex-none items-center text-xs font-semibold underline-offset-2 hover:underline ${onRules ? 'text-surface-900 dark:text-surface-50' : 'text-surface-500 dark:text-surface-400'} ${FOCUS}`}>
        Правила
      </GameLink>
    </nav>
  )
}

/**
 * «Подробнее» — один сворачиваемый блок для второстепенного (закрыт по умолчанию).
 * Закрытый — содержимое не рисуется вовсе (меньше работы странице).
 */
export function More({ children, label = 'Подробнее', note, className, bodyClassName }: {
  children: ReactNode
  label?: string
  /** Короткая подсказка, что внутри. */
  note?: string
  className?: string
  bodyClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <section className={['flex flex-col gap-3', className].filter(Boolean).join(' ')}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}
        className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-surface-200 bg-surface-50 px-3 text-left text-sm font-semibold text-surface-800 hover:bg-surface-100 dark:border-surface-700 dark:bg-surface-800 dark:text-surface-100 dark:hover:bg-surface-700/60 ${FOCUS}`}>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 flex-none transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
        <span className="flex-none">{label}</span>
        {note && <span className="min-w-0 truncate text-xs font-normal text-surface-500 dark:text-surface-400">{note}</span>}
      </button>
      {open && <div id={id} className={['g-appear', bodyClassName].filter(Boolean).join(' ')}>{children}</div>}
    </section>
  )
}
