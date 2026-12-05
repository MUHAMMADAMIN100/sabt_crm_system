// «Бизнесы» — форматы «Схема» и «Список» (04.12.2026, владелец: «чтобы чётче было понятно всё»).
// Схема — 1:1 по макету владельца Main.dc.html: сетка карточек бизнесов; сверху мини-доска
// этапов (та же раскладка, что у доски бизнеса, — town/TownSchema.boardLayout), ниже —
// название и описание, «в работе / просрочено», команда (NPC с точкой статуса по «Сменам»,
// только имена) и строка «Больше всего просрочено». Карточка ведёт в город бизнеса.
// На телефоне — одна колонка (как Mobile.dc.html по ширине). «Новый бизнес» из макета не
// рисуем: создавать бизнесы в CRM пока нельзя.
// Список: по строке на бизнес — % плана, движение, внимание, команда (только имена), сколько
// из команды сейчас на работе (по «Сменам»). На телефоне — карточки, без прокрутки вбок.
// v3 (05.12.2026, п.12): в мини-доске правки нет — кнопка «Править схему» ведёт в город бизнеса,
// формат «Схема», режим правки (?edit=schema). Там этап = дом в городе, связь = дорога.
// v3.1: «Схема» — обзор всех бизнесов при входе: у карточки ещё движение (стрелка и слово, текст
// сервера — в подсказке) и внимание основателя (кольцо); у WeBrand — доля задач, отданная проектам.
import { useMemo, useRef, type CSSProperties } from 'react'
import { Pencil } from 'lucide-react'
import GameLink from '@/lib/game/GameLink'
import { tip } from '@/lib/game/tips'
import Npc from '@/components/game/Npc'
import PresenceDot from '@/components/game/PresenceDot'
import type { WorldView } from '@/types/game'
import { AttentionRing, MOMENTUM, attentionWarn } from './town/portfolioUi'
import {
  BOARD_W, BoardEdges, boardLayout, firstName, goalText, readBoardPos, shapeBody, useWidth, type BoardLayout, type BoardNode,
} from './town/TownSchema'
import type { TownCalc, WorldCalc } from './town/townCalc'
import { num, plural, townTeamIds } from './town/townLib'
import './town/schema.css'

type Member = WorldView['team'][number]

const stageOf = (T: TownCalc) => (T.t.kind === 'agency' ? 'основной' : T.t.stage || 'проект')

/** Команда бизнеса — townTeamIds (как в формате «Город»); у WeBrand без задач недели — по ролям. */
function teamOf(world: WorldView, T: TownCalc): Member[] {
  const pf = (world.portfolio ?? []).find(p => p.townId === T.t.id)
  const ids = townTeamIds(T.t, pf?.team.map(p => p.userId), world.team)
  return ids.map(id => world.team.find(m => m.id === id)).filter((m): m is Member => !!m)
}

const PREVIEW_H = 244

/** Фигура мини-доски — как shapes в Main.dc.html (крупные шрифты, толстые линии: доска в 0.31). */
function MiniShape({ n, goal }: { n: BoardNode; goal: string }) {
  const x = n.calc
  if (!x) {
    return (
      <div className="c-note" data-tip={goal} style={{ position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h }}>
        <div style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', ...shapeBody('note', 0, true) }} />
        {/* v3.1 (тест): длинная цель — с начала, обрезка многоточием по строкам; целиком — в подсказке */}
        <div style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', padding: '14px 16px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', overflow: 'hidden' }}>
          <span style={{ fontSize: 22, lineHeight: 1.2, fontWeight: 600, color: 'var(--t)', overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 4, overflow: 'hidden' }}>{goal}</span>
        </div>
      </div>
    )
  }
  const center = n.kind !== 'rect'
  return (
    <div className={`c-${n.color}`} style={{ position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h }}>
      <div style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', ...shapeBody(n.kind, x.pct, true) }} />
      {n.kind === 'circle' && <div style={{ position: 'absolute', inset: 9, borderRadius: '50%', background: 'linear-gradient(var(--f), var(--f)), var(--canvas)' }} />}
      <div style={{
        position: 'absolute', inset: 0, boxSizing: 'border-box', padding: n.kind === 'rect' ? '14px 16px' : n.kind === 'circle' ? '0 18px' : '0 24%',
        display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: center ? 'center' : 'flex-start', textAlign: center ? 'center' : 'left', gap: 4,
      }}>
        <span style={{ fontSize: 22, lineHeight: 1.2, fontWeight: 600, color: 'var(--t)' }}>{x.b.name}</span>
        <b style={{ fontSize: 44, lineHeight: 1.05, fontWeight: 700, color: 'var(--text)' }}>{num(x.b.fact)} / {num(x.b.plan)}</b>
      </div>
      {x.lateN > 0 && <span style={{ position: 'absolute', top: -18, right: -14, width: 36, height: 36, borderRadius: '50%', background: 'var(--late)' }} />}
    </div>
  )
}

