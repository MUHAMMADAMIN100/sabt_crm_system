// «Город бизнеса» — панели по макету (04.12.2026).
// Компьютер (Town.dc.html): масштаб слева сверху, путь стартапа справа сверху, «Главный ход» и
// «Свободные рабочие» слева снизу, карточка городка снизу по центру, мини-карта справа снизу,
// «Команда» полосой под картой. Телефон (MobileTown.dc.html): мини-карта над листом и лист снизу.
// Второстепенное (здания по состояниям, движение, внимание, веха, деньги, люди бизнеса) — в
// свёрнутом <details> «Подробнее». Выбора здания здесь нет: нажатие открывает окно над объектом.
// v3 (05.12.2026): карточка городка и мини-карта скрываются кнопкой (StageSide, помнится);
// на телефоне лист тянется пальцем; денег в «Подробнее» нет (п.15); пояснения — в подсказках.
import { memo, useState, type ReactElement, type Ref } from 'react'
import { Map as MapIcon, X } from 'lucide-react'
import Building from '@/components/game/art/BuildingArt'
import Npc from '@/components/game/art/NpcArt'
import PresenceDot from '@/components/game/PresenceDot'
import StageSide, { StageSideToggle, tipAttrs, type SideInsets } from '@/components/game/StageSide'
import type { PanZoomApi } from '@/lib/game/usePanZoom'
import type { PortfolioTown } from '@/types/game'
import type { SceneModel } from './sceneLayout'
import { ICON, type HudModel, type MoveModel, type PathModel, type PickFn, type TeamRow } from './townModel'

const Ico = ({ d, size, w = 2, color }: { d: string; size: number; w?: number; color?: string }) => (
  <svg aria-hidden="true" className="gt-ico" width={size} height={size} viewBox="0 0 24 24" style={{ strokeWidth: w, color }}><path d={d} /></svg>
)
const PZ_TIP = 'Колесо или два пальца — тоже масштаб.'

