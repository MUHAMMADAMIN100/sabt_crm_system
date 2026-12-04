// «Игра» — «Команда» (/game/team, 04.12.2026, docs/GAME_SPEC.md §0–1). Вид — один в один с
// одобренного владельцем макета (design/team/TeamDesignView): энергия каждого, кто где по
// «Сменам», кто свободен и кто перегружен, городок человека, «Ходы руководителя».
// Страница отвечает за данные (gameApi.team), доступ (только основатель — FounderGate),
// фильтр в адресе (?show= — на него ссылаются «Бизнесы» и «Итоги недели») и окно над человеком
// (GamePopover): «Похвалить» (PraiseDialog → POST /game/praise), «1:1» (кабинет CEO),
// «Дать задачу» («Выдать задачу» в «Задачах недели»), «Задачи» (разгрузить), опоздание — журнал
// активности. Коммуналка домов (свет/вода/сад) — ссылки в CRM прямо в виде.
// Только имена, без должностей. Разделы игры на телефоне — вкладки сверху (GameTabs).
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { CalendarDays, Check, Layers, Scale, Star, UserPlus } from 'lucide-react'
import Npc from '@/components/game/art/NpcArt'
import EnergyBattery, { ENERGY_COLOR } from '@/components/game/EnergyBattery'
import PresenceDot, { presenceFromCrm } from '@/components/game/PresenceDot'
import GamePopover, { useGamePopover } from '@/components/game/GamePopover'
import { gameApi, gameKeys } from '@/services/game.api'
import type { TeamView } from '@/types/game'
import { useUrlState } from '@/lib/urlState'
import {
  FOCUS, FounderGate, GAME_QUERY, GameError, GameSkeleton, PraiseDialog, byGender, type PraiseTarget,
} from './founderKit'
import { GameTabs } from './gameUi'
import TeamDesignView, { TEAM_FILTER_KEYS, type TeamFilter } from './design/team/TeamDesignView'

type Person = TeamView['people'][number]

export default function TeamTownsPage() {
  return <FounderGate><TeamTowns /></FounderGate>
}

function TeamTowns() {
  const q = useQuery({ queryKey: gameKeys.team, queryFn: gameApi.team, ...GAME_QUERY })
  const [filter, setFilter] = useUrlState<TeamFilter>('show', 'all', TEAM_FILTER_KEYS)
  const [praise, setPraise] = useState<PraiseTarget | null>(null)
  // Звёзды, отправленные с этой страницы, — пока сервер не пересчитал (окно пишет «Звезда отправлена»).
  const [starred, setStarred] = useState<Record<string, true>>({})
  // Окно над человеком: храним id — после обновления данных окно показывает свежие цифры.
  const pop = useGamePopover<string>()
  const { toggle: popToggle, close: popClose } = pop
  // useCallback обязателен: вид и карточки под React.memo.
  const onPick = useCallback((_k: 'person', id: string, el: HTMLElement) => popToggle(el, id), [popToggle])
  const openPraise = useCallback((p: Person) => {
    popClose()
    setPraise({ id: p.id, name: p.name, gender: p.gender })
  }, [popClose])
  const closePraise = useCallback(() => setPraise(null), [])
  // PraiseDialog после отправки сам обновляет gameKeys.team и gameKeys.city.
  const markSent = useCallback((id: string) => setStarred(s => ({ ...s, [id]: true })), [])

  const data = q.data
  const isFree = useMemo(() => {
    const set = new Set(data?.free ?? [])
    return (p: Person) => set.has(p.id) || set.has(p.name)
  }, [data])

  if (!data) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <GameTabs />
        <h1 className="page-title">Команда</h1>
        {q.isPending
          ? <GameSkeleton blocks={[56, 44, 360]} />
          : <GameError error={q.error} fallback="Не удалось загрузить команду." onRetry={() => q.refetch()} />}
      </div>
    )
  }

  const pickedId = pop.pop?.data ?? null
  const picked = pickedId ? data.people.find(p => p.id === pickedId) ?? null : null

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <GameTabs />
      <TeamDesignView data={data} onPick={onPick} filter={filter} onFilter={setFilter} />
      {pop.pop && picked && (
        <GamePopover anchor={pop.pop.el} onClose={pop.close} label={picked.name} width={288}>
          <PersonPop p={picked} free={isFree(picked)} starred={!!starred[picked.id]} onPraise={openPraise} />
        </GamePopover>
      )}
      <PraiseDialog target={praise} onClose={closePraise} onSent={markSent} />
    </div>
  )
}

