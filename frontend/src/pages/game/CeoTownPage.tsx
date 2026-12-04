// «Игра» — «Мой город» основателя (/game/ceo, 04.12.2026, docs/GAME_SPEC.md §1,
// макет CeoTown). Город недели основателя: приоритеты — стройки (строители =
// приоритеты, больше трёх строек нельзя), пожары — срочное от других, дома —
// встречи 1:1, ворота — бизнесы, вдали — Цитадель клана. Сверху — ресурсы,
// уровень, индексы руководителя и развития (раскрываются: из чего сложены),
// «Главный ход» и пятничный баннер «Итоги недели». Все цифры — из /game/ceo,
// индексы и формулы считает сервер (кабинет CEO). «Делегировать» — это
// существующая задача CRM: открываем её, там назначают исполнителя.
// Главная цель владельца (04.12.2026) — видеть сверху все проекты: поэтому
// первым идёт блок «Главные ходы по портфелю» из /game/world и ссылка на карту.
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  AlertTriangle, ArrowRight, BatteryLow, CalendarDays, Castle, Check, ChevronDown, Eye, Flame, Globe2, Hammer, MessageCircle,
  Pause, ScrollText, Star, Target, UserPlus, Users, X,
} from 'lucide-react'
import Npc from '@/components/game/Npc'
import Building from '@/components/game/Building'
import Citadel from '@/components/game/Citadel'
import IsoGround from '@/components/game/IsoGround'
import ResourceBar from '@/components/game/ResourceBar'
import { BOARD_H, BOARD_W, iso } from '@/lib/game/iso'
import useNarrow from '@/hooks/useNarrow'
import { gameApi, gameKeys } from '@/services/game.api'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { whenLabel } from '@/lib/ceo'
import type { BuildingKind, CeoTownView, NpcLook, TeamView, WorldView } from '@/types/game'
import {
  APPEAR, Bar, CountNumber, FOCUS, FounderGate, GAME_QUERY, GOLD_TEXT, GameError, GameSkeleton, IndexRing, MUTED, PAUSABLE,
  ZoneWord, usePauseWhenHidden, usePrefetch, zoneOf,
} from './founderKit'

type Prio = CeoTownView['priorities'][number]
type Fire = CeoTownView['fires'][number]
type OneOnOne = CeoTownView['oneOnOnes'][number]
type IndexView = CeoTownView['leader']

/** Опыт основателя за ходы — правила ТЗ (GAME_SPEC §4); начисляет сервер. */
const XP = { priority: 30, oneOnOne: 20, delegated: 15, recap: 25 } as const

const PRIORITY_RU: Record<string, string> = {
  low: 'низкий', medium: 'средний', high: 'высокий', critical: 'критический', urgent: 'срочный',
}

// ─── Карта: места на земле (координаты земли 1264×740, как в макете) ────
/** Центры строек недели — три строителя на дальнем ряду. */
const P_SLOTS: [number, number][] = [[186, 186], [536, 156], [886, 186]]
const P_KINDS: BuildingKind[] = ['hall', 'tower', 'library']
const P_COLORS = ['#FBBF24', '#2DD4BF', '#A78BFA']
/** Пожары — вокруг площади, в стороне от дорог. */
const F_SLOTS: [number, number][] = [[300, 440], [640, 470], [420, 620], [200, 640], [760, 400]]
/** Дома 1:1 — улица снизу. */
const H_SLOTS: [number, number][] = [[700, 668], [860, 668], [1020, 668], [1180, 668], [1100, 480]]
const PLAZA: [number, number] = [500, 330]
const gateY = (i: number) => 470 - i * 80
/** Видимая часть доски (обрезаем пустую воду по краям). */
const VIEW = { x: 20, y: 0, w: 1330, h: 790 }

const line = (pts: [number, number][]) => 'M ' + pts.map(([x, y]) => { const p = iso(x, y); return `${p.X} ${p.Y}` }).join(' L ') + ' '

/** Нейтральная внешность, если человека нет в кэше команды (рисунок, не данные). */
const NEUTRAL_LOOK: NpcLook = { skin: '#E0AC83', hair: '#3A3F4A', hairStyle: 'short', shirt: '#94A3B8', acc: 'none' }

export default function CeoTownPage() {
  return <FounderGate><CeoTown /></FounderGate>
}

type SelKey = string | null // 'p:<id>' | 'f:<taskId>' | 'h:<taskId>' | 'cit'

