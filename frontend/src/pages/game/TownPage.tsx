// «Город бизнеса» /game/town/:id (04.12.2026, docs/GAME_SPEC.md §1, §5) — только
// основателю. «Закрепить» создаёт настоящую задачу CRM (POST /game/assign).
// Правки основателя (построить, переместить, переименовать, план, источник
// цифры, дорога, снести) копятся в черновике и уходят одной кнопкой
// «Сохранить изменения» (PUT /game/world) — без случайных полусохранений.
//
// 04.12.2026 (владелец): карту двигают и приближают (usePanZoom), нажатие на здание или человека —
// маленькое окно прямо над ним (GamePopover): у ручных зданий там же «−1 / +1 / вписать» (QuickFact —
// сразу POST /game/fact, без режима правки) и «Дать задачу» (окно «Закрепить»). Форматы «Город /
// Схема / Список» и полный экран — GameStage. Только имена людей, без должностей.
//
// 04.12.2026 (владелец: «перенести экран один в один с макета»): обычный просмотр «Города» — новый вид
// design/town/TownDesignView (Town.dc.html, на телефоне MobileTown.dc.html, свой pan/zoom). Кнопка
// «Изменить карту» включает режим правки — прежняя карта town/TownMap со всеми инструментами:
// «Выбрать / Построить / Дорога», перетаскивание зданий, «Настроить» (EditPanel), «Настройки
// бизнеса» (BusinessPanel), черновик. После «Сохранить изменения» или «Готово» — снова новый вид.
//
// v3 (05.12.2026, п.12): «Схема» — редактор (кнопка «Править» на доске): этап, связь, имя, план,
// «Настроить» (та же EditPanel), удалить, ⟲ ⟳, «Сохранить (N)». Черновик общий с «Городом» —
// новый этап сразу стоит в городе на свободном участке, связь = дорога. После сохранения — тост
// «Сохранено. В городе: +1 здание, +1 дорога» и «Показать в городе». ?edit=schema (из «Бизнесов»)
// открывает сразу «Схему» в режиме правки.
// v3 (п.5): не основателю — город бизнеса его команды и мэра (town/MemberTown, GET /game/towns/:id):
// смотреть и подавать результаты, идеи, «изучил». /game/town без id — первый свой бизнес.
// v3.1 (05.12.2026, владелец: «под картой ничего»): в оболочке игры страница — сцена на всё место.
// Несохранённые правки — «Сохранить (N)» и «отменить» в actions сцены; панели «Настроить» и
// «Настройки бизнеса» и палитра «Что построить» — слоем поверх карты; объяснения — в подсказках.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  ArrowUp, Castle, Check, ChevronLeft, ClipboardList, Clock, Hammer, Map as MapIcon, Maximize2, Minus, MousePointer2, Pencil, Plus,
  Route, Save, SlidersHorizontal, Target, Undo2, UserPlus, Users, X,
} from 'lucide-react'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import useNarrow from '@/hooks/useNarrow'
import { gameApi, gameKeys, type GameAssignBody } from '@/services/game.api'
import type { BuildingKind, BuildingSource, Town, WorldView } from '@/types/game'
import Building from '@/components/game/Building'
import Npc from '@/components/game/art/NpcArt'
import { iso } from '@/lib/game/iso'
import { CountUp, usePauseWhenHidden } from '@/lib/game/gameMotion'
import { PZ_HINT, usePanZoom } from '@/lib/game/usePanZoom'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat, useStageFull } from '@/components/game/GameStage'
import { useInGameShell } from '@/components/game/GameHud'
import PresenceDot from '@/components/game/PresenceDot'
import { GameError, GameSkeleton } from './founderKit'
import { errorText, tip } from './gameUi'
import TownDesignView, { type PickFn } from './design/town/TownDesignView'
import { freeWorkers } from './design/town/townModel'
import TownMap, { VIEW_H, VIEW_W, VIEW_X, VIEW_Y, type Tool, type TownMapProps } from './town/TownMap'
import type { AssignDraft } from './town/AssignDialog'
import TownSchema, { TownList } from './town/TownSchema'
import type { SchemaEdit } from './town/SchemaEdit'
import QuickFact from './town/QuickFact'
import { useTownDraft } from './town/draftStore'
import { ScaleBar, useGameNavigate } from './town/townUi'
import { AttentionRing, MomentumLine, attentionWarn } from './town/portfolioUi'
import { calcWorld, type BuildingCalc, type JobAt } from './town/townCalc'
import {
  BUILDING_KINDS, ROLE_KINDS, WORLD_H, WORLD_W, addBuilding, addRoad, addStage, changesText, clamp, draftChanges, freeSpotNear,
  groupTowns, kindInfo, num, patchBuilding, rebaseDraft, removeBuilding, removeRoad, snap8, spotFromGround, startupStep, toConfig,
  townShortName, unsavedBuildingIds, upgradedFields, withSourceType, type DraftChanges,
} from './town/townLib'
import './town/town.css'

// Редактор здания, настройки бизнеса и окно «Закрепить» нужны не всегда — грузим по требованию.
const AssignDialog = lazy(() => import('./town/AssignDialog'))
const EditPanel = lazy(() => import('./town/EditPanel'))
const BusinessPanel = lazy(() => import('./town/BusinessPanel'))
// Город бизнеса для его команды и мэра (v3) — отдельный кусок кода, основателю не нужен.
const MemberTown = lazy(() => import('./town/MemberTown'))
const PanelFallback = () => <div aria-hidden className="h-[360px] animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--hud)] motion-reduce:animate-none" />

export default function TownPage() {
  const user = useAuthStore(s => s.user)
  const allowed = canSeeCeo(user)
  const { id = '' } = useParams()
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, enabled: allowed && !!id, staleTime: 60_000, placeholderData: keepPreviousData })

  // v3 (п.5): команда бизнеса и мэр смотрят свой бизнес (сервер решает, кому можно).
  if (!allowed && !user?.impersonator) {
    return (
      <Suspense fallback={<div className="mx-auto flex w-full max-w-7xl flex-col gap-4"><GameSkeleton blocks={[64, 480, 120]} /></div>}>
        <MemberTown townId={id} />
      </Suspense>
    )
  }
  if (allowed && !id) return <Navigate to="/game/world" replace />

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

