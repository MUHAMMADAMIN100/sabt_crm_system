// Город бизнеса для его команды и мэра (v3, 05.12.2026, отзыв владельца п.5: «Самад должен видеть
// бизнесы, смотреть, что-то делать»). GET /game/towns/:id → TownMemberView: тот же город, схема и
// список, что у основателя, но без денег, без внимания основателя и без энергии.
//
// Что можно: смотреть, что двигается; нажать на дом — «Сообщить о результате» (ProjectBuildPop,
// у мэра — своя цифра); «Идея» и «Изучил» (BusinessNote); мэру — «Заявки» (RequestsButton) и правка
// схемы «вживую»: каждое действие сразу на сервер с Town.rev (удалять этапы и менять источник цифры —
// только основатель). Только имена — без фамилий и должностей.
// /game/town без id — первый свой бизнес (из /game/me → projects); нет бизнесов — короткая заглушка.
// v3.1: в оболочке игры — сцена на всё место, под ней ничего; «Летопись» — кнопкой и листом.
import { Suspense, lazy, useCallback, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { BookOpen, CheckCircle2, Crown, Lightbulb, ScrollText } from 'lucide-react'
import useNarrow from '@/hooks/useNarrow'
import GameLink from '@/lib/game/GameLink'
import { tip } from '@/lib/game/tips'
import { gameApi, gameKeys, gameTownApi, gameTownKeys } from '@/services/game.api'
import type { FactRequest, MyProjectTown, Town, TownMemberView, WorldView } from '@/types/game'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import GameStage, { useStageFormat } from '@/components/game/GameStage'
import { useInGameShell } from '@/components/game/GameHud'
import GameSheet from '../rewards/GameSheet'
import PresenceDot from '@/components/game/PresenceDot'
import Npc from '@/components/game/art/NpcArt'
import { GameError, GameSkeleton } from '../founderKit'
import { errorText } from '../gameUi'
import TownDesignView, { type PickFn } from '../design/town/TownDesignView'
import ProjectBuildPop from '../ProjectBuildPop'
import { RequestsButton } from '../RequestsInbox'
import TownSchema, { TownList, firstName } from './TownSchema'
import type { SchemaEdit } from './SchemaEdit'
import { MomentumLine } from './portfolioUi'
import { calcWorld } from './townCalc'
import './town.css'

const BusinessNote = lazy(() => import('../design/me/BusinessNote'))

type Pop = { kind: 'b'; id: string } | { kind: 'p'; uid: string } | { kind: 'h' }
type NoteKind = 'idea' | 'learning'

/** Город из ответа — в форме, которую понимают вид города, схема и расчёт (без денег и внимания). */
function townOf(v: TownMemberView): WorldView['towns'][number] {
  return { ...v.town, attentionTarget: 0, crm: { projectIds: [], directions: [] }, jobs: v.jobs }
}

/** Люди бизнеса — как WorldView.team (только имя; должности нет). */
function teamOf(v: TownMemberView): WorldView['team'] {
  return v.people.map(p => ({
    id: p.userId, name: firstName(p.name), role: '', roleLabel: '', gender: p.gender, look: p.look,
    presence: p.presence, statusText: null, activity: p.activity,
  }))
}

/** Бизнес для окон заявок (ProjectBuildPop, BusinessNote). */
function projectOf(v: TownMemberView): MyProjectTown {
  const mayor = v.people.find(p => p.isMayor)
  return {
    townId: v.town.id, name: v.town.name, color: v.town.color, stage: v.town.stage,
    isMayor: v.viewer === 'mayor', mayorName: mayor ? firstName(mayor.name) : null, canEdit: v.canEdit,
    buildings: v.town.buildings.map(b => ({
      id: b.id, type: b.type, name: b.name, unit: b.unit, fact: b.fact, plan: b.plan,
      mode: b.mode === 'level' ? 'level' as const : 'count' as const, source: b.source.type,
    })),
  }
}

const KIND_ICON = { result: CheckCircle2, idea: Lightbulb, learning: BookOpen } as const
const KIND_WORD = { result: 'результат', idea: 'идея', learning: 'изучил' } as const

export default function MemberTown({ townId }: { townId: string }) {
  const me = useQuery({ queryKey: gameKeys.me, queryFn: gameApi.me, staleTime: 60_000 })
  const projects = me.data?.projects ?? []
  if (!townId) {
    if (me.isLoading) return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4"><GameSkeleton blocks={[64, 320]} /></div>
    if (projects.length) return <Navigate to={`/game/town/${encodeURIComponent(projects[0].townId)}`} replace />
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="page-title">Бизнесов пока нет</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400" {...tip(['Бизнесы', 'Основатель добавляет людей в команду бизнеса или делает мэром.'])}>
            Вас пока нет в команде бизнеса.
          </p>
          <GameLink to="/game/me" className="btn-secondary mt-2 min-h-[44px]">Мой город</GameLink>
        </section>
      </div>
    )
  }
  return <MemberTownScreen townId={townId} projects={projects} />
}

