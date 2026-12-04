/**
 * «Игра» — на что тратить монеты (владелец, 05.12.2026) — общий контракт API.
 * Копия этого файла лежит во frontend/src/types/game-rewards.ts — менять оба разом.
 *
 * Монеты — общая валюта всех ролей (v3.1): за свой результат в срок, по ролям, + бонусы основателя;
 * опыт — только для уровня.
 * Тратятся на награды (game.types RewardDef) и на здания в своём городе (сразу, без одобрения).
 *
 * В игре нет денег (п.15): монеты не меняются на сомони, курса и сумм в ответах нет.
 */

/** Здания для своего города — ключи рисунков фронта (SHOP_STYLES в services/game-coins.api.ts). */
export type ShopBuildingStyle = 'studio' | 'office' | 'workshop' | 'library' | 'tower' | 'bank' | 'lab' | 'hall';
/** Декор: дерево (сад), фонтан, фонарь, клумба. */
export type ShopDecorStyle = 'tree' | 'fountain' | 'lamp' | 'flowers';
export type ShopStyle = ShopBuildingStyle | ShopDecorStyle;
export type ShopKind = 'building' | 'decor';

/** Позиция каталога (game_settings['shop'], правит основатель). Каждую можно купить один раз. */
export interface ShopItem {
  /** Латиница, цифры, _ и -, до 40 символов. */
  id: string;
  name: string;
  /** Считается по styleKey: декор — tree | fountain | lamp | flowers. */
  kind: ShopKind;
  styleKey: ShopStyle;
  /** Цена в монетах, 1–100 000. */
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

/** GET /game/shop. */
export interface ShopView {
  /** Основателю — весь каталог (и выключенные), остальным — активные. */
  buildings: ShopItemView[];
  /** id купленных позиций. */
  owned: string[];
  balance: number;
}

/** Позиция в PUT /game/shop/catalog: note, active, order, kind — необязательны (kind считает сервер). */
export interface ShopItemInput {
  id: string;
  name: string;
  styleKey: ShopStyle;
  price: number;
  kind?: ShopKind;
  note?: string;
  active?: boolean;
  order?: number;
}

/** PUT /game/shop/catalog → ShopView. */
export interface ShopCatalogInput {
  buildings: ShopItemInput[];
}

/** POST /game/shop/buy. */
export interface ShopBuyInput {
  itemId: string;
}

/** Купленное здание или декор — для «Моего города» (GameRewardsService.ownedBuildings). */
export interface OwnedBuilding {
  itemId: string;
  name: string;
  kind: ShopKind;
  styleKey: ShopStyle;
  boughtAt: string;
}
