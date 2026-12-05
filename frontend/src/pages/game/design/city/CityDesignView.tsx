/**
 * «Игра» · Главный город v3.1 (владелец 05.12.2026: «как настоящая игра», «под картой ничего»).
 *
 * Карта занимает всё место вида (в оболочке игры — весь экран под её панелью), всё остальное —
 * слоями поверх карты (GameHud) и в листе (GameSheet):
 *   - сверху слева — один чип «Своя студия ур. N» с полосой и монетами команды (одна валюта —
 *     монеты, без денег); нажатие — лист Студии (onOpenCitadel);
 *   - снизу — кнопка «На смене: N» → лист «Кто чем занят» (кто где и чем занят + лента);
 *   - справа снизу — масштаб (usePanZoom); формат «Город / Список» — у GameStage (справа сверху).
 * Убраны полоса клана (строители, золото / кирпичи / кристаллы), «Подробнее» (битва месяца, вклад
 * недели), «Главный ход» (дома без света), лист телефона с Цитаделью, вкладом и «коммуналкой»
 * (аудит A1, A4, A5, A10, A12, B1, B2). Объяснения — только в подсказках.
 *
 * Компьютер и телефон (< 768 px) — одна раскладка, разные сцены (CityScene / MobileCityScene).
 * Окошки над объектами открывает страница: onPick(kind, id, el). Из листа «Кто чем занят» —
 * лист закрывается, окно человека встаёт над его человечком (или домом) на карте.
 * Формат «Список»: listView встаёт на место карты (без слоёв поверх).
 * Издалека (масштаб < 0.9) у карты класс gc-far — в пузырях «чем занят» только значки.
 * «Как было» считает нижний HUD (кнопка «На смене»): видимая часть — над ней, а ваш дом с подписью
 * «Вы» целиком выше кнопки (тесты v3.1: подпись пряталась под «На смене 8»).
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Users } from 'lucide-react'
import useNarrow from '@/hooks/useNarrow'
import GameHud from '@/components/game/GameHud'
import { useStageFull } from '@/components/game/GameStage'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { tip } from '@/lib/game/tips'
import type { CityView } from '@/types/game'
import GameSheet from '../../rewards/GameSheet'
import { CX, CY, deskLayout, placeHouses } from './cityArt'
import CityScene, { deskSceneSize, type PickFn } from './CityScene'
import MobileCityScene, { mobileFocusPoint, mobileSceneSize } from './MobileCityScene'
import { OfficeList, officeRows } from './CityOffice'
import { CityHudChip, FeedPanel } from './CityTopBar'
import './city.css'
import '@/lib/game/motion.css'

export interface CityDesignViewProps {
  data: CityView
  isFounder: boolean
  /** Нажали на дом, человечка, офис или Цитадель на карте — страница открывает окошко над el. */
  onPick: PickFn
  /** Лист «Своей студии» (чип сверху, вывеска Цитадели). */
  onOpenCitadel: () => void
  /** Формат «Список»: показать это вместо карты. */
  listView?: ReactNode
  /** Ещё чип сверху слева, рядом со Студией (необязательно). */
  hudExtra?: ReactNode
}

/** Издалека: масштаб карты меньше этого — в пузырях только значки (UX f3.3). */
const FAR = 0.9

/** Сколько снизу окна карты закрывает HUD (кнопка «На смене»), с запасом 16 px; нет кнопки — 0. */
function hudBottomOf(vp: HTMLElement | null): number {
  const btn = vp?.closest('.gc-root')?.querySelector<HTMLElement>('.gc-hudbtn')
  if (!vp || !btn) return 0
  const b = vp.getBoundingClientRect().bottom - btn.getBoundingClientRect().top
  return b > 0 && b < vp.clientHeight / 2 ? Math.round(b + 16) : 0
}

