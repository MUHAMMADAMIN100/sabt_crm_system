/**
 * «Мой город» v3 (05.12.2026, п.3, п.11, п.14): для сотрудника — максимально просто.
 * - CoinsStat — счётчик монет: растёт — монета взлетает, число подпрыгивает;
 * - TopStrip — три вещи сверху: монеты, серия, сундук «k из n»;
 * - TodayQuests — «Сегодня»: до 3 задач дня («Открыть» → задача в CRM) и большой сундук;
 * - CraftCard — ремесло роли (Мастерская, Лента, Выезд, Воронка, Лаборатория, Ратуша, Задачи):
 *   работы в процессе этапами, сложность, «без правок»; правило — одной фразой в подсказке.
 * Опыт, вес, формулы — только в подсказках. Денег нет нигде.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useRise } from '@/lib/game/gameMotion'
import type { CraftUnit, CraftView, MyGameView, QuestTask } from '@/types/game'
import { Coin, TIP_CHEST, TIP_COINS, TIP_STREAK, tp } from '../../rewards/rewardUi'
import { Hint } from '../../gameUi'
import '../../rewards/rewards.css'
import { days, houseColorAt, houseOfQuest, houseShort, questTime, restoreOpen, taskLink, weekday } from './meLogic'
import { ChestMob, ICON, Ico } from './meUi'

const pill = (bg: string, fg: string, extra?: CSSProperties): CSSProperties => ({
  height: 22, padding: '0 8px', borderRadius: 999, background: bg, color: fg, display: 'inline-flex', alignItems: 'center', gap: 4,
  fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', ...extra,
})

/** Куда ведёт «Открыть»: шаг дня — на работу ремесла, иначе — на задачу в CRM. */
export function questHref(q: QuestTask, data: MyGameView): string {
  if (q.kind === 'step' && q.unitId) {
    const u = data.craft?.units.find(x => x.id === q.unitId)
    if (u?.link) return u.link
  }
  return taskLink(q.taskId)
}

// ─── монеты ─────────────────────────────────────────────────────────────────

export function CoinsStat({ balance, size = 'md' }: { balance: number; size?: 'md' | 'lg' }) {
  const up = useRise(balance, 900)
  const big = size === 'lg'
  return (
    <span {...TIP_COINS} tabIndex={0} role="img" aria-label={`Монеты: ${balance}`}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, outline: 'none' }}>
      <Coin size={big ? 22 : 20} />
      <b key={up?.key ?? 0} className={up ? 'grw-bump' : undefined} style={{ display: 'inline-block', fontSize: big ? 18 : 17, lineHeight: '22px', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{balance}</b>
      {up && (
        <span key={up.key} aria-hidden="true" className="grw-fly" style={{
          position: 'absolute', left: 0, top: -6, display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 13, fontWeight: 800, color: 'var(--gm-gold-text)', pointerEvents: 'none', whiteSpace: 'nowrap',
        }}>+{up.delta}<Coin size={14} /></span>
      )}
    </span>
  )
}

// ─── три вещи сверху ────────────────────────────────────────────────────────

export function TopStrip({ data, size = 'md' }: { data: MyGameView; size?: 'md' | 'lg' }) {
  const me = data.me
  const qs = data.quests
  const done = qs.filter(q => q.done).length
  const lit = me.streak > 0
  const chestOn = data.chestOpened || data.chestAvailable
  const item: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: size === 'lg' ? 40 : 36, padding: '0 12px', borderRadius: 12,
    background: 'var(--gm-card)', border: '1px solid var(--gm-line)', fontSize: 15, fontWeight: 700,
  }
  return (
    <div role="group" aria-label="Монеты, серия и сундук" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {data.coins && <span style={item}><CoinsStat balance={data.coins.balance} size={size} /></span>}
      <span {...TIP_STREAK} tabIndex={0} style={{ ...item, color: lit ? 'var(--gm-text)' : 'var(--gm-muted)' }}
        aria-label={lit ? `Серия: ${days(me.streak)} без просрочек` : `Серия: 0. Лучшая — ${days(me.bestStreak)}`}>
        <Ico d={ICON.flame} size={18} fill={lit ? 'var(--gm-flame)' : 'none'} stroke={lit ? 'none' : 'currentColor'} />
        <span aria-hidden="true">{me.streak}</span>
      </span>
      {qs.length > 0 && (
        <span {...TIP_CHEST} tabIndex={0} style={{ ...item, color: chestOn ? 'var(--gm-gold-text)' : 'var(--gm-text)' }}
          aria-label={data.chestOpened ? 'Сундук дня открыт' : `Сундук дня: сделано ${done} из ${qs.length}`}>
          <span aria-hidden="true" style={{ fontSize: 17, lineHeight: 1 }}>🎁</span>
          <span aria-hidden="true">{data.chestOpened ? '✓' : `${done}/${qs.length}`}</span>
        </span>
      )}
    </div>
  )
}

