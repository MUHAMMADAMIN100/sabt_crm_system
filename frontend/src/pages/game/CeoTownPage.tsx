// «Игра» — «Мой день» основателя (/game/ceo, 04.12.2026, docs/GAME_SPEC.md §1). Вид — один в один
// с одобренного владельцем макета (design/ceo/CeoDesignView): стройки = приоритеты недели,
// пожары = срочное от других, дома = встречи 1:1, Ратуша — неделя и итоги, Академия — обучение,
// вдали — Цитадель, слева — ворота в бизнесы; сверху — строители, ресурсы, индексы, «Главный ход».
// Карту двигают и приближают внутри вида (usePanZoom, вид запоминается); весь экран — в GameStage
// (кнопка «На весь экран»).
// Страница отвечает за данные (gameApi.ceo), доступ (только основатель — FounderGate) и окно над
// объектом (GamePopover): стройка — кабинет CEO и задача приоритета, пожар — «Делегировать»
// (задача CRM: там назначают исполнителя), 1:1 — «Провести 1:1», Ратуша — итоги и план недели,
// Академия — обучение в итогах, Цитадель — главный город. Все цифры и индексы считает сервер.
// Главная цель владельца (04.12.2026) — видеть сверху все проекты: над видом — одна строка
// «Команда · Сверху на все проекты · Куда смотреть» (05.12.2026, п.13: ходы портфеля из /game/world —
// в колокольчике, а не тремя карточками). Только имена, без должностей. Пояснения — в подсказках (GameTip).
import { useCallback, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  ArrowRight, BookOpen, CalendarDays, Castle, Flag, Flame, Globe2, Hammer, MessageCircle, Star, Users,
} from 'lucide-react'
import Npc from '@/components/game/art/NpcArt'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { type StageFormat } from '@/components/game/GameStage'
import { gameApi, gameKeys } from '@/services/game.api'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { whenLabel } from '@/lib/ceo'
import type { CeoTownView, NpcLook, TeamView, WorldView } from '@/types/game'
import { FOCUS, FounderGate, GAME_QUERY, GameError, GameSkeleton, usePrefetch } from './founderKit'
import CeoDesignView, { type CeoPickKind } from './design/ceo/CeoDesignView'
import { autoInstallGameTips } from '@/components/game/GameTip'
import { tip } from '@/lib/game/tips'
import { MovesBell, MovesStrip, useMoves, type Move, type MoveAction } from './MovesBell'

// Подсказки игры (п.1): страница не берёт gameUi — ставим слой сами (повторно не ставится).
autoInstallGameTips()

/** Опыт основателя за ходы — правила ТЗ (GAME_SPEC §4); начисляет сервер. */
const XP = { priority: 30, oneOnOne: 20, delegated: 15, recap: 25 } as const

const PRIORITY_RU: Record<string, string> = {
  low: 'низкий', medium: 'средний', high: 'высокий', critical: 'критический', urgent: 'срочный',
}

interface CeoPick { kind: CeoPickKind; id: string }
type Prefetch = ReturnType<typeof usePrefetch>

/** Формат у «Моего дня» один — «Город»; переключателя нет, только «На весь экран». */
const FORMATS: StageFormat[] = ['city']
const noFormat = () => undefined

export default function CeoTownPage() {
  return <FounderGate><CeoTown /></FounderGate>
}

