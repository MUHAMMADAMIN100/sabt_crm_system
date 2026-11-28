/**
 * «Кабинет CEO» — чистые правила без базы (28.11.2026, docs/CEO_SPEC.md §5–7):
 * индексы руководителя и развития, нормы, напоминания, границы недели,
 * разбор 1:1 и пожаров, часы смен. Индексы считает только сервер — фронт
 * формулу не дублирует. Даты — календарные дни по Душанбе (YYYY-MM-DD),
 * хелперы недели и дня — из goals.logic.ts.
 */
import { addDays, dayOfWeek, round1, todayDushanbe, weekStart } from '../goals/goals.logic';
import { shiftDayStats, ShiftPiece } from '../work-shifts/shift-day-stats';
import type {
  CeoAutoField, CeoGrowthKey, CeoIndexColor, CeoIndexPart, CeoIndexResult, CeoIndicatorMeta, CeoLeaderKey,
  CeoNormItem, CeoNorms, CeoReminderKey, CeoReminders, CeoReminderSlot, CeoSourceItem,
} from './ceo.types';

export const CEO_AUTO_FIELDS: CeoAutoField[] = ['workHours', 'oneOnOnePlanned', 'oneOnOneHeld', 'delegated', 'fires'];
export const LEADER_KEYS: CeoLeaderKey[] = ['priorities', 'strategyShare', 'oneOnOne', 'delegated', 'fires'];
export const GROWTH_KEYS: CeoGrowthKey[] = ['learningHours', 'mentorMeetings', 'reflection', 'energy', 'sleepHours'];
export const MAX_PRIORITIES = 3;

/** Нормы по умолчанию — проверены в таблице основателя (§5). */
export const DEFAULT_NORMS: CeoNorms = {
  leader: {
    priorities: { target: 3, weight: 30 },
    strategyShare: { target: 30, weight: 20 },
    oneOnOne: { target: 100, weight: 20 },
    delegated: { target: 5, weight: 10 },
    fires: { target: 5, weight: 20 },
  },
  growth: {
    learningHours: { target: 3, weight: 35 },
    mentorMeetings: { target: 1, weight: 15 },
    reflection: { target: 1, weight: 15 },
    energy: { target: 5, weight: 20 },
    sleepHours: { target: 7, weight: 15 },
  },
  thresholds: { good: 70, warn: 50 },
};

export const DEFAULT_REMINDERS: CeoReminders = {
  plan: { enabled: true, day: 1, time: '09:00' },
  checkin: { enabled: true, day: 5, time: '17:00' },
  repeat: { enabled: true, day: 6, time: '12:00' },
  telegram: true,
};

export const LEADER_META: CeoIndicatorMeta[] = [
  { key: 'priorities', label: 'Приоритеты недели выполнены', targetUnit: 'приоритета', hint: 'выполнено ÷ цель' },
  { key: 'strategyShare', label: 'Доля стратегии в рабочих часах', targetUnit: '% рабочих часов', hint: '(часы стратегии ÷ рабочие часы) ÷ цель' },
  { key: 'oneOnOne', label: 'Встречи 1:1 проведены от плана', targetUnit: '% от плана', hint: 'проведено ÷ запланировано' },
  { key: 'delegated', label: 'Задач делегировано', targetUnit: 'задач', hint: 'делегировано ÷ цель' },
  { key: 'fires', label: 'Пожары и эскалации', targetUnit: 'пожаров — порог', hint: '1 − пожары ÷ порог, не меньше 0' },
];

export const GROWTH_META: CeoIndicatorMeta[] = [
  { key: 'learningHours', label: 'Часы обучения', targetUnit: 'ч', hint: 'часы ÷ цель' },
  { key: 'mentorMeetings', label: 'Встречи с ментором и сильными людьми', targetUnit: 'встреч', hint: 'встречи ÷ цель' },
  { key: 'reflection', label: 'Рефлексия недели заполнена', targetUnit: '', hint: '1, если «Победа» и «Урок» заполнены, иначе 0' },
  { key: 'energy', label: 'Энергия', targetUnit: 'из 5', hint: 'оценка ÷ цель' },
  { key: 'sleepHours', label: 'Сон в среднем', targetUnit: 'ч', hint: 'часы ÷ цель' },
];

