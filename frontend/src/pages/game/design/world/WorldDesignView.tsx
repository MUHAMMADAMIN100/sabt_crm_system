/**
 * «Бизнесы» — экран мира по макету World.dc.html целиком (04.12.2026): верхняя полоса,
 * карта (WorldScene в окне usePanZoom: тянуть, колесо, щипок, «+ − как было»), легенда
 * и панель «Выбранный бизнес» справа.
 *
 * Масштаб «как было» — вся карта в окне (на большом экране до 1.25 от макета); дальше
 * человек приближает сам. Издалека (мельче 0.62 от макета) имена и таймеры на карте прячутся.
 * Телефон (< 768 px): карта сверху на всю ширину, ниже карточки бизнесов списком
 * (те же таблички, что на карте), под ними — панель выбранного бизнеса.
 *
 * v3 (05.12.2026): панель «Выбранный бизнес» — StageSide: кнопка скрыть/показать, плавно, помнится.
 * Полный экран на компьютере — карта на всё окно, панель слоем поверх. Телефон в полном экране —
 * карта на весь экран, ресурсы чипами поверх, панель и карточки бизнесов — в нижнем листе,
 * «как было» — «заполнить» с центром на выбранном (вид помнится отдельно: …:m-full).
 *
 * Как подключить в pages/game/WorldPage.tsx — WIRING.md рядом.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CityView, WorldView } from '@/types/game'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { useStageFull } from '@/components/game/GameStage'
import StageSide, { useInsetsRef, useMedia, useSideMode } from '@/components/game/StageSide'
import WorldScene, { CapitalSign, DistrictSign, IslandSign, type PickKind } from './WorldScene'
import { Hint } from '../../gameUi'
import WorldTopBar from './WorldTopBar'
import SelectedBusinessPanel from './SelectedBusinessPanel'
import { CAPITAL_ID, SCENE_H, SCENE_W, buildWorld, normalizeSelection } from './worldModel'
import './world.css'

export { CAPITAL_ID, parseBuildingKey } from './worldModel'
export type { PickKind } from './WorldScene'

export interface WorldDesignViewProps {
  /** Ответ GET /game/world. */
  data: WorldView
  /** Ответ GET /game/city: Цитадель, ресурсы клана, «Битва месяца». Нет — карта без них. */
  city?: CityView | null
  /** Выбранный бизнес: id бизнеса, CAPITAL_ID (столица целиком) или null (= столица, как в макете). */
  selectedTownId: string | null
  onSelectTown: (id: string) => void
  /**
   * Нажали на объект карты — страница открывает окошко над el.
   * town: id бизнеса или CAPITAL_ID; building: 'townId:buildingId' (parseBuildingKey); npc: id человека.
   */
  onPick: (kind: PickKind, id: string, el: HTMLElement) => void
  /** Войти: id бизнеса → его город; CAPITAL_ID → «Главный город». */
  onOpenTown: (id: string) => void
  className?: string
}

/** Масштаб «как было»: вся сцена в окне; не мельче 0.25 и не крупнее 1.25 от макета. */
function baseScale(w: number, h: number): number {
  if (!(w > 0)) return 1
  const k = h > 0 ? Math.min(w / SCENE_W, h / SCENE_H) : w / SCENE_W
  return Math.max(0.25, Math.min(1.25, k))
}
/** Телефон в полном экране: «заполнить», а не «вместить» (0.62 — порог FAR, подписи видны). */
function fillScale(w: number, h: number): number {
  if (!(w > 0) || !(h > 0)) return 1
  return Math.max(0.62, Math.min(1.3, Math.max(w / SCENE_W, h / SCENE_H) * 0.9))
}
/** Мельче этого (от макета) имена под людьми не читаются. */
const FAR = 0.62
/** Имена на карте — не мельче 10 px на экране (шрифт сцены — 12 px). */
const MIN_LABEL = 10 / 12

const MAP_HINT = 'Свет и дым — там сейчас работают. Тёмное здание — нет людей. Пустой участок — результата ещё нет. Стрелка — скоро улучшится. «!» — просрочено. Мост и паром — человек в нескольких бизнесах. Двойной щелчок по острову — войти.'

