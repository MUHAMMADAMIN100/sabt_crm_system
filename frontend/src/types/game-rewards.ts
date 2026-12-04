/**
 * «Игра» — на что тратить монеты (владелец, 05.12.2026) — общий контракт API.
 * Копия этого файла лежит во frontend/src/types/game-rewards.ts — менять оба разом.
 *
 * Монеты — общая валюта всех ролей: floor(опыт сезона / 10) + бонусы основателя.
 * Тратятся: награды (game.types RewardDef), здания в своём городе (сразу, без одобрения)
 * и обмен на реальный бонус по курсу основателя (заявка, монеты заморожены до решения).
 *
 * Приватность: курс и суммы обмена видит только сам человек и основатель. В ленту
 * клана, «Финансы» и зарплату обмен не пишется — основатель платит сам.
 */

/** Здания для своего города. */
export type ShopBuildingStyle = 'tile' | 'cube' | 'tower' | 'studio' | 'loft' | 'tent' | 'balcony' | 'garden';
/** Декор: фонтан, сад (деревья), фонари, статуя. */
export type ShopDecorStyle = 'fountain' | 'trees' | 'lamps' | 'statue';
export type ShopStyle = ShopBuildingStyle | ShopDecorStyle;
export type ShopKind = 'building' | 'decor';

/** Позиция каталога (game_settings['shop'], правит основатель). Каждую можно купить один раз. */
export interface ShopItem {
  /** Латиница, цифры, _ и -, до 40 символов. */
  id: string;
  name: string;
  /** Считается по style: декор — fountain | trees | lamps | statue. */
  kind: ShopKind;
  style: ShopStyle;
  /** Цена в монетах, 1–10 000. */
  price: number;
  note: string;
  active: boolean;
  order: number;
}

/** Позиция в GET /game/shop: можно ли купить и почему нельзя. */
export interface ShopItemView extends ShopItem {
  owned: boolean;
  canBuy: boolean;
  why: string | null;
}

/** Курс обмена (game_settings['coinRate']): coinsPerUnit монет = unitSom сомони. */
export interface CoinRate {
  coinsPerUnit: number;
  unitSom: number;
  /** Сколько обменов в месяц (ждут + подтверждены), по умолчанию 1. */
  perMonth: number;
}

/** GET /game/shop. */
export interface ShopView {
  /** Основателю — весь каталог (и выключенные), остальным — активные. */
  buildings: ShopItemView[];
  /** id купленных позиций. */
  owned: string[];
  balance: number;
  /** Курс — только себе; null — обмен выключен. */
  rate: CoinRate | null;
  /** Почему сейчас нельзя обменять; null — можно (от coinsPerUnit монет). */
  exchangeWhy: string | null;
}

/** PUT /game/shop/catalog. */
export interface ShopCatalogInput {
  items: ShopItem[];
}

/** POST /game/shop/buy. */
export interface ShopBuyInput {
  itemId: string;
}

/** PUT /game/coins/rate; coinsPerUnit и unitSom null (или без них) — выключить обмен. */
export interface CoinRateInput {
  coinsPerUnit: number | null;
  unitSom: number | null;
  perMonth?: number;
}

/** Купленное здание или декор — для «Моего города» (GameRewardsService.ownedBuildings). */
export interface OwnedBuilding {
  itemId: string;
  name: string;
  kind: ShopKind;
  style: ShopStyle;
  boughtAt: string;
}

export type CoinExchangeStatus = 'pending' | 'approved' | 'rejected';

/** Заявка «обменять N монет» (только сам человек и основатель). */
export interface CoinExchange {
  id: string;
  userId: string;
  userName: string;
  coins: number;
  /** Сколько сомони выплатит основатель — по курсу на момент заявки. */
  som: number;
  status: CoinExchangeStatus;
  reason: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
}

/** POST /game/coins/exchange — монет, кратно coinsPerUnit. */
export interface CoinExchangeInput {
  coins: number;
}

/** POST /game/coins/exchanges/:id/reject. */
export interface CoinExchangeRejectInput {
  reason?: string;
}
