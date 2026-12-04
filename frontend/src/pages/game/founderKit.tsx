// «Игра» (04.12.2026): общее для страниц основателя — «Мой день» (/game/ceo),
// «Команда» (/game/team) и «Итоги недели» (/game/week): проверка
// доступа, кольцо индекса, состояния загрузки/ошибки, окно «Похвалить» (лениво)
// и плавность: счётчики чисел, полосы через scaleX (хуки — lib/game/gameMotion).
// Индексы здесь НЕ считаются — только показываются цифры сервера.
import { Suspense, lazy, useCallback, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertCircle, RefreshCw } from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { INDEX_META } from '@/lib/ceo'
import { errorText } from '@/components/sales/leadUtils'
import type { CeoIndexColor } from '@/types/ceo'
import { useCountUp } from '@/lib/game/gameMotion'

export const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500'
export const MUTED = 'text-surface-500 dark:text-surface-400'
/** Золото игры (основатель, «главный ход»): контраст на тёмном фоне ≥ 4.5. */
export const GOLD_TEXT = 'text-amber-700 dark:text-amber-300'

/** Зона индекса: сервер отдаёт good/warn/bad/none; на всякий случай — по числу (70 / 50, как в CEO_SPEC). */
export function zoneOf(color: string | null | undefined, value: number | null): CeoIndexColor {
  if (color === 'good' || color === 'warn' || color === 'bad' || color === 'none') return value == null ? 'none' : color
  if (value == null) return 'none'
  return value >= 70 ? 'good' : value >= 50 ? 'warn' : 'bad'
}

const RING_STROKE: Record<CeoIndexColor, string> = {
  good: '#4ADE80',
  warn: '#FBBF24',
  bad: '#F87171',
  none: '#64748B',
}

/** Кольцо индекса 0–100 с цифрой внутри. Подпись — снаружи (aria на кнопке/группе). */
export function IndexRing({ value, zone, size = 42, stroke = 5, className }: {
  value: number | null
  zone: CeoIndexColor
  size?: number
  stroke?: number
  className?: string
}) {
  const r = size / 2 - stroke / 2 - 1
  const c = 2 * Math.PI * r
  // Число и дуга доезжают до нового значения (счётчик), а не прыгают.
  const counted = useCountUp(value ?? 0)
  const shown = value == null ? null : counted
  const v = shown == null ? 0 : Math.max(0, Math.min(100, shown))
  return (
    <span aria-hidden="true" className={clsx('relative inline-flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-surface-200 dark:text-surface-700" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={RING_STROKE[zone]} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <b className={clsx('relative font-bold tabular-nums text-surface-900 dark:text-surface-50', size >= 80 ? 'text-3xl' : 'text-sm')}>
        {shown == null ? '—' : Math.round(shown)}
      </b>
    </span>
  )
}

/** «норма / внимание / отстаю / мало данных» тем же цветом, что в кабинете CEO. */
export function ZoneWord({ zone, className }: { zone: CeoIndexColor; className?: string }) {
  const m = INDEX_META[zone] ?? INDEX_META.none
  return <span className={clsx('text-xs font-semibold', m.text, className)}>{m.label}</span>
}

/** Полоса прогресса 0–100 (без подписи — подпись рядом текстом). Движется через scaleX — без перерисовки вёрстки. */
export function Bar({ pct, color, className, label }: { pct: number; color?: string; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0))
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={clsx('block h-1.5 overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700', className)}
    >
      <span className="block h-full w-full origin-left rounded-full"
        style={{ transform: `scaleX(${v / 100})`, background: color || '#4ADE80', transition: 'transform .6s cubic-bezier(0.22,1,0.36,1)' }} />
    </span>
  )
}

/** Доли в процентах: сервер может прислать 0–1 или 0–100 — приводим к 0–100. */
export function sharesPct(values: number[]): number[] {
  const sum = values.reduce((a, b) => a + (Number(b) || 0), 0)
  const k = sum > 0 && sum <= 1.01 ? 100 : 1
  return values.map(v => Math.round((Number(v) || 0) * k))
}

/** Окончание по роду: g('f', 'опоздал', 'опоздала'). */
export function byGender(gender: 'm' | 'f' | null | undefined, m: string, f: string): string {
  return gender === 'f' ? f : m
}

/**
 * Страницы основателя: маршрут пускает founder по роли, но «Войти как» видно
 * только здесь — говорим сразу и по-человечески (сервер всё равно ответит 403).
 */
