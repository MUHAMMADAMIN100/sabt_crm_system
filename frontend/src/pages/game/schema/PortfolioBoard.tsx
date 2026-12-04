// «Схема всех проектов» (05.12.2026, владелец: «чтобы схемы удобные были, чтобы цифры показывались
// и чтобы я видел, что в целом по моим проектам творится; когда зашёл — все мои проекты сразу видны,
// какое развитие есть, какого нет»).
//
// Одна доска: каждый бизнес — горизонтальная дорожка. Слева — цвет, название (→ город), стадия,
// общий % плана, движение (растёт / стоит N дн.), команда, заявки на решение. Справа — этапы
// в порядке дорог: крупная цифра «сделано/план» (или «ур. N»), полоса и цвет состояния; этап с
// нулём — пунктирный «не начато». Нет движения больше 7 дней — мягкая оранжевая метка.
// Сверху одна строка: «Растут N · стоят N · заявок N». Денег нет нигде, пояснения — в title.
// Доску двигают прокруткой и перетаскиванием мышью; на узком контейнере (телефон) дорожки
// становятся карточками, этапы листаются свайпом.
// Полный экран: проп fullscreen или обёртка GameStage (класс g-stage-full у предка) — доска
// встаёт на всю высоту и прокручивается внутри.
import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react'
import { ArrowRight, PauseCircle, TrendingDown, TrendingUp } from 'lucide-react'
import type { FactRequest, Job, PortfolioTown, Town, TownBuilding, WorldView } from '@/types/game'
import { chainOrder } from '../town/TownSchema'
import { num, plural } from '../town/townLib'
import './portfolio-board.css'

export interface PortfolioBoardProps {
  data: WorldView
  onOpenTown: (townId: string) => void
  onOpenStage: (townId: string, buildingId: string) => void
  className?: string
  /** Доска в полноэкранной обёртке: на всю высоту, прокрутка внутри. */
  fullscreen?: boolean
}

/** Нет движения дольше — оранжевая метка. */
const IDLE_DAYS = 7

type StageState = 'empty' | 'done' | 'late' | 'work' | 'idle'

const STATE_WORD: Record<StageState, string> = {
  empty: 'не начато',
  done: 'план выполнен',
  late: 'есть просрочка',
  work: 'в работе',
  idle: 'без задач',
}

interface StageRow {
  b: TownBuilding
  level: boolean
  pct: number
  state: StageState
  jobs: number
  late: number
  pending: number
}

interface LaneRow {
  t: Town & { jobs: Job[] }
  pct: number
  stages: StageRow[]
  m: PortfolioTown['momentum'] | null
  /** null — движение неизвестно (нет в портфеле). */
  moving: boolean | null
  idleLong: boolean
  team: { id: string; name: string }[]
  requests: FactRequest[]
}

const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU')
const isPending = (r: FactRequest) => (r.status ?? 'pending') === 'pending'

function stageState(fact: number, plan: number, jobs: number, late: number): StageState {
  if (fact <= 0) return 'empty'
  if (plan > 0 && fact >= plan) return 'done'
  if (late > 0) return 'late'
  if (jobs > 0) return 'work'
  return 'idle'
}

function buildLanes(data: WorldView): LaneRow[] {
  const pending = (data.requests ?? []).filter(isPending)
  const people = new Map((data.team ?? []).map(p => [p.id, p.name]))
  return (data.towns ?? []).map(t => {
    const order = chainOrder(t)
    const byId = new Map(t.buildings.map(b => [b.id, b]))
    const jobs = t.jobs ?? []
    const reqs = pending.filter(r => r.townId === t.id)
    const stages: StageRow[] = order.map(id => byId.get(id)).filter((b): b is TownBuilding => !!b).map(b => {
      const fact = num(b.fact), plan = num(b.plan)
      const mine = jobs.filter(j => j.b === b.id)
      const late = mine.filter(j => j.late).length
      return {
        b,
        level: b.mode === 'level',
        pct: plan > 0 ? Math.min(1, Math.max(0, fact / plan)) : 0,
        state: stageState(fact, plan, mine.length, late),
        jobs: mine.length,
        late,
        pending: reqs.filter(r => r.buildingId === b.id).length,
      }
    })
    const pf = (data.portfolio ?? []).find(p => p.townId === t.id) ?? null
    const m = pf?.momentum ?? null
    const idleDays = m ? num(m.daysIdle) : 0
    const moving = m ? m.dir !== 'stopped' && idleDays < IDLE_DAYS : null
    const teamIds = pf?.team.length ? [...pf.team].sort((a, b) => b.share - a.share).map(p => p.userId) : (t.team ?? [])
    const team = teamIds.map(id => ({ id, name: pf?.team.find(p => p.userId === id)?.name ?? people.get(id) ?? '' })).filter(p => p.name)
    return {
      t,
      pct: Math.round(stages.reduce((s, x) => s + x.pct, 0) / Math.max(1, stages.length) * 100),
      stages,
      m,
      moving,
      idleLong: !!m && idleDays > IDLE_DAYS,
      team,
      requests: reqs,
    }
  })
}

