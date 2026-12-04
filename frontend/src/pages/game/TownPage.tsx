// «Город бизнеса» /game/town/:id (04.12.2026, docs/GAME_SPEC.md §1, §5) — только
// основателю. Вид — по макету Town.dc.html (стратегия: вкладки городов, полоса
// ресурсов, изометрическая карта, мини-карта, карточка выбранного здания,
// «Свободные рабочие», команда снизу), на телефоне — по MobileTown.
// «Закрепить» создаёт настоящую задачу CRM (POST /game/assign).
// Правки основателя (построить, переместить, переименовать, план, источник
// цифры, дорога, снести) копятся в черновике и уходят одной кнопкой
// «Сохранить изменения» (PUT /game/world) — без случайных полусохранений.
//
// 04.12.2026 (владелец): карту двигают и приближают (usePanZoom — вместо прокрутки; мини-карта
// и «+ / − / как было» в панели инструментов), нажатие на здание или человека — маленькое окно
// прямо над ним (GamePopover): у ручных зданий там же «−1 / +1 / вписать» (QuickFact — сразу
// PUT /game/world, без режима правки) и «Дать задачу» (окно «Закрепить»). Форматы «Город /
// Схема / Список» и полный экран — GameStage. Только имена людей, без должностей.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  ArrowUp, Castle, ChevronLeft, CircleDot, ClipboardList, Clock, Hammer, Map as MapIcon, Maximize2, Minus, MousePointer2, Plus,
  Route, SlidersHorizontal, Star, Target, AlertTriangle, UserPlus, Users, X,
} from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import useNarrow from '@/hooks/useNarrow'
import { gameApi, gameKeys, type GameAssignBody } from '@/services/game.api'
import type { BuildingKind, BuildingSource, Town, TownBuilding, WorldView } from '@/types/game'
import Building from '@/components/game/Building'
import Npc from '@/components/game/Npc'
import { iso } from '@/lib/game/iso'
import { CountUp, usePauseWhenHidden } from '@/lib/game/gameMotion'
import { PZ_HINT, usePanZoom } from '@/lib/game/usePanZoom'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat } from '@/components/game/GameStage'
import PresenceDot from '@/components/game/PresenceDot'
import { GameError, GameSkeleton } from './founderKit'
import { errorText } from './gameUi'
import TownMap, { VIEW_H, VIEW_W, VIEW_X, VIEW_Y, statusOf, type Tool, type TownMapProps } from './town/TownMap'
import type { AssignDraft } from './town/AssignDialog'
import TownSchema, { TownList } from './town/TownSchema'
import QuickFact from './town/QuickFact'
import { useTownDraft } from './town/draftStore'
import { ScaleBar, useGameNavigate } from './town/townUi'
import { AttentionRing, MomentumLine, TeamEnergy, attentionWarn } from './town/portfolioUi'
import { calcWorld, type BuildingCalc, type WorkerCalc } from './town/townCalc'
import {
  BUILDING_KINDS, ROLE_KINDS, WORLD_H, WORLD_W, addBuilding, addRoad, clamp, freeSpotNear, groupTowns, kindInfo,
  num, patchBuilding, removeBuilding, removeRoad, snap8, sourceLabel, spotFromGround, toConfig,
  townShortName, unsavedBuildingIds, upgradedFields, withSourceType,
} from './town/townLib'
import './town/town.css'

// Редактор здания, настройки бизнеса и окно «Закрепить» нужны не всегда — грузим по требованию.
const AssignDialog = lazy(() => import('./town/AssignDialog'))
const EditPanel = lazy(() => import('./town/EditPanel'))
const BusinessPanel = lazy(() => import('./town/BusinessPanel'))
const PanelFallback = () => <div aria-hidden className="h-[360px] animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--hud)] motion-reduce:animate-none" />

export default function TownPage() {
  const user = useAuthStore(s => s.user)
  const allowed = canSeeCeo(user)
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, enabled: allowed, staleTime: 60_000, placeholderData: keepPreviousData })

  // Маршрут пускает основателя по роли, а «Войти как» видно только здесь:
  // сервер всё равно ответит 403 — говорим сразу и по-человечески.
  if (!allowed) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="page-title">Город бизнеса — для основателя</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400">
            {user?.impersonator
              ? 'Под чужой учёткой он не открывается. Вернитесь в свой аккаунт.'
              : 'Города бизнесов видит только основатель.'}
          </p>
          <Link to={user?.impersonator ? '/' : '/game/city'} className="btn-secondary mt-2 min-h-[44px]">
            {user?.impersonator ? 'На главную' : 'Открыть главный город'}
          </Link>
        </section>
      </div>
    )
  }
  if (q.isLoading) {
    return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4"><GameSkeleton blocks={[96, 520, 150, 110]} /></div>
  }
  if (q.isError || !q.data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <GameError error={q.error} fallback="Не удалось загрузить города бизнесов." onRetry={() => q.refetch()} />
      </div>
    )
  }
  return <TownScreen world={q.data} townId={id} />
}

/** Склонение имени в винительном: «Закрепить Мадину». */
function accusative(n: string): string {
  const l = n.slice(-1)
  if (l === 'а') return n.slice(0, -1) + 'у'
  if (l === 'я') return n.slice(0, -1) + 'ю'
  if (l === 'й') return n.slice(0, -1) + 'я'
  return n + 'а'
}

const stripJobs = (towns: WorldView['towns']): Town[] => towns.map(({ jobs: _jobs, ...t }) => t)

type Flash = { id: string; text: string; n: number } | null
/** Что показывает окно над объектом: здание (карта, схема, список) или человек у здания. */
type TownPop = { kind: 'b'; id: string } | { kind: 'n'; bid: string; jid: string }

