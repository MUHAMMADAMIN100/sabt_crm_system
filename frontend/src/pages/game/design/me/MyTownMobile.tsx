/**
 * «Мой город» на телефоне — MobileEmployee.dc.html, v3 (05.12.2026, отзыв владельца п.4, п.11, п.14).
 * Сверху вниз: шапка (портрет с уровнем, имя, полоса опыта без чисел, монеты · серия · сундук,
 * батарейка энергии — подробности в подсказке), «Награды» (ближайшая цель и магазин), «Сегодня»
 * (до 3 задач дня и большой сундук), ремесло роли, мини-городок с оснащением дома, «Мои бизнесы»
 * (идея, «изучил», результат), мои проекты, «Подробнее» (свёрнуто): Цитадель, неделя, полка, звёзды.
 * На 390×844 без прокрутки видны монеты, серия, сундук, первая задача дня и ближайшая награда.
 * Зарплаты и сумм денег нет. Нижнюю навигацию макета не повторяем — у CRM своя.
 * v3 (05.12.2026, п.6): в полном экране — большая карта своего города на весь экран (MyTownMap,
 * «как было» — «заполнить», центр — свой дом), сверху чипы «монеты · серия · сундук», всё остальное —
 * в нижнем листе StageSide id="me" (строка «Сегодня», тянется пальцем: строка / половина / весь).
 */
import { memo, useRef, useState, type CSSProperties } from 'react'
import Npc from '@/components/game/art/NpcArt'
import { useStageFull } from '@/components/game/GameStage'
import StageSide, { useInsetsRef } from '@/components/game/StageSide'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import GameLink from '@/lib/game/GameLink'
import { usePauseWhenHidden } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import type { House, MyGameView } from '@/types/game'
import { Hint, useFitScale } from '../../gameUi'
import { RewardGoalCard, RewardsShopSheet } from '../../rewards/RewardsShop'
import { TIP_ENERGY, TIP_LEVEL, TIP_UTILS, tp } from '../../rewards/rewardUi'
import { MINI_H, MINI_W, MiniHome, MyTownMiniScene, miniHomeGlow } from './MyTownScene'
import ProjectBuilds from './ProjectBuilds'
import MyTownMap from './MyTownMap'
import { HomeEquip, MoreDetails } from './MyTownPanel'
import GoalsPanel from '../../goals/GoalsPanel'
import {
  expectedPct, firstName, houseColorAt, housesSummary, isSales, plural, salesFloors, type PickFn, type PickKind,
} from './meLogic'
import { CraftCard, TodayQuests, TopStrip } from './meV3'
import { GBar, IC, Ico } from './meUi'
import './me.css'

/** «?» у полосы сверху: что такое монеты, серия и сундук (тап — подсказка). */
const STRIP_TIP = ['Монеты, серия, сундук', 'Монеты — за задачи в срок. Серия — дни без просрочек. Сундук — закройте все задачи дня.'] as const

const cardM: CSSProperties = { boxSizing: 'border-box', borderRadius: 18, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }

export interface MyTownMobileProps {
  data: MyGameView
  onPick: PickFn
  selected?: { kind: PickKind; id: string } | null
  /** «Открыть сундук» — мутацию делает страница. */
  onOpenChest: () => void
  chestPending?: boolean
}

function MyTownMobile(props: MyTownMobileProps) {
  return useStageFull() ? <MobileFull {...props} /> : <MobileFlow {...props} />
}