// ─── сегодня: задачи дня и большой сундук ───────────────────────────────────

export function TodayQuests({ data, onOpenChest, chestPending, phone = false }: {
  data: MyGameView; onOpenChest: () => void; chestPending: boolean; phone?: boolean
}) {
  const quests = data.quests.slice(0, 3)
  const doneN = data.quests.filter(q => q.done).length
  const restore = restoreOpen(data) && data.restore ? data.restore.taskId : null
  const colorOf: Record<string, string> = {}
  data.houses.forEach((h, i) => { colorOf[h.id] = houseColorAt(i) })
  return (
    <section aria-labelledby="gm-today-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h2 id="gm-today-h" {...tp('Задачи дня', 'До трёх задач: просроченные, на сегодня и от основателя. Закройте все — откроется сундук.')}
          style={{ margin: 0, fontSize: phone ? 17 : 16, lineHeight: '22px', fontWeight: 700 }}>Сегодня</h2>
        {phone && <Hint k="quests" size={16} style={{ alignSelf: 'center' }} />}
        <span style={{ fontSize: 12, color: 'var(--gm-muted)' }}>{weekday()}</span>
      </div>
      {quests.length === 0 && (
        <p {...tp('Задач на сегодня нет', 'Ни просрочек, ни дедлайнов. Хороший день, чтобы взять новую задачу.')} style={{ margin: 0, fontSize: 14, color: 'var(--gm-muted)' }}>Задач на сегодня нет</p>
      )}
      {quests.map(q => {
        const h = houseOfQuest(q, data.houses)
        const step = q.kind === 'step'
        const tag = restore === q.taskId ? { text: 'вернёт серию', fg: 'var(--gm-flame)', bg: 'var(--gm-flame-soft)' }
          : q.fromFounder ? { text: 'от основателя', fg: 'var(--gm-gold-text)', bg: 'var(--gm-gold-soft)' }
            : step ? { text: 'шаг дня', fg: 'var(--gm-accent-text)', bg: 'var(--gm-tip-bg)' }
              : h ? { text: houseShort(h.name), fg: 'var(--gm-accent-text)', bg: 'var(--gm-tip-bg)' } : null
        const xpTip = step
          ? 'Сегодня двиньте работу дальше: время по задаче, этап карточки или шаг лида.'
          : `За задачу в срок — опыт и монеты${q.weight && q.weight > 1 ? `, сложная ×${q.weight} — больше` : ''}. Опыт: +${q.xp}.`
        return (
          <article key={q.taskId + (q.unitId ?? '')} style={{
            position: 'relative', display: 'flex', gap: 10, alignItems: 'center', minHeight: 58, boxSizing: 'border-box', padding: '8px 10px 8px 14px', borderRadius: 14,
            border: `1px solid ${!q.done && q.late ? 'var(--gm-late)' : 'var(--gm-line)'}`, background: q.done ? 'var(--gm-card-2)' : 'var(--gm-card)', overflow: 'hidden', opacity: q.done ? 0.8 : 1,
          }}>
            <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: h ? colorOf[h.id] : q.done ? 'var(--gm-ok)' : '#94A3B8' }} />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <b className="gm-clamp2" {...tp(q.done ? 'Сделано' : 'Что даст', xpTip)} style={{ fontSize: 14, lineHeight: '18px', fontWeight: 600 }}>{q.title}</b>
              {!q.done && (
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  <span style={pill(q.late ? 'var(--gm-late)' : 'var(--gm-card-2)', q.late ? 'var(--gm-late-ink)' : 'var(--gm-text)')}>{(q.late ? '! ' : '') + questTime(q)}</span>
                  {tag && <span className="gm-clamp1" style={pill(tag.bg, tag.fg, { maxWidth: 160 })}>{tag.text}</span>}
                </span>
              )}
            </div>
            {q.done ? (
              <span style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 700, color: 'var(--gm-ok)' }}>
                <Ico d={ICON.check} size={16} sw={3} />Готово
              </span>
            ) : (
              <Link to={questHref(q, data)} aria-label={`Открыть: «${q.title}» в CRM`} style={{
                flex: 'none', height: phone ? 44 : 38, padding: '0 14px', borderRadius: 10, background: 'var(--gm-accent)', color: '#FFFFFF', display: 'inline-flex',
                alignItems: 'center', fontSize: 13, fontWeight: 700,
              }}>Открыть</Link>
            )}
          </article>
        )
      })}
      {data.quests.length > 0 && (
        <BigChest open={data.chestOpened} ready={data.chestAvailable && !data.chestOpened} done={doneN} total={data.quests.length}
          onOpen={onOpenChest} pending={chestPending} />
      )}
    </section>
  )
}