function CeoTown() {
  const q = useQuery({ queryKey: gameKeys.ceo, queryFn: gameApi.ceo, ...GAME_QUERY })
  const qc = useQueryClient()
  const prefetch = usePrefetch()
  const [sel, setSel] = useState<SelKey>(null)
  const [openIdx, setOpenIdx] = useState<'leader' | 'growth' | null>(null)
  const narrow = useNarrow(992)

  const data = q.data
  // Внешность людей 1:1 — из кэша «Городов команды», если он уже есть (без лишнего запроса).
  const team = qc.getQueryData<TeamView>(gameKeys.team)
  // Стабильная функция — карта (memo) не перерисовывается от раскрытия индексов и прочего.
  const lookOf = useCallback((userId: string | null): NpcLook | null => team?.people.find(p => p.id === userId)?.look ?? null, [team])

  if (!data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <h1 className="page-title">Мой город</h1>
        {q.isPending
          ? <GameSkeleton blocks={[52, 64, 420]} />
          : <GameError error={q.error} fallback="Не удалось загрузить ваш город." onRetry={() => q.refetch()} />}
      </div>
    )
  }

  const me = data.me
  const lv = me.level
  const moves = mainMoves(data)
  const m0 = moves[0] ?? null
  const selKey: SelKey = sel ?? m0?.sel ?? (data.priorities[0] ? `p:${data.priorities[0].id}` : 'cit')
  const held = data.oneOnOnes.filter(o => o.held).length
  const friday = data.week.isCheckinDay && !data.week.submitted
  const builderFree = Math.max(0, data.builders.total - data.builders.busy)

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-col">
          <h1 className="page-title">Мой город</h1>
          <p className={clsx('text-sm', MUTED)}>{lv.title}, ур. {lv.level} · неделя {data.week.label}</p>
        </div>
        <span className="flex-1" />
        <nav aria-label="Игра" className="flex flex-wrap gap-2">
          <Link to="/game/city" className={clsx('inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-50 px-3 text-[13px] font-semibold text-amber-800 hover:bg-amber-100 dark:bg-amber-400/10 dark:text-amber-300 dark:hover:bg-amber-400/20', FOCUS)}>
            <Castle size={16} aria-hidden="true" />Главный город
          </Link>
          <Link to="/game/team" {...prefetch(gameKeys.team, gameApi.team)} className={clsx('inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-surface-300 px-3 text-[13px] font-semibold text-surface-800 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)}>
            <Users size={16} aria-hidden="true" />Города команды
          </Link>
        </nav>
      </header>

      <PortfolioMoves />

      <ResourceBar
        resources={data.clan.resources}
        builders={{ total: data.builders.total, busy: data.builders.busy, text: builderFree > 0 ? `свободен ${builderFree} — можно взять приоритет` : 'все заняты = приоритеты недели' }}
        nextLevel={data.clan.citadel.nextLevel}
        onOpen={() => setSel('cit')}
        compact={narrow}
      />

      {/* HUD основателя: уровень, индексы, недельные цифры. */}
      <section aria-label="Основатель" className="flex flex-col gap-3 rounded-2xl border border-surface-200 bg-white p-3 dark:border-surface-700 dark:bg-surface-800">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" className="flex h-12 w-11 shrink-0 items-end justify-center overflow-hidden rounded-xl border-2 border-amber-400/60 bg-amber-50 dark:bg-amber-400/10">
              <Npc look={me.look} size={42} label={me.name} />
            </span>
            <span className="flex min-w-[150px] flex-col gap-1">
              <b className="text-[15px] text-surface-900 dark:text-surface-50">{lv.title}, ур. {lv.level}</b>
              <Bar pct={lv.pct} color="#FBBF24" className="w-40" label={`Опыт: ${lv.into} из ${lv.need} до уровня ${lv.level + 1}`} />
              <span className={clsx('text-xs', MUTED)}>
                <b className="font-semibold text-surface-800 dark:text-surface-100">{lv.into} из {lv.need}</b> опыта · до ур. {lv.level + 1} ещё {Math.max(0, lv.need - lv.into)}
              </span>
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <RingButton label="Индекс руководителя" index={data.leader} open={openIdx === 'leader'}
              onToggle={() => setOpenIdx(v => (v === 'leader' ? null : 'leader'))} controls="ct-idx-parts" />
            <RingButton label="Индекс развития" index={data.growth} open={openIdx === 'growth'}
              onToggle={() => setOpenIdx(v => (v === 'growth' ? null : 'growth'))} controls="ct-idx-parts" />
          </div>
          <ul aria-label="Неделя в цифрах" className="flex flex-wrap gap-x-4 gap-y-2">
            <HudStat icon={<Flame size={16} aria-hidden="true" />} value={String(data.fires.length)} label="пожары"
              tone={data.fires.length ? 'text-orange-700 dark:text-orange-300' : 'text-green-700 dark:text-green-400'}
              title="Срочное от других, которое висит на вас. Потушить — делегировать" />
            <HudStat icon={<MessageCircle size={16} aria-hidden="true" />} value={`${held} из ${data.oneOnOnes.length}`} label="встречи 1:1"
              title="Встречи один на один на этой неделе: проведено из запланированных" />
            <HudStat icon={<CalendarDays size={16} aria-hidden="true" />} value={String(data.week.streak)} label="недель с итогами"
              title="Недель подряд, когда вы подводили итоги" />
          </ul>
          <span className="flex-1" />
          <span title="Сравнение с собой, а не с другими" className="flex flex-col items-start lg:items-end">
            <span className={clsx('text-xs', MUTED)}>опыт за неделю</span>
            <span className="text-[13px]">
              <CountNumber value={me.weekXp} prefix="+" className="text-[15px] font-bold text-green-700 dark:text-green-400" />
              <span className={MUTED}> · прошлая +{me.lastWeekXp}</span>
            </span>
          </span>
        </div>
        {openIdx && (
          <IndexParts id="ct-idx-parts" label={openIdx === 'leader' ? 'Индекс руководителя' : 'Индекс развития'}
            index={openIdx === 'leader' ? data.leader : data.growth} onClose={() => setOpenIdx(null)} />
        )}
      </section>

      {/* Главный ход и пятница. */}
      <div className="flex flex-col gap-2 lg:flex-row">
        <section aria-label="Главный ход" className="flex min-w-0 flex-1 flex-col gap-2 rounded-2xl border border-amber-400/50 bg-gradient-to-r from-amber-50 to-white p-3 sm:flex-row sm:items-center dark:from-amber-400/10 dark:to-surface-800">
          <span aria-hidden="true" className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-amber-950 sm:flex">
            {m0?.icon ?? <Star size={20} />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className={clsx('text-xs font-semibold', GOLD_TEXT)}>Главный ход</span>
            {m0?.sel ? (
              <button type="button" onClick={() => setSel(m0.sel!)} className={clsx('text-left text-sm font-semibold text-surface-900 hover:underline dark:text-surface-50', FOCUS)}>
                {m0.text}
              </button>
            ) : (
              <span className="text-sm font-semibold text-surface-900 dark:text-surface-50">
                {m0?.text ?? 'Главные ходы недели сделаны. Час обучения поднимет индекс развития — отметьте его в итогах недели.'}
              </span>
            )}
            {moves.length > 1 && <span className={clsx('truncate text-xs', MUTED)}>Дальше: {moves.slice(1, 4).map(m => m.short).join(' → ')}</span>}
          </span>
          {m0 && (
            <Link to={m0.href} className={clsx('inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 text-sm font-bold text-amber-950 hover:bg-amber-300', FOCUS)}>
              {m0.btn}<ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
        </section>
        {friday && (
          <section aria-label="Итоги недели" className="flex items-center gap-3 rounded-2xl border border-amber-400/60 bg-white p-3 lg:w-[380px] dark:bg-surface-800">
            <ScrollText size={20} aria-hidden="true" className={clsx('shrink-0', GOLD_TEXT)} />
            <span className="flex min-w-0 flex-1 flex-col">
              <b className="text-[13px] text-surface-900 dark:text-surface-50">{isFridayDushanbe() ? 'Сегодня пятница — подведите итоги недели' : 'Сегодня день итогов — подведите итоги недели'}</b>
              <span className={clsx('text-xs', MUTED)}>+{XP.recap} опыта · недель подряд с итогами {data.week.streak} → {data.week.streak + 1}</span>
            </span>
            <Link to="/game/week" {...prefetch(ceoKeys.week('current'), () => ceoApi.week())} className={clsx('inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-amber-400/60 px-3 text-[13px] font-semibold text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-400/10', FOCUS)}>
              Подвести итоги<ArrowRight size={14} aria-hidden="true" />
            </Link>
          </section>
        )}
      </div>

      {/* Карта и карточка выбранного объекта. */}
      <div className="relative flex flex-col gap-3">
        <TownMap data={data} sel={selKey} onSelect={setSel} lookOf={lookOf} narrow={narrow} />
        <div className="xl:absolute xl:right-3 xl:top-3 xl:w-[330px]">
          <div key={selKey ?? 'none'} className={APPEAR}>
            <ObjectCard data={data} sel={selKey} lookOf={lookOf} onClose={sel ? () => setSel(null) : undefined} />
          </div>
        </div>
      </div>

      <section aria-labelledby="ct-gates-h" className="flex flex-col gap-2">
        <h2 id="ct-gates-h" className="text-sm font-semibold text-surface-800 dark:text-surface-100">Ворота в бизнесы</h2>
        {data.towns.length === 0 ? (
          <p className={clsx('text-sm', MUTED)}>Бизнесы ещё не настроены — их можно завести на карте бизнесов.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {data.towns.map(t => (
              <li key={t.id}>
                <Link to={`/game/town/${t.id}`}
                  aria-label={`Город бизнеса «${t.name}», уровень ${t.level}${t.late ? `, просрочек ${t.late}` : ''}`}
                  className={clsx('inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-surface-200 bg-white px-3 text-[13px] hover:bg-surface-50 dark:border-surface-700 dark:bg-surface-800 dark:hover:bg-surface-700', FOCUS)}>
                  <i aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: t.color }} />
                  <span className="font-semibold text-surface-900 dark:text-surface-50">{t.name}</span>
                  <span className={clsx('text-xs tabular-nums', MUTED)}>ур. {t.level}</span>
                  {t.late > 0 && <span className="rounded-md bg-orange-100 px-1.5 text-xs font-bold leading-5 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300">!{t.late}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

// ─── Главные ходы по всему портфелю (WeBrand и проекты) ─────────────────

type PortfolioMove = WorldView['moves'][number]

const MOVE_KIND: Record<PortfolioMove['kind'], { icon: ReactNode; word: string; tone: string }> = {
  attention: { icon: <Eye size={16} aria-hidden="true" />, word: 'нет внимания', tone: 'bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300' },
  energy: { icon: <BatteryLow size={16} aria-hidden="true" />, word: 'энергия', tone: 'bg-red-100 text-red-800 dark:bg-red-400/15 dark:text-red-300' },
  stalled: { icon: <Pause size={16} aria-hidden="true" />, word: 'проект стоит', tone: 'bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300' },
  overdue: { icon: <AlertTriangle size={16} aria-hidden="true" />, word: 'просрочки', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' },
  free: { icon: <UserPlus size={16} aria-hidden="true" />, word: 'свободные люди', tone: 'bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300' },
}

/** Куда ведёт ход: город бизнеса, люди с энергией на нуле или свободные. */
function moveHref(m: PortfolioMove): string {
  if (m.kind === 'energy') return '/game/team?show=lowEnergy'
  if (m.kind === 'free') return '/game/team?show=free'
  if (m.townId) return `/game/town/${m.townId}`
  return '/game/world'
}

function PortfolioMoves() {
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, ...GAME_QUERY })
  const w = q.data
  const colorOf = (townId: string | null) => (townId ? w?.towns.find(t => t.id === townId)?.color : undefined)
  const nameOf = (townId: string | null) => (townId ? w?.portfolio?.find(t => t.townId === townId)?.name ?? w?.towns.find(t => t.id === townId)?.name : undefined)
  return (
    <section aria-labelledby="ct-pm-h" className="flex flex-col gap-2.5 rounded-2xl border border-surface-200 bg-white p-3 dark:border-surface-700 dark:bg-surface-800">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="ct-pm-h" className="flex-1 text-[15px] font-semibold text-surface-900 dark:text-surface-50">Главные ходы по портфелю</h2>
        <Link to="/game/world" className={clsx('inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-surface-900 px-3 text-[13px] font-semibold text-white hover:bg-surface-800 dark:bg-surface-50 dark:text-surface-900 dark:hover:bg-white', FOCUS)}>
          <Globe2 size={16} aria-hidden="true" />Сверху на все проекты
        </Link>
      </div>
      {!w ? (
        q.isPending
          ? <div aria-busy="true" aria-label="Загрузка" className="h-14 animate-pulse rounded-xl bg-surface-100 motion-reduce:animate-none dark:bg-surface-700" />
          : <GameError error={q.error} fallback="Не удалось загрузить портфель." onRetry={() => q.refetch()} />
      ) : (w.moves ?? []).length === 0 ? (
        <p className="text-sm text-green-700 dark:text-green-400">По всем проектам всё движется — срочных ходов нет.</p>
      ) : (
        <ol className="grid gap-2 md:grid-cols-3">
          {(w.moves ?? []).slice(0, 3).map((m, i) => {
            const k = MOVE_KIND[m.kind] ?? MOVE_KIND.attention
            const town = nameOf(m.townId)
            const color = colorOf(m.townId)
            return (
              <li key={`${m.kind}-${m.townId ?? ''}-${m.userId ?? ''}-${i}`}>
                <Link to={moveHref(m)}
                  className={clsx('flex h-full min-h-[64px] items-start gap-2.5 rounded-xl border border-surface-200 p-2.5 hover:bg-surface-50 dark:border-surface-700 dark:hover:bg-surface-700/60', FOCUS)}>
                  <span aria-hidden="true" className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', k.tone)}>{k.icon}</span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className={clsx('flex items-center gap-1.5 text-xs', MUTED)}>
                      <span className="font-semibold">{i + 1}. {k.word}</span>
                      {town && <><i aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: color || '#94A3B8' }} />{town}</>}
                    </span>
                    <span className="text-[13px] font-semibold text-surface-900 dark:text-surface-50">{m.text}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ol>
      )}
      {w && w.investedShare > 0 && (
        <p className={clsx('text-xs', MUTED)}>
          WeBrand отдаёт проектам {sharesPctOne(w.investedShare)}% задач команды за неделю.
        </p>
      )}
    </section>
  )
}

/** Одна доля: 0–1 или 0–100 → проценты. */
const sharesPctOne = (v: number) => Math.round(v <= 1 ? v * 100 : v)

function isFridayDushanbe(): boolean {
  return new Date(Date.now() + 5 * 3600 * 1000).getUTCDay() === 5
}

// ─── Главный ход: что сделать первым (из данных недели) ─────────────────

interface MoveItem { sel: SelKey; icon: ReactNode; short: string; text: string; btn: string; href: string }

function mainMoves(d: CeoTownView): MoveItem[] {
  const out: MoveItem[] = []
  for (const f of d.fires) {
    out.push({
      sel: `f:${f.taskId}`, icon: <Flame size={20} />, short: `пожар «${f.title}»`,
      text: `Потушите пожар «${f.title}»: откройте задачу и назначьте исполнителя — +${XP.delegated} опыта`,
      btn: 'Делегировать', href: `/tasks/${f.taskId}`,
    })
  }
  const open = d.oneOnOnes.filter(o => !o.held).sort((a, b) => a.at.localeCompare(b.at))
  for (const o of open) {
    out.push({
      sel: `h:${o.taskId}`, icon: <MessageCircle size={20} />, short: `1:1 — ${o.name}`,
      text: `Проведите 1:1 — ${o.name}, ${whenLabel(o.at)}: +${XP.oneOnOne} опыта`,
      btn: 'Открыть встречу', href: `/tasks/${o.taskId}`,
    })
  }
  if (d.priorities.length === 0) {
    out.push({
      sel: null, icon: <Target size={20} />, short: 'план недели',
      text: 'Составьте план недели: три приоритета — три стройки города',
      btn: 'Составить план', href: '/ceo?tab=week',
    })
  }
  if (d.week.isCheckinDay && !d.week.submitted) {
    out.push({
      sel: null, icon: <ScrollText size={20} />, short: 'итоги недели',
      text: `Подведите итоги недели — +${XP.recap} опыта и серия итогов ${d.week.streak + 1}`,
      btn: 'Подвести итоги', href: '/game/week',
    })
  }
  return out
}

// ─── HUD ────────────────────────────────────────────────────────────────

function RingButton({ label, index, open, onToggle, controls }: {
  label: string
  index: IndexView
  open: boolean
  onToggle: () => void
  controls: string
}) {
  const zone = zoneOf(index.color, index.value)
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={open ? controls : undefined}
      aria-label={`${label}: ${index.value == null ? 'мало данных' : `${Math.round(index.value)} из 100`}. ${open ? 'Скрыть' : 'Показать'}, из чего сложен`}
      onKeyDown={e => { if (e.key === 'Escape' && open) onToggle() }}
      className={clsx(
        'flex min-h-[54px] items-center gap-2 rounded-xl border pl-1 pr-2.5 text-left',
        open ? 'border-surface-400 bg-surface-100 dark:border-surface-500 dark:bg-surface-700' : 'border-transparent hover:bg-surface-100 dark:hover:bg-surface-700',
        FOCUS,
      )}>
      <IndexRing value={index.value} zone={zone} />
      <span className="flex flex-col">
        <span className="whitespace-nowrap text-[13px] font-semibold text-surface-900 dark:text-surface-50">{label}</span>
        <span className="flex items-center gap-1"><ZoneWord zone={zone} /><ChevronDown size={13} aria-hidden="true" className={clsx(MUTED, 'transition-transform', open && 'rotate-180')} /></span>
      </span>
    </button>
  )
}

function IndexParts({ id, label, index, onClose }: { id: string; label: string; index: IndexView; onClose: () => void }) {
  const zone = zoneOf(index.color, index.value)
  return (
    <div id={id} role="region" aria-label={`${label} — из чего сложен`}
      className={clsx(APPEAR, 'flex flex-col gap-2 rounded-xl border border-surface-200 bg-surface-50 p-3 dark:border-surface-700 dark:bg-surface-900/40')}>
      <div className="flex items-baseline gap-2">
        <b className="flex-1 text-sm text-surface-900 dark:text-surface-50">{label} — из чего сложен</b>
        <b className="text-base tabular-nums text-surface-900 dark:text-surface-50">{index.value == null ? '—' : Math.round(index.value)}</b>
        <ZoneWord zone={zone} />
        <button type="button" onClick={onClose} aria-label="Скрыть расчёт"
          className={clsx('-my-2 flex h-11 w-11 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-surface-700', FOCUS)}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {index.parts.map(p => {
          const pct = p.max ? (p.got / p.max) * 100 : 0
          return (
            <li key={p.key} className="flex flex-col gap-1">
              <span className="flex items-baseline gap-2 text-[13px]">
                <span className="min-w-0 flex-1 text-surface-800 dark:text-surface-100">{p.label}</span>
                <b className="tabular-nums text-surface-900 dark:text-surface-50">{fmt1(p.got)} / {fmt1(p.max)}</b>
              </span>
              <Bar pct={pct} color={pct >= 70 ? '#4ADE80' : pct >= 50 ? '#FBBF24' : '#F87171'} />
              {p.text && <span className={clsx('text-xs', MUTED)}>{p.text}</span>}
            </li>
          )
        })}
      </ul>
      <p className={clsx('text-xs', MUTED)}>
        70 и выше — норма · 50–69 — внимание · ниже 50 — отстаю. Подробно —{' '}
        <Link to="/ceo?tab=week" className={clsx('font-semibold underline underline-offset-2', FOCUS)}>в кабинете CEO</Link>.
      </p>
    </div>
  )
}

const fmt1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('ru-RU')

function HudStat({ icon, value, label, tone, title }: { icon: ReactNode; value: string; label: string; tone?: string; title: string }) {
  return (
    <li title={title} className="flex items-center gap-2">
      <span aria-hidden="true" className={clsx('flex h-8 w-8 items-center justify-center rounded-lg bg-surface-100 dark:bg-surface-700', tone || MUTED)}>{icon}</span>
      <span className="flex flex-col">
        <b className={clsx('text-[15px] tabular-nums leading-tight', tone || 'text-surface-900 dark:text-surface-50')}>{value}</b>
        <span className={clsx('text-xs', MUTED)}>{label}</span>
      </span>
    </li>
  )
}

// ─── Карта ──────────────────────────────────────────────────────────────

/** Ширина контейнера → масштаб доски (на телефоне — прокрутка вбок). */
function useWidth(ref: RefObject<HTMLElement>) {
  const [w, setW] = useState<number>(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const upd = () => setW(el.clientWidth)
    upd()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(upd)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

interface Ent { key: string; depth: number; node: ReactNode }
interface Plaque { key: string; X: number; Y: number; w: number; node: ReactNode }

/** Карта — memo: перерисовывается только от данных, выбора и ширины. */
const TownMap = memo(function TownMap({ data, sel, onSelect, lookOf, narrow }: {
  data: CeoTownView
  sel: SelKey
  onSelect: (k: SelKey) => void
  lookOf: (userId: string | null) => NpcLook | null
  narrow: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const w = useWidth(box)
  const s = w ? Math.max(narrow ? 0.42 : 0.5, Math.min(1, w / VIEW.w)) : 0.8
  // Таблички на карте — только когда доска не мельче 0.7 (иначе налезают друг на друга);
  // тогда объекты — списком под картой (и на телефоне).
  const plaquesOn = !narrow && s >= 0.7
  const scrolled = useRef(false)
  useLayoutEffect(() => {
    // На телефоне доска шире экрана — показываем середину (площадь и стройки).
    const el = box.current
    if (!el || !w || scrolled.current) return
    scrolled.current = true
    const over = VIEW.w * s - w
    if (over > 0) el.scrollLeft = over / 2
  }, [w, s])

  const roads = useMemo(() => {
    const R: [number, number][][] = [
      [PLAZA, [186, 330], [186, 186]], [PLAZA, [536, 330], [536, 156]], [PLAZA, [886, 330], [886, 186]],
      [[186, 330], [40, 330]], [[40, Math.min(150, gateY(Math.max(0, data.towns.length - 1)))], [40, 500]],
      [PLAZA, [500, 610], [1180, 610]],
    ]
    data.towns.slice(0, 5).forEach((_, i) => R.push([[0, gateY(i)], [40, gateY(i)]]))
    return R.map(line).join('')
  }, [data.towns])

  // Карта за краем экрана или вкладка скрыта — анимации стоят (класс game-paused).
  usePauseWhenHidden(box)

  // Объекты карты и таблички — пересчёт только при смене данных или выбора.
  const { ents, plaques } = useMemo(() => {
    const ents: Ent[] = []
    const plaques: Plaque[] = []
    const pick = (k: SelKey) => () => onSelect(k)

    // Стройки недели (приоритеты).
    data.priorities.slice(0, 3).forEach((p, i) => {
      const [gx, gy] = P_SLOTS[i]
      const Q = iso(gx, gy)
      const k = `p:${p.id}`
      const on = sel === k
      const aria = `Приоритет «${p.title}»: ${p.done ? 'построено' : 'строится'}${p.keyResultTitle ? `, работает на «${p.keyResultTitle}»` : ''}`
      ents.push({
        key: k, depth: gx + gy + 132,
        node: (
          <div className="absolute" style={{ left: Q.X - 66, top: Q.Y - 106, width: 132, height: 132 }}>
            {p.done && <span aria-hidden="true" className="bld-glow absolute rounded-full" style={{ left: -30, top: 20, width: 192, height: 120, background: 'radial-gradient(closest-side, rgba(251,191,36,.35), transparent)' }} />}
            <span aria-hidden="true" className="absolute rounded-full" style={{ left: -44, top: 51, width: 220, height: 110, background: 'radial-gradient(closest-side, rgba(255,184,92,.22), transparent)' }} />
            {on && <SelRing style={{ left: -8, top: 69, width: 148, height: 74 }} />}
            <Building kind={P_KINDS[i]} color={P_COLORS[i]} level={p.done ? 4 : 1} lit night size={132} label={aria} />
            {!p.done && <Scaffold delay={-i * 2.1} />}
            <HitArea onClick={pick(k)} style={{ left: 16, top: 4, width: 100, height: 124 }} />
          </div>
        ),
      })
      plaques.push({
        key: k, X: Q.X, Y: Q.Y + 34, w: 170,
        node: (
          <PlaqueBtn on={on} onClick={pick(k)} aria={aria} gold={p.done}>
            <span className="flex items-center gap-1.5">
              <span className={clsx('rounded px-1 text-xs font-bold', p.done ? 'bg-amber-400 text-amber-950' : 'bg-surface-700 text-surface-100')}>{p.done ? '★' : i + 1}</span>
              <b className="line-clamp-2 text-[13px] leading-4 text-surface-50">{p.title}</b>
            </span>
            <span className={clsx('text-xs', p.done ? 'text-amber-300' : 'text-green-300')}>{p.done ? 'построено' : 'строится'}</span>
          </PlaqueBtn>
        ),
      })
    })
    // Свободные строители — пустые участки с табличкой.
    for (let i = data.priorities.length; i < Math.min(3, data.builders.total); i++) {
      const [gx, gy] = P_SLOTS[i]
      const Q = iso(gx, gy)
      ents.push({
        key: `empty:${i}`, depth: gx + gy,
        node: (
          <svg aria-hidden="true" className="absolute" width="120" height="60" viewBox="0 0 120 60" style={{ left: Q.X - 60, top: Q.Y - 30 }}>
            <path d="M4 30 L60 2 L116 30 L60 58 Z" fill="rgba(252,211,77,.07)" stroke="rgba(252,211,77,.6)" strokeDasharray="5 4" />
          </svg>
        ),
      })
    }

    // Пожары.
    data.fires.slice(0, F_SLOTS.length).forEach((f, i) => {
      const [gx, gy] = F_SLOTS[i]
      const Q = iso(gx, gy)
      const k = `f:${f.taskId}`
      const on = sel === k
      const big = f.priority === 'critical' || f.priority === 'urgent'
      const fw = big ? 54 : 44, fh = big ? 68 : 56
      const aria = `Пожар «${f.title}» от ${f.fromName}${f.priority ? `, приоритет ${PRIORITY_RU[f.priority] ?? f.priority}` : ''}`
      ents.push({
        key: k, depth: gx + gy,
        node: (
          <div className="absolute" style={{ left: Q.X - 60, top: Q.Y - 80, width: 120, height: 100 }}>
            {on && <SelRing style={{ left: 14, top: 62, width: 92, height: 40 }} />}
            <span aria-hidden="true" className="absolute rounded-full" style={{ left: 0, top: 52, width: 120, height: 48, background: 'radial-gradient(closest-side, rgba(251,146,60,.42), transparent)' }} />
            <FireArt w={fw} h={fh} style={{ left: 60 - fw / 2, top: 80 - fh + 4 }} />
            <HitArea onClick={pick(k)} style={{ left: 30, top: 6, width: 60, height: 84 }} />
          </div>
        ),
      })
      plaques.push({
        key: k, X: Q.X, Y: Q.Y + 22, w: 176,
        node: (
          <PlaqueBtn on={on} onClick={pick(k)} aria={aria} tone="fire">
            <span className="text-xs font-semibold text-orange-300">Пожар{f.priority ? ` · ${PRIORITY_RU[f.priority] ?? f.priority}` : ''}</span>
            <b className="line-clamp-2 text-[13px] leading-4 text-surface-50">{f.title}</b>
            <span className="text-xs text-slate-300">от {f.fromName}</span>
          </PlaqueBtn>
        ),
      })
    })

    // Дома 1:1.
    data.oneOnOnes.slice(0, H_SLOTS.length).forEach((o, i) => {
      const [gx, gy] = H_SLOTS[i]
      const Q = iso(gx, gy)
      const k = `h:${o.taskId}`
      const on = sel === k
      const look = lookOf(o.userId) ?? NEUTRAL_LOOK
      const aria = `Встреча 1:1 — ${o.name}, ${whenLabel(o.at)}${o.held ? ', проведена' : ''}`
      ents.push({
        key: k, depth: gx + gy,
        node: (
          <div className="absolute" style={{ left: Q.X - 55, top: Q.Y - 64, width: 110, height: 84 }}>
            {on && <SelRing style={{ left: 0, top: 40, width: 100, height: 50 }} />}
            <span aria-hidden="true" className="absolute rounded-full" style={{ left: -10, top: 30, width: 120, height: 60, background: 'radial-gradient(closest-side, rgba(255,184,92,.22), transparent)' }} />
            <span className="absolute" style={{ left: 10, top: 0 }}>
              <Building kind="office" color="#60A5FA" level={2} lit night smoke={!o.held} chimney size={72} label={aria} />
            </span>
            <span className="absolute" style={{ left: 70, top: 30 }}>
              <Npc look={look} size={36} bob={!o.held} label={o.name} />
            </span>
            {o.held && (
              <span aria-hidden="true" className="absolute flex h-5 w-5 items-center justify-center rounded-full bg-green-400 text-green-950" style={{ left: 76, top: 10 }}>
                <Check size={12} />
              </span>
            )}
            <HitArea onClick={pick(k)} style={{ left: 8, top: 4, width: 96, height: 76 }} />
          </div>
        ),
      })
      plaques.push({
        key: k, X: Q.X, Y: Q.Y + 22, w: 150,
        node: (
          <PlaqueBtn on={on} onClick={pick(k)} aria={aria}>
            <b className="truncate text-[13px] text-surface-50">1:1 — {o.name}</b>
            <span className={clsx('text-xs', o.held ? 'text-green-300' : 'text-slate-300')}>{o.held ? 'проведена' : whenLabel(o.at)}</span>
          </PlaqueBtn>
        ),
      })
    })

    // Вы — на площади.
    const PQ = iso(PLAZA[0], PLAZA[1])
    ents.push({
      key: 'me', depth: PLAZA[0] + PLAZA[1],
      node: (
        <span aria-hidden="true" className="absolute" style={{ left: PQ.X - 17, top: PQ.Y - 44 }}>
          <Npc look={data.me.look} size={44} bob label={data.me.name} />
        </span>
      ),
    })

    // Ворота в бизнесы на левом краю (ссылки; доступный список — под картой).
    data.towns.slice(0, 5).forEach((t, i) => {
      const Q = iso(0, gateY(i))
      ents.push({
        key: `g:${t.id}`, depth: gateY(i),
        node: (
          <Link to={`/game/town/${t.id}`} tabIndex={-1} aria-hidden="true" title={`${t.name}, ур. ${t.level}`}
            className="absolute block" style={{ left: Q.X - 22, top: Q.Y - 50, width: 44, height: 56 }}>
            <svg width="44" height="56" viewBox="0 0 44 56" style={{ overflow: 'visible', display: 'block' }}>
              <ellipse cx="22" cy="50" rx="20" ry="5" fill="rgba(0,0,0,.38)" />
              <path d="M5 19 L11 22 L11 50 L5 47 Z M27 19 L33 22 L33 50 L27 47 Z" fill="#9A9282" />
              <path d="M11 22 L15 20 L15 48 L11 50 Z M33 22 L37 20 L37 48 L33 50 Z" fill="#756E61" />
              <path d="M5 19 L9 17 L15 20 L11 22 Z M27 19 L31 17 L37 20 L33 22 Z" fill="#B3AB99" />
              <path d="M8 18 Q21 3 35 18 L35 22 Q21 9 9 22 Z" fill={t.color} />
              <path d="M18 13 L25 13 L25 24 L21.5 21.5 L18 24 Z" fill={t.color} opacity=".85" />
              <circle cx="21.5" cy="8" r="2.2" fill="#FDE68A" />
            </svg>
            <span className="absolute left-1/2 top-[56px] -translate-x-1/2 whitespace-nowrap rounded-md bg-[rgba(30,34,41,.95)] px-1.5 text-xs font-semibold leading-5 text-surface-50">
              {t.name}{t.late > 0 ? ` !${t.late}` : ''}
            </span>
          </Link>
        ),
      })
    })

    ents.sort((a, b) => a.depth - b.depth)
    return { ents, plaques }
  }, [data, sel, onSelect, lookOf])

  const cit = data.clan.citadel
  const citOn = sel === 'cit'
  const citAria = `${cit.title}: ур. ${cit.level} «${cit.name}». ${cit.etaText}`
  const sv = (v: number) => Math.round(v * s)

  return (
    <>
      <div ref={box} className={clsx('relative overflow-x-auto overflow-y-hidden rounded-2xl border border-surface-200 dark:border-surface-700', PAUSABLE)}
        style={{ contain: 'layout paint', background: 'radial-gradient(ellipse 70% 60% at 45% 45%, rgba(70,112,152,.16), transparent 70%), #121A26' }}>
        <div className="relative" style={{ width: sv(VIEW.w), height: sv(VIEW.h) }}>
          {/* Доска в координатах макета; масштаб — целиком. */}
          <div aria-hidden="true" className="absolute" style={{ left: -sv(VIEW.x), top: -sv(VIEW.y), width: BOARD_W, height: BOARD_H, transform: `scale(${s})`, transformOrigin: '0 0' }}>
            <IsoGround roads={roads} night />
            {/* Вид на Цитадель — она в главном городе. */}
            <div className="absolute" style={{ left: 514 - 80, top: -26, width: 160 }}>
              {citOn && <SelRing style={{ left: 10, top: 108, width: 140, height: 50 }} />}
              <span className="block" style={{ opacity: 0.92 }}>
                <Citadel level={cit.level} size={160} night label={citAria} />
              </span>
              <HitArea onClick={() => onSelect('cit')} style={{ left: 10, top: 10, width: 140, height: 140 }} />
            </div>
            {ents.map(e => <div key={e.key} className="contents">{e.node}</div>)}
          </div>

          {/* Таблички — поверх, без масштаба: текст не мельче 12 px. На телефоне — список под картой. */}
          {plaquesOn && (
            <div className="pointer-events-none absolute inset-0">
              {plaques.map(p => (
                <div key={p.key} className="pointer-events-auto absolute" style={{ left: sv(p.X - VIEW.x) - p.w / 2, top: sv(p.Y - VIEW.y), width: p.w }}>
                  {p.node}
                </div>
              ))}
              <div className="pointer-events-auto absolute flex flex-col gap-1" style={{ left: Math.max(8, sv(434 - 70 - VIEW.x) - 230), top: 8, width: 230 }}>
                <button type="button" onClick={() => onSelect('cit')} aria-pressed={citOn} aria-label={`${citAria}. Нажмите — требования улучшения`}
                  className={clsx('flex flex-col items-start gap-0.5 rounded-xl border bg-[rgba(28,32,39,.95)] px-2.5 py-1.5 text-left shadow-lg', citOn ? 'border-sky-300' : 'border-amber-400/60', FOCUS)}>
                  <span className="text-xs font-semibold text-amber-300">Цитадель — в главном городе</span>
                  <span className="text-[13px] font-semibold text-surface-50">Ур. {cit.level} «{cit.name}»{cit.nextLevel != null ? ` → ${cit.nextLevel}` : ''}</span>
                  <span className="text-xs text-slate-300">{cit.bottleneck ? `узкое место: ${cit.bottleneck.toLowerCase()}` : cit.ready ? 'можно улучшать' : cit.etaText}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      {!plaquesOn && <ObjectList data={data} sel={sel} onSelect={onSelect} />}
    </>
  )
})

function SelRing({ style }: { style: CSSProperties }) {
  return <span aria-hidden="true" className="absolute box-border rounded-full border-[3px] border-sky-300 bg-sky-300/15" style={style} />
}

/** Невидимая зона нажатия по рисунку (мышь); с клавиатуры — таблички и список. */
function HitArea({ onClick, style }: { onClick: () => void; style: CSSProperties }) {
  return (
    <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClick}
      className="absolute cursor-pointer rounded-2xl border-0 bg-transparent p-0" style={style} />
  )
}

function PlaqueBtn({ on, onClick, aria, gold, tone, children }: {
  on: boolean
  onClick: () => void
  aria: string
  gold?: boolean
  tone?: 'fire'
  children: ReactNode
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={aria}
      className={clsx(
        'flex w-full flex-col items-center gap-0.5 rounded-xl border bg-[rgba(28,32,39,.95)] px-2 py-1.5 text-center shadow-lg',
        on ? 'border-sky-300' : gold ? 'border-amber-400/60' : tone === 'fire' ? 'border-orange-400/60' : 'border-white/10',
        FOCUS,
      )}>
      {children}
    </button>
  )
}

/** Леса и кран над стройкой (из макета, viewBox 120). */
function Scaffold({ delay }: { delay: number }) {
  return (
    <svg aria-hidden="true" width="132" height="132" viewBox="0 0 120 120" className="absolute left-0 top-0" style={{ overflow: 'visible' }}>
      <path d="M26 95V43 M38 101V49 M50 107V55 M64 114V62 M76 108V56 M88 102V50 M100 96V44" fill="none" stroke="#8A6437" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M24 78 L64 98 L102 79 M24 62 L64 82 L102 63 M24 46 L64 66 L102 47" fill="none" stroke="#C08A4E" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M106 98 V6 M110 98 V6 M106 90 L110 82 L106 74 L110 66 L106 58 L110 50 L106 42 L110 34 L106 26 L110 18 L106 10" fill="none" stroke="#F2B33D" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="102" y="5" width="10" height="8" rx="1.5" fill="#6B4A12" />
      <g className="crane" style={{ transformBox: 'view-box', transformOrigin: '108px 4px', animationDelay: `${delay}s`, willChange: 'transform' }}>
        <path d="M24 4 H124 M30 8 H106 M108 -4 L30 4 M108 -4 L124 4" fill="none" stroke="#F2B33D" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="116" y="4" width="9" height="7" rx="1" fill="#6B4A12" />
        <path d="M44 4 V34" fill="none" stroke="#F3F5F8" strokeWidth=".8" opacity=".7" />
        <rect x="35" y="34" width="18" height="4.5" rx="1" fill="#C08A4E" />
      </g>
    </svg>
  )
}

function FireArt({ w, h, style }: { w: number; h: number; style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" width={w} height={h} viewBox="0 0 48 60" className="absolute" style={{ overflow: 'visible', ...style }}>
      <ellipse cx="24" cy="58" rx="16" ry="3.5" fill="rgba(0,0,0,.42)" />
      <g className="fire"><path d="M24 4 C28 14 40 22 38 38 C37 50 30 57 24 58 C18 57 10 51 10 39 C10 30 15 26 17 18 C19 24 21 27 23 28 C22 20 21 12 24 4 Z" fill="#F97316" /></g>
      <g className="fire" style={{ animationDuration: '.9s', animationDelay: '-.3s' }}><path d="M24 22 C27 31 34 35 33 44 C32 51 28 55 24 55 C20 55 15 51 15 45 C15 39 19 36 20 31 C21 35 22 37 23 38 C23 33 22 28 24 22 Z" fill="#FDE68A" /></g>
    </svg>
  )
}

// ─── Список объектов (телефон) и карточка выбранного ────────────────────

function ObjectList({ data, sel, onSelect }: { data: CeoTownView; sel: SelKey; onSelect: (k: SelKey) => void }) {
  const items: { key: string; label: string; sub: string; icon: ReactNode }[] = [
    ...data.priorities.map((p, i) => ({ key: `p:${p.id}`, label: p.title, sub: p.done ? 'стройка · построено' : `стройка ${i + 1} · строится`, icon: <Hammer size={15} aria-hidden="true" className={GOLD_TEXT} /> })),
    ...data.fires.map(f => ({ key: `f:${f.taskId}`, label: f.title, sub: `пожар · от ${f.fromName}`, icon: <Flame size={15} aria-hidden="true" className="text-orange-600 dark:text-orange-300" /> })),
    ...data.oneOnOnes.map(o => ({ key: `h:${o.taskId}`, label: `1:1 — ${o.name}`, sub: o.held ? 'проведена' : whenLabel(o.at), icon: <MessageCircle size={15} aria-hidden="true" className="text-sky-600 dark:text-sky-300" /> })),
    { key: 'cit', label: `${data.clan.citadel.title}, ур. ${data.clan.citadel.level}`, sub: 'в главном городе', icon: <Castle size={15} aria-hidden="true" className={GOLD_TEXT} /> },
  ]
  return (
    <section aria-label="Что на карте">
      <ul className="flex flex-col gap-1.5">
        {items.map(it => (
          <li key={it.key}>
            <button type="button" onClick={() => onSelect(it.key)} aria-pressed={sel === it.key}
              className={clsx(
                'flex min-h-[48px] w-full items-center gap-2.5 rounded-xl border px-3 py-1.5 text-left',
                sel === it.key ? 'border-sky-400 bg-sky-50 dark:bg-sky-400/10' : 'border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-800',
                FOCUS,
              )}>
              {it.icon}
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-surface-900 dark:text-surface-50">{it.label}</span>
                <span className={clsx('truncate text-xs', MUTED)}>{it.sub}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

const BTN_GOLD = clsx('inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-bold text-amber-950 hover:bg-amber-300', FOCUS)
const BTN_SEC = clsx('inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-surface-300 px-3 text-[13px] font-semibold text-surface-800 hover:bg-surface-100 dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)

function ObjectCard({ data, sel, lookOf, onClose }: {
  data: CeoTownView
  sel: SelKey
  lookOf: (userId: string | null) => NpcLook | null
  onClose?: () => void
}) {
  const [kind, id] = sel === 'cit' ? ['cit', ''] : (sel ?? '').split(/:(.+)/)
  const pIndex = kind === 'p' ? data.priorities.findIndex(p => p.id === id) : -1
  const p: Prio | undefined = pIndex >= 0 ? data.priorities[pIndex] : undefined
  const f: Fire | undefined = kind === 'f' ? data.fires.find(x => x.taskId === id) : undefined
  const o: OneOnOne | undefined = kind === 'h' ? data.oneOnOnes.find(x => x.taskId === id) : undefined
  const cit = data.clan.citadel

  let title = ''
  let body: ReactNode = null
  if (p) {
    title = p.title
    body = (
      <CardShell
        art={<Building kind={P_KINDS[pIndex] ?? 'hall'} color={P_COLORS[pIndex] ?? '#FBBF24'} level={p.done ? 4 : 1} lit night size={72} label={`Стройка «${p.title}»`} />}
        chip={p.done ? 'построено' : 'строится'} chipTone={p.done ? 'gold' : 'ok'} title={p.title}
        sub={p.keyResultTitle ? `Работает на «${p.keyResultTitle}»` : 'Приоритет недели · строитель занят'}
      >
        <p className="text-[13px] text-surface-700 dark:text-surface-200">
          {p.done ? 'Приоритет выполнен — стройка закончена.' : 'Отметить выполнение и поменять приоритет — в кабинете CEO.'}
        </p>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400">
          <Star size={13} aria-hidden="true" />{p.done ? `+${XP.priority} опыта получено` : `+${XP.priority} опыта, когда приоритет выполнен`}
        </span>
        <div className="flex flex-col gap-2">
          <Link to="/ceo?tab=week" className={BTN_GOLD}>Открыть в кабинете CEO<ArrowRight size={15} aria-hidden="true" /></Link>
          {p.taskId && <Link to={`/tasks/${p.taskId}`} className={BTN_SEC}>Открыть задачу приоритета</Link>}
        </div>
      </CardShell>
    )
  } else if (f) {
    title = f.title
    body = (
      <CardShell
        art={<svg aria-hidden="true" width="48" height="60" viewBox="0 0 48 60"><g className="fire"><path d="M24 4 C28 14 40 22 38 38 C37 50 30 57 24 58 C18 57 10 51 10 39 C10 30 15 26 17 18 C19 24 21 27 23 28 C22 20 21 12 24 4 Z" fill="#F97316" /><path d="M24 22 C27 31 34 35 33 44 C32 51 28 55 24 55 C20 55 15 51 15 45 C15 39 19 36 20 31 C21 35 22 37 23 38 C23 33 22 28 24 22 Z" fill="#FDE68A" /></g></svg>}
        chip={`пожар${f.priority ? ` · ${PRIORITY_RU[f.priority] ?? f.priority}` : ''}`} chipTone="fire" title={f.title}
        sub={`от ${f.fromName}`}
      >
        <p className="text-[13px] text-surface-700 dark:text-surface-200">
          Потушить — значит передать. Откройте задачу в CRM и назначьте исполнителя: пожар перестанет висеть на вас.
        </p>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400">
          <Star size={13} aria-hidden="true" />+{XP.delegated} опыта за делегирование · индекс руководителя растёт
        </span>
        <Link to={`/tasks/${f.taskId}`} className={BTN_GOLD} aria-label={`Делегировать: открыть задачу «${f.title}» и назначить исполнителя`}>
          <Flame size={16} aria-hidden="true" />Делегировать
        </Link>
      </CardShell>
    )
  } else if (o) {
    const look = lookOf(o.userId) ?? NEUTRAL_LOOK
    title = `1:1 — ${o.name}`
    body = (
      <CardShell
        art={<Npc look={look} size={64} label={o.name} />}
        chip={o.held ? 'проведена' : 'встреча 1:1'} chipTone={o.held ? 'ok' : 'plain'} title={o.name}
        sub={whenLabel(o.at)}
      >
        <p className="text-[13px] text-surface-700 dark:text-surface-200">
          {o.held ? 'Встреча прошла. Итоги и договорённости — в задаче-встрече.' : 'Встреча один на один из календаря CRM. Детали и повестка — в задаче-встрече.'}
        </p>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 dark:text-green-400">
          <Star size={13} aria-hidden="true" />{o.held ? `+${XP.oneOnOne} опыта получено` : `+${XP.oneOnOne} опыта, когда встреча пройдёт`}
        </span>
        <Link to={`/tasks/${o.taskId}`} className={BTN_GOLD}><MessageCircle size={16} aria-hidden="true" />Открыть встречу</Link>
      </CardShell>
    )
  } else {
    title = cit.title
    body = (
      <CardShell
        art={<Citadel level={cit.level} size={84} night label={`${cit.title}, уровень ${cit.level}`} />}
        chip={`ур. ${cit.level}`} chipTone="gold" title={`${cit.title} «${cit.name}»`}
        sub={cit.nextLevel != null ? `Дальше — ур. ${cit.nextLevel} «${cit.nextName}»` : 'Цитадель построена'}
      >
        {cit.req.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {cit.req.map(r => (
              <li key={r.key} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-surface-800 dark:text-surface-100">{r.name}</span>
                  <span className={clsx('tabular-nums', MUTED)}>{r.pct}% · {r.etaText}</span>
                </span>
                <Bar pct={r.pct} color={r.key === 'gold' ? '#FBBF24' : r.key === 'bricks' ? '#E57A4E' : '#22D3EE'} />
              </li>
            ))}
          </ul>
        )}
        <p className="text-[13px] text-surface-700 dark:text-surface-200">
          {cit.ready ? 'Требования выполнены — улучшить можно в главном городе.' : cit.bottleneck ? `Узкое место — ${cit.bottleneck.toLowerCase()}. ${cit.etaText}` : cit.etaText}
        </p>
        <Link to="/game/city" className={BTN_GOLD}><Castle size={16} aria-hidden="true" />Открыть главный город</Link>
      </CardShell>
    )
  }

  return (
    <section aria-label={`Карточка: ${title}`} className="relative rounded-2xl border border-surface-200 bg-white p-3 shadow-xl dark:border-surface-700 dark:bg-surface-800">
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Закрыть карточку"
          className={clsx('absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-lg text-surface-500 hover:bg-surface-100 dark:text-surface-400 dark:hover:bg-surface-700', FOCUS)}>
          <X size={16} aria-hidden="true" />
        </button>
      )}
      {body}
    </section>
  )
}

function CardShell({ art, chip, chipTone, title, sub, children }: {
  art: ReactNode
  chip: string
  chipTone: 'gold' | 'ok' | 'fire' | 'plain'
  title: string
  sub: string
  children: ReactNode
}) {
  const tone = {
    gold: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
    ok: 'bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-300',
    fire: 'bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300',
    plain: 'bg-surface-100 text-surface-700 dark:bg-surface-700 dark:text-surface-200',
  }[chipTone]
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-start gap-3 pr-10">
        <span aria-hidden="true" className="flex h-[84px] w-[84px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#121A26]">{art}</span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className={clsx('w-fit rounded-md px-1.5 text-xs font-semibold leading-5', tone)}>{chip}</span>
          <h2 className="break-words text-[15px] font-semibold leading-5 text-surface-900 dark:text-surface-50">{title}</h2>
          <span className={clsx('text-xs', MUTED)}>{sub}</span>
        </span>
      </div>
      {children}
    </div>
  )
}
