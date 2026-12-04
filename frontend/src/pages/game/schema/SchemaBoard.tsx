// «Схема» бизнеса — полноэкранный редактор (05.12.2026, владелец: «чтобы схемы работали, чтобы я
// чётко управлял: нажал схему — на весь экран, перетаскивать, соединять, делать; цифры показывались;
// схема и город связаны»).
//
// Узел = здание города, стрелка = дорога. Все правки идут в общий черновик города (useTownDraft —
// им пользуется TownPage), поэтому город сразу видит новый этап и дороги. «Сохранить» — PUT /game/world
// всего мира с заменённым городом (или проп onSave). Позиции узлов — только вид: localStorage
// game:schema:<townId>; без сохранённых — авто-раскладка по слоям дорог слева направо.
//
// Управление: тянуть пустое место — двигать доску; колесо / щипок — масштаб; тянуть узел — переставить;
// тянуть ручку справа у узла к другому — стрелка; клик по стрелке → «×»; двойной клик по пустому месту
// или «+ Этап» — новый этап (сразу открыт на правку); Delete на выбранном — удалить (с «Вернуть»).
import {
  forwardRef, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast, { Toaster } from 'react-hot-toast'
import { Building2, Database, LayoutGrid, Maximize2, Minimize2, Minus, Plus, Save, Scan, Trash2, X } from 'lucide-react'
import useNarrow from '@/hooks/useNarrow'
import { useStageFull } from '@/components/game/GameStage'
import { gameApi, gameKeys } from '@/services/game.api'
import type { Town, TownBuilding, WorldView } from '@/types/game'
import { errorText } from '../gameUi'
import { useTownDraft } from '../town/draftStore'
import { num, snap8, toConfig } from '../town/townLib'
import {
  NODE_H, NODE_W, autoLayout, boundsOf, cleanRoads, fillPositions, freeBoardSpot, nodeAt, type Pt,
} from './placement'
import {
  STATE_LABEL, addStage, connect, crmSourceTip, disconnect, isMoneyUnit, mergeFacts, patchStage,
  readPositions, removeStage, replaceTown, restoreStage, stageView, stripJobs, useBoardView, writePositions,
  type BoardView, type StageState,
} from './useSchemaBoard'
import './schema-board.css'

export interface SchemaBoardProps {
  /** Город бизнеса (как на сервере или из черновика — черновик всё равно главнее). */
  town: Town
  /** Весь мир: чтобы завести общий черновик и сохранить, не потеряв чужие бизнесы. */
  allTowns?: Town[]
  /** Основатель (и мэр): правит схему. Остальные — только смотрят. */
  canEdit: boolean
  /** Каждая правка города (уже применена к черновику). */
  onChange?: (town: Town) => void
  /** Родитель сохраняет сам: весь мир с этим городом. Нет — PUT /game/world здесь. */
  onSave?: (towns: Town[]) => void
  /** Кнопка «Город» — открыть этот бизнес картой. */
  onOpenCity?: () => void
  className?: string
}

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
const fmt = (n: number) => nf.format(n)
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
type Edge = [string, string]

/** Кривая стрелки a → b: из правого края a в левый край b; середина — для кнопки «×». */
function curve(a: Pt, b: Pt): { d: string; mid: Pt } {
  const x0 = a.x + NODE_W, y0 = a.y + NODE_H / 2, x3 = b.x - 6, y3 = b.y + NODE_H / 2
  const c = Math.max(56, Math.abs(x3 - x0) / 2)
  const x1 = x0 + c, x2 = x3 - c
  return {
    d: `M${x0} ${y0} C${x1} ${y0}, ${x2} ${y3}, ${x3} ${y3}`,
    mid: { x: (x0 + 3 * x1 + 3 * x2 + x3) / 8, y: (y0 + 3 * y0 + 3 * y3 + y3) / 8 },
  }
}

export default function SchemaBoard({ town, allTowns, canEdit, onChange, onSave, onOpenCity, className = '' }: SchemaBoardProps) {
  const qc = useQueryClient()
  const narrow = useNarrow(640)
  const inStageFull = useStageFull()
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')

  // ---- город: общий черновик → своя копия (нет мира) → проп ----
  const setDraft = useTownDraft(s => s.setDraft)
  const hasDraft = useTownDraft(s => s.draft !== null)
  const draftTown = useTownDraft(s => s.draft?.find(t => t.id === town.id) ?? null)
  const [local, setLocal] = useState<Town | null>(null)
  const localRef = useRef<Town | null>(null)
  const townRef = useRef(town)
  townRef.current = town
  const allRef = useRef(allTowns)
  allRef.current = allTowns
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  // родитель прислал новый город (применил onChange) — своя копия больше не нужна
  useEffect(() => { localRef.current = null; setLocal(null) }, [town])

  const cur = useMemo(() => (draftTown ? mergeFacts(draftTown, town) : local ?? town), [draftTown, local, town])
  const fromZero = cur.kind !== 'agency'

  /** Самая свежая версия города (синхронно — две правки подряд не теряют друг друга). */
  const current = useCallback((): Town =>
    useTownDraft.getState().draft?.find(t => t.id === townRef.current.id) ?? localRef.current ?? townRef.current, [])

  const edit = useCallback((fn: (t: Town) => Town): Town => {
    const base = current()
    const next = fn(base)
    if (next === base) return base
    changeRef.current?.(next)
    if (useTownDraft.getState().draft || allRef.current) {
      setDraft(d => replaceTown(d ?? stripJobs(allRef.current ?? []), next))
      localRef.current = null
      setLocal(null)
    } else {
      localRef.current = next
      setLocal(next)
    }
    return next
  }, [current, setDraft])

  // ---- сохранение: весь мир, этот город заменён; бизнесы, которых нет в черновике, — из кэша ----
  const worldTowns = useCallback((): Town[] | null => {
    const st = useTownDraft.getState().draft
    const cached = qc.getQueryData<WorldView>(gameKeys.world)?.towns
    const base = st ?? (allRef.current ? stripJobs(allRef.current) : cached ? stripJobs(cached) : null)
    if (!base) return null
    let out = replaceTown(base, current())
    cached?.forEach(t => { if (!out.some(x => x.id === t.id)) out = [...out, stripJobs([t])[0]] })
    return out
  }, [qc, current])
  const save = useMutation({
    mutationFn: (towns: Town[]) => gameApi.saveWorld(toConfig(towns)),
    onSuccess: data => {
      qc.setQueryData(gameKeys.world, data)
      setDraft(null)
      localRef.current = null
      setLocal(null)
      toast.success('Схема сохранена')
    },
    onError: e => { toast.error(errorText(e, 'Не удалось сохранить схему. Попробуйте ещё раз.')) },
  })
  const dirty = hasDraft || !!local
  const canSave = canEdit && dirty && !save.isPending
  const doSave = useCallback(() => {
    if (!canEdit) return
    const towns = worldTowns()
    if (!towns) { toast.error('Карта мира ещё не загружена — сохранить нельзя, чтобы не потерять другие бизнесы.'); return }
    if (onSave) onSave(towns)
    else save.mutate(towns)
  }, [canEdit, worldTowns, onSave, save])

  // ---- позиции (вид): сохранённые + авто по слоям дорог ----
  const ids = useMemo(() => cur.buildings.map(b => b.id), [cur.buildings])
  const idsKey = ids.join('|')
  const roadsKey = cur.roads.map(r => r[0] + '>' + r[1]).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const auto = useMemo(() => autoLayout(cur.buildings, cur.roads), [idsKey, roadsKey])
  const [saved, setSaved] = useState<Record<string, Pt>>(() => readPositions(town.id))
  useEffect(() => { setSaved(readPositions(town.id)) }, [town.id])
  const [drag, setDrag] = useState<{ id: string; p: Pt } | null>(null)
  const pos = useMemo(() => {
    const p = fillPositions(ids, saved, auto)
    if (drag && p[drag.id]) p[drag.id] = drag.p
    return p
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, saved, auto, drag])
  const posRef = useRef(pos)
  posRef.current = pos
  /** Запомнить раскладку: все узлы (после первой правки раскладка больше сама не двигается). */
  const persist = useCallback((next: Record<string, Pt> | null) => {
    const live = new Set(current().buildings.map(b => b.id))
    const clean: Record<string, Pt> = {}
    if (next) Object.keys(next).forEach(id => { if (live.has(id)) clean[id] = next[id] })
    setSaved(clean)
    writePositions(townRef.current.id, next ? clean : null)
  }, [current])

  const edges = useMemo<Edge[]>(() => cleanRoads(new Set(ids), cur.roads),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [idsKey, roadsKey])

  // ---- выбор ----
  const [sel, setSel] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [edgeSel, setEdgeSel] = useState<Edge | null>(null)
  const [link, setLink] = useState<{ from: string; p: Pt; over: string | null } | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  useEffect(() => {
    if (sel && !ids.includes(sel)) { setSel(null); setOpen(false) }
    if (edgeSel && !edges.some(e => e[0] === edgeSel[0] && e[1] === edgeSel[1])) setEdgeSel(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, edges])
  const selB = sel ? cur.buildings.find(b => b.id === sel) ?? null : null

  // ---- доска ----
  const rootRef = useRef<HTMLDivElement>(null)
  const vpRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const edgeBtnRef = useRef<HTMLButtonElement>(null)
  const panelFor = useRef<string | null>(null)
  panelFor.current = open && !narrow ? sel : null
  const edgeFor = useRef<Edge | null>(null)
  edgeFor.current = canEdit ? edgeSel : null

  const apply = useCallback((v: BoardView) => {
    const L = layerRef.current, V = vpRef.current
    if (L) L.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.z})`
    if (!V) return
    const g = 24 * v.z
    V.style.backgroundSize = `${g}px ${g}px`
    V.style.backgroundPosition = `${v.x}px ${v.y}px`
    const vw = V.clientWidth, vh = V.clientHeight
    const P = panelRef.current, pid = panelFor.current, p = pid ? posRef.current[pid] : null
    if (P && p) {
      const pw = P.offsetWidth || 280, ph = P.offsetHeight || 320
      let x = (p.x + NODE_W) * v.z + v.x + 14
      if (x + pw > vw - 8) x = p.x * v.z + v.x - pw - 14
      x = clamp(x, 8, Math.max(8, vw - pw - 8))
      const y = clamp(p.y * v.z + v.y, 60, Math.max(60, vh - ph - 8))
      P.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
    } else if (P) P.style.transform = ''
    const B = edgeBtnRef.current, e = edgeFor.current
    if (B && e && posRef.current[e[0]] && posRef.current[e[1]]) {
      const m = curve(posRef.current[e[0]], posRef.current[e[1]]).mid
      B.style.transform = `translate3d(${Math.round(m.x * v.z + v.x - 18)}px, ${Math.round(m.y * v.z + v.y - 18)}px, 0)`
    }
  }, [])

  const clearSel = useCallback(() => { setSel(null); setOpen(false); setEdgeSel(null) }, [])
  const addRef = useRef<(at: Pt | null) => void>(() => {})
  const board = useBoardView(vpRef, apply, {
    onTap: clearSel,
    onDoubleTap: p => addRef.current(p),
  })
  useLayoutEffect(() => { board.flush() }, [board, pos, sel, open, narrow, edgeSel])

  // первый показ и смена бизнеса — вписать схему; окно меняет размер — центр остаётся на месте
  const fitted = useRef(false)
  useLayoutEffect(() => {
    const V = vpRef.current
    if (!V) return
    fitted.current = false
    let w = V.clientWidth, h = V.clientHeight
    const tryFit = () => {
      if (fitted.current || !V.clientWidth || !V.clientHeight) return
      fitted.current = true
      board.fit(boundsOf(posRef.current))
    }
    tryFit()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const nw = V.clientWidth, nh = V.clientHeight
      if (!fitted.current) { tryFit(); w = nw; h = nh; return }
      if (nw && nh && (nw !== w || nh !== h)) { board.panBy((nw - w) / 2, (nh - h) / 2); w = nw; h = nh }
    })
    ro.observe(V)
    return () => ro.disconnect()
  }, [board, town.id])

  // ---- полный экран: Fullscreen API, иначе — поверх CRM (fixed inset-0) ----
  const [full, setFull] = useState<null | 'api' | 'css'>(null)
  useEffect(() => {
    const sync = () => setFull(f => (document.fullscreenElement && document.fullscreenElement === rootRef.current ? 'api' : f === 'api' ? null : f))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    if (full !== 'css') return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.sb-panel:focus-within')) setFull(null) }
    window.addEventListener('keydown', esc)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc) }
  }, [full])
  const toggleFull = useCallback(async () => {
    if (full === 'api') { try { await document.exitFullscreen() } catch { setFull(null) } return }
    if (full === 'css') { setFull(null); return }
    const el = rootRef.current
    if (el && typeof el.requestFullscreen === 'function' && document.fullscreenEnabled !== false) {
      try { await el.requestFullscreen(); return } catch { /* запрещено — запасной вариант */ }
    }
    setFull('css')
  }, [full])

  // ---- правки ----
  const addAt = useCallback((at: Pt | null) => {
    if (!canEdit) return
    const after = at ? null : sel
    let id = ''
    edit(t => {
      const r = addStage(t, { allTowns: allRef.current, nearId: after })
      id = r.id
      return after ? connect(r.town, after, r.id) : r.town
    })
    if (!id) return
    const P = posRef.current
    let c: Pt
    if (at) c = at
    else if (after && P[after]) c = { x: P[after].x + NODE_W * 1.5 + 96, y: P[after].y + NODE_H / 2 }
    else { const V = vpRef.current, r = V?.getBoundingClientRect(); c = board.toBoard((r?.left ?? 0) + (V?.clientWidth ?? 0) / 2, (r?.top ?? 0) + (V?.clientHeight ?? 0) / 2) }
    const spot = freeBoardSpot(P, { x: snap8(c.x - NODE_W / 2), y: snap8(c.y - NODE_H / 2) })
    persist({ ...P, [id]: spot })
    setFresh(id); setSel(id); setOpen(true); setEdgeSel(null)
    if (!at) board.centerOn({ x: spot.x + NODE_W / 2, y: spot.y + NODE_H / 2 })
  }, [canEdit, sel, edit, persist, board])
  addRef.current = addAt

  const removeNode = useCallback((id: string) => {
    if (!canEdit) return
    const t0 = current()
    const b = t0.buildings.find(x => x.id === id)
    if (!b) return
    const roads = t0.roads.filter(r => r[0] === id || r[1] === id)
    edit(t => removeStage(t, id))
    clearSel()
    vpRef.current?.focus({ preventScroll: true })
    toast(tt => (
      <span className="flex items-center gap-3">
        <span>«{b.name}» удалён</span>
        <button type="button" className="font-semibold text-[#60A5FA]"
          onClick={() => { edit(t => restoreStage(t, b, roads)); toast.dismiss(tt.id) }}>Вернуть</button>
      </span>
    ), { duration: 6000 })
  }, [canEdit, current, edit, clearSel])

  const unlink = useCallback((e: Edge) => { edit(t => disconnect(t, e[0], e[1])); setEdgeSel(null) }, [edit])

  // ---- жесты узлов: перетащить и протянуть стрелку ----
  const dragMoved = useRef(false)
  const startDrag = (e: ReactPointerEvent, id: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if ((e.target as Element).closest('[data-handle]')) return
    const base = posRef.current[id]
    if (!base) return
    const sx = e.clientX, sy = e.clientY, pid = e.pointerId
    let moved = false, last = base
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return
      moved = true
      dragMoved.current = true
      const z = board.view().z
      last = { x: base.x + (ev.clientX - sx) / z, y: base.y + (ev.clientY - sy) / z }
      setDrag({ id, p: last })
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      window.removeEventListener('pointermove', mv)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!moved) return
      persist({ ...posRef.current, [id]: { x: snap8(last.x), y: snap8(last.y) } })
      setDrag(null)
      setTimeout(() => { dragMoved.current = false }, 0)
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const startLink = (e: ReactPointerEvent, from: string) => {
    if (!canEdit || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const pid = e.pointerId
    const at = (cx: number, cy: number) => {
      const p = board.toBoard(cx, cy)
      return { from, p, over: nodeAt(posRef.current, p, from) }
    }
    setLink(at(e.clientX, e.clientY))
    setEdgeSel(null)
    const mv = (ev: PointerEvent) => { if (ev.pointerId === pid) setLink(at(ev.clientX, ev.clientY)) }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      window.removeEventListener('pointermove', mv)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      const l = at(ev.clientX, ev.clientY)
      setLink(null)
      if (ev.type === 'pointerup' && l.over) edit(t => connect(t, from, l.over!))
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const openNode = (id: string) => {
    if (dragMoved.current) { dragMoved.current = false; return }
    setSel(id); setOpen(true); setEdgeSel(null)
  }

  // ---- клавиатура: доска и узлы ----
  const onBoardKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    const nodeId = t.closest<HTMLElement>('[data-node]')?.dataset.node ?? null
    if ((e.key === 'Delete' || e.key === 'Backspace') && canEdit) {
      if (nodeId) { e.preventDefault(); removeNode(nodeId); return }
      if (edgeSel) { e.preventDefault(); unlink(edgeSel); return }
    }
    if (e.key === 'Escape') { if (sel || edgeSel) { e.preventDefault(); clearSel() } return }
    if (t !== vpRef.current) return
    const step = e.shiftKey ? 192 : 64
    const keys: Record<string, () => void> = {
      ArrowLeft: () => board.panBy(step, 0), ArrowRight: () => board.panBy(-step, 0),
      ArrowUp: () => board.panBy(0, step), ArrowDown: () => board.panBy(0, -step),
      '+': () => board.zoomBy(1.25), '=': () => board.zoomBy(1.25), '-': () => board.zoomBy(0.8),
      '0': () => board.fit(boundsOf(posRef.current)),
    }
    if (keys[e.key]) { e.preventDefault(); keys[e.key]() }
  }
  const onRootKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 's' || e.key === 'ы')) { e.preventDefault(); if (canSave) doSave() }
  }

  const relayout = () => {
    persist(null)
    requestAnimationFrame(() => board.fit(boundsOf(posRef.current)))
  }

  // узлы — по ходу работ (авто-раскладка: слева направо, сверху вниз) — порядок Tab;
  // не по текущим позициям, чтобы перетаскивание не переставляло DOM и не сбивало фокус
  const order = useMemo(() => [...cur.buildings].sort((a, b) => {
    const pa = auto[a.id], pb = auto[b.id]
    return pa && pb ? (pa.x - pb.x) || (pa.y - pb.y) : 0
  }), [cur.buildings, auto])
  const nameOf = (id: string) => cur.buildings.find(b => b.id === id)?.name ?? id
  const arrow = `sb-arrow-${uid}`, arrowOn = `sb-arrow-on-${uid}`
  const isFull = full !== null || inStageFull
  const sized = /(^|\s)(h-|min-h-|inset-)/.test(className)
  const rootCls = [
    'sb-root relative isolate overflow-hidden select-none',
    full ? 'sb-full' : 'rounded-2xl',
    !full && !sized ? 'h-[min(78vh,780px)] min-h-[420px]' : '',
    className,
  ].filter(Boolean).join(' ')

  const linkFrom = link ? pos[link.from] : null

  return (
    <div ref={rootRef} className={rootCls} onKeyDown={onRootKey}
      style={full === 'css' ? { position: 'fixed', inset: 0, width: 'auto', height: 'auto', minHeight: 0, maxHeight: 'none', margin: 0, zIndex: 70, borderRadius: 0 } : undefined}>
      <div ref={vpRef} className="sb-vp absolute inset-0" tabIndex={0} role="group"
        aria-roledescription="схема"
        aria-label={`Схема «${cur.name}»: ${cur.buildings.length} этапов. Стрелки — двигать, плюс и минус — масштаб, ноль — вписать.`}
        title={canEdit ? 'Тяните — двигать, колесо или два пальца — масштаб, двойной клик — новый этап' : 'Тяните — двигать, колесо или два пальца — масштаб'}
        onKeyDown={onBoardKey}>
        <div ref={layerRef} className="sb-layer">
          <svg className="sb-edges" width="1" height="1" aria-hidden="true">
            <defs>
              <marker id={arrow} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="var(--sb-edge)" />
              </marker>
              <marker id={arrowOn} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="var(--sb-ring)" />
              </marker>
            </defs>
            {edges.map(e => {
              const a = pos[e[0]], b = pos[e[1]]
              if (!a || !b) return null
              const on = !!edgeSel && edgeSel[0] === e[0] && edgeSel[1] === e[1]
              const { d } = curve(a, b)
              return (
                <g key={e[0] + '>' + e[1]}>
                  <path d={d} className={`sb-edge${on ? ' is-sel' : ''}`} markerEnd={`url(#${on ? arrowOn : arrow})`} />
                  {canEdit && (
                    <path d={d} className="sb-edge-hit" data-board-skip=""
                      onClick={() => { setEdgeSel(on ? null : e); setSel(null); setOpen(false) }}>
                      <title>{`${nameOf(e[0])} → ${nameOf(e[1])}`}</title>
                    </path>
                  )}
                </g>
              )
            })}
            {link && linkFrom && (
              <path className="sb-link" markerEnd={`url(#${arrowOn})`}
                d={`M${linkFrom.x + NODE_W} ${linkFrom.y + NODE_H / 2} L${link.p.x} ${link.p.y}`} />
            )}
          </svg>

          {order.map(b => {
            const p = pos[b.id]
            if (!p) return null
            return (
              <StageNode key={b.id} b={b} p={p} fromZero={fromZero} canEdit={canEdit}
                selected={sel === b.id} over={link?.over === b.id} isNew={fresh === b.id} dragging={drag?.id === b.id}
                onPointerDown={e => startDrag(e, b.id)} onHandleDown={e => startLink(e, b.id)} onOpen={() => openNode(b.id)} />
            )
          })}
        </div>
      </div>

      {/* стрелка выбрана — «×» у её середины */}
      {canEdit && edgeSel && (
        <button ref={edgeBtnRef} type="button" className="sb-edge-x"
          aria-label={`Убрать стрелку ${nameOf(edgeSel[0])} → ${nameOf(edgeSel[1])}`}
          title="Убрать стрелку (Delete)" onClick={() => unlink(edgeSel)}>
          <X size={18} aria-hidden="true" />
        </button>
      )}

      {/* верх: город, название, + этап, сохранить, полный экран */}
      <div className="sb-top">
        {onOpenCity && (
          <button type="button" className="sb-btn" onClick={onOpenCity} title="Открыть этот бизнес городом">
            <Building2 size={18} aria-hidden="true" /><span className={narrow ? 'sr-only' : ''}>Город</span>
          </button>
        )}
        <span className="sb-title" title={cur.goal || cur.name}>
          <i style={{ background: cur.color }} aria-hidden="true" />{cur.name}
        </span>
        <span className="flex-1" />
        {canEdit && (
          <button type="button" className="sb-btn" onClick={() => addAt(null)}
            title={sel ? 'Новый этап сразу после выбранного, со стрелкой' : 'Новый этап (или двойной клик по пустому месту)'}>
            <Plus size={18} aria-hidden="true" /><span>Этап</span>
          </button>
        )}
        {canEdit && (
          <button type="button" className={`sb-btn ${dirty ? 'sb-btn-primary' : ''}`} onClick={doSave} disabled={!canSave}
            title={save.isPending ? 'Сохраняю…' : dirty ? 'Сохранить схему и город (Ctrl+S)' : 'Изменений нет'}>
            <Save size={18} aria-hidden="true" /><span className={narrow ? 'sr-only' : ''}>{save.isPending ? 'Сохраняю…' : 'Сохранить'}</span>
          </button>
        )}
        {!inStageFull && (
          <button type="button" className="sb-btn sb-icon" onClick={() => { void toggleFull() }}
            aria-label={isFull ? 'Выйти из полного экрана' : 'На весь экран'} title={isFull ? 'Выйти (Esc)' : 'На весь экран'}>
            {isFull ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
          </button>
        )}
      </div>

      {/* низ слева: что значат цвета */}
      {!narrow && cur.buildings.length > 0 && (
        <div className="sb-legend" aria-hidden="true">
          {(['done', 'going', 'behind', 'idle'] as StageState[]).map(s => (
            <span key={s} data-state={s}><i />{STATE_LABEL[s]}</span>
          ))}
        </div>
      )}

      {/* низ справа: масштаб, вписать, разложить заново */}
      <div className="sb-zoom" role="group" aria-label="Масштаб">
        <button type="button" className="sb-btn sb-icon" onClick={() => board.zoomBy(1.25)} aria-label="Приблизить" title="Приблизить (+)"><Plus size={18} aria-hidden="true" /></button>
        <button type="button" className="sb-btn sb-icon" onClick={() => board.zoomBy(0.8)} aria-label="Отдалить" title="Отдалить (−)"><Minus size={18} aria-hidden="true" /></button>
        <button type="button" className="sb-btn sb-icon" onClick={() => board.fit(boundsOf(posRef.current))} aria-label="Вписать в экран" title="Вписать в экран (0)"><Scan size={18} aria-hidden="true" /></button>
        <button type="button" className="sb-btn sb-icon" onClick={relayout} aria-label="Разложить заново" title="Разложить заново по стрелкам — слева направо"><LayoutGrid size={18} aria-hidden="true" /></button>
      </div>

      {cur.buildings.length === 0 && (
        <div className="sb-empty">
          <b>Этапов пока нет</b>
          {canEdit && <span>Двойной клик по доске или</span>}
          {canEdit && <button type="button" className="sb-btn sb-btn-primary" onClick={() => addAt(null)}><Plus size={18} aria-hidden="true" />Этап</button>}
        </div>
      )}

      {open && selB && (
        <StagePanel key={selB.id} ref={panelRef} b={selB} town={cur} fromZero={fromZero} canEdit={canEdit} sheet={narrow}
          autoFocus={fresh === selB.id}
          onPatch={f => edit(t => patchStage(t, selB.id, f))}
          onRemove={() => removeNode(selB.id)}
          onLink={to => edit(t => connect(t, selB.id, to))}
          onUnlink={e => unlink(e)}
          onClose={() => { setOpen(false); vpRef.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(selB.id)}"] .sb-card`)?.focus({ preventScroll: true }) }} />
      )}

      {/* в настоящем полном экране общий Toaster (в body) не виден — свой */}
      {full === 'api' && <Toaster position="top-center" toastOptions={{ style: { borderRadius: '12px', fontSize: '14px' } }} />}
    </div>
  )
}

