// «Игра» — «Города команды» (/game/team, 04.12.2026, docs/GAME_SPEC.md §0–1, макет
// TeamTowns). Главное (владелец 04.12.2026) — управлять командой и её энергией:
// над каждым персонажем батарейка энергии с причинами и советом, полоска
// распределения по бизнесам (кто разорван между WeBrand и проектами), вверху —
// средняя энергия и кто «на нуле». Плюс мини-остров с «коммуналкой» (свет = ИИ,
// вода = Telegram, дым = смена, сад = без переработок), уровень, серия, рост к
// своей прошлой неделе, опоздания, KPI и зарплата месяца (раскрывается). Справа —
// «Ходы руководителя» из тех же данных. Порядок — как в команде, без рейтинга.
// Проще (владелец 04.12.2026): на виду — энергия команды, фильтры, люди и ходы;
// сводка недели, «Рост недели» и Цитадель — в «Подробнее» (закрыто). Разделы игры —
// подменю «Игры» в боковом меню, на телефоне — вкладки сверху.
import { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  ArrowDown, ArrowRight, ArrowUp, BatteryLow, Briefcase, CalendarDays, Castle, Check, ChevronDown, Clock,
  Droplet, Flame, HelpCircle, Home, Layers, LayoutGrid, Leaf, Lightbulb, Minus, Scale, Star, TrendingUp, UserPlus, Users,
} from 'lucide-react'
import Npc from '@/components/game/Npc'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import Building, { BUILDING_NAMES } from '@/components/game/Building'
import { gameApi, gameKeys } from '@/services/game.api'
import type { AllocationItem, BuildingKind, TeamView } from '@/types/game'
import { useUrlState } from '@/lib/urlState'
import { pluralRu } from '@/lib/goals'
import { money, monthLabel } from '@/pages/finance/finlib'
import {
  APPEAR, Bar, FOCUS, FounderGate, GAME_QUERY, GOLD_TEXT, GameError, GameSkeleton, MUTED, PraiseDialog, byGender, sharesPct,
  usePrefetch, type PraiseTarget,
} from './founderKit'
import { GameTabs, More } from './gameUi'

type Person = TeamView['people'][number]

const FILTERS = [
  { key: 'all', label: 'Все', icon: LayoutGrid },
  { key: 'lowEnergy', label: 'Энергия на нуле', icon: BatteryLow },
  { key: 'help', label: 'Нужна помощь', icon: HelpCircle },
  { key: 'up', label: 'Растут', icon: TrendingUp },
  { key: 'lateToday', label: 'Опоздали сегодня', icon: Clock },
  { key: 'noLight', label: 'Без света', icon: Lightbulb },
  { key: 'free', label: 'Свободны', icon: UserPlus },
] as const
type FilterKey = typeof FILTERS[number]['key']
const FILTER_KEYS = FILTERS.map(f => f.key) as readonly FilterKey[]

/** Дома по роли — какие здания стоят на острове (рисунок, не цифры). */
const ROLE_KINDS: Record<string, BuildingKind[]> = {
  smm_director: ['tower', 'office', 'library'],
  smm_specialist: ['tower', 'library', 'studio'],
  targetologist: ['tower', 'lab', 'office'],
  stories_checker: ['archive', 'library', 'tower'],
  videographer: ['studio', 'workshop', 'tower'],
  video_editor: ['workshop', 'studio', 'library'],
  designer: ['workshop', 'library', 'studio'],
  producer: ['studio', 'office', 'workshop'],
  sales_manager_smm: ['post', 'office', 'bank'],
  sales_manager_dev: ['post', 'office', 'bank'],
  dev_director: ['lab', 'office', 'workshop'],
  pm_dev: ['office', 'lab', 'archive'],
  developer: ['lab', 'workshop', 'office'],
}
const KIND_COLOR: Record<BuildingKind, string> = {
  post: '#60A5FA', office: '#60A5FA', library: '#A78BFA', studio: '#2DD4BF', workshop: '#2DD4BF', tower: '#2DD4BF',
  archive: '#FB7185', crossroad: '#FBBF24', bank: '#4ADE80', lab: '#A78BFA', hall: '#FBBF24',
}

/** «Свободен» — сервер кладёт в free id или имя; понимаем оба. */
function makeIsFree(view: TeamView) {
  const set = new Set(view.free)
  return (p: Person) => set.has(p.id) || set.has(p.name)
}

/** Кому нужна помощь (фильтр): есть просрочки — как в макете. */
const needsHelp = (p: Person) => p.late > 0

/** «На нуле» — уровень low с сервера или имя/id в TeamView.energy.low. */
function makeIsLow(view: TeamView) {
  const set = new Set(view.energy?.low ?? [])
  return (p: Person) => p.energy?.level === 'low' || set.has(p.id) || set.has(p.name)
}

/** Распределение по бизнесам: только доли > 0, по убыванию. */
const allocOf = (p: Person) => (p.allocation ?? []).filter(a => a.share > 0).sort((a, b) => b.share - a.share)

export default function TeamTownsPage() {
  return <FounderGate><TeamTowns /></FounderGate>
}

