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
 * Как подключить в pages/game/WorldPage.tsx — WIRING.md рядом.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CityView, WorldView } from '@/types/game'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import WorldScene, { CapitalSign, DistrictSign, IslandSign, UpArrow, type PickKind } from './WorldScene'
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
/** Мельче этого (от макета) имена под людьми не читаются. */
const FAR = 0.62

export default function WorldDesignView({ data, city = null, selectedTownId, onSelectTown, onPick, onOpenTown, className }: WorldDesignViewProps) {
  const model = useMemo(() => buildWorld(data, city), [data, city])
  const sel = useMemo(() => normalizeSelection(model, selectedTownId), [model, selectedTownId])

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
  const pz = usePanZoom(vp, layer, {
    storageKey: 'game:view:world-map',
    // на телефоне карта мелкая — даём приблизить до натурального размера макета и чуть больше
    max: Math.max(2.5, 1.3 / k),
    bounds: () => {
      const v = measure()
      return { x: 0, y: 0, w: SCENE_W * v, h: SCENE_H * v }
    },
    onFrame: v => { vp.current?.classList.toggle('gw-far', kRef.current * v.z < FAR) },
  })

  const S = model.scene
  return (
    <div className={['gw', className].filter(Boolean).join(' ')}>
      <WorldTopBar model={model} />
      <div className="gw-body">
        <section className="gw-mapcol gw-map" aria-label="Карта бизнесов, вид сверху">
          <div ref={vp} className="gw-sea g-pz" tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта бизнесов. ${PZ_HINT}`}>
            <div ref={layer} className="g-pz-layer" style={{ width: SCENE_W * k, height: SCENE_H * k }}>
              <div style={{ width: SCENE_W, height: SCENE_H, transform: `scale(${k})`, transformOrigin: '0 0' }}>
                <WorldScene model={model} sel={sel} onSelectTown={handlers.select} onPick={handlers.pick} onOpenTown={handlers.open} />
              </div>
            </div>
            <PanZoomControls api={pz} />
          </div>
          <div className="gw-legend" role="note" aria-label="Как читать карту">
            <span><i aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, background: '#FDE68A', boxShadow: '0 0 8px rgba(251,191,36,.7)', display: 'inline-block' }} />Свет и дым — там сейчас работают</span>
            <span><i aria-hidden="true" style={{ width: 16, height: 12, borderRadius: 3, border: '1px dashed var(--vac-line)', display: 'inline-block' }} />Тёмное здание — нет людей</span>
            <span><UpArrow size={13} w={3} />Скоро улучшится</span>
            <span>
              <i aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 4, background: 'var(--late)', color: 'var(--late-ink)', fontSize: 12, fontStyle: 'normal', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>!</i>
              Просрочено
            </span>
            <span><i aria-hidden="true" style={{ width: 22, height: 7, borderRadius: 2, background: 'repeating-linear-gradient(90deg, var(--bridge) 0 3px, transparent 3px 6px)', display: 'inline-block' }} />Мост и паром — человек в нескольких бизнесах</span>
            <span>Двойной щелчок по острову — войти</span>
          </div>
        </section>

        {/* телефон: карточки бизнесов списком (на карте они мелкие) */}
        <div className="gw-cards" role="group" aria-label="Бизнесы">
          {S.signs.capital && <CapitalSign d={S.signs.capital} selected={sel.brand === CAPITAL_ID} onSelect={handlers.select} onOpen={handlers.open} />}
          {S.signs.districts.map(d => <DistrictSign key={d.id} d={d} selected={sel.district === d.id} onSelect={handlers.select} />)}
          {S.signs.islands.map(d => <IslandSign key={d.id} d={d} selected={sel.brand === d.id} onSelect={handlers.select} />)}
        </div>

        <aside className="gw-side" aria-label="Сводка по бизнесам">
          <SelectedBusinessPanel model={model} sel={sel} onSelectTown={handlers.select} onOpenTown={handlers.open} />
        </aside>
      </div>
    </div>
  )
}