/** Перетаскивание доски мышью (касание листает само). Сдвинули больше 5 px — клик не срабатывает. */
function useDragPan(ref: RefObject<HTMLDivElement>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let down = false, moved = false, id = -1, sx = 0, sy = 0, sl = 0, st = 0
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      down = true; moved = false; id = e.pointerId
      sx = e.clientX; sy = e.clientY; sl = el.scrollLeft; st = el.scrollTop
    }
    const onMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== id) return
      const dx = e.clientX - sx, dy = e.clientY - sy
      if (!moved) {
        if (Math.hypot(dx, dy) < 5) return
        moved = true
        el.classList.add('pb-drag')
        try { el.setPointerCapture(id) } catch { /* нет захвата — тянем без него */ }
      }
      el.scrollLeft = sl - dx
      el.scrollTop = st - dy
    }
    const onUp = () => {
      if (!down) return
      down = false
      el.classList.remove('pb-drag')
      try { el.releasePointerCapture(id) } catch { /* уже отпущен */ }
    }
    const onClick = (e: MouseEvent) => {
      if (!moved) return
      moved = false
      e.preventDefault()
      e.stopPropagation()
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('click', onClick, true)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('click', onClick, true)
    }
  }, [ref])
}

function Momentum({ L }: { L: LaneRow }) {
  const m = L.m
  if (!m) return <span className="pb-chip" title="Движение пока не посчитано">—</span>
  const days = num(m.daysIdle)
  const weeks = `За неделю сделано ${fmt(num(m.doneWeek))}, на прошлой — ${fmt(num(m.doneLastWeek))}.`
  if (!L.moving) {
    return (
      <span className={`pb-chip pb-chip-stop${L.idleLong ? ' pb-chip-idle' : ''}`}
        title={`${m.text}. ${weeks}${L.idleLong ? ` Нет движения больше ${IDLE_DAYS} дней.` : ''}`}>
        <PauseCircle size={13} aria-hidden />стоит{days > 0 ? ` ${days} дн.` : ''}
      </span>
    )
  }
  const Icon = m.dir === 'up' ? TrendingUp : m.dir === 'down' ? TrendingDown : ArrowRight
  return (
    <span className={`pb-chip pb-chip-go${m.dir === 'down' ? ' pb-chip-slow' : ''}`} title={`${m.text}. ${weeks}`}>
      <Icon size={13} aria-hidden />{m.dir === 'down' ? 'медленнее' : 'растёт'}
    </span>
  )
}

const AVA = ['#60A5FA', '#A78BFA', '#2DD4BF', '#4ADE80', '#FBBF24', '#FB7185']
const avaColor = (id: string) => AVA[Array.from(id).reduce((s, c) => s + c.charCodeAt(0), 0) % AVA.length]

function Team({ team }: { team: LaneRow['team'] }) {
  if (!team.length) return <span className="pb-team-none" title="В команде пока никого">нет команды</span>
  const shown = team.slice(0, 4)
  const names = team.map(p => p.name).join(', ')
  return (
    <span className="pb-team" title={`Команда: ${names}`} aria-label={`Команда: ${names}`}>
      {shown.map(p => (
        <span key={p.id} className="pb-ava" style={{ background: avaColor(p.id) }} aria-hidden>{p.name.trim().charAt(0).toUpperCase()}</span>
      ))}
      {team.length > shown.length && <span className="pb-ava pb-ava-more" aria-hidden>+{team.length - shown.length}</span>}
    </span>
  )
}

function stageTitle(s: StageRow): string {
  const { b } = s
  const fact = fmt(num(b.fact)), plan = fmt(num(b.plan))
  const head = s.level
    ? `${b.name}: уровень ${fact}${num(b.plan) > 0 ? ` из ${plan}` : ''}`
    : `${b.name}: сделано ${fact} из ${plan}${b.unit ? ` ${b.unit}` : ''}`
  const parts = [head, `${Math.round(s.pct * 100)}% плана`, STATE_WORD[s.state]]
  if (s.jobs) parts.push(`задач в работе: ${s.jobs}${s.late ? `, просрочено: ${s.late}` : ''}`)
  if (s.pending) parts.push(`ждут решения: ${s.pending} ${plural(s.pending, 'заявка', 'заявки', 'заявок')}`)
  return `${parts.join(' · ')}. Нажмите — открыть этап в схеме.`
}