// ---------------------------------------------------------------------------------------------
/** Масштаб (вместо «Выбрать / Построить / Дорога» макета — инструменты правки подключит страница). */
export const ZoomBar = memo(function ZoomBar({ api, zoomRef }: { api: PanZoomApi; zoomRef: Ref<HTMLSpanElement> }) {
  return (
    <div role="toolbar" aria-label="Масштаб карты" aria-orientation="vertical" className="gt-hud"
      style={{ left: 12, top: 12, display: 'flex', flexDirection: 'column', gap: 4, padding: 6, borderRadius: 14 }}>
      <button type="button" className="gt-tool" style={{ height: 34 }} onClick={api.zoomIn} aria-label="Крупнее" {...tipAttrs('Ближе', PZ_TIP)}><Ico d={ICON.plus} size={18} /></button>
      <span ref={zoomRef} className="gt-nums" style={{ textAlign: 'center', fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>100%</span>
      <button type="button" className="gt-tool" style={{ height: 34 }} onClick={api.zoomOut} aria-label="Мельче" {...tipAttrs('Дальше', PZ_TIP)}><Ico d={ICON.minus} size={18} /></button>
      <span aria-hidden="true" style={{ height: 1, margin: '4px 6px', background: 'var(--gt-line)' }} />
      <button type="button" className="gt-tool" style={{ height: 34 }} onClick={api.fit} aria-label="Вернуть как было" {...tipAttrs('Как было', 'Вся карта в окне. Клавиша 0 — тоже.')}><Ico d={ICON.fit} size={16} /></button>
    </div>
  )
})

/** Путь стартапа (Namo, Sabt, Samad): Идея → … → Рост, текущий шаг золотой. */
export const PathPanel = memo(function PathPanel({ path }: { path: PathModel }) {
  return (
    <div role="group" aria-label={path.aria} className="gt-hud"
      style={{ right: 12, top: 12, padding: '8px 12px 10px', borderRadius: 14, display: 'flex', flexDirection: 'column', gap: 7, whiteSpace: 'nowrap', maxWidth: 'calc(100% - 120px)', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <b style={{ fontSize: 13, lineHeight: '18px', fontWeight: 700 }}>{path.title}</b>
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>{path.sub}</span>
      </div>
      <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', alignItems: 'center' }}>
        {path.steps.map((st, k) => {
          const cur = st.state === 'now', done = st.state === 'done'
          return (
            <li key={st.name} aria-current={cur ? 'step' : undefined} style={{ display: 'flex', alignItems: 'center' }}>
              {k > 0 && <span aria-hidden="true" style={{ display: 'block', width: 14, height: 2, margin: '0 3px', borderRadius: 1, background: done || cur ? 'var(--gt-ok)' : 'var(--gt-line)' }} />}
              <span style={{
                height: 24, padding: done ? '0 7px 0 5px' : cur ? '0 9px 0 6px' : '0 8px', borderRadius: 999,
                border: '1.5px solid ' + (cur ? 'var(--gt-gold-line)' : done ? 'transparent' : 'var(--gt-line)'),
                background: cur ? 'var(--gt-gold-soft)' : 'transparent', color: cur ? 'var(--gt-gold-text)' : done ? 'var(--gt-ok)' : 'var(--gt-muted)',
                display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, lineHeight: '16px', fontWeight: cur ? 700 : done ? 600 : 500,
              }}>
                {(done || cur) && <Ico d={done ? ICON.check : ICON.ring} size={12} w={3} />}
                {st.name}<span className="gt-sr">{cur ? ' — сейчас' : done ? ' — пройдено' : ''}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
})

/** «Главный ход»: один лучший следующий шаг для этого городка. */
export const MoveCard = memo(function MoveCard({ move, onRun }: { move: MoveModel; onRun: (m: MoveModel) => void }) {
  const gold = move.tone === 'gold'
  return (
    <div role="note" aria-label="Главный ход" className="gt-hud"
      style={{ left: 12, bottom: 76, width: 196, padding: 10, borderRadius: 14, border: '1.5px solid ' + (gold ? 'var(--gt-gold-line)' : 'var(--gt-tip-line)'), display: 'flex', flexDirection: 'column', gap: 8 }}>
      <MoveHead />
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        {move.npc && (
          <span style={{ flex: 'none', width: 34, height: 44, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
            <Npc look={move.npc.look} size={40} bob label={move.npc.name} />
          </span>
        )}
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
          <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600 }}>{move.text}</span>
          {move.sub && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>{move.sub}</span>}
        </span>
      </div>
      <button type="button" onClick={() => onRun(move)} className="gt-ell"
        style={{ height: 34, borderRadius: 9, border: 0, background: gold ? 'var(--gt-gold)' : 'var(--gt-accent)', color: gold ? 'var(--gt-gold-ink)' : '#FFFFFF', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
        {move.btn}
      </button>
    </div>
  )
})

function MoveHead() {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, lineHeight: '16px', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--gt-gold-text)' }}>
      <span aria-hidden="true" style={{ position: 'relative', flex: 'none', width: 18, height: 18, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
        <span className="gt-halo" style={{ position: 'absolute', left: -7, top: -7, width: 32, height: 32, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gt-gold-soft), transparent)' }} />
        <svg className="gt-ico" width="16" height="16" viewBox="0 0 24 24" style={{ position: 'relative', strokeWidth: 2.2 }}><path d={ICON.bulb} /></svg>
      </span>
      Главный ход
    </span>
  )
}

/** «Свободные рабочие: N» — нажатие по очереди показывает каждого свободного. */
export const IdleButton = memo(function IdleButton({ frees, onFree }: { frees: TeamRow[]; onFree: (el: HTMLElement) => void }) {
  const none = frees.length === 0
  return (
    <button type="button" disabled={none} onClick={e => onFree(e.currentTarget)} className="gt-hud"
      aria-label={none ? 'Свободных рабочих нет, все заняты' : `Свободные рабочие: ${frees.map(f => f.name).join(', ')}. Показать по очереди`}
      style={{ left: 12, bottom: 12, width: 196, height: 54, padding: '0 12px 0 8px', borderRadius: 14, color: 'var(--gt-text)', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', cursor: none ? 'default' : 'pointer', opacity: none ? 0.6 : 1 }}>
      <span aria-hidden="true" style={{ position: 'relative', flex: 'none', width: 38, height: 38, borderRadius: 10, background: 'var(--gt-ok-soft)', color: 'var(--gt-ok)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Ico d={ICON.idle} size={20} w={2.2} />
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
        <b style={{ fontSize: 14, lineHeight: '18px', fontWeight: 600, whiteSpace: 'nowrap' }}>Свободные рабочие: {frees.length}</b>
        <span className="gt-ell" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>
          {none ? 'все заняты' : frees.map(f => f.name).join(', ')}
        </span>
      </span>
    </button>
  )
})

// ---------------------------------------------------------------------------------------------
/** Второстепенное — внутри «Подробнее»: здания по состояниям, движение, внимание, веха (денег в игре нет). */
function Details({ hud, portfolio, team }: { hud: HudModel; portfolio?: PortfolioTown | null; team?: TeamRow[] }) {
  const c = hud.counts
  const row = { display: 'flex', gap: 8, fontSize: 13, lineHeight: '18px' } as const
  const key = { flex: 'none', width: 92, color: 'var(--gt-muted)' } as const
  const p = portfolio
  return (
    <details>
      <summary style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 32, fontSize: 13, fontWeight: 600, color: 'var(--gt-accent-text)' }}>
        Подробнее<span className="gt-chev" style={{ display: 'inline-flex' }}><Ico d={ICON.chevron} size={14} w={2.2} /></span>
      </summary>
      <div className="gt-thin" style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4, maxHeight: 220, overflowY: 'auto' }}>
        <div style={row}><span style={key}>Здания</span>
          <span>{c.buildings}: растут {c.eta}, можно улучшить {c.ready}, мало людей {c.short}, пустые {c.idle}</span></div>
        <div style={row}><span style={key}>Работа</span><span>задач {c.jobs}, людей {c.people}{c.late ? `, просрочено ${c.late}` : ''}</span></div>
        {p && <>
          <div style={row}><span style={key}>Движение</span><span>{p.momentum.text}</span></div>
          <div style={row} {...tipAttrs('Внимание', 'Доля ваших часов на бизнес против цели.')}><span style={key}>Внимание</span><span>{p.attention.text}</span></div>
          {p.milestone && <div style={row}><span style={key}>Веха</span><span>{p.milestone}</span></div>}
          {p.energyAvg !== null && <div style={row} {...tipAttrs('Энергия', 'Силы на неделю. Падает от переработок и завалов, растёт от отдыха.')}><span style={key}>Энергия</span><span>в среднем {Math.round(p.energyAvg)}%</span></div>}
        </>}
        {team && team.length > 0 && (
          <ul aria-label="Кто работает в этом бизнесе" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {team.map(r => (
              <li key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, lineHeight: '18px' }}>
                <PresenceDot presence={r.presence} text={r.statusText} />
                <b style={{ fontWeight: 600 }}>{r.name}</b>
                <span className="gt-ell" style={{ color: r.queueColor }}>{r.queue}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}

/** Карточка городка внизу по центру: ратуша, название, цель; второстепенное — в «Подробнее».
 *  Скрывается кнопкой слева от названия (StageSide, ключ game:panel:town-card). */
export const TownCard = memo(function TownCard({ hud, portfolio }: { hud: HudModel; portfolio?: PortfolioTown | null }) {
  return (
    <StageSide id="town-card" title={'Городок ' + hud.name} side="bottom" force="overlay" head={false} defaultOpen
      badge={hud.name} alert={hud.counts.late > 0} className="gt-hud gt-card" fabStyle={{ left: 220, transform: 'none' }}
      style={{ padding: 12, borderRadius: 18, boxShadow: '0 18px 44px rgba(0,0,0,.42)' }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 92, height: 92, borderRadius: 14, border: '1px solid var(--gt-line)', backgroundColor: 'var(--gt-ground)', backgroundImage: 'radial-gradient(ellipse 80% 70% at 50% 60%, var(--gt-ground-2), transparent)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden' }}>
          <Building kind="hall" color="#FBBF24" level={3} lit night size={72} label={hud.name} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <h2 className="gt-ell" style={{ flex: 1, margin: 0, fontSize: 17, lineHeight: '22px', fontWeight: 600 }}
              {...tipAttrs('Городок', 'Нажмите на здание или человека — над ним откроется окошко.')}>{hud.name}</h2>
            <StageSideToggle />
          </div>
          <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gt-text)' }}>{hud.goal || 'Цель не задана'}</span>
          <Details hud={hud} portfolio={portfolio} />
        </div>
      </div>
    </StageSide>
  )
})

// ---------------------------------------------------------------------------------------------
/** Мини-карта: земля, дороги, ратуша, точки зданий по состоянию, рамка вида (двигает onFrame). */
export const MiniMap = memo(function MiniMap({ m, compact, frameRef, onDot }: {
  m: SceneModel
  compact: boolean
  frameRef: Ref<SVGRectElement>
  onDot: (id: string) => void
}) {
  const w = compact ? 124 : 236, h = compact ? 68 : 132
  const k = Math.min(w / m.W, h / m.H), ox = (w - m.W * k) / 2, oy = (h - m.H * k) / 2
  const color = (st: string) => compact
    ? (st === 'ready' ? 'var(--gt-gold)' : st === 'eta' ? 'var(--gt-dot-eta)' : 'var(--gt-dot-idle)')
    : (st === 'ready' ? '#FBBF24' : st === 'eta' ? '#2DD4BF' : '#94A3B8')
  const svg = (
    <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${m.W} ${m.H}`} style={{ position: 'absolute', left: 0, top: 0 }}>
      <polygon points={m.mini.ground} style={{ fill: 'var(--gt-ground)', stroke: compact ? 'var(--gt-line)' : 'var(--gt-dz-line)', strokeWidth: 1 }} vectorEffect="non-scaling-stroke" />
      <path d={m.mini.roads} style={{ fill: 'none', stroke: 'var(--gt-road-line)', strokeWidth: compact ? 1.4 : 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }} vectorEffect="non-scaling-stroke" />
      <rect ref={frameRef} x={0} y={0} width={m.W} height={m.H} rx={3 / k}
        style={{ fill: compact ? 'var(--gt-track)' : 'none', stroke: compact ? 'var(--gt-text)' : 'var(--gt-ring)', strokeWidth: compact ? 1.2 : 1.5 }} vectorEffect="non-scaling-stroke" />
      {!compact && <rect x={m.mini.hall.x - 3.5 / k} y={m.mini.hall.y - 3.5 / k} width={7 / k} height={7 / k} rx={1.5 / k} style={{ fill: 'var(--gt-gold)', opacity: 0.8 }} />}
    </svg>
  )
  if (compact) {
    return (
      <div role="img" aria-label={`Мини-карта: зданий ${m.buildings.length}`} className="gt-mini-m" style={{ position: 'absolute', zIndex: 5, width: w, height: h, borderRadius: 12, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', overflow: 'hidden', boxShadow: '0 6px 16px var(--gt-shadow)' }}>
        {svg}
        {m.mini.dots.map(d => (
          <span key={d.id} aria-hidden="true" style={{ position: 'absolute', left: ox + d.x * k - 4, top: oy + d.y * k - 4, width: 8, height: 8, borderRadius: '50%', background: color(d.state), border: d.late ? '2px solid var(--gt-late)' : '1px solid var(--gt-plate)' }} />
        ))}
      </div>
    )
  }
  return <MiniBox>{close => (
    <div role="group" aria-label="Мини-карта" className="gt-hud gt-mini"
      style={{ width: 254, padding: '8px 9px 7px', borderRadius: 16, boxShadow: '0 18px 44px rgba(0,0,0,.42)', display: 'flex', flexDirection: 'column', gap: 5 }}>
      <button type="button" className="gt-mini-x" onClick={close} aria-label="Скрыть мини-карту" {...tipAttrs('Скрыть панель', '«Мини-карта»')}>
        <X size={14} aria-hidden="true" />
      </button>
      <div style={{ position: 'relative', width: w, height: h, borderRadius: 10, background: 'var(--gt-water)', overflow: 'hidden' }}>
        {svg}
        {m.mini.dots.map(d => (
          <button key={d.id} type="button" onClick={() => onDot(d.id)} aria-label={d.name + (d.late ? ', просрочено ' + d.late : '') + '. Показать на карте'} data-tip={d.name}
            style={{ position: 'absolute', left: ox + d.x * k - 6, top: oy + d.y * k - 6, width: 12, height: 12, padding: 0, borderRadius: '50%', background: color(d.state), border: '2px solid ' + (d.late ? 'var(--gt-late)' : 'rgba(0,0,0,.35)'), cursor: 'pointer' }} />
        ))}
      </div>
    </div>
  )}</MiniBox>
})

/** Мини-карта сворачивается в кнопку-значок (помнится: game:panel:town-mini). */
function MiniBox({ children }: { children: (close: () => void) => ReactElement }) {
  const KEY = 'game:panel:town-mini'
  const [open, setOpenS] = useState(() => {
    try { return localStorage.getItem(KEY) !== 'closed' } catch { return true }
  })
  const set = (v: boolean) => {
    setOpenS(v)
    try { localStorage.setItem(KEY, v ? 'open' : 'closed') } catch { /* не помним */ }
  }
  if (open) return children(() => set(false))
  return (
    <button type="button" className="gt-hud gt-mini gt-mini-btn" onClick={() => set(true)} aria-label="Показать мини-карту"
      {...tipAttrs('Показать панель', '«Мини-карта»')}>
      <MapIcon size={20} aria-hidden="true" />
    </button>
  )
}

// ---------------------------------------------------------------------------------------------
/** «Команда» под картой: человек, статус по «Сменам», загрузка, когда освободится, по каким бизнесам. */
export const TeamStrip = memo(function TeamStrip({ hud, onPick }: { hud: HudModel; onPick: PickFn }) {
  return (
    <section aria-label="Команда" style={{ flex: 'none', display: 'flex', gap: 14, alignItems: 'stretch', padding: '8px 14px 10px', borderTop: '1px solid var(--gt-line)', background: 'var(--gt-bg)' }}>
      <div style={{ flex: 'none', width: 150, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5 }}>
        <h2 style={{ margin: 0, fontSize: 15, lineHeight: '20px', fontWeight: 600 }} {...tipAttrs('Команда', 'Нажмите на человека — откроется окошко.')}>Команда</h2>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>
          <span {...tipAttrs('Свободен', 'Нет задач в работе — можно дать задачу.')}>свободны <b style={{ color: hud.frees.length ? 'var(--gt-ok)' : 'var(--gt-muted)' }}>{hud.frees.length}</b></span>
          <span {...tipAttrs('Просрочено', 'У человека есть задача с прошедшим сроком.')}>с просрочкой <b style={{ color: hud.teamLate ? 'var(--gt-late)' : 'var(--gt-muted)' }}>{hud.teamLate}</b></span>
        </span>
      </div>
      <div className="gt-thin" style={{ flex: 1, minWidth: 0, overflowX: 'auto', display: 'flex', gap: 8, padding: 2 }}>
        {hud.team.map((m, i) => (
          <button key={m.id} type="button" className="gt-teamcard" aria-label={m.aria}
            onClick={e => onPick('npc', m.id, e.currentTarget)}>
            <span aria-hidden="true" style={{ position: 'relative', flex: 'none', width: 46, height: 64, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', borderRadius: 10, background: `radial-gradient(ellipse 70% 22% at 50% 92%, ${(m.look.shirt || '#94A3B8') + '55'}, transparent 72%)` }}>
              <Npc look={m.look} size={52} bob={!m.free && m.presence === 'working'} delay={(i * 0.37).toFixed(2) + 's'} label={m.name} />
              {m.bubble && (
                <span style={{ position: 'absolute', top: -2, right: -8, height: 20, padding: '0 6px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', fontSize: 12, fontWeight: 700, background: m.bubble === 'zzz' ? 'var(--gt-card-2)' : 'var(--gt-late)', color: m.bubble === 'zzz' ? 'var(--gt-muted)' : 'var(--gt-late-ink)' }}>{m.bubble}</span>
              )}
            </span>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
              <b className="gt-ell" style={{ fontSize: 14, lineHeight: '18px', fontWeight: 600 }}>{m.name}</b>
              <PresenceDot presence={m.presence} word text={m.statusText} size={7} />
              <span aria-hidden="true" className="gt-bar" style={{ margin: '1px 0' }}><i style={{ width: m.loadPct + '%', background: m.loadColor }} /></span>
              <span className="gt-ell" style={{ fontSize: 12, lineHeight: '16px', fontWeight: 600, color: m.queueColor }}>{m.queue}</span>
              <span className="gt-ell" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>{m.day}</span>
              {m.chips.length > 1 && (
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {m.chips.map(c => (
                    <span key={c.name} {...tipAttrs(c.name, c.text)} style={{ height: 20, padding: '0 7px 0 6px', borderRadius: 999, background: 'var(--gt-card-2)', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
                      <i aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: c.color, display: 'inline-block' }} /><span className="gt-sr">{c.name}: </span>{c.text}
                    </span>
                  ))}
                </span>
              )}
            </span>
          </button>
        ))}
        {hud.team.length === 0 && <span style={{ alignSelf: 'center', fontSize: 13, color: 'var(--gt-muted)' }}>Людей пока нет</span>}
      </div>
    </section>
  )
})

// ---------------------------------------------------------------------------------------------
/** Телефон: нижний лист (StageSide, тянется пальцем: строка 72 px / половина / весь) — ратуша и цель,
 *  «Главный ход» или совет, в «Подробнее» — люди и цифры. */
export const MobileSheet = memo(function MobileSheet({ hud, portfolio, onRun, onPick, onInsets }: {
  hud: HudModel
  portfolio?: PortfolioTown | null
  onRun: (m: MoveModel) => void
  onPick: PickFn
  onInsets?: (i: SideInsets) => void
}) {
  const mv = hud.move
  const fw = hud.frees[0] ?? null
  const here = hud.team.filter(r => r.here)
  const peek = (
    <span className="g-sheet-peek-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
      <b style={{ fontSize: 16, lineHeight: '20px', maxWidth: '100%' }}>{hud.name}{hud.counts.late ? <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--gt-late)' }}>просрочено {hud.counts.late}</span> : null}</b>
      <span className="g-sheet-peek-sub gt-ell" style={{ maxWidth: '100%' }}>
        <b style={{ color: 'var(--gt-gold-text)', fontWeight: 600 }}>{hud.goalHead}:</b> {hud.goalText || 'не задана'}
      </span>
    </span>
  )
  return (
    <StageSide id="town-sheet" title={'Городок ' + hud.name} force="sheet" peek={peek} onInsets={onInsets} className="gt-sheet">
      {mv ? (
        <div role="note" aria-label="Главный ход" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 10px 10px 12px', borderRadius: 16, border: '1.5px solid ' + (mv.tone === 'gold' ? 'var(--gt-gold)' : 'var(--gt-tip-line)'), background: 'var(--gt-card-2)' }}>
          <MoveHead />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <b style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>{mv.text}</b>
              {mv.sub && <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>{mv.sub}</span>}
            </span>
            <button type="button" onClick={() => onRun(mv)}
              style={{ flex: 'none', maxWidth: '50%', height: 44, padding: '0 14px', border: 0, borderRadius: 12, background: mv.tone === 'gold' ? 'var(--gt-gold)' : 'var(--gt-accent)', color: mv.tone === 'gold' ? '#1F1503' : '#FFFFFF', fontSize: 14, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mv.btn}</button>
          </div>
        </div>
      ) : fw ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px 6px 6px', borderRadius: 16, border: '1px solid var(--gt-tip-line)', background: 'var(--gt-tip-bg)' }}>
          <span aria-hidden="true" style={{ flex: 'none', width: 46, height: 50, borderRadius: 12, background: `radial-gradient(ellipse 70% 24% at 50% 90%, ${(fw.look.shirt || '#94A3B8') + '66'}, transparent 72%)`, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
            <Npc look={fw.look} size={40} bob label={fw.name} />
          </span>
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, lineHeight: '16px', fontWeight: 600, color: 'var(--gt-accent-text)' }}><Ico d={ICON.bulb} size={13} w={2.2} />Совет</span>
            <span style={{ fontSize: 14, lineHeight: '19px' }}><b style={{ fontWeight: 600 }}>{(fw.gender === 'f' ? 'Свободна ' : 'Свободен ') + fw.name}</b></span>
          </span>
          <button type="button" onClick={e => onPick('npc', fw.id, e.currentTarget)}
            style={{ flex: 'none', height: 44, padding: '0 14px', border: 0, borderRadius: 12, background: 'var(--gt-accent)', color: '#FFFFFF', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Показать</button>
        </div>
      ) : null}
      <Details hud={hud} portfolio={portfolio} team={here.length ? here : hud.team} />
    </StageSide>
  )
})