const labelOf = (key: string) =>
  [...LEADER_META, ...GROWTH_META].find(m => m.key === key)?.label || key;

// ─── Нормы ──────────────────────────────────────────────────────────────

const finite = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function normItem(raw: any, def: CeoNormItem): CeoNormItem {
  const target = finite(raw?.target);
  const weight = finite(raw?.weight);
  return { target: target ?? def.target, weight: weight ?? def.weight };
}

/** Нормы из базы (пусто = по умолчанию) — недостающее берём из умолчаний. */
export function normalizeNorms(raw: any): CeoNorms {
  const r = raw && typeof raw === 'object' ? raw : {};
  const leader = {} as Record<CeoLeaderKey, CeoNormItem>;
  for (const k of LEADER_KEYS) leader[k] = normItem(r.leader?.[k], DEFAULT_NORMS.leader[k]);
  const growth = {} as Record<CeoGrowthKey, CeoNormItem>;
  for (const k of GROWTH_KEYS) growth[k] = normItem(r.growth?.[k], DEFAULT_NORMS.growth[k]);
  const good = finite(r.thresholds?.good) ?? DEFAULT_NORMS.thresholds.good;
  const warn = finite(r.thresholds?.warn) ?? DEFAULT_NORMS.thresholds.warn;
  return { leader, growth, thresholds: { good, warn } };
}

/** Почему нормы нельзя сохранить — или null. Сумма баллов каждого индекса — 100. */
export function validateNorms(n: CeoNorms): string | null {
  const check = (items: Record<string, CeoNormItem>, name: string): string | null => {
    let sum = 0;
    for (const [key, it] of Object.entries(items)) {
      if (!Number.isInteger(it.weight) || it.weight < 0 || it.weight > 100) {
        return `Баллы показателя «${labelOf(key)}» — целое число от 0 до 100`;
      }
      if (!(it.target > 0) || it.target > 1000) return `Цель показателя «${labelOf(key)}» должна быть больше нуля`;
      sum += it.weight;
    }
    return sum === 100 ? null : `Сумма баллов индекса ${name} должна быть 100 (сейчас ${sum})`;
  };
  const e = check(n.leader, 'руководителя') || check(n.growth, 'развития');
  if (e) return e;
  const { good, warn } = n.thresholds;
  if (!Number.isInteger(good) || !Number.isInteger(warn) || warn < 1 || good > 100 || warn >= good) {
    return 'Пороги цвета: целые числа, «внимание» меньше «в норме», от 1 до 100';
  }
  return null;
}

export function normsEqual(a: CeoNorms, b: CeoNorms): boolean {
  return JSON.stringify(normalizeNorms(a)) === JSON.stringify(normalizeNorms(b));
}

// ─── Напоминания ────────────────────────────────────────────────────────

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const REMINDER_KEYS: CeoReminderKey[] = ['plan', 'checkin', 'repeat'];

function slotOf(raw: any, def: CeoReminderSlot): CeoReminderSlot {
  const day = finite(raw?.day);
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : def.enabled,
    day: day !== null && Number.isInteger(day) && day >= 1 && day <= 7 ? day : def.day,
    time: typeof raw?.time === 'string' && TIME_RE.test(raw.time) ? raw.time : def.time,
  };
}

export function normalizeReminders(raw: any): CeoReminders {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    plan: slotOf(r.plan, DEFAULT_REMINDERS.plan),
    checkin: slotOf(r.checkin, DEFAULT_REMINDERS.checkin),
    repeat: slotOf(r.repeat, DEFAULT_REMINDERS.repeat),
    telegram: typeof r.telegram === 'boolean' ? r.telegram : DEFAULT_REMINDERS.telegram,
  };
}

