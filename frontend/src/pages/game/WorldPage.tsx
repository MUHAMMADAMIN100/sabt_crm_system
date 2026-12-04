// «Карта бизнесов» /game/world (04.12.2026, docs/GAME_SPEC.md §1, §5) — только
// основателю. Главный экран основателя «сверху» (поправка владельца 04.12.2026:
// «Samad, Sabt, Namo — проекты; WeBrand — основной, приносит деньги. Главная задача —
// чтобы моё внимание уделялось всем проектам, я явно видел сверху, куда всё
// двигается и как, и лучше управлял командой и её энергией»).
// Вид — по макету World.dc.html: столица WeBrand (районы СММ и Разработка, на
// площади — Цитадель, ссылка на /game), острова Namo, Sabt, Samad с дорожкой
// стадий, мосты — люди сразу в нескольких бизнесах (compute → workers.multi).
// У каждого бизнеса: стрелка движения, кольцо внимания, люди с энергией, веха;
// у WeBrand — выручка и прибыль месяца. Сверху — «Три главных хода».
// Клик по городу (району или острову) открывает /game/town/:id.
//
// Проще (владелец 04.12.2026): сверху — кто на работе одной строкой и «Куда смотреть»
// (до трёх ходов, у каждого кнопка к делу и «Дать задачу» — окно «Закрепить»); ниже —
// сцена «Схема / Город / Список» с полным экраном (GameStage; по умолчанию «Схема» —
// бизнесы цепочками этапов по макету Main.dc.html); всё остальное (доли внимания с целями,
// сколько WeBrand отдаёт проектам, энергия, путь стартапа, помощь, улучшения, свободные) —
// в «Подробнее» (закрыто). Карту двигают и приближают (usePanZoom). Только имена людей.
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  AlertTriangle, ArrowUp, BatteryLow, ChevronRight, Eye, PauseCircle, User, UserPlus,
} from 'lucide-react'
import PresenceDot, { presenceSummary } from '@/components/game/PresenceDot'
import GameStage, { useStageFormat } from '@/components/game/GameStage'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import type { GameAssignBody } from '@/services/game.api'
import type { AssignDraft } from './town/AssignDialog'
import { WorldList, WorldSchema } from './WorldViews'
import { GameTabs, More, errorText } from './gameUi'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { gameApi, gameKeys } from '@/services/game.api'
import type { CityView, PortfolioTown, WorldView } from '@/types/game'
import Building from '@/components/game/Building'
import Citadel from '@/components/game/Citadel'
import Npc from '@/components/game/Npc'
import { GameError, GameSkeleton } from './founderKit'
import { calcWorld, type TownCalc, type WorkerCalc } from './town/townCalc'
import { plural, townShortName } from './town/townLib'
import { AttentionLine, AttentionRing, MomentumLine, TeamEnergy, attentionWarn, monthOf, somoni } from './town/portfolioUi'
import { ScaleBar, useGameNavigate } from './town/townUi'
import { CountUp, usePauseWhenHidden } from '@/lib/game/gameMotion'
import { useTownDraft } from './town/draftStore'
import {
  SIGN_SPOTS, WORLD_CANVAS_H, WORLD_CANVAS_W, bridgeBetween, bridgeShape, cliffs, layoutWorld, line, oct, pts, r1,
  type IsleLayout, type Pt,
} from './town/worldGeo'
import './town/town.css'

// Окно «Закрепить» нужно только по кнопке «Дать задачу» — грузим по требованию.
const AssignDialog = lazy(() => import('./town/AssignDialog'))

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

/** Мост между островами: кто по нему ходит. */
interface BridgeInfo { key: string; a: IsleLayout; b: IsleLayout; people: WorkerCalc[] }

/** Вывеска бизнеса на карте: движение, внимание, люди с энергией, веха. */
function PortfolioBits({ p }: { p: PortfolioTown | null }) {
  if (!p) return null
  return (
    <>
      <MomentumLine m={p.momentum} />
      <AttentionLine a={p.attention} size={30} />
      <TeamEnergy team={p.team} max={4} />
      {p.milestone && <span className="line-clamp-2 text-xs leading-4 text-[var(--muted)]">Веха: <b className="font-semibold text-[var(--text)]">{p.milestone}</b></span>}
    </>
  )
}

