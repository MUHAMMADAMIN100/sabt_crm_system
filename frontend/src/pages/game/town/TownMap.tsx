// Карта города бизнеса (04.12.2026) — по макету Town.dc.html: земля с кварталами
// и дорогами (IsoGround), здания-этапы с табличками, люди у своих зданий,
// свободные ходят по дорогам, ратуша с целью месяца.
// Геометрия масштабируется числом scale, а текст — нет: подписи всегда ≥ 12px.
// На мелком масштабе (телефон) таблички заменяются короткими значками, как в MobileTown.
// Плавность (владелец 04.12.2026): карта — memo, разметка считается в useMemo;
// здание при перетаскивании едет через transform (rAF), в состояние — только при отпускании.
// Карта лежит в окне usePanZoom (TownPage): поверх масштаба s есть ещё зум окна, поэтому
// экранные сдвиги переводим через настоящий размер доски на экране (getBoundingClientRect).
// Здание в режиме «Выбрать» тянется само (data-pz-skip — карта под ним не едет); нажатие
// на землю — по click, чтобы перетаскивание карты не снимало выбор и не ставило здания.
import { forwardRef, memo, useMemo, useRef, type CSSProperties, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent } from 'react'
import Building from '@/components/game/Building'
import IsoGround from '@/components/game/IsoGround'
import Npc from '@/components/game/Npc'
import PresenceDot from '@/components/game/PresenceDot'
import { BOARD_H, BOARD_W, iso, unIso } from '@/lib/game/iso'
import type { Job, Town, WorldView } from '@/types/game'
import type { BuildingCalc, TownCalc, WorldCalc } from './townCalc'
import { BSIZE, WORLD_H, WORLD_W, clamp, kindInfo, levelOf, num, snap8 } from './townLib'
import { ScaleBar } from './townUi'

/** Окно обзора на доске — как в макете (OX, OY, VW, VH). */
export const VIEW_X = 24
export const VIEW_Y = 110
export const VIEW_W = 1340
export const VIEW_H = 750
/** Сколько людей одновременно ходит по дорогам (движение на главном потоке — держим мало). */
const MAX_WALKERS = 3

export type Tool = 'select' | 'build' | 'road' | `build:${string}` | `npc:${string}`

export interface TownMapProps {
  town: Town & { jobs: Job[] }
  tc: TownCalc
  calc: WorldCalc
  team: WorldView['team']
  scale: number
  compact: boolean
  sel: string | null
  focusJob: string | null
  tool: Tool
  roadFrom: string | null
  dropOn: string | null
  flash: { id: string; text: string } | null
  pop: { id: string; text: string } | null
  /** Нажали на здание (что делать — решает страница по инструменту; el — для окна над зданием). */
  onBuilding: (id: string, el: HTMLElement) => void
  /** Нажали на пустую землю: точка в координатах земли. */
  onGround: (gx: number, gy: number) => void
  /** Перетащили здание (вызывается один раз — при отпускании). */
  onMove: (id: string, x: number, y: number) => void
  onPerson: (buildingId: string, jobId: string, el: HTMLElement) => void
  onWalker: (userId: string) => void
}

/** Статус здания одной строкой (как statusOf в макете). */
export function statusOf(x: BuildingCalc): { text: string; sub: string; color: string; bg: string; short: string } {
  if (x.state === 'ready') return { text: 'Можно улучшить', sub: '', color: 'var(--gold-text)', bg: 'var(--gold-soft)', short: 'можно улучшить' }
  if (x.state === 'eta') return { text: `↑ через ${x.etaShort} — ${x.etaDay}`, sub: '', color: 'var(--ok)', bg: 'transparent', short: `↑ ${x.etaShort}` }
  if (x.state === 'short') return { text: x.etaText, sub: 'нужны люди', color: 'var(--text)', bg: 'transparent', short: 'мало людей' }
  return { text: 'нет людей', sub: '', color: 'var(--muted)', bg: 'transparent', short: 'нет людей' }
}