/** Карточка бизнеса — article из Main.dc.html. */
function BizCard({ world, calc, T, invested = null }: { world: WorldView; calc: WorldCalc; T: TownCalc; invested?: number | null }) {
  // этапы — там же, где человек поставил их на доске бизнеса (readBoardPos)
  const L: BoardLayout = useMemo(() => boardLayout(T, [3, 5], readBoardPos(T.t.id)), [T])
  const box = useRef<HTMLElement>(null)
  const w = useWidth(box)
  // мини-доска в 0.31, как в макете; уже — уменьшаем, чтобы влезла целиком
  const s = Math.min(0.31, w > 0 ? (w - 16) / Math.max(BOARD_W, L.W) : 0.31, (PREVIEW_H - 16) / L.H)
  const team = teamOf(world, T)
  const workers = new Map(calc.workers.map(x => [x.id, x]))
  const free = team.filter(m => workers.get(m.id)?.free).length
  const over = team.filter(m => (workers.get(m.id)?.hours ?? 0) > 4 * calc.H).length
  const crewText = [
    `${team.length} ${plural(team.length, 'человек', 'человека', 'человек')}`,
    free ? `${free} ${plural(free, 'свободен', 'свободны', 'свободны')}` : '',
    over ? `${over} ${plural(over, 'перегружен', 'перегружены', 'перегружены')}` : '',
  ].filter(Boolean).join(', ')
  const hot = [...T.buildings].sort((a, b) => b.lateN - a.lateN)[0]
  const href = `/game/town/${T.t.id}`
  const goal = goalText(T.t)
  const pf = (world.portfolio ?? []).find(p => p.townId === T.t.id) ?? null
  const mom = pf ? (MOMENTUM[pf.momentum.dir] ?? MOMENTUM.flat) : null
  return (
    <article ref={box} className="flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)]">
      <GameLink to={href} aria-label={`Открыть доску: ${T.t.name}`}
        className="gs-preview gs-canvas gs-canvas-sm relative block overflow-hidden border-b border-[var(--line)]" style={{ height: PREVIEW_H }}>
        <div aria-hidden className="gs-mini"
          style={{ position: 'absolute', left: '50%', top: '50%', width: L.W, height: L.H, transform: `translate(-50%, -50%) scale(${s})`, transformOrigin: 'center', '--gs-s': String(s) } as CSSProperties}>
          <BoardEdges L={L} idPrefix={`gm-${T.t.id}`} stroke={4} marker={20} />
          {L.nodes.map(n => <MiniShape key={n.id} n={n} goal={goal} />)}
        </div>
      </GameLink>
      <div className="flex flex-1 flex-col gap-3" style={{ padding: '18px 20px 20px' }}>
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="m-0 text-lg font-semibold leading-[26px]">
              <GameLink to={href} className="text-[var(--text)] no-underline hover:underline">{T.t.name}</GameLink>
            </h2>
            <p className="m-0 text-[13px] leading-[18px] text-[var(--muted)]">{[T.t.sub, stageOf(T)].filter(Boolean).join(' · ')}</p>
          </div>
          <GameLink to={`${href}?edit=schema`} aria-label={`Править схему: ${T.t.name}`}
            {...tip(['Править схему', 'Добавить этап, соединить, переименовать. В городе всё появится само.'])}
            className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line)] px-2.5 text-[13px] font-semibold text-[var(--accent-text)] no-underline hover:bg-[var(--card-2)] lg:h-9">
            <Pencil size={15} aria-hidden /><span className="hidden sm:inline">Править</span>
          </GameLink>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-2 w-2 rounded-full bg-[var(--work)]" />в работе <b className="font-semibold text-[var(--text)]">{T.jobs}</b></span>
          <span className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-2 w-2 rounded-sm bg-[var(--late)]" />просрочено <b className="font-semibold text-[var(--late)]">{T.late}</b></span>
          <span className="inline-flex items-center gap-1.5">план <b className="font-semibold tabular-nums text-[var(--text)]">{T.planPct}%</b></span>
        </div>
        {(pf || invested != null) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] leading-[18px]">
            {pf && mom && (
              <span tabIndex={0} className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--card-2)] px-2 font-semibold" style={{ color: mom.color }}
                {...tip(['Движение', pf.momentum.text])}>
                <mom.Icon size={15} aria-hidden />{mom.word}<span className="sr-only">: {pf.momentum.text}</span>
              </span>
            )}
            {pf && (
              <span tabIndex={0} className="inline-flex items-center gap-1.5 text-[var(--muted)]"
                {...tip(['Ваше внимание', pf.attention.text])}>
                <AttentionRing a={pf.attention} size={28} />
                <span style={{ color: attentionWarn(pf.attention) ? 'var(--gold-text)' : undefined }}>внимание</span>
              </span>
            )}
            {invested != null && (
              <span tabIndex={0} className="text-[var(--muted)]" {...tip(['Проектам', 'Доля задач команды за неделю, отданная проектам.'])}>
                проектам <b className="font-semibold tabular-nums text-[var(--text)]">{invested}%</b>
              </span>
            )}
          </div>
        )}
        <div className="flex items-end gap-3">
          {team.length > 0 && (
            <span className="flex flex-none items-end">
              {team.slice(0, 6).map(m => (
                <span key={m.id} data-tip={firstName(m.name)} className="relative flex" style={{ marginRight: -6 }}>
                  <Npc look={m.look} size={40} label={firstName(m.name)} />
                  <span className="absolute bottom-0.5 right-0.5 leading-[0]"><PresenceDot presence={m.presence} text={m.statusText} size={8} /></span>
                </span>
              ))}
            </span>
          )}
          <span className="min-w-0 pb-1 text-xs leading-4 text-[var(--muted)]">
            {team.length ? <>{crewText}<span className="sr-only">: {team.map(m => firstName(m.name)).join(', ')}</span></> : 'Команды пока нет'}
          </span>
        </div>
        {hot && hot.lateN > 0 && (
          <GameLink to={href} className="flex min-h-[40px] items-center gap-2.5 rounded-[10px] border border-[var(--late-line)] bg-[var(--late-bg)] px-3 py-2 text-[13px] leading-[18px] text-[var(--text)] no-underline">
            <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: 'var(--late)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            </svg>
            <span>Больше всего просрочено: <b className="font-semibold">{hot.b.name} — {hot.lateN}</b></span>
          </GameLink>
        )}
      </div>
    </article>
  )
}