/** Строгая проверка того, что прислал фронт: молча подменять неверное нельзя. */
export function validateReminders(raw: any): string | null {
  if (!raw || typeof raw !== 'object') return 'Напоминания: неверный формат';
  for (const k of REMINDER_KEYS) {
    const s = raw[k];
    if (!s || typeof s !== 'object') return 'Напоминания: неверный формат';
    if (typeof s.enabled !== 'boolean') return 'Напоминания: неверный формат';
    if (!Number.isInteger(s.day) || s.day < 1 || s.day > 7) return 'День напоминания — от понедельника до воскресенья';
    if (typeof s.time !== 'string' || !TIME_RE.test(s.time)) return 'Время напоминания — в виде ЧЧ:ММ';
  }
  if (typeof raw.telegram !== 'boolean') return 'Напоминания: неверный формат';
  return null;
}

/** Какие напоминания пора отправить в этот час: день совпал и время слота
 *  попадает в текущий час (с его начала, не раньше времени слота). */
export function dueReminders(r: CeoReminders, dow: number, minutesOfDay: number): CeoReminderKey[] {
  return REMINDER_KEYS.filter(k => {
    const s = r[k];
    if (!s.enabled || s.day !== dow) return false;
    const at = Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3, 5));
    return minutesOfDay >= at && minutesOfDay < at + 60;
  });
}

/** День, день недели и минуты по Душанбе. */
export function dushanbeClock(now: Date = new Date()): { date: string; dow: number; minutes: number } {
  const date = todayDushanbe(now);
  const hm = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dushanbe', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(now);
  return { date, dow: dayOfWeek(date), minutes: Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)) };
}

// ─── Неделя ─────────────────────────────────────────────────────────────

/** Душанбе — UTC+5 круглый год (перехода на летнее время нет). */
const TZ_SUFFIX = '+05:00';

/** Понедельник недели (любой день → его понедельник); неверная строка — null. */
export function mondayOf(iso: unknown): string | null {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== iso) return null;
  return weekStart(iso);
}

export const weekEndOf = (ws: string) => addDays(ws, 6);

/** Границы недели пн 00:00 – вс 23:59:59.999 по Душанбе — для сравнения с
 *  timestamptz в SQL (сервер и база живут в UTC). */
export function weekBounds(ws: string): { from: string; to: string } {
  return { from: `${ws}T00:00:00${TZ_SUFFIX}`, to: `${weekEndOf(ws)}T23:59:59.999${TZ_SUFFIX}` };
}

/** К какой неделе (понедельнику по Душанбе) относится момент времени. */
export function weekOfInstant(at: Date | string): string {
  return weekStart(todayDushanbe(new Date(at)));
}

export const roundHalf = (n: number) => Math.round(n * 2) / 2;

// ─── Индексы (§5) ───────────────────────────────────────────────────────

export interface CeoIndexInput {
  /** Выполнено приоритетов; null — приоритетов на неделю нет. */
  prioritiesDone: number | null;
  strategyHours: number | null;
  workHours: number | null;
  oneOnOneHeld: number | null;
  oneOnOnePlanned: number | null;
  delegated: number | null;
  fires: number | null;
  learningHours: number | null;
  mentorMeetings: number | null;
  win: string | null;
  lesson: string | null;
  energy: number | null;
  sleepHours: number | null;
}

const filled = (s: string | null | undefined) => typeof s === 'string' && s.trim().length > 0;
const num = (v: number | null | undefined): number | null =>
  v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