function MemberTownScreen({ townId, projects }: { townId: string; projects: MyProjectTown[] }) {
  const qc = useQueryClient()
  const key = gameTownKeys.member(townId)
  const q = useQuery({ queryKey: key, queryFn: () => gameTownApi.member(townId), staleTime: 30_000, placeholderData: keepPreviousData })
  const mobile = useNarrow(767)
  const [format, setFormat] = useStageFormat('member-town', ['city', 'schema', 'list'], 'city')
  const bp = useGamePopover<Pop>()
  const toggle = bp.toggle
  // «Идея» / «Изучил»: лист остаётся смонтированным после первого открытия — уезжает плавно
  const [note, setNoteRaw] = useState<{ kind: NoteKind; open: boolean } | null>(null)
  const [chronOpen, setChronOpen] = useState(false)
  const shell = useInGameShell()
  const setNote = (kind: NoteKind) => setNoteRaw({ kind, open: true })
  const [schemaEditing, setSchemaEditing] = useState(false)

  const v = q.data && q.data.town.id === townId ? q.data : null
  const town = useMemo(() => (v ? townOf(v) : null), [v])
  const team = useMemo(() => (v ? teamOf(v) : []), [v])
  const calc = useMemo(() => (town ? calcWorld(team, [town]) : null), [team, town])
  const pt = useMemo(() => (v ? projectOf(v) : null), [v])

  const pick = useCallback<PickFn>((kind, id, el) => {
    if (kind === 'building') toggle(el, { kind: 'b', id })
    else if (kind === 'hall') toggle(el, { kind: 'h' })
    else toggle(el, { kind: 'p', uid: id })
  }, [toggle])

  // ---- мэр: живые правки схемы (каждая — сразу на сервер с rev) ----
  const op = useMutation({
    mutationFn: (f: (rev: number) => Promise<Town>) => f(qc.getQueryData<TownMemberView>(key)?.town.rev ?? v?.town.rev ?? 0),
    onSuccess: t => {
      const { attentionTarget: _a, crm: _c, ...rest } = t
      qc.setQueryData<TownMemberView>(key, old => (old ? { ...old, town: { ...old.town, ...rest, rev: t.rev ?? old.town.rev + 1 } } : old))
      void qc.invalidateQueries({ queryKey: key })
    },
    onError: e => {
      toast.error(errorText(e, 'Не удалось сохранить. Обновите и попробуйте ещё раз.'))
      void qc.invalidateQueries({ queryKey: key })
    },
  })

  if (q.isLoading && !v) return <div className="mx-auto flex w-full max-w-7xl flex-col gap-4"><GameSkeleton blocks={[64, 480, 120]} /></div>
  if (q.isError || !v || !town || !calc || !pt) {
    const forbidden = (q.error as { response?: { status?: number } } | null)?.response?.status === 403
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        {forbidden ? (
          <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
            <h1 className="page-title">Этот бизнес — не ваш</h1>
            <p className="text-sm text-surface-500 dark:text-surface-400">Город бизнеса видят его команда и мэр.</p>
            <GameLink to="/game/me" className="btn-secondary mt-2 min-h-[44px]">Мой город</GameLink>
          </section>
        ) : (
          <GameError error={q.error} fallback="Не удалось загрузить город бизнеса." onRetry={() => q.refetch()} />
        )}
      </div>
    )
  }

  const CT = calc.towns[0]
  const T = v.town
  const pending = v.canDecide ? v.requests.filter(r => r.status === 'pending') : []
  const live: SchemaEdit | null = v.canEdit ? {
    live: true,
    busy: op.isPending,
    canRemove: false,
    onAdd: async (afterId, insertTo) => {
      const before = new Set(T.buildings.map(b => b.id))
      try {
        const t = await op.mutateAsync(rev => gameTownApi.addStage(townId, { rev, name: 'Новый этап', unit: 'шт.', plan: 1, afterId, insert: !!insertTo }))
        return t.buildings.find(b => !before.has(b.id))?.id ?? null
      } catch { return null }
    },
    onConnect: (from, to) => op.mutate(rev => gameTownApi.addRoad(townId, { rev, from, to })),
    onDisconnect: (from, to) => op.mutate(rev => gameTownApi.removeRoad(townId, { rev, from, to })),
    onRename: (bid, name) => op.mutate(rev => gameTownApi.patchStage(townId, bid, { rev, name })),
    onPlan: (bid, plan) => op.mutate(rev => gameTownApi.patchStage(townId, bid, { rev, plan })),
  } : null

  const viewCity = format === 'city'
  const navRow = (
    <div className="flex w-full min-w-0 items-center gap-2">
      <nav aria-label="Мои бизнесы" className="gm-scroll flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
        {(projects.length ? projects : [pt]).map(p => {
          const on = p.townId === T.id
          return (
            <GameLink key={p.townId} to={`/game/town/${encodeURIComponent(p.townId)}`} aria-current={on ? 'page' : undefined}
              className="inline-flex h-11 flex-none items-center gap-2 whitespace-nowrap rounded-[10px] border px-3 text-sm font-semibold no-underline lg:h-9"
              style={{ borderColor: on ? 'var(--ring)' : 'var(--line)', background: on ? 'var(--card-2)' : 'var(--card)', color: on ? 'var(--text)' : 'var(--muted)' }}>
              <i aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
              {p.name}
              {p.isMayor && (
                <span className="inline-flex text-[var(--gold-text)]" {...tip(['Мэр', 'Вы подтверждаете результаты команды и правите схему.'])}>
                  <Crown size={14} aria-hidden /><span className="sr-only">вы мэр</span>
                </span>
              )}
            </GameLink>
          )
        })}
      </nav>
      {pending.length > 0 && <RequestsButton requests={pending} />}
      <button type="button" onClick={() => setNote('idea')}
        {...tip(['Идея', 'Что можно сделать для бизнеса. Мэр посмотрит — может стать задачей.'])}
        className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 text-sm font-semibold lg:h-9">
        <Lightbulb size={16} aria-hidden />{!mobile && 'Идея'}{mobile && <span className="sr-only">Идея</span>}
      </button>
      <button type="button" onClick={() => setNote('learning')}
        {...tip(['Изучил', 'Конкуренты, урок, разбор — что узнали полезного для бизнеса.'])}
        className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 text-sm font-semibold lg:h-9">
        <BookOpen size={16} aria-hidden />{!mobile && 'Изучил'}{mobile && <span className="sr-only">Изучил</span>}
      </button>
    </div>
  )

  // ---- окно над объектом ----
  const popData = bp.pop?.data ?? null
  const popBuild = popData?.kind === 'b' ? pt.buildings.find(b => b.id === popData.id) ?? null : null
  const popMan = popData?.kind === 'p' ? v.people.find(p => p.userId === popData.uid) ?? null : null
  const body = !popData ? null
    : popData.kind === 'h' ? (
      <div className="flex flex-col gap-1.5">
        <b className="truncate text-[15px] font-semibold">{T.name}</b>
        <span className="text-[13px] leading-[18px]">{T.goal || 'Цель месяца пока не задана'}</span>
        {v.milestone && <span className="text-xs leading-4 text-[var(--muted)]" {...tip(['Веха', 'Ближайшая цель бизнеса.'])}>{v.milestone}</span>}
        <MomentumLine m={v.momentum} />
      </div>
    )
      : popBuild ? <ProjectBuildPop town={pt} b={popBuild} mine={v.requests} />
        : popMan ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-[var(--card-2)]"><Npc look={popMan.look} size={30} /></span>
              <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{firstName(popMan.name)}</b>
              <PresenceDot presence={popMan.presence} word />
            </div>
            <span className="text-[13px] leading-[18px]">{popMan.activity.text}</span>
            {popMan.isMayor && <span className="text-xs text-[var(--gold-text)]">мэр бизнеса</span>}
          </div>
        ) : null
  const popLabel = !popData ? 'Объект'
    : popData.kind === 'h' ? `Ратуша «${T.name}»`
      : popBuild ? `Здание «${popBuild.name}»`
        : popMan ? firstName(popMan.name) : 'Объект'

  const chronicle = v.chronicle.slice(0, 8)
  const onCard = (bid: string, el: HTMLElement) => toggle(el, { kind: 'b', id: bid })

  // «Летопись» — кнопка в actions сцены и лист (GameSheet), не блок под картой (v3.1).
  const actions = chronicle.length > 0 ? (
    <span className="gm contents">
      <button type="button" onClick={() => setChronOpen(true)} aria-haspopup="dialog"
        {...tip(['Летопись', 'Принятые результаты, идеи и «изучил» команды за 30 дней.'])}
        className="inline-flex h-11 min-w-[44px] flex-none items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--card)] px-2.5 text-[13px] font-semibold text-[var(--text)] lg:h-9">
        <ScrollText size={16} aria-hidden />{!mobile && 'Летопись'}{mobile && <span className="sr-only">Летопись</span>}
      </button>
    </span>
  ) : null

  return (
    <div className={shell ? 'gm flex min-h-0 w-full flex-1 flex-col' : 'gm mx-auto flex w-full max-w-7xl flex-col gap-3'}>
      <GameStage title={T.name} formats={['city', 'schema', 'list']} format={format} onFormat={f => { bp.close(); setFormat(f) }}
        className={shell ? 'min-h-0 flex-1' : undefined} actions={actions}>
        <div className={`relative flex min-h-0 min-w-0 flex-1 flex-col ${viewCity ? '' : 'gap-2'}`}>
        {!viewCity && navRow}
        {!viewCity && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-[var(--line)] bg-[var(--strip)] px-3 py-2">
            <h1 className="m-0 text-base font-bold leading-[22px]">{T.name}</h1>
            <MomentumLine m={v.momentum} compact={mobile} />
            {v.milestone && <span className="min-w-0 text-xs text-[var(--muted)]" {...tip(['Веха', 'Ближайшая цель бизнеса.'])}>{v.milestone}</span>}
          </div>
        )}
        {format === 'schema' ? (
          <TownSchema tc={CT} team={team} onCard={onCard}
            edit={live} editing={schemaEditing} onEditing={on => { bp.close(); setSchemaEditing(on) }} />
        ) : format === 'list' ? (
          <TownList tc={CT} team={team} onRow={onCard} />
        ) : (
          <TownDesignView town={town} people={team} calc={calc} nav={navRow} onPick={pick} />
        )}
        </div>
      </GameStage>

      <GameSheet open={chronOpen && chronicle.length > 0} onClose={() => setChronOpen(false)} title="Летопись" width={400}>
        <ul aria-label="Летопись бизнеса" className="gm m-0 flex list-none flex-col gap-2 p-0">
          {chronicle.map((r: FactRequest) => {
            const k = r.kind ?? 'result'
            const Icon = KIND_ICON[k] ?? CheckCircle2
            return (
              <li key={r.id} className="flex min-w-0 items-start gap-2 text-[13px] leading-[18px]">
                <Icon size={15} aria-label={KIND_WORD[k]} className="mt-0.5 flex-none text-[var(--accent-text)]" />
                <span className="min-w-0 flex-1">
                  <b className="font-semibold">{firstName(r.userName)}</b>
                  {': '}
                  {k === 'result' ? `${r.buildingName}${r.delta ? ` +${r.delta}` : ''}` : (r.title || r.note)}
                </span>
              </li>
            )
          })}
        </ul>
      </GameSheet>

      <GamePopover anchor={bp.pop?.el ?? null} onClose={bp.close} label={popLabel} className="gm" width={280}>
        {body}
      </GamePopover>

      {note && (
        <Suspense fallback={null}>
          <BusinessNote town={note.open ? pt : null} kind={note.kind} onClose={() => setNoteRaw(n => (n ? { ...n, open: false } : n))} />
        </Suspense>
      )}
    </div>
  )
}
