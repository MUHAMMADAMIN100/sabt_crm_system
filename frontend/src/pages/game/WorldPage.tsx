// «Бизнесы» /game/world (04.12.2026, docs/GAME_SPEC.md §1, §5) — только основателю.
// Главный экран основателя «сверху» (поправка владельца 04.12.2026: «Samad, Sabt, Namo —
// проекты; WeBrand — основной, приносит деньги. Главная задача — чтобы моё внимание
// уделялось всем проектам, я явно видел сверху, куда всё двигается и как, и лучше управлял
// командой и её энергией»).
//
// Проще (владелец 04.12.2026): сверху — кто на работе одной строкой и «Куда смотреть»
// (до трёх ходов, у каждого кнопка к делу и «Дать задачу» — окно «Закрепить»); ниже —
// сцена «Схема / Город / Список» с полным экраном (GameStage); всё остальное (доли внимания
// с целями, сколько WeBrand отдаёт проектам, энергия, путь стартапа, помощь, улучшения,
// свободные) — в «Подробнее» (закрыто). Только имена людей.
//
// «Город» — экран по одобренному макету World.dc.html один в один (design/world, 04.12.2026):
// полоса «Мои бизнесы» со счётчиками и ресурсами клана, карта (столица с районами и Цитаделью,
// острова, мосты, паром; своё перемещение и зум — usePanZoom внутри вида), панель «Выбранный
// бизнес». Это формат по умолчанию; кто уже выбрал «Схему» или «Список», остаётся на своём.
// Нажатие по острову или району выбирает бизнес в панели; по объекту — маленькое окно над ним
// (GamePopover, как в городе бизнеса); двойной щелчок и кнопки панели — вход в город.
import { Suspense, lazy, useCallback, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  AlertTriangle, BatteryLow, ChevronRight, Eye, PauseCircle, User, UserPlus,
} from 'lucide-react'
import PresenceDot, { presenceSummary } from '@/components/game/PresenceDot'
import GameStage, { useStageFormat, type StageFormat } from '@/components/game/GameStage'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import type { GameAssignBody } from '@/services/game.api'
import type { AssignDraft } from './town/AssignDialog'
import { WorldList, WorldSchema } from './WorldViews'
import { GameTabs, More, errorText } from './gameUi'
import { RequestsButton } from './RequestsInbox'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { gameApi, gameKeys } from '@/services/game.api'
import type { CityView, WorldView } from '@/types/game'
import Npc from '@/components/game/Npc'
import { GameError, GameSkeleton } from './founderKit'
import { calcWorld, type TownCalc } from './town/townCalc'
import { num, plural, townShortName } from './town/townLib'
import { AttentionRing, MomentumLine, TeamEnergy, attentionWarn, monthOf, somoni } from './town/portfolioUi'
import { ScaleBar, useGameNavigate } from './town/townUi'
import { CountUp } from '@/lib/game/gameMotion'
import { useTownDraft } from './town/draftStore'
import WorldDesignView, { CAPITAL_ID, parseBuildingKey, type PickKind } from './design/world/WorldDesignView'
import './town/town.css'

// Окно «Закрепить» нужно только по кнопке «Дать задачу» — грузим по требованию.
const AssignDialog = lazy(() => import('./town/AssignDialog'))

/** Форматы сцены: «Схема / Город / Список»; по умолчанию — «Город» (макет World). */
const FORMATS: StageFormat[] = ['schema', 'city', 'list']

export default function WorldPage() {
  const user = useAuthStore(s => s.user)
  const allowed = canSeeCeo(user)
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, enabled: allowed })
  // Цитадель и ресурсы клана — из главного города; без них карта всё равно работает.
  const city = useQuery({ queryKey: gameKeys.city, queryFn: gameApi.city, enabled: allowed })

  if (!allowed) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="page-title">Карта бизнесов — для основателя</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400">
            {user?.impersonator
              ? 'Под чужой учёткой она не открывается. Вернитесь в свой аккаунт.'
              : 'Карту бизнесов видит только основатель.'}
          </p>
          <Link to={user?.impersonator ? '/' : '/game/city'} className="btn-secondary mt-2 min-h-[44px]">
            {user?.impersonator ? 'На главную' : 'Открыть главный город'}
          </Link>
        </section>
      </div>
    )
  }
  if (q.isLoading) {
    return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4"><GameSkeleton blocks={[120, 560, 180]} /></div>
  }
  if (q.isError || !q.data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <GameError error={q.error} fallback="Не удалось загрузить карту бизнесов." onRetry={() => q.refetch()} />
      </div>
    )
  }
  return <WorldScreen world={q.data} city={city.data ?? null} />
}

