// «Игра» (04.12.2026): изометрическая карта главного города — по макету
// MainCity.dc.html. В центре Цитадель «Своя студия», вокруг — кольцевая
// дорога и дома всех сотрудников с «коммуналкой» (свет, вода, дым, сад)
// и подписью «Имя, роль». Строители (в работе задачи) несут кирпичи по
// кольцу, у основателя на углах — районы битвы месяца. Доска рисуется в
// своих координатах и масштабируется под ширину; на телефоне подписи
// прячутся — их заменяет карточка выбранного дома под картой.
//
// Плавность (04.12.2026, правила владельца «без лагов»): карта в React.memo — не
// перерисовывается от действий в панели справа; вне экрана или в скрытой вкладке все
// анимации на паузе (usePauseWhenHidden); ходоков не больше трёх, без filter (тень —
// эллипс в рисунке персонажа), идут с разной скоростью, один — навстречу; над картой
// медленно плывут два облака; улучшение Цитадели — салют.
// Карту можно двигать и приближать, как в стратегии (usePanZoom, 04.12.2026): слой доски
// едет transform'ом, вид запоминается ('game:view:city'), в углу — «+», «−», «как было».
import { memo, useMemo, useRef, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/Npc'
import Citadel from '@/components/game/Citadel'
import Building from '@/components/game/Building'
import PresenceDot from '@/components/game/PresenceDot'
import { GROUND_COLORS } from '@/lib/game/iso'
import { CountUp, Salute, usePauseWhenHidden, useRise } from '@/lib/game/gameMotion'
import { PZ_HINT, PanZoomControls, usePanZoom } from '@/lib/game/usePanZoom'
import type { CityHouse, CityView } from '@/types/game'
import UtilityHouse from './UtilityHouse'
import { Cloud } from './TownArt'
import { NEUTRAL_LOOK, citadelPct, fmtN, plural, useFitScale, utilItems } from './gameUi'
import '@/lib/game/motion.css'

const W = 1016
const CX = 508, CY = 380
const RING = { rx: 214, ry: 107 }
const RINGS = [{ rx: 350, ry: 262, cap: 10 }, { rx: 468, ry: 340, cap: 14 }]
const ARC = [-18, 198] // градусы: дома стоят дугой снизу и по бокам, верх — Цитадели

export interface HousePos { house: CityHouse; X: number; Y: number }

/** Где стоит каждый дом: первое кольцо до 10 домов, остальные — во втором. */
export function layoutHouses(houses: CityHouse[]): { pos: HousePos[]; height: number } {
  const n1 = Math.min(houses.length, RINGS[0].cap)
  const groups = [houses.slice(0, n1), houses.slice(n1, n1 + RINGS[1].cap)]
  const pos: HousePos[] = []
  groups.forEach((g, gi) => {
    const R = RINGS[gi]
    g.forEach((h, i) => {
      const t = g.length === 1 ? 90 : ARC[0] + (ARC[1] - ARC[0]) * (gi === 1 ? (i + 0.5) / g.length : i / (g.length - 1))
      const a = t * Math.PI / 180
      pos.push({ house: h, X: Math.round(CX + R.rx * Math.cos(a)), Y: Math.round(CY + R.ry * Math.sin(a)) })
    })
  })
  const height = groups[1].length ? CY + RINGS[1].ry + 90 : CY + RINGS[0].ry + 90
  return { pos, height }
}

/** Точка на кольцевой дороге по направлению от центра к (X, Y). */
function ringPt(X: number, Y: number): [number, number] {
  const dx = X - CX, dy = Y - CY
  const t = 1 / Math.sqrt((dx / RING.rx) ** 2 + (dy / RING.ry) ** 2)
  return [CX + dx * t, CY + dy * t]
}
const r1 = (v: number) => Math.round(v * 10) / 10

const PRESENCE: Record<CityHouse['presence'], [string, string]> = {
  working: ['на работе', 'на работе'],
  break: ['на перерыве', 'на перерыве'],
  away: ['дома', 'дома'],
  vacation: ['в отпуске', 'в отпуске'],
  off: ['сегодня выходной', 'сегодня выходной'],
}
export const presenceText = (h: CityHouse) => PRESENCE[h.presence][h.gender === 'f' ? 1 : 0]

const BRICK = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" style={{ flex: 'none' }}>
    <path d="M2.5 10.5 L12 15 L12 20 L2.5 15.5 Z" fill="#B8481F" />
    <path d="M12 15 L21.5 10.5 L21.5 15.5 L12 20 Z" fill="#8F3415" />
    <path d="M2.5 10.5 L12 6 L21.5 10.5 L12 15 Z" fill="#E57A4E" />
  </svg>
)