/** Цифра показателя для подписи и доля выполнения (до потолка). */
function measure(key: CeoLeaderKey | CeoGrowthKey, i: CeoIndexInput, target: number): { value: number | null; ratio: number | null } {
  const per = (v: number | null) => (v === null ? { value: null, ratio: null } : { value: v, ratio: v / target });
  switch (key) {
    case 'priorities': return per(num(i.prioritiesDone));
    case 'strategyShare': {
      const s = num(i.strategyHours);
      const w = num(i.workHours);
      // Нет рабочих часов — делить не на что: показатель выпадает.
      if (s === null || w === null || w <= 0) return { value: null, ratio: null };
      const share = (s / w) * 100;
      return { value: round1(share), ratio: share / target };
    }
    case 'oneOnOne': {
      const p = num(i.oneOnOnePlanned);
      const h = num(i.oneOnOneHeld);
      // Не было запланированных 1:1 — показатель выпадает, а не даёт 0.
      if (p === null || p <= 0 || h === null) return { value: null, ratio: null };
      const rate = (h / p) * 100;
      return { value: round1(rate), ratio: rate / target };
    }
    case 'delegated': return per(num(i.delegated));
    case 'fires': {
      const f = num(i.fires);
      if (f === null) return { value: null, ratio: null };
      return { value: f, ratio: Math.max(0, 1 - f / target) };
    }
    case 'learningHours': return per(num(i.learningHours));
    case 'mentorMeetings': return per(num(i.mentorMeetings));
    case 'reflection': {
      const ok = filled(i.win) && filled(i.lesson);
      return { value: ok ? 1 : 0, ratio: ok ? 1 : 0 };
    }
    case 'energy': return per(num(i.energy));
    case 'sleepHours': return per(num(i.sleepHours));
  }
  return { value: null, ratio: null };
}

export function indexColor(value: number | null, t: { good: number; warn: number }): CeoIndexColor {
  if (value === null || value === undefined) return 'none';
  if (value >= t.good) return 'good';
  if (value >= t.warn) return 'warn';
  return 'bad';
}

/**
 * Индекс = round(100 · Σ min(1, dᵢ)·wᵢ / Σ wᵢ с данными). Нет данных —
 * показатель выпадает; данные меньше чем по половине баллов — «мало данных»
 * (null), а не 0. Ноль — это данные.
 */
export function computeIndex(
  keys: Array<CeoLeaderKey | CeoGrowthKey>,
  items: Record<string, CeoNormItem>,
  input: CeoIndexInput,
  thresholds: { good: number; warn: number },
): CeoIndexResult {
  let total = 0;
  let available = 0;
  let sum = 0;
  const parts: CeoIndexPart[] = [];
  for (const key of keys) {
    const norm = items[key];
    const target = Number(norm?.target) || 0;
    const weight = Number(norm?.weight) || 0;
    total += weight;
    const m = target > 0 ? measure(key, input, target) : { value: null, ratio: null };
    const ratio = m.ratio === null ? null : Math.min(1, Math.max(0, m.ratio));
    if (ratio !== null && weight > 0) {
      available += weight;
      sum += ratio * weight;
    }
    parts.push({
      key, label: labelOf(key), value: m.value, target, weight,
      ratio: ratio === null ? null : Math.round(ratio * 1000) / 1000,
      points: ratio === null ? null : round1(ratio * weight),
    });
  }
  const lowData = total <= 0 || available * 2 < total;
  const value = lowData || available <= 0 ? null : Math.round((100 * sum) / available);
  return { value, color: indexColor(value, thresholds), available, total, lowData, parts };
}

export const leaderIndex = (input: CeoIndexInput, norms: CeoNorms): CeoIndexResult =>
  computeIndex(LEADER_KEYS, norms.leader, input, norms.thresholds);

export const growthIndex = (input: CeoIndexInput, norms: CeoNorms): CeoIndexResult =>
  computeIndex(GROWTH_KEYS, norms.growth, input, norms.thresholds);

/** Предупреждения ввода — не ошибки (§8). */
export function weekWarnings(v: { strategyHours: number | null; workHours: number | null }): string[] {
  const out: string[] = [];
  const s = num(v.strategyHours);
  const w = num(v.workHours);
  if (s !== null && w !== null && s > w) {
    out.push('Часы на стратегию больше рабочих часов — проверьте цифры');
  }
  return out;
}

/** «Недель подряд с чек-ином»: от текущей недели (если отправлена) или от
 *  прошлой — назад, пока недели отправлены. */
