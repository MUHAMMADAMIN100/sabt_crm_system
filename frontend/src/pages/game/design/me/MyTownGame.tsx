/**
 * «Мой город» сотрудника v3.1 (05.12.2026, владелец: «как настоящая игра, сотрудникам максимально просто»).
 *
 * Карта на всё место (MyTownMap: компьютер — 'desk-full', телефон — 'phone-full'), под картой ничего.
 * Поверх карты:
 * - в панели оболочки (GameBar; вне оболочки — справа сверху) только монеты и сундук дня;
 *   за что монеты — одной фразой по роли в подсказке (roleCoinsRule);
 * - снизу слева — человечек за своей работой (RoleScene по роли, состояние — «Смены»/activity,
 *   пузырь — чем занят сейчас); клик — меню: «Отметить цель», «Магазин», «Сообщить о результате», «Задачи дня»;
 * - снизу справа — три круглые кнопки: «Сегодня» (единственное место задач дня), «Магазин», «Цели».
 * Всё остальное — в листах (GameSheet) у страницы: onMenu(id). Объект карты — onPick (окошко у страницы).
 * Энергии, коммуналки, веса, битвы и денег здесь нет.
 */
import { memo, useCallback, useRef, type CSSProperties, type ReactNode } from 'react'
import { ClipboardList, ShoppingBag, Sprout } from 'lucide-react'
import GameHud, { GameBar, useInGameShell } from '@/components/game/GameHud'
import RoleScene, { presenceToSceneState, type RoleMenuItem } from '@/components/game/roles/RoleScene'
import type { ActivityState, MyGameView, OwnedHouseView } from '@/types/game'
import type { Goal } from '@/services/game-goals.api'
import { TIP_CHEST, tp } from '../../rewards/rewardUi'
import MyTownMap from './MyTownMap'
import { CoinsStat } from './meV3'
import { firstName, roleCoinsRule, type PickFn, type PickKind } from './meLogic'
import { useIsPhone, useIsShort } from './meUi'
import './me.css'

/** Что открыть листом: задачи дня, магазин, цели, «сообщить о результате». */
export type MyMenu = 'today' | 'shop' | 'goals' | 'result'

export interface MyTownGameProps {
  data: MyGameView
  onPick: PickFn
  selected?: { kind: PickKind; id: string } | null
  /** Мои цели — дома целей на карте. */
  goals?: Goal[]
  /** Купленные в магазине здания — рядом со своим домом (MyGameView.owned). */
  owned?: OwnedHouseView[]
  onMenu: (m: MyMenu) => void
}

const ZOOM_STYLE: CSSProperties = { top: '50%', bottom: 'auto', transform: 'translateY(-50%)' }

/** Состояние человечка: activity (сервер), иначе — смена CRM. */
function sceneState(d: MyGameView) {
  const a = d.me.activity?.state
  if (a) return presenceToSceneState(a)
  const s = d.me.crm?.status
  const st: ActivityState | null = s === 'working' ? 'work' : s === 'paused' ? 'break' : null
  return presenceToSceneState(st)
}

