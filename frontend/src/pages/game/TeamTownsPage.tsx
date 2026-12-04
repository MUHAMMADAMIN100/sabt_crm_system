// «Игра» — «Команда» (/game/team, 04.12.2026, docs/GAME_SPEC.md §0–1; v3 — 05.12.2026).
// Вид — по одобренному макету (design/team/TeamDesignView): энергия каждого, кто где по «Сменам»,
// кто свободен, городок человека, «Ходы руководителя».
// Страница отвечает за данные (gameApi.team), доступ (только основатель — FounderGate),
// фильтр в адресе (?show= — на него ссылаются «Бизнесы» и «Итоги недели») и лист человека
// (PersonSheet, v3 п.10): оснащение-переключатели, «Похвалить» (PraiseDialog → POST /game/praise),
// «Дать задачу», «1:1», бонус монетами. v3.1: в шапке — «Цели N» (цели команды на одобрение, лист)
// и «Магазин N» (заявки на награды, каталог наград и зданий за монеты — один лист «Магазин команды»).
// Страница без карты: прокручивается внутри оболочки игры (SHELL.md). Денег в игре нет: ни зарплат,
// ни сумм, ни обмена монет. Только имена, без должностей.
import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { gameApi, gameKeys } from '@/services/game.api'
import type { TeamView } from '@/types/game'
import { useUrlState } from '@/lib/urlState'
import {
  FounderGate, GAME_QUERY, GameError, GameSkeleton, PraiseDialog, type PraiseTarget,
} from './founderKit'
import { GameTabs } from './gameUi'
import TeamDesignView, { TEAM_FILTER_KEYS, type TeamFilter } from './design/team/TeamDesignView'
import PersonSheet from './design/team/PersonSheet'
import { RewardsAdminButton } from './rewards/RewardsAdmin'
import { GoalsApprovalButton } from './goals/GoalsApproval'

type Person = TeamView['people'][number]

export default function TeamTownsPage() {
  return <FounderGate><TeamTowns /></FounderGate>
}

const NO_PROPS: NonNullable<TeamView['propsCatalog']> = []

function TeamTowns() {
  const q = useQuery({ queryKey: gameKeys.team, queryFn: gameApi.team, ...GAME_QUERY })
  const [filter, setFilter] = useUrlState<TeamFilter>('show', 'all', TEAM_FILTER_KEYS)
  const [praise, setPraise] = useState<PraiseTarget | null>(null)
  // Звёзды, отправленные с этой страницы, — пока сервер не пересчитал (лист пишет «Звезда ✓»).
  const [starred, setStarred] = useState<Record<string, true>>({})
  // Лист человека: храним id — после обновления данных лист показывает свежие отметки.
  const [pickedId, setPickedId] = useState<string | null>(null)
  // useCallback обязателен: вид и карточки под React.memo.
  const onPick = useCallback((_k: 'person', id: string) => setPickedId(id), [])
  const closeSheet = useCallback(() => setPickedId(null), [])
  // Окно «Похвалить» поверх листа не встаёт — лист закрываем, как раньше окно над человеком.
  const openPraise = useCallback((p: Person) => { setPickedId(null); setPraise({ id: p.id, name: p.name, gender: p.gender }) }, [])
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
      <div className="mx-auto flex w-full max-w-7xl flex-none flex-col gap-4 p-3 sm:p-4">
        <GameTabs />
        <h1 className="page-title">Команда</h1>
        {q.isPending
          ? <GameSkeleton blocks={[56, 44, 360]} />
          : <GameError error={q.error} fallback="Не удалось загрузить команду." onRetry={() => q.refetch()} />}
      </div>
    )
  }

  const picked = pickedId ? data.people.find(p => p.id === pickedId) ?? null : null

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-none flex-col gap-4 p-3 sm:p-4">
      <GameTabs />
      <TeamDesignView data={data} onPick={onPick} filter={filter} onFilter={setFilter}
        actions={<><GoalsApprovalButton /><RewardsAdminButton pending={data.rewardClaims ?? []} /></>} />
      <PersonSheet person={picked} catalog={data.propsCatalog ?? NO_PROPS} people={data.people}
        free={picked ? isFree(picked) : false} starred={picked ? !!starred[picked.id] : false}
        onClose={closeSheet} onPraise={openPraise} />
      <PraiseDialog target={praise} onClose={closePraise} onSent={markSent} />
    </div>
  )
}
