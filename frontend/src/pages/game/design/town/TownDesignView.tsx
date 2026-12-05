// «Город бизнеса» по макету (04.12.2026, владелец: «перенести экран один в один с макета»).
// Собирает шапку, сцену и панели: компьютер — Town.dc.html, телефон (< 768 px) — MobileTown.dc.html.
//
// Сцена фиксированного размера (1340×750, на телефоне 804×450) лежит в окне usePanZoom: двигать,
// колесо / щипок — масштаб, вид запоминается по бизнесу. Здания на своих x, y — в размере макета
// (132 px), а не ужатые под окно: остальное видно, если подвинуть карту.
//
// Нажатие на здание / человека / ратушу → onPick(kind, id, элемент): окно над объектом открывает
// страница (GamePopover). Кнопки «ближайшее улучшение», мини-карта и «Главный ход» сначала
// подвигают карту к зданию, если оно за краем окна.
//
// v3 (05.12.2026): полный экран — карта на всё окно без рамки; карточка городка и мини-карта
// скрываются кнопкой (StageSide, помнится). Телефон — нижний лист тянется пальцем (peek / половина /
// полный), кнопки масштаба над ним, «как было» — сцена по высоте между верхними слоями и листом.
// v3.1 (владелец: «под картой ничего», «нижняя карточка закрывает карту»): полосы «Команда» под картой
// нет — люди в «Подробнее» карточки городка; карточка по умолчанию свёрнута в кнопку с именем.
// v3.1 (тест): компьютер в полном экране — навигация и цифры слоем поверх карты (не полосой над
// ней), масштаб и путь — под слоем; «как было» вписывает ниже слоя. Телефон — «как было» ниже
// верхних слоёв (чип «Свободны» не закрывает таблички). Цель на компьютере — только на ратуше.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import useNarrow from '@/hooks/useNarrow'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom, type PanZoomView } from '@/lib/game/usePanZoom'
import { useStageFull } from '@/components/game/GameStage'
import { useInsetsRef } from '@/components/game/StageSide'
import type { ComputeResult } from '@/lib/game/compute'
import type { PortfolioTown } from '@/types/game'
import TownScene from './TownScene'
import TownTopBar, { mobileBarBottom } from './TownTopBar'
import { IdleButton, MiniMap, MobileSheet, MoveCard, PathPanel, TownCard, ZoomBar } from './TownPanels'
import { layoutScene, type SceneModel } from './sceneLayout'
import { buildHud, resolveCalc, type DesignTown, type HudModel, type MoveModel, type PickFn, type TownPerson } from './townModel'
import './town.css'

export type { DesignTown, PickFn, PickKind, TownPerson } from './townModel'

export interface TownDesignViewProps {
  /** Город (WorldView.towns[i] — с jobs; без jobs людей у зданий не будет). */
  town: DesignTown
  /** Взгляд сверху (WorldView.portfolio) — движение, внимание, веха в «Подробнее» (денег в игре нет). */
  portfolio?: PortfolioTown | null
  /** WorldView.team: { id, name, presence, look, gender } (+ roleLabel, statusText, если есть). */
  people: TownPerson[]
  /** Нажали на здание / человека / ратушу: страница откроет окно над el. id человека — userId,
   *  у человека на карте ещё data-job-id и data-building-id. */
  onPick: PickFn
  /** Режим правки — пока только пробрасывается в сцену. */
  editMode?: boolean
  onMoveBuilding?: (id: string, x: number, y: number) => void
  /** compute() / calcWorld() по ВСЕМ бизнесам — точные очереди людей. Без него считаем по одному городу. */
  calc?: ComputeResult | null
  /** WorldView.startupPath — путь стартапа (по умолчанию «Идея → … → Рост»). */
  startupPath?: string[] | null
  /** Верхняя строка страницы: вкладки бизнесов, «Все бизнесы», «Город / Схема». */
  nav?: ReactNode
  /** «Главный ход»: закрепить человека / улучшить. Без него кнопка показывает здание (onPick). */
  onAction?: (action: 'assign' | 'upgrade', buildingId: string, userId: string | null) => void
  /** Высота окна карты (компьютер) или всего экрана (телефон). */
  height?: number | string
  className?: string
}

