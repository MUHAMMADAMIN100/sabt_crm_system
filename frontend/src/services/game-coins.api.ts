import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { gameKeys } from '@/services/game.api'
import type { BuildingKind } from '@/types/game'

/**
 * Монеты (владелец 05.12.2026): общая валюта всех ролей, их дают за работу в срок.
 * Тратятся двумя способами: магазин зданий для своего города и обмен на реальный бонус
 * по курсу основателя. Типы объявлены здесь, пока нет общего types/game-rewards.ts.
 */
export type ShopItemKind = 'building' | 'decor'

export interface ShopItem {
  id: string
  name: string
  /** Ключ рисунка (SHOP_STYLES). */
  styleKey: string
  price: number
  kind: ShopItemKind
}

/** Курс обмена: coinsPerUnit монет = unitSom сомони. null — обмен выключен. */
export interface CoinRate {
  coinsPerUnit: number
  unitSom: number
}

export interface ShopView {
  buildings: ShopItem[]
  /** id купленных позиций. */
  owned: string[]
  balance: number
  rate: CoinRate | null
}

export type CoinExchangeStatus = 'pending' | 'approved' | 'rejected'

export interface CoinExchange {
  id: string
  userId: string
  userName: string
  coins: number
  som: number
  status: CoinExchangeStatus
  createdAt: string
  reason: string | null
}

export interface ShopCatalogBody {
  buildings: ShopItem[]
}

export const coinKeys = {
  all: ['game', 'coins'] as const,
  shop: ['game', 'coins', 'shop'] as const,
  exchanges: ['game', 'coins', 'exchanges'] as const,
}

export const coinsApi = {
  shop: () => api.get<ShopView>('/game/shop').then(r => r.data),
  buy: (itemId: string) => api.post<ShopView>('/game/shop/buy', { itemId }).then(r => r.data),
  saveCatalog: (body: ShopCatalogBody) => api.put<ShopView>('/game/shop/catalog', body).then(r => r.data),
  /** null — выключить обмен. */
  saveRate: (rate: CoinRate | null) => api.put<ShopView>('/game/coins/rate', rate).then(r => r.data),
  exchange: (coins: number) => api.post<CoinExchange>('/game/coins/exchange', { coins }).then(r => r.data),
  exchanges: () => api.get<CoinExchange[]>('/game/coins/exchanges').then(r => r.data),
  approve: (id: string) => api.post<CoinExchange>(`/game/coins/exchanges/${id}/approve`, {}).then(r => r.data),
  reject: (id: string, reason?: string) =>
    api.post<CoinExchange>(`/game/coins/exchanges/${id}/reject`, reason ? { reason } : {}).then(r => r.data),
}

/** Стили зданий и декора для каталога. art — рисунок BuildingArt (у декора свой SVG). */
export interface ShopStyle {
  key: string
  kind: ShopItemKind
  label: string
  art?: BuildingKind
  color: string
}

export const SHOP_STYLES: ShopStyle[] = [
  { key: 'studio', kind: 'building', label: 'Студия', art: 'studio', color: '#2DD4BF' },
  { key: 'office', kind: 'building', label: 'Офис', art: 'office', color: '#60A5FA' },
  { key: 'workshop', kind: 'building', label: 'Мастерская', art: 'workshop', color: '#F59E0B' },
  { key: 'library', kind: 'building', label: 'Библиотека', art: 'library', color: '#A78BFA' },
  { key: 'tower', kind: 'building', label: 'Башня', art: 'tower', color: '#F472B6' },
  { key: 'bank', kind: 'building', label: 'Банк', art: 'bank', color: '#FBBF24' },
  { key: 'lab', kind: 'building', label: 'Лаборатория', art: 'lab', color: '#34D399' },
  { key: 'hall', kind: 'building', label: 'Ратуша', art: 'hall', color: '#F87171' },
  { key: 'tree', kind: 'decor', label: 'Дерево', color: '#22C55E' },
  { key: 'fountain', kind: 'decor', label: 'Фонтан', color: '#38BDF8' },
  { key: 'lamp', kind: 'decor', label: 'Фонарь', color: '#FDE68A' },
  { key: 'flowers', kind: 'decor', label: 'Клумба', color: '#F472B6' },
]

export function shopStyle(key: string, kind: ShopItemKind = 'building'): ShopStyle {
  return SHOP_STYLES.find(s => s.key === key)
    ?? SHOP_STYLES.find(s => s.kind === kind)
    ?? SHOP_STYLES[0]
}

export const CATALOG_LIMITS = { items: 30, name: 40, minPrice: 1, maxPrice: 100_000 } as const

export function useShop(enabled = true) {
  return useQuery({ queryKey: coinKeys.shop, queryFn: coinsApi.shop, staleTime: 30_000, enabled })
}

export function useCoinExchanges(enabled = true) {
  return useQuery({ queryKey: coinKeys.exchanges, queryFn: coinsApi.exchanges, staleTime: 30_000, enabled })
}

/** После любой мутации монет: магазин, обмены и «мой город» (баланс). */
export function useCoinsInvalidate() {
  const qc = useQueryClient()
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: coinKeys.all }),
    qc.invalidateQueries({ queryKey: gameKeys.me }),
  ])
}

/** Покупка мгновенная: дом «есть», баланс меньше сразу; при ошибке — откат. */
export function useBuyItem(onError?: (e: unknown) => void) {
  const qc = useQueryClient()
  const invalidate = useCoinsInvalidate()
  return useMutation({
    mutationFn: (itemId: string) => coinsApi.buy(itemId),
    onMutate: async (itemId: string) => {
      await qc.cancelQueries({ queryKey: coinKeys.shop })
      const prev = qc.getQueryData<ShopView>(coinKeys.shop)
      const item = prev?.buildings.find(b => b.id === itemId)
      if (prev && item && !prev.owned.includes(itemId)) {
        qc.setQueryData<ShopView>(coinKeys.shop, {
          ...prev, owned: [...prev.owned, itemId], balance: prev.balance - item.price,
        })
      }
      return { prev }
    },
    onError: (e, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(coinKeys.shop, ctx.prev)
      onError?.(e)
    },
    onSettled: () => { void invalidate() },
  })
}