// ---- узел ----

function StageNode({ b, p, fromZero, canEdit, selected, over, isNew, dragging, onPointerDown, onHandleDown, onOpen }: {
  b: TownBuilding; p: Pt; fromZero: boolean; canEdit: boolean
  selected: boolean; over: boolean; isNew: boolean; dragging: boolean
  onPointerDown: (e: ReactPointerEvent) => void
  onHandleDown: (e: ReactPointerEvent) => void
  onOpen: () => void
}) {
  const v = stageView(b, fromZero)
  const crm = crmSourceTip(b.source)
  const nums = v.byLevel ? `уровень ${v.level} из 5` : `${fmt(v.fact)} из ${fmt(v.plan)} ${b.unit}, ${v.pct}%`
  const cls = ['sb-node', selected && 'is-sel', over && 'is-over', isNew && 'is-new', dragging && 'is-drag'].filter(Boolean).join(' ')
  return (
    <div className={cls} data-node={b.id} data-board-skip="" data-state={v.state}
      style={{ transform: `translate3d(${p.x}px, ${p.y}px, 0)`, width: NODE_W, height: NODE_H, '--c': b.color } as CSSProperties}
      onPointerDown={onPointerDown}>
      <button type="button" className="sb-card" onClick={onOpen} title={v.tip}
        aria-label={`${b.name}: ${nums}, ${STATE_LABEL[v.state].toLowerCase()}${crm ? '. ' + crm : ''}${canEdit ? '. Enter — править, Delete — удалить' : ''}`}>
        <span className="sb-head">
          <i className="sb-dot" aria-hidden="true" />
          <span className="sb-name">{b.name}</span>
          {crm && <span className="sb-src" title={crm} aria-hidden="true"><Database size={12} /></span>}
        </span>
        <span className="sb-nums" aria-hidden="true">
          {v.byLevel ? (
            <><b className="sb-big">ур. {v.level}</b><span className="sb-of">из 5</span></>
          ) : (
            <><b className="sb-big">{fmt(v.fact)}</b><span className="sb-of">/ {fmt(v.plan)} {b.unit}</span></>
          )}
          <span className="sb-pct">{v.pct}%</span>
        </span>
        <span className="sb-bar" aria-hidden="true"><i style={{ transform: `scaleX(${v.pct / 100})` }} /></span>
      </button>
      {canEdit && (
        <span className="sb-handle" data-handle="" aria-hidden="true" title="Тяните к другому этапу — стрелка"
          onPointerDown={onHandleDown} />
      )}
    </div>
  )
}

