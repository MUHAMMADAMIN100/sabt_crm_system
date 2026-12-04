/**
 * «Мой город» — карточка игрока, перенос из EmployeeTown.dc.html:
 * - MyTownHud — полоса «Мои показатели» под заголовком (портрет, имя без фамилии и без должности,
 *   звание и уровень, опыт, серия, энергия, своя смена через PresenceDot, строители);
 * - MyTownPanel (по умолчанию) — правая колонка: квесты дня с сундуком и квест-подсказкой
 *   «коммуналки», серия, своя зарплата (только если salary не null), «Подробнее» (свёрнуто):
 *   неделя, коммуналка дома, полка наград, звёзды от основателя.
 * «Сделано» ведёт на саму задачу в CRM — игра ничего не закрывает за человека.
 */
import { memo, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import Badge from '@/components/game/Badge'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import GameLink from '@/lib/game/GameLink'
import { useRise } from '@/lib/game/gameMotion'
import { money, monthLabel } from '@/pages/finance/finlib'
import type { CrmStatus, GamePerson, MyGameView, QuestTask, SalaryView } from '@/types/game'
import { UTIL_META } from '../../gameUi'
import {
  days, firstName, firstUtilOff, houseColorAt, houseOfQuest, houseShort, monthIn, nextTitleText, questTime, restoreOpen,
  shiftView, streakView, taskLink, weekDeltaText, weekday, UTIL_ORDER, type UtilKey,
} from './meLogic'
import { ChestDesk, GBar, ICON, Ico } from './meUi'
import './me.css'

const card: CSSProperties = { boxSizing: 'border-box', borderRadius: 14, border: '1px solid var(--gm-line)', background: 'var(--gm-card)' }
const pillS = (bg: string, fg: string, extra?: CSSProperties): CSSProperties => ({
  height: 20, padding: '0 7px', borderRadius: 999, background: bg, color: fg, display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', ...extra,
})
const tile = (bg: string, fg: string, size = 34): CSSProperties => ({
  flex: 'none', width: size, height: size, borderRadius: 10, background: bg, color: fg, display: 'flex', alignItems: 'center', justifyContent: 'center',
})
const sep = <span aria-hidden="true" style={{ flex: 'none', width: 1, height: 36, background: 'var(--gm-line)' }} />

// =====================================================================================
// Полоса «Мои показатели»
// =====================================================================================

function Hud({ data }: { data: MyGameView }) {
  const me = data.me
  const lv = me.level
  const name = firstName(me.name)
  const sh = shiftView(me)
  const xpUp = useRise(me.xp)
  const streakOn = me.streak > 0
  const b = data.builders
  return (
    <div role="group" aria-label="Мои показатели" style={{
      minHeight: 74, boxSizing: 'border-box', padding: '8px 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px',
      background: 'var(--gm-strip)', borderTop: '1px solid var(--gm-line)', borderBottom: '1px solid var(--gm-line)',
    }}>
      <span aria-hidden="true" style={{
        flex: 'none', width: 50, height: 60, boxSizing: 'border-box', borderRadius: 12, border: '1px solid var(--gm-line)', backgroundColor: 'var(--gm-card)',
        backgroundImage: `radial-gradient(ellipse 70% 24% at 50% 92%, ${(me.look.shirt || '#94A3B8') + '66'}, transparent 72%)`,
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden',
      }}>
        <Npc look={me.look} size={48} bob label={name} />
      </span>
      <div style={{ flex: 'none', width: 150, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <b className="gm-clamp1" style={{ fontSize: 17, lineHeight: '22px', fontWeight: 700 }}>{name}</b>
        <span className="gm-clamp1" style={{ fontSize: 13, lineHeight: '17px', color: 'var(--gm-muted)' }}>{lv.title}, ур. {lv.level}</span>
      </div>
      <div role="group" aria-label={`Опыт: ${lv.into} из ${lv.need} до уровня ${lv.level + 1}`} style={{ position: 'relative', flex: 'none', width: 210, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
          Опыт<b className="gm-tnum" style={{ marginLeft: 'auto', fontSize: 14, lineHeight: '16px', color: 'var(--gm-text)' }}>{lv.into} из {lv.need}</b>
        </span>
        <GBar pct={lv.pct} color="linear-gradient(90deg, #F59E0B, #FBBF24)" height={8} radius={4} />
        <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gm-muted)' }}>{nextTitleText(me)}</span>
        {xpUp && (
          <span key={xpUp.key} aria-hidden="true" className="gm-pop" style={{ ...pillS('var(--gm-gold)', 'var(--gm-gold-btn-ink)'), position: 'absolute', right: 0, top: -22, pointerEvents: 'none' }}>
            +{xpUp.delta} опыта
          </span>
        )}
      </div>
      {sep}
      <div style={{ flex: 'none', width: 162, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-hidden="true" style={tile(streakOn ? 'var(--gm-flame-soft)' : 'var(--gm-card-2)', streakOn ? 'var(--gm-flame)' : 'var(--gm-muted)')}><Ico d={ICON.flame} size={18} fill="currentColor" stroke="none" /></span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <b className="gm-clamp1" style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>{streakOn ? days(me.streak) + ' подряд' : 'Серия на паузе'}</b>
          <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>лучшая — {days(me.bestStreak)}</span>
        </span>
      </div>
      {me.energy && (
        <>
          {sep}
          <div role="group" aria-label={`Энергия ${me.energy.value}%${me.energy.reasons.length ? ': ' + me.energy.reasons.join(', ') : ''}`}
            style={{ flex: 'none', width: 186, display: 'flex', alignItems: 'center', gap: 8 }}>
            <EnergyBattery value={me.energy.value} level={me.energy.level} size={14} label={`Ваша энергия ${me.energy.value}%`} />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
              <b className="gm-clamp1" style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>Энергия: {ENERGY_COLOR[me.energy.level]?.word ?? ''}</b>
              <span className="gm-clamp1" title={me.energy.reasons.join(' · ')} style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
                {me.energy.reasons[0] ?? 'нагрузка в норме'}
              </span>
            </span>
          </div>
        </>
      )}
      {sh && me.crm && (
        <>
          {sep}
          <div role="group" aria-label={`Смена сегодня: ${me.crm.statusText}. ${sh.sub}`} style={{ flex: 'none', width: 214, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden="true" style={tile('var(--gm-tip-bg)', 'var(--gm-work)')}><Ico d={ICON.clock} size={18} sw={2.2} /></span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                <PresenceDot presence={presenceFromCrm(me.crm.status)} text={me.crm.statusText} size={8} />
                <b style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>{sh.title}</b>
                {sh.chip && <span style={pillS(sh.late ? 'var(--gm-flame-soft)' : 'var(--gm-ok-soft)', sh.late ? 'var(--gm-flame)' : 'var(--gm-ok)')}>{sh.chip}</span>}
              </span>
              <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{sh.sub}</span>
            </span>
          </div>
        </>
      )}
      {sep}
      <div style={{ flex: 'none', width: 178, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span aria-hidden="true" style={tile('var(--gm-card-2)', 'var(--gm-text)')}><Ico d={ICON.hammer} size={18} sw={2.2} /></span>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
          <b className="gm-clamp1" style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>Строители: {b.busy} из {b.total}</b>
          <span className="gm-clamp1" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{b.busy >= b.total ? 'все на стройках' : b.busy ? 'один свободен — возьмите задачу' : 'свободны — возьмите задачу'}</span>
        </span>
      </div>
    </div>
  )
}

/** Полоса «Мои показатели» (компьютер). */
export const MyTownHud = memo(Hud)

// =====================================================================================
// Общие куски (компьютер и телефон)
// =====================================================================================

const HIDE_KEY = 'game.salary.hidden'
/** Скрыть суммы зарплаты (запоминается; тот же ключ, что у прежней страницы). */
export function useHiddenMoney(): [boolean, () => void] {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY) === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem(HIDE_KEY, hidden ? '1' : '0') } catch { /* приватный режим — не запоминаем */ } }, [hidden])
  return [hidden, () => setHidden((v) => !v)]
}

/** «Опозданий в декабре: 2, основатель простил: 1» — для заметки под зарплатой. */
export function lateNote(crm: CrmStatus | null): string {
  if (!crm) return ''
  const s = [crm.lateMonth ? `опозданий в ${monthIn()}: ${crm.lateMonth}` : `в ${monthIn()} без опозданий`,
    crm.forgiven ? `основатель простил: ${crm.forgiven}` : '', crm.fined ? `со штрафом: ${crm.fined}` : ''].filter(Boolean).join(', ')
  return s.charAt(0).toUpperCase() + s.slice(1) + '.'
}

/** Пояснение к зарплате — подсказкой при наведении (05.12.2026). */
export const SALARY_HINT = 'Игра зарплату не меняет — цифры из «Финансов» и KPI, штрафы решает основатель'

export const salaryMonth = (s: SalaryView) => monthLabel(s.ym, true).replace(/\s\d{4}$/, '')

/** Кнопка-ссылка «Сделано» → задача в CRM. */
export function DoneLink({ q, style, children }: { q: QuestTask; style: CSSProperties; children?: ReactNode }) {
  return (
    <Link to={taskLink(q.taskId)} aria-label={`Сделано: открыть задачу «${q.title}» в CRM и закрыть её там`} style={style}>
      {children ?? 'Сделано'}
    </Link>
  )
}

/** Квест-подсказка «коммуналки» (uq макета): первая выключенная услуга дома. */
export function UtilQuest({ me }: { me: GamePerson }) {
  const k = firstUtilOff(me)
  if (!k) return null
  const m = UTIL_META[k]
  const care = k === 'rest'
  const ink = care ? 'var(--gm-ok)' : 'var(--gm-gold-text)'
  const d = k === 'ai' ? ICON.bulb : k === 'tg' ? ICON.drop : k === 'shift' ? ICON.heat : ICON.leaf
  const btn = k === 'ai' ? 'Подключить' : k === 'tg' ? 'Привязать' : null
  return (
    <article aria-label={care ? 'Забота о себе' : 'Квест-подсказка'} style={{ display: 'flex', gap: 10, alignItems: 'center', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 14, border: `1.5px dashed ${ink}`, background: 'var(--gm-card)' }}>
      <span aria-hidden="true" style={tile(care ? 'var(--gm-ok-soft)' : 'var(--gm-gold-soft)', ink, 36)}><Ico d={d} size={20} sw={2.2} /></span>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 700, color: ink }}>{care ? 'Забота о себе · без опыта' : 'Квест-подсказка'}</span>
        <b className="gm-clamp2" style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>
          {care ? 'Сад завял: ' + (me.util.weekHours ? me.util.weekHours + ' ч за неделю' : 'много часов') : m.fix}
        </b>
        <span className="gm-clamp2" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
          {care ? m.fix : `${m.name} в вашем доме — ${m.off}`}
        </span>
      </div>
      {btn && m.link && (
        <Link to={m.link.to} aria-label={`${btn}: ${m.link.label}`} style={{
          flex: 'none', height: 36, padding: '0 12px', borderRadius: 10, background: 'var(--gm-gold)', color: 'var(--gm-gold-btn-ink)', display: 'inline-flex',
          alignItems: 'center', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
        }}>{btn}</Link>
      )}
    </article>
  )
}

const UTIL_ICON: Record<UtilKey, string> = { ai: ICON.bulb, tg: ICON.drop, shift: ICON.heat, rest: ICON.leaf }
const UTIL_COL: Record<UtilKey, string> = { ai: '#FBBF24', tg: '#60A5FA', shift: '#FB923C', rest: '#4ADE80' }

/** «Подробнее» — свёрнутый блок: неделя, коммуналка дома, полка наград, звёзды от основателя. */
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
        <span className="gm-clamp1" style={{ minWidth: 0, fontSize: 12, fontWeight: 500, color: 'var(--gm-muted)' }}>{extra ? 'Цитадель, ' : ''}неделя{showUtil ? ', коммуналка' : ''}, награды{data.praise.length ? ', звёзды' : ''}</span>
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

        {showUtil && <section aria-labelledby="gm-util-h" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <h3 id="gm-util-h" style={{ ...h3, flex: 1 }}>Коммуналка дома</h3>
            <span style={pillS(me.util.offCount ? 'var(--gm-gold-soft)' : 'var(--gm-ok-soft)', me.util.offCount ? 'var(--gm-gold-text)' : 'var(--gm-ok)', { maxWidth: 170 })}>
              <span className="gm-clamp1" style={{ minWidth: 0 }}>{me.util.summary}</span>
            </span>
          </div>
          {UTIL_ORDER.map((k) => {
            const v = me.util[k], m = UTIL_META[k]
            const off = v === false
            const text = v == null ? `${m.name}: не сегодня` : v ? `${m.name} — ${m.on}` : `${m.name} — ${m.off}${k === 'rest' && me.util.weekHours ? ` (${me.util.weekHours} ч за неделю)` : ''}`
            return (
              <div key={k} role="group" aria-label={text + (off ? '. Как включить: ' + m.fix : '')} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '17px' }}>
                  <Ico d={UTIL_ICON[k]} size={15} sw={2.2} style={{ color: v ? UTIL_COL[k] : 'var(--gm-muted)' }} />
                  <span className="gm-clamp1" style={{ flex: 1, minWidth: 0 }}>{text}</span>
                  <Ico d={v ? ICON.check : v == null ? ICON.dash : ICON.dot} size={14} sw={3} style={{ color: v ? 'var(--gm-ok)' : v == null ? 'var(--gm-muted)' : 'var(--gm-gold-text)' }} />
                </span>
                {off && (
                  <span style={{ paddingLeft: 21, fontSize: 12, lineHeight: '16px', color: 'var(--gm-gold-text)' }}>
                    {m.fix}{m.link && <> <Link to={m.link.to} style={{ textDecoration: 'underline', textUnderlineOffset: 2 }}>{m.link.label}</Link></>}
                  </span>
                )}
              </div>
            )
          })}
        </section>}

        {shelf.length > 0 && (
          <section aria-labelledby="gm-shelf-h" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <h3 id="gm-shelf-h" style={{ ...h3, flex: 1 }}>Полка наград</h3>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--gm-muted)' }}>получено {got} из {shelf.length}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px 10px' }}>
              {shelf.map((a) => (
                <div key={a.id} role="group" aria-label={a.name + (a.unlocked ? ': получена' : ': пока закрыта — ' + a.rule)} title={a.name + ' — ' + a.rule}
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

/** Пояснение к пустым квестам — подсказкой, на экране только «Квестов нет» (05.12.2026). */
export const NO_QUESTS_HINT = 'На сегодня квестов нет: ни просрочек, ни дедлайнов. Хороший день, чтобы взять новую задачу'

function Panel({ data, onOpenChest, chestPending }: { data: MyGameView; onOpenChest: () => void; chestPending: boolean }) {
  const me = data.me
  const quests = data.quests
  const doneQ = quests.filter((q) => q.done).length
  const restore = restoreOpen(data) && data.restore ? data.restore.taskId : null
  const sk = streakView(data)
  const colorOf: Record<string, string> = {}
  data.houses.forEach((h, i) => { colorOf[h.id] = houseColorAt(i) })

  return (
    <aside aria-label="Квесты, серия и зарплата" style={{ boxSizing: 'border-box', background: 'var(--gm-bg)', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <section aria-labelledby="gm-q-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <h2 id="gm-q-h" style={{ margin: 0, fontSize: 16, lineHeight: '22px', fontWeight: 700 }}>Квесты дня</h2>
          <span title={`За все квесты вместе с сундуком — ещё +${data.questBonus} опыта`} style={{ fontSize: 12, color: 'var(--gm-muted)' }}>{weekday()}</span>
          <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' }}>{doneQ} из {quests.length}</span>
        </div>
        {quests.length === 0 && (
          <p title={NO_QUESTS_HINT} style={{ margin: 0, fontSize: 13, lineHeight: '18px', color: 'var(--gm-muted)' }}>Квестов нет</p>
        )}
        {quests.map((q) => {
          const H0 = houseOfQuest(q, data.houses)
          const tag = restore === q.taskId ? { text: 'вернёт серию', d: ICON.flame, fg: 'var(--gm-flame)', bg: 'var(--gm-flame-soft)', filled: true }
            : q.fromFounder ? { text: 'указ основателя', d: ICON.scroll, fg: 'var(--gm-gold-text)', bg: 'var(--gm-gold-soft)', filled: false }
              : H0 ? { text: houseShort(H0.name), d: ICON.home, fg: 'var(--gm-accent-text)', bg: 'var(--gm-tip-bg)', filled: false }
                : q.projectName ? { text: q.projectName, d: ICON.briefcase, fg: 'var(--gm-accent-text)', bg: 'var(--gm-tip-bg)', filled: false } : null
          return (
            <article key={q.taskId} style={{
              position: 'relative', display: 'flex', gap: 10, alignItems: 'center', minHeight: 62, boxSizing: 'border-box', padding: '8px 10px 8px 14px', borderRadius: 14,
              border: `1px solid ${q.done ? 'var(--gm-line)' : q.late ? 'var(--gm-late)' : 'var(--gm-line)'}`, background: q.done ? 'var(--gm-card-2)' : 'var(--gm-card)',
              overflow: 'hidden', opacity: q.done ? 0.78 : 1,
            }}>
              <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: H0 ? colorOf[H0.id] : '#94A3B8' }} />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <b className="gm-clamp2" style={{ fontSize: 14, lineHeight: '18px', fontWeight: 600 }}>{q.title}</b>
                {!q.done && (
                  <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }}>
                    <span style={pillS('var(--gm-gold-soft)', 'var(--gm-gold-text)')}>+{q.xp} опыта</span>
                    <span style={pillS(q.late ? 'var(--gm-late)' : 'var(--gm-card-2)', q.late ? 'var(--gm-late-ink)' : 'var(--gm-text)')}>{(q.late ? '! ' : '') + questTime(q)}</span>
                    {tag && (
                      <span style={pillS(tag.bg, tag.fg, { maxWidth: 150, padding: '0 7px 0 5px', gap: 3, fontWeight: 600 })}>
                        <Ico d={tag.d} size={12} sw={2.2} fill={tag.filled ? 'currentColor' : 'none'} stroke={tag.filled ? 'none' : 'currentColor'} />
                        <span className="gm-clamp1" style={{ minWidth: 0 }}>{tag.text}</span>
                      </span>
                    )}
                  </span>
                )}
              </div>
              {q.done ? (
                <span style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 700, color: 'var(--gm-ok)', whiteSpace: 'nowrap' }}>
                  <Ico d={ICON.check} size={16} sw={3} />Сделано · +{q.xp}
                </span>
              ) : (
                <DoneLink q={q} style={{
                  flex: 'none', height: 38, padding: '0 14px', borderRadius: 10, background: 'var(--gm-accent)', color: '#FFFFFF', display: 'inline-flex',
                  alignItems: 'center', fontSize: 13, fontWeight: 700,
                }} />
              )}
            </article>
          )
        })}
        <UtilQuest me={me} />
        {quests.length > 0 && (
          <div role="status" title={data.chestOpened ? 'Опыт и украшение — в вашем городе' : `Закройте все квесты дня — +${data.questBonus} опыта и украшение для города`} style={{
            display: 'flex', gap: 10, alignItems: 'center', padding: '8px 12px 8px 8px', borderRadius: 14,
            border: `1.5px solid ${data.chestOpened || data.chestAvailable ? 'var(--gm-gold)' : 'var(--gm-gold-line)'}`, background: data.chestOpened ? 'var(--gm-gold-soft)' : 'var(--gm-card)',
          }}>
            <ChestDesk open={data.chestOpened} />
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <b style={{ fontSize: 13, lineHeight: '17px', fontWeight: 700 }}>
                {data.chestOpened ? 'Сундук открыт!' : `Сундук дня · +${data.questBonus}`}
              </b>
              <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
                {data.chestOpened ? `+${data.questBonus} опыта` : `сделано ${doneQ} из ${quests.length}`}
              </span>
            </span>
            {data.chestAvailable && !data.chestOpened ? (
              <button type="button" onClick={onOpenChest} disabled={chestPending} aria-label="Открыть сундук" aria-busy={chestPending} style={{
                flex: 'none', height: 36, padding: '0 12px', border: 0, borderRadius: 10, background: 'var(--gm-gold)', color: 'var(--gm-gold-btn-ink)',
                fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
              }}>{chestPending ? 'Открываем…' : 'Открыть'}</button>
            ) : (
              <span aria-hidden="true" style={{ display: 'flex', gap: 4 }}>
                {quests.map((q) => <i key={q.taskId} style={{ width: 10, height: 10, borderRadius: '50%', background: q.done ? 'var(--gm-gold)' : 'var(--gm-track)', display: 'inline-block' }} />)}
              </span>
            )}
          </div>
        )}
      </section>

      <section aria-label={`${sk.title}. ${sk.hint}`} title={sk.hint} style={{ ...card, display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px 10px 10px' }}>
        <span aria-hidden="true" style={tile(sk.lit ? 'var(--gm-flame-soft)' : 'var(--gm-card-2)', sk.lit ? 'var(--gm-flame)' : 'var(--gm-muted)', 36)}><Ico d={ICON.flame} size={20} fill="currentColor" stroke="none" /></span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <b style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>{sk.title}</b>
            {sk.restoreId && (
              <Link to={taskLink(sk.restoreId)} aria-label={`Показать задачу: ${sk.hint}`} style={{
                flex: 'none', height: 26, padding: '0 10px', borderRadius: 8, border: '1px solid var(--gm-line)', color: 'var(--gm-accent-text)', display: 'inline-flex',
                alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
              }}><Ico d={ICON.pin} size={12} sw={2.4} />Показать</Link>
            )}
          </span>
          {sk.text && <span style={{ fontSize: 12, lineHeight: '17px' }}>{sk.text}</span>}
        </div>
      </section>

      {me.salary && <SalaryDesk s={me.salary} crm={me.crm} />}

      <MoreDetails data={data} />
    </aside>
  )
}

function SalaryDesk({ s, crm }: { s: SalaryView; crm: CrmStatus | null }) {
  const [hidden, toggle] = useHiddenMoney()
  const v = (n: number) => (hidden ? '• • •' : money(n))
  const rows: [string, number][] = [['Оклад', s.salary], ['Бонусы', s.bonus], ['Штрафы', s.fine], ['Аванс', s.advance]]
  return (
    <section aria-labelledby="gm-sal-h" title={SALARY_HINT} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Ico d={ICON.wallet} size={16} sw={2.2} style={{ color: 'var(--gm-ok)' }} />
        <h2 id="gm-sal-h" style={{ margin: 0, flex: 1, fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>Моя зарплата за {salaryMonth(s)}</h2>
        <span style={pillS('var(--gm-card-2)', 'var(--gm-muted)', { padding: '0 8px 0 6px', gap: 4, fontWeight: 600 })}><Ico d={ICON.lock} size={12} sw={2.4} />видите только вы</span>
      </div>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <b className="gm-tnum" aria-label={hidden ? 'К выплате: скрыто' : undefined} style={{ fontSize: 22, lineHeight: '26px', fontWeight: 700 }}>{v(s.toPay)}</b>
        <span style={{ fontSize: 12, color: 'var(--gm-muted)' }}>к выплате</span>
        <button type="button" onClick={toggle} aria-pressed={hidden} style={{
          marginLeft: 'auto', height: 28, padding: '0 8px', borderRadius: 8, border: '1px solid var(--gm-line)', background: 'transparent', color: 'var(--gm-muted)',
          fontSize: 12, fontWeight: 600, cursor: 'pointer',
        }}>{hidden ? 'Показать' : 'Скрыть'}</button>
      </span>
      <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, color: 'var(--gm-ok)' }}>
        {crm?.kpiPct != null ? `KPI ${crm.kpiPct}% · ` : ''}уже выплачено {v(s.paid)}
      </span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px 6px' }}>
        {rows.map(([label, n]) => (
          <span key={label} style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '3px 8px', borderRadius: 8, background: 'var(--gm-card-2)' }}>
            <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{label}</span>
            <b className="gm-tnum" style={{ marginLeft: 'auto', fontSize: 13, lineHeight: '17px', fontWeight: 700, whiteSpace: 'nowrap' }}>{v(n)}</b>
          </span>
        ))}
      </div>
      <span title={crm?.lateNotice ? 'Вы предупредили об опоздании заранее' : undefined} style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>
        {lateNote(crm)}
      </span>
    </section>
  )
}

/** Правая колонка «Моего города» (компьютер). */
export default memo(Panel)
