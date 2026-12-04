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
// v3.1 (05.12.2026, «под картой ничего»): страница — только карта на весь экран оболочки игры.
// В панели оболочки (actions GameStage) — «Мои цели» (личное развитие основателя: GoalsPanel, цели
// начинаются сразу, отметка каждый день — дом растёт) и «По бизнесам N» (дела основателя по каждому
// бизнесу: его задачи CRM в бизнесе, заявки команды на решение, ходы «куда смотреть»). Денег нет.
// Только имена, без должностей. Пояснения — в подсказках (GameTip).
import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  ArrowRight, BookOpen, Briefcase, CalendarDays, Castle, AlertCircle, Flag, Flame, Hammer, Inbox, MessageCircle, Sprout, Star, Users,
} from 'lucide-react'
import Npc from '@/components/game/art/NpcArt'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { type StageFormat } from '@/components/game/GameStage'
import { gameApi, gameKeys } from '@/services/game.api'
import { ceoApi, ceoKeys } from '@/services/ceo.api'
import { whenLabel } from '@/lib/ceo'
import type { CeoTownView, NpcLook, TeamView, WorldView } from '@/types/game'
import { useAuthStore } from '@/store/auth.store'
import { useGoals } from '@/services/game-goals.api'
import { FOCUS, FounderGate, GAME_QUERY, GameError, GameSkeleton, studioOf, usePrefetch } from './founderKit'
import CeoDesignView, { type CeoPickKind } from './design/ceo/CeoDesignView'
import { autoInstallGameTips } from '@/components/game/GameTip'
import { tip } from '@/lib/game/tips'
import GameSheet from './rewards/GameSheet'
import GoalsPanel from './goals/GoalsPanel'
import './founder.css'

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
      <div className="mx-auto flex w-full max-w-7xl flex-none flex-col gap-4 p-3 sm:p-4">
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
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <GameStage title="Мой день" formats={FORMATS} format="city" onFormat={noFormat}
        actions={<><MyGoalsButton /><BizTodoButton /></>}>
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
    const st = studioOf(c)
    return {
      label: `${c.title}: уровень ${c.level}`,
      body: (
        <PopShell icon={<Castle size={16} aria-hidden="true" />} chip={`ур. ${c.level}`} tone="gold" title={`${c.title} «${c.name}»`}
          sub={c.nextLevel != null ? `Дальше — ур. ${c.nextLevel} «${c.nextName}»` : 'Цитадель построена'}>
          {c.nextLevel != null && (
            <span className="flex flex-col gap-1" {...tip(['Своя студия', 'Растёт от монет всей команды.'])}>
              <span className="text-xs tabular-nums text-surface-300">{st.text}</span>
              <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-white/10">
                <i className="block h-full w-full origin-left rounded-full bg-amber-400" style={{ transform: `scaleX(${st.pct / 100})` }} />
              </span>
            </span>
          )}
          {c.ready && <p className="m-0 text-[13px] text-surface-200" {...tip(['Можно улучшать', 'Улучшить — в главном городе.'])}>Можно улучшать</p>}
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

// ─── Кнопки над картой: «Мои цели» и «По бизнесам» ─────────────────────────

/** «Мои цели»: личное развитие основателя. Число — цели, не отмеченные сегодня. */
function MyGoalsButton() {
  const [open, setOpen] = useState(false)
  const q = useGoals()
  const n = (q.data?.mine ?? []).filter(g => g.status === 'active' && !g.checkedToday).length
  return (
    <>
      <button type="button" className="gfd-chip" data-compact="" data-alert={n ? '' : undefined} onClick={() => setOpen(true)}
        aria-haspopup="dialog" aria-label={n ? `Мои цели: ${n} ждут отметки сегодня` : 'Мои цели'}
        {...tip(['Мои цели', 'Ставите цель и отмечаетесь каждый день — дом цели растёт.'])}>
        <Sprout size={16} aria-hidden="true" style={{ color: '#4ADE80' }} />
        <span className="gfd-label">Мои цели</span>
        {n > 0 && <span className="gfd-n" aria-hidden="true">{n}</span>}
      </button>
      <GameSheet open={open} onClose={() => setOpen(false)} title="Моё развитие" width={480}>
        <div className="gfd"><GoalsPanel isFounder title="Мои цели" /></div>
      </GameSheet>
    </>
  )
}

interface BizTodo { key: string; icon: ReactNode; text: string; href: string; late?: boolean }
interface BizGroup { id: string; name: string; color: string; items: BizTodo[] }

/** Куда ведёт ход «куда смотреть»: город бизнеса, люди с энергией на нуле или свободные. */
function moveHref(m: WorldView['moves'][number]): string {
  if (m.kind === 'energy') return '/game/team?show=lowEnergy'
  if (m.kind === 'free') return '/game/team?show=free'
  if (m.kind === 'overdue' && m.userId) return '/game/team?show=help'
  if (m.townId) return `/game/town/${encodeURIComponent(m.townId)}`
  return '/game/world'
}

const MAX_JOBS = 3

/** Дела основателя по бизнесам — только из GET /game/world: его задачи в бизнесе, заявки, ходы. */
export function bizTodos(w: WorldView, myId: string | null | undefined): { groups: BizGroup[]; total: number } {
  const order = w.portfolio.length ? w.portfolio.map(p => p.townId) : w.towns.map(t => t.id)
  const groups: BizGroup[] = []
  let total = 0
  const team: BizTodo[] = w.moves.filter(m => !m.townId).map((m, i) => ({
    key: `m${i}`, icon: <Users size={15} aria-hidden="true" />, text: m.text, href: moveHref(m),
  }))
  if (team.length) { groups.push({ id: '', name: 'Команда', color: '#94A3B8', items: team }); total += team.length }
  for (const id of order) {
    const town = w.towns.find(t => t.id === id)
    const port = w.portfolio.find(p => p.townId === id)
    const name = town?.name ?? port?.name ?? id
    const href = `/game/town/${encodeURIComponent(id)}`
    const items: BizTodo[] = []
    const reqs = w.requests.filter(r => r.townId === id && r.status === 'pending').length
    if (reqs) items.push({ key: 'req', icon: <Inbox size={15} aria-hidden="true" />, text: `Решить заявки команды: ${reqs}`, href })
    const jobs = myId ? (town?.jobs ?? []).filter(j => j.npc === myId) : []
    jobs.sort((a, b) => Number(b.late) - Number(a.late))
    jobs.slice(0, MAX_JOBS).forEach(j => items.push({
      key: `j${j.id}`, icon: j.late ? <AlertCircle size={15} aria-hidden="true" /> : <Hammer size={15} aria-hidden="true" />,
      text: j.title, href: `/tasks/${j.id}`, late: j.late,
    }))
    if (jobs.length > MAX_JOBS) items.push({ key: 'more', icon: <Briefcase size={15} aria-hidden="true" />, text: `Ещё задач: ${jobs.length - MAX_JOBS}`, href })
    w.moves.filter(m => m.townId === id).forEach((m, i) => items.push({
      key: `m${i}`, icon: <Flag size={15} aria-hidden="true" />, text: m.text, href: moveHref(m),
    }))
    total += items.filter(x => x.key !== 'more').length
    groups.push({ id, name, color: town?.color ?? '#94A3B8', items })
  }
  return { groups, total }
}

/** «По бизнесам N»: что сделать основателю в каждом бизнесе. */
function BizTodoButton() {
  const [open, setOpen] = useState(false)
  const myId = useAuthStore(s => s.user?.id)
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, ...GAME_QUERY })
  const todo = q.data ? bizTodos(q.data, myId) : null
  const n = todo?.total ?? 0
  return (
    <>
      <button type="button" className="gfd-chip" data-compact="" data-alert={n ? '' : undefined} onClick={() => setOpen(true)}
        aria-haspopup="dialog" aria-label={n ? `По бизнесам: ${n} дел` : 'По бизнесам'}
        {...tip(['По бизнесам', 'Ваши задачи, заявки команды и куда смотреть — по каждому бизнесу.'])}>
        <Briefcase size={16} aria-hidden="true" style={{ color: '#7DB3F0' }} />
        <span className="gfd-label">По бизнесам</span>
        {n > 0 && <span className="gfd-n" aria-hidden="true">{n > 99 ? '99+' : n}</span>}
      </button>
      <GameSheet open={open} onClose={() => setOpen(false)} title="Дела по бизнесам" width={460}>
        <div className="gfd" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!todo
            ? (q.isError
              ? <GameError error={q.error} fallback="Не удалось загрузить бизнесы." onRetry={() => q.refetch()} />
              : <p className="gsh-muted" style={{ margin: 0 }} role="status">Загружаем…</p>)
            : todo.groups.length === 0
              ? <p className="gsh-muted" style={{ margin: 0 }}>Бизнесов пока нет</p>
              : (
                <ul className="gfd-list" aria-label="Бизнесы">
                  {todo.groups.map(g => (
                    <li key={g.id || 'team'} className="gfd-card" aria-label={g.name}>
                      <span className="gfd-row">
                        <i className="gfd-dot" aria-hidden="true" style={{ background: g.color, boxShadow: `0 0 0 3px ${g.color}40` }} />
                        <b className="gfd-name" style={{ flex: 1 }}>{g.name}</b>
                        {g.id && (
                          <Link to={`/game/town/${encodeURIComponent(g.id)}`} className="gsh-btn gsh-btn-sm" onClick={() => setOpen(false)}
                            aria-label={`Войти в «${g.name}»`}>Войти<ArrowRight size={14} aria-hidden="true" /></Link>
                        )}
                      </span>
                      {g.items.length === 0
                        ? <span className="gfd-ok">Всё идёт</span>
                        : (
                          <ul className="gfd-list" style={{ gap: 0 }}>
                            {g.items.map(t => (
                              <li key={t.key}>
                                <Link to={t.href} className="gfd-todo" data-late={t.late ? '' : undefined} onClick={() => setOpen(false)}>
                                  <span className="gfd-ico">{t.icon}</span>
                                  <span className="gfd-text" style={{ flex: 1 }}>{t.text}</span>
                                  {t.late && <span className="sr-only"> — просрочено</span>}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                    </li>
                  ))}
                </ul>
              )}
        </div>
      </GameSheet>
    </>
  )
}