function TeamTowns() {
  const q = useQuery({ queryKey: gameKeys.team, queryFn: gameApi.team, ...GAME_QUERY })
  const [filter, setFilter] = useUrlState<FilterKey>('show', 'all', FILTER_KEYS)
  const [salaryOpen, setSalaryOpen] = useState<string | null>(null)
  const [praise, setPraise] = useState<PraiseTarget | null>(null)
  // Звёзды, отправленные с этой страницы, — пока сервер не пересчитал.
  const [starred, setStarred] = useState<Record<string, true>>({})
  // Стабильные обработчики — карточки (memo) не перерисовываются от чужих кликов.
  const toggleSalary = useCallback((id: string) => setSalaryOpen(v => (v === id ? null : id)), [])
  const openPraise = useCallback((p: Person) => setPraise({ id: p.id, name: p.name, gender: p.gender }), [])
  const markSent = useCallback((id: string) => setStarred(s => ({ ...s, [id]: true })), [])
  const closePraise = useCallback(() => setPraise(null), [])

  const data = q.data
  const isFree = useMemo(() => (data ? makeIsFree(data) : () => false), [data])
  const isLow = useMemo(() => (data ? makeIsLow(data) : () => false), [data])

  const tests = useMemo<Record<FilterKey, (p: Person) => boolean>>(() => ({
    all: () => true,
    lowEnergy: isLow,
    help: needsHelp,
    up: p => p.trend === 'up',
    lateToday: p => p.crm?.mood === 'late',
    noLight: p => p.util.ai === false,
    free: p => isFree(p),
  }), [isFree, isLow])

  if (!data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <GameTabs />
        <h1 className="page-title">Города команды</h1>
        {q.isPending
          ? <GameSkeleton blocks={[56, 44, 360]} />
          : <GameError error={q.error} fallback="Не удалось загрузить города команды." onRetry={() => q.refetch()} />}
      </div>
    )
  }

  const people = data.people
  const shown = people.filter(tests[filter])

  const upN = people.filter(p => p.trend === 'up').length
  const helpN = people.filter(needsHelp).length
  const xpW = people.reduce((s, p) => s + p.weekXp, 0)
  const xpL = people.reduce((s, p) => s + p.lastWeekXp, 0)
  const dXp = xpW - xpL

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-col gap-3">
        <GameTabs />
        <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
          <h1 className="page-title">Города команды</h1>
          <p className={clsx('text-sm', MUTED)}>Каждый — к себе прошлому, без рейтинга</p>
        </div>
        <TeamEnergy view={data} onShowLow={() => { setFilter('lowEnergy'); setSalaryOpen(null) }} />
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div role="group" aria-label="Показать" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
            {FILTERS.map(f => {
              const on = filter === f.key
              const n = people.filter(tests[f.key]).length
              const Icon = f.icon
              return (
                <button key={f.key} type="button" aria-pressed={on} onClick={() => { setFilter(f.key); setSalaryOpen(null) }}
                  className={clsx(
                    'inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold',
                    on
                      ? 'border-surface-900 bg-surface-900 text-white dark:border-surface-50 dark:bg-surface-50 dark:text-surface-900'
                      : 'border-surface-300 bg-white text-surface-800 hover:border-surface-400 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-100',
                    FOCUS,
                  )}>
                  <Icon size={14} aria-hidden="true" />
                  {f.label}
                  <span className={clsx('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-white/20 dark:bg-surface-900/15' : 'bg-surface-100 dark:bg-surface-700')}>{n}</span>
                </button>
              )
            })}
          </div>

          {shown.length === 0 ? (
            <p className={clsx('card text-sm', MUTED)}>
              {filter === 'help' ? 'Просрочек ни у кого нет — помогать сейчас некому.'
                : filter === 'lateToday' ? 'Сегодня никто не опоздал.'
                  : filter === 'noLight' ? 'Свет горит у всех: ИИ-помощником пользуются все.'
                    : filter === 'free' ? 'Свободных нет — у всех есть задачи.'
                      : filter === 'up' ? 'На этой неделе пока никто не обогнал свою прошлую.'
                        : 'В команде пока никого нет.'}
            </p>
          ) : (
            <ul aria-label="Города сотрудников — порядок как в команде, без рейтинга"
              className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-3">
              {shown.map((p, i) => (
                <PersonCard key={p.id} p={p} index={i} free={isFree(p)} starred={!!starred[p.id]}
                  salaryOpen={salaryOpen === p.id}
                  onSalary={toggleSalary} onPraise={openPraise} />
              ))}
            </ul>
          )}
        </div>

        <aside aria-label="Подсказки основателю" className="flex min-w-0 flex-col gap-3">
          <Moves view={data} isFree={isFree} starred={starred} onPraise={openPraise} />
        </aside>
      </div>

      <More note="неделя команды, рост к себе, Цитадель" bodyClassName="flex flex-col gap-3">
        <ul aria-label="Команда за неделю" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Stat icon={<Users size={15} aria-hidden="true" />} value={people.length} label={pluralRu(people.length, 'человек', 'человека', 'человек')} />
          <Stat icon={<TrendingUp size={15} aria-hidden="true" />} value={upN} label="растут" tone="text-green-700 dark:text-green-400" />
          <Stat icon={<HelpCircle size={15} aria-hidden="true" />} value={helpN} label="нужна помощь" tone={helpN ? 'text-orange-700 dark:text-orange-300' : undefined} />
          <Stat icon={<Star size={15} aria-hidden="true" />} value={xpW} label="опыта за неделю"
            extra={`${dXp >= 0 ? '+' : '−'}${Math.abs(dXp)} к прошлой`} />
        </ul>
        <div className="grid gap-3 md:grid-cols-2">
          <Growth people={people} />
          <CitadelNote view={data} />
        </div>
      </More>

      <PraiseDialog target={praise} onClose={closePraise} onSent={markSent} />
    </div>
  )
}

function Stat({ icon, value, label, extra, tone }: { icon: ReactNode; value: number; label: string; extra?: string; tone?: string }) {
  return (
    <li className="flex min-h-[44px] items-center gap-2 rounded-xl border border-surface-200 bg-white px-3 py-1.5 dark:border-surface-700 dark:bg-surface-800">
      <span className={clsx('shrink-0', tone || MUTED)}>{icon}</span>
      <b className={clsx('text-base tabular-nums', tone || 'text-surface-900 dark:text-surface-50')}>{value}</b>
      <span className={clsx('text-xs', MUTED)}>{label}</span>
      {extra && <span className={clsx('text-xs font-semibold', extra.startsWith('+') ? 'text-green-700 dark:text-green-400' : MUTED)}>{extra}</span>}
    </li>
  )
}

// ─── Карточка человека ──────────────────────────────────────────────────

