import api from '@/lib/api'
import type {
  CeoTownView, CityView, FactRequest, GameWorldConfig, MyGameView, RulesView, TeamView, WorldView,
} from '@/types/game'

/**
 * «Игра» — городок-стратегия поверх CRM (04.12.2026). Договор — docs/GAME_SPEC.md §6
 * и types/game.ts. Отдельный файл, как ceo.api.ts: общий api.service.ts не трогаем.
 */
export const gameKeys = {
  all: ['game'] as const,
  me: ['game', 'me'] as const,
  city: ['game', 'city'] as const,
  ceo: ['game', 'ceo'] as const,
  team: ['game', 'team'] as const,
  world: ['game', 'world'] as const,
  rules: ['game', 'rules'] as const,
}

export interface GameAssignBody {
  townId: string
  buildingId: string
  userId: string
  title: string
  amount: number
  unit: 'h' | 'd'
  units: number
}

export interface GameSettingsBody {
  accountId?: string | null
  need?: number
  startDate?: string
}

/** Заявка «сделали результат» (05.12.2026): delta — на сколько вырос результат, у дома-продукта 1. */
export interface GameRequestBody {
  townId: string
  buildingId: string
  delta: number
  note: string
}

/** Мэр или основатель сам вписывает цифру «сделано». */
export interface GameFactBody {
  townId: string
  buildingId: string
  fact: number
}

export const gameApi = {
  me: () => api.get<MyGameView>('/game/me').then(r => r.data),
  city: () => api.get<CityView>('/game/city').then(r => r.data),
  ceo: () => api.get<CeoTownView>('/game/ceo').then(r => r.data),
  team: () => api.get<TeamView>('/game/team').then(r => r.data),
  world: () => api.get<WorldView>('/game/world').then(r => r.data),
  rules: () => api.get<RulesView>('/game/rules').then(r => r.data),
  saveWorld: (body: GameWorldConfig) => api.put<WorldView>('/game/world', body).then(r => r.data),
  assign: (body: GameAssignBody) => api.post<WorldView>('/game/assign', body).then(r => r.data),
  upgradeCitadel: () => api.post<CityView>('/game/citadel/upgrade', {}).then(r => r.data),
  saveSettings: (body: GameSettingsBody) => api.put<CityView>('/game/settings', body).then(r => r.data),
  praise: (userId: string, text: string) => api.post<{ ok: true }>('/game/praise', { userId, text }).then(r => r.data),
  openChest: () => api.post<MyGameView>('/game/chest/open', {}).then(r => r.data),
  // Заявки «сделали результат» и цифра мэра (05.12.2026). После них страница обновляет me и world.
  createRequest: (body: GameRequestBody) => api.post<FactRequest>('/game/requests', body).then(r => r.data),
  approveRequest: (id: string) => api.post<FactRequest>(`/game/requests/${id}/approve`, {}).then(r => r.data),
  rejectRequest: (id: string, reason?: string) =>
    api.post<FactRequest>(`/game/requests/${id}/reject`, reason ? { reason } : {}).then(r => r.data),
  setFact: (body: GameFactBody) => api.post<{ ok: true }>('/game/fact', body).then(r => r.data),
}

// ─── v3 (05.12.2026, зона «команда, мой город, награды»): развитие бизнеса, свойства людей,
// монеты и магазин неденежных наград. Договор — types/game.ts (RewardsView, PropsView…).
// Типы — через import(): файл только дописываем, верхний импорт не трогаем.

export const gameKeysV3 = {
  rewards: ['game', 'rewards'] as const,
  props: ['game', 'props'] as const,
}

export const gameApiV3 = {
  /** Заявка по бизнесу: result (здание + delta), learning («изучил»), idea («идея»). */
  request: (body: import('@/types/game').FactRequestInput) =>
    api.post<FactRequest>('/game/requests', body).then(r => r.data),
  /** Подтвердить заявку; у идеи — сразу задача CRM (createTask). */
  approveRequest: (id: string, body: import('@/types/game').RequestApproveInput = {}) =>
    api.post<FactRequest>(`/game/requests/${id}/approve`, body).then(r => r.data),
  rewards: () => api.get<import('@/types/game').RewardsView>('/game/rewards').then(r => r.data),
  claimReward: (body: import('@/types/game').RewardClaimInput) =>
    api.post<import('@/types/game').RewardClaim>('/game/rewards/claim', body).then(r => r.data),
  cancelClaim: (id: string) =>
    api.post<import('@/types/game').RewardClaim>(`/game/rewards/claims/${id}/cancel`, {}).then(r => r.data),
  approveClaim: (id: string, body: import('@/types/game').RewardDecisionInput = {}) =>
    api.post<import('@/types/game').RewardClaim>(`/game/rewards/claims/${id}/approve`, body).then(r => r.data),
  rejectClaim: (id: string, body: import('@/types/game').RewardDecisionInput = {}) =>
    api.post<import('@/types/game').RewardClaim>(`/game/rewards/claims/${id}/reject`, body).then(r => r.data),
  saveRewardCatalog: (body: import('@/types/game').RewardCatalogInput) =>
    api.put<import('@/types/game').RewardDef[]>('/game/rewards/catalog', body).then(r => r.data),
  setRewardGoal: (body: import('@/types/game').RewardGoalInput) =>
    api.post<import('@/types/game').CoinsView>('/game/rewards/goal', body).then(r => r.data),
  grantCoins: (body: import('@/types/game').CoinGrantInput) =>
    api.post<import('@/types/game').CoinsView>('/game/coins/grant', body).then(r => r.data),
  props: () => api.get<import('@/types/game').PropsView>('/game/props').then(r => r.data),
  savePropsCatalog: (body: import('@/types/game').PropsCatalogInput) =>
    api.put<import('@/types/game').GamePropertyDef[]>('/game/props/catalog', body).then(r => r.data),
  setPersonProps: (userId: string, body: import('@/types/game').PersonPropsInput) =>
    api.put<import('@/types/game').PersonPropertyView[]>(`/game/people/${encodeURIComponent(userId)}/props`, body).then(r => r.data),
}