export function checkinStreak(submitted: Iterable<string>, currentWeek: string): number {
  const set = new Set(submitted);
  let w = set.has(currentWeek) ? currentWeek : addDays(currentWeek, -7);
  let n = 0;
  while (set.has(w)) {
    n++;
    w = addDays(w, -7);
  }
  return n;
}

// ─── Авто-значения (§6) ─────────────────────────────────────────────────

/** Строка встречи: автор, основной исполнитель и шаги исполнителей. */
export interface MeetingRow {
  id: string;
  title: string;
  /** Время встречи — tasks.deadline. */
  deadline: Date | string | null;
  status: string;
  createdById: string | null;
  assigneeId: string | null;
  assigneeIds: string[];
}

export interface OneOnOneItem {
  id: string;
  title: string;
  at: string | null;
  otherId: string;
  status: string;
  held: boolean;
}

/**
 * 1:1 — встреча недели, где основатель автор или участник и ровно один
 * другой человек. Запланировано — все такие, включая отменённые; проведено —
 * не отменена и время прошло (своей отметки «состоялась» у встреч нет).
 */
export function classifyOneOnOnes(rows: MeetingRow[], founderId: string, now: Date): OneOnOneItem[] {
  const out: OneOnOneItem[] = [];
  for (const r of rows) {
    const people = new Set<string>();
    if (r.createdById) people.add(r.createdById);
    if (r.assigneeId) people.add(r.assigneeId);
    for (const id of r.assigneeIds || []) if (id) people.add(id);
    if (!people.has(founderId)) continue;
    people.delete(founderId);
    if (people.size !== 1) continue;
    const at = r.deadline ? new Date(r.deadline) : null;
    const held = r.status !== 'cancelled' && !!at && at.getTime() <= now.getTime();
    out.push({
      id: r.id, title: r.title, at: at ? at.toISOString() : null,
      otherId: [...people][0], status: r.status, held,
    });
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/** Пожары: список минус «не пожар» плюс добавленные вручную. */
export function firesCount(items: Array<{ id: string }>, excluded: string[], added: number): number {
  const ex = new Set(excluded || []);
  return items.filter(i => !ex.has(i.id)).length + Math.max(0, Math.trunc(Number(added) || 0));
}

export interface ShiftRow extends ShiftPiece {
  /** День смены по Душанбе (work_shifts.date). */
  day: string;
}

/** Рабочие часы недели по правилам «Смен»: часы каждого дня отдельно
 *  (перерывы — внутри дня), сумма с округлением до 0,5 ч. Смен нет — null. */
export function weekShiftHours(rows: ShiftRow[], now: number = Date.now()): { hours: number | null; days: CeoSourceItem[] } {
  if (!rows.length) return { hours: null, days: [] };
  const byDay = new Map<string, ShiftRow[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) || []), r]);
  let total = 0;
  const days: CeoSourceItem[] = [];
  for (const day of [...byDay.keys()].sort()) {
    const minutes = shiftDayStats(byDay.get(day)!, now).totalMinutes;
    total += minutes;
    days.push({ id: day, kind: 'shift', title: 'Смена', at: null, person: null, status: null, hours: roundHalf(minutes / 60) });
  }
  return { hours: roundHalf(total / 60), days };
}

// ─── Динамика ───────────────────────────────────────────────────────────

/** Среднее непустых, один знак; пусто — null. */
export function avg(list: Array<number | null | undefined>): number | null {
  const xs = list.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(Number(v))).map(Number);
  if (!xs.length) return null;
  return round1(xs.reduce((s, v) => s + v, 0) / xs.length);
}

const MONTHS_SHORT = ['янв.', 'февр.', 'март', 'апр.', 'май', 'июнь', 'июль', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];

/** «23 нояб.» */
export const weekLabel = (ws: string) => `${Number(ws.slice(8, 10))} ${MONTHS_SHORT[Number(ws.slice(5, 7)) - 1] || ''}`;
/** «нояб. 2026» */
export const monthLabel = (ym: string) => `${MONTHS_SHORT[Number(ym.slice(5, 7)) - 1] || ''} ${ym.slice(0, 4)}`;
