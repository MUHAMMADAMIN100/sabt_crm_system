/**
 * «Игра» → «Команда» (04.12.2026): перенос один в один макета TeamTowns.dc.html (+ персонажи
 * Team.dc.html) на данные TeamView. Шаблон макета переведён в JSX: sc-for → map, sc-if → && / ?:,
 * методы renderVals → чистые функции ниже. Цвета, шрифт и размеры — из макета (team.css).
 *
 * Главное владельца на экране (04.12.2026): энергия каждого, кто перегружен, кто свободен, где
 * человек сейчас по «Сменам» (на работе / перерыв / дома) и коммуналка дома. Только имена — без
 * фамилий и должностей. Длинное и второстепенное — в свёрнутых <details> «Подробнее».
 *
 * Компонент только рисует: нажатие на человека (его городок, кнопку «Открыть», строку в «Ходах»)
 * зовёт onPick('person', id, элемент) — окно с действиями (похвалить, 1:1, задачи) открывает страница.
 * Мобильная версия: одна колонка, городок человека сверху карточки на всю ширину, 375 px без
 * горизонтальной прокрутки.
 */
import { memo, useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Npc from '@/components/game/art/NpcArt'
import Building, { BUILDING_NAMES } from '@/components/game/art/BuildingArt'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm, type Presence } from '@/components/game/PresenceDot'
import type { AllocationItem, BuildingKind, TeamView } from '@/types/game'
import './team.css'

type Person = TeamView['people'][number]

export interface TeamDesignViewProps {
  data: TeamView
  /** Нажали на человека: страница открывает окно над el (похвалить, 1:1, задачи). */
  onPick: (kind: 'person', id: string, el: HTMLElement) => void
  /** Фильтр снаружи (страница держит его в адресе ?show=); без него вид помнит фильтр сам. */
  filter?: TeamFilter
  onFilter?: (f: TeamFilter) => void
}

// ─── иконки макета (viewBox 24×24, обводка) ───────────────────────────────
const ICON = {
  up: 'M12 19V5 M5 12l7-7 7 7',
  down: 'M12 5v14 M5 12l7 7 7-7',
  flat: 'M5 12h14 M14 7l5 5-5 5',
  team: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
  trend: 'M22 7l-8.5 8.5-5-5L2 17 M16 7h6v6',
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z M5.6 5.6l3.6 3.6 M14.8 14.8l3.6 3.6 M18.4 5.6l-3.6 3.6 M9.2 14.8l-3.6 3.6',
  xp: 'M13 2 4 14h7l-1 8 9-12h-7z',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  flame: 'M12 2.5c.8 3.2 4.8 5.6 4.8 10.3a4.8 4.8 0 0 1-9.6 0c0-2.4 1.1-3.9 2.4-5.3.3 1.5 1 2.5 1.9 2.9.2-2.7-.4-5.3.5-7.9z',
  person: 'M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8z M2 21v-1a6 6 0 0 1 12 0v1 M19 8v6 M16 11h6',
  star: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z',
  cal: 'M8 2v4 M16 2v4 M3 6h18v15H3z M3 10h18',
  chev: 'm9 18 6-6-6-6',
  chevDown: 'm6 9 6 6 6-6',
  castle: 'M3 21h18 M5 21V10l7-5 7 5v11 M9 21v-5h6v5 M12 5V2 M12 2h4l-1 1.5 1 1.5h-4',
  wallet: 'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2 M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 7v5l3 2',
  bag: 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18',
  house: 'M3 10.5 12 3l9 7.5 M5 9v11h14V9 M10 20v-5h4v5',
  bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  leaf: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15 M5 19l7-7',
  heat: 'M8 21h8 M9 17c-2-2-1-4 1-6s2-4 0-6 M14 17c-2-2-1-4 1-6s2-4 0-6',
  battery: 'M3 7h15a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z M22 11v2 M6 10v4',
  layers: 'm12 2 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 17l9 5 9-5',
  scale: 'M12 3v18 M5 7h14 M5 7l-3 6a3 3 0 0 0 6 0z M19 7l-3 6a3 3 0 0 0 6 0z M8 21h8',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 11v5 M12 7.5v.5',
}