const BUILDER_LOOKS = [
  { ...NEUTRAL_LOOK, skin: '#E0AC83', hair: '#3A2E24', hairStyle: 'cap' as const, shirt: '#F59E0B' },
  { ...NEUTRAL_LOOK, skin: '#C98E66', hair: '#1B1B1F', hairStyle: 'cap' as const, shirt: '#FB923C', pants: '#334155' },
  { ...NEUTRAL_LOOK, skin: '#F1C9A5', hair: '#4A2F23', hairStyle: 'cap' as const, shirt: '#FBBF24' },
]
const TREES: [number, number, number][] = [[40, 300, 34], [976, 300, 34], [250, 230, 30], [766, 226, 30], [60, 160, 28], [956, 150, 26]]
const LAMP_T = [160, 20, 120, 60]
// Строители по кольцу: у каждого свой темп (с), фаза (с) и направление — без «строя».
const WALK = [{ dur: 34, delay: 0, rev: false }, { dur: 43, delay: -14, rev: true }, { dur: 52, delay: -31, rev: false }]

function CityMap({ city, selected, onSelect, onOpenCitadel, highlight }: {
  city: CityView
  selected: string | null
  /** Нажали на дом: что показать — решает страница (окно над домом). */
  onSelect: (userId: string, el: HTMLElement) => void
  onOpenCitadel: () => void
  /** Подсветить дома (основатель: «где нет света»). */
  highlight?: Set<string>
}) {
  const wrap = useRef<HTMLDivElement>(null)
  usePauseWhenHidden(wrap)
  // На телефоне доска не мельче половины: края обрезаются по центру, первое кольцо домов видно целиком.
  const { scale, width } = useFitScale(wrap, W, 0.5)
  const shift = Math.min(0, Math.round((width - W * scale) / 2))
  // Подписи на экране всегда ≥ 12px, поэтому на мелкой доске они относительно крупнее:
  // от 0.75 — имя и кирпичи недели, от 0.5 — только имя, ещё мельче — без подписей (есть окно дома).
  // Должностей на карте нет (владелец 04.12.2026: «только имена»).
  const showText = scale >= 0.5
  const showRole = scale >= 0.75
  const { pos, height } = useMemo(() => layoutHouses(city.houses), [city.houses])
  // Двигать и приближать: содержимое — доска (на телефоне шире окна, края можно подтянуть пальцем).
  const layer = useRef<HTMLDivElement>(null)
  const pz = usePanZoom(wrap, layer, {
    storageKey: 'game:view:city',
    bounds: () => ({ x: shift, y: 0, w: W * scale, h: Math.round(height * scale) }),
  })
  const K = GROUND_COLORS.night
  const isCeo = city.viewer === 'ceo'
  const c = city.citadel
  const pct = citadelPct(c)
  const bricksPct = c.req.find(r => r.key === 'bricks')?.pct ?? 100
  // Улучшили Цитадель (уровень вырос) — один салют над ней.
  const levelUp = useRise(c.level, 1100)

  const geo = useMemo(() => {
    const H0 = 520, S2 = H0 / 0.32 / 2
    const IM = (x: number, y: number) => [CX + (x - y) * 0.64, CY + (x + y) * 0.32]
    let grid = ''
    for (let k = -9; k <= 9; k++) {
      const g = k * 88, a0 = IM(g, -S2), a1 = IM(g, S2), b0 = IM(-S2, g), b1 = IM(S2, g)
      grid += `M${r1(a0[0])} ${r1(a0[1])} L${r1(a1[0])} ${r1(a1[1])} M${r1(b0[0])} ${r1(b0[1])} L${r1(b1[0])} ${r1(b1[1])} `
    }
    const ground = [[CX, CY - H0], [CX + 2 * H0, CY], [CX, CY + H0], [CX - 2 * H0, CY]].map(p => `${p[0]},${p[1]}`).join(' ')
    const ring = `M${CX - RING.rx} ${CY} A${RING.rx} ${RING.ry} 0 1 0 ${CX + RING.rx} ${CY} A${RING.rx} ${RING.ry} 0 1 0 ${CX - RING.rx} ${CY} `
    let roads = ring
    pos.forEach(p => { const q = ringPt(p.X, p.Y + 6); roads += `M${p.X} ${p.Y + 6} L${r1(q[0])} ${r1(q[1])} ` })
    return { grid, ground, ring, roads }
  }, [pos])

  // Строители клана: столько, сколько сейчас занято (не больше трёх).
  const walkers = Math.min(3, Math.max(0, city.builders.busy))
  const towns = isCeo ? city.war.slice(0, 2) : []
  const ents = useMemo(() => [...pos].sort((a, b) => a.Y - b.Y), [pos])

  return (
    <div ref={wrap} tabIndex={0} role="group" aria-roledescription="карта" aria-label={`Карта главного города. ${PZ_HINT}`}
      className="g-map g-pz rounded-xl border border-surface-200 dark:border-surface-700" style={{ height: Math.round(height * scale) }}>
      <div ref={layer} className="g-pz-layer">
      <div className="g-board" style={{ width: W, height, left: shift, transform: `scale(${scale})`, '--g-inv': String(1 / scale) } as CSSProperties}>
        <svg aria-hidden="true" width={W} height={height} viewBox={`0 0 ${W} ${height}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
          <defs>
            <radialGradient id="g-city-gnd" cx="50%" cy="46%" r="55%">
              <stop offset="0%" stopColor={K.ground2} />
              <stop offset="100%" stopColor={K.ground} />
            </radialGradient>
            <radialGradient id="g-city-warm">
              <stop offset="0%" stopColor="rgba(255,184,92,.30)" />
              <stop offset="100%" stopColor="rgba(255,184,92,0)" />
            </radialGradient>
          </defs>
          <polygon points={geo.ground} fill="url(#g-city-gnd)" stroke={K.dzLine} strokeWidth={1} />
          <path d={geo.grid} fill="none" stroke={K.tile} strokeWidth={1} />
          <ellipse cx={CX} cy={CY + 16} rx={270} ry={142} fill="url(#g-city-warm)" />
          <path d={geo.roads} fill="none" stroke={K.curb} strokeWidth={22} strokeLinecap="round" strokeLinejoin="round" />
          <path d={geo.roads} fill="none" stroke={K.road} strokeWidth={15} strokeLinecap="round" strokeLinejoin="round" />
          <path d={geo.roads} fill="none" stroke={K.roadLine} strokeWidth={1.5} strokeDasharray="7 9" strokeLinecap="round" />
        </svg>

        {TREES.map(([x, y, s], i) => {
          const h = Math.round(s * 1.35)
          return (
            <div key={i} aria-hidden="true" className="g-tree" style={{ left: x - s / 2, top: y - h, width: s, height: h }}>
              <span style={{ position: 'absolute', left: '-18%', right: '-18%', bottom: '-12%', height: '30%', borderRadius: '50%', background: 'var(--g-tree-shadow)' }} />
              <span style={{ position: 'absolute', left: '50%', bottom: 0, width: 5, marginLeft: -2.5, height: '34%', borderRadius: 2, background: 'var(--g-trunk)' }} />
              <span style={{ position: 'absolute', left: 0, top: 0, width: s, height: s, borderRadius: '50%', background: 'var(--g-tree)' }} />
              <span style={{ position: 'absolute', left: '16%', top: '9%', width: '56%', height: Math.round(s * 0.56), borderRadius: '50%', background: 'var(--g-tree-top)' }} />
            </div>
          )
        })}

        {LAMP_T.map((t, i) => {
          const a = t * Math.PI / 180, x = CX + (RING.rx + 22) * Math.cos(a), y = CY + (RING.ry + 14) * Math.sin(a)
          return (
            <div key={i} aria-hidden="true" style={{ position: 'absolute', left: x, top: y, width: 0, height: 0, pointerEvents: 'none' }}>
              <span className="lamp-halo" style={{ position: 'absolute', left: -40, top: -66, width: 80, height: 80, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--g-lamp), transparent)', animationDelay: `${i * 0.8}s` }} />
              <span style={{ position: 'absolute', left: -1.5, top: -24, width: 3, height: 24, borderRadius: 2, background: 'var(--g-lamp-post)' }} />
              <span style={{ position: 'absolute', left: -5, top: -30, width: 10, height: 10, borderRadius: '50%', background: 'var(--g-lamp-head)' }} />
            </div>
          )
        })}

        {towns.map((t, i) => {
          const x = i === 0 ? 150 : W - 150, y = 150
          return (
            <Link key={t.townId} to={`/game/town/${t.townId}`} className="g-hit" aria-label={`${t.name}: план ${t.planPct}%, ${t.stars} ${plural(t.stars, 'звезда', 'звезды', 'звёзд')} из 3. Открыть город`}
              style={{ left: x - 42, top: y - 67, width: 84, height: 84, zIndex: y }}>
              <Building kind="hall" color={t.color} level={Math.max(1, t.stars + 1)} lit late={false} ready={false} night size={84} label={t.name} />
              {showRole && (
                <span className="g-label g-maptext-sm font-semibold text-surface-50" style={{ left: 42, top: 86, padding: '.2em .6em' }}>
                  <i aria-hidden="true" style={{ display: 'inline-block', width: '.65em', height: '.65em', borderRadius: '50%', background: t.color, marginRight: '.4em' }} />
                  {t.name} · план {t.planPct}%
                </span>
              )}
            </Link>
          )
        })}

        {/* Цитадель: «ноги» рисунка (180, 268 из 360×344) — в центре кольца. */}
        <div style={{ position: 'absolute', left: CX - 225, top: CY - 335, width: 450, height: 430, zIndex: CY, pointerEvents: 'none' }}>
          <span aria-hidden="true" style={{ position: 'absolute', left: 25, top: 190, width: 400, height: 220, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--g-warm), transparent)' }} />
          {c.ready && !!c.nextLevel && (
            <span aria-hidden="true" className="bld-glow" style={{ position: 'absolute', left: 25, top: 75, width: 400, height: 350, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(251,191,36,.30), transparent)' }} />
          )}
          <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}>
            <Citadel level={c.level} wallsPct={bricksPct} size={450} night />
          </span>
          {levelUp && <Salute key={levelUp.key} x={225} y={105} />}
          <button type="button" className="g-hit" onClick={onOpenCitadel} style={{ left: 60, top: 60, width: 330, height: 330, borderRadius: '50%', pointerEvents: 'auto' }}
            aria-label={`Цитадель «${c.title}», уровень ${c.level} «${c.name}»${c.nextLevel ? `, улучшение до ${c.nextLevel} — ${pct}%` : ''}. Открыть окно Цитадели`} />
        </div>

        {ents.map((p, i) => {
          const h = p.house
          const u = h.util
          const away = h.presence === 'vacation'
          const dim = h.presence === 'away' || h.presence === 'off'
          const sel = selected === h.userId
          const hl = highlight?.has(h.userId)
          const name = h.isMe ? 'Вы' : h.name
          const items = utilItems(u)
          // Только имя — без должности (владелец 04.12.2026).
          const aria = `${h.isMe ? 'Ваш дом' : h.name}. ${presenceText(h)}. Вклад недели: ${h.bricksWeek} ${plural(h.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}. ${u.summary}.`
          return (
            <div key={h.userId} style={{ position: 'absolute', left: p.X - 48, top: p.Y - 60, width: 96, height: 80, zIndex: p.Y + 400 }}>
              {(sel || hl || h.isMe) && (
                <span aria-hidden="true" style={{
                  position: 'absolute', left: 0, top: 40, width: 96, height: 44, borderRadius: '50%', boxSizing: 'border-box',
                  border: `2.5px ${sel ? 'solid' : 'dashed'} ${sel ? 'var(--g-ring)' : 'var(--g-gold)'}`, background: hl || sel ? 'var(--g-gold-soft)' : 'transparent',
                }} />
              )}
              <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0 }}>
                <UtilityHouse roof={h.look.shirt} light={u.ai === true} water={u.tg === true} heat={u.shift === true} garden={u.rest !== false} away={away} />
              </span>
              {!away && (
                <span aria-hidden="true" style={{ position: 'absolute', left: 24, top: 44, opacity: dim ? 0.5 : 1 }}>
                  <Npc look={h.look} size={34} act={h.presence === 'working'} delay={`${(i * 0.37).toFixed(2)}s`} label={h.name} />
                </span>
              )}
              {away && (
                <span aria-hidden="true" style={{ position: 'absolute', left: 26, top: 58 }}>
                  <svg width="22" height="20" viewBox="0 0 22 20"><path d="M8 4 V2 H14 V4" fill="none" stroke="#5A3E2B" strokeWidth="1.6" /><path d="M3 4 H19 A1.5 1.5 0 0 1 20.5 5.5 V17 A1.5 1.5 0 0 1 19 18.5 H3 A1.5 1.5 0 0 1 1.5 17 V5.5 A1.5 1.5 0 0 1 3 4 Z" fill="#C2410C" /><path d="M6 4 V18.5 M16 4 V18.5" fill="none" stroke="#FDBA74" strokeWidth="1.6" /></svg>
                </span>
              )}
              {showRole && (
                <span aria-hidden="true" className="g-label g-maptext-sm inline-flex items-center gap-[.15em] font-bold text-surface-50" style={{ left: 82, top: 8, padding: '.1em .45em .1em .25em', borderRadius: 999 }}>
                  {BRICK}{h.bricksWeek}
                </span>
              )}
              {/* Статус по «Сменам» — точка над головой (слово — в подписи кнопки и в окне). */}
              <span aria-hidden="true" style={{ position: 'absolute', left: 37, top: away ? 50 : 36, lineHeight: 0 }}>
                <PresenceDot presence={h.presence} size={9} />
              </span>
              <button type="button" className="g-hit" onClick={e => onSelect(h.userId, e.currentTarget)} aria-pressed={sel} aria-label={aria}
                title={items.map(x => x.text).join(' · ')}
                style={{ left: 4, top: 6, width: 88, height: 84 }} />
              {showText && (
                <span aria-hidden="true" className="g-label g-maptext font-semibold text-surface-50" style={{ left: 48, top: 84, padding: '.15em .55em' }}>
                  {name}
                </span>
              )}
            </div>
          )
        })}

        {WALK.slice(0, walkers).map((w, i) => (
          <div key={i} aria-hidden="true" className={w.rev ? 'walker walker-rev' : 'walker'} style={{
            position: 'absolute', left: 0, top: 0, width: 24, height: 42, pointerEvents: 'none', zIndex: 2000,
            offsetPath: `path('${geo.ring}')`, offsetAnchor: '50% 100%', animationDuration: `${w.dur}s`, animationDelay: `${w.delay}s`,
            // при «меньше движения» анимации нет — строители стоят в разных местах кольца, а не стопкой
            offsetDistance: `${12 + i * 31}%`,
          } as CSSProperties}>
            <span style={{ position: 'absolute', left: 0, top: 12 }}>
              <Npc look={BUILDER_LOOKS[i]} size={30} walk label="Строитель" />
            </span>
            <span style={{ position: 'absolute', left: 4, top: 0 }}>{BRICK}</span>
          </div>
        ))}

        {showText && (
          <span aria-hidden="true" className="g-label g-maptext font-bold" style={{ left: CX, top: CY + RING.ry + 14, color: 'var(--g-gold-text)', padding: '.2em .7em', zIndex: CY + 1 }}>
            {c.nextLevel ? <>ур. {c.level} → {c.nextLevel} · <CountUp value={pct} />%</> : `ур. ${c.level} · построено`}
          </span>
        )}

        <Cloud boardW={W} top={40} delay={-22} />
        <Cloud boardW={W} top={Math.round(height * 0.55)} slow delay={-75} />
      </div>
      </div>
      <PanZoomControls api={pz} />
      {!pos.length && (
        <p className="absolute inset-x-0 bottom-3 text-center text-sm text-surface-300">Домов пока нет — они появятся, когда команда начнёт работать в CRM.</p>
      )}
      <span className="sr-only">На карте {city.houses.length} {plural(city.houses.length, 'дом', 'дома', 'домов')}; всего кирпичей за неделю: {fmtN(city.houses.reduce((a, h) => a + h.bricksWeek, 0))}.</span>
    </div>
  )
}

export default memo(CityMap)