export function WorldSchema({ world, calc, invested = null }: { world: WorldView; calc: WorldCalc; invested?: number | null }) {
  // доля «проектам» — одна на всё агентство: только у первой его карточки
  const agencyId = calc.towns.find(T => T.t.kind === 'agency')?.t.id ?? null
  return (
    <div aria-label="Схема: все бизнесы" role="list" className="gs-board grid gap-5"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(400px, 100%), 1fr))' }}>
      {calc.towns.map(T => (
        <div key={T.t.id} role="listitem" className="flex min-w-0">
          <BizCard world={world} calc={calc} T={T} invested={T.t.id === agencyId ? invested : null} />
        </div>
      ))}
      {calc.towns.length === 0 && <p className="m-0 text-sm text-[var(--muted)]">Бизнесов пока нет.</p>}
    </div>
  )
}

function rowData(world: WorldView, T: TownCalc) {
  const pf = (world.portfolio ?? []).find(p => p.townId === T.t.id) ?? null
  const team = teamOf(world, T)
  const mom = pf ? (MOMENTUM[pf.momentum.dir] ?? MOMENTUM.flat) : null
  return {
    pf, team, mom,
    attention: pf ? `${Math.round(pf.attention.share)}% из ${Math.round(pf.attention.target)}%` : '—',
    names: team.map(m => firstName(m.name)).join(', '),
    working: team.filter(m => m.presence === 'working').length,
  }
}