function Ico({ d, size = 14, w = 2.2, fill, className, style }: { d: string; size?: number; w?: number; fill?: boolean; className?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={className}
      style={{ flex: 'none', fill: fill ? 'currentColor' : 'none', stroke: fill ? 'none' : 'currentColor', strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round', ...style }}>
      <path d={d} />
    </svg>
  )
}

// ─── слова ────────────────────────────────────────────────────────────────
const plural = (n: number, a: string, b: string, c: string) => {
  const m = Math.abs(n) % 10, h = Math.abs(n) % 100
  return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c
}
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const byG = (g: 'm' | 'f' | null | undefined, m: string, f: string) => (g === 'f' ? f : m)
const money = (v: number) => String(Math.round(Number(v) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' с.'
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
const monthWord = (ym: string) => MONTHS[(Number(String(ym).slice(5, 7)) || 1) - 1] || ''
const r1 = (v: number) => Math.round(v * 10) / 10

// ─── правила экрана (одни на фильтры, шапку, ходы) ────────────────────────
/** «Свободен» — сервер кладёт в free id или имя; понимаем оба. */
const makeIsFree = (v: TeamView) => { const s = new Set(v.free ?? []); return (p: Person) => s.has(p.id) || s.has(p.name) }
/** «На нуле» — уровень low с сервера или имя/id в TeamView.energy.low. */
const makeIsLow = (v: TeamView) => { const s = new Set(v.energy?.low ?? []); return (p: Person) => p.energy?.level === 'low' || s.has(p.id) || s.has(p.name) }
/** Перегружен: больше 45 ч за неделю по «Сменам» или задач на неделю больше нормы (причина энергии). */
const isOver = (p: Person) => p.util?.rest === false || (p.energy?.reasons ?? []).some(r => r.includes('при норме'))
const overText = (p: Person) => {
  if (p.util?.rest === false && p.util.weekHours != null) return `${p.util.weekHours} ч за неделю`
  return (p.energy?.reasons ?? []).find(r => r.includes('при норме')) ?? 'больше 45 ч за неделю'
}
const allocOf = (p: Person): AllocationItem[] => (p.allocation ?? []).filter(a => a.share > 0).sort((a, b) => b.share - a.share)
/** Доли: сервер присылает 0–1 или проценты — приводим к процентам. */
const sharesPct = (vals: number[]) => {
  const sum = vals.reduce((a, b) => a + (Number(b) || 0), 0)
  const k = sum > 0 && sum <= 1.01 ? 100 : 1
  return vals.map(v => Math.round((Number(v) || 0) * k))
}

// Ключи — как в адресе ?show= (на них ссылаются «Бизнесы» и «Итоги недели»: lowEnergy, free, help).
const FILTERS = [
  { key: 'all', label: 'Все', d: ICON.grid, tone: 'var(--gtm-muted)' },
  { key: 'lowEnergy', label: 'Энергия на нуле', d: ICON.battery, tone: 'var(--gtm-red)' },
  { key: 'over', label: 'Перегружены', d: ICON.flame, tone: 'var(--gtm-late)' },
  { key: 'free', label: 'Свободны', d: ICON.person, tone: 'var(--gtm-ok)' },
  { key: 'help', label: 'Нужна помощь', d: ICON.help, tone: 'var(--gtm-late)' },
  { key: 'lateToday', label: 'Опоздали сегодня', d: ICON.clock, tone: 'var(--gtm-late)' },
] as const
export type TeamFilter = typeof FILTERS[number]['key']
type FilterKey = TeamFilter
/** Допустимые значения ?show= для useUrlState. */
export const TEAM_FILTER_KEYS: readonly TeamFilter[] = FILTERS.map(f => f.key)
const EMPTY: Record<FilterKey, string> = {
  all: 'В команде пока никого нет.',
  lowEnergy: 'Ни у кого энергия не на нуле — хороший знак.',
  over: 'Никто не перегружен.',
  free: 'Свободных нет — у всех есть задачи.',
  help: 'Просрочек ни у кого нет — помогать сейчас некому.',
  lateToday: 'Сегодня никто не опоздал.',
}

// ─── остров-городок: одна изометрия на все карточки (ромб 156×76, обрыв 5 px) — из макета ───
type Pt = [number, number]
const IP = (u: number, v: number): Pt => [110 + (u - v) * 78, 7 + (u + v) * 38]
const pts = (list: Pt[]) => list.map(p => r1(p[0]) + ',' + r1(p[1])).join(' ')
const A0 = IP(0, 0), A1 = IP(1, 0), A2 = IP(1, 1), A3 = IP(0, 1), CL = 5
const BS = 42, NS = 34
const slot = (u: number, v: number) => { const p = IP(u, v); return { left: r1(p[0] - BS / 2), top: r1(p[1] - BS * 0.8), x: p[0], y: p[1] } }
const S1 = slot(0.22, 0.58), S2 = slot(0.58, 0.22), S3 = slot(0.75, 0.55)
const NP = IP(0.45, 0.85), WP = IP(0.22, 0.98), TP = IP(0.15, 0.12)
const FP = [IP(0.9, 0.2), IP(0.95, 0.42)]
const ISLE = (() => {
  let grid = ''
  ;[0.25, 0.5, 0.75].forEach(k => {
    const a = IP(k, 0), b = IP(k, 1), c = IP(0, k), d = IP(1, k)
    grid += `M${r1(a[0])} ${r1(a[1])} L${r1(b[0])} ${r1(b[1])} M${r1(c[0])} ${r1(c[1])} L${r1(d[0])} ${r1(d[1])} `
  })
  return {
    top: pts([A0, A1, A2, A3]),
    cliffL: pts([A3, A2, [A2[0], A2[1] + CL], [A3[0], A3[1] + CL]]),
    cliffR: pts([A2, A1, [A1[0], A1[1] + CL], [A2[0], A2[1] + CL]]),
    shore: pts([[A0[0], A0[1] - 5], [A1[0] + 10, A1[1]], [A2[0], A2[1] + 9], [A3[0] - 10, A3[1]]]),
    grid: grid.trim(),
    rim: `M${r1(A3[0])} ${r1(A3[1])} L${r1(A0[0])} ${r1(A0[1])} L${r1(A1[0])} ${r1(A1[1])}`,
    cy: r1((A0[1] + A2[1]) / 2),
    tree: { l: r1(TP[0] - 6), t: r1(TP[1] - 17) },
    npc: { l: r1(NP[0] - NS * 40 / 52 / 2), t: r1(NP[1] - NS * 0.95) },
    bubX: r1(NP[0] - 10),
    bag: { l: r1(NP[0] - 10), t: r1(NP[1] - 17) },
    well: { l: r1(WP[0] - 9), t: r1(WP[1] - 14) },
    pres: { l: r1(NP[0] + 11), t: r1(NP[1] - NS * 0.95 - 2) },
    hours: { l: 136, t: 66 },
  }
})()
const GARDEN: [number, number, number][] = [[102, 70, 9], [113, 71, 10], [108, 76, 8]]
const SMOKE: [number, number, number][] = [[S3.x + 5, S3.top - 6, 6], [S3.x + 9, S3.top - 12, 7], [S3.x + 14, S3.top - 18, 8]]

/** Дома по роли — какие здания стоят на острове (рисунок, не цифры). */
const ROLE_KINDS: Record<string, BuildingKind[]> = {
  smm_director: ['tower', 'office', 'library'], smm_specialist: ['tower', 'archive', 'library'],
  targetologist: ['tower', 'lab', 'office'], stories_checker: ['archive', 'library', 'tower'],
  videographer: ['studio', 'workshop', 'library'], video_editor: ['workshop', 'studio', 'library'],
  designer: ['workshop', 'archive', 'library'], producer: ['studio', 'office', 'workshop'],
  sales_manager_smm: ['post', 'office', 'library'], sales_manager_dev: ['post', 'office', 'library'],
  dev_director: ['lab', 'office', 'library'], pm_dev: ['office', 'lab', 'archive'], developer: ['lab', 'office', 'library'],
}
const KIND_COLOR: Record<BuildingKind, string> = {
  post: '#60A5FA', office: '#60A5FA', library: '#A78BFA', studio: '#2DD4BF', workshop: '#2DD4BF', tower: '#2DD4BF',
  archive: '#FB7185', crossroad: '#FBBF24', bank: '#4ADE80', lab: '#A78BFA', hall: '#FBBF24',
}

const FLAME_OUT = 'M7 .8C8.6 4.6 12.8 6.6 12.6 11.4 12.4 15.2 10 17.2 7 17.2S1.6 15.4 1.4 12C1.2 8.6 3.8 7.4 4.4 4.4 5.4 6.2 5.9 7 6.6 7.6 6.9 5.4 6.4 3.2 7 .8Z'
const FLAME_IN = 'M7 8.2C8.4 10.2 10 11.4 9.7 13.6 9.4 15.4 8.3 16.2 7 16.2S4.7 15.4 4.4 13.8C4.2 12.2 5.5 11.5 5.9 9.9 6.3 10.8 6.7 11.2 7 11.4Z'

// ═══════════════════════════════════════════════════════════════════════════
function TeamDesignView({ data, onPick, filter: outer, onFilter }: TeamDesignViewProps) {
  const [own, setOwn] = useState<FilterKey>('all')
  const filter = outer ?? own
  const setFilter = onFilter ?? setOwn
  const people = data.people
  const isFree = useMemo(() => makeIsFree(data), [data])
  const isLow = useMemo(() => makeIsLow(data), [data])
  const tests = useMemo<Record<FilterKey, (p: Person) => boolean>>(() => ({
    all: () => true,
    lowEnergy: isLow,
    over: isOver,
    free: isFree,
    help: p => p.late > 0,
    lateToday: p => p.crm?.mood === 'late',
  }), [isFree, isLow])
  const shown = people.filter(tests[filter])

  // Шапка: энергия команды, где люди сейчас, свободные и перегруженные.
  const head = useMemo(() => {
    const pres = people.map(p => presenceFromCrm(p.crm?.status))
    const n = (x: Presence) => pres.filter(v => v === x).length
    return {
      avg: Math.round(data.energy?.avg ?? 0),
      hasEnergy: people.some(p => p.energy),
      working: n('working'), brk: n('break'), away: n('away') + n('off'), vac: n('vacation'),
      free: people.filter(isFree).map(p => p.name),
      over: people.filter(isOver).map(p => p.name),
      low: people.filter(isLow).map(p => p.name),
    }
  }, [people, data.energy, isFree, isLow])

  return (
    <div className="gtm">
      <svg aria-hidden="true" width="0" height="0" style={{ position: 'absolute' }}>
        <defs>
          <linearGradient id="gtm-gnd" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor="#1C2533" /><stop offset="1" stopColor="#18202B" /></linearGradient>
          <radialGradient id="gtm-warm"><stop offset="0" stopColor="#FDE68A" /><stop offset="1" stopColor="#FDE68A" stopOpacity="0" /></radialGradient>
        </defs>
      </svg>

      <header className="gtm-head">
        <div className="gtm-title">
          <h1>Команда</h1>
          <p>Энергия, кто где по «Сменам», кто свободен и кто перегружен</p>
        </div>
        <ul className="gtm-sum" aria-label="Команда сейчас">
          {head.hasEnergy && (
            <li title="Средняя энергия команды: очередь задач, переработки, опоздания, разброс по бизнесам">
              <EnergyBattery value={head.avg} level={head.avg >= 70 ? 'high' : head.avg >= 40 ? 'mid' : 'low'} size={14} label={`Средняя энергия команды ${head.avg}%`} />
              <small>средняя энергия</small>
            </li>
          )}
          <li title={`На работе ${head.working}${head.brk ? `, перерыв ${head.brk}` : ''}${head.away ? `, дома ${head.away}` : ''}${head.vac ? `, в отпуске ${head.vac}` : ''}`}>
            <span className="gtm-ico" style={{ background: 'var(--gtm-ok-soft)' }}><PresenceDot presence="working" size={9} /></span>
            <b style={{ color: 'var(--gtm-ok)' }}>{head.working}</b><small>на работе</small>
            {head.brk > 0 && <small>· перерыв {head.brk}</small>}
            {head.away > 0 && <small>· дома {head.away}</small>}
          </li>
          <li title={head.free.length ? `Свободны: ${head.free.join(', ')}` : 'Свободных нет'}>
            <span className="gtm-ico" style={{ background: 'var(--gtm-ok-soft)', color: 'var(--gtm-ok)' }}><Ico d={ICON.person} size={15} /></span>
            <b>{head.free.length}</b><small>{plural(head.free.length, 'свободен', 'свободны', 'свободны')}</small>
            {head.free.length > 0 && <span className="gtm-names">{head.free.join(', ')}</span>}
          </li>
          <li title={head.over.length ? `Перегружены: ${head.over.join(', ')}` : 'Никто не перегружен'}>
            <span className="gtm-ico" style={{ background: 'var(--gtm-late-soft)', color: 'var(--gtm-late)' }}><Ico d={ICON.flame} size={15} fill /></span>
            <b style={{ color: head.over.length ? 'var(--gtm-late)' : undefined }}>{head.over.length}</b><small>перегружены</small>
            {head.over.length > 0 && <span className="gtm-names" style={{ color: 'var(--gtm-late)' }}>{head.over.join(', ')}</span>}
          </li>
          {head.low.length > 0 && (
            <li title={`Энергия на нуле: ${head.low.join(', ')}`}>
              <span className="gtm-ico" style={{ background: 'var(--gtm-red-soft)', color: 'var(--gtm-red)' }}><Ico d={ICON.battery} size={15} /></span>
              <b style={{ color: 'var(--gtm-red)' }}>{head.low.length}</b><small>на нуле</small>
              <span className="gtm-names" style={{ color: 'var(--gtm-red)' }}>{head.low.join(', ')}</span>
            </li>
          )}
        </ul>
      </header>

      <div className="gtm-body">
        <div className="gtm-left">
          <div className="gtm-filters" role="group" aria-label="Показать">
            {FILTERS.map(f => {
              const on = filter === f.key
              return (
                <button key={f.key} type="button" className="gtm-chip" aria-pressed={on} onClick={() => setFilter(f.key)}>
                  <Ico d={f.d} size={14} w={2.3} style={{ stroke: on ? '#FFFFFF' : f.tone }} />
                  {f.label}
                  <span className="gtm-cnt">{people.filter(tests[f.key]).length}</span>
                </button>
              )
            })}
          </div>
          {shown.length === 0
            ? <p className="gtm-empty">{EMPTY[filter]}</p>
            : (
              <ul className="gtm-grid" aria-label="Городки сотрудников — порядок как в команде, без рейтинга">
                {shown.map((p, i) => (
                  <PersonCard key={p.id} p={p} index={i} free={isFree(p)} over={isOver(p)} low={isLow(p)} onPick={onPick} />
                ))}
              </ul>
            )}
        </div>

        <aside className="gtm-side" aria-label="Подсказки основателю">
          <Moves data={data} isFree={isFree} isLow={isLow} onPick={onPick} />
        </aside>
      </div>

      <TeamMore data={data} />
    </div>
  )
}

// ─── карточка человека ─────────────────────────────────────────────────────
const PersonCard = memo(function PersonCard({ p, index, free, over, low, onPick }: {
  p: Person
  index: number
  free: boolean
  over: boolean
  low: boolean
  onPick: TeamDesignViewProps['onPick']
}) {
  const c = p.crm
  const u = p.util
  const L = p.level.level
  const presence = presenceFromCrm(c?.status)
  const mood = c?.mood ?? 'ok'
  const away = mood === 'vacation' || presence === 'vacation'
  const dimNpc = !away && (presence === 'away' || presence === 'off' || mood === 'absent')
  // свет = ИИ подключён; кто в отпуске или не на смене — в домах темно
  const houseLit = u.ai === true && !away && !dimNpc
  const kinds = ROLE_KINDS[p.role] ?? ['office', 'library', 'studio']
  const n = L >= 5 ? 3 : 2
  const slots = n === 3 ? [S1, S2, S3] : [S1, S3]
  const topLv = Math.max(1, Math.min(5, Math.ceil(L / 2)))
  const water = u.tg !== false
  const garden = u.rest !== false
  const heat = u.shift === true
  const e = p.energy
  const items = allocOf(p)
  const pct = sharesPct(items.map(a => a.share))
  const pick = (el: HTMLElement) => onPick('person', p.id, el)
  const delay = `${(index * 0.31).toFixed(2)}s`
  const tr = p.trend
  const kpi = c?.kpiPct ?? null
  const sceneSummary = [
    u.ai === false ? 'без света' : u.ai ? 'свет горит' : null,
    u.tg === false ? 'без воды' : u.tg ? 'вода есть' : null,
    heat ? 'дым из трубы — на смене' : u.shift === false ? 'не на смене' : null,
    !garden ? (u.weekHours != null ? `сад завял — ${u.weekHours} ч за неделю` : 'сад завял — переработки') : u.rest ? 'сад цветёт' : null,
    p.late ? `${p.late} ${plural(p.late, 'пожар', 'пожара', 'пожаров')} — просрочки` : null,
  ].filter(Boolean).join(', ')
  const lateBits = [
    c ? (c.lateMonth > 0 ? `Опозданий в месяце: ${c.lateMonth}` : 'В этом месяце без опозданий') : null,
    c?.lateNotice ? byG(p.gender, 'предупредил заранее', 'предупредила заранее') : null,
    c && (c.fined || c.forgiven) ? `штраф ${c.fined} / прощено ${c.forgiven}` : null,
  ].filter(Boolean).join(' · ')
  const tags: { text: string; bg: string; fg: string; d: string }[] = []
  if (free) tags.push({ text: byG(p.gender, 'свободен', 'свободна'), bg: 'var(--gtm-ok)', fg: '#0B2414', d: ICON.person })
  if (over) tags.push({ text: byG(p.gender, 'перегружен', 'перегружена'), bg: 'var(--gtm-late)', fg: 'var(--gtm-late-ink)', d: ICON.flame })
  if (away) tags.push({ text: 'в отпуске', bg: 'var(--gtm-chip)', fg: 'var(--gtm-muted)', d: ICON.bag })

  return (
    <li className="gtm-card" data-low={low ? 'true' : undefined} aria-label={p.name}>
      {/* Городок человека — то же, что кнопка «Открыть» (для пальца и мыши; с клавиатуры — кнопка). */}
      <button type="button" className="gtm-scene" tabIndex={-1} aria-label={`Городок: ${p.name}${sceneSummary ? '. ' + sceneSummary : ''}`}
        onClick={ev => pick(ev.currentTarget)}>
        <span className="gtm-isle" aria-hidden="true">
          <svg width="220" height="88" viewBox="0 0 220 88" style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            <polygon points={ISLE.shore} style={{ fill: 'var(--gtm-shore)' }} />
            <polygon points={ISLE.cliffL} style={{ fill: 'var(--gtm-cliff-l)' }} />
            <polygon points={ISLE.cliffR} style={{ fill: 'var(--gtm-cliff-r)' }} />
            <polygon points={ISLE.top} fill="url(#gtm-gnd)" />
            <path d={ISLE.grid} style={{ fill: 'none', stroke: 'var(--gtm-tile)', strokeWidth: 1 }} />
            <path d={ISLE.rim} style={{ fill: 'none', stroke: 'var(--gtm-rim)', strokeWidth: 1 }} />
            <ellipse cx="110" cy={ISLE.cy} rx="66" ry="28" fill="url(#gtm-warm)" style={{ opacity: houseLit ? 0.2 : 0 }} />
          </svg>
          <span className="gtm-tree" style={{ left: ISLE.tree.l, top: ISLE.tree.t }}><i /><i /><i /><i /></span>
          {/* колодец: вода = Telegram привязан к боту CRM */}
          <span className="gtm-abs" style={{ left: ISLE.well.l, top: ISLE.well.t, width: 18, height: 16 }}>
            <svg width="18" height="16" viewBox="0 0 18 16" style={{ display: 'block', overflow: 'visible' }}>
              <ellipse cx="9" cy="13.6" rx="8.4" ry="2.4" fill="#000000" opacity="0.25" />
              <path d="M2.6 12.6 V4.4 M15.4 12.6 V4.4" style={{ fill: 'none', stroke: 'var(--gtm-trunk)', strokeWidth: 1.4, strokeLinecap: 'round' }} />
              <path d="M1 5 L9 1.2 L17 5 Z" fill={water ? '#3B6E8F' : '#6B5B45'} />
              <ellipse cx="9" cy="11.4" rx="7" ry="3.2" style={{ fill: 'var(--gtm-well)' }} />
              <ellipse cx="9" cy="10.8" rx="5.2" ry="2.1" style={{ fill: water ? 'var(--gtm-well-water)' : 'var(--gtm-well-dry)' }} />
              <path d={water ? 'M6.4 10.4 Q7.6 9.6 8.8 10.4' : 'M6.2 10.2 L8 11.2 L9.6 10.1 L11.6 11'}
                style={{ fill: 'none', stroke: water ? '#E0F2FE' : '#2A2017', strokeWidth: 1, strokeLinecap: 'round' }} />
            </svg>
          </span>
          {slots.map((s, k) => {
            const kind = kinds[k] ?? kinds[0]
            const lv = Math.max(1, topLv - k)
            return (
              <span key={k} className="gtm-abs" style={{ left: s.left, top: s.top, width: BS, height: BS }}>
                <Building kind={kind} color={KIND_COLOR[kind]} level={lv} lit={houseLit} late={false} ready={false} night size={BS}
                  label={`${BUILDING_NAMES[kind]}, уровень ${lv}${houseLit ? ', свет горит' : ', без света'}`} />
              </span>
            )
          })}
          {/* тепло: смена открыта — дым из трубы */}
          {heat && SMOKE.map(([x, y, d], k) => (
            <span key={k} className="gtm-abs gtm-smoke" style={{ left: r1(x - d / 2), top: r1(y), width: d, height: d, animationDelay: `${(k * 0.8 + index * 0.13).toFixed(2)}s` }} />
          ))}
          {/* пожары = просрочки */}
          {Array.from({ length: Math.min(2, p.late) }).map((_, k) => (
            <span key={k} className="gtm-abs" style={{ left: r1(FP[k][0] - 7), top: r1(FP[k][1] - 17), width: 14, height: 18 }}>
              <span className="gtm-abs" style={{ left: -10, top: -4, width: 34, height: 28, borderRadius: '50%', background: 'radial-gradient(closest-side, var(--gtm-fire-glow), transparent)' }} />
              <span className="gtm-abs gtm-fire" style={{ left: 0, top: 0, width: 14, height: 18, animationDelay: `${(k * 0.3 + index * 0.11).toFixed(2)}s` }}>
                <svg width="14" height="18" viewBox="0 0 14 18" style={{ display: 'block' }}><path d={FLAME_OUT} fill="#FB923C" /><path d={FLAME_IN} fill="#FDE047" /></svg>
              </span>
            </span>
          ))}
          {!away && (
            <span className="gtm-abs" style={{ left: ISLE.npc.l, top: ISLE.npc.t, opacity: dimNpc ? 0.45 : 1 }}>
              <Npc look={p.look} size={NS} bob={!dimNpc} act={presence === 'working' && heat} delay={delay} label={p.name} />
            </span>
          )}
          {/* сад: без переработок — зелёный, больше 45 ч — сухой */}
          {GARDEN.map(([x, y, s], k) => (
            <span key={k} className="gtm-garden" style={{
              left: r1(x - s / 2), top: r1(y - s / 2), width: s, height: s,
              background: garden ? 'var(--gtm-tree)' : 'var(--gtm-dry)',
              boxShadow: `inset 2px 2px 0 ${garden ? 'var(--gtm-tree-top)' : 'var(--gtm-dry-top)'}, 0 2px 0 var(--gtm-tree-shadow)`,
            }} />
          ))}
          {away && (
            <>
              <span className="gtm-dimmer" />
              <span className="gtm-abs" style={{ left: ISLE.bag.l, top: ISLE.bag.t, width: 20, height: 18 }}>
                <svg width="20" height="18" viewBox="0 0 20 18" style={{ display: 'block' }}>
                  <path d="M7 4 V2.2 a1 1 0 0 1 1 -1 h4 a1 1 0 0 1 1 1 V4" style={{ fill: 'none', stroke: '#5B4636', strokeWidth: 1.6 }} />
                  <rect x="1.5" y="4" width="17" height="12" rx="2.2" fill="#C08A3E" />
                  <path d="M5.5 4 V16 M14.5 4 V16" style={{ stroke: '#8A5A22', strokeWidth: 1.4 }} />
                  <ellipse cx="10" cy="17.4" rx="8" ry="1.4" fill="#000000" opacity="0.3" />
                </svg>
              </span>
            </>
          )}
          {!away && <span className="gtm-pres" style={{ left: ISLE.pres.l, top: ISLE.pres.t }}><PresenceDot presence={presence} size={8} /></span>}
          {mood === 'late' && c?.lateMin != null && (
            <span className="gtm-bubble" style={{ left: ISLE.bubX }}><Ico d={ICON.clock} size={12} w={2.6} />+{c.lateMin} мин</span>
          )}
          {!garden && u.weekHours != null && (
            <span className="gtm-hours" style={{ left: ISLE.hours.l, top: ISLE.hours.t }}>{u.weekHours} ч</span>
          )}
        </span>
        {e && !away && (
          <span className="gtm-battery" aria-hidden="true"><EnergyBattery value={e.value} level={e.level} size={12} /></span>
        )}
        {tags.length > 0 && (
          <span className="gtm-tags" aria-hidden="true">
            {tags.map(t => (
              <span key={t.text} className="gtm-tag" style={{ background: t.bg, color: t.fg }}><Ico d={t.d} size={12} w={2.4} />{t.text}</span>
            ))}
          </span>
        )}
      </button>

      <div className="gtm-cb">
        <div className="gtm-r1">
          <h3 title={p.name}><span className="gtm-name">{p.name}</span></h3>
          <span className="gtm-lvl">ур. {L}</span>
          <span style={{ flex: 1 }} />
          <span className="gtm-stk"
            title={p.streak > 0 ? `Серия ${p.streak} ${plural(p.streak, 'день', 'дня', 'дней')} без просрочек` : `Серия прервалась, лучшая — ${p.bestStreak} ${plural(p.bestStreak, 'день', 'дня', 'дней')}`}
            style={{ background: p.streak > 0 ? 'var(--gtm-lvl-bg)' : 'var(--gtm-card-2)', color: p.streak > 0 ? 'var(--gtm-gold-text)' : 'var(--gtm-muted)' }}>
            <Ico d={ICON.flame} size={13} fill />{p.streak > 0 ? `серия ${p.streak} дн.` : `лучшая ${p.bestStreak}`}
          </span>
        </div>

        {/* где сейчас по «Сменам»: на работе / перерыв / дома */}
        <div className="gtm-line" title={c?.statusText || undefined}>
          <PresenceDot presence={presence} word />
          <span className="gtm-txt" style={{ color: mood === 'late' ? 'var(--gtm-late)' : 'var(--gtm-text)' }}>
            {c?.statusText ? `· ${c.statusText}` : '· смены сегодня нет'}
          </span>
        </div>

        {e && (
          <div className="gtm-energy" data-level={e.level}>
            <span className="gtm-energy-top">
              <EnergyBattery value={e.value} level={e.level} size={12} />
              <b style={{ color: ENERGY_COLOR[e.level]?.text }}>Энергия — {ENERGY_COLOR[e.level]?.word ?? 'средне'}</b>
            </span>
            {e.reasons.length > 0 && (
              <span className="gtm-line"><span className="gtm-txt" style={{ color: 'var(--gtm-muted)' }} title={e.reasons.join(' · ')}>{cap(e.reasons.join(' · '))}</span></span>
            )}
            {e.level === 'low' && e.advice && <span className="gtm-advice">Совет: {e.advice}</span>}
          </div>
        )}

        {over && !e?.reasons.some(r => r.includes('при норме')) && (
          <div className="gtm-line" style={{ color: 'var(--gtm-late)' }}><Ico d={ICON.flame} size={13} fill /><span className="gtm-txt">Перегрузка: {overText(p)}</span></div>
        )}

        {items.length > 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span className="gtm-line" style={{ color: items.length >= 3 ? 'var(--gtm-late)' : 'var(--gtm-gold-text)', fontWeight: 600 }}>
              <Ico d={ICON.layers} size={13} />Работает в {items.length} {plural(items.length, 'бизнесе', 'бизнесах', 'бизнесах')}
            </span>
            <span className="gtm-alloc" role="img" aria-label={`Распределение по бизнесам: ${items.map((a, i) => `${a.name} ${pct[i]}%`).join(', ')}`}>
              {items.map((a, i) => <i key={a.townId} style={{ width: `${pct[i]}%`, background: a.color }} />)}
            </span>
          </div>
        )}

        <details className="gtm-det">
          <summary>Подробнее<Ico d={ICON.chevDown} size={14} className="gtm-chev" /></summary>
          <div className="gtm-det-body">
            <div className="gtm-line">
              <span className="gtm-txt" style={{ flex: 'none', maxWidth: '46%', fontWeight: 600 }} title="Звание по уровню">{p.level.title}</span>
              <span className="gtm-bar" role="img" aria-label={`Уровень ${L}: ${p.level.into} из ${p.level.need} опыта до уровня ${L + 1}`}>
                <i style={{ background: 'var(--gtm-gold)', transform: `scaleX(${Math.max(0, Math.min(100, p.level.pct)) / 100})` }} />
              </span>
              <span aria-hidden="true" style={{ flex: 'none', color: 'var(--gtm-muted)', fontVariantNumeric: 'tabular-nums' }}>{p.level.into} / {p.level.need}</span>
            </div>
            <dl className="gtm-stats">
              <div>
                <dt>Неделя</dt>
                <dd>
                  <b>+{p.weekXp}</b>
                  <Ico d={tr === 'up' ? ICON.up : tr === 'down' ? ICON.down : ICON.flat} size={13} w={2.8} style={{ stroke: tr === 'up' ? 'var(--gtm-ok)' : 'var(--gtm-muted)' }} />
                  <span style={{ color: 'var(--gtm-muted)' }}>было {p.lastWeekXp}</span>
                  <span className="gtm-sr">{tr === 'up' ? 'больше прошлой недели' : tr === 'down' ? 'меньше прошлой недели' : 'как прошлая неделя'}</span>
                </dd>
              </div>
              <div><dt>В срок</dt><dd><b>{p.onTimePct == null ? '—' : `${p.onTimePct}%`}</b></dd></div>
              <div><dt>KPI</dt><dd><b style={{ color: kpi == null ? 'var(--gtm-muted)' : kpi >= 85 ? 'var(--gtm-ok)' : kpi < 70 ? 'var(--gtm-late)' : 'var(--gtm-text)' }}>{kpi == null ? 'нет' : `${kpi}%`}</b></dd></div>
              <div><dt>Просрочки</dt><dd><b style={{ color: p.late ? 'var(--gtm-late)' : 'var(--gtm-ok)' }}>{p.late || 'нет'}</b></dd></div>
            </dl>
            {p.salary && (
              <>
                <span className="gtm-line" style={{ fontWeight: 600 }}><Ico d={ICON.wallet} size={13} style={{ stroke: 'var(--gtm-muted)' }} />Зарплата · {monthWord(p.salary.ym)}</span>
                <dl className="gtm-sal">
                  <dt>Оклад</dt><dd>{money(p.salary.salary)}</dd>
                  <dt>Бонус</dt><dd>{money(p.salary.bonus)}</dd>
                  <dt>Штрафы</dt><dd style={{ color: p.salary.fine ? 'var(--gtm-late)' : undefined }}>{money(p.salary.fine)}</dd>
                  <dt>Аванс</dt><dd>{money(p.salary.advance)}</dd>
                  <dt>Выплачено</dt><dd>{money(p.salary.paid)}</dd>
                  <dt style={{ color: 'var(--gtm-text)', fontWeight: 600 }}>К выплате</dt><dd style={{ fontWeight: 700, color: 'var(--gtm-gold-text)' }}>{money(p.salary.toPay)}</dd>
                </dl>
                <p className="gtm-note">Видите только вы и {p.name}. Цифры — из «Финансов», игра зарплату не меняет.</p>
              </>
            )}
            {lateBits && <span className="gtm-line" style={{ color: 'var(--gtm-muted)' }}><Ico d={ICON.cal} size={13} /><span className="gtm-txt" title={lateBits}>{lateBits}</span></span>}
            <ul className="gtm-legend" aria-label="Коммуналка дома">
              <UtilItem on={u.ai} d={ICON.bulb} label="Свет" what="ИИ-помощник" />
              <UtilItem on={u.tg} d={ICON.drop} label="Вода" what="Telegram" />
              <UtilItem on={u.shift} d={ICON.heat} label="Тепло" what="смена открыта" />
              <UtilItem on={u.rest} d={ICON.leaf} label="Сад" what="без переработок" />
            </ul>
            {e && e.reasons.length > 0 && (
              <p className="gtm-note">Энергия {e.value}%: {e.reasons.join(', ')}.{e.advice ? ` Совет: ${e.advice}.` : ''}</p>
            )}
            {items.length > 0 && (
              <ul className="gtm-legend" aria-label="Бизнесы за неделю">
                {items.map((a, i) => (
                  <li key={a.townId}><i style={{ background: a.color }} />{a.name} {pct[i]}%<span style={{ color: 'var(--gtm-muted)' }}>· {a.tasks} {plural(a.tasks, 'задача', 'задачи', 'задач')}</span></li>
                ))}
              </ul>
            )}
          </div>
        </details>

        <button type="button" className="gtm-btn" onClick={ev => pick(ev.currentTarget)} aria-label={`Открыть: ${p.name} — похвалить, 1:1, задачи`}>
          Открыть<Ico d={ICON.chev} size={12} w={2.6} />
        </button>
      </div>
    </li>
  )
})

function UtilItem({ on, d, label, what }: { on: boolean | null; d: string; label: string; what: string }) {
  const color = on == null ? 'var(--gtm-muted)' : on ? 'var(--gtm-ok)' : 'var(--gtm-late)'
  return (
    <li title={`${label}: ${what}${on == null ? ' — не сегодня' : on ? ' — есть' : ' — нет'}`} style={{ color }}>
      <Ico d={d} size={13} w={2.4} />{label}{on === false ? ': нет' : on == null ? ' —' : ''}
    </li>
  )
}

// ─── ходы руководителя (всё из данных; действия — в окне человека) ───────────
type Group = 'energy' | 'help' | 'load' | 'praise' | 'late' | 'util'
interface Move {
  key: string
  group: Group
  prio: number
  person?: Person
  icon?: { d: string; color: string; bg: string }
  text: string
  /** Ход человека — кнопка открывает его окно (onPick); ход коммуналки — ссылка в CRM. */
  link?: { to: string; label: string }
  main?: { title: string; text: string; gain: string; btn: string; d: string }
}
const GROUPS: { key: Group; title: string; d: string; color: string }[] = [
  { key: 'energy', title: 'Энергия на нуле', d: ICON.battery, color: 'var(--gtm-red)' },
  { key: 'help', title: 'Кому помочь', d: ICON.help, color: 'var(--gtm-late)' },
  { key: 'load', title: 'Кого загрузить', d: ICON.person, color: 'var(--gtm-ok)' },
  { key: 'praise', title: 'Кого похвалить', d: ICON.star, color: 'var(--gtm-gold-text)' },
  { key: 'late', title: 'Опоздали сегодня', d: ICON.clock, color: 'var(--gtm-late)' },
  { key: 'util', title: 'Коммуналка домов', d: ICON.house, color: 'var(--gtm-work)' },
]

function buildMoves(view: TeamView, isFree: (p: Person) => boolean, isLow: (p: Person) => boolean): Move[] {
  const people = view.people
  const moves: Move[] = []
  const days = (n: number) => `${n} ${plural(n, 'день', 'дня', 'дней')}`

  // Энергия — главное (владелец 04.12.2026): сначала «на нуле», по возрастанию заряда.
  people.filter(p => p.energy && (isLow(p) || isOver(p)))
    .sort((a, b) => a.energy!.value - b.energy!.value)
    .forEach((p, i) => {
      const e = p.energy!
      const low = isLow(p)
      const why = e.reasons.length ? e.reasons.join(', ') : 'нагрузка выше нормы'
      moves.push({
        key: `energy:${p.id}`, group: 'energy', prio: low ? (i === 0 ? 0 : 2 + i) : 30 + i, person: p,
        text: `энергия ${e.value}% — ${e.advice ?? why}`,
        main: low ? { title: `Энергия на нуле: ${p.name}, ${e.value}%`, text: cap(e.advice ? `${why}. Совет: ${e.advice}` : why), gain: 'Снимете лишнее — батарейка зарядится, просрочек станет меньше', btn: 'Разгрузить', d: ICON.layers } : undefined,
      })
    })

  // Кому помочь: просрочки и прерванные серии.
  people.filter(p => p.late > 0 || (p.streak === 0 && p.bestStreak > 0))
    .sort((a, b) => (b.late - a.late) || ((a.trend === 'down' ? 0 : 1) - (b.trend === 'down' ? 0 : 1)))
    .forEach((p, i) => {
      const reason = [
        p.late > 0 ? `${p.late} ${plural(p.late, 'просрочка', 'просрочки', 'просрочек')}` : null,
        p.trend === 'down' ? 'неделя хуже прошлой' : p.streak === 0 && p.bestStreak > 0 ? `серия прервалась, лучшая — ${days(p.bestStreak)}` : null,
      ].filter(Boolean).join(', ')
      moves.push({
        key: `help:${p.id}`, group: 'help', prio: i === 0 ? 0.5 : 4 + i, person: p, text: `${reason} — 1:1?`,
        main: { title: `1:1 — ${p.name}`, text: cap(reason), gain: '+20 опыта, когда проведёте встречу', btn: 'Назначить 1:1', d: ICON.cal },
      })
    })

  // Кого загрузить: свободные.
  people.filter(isFree).forEach(p => {
    const w = byG(p.gender, 'свободен', 'свободна')
    moves.push({
      key: `load:${p.id}`, group: 'load', prio: 1, person: p, text: `${w} — задач нет`,
      main: { title: `Дайте задачу: ${p.name}`, text: `${cap(w)}, открытых задач нет.`, gain: 'Город оживёт, а перегруженным станет легче', btn: 'Дать задачу', d: ICON.person },
    })
  })

  // Кого похвалить: рост к себе и длинные серии, без просрочек.
  people.filter(p => p.late === 0 && !isFree(p) && (p.streak >= 7 || p.weekXp > p.lastWeekXp))
    .sort((a, b) => (b.streak - a.streak) || ((b.weekXp - b.lastWeekXp) - (a.weekXp - a.lastWeekXp)))
    .slice(0, 3)
    .forEach((p, k) => {
      const text = p.streak >= 7 ? `серия ${days(p.streak)}, +${p.weekXp} за неделю` : `+${p.weekXp} за неделю — на ${p.weekXp - p.lastWeekXp} больше прошлой`
      moves.push({
        key: `praise:${p.id}`, group: 'praise', prio: k === 0 ? 3 : 12 + k, person: p, text,
        main: { title: `Похвалите: ${p.name}`, text: cap(text), gain: 'В городе появится памятная звезда', btn: 'Похвалить', d: ICON.star },
      })
    })

  // Опоздали сегодня — данные «Смен»; штраф решает основатель, игра не штрафует.
  people.filter(p => p.crm?.mood === 'late')
    .sort((a, b) => (b.crm?.lateMin ?? 0) - (a.crm?.lateMin ?? 0))
    .forEach(p => {
      const c = p.crm!
      const text = [
        `${byG(p.gender, 'опоздал', 'опоздала')}${c.lateMin != null ? ` на ${c.lateMin} мин` : ''}`,
        `${c.lateMonth} ${plural(c.lateMonth, 'опоздание', 'опоздания', 'опозданий')} в месяце`,
        c.lateNotice ? byG(p.gender, 'предупредил заранее', 'предупредила заранее') : null,
        c.kpiPct != null ? `KPI ${c.kpiPct}%` : null,
      ].filter(Boolean).join(', ')
      moves.push({ key: `late:${p.id}`, group: 'late', prio: 90, person: p, text })
    })

  // Коммуналка домов: свет = ИИ, вода = Telegram, сад = без переработок.
  const U = view.utilities
  if (U?.noLight?.length) {
    const n = U.noLight.length
    moves.push({
      key: 'util:light', group: 'util', prio: 2, icon: { d: ICON.bulb, color: 'var(--gtm-gold-text)', bg: 'var(--gtm-lvl-bg)' },
      text: `${n} ${plural(n, 'дом', 'дома', 'домов')} без света — нет ИИ-помощника: ${U.noLight.join(', ')}`,
      link: { to: '/employee-access', label: 'Дать доступ к ИИ' },
      main: { title: `Включите свет в ${n} ${plural(n, 'доме', 'домах', 'домах')}`, text: `Нет ИИ-помощника: ${U.noLight.join(', ')}`, gain: 'Начнут пользоваться ИИ — дом загорится', btn: 'Дать доступ к ИИ', d: ICON.bulb },
    })
  }
  if (U?.noWater?.length) {
    moves.push({
      key: 'util:water', group: 'util', prio: 10, icon: { d: ICON.drop, color: 'var(--gtm-work)', bg: 'var(--gtm-work-soft)' },
      text: `Без воды: ${U.noWater.join(', ')} — не привязан Telegram к боту CRM`, link: { to: '/employees', label: 'Сотрудники' },
    })
  }
  if (U?.noGarden?.length) {
    moves.push({
      key: 'util:garden', group: 'util', prio: 11, icon: { d: ICON.leaf, color: 'var(--gtm-ok)', bg: 'var(--gtm-ok-soft)' },
      text: `Переработки больше 45 ч за неделю: ${U.noGarden.join(', ')} — разгрузить`, link: { to: '/tasks', label: 'Задачи' },
    })
  }
  return moves
}

function Moves({ data, isFree, isLow, onPick }: {
  data: TeamView
  isFree: (p: Person) => boolean
  isLow: (p: Person) => boolean
  onPick: TeamDesignViewProps['onPick']
}) {
  const moves = useMemo(() => buildMoves(data, isFree, isLow), [data, isFree, isLow])
  const main = useMemo(() => moves.filter(m => m.main).sort((a, b) => a.prio - b.prio)[0] ?? null, [moves])
  const open = useCallback((m: Move, el: HTMLElement) => { if (m.person) onPick('person', m.person.id, el) }, [onPick])
  const gTitle = (g: Group) => GROUPS.find(x => x.key === g)?.title.toLowerCase() ?? ''

  return (
    <section className="gtm-panel" aria-labelledby="gtm-moves-h">
      <div className="gtm-ph"><h2 id="gtm-moves-h">Ходы руководителя</h2><span>{moves.length ? `${moves.length} ${plural(moves.length, 'ход', 'хода', 'ходов')}` : ''}</span></div>
      <div style={{ paddingBottom: 10 }}>
        {main?.main ? (
          <div className="gtm-main">
            <span className="gtm-label"><Ico d={ICON.star} size={13} fill className="gtm-shine" />Главный ход · {gTitle(main.group)}</span>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <Avatar move={main} size={46} />
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <b style={{ fontSize: 14, lineHeight: '19px', fontWeight: 600 }}>{main.main.title}</b>
                <span style={{ fontSize: 12, lineHeight: '16px', color: 'var(--gtm-muted)' }}>{main.main.text}</span>
              </span>
            </div>
            <span style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12, lineHeight: '16px', fontWeight: 600 }}>
              <Ico d={ICON.up} size={14} w={2.6} style={{ stroke: 'var(--gtm-ok)', marginTop: 1 }} />{main.main.gain}
            </span>
            {main.person
              ? <button type="button" className="gtm-cta" onClick={ev => open(main, ev.currentTarget)}><Ico d={main.main.d} size={16} w={2.4} />{main.main.btn}</button>
              : main.link && <Link to={main.link.to} className="gtm-cta"><Ico d={main.main.d} size={16} w={2.4} />{main.main.btn}</Link>}
          </div>
        ) : (
          <p className="gtm-alldone">Все главные ходы недели сделаны</p>
        )}
        {GROUPS.map(g => {
          const all = moves.filter(m => m.group === g.key)
          const rows = all.filter(m => m.key !== main?.key)
          if (!rows.length) return null
          return (
            <div key={g.key}>
              <h3 className="gtm-gh" style={{ color: g.color }}>
                <Ico d={g.d} size={14} w={2.3} /><span style={{ flex: 1 }}>{g.title}</span><span className="gtm-cnt">{all.length}</span>
              </h3>
              <ul className="gtm-rows">
                {rows.map(m => (
                  <li key={m.key} className="gtm-row">
                    <Avatar move={m} size={38} />
                    <div className="gtm-rowbody">
                      <span className="gtm-rowtext">{m.person && <b>{m.person.name}: </b>}{m.text}</span>
                      {m.person
                        ? <button type="button" className="gtm-act" onClick={ev => open(m, ev.currentTarget)} aria-label={`Открыть: ${m.person.name}`}>Открыть<Ico d={ICON.chev} size={12} w={2.6} /></button>
                        : m.link && <Link to={m.link.to} className="gtm-act">{m.link.label}<Ico d={ICON.chev} size={12} w={2.6} /></Link>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Avatar({ move, size }: { move: Move; size: number }) {
  if (move.person) {
    return (
      <span className="gtm-ava" aria-hidden="true" style={{ width: Math.round(size * 0.84), height: size }}>
        <Npc look={move.person.look} size={Math.round(size * 0.8)} label={move.person.name} />
      </span>
    )
  }
  const ic = move.icon ?? { d: ICON.info, color: 'var(--gtm-muted)', bg: 'var(--gtm-card-2)' }
  return (
    <span className="gtm-ava" data-icon="true" aria-hidden="true" style={{ width: Math.round(size * 0.84), height: size, background: ic.bg, color: ic.color }}>
      <Ico d={ic.d} size={17} />
    </span>
  )
}

// ─── «Подробнее» внизу: неделя команды, рост к себе, Цитадель ───────────────
function TeamMore({ data }: { data: TeamView }) {
  const people = data.people
  const upN = people.filter(p => p.trend === 'up').length
  const helpN = people.filter(p => p.late > 0).length
  const xpW = people.reduce((s, p) => s + p.weekXp, 0)
  const xpL = people.reduce((s, p) => s + p.lastWeekXp, 0)
  const dXp = xpW - xpL
  const growth = people.filter(p => p.weekXp > p.lastWeekXp)
    .sort((a, b) => (b.weekXp - b.lastWeekXp) - (a.weekXp - a.lastWeekXp))
    .slice(0, 3)
  const c = data.citadel
  const stats: { v: ReactNode; label: string; d: string; color: string; bg: string; extra?: string }[] = [
    { v: people.length, label: plural(people.length, 'человек', 'человека', 'человек'), d: ICON.team, color: 'var(--gtm-accent-text)', bg: 'var(--gtm-card-2)' },
    { v: upN, label: 'растут', d: ICON.trend, color: 'var(--gtm-ok)', bg: 'var(--gtm-ok-soft)' },
    { v: helpN, label: 'нужна помощь', d: ICON.help, color: 'var(--gtm-late)', bg: 'var(--gtm-late-soft)' },
    { v: xpW, label: 'опыта за неделю', d: ICON.xp, color: 'var(--gtm-gold-text)', bg: 'var(--gtm-lvl-bg)', extra: `${dXp >= 0 ? '+' : '−'}${Math.abs(dXp)} к прошлой` },
  ]
  return (
    <details className="gtm-more">
      <summary>Подробнее <small>неделя команды, рост к себе, Цитадель</small><Ico d={ICON.chevDown} size={16} className="gtm-chev" /></summary>
      <div className="gtm-more-body">
        <section className="gtm-panel" aria-labelledby="gtm-week-h">
          <div className="gtm-ph"><h2 id="gtm-week-h">Команда за неделю</h2></div>
          <ul className="gtm-sum" style={{ padding: '10px 12px 12px' }}>
            {stats.map(s => (
              <li key={s.label}>
                <span className="gtm-ico" style={{ background: s.bg, color: s.color }}><Ico d={s.d} size={15} /></span>
                <b>{s.v}</b><small>{s.label}</small>
                {s.extra && <small style={{ fontWeight: 700, color: dXp >= 0 ? 'var(--gtm-ok)' : 'var(--gtm-muted)' }}>{s.extra}</small>}
              </li>
            ))}
          </ul>
        </section>

        {growth.length > 0 && (
          <section className="gtm-panel" aria-labelledby="gtm-grow-h">
            <div className="gtm-ph"><h2 id="gtm-grow-h">Рост недели — к себе</h2><span>к своей прошлой неделе</span></div>
            <ul className="gtm-grow">
              {growth.map((p, k) => (
                <li key={p.id} aria-label={`${p.name}: +${p.weekXp - p.lastWeekXp} опыта к своей прошлой неделе (${p.weekXp} против ${p.lastWeekXp})`}>
                  <span aria-hidden="true" style={{ height: 36, display: 'flex', alignItems: 'flex-end' }}>
                    <Npc look={p.look} size={34} bob delay={`${(k * 0.4).toFixed(1)}s`} label={p.name} />
                  </span>
                  <b style={{ fontSize: 13, lineHeight: '17px', fontWeight: 600, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</b>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 16, lineHeight: '20px', fontWeight: 700, color: 'var(--gtm-ok)' }}>
                    <Ico d={ICON.up} size={13} w={2.8} />+{p.weekXp - p.lastWeekXp}
                  </span>
                  <span style={{ fontSize: 12, lineHeight: '15px', color: 'var(--gtm-muted)', whiteSpace: 'nowrap' }}>{p.weekXp} против {p.lastWeekXp}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {c && (
          <section className="gtm-panel" aria-labelledby="gtm-cit-h" style={{ borderColor: 'var(--gtm-gold-line)', background: 'linear-gradient(90deg, var(--gtm-gold-soft), transparent 75%), var(--gtm-panel)' }}>
            <div className="gtm-ph"><h2 id="gtm-cit-h">Цитадель</h2></div>
            <div className="gtm-pad">
              <span className="gtm-label"><Ico d={ICON.castle} size={13} />{c.title} · ур. {c.level} «{c.name}»</span>
              {c.nextLevel != null && (
                <span>Дальше — ур. {c.nextLevel} «{c.nextName}»{c.bottleneck ? `, узкое место: ${c.bottleneck.toLowerCase()}` : ''}.</span>
              )}
              {c.etaText && <span style={{ fontSize: 12, color: 'var(--gtm-muted)' }}>{c.etaText}</span>}
              <Link to="/game/city" className="gtm-act" style={{ marginTop: 2 }}>Главный город<Ico d={ICON.chev} size={12} w={2.6} /></Link>
            </div>
          </section>
        )}
      </div>
    </details>
  )
}

/** memo: экран перерисовывается только при новых данных или onPick (передавайте его через useCallback). */
export default memo(TeamDesignView)