export function FounderGate({ children }: { children: ReactNode }) {
  const user = useAuthStore(s => s.user)
  if (!canSeeCeo(user)) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="page-title">Доступно основателю</h1>
          <p className={clsx('text-sm', MUTED)}>
            {user?.impersonator
              ? 'Под чужой учёткой эта страница не открывается. Вернитесь в свой аккаунт.'
              : 'Эту страницу игры видит только основатель.'}
          </p>
          <Link to={user?.impersonator ? '/' : '/game/city'} className={clsx('btn-secondary mt-2 min-h-[44px]', FOCUS)}>
            {user?.impersonator ? 'На главную' : 'Открыть главный город'}
          </Link>
        </section>
      </div>
    )
  }
  return <>{children}</>
}

/** Каркас загрузки: несколько серых блоков нужной высоты. */
export function GameSkeleton({ blocks = [72, 320, 160] }: { blocks?: number[] }) {
  return (
    <div aria-busy="true" aria-label="Загрузка" className="flex flex-col gap-4">
      {blocks.map((h, i) => (
        <div key={i} className="animate-pulse rounded-2xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-800" style={{ height: h }} />
      ))}
    </div>
  )
}

/** Ошибка загрузки: что случилось и кнопка «Повторить». */
export function GameError({ error, fallback, onRetry }: { error: unknown; fallback: string; onRetry: () => void }) {
  const forbidden = (error as any)?.response?.status === 403
  return (
    <div role="alert" className="card flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AlertCircle size={18} className="mt-0.5 shrink-0 text-red-500" aria-hidden="true" />
        <p className="text-sm text-surface-700 dark:text-surface-200">
          {forbidden ? 'Сервер не пустил: страница доступна только основателю.' : `${errorText(error, fallback)} Проверьте связь и попробуйте ещё раз.`}
        </p>
      </div>
      {!forbidden && (
        <button type="button" onClick={onRetry} className={clsx('btn-secondary min-h-[44px] shrink-0', FOCUS)}>
          <RefreshCw size={15} aria-hidden="true" /> Повторить
        </button>
      )}
    </div>
  )
}

export interface PraiseTarget {
  id: string
  name: string
  gender?: 'm' | 'f'
}

const PraiseDialogLazy = lazy(() => import('./PraiseDialog'))

/**
 * Окно «Похвалить» — лениво: модуль окна грузится при первом нажатии и
 * дальше остаётся смонтированным (чтобы работала анимация закрытия).
 */
export function PraiseDialog(props: { target: PraiseTarget | null; onClose: () => void; onSent?: (userId: string) => void }) {
  const used = useRef(false)
  if (props.target) used.current = true
  if (!used.current) return null
  return (
    <Suspense fallback={null}>
      <PraiseDialogLazy {...props} />
    </Suspense>
  )
}

// ─── Плавность (владелец 04.12.2026: «плавно, без лагов») ───────────────
// Хуки — общие, из lib/game/gameMotion.

/** Число со счётчиком: «+68» доезжает от прошлого значения. */
export function CountNumber({ value, prefix = '', className }: { value: number; prefix?: string; className?: string }) {
  const v = useCountUp(value)
  return <span className={clsx('tabular-nums', className)}>{prefix}{Math.round(v)}</span>
}

/** Данные игры: свежие 60 с, при смене — показываем прежние, без мигания. */
export const GAME_QUERY = { staleTime: 60_000, placeholderData: keepPreviousData } as const

/** Заранее подгрузить соседний экран игры при наведении/фокусе на ссылку. */
export function usePrefetch() {
  const qc = useQueryClient()
  return useCallback((queryKey: readonly unknown[], queryFn: () => Promise<unknown>) => {
    const run = () => { void qc.prefetchQuery({ queryKey, queryFn, staleTime: 60_000 }) }
    return { onMouseEnter: run, onFocus: run }
  }, [qc])
}

/**
 * «Своя студия» (Цитадель) одной полосой (v3.1, владелец 05.12.2026): растёт от монет всей команды,
 * без сумм денег и без «узких мест». Сервер с одной валютой шлёт требование 'coins' — берём его;
 * старый сервер (три ресурса) — общий прогресс по самому отстающему требованию, без названий ресурсов.
 */
export function studioOf(c: { level: number; nextLevel: number | null; req: { key: string; have: number | null; need: number | null; pct: number }[] }): {
  pct: number
  /** «120 из 300 монет команды» или «40%». */
  text: string
  done: boolean
} {
  if (c.nextLevel == null) return { pct: 100, text: 'построена', done: true }
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)))
  const coins = c.req.find(r => r.key === 'coins')
  if (coins) {
    const pct = clamp(coins.pct)
    const text = coins.have != null && coins.need != null ? `${coins.have} из ${coins.need} монет команды` : `${pct}%`
    return { pct, text, done: pct >= 100 }
  }
  if (!c.req.length) return { pct: 0, text: '0%', done: false }
  const pct = clamp(Math.min(...c.req.map(r => r.pct)))
  return { pct, text: `${pct}%`, done: pct >= 100 }
}