// ─── Окно над человеком: то, что раньше было кнопками карточки и «Ходов» ────

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const BTN = clsx('inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-semibold lg:min-h-[36px]', FOCUS)
const BTN_MAIN = clsx(BTN, 'bg-amber-400 font-bold text-amber-950 hover:bg-amber-300')
const BTN_SEC = clsx(BTN, 'border border-surface-600 text-surface-100 hover:bg-surface-700')

function PersonPop({ p, free, starred, onPraise }: {
  p: Person
  free: boolean
  starred: boolean
  onPraise: (p: Person) => void
}) {
  const c = p.crm
  const e = p.energy
  const presence = presenceFromCrm(c?.status)
  const late = c?.mood === 'late'
  const w = (m: string, f: string) => byGender(p.gender, m, f)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className="flex h-9 w-8 flex-none items-end justify-center overflow-hidden rounded-lg bg-surface-700/60">
          <Npc look={p.look} size={30} label={p.name} />
        </span>
        <b className="min-w-0 flex-1 truncate text-[15px] font-semibold">{p.name}</b>
        <PresenceDot presence={presence} word />
      </div>
      {(c?.statusText || free) && (
        <span className="text-xs leading-4 text-surface-300">
          {c?.statusText}{c?.statusText && free ? ' · ' : ''}{free ? `${w('свободен', 'свободна')} — задач нет` : ''}
        </span>
      )}
      {e && (
        <div className="flex flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <EnergyBattery value={e.value} level={e.level} size={12} />
            <b className="text-xs" style={{ color: ENERGY_COLOR[e.level]?.text }}>Энергия — {ENERGY_COLOR[e.level]?.word ?? 'средне'}</b>
          </span>
          {e.reasons.length > 0 && <span className="text-xs leading-4 text-surface-300">{cap(e.reasons.join(', '))}</span>}
          {e.advice && <span className="text-xs font-semibold leading-4 text-amber-300">Совет: {e.advice}</span>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        {starred ? (
          <span className={clsx(BTN, 'border border-amber-400/60 text-amber-300')}>
            <Check size={15} aria-hidden="true" />Звезда отправлена
          </span>
        ) : (
          <button type="button" onClick={() => onPraise(p)} aria-label={`Похвалить: ${p.name}`} className={free ? BTN_SEC : BTN_MAIN}>
            <Star size={15} aria-hidden="true" />Похвалить
          </button>
        )}
        <Link to="/ceo?tab=week" aria-label={`Встреча 1:1 с сотрудником ${p.name} — запланировать в кабинете CEO`}
          title="Запланировать встречу 1:1 — в кабинете CEO" className={BTN_SEC}>
          <CalendarDays size={15} aria-hidden="true" />1:1
        </Link>
        {/* Основателю форма «Выдать задачу» — в «Задачах недели» (?issue=1, как «+ Новая задача» внизу). */}
        <Link to={`/employees/week?issue=1&assignee=${encodeURIComponent(p.id)}`} aria-label={`Дать задачу: ${p.name} — откроется «Выдать задачу»`}
          className={free ? BTN_MAIN : BTN_SEC}>
          <UserPlus size={15} aria-hidden="true" />Дать задачу
        </Link>
        <Link to="/tasks" aria-label={`Задачи — разгрузить или перераспределить: ${p.name}`} className={BTN_SEC}>
          <Layers size={15} aria-hidden="true" />Задачи
        </Link>
      </div>
      {late && (
        <Link to="/employees/activity" title="Откроется «Активность» с опозданиями. Игра сама не штрафует"
          aria-label={`Решить по опозданию: ${p.name} — откроется журнал активности`} className={clsx(BTN_SEC, 'w-full')}>
          <Scale size={15} aria-hidden="true" />
          {w('Опоздал', 'Опоздала')}{c?.lateMin != null ? ` на ${c.lateMin} мин` : ''} — решить
        </Link>
      )}
    </div>
  )
}