/** Тёмная тема CRM (класс dark на <html>) — ночные цвета рисунков. */
function useNight(): boolean {
  const get = () => typeof document === 'undefined' || document.documentElement.classList.contains('dark')
  const [night, setNight] = useState(get)
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return
    const mo = new MutationObserver(() => setNight(get()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  return night
}

function CityDesignView({ data, isFounder, onPick, onOpenCitadel, listView = null, hudExtra = null }: CityDesignViewProps) {
  const mobile = useNarrow(767)
  const night = useNight()
  const full = useStageFull()
  const root = useRef<HTMLDivElement>(null)
  const [sheet, setSheet] = useState(false)
  const closeSheet = useCallback(() => setSheet(false), [])
  const onShift = useMemo(() => officeRows(data.houses).length, [data.houses])
  const isList = listView != null
  const me = data.houses.find((h) => h.isMe) ?? null

  // Из листа — к человеку: лист закрыть, окно — над его человечком (или домом) на карте.
  const pickFromSheet = useCallback<PickFn>((kind, id, el) => {
    setSheet(false)
    const go = () => {
      const r = root.current
      const sel = id.replace(/["\\]/g, '')
      const a = r?.querySelector<HTMLElement>(`[data-wk="${sel}"]`) ?? r?.querySelector<HTMLElement>(`[data-hid="${sel}"]`) ?? null
      const anchor = a ?? (el.isConnected ? el : r)
      if (anchor) onPick(kind, id, anchor)
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go)
    else go()
  }, [onPick])

  const shiftWord = onShift ? `На смене: ${onShift}` : 'Никого на смене'
  return (
    <div ref={root} className={['gc-root gc-v31', mobile ? 'gc-mob' : 'gc-desk', full ? 'gc--full' : '', isList ? 'gc-listmode' : ''].filter(Boolean).join(' ')}>
      {isList
        ? <div className="gc-list">{listView}</div>
        : mobile
          ? <MobileMap data={data} isFounder={isFounder} night={night} onPick={onPick} full={full} focus={isFounder ? 'office' : me ? 'me' : 'citadel'} />
          : <DeskMap data={data} night={night} isFounder={isFounder} onPick={onPick} onOpenCitadel={onOpenCitadel} full={full} />}

      {!isList && (
        <GameHud
          topLeft={<>
            <CityHudChip data={data} onOpen={onOpenCitadel} compact={mobile} />
            {hudExtra}
          </>}
          bottom={
            <button type="button" className="gc-hudbtn" onClick={() => setSheet(true)} aria-haspopup="dialog"
              aria-label={`${shiftWord}. Кто чем занят`} {...tip(['Кто чем занят', 'Кто на смене, где он и что делает. И лента города.'])}>
              <Users size={18} aria-hidden="true" />
              <span>{onShift ? <>На смене <b>{onShift}</b></> : 'Кто чем занят'}</span>
              {onShift > 0 && <i className="gc-hudbtn-dot" aria-hidden="true" />}
            </button>
          }
        />
      )}

      <GameSheet open={sheet} onClose={closeSheet} title="Кто чем занят">
        <div className={'gc-root gc-insheet ' + (mobile ? 'gc-mob' : 'gc-desk')}>
          <OfficeList houses={data.houses} onPick={pickFromSheet} />
          {onShift === 0 && <p className="gc-note" style={{ margin: 0, fontSize: 14 }}>Сейчас никого на смене</p>}
          <FeedPanel data={data} />
        </div>
      </GameSheet>
    </div>
  )
}

export default memo(CityDesignView)

/** Карта компьютера: сцена в слое usePanZoom, на всё место вида. */
function DeskMap({ data, night, isFounder, onPick, onOpenCitadel, full }: {
  data: CityView; night: boolean; isFounder: boolean; onPick: PickFn; onOpenCitadel: () => void
  /** Полный экран: «как было» — Цитадель в середине, крупнее, если окно большое. */
  full: boolean
}) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const size = useMemo(() => deskSceneSize(data.houses.length), [data.houses.length])
  // Ваш дом на доске: «ноги» и низ подписи «Вы» (подпись — 24…44 px ниже «ног»).
  const mine = useMemo(() => {
    const L = deskLayout(data.houses.length)
    const p = placeHouses(data.houses, L).find((x) => x.h.isMe)
    return { ox: L.ox, me: p ? { x: p.X + L.ox, bottom: p.Y + 48 } : null }
  }, [data.houses])
  // не мельче 1: издалека (< 0.9) названия в пузырях прячутся
  const fitZoom = () => {
    const el = vp.current
    if (!full || !el) return 1
    const w = el.clientWidth, h = el.clientHeight
    return w > 120 && h > 120 ? Math.max(1, Math.min(1.3, Math.min(w / size.w, h / size.h))) : 1
  }
  const pz = usePanZoom(vp, layer, {
    storageKey: full ? 'game:view:city-design:full' : 'game:view:city-design',
    bounds: () => ({ x: 0, y: 0, w: size.w, h: size.h }),
    fitZoom,
    // «как было» — по видимой части над кнопкой «На смене»
    insets: () => ({ bottom: hudBottomOf(vp.current) }),
    fitCenter: () => {
      const base = full ? { x: CX + mine.ox, y: CY - 40 } : { x: size.w / 2, y: size.h / 2 }
      const el = vp.current
      if (!el || !mine.me) return base
      const visH = el.clientHeight - hudBottomOf(el)
      if (visH < 160) return base
      // подпись «Вы» — не ниже видимой части (над кнопкой «На смене»)
      return { x: base.x, y: Math.max(base.y, mine.me.bottom + 8 - visH / 2 / fitZoom()) }
    },
    onFrame: (v) => { vp.current?.classList.toggle('gc-far', v.z < FAR) },
  })
  return (
    <div ref={vp} className="gc-map g-pz" tabIndex={0} role="group" aria-roledescription="карта"
      aria-label={`Карта главного города. ${PZ_HINT}`}>
      <div ref={layer} className="g-pz-layer">
        <CityScene data={data} night={night} isFounder={isFounder} onPick={onPick} onOpenCitadel={onOpenCitadel} />
      </div>
      <PanZoomControls api={pz} className="gc-zoom" />
      {!data.houses.length && (
        <p className="gc-note gc-empty" {...tip(['Домов пока нет', 'Дома появятся, когда команда начнёт работать в CRM.'])}>Домов пока нет</p>
      )}
    </div>
  )
}

/**
 * Карта телефона: сцена в слое usePanZoom на всё место вида. «Как было» — «заполнить» (не мельче 1)
 * с центром на офисе (основателю) / своём доме / Цитадели.
 */
function MobileMap({ data, isFounder, night, onPick, full, focus }: {
  data: CityView; isFounder: boolean; night: boolean; onPick: PickFn
  full: boolean; focus: 'me' | 'office' | 'citadel'
}) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const size = useMemo(() => mobileSceneSize(data.houses.length), [data.houses.length])
  const pz = usePanZoom(vp, layer, {
    storageKey: full ? 'game:view:city-design-m:m-full' : 'game:view:city-design-m',
    onFrame: (v) => { vp.current?.classList.toggle('gc-far', v.z < FAR) },
    bounds: () => ({ x: 0, y: 0, w: size.w, h: size.h }),
    // свой дом / офис — по центру видимой части над кнопкой «На смене»
    insets: () => ({ bottom: hudBottomOf(vp.current) }),
    fitZoom: () => {
      const el = vp.current
      if (!el) return 1
      const w = el.clientWidth, h = el.clientHeight
      return w > 120 && h > 120 ? Math.max(1, Math.min(1.3, Math.max(w / size.w, h / size.h) * 0.9)) : 1
    },
    fitCenter: () => mobileFocusPoint(data.houses, focus),
  })
  return (
    <div className="gc-mmap">
      <div ref={vp} className="g-pz" tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта главного города. ${PZ_HINT}`}>
        <div ref={layer} className="g-pz-layer">
          <MobileCityScene data={data} night={night} isFounder={isFounder} onPick={onPick} />
        </div>
        <div className="gc-vignette" aria-hidden="true" />
        <PanZoomControls api={pz} className="gc-zoom-m" />
      </div>
      <div className="gc-scrim" aria-hidden="true" />
    </div>
  )
}
