// «Бизнесы» /game/world (04.12.2026, docs/GAME_SPEC.md §1, §5) — только основателю.
// Главный экран основателя «сверху» (поправка владельца 04.12.2026: «Samad, Sabt, Namo —
// проекты; WeBrand — основной, приносит деньги. Главная задача — чтобы моё внимание
// уделялось всем проектам, я явно видел сверху, куда всё двигается и как, и лучше управлял
// командой и её энергией»).
//
// v3.1 (05.12.2026, владелец: «сразу видеть все проекты с цифрами и движением»; «под картой ничего»):
// при входе — «Схема», обзор всех бизнесов (WorldViews.WorldSchema: мини-доска этапов с цифрами,
// движение, внимание, команда). Над и под сценой ничего: кто на работе, несохранённые правки,
// «Заявки» и колокольчик «Куда смотреть» — в actions GameStage (в оболочке игры — в её панели).
// Прежнее «Подробнее» (внимание, помощь, улучшения, свободные) убрано: это есть в обзоре,
// в колокольчике и на карте. Только имена людей.
//
// «Город» — экран по одобренному макету World.dc.html один в один (design/world, 04.12.2026):
// полоса «Мои бизнесы» со счётчиками, карта (столица с районами и Цитаделью,
// острова, мосты, паром; своё перемещение и зум — usePanZoom внутри вида), панель «Выбранный
// бизнес».
// Нажатие по острову или району выбирает бизнес в панели; по объекту — маленькое окно над ним
// (GamePopover, как в городе бизнеса); двойной щелчок и кнопки панели — вход в город.
import { Suspense, lazy, useCallback, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ChevronRight, Pencil } from 'lucide-react'
import PresenceDot, { presenceSummary } from '@/components/game/PresenceDot'
import GameStage, { useStageFormat, type StageFormat } from '@/components/game/GameStage'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameHud, { useInGameShell } from '@/components/game/GameHud'
import { SHEET_PEEK, useMedia } from '@/components/game/StageSide'
import type { GameAssignBody } from '@/services/game.api'
import type { AssignDraft } from './town/AssignDialog'
import { WorldList, WorldSchema } from './WorldViews'
import { GameTabs, errorText, tip } from './gameUi'
import { MovesBell, MovesStrip, useMoves, type Move, type MoveAction } from './MovesBell'
import { RequestsButton } from './RequestsInbox'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { gameApi, gameKeys } from '@/services/game.api'
import type { CityView, WorldView } from '@/types/game'
import Npc from '@/components/game/Npc'
import { GameError, GameSkeleton } from './founderKit'
import { calcWorld } from './town/townCalc'
import { num, townShortName } from './town/townLib'
import { ScaleBar, useGameNavigate } from './town/townUi'
import { useTownDraft } from './town/draftStore'
import WorldDesignView, { CAPITAL_ID, parseBuildingKey, type PickKind } from './design/world/WorldDesignView'
import './town/town.css'

// Окно «Закрепить» нужно только по кнопке «Дать задачу» — грузим по требованию.
const AssignDialog = lazy(() => import('./town/AssignDialog'))

/** Форматы сцены: «Схема / Город / Список». По умолчанию — «Схема»: обзор всех бизнесов сразу при
 *  входе (v3.1, владелец: «сразу видеть все проекты с цифрами и движением»). Ключ новый — прежний
 *  выбор «Город» не мешает увидеть обзор; дальше выбор человека снова запоминается. */
const FORMATS: StageFormat[] = ['schema', 'city', 'list']
const FORMAT_KEY = 'world-v31'