const sel = (v: string) => v.replace(/["\\]/g, '\\$&')

interface ViewProps {
  scene: SceneModel
  hud: HudModel
  props: TownDesignViewProps
  onPick: PickFn
  full: boolean
}

/** Высота строки нижнего листа на телефоне (как в town.css: 72 px). */
const SHEET_PEEK = 72

/** Телефон: «заполнить», а не «вместить» (0.62 — подписи ещё видны) — верхняя граница «как было». */
function fillZoom(w: number, h: number, W: number, H: number): number {
  if (!(w > 0) || !(h > 0) || !(W > 0) || !(H > 0)) return 1
  return Math.max(0.62, Math.min(1.3, Math.max(w / W, h / H) * 0.9))
}

/** Окно карты: usePanZoom, рамка мини-карты и подпись масштаба — правкой DOM в onFrame. */
function useTownMap(scene: SceneModel, townId: string, onPick: PickFn, onAction: TownDesignViewProps['onAction'] | undefined, mobile: boolean, full = false, topOf: () => number = () => 0) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const zoomText = useRef<HTMLSpanElement>(null)
  const frame = useRef<SVGRectElement>(null)
  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const onFrame = useCallback((v: PanZoomView) => {
    if (zoomText.current) zoomText.current.textContent = Math.round(v.z * 100) + '%'
    const f = frame.current, el = vp.current, m = sceneRef.current
    if (f && el && v.z > 0) {
      const x0 = Math.max(0, -v.x / v.z), y0 = Math.max(0, -v.y / v.z)
      const x1 = Math.min(m.W, (el.clientWidth - v.x) / v.z), y1 = Math.min(m.H, (el.clientHeight - v.y) / v.z)
      f.setAttribute('x', String(Math.round(x0)))
      f.setAttribute('y', String(Math.round(y0)))
      f.setAttribute('width', String(Math.max(0, Math.round(x1 - x0))))
      f.setAttribute('height', String(Math.max(0, Math.round(y1 - y0))))
    }
  }, [])
  const [insets, setInsets] = useInsetsRef()
  // слои сверху поверх карты (px от верха окна; меряются в момент вызова) — видимая часть ниже них
  const topRef = useRef(topOf)
  topRef.current = topOf
  const api = usePanZoom(vp, layer, {
    bounds: () => ({ x: 0, y: 0, w: sceneRef.current.W, h: sceneRef.current.H }),
    storageKey: `game:view:town-design:${townId}:${mobile ? (full ? 'm-full2' : 'm2') : 'd'}`,
    onFrame,
    insets: () => ({
      ...insets.current,
      top: Math.max(insets.current.top || 0, topRef.current()),
      // телефон: строка листа (72 px) есть всегда, даже пока лист не сообщил свои отступы
      bottom: mobile ? Math.max(insets.current.bottom || 0, SHEET_PEEK) : insets.current.bottom,
    }),
    // телефон: «как было» — сцена по высоте между верхними слоями и листом (не мельче 0.62 —
    // подписи видны), по ширине — с центром на ратуше; верхние чипы не ложатся на таблички (v3.1)
    fitZoom: mobile ? () => {
      const el = vp.current, m = sceneRef.current
      if (!el) return 1
      const fill = fillZoom(el.clientWidth, el.clientHeight, m.W, m.H)
      const vh = el.clientHeight - topRef.current() - Math.max(insets.current.bottom || 0, SHEET_PEEK)
      return vh > 120 && m.H > 0 ? Math.max(0.62, Math.min(fill, vh / m.H)) : fill
    } : undefined,
    fitCenter: mobile ? () => ({ x: sceneRef.current.mini.hall.x, y: sceneRef.current.H / 2 }) : undefined,
  })
  usePauseWhenHidden(vp)

  // Tab по зданиям: окно карты не прокручивается (иначе сдвиг сломает transform) — карта
  // сама едет к объекту в фокусе, если он за краем.
  useEffect(() => {
    const el = vp.current, ly = layer.current
    if (!el || !ly) return
    const unscroll = () => { if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0 } }
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null
      unscroll()
      if (!t || t === el) return
      const r = t.getBoundingClientRect(), box = el.getBoundingClientRect()
      if (r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom) return
      const lr = ly.getBoundingClientRect(), z = api.view().z || 1
      api.centerOn((r.left + r.width / 2 - lr.left) / z, (r.top + r.height / 2 - lr.top) / z)
    }
    el.addEventListener('focusin', onFocus)
    el.addEventListener('scroll', unscroll)
    return () => { el.removeEventListener('focusin', onFocus); el.removeEventListener('scroll', unscroll) }
  }, [api])

  // Показать здание: если за краем окна — подвинуть карту, потом открыть окно над ним.
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const focusBuilding = useCallback((id: string) => {
    const b = sceneRef.current.buildings.find(x => x.id === id)
    const el = layer.current?.querySelector<HTMLElement>(`[data-gt-b="${sel(id)}"]`)
    const box = vp.current?.getBoundingClientRect()
    if (!b || !el || !box) return
    const r = el.getBoundingClientRect()
    const inside = r.left >= box.left && r.right <= box.right && r.top >= box.top + (mobile ? 150 : 0) && r.bottom <= box.bottom - (mobile ? 220 : 0)
    window.clearTimeout(timer.current)
    if (inside) { onPick('building', id, el); return }
    api.centerOn(b.cx, b.cy - 50 * sceneRef.current.s)
    timer.current = window.setTimeout(() => onPick('building', id, el), 280)
  }, [api, onPick, mobile])

  const actionRef = useRef(onAction)
  actionRef.current = onAction
  const runMove = useCallback((mv: MoveModel) => {
    if (actionRef.current && mv.action !== 'show') actionRef.current(mv.action, mv.buildingId, mv.userId)
    else focusBuilding(mv.buildingId)
  }, [focusBuilding])

  return { vp, layer, zoomText, frame, api, focusBuilding, runMove, setInsets }
}