// ---- панель правки: рядом с узлом, на телефоне — нижний лист ----

interface PanelProps {
  b: TownBuilding
  town: Town
  fromZero: boolean
  canEdit: boolean
  sheet: boolean
  autoFocus: boolean
  onPatch: (f: Partial<TownBuilding>) => void
  onRemove: () => void
  onLink: (to: string) => void
  onUnlink: (e: Edge) => void
  onClose: () => void
}

const StagePanel = forwardRef<HTMLDivElement, PanelProps>(function StagePanel(props, ref) {
  const { b, town, fromZero, canEdit, sheet, autoFocus, onPatch, onRemove, onLink, onUnlink, onClose } = props
  const id = useId()
  const v = stageView(b, fromZero)
  const crm = crmSourceTip(b.source)
  const [name, setName] = useState(b.name)
  const [plan, setPlan] = useState(String(b.plan))
  const [fact, setFact] = useState(String(b.fact))
  const [unit, setUnit] = useState(b.unit)
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!autoFocus) return
    nameRef.current?.focus({ preventScroll: true })
    nameRef.current?.select()
  }, [autoFocus])
  // «сделано» пришло из CRM или чужой правки — показываем свежее, если поле не в фокусе
  useEffect(() => { if (document.activeElement?.id !== `${id}-fact`) setFact(String(b.fact)) }, [b.fact, id])

  const level = b.mode === 'level'
  const factEditable = b.source.type === 'manual' || level
  const moneyUnit = isMoneyUnit(unit)
  const outs = town.roads.filter(r => r[0] === b.id).map(r => r as Edge)
  const ins = town.roads.filter(r => r[1] === b.id).map(r => r as Edge)
  const linked = new Set([...outs.map(r => r[1]), ...ins.map(r => r[0]), b.id])
  const free = town.buildings.filter(x => !linked.has(x.id))
  const nameOf = (x: string) => town.buildings.find(q => q.id === x)?.name ?? x

  const onKey = (e: ReactKeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }

  return (
    <div ref={ref} className={`sb-panel ${sheet ? 'sb-sheet' : 'sb-pop'}`} role="dialog" aria-label={`Этап «${b.name}»`}
      data-state={v.state} onKeyDown={onKey}>
      <div className="sb-panel-in">
        <div className="flex items-start gap-2">
          {canEdit ? (
            <input ref={nameRef} id={`${id}-name`} className="sb-input sb-input-name" value={name} maxLength={40}
              aria-label="Название этапа"
              onChange={e => { setName(e.target.value); if (e.target.value.trim()) onPatch({ name: e.target.value }) }}
              onBlur={() => { if (!name.trim()) { setName(b.name || 'Этап'); onPatch({ name: b.name || 'Этап' }) } }} />
          ) : (
            <b className="sb-panel-title">{b.name}</b>
          )}
          <button type="button" className="sb-btn sb-icon sb-ghost" onClick={onClose} aria-label="Закрыть" title="Закрыть (Esc)">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="sb-panel-nums" title={v.tip}>
          <i className="sb-dot" aria-hidden="true" />
          {v.byLevel
            ? <><b>ур. {v.level}</b><span>из 5</span></>
            : <><b>{fmt(v.fact)}</b><span>/ {fmt(v.plan)} {b.unit}</span></>}
          <span className="sb-pct">{v.pct}%</span>
          {crm && <span className="sb-src" title={crm}><Database size={13} aria-hidden="true" /><span className="sr-only">{crm}</span></span>}
        </div>

        {canEdit && (
          <>
            <div role="radiogroup" aria-label="Режим" className="sb-seg">
              {([['count', 'Цифра', 'Сделано из плана: 12 / 20 шт.'], ['level', 'Уровень', 'Дом-продукт (сайт, бот, MVP): каждое улучшение — уровень']] as const).map(([m, label, tip]) => {
                const on = (b.mode ?? 'count') === m
                return (
                  <button key={m} type="button" role="radio" aria-checked={on} title={tip} className={on ? 'is-on' : ''}
                    onClick={() => onPatch({ mode: m === 'level' ? 'level' : undefined })}>{label}</button>
                )
              })}
            </div>

            <div className="sb-grid">
              {!level && (
                <label className="sb-field">
                  <span>План</span>
                  <input className="sb-input" inputMode="decimal" value={plan}
                    onChange={e => { setPlan(e.target.value); onPatch({ plan: Math.max(0, num(e.target.value)) }) }} />
                </label>
              )}
              {factEditable ? (
                <label className="sb-field">
                  <span>{level ? 'Улучшений' : 'Сделано'}</span>
                  <input id={`${id}-fact`} className="sb-input" inputMode="decimal" value={fact}
                    onChange={e => { setFact(e.target.value); onPatch({ fact: Math.max(0, num(e.target.value)) }) }} />
                </label>
              ) : (
                <div className="sb-field" title={crm ?? ''}>
                  <span>Сделано</span>
                  <b className="sb-readonly"><Database size={13} aria-hidden="true" />{fmt(v.fact)}</b>
                </div>
              )}
              {!level && (
                <label className="sb-field">
                  <span>Ед.</span>
                  <input className="sb-input" value={unit} maxLength={16} aria-invalid={moneyUnit || undefined}
                    title={moneyUnit ? 'Деньги в игре не считаются — укажите штуки (клиентов, видео…)' : 'Единица: шт., клиентов, видео…'}
                    onChange={e => { setUnit(e.target.value); if (!isMoneyUnit(e.target.value) && e.target.value.trim()) onPatch({ unit: e.target.value }) }} />
                </label>
              )}
            </div>

            <div className="sb-links" aria-label="Стрелки">
              {outs.map(r => (
                <span key={'o' + r[1]} className="sb-chip">→ {nameOf(r[1])}
                  <button type="button" onClick={() => onUnlink(r)} aria-label={`Убрать стрелку к «${nameOf(r[1])}»`} title="Убрать стрелку"><X size={13} aria-hidden="true" /></button>
                </span>
              ))}
              {ins.map(r => (
                <span key={'i' + r[0]} className="sb-chip">← {nameOf(r[0])}
                  <button type="button" onClick={() => onUnlink(r)} aria-label={`Убрать стрелку от «${nameOf(r[0])}»`} title="Убрать стрелку"><X size={13} aria-hidden="true" /></button>
                </span>
              ))}
              {free.length > 0 && (
                <select className="sb-input sb-select" value="" aria-label="Стрелка к этапу"
                  title="Стрелка к другому этапу (или тяните ручку справа у узла)"
                  onChange={e => { if (e.target.value) onLink(e.target.value) }}>
                  <option value="">+ стрелка →</option>
                  {free.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              )}
            </div>

            <button type="button" className="sb-btn sb-danger" onClick={onRemove} title="Удалить этап и его стрелки (Delete). Можно вернуть сразу после.">
              <Trash2 size={16} aria-hidden="true" />Удалить этап
            </button>
          </>
        )}
      </div>
    </div>
  )
})