export default function WorldPage() {
  const user = useAuthStore(s => s.user)
  const allowed = canSeeCeo(user)
  const q = useQuery({ queryKey: gameKeys.world, queryFn: gameApi.world, enabled: allowed })
  // Цитадель и ресурсы клана — из главного города; без них карта всё равно работает.
  const city = useQuery({ queryKey: gameKeys.city, queryFn: gameApi.city, enabled: allowed })

  if (!allowed) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="page-title">Карта бизнесов — для основателя</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400">
            {user?.impersonator
              ? 'Под чужой учёткой она не открывается. Вернитесь в свой аккаунт.'
              : 'Карту бизнесов видит только основатель.'}
          </p>
          <Link to={user?.impersonator ? '/' : '/game/city'} className="btn-secondary mt-2 min-h-[44px]">
            {user?.impersonator ? 'На главную' : 'Открыть главный город'}
          </Link>
        </section>
      </div>
    )
  }
  if (q.isLoading) {
    return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4"><GameSkeleton blocks={[120, 560, 180]} /></div>
  }
  if (q.isError || !q.data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <GameError error={q.error} fallback="Не удалось загрузить карту бизнесов." onRetry={() => q.refetch()} />
      </div>
    )
  }
  return <WorldScreen world={q.data} city={city.data ?? null} />
}

type Member = WorldView['team'][number]

/** Куда ведёт ход: город бизнеса или нужные люди на странице команды (как в кабинете основателя). */
export function moveHref(m: Move): string {
  if (m.kind === 'energy') return '/game/team?show=lowEnergy'
  if (m.kind === 'free') return '/game/team?show=free'
  if (m.kind === 'overdue' && m.userId) return '/game/team?show=help'
  if (m.townId) return `/game/town/${m.townId}`
  if (m.userId) return '/game/team'
  return '/game/world'
}


/** Что нажали на карте «Города»: остров/район (town), здание ('townId:buildingId') или человека. */
interface WorldPick { kind: PickKind; id: string }

const POP_BTN = 'inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white lg:h-9'

