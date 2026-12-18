/**
 * «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3) — договор сервера и
 * сайта. Поменял здесь — поправь спецификацию и frontend/src/services/schemes.api.ts.
 */

/** Область цифры: '_' — всё агентство, направления WeBrand и свои проекты. */
export type Scope = '_' | 'smm' | 'dev' | 'namo' | 'sabt' | 'samad';
export const SCOPES: readonly Scope[] = ['_', 'smm', 'dev', 'namo', 'sabt', 'samad'];

/** Источники цифр блоков и карточек. */
export type MetSrc = 'fin.in' | 'fin.wait' | 'fin.late' | 'fin.spent' | 'fin.payers' | 'cl.active' | 'cl.pause' | 'cl.tag'
  | 'sl.new' | 'sl.deals' | 'tk.open' | 'smm.content' | 'dev.proj' | 'cast.faces';
export const MET_SRCS: readonly MetSrc[] = [
  'fin.in', 'fin.wait', 'fin.late', 'fin.spent', 'fin.payers', 'cl.active', 'cl.pause', 'cl.tag',
  'sl.new', 'sl.deals', 'tk.open', 'smm.content', 'dev.proj', 'cast.faces',
];

/** Период воронки: месяц ym; 3 месяца по ym включительно; 12 месяцев по ym включительно. */
export type Per = 'm' | 'q' | 'y';
export const PERS: readonly Per[] = ['m', 'q', 'y'];

/** Заявок дошло до этапа: Новый, Контакт, Встреча, КП, Договор, Выиграно. */
export type Steps = [number, number, number, number, number, number];

/** Цифры области: нет данных — ключа нет (на сайте «—»). tk.open дополнительно
 *  отдаёт число по id схемы (см. SchemesData.met). */
export type MetValues = Partial<Record<string, number>>;

export interface LateItem { name: string; amount: number; due: string }

export type FunnelOwnerKey = 'late' | 'pause' | 'churn' | 'wait' | 'lost';

export interface Funnel {
  steps: Record<Per, Steps>;
  got: Record<Per, number | null>;
  who: Record<Per, [name: string, leads: number, won: number, received: number][]>;
  from: Record<Per, [source: string, leads: number, won: number][]>;
  lost: Record<Per, [reason: string, count: number][]>;
  clients: { active: number; pause: number; renewed?: number; prevActive?: number; review?: number };
  money: {
    in: number; plan: number; waiting: number;
    late: { amount: number; count: number; items: LateItem[] };
    pauseMonthly?: number;
    lostLeads: number;
  };
  owners: Partial<Record<FunnelOwnerKey, string>>;
}

export interface Person { id: string; name: string; role: string }

export type OwnerScope = 'smm' | 'dev' | 'namo' | 'sabt' | 'samad';

export interface SchemesData {
  ym: string;
  total: { received: number; spent: number; waiting: number };
  met: Record<MetSrc, MetValues>;
  funnels: { smm: Funnel; dev: Funnel };
  people: Person[];
  owners: Partial<Record<OwnerScope, string>>;
}

/** Доска как её пишет persist() прототипа. */
export interface SavedBoard {
  v: 2;
  nodes: Record<string, unknown>[];
  /** [откуда, куда] или с оформлением [откуда, куда, { c?, dash? }]. */
  links: Array<[string, string] | [string, string, Record<string, unknown>]>;
  groups: Record<string, Record<string, unknown>>;
}

export interface SchemeTask {
  id: string;
  scheme: string;
  key: string;
  title: string;
  assigneeId: string | null;
  assigneeName: string | null;
  /** День срока по Душанбе, YYYY-MM-DD. */
  dueDate: string | null;
  status: string;
  done: boolean;
}
