/**
 * «Бизнесы» — сцена-карта по макету World.dc.html (04.12.2026): море, столица с районами и
 * Цитаделью на площади, острова, мосты, паром и пристань, фонари, дым, облака, люди команды.
 * Фиксированный размер 900×820 в координатах макета, без своей прокрутки: сцену кладут в слой
 * usePanZoom (WorldDesignView). Карточки бизнесов стоят по краям карты, как в макете.
 *
 * Нажатия — одним обработчиком на корне (data-gw-*): тяжёлые части (здания, люди) не
 * перерисовываются при смене выбора. Остров/район → onSelectTown + onPick('town');
 * здание → onSelectTown(его бизнес) + onPick('building', 'townId:buildingId');
 * человек → onPick('npc', id); двойной щелчок по острову, району или зданию → onOpenTown.
 *
 * Движение — только transform и opacity (world.css, ключевые кадры gw-*); идущие по мостам —
 * transform по точкам пути (keyframes gw-walk-* в <style> сцены), без offset-path.
 */
import { Fragment, memo, useCallback, useId, useMemo, useRef, type CSSProperties, type MouseEvent } from 'react'
import Building from '@/components/game/art/BuildingArt'
import Npc from '@/components/game/art/NpcArt'
import PresenceDot from '@/components/game/PresenceDot'
import {
  CAPITAL_ID, NPC_SIZE, NPC_W, SCENE_H, SCENE_W, plural, r1, rgba,
  type BuildingSprite, type CapitalSignData, type CaptionView, type CastleView, type DistrictSignData, type IslandSignData,
  type IsleView, type NameLabel, type NpcSprite, type Pt, type Sprite, type TimerChip, type WalkerView, type WorldModel,
  type WorldSelection,
} from './worldModel'
import './world.css'

export type PickKind = 'town' | 'building' | 'npc'

export interface WorldSceneProps {
  model: WorldModel
  sel: WorldSelection
  onSelectTown: (id: string) => void
  onPick: (kind: PickKind, id: string, el: HTMLElement) => void
  onOpenTown: (id: string) => void
}

const VB = `0 0 ${SCENE_W} ${SCENE_H}`
const ICON = {
  up: 'M12 19V5 M5 12l7-7 7 7',
  citadel: 'M4 21V9l2-1V5h2v2h2V5h4v2h2V5h2v3l2 1v12z M10 21v-4a2 2 0 0 1 4 0v4',
  chevron: 'M9 6l6 6-6 6',
}
const strokeIcon = (stroke: string, w: number): CSSProperties => ({ fill: 'none', stroke, strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round' })

/** Стрелка «скоро улучшится» (золотая). */
export function UpArrow({ size = 11, w = 3.2 }: { size?: number; w?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" style={{ flex: 'none', ...strokeIcon('var(--gold-text)', w) }}><path d={ICON.up} /></svg>
}
export function CitadelIcon() {
  return <svg aria-hidden="true" width={16} height={16} viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: 'var(--gold-text)', strokeWidth: 2, strokeLinejoin: 'round' }}><path d={ICON.citadel} /></svg>
}

// ───────── карточки бизнесов (на карте — по краям; на телефоне — списком) ─────────

interface SignProps<D> {
  d: D
  selected: boolean
  onSelect: (id: string) => void
  /** На карте — в своих координатах макета; в списке — по ширине колонки. */
  placed?: boolean
}
const placeOf = (d: { x: number; y: number; w: number }, placed?: boolean): CSSProperties => (placed ? { left: d.x, top: d.y, width: d.w } : {})

export function CapitalSign({ d, selected, onSelect, onOpen, placed }: SignProps<CapitalSignData> & { onOpen: (id: string) => void }) {
  const cit = d.cit
  return (
    <div className="gw-sign" style={{ ...placeOf(d, placed), borderColor: selected ? 'var(--gold-text)' : undefined }}>
      <button type="button" className="gw-sign-btn" onClick={() => onSelect(d.id)} aria-pressed={selected} aria-label={d.aria}>
        <i className="gw-dot" style={{ background: d.color, boxShadow: `0 0 0 3px ${rgba('#FBBF24', 0.25)}` }} />
        <b className="gw-sign-name">{d.name}</b>
        <span className="gw-stage" style={{ borderColor: 'var(--gold-text)', color: 'var(--gold-text)' }}>столица</span>
      </button>
      <p className="gw-sign-sub">{d.sub}</p>
      <div style={{ height: 1, background: 'var(--line)', margin: '2px 0' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <CitadelIcon />
        <b style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600 }}>Цитадель «{cit?.title ?? 'Своя студия'}»</b>
        {cit && <span className="gw-lvl" style={{ marginLeft: 'auto' }}>ур. {cit.level}</span>}
      </div>
      {cit ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, lineHeight: '16px' }}>
            <span style={{ color: 'var(--muted)' }}>{cit.buildText}</span>
            <b style={{ color: 'var(--gold-text)', fontVariantNumeric: 'tabular-nums' }}>{cit.buildPct}%</b>
          </span>
          <span role="img" aria-label={cit.buildAria} className="gw-bar"><span style={{ width: `${cit.buildPct}%`, background: 'var(--gold)' }} /></span>
          <span className="gw-mini">{cit.etaText}</span>
        </div>
      ) : null}
      <button type="button" className="gw-link" onClick={() => onOpen(CAPITAL_ID)} data-tip-t="Цитадель" data-tip="Сколько собрано — в главном городе.">
        Главный город
        <svg aria-hidden="true" width={12} height={12} viewBox="0 0 24 24" style={strokeIcon('currentColor', 2.6)}><path d={ICON.chevron} /></svg>
      </button>
    </div>
  )
}

