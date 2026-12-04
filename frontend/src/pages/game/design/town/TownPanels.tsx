// «Город бизнеса» — панели по макету (04.12.2026).
// Компьютер (Town.dc.html): масштаб слева сверху, путь стартапа справа сверху, «Главный ход» и
// «Свободные рабочие» слева снизу, карточка городка снизу по центру, мини-карта справа снизу,
// «Команда» полосой под картой. Телефон (MobileTown.dc.html): мини-карта над листом и лист снизу.
// Второстепенное (здания по состояниям, движение, внимание, веха, деньги, люди бизнеса) — в
// свёрнутом <details> «Подробнее». Выбора здания здесь нет: нажатие открывает окно над объектом.
import { memo, type Ref } from 'react'
import Building from '@/components/game/art/BuildingArt'
import Npc from '@/components/game/art/NpcArt'
import PresenceDot from '@/components/game/PresenceDot'
import type { PanZoomApi } from '@/lib/game/usePanZoom'
import type { PortfolioTown } from '@/types/game'
import type { SceneModel } from './sceneLayout'
import { ICON, type HudModel, type MoveModel, type PathModel, type PickFn, type TeamRow } from './townModel'

const Ico = ({ d, size, w = 2, color }: { d: string; size: number; w?: number; color?: string }) => (
  <svg aria-hidden="true" className="gt-ico" width={size} height={size} viewBox="0 0 24 24" style={{ strokeWidth: w, color }}><path d={d} /></svg>
)
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']

// ---------------------------------------------------------------------------------------------
/** Масштаб (вместо «Выбрать / Построить / Дорога» макета — инструменты правки подключит страница). */
export const ZoomBar = memo(function ZoomBar({ api, zoomRef }: { api: PanZoomApi; zoomRef: Ref<HTMLSpanElement> }) {
  return (
    <div role="toolbar" aria-label="Масштаб карты" aria-orientation="vertical" className="gt-hud"
      style={{ left: 12, top: 12, display: 'flex', flexDirection: 'column', gap: 4, padding: 6, borderRadius: 14 }}>
      <button type="button" className="gt-tool" style={{ height: 34 }} onClick={api.zoomIn} aria-label="Крупнее" title="Крупнее"><Ico d={ICON.plus} size={18} /></button>
      <span ref={zoomRef} className="gt-nums" style={{ textAlign: 'center', fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>100%</span>
      <button type="button" className="gt-tool" style={{ height: 34 }} onClick={api.zoomOut} aria-label="Мельче" title="Мельче"><Ico d={ICON.minus} size={18} /></button>
      <span aria-hidden="true" style={{ height: 1, margin: '4px 6px', background: 'var(--gt-line)' }} />
      <button type="button" className="gt-tool" style={{ height: 34 }} onClick={api.fit} aria-label="Вернуть как было" title="Вернуть как было"><Ico d={ICON.fit} size={16} /></button>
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
          {none ? 'все заняты' : frees.map(f => f.name).join(', ') + ' — найти дело'}
        </span>
      </span>
    </button>
  )
})

// ---------------------------------------------------------------------------------------------
/** Второстепенное — внутри «Подробнее»: здания по состояниям, движение, внимание, веха, деньги. */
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
          <div style={row}><span style={key}>Внимание</span><span>{p.attention.text}</span></div>
          {p.milestone && <div style={row}><span style={key}>Веха</span><span>{p.milestone}</span></div>}
          {p.energyAvg !== null && <div style={row}><span style={key}>Энергия</span><span>в среднем {Math.round(p.energyAvg)}%</span></div>}
          {p.money && (
            <div style={row}><span style={key}>Деньги</span>
              <span>{MONTHS[Number(p.money.ym.slice(5, 7)) - 1] ?? p.money.ym}: выручка {nf.format(p.money.revenue)} с., прибыль {nf.format(p.money.profit)} с.</span></div>
          )}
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

/** Карточка городка внизу по центру: ратуша, название, цель, подсказка; второстепенное — в «Подробнее». */
export const TownCard = memo(function TownCard({ hud, portfolio }: { hud: HudModel; portfolio?: PortfolioTown | null }) {
  return (
    <section aria-label={'Городок ' + hud.name} className="gt-hud gt-card" style={{ padding: 12, borderRadius: 18, boxShadow: '0 18px 44px rgba(0,0,0,.42)' }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 92, height: 92, borderRadius: 14, border: '1px solid var(--gt-line)', backgroundColor: 'var(--gt-ground)', backgroundImage: 'radial-gradient(ellipse 80% 70% at 50% 60%, var(--gt-ground-2), transparent)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', overflow: 'hidden' }}>
          <Building kind="hall" color="#FBBF24" level={3} lit night size={72} label={hud.name} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 className="gt-ell" style={{ margin: 0, fontSize: 17, lineHeight: '22px', fontWeight: 600 }}>{hud.name}</h2>
          <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gt-text)' }}>{hud.goal || 'Цель месяца пока не задана'}</span>
          <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gt-muted)' }}>Нажмите на здание или человека — над ним откроется окошко с прогрессом и командами.</span>
          <Details hud={hud} portfolio={portfolio} />
        </div>
      </div>
    </section>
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
      <div role="img" aria-label={`Мини-карта: зданий ${m.buildings.length}`} style={{ position: 'absolute', left: 12, bottom: 'calc(100% + 10px)', width: w, height: h, borderRadius: 12, border: '1px solid var(--gt-line)', background: 'var(--gt-hud)', overflow: 'hidden', boxShadow: '0 6px 16px var(--gt-shadow)' }}>
        {svg}
        {m.mini.dots.map(d => (
          <span key={d.id} aria-hidden="true" style={{ position: 'absolute', left: ox + d.x * k - 4, top: oy + d.y * k - 4, width: 8, height: 8, borderRadius: '50%', background: color(d.state), border: d.late ? '2px solid var(--gt-late)' : '1px solid var(--gt-plate)' }} />
        ))}
      </div>
    )
  }
  return (
    <div role="group" aria-label="Мини-карта" className="gt-hud gt-mini"
      style={{ width: 254, padding: '8px 9px 7px', borderRadius: 16, boxShadow: '0 18px 44px rgba(0,0,0,.42)', display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ position: 'relative', width: w, height: h, borderRadius: 10, background: 'var(--gt-water)', overflow: 'hidden' }}>
        {svg}
        {m.mini.dots.map(d => (
          <button key={d.id} type="button" onClick={() => onDot(d.id)} aria-label={d.name + (d.late ? ', просрочено ' + d.late : '') + '. Показать на карте'} title={d.name}
            style={{ position: 'absolute', left: ox + d.x * k - 6, top: oy + d.y * k - 6, width: 12, height: 12, padding: 0, borderRadius: '50%', background: color(d.state), border: '2px solid ' + (d.late ? 'var(--gt-late)' : 'rgba(0,0,0,.35)'), cursor: 'pointer' }} />
        ))}
      </div>
      <div aria-hidden="true" style={{ display: 'flex', gap: 10, fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 8, height: 8, borderRadius: '50%', background: '#FBBF24', display: 'inline-block' }} />готово</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 8, height: 8, borderRadius: '50%', background: '#2DD4BF', display: 'inline-block' }} />растёт</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><i style={{ width: 8, height: 8, borderRadius: '50%', background: '#94A3B8', display: 'inline-block' }} />стоит</span>
      </div>
    </div>
  )
})

