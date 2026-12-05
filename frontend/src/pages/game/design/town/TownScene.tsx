// «Город бизнеса» — сцена по макету Town.dc.html / MobileTown.dc.html (04.12.2026).
// Фиксированный размер (окно макета 1340×750, на телефоне ×0.6), один слой без своей прокрутки:
// двигает и масштабирует её usePanZoom снаружи (TownDesignView).
//
// Слои снизу вверх: земля (SVG), спрайты по глубине x + y (идущие, деревья, фонари, флаг, здания
// с краном/участком из BuildingArt, ратуша, люди), ярлыки (вывески кварталов, таблички зданий —
// всегда поверх зданий и без наложений, табличка ратуши), «пузыри» и имена людей, облака.
// Нажатие на здание / человека / ратушу → onPick(kind, id, элемент) — окно над объектом открывает страница.
import { memo, useCallback, useId, useRef, type CSSProperties, type MouseEvent } from 'react'
import Building from '@/components/game/art/BuildingArt'
import Npc from '@/components/game/art/NpcArt'
import PresenceDot from '@/components/game/PresenceDot'
import { NPC_GEOM, VIEW_H, VIEW_W, VIEW_X, VIEW_Y, WALKER_GEOM, type SceneBuilding, type SceneModel, type SceneNpc, type SceneSprite, type SceneWalker } from './sceneLayout'
import { ICON, type PickFn } from './townModel'
import './town.css'

export interface TownSceneProps {
  model: SceneModel
  /** Нажали на объект: окно над ним открывает страница. Ссылка должна быть постоянной (useCallback). */
  onPick: PickFn
  /** Режим правки: пока только пробрасывается (data-edit на сцене, курсор «взять» у зданий). */
  editMode?: boolean
  /** Перетащили здание (координаты земли). Перетаскивание подключит страница: кнопка здания — [data-gt-b]. */
  onMoveBuilding?: (id: string, x: number, y: number) => void
}

