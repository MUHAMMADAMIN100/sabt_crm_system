/**
 * «Мой город» сотрудника — сцена карты, перенос один в один из EmployeeTown.dc.html (компьютер)
 * и мини-городок из MobileEmployee.dc.html (телефон, MyTownMiniScene).
 *
 * Сцена — один слой фиксированного размера в координатах макета (SCENE_W × SCENE_H, MINI_W × MINI_H),
 * без своей прокрутки: двигает и масштабирует её внешний usePanZoom (MyTownDesignView).
 * На карте: дома-проекты по стадиям месяца (строится / готов / отстаёт / просрочен), стройки —
 * квесты дня рядом со своим домом (указ основателя — свиток), готовые квесты, свой дом
 * с «коммуналкой» (свет — ИИ, вода — Telegram, дым — смена, сад — без переработок), памятник —
 * звезда от основателя, место под украшение из сундука, нормы продаж — здания-цели (у продажников),
 * Цитадель на горизонте (только %), деревья, фонари, облако. Персонаж-строитель идёт от дома
 * к стройке главного хода и работает там.
 *
 * Нажатие на дом, свой дом или персонажа → onPick(kind, id, el): окошко над объектом открывает страница.
 */
import { memo, useMemo, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import Building from '@/components/game/art/BuildingArt'
import type { BuildingKind, House, MyGameView, QuestTask } from '@/types/game'
import ProjectHouse, { projectHouseArt } from '../../ProjectHouse'
import { OY, SCENE_H, SCENE_W, citadelArt, groundGeo, layoutTown, walkerRoute } from './meArt'
import { MINI_H, MINI_HOME_STAGE, MINI_W, miniHomeArt, miniLayout } from './meMiniArt'
import {
  DECO_NAMES, STAGE_RU, firstName, houseAria, houseColorAt, houseOfQuest, housePill, isDarkTheme, isSales, mainQuest,
  gameNorms, homeStage, plural, questTime, salesFloors, stateColor, taskLink, type PickFn, type PickKind,
} from './meLogic'
import { ICON, IC } from './meUi'
import { TIP, tip } from '@/lib/game/tips'
import '@/lib/game/motion.css'
import './me.css'

export { SCENE_W, SCENE_H, MINI_W, MINI_H }

export interface MyTownSceneProps {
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

// =====================================================================================
// Компьютер: EmployeeTown
// =====================================================================================

/** Раскладка сцены — одна для самой сцены и для «как было» с центром на своём доме (MyTownMap). */
export function sceneLayout(data: Pick<MyGameView, 'houses' | 'quests' | 'norms' | 'praise'>) {
  const houses = data.houses
  const qHouse: Record<string, House | null> = {}
  data.quests.forEach((q) => { qHouse[q.taskId] = houseOfQuest(q, houses) })
  const goals = gameNorms(data.norms).slice(0, 3)
  const lay = layoutTown({
    houses,
    sites: data.quests.map((q) => ({ id: q.taskId, houseId: qHouse[q.taskId]?.id ?? null, fromFounder: q.fromFounder })),
    hasStar: data.praise.length > 0,
    goals: goals.length,
  })
  return { lay, qHouse, goals }
}

/** Середина своего дома в координатах сцены (SCENE_W × SCENE_H): дом стоит в слое со сдвигом −OY. */
export function homeCenter(data: Pick<MyGameView, 'houses' | 'quests' | 'norms' | 'praise'>): { x: number; y: number } {
  const h = sceneLayout(data).lay.home
  return { x: h.X + 10, y: h.Y - 40 - OY }
}

function MyTownScene({ data, onPick, selected }: MyTownSceneProps) {
  const me = data.me
  const U = me.util
  const light = U.ai === true, water = U.tg === true, heat = U.shift === true, garden = U.rest !== false
  const night = isDarkTheme()
  const main = mainQuest(data)
  const name = firstName(me.name)

  const M = useMemo(() => {
    const houses = data.houses
    const { lay, qHouse, goals } = sceneLayout(data)
    const walls: Record<string, boolean> = {}
    houses.forEach((h) => { walls[h.id] = projectHouseArt(h).hasWalls })
    return { lay, qHouse, goals, walls, geo: groundGeo(), cit: citadelArt(data.citadelPct) }
  }, [data.houses, data.quests, data.norms, data.praise.length, data.citadelPct])
  const { lay, qHouse, goals, walls, geo, cit } = M

  const colorOf: Record<string, string> = {}
  data.houses.forEach((h, i) => { colorOf[h.id] = houseColorAt(i) })
  const busy = new Set(data.quests.filter((q) => !q.done && qHouse[q.taskId]).map((q) => qHouse[q.taskId]!.id))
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
    const nums = sales ? `Этаж ${sf.floors} из ${sf.max}` : `${h.done} из ${h.plan}`
    // Подсказка дома: имя, цифры месяца и чьи они (считает CRM).
    const houseTip = tip([h.name, `${nums} · ${h.stateText}. ${TIP['num.crm'][1]}`])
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
            <ProjectHouse house={h} color={color} light={light} busy={busy.has(h.id)} night={night} />
          </span>
          <button type="button" className="gm-hit" onClick={pick} aria-label={aria} aria-pressed={on} {...houseTip}
            style={{ left: 10, top: 20, width: 90, height: 128, borderRadius: 16 }} />
          <div aria-hidden="true" onClick={pick} {...houseTip}
            style={plaque(on ? 'var(--gm-ring)' : done ? 'var(--gm-gold-line)' : 'transparent', { left: -15, top: 148, width: 140, padding: '6px 8px 7px', gap: 3, cursor: 'pointer' })}>
            {pill && <span style={chip(pill[1], pill[2], { position: 'absolute', left: 8, top: -12, padding: '0 8px' })}>{pill[0]}</span>}
            {!sales && (h.level || 0) > 0 && (
              <span {...tip('level.house')} style={chip('var(--gm-card-2)', 'var(--gm-gold-text)', { position: 'absolute', right: 8, top: -12, border: '1px solid var(--gm-line)' })}>ур. {h.level}</span>
            )}
            <b className="gm-clamp2" style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>{h.name}</b>
            <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)', whiteSpace: 'nowrap' }}>
              <span {...tip('num.crm')} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4 }}><b style={{ color: 'var(--gm-text)', fontWeight: 700 }}>{sales ? sf.floors : h.done}</b>{sales ? ` из ${sf.max} этажей` : ` из ${h.plan}`}</span>
              <span style={{ marginLeft: 'auto', color: 'var(--gm-text)', fontWeight: 600 }}>{sales ? (h.funnel?.find((f) => f.now)?.name ?? '') : STAGE_RU[h.stage]}</span>
            </span>
            <span style={{ display: 'block', height: 5, borderRadius: 3, background: 'var(--gm-track)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, h.pct))}%`, borderRadius: 3, background: color }} />
            </span>
            <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: stateColor(h) }}>
              {sales ? (h.risk ? 'риск: ' + h.risk : h.stateText) : h.stateText}
            </span>
          </div>
        </div>
      ),
    })
  })

  // нормы продаж — здания-цели (у менеджеров продаж; у остальных норм нет)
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
        <div role="img" aria-label={`Норма месяца «${g.label}»: ${g.value} из ${g.target}`} {...tip(['Норма месяца', `«${g.label}»: ${g.value} из ${g.target}. ${TIP['num.crm'][1]}`])}
          style={abs(pos.X - 36, pos.Y - 58, 72, 72)}>
          <Building kind={kind} color={color} level={level} lit={light} late={false} ready={ready} night={night} smoke={false} size={72} />
          <div aria-hidden="true" style={plaque('transparent', { left: -34, top: 72, width: 140, padding: '9px 8px 6px', gap: 2 })}>
            <span style={chip('var(--gm-card-2)', 'var(--gm-text)', { position: 'absolute', left: 8, top: -11, padding: '0 8px 0 6px', gap: 4, border: '1px solid var(--gm-line)' })}>
              <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" style={{ color, fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.dot} /></svg>
              норма месяца
            </span>
            <b className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>{g.label}</b>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)', whiteSpace: 'nowrap' }}>
              <b style={{ color: 'var(--gm-text)' }}>{g.value}</b> из {g.target}
            </span>
            <span style={{ display: 'block', height: 4, borderRadius: 2, background: 'var(--gm-track)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: color }} />
            </span>
          </div>
        </div>
      ),
    })
  })

  // стройки = открытые квесты дня; готовые квесты — маленький готовый домик
  data.quests.forEach((q) => {
    const pos = lay.sites[q.taskId]
    if (!pos) return
    const H0 = qHouse[q.taskId]
    const color = H0 ? colorOf[H0.id] : '#94A3B8'
    if (q.done) {
      ents.push({ key: pos.x + pos.y, id: 'd' + q.taskId, node: <DoneSite x={pos.X - 50} y={pos.Y - 79} color={color} light={light} q={q} /> })
      return
    }
    ents.push({
      key: pos.x + pos.y, id: 's' + q.taskId, node: (
        <Site x={pos.X - 50} y={pos.Y - 79} color={color} q={q} isMain={!!main && main.taskId === q.taskId}
          house={H0} onPick={onPick} />
      ),
    })
  })

  // свой дом с «коммуналкой»
  const hm = lay.home
  const homeOn = isSel('home', 'home')
  const offs = (['ai', 'tg', 'shift', 'rest'] as const).filter((k) => U[k] === false)
  const allOn = offs.length === 0
  const homeAria = `Мой дом, уровень ${me.level.level}: ` + [
    U.ai == null ? 'свет: не сегодня' : U.ai ? 'свет — ИИ-помощник подключён' : 'свет — окна тёмные',
    U.tg == null ? 'вода: не сегодня' : U.tg ? 'вода — Telegram привязан' : 'вода — колодец пересох',
    U.shift == null ? 'тепло: не сегодня' : U.shift ? 'тепло — смена сегодня открыта' : 'тепло — труба холодная',
    U.rest == null ? 'сад: не сегодня' : U.rest ? 'сад — без переработок' : 'сад завял' + (U.weekHours ? ` (${U.weekHours} ч за неделю)` : ''),
  ].join(', ')
  ents.push({
    key: hm.x + hm.y, id: 'home', node: (
      <HomeEnt x={hm.X - 70} y={hm.Y - 92} level={me.level.level} roof={me.look.shirt || '#60A5FA'} light={light} water={water} heat={heat} garden={garden}
        hours={!garden && U.weekHours ? U.weekHours : null} summary={allOn ? 'всё подключено' : U.summary} allOn={allOn}
        on={homeOn} aria={homeAria} onPick={onPick} />
    ),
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

  // место для украшения из сундука
  const fx = lay.fx
  const built = data.decorations.length > 0 || data.chestOpened
  const decoName = data.decorations.length ? (DECO_NAMES[data.decorations[0]] ?? data.decorations[0]) : 'Фонтан'
  // До первой награды места под украшение нет: пустая площадь без заглушек (сезон с нуля, 05.12.2026).
  if (built) ents.push({ key: fx.x + fx.y, id: 'fx', node: <FxEnt x={fx.X - 60} y={fx.Y - 58} label={decoName} /> })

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

  // ---------- персонаж-строитель: от дома-проекта к стройке главного хода ----------
  const target = main ? lay.sites[main.taskId] ?? null : null
  const route = walkerRoute(lay, data.houses, target)
  const vars: Record<string, string> = {}
  route.pts.forEach((p, i) => { vars['--gm-x' + i] = (p.X - 20) + 'px'; vars['--gm-y' + i] = (p.Y - 73) + 'px' })
  const crm = me.crm
  const lateNow = crm?.mood === 'late'
  const npcAria = `${name}${main ? '. Сейчас: ' + main.title : '. Все задачи сделаны'}${lateNow ? `. Сегодня опоздание ${crm?.lateMin ?? 0} мин` : ''}`
  const citTip = tip(['Цитадель', `Готово ${data.citadelPct}%. ${TIP['level.citadel'][1]}`])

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
        {/* Табличка Цитадели — рядом с ней, как в макете (двигается вместе с картой). */}
        <div aria-hidden="true" {...citTip} style={{
          position: 'absolute', left: 566, top: OY + 8, width: 172, boxSizing: 'border-box', padding: '8px 10px 9px', borderRadius: 14,
          border: '1px solid var(--gm-gold-line)', background: 'var(--gm-hud)', boxShadow: '0 10px 26px rgba(0,0,0,.3)', display: 'flex', flexDirection: 'column', gap: 3,
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, lineHeight: '16px', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--gm-gold-text)' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.flag} /></svg>наша общая цель
          </span>
          <b style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>Цитадель «Своя студия»</b>
          <span style={{ fontSize: 12, lineHeight: '16px' }}>Строим студию: готово {data.citadelPct}%</span>
          <span style={{ display: 'block', height: 6, borderRadius: 3, background: 'var(--gm-track)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, data.citadelPct))}%`, borderRadius: 3, background: 'var(--gm-gold)' }} />
          </span>
          <span {...tip('bricks')} style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>ваш вклад за неделю: {data.bricksWeek} {plural(data.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}</span>
        </div>

        {ents.map((e) => <Ent key={e.id}>{e.node}</Ent>)}

        {/* Персонаж: идёт по дороге (шаги), у стройки — работает (вещь в руках). */}
        <div data-gm-obj="" className="gm-route" style={{ position: 'absolute', left: 0, top: 0, width: 40, height: 76, pointerEvents: 'none', ...vars } as CSSProperties}>
          <span aria-hidden="true" style={{ position: 'absolute', left: 5, bottom: 0, width: 30, height: 12, borderRadius: '50%', background: 'var(--gm-tree-shadow)' }} />
          <span aria-hidden="true" className="gm-walking" style={{ position: 'absolute', left: 3, bottom: 3, display: 'block' }}><Npc look={me.look} size={44} walk label={name} /></span>
          <span aria-hidden="true" className="gm-working" style={{ position: 'absolute', left: 3, bottom: 3, display: 'block' }}><Npc look={me.look} size={44} act label={name} /></span>
          <button type="button" onClick={(e) => onPick('npc', me.id, objEl(e))} aria-label={npcAria} {...tip([name, main ? `Сейчас: ${main.title}` : 'Все задачи сделаны'])}
            aria-pressed={isSel('npc', me.id)}
            style={{
              pointerEvents: 'auto', cursor: 'pointer', position: 'absolute', left: '50%', bottom: 50, transform: 'translateX(-50%)', height: 22, padding: '0 8px', border: 0,
              borderRadius: 999, background: 'var(--gm-bubble)', color: 'var(--gm-bubble-ink)', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700,
              whiteSpace: 'nowrap', boxShadow: '0 3px 8px rgba(0,0,0,.28)',
            }}>
            {name}
            {lateNow && (
              <span style={chip('var(--gm-late)', 'var(--gm-late-ink)', { height: 16, padding: '0 5px 0 3px', gap: 2 })}>
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.8, strokeLinecap: 'round' }}><path d={ICON.clock} /></svg>
                +{crm?.lateMin ?? 0} мин
              </span>
            )}
          </button>
        </div>

        <div aria-hidden="true" className="cloud" style={{ position: 'absolute', left: 0, top: OY + 150, width: SCENE_W, height: 90, pointerEvents: 'none' }}>
          <svg width="220" height="90" viewBox="0 0 220 90" style={{ display: 'block' }}><path d="M30 70 a26 26 0 0 1 20 -42 a34 34 0 0 1 64 -8 a28 28 0 0 1 50 14 a22 22 0 0 1 10 36 Z" style={{ fill: 'var(--gm-cloud)' }} /></svg>
        </div>
      </div>
      <span className="sr-only">
        В вашем городе {data.houses.length} {plural(data.houses.length, 'дом', 'дома', 'домов')}; строек сегодня: {data.quests.filter((q) => !q.done).length};
        свой дом: {allOn ? 'всё подключено' : U.summary}; Цитадель построена на {data.citadelPct}%.
      </span>
    </div>
  )
}

/** Обёртка без своей разметки — только чтобы у объекта был ключ. */
const Ent = ({ children }: { children: ReactNode }) => <>{children}</>

/** Стройка — открытый квест дня (кран для больших и главного хода, свиток — указ основателя). */
function Site({ x, y, color, q, isMain, house, onPick }: {
  x: number; y: number; color: string; q: QuestTask; isMain: boolean; house: House | null; onPick: PickFn
}) {
  const crane = isMain || q.xp >= 20
  const time = (q.late ? '! ' : '') + questTime(q)
  const aria = `Стройка «${q.title}»: ${questTime(q)}, +${q.xp} опыта${q.late ? ', просрочена' : ''}${q.fromFounder ? ', указ основателя' : ''}${isMain ? ', главный ход' : ''}`
  const border = isMain ? 'var(--gm-gold-line)' : q.late ? 'var(--gm-late)' : 'transparent'
  const body = (
    <>
      <b className="gm-clamp2" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>{q.title}</b>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={chip(q.late ? 'var(--gm-late)' : 'var(--gm-card-2)', q.late ? 'var(--gm-late-ink)' : 'var(--gm-text)', { padding: '0 7px 0 5px', gap: 3 })}>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.6, strokeLinecap: 'round' }}><path d={ICON.clock} /></svg>{time}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 700, color: 'var(--gm-gold-text)' }}>+{q.xp}</span>
      </span>
    </>
  )
  const plq = plaque(border, { left: -18, top: 93, width: 136, padding: '5px 8px 6px', gap: 4, cursor: 'pointer', color: 'var(--gm-text)' })
  const siteTip = tip([isMain ? 'Главный ход' : q.fromFounder ? 'Указ основателя' : 'Стройка дня', `${q.title}. Закроете в срок — опыт и монеты.`])
  return (
    <div data-gm-obj="" style={abs(x, y, 100, 100)}>
      {isMain && (
        <span aria-hidden="true" className="gm-sel-pulse" style={abs(4, 58, 92, 44, { boxSizing: 'border-box', borderRadius: '50%', border: '2.5px dashed var(--gm-gold)' })} />
      )}
      <svg aria-hidden="true" width="100" height="100" viewBox="0 0 112 112" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <ellipse cx="56" cy="92" rx="50" ry="19" style={{ fill: 'var(--gm-tree-shadow)' }} />
        <polygon points="12,88 56,66 100,88 56,110" style={{ fill: 'var(--gm-plot)', stroke: 'var(--gm-plot-edge)', strokeWidth: 1.5, strokeDasharray: '4 3' }} />
        <path d="M56 70 V24 M20 44 L56 26 L92 44" style={{ fill: 'none', stroke: 'var(--gm-scaf)', strokeWidth: 2, strokeLinecap: 'round' }} />
        <polygon points="26,86 56,71 56,43 26,58" fill={color} />
        <polygon points="26,86 56,71 56,43 26,58" style={{ fill: '#000000', opacity: 0.42 }} />
        <polygon points="56,71 86,86 86,58 56,43" fill={color} />
        <polygon points="56,71 86,86 86,58 56,43" style={{ fill: '#000000', opacity: 0.28 }} />
        <polygon points="26,86 56,71 86,86 56,101" style={{ fill: 'var(--gm-stone-d)' }} />
        <polygon points="26,86 56,101 56,83 26,68" fill={color} />
        <polygon points="56,101 86,86 86,68 56,83" fill={color} />
        <polygon points="56,101 86,86 86,68 56,83" style={{ fill: '#000000', opacity: 0.2 }} />
        <path d="M26 68 L56 83 L86 68" style={{ fill: 'none', stroke: '#FFFFFF', strokeOpacity: 0.3, strokeWidth: 1 }} />
        <path d="M20 90 V40 M56 108 V50 M92 90 V40 M18 72 L56 91 L94 72 M18 54 L56 73 L94 54 M20 88 L56 73 M56 106 L92 54" style={{ fill: 'none', stroke: 'var(--gm-scaf)', strokeWidth: 2.2, strokeLinecap: 'round' }} />
        <polygon points="30,101 38,97 46,101 38,105" fill={color} />
        <polygon points="30,101 38,105 38,109 30,105" fill={color} />
        <polygon points="38,105 46,101 46,105 38,109" fill={color} />
        <path d="M30 101 L38 105 L38 109 L30 105 Z M38 105 L46 101 L46 105 L38 109 Z" style={{ fill: '#000000', opacity: 0.3 }} />
        <path d="M56 50 V32" style={{ fill: 'none', stroke: 'var(--gm-lamp-post)', strokeWidth: 1.5 }} />
        <path d="M56 32 L68 36 L56 40 Z" style={{ fill: q.late ? 'var(--gm-late)' : color }} />
        {crane && (
          <>
            <path d="M18 92 V8 M22 92 V8 M18 84 L22 78 M18 70 L22 64 M18 56 L22 50 M18 42 L22 36 M18 28 L22 22 M18 15 L22 10" style={{ fill: 'none', stroke: '#F59E0B', strokeWidth: 1.6, strokeLinecap: 'round' }} />
            <g className="crane" style={{ transformBox: 'view-box', transformOrigin: '20px 10px' }}>
              <path d="M8 8 H96 M20 12 H90 M26 8 L30 12 M40 8 L44 12 M54 8 L58 12 M68 8 L72 12 M82 8 L86 12" style={{ fill: 'none', stroke: '#F59E0B', strokeWidth: 1.6, strokeLinecap: 'round' }} />
              <path d="M5 8 h8 v7 h-8 Z" style={{ fill: '#F59E0B' }} />
              <path d="M74 12 V40" style={{ fill: 'none', stroke: 'var(--gm-lamp-post)', strokeWidth: 1.2 }} />
              <path d="M69 40 h10 v8 h-10 Z" fill={color} />
            </g>
          </>
        )}
      </svg>
      {q.fromFounder && (
        <div aria-hidden="true" style={{ position: 'absolute', left: '50%', top: -50, transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1, pointerEvents: 'none' }}>
          {/* Свечение — прозрачный круг вместо filter: drop-shadow. */}
          <svg width="40" height="26" viewBox="0 0 40 26" style={{ display: 'block', overflow: 'visible' }}>
            <ellipse cx="20" cy="13" rx="24" ry="16" style={{ fill: 'rgba(251,191,36,.18)' }} />
            <path d="M7 4 h26 a3 3 0 0 1 0 6 h-1 v10 a3 3 0 0 1 -3 3 h-22 a3 3 0 0 1 0 -6 h1 v-10 a3 3 0 0 1 -1 -3 Z" style={{ fill: '#FCD34D', stroke: '#B45309', strokeWidth: 1.4, strokeLinejoin: 'round' }} />
            <path d="M13 11 h14 M13 15 h10" style={{ fill: 'none', stroke: '#92400E', strokeWidth: 1.6, strokeLinecap: 'round' }} />
            <circle cx="31" cy="20" r="3.4" style={{ fill: '#DC2626' }} />
          </svg>
          <span style={chip('var(--gm-gold)', 'var(--gm-gold-btn-ink)', { padding: '0 8px' })}>Указ основателя</span>
        </div>
      )}
      {house ? (
        <>
          <button type="button" className="gm-hit" onClick={(e) => onPick('house', house.id, objEl(e))} aria-label={`${aria}. Дом «${house.name}»`} {...siteTip}
            style={{ left: 8, top: 18, width: 84, height: 82, borderRadius: 14 }} />
          <div aria-hidden="true" onClick={(e) => onPick('house', house.id, objEl(e))} {...siteTip} style={plq}>{body}</div>
        </>
      ) : (
        <Link to={taskLink(q.taskId)} aria-label={`${aria}. Открыть задачу в CRM`} {...siteTip} style={plq}>{body}</Link>
      )}
    </div>
  )
}