/** «Свободные рабочие» / «Свободны: N»: каждое нажатие — следующий свободный. */
function useFreeCycle(hud: HudModel, onPick: PickFn) {
  const idx = useRef(0)
  const frees = useRef(hud.frees)
  frees.current = hud.frees
  return useCallback((el: HTMLElement) => {
    const list = frees.current
    if (!list.length) return
    const w = list[idx.current % list.length]
    idx.current++
    onPick('npc', w.id, el)
  }, [onPick])
}

/** Низ слоя поверх карты (от верха окна карты), 0 — слоя нет; следит за размером. measure — то же
 *  прямо сейчас (для «как было» при первом показе, когда состояние ещё не обновилось). */
const barBottomOf = (el: HTMLElement | null) => (el ? Math.round(el.offsetTop + el.offsetHeight) : 0)
function useBarBottom(on: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [bottom, setBottom] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!on || !el) { setBottom(0); return }
    const upd = () => setBottom(barBottomOf(el))
    upd()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(upd)
    ro.observe(el)
    return () => ro.disconnect()
  }, [on])
  return [ref, bottom] as const
}

const DesktopTown = memo(function DesktopTown({ scene, hud, props, onPick, full }: ViewProps) {
  const [barRef, barBottom] = useBarBottom(full)
  const under = barBottom ? barBottom + 8 : 12
  const topOf = useCallback(() => { const b = barBottomOf(barRef.current); return b ? b + 4 : 0 }, [barRef])
  const map = useTownMap(scene, props.town.id, onPick, props.onAction, false, false, topOf)
  const onFree = useFreeCycle(hud, onPick)
  return (
    <div className={['gt', full ? 'gt--full' : '', props.className].filter(Boolean).join(' ')}
      style={{ display: 'flex', flexDirection: 'column', minWidth: 0, borderRadius: full ? 0 : 16, border: full ? 0 : '1px solid var(--gt-line)', overflow: 'hidden', background: 'var(--gt-bg)' }}>
      {!full && <TownTopBar hud={hud} variant="desktop" nav={props.nav} onNext={map.focusBuilding} />}
      <section className="gt-map" aria-label={'Карта городка ' + hud.name}
        style={{ height: full ? undefined : props.height ?? 'clamp(520px, calc(100dvh - 300px), 820px)', backgroundColor: 'var(--gt-water)', backgroundImage: 'radial-gradient(ellipse 70% 60% at 48% 42%, var(--gt-sea-hi), transparent 70%)' }}>
        <div ref={map.vp} className="g-pz gt-vp" tabIndex={0} role="region" aria-label={`Карта «${hud.name}». ${PZ_HINT}`}>
          <div ref={map.layer} className="g-pz-layer" style={{ width: scene.W, height: scene.H }}>
            <TownScene model={scene} onPick={onPick} editMode={props.editMode} onMoveBuilding={props.onMoveBuilding} />
          </div>
        </div>
        {full && <TownTopBar hud={hud} variant="desktop" chips nav={props.nav} onNext={map.focusBuilding} overlayRef={barRef} />}
        <ZoomBar api={map.api} zoomRef={map.zoomText} top={under} />
        {hud.path && <PathPanel path={hud.path} top={under} />}
        {hud.move && <MoveCard move={hud.move} onRun={map.runMove} />}
        <IdleButton frees={hud.frees} onFree={onFree} />
        <TownCard hud={hud} portfolio={props.portfolio} goalOnMap />
        <MiniMap m={scene} compact={false} frameRef={map.frame} onDot={map.focusBuilding} />
      </section>
    </div>
  )
})