const stripJobs = (towns: WorldView['towns']): Town[] => towns.map(({ jobs: _jobs, ...t }) => t)
/** Сервер ответил 409: карту уже поменяли (мэр, другая вкладка). */
const isConflict = (e: unknown) => (e as { response?: { status?: number } } | null)?.response?.status === 409

/** Окно карты правки. В полном экране (GameStage) — на всё тело, без рамки и скругления. */
function EditMapFrame({ boxRef, height, children }: { boxRef: RefObject<HTMLElement>; height: CSSProperties['height']; children: ReactNode }) {
  const full = useStageFull()
  return (
    <section ref={boxRef} aria-label="Карта города"
      className={full ? 'relative min-h-0 flex-1 overflow-hidden' : 'relative overflow-hidden rounded-2xl border border-[var(--line)]'}
      style={{ height: full ? '100%' : height, backgroundColor: 'var(--water)', backgroundImage: 'radial-gradient(ellipse 70% 60% at 48% 42%, var(--sea-hi), transparent 70%)' }}>
      {children}
    </section>
  )
}

type Flash = { id: string; text: string; n: number } | null
/** Что показывает окно над объектом: здание (карта, схема, список), человек у здания,
 *  человек сам по себе (полоса «Команда», идущий, «Свободные рабочие») или ратуша. */
type TownPop = { kind: 'b'; id: string } | { kind: 'n'; bid: string; jid: string } | { kind: 'p'; uid: string } | { kind: 'h' }
/** Задача человека для окна над ним; town — если она в другом бизнесе. */
type ManJob = { jx: JobAt; town: string | null }