export function DistrictSign({ d, selected, onSelect, placed }: SignProps<DistrictSignData>) {
  return (
    <div className="gw-sign" style={{ ...placeOf(d, placed), padding: '6px 9px 7px', gap: 4, borderColor: selected ? d.color : undefined }}>
      <button type="button" className="gw-sign-btn" onClick={() => onSelect(d.id)} aria-pressed={selected} aria-label={d.aria}>
        <i className="gw-dot" style={{ background: d.color, boxShadow: `0 0 0 3px ${rgba(d.color, 0.22)}` }} />
        <b style={{ fontSize: 14, lineHeight: '18px', fontWeight: 700 }}>{d.name}</b>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>район</span>
        <span className="gw-lvl" style={{ marginLeft: 'auto', padding: '0 6px' }}>ур. {d.level}</span>
      </button>
      {(d.late > 0 || d.next) && (
        <span className="gw-tags">
          {d.late > 0 && <span className="gw-tag" style={{ height: 20, background: 'var(--late)', color: 'var(--late-ink)' }}>просрочено {d.late}</span>}
          {d.next && (
            <span className="gw-tag" style={{ height: 20, background: 'var(--chip)', border: '1px solid var(--line)', color: 'var(--text)', fontWeight: 600 }}>
              <UpArrow />{d.next}
            </span>
          )}
        </span>
      )}
    </div>
  )
}

