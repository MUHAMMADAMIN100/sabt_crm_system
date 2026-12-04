/**
 * «Мой город» сотрудника — экран целиком по макетам EmployeeTown.dc.html (компьютер)
 * и MobileEmployee.dc.html (телефон, ширина < 768 px).
 *
 * Компьютер: полоса «Мои показатели» (MyTownHud), слева карта — сцена MyTownScene в окне
 * usePanZoom (двигается мышью/пальцем, колесо и щипок — масштаб, вид запоминается),
 * поверх окна — «Главный ход» и подпись карты; справа — MyTownPanel (квесты, серия, зарплата,
 * «Подробнее»). Уже 1100 px правая колонка уходит под карту.
 *
 * onPick(kind, id, el) — нажали на дом-проект ('house'), персонажа ('npc'), свой дом ('home')
 * или здание бизнес-стройки ('build', зона ProjectBuilds под картой):
 * окошко над объектом открывает страница. selected — что сейчас открыто (кольцо на карте).
 * Вид только рисует: данные, сундук (onOpenChest / chestPending) и окошко — у страницы.
 * listView — формат «Список» (компьютер): если передан, стоит на месте карты; на телефоне
 * не нужен — список проектов и так под мини-картой.
 */
import { memo, useRef, type CSSProperties, type ReactNode } from 'react'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import type { MyGameView } from '@/types/game'
import { useFitScale } from '../../gameUi'
import MyTownScene, { SCENE_H, SCENE_W } from './MyTownScene'
import MyTownPanel, { DoneLink, MyTownHud } from './MyTownPanel'
import MyTownMobile from './MyTownMobile'
import ProjectBuilds from './ProjectBuilds'
import { housesSummary, legendText, mainQuest, houseOfQuest, questGain, questTime, type PickFn, type PickKind } from './meLogic'
import { ICON, Ico, useIsPhone } from './meUi'
import '@/lib/game/motion.css'
import './me.css'

export interface MyTownDesignViewProps {
  data: MyGameView
  /** Нажали на объект карты — страница откроет окошко над el. */
  onPick: (kind: PickKind, id: string, el: HTMLElement) => void
  /** Что сейчас открыто в окошке — подсветить на карте (необязательно). */
  selected?: { kind: PickKind; id: string } | null
  /** «Открыть сундук» (все квесты дня сделаны) — мутацию делает страница. */
  onOpenChest: () => void
  /** Сундук открывается (кнопка занята). */
  chestPending?: boolean
  /** Формат «Список» на компьютере: показать это вместо карты. */
  listView?: ReactNode
}

export default function MyTownDesignView({ data, onPick, selected = null, onOpenChest, chestPending = false, listView = null }: MyTownDesignViewProps) {
  const phone = useIsPhone()
  return phone
    ? <MyTownMobile data={data} onPick={onPick} selected={selected} onOpenChest={onOpenChest} chestPending={chestPending} />
    : <MyTownDesk data={data} onPick={onPick} selected={selected} onOpenChest={onOpenChest} chestPending={chestPending} listView={listView} />
}

const Desk = memo(function MyTownDesk({ data, onPick, selected, onOpenChest, chestPending, listView }: {
  data: MyGameView; onPick: PickFn; selected: MyTownDesignViewProps['selected']; onOpenChest: () => void; chestPending: boolean; listView: ReactNode
}) {
  return (
    <div className="gm-root" style={{ background: 'var(--gm-bg)', color: 'var(--gm-text)', borderRadius: 16, border: '1px solid var(--gm-line)', overflow: 'hidden' }}>
      <MyTownHud data={data} />
      <div className="gm-desk-body">
        <div className="gm-desk-map">
          {listView != null
            ? <div style={{ boxSizing: 'border-box', padding: 12 }}>{listView}</div>
            : <MapWindow data={data} onPick={onPick} selected={selected} />}
        </div>
        <div className="gm-desk-aside">
          <MyTownPanel data={data} onOpenChest={onOpenChest} chestPending={chestPending} />
        </div>
      </div>
      <ProjectBuilds data={data} onPick={onPick} selected={selected} />
    </div>
  )
})
const MyTownDesk = Desk

