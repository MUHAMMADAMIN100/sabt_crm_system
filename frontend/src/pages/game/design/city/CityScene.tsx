/**
 * «Игра» · Главный город по макету (04.12.2026): сцена компьютера — перенос один в один
 * «доски» biz-design/MainCity.dc.html (1016×928): земля с сеткой и районами, кольцевая дорога,
 * в центре Цитадель «Своя студия» (леса и кран по уровню, тёплый свет, золотое свечение «можно
 * улучшать»), вокруг дома сотрудников с «коммуналкой» (свет = ИИ, вода = Telegram, дым = смена,
 * сад = без переработок), районы битвы месяца, участок «Квартал «Студия»», фонари, деревья,
 * строители с кирпичами на кольце и облако.
 *
 * Один слой фиксированного размера без своей прокрутки: его оборачивает внешний usePanZoom
 * (CityDesignView). Размер — deskSceneSize(число домов). Клики: дом → onPick('house'),
 * человечек → onPick('npc'), Цитадель → onPick('citadel'); вывеска Цитадели — onOpenCitadel().
 *
 * v3 (05.12.2026, п.7–8): главный город соединяет все города — кто на смене, тот в офисе слева от
 * Цитадели (CityOffice: за столом «печатает», раз в полминуты проходится; перерыв — у кофе;
 * встреча — в переговорной; съёмка — у машины «на выезде»), над ним пузырь «чем занят» по задаче
 * в работе. Дома — человечка нет, над крышей «z z z»; отпуск — ставни и чемодан. Пришёл на смену
 * при открытой странице — идёт от дома по кольцу в офис; ушёл — обратно домой (только если
 * движение не выключено в системе). Подпись — только имя (владелец 04.12.2026: без должности).
 *
 * Плавность: React.memo, геометрия в useMemo; движение — классы gc-* (city.css), только
 * transform и opacity; ходоки идут transform-ключевыми кадрами по точкам пути.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import Building from '@/components/game/art/BuildingArt'
import Citadel from '@/components/game/Citadel'
import PresenceDot, { PRESENCE_META } from '@/components/game/PresenceDot'
import { Salute, prefersReducedMotion, useRise } from '@/lib/game/gameMotion'
import { tip } from '@/lib/game/tips'
import type { CityHouse, CityView, NpcLook } from '@/types/game'
import {
  BRICK_PATHS, CASTLE_PATH, CX, CY, DISTRICTS, LAMPS, STAR_PATH, STUDIO, STUDIO_RING, TREES,
  alpha, builderPath, deskGround, deskLayout, deskRoads, dia, houseArt, officeRoad, officeTrip, pathLen,
  placeHouses, pointAt, r1, roleIconPath, shiftDistrict, tripCss, walkKeyframes, type Placed, type Pt,
} from './cityArt'
import { activityOf, inOffice, spotOf, type Spot } from './cityActivity'
import { FieldVan, Office, WK_H, WK_W, Zzz, useOfficePlaces, type OfficePlaces, type Worker } from './CityOffice'
import { plural } from '../../gameUi'
import './city.css'
import '@/lib/game/motion.css'

export type PickKind = 'house' | 'citadel' | 'npc' | 'office'
export type PickFn = (kind: PickKind, id: string, el: HTMLElement) => void

export interface CitySceneProps {
  data: CityView
  /** Ночные цвета рисунков (тёмная тема CRM). */
  night: boolean
  isFounder: boolean
  /** Подсветить дома (основатель: «где нет света»). */
  highlight?: ReadonlySet<string> | null
  onPick: PickFn
  onOpenCitadel: () => void
}

/** Размер сцены компьютера под число домов (для bounds у usePanZoom). */
export function deskSceneSize(houses: number): { w: number; h: number } {
  const L = deskLayout(houses)
  return { w: L.w, h: L.h }
}

/** На каком уровне Цитадели открывается то, что подходит под шаблон (по текстам уровней). */
export function unlockLevel(levels: CityView['citadel']['levels'], re: RegExp): number | null {
  const l = levels.find((x) => re.test(x.unlocks || ''))
  return l ? l.level : null
}

export const presenceWord = (h: CityHouse) => (PRESENCE_META[h.presence] ?? PRESENCE_META.away).word