// ---------------------------------------------------------------------------------------------
/** «Команда» под картой: человек, статус по «Сменам», загрузка, когда освободится, по каким бизнесам. */
export const TeamStrip = memo(function TeamStrip({ hud, onPick }: { hud: HudModel; onPick: PickFn }) {
  return (
    <section aria-label="Команда" style={{ flex: 'none', display: 'flex', gap: 14, alignItems: 'stretch', padding: '8px 14px 10px', borderTop: '1px solid var(--gt-line)', background: 'var(--gt-bg)' }}>
      <div style={{ flex: 'none', width: 150, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5 }}>
        <h2 style={{ margin: 0, fontSize: 15, lineHeight: '20px', fontWeight: 600 }}>Команда</h2>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>
          <span>свободны <b style={{ color: 'var(--gt-ok)' }}>{hud.frees.length}</b></span>
          <span>с просрочкой <b style={{ color: 'var(--gt-late)' }}>{hud.teamLate}</b></span>
        </span>
        <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gt-muted)' }}>Нажмите на человека — откроется окошко</span>
      </div>
      <div className="gt-thin" style={{ flex: 1, minWidth: 0, overflowX: 'auto', display: 'flex', gap: 8, padding: 2 }}>
        {hud.team.map((m, i) => (
          <button key={m.id} type="button" className="gt-teamcard" aria-label={m.aria} title={m.name}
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
                    <span key={c.name} title={c.name + ': ' + c.text} style={{ height: 20, padding: '0 7px 0 6px', borderRadius: 999, background: 'var(--gt-card-2)', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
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
/** Телефон: лист снизу — ратуша и цель, «Главный ход» или совет, в «Подробнее» — люди и цифры. */
export const MobileSheet = memo(function MobileSheet({ hud, portfolio, onRun, onPick }: {
  hud: HudModel
  portfolio?: PortfolioTown | null
  onRun: (m: MoveModel) => void
  onPick: PickFn
}) {
  const mv = hud.move
  const fw = hud.frees[0] ?? null
  const here = hud.team.filter(r => r.here)
  return (
    <section aria-label={'Городок ' + hud.name} className="gt-thin"
      style={{ maxHeight: '46vh', overflowY: 'auto', padding: '8px 16px 16px', borderRadius: '22px 22px 0 0', borderTop: '1px solid var(--gt-line)', background: 'var(--gt-card)', boxShadow: '0 -16px 40px var(--gt-sheet-shadow)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span aria-hidden="true" style={{ flex: 'none', alignSelf: 'center', width: 40, height: 5, borderRadius: 3, background: 'var(--gt-line)' }} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <span aria-hidden="true" style={{ flex: 'none', width: 58, height: 58, paddingBottom: 1, borderRadius: 16, background: 'var(--gt-card-2)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <Building kind="hall" color="#FBBF24" level={3} lit night size={56} label={hud.name} />
        </span>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <h2 className="gt-ell" style={{ margin: 0, fontSize: 18, lineHeight: '24px', fontWeight: 600 }}>{hud.name}</h2>
          <span style={{ fontSize: 13, lineHeight: '18px', color: 'var(--gt-muted)' }}>
            <b style={{ color: 'var(--gt-gold-text)', fontWeight: 600 }}>{hud.goalHead}:</b> {hud.goalText || 'пока не задана'}
          </span>
        </div>
      </div>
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
    </section>
  )
})