export function WorldList({ world, calc }: { world: WorldView; calc: WorldCalc }) {
  const rows = calc.towns.map(T => ({ T, ...rowData(world, T) }))
  return (
    <>
      {/* телефон: карточки */}
      <ul aria-label="Список бизнесов" className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
        {rows.map(r => (
          <li key={r.T.t.id} className="flex flex-col gap-1.5 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3 text-[13px] leading-[18px]">
            <span className="flex items-center gap-2">
              <i aria-hidden className="inline-block h-2.5 w-2.5 flex-none rounded-full" style={{ background: r.T.t.color }} />
              <GameLink to={`/game/town/${r.T.t.id}`} className="min-w-0 truncate font-semibold underline-offset-2 hover:underline">{r.T.t.name}</GameLink>
              <b className="ml-auto tabular-nums">{r.T.planPct}%</b>
            </span>
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-[var(--muted)]">Движение</dt>
              <dd className="m-0 font-semibold" style={{ color: r.mom?.color }}>{r.mom?.word ?? '—'}</dd>
              <dt className="text-[var(--muted)]">Внимание</dt>
              <dd className="m-0">{r.attention}</dd>
              <dt className="text-[var(--muted)]">Команда</dt>
              <dd className="m-0 break-words">{r.names || '—'}</dd>
              <dt className="text-[var(--muted)]">На работе</dt>
              <dd className="m-0">{r.team.length ? `${r.working} из ${r.team.length}` : '—'}</dd>
            </dl>
          </li>
        ))}
      </ul>
      {/* компьютер: таблица */}
      <div className="hidden overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)] md:block">
        <table className="w-full table-fixed border-collapse text-[13px] leading-[18px]">
          <caption className="sr-only">Бизнесы: план, движение, внимание, команда и кто сейчас на работе</caption>
          <thead>
            <tr className="bg-[var(--card-2)] text-left text-xs text-[var(--muted)]">
              <th scope="col" className="w-[24%] px-3 py-2 font-semibold">Бизнес</th>
              <th scope="col" className="w-[9%] px-2 py-2 text-right font-semibold">План</th>
              <th scope="col" className="w-[14%] px-2 py-2 font-semibold">Движение</th>
              <th scope="col" className="w-[13%] px-2 py-2 font-semibold">Внимание</th>
              <th scope="col" className="px-2 py-2 font-semibold">Команда</th>
              <th scope="col" className="w-[11%] px-3 py-2 text-right font-semibold">На работе</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.T.t.id} className="border-t border-[var(--line)] align-top">
                <td className="px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <i aria-hidden className="inline-block h-2.5 w-2.5 flex-none rounded-full" style={{ background: r.T.t.color }} />
                    <GameLink to={`/game/town/${r.T.t.id}`} className="min-w-0 truncate font-semibold underline-offset-2 hover:underline">{r.T.t.name}</GameLink>
                  </span>
                </td>
                <td className="px-2 py-2 text-right font-bold tabular-nums">{r.T.planPct}%</td>
                <td className="px-2 py-2 font-semibold" style={{ color: r.mom?.color }}>{r.mom?.word ?? '—'}</td>
                <td className="px-2 py-2 tabular-nums">{r.attention}</td>
                <td className="px-2 py-2 break-words">{r.names || <span className="text-[var(--muted)]">—</span>}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.team.length ? `${r.working} из ${r.team.length}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