const BUILDER_LOOKS: (NpcLook & { name: string })[] = [
  { name: 'Строитель', skin: '#E0AC83', hair: '#3A2E24', hairStyle: 'cap', shirt: '#F59E0B', pants: '#2B3445', acc: 'none', tie: false },
  { name: 'Строитель', skin: '#C98E66', hair: '#1B1B1F', hairStyle: 'cap', shirt: '#FB923C', pants: '#334155', acc: 'none', tie: false },
]

export function BrickIcon({ size = 15, w, h }: { size?: number; w?: number; h?: number }) {
  return (
    <svg aria-hidden="true" width={w ?? size} height={h ?? size} viewBox="0 0 24 24" style={{ flex: 'none', display: 'block' }}>
      {BRICK_PATHS.map((p, i) => <path key={i} d={p.d} style={{ fill: p.f }} />)}
    </svg>
  )
}

export function StarsRow({ n, size = 14, label }: { n: number; size?: number; label: string }) {
  return (
    <span className="gc-stars" role="img" aria-label={label}>
      {[0, 1, 2].map((i) => (
        <svg key={i} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24">
          <path d={STAR_PATH} style={{ fill: i < n ? '#FBBF24' : 'transparent', stroke: i < n ? '#B45309' : 'var(--gc-muted)', strokeWidth: 1.5 }} />
        </svg>
      ))}
    </span>
  )
}