/** Окно карты: сцена в слое usePanZoom + «Главный ход» и подпись поверх (не двигаются). */
function MapWindow({ data, onPick, selected }: { data: MyGameView; onPick: PickFn; selected: MyTownDesignViewProps['selected'] }) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  // Сцена 976×694 вписывается по ширине окна (не мельче 0,62); дальше — масштаб и сдвиг жестами.
  const { scale } = useFitScale(vp, SCENE_W, 0.62)
  const pz = usePanZoom(vp, layer, { storageKey: 'game:view:me:design', bounds: () => ({ x: 0, y: 0, w: SCENE_W * scale, h: SCENE_H * scale }) })
  return (
    <div ref={vp} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта моего города. ${PZ_HINT}`} className="gm-map g-pz"
      style={{ height: Math.round(SCENE_H * scale) }}>
      <div ref={layer} className="g-pz-layer">
        <div style={{ position: 'absolute', left: 0, top: 0, width: SCENE_W, height: SCENE_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          <MyTownScene data={data} onPick={onPick} selected={selected} />
        </div>
      </div>
      <MainMoveOverlay data={data} />
      {data.houses.length > 0 && <div data-pz-skip="" title={legendText(data.houses)} style={{
        position: 'absolute', left: 12, bottom: 10, height: 28, maxWidth: 'calc(100% - 90px)', boxSizing: 'border-box', padding: '0 12px 0 9px', borderRadius: 999,
        background: 'var(--gm-hud)', border: '1px solid var(--gm-line)', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
      }}>
        <Ico d={ICON.home} size={14} sw={2.2} style={{ color: 'var(--gm-gold-text)' }} />
        <span className="gm-clamp1" style={{ minWidth: 0 }}>{housesSummary(data.houses)}</span>
      </div>}
      <PanZoomControls api={pz} />
    </div>
  )
}

/** «Главный ход» поверх карты (как в макете): что сделать сейчас и что это даст. */
function MainMoveOverlay({ data }: { data: MyGameView }) {
  const main = mainQuest(data)
  const house = main ? houseOfQuest(main, data.houses) : null
  const box: CSSProperties = {
    position: 'absolute', left: 12, top: 6, width: 440, maxWidth: 'calc(100% - 24px)', boxSizing: 'border-box', padding: '9px 10px 9px 14px', borderRadius: 16,
    border: '1.5px solid var(--gm-gold-line)', background: 'var(--gm-hud)', boxShadow: '0 14px 34px rgba(0,0,0,.34)', display: 'flex', gap: 12, alignItems: 'center',
  }
  return (
    <section data-pz-skip="" aria-label="Главный ход" style={box}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--gm-gold-text)' }}>
          <Ico d={ICON.star} size={14} fill="currentColor" stroke="none" />Главный ход
          {main && <span style={{ marginLeft: 'auto', fontWeight: 600, letterSpacing: 0, textTransform: 'none', color: 'var(--gm-muted)' }}>{questTime(main)}</span>}
        </span>
        <b className="gm-clamp1" title={main ? undefined : 'Отдохните — завтра будут новые квесты'} style={{ fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>{main ? main.title : 'Все стройки закрыты'}</b>
        {main && (
          <span className="gm-clamp2" style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, color: 'var(--gm-ok)' }}>{questGain(main, data, house)}</span>
        )}
      </div>
      {main && (
        <DoneLink q={main} style={{
          flex: 'none', height: 44, padding: '0 16px', borderRadius: 12, background: 'var(--gm-gold)', color: 'var(--gm-gold-btn-ink)', display: 'inline-flex',
          alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 700,
        }}><Ico d={ICON.check} size={16} sw={3} />Сделано</DoneLink>
      )}
    </section>
  )
}
