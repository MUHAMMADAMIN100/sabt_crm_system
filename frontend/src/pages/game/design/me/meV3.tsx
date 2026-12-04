/**
 * «Мой город» v3.1 (05.12.2026): для сотрудника — максимально просто.
 * - CoinsStat — счётчик монет: растёт — монета взлетает, число подпрыгивает;
 * - TodayQuests — «Сегодня» (единственное место задач дня): до 3 задач («Открыть» → задача в CRM)
 *   и большой сундук;
 * - BigChest — сундук дня.
 * Опыта, веса, «шага дня» на экране нет. Денег нет нигде.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useRise } from '@/lib/game/gameMotion'
import type { MyGameView, QuestTask } from '@/types/game'
import { Coin, TIP_CHEST, TIP_COINS, tp } from '../../rewards/rewardUi'
import '../../rewards/rewards.css'
import { houseColorAt, houseOfQuest, houseShort, questTime, restoreOpen, taskLink, weekday } from './meLogic'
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

export function CoinsStat({ balance, size = 'md', tip = TIP_COINS }: { balance: number; size?: 'md' | 'lg'; tip?: ReturnType<typeof tp> }) {
  const up = useRise(balance, 900)
  const big = size === 'lg'
  return (
    <span {...tip} tabIndex={0} role="img" aria-label={`Монеты: ${balance}`}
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

// ─── сегодня: задачи дня и большой сундук ───────────────────────────────────

export function TodayQuests({ data, onOpenChest, chestPending }: {
  data: MyGameView; onOpenChest: () => void; chestPending: boolean
}) {
  const quests = data.quests.slice(0, 3)
  const doneN = data.quests.filter(q => q.done).length
  const restore = restoreOpen(data) && data.restore ? data.restore.taskId : null
  const colorOf: Record<string, string> = {}
  data.houses.forEach((h, i) => { colorOf[h.id] = houseColorAt(i) })
  return (
    <section aria-labelledby="gm-today-h" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <h2 id="gm-today-h" className="sr-only">Задачи дня</h2>
        <span {...tp('Задачи дня', 'До трёх задач: просроченные, на сегодня и от основателя. Закройте все — откроется сундук.')}
          style={{ fontSize: 13, color: 'var(--gm-muted)' }}>{weekday()}</span>
      </div>
      {quests.length === 0 && (
        <p {...tp('Задач на сегодня нет', 'Ни просрочек, ни дедлайнов. Хороший день, чтобы взять новую задачу.')} style={{ margin: 0, fontSize: 14, color: 'var(--gm-muted)' }}>Задач на сегодня нет</p>
      )}
      {quests.map(q => {
        const h = houseOfQuest(q, data.houses)
        const step = q.kind === 'step'
        const tag = restore === q.taskId ? { text: 'вернёт серию', fg: 'var(--gm-flame)', bg: 'var(--gm-flame-soft)' }
          : q.fromFounder ? { text: 'от основателя', fg: 'var(--gm-gold-text)', bg: 'var(--gm-gold-soft)' }
            : h ? { text: houseShort(h.name), fg: 'var(--gm-accent-text)', bg: 'var(--gm-tip-bg)' } : null
        const xpTip = step
          ? 'Сегодня двиньте эту работу дальше.'
          : 'Закроете в срок — монеты.'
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
                flex: 'none', height: 44, padding: '0 14px', borderRadius: 10, background: 'var(--gm-accent)', color: '#FFFFFF', display: 'inline-flex',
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