/** Места людей у здания: чётные — слева спереди, нечётные — справа спереди. */
function slotOf(b: { x: number; y: number }, i: number) {
  const k = Math.floor(i / 2)
  return i % 2 === 0 ? { x: b.x + 10, y: b.y + 150 + k * 44 } : { x: Math.min(WORLD_W - 10, b.x + 150 + k * 44), y: b.y + 10 }
}

type Drag = { id: string; sx: number; sy: number; bx: number; by: number; nx: number; ny: number; moved: boolean; el: HTMLElement | null; raf: number; k: number }

/** Сколько экранных пикселей в одной единице доски сейчас: масштаб s × зум окна карты. */
function screenScale(el: Element | null, s: number): number {
  const board = el?.closest('[data-board]')
  const w = board?.getBoundingClientRect().width ?? 0
  return w > 0 ? w / VIEW_W : s
}

const TownMap = memo(forwardRef<HTMLDivElement, TownMapProps>(function TownMap(p, ref) {
  const { town, tc, calc, team, scale: s, compact, sel, focusJob, tool, roadFrom, dropOn, flash, pop, onBuilding, onGround, onMove, onPerson, onWalker } = p
  const drag = useRef<Drag | null>(null)
  const swallowClick = useRef(false)
  const pickNpc = tool.startsWith('npc:') ? tool.slice(4) : null
  const building = tool.startsWith('build:')

  const onBoardClick = (e: RMouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const r = e.currentTarget.getBoundingClientRect()
    const k = r.width > 0 ? r.width / VIEW_W : s
    const g = unIso((e.clientX - r.left) / k + VIEW_X, (e.clientY - r.top) / k + VIEW_Y)
    onGround(g.x, g.y)
  }

  // ---- вся разметка карты: пересчёт только когда поменялись данные, масштаб или выбор ----
  const ents = useMemo(() => {
    const sx = (X: number) => (X - VIEW_X) * s
    const sy = (Y: number) => (Y - VIEW_Y) * s
    const person = new Map(team.map(m => [m.id, m]))
    const byB = new Map(town.buildings.map(b => [b.id, b]))
    const hoursOf = (j: Job) => (j.unit === 'd' ? num(j.amount) * calc.H : num(j.amount))
    const nowAt = new Map<string, { townId: string; b: string }>()
    calc.workers.forEach(w => { if (w.jobs[0]) nowAt.set(w.id, { townId: w.jobs[0].townId, b: w.jobs[0].job.b }) })

    // перетаскивание: двигаем слой здания transform'ом в кадре браузера, без перерисовки React
    const paint = (d: Drag) => {
      d.raf = 0
      if (!d.el) return
      const P0 = iso(d.bx + 66, d.by + 66), P1 = iso(d.nx + 66, d.ny + 66)
      d.el.style.transform = `translate3d(${(P1.X - P0.X) * s}px, ${(P1.Y - P0.Y) * s}px, 0)`
      d.el.style.zIndex = '5'
    }
    const reset = (d: Drag) => {
      if (d.raf) cancelAnimationFrame(d.raf)
      if (d.el) { d.el.style.transform = ''; d.el.style.zIndex = '' }
    }
    const onDown = (e: RPointerEvent<HTMLButtonElement>, id: string) => {
      if (tool !== 'select') return
      const b = byB.get(id)
      if (!b) return
      drag.current = { id, sx: e.clientX, sy: e.clientY, bx: b.x, by: b.y, nx: b.x, ny: b.y, moved: false, el: e.currentTarget.parentElement, raf: 0, k: screenScale(e.currentTarget, s) }
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* jsdom */ }
    }
    const onDragMove = (e: RPointerEvent<HTMLButtonElement>) => {
      const d = drag.current
      if (!d) return
      if (!d.moved && Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) < 6) return
      d.moved = true
      // сдвиг на экране → сдвиг на земле (обратная изометрия), шаг 8
      const g0 = unIso(0, 0), g1 = unIso((e.clientX - d.sx) / d.k, (e.clientY - d.sy) / d.k)
      d.nx = snap8(clamp(d.bx + (g1.x - g0.x), 0, WORLD_W - BSIZE))
      d.ny = snap8(clamp(d.by + (g1.y - g0.y), 0, WORLD_H - BSIZE))
      if (!d.raf) d.raf = requestAnimationFrame(() => paint(d))
    }
    const onUp = () => {
      const d = drag.current
      drag.current = null
      if (!d) return
      reset(d)
      if (!d.moved) return
      // click после перетаскивания глотаем один раз; флаг не «залипает» (ревью 04.12.2026)
      swallowClick.current = true
      window.setTimeout(() => { swallowClick.current = false }, 0)
      if (d.nx !== d.bx || d.ny !== d.by) onMove(d.id, d.nx, d.ny)
    }
    const onCancel = () => {
      const d = drag.current
      drag.current = null
      if (d) reset(d)
    }
    const onClickB = (id: string, el: HTMLElement) => {
      if (swallowClick.current) { swallowClick.current = false; return }
      onBuilding(id, el)
    }

    const out: { key: number; el: JSX.Element }[] = []
    tc.buildings.forEach(x => {
      const b = x.b, P = iso(b.x + 66, b.y + 66), st = statusOf(x), kn = kindInfo(b.type)
      const lvl = levelOf(b, town.kind !== 'agency')
      const selected = sel === b.id
      const suggest = !!pickNpc && (x.state === 'idle' || x.state === 'short') && !selected
      const dashed = roadFrom === b.id || dropOn === b.id
      const aria = `${kn.name} «${b.name}», ур. ${lvl}, ${num(b.fact)} из ${num(b.plan)} ${b.unit}, ${st.text}${st.sub ? ', ' + st.sub : ''}${x.lateN ? ', просрочено ' + x.lateN : ''}`
      const left = sx(P.X - 66), top = sy(P.Y - 106), bs = BSIZE * s
      const cursor = tool === 'road' || pickNpc ? 'pointer' : building ? 'crosshair' : 'grab'
      const ring = (style: CSSProperties, cls?: string) => <span aria-hidden className={cls} style={{ position: 'absolute', boxSizing: 'border-box', borderRadius: '50%', ...style }} />
      const working = x.jobs.some(j => hoursOf(j.job) > 0 && j.finish - hoursOf(j.job) <= 0)
      const jump = pop?.id === b.id
      out.push({
        key: b.x + b.y + 132,
        el: (
          <div key={'b' + b.id} data-building={b.id} style={{ position: 'absolute', left, top, width: bs, height: bs, pointerEvents: 'none' }}>
            {x.lit && ring({ left: -44 * s, top: 51 * s, width: 220 * s, height: 110 * s, background: 'radial-gradient(closest-side, var(--warm), transparent)' })}
            {selected && ring({ left: -8 * s, top: 69 * s, width: 148 * s, height: 74 * s, border: '3px solid var(--ring)', background: 'var(--sel-fill)' }, 'gm-sel-pulse')}
            {dashed && ring({ left: -12 * s, top: 67 * s, width: 156 * s, height: 78 * s, border: '2px dashed var(--ring)', background: 'var(--sel-fill)' })}
            {suggest && ring({ left: -12 * s, top: 67 * s, width: 156 * s, height: 78 * s, border: '2px dashed var(--ok)', background: 'var(--ok-soft)' }, 'gm-sel-pulse')}
            <span aria-hidden key={jump ? 'j' + pop?.text : 'n'} className={jump ? 'gm-jump' : undefined} style={{ position: 'absolute', left: 0, top: 0, display: 'block' }}>
              <Building kind={b.type} color={b.color} level={Math.max(1, lvl)} lit={x.lit} late={x.lateN > 0} ready={x.state === 'ready'} smoke={working} size={bs} label={aria} />
            </span>
            <button type="button" aria-label={aria} aria-pressed={selected} data-pz-skip={tool === 'select' ? '' : undefined}
              onPointerDown={e => onDown(e, b.id)} onPointerMove={onDragMove} onPointerUp={onUp} onPointerCancel={onCancel}
              onClick={e => onClickB(b.id, e.currentTarget)}
              style={{ position: 'absolute', left: 16 * s, top: 8 * s, width: 100 * s, height: 122 * s, border: 0, padding: 0, background: 'transparent', borderRadius: 18 * s, cursor, pointerEvents: 'auto', touchAction: 'none' }} />
            {!compact ? (
              <div onClick={e => onClickB(b.id, e.currentTarget)} aria-hidden
                style={{ position: 'absolute', left: 66 * s - 78, top: 134 * s, width: 156, boxSizing: 'border-box', padding: '6px 9px 7px', borderRadius: 10, background: 'var(--plaque)', border: `1.5px solid ${selected ? 'var(--ring)' : suggest ? 'var(--ok)' : x.state === 'ready' ? 'var(--gold-line)' : 'transparent'}`, boxShadow: '0 6px 16px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column', gap: 3, pointerEvents: 'auto', cursor }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span data-tip-t="Уровень дома" data-tip="Растёт, когда этап выполнил план и его улучшили." style={{ flex: 'none', height: 18, padding: '0 6px', borderRadius: 6, background: 'var(--card-2)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700 }}>ур. {lvl}</span>
                  <b style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.name}</b>
                </span>
                <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <b style={{ color: 'var(--text)', fontWeight: 700 }}>{num(b.fact)}</b> из {num(b.plan)} {b.unit}
                </span>
                <ScaleBar pct={x.pct} color={b.color} />
                <span style={{ alignSelf: 'flex-start', maxWidth: '100%', boxSizing: 'border-box', padding: st.bg === 'transparent' ? 0 : '0 8px', borderRadius: 999, background: st.bg, color: st.color, fontSize: 12, lineHeight: '17px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{st.text}</span>
                {st.sub && <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--accent-text)' }}>{st.sub}</span>}
                {x.lateN > 0 && (
                  <span data-tip-t="Просрочено" data-tip="На этом здании есть просроченная задача." style={{ position: 'absolute', right: -10, top: -12, height: 22, padding: '0 8px', borderRadius: 999, background: 'var(--late)', color: 'var(--late-ink)', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>просрочено {x.lateN}</span>
                )}
              </div>
            ) : (
              <span aria-hidden style={{ position: 'absolute', left: 66 * s, top: -4, transform: 'translateX(-50%)', height: 20, boxSizing: 'border-box', padding: '0 7px', borderRadius: 999, border: `1px solid ${selected ? 'var(--ring)' : 'var(--tag-line)'}`, background: x.lateN ? 'var(--late)' : x.state === 'ready' ? 'var(--gold)' : 'var(--tag)', color: x.lateN ? 'var(--late-ink)' : x.state === 'ready' ? 'var(--gold-ink)' : st.color, display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', boxShadow: '0 2px 8px rgba(0,0,0,.3)' }}>
                {x.lateN ? `! ${x.lateN}` : st.short}
              </span>
            )}
            {flash?.id === b.id && (
              <span role="status" className="gm-fl-in" style={{ position: 'absolute', left: '50%', top: -18, height: 28, padding: '0 12px', borderRadius: 999, background: 'var(--gold)', color: 'var(--gold-btn-ink)', display: 'inline-flex', alignItems: 'center', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', boxShadow: '0 6px 18px rgba(0,0,0,.3)', pointerEvents: 'none' }}>{flash.text}</span>
            )}
            {pop?.id === b.id && (
              <span aria-hidden style={{ position: 'absolute', left: '50%', top: -58, transform: 'translateX(-50%)', pointerEvents: 'none' }}>
                <span key={pop.text} className="pop-up" style={{ display: 'block', fontSize: 20, lineHeight: '24px', fontWeight: 700, color: 'var(--pop)', whiteSpace: 'nowrap', textShadow: '0 2px 0 var(--pop-ink), 0 0 10px rgba(0,0,0,.35)' }}>{pop.text}</span>
              </span>
            )}
          </div>
        ),
      })

      // ---- люди у здания ----
      x.jobs.forEach((jx, i) => {
        const j = jx.job, m = person.get(j.npc)
        if (!m) return
        const slot = slotOf(b, i), Q = iso(slot.x, slot.y)
        const start = Math.max(0, jx.finish - hoursOf(j))
        const now = start === 0
        const nw = nowAt.get(j.npc)
        const whereNow = !nw ? '' : nw.townId === town.id ? (byB.get(nw.b)?.name ?? '') : (calc.towns.find(t => t.t.id === nw.townId)?.t.name ?? '')
        let tip2 = now ? 'Работает сейчас' : `Начнёт через ${calc.fmt(start)}${whereNow ? `, сейчас в «${whereNow}»` : ''}`
        if (j.late) tip2 += ' · просрочено'
        const fl = jx.finishText === 'сейчас' ? 'Закончит сейчас' : `Закончит через ${jx.finishText} — ${jx.finishDay}`
        const tip3 = fl + (num(j.units) ? ` · +${num(j.units)} ${b.unit || ''}` : '')
        const foc = selected && focusJob === j.id
        out.push({
          key: slot.x + slot.y,
          el: (
            <button key={'n' + j.id} type="button" className="npc-pin" onClick={e => onPerson(b.id, j.id, e.currentTarget)}
              aria-label={`${m.name}: ${j.title}. ${tip2}. ${tip3}`}
              style={{ position: 'absolute', left: sx(Q.X) - 20 * s, top: sy(Q.Y) - 70 * s, width: 40 * s, height: 76 * s, padding: 0, margin: 0, border: 0, background: 'transparent', cursor: 'pointer' }}>
              <span aria-hidden style={{ position: 'absolute', left: 5 * s, bottom: 0, width: 30 * s, height: 12 * s, boxSizing: 'border-box', borderRadius: '50%', background: foc ? 'var(--sel-fill)' : 'var(--tree-shadow)', border: `2px solid ${foc ? 'var(--ring)' : 'transparent'}` }} />
              <span aria-hidden style={{ position: 'absolute', left: 3 * s, bottom: 3 * s, display: 'block' }}>
                <Npc look={m.look} size={44 * s} bob={now} act={now} delay={`${(i * 0.45).toFixed(2)}s`} />
              </span>
              <span aria-hidden style={{ position: 'absolute', top: -14, left: '50%', transform: 'translateX(-50%)', height: 21, padding: '0 7px', borderRadius: 999, boxSizing: 'border-box', display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', background: j.late ? 'var(--late)' : 'var(--bubble)', color: j.late ? 'var(--late-ink)' : 'var(--bubble-ink)', boxShadow: '0 3px 8px rgba(0,0,0,.28)' }}>
                {(j.late ? '! ' : '') + jx.finishText}
              </span>
              {!compact && (
                <span aria-hidden style={{ position: 'absolute', left: '50%', top: 76 * s, transform: 'translateX(-50%)', height: 18, boxSizing: 'border-box', padding: '0 6px', borderRadius: 6, border: `1px solid ${foc ? 'var(--ring)' : j.late ? 'var(--late)' : 'var(--tag-line)'}`, background: 'var(--tag)', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, lineHeight: '16px', whiteSpace: 'nowrap', boxShadow: '0 2px 6px rgba(0,0,0,.22)' }}>
                  <PresenceDot presence={m.presence} size={7} /><b style={{ fontWeight: 600, color: 'var(--text)' }}>{m.name}</b>
                </span>
              )}
              {compact && (
                <span aria-hidden style={{ position: 'absolute', left: '50%', top: -26, transform: 'translateX(-50%)', lineHeight: 0 }}>
                  <PresenceDot presence={m.presence} size={7} />
                </span>
              )}
              <span aria-hidden className="npc-tip" style={{ position: 'absolute', left: '50%', bottom: 'calc(100% + 16px)', width: 'max-content', maxWidth: 240, boxSizing: 'border-box', padding: '7px 10px', borderRadius: 10, border: `1px solid ${j.late ? 'var(--late)' : 'var(--line)'}`, background: 'var(--hud)', boxShadow: '0 10px 24px rgba(0,0,0,.35)', display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', whiteSpace: 'normal', pointerEvents: 'none' }}>
                <b style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600, color: 'var(--text)' }}>{j.title}</b>
                <span style={{ fontSize: 12, lineHeight: '16px', color: j.late ? 'var(--late)' : now ? 'var(--ok)' : 'var(--muted)' }}>{tip2}</span>
                <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>{tip3}</span>
              </span>
            </button>
          ),
        })
      })
    })

    // ---- ратуша с целью месяца ----
    const HP = iso(town.hall.x + 66, town.hall.y + 66)
    const goal = String(town.goal || ''), ci = goal.indexOf(':')
    out.push({
      key: town.hall.x + town.hall.y + 132,
      el: (
        <div key="hall" style={{ position: 'absolute', left: sx(HP.X - 66), top: sy(HP.Y - 106), width: BSIZE * s, height: BSIZE * s, pointerEvents: 'none' }}>
          <span aria-hidden style={{ position: 'absolute', left: -44 * s, top: 50 * s, width: 220 * s, height: 110 * s, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--warm), transparent)' }} />
          <Building kind="hall" color="#FBBF24" level={3} lit size={BSIZE * s} label={`Ратуша. ${goal || 'Цель месяца не задана'}`} />
          {!compact && goal && (
            <div style={{ position: 'absolute', left: 66 * s - 106, top: 134 * s, width: 212, boxSizing: 'border-box', padding: '8px 11px', borderRadius: 11, background: 'var(--plaque)', border: '1px solid var(--gold-line)', boxShadow: '0 6px 16px rgba(0,0,0,.25)', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 12, lineHeight: '16px', fontWeight: 700, color: 'var(--gold-text)' }}>{ci > 0 ? goal.slice(0, ci) : 'Цель месяца'}</span>
              <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--text)' }}>{ci > 0 ? goal.slice(ci + 1).trim() : goal}</span>
            </div>
          )}
        </div>
      ),
    })
    out.sort((a, c) => a.key - c.key)
    return out.map(e => e.el)
  }, [town, tc, calc, team, s, compact, sel, focusJob, tool, roadFrom, dropOn, flash, pop, pickNpc, building, onBuilding, onMove, onPerson])

  // ---- кто ходит по дорогам: свободные ищут дело (самый длинный путь по дорогам) ----
  const walkers = useMemo(() => {
    const byB = new Map(town.buildings.map(b => [b.id, b]))
    const adj = new Map<string, string[]>()
    town.roads.forEach(([a, c]) => {
      if (!byB.has(a) || !byB.has(c) || a === c) return
      adj.set(a, [...(adj.get(a) ?? []), c]); adj.set(c, [...(adj.get(c) ?? []), a])
    })
    const route = (from: string, to: string): [number, number][] | null => {
      const prev = new Map<string, string>(), seen = new Set([from]), q = [from]
      while (q.length) {
        const u = q.shift()!
        if (u === to) break
        ;(adj.get(u) ?? []).forEach(v => { if (!seen.has(v)) { seen.add(v); prev.set(v, u); q.push(v) } })
      }
      if (!seen.has(to) || from === to) return null
      const chain = [to]
      while (chain[0] !== from) chain.unshift(prev.get(chain[0])!)
      const out: [number, number][] = []
      for (let i = 1; i < chain.length; i++) {
        const A = byB.get(chain[i - 1])!, B = byB.get(chain[i])!
        // дорога Г-образная: вдоль x от начала, потом вдоль y (как roadPath)
        const fwd = town.roads.some(r => r[0] === chain[i - 1] && r[1] === chain[i])
        const leg: [number, number][] = fwd
          ? [[A.x + 66, A.y + 66], [B.x + 66, A.y + 66], [B.x + 66, B.y + 66]]
          : [[A.x + 66, A.y + 66], [A.x + 66, B.y + 66], [B.x + 66, B.y + 66]]
        leg.forEach(pt => { const l = out[out.length - 1]; if (!l || l[0] !== pt[0] || l[1] !== pt[1]) out.push(pt) })
      }
      return out
    }
    let longest: [number, number][] | null = null, len = 0
    const ids = town.buildings.map(b => b.id)
    ids.forEach(a => ids.forEach(c => {
      if (a >= c) return
      const r = route(a, c)
      if (!r) return
      let L = 0
      for (let i = 1; i < r.length; i++) L += Math.abs(r[i][0] - r[i - 1][0]) + Math.abs(r[i][1] - r[i - 1][1])
      if (L > len) { len = L; longest = r }
    }))
    if (!longest) return []
    const path = longest as [number, number][]
    let d = '', plen = 0, prevPt: { X: number; Y: number } | null = null
    path.forEach((pt, i) => {
      const Q = iso(pt[0], pt[1])
      const X = (Q.X - VIEW_X) * s, Y = (Q.Y - VIEW_Y) * s
      d += (i ? ' L ' : 'M ') + X.toFixed(1) + ' ' + Y.toFixed(1)
      if (prevPt) plen += Math.hypot(X - prevPt.X, Y - prevPt.Y)
      prevPt = { X, Y }
    })
    const dur = Math.max(8, Math.round(plen / (30 * s)))
    return calc.workers.filter(w => w.free).slice(0, MAX_WALKERS).map((w, k) => {
      const tip = `${w.gender === 'f' ? 'Свободна' : 'Свободен'} — ищет дело`
      return (
        <button key={'w' + w.id} type="button" className={k % 2 ? 'walker walker-rev npc-pin' : 'walker npc-pin'}
          onPointerDown={e => e.stopPropagation()} onClick={() => onWalker(w.id)}
          aria-label={`${w.name} — ${tip}. Нажмите и выберите здание`}
          style={{ position: 'absolute', left: 0, top: 0, width: 34 * s, height: 50 * s, padding: 0, margin: 0, border: 0, background: 'transparent', cursor: 'pointer', willChange: 'transform', offsetPath: `path('${d}')`, offsetAnchor: `${17 * s}px ${48 * s}px`, offsetDistance: `${35 + k * 15}%`, animationDuration: `${dur}s`, animationDelay: `${-Math.round(dur * (0.18 + 0.29 * k) * 10) / 10}s` } as CSSProperties}>
          <span aria-hidden style={{ position: 'absolute', left: 4 * s, bottom: 0, width: 26 * s, height: 9 * s, borderRadius: '50%', background: 'var(--tree-shadow)' }} />
          <span aria-hidden style={{ position: 'absolute', left: 1 * s, bottom: 2 * s, display: 'block' }}><Npc look={w.look} size={40 * s} walk /></span>
          {!compact && (
            <span aria-hidden style={{ position: 'absolute', left: '50%', top: 52 * s, transform: 'translateX(-50%)', height: 18, boxSizing: 'border-box', padding: '0 6px', borderRadius: 6, border: '1px solid var(--tag-line)', background: 'var(--tag)', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, lineHeight: '16px', whiteSpace: 'nowrap' }}>
              <b style={{ fontWeight: 600, color: 'var(--text)' }}>{w.name}</b>
            </span>
          )}
          <span aria-hidden className="npc-tip" style={{ position: 'absolute', left: '50%', bottom: 'calc(100% + 4px)', width: 'max-content', maxWidth: 230, boxSizing: 'border-box', padding: '7px 10px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--hud)', display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left', whiteSpace: 'normal', pointerEvents: 'none' }}>
            <b style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600 }}>{tip}</b>
            <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>Нажмите и выберите здание</span>
          </span>
        </button>
      )
    })
  }, [town, calc.workers, s, compact, onWalker])

  const ground = useMemo(
    () => <IsoGround town={town} style={{ left: -VIEW_X * s, top: -VIEW_Y * s, width: BOARD_W * s, height: BOARD_H * s }} />,
    [town, s],
  )

  return (
    <div ref={ref} data-board="1" onClick={onBoardClick} className="gm-map"
      style={{ position: 'relative', width: VIEW_W * s, height: VIEW_H * s, overflow: 'hidden', cursor: building ? 'crosshair' : 'default', touchAction: building ? 'none' : 'pan-x pan-y', userSelect: 'none' }}>
      {ground}
      {walkers}
      {ents}
    </div>
  )
}))

export default TownMap
