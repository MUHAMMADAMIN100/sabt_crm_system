/**
 * «Мой город» — карточка игрока (EmployeeTown.dc.html; v3 — 05.12.2026, отзыв владельца п.4, п.11, п.14):
 * - MyTownHud — полоса сверху: портрет с чипом уровня, имя, полоса опыта без чисел (число — в подсказке),
 *   три вещи — монеты, серия, сундук; энергия — только значок-батарейка с подсказкой.
 *   «Строители», смена, причины энергии сотруднику не показываются (п.14).
 * - MyTownPanel (по умолчанию) — правая колонка: «Сегодня» (до 3 задач и большой сундук), ремесло
 *   роли, «Награды» (ближайшая цель и магазин), «Мои цели» (личное развитие, goals/GoalsPanel),
 *   «Подробнее» (неделя, оснащение дома, полка, звёзды). Оболочку (скрыть/показать) даёт StageSide.
 * Зарплаты и сумм денег в игре нет (п.4, п.15). «Открыть» ведёт на задачу в CRM — игра ничего не
 * закрывает за человека.
 */
import { memo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import Badge from '@/components/game/Badge'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import GameLink from '@/lib/game/GameLink'
import type { GamePerson, MyGameView, QuestTask, UtilityKey } from '@/types/game'
import { UTIL_META } from '../../gameUi'
import { RewardGoalCard, RewardsShopSheet } from '../../rewards/RewardsShop'
import { PropIco, TIP_ENERGY, TIP_LEVEL, TIP_UTILS, tp } from '../../rewards/rewardUi'
import { firstName, taskLink, weekDeltaText, UTIL_ORDER, type UtilKey } from './meLogic'
import { CraftCard, TodayQuests, TopStrip } from './meV3'
import GoalsPanel from '../../goals/GoalsPanel'
import { GBar, ICON, Ico } from './meUi'
import './me.css'

const card: CSSProperties = { boxSizing: 'border-box', borderRadius: 14, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }
const pillS = (bg: string, fg: string, extra?: CSSProperties): CSSProperties => ({
  height: 20, padding: '0 7px', borderRadius: 999, background: bg, color: fg, display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', ...extra,
})

// =====================================================================================
// Полоса сверху
// =====================================================================================

function Hud({ data }: { data: MyGameView }) {
  const me = data.me
  const lv = me.level
  const name = firstName(me.name)
  const e = me.energy
  return (
    <div role="group" aria-label="Мои показатели" style={{
      minHeight: 74, boxSizing: 'border-box', padding: '8px 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 14px',
      background: 'var(--gm-strip)', borderTop: '1px solid var(--gm-line)', borderBottom: '1px solid var(--gm-line)',
    }}>
      <span style={{ position: 'relative', flex: 'none', width: 50, height: 60 }}>
        <span aria-hidden="true" style={{
          position: 'absolute', inset: 0, boxSizing: 'border-box', borderRadius: 12, border: '1px solid var(--gm-line)', backgroundColor: 'var(--gm-card)',
          backgroundImage: `radial-gradient(ellipse 70% 24% at 50% 92%, ${(me.look.shirt || '#94A3B8') + '66'}, transparent 72%)`,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden',
        }}>
          <Npc look={me.look} size={48} bob label={name} />
        </span>
        <span {...TIP_LEVEL} tabIndex={0} aria-label={`Уровень ${lv.level}`} style={{
          position: 'absolute', right: -8, bottom: -5, minWidth: 24, height: 24, boxSizing: 'border-box', padding: '0 5px', borderRadius: 999,
          border: '2px solid var(--gm-strip)', background: 'var(--gm-gold)', color: 'var(--gm-gold-btn-ink)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', fontSize: 12, fontWeight: 800,
        }}>{lv.level}</span>
      </span>
      <div style={{ flex: 'none', width: 170, display: 'flex', flexDirection: 'column', gap: 5 }}>
        <b className="gm-clamp1" style={{ fontSize: 17, lineHeight: '22px', fontWeight: 700 }}>{name}</b>
        <span {...tp('Опыт', `${lv.into} из ${lv.need} до уровня ${lv.level + 1}. ${lv.title}.`)} tabIndex={0}>
          <GBar pct={lv.pct} color="linear-gradient(90deg, #F59E0B, #FBBF24)" height={8} radius={4} label={`Опыт до уровня ${lv.level + 1}: ${lv.pct}%`} />
        </span>
      </div>
      <TopStrip data={data} />
      {e && (
        <span {...tp(TIP_ENERGY['data-tip-t'], `${ENERGY_COLOR[e.level]?.word ? cap(ENERGY_COLOR[e.level].word) + '. ' : ''}${TIP_ENERGY['data-tip']}`)} tabIndex={0}
          style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', minHeight: 36 }}>
          <EnergyBattery value={e.value} level={e.level} size={14} label={`Ваша энергия: ${ENERGY_COLOR[e.level]?.word ?? ''}`} />
        </span>
      )}
    </div>
  )
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

/** Полоса «Мои показатели» (компьютер). */
export const MyTownHud = memo(Hud)

// =====================================================================================
// Общие куски (компьютер и телефон)
// =====================================================================================

/** Кнопка-ссылка на задачу в CRM («Открыть»). */
export function DoneLink({ q, style, children }: { q: QuestTask; style: CSSProperties; children?: ReactNode }) {
  return (
    <Link to={taskLink(q.taskId)} aria-label={`Открыть: «${q.title}» в CRM`} style={style}>
      {children ?? 'Открыть'}
    </Link>
  )
}

const UTIL_ICON: Record<UtilKey, string> = { ai: ICON.bulb, tg: ICON.drop, shift: ICON.heat, rest: ICON.leaf }
const UTIL_COL: Record<UtilKey, string> = { ai: '#FBBF24', tg: '#60A5FA', shift: '#FB923C', rest: '#4ADE80' }
const CH_KEY: Record<UtilKey, UtilityKey> = { ai: 'light', tg: 'water', shift: 'heat', rest: 'garden' }

/**
 * Оснащение дома: четыре прибора (свет, вода, тепло, сад) — горит или нет и чего не хватает,
 * значки оснащения (ноутбук, камера…) и свои свойства. Отмечает основатель (v3, п.10).
 */
export function HomeEquip({ me }: { me: GamePerson }) {
  const u = me.util
  const props = me.props ?? []
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px 10px' }}>
        {UTIL_ORDER.map((k) => {
          const ch = u.channels?.find(c => c.key === CH_KEY[k])
          const v = ch ? ch.on : u[k]
          const m = UTIL_META[k]
          const why = ch?.missing.length ? `нет: ${ch.missing.join(', ')}` : v == null ? 'не сегодня' : v ? m.on : m.off
          return (
            <li key={k} {...tp(m.name, `${cap(why)}.${v === false && !ch?.missing.length ? ' ' + m.fix : ''}`)} tabIndex={0}
              style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 28, fontSize: 13, color: v ? 'var(--gm-text)' : 'var(--gm-muted)' }}>
              <Ico d={UTIL_ICON[k]} size={16} sw={2.2} style={{ color: v ? UTIL_COL[k] : 'var(--gm-muted)' }} />
              <span className="gm-clamp1" style={{ minWidth: 0 }}>{m.name}{v === false ? ': нет' : ''}</span>
            </li>
          )
        })}
      </ul>
      {props.length > 0 && (
        <ul aria-label="Мои свойства" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {props.filter(x => x.has != null).map(x => (
            <li key={x.id} {...tp(x.name, x.has ? 'Есть. Отмечает основатель.' : 'Нет. Отмечает основатель.')} tabIndex={0}
              style={{ ...pillS(x.has ? 'var(--gm-ok-soft)' : 'var(--gm-card-2)', x.has ? 'var(--gm-ok)' : 'var(--gm-muted)', { height: 26, gap: 5, padding: '0 9px 0 7px' }) }}>
              <PropIco icon={x.icon} size={14} on={x.has} />{x.name}
            </li>
          ))}
        </ul>
      )}
      {!props.length && (u.gear?.length ?? 0) > 0 && (
        <span style={{ fontSize: 12, color: 'var(--gm-muted)' }}>{u.gear!.map(g => g.name).join(' · ')}</span>
      )}
    </div>
  )
}

