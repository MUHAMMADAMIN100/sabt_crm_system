// «Игра» (04.12.2026): карта «Моего города» — по макету EmployeeTown.dc.html.
// Дома-проекты стоят рядами и строятся по стадиям месяца, рядом — свой дом
// с «коммуналкой», место под украшение из сундука и Цитадель на горизонте
// (только процент). Персонаж ходит по дороге между домами. Доска рисуется в
// своих координатах и масштабируется под ширину; на мелкой доске таблички
// прячутся — подробности в списке проектов под картой.
//
// Плавность (04.12.2026, правила владельца «без лагов»): карта в React.memo; вне экрана
// или в скрытой вкладке анимации на паузе; персонаж без filter (тень — эллипс в рисунке);
// дом перешёл на новую стадию или уровень — один «прыжок улучшения»; над городом плывёт облако.
// Карту можно двигать и приближать, как в стратегии (usePanZoom, 04.12.2026); вид запоминается.
import { memo, useMemo, useRef, type CSSProperties, type ReactNode } from 'react'
import Npc from '@/components/game/Npc'
import { CountUp, usePauseWhenHidden, useRise } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import type { GamePerson, House } from '@/types/game'
import ProjectHouse from './ProjectHouse'
import UtilityHouse from './UtilityHouse'
import { Cloud, EmptyLot, Fountain, HorizonCitadel } from './TownArt'
import { Bar, plural, useFitScale } from './gameUi'
import '@/lib/game/motion.css'

const W = 960
const ROW_A = [150, 370, 590, 810]
const ROW_B = [260, 480, 700]
const Y0 = 190, DY = 215

export const HOUSE_COLORS = ['#2DD4BF', '#FB7185', '#60A5FA', '#A78BFA', '#FBBF24', '#4ADE80']
export const houseColor = (i: number) => HOUSE_COLORS[i % HOUSE_COLORS.length]

/** Цвет строки состояния дома. */
export function stateColor(h: Pick<House, 'state'>): string {
  return h.state === 'late' || h.state === 'risk' ? 'var(--g-late)'
    : h.state === 'behind' ? 'var(--g-gold-text)'
    : h.state === 'slow' ? 'rgb(var(--surf-400))' : 'var(--g-ok)'
}

/** «12 из 20» или у сделки «этаж 3 из 6». */
export function houseNums(h: House): { num: string; rest: string } {
  if (h.kind === 'sales' && h.funnel?.length) {
    const i = h.funnel.findIndex(f => f.now)
    const floors = i >= 0 ? i + 1 : h.funnel.filter(f => f.done).length
    return { num: `этаж ${floors}`, rest: ` из ${h.funnel.length}` }
  }
  return { num: String(h.done), rest: ` из ${h.plan}` }
}

/** Места на доске: ряды по 4 и 3 вперемешку; верхний правый угол — Цитадели. */
function slots(n: number): { X: number; Y: number }[] {
  const out: { X: number; Y: number }[] = []
  for (let r = 0; out.length < n; r++) {
    const row = r % 2 === 0 ? (r === 0 ? ROW_A.slice(0, 3) : ROW_A) : ROW_B
    for (const X of row) { if (out.length < n) out.push({ X, Y: Y0 + r * DY }) }
  }
  return out
}

/** L-образная дорога по осям изометрии от A до B. */
function isoRoad(a: { X: number; Y: number }, b: { X: number; Y: number }): string {
  const dx = b.X - a.X, dy = b.Y - a.Y
  const s = dx / 2 + dy
  const cx = a.X + s, cy = a.Y + s * 0.5
  return `L${Math.round(cx)} ${Math.round(cy)} L${b.X} ${b.Y} `
}

const DECO: Record<string, string> = { fountain: 'Фонтан', garden: 'Сад', lamps: 'Фонари', monument: 'Памятник' }

const STAGE_STEP: Record<House['stage'], number> = { pit: 0, foundation: 1, walls: 2, roof: 3, done: 4 }
/** Ступень стройки дома: растёт со стадией и уровнем (у сделки — с этажом воронки). */
function houseStep(h: House): number {
  if (h.kind === 'sales' && h.funnel?.length) {
    const i = h.funnel.findIndex(f => f.now)
    return i >= 0 ? i + 1 : h.funnel.filter(f => f.done).length
  }
  return (h.level || 0) * 10 + (STAGE_STEP[h.stage] ?? 0)
}

/** Дом на карте: при переходе на новую ступень — «прыжок улучшения» (bld-jump, 400 мс), опора — «ноги» дома. */
function JumpOnRise({ step, children }: { step: number; children: ReactNode }) {
  const up = useRise(step, 420)
  return (
    <span aria-hidden="true" className={up ? 'bld-jump' : undefined} style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '55px 128px' }}>
      {children}
    </span>
  )
}