function MyTownGame({ data, onPick, selected = null, goals, owned, onMenu }: MyTownGameProps) {
  const phone = useIsPhone()
  const short = useIsShort()
  const inShell = useInGameShell()
  const rootRef = useRef<HTMLDivElement>(null)
  // Сколько снизу закрывает HUD: телефон — человечек и кнопки (во всю ширину); компьютер — круглые кнопки
  // (человечек в левом углу, сцена его обходит).
  const hudBottom = useCallback(() => {
    const root = rootRef.current
    if (!root) return 0
    const b = root.getBoundingClientRect().bottom
    let top = b
    root.querySelectorAll(phone ? '.gmg-person, .gmg-acts' : '.gmg-acts').forEach((el) => { top = Math.min(top, el.getBoundingClientRect().top) })
    return Math.max(0, Math.round(b - top))
  }, [phone])
  const me = data.me
  const bar = <MyBar data={data} onMenu={onMenu} />
  const openQ = data.quests.filter(q => !q.done)
  const late = openQ.some(q => q.late)
  const goalWaits = (goals ?? []).some(g => g.status === 'active' && !g.checkedToday)

  const menu: RoleMenuItem[] = [
    { id: 'goals', icon: '🌱', label: 'Отметить цель' },
    { id: 'shop', icon: '🛍️', label: 'Магазин' },
    ...(data.projects.length > 0 ? [{ id: 'result', icon: '📣', label: 'Сообщить о результате' }] : []),
    { id: 'today', icon: '📋', label: 'Задачи дня' },
  ]

  return (
    <div ref={rootRef} className="gm-root gmg-root">
      <MyTownMap data={data} onPick={onPick} selected={selected} mode={phone ? 'phone-full' : 'desk-full'}
        goals={goals} owned={owned} zoomClassName="gmg-zoom" zoomStyle={ZOOM_STYLE} hudBottom={hudBottom} />
      <GameBar>{bar}</GameBar>
      <GameHud
        topRight={inShell ? null : bar}
        bottom={<>
          <div className="gmg-person">
            <RoleScene role={me.role} userId={me.id} name={firstName(me.name)} look={me.look} gender={me.gender}
              state={sceneState(data)} task={me.activity?.task?.title ?? null} size={phone ? (short ? 120 : 150) : 210}
              menu={menu} onMenu={id => onMenu(id as MyMenu)} />
          </div>
          <nav className="gmg-acts" aria-label="Действия">
            <RoundBtn label="Сегодня" onClick={() => onMenu('today')} badge={openQ.length || null} alert={late}
              tip={tp('Сегодня', 'Задачи дня — все в одном месте. Закройте все — откроется сундук.')}>
              <ClipboardList aria-hidden="true" size={22} />
            </RoundBtn>
            <RoundBtn label="Магазин" onClick={() => onMenu('shop')} tip={tp('Магазин', 'Здания для города и награды за монеты.')}>
              <ShoppingBag aria-hidden="true" size={22} />
            </RoundBtn>
            <RoundBtn label="Цели" onClick={() => onMenu('goals')} badge={goalWaits ? '!' : null}
              tip={tp('Мои цели', 'Отмечайтесь каждый день — дом цели растёт.')}>
              <Sprout aria-hidden="true" size={22} />
            </RoundBtn>
          </nav>
        </>}
      />
    </div>
  )
}

export default memo(MyTownGame)

/** Монеты и сундук дня — всё, что у сотрудника в шапке. */
function MyBar({ data, onMenu }: { data: MyGameView; onMenu: (m: MyMenu) => void }) {
  const qs = data.quests
  const done = qs.filter(q => q.done).length
  const ready = data.chestAvailable && !data.chestOpened
  const balance = data.coins?.balance ?? data.me.coins ?? 0
  const chestText = data.chestOpened ? '✓' : qs.length ? `${done}/${qs.length}` : ''
  const chestAria = data.chestOpened ? 'Сундук дня открыт'
    : ready ? 'Сундук дня готов — открыть'
      : qs.length ? `Сундук дня: сделано ${done} из ${qs.length}` : 'Сундук дня: задач на сегодня нет'
  return (
    <>
      <span className="gmg-chip" data-testid="my-coins">
        <CoinsStat balance={balance} tip={tp('Монеты', `${roleCoinsRule(data.me.role, data.craft?.line)} Тратятся на здания и награды.`)} />
      </span>
      <button type="button" className={ready ? 'gmg-chip gmg-chip--ready grw-wobble' : 'gmg-chip'} onClick={() => onMenu('today')}
        aria-label={chestAria} {...TIP_CHEST}>
        <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>🎁</span>
        {chestText && <span aria-hidden="true">{chestText}</span>}
      </button>
    </>
  )
}

function RoundBtn({ label, onClick, badge = null, alert = false, tip, children }: {
  label: string; onClick: () => void; badge?: number | string | null; alert?: boolean; tip: ReturnType<typeof tp>; children: ReactNode
}) {
  return (
    <button type="button" className="gmg-act" onClick={onClick} {...tip}
      aria-label={badge != null && typeof badge === 'number' ? `${label}: ${badge}` : label}>
      <span className="gmg-act-ico">
        {children}
        {badge != null && <i className={alert ? 'gmg-badge gmg-badge--late' : 'gmg-badge'} aria-hidden="true">{badge}</i>}
      </span>
      <span className="gmg-act-t" aria-hidden="true">{label}</span>
    </button>
  )
}
