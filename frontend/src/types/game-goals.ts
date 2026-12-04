/**
 * «Личное развитие» в игре (владелец, 05.12.2026) — общий контракт API.
 * Копия этого файла лежит во frontend/src/types/game-goals.ts — менять оба разом.
 *
 * Сотрудник ставит себе цель развития (личную или по бизнесу), основатель
 * одобряет, дальше каждый день «сделал сегодня» — не больше одной отметки в
 * день на цель. От отметок растёт дом цели: участок → фундамент → стены →
 * крыша → почти готово → флаг (цель выполнена). У основателя цели сразу активны.
 *
 * Приватность: свою цель видит сам человек и основатель. Остальным в главном
 * городе — только число домов развития (GoalHouseCount), без названий.
 */

export type GoalKind = 'personal' | 'business';

/**
 * pending — ждёт одобрения основателя (отмечать нельзя);
 * active — одобрена, отмечаем каждый день;
 * done — отметок набралось targetDays, на доме флаг;
 * rejected — основатель отклонил (reason — почему);
 * archived — убрана автором или основателем.
 */
export type GoalStatus = 'pending' | 'active' | 'done' | 'rejected' | 'archived';

/** 0 участок · 1 фундамент · 2 стены · 3 крыша · 4 почти готово · 5 флаг (выполнена). */
export type GoalStage = 0 | 1 | 2 | 3 | 4 | 5;

export interface Goal {
  id: string;
  userId: string;
  /** Имя без фамилии. */
  userName: string;
  title: string;
  kind: GoalKind;
  /** Сколько отметок нужно до флага (7–90). */
  targetDays: number;
  status: GoalStatus;
  /** Сколько дней отмечено всего. */
  checkins: number;
  /** Сегодня (по Душанбе) уже отмечено. */
  checkedToday: boolean;
  /** Дней подряд: от сегодня, если отмечено, иначе от вчера. */
  streak: number;
  stage: GoalStage;
  createdAt: string;
  approvedAt: string | null;
  /** Причина отказа (status = 'rejected'). */
  reason: string | null;
}

/** GET /game/goals. toApprove — только основателю (чужие цели на одобрение), остальным []. */
export interface GoalsView {
  mine: Goal[];
  toApprove: Goal[];
}

/** POST /game/goals. */
export interface GoalCreateInput {
  title: string;
  kind: GoalKind;
  targetDays: number;
}

/** POST /game/goals/:id/reject. */
export interface GoalRejectInput {
  reason?: string;
}

/** Для главного города: сколько домов развития у человека — без названий целей. */
export interface GoalHouseCount {
  /** Строятся (active). */
  building: number;
  /** Достроены, с флагом (done). */
  built: number;
}

export const GOAL_LIMITS = {
  /** Открытых целей (ждут одобрения + активные) у человека — не больше. */
  maxOpen: 3,
  titleMax: 80,
  daysMin: 7,
  daysMax: 90,
  reasonMax: 300,
} as const;

/** Опыт (только для уровня): за отметку и за выполненную цель (флаг). */
export const GOAL_XP = { checkin: 5, done: 50 } as const;

/** v3.1: монеты — немного за отметку дня, больше за выполненную цель (лимиты — как у опыта:
 *  отметка раз в день; цель от 14 дней, не больше одной в неделю). */
export const GOAL_COINS = { checkin: 1, done: 5 } as const;

export const GOAL_STAGE_LABELS: Record<GoalStage, string> = {
  0: 'Участок',
  1: 'Фундамент',
  2: 'Стены',
  3: 'Крыша',
  4: 'Почти готово',
  5: 'Флаг',
};

export const GOAL_KIND_LABELS: Record<GoalKind, string> = {
  personal: 'Личная',
  business: 'По бизнесу',
};
