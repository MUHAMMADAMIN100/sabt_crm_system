/**
 * «Мой город» на телефоне — перенос MobileEmployee.dc.html: шапка (портрет с уровнем и часиками
 * опоздания, имя без фамилии, серия, звание, энергия, опыт), «Сегодня в CRM» (смена через PresenceDot,
 * KPI, опоздания месяца), главный ход, мини-городок (двигается и масштабируется — usePanZoom),
 * коммуналка своего дома, мои проекты, квесты дня с сундуком, своя зарплата (только если пришла),
 * «Подробнее» (свёрнуто): Цитадель, неделя, коммуналка, награды, звёзды.
 * Нижнюю навигацию макета не повторяем — у CRM своя.
 */
import { memo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import EnergyBattery from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import GameLink from '@/lib/game/GameLink'
import { usePauseWhenHidden, useRise } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import { money } from '@/pages/finance/finlib'
import type { CrmStatus, House, MyGameView, SalaryView } from '@/types/game'
import { UTIL_META, useFitScale } from '../../gameUi'
import { MINI_H, MINI_W, MiniHome, MyTownMiniScene, miniHomeGlow } from './MyTownScene'
import { DoneLink, MoreDetails, UtilQuest, lateNote, salaryMonth, useHiddenMoney } from './MyTownPanel'
import {
  days, expectedPct, firstName, houseColorAt, houseOfQuest, housesSummary, isSales, mainQuest, monthIn, plural, questTime,
  restoreOpen, salesFloors, UTIL_ORDER, type PickFn, type PickKind,
} from './meLogic'
import { ChestMob, GBar, IC, Ico } from './meUi'
import './me.css'

const cardM: CSSProperties = { boxSizing: 'border-box', borderRadius: 18, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }
const btnAccent: CSSProperties = {
  flex: 'none', height: 44, boxSizing: 'border-box', padding: '0 12px 0 16px', border: 0, borderRadius: 14, background: 'var(--gm-accent)', color: '#FFFFFF',
  display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, boxShadow: '0 6px 16px var(--gm-shadow)',
}

export interface MyTownMobileProps {
  data: MyGameView
  onPick: PickFn
  selected?: { kind: PickKind; id: string } | null
  /** «Открыть сундук» — мутацию делает страница. */
  onOpenChest: () => void
  chestPending?: boolean
}

function MyTownMobile({ data, onPick, selected, onOpenChest, chestPending = false }: MyTownMobileProps) {
  const me = data.me
  const lv = me.level
  const crm = me.crm
  const name = firstName(me.name)
  const isLate = crm?.mood === 'late'
  const streakOn = me.streak > 0
  const xpUp = useRise(me.xp)
  const restore = restoreOpen(data) && data.restore ? data.restore : null
  const main = mainQuest(data)

  return (
    <div className="gm-root gm-mob" style={{ background: 'var(--gm-bg)', color: 'var(--gm-text)', display: 'flex', flexDirection: 'column', borderRadius: 16, overflow: 'hidden' }}>
      {/* ---------- шапка ---------- */}
      <header style={{ boxSizing: 'border-box', padding: '14px 16px 12px', background: 'var(--gm-sky)', boxShadow: '0 10px 22px -16px var(--gm-sheet-shadow)', display: 'flex', gap: 14, alignItems: 'flex-start' }}>
        <span style={{ position: 'relative', flex: 'none', width: 64, height: 66 }}>
          <span aria-hidden="true" style={{
            position: 'absolute', left: 0, top: 0, width: 64, height: 64, boxSizing: 'border-box', borderRadius: 20, border: '1.5px solid var(--gm-line)',
            background: `radial-gradient(75% 60% at 50% 100%, ${(me.look.shirt || '#94A3B8') + '66'}, transparent 72%), var(--gm-card-2)`,
            overflow: 'hidden', display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          }}>
            <Npc look={me.look} size={50} bob label={name} />
          </span>
          {isLate && (
            <span aria-hidden="true" style={{
              position: 'absolute', left: '50%', top: -9, transform: 'translateX(-50%)', width: 22, height: 22, boxSizing: 'border-box', borderRadius: '50%',
              border: '2px solid var(--gm-sky)', background: 'var(--gm-late)', color: 'var(--gm-late-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}><Ico d={IC.clock} size={12} sw={3} /></span>
          )}
          <span aria-hidden="true" style={{
            position: 'absolute', right: -7, bottom: -4, minWidth: 24, height: 24, boxSizing: 'border-box', padding: '0 5px', borderRadius: 999, border: '2px solid var(--gm-sky)',
            background: 'var(--gm-gold)', color: 'var(--gm-gold-ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700,
          }}>{lv.level}</span>
        </span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <b className="gm-clamp1" style={{ flex: 1, minWidth: 0, fontSize: 19, lineHeight: '24px', fontWeight: 700 }}>{name}</b>
            <span role="img" aria-label={streakOn ? `Серия: ${days(me.streak)} без просрочек` : `Серия прервалась. Лучшая серия — ${days(me.bestStreak)}`}
              style={{
                flex: 'none', height: 28, boxSizing: 'border-box', padding: '0 10px 0 8px', borderRadius: 999, border: `1px solid ${streakOn ? 'var(--gm-late-line)' : 'var(--gm-line)'}`,
                background: streakOn ? 'var(--gm-late-bg)' : 'var(--gm-card)', color: streakOn ? 'var(--gm-text)' : 'var(--gm-muted)', display: 'inline-flex', alignItems: 'center',
                gap: 5, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
              }}>
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" style={{ flex: 'none' }}>
                <path d={IC.flame} style={{ fill: streakOn ? 'var(--gm-flame)' : 'none', stroke: streakOn ? 'var(--gm-flame)' : 'var(--gm-muted)', strokeWidth: 2, strokeLinejoin: 'round' }} />
              </svg>
              {streakOn ? days(me.streak) : 'лучшая ' + me.bestStreak}
            </span>
          </div>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: '18px', color: 'var(--gm-muted)' }}>
            <span className="gm-clamp1" style={{ minWidth: 0 }}>{lv.title}, ур. {lv.level}</span>
            {me.energy && <EnergyBattery value={me.energy.value} level={me.energy.level} size={11} label={`Ваша энергия ${me.energy.value}%${me.energy.reasons[0] ? ': ' + me.energy.reasons[0] : ''}`} className="ml-auto" />}
          </span>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, marginTop: 7 }}>
            <GBar pct={lv.pct} color="linear-gradient(90deg, var(--gm-xp-a), var(--gm-xp-b))" height={10} radius={5} label={`Опыт: ${lv.into} из ${lv.need} до уровня ${lv.level + 1}`} style={{ flex: 1 }} />
            <span className="gm-tnum" style={{ flex: 'none', fontSize: 12, lineHeight: '16px', fontWeight: 700, whiteSpace: 'nowrap' }}>{lv.into} из {lv.need}</span>
            {xpUp && (
              <span key={xpUp.key} aria-hidden="true" className="gm-pop" style={{
                position: 'absolute', right: 0, top: -24, height: 22, padding: '0 8px', borderRadius: 999, background: 'var(--gm-gold)', color: 'var(--gm-gold-ink)',
                display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', boxShadow: '0 4px 12px var(--gm-shadow)', pointerEvents: 'none',
              }}>+{xpUp.delta} опыта</span>
            )}
          </div>
        </div>
      </header>

      <div style={{ boxSizing: 'border-box', padding: '12px 16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {crm && <Today crm={crm} />}
        <MainMove data={data} />
        <TownSection data={data} onPick={onPick} selected={selected} />
        <Projects data={data} onPick={onPick} />
        <Quests data={data} mainId={main ? main.taskId : null} restoreId={restore ? restore.taskId : null} onOpenChest={onOpenChest} chestPending={chestPending} />
        {me.salary && <SalaryMob s={me.salary} crm={crm} />}
        <MoreDetails data={data} showUtil={false} extra={<CitadelCard data={data} />} />
      </div>
    </div>
  )
}

// ---------- Сегодня в CRM: смена, KPI, опоздания месяца ----------

function Today({ crm }: { crm: CrmStatus }) {
  const t = /(\d{1,2}:\d{2})/.exec(crm.startedLabel || crm.statusText || '')?.[1] ?? ''
  const late = crm.mood === 'late'
  const shiftLabel = late ? `опоздание ${crm.lateMin ?? 0} мин` : crm.mood === 'ok' ? 'пришли вовремя' : crm.mood === 'vacation' ? 'отпуск' : 'смена не открыта'
  const lateLabel = crm.lateMonth ? `опозданий в ${monthIn()}` : `в ${monthIn()} без опозданий`
  const items = [
    { flex: '1.2 1 0', icon: IC.clock, fg: late ? 'var(--gm-late)' : 'var(--gm-ok)', value: t || '—', label: shiftLabel, sr: `Смена сегодня: ${crm.statusText}.`, dot: true },
    { flex: '0.75 1 0', icon: IC.trend, fg: 'var(--gm-text)', value: crm.kpiPct != null ? crm.kpiPct + '%' : '—', label: 'KPI', sr: crm.kpiPct != null ? `KPI ${crm.kpiPct}%.` : 'KPI нет.', dot: false },
    { flex: '1.3 1 0', icon: IC.cal, fg: crm.lateMonth ? 'var(--gm-gold-text)' : 'var(--gm-ok)', value: String(crm.lateMonth || 0), label: lateLabel, sr: `${lateLabel}: ${crm.lateMonth || 0}.`, dot: false },
  ]
  return (
    <ul aria-label="Сегодня в CRM" style={{ margin: 0, padding: '8px 2px', listStyle: 'none', display: 'flex', alignItems: 'stretch', borderRadius: 14, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }}>
      {items.map((d, i) => (
        <li key={i} style={{ flex: d.flex, minWidth: 0, boxSizing: 'border-box', padding: '0 9px', display: 'flex', flexDirection: 'column', gap: 1, borderLeft: `1px solid ${i ? 'var(--gm-line)' : 'transparent'}` }}>
          <span className="sr-only">{d.sr}</span>
          <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 16, lineHeight: '21px', fontWeight: 700, color: d.fg, whiteSpace: 'nowrap' }}>
            {d.dot ? <PresenceDot presence={presenceFromCrm(crm.status)} text={crm.statusText} size={8} /> : <Ico d={d.icon} size={14} sw={2.2} />}{d.value}
          </span>
          <span aria-hidden="true" className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{d.label}</span>
        </li>
      ))}
    </ul>
  )
}