export default function WorldDesignView({ data, city = null, selectedTownId, onSelectTown, onPick, onOpenTown, className }: WorldDesignViewProps) {
  const model = useMemo(() => buildWorld(data, city), [data, city])
  const sel = useMemo(() => normalizeSelection(model, selectedTownId), [model, selectedTownId])
  const full = useStageFull()
  const mode = useSideMode()
  const sheet = mode === 'sheet'
  const low = useMedia('(max-height: 499px)')
  // ресурсы чипами поверх карты: телефон и пейзаж телефона в полном экране
  const chips = full && (sheet || low)

  // колбэки страницы могут меняться каждый рендер — сцене отдаём постоянные
  const cb = useRef({ onSelectTown, onPick, onOpenTown })
  cb.current = { onSelectTown, onPick, onOpenTown }
  const handlers = useMemo(() => ({
    select: (id: string) => cb.current.onSelectTown(id),
    pick: (kind: PickKind, id: string, el: HTMLElement) => cb.current.onPick(kind, id, el),
    open: (id: string) => cb.current.onOpenTown(id),
  }), [])

  // ── окно карты: базовый масштаб по размеру окна + usePanZoom поверх ──
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const kRef = useRef(1)
  const [k, setK] = useState(1)
  const measure = () => {
    const el = vp.current
    const v = el ? baseScale(el.clientWidth, el.clientHeight) : 1
    kRef.current = v
    return v
  }
  useLayoutEffect(() => {
    const v = measure()
    setK(v)
  }, [])
  useEffect(() => {
    const el = vp.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const v = measure()
      setK(prev => (Math.abs(prev - v) > 0.001 ? v : prev))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [insets, setInsets] = useInsetsRef()
  // выбранный остров — центр «как было» на телефоне в полном экране
  const selRef = useRef(sel)
  selRef.current = sel
  const sheetRef = useRef(sheet)
  sheetRef.current = sheet
  const labScale = useRef(0)
  const pz = usePanZoom(vp, layer, {
    storageKey: sheet ? 'game:view:world-map:m-full' : 'game:view:world-map',
    // на телефоне карта мелкая — даём приблизить до натурального размера макета и чуть больше
    max: Math.max(2.5, 1.3 / k),
    bounds: () => {
      const v = measure()
      return { x: 0, y: 0, w: SCENE_W * v, h: SCENE_H * v }
    },
    insets: () => insets.current,
    fitZoom: () => {
      const el = vp.current, base = measure()
      if (!el) return 1
      if (sheetRef.current) return fillScale(el.clientWidth, el.clientHeight) / base
      // панель поверх карты: «как было» — вся карта в видимой части, не под панелью
      const i = insets.current, vw = el.clientWidth - i.left - i.right
      return vw > 120 ? Math.min(1, vw / (SCENE_W * base)) : 1
    },
    fitCenter: () => {
      if (!sheetRef.current) return null
      const isle = model.scene.isles.find(I => I.key === selRef.current.brand)
      if (!isle) return null
      const base = measure()
      return { x: (isle.hit.x + isle.hit.w / 2) * base, y: (isle.hit.y + isle.hit.h / 2) * base }
    },
    onFrame: v => {
      const el = vp.current
      if (!el) return
      const s = kRef.current * v.z
      el.classList.toggle('gw-far', s < FAR)
      // имена не мельче 10 px: при мелком масштабе подписи чуть подрастают
      const lab = Math.round(Math.max(1, MIN_LABEL / Math.max(0.01, s)) * 100) / 100
      if (lab !== labScale.current) { labScale.current = lab; el.style.setProperty('--gw-lab', String(lab)) }
    },
  })

  // имя выбранного — на кнопке скрытой панели и в строке листа
  const capIds = model.capital?.townIds ?? []
  const isCap = sel.brand === CAPITAL_ID && capIds.length > 0
  const selT = !isCap && sel.brand ? model.byTown.get(sel.brand) ?? null : null
  const selName = isCap ? (model.capitalBrand ?? model.label(capIds[0])) : selT ? (selT.t.brand || selT.t.name) : null
  const selLate = (isCap ? capIds : sel.brand ? [sel.brand] : []).reduce((n, id) => n + (model.byTown.get(id)?.late ?? 0), 0)
  const selColor = isCap ? 'var(--gold)' : selT?.t.color ?? 'var(--muted)'
  const selSub = isCap ? 'столица' : selT ? (selT.t.stage || 'бизнес') : ''

  const S = model.scene
  const cards = (
    <div className="gw-cards" role="group" aria-label="Бизнесы">
      {S.signs.capital && <CapitalSign d={S.signs.capital} selected={sel.brand === CAPITAL_ID} onSelect={handlers.select} onOpen={handlers.open} />}
      {S.signs.districts.map(d => <DistrictSign key={d.id} d={d} selected={sel.district === d.id} onSelect={handlers.select} />)}
      {S.signs.islands.map(d => <IslandSign key={d.id} d={d} selected={sel.brand === d.id} onSelect={handlers.select} />)}
    </div>
  )
  const peek = selName ? (
    <span className="g-sheet-peek-row" aria-live="polite">
      <i aria-hidden="true" className="gw-dot" style={{ background: selColor, alignSelf: 'center' }} />
      <b>{selName}</b>
      <span className="g-sheet-peek-sub">{selSub}{selLate ? ` · просрочено ${selLate}` : ''}</span>
    </span>
  ) : undefined

  return (
    <div className={['gw', full ? 'gw--full' : '', chips ? 'gw--chips' : '', sheet ? 'gw--sheet' : '', className].filter(Boolean).join(' ')}>
      <WorldTopBar model={model} compact={chips} />
      <div className="gw-body">
        <section className="gw-mapcol gw-map" aria-label="Карта бизнесов, вид сверху">
          <div ref={vp} className="gw-sea g-pz" tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта бизнесов. ${PZ_HINT}`}>
            <div ref={layer} className="g-pz-layer" style={{ width: SCENE_W * k, height: SCENE_H * k }}>
              <div style={{ width: SCENE_W, height: SCENE_H, transform: `scale(${k})`, transformOrigin: '0 0' }}>
                <WorldScene model={model} sel={sel} onSelectTown={handlers.select} onPick={handlers.pick} onOpenTown={handlers.open} />
              </div>
            </div>
            <PanZoomControls api={pz} className="gw-zoom" />
            <span className="gw-maphint"><Hint size={16} text={MAP_HINT} /></span>
          </div>
        </section>

        {/* телефон: карточки бизнесов списком (на карте они мелкие); в полном экране — в листе */}
        {!sheet && cards}

        <StageSide id="world" title="Выбранный бизнес" side="right" width={396} head={false}
          badge={selName} alert={selLate > 0} peek={peek} sheetExtra={sheet ? cards : null}
          onInsets={setInsets} className="gw-side">
          <SelectedBusinessPanel model={model} sel={sel} onSelectTown={handlers.select} onOpenTown={handlers.open} />
        </StageSide>
      </div>
    </div>
  )
}
