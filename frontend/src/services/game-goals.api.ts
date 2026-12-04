import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { gameKeys } from '@/services/game.api'

/**
 * «Личное развитие» (владелец 05.12.2026): цель — дом, который строится от ежедневных отметок
 * «Сделал сегодня». Цели сотрудников одобряет основатель, у основателя они активны сразу.
 * Тип объявлен здесь, пока нет общего types/game-goals.ts (совместим с договором сервера).
 */
export type GoalKind = 'personal' | 'business'
export type GoalStatus = 'pending' | 'active' | 'done' | 'rejected' | 'archived'

export interface Goal {
  id: string
  userId: string
  userName: string
  title: string
  kind: GoalKind
  targetDays: number
  status: GoalStatus
  /** Сколько дней отмечено «Сделал сегодня». */
  checkins: number
  checkedToday: boolean
  /** Серия дней подряд. */
  streak: number
  /** 0 — участок, 1 — фундамент, 2 — стены, 3 — крыша, 4 — почти готово, 5 — флаг. */
  stage: number
  createdAt: string
  approvedAt: string | null
  reason: string | null
}

export interface GoalsView {
  mine: Goal[]
  toApprove: Goal[]
}

export interface NewGoalBody {
  title: string
  kind: GoalKind
  targetDays: number
}

export const GOAL_LIMITS = { active: 3, title: 80, minDays: 7, maxDays: 90 } as const
export const GOAL_DAYS = [7, 21, 30, 60, 90] as const
/** Опыт за одну отметку — для летящего «+5». */
export const GOAL_XP = 5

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

/** Отметка «Сделал сегодня» — оптимистично: дом и серия меняются сразу, при ошибке откат. */
export function useGoalCheckin(onError?: (e: unknown) => void) {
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
    onError: (e, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(goalKeys.all, ctx.prev)
      onError?.(e)
    },
    onSettled: () => { void invalidate() },
  })
}