const BURST = [0, 60, 120, 180, 240, 300]

/** Сундук 96 px: закрыт («1 из 3») → всё сделано — покачивается, «Открыть сундук» → открыт, лучи и монеты. */
export function BigChest({ open, ready, done, total, onOpen, pending }: {
  open: boolean; ready: boolean; done: number; total: number; onOpen: () => void; pending: boolean
}) {
  const was = useRef(open)
  const [burst, setBurst] = useState(0)
  useEffect(() => {
    if (open && !was.current) {
      setBurst(Date.now())
      const t = setTimeout(() => setBurst(0), 1000)
      was.current = open
      return () => clearTimeout(t)
    }
    was.current = open
  }, [open])
  return (
    <div role="status" {...TIP_CHEST} style={{
      position: 'relative', display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px', borderRadius: 16,
      border: `1.5px solid ${open || ready ? 'var(--gm-gold)' : 'var(--gm-gold-line)'}`, background: open ? 'var(--gm-gold-soft)' : 'var(--gm-card)',
    }}>
      <span aria-hidden="true" className={ready ? 'grw-wobble' : undefined} style={{ position: 'relative', flex: 'none', width: 96, height: 84, display: 'block' }}>
        <span style={{ position: 'absolute', left: 0, top: 0, width: 64, height: 56, transform: 'scale(1.5)', transformOrigin: '0 0' }}>
          <ChestMob open={open} />
        </span>
        {burst > 0 && (
          <span key={burst} className="grw-burst">
            {BURST.map(a => <i key={a} style={{ ['--a' as string]: `${a}deg`, animationDelay: `${a / 3000}s` } as CSSProperties} />)}
          </span>
        )}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <b className={open || ready ? undefined : 'g-term'} style={{ alignSelf: 'flex-start', fontSize: 15, lineHeight: '20px', fontWeight: 700 }}>{open ? 'Сундук открыт!' : ready ? 'Сундук готов!' : 'Сундук дня'}</b>
        {open ? (
          <span style={{ fontSize: 13, color: 'var(--gm-muted)' }}>До завтра</span>
        ) : ready ? (
          <button type="button" onClick={onOpen} disabled={pending} aria-busy={pending} style={{
            alignSelf: 'flex-start', height: 44, padding: '0 16px', border: 0, borderRadius: 12, background: 'var(--gm-gold)', color: 'var(--gm-gold-btn-ink)',
            fontSize: 14, fontWeight: 800, cursor: 'pointer',
          }}>{pending ? 'Открываем…' : 'Открыть сундук'}</button>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--gm-muted)' }}>
            <Ico d={ICON.lock} size={14} sw={2.4} />{done} из {total}
            <span aria-hidden="true" style={{ display: 'inline-flex', gap: 4, marginLeft: 4 }}>
              {Array.from({ length: total }).map((_, i) => <i key={i} style={{ width: 9, height: 9, borderRadius: '50%', background: i < done ? 'var(--gm-gold)' : 'var(--gm-track)', display: 'inline-block' }} />)}
            </span>
          </span>
        )}
      </span>
    </div>
  )
}

// ─── ремесло роли ───────────────────────────────────────────────────────────