/** «Подробнее» — свёрнутый блок: неделя, оснащение дома, полка наград, звёзды от основателя. */
export function MoreDetails({ data, extra, showUtil = true }: { data: MyGameView; extra?: ReactNode; showUtil?: boolean }) {
  const me = data.me
  const wk = weekDeltaText(me)
  const wMax = Math.max(me.weekXp, me.lastWeekXp, 1)
  const shelf = data.achievements.filter((a) => a.who === 'all')
  const got = shelf.filter((a) => a.unlocked).length
  const h3: CSSProperties = { margin: 0, fontSize: 14, lineHeight: '18px', fontWeight: 700 }
  return (
    <details className="gm-details" style={{ ...card, padding: 0 }}>
      <summary style={{ minHeight: 44, boxSizing: 'border-box', padding: '0 12px', display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700 }}>
        <Ico d={ICON.chevron} size={16} sw={2.2} className="gm-chev" />
        Подробнее
        <span className="gm-clamp1" style={{ minWidth: 0, fontSize: 12, fontWeight: 500, color: 'var(--gm-muted)' }}>{extra ? 'Цитадель, ' : ''}неделя{showUtil ? ', оснащение' : ''}, награды{data.praise.length ? ', звёзды' : ''}</span>
      </summary>
      <div style={{ padding: '4px 12px 12px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {extra}
        <section aria-labelledby="gm-wk-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <h3 id="gm-wk-h" style={{ ...h3, flex: 1 }}>Ваша неделя</h3>
            <span style={{ fontSize: 12, color: 'var(--gm-muted)' }}>сравнение с собой</span>
          </div>
          {[['Эта неделя', me.weekXp, 'linear-gradient(90deg, #F59E0B, #FDE68A)'], ['Прошлая', me.lastWeekXp, 'var(--gm-muted)']].map(([label, v, color]) => (
            <div key={label as string} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ flex: 'none', width: 76, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{label}</span>
              <GBar pct={Math.round((v as number) / wMax * 100)} color={color as string} height={8} radius={4} style={{ flex: 1 }} />
              <b className="gm-tnum" style={{ flex: 'none', width: 60, textAlign: 'right', fontSize: 13, lineHeight: '18px', fontWeight: 700 }}>+{v as number}</b>
            </div>
          ))}
          <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, color: wk.up ? 'var(--gm-ok)' : 'var(--gm-muted)' }}>
            +{me.weekXp} опыта за неделю — {wk.text}
          </span>
          <GameLink to="/game/rules" style={{ alignSelf: 'flex-start', minHeight: 32, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--gm-accent-text)' }}>
            Как начисляется опыт<Ico d="M5 12h14 M13 6l6 6-6 6" size={16} sw={2.2} />
          </GameLink>
        </section>

        {showUtil && <section aria-labelledby="gm-util-h" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h3 id="gm-util-h" {...TIP_UTILS} style={h3}>Оснащение дома</h3>
          <HomeEquip me={me} />
        </section>}

        {shelf.length > 0 && (
          <section aria-labelledby="gm-shelf-h" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <h3 id="gm-shelf-h" style={{ ...h3, flex: 1 }}>Полка наград</h3>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--gm-muted)' }}>получено {got} из {shelf.length}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px 10px' }}>
              {shelf.map((a) => (
                <div key={a.id} role="group" aria-label={a.name + (a.unlocked ? ': получена' : ': пока закрыта — ' + a.rule)} {...tp(a.name, a.rule)}
                  style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, minHeight: 32 }}>
                  <span style={{ flex: 'none', width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Badge icon={a.icon} tier={a.tier} locked={!a.unlocked} size={30} label={a.name} />
                  </span>
                  {a.unlocked ? (
                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <b className="gm-clamp1" style={{ fontSize: 12, lineHeight: '15px', fontWeight: 700 }}>{a.name}</b>
                      <span style={{ fontSize: 12, lineHeight: '15px', fontWeight: 600, color: 'var(--gm-ok)' }}>получена</span>
                    </span>
                  ) : (
                    <span className="gm-clamp2" style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gm-muted)' }}>{a.rule}</span>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {data.praise.length > 0 && (
          <section aria-labelledby="gm-praise-h" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h3 id="gm-praise-h" style={{ ...h3, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--gm-gold-text)' }}>
              <Ico d={ICON.star} size={15} fill="currentColor" stroke="none" />Звёзды от основателя
            </h3>
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {data.praise.map((p) => (
                <li key={p.id} style={{ fontSize: 13, lineHeight: '18px' }}>
                  <b style={{ fontWeight: 700 }}>{firstName(p.fromName)}:</b> {p.text}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </details>
  )
}

// =====================================================================================
// Правая колонка (компьютер)
// =====================================================================================

function Panel({ data, onOpenChest, chestPending, extra }: { data: MyGameView; onOpenChest: () => void; chestPending: boolean; extra?: ReactNode }) {
  const [shop, setShop] = useState(false)
  return (
    <div style={{ boxSizing: 'border-box', background: 'var(--gm-bg)', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <TodayQuests data={data} onOpenChest={onOpenChest} chestPending={chestPending} />
      {data.coins && <RewardGoalCard coins={data.coins} onOpen={() => setShop(true)} />}
      <CraftCard craft={data.craft} />
      <GoalsPanel className="gm-goals" isFounder={data.me.role === 'founder'} />
      {extra}
      <MoreDetails data={data} />
      <RewardsShopSheet open={shop} onClose={() => setShop(false)} canClaim={data.me.role !== 'founder'} />
    </div>
  )
}

/** Правая колонка «Моего города» (компьютер): содержимое панели StageSide id="me". */
export default memo(Panel)