function WorldScreen({ world, city }: { world: WorldView; city: CityView | null }) {
  const calc = useMemo(() => calcWorld(world.team, world.towns), [world])
  const byTown = useMemo(() => new Map(calc.towns.map(t => [t.t.id, t])), [calc])
  const port = useMemo(() => new Map((world.portfolio ?? []).map(p => [p.townId, p])), [world.portfolio])
  // Столица — агентство (WeBrand) с районами; остальные бизнесы — проекты.
  const { capitalBrand, capitalIds } = useMemo(() => {
    const agency = world.towns.filter(t => t.kind === 'agency')
    const brand = agency[0] ? (agency[0].brand || agency[0].name) : null
    const cap = brand ? agency.filter(t => (t.brand || t.name) === brand) : []
    return { capitalBrand: brand, capitalIds: cap.map(t => t.id) }
  }, [world.towns])
  const hasDraft = useTownDraft(st => st.draft !== null)
  // Формат вида: по умолчанию «Схема» — обзор всех бизнесов; сохранённый выбор человека — важнее.
  const [format, setFormat] = useStageFormat(FORMAT_KEY, FORMATS, 'schema')
  const shell = useInGameShell()
  const phone = useMedia('(max-width: 767px)')
  // Кто где по «Сменам» — одной строкой, без основателя.
  const staff = useMemo(() => world.team.filter(m => m.role !== 'founder'), [world.team])

  // «Дать задачу» из хода: окно «Закрепить» с этим бизнесом (здание без людей → не хватает рук → первое).
  const qc = useQueryClient()
  const [assign, setAssign] = useState<AssignDraft | null>(null)
  const assignM = useMutation({
    mutationFn: (body: GameAssignBody) => gameApi.assign(body),
    onSuccess: data => {
      qc.setQueryData(gameKeys.world, data)
      void qc.invalidateQueries({ queryKey: ['tasks'] })
      setAssign(null)
      toast.success('Задача создана — она уже в «Задачах» у сотрудника')
    },
    onError: e => { toast.error(errorText(e, 'Не удалось закрепить. Задача не создана.')) },
  })
  const giveTask = (townId: string, userId: string | null) => {
    const T = byTown.get(townId)
    const x = T && (T.buildings.find(b => b.state === 'idle') ?? T.buildings.find(b => b.state === 'short') ?? T.buildings[0])
    if (!x) return
    const who = userId && world.team.some(m => m.id === userId) ? userId : null
    setAssign({ townId, buildingId: x.b.id, userId: who, title: x.b.name, amount: '', unit: 'h', units: '' })
  }

  // ---- «Город» (WorldDesignView): выбранный бизнес, окно над объектом, вход в город ----
  // null — столица целиком, как в макете.
  const [sel, setSel] = useState<string | null>(null)
  const { pop, toggle: togglePop, close: closePop } = useGamePopover<WorldPick>()
  const onPick = useCallback((kind: PickKind, id: string, el: HTMLElement) => togglePop(el, { kind, id }), [togglePop])
  const go = useGameNavigate()
  const openTown = useCallback((id: string) => go(id === CAPITAL_ID ? '/game/city' : `/game/town/${id}`), [go])

  const label = (id: string) => {
    const t = byTown.get(id)?.t
    return t ? townShortName(t) : id
  }

  // «Куда смотреть» — колокольчик с числом (п.13); выбор видов и режима — у человека в браузере.
  const movesS = useMoves(world.moves ?? [])
  const moveAction = (m: Move): MoveAction => ({
    href: moveHref(m),
    color: m.townId ? world.towns.find(t => t.id === m.townId)?.color : undefined,
    canGive: m.kind !== 'energy' && !!m.townId && (byTown.get(m.townId)?.buildings.length ?? 0) > 0,
  })
  const invested = Math.round(Number(world.investedShare) || 0)

  // ---- окно над объектом карты (GamePopover, как в городе бизнеса): коротко, 3–4 строки ----
  const popData = pop?.data ?? null
  let popLabel = ''
  let popBody: ReactNode = null
  if (popData?.kind === 'building') {
    const { townId, buildingId } = parseBuildingKey(popData.id)
    const T = byTown.get(townId)
    const x = T?.buildings.find(b => b.b.id === buildingId)
    if (T && x) {
      const fact = num(x.b.fact), plan = num(x.b.plan)
      const pct = Math.round(Number(x.pct) || 0)
      const people = Array.from(new Set(x.jobs.map(j => j.job.npc)))
        .map(id => world.team.find(m => m.id === id)).filter((m): m is Member => !!m)
      popLabel = `Здание «${x.b.name}», ${label(townId)}: сделано ${fact} из ${plan}`
      popBody = (
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{x.b.name}</b>
            <span className="flex-none text-xs text-[var(--muted)]">{label(townId)} · ур. {num(x.b.level) || 1}</span>
          </div>
          <span className="text-[13px] leading-[18px]">
            сделано <b className="font-semibold tabular-nums">{fact}</b> из <b className="font-semibold tabular-nums">{plan}</b>{x.b.unit ? ` ${x.b.unit}` : ''}
            <span className="text-[var(--muted)]"> · {pct}%</span>
          </span>
          <ScaleBar pct={pct} color={x.b.color} />
          <span className="text-xs leading-4" style={{ color: x.lateN ? 'var(--late)' : 'var(--muted)' }}>
            {x.etaText}{x.lateN ? ` · просрочено ${x.lateN}` : ''}
          </span>
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)]">
            {people.length
              ? people.map(m => <span key={m.id} className="inline-flex items-center gap-1"><PresenceDot presence={m.presence} size={7} /><span className="text-[var(--text)]">{m.name}</span></span>)
              : 'Никто не закреплён'}
          </span>
          <button type="button" onClick={() => { closePop(); openTown(townId) }} className={POP_BTN}>
            Открыть город<ChevronRight size={15} aria-hidden />
          </button>
        </div>
      )
    }
  } else if (popData?.kind === 'town') {
    const id = popData.id
    if (id === CAPITAL_ID) {
      const name = capitalBrand ?? 'Столица'
      const cit = city?.citadel ?? null
      popLabel = `${name}, столица`
      popBody = (
        <div className="flex flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{name}</b>
            <span className="inline-flex h-5 flex-none items-center rounded-[5px] border border-[var(--gold-text)] px-[7px] text-xs font-semibold text-[var(--gold-text)]">столица</span>
          </div>
          {capitalIds.length > 0 && <span className="text-[13px] leading-[18px]">Районы: {capitalIds.map(label).join(' и ')}</span>}
          {cit && <span className="text-xs leading-4 text-[var(--muted)]">Цитадель «{cit.title}», ур. {cit.level}</span>}
          <button type="button" onClick={() => { closePop(); openTown(CAPITAL_ID) }} className={POP_BTN}>
            Главный город<ChevronRight size={15} aria-hidden />
          </button>
        </div>
      )
    } else {
      const T = byTown.get(id)
      if (T) {
        const district = capitalIds.includes(id)
        const name = district ? label(id) : (T.t.brand || T.t.name)
        const pf = port.get(id) ?? null
        popLabel = `${name}: ${district ? 'район' : T.t.stage || 'бизнес'}`
        popBody = (
          <div className="flex flex-col gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <i aria-hidden className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: T.t.color }} />
              <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{name}</b>
              <span className="flex-none text-xs text-[var(--muted)]">{district ? 'район' : T.t.stage || 'бизнес'}</span>
            </div>
            <span className="text-[13px] leading-[18px]">
              <span {...tip('level.house')}>ур. {T.level}</span> · <span {...tip('plan')}>план {T.planPct}%</span>
              {T.late > 0 && <b className="font-semibold text-[var(--late)]" {...tip('map.late')}> · просрочено {T.late}</b>}
            </span>
            {pf && <span className="text-xs leading-4 text-[var(--muted)]">{pf.momentum.text}</span>}
            <button type="button" onClick={() => { closePop(); openTown(id) }} className={POP_BTN}>
              Войти в город<ChevronRight size={15} aria-hidden />
            </button>
          </div>
        )
      }
    }
  } else if (popData?.kind === 'npc') {
    const m = world.team.find(x => x.id === popData.id)
    if (m) {
      const wk = calc.workers.find(w => w.id === m.id) ?? null
      const j0 = wk?.jobs[0] ?? null
      const energy = (world.portfolio ?? []).flatMap(p => p.team).find(p => p.userId === m.id)?.energy ?? null
      popLabel = `${m.name}${j0 ? ': ' + j0.job.title : ''}`
      popBody = (
        <div className="flex flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-[var(--card-2)]"><Npc look={m.look} size={30} /></span>
            <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{m.name}</b>
            <PresenceDot presence={m.presence} word />
          </div>
          {m.statusText && <span className="text-xs leading-4 text-[var(--muted)]">{m.statusText}</span>}
          <span className="text-[13px] leading-[18px]">
            {j0 ? (
              <>
                {j0.job.title} · {label(j0.townId)} · {j0.finishText === 'сейчас' ? 'закончит сейчас' : `закончит через ${j0.finishText} — ${j0.finishDay}`}
                {j0.job.late && <b className="text-[var(--late)]"> · просрочено</b>}
              </>
            ) : 'Задач на зданиях нет'}
          </span>
          {(wk || energy != null) && (
            <span className="text-xs leading-4 text-[var(--muted)]">
              {wk ? `Очередь: ${wk.queueText}` : ''}{wk && energy != null ? ' · ' : ''}{energy != null ? `энергия ${energy}%` : ''}
            </span>
          )}
          <Link to="/game/team" onClick={closePop} className="self-start text-[13px] font-semibold text-[var(--accent-text)] underline underline-offset-2">Команда</Link>
        </div>
      )
    }
  }

  // Над картой — только вкладки CRM-режима (в оболочке игры их нет); всё остальное — поверх сцены:
  // кто на работе и несохранённые правки — чипы в actions, «Куда смотреть» строкой — слоем снизу.
  const chip = 'inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[13px] font-semibold lg:h-9'
  // В оболочке игры actions уходят порталом в её панель — вне .gm: обёртка .gm без своей коробки
  // (display: contents) даёт им цвета игры.
  const actions = (
    <span className="gm contents">
      {/* на телефоне панель узкая — кто на работе виден на карте и в обзоре */}
      {staff.length > 0 && !phone && (
        <span tabIndex={0} className={`${chip} border-[var(--line)] bg-[var(--card)] text-[var(--text)]`}
          aria-label={presenceSummary(staff)} {...tip(['Кто на работе', `${presenceSummary(staff)}. По «Сменам», без основателя.`])}>
          <PresenceDot presence="working" />
          <span className="tabular-nums">{staff.filter(m => m.presence === 'working').length}</span>
        </span>
      )}
      {hasDraft && (
        <span tabIndex={0} role="status" className={`${chip} border-[var(--gold-line)] bg-[var(--gold-soft)] text-[var(--gold-text)]`}
          aria-label="Есть несохранённые правки карты города"
          {...tip(['Правки не сохранены', 'Откройте город и нажмите «Сохранить изменения».'])}>
          <Pencil size={15} aria-hidden />
        </span>
      )}
      <RequestsButton requests={world.requests ?? []} />
      <MovesBell s={movesS} action={moveAction} onGive={m => { if (m.townId) giveTask(m.townId, m.userId) }} />
    </span>
  )

  return (
    <div className={shell ? 'gm flex min-h-0 w-full flex-1 flex-col' : 'gm mx-auto flex w-full max-w-7xl flex-col gap-3'}>
      {!shell && <GameTabs />}
      {format !== 'city' && <h1 className="sr-only">Мои бизнесы</h1>}
      <GameStage title="Бизнесы" formats={FORMATS} format={format} onFormat={f => { closePop(); setFormat(f) }}
        className={shell ? 'min-h-0 flex-1' : undefined} actions={actions}>
        <div className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${format === 'city' ? '' : 'gap-3'}`}>
          {format !== 'city' && <MovesStrip s={movesS} action={moveAction} />}
          {format === 'schema' && <WorldSchema world={world} calc={calc} invested={invested} />}
          {format === 'list' && <WorldList world={world} calc={calc} />}
          {/* «Город» — макет World целиком: полоса, карта со своим перемещением и зумом, панель. */}
          {format === 'city' && (
            <WorldDesignView data={world} city={city} selectedTownId={sel} onSelectTown={setSel} onPick={onPick} onOpenTown={openTown} />
          )}
          {/* «Куда смотреть» строкой (если человек выбрал этот вид в колокольчике): на карте — слоем снизу,
              не под картой; в обзоре и списке — первой строкой. */}
          {format === 'city' && (
            <GameHud bottom={<MovesStrip s={movesS} action={moveAction} className="w-[min(560px,100%)] shadow-[0_10px_28px_rgba(0,0,0,.35)]" />}
              style={phone ? ({ '--game-hud-pb': `${SHEET_PEEK + 8}px` } as CSSProperties) : undefined} />
          )}
        </div>
      </GameStage>

      {assign && (
        <Suspense fallback={null}>
          <AssignDialog
            draft={assign}
            world={world}
            towns={world.towns}
            calc={calc}
            busy={assignM.isPending}
            onChange={setAssign}
            onClose={() => setAssign(null)}
            onSave={body => assignM.mutate(body)}
          />
        </Suspense>
      )}

      <GamePopover anchor={popBody ? pop?.el ?? null : null} onClose={closePop} label={popLabel || 'Объект'} className="gm" width={280}>
        {popBody}
      </GamePopover>
    </div>
  )
}