/** Полный экран телефона: карта на весь экран, чипы сверху, остальное — в нижнем листе. */
function MobileFull({ data, onPick, selected, onOpenChest, chestPending = false }: MyTownMobileProps) {
  const [insets, setInsets] = useInsetsRef()
  const [shop, setShop] = useState(false)
  const done = data.quests.filter(q => q.done).length
  const peek = (
    <span className="g-sheet-peek-row">
      <b>Сегодня</b>
      <span className="g-sheet-peek-sub">
        {data.quests.length ? `сделано ${done} из ${data.quests.length}${data.chestOpened ? ' · сундук открыт' : ''}` : 'задач нет'}
      </span>
    </span>
  )
  return (
    <div className="gm-root gm-mob gm-mfull">
      <MyTownMap data={data} onPick={onPick} selected={selected} mode="phone-full" insets={insets} zoomClassName="gm-zoom" />
      <div className="gm-mchips" data-pz-skip="">
        <TopStrip data={data} />
        <Hint k={STRIP_TIP} size={18} className="gm-mchip-hint" />
      </div>
      <StageSide id="me" title="Сегодня" peek={peek} onInsets={setInsets} className="gm-msheet">
        {data.coins && <RewardGoalCard coins={data.coins} onOpen={() => setShop(true)} compact />}
        <TodayQuests data={data} onOpenChest={onOpenChest} chestPending={chestPending} phone />
        <CraftCard craft={data.craft} phone />
        <GoalsPanel className="gm-goals" isFounder={data.me.role === 'founder'} />
        <HomeCard data={data} onPick={onPick} selected={selected} />
        <ProjectBuilds data={data} onPick={onPick} selected={selected} phone />
        <Projects data={data} onPick={onPick} />
        <MoreDetails data={data} showUtil={false} extra={<CitadelCard data={data} />} />
      </StageSide>
      <RewardsShopSheet open={shop} onClose={() => setShop(false)} canClaim={data.me.role !== 'founder'} />
    </div>
  )
}