function Stage({ s, townId, onOpen }: { s: StageRow; townId: string; onOpen: PortfolioBoardProps['onOpenStage'] }) {
  const { b } = s
  const title = stageTitle(s)
  const label = s.level
    ? `${b.name}: уровень ${fmt(num(b.fact))}${num(b.plan) > 0 ? ` из ${fmt(num(b.plan))}` : ''}, ${STATE_WORD[s.state]}`
    : `${b.name}: ${fmt(num(b.fact))} из ${fmt(num(b.plan))}, ${STATE_WORD[s.state]}`
  return (
    <button type="button" className={`pb-stage pb-st-${s.state}`} style={{ '--pb-c': b.color || '#94A3B8' } as CSSProperties}
      title={title} aria-label={label} onClick={() => onOpen(townId, b.id)}>
      <span className="pb-stage-name">{b.name}</span>
      {s.state === 'empty' ? (
        <>
          <span className="pb-stage-empty">не начато</span>
          <span className="pb-stage-sub">{s.level ? (num(b.plan) > 0 ? `цель ур. ${fmt(num(b.plan))}` : 'уровень 0') : `план ${fmt(num(b.plan))}`}{s.jobs ? ' · в работе' : ''}</span>
        </>
      ) : (
        <>
          <span className="pb-stage-num">
            {s.level
              ? <><b>ур. {fmt(num(b.fact))}</b>{num(b.plan) > 0 && <small>/{fmt(num(b.plan))}</small>}</>
              : <><b>{fmt(num(b.fact))}</b><small>/{fmt(num(b.plan))}</small></>}
          </span>
          <span className="pb-bar" aria-hidden><span style={{ transform: `scaleX(${s.pct})` }} /></span>
          <span className="pb-stage-sub">{Math.round(s.pct * 100)}% · {STATE_WORD[s.state]}</span>
        </>
      )}
      {s.pending > 0 && <span className="pb-stage-req" aria-hidden>{s.pending}</span>}
    </button>
  )
}

function Lane({ L, i, onOpenTown, onOpenStage }: { L: LaneRow; i: number } & Pick<PortfolioBoardProps, 'onOpenTown' | 'onOpenStage'>) {
  const { t } = L
  const stage = t.kind === 'agency' ? 'основной' : t.stage || 'проект'
  const req = L.requests.length
  return (
    <li className={`pb-lane${L.idleLong ? ' pb-lane-idle' : ''}`} style={{ '--pb-town': t.color || '#94A3B8', '--pb-i': i } as CSSProperties}>
      <div className="pb-head">
        <div className="pb-head-top">
          <span className="pb-dot" aria-hidden />
          <button type="button" className="pb-name" title="Открыть город бизнеса" onClick={() => onOpenTown(t.id)}>{t.name}</button>
          <span className="pb-pct" title="Общий % плана: среднее по этапам, каждый этап не больше 100%">{L.pct}%</span>
        </div>
        <div className="pb-head-meta">
          <span className="pb-stagename" title="Стадия бизнеса">{stage}</span>
          <Momentum L={L} />
          {req > 0 && (
            <span className="pb-chip pb-chip-req" title={`Ждут решения: ${L.requests.map(r => r.title || r.buildingName || r.userName).filter(Boolean).join('; ')}`}>
              {req} {plural(req, 'заявка', 'заявки', 'заявок')}
            </span>
          )}
        </div>
        <Team team={L.team} />
      </div>
      <ol className="pb-chain" aria-label={`Этапы: ${t.name}`}>
        {L.stages.length === 0 && (
          <li className="pb-chain-item">
            <button type="button" className="pb-stage pb-st-empty pb-stage-none" title="Этапов нет — откройте бизнес и добавьте этапы" onClick={() => onOpenTown(t.id)}>
              <span className="pb-stage-empty">этапов нет</span>
              <span className="pb-stage-sub">открыть бизнес</span>
            </button>
          </li>
        )}
        {L.stages.map((s, k) => (
          <li key={s.b.id} className="pb-chain-item">
            {k > 0 && <span className={`pb-link${s.state === 'empty' ? ' pb-link-off' : ''}`} aria-hidden />}
            <Stage s={s} townId={t.id} onOpen={onOpenStage} />
          </li>
        ))}
      </ol>
    </li>
  )
}

export default function PortfolioBoard({ data, onOpenTown, onOpenStage, className, fullscreen }: PortfolioBoardProps) {
  const lanes = useMemo(() => buildLanes(data), [data])
  const view = useRef<HTMLDivElement>(null)
  useDragPan(view)
  const growing = lanes.filter(L => L.moving === true).length
  const standing = lanes.filter(L => L.moving === false).length
  const requests = (data.requests ?? []).filter(isPending).length
  return (
    <section className={['pb', fullscreen ? 'pb-full' : '', className ?? ''].filter(Boolean).join(' ')} aria-label="Все проекты">
      <p className="pb-sum" data-testid="pb-summary">
        <span title="Есть движение за последние 7 дней: задачи или новые цифры">Растут <b>{growing}</b></span>
        <span aria-hidden>·</span>
        <span title="Нет движения: ни задач, ни новых цифр">стоят <b className={standing ? 'pb-sum-warn' : ''}>{standing}</b></span>
        <span aria-hidden>·</span>
        <span title="Заявки команды, которые ждут вашего решения">заявок <b className={requests ? 'pb-sum-req' : ''}>{requests}</b></span>
      </p>
      <div ref={view} className="pb-view" tabIndex={0} aria-label="Доска бизнесов: прокрутка или перетаскивание">
        {lanes.length === 0
          ? <p className="pb-none">Бизнесов пока нет</p>
          : (
            <ul className="pb-lanes">
              {lanes.map((L, i) => <Lane key={L.t.id} L={L} i={i} onOpenTown={onOpenTown} onOpenStage={onOpenStage} />)}
            </ul>
          )}
      </div>
    </section>
  )
}