/** Карточка человека — memo: перерисовывается только когда меняются его данные. */
const PersonCard = memo(function PersonCard({ p, index, free, starred, salaryOpen, onSalary, onPraise }: {
  p: Person
  index: number
  free: boolean
  starred: boolean
  salaryOpen: boolean
  onSalary: (id: string) => void
  onPraise: (p: Person) => void
}) {
  const c = p.crm
  const L = p.level.level
  const salId = `tt-sal-${p.id}`
  const tr = p.trend
  const kpi = c?.kpiPct ?? null
  const lateBits = [
    c ? (c.lateMonth > 0 ? `Опозданий в месяце: ${c.lateMonth}` : 'В этом месяце без опозданий') : null,
    c?.lateNotice ? byGender(p.gender, 'предупредил заранее', 'предупредила заранее') : null,
    c && (c.fined || c.forgiven) ? `штраф ${c.fined} / прощено ${c.forgiven}` : null,
  ].filter(Boolean).join(' · ')
  // Где сейчас по «Сменам» (владелец 04.12.2026): точка и слово, рядом — текст смены.
  const presence = presenceFromCrm(c?.status)

  return (
    <li aria-label={`${p.name}, ${p.level.title}`}
      // Длинный список: браузер не рисует карточки вне экрана.
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 600px' }}
      className={clsx(
        'flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white dark:bg-surface-800',
        starred ? 'border-amber-400/70' : 'border-surface-200 dark:border-surface-700',
      )}>
      <Island p={p} index={index} free={free} starred={starred} />

      <div className="flex flex-col gap-2 px-3 pb-3 pt-2.5">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 truncate text-[15px] font-semibold text-surface-900 dark:text-surface-50">{p.name}</h3>
          <PresenceDot presence={presence} text={c?.statusText} />
          <span className="shrink-0 rounded-md bg-amber-100 px-1.5 text-xs font-bold leading-5 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">ур. {L}</span>
          <span className="flex-1" />
          <span
            title={p.streak > 0 ? `Серия ${p.streak} ${pluralRu(p.streak, 'день', 'дня', 'дней')} без просрочек` : `Серия прервалась, лучшая — ${p.bestStreak} ${pluralRu(p.bestStreak, 'день', 'дня', 'дней')}`}
            className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-xs font-bold leading-[22px]',
              p.streak > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' : 'bg-surface-100 text-surface-600 dark:bg-surface-700 dark:text-surface-300')}>
            <Flame size={13} aria-hidden="true" />
            {p.streak > 0 ? `серия ${p.streak} дн.` : `лучшая ${p.bestStreak}`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="max-w-[55%] shrink-0 truncate text-xs text-surface-700 dark:text-surface-200">{p.level.title}</span>
          <Bar pct={p.level.pct} color="#FBBF24" className="flex-1"
            label={`Уровень ${L}: ${p.level.into} из ${p.level.need} опыта до уровня ${L + 1}`} />
          <span aria-hidden="true" className={clsx('shrink-0 text-xs tabular-nums', MUTED)}>{p.level.into}/{p.level.need}</span>
        </div>

        <EnergyNote p={p} />
        <AllocationBar items={allocOf(p)} />

        <div className="overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700">
          <dl className="grid grid-cols-2 text-xs">
            <div className="flex min-h-[32px] items-center gap-1.5 px-2.5">
              <dt className={MUTED}>Неделя</dt>
              <dd className="flex items-center gap-1">
                <b className="text-sm tabular-nums text-surface-900 dark:text-surface-50">+{p.weekXp}</b>
                {tr === 'up' ? <ArrowUp size={13} aria-hidden="true" className="text-green-600 dark:text-green-400" />
                  : tr === 'down' ? <ArrowDown size={13} aria-hidden="true" className={MUTED} />
                    : <Minus size={13} aria-hidden="true" className={MUTED} />}
                <span className={MUTED}>было {p.lastWeekXp}</span>
                <span className="sr-only">{tr === 'up' ? 'больше прошлой недели' : tr === 'down' ? 'меньше прошлой недели' : 'как прошлая неделя'}</span>
              </dd>
            </div>
            <div className="flex min-h-[32px] items-center gap-1.5 border-l border-surface-200 px-2.5 dark:border-surface-700">
              <dt className={MUTED}>В срок</dt>
              <dd><b className="text-sm tabular-nums text-surface-900 dark:text-surface-50">{p.onTimePct == null ? '—' : `${p.onTimePct}%`}</b></dd>
            </div>
            <div className="flex min-h-[32px] items-center gap-1.5 border-t border-surface-200 px-2.5 dark:border-surface-700">
              <dt className={MUTED}>KPI</dt>
              <dd>
                <b className={clsx('text-sm tabular-nums', kpi == null ? MUTED : kpi >= 85 ? 'text-green-700 dark:text-green-400' : kpi < 70 ? 'text-orange-700 dark:text-orange-300' : 'text-surface-900 dark:text-surface-50')}>
                  {kpi == null ? 'нет оценки' : `${kpi}%`}
                </b>
              </dd>
            </div>
            <div className="flex min-h-[32px] items-center gap-1.5 border-l border-t border-surface-200 px-2.5 dark:border-surface-700">
              <dt className={MUTED}>Просрочки</dt>
              <dd><b className={clsx('text-sm tabular-nums', p.late ? 'text-orange-700 dark:text-orange-300' : 'text-green-700 dark:text-green-400')}>{p.late || 'нет'}</b></dd>
            </div>
          </dl>
          {p.salary ? (
            <button type="button" onClick={() => onSalary(p.id)} aria-expanded={salaryOpen} aria-controls={salId}
              className={clsx('flex min-h-[44px] w-full items-center gap-1.5 border-t border-surface-200 bg-surface-50 px-2.5 text-left text-xs hover:bg-surface-100 dark:border-surface-700 dark:bg-surface-900/40 dark:hover:bg-surface-700/50', FOCUS)}>
              <span className={MUTED}>Зарплата за {monthLabel(p.salary.ym, true)}:</span>
              <span className={MUTED}>к выплате</span>
              <b className="tabular-nums text-surface-900 dark:text-surface-50">{money(p.salary.toPay)}</b>
              <ChevronDown size={14} aria-hidden="true" className={clsx('ml-auto shrink-0 transition-transform', salaryOpen && 'rotate-180')} />
            </button>
          ) : (
            <p className={clsx('border-t border-surface-200 px-2.5 py-2 text-xs dark:border-surface-700', MUTED)}>Зарплата: нет данных</p>
          )}
        </div>

        {p.salary && salaryOpen && (
          <section id={salId} aria-label={`Зарплата: ${p.name}, ${monthLabel(p.salary.ym, true)}`}
            className={clsx(APPEAR, 'rounded-xl border border-surface-200 bg-surface-50 p-2.5 dark:border-surface-700 dark:bg-surface-900/40')}>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[13px]">
              <SalaryRow k="Оклад" v={money(p.salary.salary)} />
              <SalaryRow k="KPI" v={kpi == null ? 'нет оценки' : `${kpi}%`} />
              <SalaryRow k="Бонус" v={money(p.salary.bonus)} />
              <SalaryRow k="Штрафы" v={money(p.salary.fine)} tone={p.salary.fine ? 'text-orange-700 dark:text-orange-300' : undefined} />
              <SalaryRow k="Аванс" v={money(p.salary.advance)} />
              <SalaryRow k="Выплачено" v={money(p.salary.paid)} />
              <SalaryRow k="К выплате" v={money(p.salary.toPay)} strong />
            </dl>
            <p className={clsx('mt-2 text-xs', MUTED)}>
              {c && (c.fined || c.forgiven) ? `По опозданиям: штраф ${c.fined} / прощено ${c.forgiven}. ` : ''}
              Видите только вы и {p.name}. Цифры — из «Финансов», KPI — из модуля KPI. Игра зарплату не меняет.
            </p>
          </section>
        )}

        <ul className="flex flex-col gap-1 text-xs">
          <li className="flex min-w-0 items-center gap-1.5">
            <PresenceDot presence={presence} word />
            <span className="min-w-0 truncate text-surface-800 dark:text-surface-100" title={c?.statusText}>{c?.statusText || 'смены сегодня нет'}</span>
          </li>
          {lateBits && (
            <li className="flex min-w-0 items-center gap-1.5">
              <CalendarDays size={13} aria-hidden="true" className={clsx('shrink-0', MUTED)} />
              <span className="min-w-0 truncate text-surface-700 dark:text-surface-200" title={lateBits}>{lateBits}</span>
            </li>
          )}
          <li className="flex min-w-0 items-center gap-1.5">
            <Home size={13} aria-hidden="true" className={clsx('shrink-0', p.util.offCount ? MUTED : 'text-green-700 dark:text-green-400')} />
            <span className="min-w-0 truncate text-surface-700 dark:text-surface-200" title={p.util.summary}>{capital(p.util.summary)}</span>
          </li>
        </ul>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <button type="button" onClick={() => onPraise(p)} aria-label={`Похвалить: ${p.name}`}
            className={clsx(
              'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border text-[13px] font-semibold',
              starred
                ? 'border-amber-400/70 bg-amber-50 text-amber-800 dark:bg-amber-400/10 dark:text-amber-300'
                : 'border-surface-300 text-surface-800 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700',
              FOCUS,
            )}>
            {starred ? <Check size={15} aria-hidden="true" /> : <Star size={15} aria-hidden="true" />}
            {starred ? 'Звезда отправлена' : 'Похвалить'}
          </button>
          <Link to="/ceo?tab=week" aria-label={`Встреча 1:1 с сотрудником ${p.name} — запланировать в кабинете CEO`}
            title="Запланировать встречу 1:1 — в кабинете CEO"
            className={clsx('inline-flex min-h-[44px] min-w-[52px] items-center justify-center rounded-lg border border-surface-300 px-3 text-[13px] font-semibold text-surface-800 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)}>
            1:1
          </Link>
        </div>
      </div>
    </li>
  )
})

function SalaryRow({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: string }) {
  return (
    <>
      <dt className={clsx(strong ? 'font-semibold text-surface-900 dark:text-surface-50' : MUTED)}>{k}</dt>
      <dd className={clsx('text-right tabular-nums', strong ? 'font-bold text-surface-900 dark:text-surface-50' : tone || 'text-surface-800 dark:text-surface-100')}>{v}</dd>
    </>
  )
}

const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/** Мини-остров: дома по роли, колодец (вода), сад, дым (смена), пожары (просрочки), персонаж. */
function Island({ p, index, free, starred }: { p: Person; index: number; free: boolean; starred: boolean }) {
  const u = p.util
  const mood = p.crm?.mood ?? 'ok'
  const away = mood === 'vacation'
  const absent = mood === 'absent'
  const lit = u.ai === true && !away && !absent
  const L = p.level.level
  const kinds = ROLE_KINDS[p.role] ?? ['office', 'library', 'studio']
  const n = L >= 5 ? 3 : 2
  const slots = n === 3 ? [[54, 10], [92, 0], [130, 12]] : [[62, 8], [118, 8]]
  const top = Math.max(1, Math.min(5, Math.ceil(L / 2)))
  const dry = u.rest === false
  const water = u.tg === true
  const delay = `${(index * 0.31).toFixed(2)}s`
  const summary = [
    u.ai === false ? 'без света' : u.ai ? 'свет горит' : null,
    u.tg === false ? 'без воды' : u.tg ? 'вода есть' : null,
    u.shift === true ? 'дым из трубы — на смене' : u.shift === false ? 'не на смене' : null,
    dry ? (u.weekHours != null ? `сад завял — ${u.weekHours} ч за неделю` : 'сад завял — переработки') : u.rest ? 'сад цветёт' : null,
    p.late ? `${p.late} ${pluralRu(p.late, 'пожар', 'пожара', 'пожаров')} — просрочки` : null,
  ].filter(Boolean).join(', ')

  return (
    <div role="img" aria-label={`Город: ${summary || u.summary}`}
      className="relative h-[96px] shrink-0 overflow-hidden border-b border-surface-200 dark:border-surface-700"
      style={{ background: 'radial-gradient(ellipse 60% 80% at 50% 60%, rgba(70,112,152,.22), transparent 72%), #121A26' }}>
      <div aria-hidden="true" className="absolute left-1/2 top-0 h-[96px] w-[220px] -translate-x-1/2">
        <svg width="220" height="96" viewBox="0 0 220 96" className="absolute inset-0">
          <path d="M20 66 L110 30 L200 66 L110 100 Z" fill="#0F151E" transform="translate(0 4)" />
          <path d="M20 66 L110 30 L200 66 L110 100 Z" fill="#1C2533" stroke="rgba(255,255,255,.10)" />
          {/* колодец: вода = Telegram */}
          <ellipse cx="34" cy="72" rx="9" ry="4.6" fill="#5B6573" />
          <ellipse cx="34" cy="70.6" rx="9" ry="4.6" fill="#7B8594" />
          <ellipse cx="34" cy="70.6" rx="6.2" ry="2.8" fill={water ? '#38BDF8' : '#5A4632'} />
          <path d="M27 70 V61 M41 70 V61 M25 62 L34 57 L43 62" fill="none" stroke={water ? '#3B6E8F' : '#6B5B45'} strokeWidth="1.6" strokeLinecap="round" />
          {/* сад: без переработок — зелёный, больше 45 ч — сухой */}
          {[[176, 70, 6], [188, 64, 5], [166, 78, 5]].map(([x, y, r], k) => (
            <g key={k}>
              <circle cx={x} cy={y} r={r} fill={dry ? '#5C4A2E' : '#1F3B2E'} />
              <circle cx={x - 1.5} cy={y - 2} r={r * 0.55} fill={dry ? '#7A6440' : '#2E5A45'} />
            </g>
          ))}
        </svg>
        {lit && <span className="absolute left-[40px] top-[26px] h-[56px] w-[140px] rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,184,92,.22), transparent)' }} />}
        {slots.map(([x, y], k) => {
          const kind = kinds[k] ?? kinds[0]
          return (
            <span key={k} className="absolute" style={{ left: x - 21 + 8, top: y + 4 }}>
              <Building kind={kind} color={KIND_COLOR[kind]} level={Math.max(1, top - k)} lit={lit} late={false} ready={false}
                night smoke={k === 0 && u.shift === true} chimney={k === 0} size={46} label={BUILDING_NAMES[kind]} />
            </span>
          )
        })}
        {Array.from({ length: Math.min(2, p.late) }).map((_, k) => (
          <svg key={k} width="14" height="18" viewBox="0 0 14 18" className="fire absolute" style={{ left: 150 + k * 16, top: 44 + k * 6 }}>
            <path d="M7 .8C8.6 4.6 12.8 6.6 12.6 11.4 12.4 15.2 10 17.2 7 17.2S1.6 15.4 1.4 12C1.2 8.6 3.8 7.4 4.4 4.4 5.4 6.2 5.9 7 6.6 7.6 6.9 5.4 6.4 3.2 7 .8Z" fill="#FB923C" />
            <path d="M7 7.4c.8 1.9 2.6 2.8 2.5 4.9-.1 1.7-1.2 2.6-2.5 2.6s-2.4-.9-2.5-2.4c-.1-1.6 1-2.3 1.4-3.6.3.7.6 1 .9 1.2.1-.9 0-1.7.2-2.7Z" fill="#FDE68A" />
          </svg>
        ))}
        {!away && (
          <span className="absolute left-[98px] top-[38px]" style={{ opacity: absent ? 0.45 : 1 }}>
            <Npc look={p.look} size={40} bob={!absent} act={mood === 'ok' && u.shift === true} delay={delay} label={p.name} />
          </span>
        )}
        {away && (
          <span className="absolute left-[100px] top-[54px] flex h-5 w-6 items-center justify-center rounded bg-amber-700/80 text-white">
            <Briefcase size={13} />
          </span>
        )}
        {mood === 'late' && p.crm?.lateMin != null && (
          <span className="absolute left-[124px] top-[22px] inline-flex h-5 items-center gap-1 rounded-full bg-orange-400 px-1.5 text-xs font-bold text-orange-950">
            <Clock size={11} />+{p.crm.lateMin} мин
          </span>
        )}
        {p.energy && !away && (
          <span className="absolute left-[118px] top-[14px] -translate-x-1/2">
            <EnergyBattery value={p.energy.value} level={p.energy.level} size={12} />
          </span>
        )}
        {starred && (
          <span className="absolute left-[52px] top-[6px] flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow">
            <Star size={14} fill="currentColor" />
          </span>
        )}
      </div>
      {free && (
        <span className="absolute bottom-1.5 left-2 inline-flex h-5 items-center gap-1 rounded-md bg-green-400 px-1.5 text-xs font-semibold text-green-950">
          <UserPlus size={12} aria-hidden="true" />{byGender(p.gender, 'свободен', 'свободна')}
        </span>
      )}
      {dry && u.weekHours != null && (
        <span className="absolute bottom-1.5 right-2 inline-flex h-5 items-center rounded-md bg-surface-900/80 px-1.5 text-xs font-semibold text-amber-200">
          {u.weekHours} ч
        </span>
      )}
    </div>
  )
}

// ─── Ходы руководителя ──────────────────────────────────────────────────

type Group = 'energy' | 'help' | 'praise' | 'late' | 'util' | 'load'
interface Move {
  key: string
  group: Group
  prio: number
  person?: Person
  icon?: ReactNode
  text: string
  done?: boolean
  doneText?: string
  action: ReactNode
  main?: { title: string; text: string; gain: string; action: ReactNode }
}

const GROUPS: { key: Group; title: string; icon: ReactNode }[] = [
  { key: 'energy', title: 'Энергия команды', icon: <BatteryLow size={14} aria-hidden="true" className="text-red-600 dark:text-red-300" /> },
  { key: 'help', title: 'Кому помочь', icon: <HelpCircle size={14} aria-hidden="true" className="text-orange-600 dark:text-orange-300" /> },
  { key: 'praise', title: 'Кого похвалить', icon: <Star size={14} aria-hidden="true" className={GOLD_TEXT} /> },
  { key: 'late', title: 'Опоздали сегодня', icon: <Clock size={14} aria-hidden="true" className="text-orange-600 dark:text-orange-300" /> },
  { key: 'util', title: 'Коммуналка домов', icon: <Home size={14} aria-hidden="true" className="text-sky-600 dark:text-sky-300" /> },
  { key: 'load', title: 'Кого загрузить', icon: <UserPlus size={14} aria-hidden="true" className="text-green-700 dark:text-green-400" /> },
]

const ACT = clsx('inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-surface-300 px-2.5 text-xs font-semibold text-surface-800 hover:bg-surface-100 lg:min-h-[36px] dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)
const MAIN_ACT = clsx('inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-bold text-amber-950 hover:bg-amber-300', FOCUS)

function Moves({ view, isFree, starred, onPraise }: {
  view: TeamView
  isFree: (p: Person) => boolean
  starred: Record<string, true>
  onPraise: (p: Person) => void
}) {
  // Ходы пересчитываются только при новых данных, отправленной звезде или фильтре свободных.
  const { moves, mainMove } = useMemo(() => {
    const people = view.people
    const moves: Move[] = []
    const days = (n: number) => `${n} ${pluralRu(n, 'день', 'дня', 'дней')}`

    // Энергия (главное, владелец 04.12.2026): сначала «на нуле», потом советы по остальным.
    people
      .filter(p => p.energy && (p.energy.level === 'low' || p.energy.advice))
      .sort((a, b) => (a.energy!.value - b.energy!.value))
      .forEach((p, i) => {
        const e = p.energy!
        const low = e.level === 'low'
        const why = e.reasons.length ? e.reasons.join(', ') : 'нагрузка выше нормы'
        const link = (main: boolean) => (
          <Link to="/tasks" className={main ? MAIN_ACT : ACT} aria-label={`Перераспределить задачи: ${p.name} — откроются задачи`}>
            <Layers size={main ? 16 : 13} aria-hidden="true" />{main ? 'Перераспределить задачи' : 'Задачи'}
          </Link>
        )
        moves.push({
          key: `energy:${p.id}`, group: 'energy', prio: low ? (i === 0 ? 0 : 2 + i) : 30 + i, person: p,
          text: `энергия ${e.value}% — ${e.advice ?? why}`,
          action: link(false),
          main: low ? {
            title: `Энергия на нуле: ${p.name}, ${e.value}%`,
            text: capital(e.advice ? `${why}. Совет: ${e.advice}` : why),
            gain: 'Снимете лишнее — батарейка зарядится, просрочек станет меньше',
            action: link(true),
          } : undefined,
        })
      })

    // Кому помочь: просрочки и прерванные серии.
    people
      .filter(p => p.late > 0 || (p.streak === 0 && p.bestStreak > 0))
      .sort((a, b) => (b.late - a.late) || ((a.trend === 'down' ? 0 : 1) - (b.trend === 'down' ? 0 : 1)))
      .forEach((p, i) => {
        const reason = [
          p.late > 0 ? `${p.late} ${pluralRu(p.late, 'просрочка', 'просрочки', 'просрочек')}` : null,
          p.trend === 'down' ? 'неделя хуже прошлой' : p.streak === 0 && p.bestStreak > 0 ? `серия прервалась, лучшая — ${days(p.bestStreak)}` : null,
        ].filter(Boolean).join(', ')
        const link = (
          <Link to="/ceo?tab=week" className={i === 0 ? MAIN_ACT : ACT} aria-label={`Назначить 1:1: ${p.name}`}>
            <CalendarDays size={i === 0 ? 16 : 13} aria-hidden="true" />{i === 0 ? 'Назначить 1:1' : '1:1'}
          </Link>
        )
        moves.push({
          key: `help:${p.id}`, group: 'help', prio: i === 0 ? 0.5 : 4 + i, person: p, text: `${reason} — 1:1?`, action: link,
          main: { title: `1:1 — ${p.name}`, text: capital(reason), gain: '+20 опыта, когда проведёте встречу', action: link },
        })
      })

    // Кого похвалить: рост к себе и длинные серии, без просрочек.
    people
      .filter(p => p.late === 0 && !isFree(p) && (p.streak >= 7 || p.weekXp > p.lastWeekXp))
      .sort((a, b) => (b.streak - a.streak) || ((b.weekXp - b.lastWeekXp) - (a.weekXp - a.lastWeekXp)))
      .slice(0, 3)
      .forEach((p, k) => {
        const text = p.streak >= 7
          ? `серия ${days(p.streak)}, +${p.weekXp} за неделю`
          : `+${p.weekXp} за неделю — на ${p.weekXp - p.lastWeekXp} больше прошлой`
        moves.push({
          key: `praise:${p.id}`, group: 'praise', prio: k === 0 ? 3 : 12 + k, person: p, text,
          done: !!starred[p.id], doneText: 'звезда отправлена',
          action: (
            <button type="button" onClick={() => onPraise(p)} className={ACT} aria-label={`Похвалить: ${p.name}`}>
              <Star size={13} aria-hidden="true" className={GOLD_TEXT} />Похвалить
            </button>
          ),
          main: {
            title: `Похвалите: ${p.name}`, text: capital(text), gain: 'В городе появится памятная звезда',
            action: (
              <button type="button" onClick={() => onPraise(p)} className={MAIN_ACT} aria-label={`Отправить звезду: ${p.name}`}>
                <Star size={16} aria-hidden="true" />Отправить звезду
              </button>
            ),
          },
        })
      })

    // Опоздали сегодня — данные «Смен»; штраф решает основатель, игра не штрафует.
    people
      .filter(p => p.crm?.mood === 'late')
      .sort((a, b) => (b.crm?.lateMin ?? 0) - (a.crm?.lateMin ?? 0))
      .forEach(p => {
        const c = p.crm!
        const text = [
          `${byGender(p.gender, 'опоздал', 'опоздала')}${c.lateMin != null ? ` на ${c.lateMin} мин` : ''}`,
          `${c.lateMonth} ${pluralRu(c.lateMonth, 'опоздание', 'опоздания', 'опозданий')} в месяце`,
          c.lateNotice ? byGender(p.gender, 'предупредил заранее', 'предупредила заранее') : null,
          c.kpiPct != null ? `KPI ${c.kpiPct}%` : null,
        ].filter(Boolean).join(', ')
        moves.push({
          key: `late:${p.id}`, group: 'late', prio: 90, person: p, text,
          action: (
            <Link to="/employees/activity" className={ACT} aria-label={`Решить по опозданию: ${p.name} — откроется журнал активности`}
              title="Откроется «Активность» с опозданиями. Игра сама не штрафует">
              <Scale size={13} aria-hidden="true" />Решить по опозданию
            </Link>
          ),
        })
      })

    // Коммуналка домов.
    const U = view.utilities
    if (U.noLight.length) {
      const n = U.noLight.length
      const link = (main: boolean) => (
        <Link to="/employee-access" className={main ? MAIN_ACT : ACT} aria-label="Дать доступ к ИИ — откроются доступы сотрудников">
          <Lightbulb size={main ? 16 : 13} aria-hidden="true" />Дать доступ к ИИ
        </Link>
      )
      moves.push({
        key: 'util:light', group: 'util', prio: 2, icon: <Lightbulb size={17} aria-hidden="true" className={GOLD_TEXT} />,
        text: `${n} ${pluralRu(n, 'дом', 'дома', 'домов')} без света — нет ИИ-помощника: ${U.noLight.join(', ')}`,
        action: link(false),
        main: { title: `Включите свет в ${n} ${pluralRu(n, 'доме', 'домах', 'домах')}`, text: `Нет ИИ-помощника: ${U.noLight.join(', ')}`, gain: 'Начнут пользоваться ИИ — дом загорится', action: link(true) },
      })
    }
    if (U.noWater.length) {
      moves.push({
        key: 'util:water', group: 'util', prio: 10, icon: <Droplet size={17} aria-hidden="true" className="text-sky-600 dark:text-sky-300" />,
        text: `Без воды: ${U.noWater.join(', ')} — не привязан Telegram к боту CRM`,
        action: (
          <Link to="/employees" className={ACT} aria-label="Открыть сотрудников — проверить привязку Telegram">
            <Droplet size={13} aria-hidden="true" />Сотрудники
          </Link>
        ),
      })
    }
    if (U.noGarden.length) {
      moves.push({
        key: 'util:garden', group: 'util', prio: 11, icon: <Leaf size={17} aria-hidden="true" className="text-green-700 dark:text-green-400" />,
        text: `Переработки больше 45 ч за неделю: ${U.noGarden.join(', ')} — разгрузить`,
        action: (
          <Link to="/tasks" className={ACT} aria-label="Открыть задачи — разгрузить">
            <Leaf size={13} aria-hidden="true" />Задачи
          </Link>
        ),
      })
    }

    // Кого загрузить: свободные.
    people.filter(isFree).forEach(p => {
      const link = (main: boolean) => (
        <Link to="/tasks" className={main ? MAIN_ACT : ACT} aria-label={`Дать задачу: ${p.name} — откроются задачи`}>
          <UserPlus size={main ? 16 : 13} aria-hidden="true" />Дать задачу
        </Link>
      )
      moves.push({
        key: `load:${p.id}`, group: 'load', prio: 1, person: p,
        text: `${byGender(p.gender, 'свободен', 'свободна')} — задач нет`, action: link(false),
        main: { title: `Дайте задачу: ${p.name}`, text: `${capital(byGender(p.gender, 'свободен', 'свободна'))}, открытых задач нет.`, gain: 'Город оживёт', action: link(true) },
      })
    })

    const mainMove = moves.filter(m => !m.done && m.main).sort((a, b) => a.prio - b.prio)[0] ?? null
    return { moves, mainMove }
  }, [view, isFree, starred, onPraise])
  const prefetch = usePrefetch()
  const groupTitle = (g: Group) => GROUPS.find(x => x.key === g)?.title.toLowerCase() ?? ''

  return (
    <section aria-labelledby="tt-moves-h" className="overflow-hidden rounded-2xl border border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-800">
      <div className="flex items-center gap-2 border-b border-surface-200 bg-surface-50 px-4 py-2.5 dark:border-surface-700 dark:bg-surface-900/40">
        <h2 id="tt-moves-h" className="flex-1 text-sm font-semibold text-surface-900 dark:text-surface-50">Ходы руководителя</h2>
        <Link to="/game/ceo" {...prefetch(gameKeys.ceo, gameApi.ceo)} className={clsx('inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-surface-600 hover:text-surface-900 lg:min-h-[32px] dark:text-surface-300 dark:hover:text-white', FOCUS)}>
          Мой город<ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
      <div className="flex flex-col gap-1 pb-2">
        {mainMove?.main ? (
          <div className="m-3 mb-1 flex flex-col gap-2 rounded-xl border border-amber-400/60 bg-amber-50 p-3 dark:bg-amber-400/10">
            <span className={clsx('inline-flex items-center gap-1.5 text-xs font-semibold', GOLD_TEXT)}>
              <Star size={13} aria-hidden="true" />Главный ход · {groupTitle(mainMove.group)}
            </span>
            <div className="flex items-start gap-2.5">
              <Avatar move={mainMove} size={40} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <b className="text-sm text-surface-900 dark:text-surface-50">{mainMove.main.title}</b>
                <span className="text-[13px] text-surface-700 dark:text-surface-200">{mainMove.main.text}</span>
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400">
              <TrendingUp size={13} aria-hidden="true" />{mainMove.main.gain}
            </span>
            {mainMove.main.action}
          </div>
        ) : (
          <p className="m-3 mb-1 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800 dark:bg-green-400/10 dark:text-green-300">
            Все главные ходы недели сделаны
          </p>
        )}
        {GROUPS.map(g => {
          const rows = moves.filter(m => m.group === g.key && m.key !== mainMove?.key)
          if (!rows.length) return null
          return (
            <div key={g.key}>
              <h3 className="flex items-center gap-1.5 px-4 pb-1 pt-2.5 text-xs font-semibold text-surface-700 dark:text-surface-200">
                {g.icon}<span className="flex-1">{g.title}</span>
                <span className={clsx('tabular-nums', MUTED)}>{moves.filter(m => m.group === g.key).length}</span>
              </h3>
              <ul>
                {rows.map(m => (
                  <li key={m.key} className={clsx('flex items-start gap-2 px-4 py-1.5', m.done && 'opacity-75')}>
                    <Avatar move={m} size={30} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="text-[13px] text-surface-800 dark:text-surface-100">
                        {m.person && <b className="font-semibold">{m.person.name}: </b>}{m.text}
                      </span>
                      {m.done
                        ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400"><Check size={13} aria-hidden="true" />{m.doneText}</span>
                        : <span className="flex flex-wrap gap-1.5">{m.action}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Avatar({ move, size }: { move: Move; size: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-end justify-center overflow-hidden rounded-lg bg-surface-100 dark:bg-surface-700"
      style={{ width: Math.round(size * 0.82), height: size }}>
      {move.person
        ? <Npc look={move.person.look} size={Math.round(size * 0.92)} label={move.person.name} />
        : <span className="flex h-full items-center">{move.icon}</span>}
    </span>
  )
}

/** Рост недели — трое, кто больше всех вырос к СЕБЕ (не к другим). */
function Growth({ people }: { people: Person[] }) {
  const top = people.filter(p => p.weekXp > p.lastWeekXp)
    .sort((a, b) => (b.weekXp - b.lastWeekXp) - (a.weekXp - a.lastWeekXp))
    .slice(0, 3)
  if (!top.length) return null
  return (
    <section aria-labelledby="tt-grow-h" className="overflow-hidden rounded-2xl border border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-800">
      <div className="flex items-center gap-2 border-b border-surface-200 bg-surface-50 px-4 py-2.5 dark:border-surface-700 dark:bg-surface-900/40">
        <h2 id="tt-grow-h" className="flex-1 text-sm font-semibold text-surface-900 dark:text-surface-50">Рост недели — к себе</h2>
        <span className={clsx('text-xs', MUTED)}>к своей прошлой неделе</span>
      </div>
      <ul className="grid grid-cols-3 gap-2 p-3">
        {top.map((p, k) => (
          <li key={p.id} aria-label={`${p.name}: +${p.weekXp - p.lastWeekXp} опыта к своей прошлой неделе (${p.weekXp} против ${p.lastWeekXp})`}
            className="flex min-w-0 flex-col items-center gap-0.5 text-center">
            <span aria-hidden="true"><Npc look={p.look} size={36} bob delay={`${(k * 0.4).toFixed(1)}s`} label={p.name} /></span>
            <b className="w-full truncate text-xs text-surface-900 dark:text-surface-50">{p.name}</b>
            <span className="inline-flex items-center gap-0.5 text-xs font-bold text-green-700 dark:text-green-400"><ArrowUp size={12} aria-hidden="true" />+{p.weekXp - p.lastWeekXp}</span>
            <span className={clsx('text-xs tabular-nums', MUTED)}>{p.weekXp} против {p.lastWeekXp}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Цитадель клана — одной строкой, подробно — в главном городе. */
function CitadelNote({ view }: { view: TeamView }) {
  const c = view.citadel
  return (
    <section aria-labelledby="tt-cit-h" className="flex flex-col gap-1.5 rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-800">
      <h2 id="tt-cit-h" className="flex items-center gap-1.5 text-sm font-semibold text-surface-900 dark:text-surface-50">
        <Castle size={15} aria-hidden="true" className={GOLD_TEXT} />{c.title}: ур. {c.level} «{c.name}»
      </h2>
      {c.nextLevel != null && (
        <p className="text-[13px] text-surface-700 dark:text-surface-200">
          Дальше — ур. {c.nextLevel} «{c.nextName}»{c.bottleneck ? `, узкое место: ${c.bottleneck.toLowerCase()}` : ''}. {c.etaText}
        </p>
      )}
      <Link to="/game/city" className={clsx('inline-flex min-h-[44px] items-center gap-1 text-[13px] font-semibold text-surface-700 hover:text-surface-900 lg:min-h-[32px] dark:text-surface-200 dark:hover:text-white', FOCUS)}>
        Открыть главный город<ArrowRight size={13} aria-hidden="true" />
      </Link>
    </section>
  )
}

// ─── Энергия и распределение по бизнесам ────────────────────────────────

/** Уровень для средней энергии команды (у людей уровень присылает сервер). */
const avgLevel = (v: number): 'high' | 'mid' | 'low' => (v >= 60 ? 'high' : v >= 35 ? 'mid' : 'low')

/** Средняя энергия команды и кто «на нуле» (TeamView.energy). */
function TeamEnergy({ view, onShowLow }: { view: TeamView; onShowLow: () => void }) {
  const e = view.energy
  if (!e) return null
  const nameOf = (x: string) => view.people.find(p => p.id === x)?.name ?? x
  const low = e.low.map(nameOf)
  const avg = Math.round(e.avg)
  return (
    <section aria-label="Энергия команды"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-surface-200 bg-white px-3 py-2 dark:border-surface-700 dark:bg-surface-800">
      <span className="flex items-center gap-2">
        <EnergyBattery value={avg} level={avgLevel(avg)} size={16} label={`Средняя энергия команды ${avg}%`} />
        <span className="text-[13px] text-surface-800 dark:text-surface-100">средняя энергия команды</span>
      </span>
      {low.length > 0 ? (
        <>
          <span className="min-w-0 text-[13px] text-surface-800 dark:text-surface-100">
            <b className="text-red-700 dark:text-red-300">На нуле:</b> {low.join(', ')}
          </span>
          <button type="button" onClick={onShowLow}
            className={clsx('inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-surface-300 px-3 text-xs font-semibold text-surface-800 hover:bg-surface-100 lg:min-h-[32px] dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)}>
            Показать их<ArrowRight size={13} aria-hidden="true" />
          </button>
        </>
      ) : (
        <span className="text-[13px] text-green-700 dark:text-green-400">Никто не на нуле</span>
      )}
      {e.high.length > 0 && (
        <span className={clsx('text-xs', MUTED)}>Полны сил: {e.high.map(nameOf).join(', ')}</span>
      )}
    </section>
  )
}

/** Энергия в карточке: батарейка, почему такая и совет основателю. */
function EnergyNote({ p }: { p: Person }) {
  const e = p.energy
  if (!e) return null
  const c = ENERGY_COLOR[e.level] ?? ENERGY_COLOR.mid
  return (
    <div className={clsx('flex flex-col gap-1 rounded-xl border px-2.5 py-2',
      e.level === 'low' ? 'border-red-400/60 bg-red-50 dark:bg-red-400/10' : 'border-surface-200 dark:border-surface-700')}>
      <span className="flex items-center gap-2">
        <EnergyBattery value={e.value} level={e.level} size={12} />
        <b className="text-xs text-surface-900 dark:text-surface-50">Энергия — {c.word}</b>
      </span>
      {e.reasons.length > 0 && (
        <span className="text-xs text-surface-700 dark:text-surface-200">{capital(e.reasons.join(' · '))}</span>
      )}
      {e.advice && (
        <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">Совет: {e.advice}</span>
      )}
    </div>
  )
}

/** Полоска распределения по бизнесам цветами бизнесов и «работает в N бизнесах». */
function AllocationBar({ items }: { items: AllocationItem[] }) {
  if (!items.length) {
    return <span className={clsx('flex items-center gap-1.5 text-xs', MUTED)}><Layers size={13} aria-hidden="true" />Задач по бизнесам на неделе нет</span>
  }
  const pct = sharesPct(items.map(a => a.share))
  const n = items.length
  const head = n === 1 ? `Работает в одном бизнесе — ${items[0].name}` : `Работает в ${n} ${pluralRu(n, 'бизнесе', 'бизнесах', 'бизнесах')}`
  return (
    <div className="flex flex-col gap-1">
      <span className={clsx('flex items-center gap-1.5 text-xs font-semibold',
        n >= 3 ? 'text-orange-700 dark:text-orange-300' : n === 2 ? 'text-amber-800 dark:text-amber-300' : 'text-surface-800 dark:text-surface-100')}>
        <Layers size={13} aria-hidden="true" />{head}
      </span>
      <span role="img" aria-label={`Распределение по бизнесам: ${items.map((a, i) => `${a.name} ${pct[i]}%`).join(', ')}`}
        className="flex h-2.5 gap-px overflow-hidden rounded-full bg-surface-200 dark:bg-surface-700">
        {items.map((a, i) => <span key={a.townId} className="h-full" style={{ width: `${pct[i]}%`, background: a.color }} />)}
      </span>
      <ul aria-hidden="true" className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs">
        {items.map((a, i) => (
          <li key={a.townId} className="flex items-center gap-1 text-surface-700 dark:text-surface-200">
            <i className="h-2 w-2 rounded-full" style={{ background: a.color }} />{a.name} {pct[i]}%
            <span className={MUTED}>· {a.tasks} {pluralRu(a.tasks, 'задача', 'задачи', 'задач')}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