function UnitRow({ u, phone }: { u: CraftUnit; phone: boolean }) {
  const n = Math.max(1, u.stages.length)
  const stageName = u.stages[u.stage] ?? ''
  const body = (
    <>
      <span aria-hidden="true" style={{ flex: 'none', width: 4, alignSelf: 'stretch', borderRadius: 2, background: u.color ?? '#94A3B8' }} />
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <b className="gm-clamp1" style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>{u.title}</b>
          {u.clean && <span {...tp('Без правок', 'Пока без правок — при сдаче бонус.')} style={{ flex: 'none', fontSize: 13 }} aria-label="без правок">✨</span>}
          {u.late && <span {...tp('Просрочено', 'Срок прошёл — закройте как можно раньше.')} style={pill('var(--gm-late)', 'var(--gm-late-ink)', { height: 18, padding: '0 6px' })}>!</span>}
          {u.movedToday && <span {...tp('Шаг сегодня', 'Сегодня работа двинулась — шаг дня засчитан.')} aria-label="сегодня есть шаг" style={{ flex: 'none', color: 'var(--gm-ok)', display: 'inline-flex' }}><Ico d={ICON.check} size={14} sw={3} /></span>}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span role="img" aria-label={`Этап: ${stageName} (${u.stage + 1} из ${n})`} {...tp('Этапы', u.stages.join(' → '))} style={{ flex: 1, display: 'flex', gap: 3 }}>
            {Array.from({ length: n }).map((_, i) => (
              <i key={i} style={{ flex: 1, height: 6, borderRadius: 3, background: i <= u.stage ? (u.color ?? 'var(--gm-gold)') : 'var(--gm-track)', opacity: i === u.stage ? 1 : i < u.stage ? 0.75 : 1 }} />
            ))}
          </span>
          <span className="gm-clamp1" style={{ flex: 'none', maxWidth: phone ? 110 : 120, fontSize: 12, lineHeight: '16px', color: 'var(--gm-muted)' }}>{stageName}</span>
          <span {...tp('Сложность', `×${u.weight}: сложная работа приносит больше. Опыт в срок: +${u.xpIfOnTime}.`)} aria-label={`Сложность ×${u.weight}`}
            style={{ flex: 'none', display: 'inline-flex', gap: 2 }}>
            {[1, 2, 3].map(k => <i key={k} style={{ width: 6, height: 8, borderRadius: 1.5, background: k <= u.weight ? '#E57A4E' : 'var(--gm-track)', display: 'inline-block' }} />)}
          </span>
        </span>
      </span>
    </>
  )
  const box: CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', minHeight: phone ? 48 : 44, padding: '4px 6px', borderRadius: 10, color: 'var(--gm-text)', textDecoration: 'none' }
  return u.link
    ? <Link to={u.link} aria-label={`${u.title}: открыть в CRM`} style={box}>{body}</Link>
    : <div style={box}>{body}</div>
}

export function CraftCard({ craft, phone = false }: { craft: CraftView | undefined; phone?: boolean }) {
  if (!craft) return null
  const m = craft.month
  const sum = `${m.done} ${m.done === 1 ? 'сдана' : 'сдано'}${m.clean != null ? `, без правок ${m.clean}` : ''}`
  return (
    <section aria-labelledby="gm-craft-h" style={{
      boxSizing: 'border-box', borderRadius: phone ? 18 : 14, border: '1px solid var(--gm-line)', background: 'var(--gm-card)', padding: '10px 10px 8px 12px',
      display: 'flex', flexDirection: 'column', gap: 4,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 id="gm-craft-h" {...tp(craft.name, craft.line)} tabIndex={0}
          style={{ margin: 0, flex: 1, fontSize: phone ? 16 : 15, lineHeight: '20px', fontWeight: 700, textDecoration: 'underline dotted 1px', textUnderlineOffset: 3, cursor: 'help' }}>
          {craft.name}
        </h2>
        {phone && <Hint k={[craft.name, craft.line] as const} size={16} />}
        <span {...tp('Месяц', `Сдано работ: ${m.done}${m.clean != null ? `, без правок: ${m.clean}` : ''}. Опыт ремесла: ${m.xp}.`)}
          style={pill('var(--gm-ok-soft)', 'var(--gm-ok)')}>{sum}</span>
      </div>
      {craft.units.length === 0
        ? <span style={{ fontSize: 13, color: 'var(--gm-muted)', padding: '4px 0' }}>Работ в процессе нет</span>
        : craft.units.slice(0, 6).map(u => <UnitRow key={u.id} u={u} phone={phone} />)}
    </section>
  )
}

