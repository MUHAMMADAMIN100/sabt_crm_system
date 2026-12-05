/**
 * «Мой город» сотрудника — сцена карты (v3.1, 05.12.2026): остров на весь экран.
 *
 * Сцена — один слой фиксированного размера SCENE_W × SCENE_H без своей прокрутки: двигает и
 * масштабирует её внешний usePanZoom (MyTownMap).
 * На карте: дома-проекты (растут по стадиям месяца; цифры — в подсказке), свой дом — HouseVariant
 * по houseStyleFor(userId) (стадия от уровня), вокруг него дома целей (GoalHouse, растут от
 * ежедневных отметок) и купленные в магазине здания, памятник — звезда от основателя, украшение из
 * сундука, нормы продаж — здания-цели (у продажников), Цитадель «Своя студия» на горизонте (полоса).
 * Задач дня на карте нет: они в одном месте — «Сегодня». Человечек — RoleScene поверх карты.
 * Без коммуналки и оснащения, без энергии, без денег.
 *
 * Нажатие: дом-проект → onPick('house'), свой дом → onPick('home'), дом цели → onPick('goal').
 */
import { memo, useMemo, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import Building from '@/components/game/art/BuildingArt'
import { HouseVariant, houseStyleFor, type HouseStage } from '@/components/game/houses/HouseVariants'
import type { BuildingKind, MyGameView, OwnedHouseView } from '@/types/game'
import type { Goal } from '@/services/game-goals.api'
import ProjectHouse, { projectHouseArt } from '../../ProjectHouse'
import GoalHouse from '../../goals/GoalHouse'
import { ShopItemArt } from '../../coins/CoinShop'
import { OY, SCENE_H, SCENE_W, citadelArt, groundGeo, layoutTown } from './meArt'
import {
  STAGE_RU, chestDecoration, firstName, houseAria, houseColorAt, housePill, houseStateWord, isDarkTheme, isSales,
  gameNorms, plural, salesFloors, stateColor, type PickFn, type PickKind,
} from './meLogic'
import { ICON } from './meUi'
import { TIP, tip } from '@/lib/game/tips'
import '@/lib/game/motion.css'
import './me.css'

export { SCENE_W, SCENE_H }

/** Что ещё стоит вокруг своего дома: дома целей и купленные здания. */
export interface SceneExtras {
  goals?: Goal[]
  /** Купленное в магазине — MyGameView.owned (сервер, из покупок): не пропадает, если позицию сняли с продажи. */
  owned?: OwnedHouseView[]
}

export interface MyTownSceneProps extends SceneExtras {
  data: MyGameView
  onPick: PickFn
  /** Что сейчас открыто в окошке страницы — подсветить кольцом. */
  selected?: { kind: PickKind; id: string } | null
}

const abs = (left: number, top: number, w: number, h: number, extra?: CSSProperties): CSSProperties =>
  ({ position: 'absolute', left, top, width: w, height: h, pointerEvents: 'none', ...extra })
const plaque = (border: string, extra?: CSSProperties): CSSProperties => ({
  position: 'absolute', boxSizing: 'border-box', borderRadius: 10, background: 'var(--gm-plaque)', border: `1.5px solid ${border}`,
  boxShadow: '0 6px 16px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column', pointerEvents: 'auto', ...extra,
})
const chip = (bg: string, fg: string, extra?: CSSProperties): CSSProperties => ({
  height: 20, padding: '0 7px', borderRadius: 999, background: bg, color: fg, display: 'inline-flex', alignItems: 'center',
  fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', ...extra,
})
/** Объект карты, над которым открыть окошко: обёртка с data-gm-obj (или сама кнопка). */
const objEl = (e: MouseEvent<HTMLElement>) => (e.currentTarget.closest('[data-gm-obj]') as HTMLElement | null) ?? e.currentTarget

/** Норма продаж → здание-цель (как цели макета: заявки — почта, договоры — офис…). */
function normKind(key: string, label: string): BuildingKind {
  const s = (key + ' ' + label).toLowerCase()
  if (/lead|заяв/.test(s)) return 'post'
  if (/meet|встреч/.test(s)) return 'crossroad'
  if (/call|звон/.test(s)) return 'tower'
  if (/pay|оплат|деньг|выруч/.test(s)) return 'bank'
  return 'office'
}

/** Цели на карте: в работе, ждут одобрения и построенные (архив и отказ — нет). */
export const mapGoals = (goals: Goal[] | undefined) => (goals ?? []).filter((g) => g.status === 'active' || g.status === 'pending' || g.status === 'done').slice(0, 6)

/** Раскладка сцены — одна для самой сцены и для «как было» с центром на своём доме (MyTownMap). */
export function sceneLayout(data: Pick<MyGameView, 'houses' | 'norms' | 'praise'>, extras = 0) {
  const goals = gameNorms(data.norms).slice(0, 3)
  const lay = layoutTown({ houses: data.houses, sites: [], hasStar: data.praise.length > 0, goals: goals.length, extras })
  return { lay, goals }
}

/** Свой дом в координатах сцены (SCENE_W × SCENE_H): середина, верх крыши и низ подписи с именем
 *  (дом стоит в слое со сдвигом −OY). MyTownMap держит его целиком выше HUD. */
export function homeCenter(data: Pick<MyGameView, 'houses' | 'norms' | 'praise'>, extras = 0): { x: number; y: number; top: number; bottom: number } {
  const h = sceneLayout(data, extras).lay.home
  return { x: h.X + 10, y: h.Y - 40 - OY, top: h.Y - 112 - OY, bottom: h.Y + 42 - OY }
}

/** Стадия своего дома 1…5 от уровня игрока: 1 — фундамент, 2 — стены, 3 — крыша, 4 — готов (ур. 5+), 5 — улучшен (ур. 10+). */
export function myHomeStage(level: number): HouseStage {
  return level >= 10 ? 5 : level >= 5 ? 4 : level >= 3 ? 3 : level >= 2 ? 2 : 1
}

function MyTownScene({ data, onPick, selected, goals: goalsIn, owned: ownedIn }: MyTownSceneProps) {
  const me = data.me
  const light = true
  const night = isDarkTheme()
  const name = firstName(me.name)
  const gHouses = useMemo(() => mapGoals(goalsIn), [goalsIn])
  const owned = useMemo(() => (ownedIn ?? []).slice(0, 8), [ownedIn])
  const nExtras = gHouses.length + owned.length

  const M = useMemo(() => {
    const { lay, goals } = sceneLayout(data, nExtras)
    const walls: Record<string, boolean> = {}
    data.houses.forEach((h) => { walls[h.id] = projectHouseArt(h).hasWalls })
    return { lay, goals, walls, geo: groundGeo(), cit: citadelArt(data.citadelPct) }
  }, [data.houses, data.norms, data.praise.length, data.citadelPct, nExtras])
  const { lay, goals, walls, geo, cit } = M

  const colorOf: Record<string, string> = {}
  data.houses.forEach((h, i) => { colorOf[h.id] = houseColorAt(i) })
  const isSel = (kind: PickKind, id: string) => !!selected && selected.kind === kind && selected.id === id

  // ---------- объекты по глубине (x + y земли) ----------
  const ents: { key: number; id: string; node: ReactNode }[] = []

  data.houses.forEach((h) => {
    const pos = lay.houses[h.id]
    if (!pos) return
    const color = colorOf[h.id]
    const on = isSel('house', h.id)
    const sales = isSales(h)
    const sf = salesFloors(h)
    const pill = housePill(h)
    const done = sales ? h.state === 'done' : (h.stage === 'done' || h.pct >= 100)
    const aria = houseAria(h)
    const pick = (e: MouseEvent<HTMLElement>) => onPick('house', h.id, objEl(e))
    // Цифры месяца — только в подсказке (на экране минимум цифр).
    const nums = sales ? `этаж ${sf.floors} из ${sf.max}` : `сделано ${h.done} из ${h.plan}, ${STAGE_RU[h.stage]}`
    const lvl = !sales && (h.level || 0) > 0 ? ` ${h.level} ${plural(h.level, 'месяц', 'месяца', 'месяцев')} подряд по плану.` : ''
    const houseTip = tip([h.name, `${h.stateText}: ${nums}.${lvl} ${TIP['num.crm'][1]}`])
    ents.push({
      key: pos.x + pos.y, id: 'h' + h.id, node: (
        <div data-gm-obj="" style={abs(pos.X - 55, pos.Y - 128, 110, 150)}>
          {light && walls[h.id] && (
            <span aria-hidden="true" style={abs(-45, 74, 200, 100, { borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-warm), transparent)' })} />
          )}
          {on && (
            <span aria-hidden="true" className="gm-sel-pulse" style={abs(5, 104, 100, 50, { boxSizing: 'border-box', borderRadius: '50%', border: '3px solid var(--gm-ring)', background: 'var(--gm-sel-fill)' })} />
          )}
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}>
            <ProjectHouse house={h} color={color} light={light} busy={false} night={night} />
          </span>
          <button type="button" className="gm-hit" onClick={pick} aria-label={aria} aria-pressed={on} {...houseTip}
            style={{ left: 10, top: 20, width: 90, height: 128, borderRadius: 16 }} />
          <div aria-hidden="true" onClick={pick} {...houseTip}
            style={plaque(on ? 'var(--gm-ring)' : done ? 'var(--gm-gold-line)' : 'transparent', { left: -15, top: 148, width: 140, padding: '6px 8px 7px', gap: 4, cursor: 'pointer' })}>
            {pill && <span style={chip(pill[1], pill[2], { position: 'absolute', left: 8, top: -12, padding: '0 8px' })}>{pill[0]}</span>}
            <b className="gm-clamp2" style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>{h.name}</b>
            <span style={{ display: 'block', height: 5, borderRadius: 3, background: 'var(--gm-track)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, h.pct))}%`, borderRadius: 3, background: color }} />
            </span>
            <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: stateColor(h) }}>
              {sales ? (h.funnel?.find((f) => f.now)?.name ?? h.stateText) : houseStateWord(h)}
            </span>
          </div>
        </div>
      ),
    })
  })

  // нормы продаж — здания-цели (у менеджеров продаж; у остальных норм нет). Цифры — в подсказке.
  goals.forEach((g, i) => {
    const pos = lay.goals[i]
    if (!pos) return
    const kind = normKind(g.key, g.label)
    const pct = Math.max(0, Math.min(100, Math.round(g.percent)))
    const ready = g.target > 0 && g.value >= g.target
    const level = pct >= 100 ? 3 : pct >= 50 ? 2 : 1
    const color = '#60A5FA'
    ents.push({
      key: pos.x + pos.y, id: 'g' + g.key, node: (
        <div role="img" tabIndex={0} aria-label={`Норма месяца «${g.label}»: ${g.value} из ${g.target}`} {...tip(['Норма месяца', `«${g.label}»: ${g.value} из ${g.target}. ${TIP['num.crm'][1]}`])}
          style={abs(pos.X - 36, pos.Y - 58, 72, 72, { pointerEvents: 'auto' })}>
          <Building kind={kind} color={color} level={level} lit={light} late={false} ready={ready} night={night} smoke={false} size={72} />
          <div aria-hidden="true" style={plaque('transparent', { left: -34, top: 72, width: 140, padding: '6px 8px 7px', gap: 4 })}>
            <b className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>{g.label}</b>
            <span style={{ display: 'block', height: 4, borderRadius: 2, background: 'var(--gm-track)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: color }} />
            </span>
          </div>
        </div>
      ),
    })
  })

  // свой дом — свой стиль у каждого (HouseVariant), растёт с уровнем
  const hm = lay.home
  const homeOn = isSel('home', 'home')
  const hStage = myHomeStage(me.level.level)
  const sleeping = me.activity ? me.activity.state !== 'work' && me.activity.state !== 'break' : false
  ents.push({
    key: hm.x + hm.y, id: 'home', node: (
      <div data-gm-obj="" style={abs(hm.X - 70, hm.Y - 112, 140, 150)}>
        <span aria-hidden="true" style={abs(-6, 70, 152, 80, { borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-warm), transparent)' })} />
        {homeOn && (
          <span aria-hidden="true" className="gm-sel-pulse" style={abs(16, 92, 108, 50, { boxSizing: 'border-box', borderRadius: '50%', border: '3px solid var(--gm-ring)', background: 'var(--gm-sel-fill)' })} />
        )}
        <span aria-hidden="true" style={{ position: 'absolute', left: 4, top: 112 - 132 * 76 / 96 }}>
          <HouseVariant style={houseStyleFor(me.id, me.roleLabel)} stage={hStage} color={me.look?.shirt || '#60A5FA'}
            lit={!sleeping} smoke={!sleeping && hStage >= 3} sleeping={sleeping} night={night} size={132} />
        </span>
        <button type="button" className="gm-hit" onClick={(e) => onPick('home', 'home', objEl(e))} aria-pressed={homeOn}
          aria-label={`Мой дом, уровень ${me.level.level}`} {...tip(['Мой дом', `Растёт с вашим уровнем: ${me.level.title}, ур. ${me.level.level}.`])}
          style={{ left: 22, top: 20, width: 96, height: 110, borderRadius: 18 }} />
        <span aria-hidden="true" style={{ ...chip('var(--gm-plaque)', 'var(--gm-text)', { position: 'absolute', left: '50%', top: 128, transform: 'translateX(-50%)', gap: 5, height: 24, padding: '0 10px', border: `1.5px solid ${homeOn ? 'var(--gm-ring)' : 'var(--gm-gold-line)'}` }) }}>
          <svg width="13" height="13" viewBox="0 0 24 24" style={{ color: 'var(--gm-gold-text)', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.home} /></svg>{name}
        </span>
      </div>
    ),
  })

  // дома целей (растут от ежедневных отметок) и купленные здания — вокруг своего дома
  gHouses.forEach((g, i) => {
    const pos = lay.extras[i]
    if (!pos) return
    const on = isSel('goal', g.id)
    ents.push({
      key: pos.x + pos.y, id: 'goal' + g.id, node: (
        <div data-gm-obj="" style={abs(pos.X - 45, pos.Y - 76, 90, 112)}>
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}><GoalHouse goal={g} size={90} /></span>
          <button type="button" className="gm-hit" onClick={(e) => onPick('goal', g.id, objEl(e))} aria-pressed={on}
            aria-label={`Цель «${g.title}»: ${g.checkins} из ${g.targetDays} дней${g.checkedToday ? ', сегодня отмечено' : ''}`}
            {...tip([g.title, g.status === 'pending' ? 'Ждёт одобрения основателя.' : g.status === 'done' ? 'Цель достигнута!' : `${g.checkins} из ${g.targetDays} дней. ${g.checkedToday ? 'Сегодня отмечено.' : 'Отметьте сегодня — дом подрастёт.'}`])}
            style={{ left: 10, top: 10, width: 70, height: 84, borderRadius: 14 }} />
          <span aria-hidden="true" className="gm-clamp1" style={{ ...chip('var(--gm-plaque)', 'var(--gm-text)', { position: 'absolute', left: '50%', top: 90, transform: 'translateX(-50%)', maxWidth: 120, border: `1.5px solid ${on ? 'var(--gm-ring)' : g.status === 'active' && !g.checkedToday ? 'var(--gm-gold-line)' : 'var(--gm-line)'}` }), display: 'block', lineHeight: '17px' }}>{g.title}</span>
        </div>
      ),
    })
  })
  // купленное — с подписью, как дома целей (иначе построенная цель и купленная «Студия» не различить)
  owned.forEach((it, j) => {
    const pos = lay.extras[gHouses.length + j]
    if (!pos) return
    ents.push({
      key: pos.x + pos.y, id: 'own' + it.itemId, node: (
        <div role="img" tabIndex={0} aria-label={`${it.name} — куплено за монеты`} {...tip([it.name, 'Куплено за монеты.'])}
          style={abs(pos.X - 42, pos.Y - 70, 84, 84, { pointerEvents: 'auto' })}>
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}><ShopItemArt item={it} size={84} /></span>
          <span aria-hidden="true" className="gm-clamp1" style={{ ...chip('var(--gm-plaque)', 'var(--gm-muted)', { position: 'absolute', left: '50%', top: 82, transform: 'translateX(-50%)', maxWidth: 110, border: '1px solid var(--gm-line)', fontWeight: 600 }), display: 'block', lineHeight: '18px' }}>{it.name}</span>
        </div>
      ),
    })
  })

  // памятник — звезда от основателя
  if (data.praise.length && lay.mon) {
    const mo = lay.mon, st = data.praise[0]
    const text = `${firstName(st.fromName)}: ${st.text}`
    ents.push({
      key: mo.x + mo.y, id: 'mon', node: (
        <div role="img" aria-label={'Памятник: звезда от основателя. ' + text} {...tip('stars')} style={abs(mo.X - 40, mo.Y - 88, 80, 100)}>
          <svg aria-hidden="true" width="80" height="100" viewBox="0 0 80 100" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            <g className="bld-glow"><circle cx="40" cy="26" r="24" style={{ fill: '#FBBF24', opacity: 0.12 }} /><circle cx="40" cy="26" r="16" style={{ fill: '#FBBF24', opacity: 0.16 }} /></g>
            <ellipse cx="40" cy="91" rx="32" ry="11" style={{ fill: 'var(--gm-tree-shadow)' }} />
            <polygon points="18,88 40,99 40,77 18,66" style={{ fill: 'var(--gm-stone)' }} />
            <polygon points="40,99 62,88 62,66 40,77" style={{ fill: 'var(--gm-stone-d)' }} />
            <polygon points="18,66 40,55 62,66 40,77" style={{ fill: 'var(--gm-stone-t)' }} />
            <polygon points="31,66 40,70.5 40,50.5 31,46" style={{ fill: 'var(--gm-stone)' }} />
            <polygon points="40,70.5 49,66 49,46 40,50.5" style={{ fill: 'var(--gm-stone-d)' }} />
            <polygon points="31,46 40,41.5 49,46 40,50.5" style={{ fill: 'var(--gm-stone-t)' }} />
            <path d="M24 80 L36 86" style={{ fill: 'none', stroke: '#FBBF24', strokeWidth: 1.6, strokeLinecap: 'round' }} />
            <polygon points="40,6 44.5,18 57.5,18.6 47.3,26.6 50.8,39 40,32 29.2,39 32.7,26.6 22.5,18.6 35.5,18" style={{ fill: '#FBBF24', stroke: '#D97706', strokeWidth: 1.4, strokeLinejoin: 'round' }} />
          </svg>
          <div aria-hidden="true" style={plaque('var(--gm-gold-line)', { left: -38, top: 98, width: 156, padding: '5px 8px 6px', gap: 1 })}>
            <b style={{ fontSize: 12, lineHeight: '16px', fontWeight: 700, color: 'var(--gm-gold-text)' }}>Звезда от основателя</b>
            <span className="gm-clamp2" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-text)' }}>{text}</span>
          </div>
        </div>
      ),
    })
  }

  // место для украшения из сундука: последнее полученное, рисунок — по названию (фонарь, клумба, дерево, фонтан);
  // то, что уже куплено в магазине тем же рисунком, второй раз не ставим.
  // До первой награды места под украшение нет: пустая площадь без заглушек (сезон с нуля, 05.12.2026).
  const fx = lay.fx
  const deco = chestDecoration(data.decorations, owned.filter((o) => o.kind === 'decor').map((o) => o.styleKey))
  if (deco) ents.push({ key: fx.x + fx.y, id: 'fx', node: <FxEnt x={fx.X - 60} y={fx.Y - 58} art={deco.art} label={deco.label} all={data.decorations} /> })

  lay.trees.forEach((t, i) => {
    ents.push({
      key: t.px + t.py, id: 't' + i, node: (
        <div aria-hidden="true" style={abs(t.x, t.y, t.s, t.h)}>
          <span style={{ position: 'absolute', left: '-18%', right: '-18%', bottom: '-12%', height: '30%', borderRadius: '50%', background: 'var(--gm-tree-shadow)' }} />
          <span style={{ position: 'absolute', left: '50%', bottom: 0, width: 5, marginLeft: -2.5, height: '34%', borderRadius: 2, background: 'var(--gm-trunk)' }} />
          <span style={{ position: 'absolute', left: 0, top: 0, width: t.s, height: t.s, borderRadius: '50%', background: 'var(--gm-tree)' }} />
          <span style={{ position: 'absolute', left: '16%', top: '9%', width: '56%', height: t.top, borderRadius: '50%', background: 'var(--gm-tree-top)' }} />
        </div>
      ),
    })
  })
  lay.lamps.forEach((l, i) => {
    ents.push({
      key: l.px + l.py, id: 'l' + i, node: (
        <div aria-hidden="true" style={abs(l.X, l.Y, 0, 0)}>
          <span className={i < 2 ? 'lamp-halo' : undefined} style={{ position: 'absolute', left: -46, top: -72, width: 92, height: 92, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-lamp), transparent)' }} />
          <span style={{ position: 'absolute', left: -9, top: -4, width: 18, height: 8, borderRadius: '50%', background: 'var(--gm-tree-shadow)' }} />
          <span style={{ position: 'absolute', left: -1.5, top: -24, width: 3, height: 24, borderRadius: 2, background: 'var(--gm-lamp-post)' }} />
          <span style={{ position: 'absolute', left: -5, top: -30, width: 10, height: 10, borderRadius: '50%', background: 'var(--gm-lamp-head)' }} />
        </div>
      ),
    })
  })
  ents.sort((a, b) => a.key - b.key)

  const citTip = tip(['Своя студия', `Цитадель команды: готово ${data.citadelPct}%. Растёт от монет всей команды.`])

  return (
    <div className="gm-scene" style={{ width: SCENE_W, height: SCENE_H }}>
      <div style={{ position: 'absolute', left: 0, top: -OY, width: SCENE_W, height: SCENE_H + OY }}>
        <svg aria-hidden="true" width={SCENE_W} height={SCENE_H + OY} viewBox={`0 0 ${SCENE_W} ${SCENE_H + OY}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
          <defs>
            <radialGradient id="gm-emp-ground-fill" cx="50%" cy="34%" r="40%">
              <stop offset="0%" style={{ stopColor: 'var(--gm-ground-2)' }} /><stop offset="100%" style={{ stopColor: 'var(--gm-ground)' }} />
            </radialGradient>
          </defs>
          <path className="wave" d={geo.rim} style={{ fill: 'none', stroke: 'var(--gm-sea-hi)', strokeWidth: 14, strokeLinejoin: 'round', transform: 'translate(0, -8px)' }} />
          <polygon points={geo.ground} style={{ fill: 'url(#gm-emp-ground-fill)' }} />
          <path d={geo.rim} style={{ fill: 'none', stroke: 'var(--gm-water-rim)', strokeWidth: 3, strokeLinejoin: 'round' }} />
          <path d={geo.grid} style={{ fill: 'none', stroke: 'var(--gm-tile)', strokeWidth: 1 }} />
          <path d={lay.roads} style={{ fill: 'none', stroke: 'var(--gm-curb)', strokeWidth: 24, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <path d={lay.roads} style={{ fill: 'none', stroke: 'var(--gm-road)', strokeWidth: 16, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <path d={lay.roads} style={{ fill: 'none', stroke: 'var(--gm-road-line)', strokeWidth: 1.5, strokeDasharray: '8 10', strokeLinecap: 'round' }} />
          <path d={lay.paths} style={{ fill: 'none', stroke: 'var(--gm-road)', strokeWidth: 9, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.8 }} />
        </svg>

        {/* Цитадель на горизонте — только процент (суммы видит основатель). */}
        <div role="img" aria-label={`Цитадель — наша общая цель: построена на ${data.citadelPct}%`} {...citTip} style={abs(736, 132, 240, 170)}>
          <svg aria-hidden="true" width="240" height="170" viewBox="0 0 240 170" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            <ellipse cx="120" cy="134" rx="118" ry="34" style={{ fill: 'var(--gm-sea-hi)' }} />
            <path d="M8 130 L120 166 L232 130 L232 138 L120 174 L8 138 Z" style={{ fill: 'var(--gm-slab-l)' }} />
            <path d="M8 130 L120 94 L232 130 L120 166 Z" style={{ fill: 'var(--gm-ground-2)', stroke: 'var(--gm-water-rim)', strokeWidth: 2 }} />
            <path d={cit.walls} style={{ fill: 'var(--gm-cit-stone-d)' }} />
            <path d={cit.tlL} style={{ fill: 'var(--gm-cit-stone)' }} /><path d={cit.tlR} style={{ fill: 'var(--gm-cit-stone-d)' }} /><path d={cit.tlT} style={{ fill: 'var(--gm-cit-top)' }} />
            <path d={cit.keepL} style={{ fill: 'var(--gm-cit-stone)' }} /><path d={cit.keepR} style={{ fill: 'var(--gm-cit-stone-d)' }} /><path d={cit.keepT} style={{ fill: 'var(--gm-cit-top)' }} />
            <path d={cit.trL} style={{ fill: 'var(--gm-cit-stone)' }} /><path d={cit.trR} style={{ fill: 'var(--gm-cit-stone-d)' }} /><path d={cit.trT} style={{ fill: 'var(--gm-cit-top)' }} />
            <path d={cit.ghost} style={{ fill: 'none', stroke: 'var(--gm-ghost)', strokeWidth: 1.3, strokeDasharray: '3 3' }} />
            <path d={cit.scaf} style={{ fill: 'none', stroke: 'var(--gm-scaf)', strokeWidth: 2, strokeLinecap: 'round' }} />
            <path d={cit.crane} style={{ fill: 'none', stroke: '#F59E0B', strokeWidth: 1.6, strokeLinecap: 'round' }} />
            <path d={cit.hook} style={{ fill: 'none', stroke: 'var(--gm-lamp-post)', strokeWidth: 1.2 }} />
            <path d={cit.pole} style={{ fill: 'none', stroke: 'var(--gm-lamp-post)', strokeWidth: 1.6 }} />
            <path className="flag" d={cit.flag} style={{ fill: 'var(--gm-gold)' }} />
          </svg>
        </div>
        {/* Табличка Цитадели — рядом с ней (двигается вместе с картой). Процент — в подсказке. */}
        <div aria-hidden="true" {...citTip} style={{
          position: 'absolute', left: 566, top: OY + 8, width: 172, boxSizing: 'border-box', padding: '8px 10px 9px', borderRadius: 14,
          border: '1px solid var(--gm-gold-line)', background: 'var(--gm-hud)', boxShadow: '0 10px 26px rgba(0,0,0,.3)', display: 'flex', flexDirection: 'column', gap: 5,
        }}>
          <b style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, lineHeight: '17px', fontWeight: 700 }}>
            <svg width="13" height="13" viewBox="0 0 24 24" style={{ color: 'var(--gm-gold-text)', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.flag} /></svg>Своя студия
          </b>
          <span style={{ display: 'block', height: 6, borderRadius: 3, background: 'var(--gm-track)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, data.citadelPct))}%`, borderRadius: 3, background: 'var(--gm-gold)' }} />
          </span>
        </div>

        {ents.map((e) => <Ent key={e.id}>{e.node}</Ent>)}

        <div aria-hidden="true" className="cloud" style={{ position: 'absolute', left: 0, top: OY + 150, width: SCENE_W, height: 90, pointerEvents: 'none' }}>
          <svg width="220" height="90" viewBox="0 0 220 90" style={{ display: 'block' }}><path d="M30 70 a26 26 0 0 1 20 -42 a34 34 0 0 1 64 -8 a28 28 0 0 1 50 14 a22 22 0 0 1 10 36 Z" style={{ fill: 'var(--gm-cloud)' }} /></svg>
        </div>
      </div>
      <span className="sr-only">
        В вашем городе {data.houses.length} {plural(data.houses.length, 'дом', 'дома', 'домов')}
        {gHouses.length ? `, домов целей: ${gHouses.length}` : ''}{owned.length ? `, купленных зданий: ${owned.length}` : ''}.
        Своя студия построена на {data.citadelPct}%.
      </span>
    </div>
  )
}

/** Обёртка без своей разметки — только чтобы у объекта был ключ. */
const Ent = ({ children }: { children: ReactNode }) => <>{children}</>

/** Украшение из сундука: большой фонтан или декор магазина по названию. До первой награды его нет совсем. */
function FxEnt({ x, y, art, label, all }: { x: number; y: number; art: string; label: string; all: string[] }) {
  const names = all.length > 1 ? `Из сундука дня: ${all.join(', ')}.` : 'Украшение из сундука дня.'
  return (
    <div {...tip([label, names])} role="img" aria-label={label} style={abs(x, y, 120, 80)}>
      {art !== 'fountain' && (
        <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: -40 }}>
          <ShopItemArt item={{ name: label, styleKey: art, kind: 'decor' }} size={120} />
        </span>
      )}
      {art === 'fountain' && <svg aria-hidden="true" width="120" height="80" viewBox="0 0 120 80" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
          <ellipse cx="60" cy="64" rx="54" ry="18" style={{ fill: 'var(--gm-tree-shadow)' }} />
          <path d="M12 56 A48 21 0 0 0 108 56 V63 A48 21 0 0 1 12 63 Z" style={{ fill: 'var(--gm-stone-d)' }} />
          <ellipse cx="60" cy="56" rx="48" ry="21" style={{ fill: 'var(--gm-stone)' }} />
          <ellipse cx="60" cy="55" rx="40" ry="16" style={{ fill: 'var(--gm-fx-water)' }} />
          <ellipse cx="52" cy="52" rx="15" ry="4.5" style={{ fill: '#FFFFFF', opacity: 0.2 }} />
          <rect x="55" y="26" width="10" height="28" style={{ fill: 'var(--gm-stone)' }} />
          <rect x="60" y="26" width="5" height="28" style={{ fill: 'var(--gm-stone-d)' }} />
          <path d="M44 26 A16 6 0 0 0 76 26 V29 A16 6 0 0 1 44 29 Z" style={{ fill: 'var(--gm-stone-d)' }} />
          <ellipse cx="60" cy="26" rx="16" ry="6" style={{ fill: 'var(--gm-stone)' }} />
          <ellipse cx="60" cy="25.5" rx="12" ry="4" style={{ fill: 'var(--gm-fx-water)' }} />
          <path className="water" d="M60 24 V6 M60 8 Q50 8 46 22 M60 8 Q70 8 74 22 M58 14 Q46 20 44 28 M62 14 Q74 20 76 28" style={{ fill: 'none', stroke: '#BFDBFE', strokeWidth: 2, strokeLinecap: 'round' }} />
          <path d="M22 50 a2 2 0 1 1 0.1 0 Z M98 50 a2 2 0 1 1 0.1 0 Z M34 66 a2 2 0 1 1 0.1 0 Z M86 66 a2 2 0 1 1 0.1 0 Z" style={{ fill: '#F9A8D4' }} />
        </svg>}
      <span aria-hidden="true" style={{
        position: 'absolute', left: '50%', top: 80, transform: 'translateX(-50%)', height: 22, padding: '0 9px', borderRadius: 999, background: 'var(--gm-plaque)',
        border: '1px solid var(--gm-line)', color: 'var(--gm-text)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
      }}>{label}</span>
    </div>
  )
}

export default memo(MyTownScene)
