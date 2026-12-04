import api from '@/lib/api'
import type {
  CeoTownView, CityView, GameWorldConfig, MyGameView, RulesView, TeamView, WorldView,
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
}