function CityScene({ data, night, isFounder, highlight, onPick, onOpenCitadel }: CitySceneProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const c = data.citadel
  const L = useMemo(() => deskLayout(data.houses.length), [data.houses.length])
  const placed = useMemo(() => placeHouses(data.houses, L), [data.houses, L])
  const districts = useMemo(
    () => data.war.slice(0, 3).map((w, i) => ({ w, p: shiftDistrict(DISTRICTS[i], i === 2 ? L.dy : 0) })),
    [data.war, L.dy],
  )
  const ground = useMemo(() => deskGround(L.h0), [L.h0])
  const roads = useMemo(() => deskRoads(placed, districts.map((d) => d.p)) + officeRoad(), [placed, districts])

  // v3: кто где — офис, выезд, дом (по активности; без неё — по «Сменам»).
  const people = useMemo(() => placed.map((p): Worker => {
    const a = activityOf(p.h)
    return { h: p.h, a, spot: spotOf(a) }
  }), [placed])
  const office = useMemo(() => people.filter((w) => inOffice(w.spot)), [people])
  const field = useMemo(() => people.filter((w) => w.spot === 'field'), [people])
  const spots = useMemo(() => new Map(people.map((w) => [w.h.userId, w.spot])), [people])
  const meId = data.houses.find((h) => h.isMe)?.userId ?? null
  const places = useOfficePlaces(office, meId)
  const { trips, moving, done } = useTrips(placed, spots, places, uid)
  const onShift = people.filter((w) => w.a.state === 'work' || w.a.state === 'break').length

  const studioAt = unlockLevel(c.levels, /квартал\s*«?студия/i)
  const studioOpen = studioAt != null && c.level >= studioAt
  const lampAt = unlockLevel(c.levels, /фонар/i)
  const lampsOn = lampAt == null || c.level >= lampAt
  const bricksPct = c.req.find((r) => r.key === 'bricks')?.pct ?? 100
  const levelUp = useRise(c.level, 1100)

  const trees = useMemo(() => TREES.filter(([x, y]) => !placed.some((p) => Math.abs(p.X - x) < 70 && Math.abs(p.Y - y) < 80)), [placed])

  // Строители клана несут кирпичи по дорогам к воротам — столько, сколько строек сейчас (до двух, как в макете).
  const walkers = useMemo(() => {
    const n = Math.min(2, Math.max(0, Math.round(data.builders.busy || 0)))
    const smm = districts[0]?.p, namo = districts[2]?.p
    const defs = [
      { pts: builderPath(namo ? [namo.end[0], namo.end[1] - 22] : null, DISTRICTS[2].ring, true), dur: 26, delay: -4 },
      { pts: builderPath(smm ? [smm.end[0] + 18, smm.end[1] + 8] : null, DISTRICTS[0].ring, false), dur: 30, delay: -15 },
    ]
    return defs.slice(0, n).map((w, i) => {
      const name = `gc-walk-${uid}-${i}`
      const rest = pointAt(w.pts, 0.12 + i * 0.4)
      return { ...w, name, look: BUILDER_LOOKS[i], rest, css: walkKeyframes(name, w.pts, 12, 42) }
    })
  }, [data.builders.busy, districts, uid])
  const walkCss = walkers.map((w) => w.css).join('') +
    (walkers.length ? '@media (prefers-reduced-motion:no-preference){' + walkers.map((w) => `.${w.name}{animation:${w.name} ${w.dur}s linear ${w.delay}s infinite}`).join('') + '}' : '')

  const next = c.nextLevel
  const avgPct = c.req.length ? Math.round(c.req.reduce((a, q) => a + (Number(q.pct) || 0), 0) / c.req.length) : 100
  const worst = c.req.reduce<CityView['citadel']['req'][number] | null>((w, q) => (!w || q.days > w.days ? q : w), null)
  const bn = c.bottleneck ? c.bottleneck.toLowerCase() : ''
  const csign = next
    ? {
      head: `Цитадель ур. ${c.level} → ${next}`,
      title: `«${c.name}» → «${c.nextName ?? ''}»`,
      pct: Math.min(100, avgPct),
      // «узкое место» — кухня основателя (п.14); сотруднику — только когда
      sub: c.ready ? 'Всё собрано — можно улучшать!'
        : worst && worst.days > 0 ? worst.etaText + (bn && isFounder ? ' · узкое место: ' + bn : '')
          : bn && isFounder ? 'узкое место: ' + bn : c.etaText,
      ready: c.ready,
    }
    : { head: `Цитадель ур. ${c.level}`, title: `«${c.name}» — построена`, pct: 100, sub: `${c.title || 'Своя студия'} открыта`, ready: true }
  const citAria = `Цитадель «${c.title || 'Своя студия'}», уровень ${c.level} «${c.name}»${next ? `, улучшение до ${next} — ${csign.pct}%` : ''}. Подробнее`

  // Всё по глубине (z = Y «ног»): дома, здания районов, «Студия», Цитадель — как ents макета.
  type Ent = { z: number; key: string; node: JSX.Element }
  const ents: Ent[] = []
  placed.forEach((p, i) => ents.push({ z: p.Y, key: 'h' + p.h.userId, node: (
    <HouseEnt key={'h' + p.h.userId} p={p} i={i} night={night} hl={!!highlight?.has(p.h.userId)} onPick={onPick}
      spot={spots.get(p.h.userId) ?? 'sleep'} moving={moving.has(p.h.userId)} />
  ) }))
  ents.push({ z: 268, key: 'office', node: (
    <Office key="office" workers={office} places={places} onShift={onShift} night={night} uid={uid} away={moving} onPick={onPick} />
  ) })
  if (field.length) ents.push({ z: 560, key: 'field', node: <FieldVan key="field" workers={field} night={night} away={moving} onPick={onPick} /> })
  districts.forEach(({ w, p }) => p.bs.forEach((b, bi) => {
    const lit = w.planPct > 0
    ents.push({ z: b.y, key: `b${w.townId}${bi}`, node: (
      <div key={`b${w.townId}${bi}`} className="gc-bld" aria-hidden="true" style={{ left: b.x - 42, top: b.y - 67, zIndex: b.y, pointerEvents: 'none' }}>
        <Building kind={b.kind} color={b.color} level={Math.max(1, Math.min(3, 1 + w.stars))} lit={lit} late={false} ready={false}
          night={night} size={84} warm={lit} label={w.name} />
      </div>
    ) })
  }))
  if (studioOpen) {
    const z = STUDIO[1] + 8
    ents.push({ z, key: 'studio', node: (
      <div key="studio" className="gc-bld" aria-hidden="true" style={{ left: STUDIO[0] - 42, top: z - 67, zIndex: z, pointerEvents: 'none' }}>
        <Building kind="studio" color="#FBBF24" level={1} lit late={false} ready={false} night={night} size={84} goldGlow label="Квартал «Студия» открыт" />
      </div>
    ) })
  }
  ents.push({ z: CY, key: 'citadel', node: (
    <div key="citadel" className="gc-cit" style={{ zIndex: CY }}>
      <span aria-hidden="true" className="gc-abs" style={{ left: 10, top: 150, width: 340, height: 190, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gc-warm), transparent)' }} />
      {c.ready && !!next && (
        <span aria-hidden="true" className="gc-abs gc-glow" style={{ left: 20, top: 60, width: 320, height: 280, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gc-glow-gold), transparent)' }} />
      )}
      <span aria-hidden="true" className="gc-abs">
        <Citadel level={c.level} wallsPct={bricksPct} size={360} night={night} label={citAria} />
      </span>
      <button type="button" className="gc-cbtn" onClick={(e) => onPick('citadel', 'citadel', e.currentTarget)} aria-label={citAria} />
    </div>
  ) })
  ents.sort((a, b) => a.z - b.z)

  const plotY = STUDIO[1] + 8
  return (
    <div className="gc-board" style={{ width: L.w, height: L.h }}>
      <div className="gc-abs" style={{ left: L.ox, width: L.w - 2 * L.ox, height: L.h }}>
        <svg className="gc-abs" aria-hidden="true" width={L.w - 2 * L.ox} height={L.h} viewBox={`0 0 ${L.w - 2 * L.ox} ${L.h}`} style={{ overflow: 'visible', pointerEvents: 'none' }}>
          <defs>
            <radialGradient id={`gc-gnd-${uid}`} cx="50%" cy="46%" r="55%">
              <stop offset="0%" style={{ stopColor: 'var(--gc-ground-2)' }} />
              <stop offset="100%" style={{ stopColor: 'var(--gc-ground)' }} />
            </radialGradient>
            <radialGradient id={`gc-warm-${uid}`}>
              <stop offset="0%" style={{ stopColor: 'rgba(255,184,92,.30)' }} />
              <stop offset="100%" style={{ stopColor: 'rgba(255,184,92,0)' }} />
            </radialGradient>
          </defs>
          <polygon points={ground.ground} style={{ fill: `url(#gc-gnd-${uid})`, stroke: 'var(--gc-dz-line)', strokeWidth: 1 }} />
          <path d={ground.grid} style={{ fill: 'none', stroke: 'var(--gc-tile)', strokeWidth: 1 }} />
          {districts.map(({ w, p }) => (
            <path key={w.townId} d={dia(p.area[0], p.area[1], p.area[2], p.area[3])}
              style={{ fill: alpha(w.color, 0.075, alpha(p.tint, 0.075)), stroke: 'var(--gc-dz-line)', strokeWidth: 1.5, strokeDasharray: '7 7' }} />
          ))}
          {studioAt != null && (
            <path d={dia(STUDIO[0], plotY, 62, 31)} style={{
              fill: studioOpen ? 'var(--gc-gold-soft)' : 'rgba(0,0,0,0)', stroke: studioOpen ? 'var(--gc-gold-line)' : 'var(--gc-blueprint)',
              strokeWidth: 2, strokeDasharray: studioOpen ? 'none' : '6 5',
            }} />
          )}
          {night && <ellipse cx={CX} cy={456} rx={270} ry={142} style={{ fill: `url(#gc-warm-${uid})` }} />}
          <path d={roads} style={{ fill: 'none', stroke: 'var(--gc-curb)', strokeWidth: 22, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <path d={roads} style={{ fill: 'none', stroke: 'var(--gc-road)', strokeWidth: 15, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
          <path d={roads} style={{ fill: 'none', stroke: 'var(--gc-road-line)', strokeWidth: 1.5, strokeDasharray: '7 9', strokeLinecap: 'round' }} />
          {studioAt != null && (
            <path d={`M${STUDIO_RING[0]} ${STUDIO_RING[1]} L${STUDIO[0]} ${plotY}`}
              style={{ fill: 'none', stroke: 'var(--gc-road)', strokeWidth: 11, strokeLinecap: 'round', strokeDasharray: studioOpen ? 'none' : '2 7' }} />
          )}
        </svg>

        {trees.map(([x, y, s]) => {
          const h = Math.round(s * 1.35)
          return (
            <div key={`${x}-${y}`} className="gc-tree" aria-hidden="true" style={{ left: x - s / 2, top: y - h, width: s, height: h }}>
              <span style={{ position: 'absolute', left: '-18%', right: '-18%', bottom: '-12%', height: '30%', borderRadius: '50%', background: 'var(--gc-tree-shadow)' }} />
              <span style={{ position: 'absolute', left: '50%', bottom: 0, width: 5, marginLeft: -2.5, height: '34%', borderRadius: 2, background: 'var(--gc-trunk)' }} />
              <span style={{ position: 'absolute', left: 0, top: 0, width: s, height: s, borderRadius: '50%', background: 'var(--gc-tree)' }} />
              <span style={{ position: 'absolute', left: '16%', top: '9%', width: '56%', height: Math.round(s * 0.56), borderRadius: '50%', background: 'var(--gc-tree-top)' }} />
            </div>
          )
        })}

        {lampsOn && LAMPS.map(([x, y], i) => (
          <div key={`${x}-${y}`} className="gc-lamp" aria-hidden="true" style={{ left: x, top: y }}>
            <span className="gc-halo" style={{ position: 'absolute', left: -40, top: -66, width: 80, height: 80, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gc-lamp), transparent)', animationDelay: `${(i * 0.8).toFixed(1)}s` }} />
            <span style={{ position: 'absolute', left: -8, top: -4, width: 16, height: 7, borderRadius: '50%', background: 'var(--gc-tree-shadow)' }} />
            <span style={{ position: 'absolute', left: -1.5, top: -24, width: 3, height: 24, borderRadius: 2, background: 'var(--gc-lamp-post)' }} />
            <span style={{ position: 'absolute', left: -5, top: -30, width: 10, height: 10, borderRadius: '50%', background: 'var(--gc-lamp-head)' }} />
          </div>
        ))}

        {ents.map((e) => e.node)}

        {studioAt != null && (studioOpen ? (
          <div className="gc-plot" style={{ left: STUDIO[0], top: STUDIO[1] + 30, zIndex: 300, border: '1.5px solid var(--gc-gold-line)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: 'var(--gc-gold-text)' }}>
              <LineIcon d="M5 11h14v10H5z M8 11V7a4 4 0 0 1 7.5-2" size={13} w={2.4} />Квартал «Студия» открыт
            </span>
          </div>
        ) : (
          <div className="gc-plot" style={{ left: STUDIO[0], top: STUDIO[1] + 24, zIndex: 300 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: 'var(--gc-text)' }}>
              <LineIcon d="M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4" size={13} w={2.4} />Квартал «Студия»
            </span>
            <span style={{ color: 'var(--gc-muted)' }}>откроется на Цитадели ур. {studioAt}</span>
          </div>
        ))}

        {districts.map(({ w, p }) => {
          const inner = (
            <>
              <span className="gc-dsign-h">
                <i aria-hidden="true" style={{ width: 9, height: 9, borderRadius: '50%', background: w.color, display: 'inline-block' }} />{w.name}
              </span>
              <span className="gc-dsign-s">
                <StarsRow n={w.stars} label={`Битва месяца: ${w.stars} ${plural(w.stars, 'звезда', 'звезды', 'звёзд')} из 3`} />
                план {w.planPct}%
              </span>
            </>
          )
          const title = `${w.name}: план ${w.planPct}%${w.nextText ? ', ' + w.nextText : ''}`
          const st: CSSProperties = { left: p.sign[0], top: p.sign[1], zIndex: 300 }
          return isFounder
            ? <Link key={w.townId} to={`/game/town/${w.townId}`} className="gc-dsign" {...tip([w.name, title.slice(w.name.length + 2) + '. Войти в город'])} style={st}>{inner}</Link>
            : <div key={w.townId} className="gc-dsign" {...tip([w.name, title.slice(w.name.length + 2)])} style={st}>{inner}</div>
        })}

        <button type="button" className="gc-csign" onClick={onOpenCitadel}
          aria-label={`${csign.head}, ${csign.title}, ${csign.pct}%. ${csign.sub}. Открыть окно Цитадели`}
          style={{ zIndex: 310, borderColor: csign.ready ? 'var(--gc-gold)' : 'var(--gc-gold-line)' }}>
          <span className="gc-csign-h"><LineIcon d={CASTLE_PATH} size={14} w={2.2} />{csign.head}</span>
          <span className="gc-csign-t">{csign.title}</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="gc-bar" style={{ flex: 1, height: 7 }}><span style={{ transform: `translateX(${csign.pct - 100}%)`, background: 'var(--gc-gold)' }} /></span>
            <b style={{ fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{csign.pct}%</b>
          </span>
          <span className="gc-csign-s" style={{ color: csign.ready ? 'var(--gc-gold-text)' : 'var(--gc-muted)' }}>{csign.sub}</span>
        </button>

        {walkCss && <style>{walkCss}</style>}
        {walkers.map((w) => (
          <div key={w.name} className={`gc-walker ${w.name}`} aria-hidden="true"
            style={{ zIndex: 640, transform: `translate(${r1(w.rest[0] - 12)}px, ${r1(w.rest[1] - 42)}px)` }}>
            <span style={{ position: 'absolute', left: 0, top: 12 }}><Npc look={w.look} size={30} walk label="Строитель клана несёт кирпичи в Цитадель" /></span>
            <span style={{ position: 'absolute', left: 4, top: 0 }}><BrickIcon w={16} h={14} /></span>
          </div>
        ))}

        <div className="gc-cloud" aria-hidden="true" style={{ top: 236, zIndex: 650 }}>
          <svg width="230" height="70" viewBox="0 0 230 70"><path d="M20 52 C0 52 2 30 22 32 C24 14 52 10 62 24 C72 4 110 4 118 26 C132 14 160 18 160 36 C182 30 196 50 176 54 Z" style={{ fill: 'var(--gc-cloud)' }} /></svg>
        </div>

        {trips.map((t) => (
          <div key={t.key} className={`gc-walker ${t.name}`} aria-hidden="true" onAnimationEnd={(e) => { if (e.target === e.currentTarget) done(t.key) }}
            style={{ zIndex: 640, width: WK_W, height: WK_H, transform: `translate(${r1(t.rest[0] - WK_W / 2)}px, ${r1(t.rest[1] - WK_H)}px)` }}>
            <style>{t.css}</style>
            <Npc look={t.look} size={WK_H} walk label={t.label} />
          </div>
        ))}

        {levelUp && <Salute key={levelUp.key} x={CX} y={250} style={{ zIndex: 530 }} />}
      </div>
    </div>
  )
}

export default memo(CityScene)

/** Линейная иконка 24×24 (stroke currentColor). */
export function LineIcon({ d, size = 14, w = 2.2, color }: { d: string; size?: number; w?: number; color?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      style={{ flex: 'none', fill: 'none', stroke: color ?? 'currentColor', strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      <path d={d} />
    </svg>
  )
}

/** Дом сотрудника на доске (div 96×80, «ноги» в (X, Y)) — как .mc-house макета. */
const HouseEnt = memo(function HouseEnt({ p, i, night, hl, onPick, spot, moving }: {
  p: Placed; i: number; night: boolean; hl: boolean; onPick: PickFn
  /** v3: где человек сейчас — дома (sleep/home/vacation) или в офисе / на выезде. */
  spot: Spot
  /** Идёт из дома или домой — zzz подождут. */
  moving: boolean
}) {
  const h = p.h, u = h.util
  const vacation = h.presence === 'vacation'
  const home = h.presence === 'away' || h.presence === 'off'
  const working = h.presence === 'working'
  // человечек у дома — только если он дома и не спит (работает из дома); спящих не видно — над крышей zzz
  const atHome = spot === 'home'
  const sleeping = spot === 'sleep'
  const light = u.ai === true, water = u.tg === true, garden = u.rest !== false
  const heat = u.shift === true && !vacation
  const art = useMemo(() => houseArt({ roof: h.look?.shirt, light, water, garden, away: vacation, night }), [h.look?.shirt, light, water, garden, vacation, night])
  const d = art.d, c = art.c
  const name = h.isMe ? 'Вы' : h.name
  const word = presenceWord(h)
  const hours = u.rest === false && u.weekHours ? Math.round(u.weekHours) : 0
  const aria = `${h.isMe ? 'Ваш дом' : h.name}: ${word}. Вклад недели: ${h.bricksWeek} ${plural(h.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}. Дом: ${u.summary || 'всё подключено'}.`
  // «дома» — весь дом и человечек приглушены; окна при этом не «работают» (без мерцания и ореола)
  const dim = home ? 0.62 : 1
  const pth = (k: keyof typeof d, style: CSSProperties, cls?: string) => d[k] ? <path d={d[k]} style={style} className={cls} /> : null
  return (
    <div className="gc-house" style={{ left: p.X - 48, top: p.Y - 60, zIndex: p.Y }}>
      {hl && <span className="gc-hl gc-ring" aria-hidden="true" />}
      {!hl && h.isMe && <span className="gc-hl gc-hl-me" aria-hidden="true" />}
      <svg className="gc-hsvg" aria-hidden="true" width="96" height="80" viewBox="0 0 96 80" style={{ opacity: dim }}>
        {pth('pad', { fill: 'var(--gc-pad)', stroke: 'var(--gc-pad-line)', strokeWidth: 1 })}
        <ellipse cx="49" cy="63" rx="30" ry="12" style={{ fill: '#000000', opacity: night ? 0.26 : 0.12 }} />
        {pth('wallR', { fill: c.wallR })}
        {pth('wallL', { fill: c.wallL })}
        {pth('door', { fill: c.door })}
        {!home && art.haloOp > 0 && pth('win', { fill: 'none', stroke: '#FCD34D', strokeWidth: 4, strokeLinejoin: 'round', opacity: art.haloOp })}
        {pth('win', { fill: c.win }, light && working ? 'gc-win' : undefined)}
        {pth('shut', { fill: 'none', stroke: c.shut, strokeWidth: 1 })}
        {pth('roofB', { fill: c.roofB })}
        {pth('chL', { fill: c.chL })}
        {pth('chR', { fill: c.chR })}
        {pth('chT', { fill: c.chT })}
        {pth('roofF', { fill: c.roofF })}
        {pth('ridge', { fill: 'none', stroke: c.ridge, strokeWidth: 1.4, strokeLinecap: 'round' })}
        {pth('wellBody', { fill: c.stoneD })}
        {pth('wellTop', { fill: c.stone })}
        {pth('wellIn', { fill: c.wellIn }, water ? 'gc-water' : undefined)}
        {pth('wellPost', { fill: 'none', stroke: '#7A5A3A', strokeWidth: 1.4, strokeLinecap: 'round' })}
        {pth('wellRoof', { fill: c.roofB })}
        {pth('soil', { fill: c.soil })}
        {pth('bush', { fill: c.bush })}
        {pth('bloom', { fill: c.bloom })}
        {pth('bloom2', { fill: c.bloom2 })}
        {pth('stem', { fill: 'none', stroke: c.stem, strokeWidth: 1.2, strokeLinecap: 'round' })}
        {heat && (
          <>
            <circle className="gc-smoke" cx="62" cy="21" r="3.4" style={{ fill: 'var(--gc-smoke)' }} />
            <circle className="gc-smoke gc-smoke-2" cx="62.5" cy="20.5" r="3.4" style={{ fill: 'var(--gc-smoke)' }} />
            <circle className="gc-smoke gc-smoke-3" cx="61.5" cy="21" r="3.4" style={{ fill: 'var(--gc-smoke)' }} />
          </>
        )}
      </svg>
      <span className="gc-sign" aria-hidden="true" style={{ opacity: dim }}>
        <LineIcon d={roleIconPath(h.roleLabel)} size={13} w={2.3} />
      </span>
      <span className="gc-bricks" aria-hidden="true"><BrickIcon />{h.bricksWeek}</span>
      {hours > 0 && <span className="gc-hours" aria-hidden="true">{hours} ч</span>}
      {atHome && (
        <span className="gc-npc" aria-hidden="true">
          <Npc look={h.look} size={34} act work={working} delay={`${(i * 0.37).toFixed(2)}s`} label={h.name} />
        </span>
      )}
      {sleeping && !moving && <Zzz style={{ left: 60, top: -6 }} />}
      {vacation && (
        <span aria-hidden="true" style={{ position: 'absolute', left: 26, top: 58, width: 22, height: 20, pointerEvents: 'none' }}>
          <svg width="22" height="20" viewBox="0 0 22 20">
            <path d="M8 4 V2 H14 V4" style={{ fill: 'none', stroke: '#5A3E2B', strokeWidth: 1.6 }} />
            <path d="M3 4 H19 A1.5 1.5 0 0 1 20.5 5.5 V17 A1.5 1.5 0 0 1 19 18.5 H3 A1.5 1.5 0 0 1 1.5 17 V5.5 A1.5 1.5 0 0 1 3 4 Z" style={{ fill: '#C2410C' }} />
            <path d="M6 4 V18.5 M16 4 V18.5" style={{ fill: 'none', stroke: '#FDBA74', strokeWidth: 1.6 }} />
          </svg>
        </span>
      )}
      <span className="gc-dot" aria-hidden="true" style={{ top: vacation ? 48 : 34 }}>
        <PresenceDot presence={h.presence} size={9} />
      </span>
      <button type="button" className="gc-hbtn" onClick={(e) => onPick('house', h.userId, e.currentTarget)} aria-label={aria}
        {...tip([h.isMe ? 'Ваш дом' : h.name, houseTipText(spot, h)])} />
      {atHome && (
        <button type="button" className="gc-npcbtn" tabIndex={-1} aria-hidden="true"
          onClick={(e) => onPick('npc', h.userId, e.currentTarget)} />
      )}
      <span className="gc-hlabel" aria-hidden="true">{name}</span>
    </div>
  )
})

/** Одна строка подсказки дома: где человек сейчас и вклад недели. */
function houseTipText(spot: Spot, h: CityHouse): string {
  const where = spot === 'sleep' ? 'Дома, спит' : spot === 'vacation' ? 'Отдыхает' : spot === 'home' ? 'Работает из дома'
    : spot === 'field' ? 'На выезде' : 'В офисе'
  return `${where}. Вклад недели: ${h.bricksWeek} ${plural(h.bricksWeek, 'кирпич', 'кирпича', 'кирпичей')}.`
}

interface Trip { key: string; id: string; name: string; css: string; rest: Pt; look: NpcLook; label: string }

/**
 * Прогулки «дом → офис» и «офис → дом» (UX f3.2): данные обновились, и человек пришёл на смену
 * или ушёл с неё, пока страница открыта, — один раз идёт по кольцу (6–8 с). На первом показе
 * и при prefers-reduced-motion прогулок нет: все сразу на своих местах.
 */
function useTrips(placed: Placed[], spots: Map<string, Spot>, places: OfficePlaces, uid: string) {
  const prev = useRef<Map<string, { spot: Spot; pq: [number, number] | null }> | null>(null)
  const [trips, setTrips] = useState<Trip[]>([])
  const seq = useRef(0)
  const timers = useRef<number[]>([])
  useEffect(() => () => { timers.current.forEach((t) => window.clearTimeout(t)) }, [])
  useEffect(() => {
    const cur = new Map<string, { spot: Spot; pq: [number, number] | null }>()
    placed.forEach((p) => cur.set(p.h.userId, { spot: spots.get(p.h.userId) ?? 'sleep', pq: places.at.get(p.h.userId)?.pq ?? null }))
    const old = prev.current
    prev.current = cur
    if (!old || prefersReducedMotion()) return
    const add: Trip[] = []
    placed.forEach((p) => {
      const id = p.h.userId, o = old.get(id), c = cur.get(id)
      if (!o || !c) return
      const homeNow = c.spot === 'sleep' || c.spot === 'home'
      const homeWas = o.spot === 'sleep' || o.spot === 'home'
      let pts: Pt[] | null = null
      const door: Pt = [p.X - 10, p.Y + 16]
      if (homeWas && inOffice(c.spot) && c.pq) pts = officeTrip(door, c.pq[0], c.pq[1])
      else if (inOffice(o.spot) && homeNow && o.pq) pts = officeTrip(door, o.pq[0], o.pq[1]).reverse()
      if (!pts || add.length >= 6) return
      const dur = Math.max(5, Math.min(9, Math.round(pathLen(pts) / 70)))
      const name = `gc-trip-${uid}-${++seq.current}`
      add.push({ key: name, id, name, css: tripCss(name, pts, WK_W / 2, WK_H, dur), rest: pts[pts.length - 1], look: p.h.look, label: p.h.name })
    })
    if (!add.length) return
    setTrips((t) => [...t.filter((x) => !add.some((a) => a.id === x.id)), ...add].slice(-12))
    // запасной выход: если конец анимации не пришёл (вкладка скрыта) — убрать через 10 с
    const keys = add.map((a) => a.key)
    timers.current.push(window.setTimeout(() => setTrips((t) => t.filter((x) => !keys.includes(x.key))), 10_000))
  }, [placed, spots, places, uid])
  const done = useCallback((key: string) => setTrips((t) => t.filter((x) => x.key !== key)), [])
  const moving = useMemo(() => new Set(trips.map((t) => t.id)), [trips])
  return { trips, moving, done }
}