function MobileFlow({ data, onPick, selected, onOpenChest, chestPending = false }: MyTownMobileProps) {
  const me = data.me
  const lv = me.level
  const name = firstName(me.name)
  const e = me.energy
  const [shop, setShop] = useState(false)

  return (
    <div className="gm-root gm-mob" style={{ background: 'var(--gm-bg)', color: 'var(--gm-text)', display: 'flex', flexDirection: 'column', borderRadius: 16, overflow: 'hidden' }}>
      {/* ---------- шапка ---------- */}
      <header style={{ boxSizing: 'border-box', padding: '12px 16px 12px', background: 'var(--gm-sky)', boxShadow: '0 10px 22px -16px var(--gm-sheet-shadow)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ position: 'relative', flex: 'none', width: 56, height: 58 }}>
            <span aria-hidden="true" style={{
              position: 'absolute', left: 0, top: 0, width: 56, height: 56, boxSizing: 'border-box', borderRadius: 18, border: '1.5px solid var(--gm-line)',
              background: `radial-gradient(75% 60% at 50% 100%, ${(me.look.shirt || '#94A3B8') + '66'}, transparent 72%), var(--gm-card-2)`,
              overflow: 'hidden', display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            }}>
              <Npc look={me.look} size={46} bob label={name} />
            </span>
            <span {...TIP_LEVEL} tabIndex={0} aria-label={`Уровень ${lv.level}`} style={{
              position: 'absolute', right: -7, bottom: -4, minWidth: 24, height: 24, boxSizing: 'border-box', padding: '0 5px', borderRadius: 999, border: '2px solid var(--gm-sky)',
              background: 'var(--gm-gold)', color: 'var(--gm-gold-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700,
            }}>{lv.level}</span>
          </span>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b className="gm-clamp1" style={{ flex: 1, minWidth: 0, fontSize: 19, lineHeight: '24px', fontWeight: 700 }}>{name}</b>
              {e && (
                <span {...tp(TIP_ENERGY['data-tip-t'], `${ENERGY_COLOR[e.level]?.word ? ENERGY_COLOR[e.level].word + '. ' : ''}${TIP_ENERGY['data-tip']}`)} tabIndex={0}
                  style={{ flex: 'none', minWidth: 44, minHeight: 32, display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                  <EnergyBattery value={e.value} level={e.level} size={12} label={`Ваша энергия: ${ENERGY_COLOR[e.level]?.word ?? ''}`} />
                </span>
              )}
            </span>
            <span {...tp('Опыт', `${lv.into} из ${lv.need} до уровня ${lv.level + 1}. ${lv.title}.`)} tabIndex={0}>
              <GBar pct={lv.pct} color="linear-gradient(90deg, var(--gm-xp-a), var(--gm-xp-b))" height={8} radius={4} label={`Опыт до уровня ${lv.level + 1}: ${lv.pct}%`} />
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <TopStrip data={data} size="lg" />
          <Hint k={STRIP_TIP} size={18} style={{ marginLeft: 'auto' }} />
        </div>
      </header>

      <div style={{ boxSizing: 'border-box', padding: '12px 16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Награда — сразу под шапкой: на 390×844 без прокрутки видны монеты, серия, сундук, цель и первая задача. */}
        {data.coins && <RewardGoalCard coins={data.coins} onOpen={() => setShop(true)} compact />}
        <TodayQuests data={data} onOpenChest={onOpenChest} chestPending={chestPending} phone />
        <CraftCard craft={data.craft} phone />
        <GoalsPanel className="gm-goals" isFounder={me.role === 'founder'} />
        <TownSection data={data} onPick={onPick} selected={selected} />
        <ProjectBuilds data={data} onPick={onPick} selected={selected} phone />
        <Projects data={data} onPick={onPick} />
        <MoreDetails data={data} showUtil={false} extra={<CitadelCard data={data} />} />
      </div>
      <RewardsShopSheet open={shop} onClose={() => setShop(false)} canClaim={me.role !== 'founder'} />
    </div>
  )
}

// ---------- Мой город: мини-карта и оснащение своего дома ----------


function TownSection({ data, onPick, selected }: Pick<MyTownMobileProps, 'data' | 'onPick' | 'selected'>) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const { scale } = useFitScale(vp, MINI_W, 0.8)
  const pz = usePanZoom(vp, layer, { storageKey: 'game:view:me:mini', bounds: () => ({ x: 0, y: 0, w: MINI_W * scale, h: MINI_H * scale }) })
  const houses = data.houses
  const aria = `Мой город: ${houses.length} ${plural(houses.length, 'дом-проект', 'дома-проекта', 'домов-проектов')}. ` + houses.map((h) => {
    const nums = isSales(h) ? `этаж ${salesFloors(h).floors} из ${salesFloors(h).max}` : `${h.done} из ${h.plan}`
    return `${h.name} — ${nums}${h.state === 'late' ? ', есть просрочка' : ''}${h.risk ? ', риск' : ''}${h.isNew ? ', первый месяц' : ''}`
  }).join('; ') + '.' + (data.chestOpened || data.decorations.length ? ' На площади новый фонтан.' : '')
  return (
    <section aria-labelledby="gm-town-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 id="gm-town-h" style={{ margin: 0, flex: 1, fontSize: 17, lineHeight: '22px', fontWeight: 700 }}>Мой город</h2>
        <GameLink to="/game/city" style={{
          flex: 'none', height: 44, boxSizing: 'border-box', padding: '0 12px 0 10px', borderRadius: 12, border: '1px solid var(--gm-line)', background: 'var(--gm-card)',
          display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--gm-accent-text)',
        }}><Ico d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z M9 4v14 M15 6v14" size={17} />Главный город</GameLink>
      </div>
      <div ref={vp} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`${aria} ${PZ_HINT}`} className="gm-mini-map g-pz"
        style={{ height: Math.round(MINI_H * scale) + 2, boxSizing: 'border-box', borderRadius: 20, border: '1px solid var(--gm-line)' }}>
        <div ref={layer} className="g-pz-layer">
          <div style={{ position: 'absolute', left: 0, top: 0, width: MINI_W, height: MINI_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            <MyTownMiniScene data={data} onPick={onPick} selected={selected} />
          </div>
        </div>
        <PanZoomControls api={pz} />
      </div>
      <HomeCard data={data} onPick={onPick} selected={selected} />
    </section>
  )
}

/** Свой дом и его оснащение (что горит, чего нет). */
function HomeCard({ data, onPick, selected }: Pick<MyTownMobileProps, 'data' | 'onPick' | 'selected'>) {
  const me = data.me
  const u = me.util
  return (
      <div role="group" aria-label="Оснащение моего дома" style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 12px', borderRadius: 16, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }}>
        <button type="button" data-gm-obj="" onClick={(e) => onPick('home', 'home', e.currentTarget)} aria-label={`Мой дом: ${u.summary}`} aria-pressed={!!selected && selected.kind === 'home'}
          style={{
            position: 'relative', flex: 'none', width: 84, height: 84, padding: 0, border: 0, borderRadius: 14, overflow: 'hidden', display: 'block', cursor: 'pointer',
            background: `radial-gradient(70% 55% at 50% 70%, ${miniHomeGlow(data)}, transparent 72%), var(--gm-ground)`,
          }}>
          <MiniHome data={data} />
        </button>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span {...TIP_UTILS} tabIndex={0} className="g-term" style={{ alignSelf: 'flex-start', fontSize: 14, lineHeight: '19px', fontWeight: 700 }}>Мой дом</span>
          <HomeEquip me={me} />
        </div>
      </div>
  )
}

// ---------- Мои проекты (сначала важное) ----------

function Projects({ data, onPick }: { data: MyGameView; onPick: PickFn }) {
  const [open, setOpen] = useState(false)
  const houses = data.houses
  if (!houses.length) return null
  const rank = (h: House) => h.state === 'late' ? 0 : h.risk ? 1 : h.state === 'behind' ? 2 : h.isNew ? 3 : h.state === 'slow' ? 4 : 5
  const order = houses.map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i)
  const SHOW = 3
  const rows = order.filter((_, k) => open || k < SHOW)
  const stColor = (s: House['state']) => s === 'ok' || s === 'done' ? 'var(--gm-ok)' : s === 'late' ? 'var(--gm-late)' : 'var(--gm-gold-text)'
  const stBar = (s: House['state']) => s === 'ok' || s === 'done' ? 'var(--gm-ok)' : s === 'late' ? 'var(--gm-late)' : 'var(--gm-gold)'
  const sales = houses[0].kind === 'sales'
  return (
    <section aria-labelledby="gm-pr-h" style={{ ...cardM, padding: '12px 12px 4px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h2 id="gm-pr-h" {...tp(sales ? 'Мои сделки' : 'Мои проекты', sales ? 'Дом — это сделка: этажи — этапы от заявки до оплаты.' : 'Дом строится заново каждый месяц по плану. Черта на полосе — сколько нужно к сегодня.')}
          style={{ margin: 0, flex: 1, fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>{sales ? 'Мои сделки' : 'Мои проекты'}</h2>
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{housesSummary(houses)}</span>
      </div>
      <ul style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
        {rows.map(({ h, i }, k) => {
          const sf = salesFloors(h)
          const nums = isSales(h) ? `этаж ${sf.floors} из ${sf.max}` : `${h.done} из ${h.plan}`
          const exp = expectedPct(h)
          return (
            <li key={h.id} style={{ borderTop: `1px solid ${k ? 'var(--gm-line)' : 'transparent'}` }}>
              <button type="button" onClick={(e) => onPick('house', h.id, e.currentTarget)}
                aria-label={`${h.name}: ${nums}. ${h.stateText}. ${h.paceText}.${h.risk ? ' Риск: ' + h.risk + '.' : ''}`}
                style={{ width: '100%', padding: '10px 0', border: 0, background: 'transparent', color: 'inherit', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 5, cursor: 'pointer' }}>
                <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, width: '100%' }}>
                  <i style={{ flex: 'none', width: 10, height: 10, borderRadius: 3, background: houseColorAt(i) }} />
                  <b className="gm-clamp1" style={{ minWidth: 0, fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>{h.name}</b>
                  {!h.isNew && !isSales(h) && h.level > 0 && (
                    <span style={{ flex: 'none', height: 20, padding: '0 6px 0 4px', borderRadius: 999, background: 'var(--gm-scroll-bg)', color: 'var(--gm-scroll-ink)', display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12, fontWeight: 700 }}>
                      <Ico d={IC.star} size={11} fill="currentColor" stroke="none" />{h.level}
                    </span>
                  )}
                  {h.isNew && <span style={{ flex: 'none', height: 20, padding: '0 7px', borderRadius: 999, background: 'var(--gm-new-bg)', color: 'var(--gm-new)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>первый месяц</span>}
                  {h.risk && (
                    <span style={{ flex: 'none', height: 20, padding: '0 7px 0 5px', borderRadius: 999, background: 'var(--gm-risk-bg)', color: 'var(--gm-risk-text)', display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 12, fontWeight: 700 }}>
                      <Ico d={IC.flag} size={11} sw={2.6} />риск
                    </span>
                  )}
                  <span className="gm-tnum" style={{ marginLeft: 'auto', flex: 'none', fontSize: 13, lineHeight: '18px', fontWeight: 700, whiteSpace: 'nowrap' }}>{nums}</span>
                </span>
                <span aria-hidden="true" style={{ position: 'relative', display: 'block', width: '100%', height: 6, borderRadius: 3, background: 'var(--gm-track)' }}>
                  <GBar pct={h.pct} color={stBar(h.state)} height={6} radius={3} style={{ position: 'absolute', inset: 0, background: 'transparent' }} />
                  {exp > 0 && <span style={{ position: 'absolute', left: `${exp}%`, top: -3, width: 2, height: 12, marginLeft: -1, borderRadius: 1, background: 'var(--gm-text)', opacity: 0.7 }} />}
                </span>
                <span aria-hidden="true" style={{ fontSize: 12, lineHeight: '16px' }}>
                  <b style={{ fontWeight: 700, color: stColor(h.state) }}>{h.stateText}</b><span style={{ color: 'var(--gm-muted)' }}> · {h.paceText}</span>
                </span>
                {h.risk && <span aria-hidden="true" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-risk-text)' }}>{h.risk}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      {houses.length > SHOW && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{
          height: 44, margin: '0 -4px 4px', border: 0, borderTop: '1px solid var(--gm-line)', borderRadius: '0 0 12px 12px', background: 'transparent', color: 'var(--gm-accent-text)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
        }}>{open ? 'Свернуть' : `Показать все ${houses.length}`}<Ico d={open ? IC.up : IC.down} size={16} sw={2.2} /></button>
      )}
    </section>
  )
}

// ---------- Цитадель — общая цель (в «Подробнее») ----------

function CitadelCard({ data }: { data: MyGameView }) {
  const pct = Math.max(0, Math.min(100, data.citadelPct))
  const b = data.bricksWeek
  return (
    <section aria-label="Цитадель — общая цель: своя студия" {...tp('Цитадель', 'Наша общая цель — своя студия.')} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 12, borderRadius: 18, border: '1px solid var(--gm-scroll-line)', background: 'var(--gm-scroll-bg)' }}>
      <span aria-hidden="true" style={{ flex: 'none', width: 48, height: 48, borderRadius: 14, background: 'var(--gm-card)', color: 'var(--gm-gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Ico d={IC.castle} size={28} sw={1.8} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <b style={{ fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>Строим студию: готово {pct}%</b>
        <GBar pct={pct} color="var(--gm-gold)" height={6} radius={3} label={`Цитадель: готово ${pct}%`} />
        <span {...tp('Кирпичи', 'Кирпич — задача, закрытая в срок.')} className="g-term" style={{ alignSelf: 'flex-start', fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>Мой вклад за неделю: {b} {plural(b, 'кирпич', 'кирпича', 'кирпичей')}</span>
      </span>
    </section>
  )
}

/** «Мой город» на телефоне (ширина < 768 px). */
/** «Мой город» на телефоне (ширина < 768 px). */
export default memo(MyTownMobile)