const MobileTown = memo(function MobileTown({ scene, hud, props, onPick, full }: ViewProps) {
  const barTop = mobileBarBottom(hud, !!props.nav, full)
  const map = useTownMap(scene, props.town.id, onPick, props.onAction, true, full, () => barTop)
  const onFree = useFreeCycle(hud, onPick)
  return (
    <div className={['gt gt-m', full ? 'gt--full' : '', props.className].filter(Boolean).join(' ')}
      style={{ position: 'relative', height: full ? undefined : props.height ?? 'calc(100dvh - 112px)', minHeight: full ? 0 : 560, overflow: 'hidden', backgroundColor: 'var(--gt-void)', backgroundImage: 'repeating-linear-gradient(153.4deg, var(--gt-wave) 0 1px, transparent 1px 15px)' }}>
      <div ref={map.vp} className="g-pz gt-vp" tabIndex={0} role="region" aria-label={`Карта городка «${hud.name}», вид сверху. ${PZ_HINT}`}>
        <div ref={map.layer} className="g-pz-layer" style={{ width: scene.W, height: scene.H }}>
          <TownScene model={scene} onPick={onPick} editMode={props.editMode} onMoveBuilding={props.onMoveBuilding} />
        </div>
      </div>
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'radial-gradient(120% 70% at 50% 40%, transparent 55%, var(--gt-vignette))' }} />
      <TownTopBar hud={hud} variant="mobile" nav={props.nav} onNext={map.focusBuilding} onFree={onFree} chips={full} />
      <MiniMap m={scene} compact frameRef={map.frame} onDot={map.focusBuilding} />
      <PanZoomControls api={map.api} className="gt-zoom-m" />
      <MobileSheet hud={hud} portfolio={props.portfolio} onRun={map.runMove} onPick={onPick} onInsets={map.setInsets} />
    </div>
  )
})

export default function TownDesignView(props: TownDesignViewProps) {
  const { town, people, calc, startupPath } = props
  const mobile = useNarrow(767)
  const full = useStageFull()
  // постоянная ссылка: сцена и панели — memo и не перерисовываются от новых функций страницы
  const pickRef = useRef(props.onPick)
  pickRef.current = props.onPick
  const onPick = useCallback<PickFn>((kind, id, el) => pickRef.current(kind, id, el), [])

  const { R, tc } = useMemo(() => resolveCalc(town, people, calc), [town, people, calc])
  const scene = useMemo(() => layoutScene({ town, tc, R, people, compact: mobile }), [town, tc, R, people, mobile])
  const hud = useMemo(() => buildHud({ town, tc, R, people, startupPath }), [town, tc, R, people, startupPath])

  return mobile
    ? <MobileTown scene={scene} hud={hud} props={props} onPick={onPick} full={full} />
    : <DesktopTown scene={scene} hud={hud} props={props} onPick={onPick} full={full} />
}
