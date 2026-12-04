/**
 * «Мой город» сотрудника — экран целиком по макетам EmployeeTown.dc.html (компьютер)
 * и MobileEmployee.dc.html (телефон, ширина < 768 px).
 *
 * Компьютер: полоса «Мои показатели» (MyTownHud), слева карта — сцена MyTownScene в окне
 * usePanZoom (двигается мышью/пальцем, колесо и щипок — масштаб, вид запоминается),
 * поверх окна — «Главный ход» и подпись карты; справа — MyTownPanel («Сегодня» с сундуком, награды,
 * ремесло роли, «Подробнее»). Уже 1100 px правая колонка уходит под карту. Зарплаты нет (v3, п.4).
 * v3 (05.12.2026, п.2, п.6): правая колонка — StageSide id="me" (кнопка скрыть/показать, помнится).
 * В полном экране (GameStage → useStageFull) карта на всю высоту, колонка — слой поверх карты,
 * бизнес-стройки переезжают в неё; на телефоне — большая карта и нижний лист (MyTownMobile).
 *
 * onPick(kind, id, el) — нажали на дом-проект ('house'), персонажа ('npc'), свой дом ('home')
 * или здание бизнес-стройки ('build', зона ProjectBuilds под картой):
 * окошко над объектом открывает страница. selected — что сейчас открыто (кольцо на карте).
 * Вид только рисует: данные, сундук (onOpenChest / chestPending) и окошко — у страницы.
 * listView — формат «Список» (компьютер): если передан, стоит на месте карты; на телефоне
 * не нужен — список проектов и так под мини-картой.
 */
import { memo, type CSSProperties, type ReactNode } from 'react'
import { useStageFull } from '@/components/game/GameStage'
import StageSide, { useInsetsRef } from '@/components/game/StageSide'
import type { MyGameView } from '@/types/game'
import MyTownMap from './MyTownMap'
import MyTownPanel, { DoneLink, MyTownHud } from './MyTownPanel'
import MyTownMobile from './MyTownMobile'
import ProjectBuilds from './ProjectBuilds'
import { housesSummary, legendText, mainQuest, houseOfQuest, questGain, questTime, type PickFn, type PickKind } from './meLogic'
import { ICON, Ico, useIsPhone } from './meUi'
import { tp } from '../../rewards/rewardUi'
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
  const full = useStageFull()
  const [insets, setInsets] = useInsetsRef()
  const done = data.quests.filter(q => q.done).length
  return (
    <div className={['gm-root', full ? 'gm--full' : ''].filter(Boolean).join(' ')}
      style={full
        ? { background: 'var(--gm-bg)', color: 'var(--gm-text)' }
        : { background: 'var(--gm-bg)', color: 'var(--gm-text)', borderRadius: 16, border: '1px solid var(--gm-line)', overflow: 'hidden' }}>
      <MyTownHud data={data} />
      <div className="gm-desk-body">
        <div className={listView != null ? 'gm-desk-map gm-desk-list' : 'gm-desk-map'}>
          {listView != null
            ? <div style={{ boxSizing: 'border-box', padding: 12 }}>{listView}</div>
            : <MapWindow data={data} onPick={onPick} selected={selected} full={full} insets={insets} />}
        </div>
        <StageSide id="me" title="Задачи и награды" side="right" width={392} className="gm-desk-aside" onInsets={setInsets}
          badge={data.quests.length ? `Сегодня ${done} из ${data.quests.length}` : null} alert={data.quests.some(q => !q.done && q.late)}>
          <MyTownPanel data={data} onOpenChest={onOpenChest} chestPending={chestPending}
            extra={full ? <ProjectBuilds data={data} onPick={onPick} selected={selected} phone /> : null} />
        </StageSide>
      </div>
      {!full && <ProjectBuilds data={data} onPick={onPick} selected={selected} />}
    </div>
  )
})
const MyTownDesk = Desk

/** Окно карты (MyTownMap) + «Главный ход» и подпись поверх (не двигаются). */
function MapWindow({ data, onPick, selected, full, insets }: {
  data: MyGameView; onPick: PickFn; selected: MyTownDesignViewProps['selected']; full: boolean; insets: ReturnType<typeof useInsetsRef>[0]
}) {
  return (
    <MyTownMap data={data} onPick={onPick} selected={selected} mode={full ? 'desk-full' : 'desk'} insets={insets} zoomClassName="gm-zoom">
      <MainMoveOverlay data={data} />
      {data.houses.length > 0 && <div data-pz-skip="" {...tp('Мои дома', legendText(data.houses))} style={{
        position: 'absolute', left: 12, bottom: 10, height: 28, maxWidth: 'calc(100% - 90px)', boxSizing: 'border-box', padding: '0 12px 0 9px', borderRadius: 999,
        background: 'var(--gm-hud)', border: '1px solid var(--gm-line)', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
      }}>
        <Ico d={ICON.home} size={14} sw={2.2} style={{ color: 'var(--gm-gold-text)' }} />
        <span className="gm-clamp1" style={{ minWidth: 0 }}>{housesSummary(data.houses)}</span>
      </div>}
    </MyTownMap>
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
        <b className="gm-clamp1" {...(main ? tp('Что даст', questGain(main, data, house)) : tp('Всё сделано', 'Отдохните — завтра будут новые задачи.'))}
          style={{ fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>{main ? main.title : 'Все стройки закрыты'}</b>
      </div>
      {main && (
        <DoneLink q={main} style={{
          flex: 'none', height: 44, padding: '0 16px', borderRadius: 12, background: 'var(--gm-gold)', color: 'var(--gm-gold-btn-ink)', display: 'inline-flex',
          alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 700,
        }}>Открыть</DoneLink>
      )}
    </section>
  )
}
