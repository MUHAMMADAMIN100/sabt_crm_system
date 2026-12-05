import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import api from '@/lib/api'
import { gameKeys } from '@/services/game.api'
import type { MyGameView } from '@/types/game'
import {
  GOAL_COINS, GOAL_LIMITS as LIMITS, GOAL_XP as XP,
  type Goal, type GoalCreateInput, type GoalsView,
} from '@/types/game-goals'

/**
 * «Личное развитие» (владелец 05.12.2026): цель — дом, который строится от ежедневных отметок
 * «Сделал сегодня». Цели сотрудников одобряет основатель, у основателя они активны сразу.
 * Типы — общий контракт @/types/game-goals (копия бэкенда game-goals.types.ts).
 */
export type { Goal, GoalKind, GoalStage, GoalStatus, GoalsView } from '@/types/game-goals'
export type NewGoalBody = GoalCreateInput

/** Пределы для экранов — из общего контракта. */
export const GOAL_LIMITS = { active: LIMITS.maxOpen, title: LIMITS.titleMax, minDays: LIMITS.daysMin, maxDays: LIMITS.daysMax } as const
export const GOAL_DAYS = [7, 21, 30, 60, 90] as const
/** Опыт за одну отметку (внутренний, на экране не показываем). */
export const GOAL_XP = XP.checkin

export const goalKeys = {
  all: ['game', 'goals'] as const,
}

export const goalsApi = {
  list: () => api.get<GoalsView>('/game/goals').then(r => r.data),
  create: (body: NewGoalBody) => api.post<Goal>('/game/goals', body).then(r => r.data),
  approve: (id: string) => api.post<Goal>(`/game/goals/${id}/approve`, {}).then(r => r.data),
  reject: (id: string, reason?: string) =>
    api.post<Goal>(`/game/goals/${id}/reject`, reason ? { reason } : {}).then(r => r.data),
  checkin: (id: string) => api.post<Goal>(`/game/goals/${id}/checkin`, {}).then(r => r.data),
  archive: (id: string) => api.post<Goal>(`/game/goals/${id}/archive`, {}).then(r => r.data),
}

export function useGoals() {
  return useQuery({ queryKey: goalKeys.all, queryFn: goalsApi.list, staleTime: 30_000 })
}

/** После любой мутации целей: список целей и «мой город» (опыт, серия). */
export function useGoalsInvalidate() {
  const qc = useQueryClient()
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: goalKeys.all }),
    qc.invalidateQueries({ queryKey: gameKeys.me }),
  ])
}

/**
 * Отметка «Сделал сегодня» — оптимистично: дом и серия меняются сразу, при ошибке откат.
 * Первая отметка за день (монета за развитие — раз в день, сервер: dev_checkin) — момент награды:
 * тост «+1 монета» и счётчик монет в «Моём городе» сразу (кэш gameKeys.me), потом сверка с сервером.
 */
export function useGoalCheckin(onError?: (e: unknown) => void, opts: { coins?: boolean } = {}) {
  const coins = opts.coins !== false
  const qc = useQueryClient()
  const invalidate = useGoalsInvalidate()
  return useMutation({
    mutationFn: (id: string) => goalsApi.checkin(id),
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: goalKeys.all })
      const prev = qc.getQueryData<GoalsView>(goalKeys.all)
      if (prev) {
        qc.setQueryData<GoalsView>(goalKeys.all, {
          ...prev,
          mine: prev.mine.map(g => g.id === id && !g.checkedToday
            ? { ...g, checkedToday: true, checkins: g.checkins + 1, streak: g.streak + 1 }
            : g),
        })
      }
      return { prev }
    },
    onSuccess: (_g, _id, ctx) => {
      // основатель монет не зарабатывает (coins: false) — без тоста и без счётчика
      const first = coins && !!ctx?.prev && !ctx.prev.mine.some(g => g.checkedToday)
      if (!first) return
      const n = GOAL_COINS.checkin
      qc.setQueryData<MyGameView>(gameKeys.me, (v) => !v ? v
        : v.coins ? { ...v, coins: { ...v.coins, balance: v.coins.balance + n } }
          : typeof v.me.coins === 'number' ? { ...v, me: { ...v.me, coins: v.me.coins + n } } : v)
      toast.success(`+${n} ${n === 1 ? 'монета' : 'монеты'} за день`, { icon: '🪙', id: 'goal-coin' })
    },
    onError: (e, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(goalKeys.all, ctx.prev)
      onError?.(e)
    },
    onSettled: () => { void invalidate() },
  })
}