const px = (v: number) => v + 'px'
const Ico = ({ d, size = 12, w = 2.4, style }: { d: string; size?: number; w?: number; style?: CSSProperties }) => (
  <svg aria-hidden="true" className="gt-ico" width={size} height={size} viewBox="0 0 24 24" style={{ strokeWidth: w, ...style }}><path d={d} /></svg>
)
const sel = (v: string) => v.replace(/["\\]/g, '\\$&')

// ---------------------------------------------------------------------------------------------
/** Земля: плиты по краю, ромб с градиентом, сетка, кварталы, пруд, дороги (координаты доски). */
const Ground = memo(function Ground({ g, W, H, compact }: { g: SceneModel['ground']; W: number; H: number; compact: boolean }) {
  const gid = 'gt-ground-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const fills = ['var(--gt-dz1)', 'var(--gt-dz2)', 'var(--gt-dz3)', 'var(--gt-dz4)']
  const k = compact ? 1 / 0.6 : 1
  return (
    <svg aria-hidden="true" className="gt-abs" width={W} height={H} viewBox={`${VIEW_X} ${VIEW_Y} ${VIEW_W} ${VIEW_H}`}
      style={{ left: 0, top: 0, overflow: 'visible' }}>
      <defs>
        <radialGradient id={gid} cx="50%" cy="46%" r="62%">
          <stop offset="0%" style={{ stopColor: 'var(--gt-ground-2)' }} />
          <stop offset="100%" style={{ stopColor: 'var(--gt-ground)' }} />
        </radialGradient>
      </defs>
      <polygon points={g.slabL} style={{ fill: compact ? '#0B0F15' : 'var(--gt-slab-l)' }} />
      <polygon points={g.slabR} style={{ fill: compact ? '#0B0F15' : 'var(--gt-slab-r)' }} />
      <polygon points={g.ground} style={compact
        ? { fill: 'var(--gt-ground)', stroke: 'var(--gt-edge-hi)', strokeWidth: 1.5 * k, strokeLinejoin: 'round' }
        : { fill: `url(#${gid})`, stroke: 'var(--gt-dz-line)', strokeWidth: 1 }} />
      <path d={g.grid} style={{ fill: 'none', stroke: 'var(--gt-tile)', strokeWidth: k }} />
      {g.districts.map(d => (
        <path key={d.index} d={d.path} style={compact
          ? { fill: 'rgba(255,255,255,.025)', stroke: 'rgba(154,165,179,.22)', strokeWidth: 1.2 * k, strokeDasharray: `${6 * k} ${5 * k}`, strokeLinejoin: 'round' }
          : { fill: fills[d.index % 4], stroke: 'var(--gt-dz-line)', strokeWidth: 1.5, strokeDasharray: '7 7' }} />
      ))}
      {g.pond && <>
        <ellipse cx={g.pond.cx} cy={g.pond.cy} rx={72} ry={37} style={{ fill: 'var(--gt-water-rim)' }} />
        <ellipse cx={g.pond.cx} cy={g.pond.cy} rx={67} ry={33} style={{ fill: 'var(--gt-water)' }} />
      </>}
      <path d={g.roads} style={{ fill: 'none', stroke: 'var(--gt-curb)', strokeWidth: compact ? 15 * k : 26, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      <path d={g.roads} style={{ fill: 'none', stroke: 'var(--gt-road)', strokeWidth: compact ? 11 * k : 18, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      <path d={g.roads} style={{ fill: 'none', stroke: 'var(--gt-road-line)', strokeWidth: compact ? 1.3 * k : 1.6, strokeDasharray: compact ? `${4 * k} ${6 * k}` : '8 10', strokeLinecap: 'round' }} />
    </svg>
  )
})

// ---------------------------------------------------------------------------------------------
function Tree({ t, s }: { t: Extract<SceneSprite, { t: 'tree' }>; s: number }) {
  return (
    <div aria-hidden="true" className="gt-abs" style={{ left: t.x, top: t.y, width: t.w, height: t.h }}>
      <span className="gt-abs" style={{ left: '-18%', right: '-18%', bottom: '-12%', height: '30%', borderRadius: '50%', background: 'var(--gt-tree-shadow)' }} />
      <span className="gt-abs" style={{ left: '50%', bottom: 0, width: 5 * s, marginLeft: -2.5 * s, height: '34%', borderRadius: 2, background: 'var(--gt-trunk)' }} />
      <span className="gt-abs" style={{ left: 0, top: 0, width: t.w, height: t.w, borderRadius: '50%', background: 'var(--gt-tree)' }} />
      <span className="gt-abs" style={{ left: '16%', top: '9%', width: '56%', height: t.top, borderRadius: '50%', background: 'var(--gt-tree-top)' }} />
    </div>
  )
}

function Lamp({ l, s }: { l: Extract<SceneSprite, { t: 'lamp' }>; s: number }) {
  const n = (v: number) => v * s
  return (
    <div aria-hidden="true" className="gt-abs" style={{ left: l.x, top: l.y, width: 0, height: 0 }}>
      <span className={'gt-abs' + (l.halo ? ' gt-halo' : '')}
        style={{ left: n(-46), top: n(-72), width: n(92), height: n(92), borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gt-lamp), transparent)', opacity: 0.65, animationDelay: l.delay + 's' }} />
      <span className="gt-abs" style={{ left: n(-9), top: n(-4), width: n(18), height: n(8), borderRadius: '50%', background: 'var(--gt-tree-shadow)' }} />
      <span className="gt-abs" style={{ left: n(-1.5), top: n(-24), width: n(3), height: n(24), borderRadius: 2, background: 'var(--gt-lamp-post)' }} />
      <span className="gt-abs" style={{ left: n(-5), top: n(-30), width: n(10), height: n(10), borderRadius: '50%', background: 'var(--gt-lamp-head)' }} />
    </div>
  )
}

function Flag({ f }: { f: Extract<SceneSprite, { t: 'flag' }> }) {
  return (
    <svg aria-hidden="true" className="gt-abs" width="44" height="74" viewBox="0 0 44 74" style={{ left: f.x, top: f.y, overflow: 'visible' }}>
      <ellipse cx="7" cy="72" rx="9" ry="3.5" style={{ fill: 'var(--gt-tree-shadow)' }} />
      <path d="M4 72 L10 72 L9 68 L5 68 Z" style={{ fill: 'var(--gt-pole)' }} />
      <path d="M7 69 L7 5" style={{ fill: 'none', stroke: 'var(--gt-pole)', strokeWidth: 2.4, strokeLinecap: 'round' }} />
      <circle cx="7" cy="4" r="2.6" style={{ fill: 'var(--gt-gold)' }} />
      <path className="gt-flag-cloth" d="M8 7 L36 7 L31 14.5 L36 22 L8 22 Z" style={{ fill: f.color, stroke: 'rgba(0,0,0,.2)', strokeWidth: 1, strokeLinejoin: 'round' }} />
    </svg>
  )
}

function BuildingSprite({ b, s, compact, onPick }: { b: SceneBuilding; s: number; compact: boolean; onPick: PickFn }) {
  return (
    <div className="gt-abs" style={{ left: b.left, top: b.top, width: b.size, height: b.size }}>
      <span aria-hidden="true" className="gt-abs" style={{ left: 0, top: 0 }}>
        {b.empty
          ? <Building kind={b.kind} color={b.color} empty night size={b.size} label={b.name} />
          : <Building kind={b.kind} color={b.color} level={b.level} lit={b.lit} late={b.late} ready={b.ready} smoke={b.smoke}
            crane={b.crane} craneDelay={b.craneDelay} thick={compact} lot={compact} warm={b.lit}
            night size={b.size} label={b.name} className={b.idle ? 'gt-idle' : undefined} />}
      </span>
      <button type="button" className="gt-hit" data-gt-b={b.id} aria-label={b.aria}
        style={{ left: 16 * s, top: 8 * s, width: 100 * s, height: 122 * s }}
        onClick={e => onPick('building', b.id, e.currentTarget)} />
    </div>
  )
}

function HallSprite({ m, onPick }: { m: SceneModel; onPick: PickFn }) {
  const h = m.hall, s = m.s
  return (
    <div className="gt-abs" style={{ left: h.left, top: h.top, width: h.size, height: h.size }}>
      <span aria-hidden="true" className="gt-abs" style={{ left: 0, top: 0 }}>
        <Building kind="hall" color="#FBBF24" level={3} lit warm thick={m.compact} lot={m.compact} night size={h.size} label="Ратуша" />
      </span>
      <button type="button" className="gt-hit" data-gt-hall="" aria-label={h.aria}
        style={{ left: 16 * s, top: 8 * s, width: 100 * s, height: 122 * s }}
        onClick={e => onPick('hall', m.townId, e.currentTarget)} />
    </div>
  )
}

function NpcBody({ n, compact }: { n: SceneNpc; compact: boolean }) {
  const G = compact ? NPC_GEOM.mobile : NPC_GEOM.desktop
  return (
    <div aria-hidden="true" className="gt-abs" style={{ left: n.x, top: n.y, width: 0, height: 0 }}>
      <span className="gt-abs" style={{ left: -G.shadowW / 2, top: -G.shadowH / 2, width: G.shadowW, height: G.shadowH, borderRadius: '50%', background: 'var(--gt-tree-shadow)' }} />
      <span className="gt-abs" style={{ left: -G.w / 2, top: G.bodyTop }}>
        <Npc look={n.look} size={G.size} bob={n.act} act={n.act} delay={n.delay} label={n.name} />
      </span>
    </div>
  )
}

function Walker({ w, compact, onPick }: { w: SceneWalker; compact: boolean; onPick: PickFn }) {
  const G = compact ? WALKER_GEOM.mobile : WALKER_GEOM.desktop
  const style = {
    width: G.w, height: G.h,
    '--gt-ax': px(w.ax), '--gt-ay': px(w.ay), '--gt-bx': px(w.bx), '--gt-by': px(w.by), '--gt-rx': px(w.rx), '--gt-ry': px(w.ry),
    '--gt-dur': w.dur + 's', animationDelay: w.delay + 's',
  } as CSSProperties
  return (
    <button type="button" className="gt-pin gt-walker" style={style} aria-label={w.aria} onClick={e => onPick('npc', w.userId, e.currentTarget)}>
      <span aria-hidden="true" className="gt-abs" style={{ left: G.w / 2 - 13 * (compact ? 0.7 : 1), bottom: 0, width: 26 * (compact ? 0.7 : 1), height: 9 * (compact ? 0.7 : 1), borderRadius: '50%', background: 'var(--gt-tree-shadow)' }} />
      <span aria-hidden="true" className="gt-abs" style={{ left: 1, bottom: 2 }}>
        <Npc look={w.look} size={G.npc} walk label={w.name} />
      </span>
      <span aria-hidden="true" className="gt-tag" style={{ top: G.tagTop }}><PresenceDot presence={w.presence} size={7} />{w.name}</span>
      <span aria-hidden="true" className="gt-tip" style={{ bottom: 'calc(100% + 4px)' }}><b>{w.tip1}</b><span>{w.tip2}</span></span>
    </button>
  )
}

/** Спрайты по глубине: дальние раньше, ближние поверх. */
const Sprites = memo(function Sprites({ m, onPick }: { m: SceneModel; onPick: PickFn }) {
  const s = m.s
  return (
    <div className="gt-layer">
      {m.walkers.map(w => <Walker key={w.key} w={w} compact={m.compact} onPick={onPick} />)}
      {m.sprites.map(sp => {
        switch (sp.t) {
          case 'tree': return <Tree key={sp.key} t={sp} s={s} />
          case 'lamp': return <Lamp key={sp.key} l={sp} s={s} />
          case 'flag': return <Flag key={sp.key} f={sp} />
          case 'b': return <BuildingSprite key={sp.key} b={sp.b} s={s} compact={m.compact} onPick={onPick} />
          case 'hall': return <HallSprite key={sp.key} m={m} onPick={onPick} />
          case 'npc': return <NpcBody key={sp.key} n={sp.n} compact={m.compact} />
          default: return null
        }
      })}
    </div>
  )
})

// ---------------------------------------------------------------------------------------------
/** Табличка здания (компьютер): ур. + название, «N из M», полоска, статус — по уровню ярлыка. */
function Plaque({ b, onOpen }: { b: SceneBuilding; onOpen: (id: string, el: HTMLElement) => void }) {
  const L = b.label
  return (
    <div aria-hidden="true" className="gt-plq" onClick={(e: MouseEvent<HTMLDivElement>) => onOpen(b.id, e.currentTarget)}
      style={{ left: L.x, top: L.y, height: L.h, borderColor: b.ready ? 'var(--gt-gold-line)' : 'transparent' }}>
      <span className="gt-plq-r1">{!b.empty && !b.byLevel && <span className="gt-lvl" data-tip-t="Уровень дома" data-tip="Растёт, когда этап выполнил план и его улучшили.">ур. {b.lvl}</span>}<b className="gt-plq-name gt-ell">{b.name}</b></span>
      {b.byLevel
        ? <span className="gt-plq-num gt-ell" data-tip-t="Уровень" data-tip="Сколько улучшений подтверждено.">ур. <b className="gt-nums">{b.lvl}</b></span>
        : <span className="gt-plq-num gt-ell" data-tip-t="Сделано / план" data-tip="Цифры за месяц.">{b.fact ? <b className="gt-nums">{b.fact}</b> : <span className="gt-nums">0</span>} из {b.plan} {b.unit}</span>}
      {L.level < 2 && <span className="gt-bar"><i style={{ width: b.pct + '%', background: b.color }} /></span>}
      {L.level === 0 && b.status && (
        <span className="gt-plq-st gt-ell" style={{ padding: b.status.pad, background: b.status.bg, color: b.status.color }}>{b.status.text}</span>
      )}
      {L.level === 0 && b.status?.sub && <span className="gt-plq-sub"><Ico d={ICON.addUser} size={13} w={2.2} />{b.status.sub}</span>}
      {b.late && <span className="gt-late-tag" data-tip-t="Просрочено" data-tip="На этом здании есть просроченная задача.">просрочено {b.lateN}</span>}
    </div>
  )
}

/** Значок здания (телефон; на компьютере — когда табличке тесно): «34 из 40» и вторичная часть, если влезла. */
function Badge({ b, onOpen }: { b: SceneBuilding; onOpen: (id: string, el: HTMLElement) => void }) {
  const d = b.badge
  const ic = b.state === 'eta' ? 'var(--gt-ok)' : b.state === 'short' ? 'var(--gt-accent-text)' : 'currentColor'
  return (
    <div aria-hidden="true" className="gt-badge" onClick={(e: MouseEvent<HTMLDivElement>) => onOpen(b.id, e.currentTarget)}
      style={{ left: b.cx, top: b.label.y, background: d.bg, color: d.fg, borderColor: b.late ? 'var(--gt-late)' : d.line }}>
      <Ico d={d.icon} size={12} w={2.6} style={{ color: ic }} />
      <span className="gt-nums">{d.text}</span>
      {b.label.level === 0 && d.extra && <span style={{ fontWeight: 600, color: b.state === 'eta' ? 'var(--gt-ok)' : 'var(--gt-accent-text)' }}>· {d.extra}</span>}
    </div>
  )
}

const Labels = memo(function Labels({ m, openBuilding, openHall }: {
  m: SceneModel
  openBuilding: (id: string, el: HTMLElement) => void
  openHall: (el: HTMLElement) => void
}) {
  const h = m.hall
  return (
    <div className="gt-layer">
      {m.signs.map(sg => (
        <span key={sg.key} aria-hidden="true" className="gt-sign" style={{ left: sg.x, top: sg.y }}>
          <span>{sg.l1}</span>{sg.l2 && <span>{sg.l2}</span>}
        </span>
      ))}
      {m.buildings.map(b => (m.compact || b.label.level === 3
        ? <Badge key={b.id} b={b} onOpen={openBuilding} />
        : <Plaque key={b.id} b={b} onOpen={openBuilding} />))}
      {h.plaque && (m.compact
        ? (
          <div aria-hidden="true" className="gt-badge" onClick={(e: MouseEvent<HTMLDivElement>) => openHall(e.currentTarget)}
            style={{ left: h.cx, top: h.plaque.y, background: 'var(--gt-plate)', color: 'var(--gt-gold-text)', borderColor: 'var(--gt-gold-line)' }}>
            <Ico d={ICON.flag} size={12} w={2.4} />{h.head}
          </div>
        )
        : (
          <div aria-hidden="true" className="gt-hallplq" onClick={(e: MouseEvent<HTMLDivElement>) => openHall(e.currentTarget)}
            style={{ left: h.plaque.x, top: h.plaque.y }}>
            <span className="gt-hallplq-h"><Ico d={ICON.flag} size={14} w={2.2} />{h.head}</span>
            <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gt-text)' }}>{h.text || 'Цель пока не задана'}</span>
          </div>
        ))}
    </div>
  )
})

// ---------------------------------------------------------------------------------------------
/** Люди у зданий: «пузырь» через сколько закончит, имя с точкой статуса, подсказка при наведении. */
const Pins = memo(function Pins({ m, onPick }: { m: SceneModel; onPick: PickFn }) {
  const G = m.compact ? NPC_GEOM.mobile : NPC_GEOM.desktop
  return (
    <div className="gt-layer">
      {m.npcs.map(n => (
        <button key={n.key} type="button" className="gt-pin" aria-label={n.aria}
          data-gt-npc={n.userId} data-job-id={n.jobId} data-building-id={n.buildingId}
          style={{ left: n.x - G.hw, top: n.y + G.bubbleTop, width: G.hw * 2, height: G.tagTop + 18 - G.bubbleTop }}
          onClick={e => onPick('npc', n.userId, e.currentTarget)}>
          <span aria-hidden="true" className="gt-bubble"
            style={{ background: n.late ? 'var(--gt-late)' : 'var(--gt-bubble)', color: n.late ? 'var(--gt-late-ink)' : 'var(--gt-bubble-ink)' }}>{n.bubble}</span>
          <span aria-hidden="true" className="gt-tag"
            style={{ top: G.tagTop - G.bubbleTop, borderColor: n.late ? 'var(--gt-late)' : undefined }}>
            <PresenceDot presence={n.presence} size={7} />{n.name}
          </span>
          <span aria-hidden="true" className="gt-tip" style={{ borderColor: n.late ? 'var(--gt-late)' : undefined }}>
            <b>{n.tip1}</b><span style={{ color: n.tip2Color }}>{n.tip2}</span><span>{n.tip3}</span>
          </span>
        </button>
      ))}
    </div>
  )
})

const Clouds = memo(function Clouds({ clouds }: { clouds: SceneModel['clouds'] }) {
  if (!clouds.length) return null
  return (
    <div aria-hidden="true" className="gt-clouds">
      {clouds.map(c => (
        <div key={c.key} className={'gt-cloud' + (c.second ? ' gt-cloud-2' : '')} style={{ top: c.y }}>
          <span style={{ left: c.x, top: c.shadeY, width: c.w, height: c.h, background: 'radial-gradient(closest-side, var(--gt-cloud-shade), transparent)' }} />
          <span style={{ left: c.x, top: 0, width: c.w, height: c.h, background: 'radial-gradient(closest-side, var(--gt-cloud), transparent)' }} />
          <span style={{ left: c.x2, top: c.y2, width: c.w2, height: c.h2, background: 'radial-gradient(closest-side, var(--gt-cloud), transparent)' }} />
        </div>
      ))}
    </div>
  )
})

// ---------------------------------------------------------------------------------------------
function TownScene({ model: m, onPick, editMode }: TownSceneProps) {
  const root = useRef<HTMLDivElement>(null)
  // табличка / значок открывают окно над самим зданием (якорь — его кнопка)
  const openBuilding = useCallback((id: string, el: HTMLElement) => {
    const btn = root.current?.querySelector<HTMLElement>(`[data-gt-b="${sel(id)}"]`)
    onPick('building', id, btn ?? el)
  }, [onPick])
  const openHall = useCallback((el: HTMLElement) => {
    const btn = root.current?.querySelector<HTMLElement>('[data-gt-hall]')
    onPick('hall', m.townId, btn ?? el)
  }, [onPick, m.townId])
  return (
    <div ref={root} className="gt-scene" data-edit={editMode ? '' : undefined} style={{ width: m.W, height: m.H }}>
      <Ground g={m.ground} W={m.W} H={m.H} compact={m.compact} />
      <Sprites m={m} onPick={onPick} />
      <Labels m={m} openBuilding={openBuilding} openHall={openHall} />
      <Pins m={m} onPick={onPick} />
      <Clouds clouds={m.clouds} />
    </div>
  )
}

export default memo(TownScene)