export function IslandSign({ d, selected, onSelect, placed }: SignProps<IslandSignData>) {
  return (
    <div className="gw-sign" style={{ ...placeOf(d, placed), borderColor: selected ? d.color : undefined }}>
      <button type="button" className="gw-sign-btn" onClick={() => onSelect(d.id)} aria-pressed={selected} aria-label={d.aria}>
        <i className="gw-dot" style={{ background: d.color, boxShadow: `0 0 0 3px ${rgba(d.color, 0.22)}` }} />
        <b className="gw-sign-name">{d.name}</b>
        {d.kindText && <span style={{ fontSize: 12, color: 'var(--muted)' }}>{d.kindText}</span>}
        {d.stage && <span className="gw-stage" style={{ marginLeft: 'auto' }}>{d.stage}</span>}
      </button>
      {d.sub && <p className="gw-sign-sub">{d.sub}</p>}
      {d.path && (
        <div className="gw-path" role="img" aria-label={d.path.aria}>
          {d.path.pips.map(ps => (
            <Fragment key={ps.key}>
              <i className="gw-pip" style={{ background: ps.bg, borderColor: ps.border, boxShadow: ps.glow }} />
              {ps.lineW > 0 && <i className="gw-pipline" style={{ width: ps.lineW, background: ps.line }} />}
            </Fragment>
          ))}
          <span style={{ marginLeft: 8, fontSize: 12, lineHeight: '16px', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
            путь: <b style={{ color: 'var(--text)', fontWeight: 600 }}>{d.path.now}</b> · {d.path.step}
          </span>
        </div>
      )}
      {(d.idle > 0 || d.late > 0) && (
        <span className="gw-tags">
          {d.idle > 0 && (
            <span className="gw-tag" style={{ height: 20, background: 'var(--vac-bg)', border: '1px dashed var(--vac-line)', color: 'var(--vac-ink)', fontWeight: 600 }}>
              нет людей: {d.idle} из {d.total} {plural(d.total, 'здания', 'зданий', 'зданий')}
            </span>
          )}
          {d.late > 0 && <span className="gw-tag" style={{ height: 20, background: 'var(--late)', color: 'var(--late-ink)' }}>просрочено {d.late}</span>}
        </span>
      )}
    </div>
  )
}

// ───────── слои сцены ─────────

const SvgDefs = memo(function SvgDefs() {
  return (
    <svg aria-hidden="true" width={0} height={0} style={{ position: 'absolute' }}>
      <defs>
        <linearGradient id="gw-gnd" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" style={{ stopColor: 'var(--ground-2)' }} /><stop offset="1" style={{ stopColor: 'var(--ground)' }} /></linearGradient>
        <linearGradient id="gw-gnd-dim" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" style={{ stopColor: 'var(--ground-dim-2)' }} /><stop offset="1" style={{ stopColor: 'var(--ground-dim)' }} /></linearGradient>
        <radialGradient id="gw-glow"><stop offset="0" style={{ stopColor: 'var(--lamp)' }} /><stop offset="1" style={{ stopColor: 'var(--lamp)', stopOpacity: 0 }} /></radialGradient>
      </defs>
    </svg>
  )
})

const Sea = memo(function Sea({ sea, ferry }: { sea: WorldModel['scene']['sea']; ferry: WorldModel['scene']['ferry'] }) {
  return (
    <>
      <svg className="gw-full" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
        <ellipse cx={450} cy={548} rx={250} ry={52} fill="url(#gw-glow)" style={{ opacity: 'var(--glow-op)' }} />
      </svg>
      {/* волны — своим слоем: двигается весь svg (transform), без перерисовки карты */}
      <svg className="gw-full gw-wave" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
        <path d={sea.wave1} fill="none" stroke="var(--wave-line)" strokeWidth={1.5} strokeLinecap="round" strokeDasharray="8 17" />
      </svg>
      <svg className="gw-full" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
        <g opacity={0.3}><path d={sea.wave2} fill="none" stroke="var(--wave-line)" strokeWidth={1.2} strokeLinecap="round" strokeDasharray="5 22" /></g>
        {ferry && (
          <>
            <path d={ferry.route} fill="none" stroke="var(--route)" strokeWidth={2} strokeLinecap="round" strokeDasharray="1 7" opacity={ferry.op} />
            <path d={ferry.docks} fill="var(--bridge-deck)" stroke="var(--bridge)" strokeWidth={1.2} />
          </>
        )}
      </svg>
    </>
  )
})

const Bridges = memo(function Bridges({ bridges }: { bridges: WorldModel['scene']['bridges'] }) {
  return (
    <svg className="gw-full" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
      {bridges.map(br => (
        <g key={br.key} opacity={br.op}>
          <path d={br.piers} fill="none" stroke="var(--bridge)" strokeWidth={2.4} strokeLinecap="round" />
          <path d={br.shadow} fill="none" stroke="rgba(0,0,0,.28)" strokeWidth={11} strokeLinecap="round" />
          <path d={br.d} fill="none" stroke="var(--bridge-deck)" strokeWidth={12} />
          <path d={br.d} fill="none" stroke="var(--bridge)" strokeWidth={8} strokeDasharray="2.5 3.5" />
          {br.rails !== 'M0 0' && <path d={br.rails} fill="none" stroke="var(--bridge)" strokeWidth={1.2} />}
        </g>
      ))}
    </svg>
  )
})

const CastleSvg = memo(function CastleSvg({ c }: { c: CastleView }) {
  return (
    <svg className="gw-full" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
      {c.parts.map((p, i) => {
        const st: CSSProperties = p.solid
          ? { stroke: p.found ? 'rgba(0,0,0,.2)' : 'rgba(0,0,0,.18)', strokeWidth: 0.6, strokeLinejoin: 'round' }
          : { fill: 'none', stroke: 'var(--ghost)', strokeWidth: 1.1, strokeDasharray: '4 3', strokeLinejoin: 'round' }
        return (
          <g key={i}>
            <polygon points={p.pl} style={{ ...st, fill: p.solid ? 'var(--stone-l)' : 'none' }} />
            <polygon points={p.pr} style={{ ...st, fill: p.solid ? 'var(--stone-r)' : 'none' }} />
            <polygon points={p.pt} style={{ ...st, fill: p.solid ? 'var(--stone-t)' : 'none' }} />
            {p.marks && <path d={p.marks} fill="none" stroke="var(--stone-r)" strokeWidth={1} opacity={0.55} />}
          </g>
        )
      })}
      {c.scaffold && <path d={c.scaffold} fill="none" stroke="var(--scaffold)" strokeWidth={1.3} strokeLinecap="round" />}
      {c.mast && <path d={c.mast} fill="none" stroke="var(--crane)" strokeWidth={1.8} strokeLinecap="round" />}
      {c.jib && <g className="gw-crane"><path d={c.jib} fill="none" stroke="var(--crane)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" /></g>}
      <path d={c.pole} fill="none" stroke="var(--post)" strokeWidth={1.6} strokeLinecap="round" />
      <path className="gw-flag" d={c.flag} fill="var(--gold)" />
    </svg>
  )
})

function BuildingEl({ s }: { s: BuildingSprite }) {
  const x = s.x
  return (
    <div className="gw-sprite" style={{ left: s.left, top: s.top, width: s.size, height: s.size }}>
      {/* тёмное здание — нет людей (легенда макета), без ярлыка над ним */}
      <span aria-hidden="true" className={x.state === 'idle' ? 'gw-idle' : undefined} style={{ display: 'block' }}>
        {s.empty
          ? <Building kind={x.b.type} color={x.b.color} empty night size={s.size} label={s.aria} />
          : <Building kind={x.b.type} color={x.b.color} level={s.level} lit={x.lit} late={x.lateN > 0} ready={x.state === 'ready'}
            smoke={s.smoke} night size={s.size} label={s.aria} />}
      </span>
      <button type="button" className="gw-bhit" data-gw-kind="building" data-gw-id={s.key} data-gw-sel={s.selectId} data-gw-open={s.townId}
        aria-label={`${s.aria}. Подробнее`} data-tip={s.aria} />
      <span className="gw-bmark" aria-hidden="true" />
    </div>
  )
}

function NpcEl({ s }: { s: NpcSprite }) {
  const p = s.person
  return (
    <div className="gw-sprite" style={{ left: s.left, top: s.top, width: NPC_W, height: NPC_SIZE, opacity: s.op }}>
      <span aria-hidden="true" style={{ display: 'block' }}>
        <Npc look={p.look} size={NPC_SIZE} act={s.act} delay={s.delay} label={p.short} />
      </span>
      <span className="gw-pdot" aria-hidden="true"><PresenceDot presence={p.presence} size={7} text={p.statusText} /></span>
      <button type="button" className="gw-nhit" data-gw-kind="npc" data-gw-id={s.id} aria-label={s.aria} data-tip={s.aria} />
    </div>
  )
}

const Sprites = memo(function Sprites({ sprites, castle }: { sprites: Sprite[]; castle: CastleView | null }) {
  return (
    <>
      {sprites.map(s => s.t === 'b' ? <BuildingEl key={'b' + s.key} s={s} />
        : s.t === 'p' ? <NpcEl key={'p' + s.id} s={s} />
          : castle ? <CastleSvg key="castle" c={castle} /> : null)}
    </>
  )
})

const Ring = ({ points, stroke, w, dash }: { points: string; stroke: string; w: number; dash: string }) => (
  <svg className="gw-full gw-ring" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
    <polygon points={points} fill="none" stroke={stroke} strokeWidth={w} strokeDasharray={dash} strokeLinejoin="round" />
  </svg>
)

/** Земля острова: берег, обрывы, плато районов, площадь, дороги, деревья, фонари, кольцо выбора. */
const IsleGround = memo(function IsleGround({ iv, selected, district }: { iv: IsleView; selected: boolean; district: string | null }) {
  const clipId = 'gw-clip-' + iv.key.replace(/[^a-zA-Z0-9_-]/g, '')
  const ringColor = iv.isle.capital ? 'var(--gold)' : iv.color
  return (
    <svg className="gw-full" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
      <defs><clipPath id={clipId}><polygon points={iv.top} /></clipPath></defs>
      <polygon points={iv.shore} fill="var(--shore)" />
      <polygon points={iv.wallL} fill="var(--cliff-l)" />
      <polygon points={iv.wallR} fill="var(--cliff-r)" />
      <polygon points={iv.top} fill={iv.fill} />
      {iv.glow.op > 0 && <ellipse cx={iv.glow.cx} cy={iv.glow.cy} rx={iv.glow.rx} ry={iv.glow.ry} clipPath={`url(#${clipId})`} fill="url(#gw-glow)" opacity={iv.glow.op} />}
      <path d={iv.top0} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth={1} />
      {iv.zones.map(z => {
        const on = district === z.townId
        return (
          <g key={z.townId}>
            <polygon points={z.wallL} fill="var(--cliff-l)" />
            <polygon points={z.wallR} fill="var(--cliff-r)" />
            <polygon points={z.top} fill="var(--plateau)" />
            <polygon points={z.top} fill={rgba(z.color, on ? 0.13 : 0.07)} stroke={on ? z.color : rgba(z.color, 0.3)} strokeWidth={on ? 1.6 : 1} strokeLinejoin="round" />
          </g>
        )
      })}
      {iv.plaza && <polygon points={iv.plaza} fill="var(--plaza)" stroke="var(--plaza-edge)" strokeWidth={1} />}
      <path d={iv.roads} fill="none" stroke="var(--road)" strokeWidth={iv.roadW} strokeLinejoin="round" strokeLinecap="round" />
      <path d={iv.roads} fill="none" stroke="var(--road-line)" strokeWidth={1} strokeDasharray="4 4" />
      {iv.trees && (
        <>
          <path d={iv.trees.sh} fill="rgba(0,0,0,.25)" />
          <path d={iv.trees.tr} fill="none" stroke="#5B4636" strokeWidth={2} />
          <path d={iv.trees.lo} fill="var(--tree)" />
          <path d={iv.trees.hi} fill="var(--tree-top)" />
        </>
      )}
      {iv.lamps && (
        <>
          <path d={iv.lamps.posts} fill="none" stroke="var(--post)" strokeWidth={1.6} strokeLinecap="round" />
          <path d={iv.lamps.bulbs} fill="var(--lamp)" style={{ opacity: 'var(--lamp-op)' }} />
        </>
      )}
      {selected && (
        <>
          <polygon points={iv.ring} fill="none" stroke={rgba(iv.color, 0.2)} strokeWidth={9} strokeLinejoin="round" />
          <polygon points={iv.ring} fill="none" stroke={ringColor} strokeWidth={2} strokeLinejoin="round" />
        </>
      )}
    </svg>
  )
})

const Island = memo(function Island({ iv, castle, selected, district }: { iv: IsleView; castle: CastleView | null; selected: boolean; district: string | null }) {
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <IsleGround iv={iv} selected={selected} district={district} />
      {/* ореолы фонарей — отдельными слоями: дышат transform и opacity */}
      {iv.lamps?.halos.map((h, i) => (
        <span key={i} aria-hidden="true" className={i < 2 ? 'gw-halo gw-lamp' : 'gw-halo'}
          style={{ left: h.x - h.r, top: h.y - h.r, width: h.r * 2, height: h.r * 2, animationDelay: i === 1 ? '-1s' : undefined, opacity: i < 2 ? undefined : 0.6 }} />
      ))}
      <button type="button" className="gw-hit" data-gw-kind="isle" data-gw-id={iv.key} data-gw-sel={iv.key} data-gw-open={iv.key}
        aria-pressed={selected} aria-label={iv.aria}
        style={{ left: iv.hit.x, top: iv.hit.y, width: iv.hit.w, height: iv.hit.h, clipPath: `polygon(${iv.hit.clip})` }} />
      <Ring points={iv.ring} stroke={rgba(iv.color, 0.85)} w={2} dash="7 5" />
      <Ring points={iv.ring} stroke="var(--ring)" w={2.5} dash="6 4" />
      {iv.zones.map(z => (
        <Fragment key={z.townId}>
          <button type="button" className="gw-hit" data-gw-kind="isle" data-gw-id={z.townId} data-gw-sel={z.townId} data-gw-open={z.townId}
            aria-pressed={district === z.townId} aria-label={z.aria}
            style={{ left: z.hit.x, top: z.hit.y, width: z.hit.w, height: z.hit.h, clipPath: `polygon(${z.hit.clip})` }} />
          <Ring points={z.ring} stroke={rgba(z.color, 0.7)} w={1.6} dash="6 4" />
          <Ring points={z.ring} stroke="var(--ring)" w={2.5} dash="6 4" />
        </Fragment>
      ))}
      <Sprites sprites={iv.sprites} castle={castle} />
    </div>
  )
})

const Labels = memo(function Labels({ labels, timers }: { labels: NameLabel[]; timers: TimerChip[] }) {
  return (
    <div aria-hidden="true">
      {timers.map(tm => (
        <span key={tm.key} className="gw-timer" data-tip-t="Скоро уровень" data-tip={tm.title} style={{ left: tm.x, top: tm.y }}><UpArrow />{tm.text}</span>
      ))}
      {labels.map(n => (
        <Fragment key={n.id}>
          {n.free && <span className="gw-free" style={{ left: n.x, top: n.fy }}>{n.free}</span>}
          {/* под человечком — только имя */}
          <span className="gw-who" style={{ left: n.x, top: n.y, opacity: n.op }}>{n.text}</span>
        </Fragment>
      ))}
    </div>
  )
})

/** Путь идущего — keyframes translate по точкам, с постоянной скоростью. */
function walkKeyframes(name: string, points: Pt[]): string {
  const acc = [0]
  for (let i = 1; i < points.length; i++) acc.push(acc[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const total = acc[acc.length - 1] || 1
  const stops = points.map((p, i) => `${Math.round(acc[i] / total * 100000) / 1000}%{transform:translate(${r1(p[0])}px,${r1(p[1])}px)}`)
  return `@keyframes ${name}{${stops.join('')}}`
}

const Walkers = memo(function Walkers({ walkers }: { walkers: WalkerView[] }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const { names, css } = useMemo(() => {
    const list = walkers.map((_, i) => `gw-walk-${uid}-${i}`)
    return { names: list, css: walkers.map((w, i) => walkKeyframes(list[i], w.points)).join('\n') }
  }, [walkers, uid])
  if (!walkers.length) return null
  return (
    <>
      <style>{css}</style>
      {walkers.map((w, i) => {
        const p0 = w.points[0]
        return (
          <div key={w.id} className="gw-walker" aria-hidden="true"
            style={{ transform: `translate(${r1(p0[0])}px, ${r1(p0[1])}px)`, animation: `${names[i]} ${w.dur}s linear ${w.delay}s infinite`, opacity: w.op }}>
            {w.boat && (
              <svg aria-hidden="true" width={46} height={18} viewBox="0 0 46 18" style={{ position: 'absolute', left: -23, top: -10, overflow: 'visible' }}>
                <path d="M1 5 H45 L39 15 H7 Z" fill="var(--boat)" />
                <path d="M3 5.5 H43" fill="none" stroke="var(--boat-deck)" strokeWidth={2} />
                <path d="M-6 17 Q0 14 6 17 M40 17 Q46 14 52 17" fill="none" stroke="var(--wave-line)" strokeWidth={1.2} />
              </svg>
            )}
            <span style={{ position: 'absolute', left: -NPC_W / 2, top: w.boat ? -30 : -NPC_SIZE }}>
              <Npc look={w.person.look} size={NPC_SIZE} walk label={w.person.short} />
            </span>
            <span className="gw-who" style={{ left: 0, top: w.boat ? 8 : 3 }}>{w.person.short}</span>
          </div>
        )
      })}
    </>
  )
})

const Captions = memo(function Captions({ captions }: { captions: CaptionView[] }) {
  return (
    <>
      {captions.map(cp => (
        <div key={cp.key} className="gw-sign gw-caption" style={{ left: cp.x, top: cp.y, width: cp.w }}>
          <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)' }}>{cp.head}</span>
          {cp.rows.map(rw => (
            <span key={rw.id} style={{ fontSize: 12, lineHeight: '16px', color: 'var(--text)' }}>
              <b style={{ fontWeight: 600 }}>{rw.name}:</b> {rw.text}
              {rw.note && <span style={{ color: 'var(--late)', fontWeight: 600 }}> · {rw.note}</span>}
            </span>
          ))}
        </div>
      ))}
    </>
  )
})

const Clouds = memo(function Clouds() {
  return (
    <div className="gw-clouds" aria-hidden="true">
      <div className="gw-cloud" style={{ top: 40 }}>
        <svg width={170} height={56} viewBox="0 0 170 56">
          <path d="M24 50 C6 50 4 30 24 29 C24 12 50 6 62 20 C70 4 102 4 108 24 C126 18 144 30 136 46 C150 46 152 50 146 50 Z" fill="var(--cloud)" />
        </svg>
      </div>
    </div>
  )
})

function WorldScene({ model, sel, onSelectTown, onPick, onOpenTown }: WorldSceneProps) {
  const root = useRef<HTMLDivElement>(null)
  const cb = useRef({ onSelectTown, onPick, onOpenTown })
  cb.current = { onSelectTown, onPick, onOpenTown }
  const S = model.scene

  const onClick = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const t = e.target as Element | null
    const el = (t && typeof t.closest === 'function' ? t.closest('[data-gw-kind]') : null) as HTMLElement | null
    if (!el || !root.current?.contains(el)) return
    const kind = el.dataset.gwKind, id = el.dataset.gwId ?? '', selId = el.dataset.gwSel
    if (selId) cb.current.onSelectTown(selId)
    if (kind === 'isle') cb.current.onPick('town', id, el)
    else if (kind === 'building') cb.current.onPick('building', id, el)
    else if (kind === 'npc') cb.current.onPick('npc', id, el)
  }, [])
  const onDouble = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const t = e.target as Element | null
    const el = (t && typeof t.closest === 'function' ? t.closest('[data-gw-open]') : null) as HTMLElement | null
    if (!el || !root.current?.contains(el)) return
    const id = el.dataset.gwOpen
    if (id) cb.current.onOpenTown(id)
  }, [])
  const select = useCallback((id: string) => cb.current.onSelectTown(id), [])
  const open = useCallback((id: string) => cb.current.onOpenTown(id), [])

  return (
    <div ref={root} className="gw-scene" onClick={onClick} onDoubleClick={onDouble}>
      <SvgDefs />
      <Sea sea={S.sea} ferry={S.ferry} />
      <Bridges bridges={S.bridges} />
      {S.isles.map(iv => (
        <Island key={iv.key} iv={iv} castle={iv.isle.capital ? S.castle : null}
          selected={sel.brand === iv.key} district={iv.isle.capital ? sel.district : null} />
      ))}
      <Labels labels={S.labels} timers={S.timers} />
      <Walkers walkers={S.walkers} />
      {S.leader && (
        <svg className="gw-full gw-leader" aria-hidden="true" width={SCENE_W} height={SCENE_H} viewBox={VB}>
          <path d={S.leader.d} fill="none" stroke="var(--leader)" strokeWidth={1.2} strokeDasharray="3 3" />
          <path d={S.leader.dot} fill="var(--leader)" />
        </svg>
      )}
      {S.signs.capital && (
        <CapitalSign d={S.signs.capital} selected={sel.brand === CAPITAL_ID} onSelect={select} onOpen={open} placed />
      )}
      {S.signs.districts.map(d => <DistrictSign key={d.id} d={d} selected={sel.district === d.id} onSelect={select} placed />)}
      {S.signs.islands.map(d => <IslandSign key={d.id} d={d} selected={sel.brand === d.id} onSelect={select} placed />)}
      <Captions captions={S.captions} />
      <Clouds />
    </div>
  )
}

export default memo(WorldScene)