/** Готовый квест — маленький готовый домик «Готово · +N». */
function DoneSite({ x, y, color, light, q }: { x: number; y: number; color: string; light: boolean; q: QuestTask }) {
  return (
    <div {...tip(['Готово', `${q.title}. Опыт: +${q.xp}.`])} style={abs(x, y, 100, 100)}>
      <span aria-hidden="true" style={abs(-20, 50, 140, 70, { borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-warm), transparent)' })} />
      <svg role="img" aria-label={`Готово: ${q.title}, +${q.xp} опыта`} width="100" height="100" viewBox="0 0 112 112" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <ellipse cx="56" cy="92" rx="38" ry="14" style={{ fill: 'var(--gm-tree-shadow)' }} />
        <polygon points="20,88 56,70 92,88 56,106" style={{ fill: 'var(--gm-lot)' }} />
        <polygon points="30,88 56,101 56,77 30,64" style={{ fill: 'var(--gm-house-l)' }} />
        <polygon points="56,101 82,88 82,64 56,77" style={{ fill: 'var(--gm-house-r)' }} />
        <polygon points="36,77 45,81.5 45,73.5 36,69" style={{ fill: light ? 'var(--gm-win-on)' : 'var(--gm-win-off)' }} />
        <polygon points="72,93 78,90 78,79 72,82" style={{ fill: '#3A2E24' }} />
        <polygon points="26,66 56,81 56,40" fill={color} />
        <polygon points="56,81 86,66 56,40" fill={color} />
        <polygon points="56,81 86,66 56,40" style={{ fill: '#000000', opacity: 0.26 }} />
        <path d="M56 40 V28" style={{ fill: 'none', stroke: 'var(--gm-lamp-post)', strokeWidth: 1.4 }} />
        <path d="M56 28 l10 3.5 l-10 3.5 Z" style={{ fill: 'var(--gm-ok)' }} />
      </svg>
      <span aria-hidden="true" style={{
        position: 'absolute', left: '50%', top: 92, transform: 'translateX(-50%)', height: 22, padding: '0 9px 0 6px', borderRadius: 999, background: 'var(--gm-plaque)',
        border: '1.5px solid var(--gm-ok)', color: 'var(--gm-text)', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', boxShadow: '0 4px 10px rgba(0,0,0,.2)',
      }}>
        <svg width="13" height="13" viewBox="0 0 24 24" style={{ color: 'var(--gm-ok)', fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.check} /></svg>
        Готово · +{q.xp}
      </span>
    </div>
  )
}

/** Свой дом с «коммуналкой» (коробка 160×120): окна, дым из трубы, колодец, сад. */
function HomeEnt({ x, y, level, roof, light, water, heat, garden, hours, summary, allOn, on, aria, onPick }: {
  x: number; y: number; level: number; roof: string; light: boolean; water: boolean; heat: boolean; garden: boolean; hours: number | null
  summary: string; allOn: boolean; on: boolean; aria: string; onPick: PickFn
}) {
  const pick = (e: MouseEvent<HTMLElement>) => onPick('home', 'home', objEl(e))
  // Дом растёт с уровнем игрока: 1 — фундамент, 2 — стены без крыши, 3+ — дом, 5+ — флаг на крыше.
  const stage = homeStage(level)
  return (
    <div data-gm-obj="" style={abs(x, y, 160, 120)}>
      <span aria-hidden="true" style={abs(4, 50, 150, 80, { borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-warm), transparent)', opacity: light ? 0.4 : 0 })} />
      <svg aria-hidden="true" width="160" height="120" viewBox="0 0 160 120" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <ellipse cx="74" cy="98" rx="70" ry="22" style={{ fill: 'var(--gm-tree-shadow)' }} />
        <polygon points="14,92 72,64 130,92 72,120" style={{ fill: 'var(--gm-lot)' }} />
        <polygon points="20,98 38,89 58,99 40,108" style={{ fill: garden ? 'var(--gm-leaf-dark)' : 'var(--gm-soil)' }} />
        <path d="M28 96 a5 5 0 1 1 0.1 0 Z M39 92 a6 6 0 1 1 0.1 0 Z M49 98 a5 5 0 1 1 0.1 0 Z M36 101 a4 4 0 1 1 0.1 0 Z" style={{ fill: garden ? 'var(--gm-leaf)' : 'var(--gm-dry)' }} />
        {garden
          ? <path d="M29 92 a1.8 1.8 0 1 1 0.1 0 Z M41 88 a1.8 1.8 0 1 1 0.1 0 Z M50 94 a1.8 1.8 0 1 1 0.1 0 Z M35 99 a1.6 1.6 0 1 1 0.1 0 Z" style={{ fill: '#F9A8D4' }} />
          : <path d="M27 100 l-2 -8 M33 98 l1 -9 M41 101 l2 -8 M47 99 l3 -7 M52 102 l1 -6" style={{ fill: 'none', stroke: 'var(--gm-dry-2)', strokeWidth: 1.6, strokeLinecap: 'round' }} />}
        {stage === 1 ? (
          <>
            <polygon points="44,88 74,103 74,98 44,83" style={{ fill: 'var(--gm-stone)' }} />
            <polygon points="74,103 104,88 104,83 74,98" style={{ fill: 'var(--gm-stone-d)' }} />
            <polygon points="44,83 74,98 104,83 74,68" style={{ fill: 'var(--gm-stone-t)' }} />
          </>
        ) : (
          <>
            <polygon points="48,86 74,99 74,75 48,62" style={{ fill: 'var(--gm-house-l)' }} />
            <polygon points="74,99 100,86 100,62 74,75" style={{ fill: 'var(--gm-house-r)' }} />
            <path className={light ? 'win-flicker' : undefined} d="M53 82.5 L60 86 L60 77 L53 73.5 Z M64 88 L70 91 L70 82 L64 79 Z M90 85 L96 82 L96 74 L90 77 Z" style={{ fill: light ? 'var(--gm-win-on)' : 'var(--gm-win-off)' }} />
            <polygon points="80,96 86,93 86,81 80,84" style={{ fill: '#3A2E24' }} />
          </>
        )}
        {stage === 2 && <polygon points="48,62 74,75 100,62 74,49" style={{ fill: 'var(--gm-stone-t)' }} />}
        {stage === 3 && (
          <>
            <polygon points="44,64 74,79 74,34" fill={roof} />
            <polygon points="74,79 104,64 74,34" fill={roof} />
            <polygon points="74,79 104,64 74,34" style={{ fill: '#000000', opacity: 0.26 }} />
            <polygon points="88,55 94,52 94,40 88,43" style={{ fill: 'var(--gm-house-r)' }} />
          </>
        )}
        {stage === 3 && level >= 5 && (
          <path d="M74 35 V16 M74 16 L86 20 L74 24 Z" style={{ fill: roof, stroke: 'var(--gm-lamp-post)', strokeWidth: 1.4, strokeLinejoin: 'round' }} />
        )}
        {stage === 3 && heat && (
          <>
            <path className="smoke" d="M91 36 a4 4 0 1 1 0.1 0 Z" style={{ fill: 'var(--gm-smoke)' }} />
            <path className="smoke smoke-2" d="M93 34 a4.5 4.5 0 1 1 0.1 0 Z" style={{ fill: 'var(--gm-smoke)' }} />
            <path className="smoke smoke-3" d="M90 35 a4 4 0 1 1 0.1 0 Z" style={{ fill: 'var(--gm-smoke)' }} />
          </>
        )}
        <path d="M114 80 V100 M134 80 V100" style={{ fill: 'none', stroke: 'var(--gm-trunk)', strokeWidth: 2.2 }} />
        <path d="M108 82 L124 71 L140 82 Z" fill={roof} />
        <path d="M112 101 a12 6 0 0 0 24 0 v5 a12 6 0 0 1 -24 0 Z" style={{ fill: 'var(--gm-stone-d)' }} />
        <ellipse cx="124" cy="101" rx="12" ry="6" style={{ fill: 'var(--gm-stone)' }} />
        <ellipse className={water ? 'water' : undefined} cx="124" cy="101" rx="8.5" ry="3.8" style={{ fill: water ? 'var(--gm-fx-water)' : 'var(--gm-soil)' }} />
        {!water && <path d="M119 100 l3 1.5 l2.5 -1.5 l3 1.5" style={{ fill: 'none', stroke: 'var(--gm-dry)', strokeWidth: 1.2, strokeLinecap: 'round' }} />}
        <path d="M124 82 V92 M121 92 h6 v4 h-6 Z" style={{ fill: 'none', stroke: 'var(--gm-lamp-post)', strokeWidth: 1.2 }} />
      </svg>
      {hours != null && (
        <span aria-hidden="true" {...tip(['Сад завял', `${hours} ч за неделю. ${TIP['util.rest'][1]}`])}
          style={chip('var(--gm-plaque)', 'var(--gm-gold-text)', { position: 'absolute', left: 4, top: 66, border: '1px solid var(--gm-gold-line)' })}>{hours} ч</span>
      )}
      <button type="button" className="gm-hit" onClick={pick} aria-label={aria} aria-pressed={on} {...tip(['Мой дом', `${summary}. ${TIP.utils[1]}`])}
        style={{ left: 14, top: 30, width: 130, height: 90, borderRadius: 18 }} />
      <div aria-hidden="true" onClick={pick} {...tip('utils')} style={plaque(on ? 'var(--gm-ring)' : 'transparent', { left: 2, top: 118, width: 136, padding: '5px 8px 6px', gap: 1, cursor: 'pointer' })}>
        <b style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, lineHeight: '17px', fontWeight: 700 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={ICON.home} /></svg>Мой дом
        </b>
        <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: allOn ? 'var(--gm-ok)' : 'var(--gm-gold-text)' }}>{summary}</span>
        {/* Значки оснащения: горит — есть, тёмный — нет; что это — в подсказке у каждого. */}
        <span style={{ display: 'flex', gap: 6, marginTop: 3 }}>
          {([['util.ai', light, ICON.bulb, '#FBBF24'], ['util.tg', water, ICON.drop, '#60A5FA'], ['util.shift', heat, ICON.heat, '#FB923C'], ['util.rest', garden, ICON.leaf, '#4ADE80']] as const).map(([k, v, d, c]) => (
            <span key={k} {...tip([TIP[k][0], `${v ? 'Есть' : 'Нет'}. ${TIP[k][1]}`])}
              style={{ width: 22, height: 22, borderRadius: 7, background: 'var(--gm-card-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" style={{ fill: 'none', stroke: v ? c : 'var(--gm-muted)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: v ? 1 : 0.6 }}><path d={d} /></svg>
            </span>
          ))}
        </span>
      </div>
    </div>
  )
}

/** Украшение из сундука (фонтан). До первой награды его нет совсем. */
function FxEnt({ x, y, label }: { x: number; y: number; label: string }) {
  return (
    <div {...tip([label, 'Украшение из сундука дня.'])} style={abs(x, y, 120, 80)}>
      <svg role="img" aria-label={label} width="120" height="80" viewBox="0 0 120 80" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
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
        </svg>
      <span aria-hidden="true" style={{
        position: 'absolute', left: '50%', top: 80, transform: 'translateX(-50%)', height: 22, padding: '0 9px', borderRadius: 999, background: 'var(--gm-plaque)',
        border: '1px solid var(--gm-line)', color: 'var(--gm-text)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
      }}>{label}</span>
    </div>
  )
}

export default memo(MyTownScene)

// =====================================================================================
// Телефон: MobileEmployee — мини-городок 356×250
// =====================================================================================

const PLATE_TONE = {
  late: { icon: IC.clock, ic: 'var(--gm-late)', line: 'var(--gm-late-line)' },
  risk: { icon: IC.flag, ic: 'var(--gm-risk)', line: 'var(--gm-line)' },
  new: { icon: IC.sparkle, ic: 'var(--gm-new)', line: 'var(--gm-line)' },
  ok: { icon: IC.check, ic: 'var(--gm-ok)', line: 'var(--gm-line)' },
  slow: { icon: IC.clock, ic: 'var(--gm-gold-text)', line: 'var(--gm-line)' },
} as const

function MiniScene({ data, onPick, selected }: MyTownSceneProps) {
  const me = data.me
  const light = me.util.ai === true
  const dark = isDarkTheme()
  const name = firstName(me.name)
  const late = me.crm?.mood === 'late'
  const main = mainQuest(data)
  const atHouseId = useMemo(() => {
    const houses = data.houses
    let h = main ? houseOfQuest(main, houses) : null
    if (!h) for (const q of data.quests) { if (!q.done) { h = houseOfQuest(q, houses); if (h) break } }
    if (!h) h = houses.find((x) => x.state === 'late') ?? null
    return h ? h.id : null
  }, [data.houses, data.quests, main])
  const L = useMemo(() => miniLayout({
    houses: data.houses, light, dark, atHouseId, fountain: data.chestOpened || data.decorations.length > 0, late,
    captionW: 7 * name.length + 14,
  }), [data.houses, light, dark, atHouseId, data.chestOpened, data.decorations.length, late, name])
  const HS = L.HS
  const isSel = (kind: PickKind, id: string) => !!selected && selected.kind === kind && selected.id === id

  return (
    <div className="gm-scene" style={{ width: MINI_W, height: MINI_H }}>
      <svg aria-hidden="true" width={MINI_W} height={MINI_H} viewBox={`0 0 ${MINI_W} ${MINI_H}`} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
        <path d={L.geo.cliff} style={{ fill: 'var(--gm-cliff)' }} />
        <path d={L.geo.ground} style={{ fill: 'var(--gm-ground)', stroke: 'var(--gm-edge-hi)', strokeWidth: 1.5, strokeLinejoin: 'round' }} />
        <path d={L.geo.grid} style={{ fill: 'none', stroke: 'var(--gm-tile)', strokeWidth: 1 }} />
        <path d={L.geo.plaza} style={{ fill: 'var(--gm-ground-2)', stroke: 'var(--gm-zone-line)', strokeWidth: 1, strokeDasharray: '4 3' }} />
        <path d={L.geo.road} style={{ fill: 'none', stroke: 'var(--gm-curb)', strokeWidth: L.geo.rw1, strokeLinecap: 'round' }} />
        <path d={L.geo.road} style={{ fill: 'none', stroke: 'var(--gm-road)', strokeWidth: L.geo.rw2, strokeLinecap: 'round' }} />
        <path d={L.geo.road} style={{ fill: 'none', stroke: 'var(--gm-road-line)', strokeWidth: 1.2, strokeDasharray: '4 6', strokeLinecap: 'round' }} />
      </svg>
      {L.pools.map((o, i) => (
        <span key={'p' + i} aria-hidden="true" style={abs(o.x, o.y, o.w, o.h, { borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-pool), transparent)' })} />
      ))}
      {L.sprites.map((p) => {
        if (p.t === 'h') {
          const a = p.a
          const on = isSel('house', p.h.id)
          return (
            <span key={p.key} data-gm-obj="" style={abs(p.left, p.top, HS, HS)}>
              {on && <span aria-hidden="true" className="gm-sel-pulse" style={abs(HS * 0.1, HS * 0.62, HS * 0.8, HS * 0.36, { boxSizing: 'border-box', borderRadius: '50%', border: '2px solid var(--gm-ring)' })} />}
              <svg aria-hidden="true" width={HS} height={HS} viewBox="0 0 120 120" style={{ display: 'block', overflow: 'visible' }}>
                <path d={a.plot} style={{ fill: 'var(--gm-ground-2)', stroke: 'var(--gm-zone-line)', strokeWidth: 1.3, strokeDasharray: '4 3' }} />
                <path d={a.pit} style={{ fill: 'var(--gm-pit)' }} />
                <path d={a.pitL} style={{ fill: 'var(--gm-pit-l)' }} />
                <path d={a.pitR} style={{ fill: 'var(--gm-pit-r)' }} />
                <path d={a.dirt} style={{ fill: 'var(--gm-dirt)' }} />
                <path d={a.slabL} style={{ fill: 'var(--gm-stone-l)' }} />
                <path d={a.slabR} style={{ fill: 'var(--gm-stone-r)' }} />
                <path d={a.slabT} style={{ fill: 'var(--gm-stone-t)' }} />
                <path d={a.wL} style={{ fill: 'var(--gm-wall-l)' }} />
                <path d={a.wR} style={{ fill: 'var(--gm-wall-r)' }} />
                <path d={a.wT} style={{ fill: 'var(--gm-site-top)' }} />
                <path d={a.win} style={{ fill: 'none', stroke: '#FCD34D', strokeWidth: 4, strokeLinejoin: 'round', opacity: a.haloOp }} />
                <path d={a.win} style={{ fill: a.winFill }} />
                <path d={a.roofA} style={{ fill: a.cA }} />
                <path d={a.roofB} style={{ fill: a.cB }} />
                <path d={a.ghostFill} style={{ fill: 'var(--gm-ghost-fill)' }} />
                <path d={a.ghost} style={{ fill: 'none', stroke: 'var(--gm-ghost)', strokeWidth: 1.4, strokeDasharray: '3 2.6', strokeLinejoin: 'round' }} />
                <path d={a.wood} style={{ fill: 'none', stroke: 'var(--gm-wood)', strokeWidth: 1.6, strokeLinecap: 'round' }} />
                <path d={a.ink} style={{ fill: 'none', stroke: 'var(--gm-pole)', strokeWidth: 1.3, strokeLinecap: 'round' }} />
                <circle cx={a.lampX} cy={a.lampY} r={a.glowR} style={{ fill: 'var(--gm-lamp-glow)', opacity: 0.5 }} />
                <path d={a.craneThin} style={{ fill: 'none', stroke: 'var(--gm-crane)', strokeWidth: 0.9, strokeLinejoin: 'round' }} />
                <path d={a.crane} style={{ fill: 'none', stroke: 'var(--gm-crane)', strokeWidth: 2, strokeLinecap: 'round' }} />
                <g className={a.craneCls || undefined} style={{ transformBox: 'view-box', transformOrigin: `${a.lampX}px ${a.jibY}px`, animationDelay: a.craneDelay }}>
                  <path d={a.jib} style={{ fill: 'none', stroke: 'var(--gm-crane)', strokeWidth: 2, strokeLinecap: 'round' }} />
                  <path d={a.hook} style={{ fill: 'none', stroke: 'var(--gm-crane)', strokeWidth: 0.9 }} />
                  <path d={a.cw} style={{ fill: 'var(--gm-crane-dark)' }} />
                  <path d={a.load} style={{ fill: a.cA }} />
                </g>
                <circle cx={a.lampX} cy={a.lampY} r={a.lampR} style={{ fill: 'var(--gm-lamp)' }} />
                <path d={a.flagLate} style={{ fill: 'var(--gm-late)' }} />
                <path d={a.flagRisk} style={{ fill: 'var(--gm-risk)' }} />
                <path d={a.flagNew} style={{ fill: 'var(--gm-new)' }} />
                <path d={a.flagTop} style={{ fill: a.cA }} />
              </svg>
              <button type="button" className="gm-hit" onClick={(e) => onPick('house', p.h.id, objEl(e))} aria-label={houseAria(p.h)} aria-pressed={on} {...tip([p.h.name, `${isSales(p.h) ? `Этаж ${salesFloors(p.h).floors} из ${salesFloors(p.h).max}` : `${p.h.done} из ${p.h.plan}`} · ${p.h.stateText}. ${TIP['num.crm'][1]}`])}
                style={{ left: p.box.x - p.left, top: p.box.y - p.top, width: p.box.w, height: p.box.h, borderRadius: 10 }} />
            </span>
          )
        }
        if (p.t === 'tree') {
          return (
            <span key={p.key} aria-hidden="true" style={abs(p.left, p.top, p.w, p.h)}>
              <span style={{ position: 'absolute', left: '50%', bottom: -3, width: '70%', height: 7, transform: 'translateX(-50%)', borderRadius: '50%', background: 'rgba(0,0,0,.25)' }} />
              <span style={{ position: 'absolute', left: '50%', bottom: 0, width: 3, height: '30%', transform: 'translateX(-50%)', borderRadius: 1, background: 'var(--gm-pole)' }} />
              <span style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '78%', borderRadius: '50% 50% 46% 46%', background: 'radial-gradient(circle at 36% 30%, var(--gm-tree-top) 0 44%, var(--gm-tree) 82%)' }} />
            </span>
          )
        }
        if (p.t === 'lamp') {
          return (
            <span key={p.key} aria-hidden="true" style={abs(p.left, p.top, 8, 22)}>
              <span style={{ position: 'absolute', left: 3, top: 6, width: 2, height: 16, borderRadius: 1, background: 'var(--gm-pole)' }} />
              <span className={p.halo ? 'lamp-halo' : undefined} style={{ position: 'absolute', left: -6, top: -6, width: 20, height: 20, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gm-lamp-glow), transparent)', animationDelay: p.delay }} />
              <span style={{ position: 'absolute', left: 0, top: 0, width: 8, height: 8, borderRadius: '50%', background: 'var(--gm-lamp)' }} />
            </span>
          )
        }
        if (p.t === 'fx') {
          return (
            <span key={p.key} aria-hidden="true" className="gm-appear" style={abs(p.left, p.top, p.w, p.h, { display: 'block' })}>
              <svg width={p.w} height={p.h} viewBox="0 0 40 36" style={{ display: 'block', overflow: 'visible' }}>
                <ellipse cx="20" cy="29" rx="17" ry="6.5" fill="#000000" opacity={0.25} />
                <path d="M3 26 v3 a17 7.5 0 0 0 34 0 v-3 Z" style={{ fill: 'var(--gm-stone-r)' }} />
                <ellipse cx="20" cy="26" rx="17" ry="7.5" style={{ fill: 'var(--gm-stone-l)' }} />
                <ellipse cx="20" cy="26" rx="13.5" ry="5.6" style={{ fill: 'var(--gm-water-hi)' }} />
                <rect x="18.4" y="13" width="3.2" height="13" style={{ fill: 'var(--gm-stone-l)' }} />
                <ellipse cx="20" cy="13.5" rx="6.5" ry="2.6" style={{ fill: 'var(--gm-stone-t)' }} />
                <ellipse cx="20" cy="13.4" rx="4.6" ry="1.7" style={{ fill: 'var(--gm-water-hi)' }} />
                <path className="water" d="M20 12 V4 M20 5 q-6 -2.5 -9.5 7 M20 5 q6 -2.5 9.5 7" style={{ fill: 'none', stroke: 'var(--gm-water-hi)', strokeWidth: 1.6, strokeLinecap: 'round' }} />
                <path className="gm-twinkle" d="M33 1 l1.2 2.8 2.8 1.2 -2.8 1.2 -1.2 2.8 -1.2 -2.8 -2.8 -1.2 2.8 -1.2 Z M6 6 l.8 1.8 1.8 .8 -1.8 .8 -.8 1.8 -.8 -1.8 -1.8 -.8 1.8 -.8 Z" style={{ fill: 'var(--gm-gold)' }} />
              </svg>
            </span>
          )
        }
        // персонаж ходит туда-обратно у своей стройки и работает (шаги + вещь в руках)
        const vars = { '--gm-ax': (p.ax - p.w / 2) + 'px', '--gm-ay': (p.ay - p.h) + 'px', '--gm-bx': (p.bx - p.w / 2) + 'px', '--gm-by': (p.by - p.h) + 'px' }
        return (
          <span key={p.key} data-gm-obj="" className="gm-pace" style={{ position: 'absolute', left: 0, top: 0, width: p.w, height: p.h, pointerEvents: 'none', ...vars } as CSSProperties}>
            <Npc look={me.look} size={p.h} walk act label={name} />
            {late && (
              <span aria-hidden="true" style={{
                position: 'absolute', left: '50%', top: -17, transform: 'translateX(-50%)', width: 16, height: 16, boxSizing: 'border-box', borderRadius: '50%',
                border: '1.5px solid var(--gm-plate)', background: 'var(--gm-late)', color: 'var(--gm-late-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <svg width="10" height="10" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 3.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={IC.clock} /></svg>
              </span>
            )}
            <button type="button" onClick={(e) => onPick('npc', me.id, objEl(e))} aria-pressed={isSel('npc', me.id)}
              aria-label={`${name}${main ? '. Сейчас: ' + main.title : ''}${late ? `. Сегодня опоздание ${me.crm?.lateMin ?? 0} мин` : ''}`}
              style={{
                pointerEvents: 'auto', cursor: 'pointer', position: 'absolute', left: '50%', top: 'calc(100% + 2px)', transform: 'translateX(-50%)', padding: '1px 6px', border: 0,
                borderRadius: 6, background: 'var(--gm-plate)', color: 'var(--gm-text)', fontSize: 12, lineHeight: '14px', fontWeight: 700, whiteSpace: 'nowrap', boxShadow: '0 2px 6px var(--gm-shadow)',
              }}>{name}</button>
          </span>
        )
      })}
      {L.plates.map((b) => {
        const tone = PLATE_TONE[b.tone]
        return (
          <span key={'pl' + b.id} aria-hidden="true" onClick={(e) => onPick('house', b.id, e.currentTarget)} {...tip('num.crm')}
            style={{
              position: 'absolute', left: b.x, top: b.y, boxSizing: 'border-box', padding: '2px 8px 2px 6px', borderRadius: 9, border: `1px solid ${tone.line}`,
              background: 'var(--gm-plate)', color: 'var(--gm-text)', display: 'flex', flexDirection: 'column', fontSize: 12, lineHeight: '15px', whiteSpace: 'nowrap',
              boxShadow: '0 2px 8px var(--gm-shadow)', cursor: 'pointer',
            }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: tone.ic, strokeWidth: 2.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={tone.icon} /></svg>
              <b style={{ fontWeight: 700 }}>{b.t1}</b>
            </span>
            <span style={{ paddingLeft: 16, color: 'var(--gm-muted)', fontWeight: 600 }}>{b.t2}</span>
          </span>
        )
      })}
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'radial-gradient(120% 80% at 50% 45%, transparent 58%, var(--gm-vignette))' }} />
    </div>
  )
}

/** Мини-городок для телефона (MobileEmployee): дома-проекты и персонаж у своей стройки. */
export const MyTownMiniScene = memo(MiniScene)

/** Рисунок своего дома для карточки «Коммуналка» (телефон, 84×84). */
export const MiniHome = memo(function MiniHome({ data }: { data: MyGameView }) {
  const a = miniHomeArt(data.me.util, isDarkTheme())
  // Дом растёт с уровнем игрока: 1 — фундамент, 2 — стены без крыши, 3+ — дом (как на компьютере).
  const st = homeStage(data.me.level.level)
  const S = MINI_HOME_STAGE
  return (
    <svg aria-hidden="true" width="96" height="96" viewBox="0 0 120 120" style={{ position: 'absolute', left: -6, top: -14, overflow: 'visible' }}>
      <path d={a.plot} style={{ fill: 'var(--gm-ground-2)', stroke: 'var(--gm-zone-line)', strokeWidth: 1.3, strokeDasharray: '4 3' }} />
      <path d={a.garden} style={{ fill: a.gFill }} />
      <path d={a.tufts} style={{ fill: 'none', stroke: a.tuft, strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      <path d={a.flowers} style={{ fill: 'var(--gm-flower)' }} />
      {st === 1 && (
        <>
          <path d={S.fL} style={{ fill: 'var(--gm-stone-l)' }} />
          <path d={S.fR} style={{ fill: 'var(--gm-stone-r)' }} />
          <path d={S.fT} style={{ fill: 'var(--gm-stone-t)' }} />
        </>
      )}
      {st === 3 && <path d={a.roofB} style={{ fill: 'var(--gm-roof-home-2)' }} />}
      {st >= 2 && (
        <>
          <path d={a.wL} style={{ fill: 'var(--gm-wall-l)' }} />
          <path d={a.wR} style={{ fill: 'var(--gm-wall-r)' }} />
          <path d={a.win} style={{ fill: 'none', stroke: '#FCD34D', strokeWidth: 4, strokeLinejoin: 'round', opacity: a.haloOp }} />
          <path d={a.win} className={a.winCls || undefined} style={{ fill: a.winFill }} />
          <path d={a.door} style={{ fill: '#6B4A2E' }} />
        </>
      )}
      {st === 2 && <path d={S.top} style={{ fill: 'var(--gm-stone-t)' }} />}
      {st === 3 && (
        <>
          <path d={a.chimL} style={{ fill: 'var(--gm-stone-l)' }} />
          <path d={a.chimR} style={{ fill: 'var(--gm-stone-r)' }} />
          <path d={a.chimT} style={{ fill: 'var(--gm-stone-t)' }} />
          <path d={a.roofA} style={{ fill: 'var(--gm-roof-home)' }} />
        </>
      )}
      {st === 3 && a.sr > 0 && (
        <>
          <circle className="smoke" cx={a.sx} cy={a.sy} r={a.sr} style={{ fill: 'var(--gm-smoke)' }} />
          <circle className="smoke smoke-2" cx={a.sx} cy={a.sy} r={a.sr} style={{ fill: 'var(--gm-smoke)' }} />
          <circle className="smoke smoke-3" cx={a.sx} cy={a.sy} r={a.sr} style={{ fill: 'var(--gm-smoke)' }} />
        </>
      )}
      <path d={a.wellSide} style={{ fill: 'var(--gm-stone-r)' }} />
      <path d={a.wellTop} style={{ fill: 'var(--gm-stone-l)' }} />
      <path d={a.wellIn} style={{ fill: a.waterFill }} />
      <path d={a.wellPost} style={{ fill: 'none', stroke: 'var(--gm-wood)', strokeWidth: 1.5, strokeLinecap: 'round' }} />
      <path d={a.wellRoof} style={{ fill: 'var(--gm-roof-home-2)' }} />
    </svg>
  )
})

/** Свечение своего дома в карточке (свет — ИИ, только тёмная тема). */
export function miniHomeGlow(data: MyGameView): string {
  return data.me.util.ai === true && isDarkTheme() ? 'rgba(251,191,36,.22)' : 'transparent'
}