type Move = WorldView['moves'][number]
type Member = WorldView['team'][number]
const MOVE_KIND: Record<Move['kind'], { word: string; Icon: typeof Eye; color: string; bg: string }> = {
  attention: { word: 'нет внимания', Icon: Eye, color: 'var(--gold-text)', bg: 'var(--gold-soft)' },
  energy: { word: 'энергия', Icon: BatteryLow, color: '#FCA5A5', bg: 'rgba(248,113,113,.14)' },
  stalled: { word: 'проект стоит', Icon: PauseCircle, color: 'var(--late)', bg: 'var(--late-soft)' },
  overdue: { word: 'просрочки', Icon: AlertTriangle, color: 'var(--late)', bg: 'var(--late-soft)' },
  free: { word: 'свободные люди', Icon: UserPlus, color: 'var(--ok)', bg: 'var(--ok-soft)' },
}

/** Куда ведёт ход: город бизнеса или нужные люди на странице команды (как в кабинете основателя). */
export function moveHref(m: Move): string {
  if (m.kind === 'energy') return '/game/team?show=lowEnergy'
  if (m.kind === 'free') return '/game/team?show=free'
  if (m.kind === 'overdue' && m.userId) return '/game/team?show=help'
  if (m.townId) return `/game/town/${m.townId}`
  if (m.userId) return '/game/team'
  return '/game/world'
}

/** Подпись кнопки хода — сразу к делу: «Открыть Sabt», «Разгрузить», «Кто свободен». */
function moveLabel(m: Move, world: WorldView): string {
  const t = m.townId ? world.towns.find(x => x.id === m.townId) : undefined
  if (m.kind === 'energy') return 'Разгрузить'
  if (m.kind === 'free' && !t) return 'Кто свободен'
  if (m.kind === 'overdue' && m.userId) return 'Помочь'
  if (t) return `Открыть ${t.kind === 'agency' ? townShortName(t) : (t.brand || t.name)}`
  return m.userId ? 'Команда' : 'Открыть'
}

/** Что нажали на карте «Города»: остров/район (town), здание ('townId:buildingId') или человека. */
interface WorldPick { kind: PickKind; id: string }

const POP_BTN = 'inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white lg:h-9'