function TownScreen({ world, townId }: { world: WorldView; townId: string }) {
  const go = useGameNavigate()
  const qc = useQueryClient()
  const narrow = useNarrow(720)
  const shell = useInGameShell()
  // новый вид сам переходит на телефонную разметку с 767 px — строка навигации в нём узкая
  const mobileView = useNarrow(767)

  // ---- черновик правок основателя: null — правок нет. Живёт в сторе: уход по меню CRM его не теряет ----
  const draft = useTownDraft(st => st.draft)
  // Новый черновик запоминает карту сервера (base) — после 409 правки кладутся на свежую карту.
  const setDraftRaw = useTownDraft(st => st.setDraft)
  const setDraft = useCallback(
    (next: Parameters<typeof setDraftRaw>[0]) => setDraftRaw(next, stripJobs(world.towns)),
    [setDraftRaw, world.towns],
  )
  const undo = useTownDraft(st => st.undo)
  const redo = useTownDraft(st => st.redo)
  const canUndo = useTownDraft(st => st.past.length > 0)
  const canRedo = useTownDraft(st => st.future.length > 0)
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

  // ---- режим: просмотр (новый вид) или правка карты (прежняя карта с инструментами) ----
  const [editing, setEditing] = useState(false)

  // ---- выбор, инструменты, окна ----
  const [sel, setSel] = useState<string | null>(null)
  const [focusJob, setFocusJob] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool | 'near'>('select')
  const [roadFrom, setRoadFrom] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [bizOpen, setBizOpen] = useState(false)
  const [assign, setAssign] = useState<AssignDraft | null>(null)
  // v3: правка «Схемы» (своя, не путать с правкой карты «Города»)
  const [schemaEditing, setSchemaEditing] = useState(false)
  const [params, setParams] = useSearchParams()
  const [flash, setFlash] = useState<Flash>(null)
  const [pop, setPop] = useState<Flash>(null)
  // Формат вида (Город / Схема / Список) и окно над объектом.
  const [format, setFormat] = useStageFormat('town', ['city', 'schema', 'list'], 'city')
  const bp = useGamePopover<TownPop>()
  const popToggle = bp.toggle
  const scroller = useRef<HTMLDivElement>(null)
  const mapLayer = useRef<HTMLDivElement>(null)
  const zoomLabel = useRef<HTMLSpanElement>(null)
  // карта правки вне экрана или вкладка скрыта — движение на карте стоит
  const mapBox = useRef<HTMLElement>(null)
  usePauseWhenHidden(mapBox)
  const panelBox = useRef<HTMLDivElement>(null)

  // при смене города — выбрать ближайшее улучшение (или первое здание), сбросить инструменты
  useEffect(() => {
    const c = calc.towns[viewTowns.findIndex(t => t.id === townId)]
    setSel(c ? (c.next?.id ?? c.t.buildings[0]?.id ?? null) : null)
    setTool('select'); setRoadFrom(null); setEditOpen(false); setBizOpen(false); setFocusJob(null); setFlash(null); setPop(null)
    setSchemaEditing(false)
    bp.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [townId])

  // ?edit=schema (кнопка «Править схему» в «Бизнесах») — сразу «Схема» в режиме правки
  useEffect(() => {
    if (params.get('edit') !== 'schema') return
    setFormat('schema'); setEditing(false); setSchemaEditing(true)
    const p = new URLSearchParams(params)
    p.delete('edit')
    setParams(p, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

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

  // ---- карта правки: доска по окну карты (s), поверх — зум и перемещение окна (usePanZoom) ----
  // У нового вида свой usePanZoom; этот работает только в режиме правки.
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
  }, [format, editing])
  const fit = box.w > 0 ? clamp(Math.min(box.w / VIEW_W, (box.h || 9999) / VIEW_H), 0.42, 1) : (narrow ? 0.45 : 0.8)
  const s = fit
  const compact = s < 0.62
  // Подпись масштаба — прямо в DOM каждого кадра, без перерисовки страницы.
  const pz = usePanZoom(scroller, mapLayer, {
    active: format === 'city' && editing,
    storageKey: `game:view:town:${townId}`,
    bounds: () => ({ x: 0, y: 0, w: VIEW_W * s, h: VIEW_H * s + 8 }),
    onFrame: v => {
      if (zoomLabel.current) zoomLabel.current.textContent = `${Math.round(s * v.z * 100)}%`
    },
  })

  // Обработчики карты правки — постоянные ссылки (карта — memo и не перерисовывается от чужих состояний).
  type MapHandlers = Pick<TownMapProps, 'onBuilding' | 'onGround' | 'onMove' | 'onPerson' | 'onWalker'>
  const mapHandlers = useRef<MapHandlers | null>(null)
  const mapCb: MapHandlers = useMemo(() => ({
    onBuilding: (id, el) => mapHandlers.current?.onBuilding(id, el),
    onGround: (x, y) => mapHandlers.current?.onGround(x, y),
    onMove: (id, x, y) => mapHandlers.current?.onMove(id, x, y),
    onPerson: (b, j, el) => mapHandlers.current?.onPerson(b, j, el),
    onWalker: w => mapHandlers.current?.onWalker(w),
  }), [])

  // Нажатие в новом виде: здание, человек или ратуша → окно над ним. У человека на карте в
  // data-* есть задача и здание (окно «человек у здания»), у остальных — окно о самом человеке.
  const pick = useCallback<PickFn>((kind, id, el) => {
    if (kind === 'building') { setSel(id); popToggle(el, { kind: 'b', id }); return }
    if (kind === 'hall') { popToggle(el, { kind: 'h' }); return }
    const jid = el.dataset.jobId, bid = el.dataset.buildingId
    popToggle(el, jid && bid ? { kind: 'n', bid, jid } : { kind: 'p', uid: id })
  }, [popToggle])

  const prefetchWorld = useCallback(() => { qc.prefetchQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, staleTime: 60_000 }) }, [qc])
  const prefetchCity = useCallback(() => { qc.prefetchQuery({ queryKey: gameKeys.city, queryFn: gameApi.city, staleTime: 60_000 }) }, [qc])

  // ---- мутации ----
  const save = useMutation({
    mutationFn: () => gameApi.saveWorld(toConfig(draft ?? stripJobs(world.towns))),
    // что поменялось в этом городе — для тоста «В городе: +1 здание, +1 дорога»
    onMutate: (): { c: DraftChanges } => ({ c: draftChanges(draft, world.towns, townId) }),
    onSuccess: (data, _v, ctx) => {
      qc.setQueryData(gameKeys.world, data)
      setDraft(null)
      // сохранили — снова обычный вид (правка «Схемы» остаётся — можно продолжать)
      setEditing(false); setTool('select'); setRoadFrom(null); setEditOpen(false); setBizOpen(false)
      const c = ctx?.c
      const txt = c ? changesText(c) : ''
      const newId = c?.addedIds[c.addedIds.length - 1] ?? null
      if (format === 'schema' && newId) {
        toast(t => (
          <span className="flex flex-wrap items-center gap-2">
            <span>Сохранено. В городе: {txt}</span>
            <button type="button" className="rounded-lg bg-[var(--accent,#3B82F6)] px-2.5 py-1 text-[13px] font-semibold text-white"
              onClick={() => { toast.dismiss(t.id); showInCity(newId) }}>Показать в городе</button>
          </span>
        ), { duration: 6000 })
      } else {
        toast.success(txt ? `Сохранено. В городе: ${txt}` : 'Изменения сохранены')
      }
    },
    onError: e => {
      if (!isConflict(e)) { toast.error(errorText(e, 'Не удалось сохранить изменения. Попробуйте ещё раз.')); return }
      // Карту поменяли, пока шла правка: перечитать и положить черновик сверху — правки не теряются.
      toast(t => (
        <span className="flex flex-wrap items-center gap-2">
          <span>Карту поменяли — обновите</span>
          <button type="button" className="rounded-lg bg-[var(--accent,#3B82F6)] px-2.5 py-1 text-[13px] font-semibold text-white"
            onClick={() => { toast.dismiss(t.id); void reloadKeepDraft() }}>Обновить</button>
        </span>
      ), { id: 'game-world-conflict', duration: 12000 })
    },
  })
  /** После 409: свежая карта с сервера + черновик поверх неё (townLib.rebaseDraft). */
  async function reloadKeepDraft() {
    try {
      const fresh = await qc.fetchQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, staleTime: 0 })
      const st = useTownDraft.getState()
      if (st.draft) st.rebase(rebaseDraft(st.draft, st.base, fresh.towns), stripJobs(fresh.towns))
      toast.success('Карта обновлена, ваши правки на месте. Сохраните ещё раз.')
    } catch (e) {
      toast.error(errorText(e, 'Не удалось обновить карту. Попробуйте ещё раз.'))
    }
  }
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

  // «Быстрые цифры» (QuickFact): ручная цифра здания сохраняется сразу — POST /game/fact (одна
  // цифра под блокировкой на сервере; ревью v3: целый PUT /game/world из кэша затирал этапы мэра
  // и цифры по одобренным заявкам). В черновике цифру тоже меняем — «Сохранить изменения» её не откатит.
  const factsInFlight = useRef(0)
  const saveFact = useMutation({
    mutationFn: (v: { townId: string; bid: string; fact: number }) => gameApi.setFact({ townId: v.townId, buildingId: v.bid, fact: v.fact }),
    onMutate: async ({ townId: tid, bid, fact }) => {
      factsInFlight.current += 1
      // идущее чтение мира не должно затереть новую цифру старой
      await qc.cancelQueries({ queryKey: gameKeys.world, exact: true })
      qc.setQueryData<WorldView>(gameKeys.world, w => (w
        ? { ...w, towns: w.towns.map(t => (t.id === tid ? { ...t, buildings: t.buildings.map(b => (b.id === bid ? { ...b, fact } : b)) } : t)) }
        : w))
      setDraft(d => (d ? patchBuilding(d, tid, bid, { fact }) : d))
    },
    onError: e => { toast.error(errorText(e, 'Не удалось сохранить цифру. Попробуйте ещё раз.')) },
    // Ответы могут прийти не по порядку: мир перечитываем, когда дошли все цифры.
    onSettled: () => {
      factsInFlight.current = Math.max(0, factsInFlight.current - 1)
      if (factsInFlight.current === 0) void qc.invalidateQueries({ queryKey: gameKeys.world })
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
  // «свободны» — та же функция, что в виде «Город» (не в отпуске и не на выходном)
  const frees = freeWorkers(calc.workers, world.team)
  const pickNpc = tool.startsWith('npc:') ? tool.slice(4) : null
  const buildKind = tool.startsWith('build:') ? (tool.slice(6) as BuildingKind) : null
  const selB = sel ? T.buildings.find(b => b.id === sel) ?? null : null
  const savedB = (bid: string) => world.towns.find(t => t.id === T.id)?.buildings.find(b => b.id === bid) ?? null

  // ---- режим правки: войти и выйти ----
  const startEdit = () => {
    bp.close()
    setEditing(true)
    if (format !== 'city') setFormat('city')
  }
  const finishEdit = () => {
    bp.close()
    setEditing(false); setTool('select'); setRoadFrom(null); setEditOpen(false); setBizOpen(false)
  }

  // ---- действия ----
  const openAssign = (bid: string, npc: string | null) => {
    if (unsaved.has(`${T.id}:${bid}`)) {
      toast('Сначала сохраните изменения: новое здание сервер ещё не знает.')
      return
    }
    const b = T.buildings.find(x => x.id === bid)
    if (!b) return
    setAssign({ townId: T.id, buildingId: bid, userId: npc, title: b.name, amount: '', unit: 'h', units: '' })
    setSel(bid); setTool('select'); setRoadFrom(null)
  }
  /** Быстрые цифры: новое здание (ещё не на сервере) — только в черновик, иначе — сразу на сервер. */
  const quickFact = (bid: string, fact: number) => {
    if (unsaved.has(`${T.id}:${bid}`)) { editTowns(ts => patchBuilding(ts, T.id, bid, { fact })); return }
    saveFact.mutate({ townId: T.id, bid, fact })
  }
  const upgrade = (bid: string) => {
    const b = T.buildings.find(x => x.id === bid)
    const f = b && upgradedFields(b)
    if (!b || !f) return
    editTowns(ts => patchBuilding(ts, T.id, bid, f))
    showFlash(bid, `Улучшено! Ур. ${f.level}, новая цель — ${f.plan}`)
    showPop(bid, '+1 уровень')
    // в новом виде вспышки над зданием нет — говорим тостом; сохранить — полосой сверху
    if (!editing) toast.success(`«${b.name}»: ур. ${f.level}, новая цель — ${f.plan}. Не забудьте сохранить.`)
  }
  /** «Главный ход» нового вида: закрепить человека или улучшить здание. */
  const onAction = (a: 'assign' | 'upgrade', bid: string, uid: string | null) => {
    if (a === 'assign') openAssign(bid, uid)
    else upgrade(bid)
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
    if (!b || format !== 'city' || !editing) return
    const P = iso(b.x + 66, b.y + 66)
    pz.centerOn((P.X - VIEW_X) * s, (P.Y - VIEW_Y) * s + 4)
  }
  const selectAndShow = (bid: string) => { setSel(bid); setTool('select'); setRoadFrom(null); scrollTo(bid) }

  /** «Показать в городе» после сохранения схемы: формат «Город», карта подводится к зданию
   *  (фокус на нём), кольцо-подсветка на 2 с, окно над зданием. */
  function showInCity(bid: string) {
    bp.close()
    setEditing(false)
    setFormat('city')
    window.setTimeout(() => {
      const q = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(bid) : bid
      const el = document.querySelector<HTMLElement>(`[data-gt-b="${q}"]`)
      if (!el) return
      el.focus({ preventScroll: true })
      el.classList.add('gs-flash')
      window.setTimeout(() => el.classList.remove('gs-flash'), 2000)
      window.setTimeout(() => pick('building', bid, el), 320)
    }, 360)
  }

  // ---- правка «Схемы»: те же правки черновика, что и в «Городе» ----
  const changes = draftChanges(draft, world.towns)
  const schemaEdit: SchemaEdit = {
    canRemove: true,
    canUndo,
    canRedo,
    count: changes.total,
    busy: save.isPending,
    onAdd: (afterId, insertTo) => {
      const r = addStage(draft ?? stripJobs(world.towns), T.id, { name: 'Новый этап', afterId, insertTo }, serverIds)
      if (!r) { toast('В городе нет места для нового дома'); return null }
      setDraft(r.towns)
      return r.id
    },
    onConnect: (a, b) => editTowns(ts => addRoad(ts, T.id, a, b)),
    onDisconnect: (a, b) => editTowns(ts => removeRoad(ts, T.id, a, b)),
    onRename: (bid, name) => editTowns(ts => patchBuilding(ts, T.id, bid, { name })),
    onPlan: (bid, plan) => editTowns(ts => patchBuilding(ts, T.id, bid, { plan })),
    onSelect: bid => { if (bid) setSel(bid) },
    onSettings: bid => { setSel(bid); setEditOpen(true) },
    onRemove: bid => {
      editTowns(ts => removeBuilding(ts, T.id, bid))
      if (sel === bid) { setEditOpen(false); setSel(null) }
    },
    onUndo: undo,
    onRedo: redo,
    onSave: () => save.mutate(),
    onCancel: () => setDraft(null),
  }
  const schemaOn = schemaEditing && format === 'schema'

  mapHandlers.current = {
    onBuilding,
    onGround,
    // перетащили — место выбрал человек, само больше не двигается (auto = false)
    onMove: (bid, x, y) => editTowns(ts => patchBuilding(ts, T.id, bid, { x, y, auto: false })),
    onPerson: (bid, jid, el) => { setSel(bid); setFocusJob(jid); setTool('select'); setRoadFrom(null); bp.toggle(el, { kind: 'n', bid, jid }) },
    onWalker: wid => { setTool(`npc:${wid}`); setRoadFrom(null) },
  }

  // ---- подсказка по инструменту ----
  const hint = pickNpc ? `${world.team.find(m => m.id === pickNpc)?.name ?? ''}: нажмите здание. Зелёным — где не хватает людей`
    : buildKind ? `Нажмите на свободное место — там встанет «${kindInfo(buildKind).name}»`
      : tool === 'road' ? (roadFrom ? `Дорога от «${T.buildings.find(b => b.id === roadFrom)?.name ?? ''}»: нажмите, куда она ведёт` : 'Нажмите здание, откуда идёт дорога')
        : ''
  const paletteOn = tool === 'build' || tool === 'near'
  const cancelTool = () => { setTool('select'); setRoadFrom(null) }

  // ---- полоса ресурсов (форматы «Схема» / «Список» и режим правки; у нового вида — своя) ----
  const planLabel = T.kind !== 'agency' ? 'план этапа' : 'план месяца'
  const res = [
    { key: 'lvl', label: 'уровень города', n: CT.level, suffix: '', value: '', Icon: Castle, tint: 'var(--gold-soft)', color: 'var(--gold-text)', valColor: 'var(--text)', bar: null as number | null },
    { key: 'plan', label: planLabel, n: CT.planPct, suffix: '%', value: '', Icon: Target, tint: 'var(--ok-soft)', color: 'var(--ok)', valColor: 'var(--text)', bar: CT.planPct },
    { key: 'jobs', label: 'в работе', n: CT.jobs, suffix: '', value: '', Icon: ClipboardList, tint: 'var(--tip-bg)', color: 'var(--work)', valColor: 'var(--text)', bar: null },
    { key: 'late', label: 'просрочено', n: CT.late, suffix: '', value: '', Icon: Clock, tint: 'var(--late-soft)', color: 'var(--late)', valColor: CT.late ? 'var(--late)' : 'var(--text)', bar: null },
    { key: 'ppl', label: 'заняты / свободны', n: null as number | null, suffix: '', value: `${CT.people} / ${frees.length}`, Icon: Users, tint: 'var(--tip-bg)', color: 'var(--accent-text)', valColor: 'var(--text)', bar: null },
  ]
  const nxt = CT.next

  const groups = groupTowns(viewTowns)
  const mapH: CSSProperties['height'] = narrow ? 'max(340px, 56vh)' : 'clamp(420px, 64vh, 680px)'
  /** Обычный просмотр «Города» — новый вид (в нём своя шапка, ресурсы и панели). */
  const viewCity = format === 'city' && !editing
  /** Строка навигации внутри нового вида на телефоне: ровно 44 px высотой. */
  const slim = viewCity && mobileView
  const iconOnly = narrow || slim

  // ================= РАЗМЕТКА =================
  const navRow = (
    <div className="flex w-full min-w-0 items-center gap-2">
      <Link to="/game/world" aria-label="Все бизнесы" title="Все бизнесы" onPointerEnter={prefetchCity} onFocus={prefetchCity}
        className="inline-flex h-11 flex-none items-center gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-2.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--text)] lg:h-[38px]">
        <ChevronLeft size={18} aria-hidden />{!iconOnly && 'Все бизнесы'}
        {iconOnly && <MapIcon size={18} aria-hidden />}
      </Link>
      <nav aria-label="Города" className="gm-scroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-0.5">
        {groups.map(g => (
          <div key={g.name} role="group" aria-label={g.name}
            className={slim ? 'flex flex-none items-center gap-1 rounded-xl bg-[var(--card)]'
              : 'flex flex-none items-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--card)] p-[3px]'}>
            {!slim && <span aria-hidden className="whitespace-nowrap px-2 text-xs font-bold text-[var(--muted)]">{g.name}</span>}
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
      {editing ? (
        <>
          <button type="button" onClick={() => setBizOpen(o => !o)} aria-pressed={bizOpen}
            aria-label="Настройки бизнеса" title="Команда, проекты CRM, направления и доля вашего внимания"
            className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] border px-3 text-sm font-semibold lg:h-[38px]"
            style={{ borderColor: bizOpen ? 'var(--accent)' : 'var(--line)', background: bizOpen ? 'var(--accent)' : 'var(--card)', color: bizOpen ? '#FFFFFF' : 'var(--text)' }}>
            <SlidersHorizontal size={16} aria-hidden />{!narrow && 'Настройки бизнеса'}
          </button>
          <button type="button" onClick={finishEdit} aria-label="Готово" title="Выйти из правки карты"
            className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-sm font-semibold text-white lg:h-[38px]">
            <Check size={16} aria-hidden />{!narrow && 'Готово'}
          </button>
        </>
      ) : (
        <button type="button" onClick={startEdit} aria-label="Изменить карту"
          title="Построить, передвинуть здания, дороги, настройки зданий и бизнеса"
          className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(0,0,0,.25)] lg:h-[38px]">
          <Pencil size={16} aria-hidden />{!iconOnly && 'Изменить карту'}
        </button>
      )}
    </div>
  )

  // Несохранённые правки — две кнопки в actions сцены (в оболочке игры — в её панели), не полосой над картой.
  // Обёртка .gm без своей коробки: в панели оболочки (вне .gm) у кнопок цвета игры.
  const draftActions = draft && !schemaOn ? (
    <span className="gm contents">
      <button type="button" onClick={() => setDraft(null)} disabled={save.isPending} aria-label="Отменить правки"
        {...tip(['Отменить правки', 'Убрать все несохранённые изменения карты.'])}
        className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--card)] text-[var(--text)] disabled:opacity-50 lg:h-9 lg:w-9">
        <Undo2 size={16} aria-hidden />
      </button>
      <button type="button" onClick={() => save.mutate()} disabled={save.isPending}
        {...tip(['Сохранить', 'Есть несохранённые изменения карты.'])}
        className="inline-flex h-11 flex-none items-center gap-1.5 rounded-xl bg-[var(--gold)] px-3 text-[13px] font-semibold text-[var(--gold-btn-ink)] disabled:opacity-50 lg:h-9">
        <Save size={15} aria-hidden />{save.isPending ? 'Сохраняю…' : `Сохранить${changes.total ? ` (${changes.total})` : ''}`}
      </button>
    </span>
  ) : null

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

  // «Схема» на компьютере в оболочке игры: навигация и цифры — слоем поверх доски, не полосами над
  // ней (v3.1, тест; владелец: «всё лишнее — поверх карты»). Названия цифр — в подсказках.
  const schemaOverlay = format === 'schema' && shell && !narrow
  const chipBox = 'rounded-xl border border-[var(--line)] bg-[var(--hud)] shadow-[0_6px_16px_rgba(0,0,0,.25)]'
  const overlay = schemaOverlay ? (
    <>
      <h1 className="sr-only">{T.name}</h1>
      <div className={`${chipBox} min-w-0 max-w-full p-[3px]`}>{navRow}</div>
      <ul aria-label="Ресурсы города" className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0">
        {res.map(r => {
          const val = r.n !== null ? `${r.n}${r.suffix}` : r.value
          return (
            <li key={r.key} tabIndex={0} aria-label={`${r.label}: ${val}`} {...tip(r.label)}
              className={`${chipBox} inline-flex h-9 items-center gap-1.5 px-2.5 text-[13px] font-bold tabular-nums`} style={{ color: r.valColor }}>
              <r.Icon size={15} aria-hidden style={{ color: r.color }} />{val}
            </li>
          )
        })}
      </ul>
      {pt && <span className={`${chipBox} inline-flex h-9 items-center px-1.5`}><MomentumLine m={pt.momentum} /></span>}
      {nxt && (
        <button type="button" onClick={() => selectAndShow(nxt.id)} {...tip(['Ближайшее улучшение', `${nxt.name} — через ${nxt.text}, ${nxt.day}.`])}
          className={`${chipBox} inline-flex h-9 max-w-full items-center gap-1.5 pl-1.5 pr-3 text-[13px]`}>
          <span aria-hidden className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-lg bg-[var(--ok-soft)] text-[var(--ok)]"><ArrowUp size={14} /></span>
          <span className="min-w-0 truncate"><b className="font-semibold">{nxt.name}</b> <span className="font-semibold text-[var(--ok)]">· {nxt.text}</span></span>
        </button>
      )}
    </>
  ) : null

  const palette = paletteOn && (
    <div role="group" aria-label={tool === 'near' && selB ? `Построить рядом с «${selB.name}»` : 'Что построить'}
      className={narrow ? 'gm-panel-in absolute inset-x-2 bottom-16 z-10 flex max-h-[70%] flex-col gap-2.5 overflow-y-auto rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-3 shadow-[0_16px_40px_rgba(0,0,0,.38)]'
        : 'gm-panel-in absolute left-[100px] top-3 z-10 flex w-[min(600px,calc(100%-112px))] flex-col gap-2.5 rounded-2xl border border-[var(--line)] bg-[var(--hud)] p-3 shadow-[0_16px_40px_rgba(0,0,0,.38)]'}>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-[15px] font-semibold leading-5">{tool === 'near' && selB ? `Построить рядом с «${selB.name}»` : 'Что построить'}</span>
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

  const editB = editOpen ? selB : null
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
        x: snap8(clamp(editB.x + dx, 0, WORLD_W - 132)), y: snap8(clamp(editB.y + dy, 0, WORLD_H - 132)), auto: false,
      }))}
      onRoadStart={() => { setTool('road'); setRoadFrom(editB.id) }}
      onRoadRemove={other => editTowns(ts => removeRoad(ts, T.id, editB.id, other))}
      onRemove={() => { editTowns(ts => removeBuilding(ts, T.id, editB.id)); bp.close(); setSel(null); setEditOpen(false); setTool('select') }}
      onClose={() => setEditOpen(false)}
    />
    </Suspense>
  )
  const panelsOn = editing || schemaOn
  const bizPanel = bizOpen && (
    <Suspense fallback={<PanelFallback />}>
    <BusinessPanel
      town={T}
      othersTarget={baseTowns.filter(t => t.id !== T.id).reduce((a, t) => a + (Number(t.attentionTarget) || 0), 0)}
      people={world.team}
      onPatch={f => editTowns(ts => ts.map(t => (t.id === T.id ? { ...t, ...f } : t)))}
      onClose={() => setBizOpen(false)}
    />
    </Suspense>
  )

  // ---- карта правки: прежняя карта со всеми инструментами ----
  const editMap = (
    <EditMapFrame boxRef={mapBox} height={mapH}>
      <div ref={scroller} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта города ${T.name}, правка. ${PZ_HINT}`}
        className="g-pz absolute inset-0 overflow-hidden">
        <div ref={mapLayer} className="g-pz-layer">
          <div style={{ width: 'max-content', padding: '4px 0' }}>
            <TownMap
              town={T} tc={CT} calc={calc} team={world.team} scale={s} compact={compact}
              sel={sel} focusJob={focusJob} tool={tool === 'near' ? 'select' : tool} roadFrom={roadFrom} dropOn={null}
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

      {palette}

      {hint && !assign && (
        <div role="status" className="gm-panel-in absolute left-1/2 top-3 z-10 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 rounded-full bg-[var(--accent)] py-1.5 pl-4 pr-1.5 text-[13px] font-medium text-white shadow-[0_10px_28px_rgba(0,0,0,.28)]"
          style={narrow ? { top: 60 } : undefined}>
          <span className="min-w-0 truncate">{hint}</span>
          <button type="button" onClick={cancelTool} className="h-[30px] flex-none rounded-full bg-white/20 px-3 text-[13px] font-medium">Отмена</button>
        </div>
      )}

      {narrow && (
        <button type="button" onClick={() => setTool(t => (t === 'build' ? 'select' : 'build'))} aria-pressed={tool === 'build'}
          className="absolute bottom-2 right-2 inline-flex h-12 items-center gap-2 rounded-full bg-[var(--accent)] pl-3.5 pr-4 text-[15px] font-semibold text-white shadow-[0_10px_24px_rgba(0,0,0,.4)]">
          <Hammer size={20} aria-hidden />Построить
        </button>
      )}
    </EditMapFrame>
  )

  // ---- окно над объектом (GamePopover): коротко, 3–5 строк ----
  const popData = bp.pop?.data ?? null
  const popB = popData && (popData.kind === 'b' || popData.kind === 'n') ? bx.get(popData.kind === 'b' ? popData.id : popData.bid) ?? null : null
  const popJob = popData && popData.kind === 'n' && popB ? popB.jobs.find(j => j.job.id === popData.jid) ?? null : null
  const popMan = popJob ? world.team.find(m => m.id === popJob.job.npc) ?? null
    : popData && popData.kind === 'p' ? world.team.find(m => m.id === popData.uid) ?? null
      : null
  const popWorker = popMan ? calc.workers.find(w => w.id === popMan.id) ?? null : null
  const popEnergy = popMan ? pt?.team.find(p => p.userId === popMan.id)?.energy ?? null : null

  // Человек без здания: его ближайшая задача (сначала в этом бизнесе) и здание, где нужны руки.
  const personExtra = (uid: string, role: string): { job: ManJob | null; need: BuildingCalc | null } => {
    let best: { jx: JobAt; here: boolean; town: string } | null = null
    for (const tc of calc.towns) {
      const here = tc.t.id === T.id
      for (const x of tc.buildings) {
        for (const jx of x.jobs) {
          if (jx.job.npc !== uid) continue
          if (!best || (here && !best.here) || (here === best.here && jx.finish < best.jx.finish)) best = { jx, here, town: townShortName(tc.t) }
        }
      }
    }
    const need = CT.buildings.filter(x => x.state === 'idle').concat(CT.buildings.filter(x => x.state === 'short'))
    const ks = ROLE_KINDS[role] ?? []
    return {
      job: best ? { jx: best.jx, town: best.here ? null : best.town } : null,
      need: need.find(x => ks.includes(x.b.type)) ?? need[0] ?? null,
    }
  }
  const extra = popData?.kind === 'p' && popMan ? personExtra(popMan.id, popWorker?.role ?? '') : null
  const manJob: ManJob | null = popJob ? { jx: popJob, town: null } : extra?.job ?? null
  const manNeed = extra?.need ?? null

  const personBody = popMan && (popJob || popData?.kind === 'p') ? (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-[var(--card-2)]"><Npc look={popMan.look} size={30} /></span>
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{popMan.name}</b>
        <PresenceDot presence={popMan.presence} word />
      </div>
      {popMan.statusText && <span className="text-xs leading-4 text-[var(--muted)]">{popMan.statusText}</span>}
      {manJob ? (
        <span className="text-[13px] leading-[18px]">
          {manJob.jx.job.title}{manJob.town ? ` (${manJob.town})` : ''} · {manJob.jx.finishText === 'сейчас' ? 'закончит сейчас' : `закончит через ${manJob.jx.finishText} — ${manJob.jx.finishDay}`}
          {manJob.jx.job.late && <b className="text-[var(--late)]"> · просрочено</b>}
        </span>
      ) : (
        <span className="text-[13px] leading-[18px] text-[var(--muted)]">Задач нет — можно дать задачу</span>
      )}
      {(popWorker || popEnergy != null) && (
        <span className="text-xs leading-4 text-[var(--muted)]">
          {popWorker ? `Очередь: ${popWorker.queueText}` : ''}{popWorker && popEnergy != null ? ' · ' : ''}{popEnergy != null ? `энергия ${popEnergy}%` : ''}
        </span>
      )}
      {manNeed && (
        <button type="button" onClick={() => { const bid = manNeed.b.id, uid = popMan.id; bp.close(); openAssign(bid, uid) }}
          className="inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white lg:h-9">
          <UserPlus size={15} aria-hidden className="flex-none" /><span className="truncate">Дать задачу в «{manNeed.b.name}»</span>
        </button>
      )}
      <Link to="/game/team" className="self-start text-[13px] font-semibold text-[var(--accent-text)] underline underline-offset-2">Подробнее</Link>
    </div>
  ) : null

  const popUnsaved = popB ? unsaved.has(`${T.id}:${popB.b.id}`) : false
  const popLevel = popB ? num(popB.b.level) || 1 : 1
  const popCanUp = !!popB && popB.state === 'ready' && popLevel < 5
  const popPeople = popB
    ? Array.from(new Set(popB.jobs.map(j => j.job.npc))).map(id => world.team.find(m => m.id === id)).filter((m): m is WorldView['team'][number] => !!m)
    : []
  const cmdCls = 'flex min-h-[48px] flex-col items-center justify-center gap-[3px] rounded-[10px] border-[1.5px] border-[var(--line)] bg-[var(--card-2)] px-0.5 py-1 text-center text-xs font-semibold leading-[14px]'
  const buildingBody = popB && (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-baseline gap-2">
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{popB.b.name}</b>
        <span className="flex-none text-xs text-[var(--muted)]">ур. {popLevel}</span>
      </div>
      <QuickFact key={popB.b.id} b={popB.b} pct={popB.pct} compact saving={saveFact.isPending} onSave={f => quickFact(popB.b.id, f)} />
      <ScaleBar pct={popB.pct} color={popB.b.color} />
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)]">
        {popPeople.length
          ? popPeople.map(m => <span key={m.id} className="inline-flex items-center gap-1"><PresenceDot presence={m.presence} size={7} /><span className="text-[var(--text)]">{m.name}</span></span>)
          : 'Никто не закреплён'}
      </span>
      <div className="flex gap-1.5">
        <button type="button" disabled={popUnsaved}
          title={popUnsaved ? 'Сначала сохраните изменения: новое здание сервер ещё не знает' : undefined}
          onClick={() => { const id = popB.b.id; bp.close(); openAssign(id, null) }}
          className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white disabled:opacity-50 lg:h-9">
          <UserPlus size={15} aria-hidden />Дать задачу
        </button>
        {popCanUp && (
          <button type="button" title={`Улучшить до ур. ${popLevel + 1}`}
            onClick={() => { const id = popB.b.id; bp.close(); upgrade(id) }}
            className="inline-flex h-11 flex-none items-center justify-center gap-1.5 rounded-[10px] bg-[var(--gold)] px-3 text-[13px] font-semibold text-[var(--gold-btn-ink)] lg:h-9">
            <ArrowUp size={15} aria-hidden />Улучшить
          </button>
        )}
      </div>
      {editing && (
        <div role="group" aria-label="Правка здания" className="grid grid-cols-3 gap-1.5">
          <button type="button" className={cmdCls} title="Название, цифры, источник, вид, снос"
            onClick={() => { const id = popB.b.id; bp.close(); setSel(id); setEditOpen(true) }}>
            <SlidersHorizontal size={18} aria-hidden />Настроить
          </button>
          <button type="button" className={cmdCls} title="Провести дорогу от этого здания"
            onClick={() => { const id = popB.b.id; bp.close(); setSel(id); setTool('road'); setRoadFrom(id) }}>
            <Route size={18} aria-hidden />Дорога
          </button>
          <button type="button" className={cmdCls} title="Новое здание рядом, сразу с дорогой"
            onClick={() => { const id = popB.b.id; bp.close(); setSel(id); setRoadFrom(null); setTool('near') }}>
            <Hammer size={18} aria-hidden />Построить рядом
          </button>
        </div>
      )}
    </div>
  )

  // Ратуша: цель месяца и стадия бизнеса.
  const pathIdx = startupStep(T.stage, world.startupPath)
  const pathNow = pathIdx >= 0 ? world.startupPath[pathIdx] : T.stage
  const stageText = T.kind !== 'agency' && pathIdx >= 0
    ? `${pathNow} — шаг ${pathIdx + 1} из ${world.startupPath.length}${T.stage !== pathNow ? ` · ${T.stage}` : ''}`
    : (T.stage || 'не указана')
  const hallBody = (
    <div className="flex flex-col gap-1.5">
      <b className="min-w-0 truncate text-[15px] font-semibold">{T.name}</b>
      <span className="text-[13px] leading-[18px]">{T.goal || 'Цель месяца пока не задана'}</span>
      <span className="text-xs leading-4 text-[var(--muted)]">Стадия: <b className="font-semibold text-[var(--text)]">{stageText}</b></span>
      <span className="flex items-center gap-2 text-xs leading-4 text-[var(--muted)]">
        <ScaleBar pct={CT.planPct} color="var(--ok)" className="w-16 flex-none" />{planLabel}: {CT.planPct}%
      </span>
    </div>
  )

  const popBody = !popData ? null : popData.kind === 'h' ? hallBody : personBody ?? buildingBody ?? null
  const popLabel = !popData ? 'Объект'
    : popData.kind === 'h' ? `Ратуша «${T.name}»`
      : popMan && popJob ? `${popMan.name}: ${popJob.job.title}`
        : popMan ? popMan.name
          : popB ? `Здание «${popB.b.name}»` : 'Объект'

  // Панели правки (здание, бизнес) — слоем поверх карты справа (телефон — снизу), не под картой.
  const panels = panelsOn && (bizPanel || editPanel) ? (
    <div ref={panelBox} data-pz-skip=""
      className={narrow
        ? 'absolute inset-x-0 bottom-0 z-30 flex max-h-[78%] flex-col gap-3 overflow-y-auto overscroll-contain p-2 pb-[max(8px,env(safe-area-inset-bottom))]'
        : 'absolute bottom-2 right-2 top-2 z-30 flex w-[min(400px,calc(100%-16px))] flex-col gap-3 overflow-y-auto overscroll-contain'}>
      {bizPanel}
      {editPanel}
    </div>
  ) : null

  return (
    <div className={shell ? 'gm flex min-h-0 w-full flex-1 flex-col' : 'gm mx-auto flex w-full max-w-7xl flex-col gap-3'}>
      <GameStage title={T.name} formats={['city', 'schema', 'list']} format={format} onFormat={f => { bp.close(); setFormat(f) }}
        className={shell ? 'min-h-0 flex-1' : undefined} actions={draftActions}>
      <div className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${viewCity ? '' : 'gap-2'}`}>
      {/* Сверху — строка бизнесов (в виде «Города» она внутри вида) и цифры города (компьютер, не в правке). */}
      {!viewCity && !(schemaOverlay && !schemaEditing) && navRow}
      {!viewCity && !editing && !narrow && !schemaOverlay && resources}
      {!viewCity && (editing || narrow || (schemaOverlay && schemaEditing)) && <h1 className="sr-only">{T.name}</h1>}
      {format === 'schema' ? (
        <TownSchema tc={CT} team={world.team} selected={sel}
          onCard={(bid, el) => { setSel(bid); setFocusJob(null); bp.toggle(el, { kind: 'b', id: bid }) }}
          edit={schemaEdit} editing={schemaEditing}
          onEditing={on => { bp.close(); setSchemaEditing(on); if (!on) setEditOpen(false) }} overlay={overlay} />
      ) : format === 'list' ? (
        <TownList tc={CT} team={world.team} onRow={(bid, el) => { setSel(bid); setFocusJob(null); bp.toggle(el, { kind: 'b', id: bid }) }} />
      ) : editing ? editMap : (
        <TownDesignView town={T} portfolio={pt} people={world.team} calc={calc} startupPath={world.startupPath}
          nav={navRow} onPick={pick} onAction={onAction} />
      )}
      {panels}
      </div>
      </GameStage>

      <GamePopover anchor={bp.pop?.el ?? null} onClose={bp.close} label={popLabel} className="gm" width={280}>
        {popBody}
      </GamePopover>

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