// ---------- Главный ход ----------

function MainMove({ data }: { data: MyGameView }) {
  const restore = restoreOpen(data) && data.restore ? data.restore : null
  const rq = restore ? data.quests.find((q) => q.taskId === restore.taskId) ?? null : null
  const next = mainQuest(data)
  const q = rq ?? next
  const mode = rq ? 'restore' : next ? 'next' : 'none'
  const icon = mode === 'restore' ? IC.flame : mode === 'next' ? IC.target : IC.check
  const a = mode === 'restore' ? '' : mode === 'next' ? 'Главный ход. ' : 'Все квесты дня закрыты. '
  const b = mode === 'restore' ? restore!.text : mode === 'next' ? `Дальше — «${q!.title}»` : (data.chestOpened ? 'Сундук открыт — в городе новое украшение. Хорошего вечера!' : 'Хорошего вечера!')
  const note = mode === 'restore' ? 'Без штрафа. Так можно раз в неделю' : q ? (q.fromFounder ? 'Указ основателя · ' : '') + questTime(q) + ' · +' + q.xp + ' опыта' : ''
  return (
    <section aria-label={mode === 'restore' ? 'Вернуть серию' : mode === 'next' ? 'Главный ход' : 'Квесты дня закрыты'}
      style={{ ...cardM, padding: 12, border: `1px solid ${mode === 'restore' ? 'var(--gm-late-line)' : 'var(--gm-line)'}`, background: mode === 'restore' ? 'var(--gm-late-bg)' : 'var(--gm-card)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 38, height: 38, borderRadius: '50%', background: mode === 'none' ? 'var(--gm-ok-bg)' : 'var(--gm-card)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Ico d={icon} size={20} stroke={mode === 'restore' ? 'var(--gm-late)' : mode === 'next' ? 'var(--gm-accent-text)' : 'var(--gm-ok)'} />
        </span>
        <span style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: '19px' }}><b style={{ fontWeight: 700 }}>{a}</b>{b}</span>
      </div>
      {q && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{note}</span>
          <DoneLink q={q} style={btnAccent}>
            Сделать сейчас
            <span aria-hidden="true" style={{ height: 22, padding: '0 7px', borderRadius: 999, background: 'rgba(255,255,255,.18)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>+{q.xp}</span>
          </DoneLink>
        </div>
      )}
    </section>
  )
}

// ---------- Мой город: мини-карта и коммуналка своего дома ----------

const UTIL_FG: Record<string, string> = { ai: 'var(--gm-gold-text)', tg: 'var(--gm-accent-text)', shift: 'var(--gm-late)', rest: 'var(--gm-ok)' }
const UTIL_IC: Record<string, string> = { ai: IC.bulb, tg: IC.drop, shift: IC.heat, rest: IC.leaf }

function TownSection({ data, onPick, selected }: Pick<MyTownMobileProps, 'data' | 'onPick' | 'selected'>) {
  const vp = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(vp)
  const { scale } = useFitScale(vp, MINI_W, 0.8)
  const pz = usePanZoom(vp, layer, { storageKey: 'game:view:me:mini', bounds: () => ({ x: 0, y: 0, w: MINI_W * scale, h: MINI_H * scale }) })
  const me = data.me
  const u = me.util
  const houses = data.houses
  const aria = `Мой город: ${houses.length} ${plural(houses.length, 'дом-проект', 'дома-проекта', 'домов-проектов')}. ` + houses.map((h) => {
    const nums = isSales(h) ? `этаж ${salesFloors(h).floors} из ${salesFloors(h).max}` : `${h.done} из ${h.plan}`
    return `${h.name} — ${nums}${h.state === 'late' ? ', есть просрочка' : ''}${h.risk ? ', риск' : ''}${h.isNew ? ', первый месяц' : ''}`
  }).join('; ') + '.' + (data.chestOpened || data.decorations.length ? ' На площади новый фонтан.' : '')
  const restItem = u.rest === false
  const first = UTIL_ORDER.find((k) => u[k] === false) ?? null
  const homeText = 'Мой дом: ' + UTIL_ORDER.map((k) => {
    const v = u[k], m = UTIL_META[k]
    return v == null ? `${m.name}: не сегодня` : v ? `${m.name} — ${m.on}` : `${m.name} — ${m.off}`
  }).join(', ')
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
      <div role="group" aria-label="Коммуналка моего дома" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', borderRadius: 16, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" data-gm-obj="" onClick={(e) => onPick('home', 'home', e.currentTarget)} aria-label={homeText} aria-pressed={!!selected && selected.kind === 'home'}
            style={{
              position: 'relative', flex: 'none', width: 84, height: 84, padding: 0, border: 0, borderRadius: 14, overflow: 'hidden', display: 'block', cursor: 'pointer',
              background: `radial-gradient(70% 55% at 50% 70%, ${miniHomeGlow(data)}, transparent 72%), var(--gm-ground)`,
            }}>
            <MiniHome data={data} />
          </button>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 14, lineHeight: '19px', fontWeight: 700 }}>Мой дом <span style={{ fontWeight: 500, color: 'var(--gm-muted)' }}>· {u.summary}</span></span>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {UTIL_ORDER.map((k) => {
                const v = u[k], on = v === true, na = v == null, m = UTIL_META[k]
                const label = m.name + (!on && !na && k === 'rest' && u.weekHours ? ' ' + u.weekHours + ' ч' : '')
                return (
                  <li key={k} style={{
                    minWidth: 0, height: 30, boxSizing: 'border-box', padding: '0 6px', borderRadius: 999, border: `1px solid ${on || na ? 'var(--gm-line)' : 'var(--gm-scroll-line)'}`,
                    background: on ? 'var(--gm-card-2)' : na ? 'transparent' : 'var(--gm-scroll-bg)', color: on ? UTIL_FG[k] : na ? 'var(--gm-muted)' : 'var(--gm-scroll-ink)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
                  }}>
                    <span className="sr-only">{na ? `${m.name}: не сегодня` : on ? `${m.name} — ${m.on}` : `${m.name} — ${m.off}`}.</span>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                      <path d={UTIL_IC[k]} />{!on && !na && <path d="M4 4 L20 20" />}
                    </svg>
                    <span aria-hidden="true">{label}</span>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
        {restItem ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 12, background: 'var(--gm-new-bg)' }}>
            <Ico d={IC.leaf} size={18} stroke="var(--gm-new)" style={{ marginTop: 1 }} />
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>Сад завял: {u.weekHours ? u.weekHours + ' ч за неделю' : UTIL_META.rest.off}. Отдохните — сад зацветёт.</span>
              <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>Сад цветёт, когда в неделе не больше 45 ч. За переработку опыт не начисляется — берегите себя.</span>
            </span>
          </div>
        ) : first ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 12, background: 'var(--gm-new-bg)' }}>
            <Ico d={UTIL_IC[first]} size={18} stroke="var(--gm-new)" style={{ marginTop: 1 }} />
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>{UTIL_META[first].fix}</span>
              {UTIL_META[first].link && (
                <Link to={UTIL_META[first].link!.to} style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--gm-accent-text)', textDecoration: 'underline', textUnderlineOffset: 2 }}>
                  {UTIL_META[first].link!.label}
                </Link>
              )}
            </span>
          </div>
        ) : null}
      </div>
    </section>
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
        <h2 id="gm-pr-h" style={{ margin: 0, flex: 1, fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>{sales ? 'Мои сделки' : 'Мои проекты'}</h2>
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{housesSummary(houses)}</span>
      </div>
      <span style={{ marginTop: 2, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
        {sales ? 'Дом — это сделка: этажи — этапы от заявки до оплаты.' : 'Дом строится заново каждый месяц по плану. Черта на полосе — сколько нужно к сегодня.'}
      </span>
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

// ---------- Квесты дня и сундук ----------

function Quests({ data, mainId, restoreId, onOpenChest, chestPending }: {
  data: MyGameView; mainId: string | null; restoreId: string | null; onOpenChest: () => void; chestPending: boolean
}) {
  const quests = data.quests
  const open = quests.filter((q) => !q.done)
  const doneN = quests.length - open.length
  const chestOpen = data.chestOpened
  return (
    <section aria-labelledby="gm-q-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 id="gm-q-h" style={{ margin: 0, flex: 1, fontSize: 17, lineHeight: '22px', fontWeight: 700 }}>Квесты дня</h2>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, lineHeight: '18px', fontWeight: 600, color: chestOpen ? 'var(--gm-gold-text)' : 'var(--gm-muted)' }}>
          <Ico d={IC.gift} size={16} />{chestOpen ? 'сундук открыт' : `${doneN} из ${quests.length}`}
        </span>
      </div>
      {quests.length === 0 && (
        <p style={{ margin: 0, fontSize: 13, lineHeight: '18px', color: 'var(--gm-muted)' }}>На сегодня квестов нет: ни просрочек, ни дедлайнов. Хороший день, чтобы взять новую задачу.</p>
      )}
      {quests.map((t) => {
        const done = t.done, isMain = !done && t.taskId === mainId
        const h = houseOfQuest(t, data.houses)
        const where = h ? `проект «${h.name}»` : t.projectName ? `проект «${t.projectName}»` : ''
        const kind = done ? 'done' : t.late ? 'late' : t.fromFounder ? 'ceo' : 'norm'
        const K = {
          done: { k: `Получено +${t.xp} опыта`, kc: 'var(--gm-ok)', ki: IC.check, b: 'var(--gm-line)', bg: 'var(--gm-card)', s: 'var(--gm-ok)' },
          late: { k: restoreId === t.taskId ? 'Просрочено — вернёт серию' : 'Просрочено', kc: 'var(--gm-late)', ki: IC.clock, b: 'var(--gm-late-line)', bg: 'var(--gm-card)', s: 'var(--gm-late)' },
          ceo: { k: 'Указ основателя', kc: 'var(--gm-scroll-ink)', ki: IC.scroll, b: 'var(--gm-scroll-line)', bg: 'linear-gradient(135deg, var(--gm-scroll-bg), transparent 70%), var(--gm-card)', s: 'var(--gm-gold)' },
          norm: { k: '', kc: 'var(--gm-muted)', ki: IC.target, b: 'var(--gm-line)', bg: 'var(--gm-card)', s: 'transparent' },
        }[kind]
        return (
          <article key={t.taskId} aria-label={`${done ? 'Готово: ' : ''}${t.title}. ${K.k && !done ? K.k + '. ' : ''}${questTime(t)}, +${t.xp} опыта${where ? ', ' + where : ''}`}
            style={{
              position: 'relative', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 12px 12px 16px', borderRadius: 16,
              border: `1.5px solid ${isMain ? 'var(--gm-ring)' : K.b}`, background: K.bg, boxShadow: isMain ? '0 0 0 3px var(--gm-ring-soft), 0 8px 20px var(--gm-shadow)' : 'none',
            }}>
            <span aria-hidden="true" style={{ position: 'absolute', left: -1.5, top: 14, bottom: 14, width: 4, borderRadius: '0 4px 4px 0', background: K.s }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {K.k && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, lineHeight: '16px', fontWeight: 700, color: K.kc }}><Ico d={K.ki} size={14} sw={2.2} />{K.k}</span>}
              <span style={{ fontSize: 15, lineHeight: '20px', fontWeight: 600, color: done ? 'var(--gm-muted)' : 'var(--gm-text)', textDecoration: done ? 'line-through' : 'none', textDecorationThickness: 2 }}>{t.title}</span>
              <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px', fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Ico d={IC.clock} size={13} sw={2.2} />{questTime(t)}</span>
                <span style={{ height: 20, padding: '0 7px 0 5px', borderRadius: 999, background: done ? 'var(--gm-ok-bg)' : 'var(--gm-scroll-bg)', color: done ? 'var(--gm-ok)' : 'var(--gm-scroll-ink)', display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 700 }}>
                  <Ico d={IC.star} size={11} fill="currentColor" stroke="none" />+{t.xp}
                </span>
                {where && <span>{where}</span>}
              </span>
            </div>
            <div style={{ position: 'relative', flex: 'none' }}>
              {done ? (
                <span role="img" aria-label="Готово" style={{ width: 44, height: 44, margin: '0 26px', borderRadius: '50%', background: 'var(--gm-ok-bg)', color: 'var(--gm-ok)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Ico d={IC.check} size={22} sw={2.8} />
                </span>
              ) : (
                <DoneLink q={t} style={{
                  height: 44, minWidth: 96, boxSizing: 'border-box', padding: '0 14px', border: 0, borderRadius: 14, background: 'var(--gm-accent)', color: '#FFFFFF',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 15, fontWeight: 600,
                }}><Ico d={IC.check} size={16} sw={2.6} />Сделано</DoneLink>
              )}
            </div>
          </article>
        )
      })}
      <UtilQuest me={data.me} />
      {quests.length > 0 && (
        <div role="group" aria-label={chestOpen ? 'Сундук дня открыт: новое украшение для города' : `Сундук дня: закройте все квесты — +${data.questBonus} опыта и украшение для города. Закрыто ${doneN} из ${quests.length}`}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 18, border: `1.5px ${chestOpen ? 'solid' : 'dashed'} ${chestOpen ? 'var(--gm-scroll-line)' : 'var(--gm-line)'}`, background: chestOpen ? 'var(--gm-scroll-bg)' : 'var(--gm-card)' }}>
          <ChestMob open={chestOpen} />
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <b style={{ fontSize: 15, lineHeight: '20px', fontWeight: 700, color: chestOpen ? 'var(--gm-gold-text)' : 'var(--gm-text)' }}>{chestOpen ? 'Сундук открыт!' : 'Сундук дня'}</b>
            <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gm-muted)' }}>
              {chestOpen ? `Новое украшение для города. +${data.questBonus} опыта` : `Закройте все ${quests.length} ${plural(quests.length, 'квест', 'квеста', 'квестов')} — +${data.questBonus} опыта и украшение для города`}
            </span>
            <span aria-hidden="true" style={{ display: 'flex', gap: 4, marginTop: 2 }}>
              {quests.map((q) => <i key={q.taskId} style={{ flex: 1, height: 5, borderRadius: 3, background: chestOpen || q.done ? 'var(--gm-gold)' : 'var(--gm-track)' }} />)}
            </span>
            {data.chestAvailable && !chestOpen && (
              <button type="button" onClick={onOpenChest} disabled={chestPending} aria-busy={chestPending} style={{
                alignSelf: 'flex-start', marginTop: 4, height: 44, padding: '0 14px', border: 0, borderRadius: 12, background: 'var(--gm-gold)', color: 'var(--gm-gold-ink)',
                fontSize: 14, fontWeight: 700, cursor: 'pointer',
              }}>{chestPending ? 'Открываем…' : 'Открыть сундук'}</button>
            )}
          </span>
        </div>
      )}
    </section>
  )
}

// ---------- Зарплата (видит только сам человек) ----------

function SalaryMob({ s, crm }: { s: SalaryView; crm: CrmStatus | null }) {
  const [hidden, toggle] = useHiddenMoney()
  const v = (n: number) => (hidden ? '• • •' : money(n))
  const kpi = crm?.kpiPct ?? null
  return (
    <section aria-labelledby="gm-sal-h" style={{ ...cardM, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <h2 id="gm-sal-h" style={{ margin: 0, fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>Моя зарплата за {salaryMonth(s)}</h2>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}><Ico d={IC.lock} size={12} sw={2.4} />Видите только вы</span>
        </span>
        <button type="button" onClick={toggle} aria-pressed={hidden} style={{
          flex: 'none', height: 44, boxSizing: 'border-box', padding: '0 12px', borderRadius: 12, border: '1px solid var(--gm-line)', background: 'var(--gm-card-2)', color: 'var(--gm-text)',
          display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer',
        }}><Ico d={hidden ? IC.eye : IC.eyeOff} size={16} />{hidden ? 'Показать' : 'Скрыть'}</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--gm-card-2)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>К выплате</span>
          <b className="gm-tnum" style={{ fontSize: 19, lineHeight: '24px', fontWeight: 700 }}>{v(s.toPay)}</b>
        </div>
        <div style={{ padding: 10, borderRadius: 12, background: 'var(--gm-card-2)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>Уже выплачено</span>
          <b className="gm-tnum" style={{ fontSize: 19, lineHeight: '24px', fontWeight: 700 }}>{v(s.paid)}</b>
        </div>
      </div>
      {kpi != null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 'none', fontSize: 13, lineHeight: '18px', fontWeight: 700 }}>KPI {kpi}%</span>
          <GBar pct={kpi} color="var(--gm-ok)" height={8} radius={4} label={`KPI ${kpi}%`} style={{ flex: 1 }} />
        </div>
      )}
      <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
        {hidden ? 'Суммы скрыты — нажмите «Показать».' : `Оклад ${money(s.salary)} · бонусы ${money(s.bonus)} · штрафы ${money(s.fine)} · аванс ${money(s.advance)}`}
      </span>
      <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{lateNote(crm)}</span>
      <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>Игра не меняет зарплату — цифры из «Финансов» и KPI.</span>
    </section>
  )
}

// ---------- Цитадель — общая цель (в «Подробнее») ----------

function CitadelCard({ data }: { data: MyGameView }) {
  const pct = Math.max(0, Math.min(100, data.citadelPct))
  const b = data.bricksWeek
  return (
    <section aria-label="Цитадель — общая цель" style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 12, borderRadius: 18, border: '1px solid var(--gm-scroll-line)', background: 'var(--gm-scroll-bg)' }}>
      <span aria-hidden="true" style={{ flex: 'none', width: 48, height: 48, borderRadius: 14, background: 'var(--gm-card)', color: 'var(--gm-gold-text)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Ico d={IC.castle} size={28} sw={1.8} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--gm-muted)' }}>Наша общая цель — своя студия</span>
        <b style={{ fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>Строим студию: готово {pct}%</b>
        <GBar pct={pct} color="var(--gm-gold)" height={6} radius={3} label={`Цитадель: готово ${pct}%`} />
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>Ваш вклад за неделю: {b} {plural(b, 'кирпич', 'кирпича', 'кирпичей')} — задачи, закрытые в срок</span>
      </span>
    </section>
  )
}

/** «Мой город» на телефоне (ширина < 768 px). */
export default memo(MyTownMobile)