function CeoTown() {
  const q = useQuery({ queryKey: gameKeys.ceo, queryFn: gameApi.ceo, ...GAME_QUERY })
  const qc = useQueryClient()
  const prefetch = usePrefetch()
  const pop = useGamePopover<CeoPick>()
  const { toggle: popToggle } = pop
  // useCallback обязателен: сцена и вид под React.memo.
  const onPick = useCallback((kind: CeoPickKind, id: string, el: HTMLElement) => popToggle(el, { kind, id }), [popToggle])
  // Внешность людей 1:1 — из кэша «Команды», если он уже есть (без лишнего запроса). Сервер пока
  // шлёт userId: null — ищем и по имени; нет в кэше — вид рисует человека по имени.
  const team = qc.getQueryData<TeamView>(gameKeys.team)
  const lookOf = useCallback((userId: string | null, name: string): NpcLook | null => {
    const people = team?.people
    if (!people) return null
    return (userId ? people.find(p => p.id === userId) : undefined)?.look ?? people.find(p => p.name === name)?.look ?? null
  }, [team])

  const data = q.data
  if (!data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <h1 className="page-title">Мой день</h1>
        {q.isPending
          ? <GameSkeleton blocks={[52, 64, 420]} />
          : <GameError error={q.error} fallback="Не удалось загрузить ваш день." onRetry={() => q.refetch()} />}
      </div>
    )
  }

  const pick = pop.pop?.data ?? null
  const shown = pick ? ceoPop(data, pick, prefetch) : null
  // Подсветка на карте: дом, а для человека у дома 1:1 — его дом.
  const selectedId = !pick ? null : pick.kind === 'house' ? pick.id : (() => {
    const o = findOneOnOne(data, pick.id)
    return o ? `h:${o.taskId}` : null
  })()

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <PortfolioMoves prefetch={prefetch} />
      <GameStage title="Мой день" formats={FORMATS} format="city" onFormat={noFormat}>
        <CeoDesignView data={data} onPick={onPick} lookOf={lookOf} selectedId={selectedId} />
      </GameStage>
      {pop.pop && shown && (
        <GamePopover anchor={pop.pop.el} onClose={pop.close} label={shown.label} width={292}>
          {shown.body}
        </GamePopover>
      )}
    </div>
  )
}

// ─── Окно над объектом: что раньше было карточкой выбранного под картой ─────

const BTN = clsx('inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold lg:min-h-[36px]', FOCUS)
const BTN_MAIN = clsx(BTN, 'bg-amber-400 font-bold text-amber-950 hover:bg-amber-300')
const BTN_SEC = clsx(BTN, 'border border-surface-600 text-surface-100 hover:bg-surface-700')

const findOneOnOne = (d: CeoTownView, id: string) => d.oneOnOnes.find(o => o.userId === id) ?? d.oneOnOnes.find(o => o.taskId === id)

/** id дома: 'p:<id>' | 'f:<taskId>' | 'h:<taskId>' | 'hall' | 'acad' | 'cit'. */
function splitKey(id: string): [string, string] {
  const i = id.indexOf(':')
  return i < 0 ? [id, ''] : [id.slice(0, i), id.slice(i + 1)]
}