function TownScreen({ world, townId }: { world: WorldView; townId: string }) {
  const go = useGameNavigate()
  const qc = useQueryClient()
  const narrow = useNarrow(720)

  // ---- черновик правок основателя: null — правок нет. Живёт в сторе: уход по меню CRM его не теряет ----
  const draft = useTownDraft(st => st.draft)
  const setDraft = useTownDraft(st => st.setDraft)
  const editTowns = useCallback((fn: (t: Town[]) => Town[]) => setDraft(d => fn(d ?? stripJobs(world.towns))), [world.towns, setDraft])
  const baseTowns = draft ?? world.towns
  const serverIds = useMemo(() => world.towns.flatMap(t => t.buildings.map(b => b.id)), [world.towns])
  // В черновике «сделано» у зданий с цифрой из CRM берём свежее с сервера (ревью 04.12.2026):
  // черновик снят в момент первой правки, а задачи закрываются и после.
  const viewTowns: WorldView['towns'] = useMemo(
    () => baseTowns.map(t => {
      const st = world.towns.find(x => x.id === t.id)
      const buildings = !draft ? t.buildings : t.buildings.map(b => {
        if (b.source.type === 'manual') return b
        const sb = st?.buildings.find(x => x.id === b.id)
        return sb && sb.source.type === b.source.type && sb.source.direction === b.source.direction ? { ...b, fact: sb.fact } : b
      })
      return { ...t, buildings, jobs: st?.jobs ?? [] }
    }),
    [baseTowns, world.towns, draft],
  )
  const calc = useMemo(() => calcWorld(world.team, viewTowns), [world.team, viewTowns])
  const ti = viewTowns.findIndex(t => t.id === townId)
  const T = viewTowns[ti]
  const CT = calc.towns[ti]
  const unsaved = useMemo(() => unsavedBuildingIds(draft, world.towns), [draft, world.towns])

  // ---- выбор, инструменты, окна ----
  const [sel, setSel] = useState<string | null>(null)
  const [focusJob, setFocusJob] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool | 'near'>('select')
  const [roadFrom, setRoadFrom] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [bizOpen, setBizOpen] = useState(false)
  const [assign, setAssign] = useState<AssignDraft | null>(null)
  const [ghost, setGhost] = useState<{ id: string } | null>(null)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const [flash, setFlash] = useState<Flash>(null)
  const [pop, setPop] = useState<Flash>(null)
  // Формат вида (Город / Схема / Список) и окно над объектом.
  const [format, setFormat] = useStageFormat('town', ['city', 'schema', 'list'], 'city')
  const bp = useGamePopover<TownPop>()
  const scroller = useRef<HTMLDivElement>(null)
  const mapLayer = useRef<HTMLDivElement>(null)
  const frameRef = useRef<SVGRectElement>(null)
  const zoomLabel = useRef<HTMLSpanElement>(null)
  // карта вне экрана или вкладка скрыта — движение на карте стоит
  const mapBox = useRef<HTMLElement>(null)
  usePauseWhenHidden(mapBox)
  const board = useRef<HTMLDivElement>(null)
  const npcDrag = useRef<{ id: string; sx: number; sy: number; moved: boolean } | null>(null)
  const justDropped = useRef(false)

  // при смене города — выбрать ближайшее улучшение (или первое здание), сбросить инструменты
  useEffect(() => {
    const c = calc.towns[viewTowns.findIndex(t => t.id === townId)]
    setSel(c ? (c.next?.id ?? c.t.buildings[0]?.id ?? null) : null)
    setTool('select'); setRoadFrom(null); setEditOpen(false); setBizOpen(false); setFocusJob(null); setFlash(null); setPop(null)
    bp.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [townId])

  // предупредить о несохранённых правках при уходе со страницы
  useEffect(() => {
    if (!draft) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [draft])

  const showFlash = (id: string, text: string) => {
    const tok = { id, text, n: Date.now() }
    setFlash(tok)
    window.setTimeout(() => setFlash(f => (f === tok ? null : f)), 1800)
  }
  const showPop = (id: string, text: string) => {
    const tok = { id, text, n: Date.now() }
    setPop(tok)
    window.setTimeout(() => setPop(f => (f === tok ? null : f)), 1700)
  }

  // ---- масштаб карты: доска по окну карты (s), поверх — зум и перемещение окна (usePanZoom) ----
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const sync = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [format])
  const fit = box.w > 0 ? clamp(Math.min(box.w / VIEW_W, (box.h || 9999) / VIEW_H), 0.42, 1) : (narrow ? 0.45 : 0.8)
  const s = fit
  const compact = s < 0.62
  // Рамка мини-карты и подпись масштаба — прямо в DOM каждого кадра, без перерисовки страницы.
  const pz = usePanZoom(scroller, mapLayer, {
    active: format === 'city',
    storageKey: `game:view:town:${townId}`,
    bounds: () => ({ x: 0, y: 0, w: VIEW_W * s, h: VIEW_H * s + 8 }),
    onFrame: v => {
      const k = s * v.z
      if (zoomLabel.current) zoomLabel.current.textContent = `${Math.round(k * 100)}%`
      const r = frameRef.current, el = scroller.current
      if (!r || !el || !(k > 0)) return
      const ms = 236 / VIEW_W
      r.setAttribute('x', ((-v.x / v.z) / s * ms).toFixed(1))
      r.setAttribute('y', ((-v.y / v.z - 4) / s * ms).toFixed(1))
      r.setAttribute('width', Math.min(236, el.clientWidth / k * ms).toFixed(1))
      r.setAttribute('height', Math.min(132, el.clientHeight / k * ms).toFixed(1))
    },
  })

  // Обработчики карты — постоянные ссылки (карта — memo и не перерисовывается от чужих состояний).
  type MapHandlers = Pick<TownMapProps, 'onBuilding' | 'onGround' | 'onMove' | 'onPerson' | 'onWalker'>
  const mapHandlers = useRef<MapHandlers | null>(null)
  const mapCb: MapHandlers = useMemo(() => ({
    onBuilding: (id, el) => mapHandlers.current?.onBuilding(id, el),
    onGround: (x, y) => mapHandlers.current?.onGround(x, y),
    onMove: (id, x, y) => mapHandlers.current?.onMove(id, x, y),
    onPerson: (b, j, el) => mapHandlers.current?.onPerson(b, j, el),
    onWalker: w => mapHandlers.current?.onWalker(w),
  }), [])

  // «призрак» перетаскиваемого человека едет transform'ом, без перерисовки страницы
  const ghostEl = useRef<HTMLDivElement | null>(null)
  const ghostPos = useRef({ x: 0, y: 0, raf: 0 })
  const placeGhost = () => {
    const el = ghostEl.current, g = ghostPos.current
    g.raf = 0
    if (el) el.style.transform = `translate3d(${g.x}px, ${g.y}px, 0) translate(-50%, -88%)`
  }
  const prefetchWorld = useCallback(() => { qc.prefetchQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, staleTime: 60_000 }) }, [qc])
  const prefetchCity = useCallback(() => { qc.prefetchQuery({ queryKey: gameKeys.city, queryFn: gameApi.city, staleTime: 60_000 }) }, [qc])

  // ---- мутации ----
  const save = useMutation({
    mutationFn: () => gameApi.saveWorld(toConfig(draft ?? stripJobs(world.towns))),
    onSuccess: data => {
      qc.setQueryData(gameKeys.world, data)
      setDraft(null)
      toast.success('Изменения сохранены')
    },
    onError: e => { toast.error(errorText(e, 'Не удалось сохранить изменения. Попробуйте ещё раз.')) },
  })
  const assignM = useMutation({
    mutationFn: (body: GameAssignBody) => gameApi.assign(body),
    onSuccess: (data, body) => {
      qc.setQueryData(gameKeys.world, data)
      qc.invalidateQueries({ queryKey: ['tasks'] })
      setAssign(null)
      setSel(body.buildingId)
      const m = world.team.find(x => x.id === body.userId)
      if (m) showFlash(body.buildingId, `${m.name} ${m.gender === 'f' ? 'закреплена' : 'закреплён'}`)
      const b = T?.buildings.find(x => x.id === body.buildingId)
      showPop(body.buildingId, body.units > 0 ? `+${body.units} ${b?.unit ?? ''}` : '+1 человек')
      toast.success('Задача создана — она уже в «Задачах» у сотрудника')
    },
    onError: e => { toast.error(errorText(e, 'Не удалось закрепить. Задача не создана.')) },
  })

  // «Быстрые цифры» (QuickFact): ручная цифра здания сохраняется сразу тем же PUT /game/world —
  // берём серверную версию мира с новой цифрой (черновик правок не отправляем, в нём цифру
  // тоже меняем, чтобы «Сохранить изменения» её не откатил).
  const factSeq = useRef(0)
  const saveFact = useMutation({
    mutationFn: (_v: { townId: string; bid: string; fact: number }) => {
      const cur = qc.getQueryData<WorldView>(gameKeys.world) ?? world
      return gameApi.saveWorld(toConfig(cur.towns))
    },
    onMutate: ({ townId: tid, bid, fact }) => {
      qc.setQueryData<WorldView>(gameKeys.world, w => (w
        ? { ...w, towns: w.towns.map(t => (t.id === tid ? { ...t, buildings: t.buildings.map(b => (b.id === bid ? { ...b, fact } : b)) } : t)) }
        : w))
      setDraft(d => (d ? patchBuilding(d, tid, bid, { fact }) : d))
      return { seq: ++factSeq.current }
    },
    // Ответы могут прийти не по порядку: старый ответ не затирает более новую цифру.
    onSuccess: (data, _v, ctx) => { if (ctx?.seq === factSeq.current) qc.setQueryData(gameKeys.world, data) },
    onError: e => {
      void qc.invalidateQueries({ queryKey: gameKeys.world })
      toast.error(errorText(e, 'Не удалось сохранить цифру. Попробуйте ещё раз.'))
    },
  })

  if (!T || !CT) {
    return (
      <div className="gm mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="page-title">Такого бизнеса нет</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400">Возможно, его переименовали или убрали с карты.</p>
          <Link to="/game/world" className="btn-secondary mt-2 min-h-[44px]">Все бизнесы</Link>
        </section>
      </div>
    )
  }

  const bx = new Map(CT.buildings.map(x => [x.b.id, x]))
  // взгляд сверху: движение, внимание основателя и люди этого бизнеса (поправка владельца 04.12.2026)
  const pt = (world.portfolio ?? []).find(p => p.townId === T.id) ?? null
  const frees = calc.workers.filter(w => w.free)
  const pickNpc = tool.startsWith('npc:') ? tool.slice(4) : null
  const buildKind = tool.startsWith('build:') ? (tool.slice(6) as BuildingKind) : null
  const cx = sel ? bx.get(sel) ?? null : null
  const savedB = (bid: string): TownBuilding | null => world.towns.find(t => t.id === T.id)?.buildings.find(b => b.id === bid) ?? null

  // ---- действия ----
  const openAssign = (bid: string, npc: string | null) => {
    if (unsaved.has(`${T.id}:${bid}`)) {
      toast('Сначала сохраните изменения: новое здание сервер ещё не знает.')
      return
    }
    const b = T.buildings.find(x => x.id === bid)
    if (!b) return
    setAssign({ townId: T.id, buildingId: bid, userId: npc, title: b.name, amount: '', unit: 'h', units: '' })
    setSel(bid); setTool('select'); setRoadFrom(null); setGhost(null); setDropOn(null)
  }
  /** Быстрые цифры: новое здание (ещё не на сервере) — только в черновик, иначе — сразу на сервер. */
  const quickFact = (bid: string, fact: number) => {
    if (unsaved.has(`${T.id}:${bid}`)) { editTowns(ts => patchBuilding(ts, T.id, bid, { fact })); return }
    saveFact.mutate({ townId: T.id, bid, fact })
  }
  const upgrade = (bid: string) => {
    const b = T.buildings.find(x => x.id === bid)
    const f = b && upgradedFields(b)
    if (!f) return
    editTowns(ts => patchBuilding(ts, T.id, bid, f))
    showFlash(bid, `Улучшено! Ур. ${f.level}, новая цель — ${f.plan}`)
    showPop(bid, '+1 уровень')
  }
  const buildNear = (kind: BuildingKind, nearId: string | null) => {
    const anchor = (nearId && T.buildings.find(b => b.id === nearId)) || T.hall
    const spot = freeSpotNear(T, anchor.x + 176, anchor.y)
    if (!spot) { toast('Рядом нет места — выберите участок на карте.'); setTool(`build:${kind}`); return }
    const r = addBuilding(stripJobs(viewTowns), T.id, kind, spot, nearId, serverIds)
    setDraft(r.towns)
    setSel(r.id); setTool('select'); setEditOpen(true)
    showPop(r.id, '+1 здание')
  }
  const onBuilding = (bid: string, el?: HTMLElement) => {
    if (pickNpc) { openAssign(bid, pickNpc); return }
    if (tool === 'road') {
      if (!roadFrom) { setRoadFrom(bid); setSel(bid); return }
      if (roadFrom === bid) return
      editTowns(ts => addRoad(ts, T.id, roadFrom, bid))
      setRoadFrom(null); setTool('select'); setSel(bid)
      return
    }
    if (buildKind) return
    setSel(bid); setFocusJob(null)
    if (el) bp.toggle(el, { kind: 'b', id: bid })
  }
  const onGround = (gx: number, gy: number) => {
    if (buildKind) {
      let spot = spotFromGround(gx, gy)
      spot = freeSpotNear(T, spot.x, spot.y) ?? spot
      const r = addBuilding(stripJobs(viewTowns), T.id, buildKind, spot, null, serverIds)
      setDraft(r.towns)
      setSel(r.id); setTool('select'); setEditOpen(true)
      showPop(r.id, '+1 здание')
      return
    }
    if (sel || roadFrom || tool !== 'select') { setSel(null); setRoadFrom(null); setTool('select') }
  }
  const scrollTo = (bid: string) => {
    const b = T.buildings.find(x => x.id === bid)
    if (!b || format !== 'city') return
    const P = iso(b.x + 66, b.y + 66)
    pz.centerOn((P.X - VIEW_X) * s, (P.Y - VIEW_Y) * s + 4)
  }
  const selectAndShow = (bid: string) => { setSel(bid); setTool('select'); setRoadFrom(null); scrollTo(bid) }

  // ---- перетаскивание человека из «Команды» на здание ----
  const buildingAt = (clientX: number, clientY: number): string | null => {
    const el = board.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    // экранные пиксели на единицу доски: масштаб s × зум окна карты
    const k = r.width > 0 ? r.width / VIEW_W : s
    const X = (clientX - r.left) / k + VIEW_X, Y = (clientY - r.top) / k + VIEW_Y
    const list = [...T.buildings].sort((a, c) => (c.x + c.y) - (a.x + a.y))
    for (const b of list) {
      const P = iso(b.x + 66, b.y + 66)
      if (X >= P.X - 62 && X <= P.X + 78 && Y >= P.Y - 100 && Y <= P.Y + 104) return b.id
    }
    return null
  }
  const dockDown = (e: RPointerEvent<HTMLButtonElement>, wid: string) => {
    npcDrag.current = { id: wid, sx: e.clientX, sy: e.clientY, moved: false }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* jsdom */ }
  }
  const dockMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = npcDrag.current
    if (!d) return
    if (!d.moved && Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 6) return
    d.moved = true
    ghostPos.current.x = e.clientX; ghostPos.current.y = e.clientY
    if (!ghost || ghost.id !== d.id) setGhost({ id: d.id })
    else if (!ghostPos.current.raf) ghostPos.current.raf = requestAnimationFrame(placeGhost)
    const t = buildingAt(e.clientX, e.clientY)
    if (t !== dropOn) setDropOn(t)
  }
  const dockUp = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = npcDrag.current
    npcDrag.current = null
    if (!d || !d.moved) return
    justDropped.current = true
    window.setTimeout(() => { justDropped.current = false }, 0)
    const target = buildingAt(e.clientX, e.clientY)
    setGhost(null); setDropOn(null)
    if (target) openAssign(target, d.id)
  }
  const dockClick = (wid: string) => {
    if (justDropped.current) { justDropped.current = false; return }
    setTool(t => (t === `npc:${wid}` ? 'select' : `npc:${wid}`)); setRoadFrom(null)
  }

  mapHandlers.current = {
    onBuilding,
    onGround,
    onMove: (bid, x, y) => editTowns(ts => patchBuilding(ts, T.id, bid, { x, y })),
    onPerson: (bid, jid, el) => { setSel(bid); setFocusJob(jid); setTool('select'); setRoadFrom(null); bp.toggle(el, { kind: 'n', bid, jid }) },
    onWalker: wid => { setTool(`npc:${wid}`); setRoadFrom(null) },
  }

  // ---- «Главный ход»: один лучший следующий шаг для этого города ----
  const idleList = CT.buildings.filter(x => x.state === 'idle')
  const needList = [...idleList, ...CT.buildings.filter(x => x.state === 'short')]
  const readyList = CT.buildings.filter(x => x.state === 'ready' && (num(x.b.level) || 1) < 5)
  const bestFor = (w: WorkerCalc, list: BuildingCalc[]) => {
    const ks = ROLE_KINDS[w.role] ?? []
    return list.find(x => ks.includes(x.b.type)) ?? list[0] ?? null
  }
  const fw0 = frees[0] ?? null
  let move: { text: string; sub: string; w: WorkerCalc | null; btn: string; gold: boolean; run: () => void } | null = null
  if (T.kind !== 'agency' && idleList.length) {
    const tgt = fw0 ? bestFor(fw0, idleList)! : idleList[0]
    move = {
      text: `${townShortName(T)} стоит без людей — закрепите кого-то или наймите`,
      sub: `Без людей ${idleList.length} из ${CT.buildings.length}${fw0 ? `. Начать с «${tgt.b.name}»` : ''}`,
      w: fw0, btn: fw0 ? `Закрепить ${accusative(fw0.name)}` : `Показать «${tgt.b.name}»`, gold: true,
      run: () => (fw0 ? openAssign(tgt.b.id, fw0.id) : selectAndShow(tgt.b.id)),
    }
  } else if (fw0 && cx && (cx.state === 'idle' || cx.state === 'short')) {
    move = {
      text: `${fw0.gender === 'f' ? 'Свободна' : 'Свободен'} ${fw0.name} — закрепите`,
      sub: cx.state === 'idle' ? 'Здесь никто не работает' : 'Работы не хватит до плана',
      w: fw0, btn: `Закрепить за «${cx.b.name}»`, gold: false, run: () => openAssign(cx.b.id, fw0.id),
    }
  } else if (fw0 && needList.length) {
    const nx = bestFor(fw0, needList)!
    move = {
      text: `${fw0.gender === 'f' ? 'Свободна' : 'Свободен'} ${fw0.name} — в «${nx.b.name}» ${nx.state === 'idle' ? 'нет людей' : 'не хватает рук'}`,
      sub: '', w: fw0, btn: `Закрепить за «${nx.b.name}»`, gold: false, run: () => openAssign(nx.b.id, fw0.id),
    }
  } else if (readyList.length) {
    const rx = readyList[0]
    move = {
      text: `«${rx.b.name}» можно улучшить`, sub: `План выполнен: ${num(rx.b.fact)} из ${num(rx.b.plan)} ${rx.b.unit}`,
      w: null, btn: 'Улучшить', gold: true, run: () => { selectAndShow(rx.b.id); upgrade(rx.b.id) },
    }
  }

  // ---- путь стартапа ----
  const pathNow = T.stage === 'Запуск' ? 'Пилоты' : T.stage
  const pathIdx = world.startupPath.indexOf(pathNow)
  const showPath = T.kind !== 'agency' && world.startupPath.length > 0

  // ---- подсказка по инструменту ----
  const hint = pickNpc ? `${world.team.find(m => m.id === pickNpc)?.name ?? ''}: нажмите здание. Зелёным — где не хватает людей`
    : buildKind ? `Нажмите на свободное место — там встанет «${kindInfo(buildKind).name}»`
      : tool === 'road' ? (roadFrom ? `Дорога от «${T.buildings.find(b => b.id === roadFrom)?.name ?? ''}»: нажмите, куда она ведёт` : 'Нажмите здание, откуда идёт дорога')
        : ''
  const paletteOn = tool === 'build' || tool === 'near'
  const cancelTool = () => { setTool('select'); setRoadFrom(null) }

  // ---- мини-карта ----
  const MS = 236 / VIEW_W
  const mm = (X: number, Y: number) => ({ x: (X - VIEW_X) * MS, y: (Y - VIEW_Y) * MS })
  const groundMM = [iso(0, 0), iso(WORLD_W, 0), iso(WORLD_W, WORLD_H), iso(0, WORLD_H)].map(p => { const m = mm(p.X, p.Y); return `${m.x.toFixed(1)},${m.y.toFixed(1)}` }).join(' ')
  const roadsMM = T.roads.map(([a, c]) => {
    const A = T.buildings.find(b => b.id === a), B = T.buildings.find(b => b.id === c)
    if (!A || !B) return ''
    const p1 = iso(A.x + 66, A.y + 66), p2 = iso(B.x + 66, A.y + 66), p3 = iso(B.x + 66, B.y + 66)
    return [p1, p2, p3].map((p, i) => { const m = mm(p.X, p.Y); return `${i ? 'L' : 'M'} ${m.x.toFixed(1)} ${m.y.toFixed(1)}` }).join(' ')
  }).join(' ') || 'M0 0'
  const hallMM = (() => { const P = iso(T.hall.x + 66, T.hall.y + 66); return mm(P.X, P.Y) })()

  // ---- полоса ресурсов ----
  const res = [
    { key: 'lvl', label: 'уровень города', n: CT.level, suffix: '', value: '', Icon: Castle, tint: 'var(--gold-soft)', color: 'var(--gold-text)', valColor: 'var(--text)', bar: null as number | null },
    { key: 'plan', label: T.kind !== 'agency' ? 'план этапа' : 'план месяца', n: CT.planPct, suffix: '%', value: '', Icon: Target, tint: 'var(--ok-soft)', color: 'var(--ok)', valColor: 'var(--text)', bar: CT.planPct },
    { key: 'jobs', label: 'в работе', n: CT.jobs, suffix: '', value: '', Icon: ClipboardList, tint: 'var(--tip-bg)', color: 'var(--work)', valColor: 'var(--text)', bar: null },
    { key: 'late', label: 'просрочено', n: CT.late, suffix: '', value: '', Icon: Clock, tint: 'var(--late-soft)', color: 'var(--late)', valColor: CT.late ? 'var(--late)' : 'var(--text)', bar: null },
    { key: 'ppl', label: 'заняты / свободны', n: null as number | null, suffix: '', value: `${CT.people} / ${frees.length}`, Icon: Users, tint: 'var(--tip-bg)', color: 'var(--accent-text)', valColor: 'var(--text)', bar: null },
  ]
  const nxt = CT.next

  // ---- карточка выбранного ----
  const card = cx ? (() => {
    const b = cx.b, L = num(b.level) || 1, plan = num(b.plan), maxed = L >= 5, up = cx.state, canUp = up === 'ready' && !maxed
    const afterPct = plan ? Math.min(100, Math.round(cx.after / plan * 100)) : 0
    const stLine = up === 'eta' ? `Ур. ${L + 1} через ${cx.etaShort} — ${cx.etaDay}`
      : up === 'ready' ? (maxed ? 'Максимальный уровень' : `Можно улучшить до ур. ${L + 1}`)
        : up === 'short' ? `Хватит до ${cx.after} из ${plan} — нужно ещё ${cx.missing}`
          : 'Здесь никто не работает'
    const stColor = up === 'eta' ? 'var(--ok)' : up === 'ready' ? 'var(--gold-text)' : up === 'short' ? 'var(--text)' : 'var(--muted)'
    const StIcon = up === 'eta' ? ArrowUp : up === 'ready' ? Star : up === 'short' ? AlertTriangle : CircleDot
    const isUnsaved = unsaved.has(`${T.id}:${b.id}`)
    return { b, L, plan, maxed, up, canUp, afterPct, stLine, stColor, StIcon, isUnsaved }
  })() : null

  const cmds = card ? [
    { key: 'up', label: 'Улучшить', Icon: ArrowUp, off: !card.canUp, gold: card.canUp, on: false,
      title: card.canUp ? `Улучшить до ур. ${card.L + 1}` : card.maxed ? 'Максимальный уровень' : 'Станет доступно, когда план выполнен', run: () => upgrade(card.b.id) },
    { key: 'pin', label: 'Закрепить', Icon: UserPlus, off: false, gold: false, on: false, title: 'Закрепить сотрудника — создаст задачу в CRM', run: () => openAssign(card.b.id, null) },
    { key: 'road', label: 'Дорога', Icon: Route, off: false, gold: false, on: tool === 'road', title: 'Провести дорогу от этого здания',
      run: () => { if (tool === 'road') cancelTool(); else { setTool('road'); setRoadFrom(card.b.id) } } },
    { key: 'near', label: 'Построить рядом', Icon: Hammer, off: false, gold: false, on: tool === 'near', title: 'Новое здание рядом, сразу с дорогой',
      run: () => setTool(t => (t === 'near' ? 'select' : 'near')) },
    { key: 'edit', label: 'Настроить', Icon: SlidersHorizontal, off: false, gold: false, on: editOpen, title: 'Название, цифры, источник, вид, снос',
      run: () => setEditOpen(o => !o) },
  ] : []

  const groups = groupTowns(viewTowns)
  const mapH: CSSProperties['height'] = narrow ? 'max(340px, 56vh)' : 'clamp(420px, 64vh, 680px)'

  // ================= РАЗМЕТКА =================
  const header = (
    <header className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <Link to="/game/world" aria-label="Все бизнесы" title="Все бизнесы" onPointerEnter={prefetchCity} onFocus={prefetchCity}
          className="inline-flex h-11 flex-none items-center gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-2.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--text)] lg:h-[38px]">
          <ChevronLeft size={18} aria-hidden />{!narrow && 'Все бизнесы'}
          {narrow && <MapIcon size={18} aria-hidden />}
        </Link>
        <nav aria-label="Города" className="gm-scroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-0.5">
          {groups.map(g => (
            <div key={g.name} role="group" aria-label={g.name} className="flex flex-none items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--card)] p-[3px]">
              <span aria-hidden className="whitespace-nowrap px-2 text-xs font-bold text-[var(--muted)]">{g.name}</span>
              {g.towns.map(t => {
                const on = t.id === T.id
                const late = calc.towns[viewTowns.indexOf(t)]?.late ?? 0
                return (
                  <button key={t.id} type="button" aria-current={on ? 'page' : undefined}
                    aria-label={`${t.name}${late ? `, просрочено ${late}` : ''}`}
                    title={`${t.name}${t.kind !== 'agency' && t.stage ? ` — ${t.stage}` : ''}. ${t.sub}`}
                    onClick={() => { if (!on) go(`/game/town/${t.id}`) }}
                    onPointerEnter={prefetchWorld} onFocus={prefetchWorld}
                    className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-[9px] px-3 text-sm font-semibold lg:h-9"
                    style={{ background: on ? 'var(--card-2)' : 'transparent', color: on ? 'var(--text)' : 'var(--muted)' }}>
                    <i aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: t.color, boxShadow: on ? `0 0 0 3px ${t.color}40` : 'none' }} />
                    {townShortName(t)}
                    {late > 0 && <span aria-hidden className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-[var(--late)] px-1.5 text-xs font-bold text-[var(--late-ink)]">{late}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
        <button type="button" onClick={() => setBizOpen(o => !o)} aria-pressed={bizOpen}
          aria-label="Настройки бизнеса" title="Команда, проекты CRM, направления и доля вашего внимания"
          className="inline-flex h-11 flex-none items-center gap-1.5 rounded-[10px] border px-3 text-sm font-semibold lg:h-[38px]"
          style={{ borderColor: bizOpen ? 'var(--accent)' : 'var(--line)', background: bizOpen ? 'var(--accent)' : 'var(--card)', color: bizOpen ? '#FFFFFF' : 'var(--text)' }}>
          <SlidersHorizontal size={16} aria-hidden />{!narrow && 'Настройки бизнеса'}
        </button>
      </div>
      {draft && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--gold-line)] bg-[var(--gold-soft)] px-3 py-2">
          <span className="min-w-0 flex-1 text-[13px] font-semibold text-[var(--gold-text)]">Есть несохранённые изменения карты</span>
          <button type="button" onClick={() => setDraft(null)} disabled={save.isPending}
            className="h-11 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 text-[13px] font-medium lg:h-9">Отменить правки</button>
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending}
            className="h-11 rounded-[10px] bg-[var(--gold)] px-4 text-[13px] font-semibold text-[var(--gold-btn-ink)] lg:h-9">
            {save.isPending ? 'Сохраняю…' : 'Сохранить изменения'}
          </button>
        </div>
      )}
    </header>
  )

  const resources = (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-xl border border-[var(--line)] bg-[var(--strip)] px-3 py-1.5">
      <h1 className="m-0 mr-2 whitespace-nowrap text-base font-bold leading-[22px]">{T.name}</h1>
      <ul aria-label="Ресурсы города" className="m-0 flex flex-1 list-none flex-wrap items-center gap-1 p-0">
        {res.map(r => (
          <li key={r.key} className="flex h-10 flex-none items-center gap-2 px-2">
            <span aria-hidden className="inline-flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: r.tint, color: r.color }}><r.Icon size={16} /></span>
            <span className="flex flex-col gap-px">
              <span className="flex items-center gap-1.5">
                <b className="text-base font-bold leading-5 tabular-nums" style={{ color: r.valColor }}>
                  {r.n !== null ? <CountUp value={r.n} format={v => `${Math.round(v)}${r.suffix}`} /> : r.value}
                </b>
                {r.bar !== null && <ScaleBar pct={r.bar} color="var(--ok)" className="w-11" />}
              </span>
              <span className="text-xs leading-[15px] text-[var(--muted)]">{r.label}</span>
            </span>
          </li>
        ))}
      </ul>
      {pt && (
        <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 px-1">
          <MomentumLine m={pt.momentum} compact={narrow} />
          <span className="flex items-center gap-1.5" title={pt.attention.text}>
            <AttentionRing a={pt.attention} size={32} />
            <span className="flex flex-col text-xs leading-[15px]">
              <span className="text-[var(--muted)]">ваше внимание</span>
              <b className="font-semibold" style={{ color: attentionWarn(pt.attention) ? 'var(--gold-text)' : 'var(--text)' }}>
                {pt.attention.daysSince === null || pt.attention.daysSince >= 7 ? pt.attention.text : `${pt.attention.share}% из ${pt.attention.target}%`}
              </b>
            </span>
          </span>
        </div>
      )}
      <button type="button" onClick={() => nxt && selectAndShow(nxt.id)} disabled={!nxt}
        className="flex h-[42px] flex-none items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] pl-1.5 pr-3 text-left">
        <span aria-hidden className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--ok-soft)] text-[var(--ok)]"><ArrowUp size={16} /></span>
        <span className="flex flex-col gap-px">
          <span className="text-xs leading-[15px] text-[var(--muted)]">ближайшее улучшение</span>
          <span className="text-sm leading-[19px]">
            <b className="font-semibold">{nxt ? nxt.name : CT.idle ? 'пока нет — нужны люди' : 'пока нет'}</b>
            {nxt && <span className="font-semibold text-[var(--ok)]"> через {nxt.text} — {nxt.day}</span>}
          </span>
        </span>
      </button>
    </div>
  )

  const palette = paletteOn && (
    <div role="group" aria-label={tool === 'near' && card ? `Построить рядом с «${card.b.name}»` : 'Что построить'}
      className={narrow ? 'gm-panel-in flex flex-col gap-2.5 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-3'
        : 'gm-panel-in absolute left-[100px] top-3 z-10 flex w-[min(600px,calc(100%-112px))] flex-col gap-2.5 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-3 shadow-[0_16px_40px_rgba(0,0,0,.38)]'}>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[15px] font-semibold leading-5">{tool === 'near' && card ? `Построить рядом с «${card.b.name}»` : 'Что построить'}</span>
        <button type="button" onClick={cancelTool} aria-label="Закрыть меню" className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted)] lg:h-[30px] lg:w-[30px]"><X size={15} aria-hidden /></button>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {BUILDING_KINDS.map(k => {
          const on = buildKind === k.kind
          return (
            <button key={k.kind} type="button" aria-pressed={on}
              onClick={() => (tool === 'near' || narrow ? buildNear(k.kind, sel) : setTool(`build:${k.kind}`))}
              className="flex flex-col items-center gap-0.5 rounded-xl border-[1.5px] px-1 pb-2 pt-1.5"
              style={{ borderColor: on ? 'var(--ring)' : 'var(--line)', background: on ? 'var(--card-2)' : 'transparent' }}>
              <span aria-hidden className="flex h-[66px] w-[72px] items-end justify-center overflow-hidden rounded-[10px] bg-[var(--ground)]">
                <Building kind={k.kind} color={k.color} level={2} lit size={64} label={k.name} />
              </span>
              <b className="text-center text-[13px] font-semibold leading-[17px]">{k.name}</b>
              <span className="text-center text-xs leading-[15px] text-[var(--muted)]">{k.what}</span>
            </button>
          )
        })}
      </div>
    </div>
  )

  const moveBox = move && !paletteOn && (
    <div role="note" aria-label="Главный ход" className="gm-panel-in flex flex-col gap-2 rounded-2xl border-[1.5px] bg-[var(--hud)] p-3"
      style={{ borderColor: move.gold ? 'var(--gold-line)' : 'var(--tip-line)' }}>
      <span className="flex items-center gap-1.5 text-xs font-bold leading-4 text-[var(--gold-text)]">
        <Star size={14} aria-hidden />Главный ход
      </span>
      <div className="flex items-end gap-2">
        {move.w && <span aria-hidden className="flex h-11 w-[34px] flex-none items-end justify-center"><Npc look={move.w.look} size={40} bob /></span>}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] font-semibold leading-[18px]">{move.text}</span>
          {move.sub && <span className="text-xs leading-4 text-[var(--muted)]">{move.sub}</span>}
        </span>
      </div>
      <button type="button" onClick={move.run}
        className="h-11 truncate rounded-[9px] px-3 text-[13px] font-semibold lg:h-[34px]"
        style={{ background: move.gold ? 'var(--gold)' : 'var(--accent)', color: move.gold ? 'var(--gold-btn-ink)' : '#FFFFFF' }}>
        {move.btn}
      </button>
    </div>
  )

  const idleBtn = (
    <button type="button" disabled={!frees.length} aria-pressed={!!pickNpc && frees.some(w => w.id === pickNpc)}
      onClick={() => {
        if (!frees.length) return
        const idx = frees.findIndex(w => tool === `npc:${w.id}`)
        setTool(`npc:${frees[(idx + 1) % frees.length].id}`); setRoadFrom(null)
      }}
      className="flex h-[54px] w-full items-center gap-2.5 rounded-[14px] border-[1.5px] bg-[var(--hud)] pl-2 pr-3 text-left shadow-[0_12px_30px_rgba(0,0,0,.32)]"
      style={{ borderColor: pickNpc && frees.some(w => w.id === pickNpc) ? 'var(--ok)' : 'var(--line)', opacity: frees.length ? 1 : 0.7 }}>
      <span aria-hidden className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] bg-[var(--ok-soft)] text-[var(--ok)]"><Users size={20} /></span>
      <span className="flex min-w-0 flex-col gap-px">
        <b className="whitespace-nowrap text-sm font-semibold leading-[18px]">Свободные рабочие: {frees.length}</b>
        <span className="truncate text-xs leading-4 text-[var(--muted)]">{frees.length ? `${frees.map(w => w.name).join(', ')} — найти дело` : 'все заняты'}</span>
      </span>
    </button>
  )

  const minimap = (
    <div role="group" aria-label="Мини-карта" className="flex flex-col gap-1 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-2 shadow-[0_18px_44px_rgba(0,0,0,.42)]"
      style={{ width: narrow ? 152 : 254 }}>
      <div className="relative overflow-hidden rounded-[10px] bg-[var(--water)]" style={{ width: narrow ? 134 : 236, height: narrow ? 75 : 132 }}>
        <svg aria-hidden width={narrow ? 134 : 236} height={narrow ? 75 : 132} viewBox="0 0 236 132" className="absolute left-0 top-0">
          <polygon points={groundMM} fill="var(--ground)" stroke="var(--dz-line)" strokeWidth={1} />
          <path d={roadsMM} fill="none" stroke="var(--road-line)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          {/* рамка видимой части — двигает usePanZoom (onFrame) */}
          <rect ref={frameRef} x={0} y={0} width={0} height={0} rx={3} fill="none" stroke="var(--ring)" strokeWidth={1.5} />
          <rect x={hallMM.x - 3.5} y={hallMM.y - 3.5} width={7} height={7} rx={1.5} fill="var(--gold)" opacity={0.8} />
        </svg>
        {CT.buildings.map(x => {
          const P = iso(x.b.x + 66, x.b.y + 66), m = mm(P.X, P.Y), on = sel === x.b.id, k = narrow ? 134 / 236 : 1
          const size = on ? 16 : 12
          return (
            <button key={x.b.id} type="button" onClick={() => selectAndShow(x.b.id)}
              aria-label={`${x.b.name}: ${statusOf(x).text}${x.lateN ? `, просрочено ${x.lateN}` : ''}`} title={x.b.name}
              className="absolute box-border rounded-full border-2 p-0"
              style={{ left: m.x * k - size / 2, top: m.y * k - size / 2, width: size, height: size, background: x.state === 'ready' ? '#FBBF24' : x.state === 'eta' ? '#2DD4BF' : '#94A3B8', borderColor: x.lateN ? 'var(--late)' : on ? 'var(--text)' : 'rgba(0,0,0,.35)' }} />
          )
        })}
      </div>
      {!narrow && (
        <div aria-hidden className="flex gap-2.5 text-xs leading-4 text-[var(--muted)]">
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-[#FBBF24]" />готово</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-[#2DD4BF]" />растёт</span>
          <span className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-full bg-[#94A3B8]" />стоит</span>
        </div>
      )}
    </div>
  )

  const selCard = (
    <section aria-label={card ? `Выбрано: ${card.b.name}` : `Город ${T.name}`}
      className="rounded-[18px] border border-[var(--line)] bg-[var(--hud)] p-3 shadow-[0_18px_44px_rgba(0,0,0,.25)]">
      {card && cx ? (
        <div className="flex flex-col gap-3.5 md:flex-row md:items-stretch">
          <div className="flex gap-3.5">
            <div className="flex w-[92px] flex-none flex-col items-center gap-1.5">
              <span aria-hidden className="flex h-[92px] w-[92px] items-end justify-center overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--ground)]">
                <Building kind={card.b.type} color={card.b.color} level={card.L} lit={cx.lit} late={cx.lateN > 0} ready={cx.state === 'ready'} size={72} label={card.b.name} />
              </span>
              <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-bold"
                style={{ background: cx.state === 'ready' ? 'var(--gold)' : 'var(--card-2)', color: cx.state === 'ready' ? 'var(--gold-btn-ink)' : 'var(--text)' }}>
                {card.maxed ? 'ур. 5 — максимум' : `ур. ${card.L} → ${card.L + 1}`}
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 md:hidden" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <h2 className="m-0 truncate text-[17px] font-semibold leading-[22px]">{card.b.name}</h2>
              <span className="min-w-0 truncate text-xs text-[var(--muted)]">{kindInfo(card.b.type).name} — {kindInfo(card.b.type).what}</span>
              {cx.lateN > 0 && <span className="inline-flex h-5 flex-none items-center rounded-full bg-[var(--late)] px-2 text-xs font-bold text-[var(--late-ink)]">просрочено {cx.lateN}</span>}
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[13px] text-[var(--muted)]"><b className="text-lg font-bold tabular-nums text-[var(--text)]">{num(card.b.fact)}</b> из {card.plan} {card.b.unit}</span>
              <span className="ml-auto text-xs font-semibold text-[var(--muted)]">{cx.pct}%</span>
            </div>
            <span aria-hidden className="relative block h-2.5 overflow-hidden rounded-[5px] bg-[var(--track)]">
              <span className="absolute inset-y-0 left-0 opacity-50" style={{ width: `${card.afterPct}%`, background: `repeating-linear-gradient(135deg, ${card.b.color} 0 4px, transparent 4px 8px)` }} />
              <span className="gm-bar-fill absolute inset-0 rounded-[5px]" style={{ transform: `scaleX(${cx.pct / 100})`, background: card.b.color }} />
            </span>
            <span className="text-xs leading-4 text-[var(--muted)]">
              Цифра: {sourceLabel(card.b.source)}{card.b.source.type === 'manual' ? ' — вписывает основатель' : ' — из CRM'}
            </span>
            <span role="status" className="flex items-center gap-1.5 text-[13px] font-semibold leading-5" style={{ color: card.stColor }}>
              <card.StIcon size={16} aria-hidden className="flex-none" />
              <span className="min-w-0 truncate" title={card.stLine}>{card.stLine}</span>
              {flash?.id === card.b.id && <span className="inline-flex h-[22px] flex-none items-center rounded-full bg-[var(--gold-soft)] px-2 text-xs font-bold text-[var(--gold-text)]">{flash.text}</span>}
            </span>
            <div className="flex min-h-[52px] flex-wrap items-end gap-1 pt-2">
              {cx.jobs.map(jx => {
                const m = world.team.find(x => x.id === jx.job.npc)
                if (!m) return null
                const fl = jx.finishText === 'сейчас' ? 'закончит сейчас' : `закончит через ${jx.finishText} — ${jx.finishDay}`
                return (
                  <button key={jx.job.id} type="button" onClick={() => setFocusJob(jx.job.id)}
                    aria-label={`${m.name}: ${jx.job.title}, ${fl}${jx.job.late ? ', просрочено' : ''}`} title={`${m.name}: ${jx.job.title}`}
                    className="relative flex h-[54px] w-[46px] items-end justify-center rounded-[10px] border-[1.5px] bg-[var(--card-2)] p-0"
                    style={{ borderColor: jx.job.id === focusJob ? 'var(--ring)' : jx.job.late ? 'var(--late)' : 'var(--line)' }}>
                    <span aria-hidden><Npc look={m.look} size={32} /></span>
                    <span aria-hidden className="absolute -top-2.5 left-1/2 inline-flex h-[18px] -translate-x-1/2 items-center whitespace-nowrap rounded-full px-1.5 text-xs font-bold"
                      style={{ background: jx.job.late ? 'var(--late)' : 'var(--bubble)', color: jx.job.late ? 'var(--late-ink)' : 'var(--bubble-ink)' }}>
                      {(jx.job.late ? '! ' : '') + jx.finishText}
                    </span>
                  </button>
                )
              })}
              {cx.jobs.length === 0 && <span className="self-center text-[13px] leading-[18px] text-[var(--muted)]">Никто не работает — нажмите «Закрепить»</span>}
              {cx.jobs.length > 0 && (cx.state === 'short' || cx.state === 'eta') && (
                <span className="ml-1.5 min-w-0 self-center text-xs leading-4 text-[var(--muted)]">
                  {cx.state === 'short' ? 'Не хватает рук — закрепите ещё кого-то' : 'Улучшится, когда закончат'}
                </span>
              )}
            </div>
            {focusJob && (() => {
              const jx = cx.jobs.find(j => j.job.id === focusJob)
              const m = jx && world.team.find(x => x.id === jx.job.npc)
              if (!jx || !m) return null
              return (
                <p className="m-0 rounded-lg bg-[var(--card-2)] px-2.5 py-1.5 text-[13px] leading-[18px]">
                  <b className="font-semibold">{m.name}</b> — {jx.job.title}. {jx.finishText === 'сейчас' ? 'Закончит сейчас' : `Закончит через ${jx.finishText} — ${jx.finishDay}`}
                  {num(jx.job.units) ? ` · +${num(jx.job.units)} ${card.b.unit}` : ''}{jx.job.late ? ' · просрочено' : ''}
                </p>
              )
            })()}
            {card.isUnsaved && <p className="m-0 text-xs text-[var(--gold-text)]">Новое здание: закрепить людей можно после «Сохранить изменения».</p>}
          </div>
          <div role="group" aria-label="Команды" className="grid flex-none grid-cols-3 gap-1.5 md:w-[216px] md:auto-rows-[66px]">
            {cmds.map(k => (
              <button key={k.key} type="button" onClick={k.run} aria-disabled={k.off || undefined} aria-pressed={k.key === 'road' || k.key === 'near' || k.key === 'edit' ? k.on : undefined}
                title={k.title} disabled={k.off}
                className="flex min-h-[56px] flex-col items-center justify-center gap-[3px] rounded-xl border-[1.5px] px-0.5 py-1 text-center text-xs font-semibold leading-[14px]"
                style={{
                  background: k.gold ? 'var(--gold)' : k.on ? 'var(--accent)' : 'var(--card-2)',
                  color: k.gold ? 'var(--gold-btn-ink)' : k.on ? '#FFFFFF' : 'var(--text)',
                  borderColor: k.gold ? 'var(--gold)' : k.on ? 'var(--accent)' : 'var(--line)',
                  opacity: k.off ? 0.5 : 1,
                }}>
                <k.Icon size={20} aria-hidden />{k.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex min-h-[96px] items-center gap-3.5">
          <span aria-hidden className="flex h-[92px] w-[92px] flex-none items-end justify-center overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--ground)]">
            <Building kind="hall" color="#FBBF24" level={3} lit size={72} label="Ратуша" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="m-0 text-[17px] font-semibold leading-[22px]">{T.name}</h2>
            {T.goal && <span className="text-[13px] leading-[18px]">{T.goal}</span>}
            <span className="text-[13px] leading-[18px] text-[var(--muted)]">Нажмите на здание — здесь появятся его уровень, прогресс и команды.</span>
          </div>
        </div>
      )}
    </section>
  )

  const editB = editOpen && card ? T.buildings.find(b => b.id === card.b.id) : null
  const editPanel = editB && (
    <Suspense fallback={<PanelFallback />}>
    <EditPanel
      key={editB.id}
      town={T}
      b={editB}
      saved={savedB(editB.id)}
      onPatch={f => editTowns(ts => patchBuilding(ts, T.id, editB.id, f))}
      onSource={(type: BuildingSource['type']) => editTowns(ts => patchBuilding(ts, T.id, editB.id, { source: withSourceType(editB.source, type) }))}
      onMove={(dx, dy) => editTowns(ts => patchBuilding(ts, T.id, editB.id, {
        x: snap8(clamp(editB.x + dx, 0, WORLD_W - 132)), y: snap8(clamp(editB.y + dy, 0, WORLD_H - 132)),
      }))}
      onRoadStart={() => { setTool('road'); setRoadFrom(editB.id) }}
      onRoadRemove={other => editTowns(ts => removeRoad(ts, T.id, editB.id, other))}
      onRemove={() => { editTowns(ts => removeBuilding(ts, T.id, editB.id)); setSel(null); setEditOpen(false); setTool('select') }}
      onClose={() => setEditOpen(false)}
    />
    </Suspense>
  )

  const dock = (
    <section aria-label="Команда" className="flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--bg)] p-3 md:flex-row md:items-stretch md:gap-3.5">
      <div className="flex flex-none flex-col justify-center gap-1 md:w-[150px]">
        <h2 className="m-0 text-[15px] font-semibold leading-5">Команда</h2>
        <span className="flex flex-wrap gap-x-2.5 text-xs leading-4 text-[var(--muted)]">
          <span>свободны <b className="text-[var(--ok)]">{frees.length}</b></span>
          <span>с просрочкой <b className="text-[var(--late)]">{calc.workers.filter(w => w.late).length}</b></span>
        </span>
        <span className="text-xs leading-4 text-[var(--muted)]">{narrow ? 'Нажмите человека, потом здание' : 'Перетащите человека на здание'}</span>
      </div>
      <div className="gm-scroll flex min-w-0 flex-1 gap-2 overflow-x-auto p-0.5">
        {calc.workers.map((w, i) => {
          const picked = pickNpc === w.id
          return (
            <button key={w.id} type="button" onPointerDown={e => dockDown(e, w.id)} onPointerMove={dockMove} onPointerUp={dockUp} onPointerCancel={() => { npcDrag.current = null; setGhost(null); setDropOn(null) }}
              onClick={() => dockClick(w.id)} aria-pressed={picked}
              aria-label={`${w.name}, ${w.queueText}${w.free ? '' : `, освободится ${w.freeDay}`}${w.late ? ', есть просрочка' : ''}. Перетащите на здание или нажмите, потом выберите здание`}
              title={w.name}
              className="flex w-[190px] flex-none cursor-grab select-none items-start gap-2 rounded-[14px] border-[1.5px] bg-[var(--card)] pb-2 pl-1.5 pr-2.5 pt-1.5 text-left"
              style={{ borderColor: picked ? 'var(--ring)' : 'var(--line)', touchAction: narrow ? 'auto' : 'none' }}>
              <span aria-hidden className="relative flex h-16 w-[46px] flex-none items-end justify-center rounded-[10px]"
                style={{ background: `radial-gradient(ellipse 70% 22% at 50% 92%, ${(w.look.shirt || '#94A3B8')}55, transparent 72%)` }}>
                <Npc look={w.look} size={52} bob={!w.free} delay={`${(i * 0.37).toFixed(2)}s`} />
                {(w.free || w.late) && (
                  <span className="absolute -right-2 -top-0.5 inline-flex h-5 items-center rounded-full px-1.5 text-xs font-bold"
                    style={{ background: w.free ? 'var(--card-2)' : 'var(--late)', color: w.free ? 'var(--muted)' : 'var(--late-ink)' }}>{w.free ? 'zzz' : '!'}</span>
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                <b className="text-sm font-semibold leading-[18px]">{w.name}</b>
                <ScaleBar pct={Math.min(100, Math.round(w.hours / 40 * 100))} color={w.late ? 'var(--late)' : w.free ? 'var(--track)' : 'var(--work)'} className="my-px" />
                <span className="whitespace-nowrap text-xs font-semibold leading-4" style={{ color: w.free ? 'var(--ok)' : w.late ? 'var(--late)' : 'var(--text)' }}>{w.queueText}</span>
                <span className="whitespace-nowrap text-xs leading-4 text-[var(--muted)]">{w.free ? 'можно дать задачу' : `освободится ${w.freeDay}`}</span>
                {w.multi && (
                  <span className="flex flex-wrap gap-1">
                    {w.towns.map(t => (
                      <span key={t.id} title={`${t.name}: ${t.text}`} className="inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--card-2)] pl-1.5 pr-[7px] text-xs font-semibold">
                        <i aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: t.color }} />{t.text}
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )

  // ---- окно над зданием или человеком (GamePopover): коротко, 3–4 строки ----
  const popData = bp.pop?.data ?? null
  const popB = popData ? bx.get(popData.kind === 'b' ? popData.id : popData.bid) ?? null : null
  const popJob = popData && popData.kind === 'n' && popB ? popB.jobs.find(j => j.job.id === popData.jid) ?? null : null
  const popMan = popJob ? world.team.find(m => m.id === popJob.job.npc) ?? null : null
  const popPeople = popB
    ? Array.from(new Set(popB.jobs.map(j => j.job.npc))).map(id => world.team.find(m => m.id === id)).filter((m): m is WorldView['team'][number] => !!m)
    : []
  const popWorker = popMan ? calc.workers.find(w => w.id === popMan.id) ?? null : null
  const popEnergy = popMan ? pt?.team.find(p => p.userId === popMan.id)?.energy ?? null : null
  const popLabel = popMan ? `${popMan.name}: ${popJob?.job.title ?? ''}` : popB ? `Здание «${popB.b.name}»` : 'Объект'
  const popBody = !popB ? null : popMan && popJob ? (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-[var(--card-2)]"><Npc look={popMan.look} size={30} /></span>
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{popMan.name}</b>
        <PresenceDot presence={popMan.presence} word />
      </div>
      {popMan.statusText && <span className="text-xs leading-4 text-[var(--muted)]">{popMan.statusText}</span>}
      <span className="text-[13px] leading-[18px]">
        {popJob.job.title} · {popJob.finishText === 'сейчас' ? 'закончит сейчас' : `закончит через ${popJob.finishText} — ${popJob.finishDay}`}
        {popJob.job.late && <b className="text-[var(--late)]"> · просрочено</b>}
      </span>
      {(popWorker || popEnergy != null) && (
        <span className="text-xs leading-4 text-[var(--muted)]">
          {popWorker ? `Очередь: ${popWorker.queueText}` : ''}{popWorker && popEnergy != null ? ' · ' : ''}{popEnergy != null ? `энергия ${popEnergy}%` : ''}
        </span>
      )}
      <Link to="/game/team" className="self-start text-[13px] font-semibold text-[var(--accent-text)] underline underline-offset-2">Подробнее</Link>
    </div>
  ) : (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-baseline gap-2">
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{popB.b.name}</b>
        <span className="flex-none text-xs text-[var(--muted)]">ур. {num(popB.b.level) || 1}</span>
      </div>
      <QuickFact key={popB.b.id} b={popB.b} pct={popB.pct} compact saving={saveFact.isPending} onSave={f => quickFact(popB.b.id, f)} />
      <ScaleBar pct={popB.pct} color={popB.b.color} />
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)]">
        {popPeople.length
          ? popPeople.map(m => <span key={m.id} className="inline-flex items-center gap-1"><PresenceDot presence={m.presence} size={7} /><span className="text-[var(--text)]">{m.name}</span></span>)
          : 'Никто не закреплён'}
      </span>
      <button type="button" disabled={unsaved.has(`${T.id}:${popB.b.id}`)}
        title={unsaved.has(`${T.id}:${popB.b.id}`) ? 'Сначала сохраните изменения: новое здание сервер ещё не знает' : undefined}
        onClick={() => { const id = popB.b.id; bp.close(); openAssign(id, null) }}
        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:opacity-50 lg:h-9">
        <UserPlus size={15} aria-hidden />Дать задачу
      </button>
    </div>
  )

  const ghostM = ghost && world.team.find(m => m.id === ghost.id)
  const dropB = dropOn ? T.buildings.find(b => b.id === dropOn) : null

  return (
    <div className="gm mx-auto flex w-full max-w-7xl flex-col gap-3">
      {header}
      {resources}

      <GameStage title={T.name} formats={['city', 'schema', 'list']} format={format} onFormat={f => { bp.close(); setFormat(f) }}>
      {format === 'schema' ? (
        <TownSchema tc={CT} team={world.team} selected={sel}
          onCard={(bid, el) => { setSel(bid); setFocusJob(null); bp.toggle(el, { kind: 'b', id: bid }) }} />
      ) : format === 'list' ? (
        <TownList tc={CT} team={world.team} onRow={(bid, el) => { setSel(bid); setFocusJob(null); bp.toggle(el, { kind: 'b', id: bid }) }} />
      ) : (
      <section ref={mapBox} aria-label="Карта города" className="relative overflow-hidden rounded-2xl border border-[var(--line)]"
        style={{ height: mapH, backgroundColor: 'var(--water)', backgroundImage: 'radial-gradient(ellipse 70% 60% at 48% 42%, var(--sea-hi), transparent 70%)' }}>
        <div ref={scroller} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта города ${T.name}. ${PZ_HINT}`}
          className="g-pz absolute inset-0 overflow-hidden">
          <div ref={mapLayer} className="g-pz-layer">
            <div style={{ width: 'max-content', padding: '4px 0' }}>
              <TownMap
                ref={board}
                town={T} tc={CT} calc={calc} team={world.team} scale={s} compact={compact}
                sel={sel} focusJob={focusJob} tool={tool === 'near' ? 'select' : tool} roadFrom={roadFrom} dropOn={dropOn}
                flash={flash} pop={pop}
                {...mapCb}
              />
            </div>
          </div>
        </div>

        {/* инструменты и масштаб */}
        <div role="toolbar" aria-label="Инструменты" className={narrow
          ? 'absolute right-2 top-2 flex gap-1 rounded-[14px] border border-[var(--line)] bg-[var(--hud)] p-1 shadow-[0_10px_28px_rgba(0,0,0,.3)]'
          : 'absolute left-3 top-3 flex flex-col gap-1 rounded-[14px] border border-[var(--line)] bg-[var(--hud)] p-1.5 shadow-[0_10px_28px_rgba(0,0,0,.3)]'}>
          {([['select', 'Выбрать', MousePointer2], ['build', 'Построить', Hammer], ['road', 'Дорога', Route]] as const).map(([k, label, Icon]) => {
            const on = k === 'select' ? (tool === 'select' || !!pickNpc) : k === 'build' ? (tool === 'build' || !!buildKind) : tool === 'road'
            return (
              <button key={k} type="button" aria-pressed={on}
                onClick={() => {
                  if (k === 'build') setTool(t => (t === 'build' || t.startsWith('build:') ? 'select' : 'build'))
                  else setTool(k)
                  setRoadFrom(k === 'road' && sel ? sel : null)
                }}
                className={narrow ? 'flex h-11 min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-[10px] px-1.5 text-xs font-semibold'
                  : 'flex h-[58px] w-[68px] flex-col items-center justify-center gap-[3px] rounded-[10px] text-xs font-semibold'}
                style={{ background: on ? 'var(--accent)' : 'transparent', color: on ? '#FFFFFF' : 'var(--text)' }}>
                <Icon size={narrow ? 18 : 22} aria-hidden />{!narrow && label}
                {narrow && <span className="sr-only">{label}</span>}
              </button>
            )
          })}
          <span aria-hidden className={narrow ? 'mx-0.5 w-px bg-[var(--line)]' : 'mx-1.5 my-1 h-px bg-[var(--line)]'} />
          <button type="button" aria-label="Приблизить" title="Приблизить" onClick={pz.zoomIn}
            className={narrow ? 'flex h-11 w-11 items-center justify-center rounded-lg' : 'flex h-[34px] w-[68px] items-center justify-center rounded-lg'}><Plus size={18} aria-hidden /></button>
          {!narrow && <span ref={zoomLabel} className="text-center text-xs leading-4 tabular-nums text-[var(--muted)]">{Math.round(s * 100)}%</span>}
          <button type="button" aria-label="Отдалить" title="Отдалить" onClick={pz.zoomOut}
            className={narrow ? 'flex h-11 w-11 items-center justify-center rounded-lg' : 'flex h-[34px] w-[68px] items-center justify-center rounded-lg'}><Minus size={18} aria-hidden /></button>
          <button type="button" aria-label="Вернуть как было" title="Вернуть как было" onClick={pz.fit}
            className={narrow ? 'flex h-11 w-11 items-center justify-center rounded-lg' : 'flex h-[34px] w-[68px] items-center justify-center rounded-lg'}><Maximize2 size={16} aria-hidden /></button>
        </div>

        {!narrow && palette}

        {hint && !assign && (
          <div role="status" className="gm-panel-in absolute left-1/2 top-3 z-10 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 rounded-full bg-[var(--accent)] py-1.5 pl-4 pr-1.5 text-[13px] font-medium text-white shadow-[0_10px_28px_rgba(0,0,0,.28)]"
            style={narrow ? { top: 60 } : undefined}>
            <span className="min-w-0 truncate">{hint}</span>
            <button type="button" onClick={cancelTool} className="h-[30px] flex-none rounded-full bg-white/20 px-3 text-[13px] font-medium">Отмена</button>
          </div>
        )}

        {showPath && !hint && !editOpen && (
          <div role="group" aria-label={`Путь ${townShortName(T)}: ${world.startupPath.map((n, k) => n + (k === pathIdx ? ' (сейчас)' : k < pathIdx ? ' (пройдено)' : '')).join(', ')}`}
            className={narrow ? 'absolute left-2 top-[60px] flex h-11 max-w-[calc(100%-16px)] items-center gap-2 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--hud)] px-2.5'
              : 'absolute right-3 top-3 flex flex-col gap-1.5 rounded-[14px] border border-[var(--line)] bg-[var(--hud)] px-3 pb-2.5 pt-2 shadow-[0_10px_28px_rgba(0,0,0,.3)]'}>
            <div className="flex items-baseline gap-2 whitespace-nowrap">
              <b className="text-[13px] font-bold leading-[18px]">Путь {townShortName(T)}</b>
              {!narrow && <span className="text-xs leading-4 text-[var(--muted)]">шаг {Math.max(1, pathIdx + 1)} из {world.startupPath.length}{T.stage && T.stage !== pathNow ? ` · ${T.stage}` : ''}</span>}
              {narrow && <b className="text-[13px] font-bold text-[var(--gold-text)]">{pathNow}</b>}
            </div>
            {!narrow && (
              <ol aria-hidden className="m-0 flex list-none items-center p-0">
                {world.startupPath.map((n, k) => {
                  const cur = k === pathIdx, done = k < pathIdx
                  return (
                    <li key={n} className="flex items-center">
                      {k > 0 && <span className="mx-[3px] block h-0.5 w-3.5 rounded-sm" style={{ background: done || cur ? 'var(--ok)' : 'var(--line)' }} />}
                      <span className="inline-flex h-6 items-center gap-1 rounded-full border-[1.5px] px-2 text-xs leading-4"
                        style={{ borderColor: cur ? 'var(--gold-line)' : done ? 'transparent' : 'var(--line)', background: cur ? 'var(--gold-soft)' : 'transparent', color: cur ? 'var(--gold-text)' : done ? 'var(--ok)' : 'var(--muted)', fontWeight: cur ? 700 : done ? 600 : 500 }}>
                        {n}
                      </span>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        )}

        <div className={narrow ? 'absolute bottom-2 left-2' : 'absolute bottom-3 right-3'}>{minimap}</div>
        {!narrow && <div className="absolute bottom-3 left-3 w-[220px]">{idleBtn}</div>}
        {narrow && (
          <button type="button" onClick={() => setTool(t => (t === 'build' ? 'select' : 'build'))} aria-pressed={tool === 'build'}
            className="absolute bottom-2 right-2 inline-flex h-12 items-center gap-2 rounded-full bg-[var(--accent)] pl-3.5 pr-4 text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(0,0,0,.4)]">
            <Hammer size={20} aria-hidden />Построить
          </button>
        )}
      </section>
      )}
      </GameStage>

      {format === 'city' && narrow && palette}
      {format === 'city' && narrow && idleBtn}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        {selCard}
        <div className="flex flex-col gap-3">
          {bizOpen && (
            <Suspense fallback={<PanelFallback />}>
            <BusinessPanel
              town={T}
              othersTarget={baseTowns.filter(t => t.id !== T.id).reduce((a, t) => a + (Number(t.attentionTarget) || 0), 0)}
              people={world.team}
              onPatch={f => editTowns(ts => ts.map(t => (t.id === T.id ? { ...t, ...f } : t)))}
              onClose={() => setBizOpen(false)}
            />
            </Suspense>
          )}
          {editPanel}
          {!editPanel && !bizOpen && moveBox}
          {!editPanel && !bizOpen && pt && (
            <section aria-label="Люди бизнеса" className="gm-panel-in flex flex-col gap-2 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-3">
              <h2 className="m-0 text-[13px] font-semibold leading-[18px]">Кто работает на {townShortName(T)} и их энергия</h2>
              <TeamEnergy team={pt.team} max={8} />
              {pt.milestone && <p className="m-0 text-xs leading-4 text-[var(--muted)]">Ближайшая веха: <b className="font-semibold text-[var(--text)]">{pt.milestone}</b></p>}
            </section>
          )}
        </div>
      </div>

      {dock}

      <GamePopover anchor={bp.pop?.el ?? null} onClose={bp.close} label={popLabel} className="gm" width={280}>
        {popBody}
      </GamePopover>

      {ghost && ghostM && (
        <div aria-hidden ref={el => { ghostEl.current = el; if (el) placeGhost() }} className="pointer-events-none fixed left-0 top-0 z-50 flex flex-col items-center gap-0.5"
          style={{ willChange: 'transform', filter: 'drop-shadow(0 10px 14px rgba(0,0,0,.4))' }}>
          <Npc look={ghostM.look} size={64} />
          <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 text-xs font-semibold text-white">
            {dropB ? `→ ${dropB.name}` : ghostM.name}
          </span>
        </div>
      )}

      {assign && (
        <Suspense fallback={null}>
        <AssignDialog
          draft={assign}
          world={world}
          towns={viewTowns}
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