function WorldScreen({ world, city }: { world: WorldView; city: CityView | null }) {
  const calc = useMemo(() => calcWorld(world.team, world.towns), [world])
  const { isles, capitalBrand } = useMemo(() => layoutWorld(world.towns), [world.towns])
  const byTown = useMemo(() => new Map(calc.towns.map(t => [t.t.id, t])), [calc])
  const port = useMemo(() => new Map((world.portfolio ?? []).map(p => [p.townId, p])), [world.portfolio])
  const isleOf = useMemo(() => {
    const m = new Map<string, IsleLayout>()
    isles.forEach(I => I.townIds.forEach(id => m.set(id, I)))
    return m
  }, [isles])
  const [helpAll, setHelpAll] = useState(false)
  const hasDraft = useTownDraft(st => st.draft !== null)
  // Формат вида: основателю по умолчанию «Схема» (дальше — что выбрал сам).
  const [format, setFormat] = useStageFormat('world', ['schema', 'city', 'list'], 'schema')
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

  // масштаб карты под ширину: на узком экране подписи на карте прячем (их заменяет сводка)
  const wrap = useRef<HTMLDivElement>(null)
  // карта вне экрана или вкладка скрыта — волны, ходоки и пульс стоят
  usePauseWhenHidden(wrap)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const sync = () => setW(el.clientWidth)
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const s = w > 0 ? Math.min(1, w / WORLD_CANVAS_W) : 1
  const showSigns = s >= 0.7
  // Двигать и приближать карту (как в стратегии); вид помнится между заходами.
  const layer = useRef<HTMLDivElement>(null)
  const pz = usePanZoom(wrap, layer, {
    storageKey: 'game:view:world',
    bounds: () => ({ x: Math.max(0, (w - WORLD_CANVAS_W * s) / 2), y: 0, w: WORLD_CANVAS_W * s, h: WORLD_CANVAS_H * s }),
  })

  const label = (id: string) => {
    const t = byTown.get(id)?.t
    return t ? townShortName(t) : id
  }
  const href = (id: string) => `/game/town/${id}`
  const capitalIds = isles.find(I => I.capital)?.townIds ?? []
  const capitalMoney = capitalIds.map(id => port.get(id)?.money).find(m => !!m) ?? null

  // ---- мосты: люди, у которых задачи на разных островах ----
  const bridges = useMemo(() => {
    const out = new Map<string, BridgeInfo>()
    calc.workers.filter(x => x.multi).forEach(wk => {
      const ks = Array.from(new Set(wk.towns.map(t => isleOf.get(t.id)).filter((x): x is IsleLayout => !!x)))
      for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
        const [a, b] = ks[i].capital || ks[i].key < ks[j].key ? [ks[i], ks[j]] : [ks[j], ks[i]]
        const key = `${a.key}~${b.key}`
        const cur = out.get(key) ?? { key, a, b, people: [] }
        if (!cur.people.includes(wk)) cur.people.push(wk)
        out.set(key, cur)
      }
    })
    return Array.from(out.values())
  }, [calc, isleOf])

  // ---- Цитадель ----
  const cit = city?.citadel ?? null
  const buildPct = cit && cit.req.length ? Math.min(...cit.req.map(r => r.pct)) : 100

  const frees = calc.workers.filter(x => x.free)
  const islandsN = isles.filter(I => !I.capital).length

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

  // ================= КАРТА =================
  // Вся разметка карты — в useMemo: раскрытие списков справа её не перерисовывает.
  const go = useGameNavigate()
  const presenceOf = useMemo(() => new Map(world.team.map(m => [m.id, m.presence])), [world.team])
  const map = useMemo(() => {
  const vt = (to: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault(); go(to)
  }
  const islandsSvg: ReactNode[] = []
  const sprites: ReactNode[] = []
  const overlays: ReactNode[] = []
  const signs: ReactNode[] = []
  const NSZ = 26, NW = NSZ * 40 / 52
  const focusRing = (key: string, poly: Pt[]) => (
    <svg key={key} className="w-focus" aria-hidden width={WORLD_CANVAS_W} height={WORLD_CANVAS_H} viewBox={`0 0 ${WORLD_CANVAS_W} ${WORLD_CANVAS_H}`} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
      <polygon points={pts(poly)} fill="none" stroke="var(--ring)" strokeWidth={2.5} strokeDasharray="6 4" />
    </svg>
  )

  isles.forEach(I => {
    const P = I.P
    const Ts = I.townIds.map(id => byTown.get(id)).filter((x): x is TownCalc => !!x)
    const startup = !I.capital && Ts[0]?.t.kind !== 'agency'
    const top = I.top
    const cl = cliffs(P, 0, 0, I.U, I.V, I.c, 0, I.cliff)
    const shore = oct(P, -26, -26, I.U + 26, I.V + 26, I.c + 16, 0).map(p => [p[0], p[1] + 5] as Pt)
    const pos = new Map<string, { u: number; v: number; X: number; Y: number }>()
    const isleSprites: { depth: number; el: ReactNode }[] = []
    Ts.forEach(T => {
      const slots = I.slots[T.t.id] ?? []
      T.buildings.forEach((x, bi) => {
        const sl = slots[bi]
        if (!sl) return
        const p = P(sl[0], sl[1])
        pos.set(`${T.t.id}:${x.b.id}`, { u: sl[0], v: sl[1], X: p[0], Y: p[1] })
        const size = I.bsize
        isleSprites.push({
          depth: sl[0] + sl[1],
          el: (
            <div key={`b-${T.t.id}-${x.b.id}`} className={x.state === 'idle' ? 'w-idle' : ''} aria-hidden
              style={{ position: 'absolute', left: r1(p[0] - size / 2), top: r1(p[1] - size * 0.8), width: size, height: size, pointerEvents: 'none' }}>
              <Building kind={x.b.type} color={x.b.color} level={x.b.level} lit={x.lit} late={x.lateN > 0} ready={x.state === 'ready'} size={size} label={x.b.name} />
            </div>
          ),
        })
        if (x.state === 'idle' && showSigns) {
          overlays.push(
            <span key={`vac-${T.t.id}-${x.b.id}`} title={`${label(T.t.id)} — ${x.b.name}: никто не закреплён`} aria-hidden
              className="pointer-events-none absolute inline-flex h-[18px] -translate-x-1/2 items-center gap-[3px] whitespace-nowrap rounded-[5px] border border-dashed border-[var(--vac-line)] bg-[var(--vac-bg)] pl-1 pr-1.5 text-xs font-semibold leading-4 text-[var(--vac-ink)]"
              style={{ left: r1(p[0]), top: r1(p[1] - size * 0.8 - 22) }}>
              <User size={12} aria-hidden />нет людей
            </span>,
          )
        }
        if (!I.capital && T.next?.id === x.b.id && showSigns) {
          overlays.push(
            <span key={`eta-${T.t.id}`} aria-hidden
              className="pointer-events-none absolute inline-flex h-5 -translate-x-1/2 items-center gap-[3px] whitespace-nowrap rounded-md border border-[var(--gold-text)] bg-[var(--chip)] pl-1 pr-[7px] text-xs font-bold shadow-[0_4px_10px_rgba(0,0,0,.3)]"
              style={{ left: r1(p[0]), top: r1(p[1] - size * 0.8 - 24) }}>
              <ArrowUp size={11} aria-hidden className="text-[var(--gold-text)]" />{T.next.text}
            </span>,
          )
        }
      })
    })
    // люди у здания своей текущей задачи
    const standCount = new Map<string, number>()
    calc.workers.forEach((wk, wi) => {
      const j0 = wk.jobs[0]
      if (!j0 || !I.townIds.includes(j0.townId)) return
      const ps = pos.get(`${j0.townId}:${j0.job.b}`)
      if (!ps) return
      const n = standCount.get(j0.townId + j0.job.b) ?? 0
      standCount.set(j0.townId + j0.job.b, n + 1)
      const u = ps.u + 6 + n * 22, v = ps.v + 42, f = P(u, v)
      isleSprites.push({
        depth: u + v,
        el: (
          <div key={`p-${wk.id}`} aria-hidden style={{ position: 'absolute', left: r1(f[0] - NW / 2), top: r1(f[1] - NSZ), width: NW, height: NSZ, pointerEvents: 'none' }}>
            <span style={{ position: 'absolute', left: 1, bottom: -2, width: NW - 2, height: 5, borderRadius: '50%', background: 'rgba(0,0,0,.35)' }} />
            <span style={{ position: 'absolute', left: 0, top: 0 }}><Npc look={wk.look} size={NSZ} act delay={`${(wi * 0.37).toFixed(2)}s`} /></span>
            {/* статус по «Сменам» — точка над головой (слово — в «Схеме» и «Списке») */}
            <span style={{ position: 'absolute', left: NW / 2 - 3, top: -7, lineHeight: 0 }}><PresenceDot presence={presenceOf.get(wk.id) ?? 'away'} size={6} /></span>
          </div>
        ),
      })
    })

    // дороги острова: Г-образно между местами зданий по дорогам бизнеса
    let roads = ''
    Ts.forEach(T => {
      T.t.roads.forEach(rd => {
        const a = pos.get(`${T.t.id}:${rd[0]}`), b = pos.get(`${T.t.id}:${rd[1]}`)
        if (!a || !b) return
        const z = I.capital ? 4 : 0
        roads += line([P(a.u, a.v, z), P(b.u, a.v, z), P(b.u, b.v, z)]) + ' '
      })
    })
    const plateaus: ReactNode[] = []
    const warnRings: ReactNode[] = []
    if (I.capital) {
      roads += line([P(130, 532), P(320, 532), P(320, 420)]) + ' ' + line([P(490, 215), P(490, 320), P(420, 320)]) + ' '
      const zone = (tid: string, u0: number, v0: number, u1: number, v1: number) => {
        const T = byTown.get(tid)
        if (!T) return
        const pf = port.get(tid) ?? null
        const warn = !!pf && attentionWarn(pf.attention)
        const dtop = oct(P, u0, v0, u1, v1, 18, 4), dcl = cliffs(P, u0, v0, u1, v1, 18, 4, 4)
        plateaus.push(
          <g key={'dz' + tid}>
            <polygon points={dcl.l} fill="var(--cliff-l)" />
            <polygon points={dcl.r} fill="var(--cliff-r)" />
            <polygon points={pts(dtop)} fill="var(--plateau)" />
            <polygon points={pts(dtop)} fill={`${T.t.color}14`} stroke={warn ? 'var(--gold)' : `${T.t.color}55`} strokeWidth={warn ? 2 : 1}
              strokeDasharray={warn ? '7 5' : undefined} strokeLinejoin="round" className={warn ? 'gm-sel-pulse' : undefined} />
          </g>,
        )
        const b = bounds(dtop)
        overlays.push(
          <Link key={'zl' + tid} to={href(tid)} onClick={vt(href(tid))} className="w-isle-btn"
            aria-label={`Район ${label(tid)}: уровень ${T.level}, план ${T.planPct}%${T.late ? ', просрочено ' + T.late : ''}${pf ? `, ${pf.momentum.text}, внимание: ${pf.attention.text}` : ''}. Открыть город`}
            style={{ left: b.x, top: b.y, width: b.w, height: b.h, clipPath: `polygon(${b.clip})` }} />,
          focusRing('zf' + tid, dtop),
        )
      }
      if (I.townIds[0]) zone(I.townIds[0], 12, 372, 248, 608)
      if (I.townIds[1]) zone(I.townIds[1], 417, 12, 578, 248)
      // Цитадель на площади — ссылка на главный город
      const plaza = oct(P, 226, 226, 414, 414, 10, 0)
      plateaus.push(<polygon key="plaza" points={pts(plaza)} fill="var(--plaza)" stroke="var(--plaza-edge)" strokeWidth={1} />)
      const base = P(320, 320), CW = 124
      isleSprites.push({
        depth: 640,
        el: (
          <Link key="citadel" to="/game/city" aria-label={`Цитадель «${cit?.title ?? 'Своя студия'}»${cit ? `, ур. ${cit.level}` : ''} — открыть главный город`}
            style={{ position: 'absolute', left: r1(base[0] - CW / 2), top: r1(base[1] - CW * 344 / 360 * 0.78), width: CW, display: 'block', borderRadius: 12 }}>
            <Citadel level={cit?.level ?? 1} wallsPct={buildPct} size={CW} label={`Цитадель «${cit?.title ?? 'Своя студия'}»`} />
          </Link>
        ),
      })
    } else {
      const T = Ts[0]
      const pf = T ? port.get(T.t.id) ?? null : null
      if (pf && attentionWarn(pf.attention)) {
        // остров без внимания основателя — золотое пунктирное кольцо (как подсветка «главного хода»)
        warnRings.push(<polygon key="warn" points={pts(oct(P, -14, -14, I.U + 14, I.V + 14, I.c + 10, 0))} fill="none" stroke="var(--gold)" strokeWidth={2.5} strokeDasharray="8 6" className="gm-sel-pulse" />)
      }
      if (T) {
        const b = bounds(top)
        overlays.push(
          <Link key={'il' + I.key} to={href(T.t.id)} onClick={vt(href(T.t.id))} className="w-isle-btn"
            aria-label={`${T.t.brand || T.t.name}, ${T.t.stage || 'бизнес'}${T.late ? ', просрочено ' + T.late : ''}${pf ? `, ${pf.momentum.text}, внимание: ${pf.attention.text}` : ''}. Открыть город`}
            style={{ left: b.x, top: b.y, width: b.w, height: b.h, clipPath: `polygon(${b.clip})` }} />,
          focusRing('if' + I.key, oct(P, -18, -18, I.U + 18, I.V + 18, I.c + 12, 0)),
        )
      }
    }

    islandsSvg.push(
      <g key={'isle' + I.key}>
        <polygon points={pts(shore)} fill="var(--shore)" />
        {warnRings}
        <polygon points={cl.l} fill="var(--cliff-l)" />
        <polygon points={cl.r} fill="var(--cliff-r)" />
        <polygon points={pts(top)} fill={startup ? 'url(#w-gnd-dim)' : 'url(#w-gnd)'} />
        <path d={line([P(0, I.V - I.c), P(0, I.c), P(I.c, 0), P(I.U - I.c, 0), P(I.U, I.c)])} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth={1} />
        {plateaus}
        <path d={roads || 'M0 0'} fill="none" stroke="var(--road)" strokeWidth={I.capital ? 7 : 6} strokeLinejoin="round" strokeLinecap="round" />
        <path d={roads || 'M0 0'} fill="none" stroke="var(--road-line)" strokeWidth={1} strokeDasharray="4 4" />
      </g>,
    )
    isleSprites.sort((a, b) => a.depth - b.depth).forEach(x => sprites.push(x.el))

    // ---- вывески ----
    if (!showSigns) return
    if (I.capital) {
      signs.push(
        <div key="sign-cap" className="w-sign" style={{ left: 612, top: 12, width: 250 }}>
          <Link to="/game/city" className="flex items-center gap-2 rounded text-[var(--text)]" aria-label={`${capitalBrand ?? 'Столица'}, столица — открыть главный город`}>
            <i aria-hidden className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: 'var(--gold)', boxShadow: '0 0 0 3px var(--gold-soft)' }} />
            <b className="text-[15px] font-bold leading-5">{capitalBrand ?? 'Столица'}</b>
            <span className="inline-flex h-5 items-center rounded-[5px] border border-[var(--gold-text)] px-[7px] text-xs font-semibold text-[var(--gold-text)]">столица</span>
          </Link>
          {capitalMoney ? (
            <p className="m-0 text-xs leading-4">
              <span className="text-[var(--muted)]">Выручка {monthOf(capitalMoney.ym)}: </span><b className="font-semibold">{somoni(capitalMoney.revenue)}</b>
              <span className="text-[var(--muted)]"> · прибыль </span><b className="font-semibold" style={{ color: capitalMoney.profit < 0 ? 'var(--late)' : 'var(--ok)' }}>{somoni(capitalMoney.profit)}</b>
            </p>
          ) : (
            <p className="m-0 text-xs leading-4 text-[var(--muted)]">Основной бизнес — приносит деньги</p>
          )}
          <div className="my-0.5 h-px bg-[var(--line)]" />
          <div className="flex items-center gap-[7px]">
            <b className="text-[13px] font-semibold leading-[18px]">Цитадель «{cit?.title ?? 'Своя студия'}»</b>
            {cit && <span className="ml-auto inline-flex h-5 items-center rounded-[5px] bg-[var(--lvl-bg)] px-[7px] text-xs font-bold text-[var(--lvl-fg)]">ур. {cit.level}</span>}
          </div>
          {cit ? (
            <div className="flex flex-col gap-1">
              <span className="flex justify-between text-xs leading-4">
                <span className="text-[var(--muted)]">{cit.nextLevel ? `стройка ур. ${cit.nextLevel}` : 'построена полностью'}</span>
                <b className="tabular-nums text-[var(--gold-text)]">{buildPct}%</b>
              </span>
              <ScaleBar pct={buildPct} color="var(--gold)" />
            </div>
          ) : (
            <span className="text-xs leading-4 text-[var(--muted)]">Сколько накоплено — в главном городе</span>
          )}
        </div>,
      )
      const spots: { left: number; top: number; width: number }[] = [{ left: 8, top: 312, width: 236 }, { left: 762, top: 236, width: 230 }]
      Ts.forEach((T, k) => {
        const sp = spots[k] ?? spots[0]
        const pf = port.get(T.t.id) ?? null
        const warn = !!pf && attentionWarn(pf.attention)
        signs.push(
          <div key={'sign-' + T.t.id} className="w-sign" style={{ left: sp.left, top: sp.top, width: sp.width, borderColor: warn ? 'var(--gold-line)' : 'var(--line)' }}>
            <Link to={href(T.t.id)} className="flex items-center gap-2 rounded text-[var(--text)]" aria-label={`Район ${label(T.t.id)}: уровень ${T.level}. Открыть город`}>
              <i aria-hidden className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: T.t.color, boxShadow: `0 0 0 3px ${T.t.color}33` }} />
              <b className="text-sm font-bold leading-[18px]">{label(T.t.id)}</b>
              <span className="text-xs text-[var(--muted)]">район</span>
              <span className="ml-auto inline-flex h-5 items-center rounded-[5px] bg-[var(--lvl-bg)] px-1.5 text-xs font-bold text-[var(--lvl-fg)]">ур. {T.level}</span>
            </Link>
            <PortfolioBits p={pf} />
            {T.late > 0 && <span className="inline-flex h-5 self-start items-center rounded-[5px] bg-[var(--late)] px-[7px] text-xs font-bold text-[var(--late-ink)]">просрочено {T.late}</span>}
          </div>,
        )
      })
    } else {
      const T = Ts[0]
      if (!T) return
      const pf = port.get(T.t.id) ?? null
      const warn = !!pf && attentionWarn(pf.attention)
      const sp = SIGN_SPOTS[I.spot] ?? { left: 8, top: 8 }
      const pathNow = T.t.stage === 'Запуск' ? 'Пилоты' : T.t.stage
      const idx = world.startupPath.indexOf(pathNow)
      const idleN = T.buildings.filter(x => x.state === 'idle').length
      signs.push(
        <div key={'sign-' + T.t.id} className="w-sign" style={{ ...sp, width: 230, borderColor: warn ? 'var(--gold-line)' : 'var(--line)' }}>
          <Link to={href(T.t.id)} className="flex items-center gap-2 rounded text-[var(--text)]" aria-label={`${T.t.brand || T.t.name}: открыть город`}>
            <i aria-hidden className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: T.t.color, boxShadow: `0 0 0 3px ${T.t.color}33` }} />
            <b className="text-[15px] font-bold leading-5">{T.t.brand || T.t.name}</b>
            <span className="text-xs text-[var(--muted)]">проект</span>
            {T.t.stage && <span className="ml-auto inline-flex h-5 items-center whitespace-nowrap rounded-[5px] border border-[var(--line)] px-[7px] text-xs font-semibold">{T.t.stage}</span>}
          </Link>
          {world.startupPath.length > 0 && T.t.kind !== 'agency' && (
            <div role="img" aria-label={`Путь стартапа: ${world.startupPath.map((n, k) => n + (k === idx ? ' (сейчас)' : k < idx ? ' (пройдено)' : '')).join(', ')}`} className="flex items-center">
              {world.startupPath.map((n, k) => (
                <span key={n} className="flex items-center">
                  {k > 0 && <i className="inline-block h-0.5 w-2" style={{ background: k <= idx ? 'var(--ok)' : 'var(--line)' }} />}
                  <i className="inline-block h-2.5 w-2.5 rounded-full border-2"
                    style={{ background: k < idx ? 'var(--ok)' : k === idx ? 'var(--gold)' : 'transparent', borderColor: k < idx ? 'var(--ok)' : k === idx ? 'var(--gold)' : 'var(--line)', boxShadow: k === idx ? '0 0 0 3px var(--gold-soft)' : 'none' }} />
                </span>
              ))}
              <span className="ml-2 whitespace-nowrap text-xs leading-4 text-[var(--muted)]">сейчас: <b className="font-semibold text-[var(--text)]">{pathNow || '—'}</b></span>
            </div>
          )}
          <PortfolioBits p={pf} />
          {(idleN > 0 || T.late > 0) && (
            <span className="flex flex-wrap gap-1">
              {idleN > 0 && <span className="inline-flex h-5 items-center rounded-[5px] border border-dashed border-[var(--vac-line)] bg-[var(--vac-bg)] px-[7px] text-xs font-semibold text-[var(--vac-ink)]">нет людей: {idleN} из {T.buildings.length}</span>}
              {T.late > 0 && <span className="inline-flex h-5 items-center rounded-[5px] bg-[var(--late)] px-[7px] text-xs font-bold text-[var(--late-ink)]">просрочено {T.late}</span>}
            </span>
          )}
        </div>,
      )
    }
  })

  // ---- мосты и идущие по ним люди ----
  const bridgeEls: ReactNode[] = []
  const walkers: ReactNode[] = []
  bridges.forEach((br, k) => {
    const { a, b } = bridgeBetween(br.a, br.b)
    const g = bridgeShape(a, b)
    bridgeEls.push(
      <g key={'br' + br.key}>
        <path d={g.piers} fill="none" stroke="var(--bridge)" strokeWidth={2.4} strokeLinecap="round" />
        <path d={g.shadow} fill="none" stroke="rgba(0,0,0,.28)" strokeWidth={11} strokeLinecap="round" />
        <path d={g.d} fill="none" stroke="var(--bridge-deck)" strokeWidth={12} />
        <path d={g.d} fill="none" stroke="var(--bridge)" strokeWidth={8} strokeDasharray="2.5 3.5" />
        <path d={g.rails} fill="none" stroke="var(--bridge)" strokeWidth={1.2} />
      </g>,
    )
    const wk = br.people[0]
    if (wk && walkers.length < 3) {
      walkers.push(
        <div key={'wk' + br.key} className="walker" aria-hidden
          style={{ position: 'absolute', left: 0, top: 0, width: 24, height: 30, pointerEvents: 'none', willChange: 'transform', offsetPath: `path('${line([g.mid, b, a, g.mid])}')`, offsetAnchor: `12px ${NSZ}px`, animationDuration: `${18 + k * 5}s`, animationDelay: `-${3 + k * 4}s` } as CSSProperties}>
          <span style={{ position: 'absolute', left: 3, bottom: 2, width: 18, height: 5, borderRadius: '50%', background: 'rgba(0,0,0,.35)' }} />
          <span style={{ position: 'absolute', left: 2, top: 2 }}><Npc look={wk.look} size={NSZ} walk /></span>
        </div>,
      )
    }
  })

  return { islandsSvg, sprites, overlays, signs, bridgeEls, walkers }
  }, [isles, byTown, port, calc, showSigns, cit, buildPct, bridges, capitalBrand, capitalMoney, world.startupPath, go, presenceOf])

  const moves = (world.moves ?? []).slice(0, 3)
  const invested = Math.round(Number(world.investedShare) || 0)

  return (
    <div className="gm mx-auto flex w-full max-w-7xl flex-col gap-4">
      <header className="flex flex-col gap-3">
        <GameTabs />
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-col gap-px">
            <h1 className="m-0 text-xl font-semibold leading-[26px] tracking-[-0.01em]">Мои бизнесы</h1>
            <p className="m-0 text-xs leading-4 text-[var(--muted)]">
              {capitalBrand ? `${capitalBrand} — основной бизнес` : 'Бизнесы'}{islandsN ? ` и ${islandsN} ${plural(islandsN, 'проект', 'проекта', 'проектов')}` : ''}
            </p>
          </div>
          {staff.length > 0 && (
            <p className="m-0 inline-flex min-w-0 items-center gap-2 text-[13px] leading-[18px] sm:ml-auto" title="По «Сменам», без основателя">
              <PresenceDot presence="working" />
              <span className="min-w-0">{presenceSummary(staff)}</span>
            </p>
          )}
        </div>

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

      <GameStage title="Бизнесы" formats={['schema', 'city', 'list']} format={format} onFormat={setFormat}>
        {format === 'schema' && <WorldSchema world={world} calc={calc} />}
        {format === 'list' && <WorldList world={world} calc={calc} />}
        {/* «Город»: карта всегда в DOM (в других форматах скрыта) — её размер, пауза анимаций
            и перемещение живут своими наблюдателями; вид карты при смене формата не теряется. */}
        <section aria-label="Карта бизнесов, вид сверху" className={format === 'city' ? 'flex min-w-0 flex-col self-start overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--water)]' : 'hidden'}>
          <div ref={wrap} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта бизнесов. ${PZ_HINT}`}
            className="gm-map g-pz relative w-full overflow-hidden"
            style={{ height: WORLD_CANVAS_H * s, background: 'radial-gradient(ellipse 62% 58% at 48% 44%, var(--sea-hi), transparent 72%), repeating-linear-gradient(26.565deg, var(--wave) 0 1px, transparent 1px 34px), repeating-linear-gradient(-26.565deg, var(--wave) 0 1px, transparent 1px 34px), var(--water)' }}>
            <div ref={layer} className="g-pz-layer">
            <div className="absolute top-0" style={{ width: WORLD_CANVAS_W, height: WORLD_CANVAS_H, transform: `scale(${s})`, transformOrigin: '0 0', left: Math.max(0, (w - WORLD_CANVAS_W * s) / 2) }}>
              <svg aria-hidden width={WORLD_CANVAS_W} height={WORLD_CANVAS_H} viewBox={`0 0 ${WORLD_CANVAS_W} ${WORLD_CANVAS_H}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
                <defs>
                  <linearGradient id="w-gnd" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor="#1C2533" /><stop offset="1" stopColor="#18202B" /></linearGradient>
                  <linearGradient id="w-gnd-dim" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor="#151D28" /><stop offset="1" stopColor="#121923" /></linearGradient>
                </defs>
                {map.bridgeEls}
                {map.islandsSvg}
              </svg>
              {map.sprites}
              {map.walkers}
              {map.overlays}
              {map.signs}
            </div>
            </div>
            <PanZoomControls api={pz} />
          </div>
          <div role="note" aria-label="Как читать карту" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-xs leading-4 text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-3 w-4 rounded-[3px] border-2 border-dashed border-[var(--gold)]" />Золотой пунктир — проект без вашего внимания</span>
            <span className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-3 w-4 rounded-[3px] border border-dashed border-[var(--vac-line)]" />Тёмное здание — нет людей</span>
            <span className="inline-flex items-center gap-1.5"><ArrowUp size={13} aria-hidden className="text-[var(--gold-text)]" />Скоро улучшится</span>
            <span className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-[7px] w-[22px] rounded-sm" style={{ background: 'repeating-linear-gradient(90deg, var(--bridge) 0 3px, transparent 3px 6px)' }} />Мост — человек в нескольких бизнесах</span>
            <span className="ml-auto">Нажмите на остров или район — откроется город</span>
          </div>
        </section>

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
    </div>
  )
}

/** Габариты многоугольника и clip-path в процентах — для ссылки по форме острова. */
function bounds(poly: Pt[]) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  const w = Math.max(...xs) - x || 1, h = Math.max(...ys) - y || 1
  return { x: r1(x), y: r1(y), w: r1(w), h: r1(h), clip: poly.map(p => `${r1((p[0] - x) / w * 100)}% ${r1((p[1] - y) / h * 100)}%`).join(', ') }
}