function ceoPop(d: CeoTownView, pick: CeoPick, prefetch: Prefetch): { label: string; body: ReactNode } | null {
  if (pick.kind === 'npc') {
    const o = findOneOnOne(d, pick.id)
    return o ? { label: `Встреча 1:1 — ${o.name}`, body: <OneOnOnePop o={o} prefetch={prefetch} /> } : null
  }
  const [kind, rest] = splitKey(pick.id)
  if (kind === 'p') {
    const p = d.priorities.find(x => x.id === rest)
    if (!p) return null
    return {
      label: `Стройка: ${p.title}`,
      body: (
        <PopShell icon={<Hammer size={16} aria-hidden="true" />} chip={p.done ? 'построено' : 'строится'} tone={p.done ? 'gold' : 'ok'} title={p.title}
          sub={p.keyResultTitle ? `Компас: ${p.keyResultTitle}` : 'Приоритет недели'}>
          <Gain text={p.done ? `+${XP.priority} опыта получено` : `+${XP.priority} опыта`} />
          <Link to="/ceo?tab=week" className={BTN_MAIN} {...tip(['Кабинет CEO', 'Отметить выполнение и поменять приоритет.'])}>Кабинет CEO<ArrowRight size={15} aria-hidden="true" /></Link>
          {p.taskId && <Link to={`/tasks/${p.taskId}`} className={BTN_SEC}>Задача приоритета</Link>}
        </PopShell>
      ),
    }
  }
  if (kind === 'f') {
    const f = d.fires.find(x => x.taskId === rest)
    if (!f) return null
    const prio = f.priority ? PRIORITY_RU[f.priority] ?? f.priority : ''
    return {
      label: `Пожар: ${f.title}`,
      body: (
        <PopShell icon={<Flame size={16} aria-hidden="true" />} chip={`пожар${prio ? ` · ${prio}` : ''}`} tone="fire" title={f.title}
          sub={f.fromName ? `от ${f.fromName} · висит на вас` : 'висит на вас'}>
          <Gain text={`+${XP.delegated} опыта`} />
          <Link to={`/tasks/${f.taskId}`} className={BTN_MAIN} aria-label={`Делегировать: открыть задачу «${f.title}» и назначить исполнителя`}
            {...tip(['Делегировать', 'Назначьте исполнителя — пожар перестанет висеть на вас. Индекс руководителя растёт.'])}>
            <Flame size={16} aria-hidden="true" />Делегировать
          </Link>
        </PopShell>
      ),
    }
  }
  if (kind === 'h') {
    const o = d.oneOnOnes.find(x => x.taskId === rest)
    return o ? { label: `Встреча 1:1 — ${o.name}`, body: <OneOnOnePop o={o} prefetch={prefetch} /> } : null
  }
  if (kind === 'hall') {
    const w = d.week
    const noPlan = d.priorities.length === 0
    return {
      label: `Ратуша: неделя ${w.label}`,
      body: (
        <PopShell icon={<Flag size={16} aria-hidden="true" />} chip={w.submitted ? 'итоги подведены' : w.isCheckinDay ? 'день итогов' : 'неделя идёт'}
          tone={w.submitted ? 'ok' : 'gold'} title={`Неделя ${w.label}`}
          sub={`Серия итогов: ${w.streak}`}>
          {noPlan && <p className="m-0 text-[13px] text-surface-200" {...tip(['План недели', 'Три приоритета — три стройки города.'])}>Плана недели нет</p>}
          {!noPlan && !w.submitted && <Gain text={`+${XP.recap} опыта`} />}
          <Link to="/game/week" {...prefetch(ceoKeys.week('current'), () => ceoApi.week())} className={noPlan ? BTN_SEC : BTN_MAIN}>
            Итоги недели<ArrowRight size={15} aria-hidden="true" />
          </Link>
          <Link to="/ceo?tab=week" className={noPlan ? BTN_MAIN : BTN_SEC}>
            <CalendarDays size={15} aria-hidden="true" />{noPlan ? 'Составить план' : 'План недели'}
          </Link>
        </PopShell>
      ),
    }
  }
  if (kind === 'acad') {
    const lp = d.growth.parts.find(x => x.key === 'learningHours') ?? null
    return {
      label: 'Академия: обучение',
      body: (
        <PopShell icon={<BookOpen size={16} aria-hidden="true" />} chip="обучение" tone="plain" title="Академия"
          sub={lp ? `Часы обучения: ${lp.text}` : 'Часы обучения'}>
          <Link to="/game/week" {...prefetch(ceoKeys.week('current'), () => ceoApi.week())} className={BTN_MAIN}
            {...tip(['Академия', 'Час обучения поднимает индекс развития.'])}>
            Отметить в итогах недели<ArrowRight size={15} aria-hidden="true" />
          </Link>
        </PopShell>
      ),
    }
  }
  if (kind === 'cit') {
    const c = d.clan.citadel
    return {
      label: `${c.title}: уровень ${c.level}`,
      body: (
        <PopShell icon={<Castle size={16} aria-hidden="true" />} chip={`ур. ${c.level}`} tone="gold" title={`${c.title} «${c.name}»`}
          sub={c.nextLevel != null ? `Дальше — ур. ${c.nextLevel} «${c.nextName}»` : 'Цитадель построена'}>
          {c.req.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {c.req.map(r => (
                <li key={r.key} className="flex flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-surface-100">{r.name}</span>
                    <span className="tabular-nums text-surface-300">{r.pct}% · {r.etaText}</span>
                  </span>
                  <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-white/10">
                    <i className="block h-full w-full origin-left rounded-full"
                      style={{ background: r.key === 'gold' ? '#FBBF24' : r.key === 'bricks' ? '#E57A4E' : '#A78BFA', transform: `scaleX(${Math.max(0, Math.min(100, r.pct)) / 100})` }} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 text-[13px] text-surface-200" {...tip(c.ready ? ['Можно улучшать', 'Улучшить — в главном городе.'] : 'level.citadel')}>
            {c.ready ? 'Можно улучшать' : c.bottleneck ? `Узкое место: ${c.bottleneck.toLowerCase()}` : c.etaText}
          </p>
          <Link to="/game/city" className={BTN_MAIN}><Castle size={16} aria-hidden="true" />Главный город</Link>
        </PopShell>
      ),
    }
  }
  return null
}

function OneOnOnePop({ o, prefetch }: { o: CeoTownView['oneOnOnes'][number]; prefetch: Prefetch }) {
  return (
    <PopShell icon={<MessageCircle size={16} aria-hidden="true" />} chip={o.held ? 'проведена' : 'встреча 1:1'} tone={o.held ? 'ok' : 'gold'} title={o.name}
      sub={whenLabel(o.at) || 'на этой неделе'}>
      <Gain text={o.held ? `+${XP.oneOnOne} опыта получено` : `+${XP.oneOnOne} опыта`} />
      <Link to={`/tasks/${o.taskId}`} className={o.held ? BTN_SEC : BTN_MAIN}
        {...tip(['Встреча 1:1', o.held ? 'Итоги и договорённости — в задаче-встрече.' : 'Из календаря CRM. Повестка — в задаче-встрече.'])}>
        <MessageCircle size={16} aria-hidden="true" />{o.held ? 'Открыть встречу' : 'Провести 1:1'}
      </Link>
      <div className="grid grid-cols-2 gap-1.5">
        <Link to="/ceo?tab=week" className={BTN_SEC}>Кабинет CEO</Link>
        <Link to="/game/team" {...prefetch(gameKeys.team, gameApi.team)} className={BTN_SEC}><Users size={15} aria-hidden="true" />Команда</Link>
      </div>
    </PopShell>
  )
}

function PopShell({ icon, chip, tone, title, sub, children }: {
  icon: ReactNode
  chip: string
  tone: 'gold' | 'ok' | 'fire' | 'plain'
  title: string
  sub: string
  children: ReactNode
}) {
  const t = {
    gold: 'bg-amber-400/15 text-amber-300',
    ok: 'bg-green-400/15 text-green-300',
    fire: 'bg-orange-400/15 text-orange-300',
    plain: 'bg-surface-700 text-surface-200',
  }[tone]
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-start gap-2">
        <span aria-hidden="true" className={clsx('flex h-8 w-8 flex-none items-center justify-center rounded-lg', t)}>{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={clsx('w-fit rounded-md px-1.5 text-xs font-semibold leading-5', t)}>{chip}</span>
          <b className="break-words text-[15px] font-semibold leading-5 text-surface-50">{title}</b>
          <span className="text-xs text-surface-300">{sub}</span>
        </span>
      </div>
      {children}
    </div>
  )
}

function Gain({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-300">
      <Star size={13} aria-hidden="true" />{text}
    </span>
  )
}

// ─── Главные ходы по всему портфелю (WeBrand и проекты) — колокольчик ─────────────────

/** Куда ведёт ход: город бизнеса, люди с энергией на нуле или свободные. */
function moveHref(m: Move): string {
  if (m.kind === 'energy') return '/game/team?show=lowEnergy'
  if (m.kind === 'free') return '/game/team?show=free'
  if (m.kind === 'overdue' && m.userId) return '/game/team?show=help'
  if (m.townId) return `/game/town/${m.townId}`
  return '/game/world'
}

/** Одна доля: 0–1 или 0–100 → проценты. */
const sharesPctOne = (v: number) => Math.round(v <= 1 ? v * 100 : v)

const NO_MOVES: Move[] = []

function PortfolioMoves({ prefetch }: { prefetch: Prefetch }) {
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, ...GAME_QUERY })
  const w = q.data
  const s = useMoves(w?.moves ?? NO_MOVES)
  const action = (m: Move): MoveAction => ({
    href: moveHref(m),
    color: m.townId ? w?.towns.find(t => t.id === m.townId)?.color : undefined,
    canGive: false,
  })
  const invested = w && w.investedShare > 0 ? sharesPctOne(w.investedShare) : null
  return (
    <section aria-label="Все проекты" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link to="/game/team" {...prefetch(gameKeys.team, gameApi.team)} className={clsx('inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-surface-300 px-3 text-[13px] font-semibold text-surface-800 hover:bg-surface-100 lg:min-h-[36px] dark:border-surface-600 dark:text-surface-100 dark:hover:bg-surface-700', FOCUS)}>
          <Users size={16} aria-hidden="true" />Команда
        </Link>
        <Link to="/game/world"
          {...tip(invested != null
            ? ['Все проекты', `Карта бизнесов сверху. WeBrand отдаёт проектам ${invested}% задач команды за неделю.`]
            : ['Все проекты', 'Карта бизнесов сверху: куда движется каждый.'])}
          className={clsx('inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-surface-900 px-3 text-[13px] font-semibold text-white hover:bg-surface-800 lg:min-h-[36px] dark:bg-surface-50 dark:text-surface-900 dark:hover:bg-white', FOCUS)}>
          <Globe2 size={16} aria-hidden="true" />Сверху на все проекты
        </Link>
        {w && <MovesBell s={s} action={action} />}
      </div>
      <MovesStrip s={s} action={action} />
    </section>
  )
}