function WorldScreen({ world, city }: { world: WorldView; city: CityView | null }) {
  const calc = useMemo(() => calcWorld(world.team, world.towns), [world])
  const byTown = useMemo(() => new Map(calc.towns.map(t => [t.t.id, t])), [calc])
  const port = useMemo(() => new Map((world.portfolio ?? []).map(p => [p.townId, p])), [world.portfolio])
  // Столица — агентство (WeBrand) с районами; остальные бизнесы — проекты.
  const { capitalBrand, capitalIds, projectsN } = useMemo(() => {
    const agency = world.towns.filter(t => t.kind === 'agency')
    const brand = agency[0] ? (agency[0].brand || agency[0].name) : null
    const cap = brand ? agency.filter(t => (t.brand || t.name) === brand) : []
    return { capitalBrand: brand, capitalIds: cap.map(t => t.id), projectsN: world.towns.length - cap.length }
  }, [world.towns])
  const [helpAll, setHelpAll] = useState(false)
  const hasDraft = useTownDraft(st => st.draft !== null)
  // Формат вида: по умолчанию «Город» (макет); сохранённый выбор человека — важнее.
  const [format, setFormat] = useStageFormat('world', FORMATS, 'city')
  // Кто где по «Сменам» — одной строкой, без основателя.
  const staff = useMemo(() => world.team.filter(m => m.role !== 'founder'), [world.team])

  // «Дать задачу» из хода: окно «Закрепить» с этим бизнесом (здание без людей → не хватает рук → первое).
  const qc = useQueryClient()
  const [assign, setAssign] = useState<AssignDraft | null>(null)
  const assignM = useMutation({
    mutationFn: (body: GameAssignBody) => gameApi.assign(body),
    onSuccess: data => {
      qc.setQueryData(gameKeys.world, data)
      void qc.invalidateQueries({ queryKey: ['tasks'] })
      setAssign(null)
      toast.success('Задача создана — она уже в «Задачах» у сотрудника')
    },
    onError: e => { toast.error(errorText(e, 'Не удалось закрепить. Задача не создана.')) },
  })
  const giveTask = (townId: string, userId: string | null) => {
    const T = byTown.get(townId)
    const x = T && (T.buildings.find(b => b.state === 'idle') ?? T.buildings.find(b => b.state === 'short') ?? T.buildings[0])
    if (!x) return
    const who = userId && world.team.some(m => m.id === userId) ? userId : null
    setAssign({ townId, buildingId: x.b.id, userId: who, title: x.b.name, amount: '', unit: 'h', units: '' })
  }

  // ---- «Город» (WorldDesignView): выбранный бизнес, окно над объектом, вход в город ----
  // null — столица целиком, как в макете.
  const [sel, setSel] = useState<string | null>(null)
  const { pop, toggle: togglePop, close: closePop } = useGamePopover<WorldPick>()
  const onPick = useCallback((kind: PickKind, id: string, el: HTMLElement) => togglePop(el, { kind, id }), [togglePop])
  const go = useGameNavigate()
  const openTown = useCallback((id: string) => go(id === CAPITAL_ID ? '/game/city' : `/game/town/${id}`), [go])

  const label = (id: string) => {
    const t = byTown.get(id)?.t
    return t ? townShortName(t) : id
  }
  const href = (id: string) => `/game/town/${id}`

  const frees = calc.workers.filter(x => x.free)

  // ---- сводка «Нужна помощь»: стартапы без людей → перегруз → просрочки → остальное ----
  type Help = { key: string; townId: string; color: string; warm: boolean; title: string; sub: string; tag: string }
  const help: Help[] = []
  const idleItem = (T: TownCalc) => {
    if (!T.idle) return
    const names = T.buildings.filter(x => x.state === 'idle').map(x => x.b.name)
    const startup = T.t.kind !== 'agency'
    help.push({
      key: 'idle:' + T.t.id, townId: T.t.id, color: T.t.color, warm: false, tag: 'нет людей',
      title: startup ? `${T.t.brand || T.t.name}: ${T.idle} из ${T.buildings.length} ${plural(T.buildings.length, 'здания', 'зданий', 'зданий')} без людей` : `${T.t.name}: ${names.join(', ')}`,
      sub: startup ? `${T.t.stage ? 'Стадия ' + T.t.stage + ' · ' : ''}${names.join(', ')}` : 'Никто не закреплён — здание стоит',
    })
  }
  const lateItem = (T: TownCalc) => {
    if (!T.late) return
    const list: string[] = []
    T.buildings.forEach(x => x.jobs.forEach(j => {
      if (j.job.late) list.push(`${j.job.title.split(':')[0]} (${calc.workers.find(z => z.id === j.job.npc)?.name ?? '—'})`)
    }))
    help.push({ key: 'late:' + T.t.id, townId: T.t.id, color: T.t.color, warm: true, tag: 'просрочено', title: `${T.t.name}: просрочено ${T.late}`, sub: list.join(', ') })
  }
  calc.towns.filter(T => T.t.kind !== 'agency').forEach(idleItem)
  calc.workers.filter(x => x.multi && x.hours > 4 * calc.H).sort((a, b) => b.hours - a.hours).forEach(x => {
    const last = x.towns[x.towns.length - 1]
    help.push({
      key: 'w:' + x.id, townId: last.id, color: last.color, warm: true, tag: 'перегрузка',
      title: x.name,
      sub: `${x.towns.map(t => label(t.id)).join(' + ')} · очередь ${calc.fmt(x.hours)}, освободится ${x.freeDay}${x.late ? ', есть просрочка' : ''}`,
    })
  })
  calc.towns.forEach(lateItem)
  calc.towns.filter(T => T.t.kind === 'agency').forEach(idleItem)
  const HELP_MIN = 6
  const helpView = helpAll ? help : help.slice(0, HELP_MIN)

  // ---- ближайшие улучшения по всем бизнесам ----
  const etaAll = calc.towns.flatMap(T => T.buildings.filter(x => x.state === 'eta').map(x => ({ T, x })))
    .sort((a, b) => (a.x.eta ?? 0) - (b.x.eta ?? 0))
  const todayCount = etaAll.filter(e => e.x.etaDay === 'сегодня').length
  const stuck = calc.towns.filter(T => T.t.kind !== 'agency' && !T.next).map(T => T.t.brand || T.t.name)
  const multi = calc.workers.filter(x => x.multi)

  const moves = (world.moves ?? []).slice(0, 3)
  const invested = Math.round(Number(world.investedShare) || 0)

  // ---- окно над объектом карты (GamePopover, как в городе бизнеса): коротко, 3–4 строки ----
  const popData = pop?.data ?? null
  let popLabel = ''
  let popBody: ReactNode = null
  if (popData?.kind === 'building') {
    const { townId, buildingId } = parseBuildingKey(popData.id)
    const T = byTown.get(townId)
    const x = T?.buildings.find(b => b.b.id === buildingId)
    if (T && x) {
      const fact = num(x.b.fact), plan = num(x.b.plan)
      const pct = Math.round(Number(x.pct) || 0)
      const people = Array.from(new Set(x.jobs.map(j => j.job.npc)))
        .map(id => world.team.find(m => m.id === id)).filter((m): m is Member => !!m)
      popLabel = `Здание «${x.b.name}», ${label(townId)}: сделано ${fact} из ${plan}`
      popBody = (
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{x.b.name}</b>
            <span className="flex-none text-xs text-[var(--muted)]">{label(townId)} · ур. {num(x.b.level) || 1}</span>
          </div>
          <span className="text-[13px] leading-[18px]">
            сделано <b className="font-semibold tabular-nums">{fact}</b> из <b className="font-semibold tabular-nums">{plan}</b>{x.b.unit ? ` ${x.b.unit}` : ''}
            <span className="text-[var(--muted)]"> · {pct}%</span>
          </span>
          <ScaleBar pct={pct} color={x.b.color} />
          <span className="text-xs leading-4" style={{ color: x.lateN ? 'var(--late)' : 'var(--muted)' }}>
            {x.etaText}{x.lateN ? ` · просрочено ${x.lateN}` : ''}
          </span>
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)]">
            {people.length
              ? people.map(m => <span key={m.id} className="inline-flex items-center gap-1"><PresenceDot presence={m.presence} size={7} /><span className="text-[var(--text)]">{m.name}</span></span>)
              : 'Никто не закреплён'}
          </span>
          <button type="button" onClick={() => { closePop(); openTown(townId) }} className={POP_BTN}>
            Открыть город<ChevronRight size={15} aria-hidden />
          </button>
        </div>
      )
    }
  } else if (popData?.kind === 'town') {
    const id = popData.id
    if (id === CAPITAL_ID) {
      const name = capitalBrand ?? 'Столица'
      const cit = city?.citadel ?? null
      popLabel = `${name}, столица`
      popBody = (
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{name}</b>
            <span className="inline-flex h-5 flex-none items-center rounded-[5px] border border-[var(--gold-text)] px-[7px] text-xs font-semibold text-[var(--gold-text)]">столица</span>
          </div>
          {capitalIds.length > 0 && <span className="text-[13px] leading-[18px]">Районы: {capitalIds.map(label).join(' и ')}</span>}
          {cit && <span className="text-xs leading-4 text-[var(--muted)]">Цитадель «{cit.title}», ур. {cit.level}</span>}
          <button type="button" onClick={() => { closePop(); openTown(CAPITAL_ID) }} className={POP_BTN}>
            Главный город<ChevronRight size={15} aria-hidden />
          </button>
        </div>
      )
    } else {
      const T = byTown.get(id)
      if (T) {
        const district = capitalIds.includes(id)
        const name = district ? label(id) : (T.t.brand || T.t.name)
        const pf = port.get(id) ?? null
        popLabel = `${name}: ${district ? 'район' : T.t.stage || 'бизнес'}`
        popBody = (
          <div className="flex flex-col gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <i aria-hidden className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: T.t.color }} />
              <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{name}</b>
              <span className="flex-none text-xs text-[var(--muted)]">{district ? 'район' : T.t.stage || 'бизнес'}</span>
            </div>
            <span className="text-[13px] leading-[18px]">
              ур. {T.level} · план {T.planPct}%
              {T.late > 0 && <b className="font-semibold text-[var(--late)]"> · просрочено {T.late}</b>}
            </span>
            {pf && <span className="text-xs leading-4 text-[var(--muted)]">{pf.momentum.text}</span>}
            <button type="button" onClick={() => { closePop(); openTown(id) }} className={POP_BTN}>
              Войти в город<ChevronRight size={15} aria-hidden />
            </button>
          </div>
        )
      }
    }
  } else if (popData?.kind === 'npc') {
    const m = world.team.find(x => x.id === popData.id)
    if (m) {
      const wk = calc.workers.find(w => w.id === m.id) ?? null
      const j0 = wk?.jobs[0] ?? null
      const energy = (world.portfolio ?? []).flatMap(p => p.team).find(p => p.userId === m.id)?.energy ?? null
      popLabel = `${m.name}${j0 ? ': ' + j0.job.title : ''}`
      popBody = (
        <div className="flex flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-[var(--card-2)]"><Npc look={m.look} size={30} /></span>
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{m.name}</b>
            <PresenceDot presence={m.presence} word />
          </div>
          {m.statusText && <span className="text-xs leading-4 text-[var(--muted)]">{m.statusText}</span>}
          <span className="text-[13px] leading-[18px]">
            {j0 ? (
              <>
                {j0.job.title} · {label(j0.townId)} · {j0.finishText === 'сейчас' ? 'закончит сейчас' : `закончит через ${j0.finishText} — ${j0.finishDay}`}
                {j0.job.late && <b className="text-[var(--late)]"> · просрочено</b>}
              </>
            ) : 'Задач на зданиях нет'}
          </span>
          {(wk || energy != null) && (
            <span className="text-xs leading-4 text-[var(--muted)]">
              {wk ? `Очередь: ${wk.queueText}` : ''}{wk && energy != null ? ' · ' : ''}{energy != null ? `энергия ${energy}%` : ''}
            </span>
          )}
          <Link to="/game/team" onClick={closePop} className="self-start text-[13px] font-semibold text-[var(--accent-text)] underline underline-offset-2">Команда</Link>
        </div>
      )
    }
  }

  return (
    <div className="gm mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-col gap-3">
        <GameTabs />
        {/* Заявки «сделали результат» — основателю (05.12.2026); без заявок значка нет. */}
        <RequestsButton requests={world.requests ?? []} className="self-end" />
        {(format !== 'city' || staff.length > 0) && <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          {/* В «Городе» заголовок «Мои бизнесы» — в верхней полосе вида (как в макете), здесь не дублируем. */}
          {format !== 'city' && (
            <div className="flex min-w-0 flex-col gap-px">
              <h1 className="m-0 text-xl font-semibold leading-[26px] tracking-[-0.01em]">Мои бизнесы</h1>
              <p className="m-0 text-xs leading-4 text-[var(--muted)]">
                {capitalBrand ? `${capitalBrand} — основной бизнес` : 'Бизнесы'}{projectsN ? ` и ${projectsN} ${plural(projectsN, 'проект', 'проекта', 'проектов')}` : ''}
              </p>
            </div>
          )}
          {staff.length > 0 && (
            <p className={`m-0 inline-flex min-w-0 items-center gap-2 text-[13px] leading-[18px] ${format !== 'city' ? 'sm:ml-auto' : ''}`} title="По «Сменам», без основателя">
              <PresenceDot presence="working" />
              <span className="min-w-0">{presenceSummary(staff)}</span>
            </p>
          )}
        </div>}

        {hasDraft && (
          <p role="status" className="m-0 rounded-xl border border-[var(--gold-line)] bg-[var(--gold-soft)] px-3 py-2 text-[13px] font-semibold text-[var(--gold-text)]">
            Есть несохранённые правки карты города — откройте город и нажмите «Сохранить изменения».
          </p>
        )}
        <section aria-labelledby="w-moves-h" className="flex flex-col gap-2 rounded-2xl border-[1.5px] border-[var(--gold-line)] bg-[var(--panel)] p-3">
          <h2 id="w-moves-h" className="m-0 text-sm font-semibold leading-5 text-[var(--gold-text)]">Куда смотреть</h2>
          {moves.length === 0 ? (
            <p className="m-0 text-[13px] text-[var(--muted)]">Срочных ходов нет: все проекты движутся, у людей есть силы.</p>
          ) : (
            <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
              {moves.map((m, i) => {
                const k = MOVE_KIND[m.kind] ?? MOVE_KIND.attention
                const color = m.townId ? world.towns.find(t => t.id === m.townId)?.color : undefined
                const canGive = m.kind !== 'energy' && !!m.townId && (byTown.get(m.townId)?.buildings.length ?? 0) > 0
                return (
                  <li key={`${m.kind}:${m.townId ?? '-'}:${i}`} className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-xl border border-[var(--line)] p-2 text-[13px] leading-[18px]">
                    <span aria-hidden className="flex h-7 w-7 flex-none items-center justify-center rounded-lg" style={{ background: k.bg, color: k.color }}><k.Icon size={15} /></span>
                    <span className="flex min-w-0 flex-1 basis-[180px] flex-col">
                      <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: k.color }}>
                        {color && <i aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />}{k.word}
                      </span>
                      <span className="font-semibold">{m.text}</span>
                    </span>
                    <span className="flex flex-none flex-wrap gap-1.5">
                      <Link to={moveHref(m)} className="inline-flex h-11 items-center gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 text-[13px] font-semibold text-[var(--accent-text)] lg:h-9">
                        {moveLabel(m, world)}<ChevronRight size={14} aria-hidden />
                      </Link>
                      {canGive && (
                        <button type="button" onClick={() => giveTask(m.townId as string, m.userId)}
                          className="inline-flex h-11 items-center gap-1 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white lg:h-9">
                          <UserPlus size={14} aria-hidden />Дать задачу
                        </button>
                      )}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      </header>

      <GameStage title="Бизнесы" formats={FORMATS} format={format} onFormat={f => { closePop(); setFormat(f) }}>
        {format === 'schema' && <WorldSchema world={world} calc={calc} />}
        {format === 'list' && <WorldList world={world} calc={calc} />}
        {/* «Город» — макет World целиком: полоса, карта со своим перемещением и зумом, панель. */}
        {format === 'city' && (
          <WorldDesignView data={world} city={city} selectedTownId={sel} onSelectTown={setSel} onPick={onPick} onOpenTown={openTown} />
        )}
      </GameStage>

      <More note="внимание, помощь, улучшения, свободные люди" bodyClassName="grid content-start items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
          {capitalBrand && (
            <p className="m-0 rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-[13px] leading-[18px]">
              {capitalBrand} отдаёт проектам <b className="text-base font-bold tabular-nums text-[var(--gold-text)]"><CountUp value={invested} format={v => `${Math.round(v)}%`} /></b> задач команды
              <span className="text-[var(--muted)]"> за неделю</span>
            </p>
          )}
          <section aria-labelledby="w-biz-h" className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--panel)]">
            <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--panel-head)] px-3.5 py-2">
              <h2 id="w-biz-h" className="m-0 flex-1 text-[13px] font-semibold leading-[18px]">Куда движется каждый бизнес</h2>
            </div>
            <ul className="m-0 flex list-none flex-col p-0">
              {calc.towns.map((T, i) => {
                const pf = port.get(T.t.id) ?? null
                const warn = !!pf && attentionWarn(pf.attention)
                return (
                  <li key={T.t.id} style={{ borderTop: i ? '1px solid var(--line)' : 0, boxShadow: warn ? 'inset 3px 0 0 var(--gold)' : undefined }}>
                    <Link to={href(T.t.id)} className="w-row flex flex-col gap-1.5 px-3.5 py-2.5 text-[13px] leading-[18px] text-[var(--text)]">
                      <span className="flex w-full items-center gap-2">
                        <i aria-hidden className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: T.t.color }} />
                        <b className="font-semibold">{T.t.name}</b>
                        <span className="text-xs text-[var(--muted)]">{T.t.kind === 'agency' ? 'основной' : T.t.stage || 'проект'}</span>
                        {pf && <span className="ml-auto"><AttentionRing a={pf.attention} size={30} /></span>}
                      </span>
                      {pf ? (
                        <>
                          <MomentumLine m={pf.momentum} />
                          <span className="text-xs font-semibold leading-4" style={{ color: warn ? 'var(--gold-text)' : 'var(--muted)' }}>Внимание: {pf.attention.text}</span>
                          <TeamEnergy team={pf.team} max={5} />
                          {pf.milestone && <span className="text-xs leading-4 text-[var(--muted)]">Веха: <b className="font-semibold text-[var(--text)]">{pf.milestone}</b></span>}
                          {T.t.kind !== 'agency' && world.startupPath.length > 0 && (() => {
                            const now = T.t.stage === 'Запуск' ? 'Пилоты' : T.t.stage
                            const k = world.startupPath.indexOf(now)
                            return <span className="text-xs leading-4 text-[var(--muted)]">Путь стартапа: {world.startupPath.map((n, i) => (i === k ? `[${n}]` : n)).join(' → ')}</span>
                          })()}
                          {pf.money && (
                            <span className="text-xs leading-4">
                              <span className="text-[var(--muted)]">Выручка {monthOf(pf.money.ym)}: </span><b className="font-semibold">{somoni(pf.money.revenue)}</b>
                              <span className="text-[var(--muted)]"> · прибыль </span><b className="font-semibold" style={{ color: pf.money.profit < 0 ? 'var(--late)' : 'var(--ok)' }}>{somoni(pf.money.profit)}</b>
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-xs leading-4 text-[var(--muted)]">ур. {T.level} · план {T.planPct}%</span>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-labelledby="w-help-h" className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--panel)]">
            <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--panel-head)] px-3.5 py-2">
              <h2 id="w-help-h" className="m-0 flex-1 text-[13px] font-semibold leading-[18px]">Нужна помощь</h2>
              <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-[5px] bg-[var(--card-2)] px-1.5 text-xs font-bold tabular-nums" style={{ color: help.length ? 'var(--late)' : 'var(--text)' }}>{help.length}</span>
            </div>
            {help.length === 0 ? (
              <p className="m-0 px-3.5 py-3 text-[13px] text-[var(--muted)]">Во всех бизнесах есть люди и нет просрочек.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">
                {helpView.map((h, i) => (
                  <li key={h.key} style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                    <Link to={href(h.townId)} className="w-row flex items-start gap-2.5 px-3.5 py-2 text-[13px] leading-[18px] text-[var(--text)]">
                      <span aria-hidden className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-md"
                        style={{ background: h.warm ? 'var(--late-soft)' : 'var(--card-2)', color: h.warm ? 'var(--late)' : 'var(--vac-ink)' }}>
                        {h.warm ? <AlertTriangle size={14} /> : <User size={14} />}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-px">
                        <span className="flex items-center gap-1.5 font-semibold"><i aria-hidden className="inline-block h-[7px] w-[7px] flex-none rounded-full" style={{ background: h.color }} />{h.title}</span>
                        {h.sub && <span className="text-xs leading-4 text-[var(--muted)]">{h.sub}</span>}
                      </span>
                      <span className="flex-none text-xs font-semibold leading-[18px]" style={{ color: h.warm ? 'var(--late)' : 'var(--vac-ink)' }}>{h.tag}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {help.length > HELP_MIN && (
              <div className="border-t border-[var(--line)] px-3.5 pb-3 pt-2">
                <button type="button" onClick={() => setHelpAll(v => !v)} aria-expanded={helpAll}
                  className="inline-flex h-11 items-center rounded-md border border-[var(--line)] px-2.5 text-xs font-semibold text-[var(--accent-text)] lg:h-7">
                  {helpAll ? 'Свернуть' : `Показать ещё ${help.length - HELP_MIN}`}
                </button>
              </div>
            )}
          </section>

          <section aria-labelledby="w-up-h" className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--panel)]">
            <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--panel-head)] px-3.5 py-2">
              <h2 id="w-up-h" className="m-0 flex-1 text-[13px] font-semibold leading-[18px]">Ближайшие улучшения</h2>
              <span className="text-xs leading-4 text-[var(--muted)]">сегодня <b className="text-[var(--gold-text)]">{todayCount}</b></span>
            </div>
            {etaAll.length === 0 ? (
              <p className="m-0 px-3.5 py-3 text-[13px] text-[var(--muted)]">Пока ни одно здание не дойдёт до плана — закрепите людей.</p>
            ) : (
              <ol className="m-0 flex list-none flex-col p-0">
                {etaAll.slice(0, 6).map(({ T, x }, i) => (
                  <li key={T.t.id + x.b.id} style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                    <Link to={href(T.t.id)} className="w-row flex items-center gap-2.5 px-3.5 py-[7px] text-[13px] leading-[18px] text-[var(--text)]">
                      <i aria-hidden className="inline-block h-[9px] w-[9px] flex-none rounded-sm" style={{ background: T.t.color }} />
                      <span className="min-w-0 flex-1 truncate"><b className="font-semibold">{x.b.name}</b><span className="text-[var(--muted)]"> — {label(T.t.id)}</span></span>
                      <span className="flex-none whitespace-nowrap text-xs tabular-nums">
                        <span className="text-[var(--muted)]">через {x.etaShort} — </span>
                        <b className="font-semibold" style={{ color: x.etaDay === 'сегодня' ? 'var(--gold-text)' : 'var(--text)' }}>{x.etaDay}</b>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
            {stuck.length > 0 && (
              <p className="m-0 border-t border-[var(--line)] px-3.5 py-2 text-xs leading-4 text-[var(--muted)]">
                В {stuck.join(' и ')} улучшений не будет: работы не хватает до плана — нужны люди.
              </p>
            )}
          </section>

          {multi.length > 0 && (
            <section aria-labelledby="w-multi-h" className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--panel)]">
              <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--panel-head)] px-3.5 py-2">
                <h2 id="w-multi-h" className="m-0 flex-1 text-[13px] font-semibold leading-[18px]">Люди в нескольких бизнесах</h2>
                <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-[5px] bg-[var(--card-2)] px-1.5 text-xs font-bold">{multi.length}</span>
              </div>
              <ul className="m-0 flex list-none flex-col p-0">
                {multi.map((m, i) => (
                  <li key={m.id} className="flex items-center gap-2.5 px-3.5 py-2" style={{ borderTop: i ? '1px solid var(--line)' : 0 }}>
                    <span aria-hidden className="flex h-[42px] w-9 flex-none items-end justify-center overflow-hidden rounded-md bg-[var(--card-2)]"><Npc look={m.look} size={34} /></span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-baseline gap-2 text-[13px] leading-[18px]">
                        <b className="font-semibold">{m.name}</b>
                        <span className="min-w-0 flex-1 truncate text-xs text-[var(--muted)]">очередь {calc.fmt(m.hours)}</span>
                        {m.late && <span className="flex-none text-xs font-semibold text-[var(--late)]">просрочка</span>}
                      </span>
                      <span role="img" aria-label={m.towns.map(t => `${label(t.id)} ${t.text}`).join(', ')} className="flex h-[5px] gap-0.5">
                        {m.towns.map(t => <span key={t.id} className="block h-full rounded-[1px]" style={{ width: `${Math.max(4, Math.round(t.hours / Math.max(1, m.hours) * 100))}%`, background: t.color }} />)}
                      </span>
                      <span className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs leading-4 text-[var(--muted)]">
                        {m.towns.map(t => <span key={t.id} className="inline-flex items-center gap-[5px] whitespace-nowrap"><i aria-hidden className="inline-block h-[7px] w-[7px] rounded-sm" style={{ background: t.color }} />{label(t.id)} {t.text}</span>)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="w-free-h" className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--panel)]">
            <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--panel-head)] px-3.5 py-2">
              <h2 id="w-free-h" className="m-0 flex-1 text-[13px] font-semibold leading-[18px]">Свободны</h2>
              <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded-[5px] bg-[var(--card-2)] px-1.5 text-xs font-bold text-[var(--ok)]">{frees.length}</span>
            </div>
            <div className="flex flex-col gap-2.5 px-3.5 py-3">
              {frees.length === 0 && <p className="m-0 text-[13px] text-[var(--muted)]">Все заняты. Раньше всех освободится: {[...calc.workers].sort((a, b) => a.hours - b.hours)[0]?.name ?? '—'}.</p>}
              {frees.map(f => (
                <div key={f.id} className="flex items-center gap-3">
                  <span aria-hidden className="flex h-[52px] w-11 flex-none items-end justify-center rounded-md bg-[var(--card-2)]"><Npc look={f.look} size={42} bob /></span>
                  <span className="flex flex-col gap-0.5">
                    <b className="text-sm font-semibold leading-5">{f.name}</b>
                    <span className="text-xs leading-4 font-semibold text-[var(--ok)]">{f.queueText}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
      </More>

      {assign && (
        <Suspense fallback={null}>
          <AssignDialog
            draft={assign}
            world={world}
            towns={world.towns}
            calc={calc}
            busy={assignM.isPending}
            onChange={setAssign}
            onClose={() => setAssign(null)}
            onSave={body => assignM.mutate(body)}
          />
        </Suspense>
      )}

      <GamePopover anchor={popBody ? pop?.el ?? null : null} onClose={closePop} label={popLabel || 'Объект'} className="gm" width={280}>
        {popBody}
      </GamePopover>
    </div>
  )
}