function TownMap({ me, houses, selected, onSelect, decorations, citadelPct, bricksWeek, busyHouses }: {
  me: GamePerson
  houses: House[]
  selected: string | null
  /** Нажали на дом (или его табличку): окно над ним показывает страница. */
  onSelect: (id: string, el: HTMLElement) => void
  decorations: string[]
  citadelPct: number
  bricksWeek: number
  /** Дома, где сейчас есть квест дня (окна мерцают). */
  busyHouses?: Set<string>
}) {
  const wrap = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(wrap)
  const { scale } = useFitScale(wrap, W)
  const showText = scale >= 0.62
  const layer = useRef<HTMLDivElement>(null)
  const u = me.util
  const light = u.ai === true

  const lay = useMemo(() => {
    const sl = slots(houses.length + 2)
    const hs = houses.map((h, i) => ({ h, i, ...sl[i] }))
    const home = sl[houses.length]
    const deco = sl[houses.length + 1]
    const H = Math.max(...sl.map(s => s.Y)) + 110
    const chain = [home, ...hs]
    let road = `M${chain[0].X} ${chain[0].Y} `
    for (let k = 1; k < chain.length; k++) road += isoRoad(chain[k - 1], chain[k])
    road += isoRoad(chain[chain.length - 1], deco)
    // Земля — ромб 2:1 вокруг центра доски, сетка через 88.
    const cx = W / 2, cy = H / 2, hh = H / 2 + 70, hw = hh * 2
    const ground = `${cx},${cy - hh} ${cx + hw},${cy} ${cx},${cy + hh} ${cx - hw},${cy}`
    let grid = ''
    for (let k = -14; k <= 14; k++) {
      const o = k * 88
      grid += `M${cx + o - hw} ${cy - hw / 2} L${cx + o + hw} ${cy + hw / 2} M${cx + o - hw} ${cy + hw / 2} L${cx + o + hw} ${cy - hw / 2} `
    }
    return { hs, home, deco, H, road, ground, grid }
  }, [houses])

  const decoName = decorations.length ? decorations.map(d => DECO[d] ?? d).join(', ') : ''
  const pz = usePanZoom(wrap, layer, {
    storageKey: 'game:view:me',
    bounds: () => ({ x: 0, y: 0, w: W * scale, h: Math.round(lay.H * scale) }),
  })

  return (
    <div ref={wrap} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта моего города. ${PZ_HINT}`}
      className="g-map g-pz rounded-xl border border-surface-200 dark:border-surface-700" style={{ height: Math.round(lay.H * scale) }}>
      <div ref={layer} className="g-pz-layer">
      <div className="g-board" style={{ width: W, height: lay.H, transform: `scale(${scale})`, '--g-inv': String(1 / scale) } as CSSProperties}>
        <svg aria-hidden="true" width={W} height={lay.H} viewBox={`0 0 ${W} ${lay.H}`} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
          <polygon points={lay.ground} fill="var(--g-ground)" />
          <path d={lay.grid} fill="none" stroke="var(--g-tile)" strokeWidth={1} />
          <path d={lay.road} fill="none" stroke="var(--g-curb)" strokeWidth={20} strokeLinecap="round" strokeLinejoin="round" />
          <path d={lay.road} fill="none" stroke="var(--g-road)" strokeWidth={13} strokeLinecap="round" strokeLinejoin="round" />
          <path d={lay.road} fill="none" stroke="var(--g-road-line)" strokeWidth={1.4} strokeDasharray="7 9" strokeLinecap="round" />
        </svg>

        {/* Цитадель на горизонте — только процент (суммы видит основатель). */}
        <div aria-hidden="true" style={{ position: 'absolute', left: W - 250, top: 8, width: 240, pointerEvents: 'none' }}>
          <HorizonCitadel pct={citadelPct} />
          {showText && (
            <span className="g-label g-maptext font-semibold text-surface-50" style={{ left: 120, top: 150, padding: '.2em .7em', border: '1px solid var(--g-gold-line)' }}>
              Цитадель — <CountUp value={citadelPct} />%
            </span>
          )}
        </div>

        {lay.hs.map(({ h, i, X, Y }) => {
          const sel = selected === h.id
          const n = houseNums(h)
          const pill = h.isNew ? ['первый месяц', 'rgb(var(--prim-600))', '#FFFFFF'] : h.risk ? ['риск', 'var(--g-late)', 'var(--g-late-ink)'] : h.state === 'late' ? ['просрочка', 'var(--g-late)', 'var(--g-late-ink)'] : null
          return (
            <div key={h.id} style={{ position: 'absolute', left: X - 55, top: Y - 128, width: 110, height: 150, zIndex: Y }}>
              {light && (
                <span aria-hidden="true" style={{ position: 'absolute', left: -45, top: 74, width: 200, height: 100, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--g-warm), transparent)' }} />
              )}
              {sel && (
                <span aria-hidden="true" style={{ position: 'absolute', left: 5, top: 104, width: 100, height: 50, boxSizing: 'border-box', borderRadius: '50%', border: '3px solid var(--g-ring)', background: 'rgba(141,176,210,.16)' }} />
              )}
              <JumpOnRise step={houseStep(h)}>
                <ProjectHouse house={h} color={houseColor(i)} light={light} busy={busyHouses?.has(h.id)} />
              </JumpOnRise>
              <button type="button" className="g-hit" onClick={e => onSelect(h.id, e.currentTarget)} aria-pressed={sel}
                aria-label={`${h.kind === 'sales' ? 'Сделка' : 'Проект'} «${h.name}»: ${n.num}${n.rest}, ${h.stateText}${h.risk ? `, риск: ${h.risk}` : ''}`}
                style={{ left: 10, top: 20, width: 90, height: 128 }} />
              {showText && (
                <div aria-hidden="true" onClick={e => onSelect(h.id, e.currentTarget)} className="g-maptext-sm absolute flex cursor-pointer flex-col gap-[.2em] rounded-[10px] text-surface-50"
                  style={{ left: -25, top: 150, width: 160, padding: '.45em .6em .5em', background: 'var(--g-label-bg)', border: `1.5px solid ${sel ? 'var(--g-ring)' : 'transparent'}`, boxShadow: '0 6px 16px rgba(0,0,0,.25)' }}>
                  {pill && (
                    <span className="absolute font-bold" style={{ left: 8, top: '-1.1em', padding: '0 .6em', borderRadius: 999, background: pill[1], color: pill[2], lineHeight: '1.6em' }}>{pill[0]}</span>
                  )}
                  {h.kind !== 'sales' && h.level > 0 && (
                    <span className="absolute font-bold" style={{ right: 8, top: '-1.1em', padding: '0 .55em', borderRadius: 999, background: 'rgb(var(--surf-700))', color: 'var(--g-gold-text)', lineHeight: '1.6em' }}>ур. {h.level}</span>
                  )}
                  <b className="truncate font-semibold">{h.name}</b>
                  <span className="flex items-baseline gap-1 whitespace-nowrap text-surface-300">
                    <b className="text-surface-50">{n.num}</b>{n.rest}
                    <span className="ml-auto font-semibold text-surface-50">{h.pct}%</span>
                  </span>
                  <Bar pct={h.pct} color={houseColor(i)} height={5} label={`${h.name}: ${h.pct}%`} />
                  <span className="truncate font-semibold" style={{ color: stateColor(h) }}>{h.stateText}</span>
                </div>
              )}
            </div>
          )
        })}

        {/* Свой дом с коммуналкой и сам персонаж. */}
        <div style={{ position: 'absolute', left: lay.home.X - 66, top: lay.home.Y - 83, width: 132, height: 110, zIndex: lay.home.Y }}>
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}>
            <UtilityHouse roof={me.look.shirt} light={light} water={u.tg === true} heat={u.shift === true} garden={u.rest !== false} size={132} />
          </span>
          {showText && (
            <span aria-hidden="true" className="g-label g-maptext font-semibold text-surface-50" style={{ left: 66, top: 112, padding: '.2em .7em' }}>
              Мой дом · <span style={{ color: u.summary === 'всё подключено' ? 'var(--g-ok)' : 'var(--g-gold-text)' }}>{u.summary}</span>
            </span>
          )}
        </div>

        <div aria-hidden="true" style={{ position: 'absolute', left: lay.deco.X - 60, top: lay.deco.Y - 56, width: 120, height: 80, zIndex: lay.deco.Y }}>
          {decorations.length ? <Fountain /> : <EmptyLot />}
          {showText && (
            <span className="g-label g-maptext-sm font-semibold" style={{ left: 60, top: 82, padding: '.15em .6em', color: decorations.length ? 'rgb(var(--surf-50))' : 'rgb(var(--surf-300))' }}>
              {decorations.length ? `Из сундука: ${decoName}` : 'Место для украшения'}
            </span>
          )}
        </div>

        <div aria-hidden="true" className="walker" style={{
          position: 'absolute', left: 0, top: 0, width: 34, height: 44, zIndex: 3000, pointerEvents: 'none',
          offsetPath: `path('${lay.road}')`, offsetAnchor: '50% 100%', animationDuration: `${18 + houses.length * 6}s`,
        } as CSSProperties}>
          <Npc look={me.look} size={44} walk act label={me.name} />
        </div>

        <Cloud boardW={W} top={Math.round(lay.H * 0.3)} slow delay={-50} />
      </div>
      </div>
      <PanZoomControls api={pz} />
      <span className="sr-only">
        В вашем городе {houses.length} {plural(houses.length, 'дом', 'дома', 'домов')}; свой дом: {u.summary}; Цитадель клана построена на {citadelPct}%;
        ваш вклад за неделю — {bricksWeek} {plural(bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}.
      </span>
    </div>
  )
}

export default memo(TownMap)
