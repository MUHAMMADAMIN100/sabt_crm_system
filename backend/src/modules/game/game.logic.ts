/**
 * «Игра» — чистые правила без базы (04.12.2026, docs/GAME_SPEC.md §4).
 *
 * Формулы перенесены из макета (biz-tools/world-methods.js, people-methods.js)
 * и ТЗ: уровни и звания, опыт за задачи и недели основателя, серия, квесты дня,
 * стройка домов, Цитадель, битва месяца, коммуналка, тексты с родом,
 * форматирование часов, дней и денег.
 *
 * Все даты — календарные дни по Душанбе в виде YYYY-MM-DD (сервер и CI живут в
 * UTC): переводить момент времени в день — dushanbeDayOf().
 */
import { addDays, daysBetween, shiftYm, weekStart } from '../goals/goals.logic';
import {
  ACHIEVEMENTS, BUILDERS, CEO_LEADER_XP_FROM, CEO_XP_POINTS, CHEST_DECORATIONS, DEFAULT_TITLES,
  GAME_FUNNEL, LEAD_STAGE_LABELS, OVERWORK_HOURS, QUESTS_MAX, RESOURCES, TITLES, UTILITY_NAMES,
  WAR_STARS, WORKDAY_HOURS, XP_POINTS,
} from './game-defaults';
import type { CitadelLevelDef } from './game-defaults';
import type {
  AchievementView, CitadelLevel, CitadelView, CityHouse, CrmStatus, EnergyView, House, LevelInfo,
  PortfolioTown, QuestTask, ResourceView, Utilities,
} from './game.types';

// ─── Числа, слова, даты ─────────────────────────────────────────────────

const NBSP = ' ';
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/** Склонение по числу: plural(3, 'кирпич', 'кирпича', 'кирпичей') → 'кирпича'. */
export function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(Math.trunc(n)) % 10;
  const b = Math.abs(Math.trunc(n)) % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}

/** Число с одним знаком после запятой, по-русски: 1.5 → «1,5», 2 → «2». */
export function fmtNum(v: number): string {
  const r = Math.round((Number(v) || 0) * 10) / 10;
  return String(r).replace('.', ',');
}

/** Деньги как в «Финансах»: «180 000 с.» — пробелы неразрывные, без копеек. */
export function money(v: number | null | undefined): string {
  const n = Math.round(Number(v) || 0);
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return `${n < 0 ? '-' : ''}${digits}${NBSP}с.`;
}

/** «6 дек» */
export function dayLabel(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1] ?? ''}`.trim();
}

/** «31 декабря» */
export function dayLabelLong(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS_GEN[Number(iso.slice(5, 7)) - 1] ?? ''}`.trim();
}

/** День по Душанбе для момента времени (Date, ISO-строка); пусто/ошибка — null. */
export function dushanbeDayOf(at: Date | string | null | undefined): string | null {
  if (!at) return null;
  const d = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(d);
}

/** Сколько осталось работы, как fmt() в макете: «сейчас», «5 ч», «2 дн 3 ч».
 *  Рабочий день — 8 ч. */
export function fmtHours(hours: number): string {
  const h = Math.round((Number(hours) || 0) * 10) / 10;
  if (h <= 0) return 'сейчас';
  if (h <= WORKDAY_HOURS) return `${fmtNum(h)} ч`;
  const d = Math.floor(h / WORKDAY_HOURS);
  const r = Math.round((h - d * WORKDAY_HOURS) * 10) / 10;
  return `${d} дн${r ? ` ${fmtNum(r)} ч` : ''}`;
}

/** Когда закончится работа на столько часов, как day() в макете:
 *  «сегодня», «завтра», дальше — дата «6 дек» (выходные не пропускаем). */
export function dayWord(hours: number, todayIso: string): string {
  const off = Math.max(0, Math.ceil((Number(hours) || 0) / WORKDAY_HOURS) - 1);
  if (off === 0) return 'сегодня';
  if (off === 1) return 'завтра';
  return dayLabel(addDays(todayIso, off));
}

/** «12 мин», «1 ч 5 мин». */
export function fmtMinutes(min: number): string {
  const m = Math.max(0, Math.round(Number(min) || 0));
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return `${h} ч${r ? ` ${r} мин` : ''}`;
}

/** Рост к прошлой неделе. */
export function trendOf(week: number, lastWeek: number): 'up' | 'down' | 'flat' {
  return week > lastWeek ? 'up' : week < lastWeek ? 'down' : 'flat';
}

/** Процент выполнения 0..100 (план 0 — 0). */
export function pctOf(done: number, plan: number): number {
  if (!(plan > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((done / plan) * 100)));
}

// ─── Род: «пришёл / пришла» ─────────────────────────────────────────────

/** Мужская форма → женская. Только целые слова. */
const FEMININE: Record<string, string> = {
  'пришёл': 'пришла', 'пришел': 'пришла', 'ушёл': 'ушла', 'ушел': 'ушла', 'вышел': 'вышла',
  'опоздал': 'опоздала', 'занят': 'занята', 'свободен': 'свободна', 'отметился': 'отметилась',
  'предупредил': 'предупредила', 'закрыл': 'закрыла', 'сдал': 'сдала', 'сделал': 'сделала',
  'выполнил': 'выполнила', 'получил': 'получила', 'открыл': 'открыла', 'был': 'была',
  'болен': 'больна', 'вернулся': 'вернулась', 'начал': 'начала', 'взял': 'взяла', 'прислал': 'прислала',
};
const FEMININE_RE = new RegExp(
  `(?<![А-Яа-яЁё])(${Object.keys(FEMININE).sort((a, b) => b.length - a.length).join('|')})(?![А-Яа-яЁё])`,
  'giu',
);

/** Текст в мужском роде → в роде человека: genderize('пришёл в 09:12, опоздал на 12 мин', 'f')
 *  → 'пришла в 09:12, опоздала на 12 мин'. Заглавная буква сохраняется. */
export function genderize(text: string, gender: 'm' | 'f'): string {
  if (gender !== 'f' || !text) return text;
  return text.replace(FEMININE_RE, (word: string) => {
    const f = FEMININE[word.toLowerCase()];
    if (!f) return word;
    return word[0] !== word[0].toLowerCase() ? f[0].toUpperCase() + f.slice(1) : f;
  });
}

/** Выбор формы по роду: byGender('f', 'свободен', 'свободна'). */
export function byGender(gender: 'm' | 'f', m: string, f: string): string {
  return gender === 'f' ? f : m;
}

/** Мужские имена на -а/-я (чтобы не принять за женские). */
const MALE_A_NAMES = new Set(['илья', 'никита', 'муса', 'иса', 'кузьма', 'фома', 'лука', 'данила', 'савва', 'мирзо']);

/** Род по имени — запасной вариант, пока человек не выбрал внешность в игре.
 *  Женские фамилии -ова/-ева/-ина/-ая или имя на -а/-я → 'f'; таджикские
 *  фамилии -зода/-заде — без рода, их пропускаем. */
export function guessGender(name: string | null | undefined): 'm' | 'f' {
  const words = String(name || '').toLowerCase().split(/[\s.,]+/).filter(Boolean);
  for (const w of words) {
    if (w.endsWith('зода') || w.endsWith('заде') || MALE_A_NAMES.has(w)) continue;
    if (/(ова|ева|ёва|ина|ая)$/.test(w)) return 'f';
    if (/[ая]$/.test(w)) return 'f';
  }
  return 'm';
}

/** Имя в игре — только имя, без фамилии и должности (04.12.2026, владелец). */
export function firstName(name: string | null | undefined): string {
  return nameParts(name).first;
}

/** Окончания фамилий (05.12.2026): у части людей в CRM «Фамилия Имя» — Бобоев, Завков, Исроилзода, Туразода. */
const SURNAME_ENDINGS = ['ова', 'ева', 'ёва', 'ина', 'зода', 'заде', 'иён', 'ов', 'ев', 'ёв', 'ин', 'ён', 'ян', 'ий'];
/** Явные фамилии: у имён так не бывает (а -ина, -ий, -ин бывают: Сабрина, Нигина, Дмитрий, Амин). */
const STRONG_SURNAME_ENDINGS = ['ова', 'ева', 'ёва', 'зода', 'заде', 'ов', 'ев', 'ёв'];

const endsWithAny = (word: string, endings: string[]) => {
  const w = String(word || '').toLowerCase();
  return endings.some(e => w.length >= e.length + 2 && w.endsWith(e));
};

/** Слово похоже на фамилию: кончается на ов/ев/ин/зода/… и длиннее окончания хотя бы на 2 буквы. */
export function looksLikeSurname(word: string): boolean {
  return endsWithAny(word, SURNAME_ENDINGS);
}

/**
 * Имя и фамилия из записи CRM. Обычно «Имя Фамилия». Запись «Фамилия Имя» (имя — второе
 * слово), если первое слово похоже на фамилию, а второе есть и на фамилию не похоже; или
 * первое — явная фамилия (-ов, -ева, -зода…), а второе — нет («Туразода Сабрина»).
 */
export function nameParts(name: string | null | undefined): { first: string; last: string } {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && looksLikeSurname(parts[0])) {
    const strongFirst = endsWithAny(parts[0], STRONG_SURNAME_ENDINGS);
    const secondIsSurname = strongFirst ? endsWithAny(parts[1], STRONG_SURNAME_ENDINGS) : looksLikeSurname(parts[1]);
    if (!secondIsSurname) return { first: parts[1], last: parts[0] };
  }
  return { first: parts[0] || '', last: parts[1] || '' };
}

/** Имена людей для игры: только имя; у тёзок — плюс первая буква фамилии («Азам К.»). */
export function gameNames(users: { id: string; name: string }[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const u of users) {
    const f = firstName(u.name).toLowerCase();
    count.set(f, (count.get(f) || 0) + 1);
  }
  return new Map(users.map(u => {
    const { first, last } = nameParts(u.name);
    return [u.id, (count.get(first.toLowerCase()) || 0) > 1 && last ? `${first} ${last[0]}.` : first];
  }));
}

// ─── Уровни и звания ────────────────────────────────────────────────────

/** Опыт на начало уровня n: 100·n(n−1)/2 → 1:0, 2:100, 3:300, 4:600, 5:1000… */
export function levelStart(n: number): number {
  return (100 * n * (n - 1)) / 2;
}

/** Упразднённая роль designer → video_editor (18.11.2026); пусто — employee. */
export function normRole(role: string | null | undefined): string {
  if (!role) return 'employee';
  return role === 'designer' ? 'video_editor' : role;
}

export function titlesFor(role: string | null | undefined): string[] {
  return TITLES[normRole(role)] ?? DEFAULT_TITLES;
}

/** Новое звание: у сотрудников каждые 3 уровня, у основателя — каждые 4. */
export function titleStep(role: string | null | undefined): number {
  return normRole(role) === 'founder' ? 4 : 3;
}

export function titleOf(role: string | null | undefined, level: number): string {
  const list = titlesFor(role);
  return list[Math.min(list.length - 1, Math.floor((Math.max(1, level) - 1) / titleStep(role)))];
}

/** Уровень, прогресс к следующему и звание по роли. */
export function levelOf(xp: number, role: string | null | undefined): LevelInfo {
  const x = Math.max(0, Math.floor(Number(xp) || 0));
  // Корень уравнения 100·n(n−1)/2 = x — сразу близко к ответу, дальше уточняем.
  let n = Math.max(1, Math.floor((1 + Math.sqrt(1 + x / 12.5)) / 2));
  while (levelStart(n + 1) <= x) n++;
  while (n > 1 && levelStart(n) > x) n--;
  const from = levelStart(n);
  const to = levelStart(n + 1);
  const need = to - from;
  const into = x - from;
  const list = titlesFor(role);
  const step = titleStep(role);
  const idx = Math.min(list.length - 1, Math.floor((n - 1) / step));
  const hasNext = idx < list.length - 1;
  return {
    level: n, from, to, into, need,
    pct: Math.round((into / need) * 100),
    title: list[idx],
    nextTitle: hasNext ? list[idx + 1] : null,
    levelsToNextTitle: hasNext ? (idx + 1) * step + 1 - n : null,
  };
}

/** Таблица порогов для «Правил». */
export function levelThresholds(max = 15): { level: number; from: number }[] {
  return Array.from({ length: max }, (_, i) => ({ level: i + 1, from: levelStart(i + 1) }));
}

// ─── Опыт за задачи ─────────────────────────────────────────────────────

export type TaskTiming = 'early' | 'onTime' | 'late';

/** Как закрыта задача (ТЗ §2): день сдачи по Душанбе ≤ дня дедлайна — в срок,
 *  на день и больше раньше — раньше, иначе поздно. Без дедлайна или без дня
 *  сдачи — null (не считается, как в KPI). */
export function taskTiming(deadlineDay: string | null | undefined, doneDay: string | null | undefined): TaskTiming | null {
  if (!deadlineDay || !doneDay) return null;
  if (doneDay < deadlineDay) return 'early';
  if (doneDay === deadlineDay) return 'onTime';
  return 'late';
}

export function xpOfTiming(t: TaskTiming | null): number {
  return t ? XP_POINTS[t] : 0;
}

export interface TaskDoneRow {
  /** День дедлайна по Душанбе; null — без дедлайна. */
  deadlineDay: string | null;
  /** День, когда задача закрыта (по Душанбе). */
  doneDay: string | null;
}

export interface TasksXp {
  xp: number;
  early: number;
  onTime: number;
  late: number;
  /** Кирпичи = закрытые в срок, включая «раньше». Поздно — 0. */
  bricks: number;
  /** Сколько задач с дедлайном посчитано. */
  counted: number;
  /** Доля в срок, % (null — нечего считать). */
  onTimePct: number | null;
}

/** Опыт и кирпичи по закрытым задачам: в срок +10, раньше +15, поздно +3. */
export function xpOfTasks(rows: TaskDoneRow[]): TasksXp {
  const r: TasksXp = { xp: 0, early: 0, onTime: 0, late: 0, bricks: 0, counted: 0, onTimePct: null };
  for (const row of rows || []) {
    const t = taskTiming(row.deadlineDay, row.doneDay);
    if (!t) continue;
    r[t]++;
    r.counted++;
    r.xp += XP_POINTS[t];
  }
  r.bricks = r.early + r.onTime;
  r.onTimePct = r.counted ? Math.round((r.bricks / r.counted) * 100) : null;
  return r;
}

// ─── Опыт основателя ────────────────────────────────────────────────────

/** Неделя «Кабинета CEO» для опыта (ceo_weeks + приоритеты). */
export interface CeoWeekXpInput {
  prioritiesDone: number;
  oneOnOneHeld?: number | null;
  delegated?: number | null;
  /** Итоги недели отправлены (submittedAt). */
  submitted: boolean;
  leaderIndex?: number | null;
  strategyHours?: number | null;
}

const pos = (v: number | null | undefined) => Math.max(0, Number(v) || 0);

/** Опыт одной недели: приоритет +30, 1:1 +20, делегировано +15 за задачу,
 *  итоги +25, индекс руководителя 70+ — +50, час стратегии +5 (полные часы). */
export function ceoWeekXp(w: CeoWeekXpInput): number {
  return (
    pos(w.prioritiesDone) * CEO_XP_POINTS.priority
    + pos(w.oneOnOneHeld) * CEO_XP_POINTS.oneOnOne
    + pos(w.delegated) * CEO_XP_POINTS.delegated
    + (w.submitted ? CEO_XP_POINTS.checkin : 0)
    + ((Number(w.leaderIndex) || 0) >= CEO_LEADER_XP_FROM ? CEO_XP_POINTS.leader : 0)
    + Math.floor(pos(w.strategyHours)) * CEO_XP_POINTS.strategyHour
  );
}

/** Опыт основателя за все переданные недели (отправленные и текущую). */
export function xpOfCeoWeeks(weeks: CeoWeekXpInput[]): number {
  return (weeks || []).reduce((s, w) => s + ceoWeekXp(w), 0);
}

// ─── Серия ──────────────────────────────────────────────────────────────

export interface StreakDay {
  date: string;
  /** Рабочий день по графику. */
  workday: boolean;
  /** Отсутствие или отпуск — день пропускается (не рвёт и не продлевает серию). */
  absent?: boolean;
  /** Был пропущенный дедлайн: задача с дедлайном в этот день не закрыта до его конца. */
  missed: boolean;
  /** Просрочку закрыли за 24 ч и восстановление недели ещё не использовано. */
  rescued?: boolean;
}

export interface StreakResult {
  /** Рабочих дней подряд без пропущенного дедлайна — до последнего дня. */
  streak: number;
  /** Лучшая серия за переданный период. */
  best: number;
  /** Последний день, который оборвал серию (null — не обрывалась). */
  lastMissed: string | null;
  /** Какой была бы серия, если «спасти» lastMissed. */
  ifRescued: number;
}

/** Серия (ТЗ §4): подряд идущие рабочие дни без пропущенного дедлайна.
 *  Выходные, отсутствия и отпуск пропускаются. «Спасённый» день считается
 *  обычным. Сегодняшний день не пропущен, пока не кончился, — это решает тот,
 *  кто собирает days. */
export function streakOf(days: StreakDay[]): StreakResult {
  const sorted = [...(days || [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let run = 0;
  let best = 0;
  let lastMissed: string | null = null;
  let before = 0;
  for (const d of sorted) {
    if (!d.workday || d.absent) continue;
    if (d.missed && !d.rescued) {
      lastMissed = d.date;
      before = run;
      run = 0;
      continue;
    }
    run++;
    if (run > best) best = run;
  }
  return { streak: run, best, lastMissed, ifRescued: lastMissed ? before + 1 + run : run };
}

/** Восстановить серию можно раз в неделю (пн–вс по Душанбе). */
export function restoreAllowed(lastUsedDay: string | null | undefined, todayIso: string): boolean {
  if (!lastUsedDay) return true;
  return weekStart(lastUsedDay) !== weekStart(todayIso);
}

/** Подсказка «вернуть серию». */
export function restoreText(title: string, ifRescued: number): string {
  return `Закройте «${title}» за 24 ч — серия ${ifRescued} ${plural(ifRescued, 'день', 'дня', 'дней')} вернётся`;
}

// ─── Квесты дня и сундук ────────────────────────────────────────────────

export interface QuestCandidate {
  taskId: string;
  title: string;
  /** Как отдать на экран (дедлайн задачи). */
  deadline: string | null;
  /** День дедлайна по Душанбе. */
  deadlineDay: string | null;
  fromFounder: boolean;
  projectName?: string | null;
  done: boolean;
  /** День закрытия по Душанбе (для закрытых). */
  doneDay?: string | null;
  /** v3: вес сложности ×1/×2/×3 (нет — ×1). */
  weight?: number | null;
}

/** Группа квеста: 0 — просрочено, 1 — дедлайн сегодня, 2 — указ основателя; null — не квест. */
function questGroup(t: QuestCandidate, today: string): number | null {
  if (t.deadlineDay && t.deadlineDay < today) return 0;
  if (t.deadlineDay === today) return 1;
  if (t.fromFounder) return 2;
  return null;
}

/** Квесты дня (ТЗ §4) — до 3 задач: сначала просроченные, затем с дедлайном
 *  сегодня, затем указы основателя. Закрытые сегодня остаются на своём месте
 *  (чтобы «все три закрыты» было видно), закрытые раньше — не квесты.
 *  Опыт — сколько даст (или дала) задача. */
export function pickQuests(tasks: QuestCandidate[], todayIso: string, max: number = QUESTS_MAX): QuestTask[] {
  return (tasks || [])
    .filter(t => !t.done || t.doneDay === todayIso)
    .map(t => ({ t, g: questGroup(t, todayIso) }))
    .filter((x): x is { t: QuestCandidate; g: number } => x.g !== null)
    .sort((a, b) => a.g - b.g
      || (a.t.deadlineDay ?? '9999').localeCompare(b.t.deadlineDay ?? '9999')
      || a.t.title.localeCompare(b.t.title, 'ru')
      || a.t.taskId.localeCompare(b.t.taskId))
    .slice(0, Math.max(0, max))
    .map(({ t }) => {
      const doneDay = t.done ? (t.doneDay ?? todayIso) : todayIso;
      const timing = taskTiming(t.deadlineDay, doneDay);
      const n = Math.round(Number(t.weight));
      const weight = (n >= 3 ? 3 : n === 2 ? 2 : 1) as 1 | 2 | 3;
      return {
        taskId: t.taskId,
        title: t.title,
        deadline: t.deadline,
        late: timing === 'late',
        fromFounder: !!t.fromFounder,
        xp: xpOfTiming(timing) * weight,
        projectName: t.projectName ?? null,
        done: !!t.done,
        kind: 'task' as const,
        weight,
      };
    });
}

/** Сундук можно открыть: квесты дня есть и все закрыты. */
export function chestReady(quests: QuestTask[]): boolean {
  return (quests || []).length > 0 && quests.every(q => q.done);
}

/** Украшение за сундук: первое, которого ещё нет; все есть — по кругу. */
export function nextDecoration(owned: string[]): string {
  const have = new Set(owned || []);
  const free = CHEST_DECORATIONS.find(d => !have.has(d));
  return free ?? CHEST_DECORATIONS[(owned || []).length % CHEST_DECORATIONS.length];
}

// ─── Дома ───────────────────────────────────────────────────────────────

/** Стадия стройки месяца по проценту. */
export function houseStage(pct: number): House['stage'] {
  if (pct >= 100) return 'done';
  if (pct >= 60) return 'roof';
  if (pct >= 25) return 'walls';
  if (pct > 0) return 'foundation';
  return 'pit';
}

/** Сколько должно быть сделано к сегодняшнему дню (сегодня включительно),
 *  если идти ровно: plan × прошедшие дни / дни периода. */
export function expectedByNow(i: { plan: number; start: string; end: string; today: string }): number {
  const total = daysBetween(i.start, i.end) + 1;
  if (total <= 0) return 0;
  const passed = Math.max(0, Math.min(total, daysBetween(i.start, i.today) + 1));
  return Math.round((pos(i.plan) * passed) / total);
}

export interface HouseStateInput {
  plan: number;
  done: number;
  expected: number;
  /** Число просрочек (или есть/нет). */
  late?: number | boolean;
  /** Что просрочено («Отчёт за ноябрь»). */
  lateWhat?: string | null;
  /** Риск («Продление договора под вопросом»). */
  risk?: string | null;
}

/** Состояние дома: просрочка → риск → выполнено → по графику / чуть отстаёт /
 *  отстаёт (меньше 60% от нужного к сегодня). */
export function houseState(i: HouseStateInput): { state: House['state']; stateText: string } {
  const lateN = typeof i.late === 'boolean' ? (i.late ? 1 : 0) : pos(i.late);
  if (lateN > 0) {
    return {
      state: 'late',
      stateText: i.lateWhat ? `просрочка: ${i.lateWhat}` : lateN > 1 ? `просрочек: ${lateN}` : 'есть просрочка',
    };
  }
  if (i.risk) return { state: 'risk', stateText: i.risk };
  if (!(i.plan > 0)) return { state: 'ok', stateText: 'план не задан' };
  if (i.done >= i.plan) return { state: 'done', stateText: 'план выполнен' };
  if (i.done >= i.expected) return { state: 'ok', stateText: 'идёт по графику' };
  if (i.done < i.expected * 0.6) {
    return { state: 'behind', stateText: `отстаёт: к сегодня нужно ${i.expected}, сделано ${i.done}` };
  }
  return { state: 'slow', stateText: 'чуть отстаёт от графика' };
}

/** Темп: «чтобы успеть к 31 декабря — 1,2 в день»; у съёмок и монтажа — сколько осталось. */
export function paceText(i: { plan: number; done: number; today: string; end: string; kind?: House['kind'] }): string {
  if (!(i.plan > 0)) return 'план не задан';
  const left = Math.max(0, i.plan - i.done);
  if (left === 0) return 'план выполнен';
  const days = daysBetween(i.today, i.end) + 1;
  const endText = dayLabelLong(i.end);
  if (days <= 0) return `срок прошёл, не сделано: ${left}`;
  if (i.kind === 'shoots') return `до ${endText} осталось съёмок: ${left}`;
  if (i.kind === 'edit') return `до ${endText} осталось работ: ${left}`;
  const perDay = left / days;
  if (perDay >= 1) return `чтобы успеть к ${endText} — ${fmtNum(perDay)} в день`;
  return `чтобы успеть к ${endText} — ${left} за ${days} ${plural(days, 'день', 'дня', 'дней')}`;
}

/** Уровень дома = сколько последних периодов подряд выполнено по плану.
 *  history — от старых к новым, без текущего месяца. */
export function houseLevel(history: boolean[]): number {
  let n = 0;
  for (let i = (history || []).length - 1; i >= 0 && history[i]; i--) n++;
  return n;
}

/** Дом продажника: этажи = этап воронки. Неизвестный этап — первый этаж. */
export function funnelView(status: string): { funnel: NonNullable<House['funnel']>; floors: number; pct: number; stageName: string } {
  const idx = Math.max(0, (GAME_FUNNEL as readonly string[]).indexOf(status));
  return {
    funnel: GAME_FUNNEL.map((f, k) => ({ name: LEAD_STAGE_LABELS[f], done: k <= idx, now: k === idx })),
    floors: idx + 1,
    pct: Math.round(((idx + 1) / GAME_FUNNEL.length) * 100),
    stageName: LEAD_STAGE_LABELS[GAME_FUNNEL[idx]],
  };
}

// ─── Коммуналка ─────────────────────────────────────────────────────────

export interface UtilitiesInput {
  ai: boolean | null;
  tg: boolean | null;
  /** null — сегодня не рабочий день / отпуск. */
  shift: boolean | null;
  /** Если не задан — считается по weekHours. */
  rest?: boolean | null;
  weekHours?: number | null;
}

/** Сад: за неделю пн–вс не больше 45 ч. Нет данных — null. */
export function restOk(weekHours: number | null | undefined): boolean | null {
  if (weekHours === null || weekHours === undefined || !Number.isFinite(Number(weekHours))) return null;
  return Number(weekHours) <= OVERWORK_HOURS;
}

/** «не хватает: свет, вода» / «всё подключено». null (не сегодня) — не считается выключенным. */
export function utilitiesSummary(u: Pick<UtilitiesInput, 'ai' | 'tg' | 'shift' | 'rest'>): { summary: string; offCount: number } {
  const off = UTILITY_NAMES.filter(x => u[x.key] === false);
  return {
    summary: off.length ? `не хватает: ${off.map(x => x.name.toLowerCase()).join(', ')}` : 'всё подключено',
    offCount: off.length,
  };
}

/** Полная коммуналка дома для ответа API. */
export function buildUtilities(u: UtilitiesInput): Utilities {
  const weekHours = u.weekHours === undefined || u.weekHours === null ? null : Math.round(Number(u.weekHours) * 10) / 10;
  const rest = u.rest === undefined ? restOk(weekHours) : u.rest;
  const base = { ai: u.ai, tg: u.tg, shift: u.shift, rest };
  return { ...base, weekHours, ...utilitiesSummary(base) };
}

// ─── Смена: статус и текст с родом ──────────────────────────────────────

export interface ShiftTextInput {
  status: CrmStatus['status'];
  /** «09:12» — когда пришёл. */
  startedLabel: string | null;
  /** На сколько опоздал сегодня, мин. */
  lateMin: number | null;
  /** До какого дня отпуск (YYYY-MM-DD). */
  vacationTill?: string | null;
}

/** «пришла в 09:12, опоздала на 12 мин» / «пришёл в 08:52 — вовремя» / «в отпуске до 7 дек». */
export function shiftStatusText(i: ShiftTextInput, gender: 'm' | 'f'): string {
  switch (i.status) {
    case 'vacation': return `в отпуске${i.vacationTill ? ` до ${dayLabel(i.vacationTill)}` : ''}`;
    case 'sick': return 'на больничном';
    case 'off': return 'сегодня выходной';
    case 'absent': return genderize('ещё не отметился', gender);
    default: break;
  }
  if (!i.startedLabel) return genderize('ещё не отметился', gender);
  const late = pos(i.lateMin);
  let s = `пришёл в ${i.startedLabel}${late > 0 ? `, опоздал на ${fmtMinutes(late)}` : ' — вовремя'}`;
  if (i.status === 'paused') s += ', сейчас перерыв';
  if (i.status === 'closed') s += ', смена закрыта';
  return genderize(s, gender);
}

/** Настроение человечка по смене. */
export function shiftMood(status: CrmStatus['status'], lateMin: number | null): CrmStatus['mood'] {
  if (status === 'vacation' || status === 'sick') return 'vacation';
  if (status === 'absent') return 'absent';
  return pos(lateMin) > 0 ? 'late' : 'ok';
}

/** Что видят чужие у дома (без опозданий): на работе / перерыв / дома (ушёл или
 *  ещё не отметился) / в отпуске / выходной. */
export function presenceOf(status: CrmStatus['status']): CityHouse['presence'] {
  if (status === 'working') return 'working';
  if (status === 'paused') return 'break';
  if (status === 'vacation' || status === 'sick') return 'vacation';
  if (status === 'off') return 'off';
  return 'away';
}

// ─── Цитадель и ресурсы ─────────────────────────────────────────────────

export interface CitadelResources {
  /** v3: результаты бизнесов (штуки, не деньги); null — источник не ответил. */
  gold: number | null;
  bricks: number;
  crystals: number;
}

export interface CitadelRates {
  /** v3: результатов бизнесов за последние 30 дней; null/0 — нет данных. */
  goldPerMonth: number | null;
  bricksPerDay: number;
  crystalsPerWeek: number;
}

export type CitadelReq = CitadelView['req'][number];

/** «готово», «через 3 дн», «через ~2 нед», «через ~4 мес»; −1 — «не растёт». */
export function daysText(d: number): string {
  if (d === 0) return 'готово';
  if (d < 0) return 'не растёт';
  if (d < 7) return `через ${d} дн`;
  if (d < 60) return `через ~${Math.round(d / 7)} нед`;
  // Больше года — честнее сказать, что при таком темпе не дождаться.
  if (d > 365) return 'при нынешнем темпе — больше года';
  return `через ~${Math.round(d / 30)} мес`;
}

/** Дней до нужного при текущем приросте в день: 0 — уже есть, −1 — не растёт / нет данных. */
function daysTo(have: number | null, need: number, perDay: number): number {
  if (have === null || have === undefined) return -1;
  if (have >= need) return 0;
  if (!(perDay > 0)) return -1;
  return Math.ceil((need - have) / perDay);
}

const levelByNum = (levels: CitadelLevelDef[], n: number) => (levels || []).find(l => l.level === n) ?? null;

export interface CitadelReqResult {
  nextLevel: number | null;
  nextName: string | null;
  task: string | null;
  unlocks: string | null;
  req: CitadelReq[];
  ready: boolean;
  bottleneck: string | null;
  etaText: string;
}

/**
 * Требования следующего уровня Цитадели (логика clanOut() из people-methods.js):
 * у каждого ресурса — сколько есть, сколько нужно, через сколько дней при
 * текущем приросте; узкое место — ресурс, которого ждать дольше всех.
 * showGold = false — суммы золота скрыты (null), проценты и сроки остаются.
 */
export function citadelReq(
  resources: CitadelResources,
  level: number,
  levels: CitadelLevelDef[],
  rates: CitadelRates,
  showGold = true,
): CitadelReqResult {
  const next = levelByNum(levels, level + 1);
  if (!next) {
    return {
      nextLevel: null, nextName: null, task: null, unlocks: null, req: [], ready: false, bottleneck: null,
      etaText: 'Цитадель построена полностью',
    };
  }
  const goldDays = daysTo(resources.gold, next.need.gold, pos(rates.goldPerMonth) / 30);
  const rows: { key: CitadelReq['key']; have: number | null; need: number; days: number; noAccount?: boolean }[] = [
    { key: 'gold', have: resources.gold, need: next.need.gold, days: goldDays, noAccount: resources.gold === null },
    { key: 'bricks', have: pos(resources.bricks), need: next.need.bricks, days: daysTo(pos(resources.bricks), next.need.bricks, pos(rates.bricksPerDay)) },
    { key: 'crystals', have: pos(resources.crystals), need: next.need.crystals, days: daysTo(pos(resources.crystals), next.need.crystals, pos(rates.crystalsPerWeek) / 7) },
  ];
  const req: CitadelReq[] = rows.map(r => {
    const hide = r.key === 'gold' && !showGold;
    return {
      key: r.key,
      name: RESOURCES[r.key].name,
      have: hide ? null : r.have,
      need: hide ? null : r.need,
      pct: r.have === null ? 0 : r.need > 0 ? Math.min(100, Math.round((r.have / r.need) * 100)) : 100,
      days: r.days,
      etaText: r.noAccount ? 'нет данных' : daysText(r.days),
    };
  });
  // Узкое место: «не растёт» (−1) хуже любого срока.
  const weight = (d: number) => (d < 0 ? Number.POSITIVE_INFINITY : d);
  let worst: CitadelReq | null = null;
  for (const q of req) if (!worst || weight(q.days) > weight(worst.days)) worst = q;
  const ready = req.every(q => q.days === 0);
  let etaText = 'Можно улучшать!';
  if (!ready && worst) {
    const what = RESOURCES[worst.key].what;
    etaText = worst.days > 0
      ? `Цитадель ур. ${next.level} ${worst.etaText} — узкое место: ${worst.name.toLowerCase()} (${what})`
      : `Цитадель ур. ${next.level} — узкое место: ${worst.name.toLowerCase()} (${worst.etaText})`;
  }
  return {
    nextLevel: next.level,
    nextName: next.name,
    task: next.task ?? null,
    unlocks: next.unlocks ?? null,
    req,
    ready,
    bottleneck: ready || !worst ? null : worst.name,
    etaText,
  };
}

/** Уровни Цитадели для экрана: золото — только основателю. */
export function citadelLevelsView(levels: CitadelLevelDef[], current: number, showGold: boolean): CitadelLevel[] {
  return [...(levels || [])].sort((a, b) => a.level - b.level).map(l => ({
    level: l.level,
    name: l.name,
    need: { gold: showGold ? l.need.gold : null, bricks: l.need.bricks, crystals: l.need.crystals },
    task: l.task ?? null,
    unlocks: l.unlocks,
    done: l.level <= current,
    current: l.level === current,
  }));
}

/** Три ресурса клана: процент — от требования следующего уровня (максимум — 100). */
export function resourceViews(
  resources: CitadelResources,
  level: number,
  levels: CitadelLevelDef[],
  rates: CitadelRates,
  showGold: boolean,
): ResourceView[] {
  const next = levelByNum(levels, level + 1);
  const pctTo = (have: number | null, need: number | undefined) =>
    have === null ? 0 : !next || !(Number(need) > 0) ? 100 : Math.min(100, Math.round((have / Number(need)) * 100));
  const bricksRate = pos(rates.bricksPerDay);
  const crystalsRate = pos(rates.crystalsPerWeek);
  const goldRate = pos(rates.goldPerMonth);
  return [
    {
      key: 'gold', name: RESOURCES.gold.name, what: RESOURCES.gold.what,
      value: showGold ? resources.gold : null,
      need: showGold && next ? next.need.gold : null,
      pct: pctTo(resources.gold, next?.need.gold),
      // v3: золото — штуки (результаты бизнесов), не сомони.
      rateText: showGold && goldRate > 0 ? `+${fmtNum(goldRate)} в месяц` : null,
    },
    {
      key: 'bricks', name: RESOURCES.bricks.name, what: RESOURCES.bricks.what,
      value: pos(resources.bricks), need: next ? next.need.bricks : null,
      pct: pctTo(pos(resources.bricks), next?.need.bricks),
      rateText: bricksRate > 0 ? `+${fmtNum(bricksRate)} в день` : null,
    },
    {
      key: 'crystals', name: RESOURCES.crystals.name, what: RESOURCES.crystals.what,
      value: pos(resources.crystals), need: next ? next.need.crystals : null,
      pct: pctTo(pos(resources.crystals), next?.need.crystals),
      rateText: crystalsRate > 0 ? `+${fmtNum(crystalsRate)} в неделю` : null,
    },
  ];
}

/** Прогноз фонда (только основателю): «при 20 000 с. в месяц — к концу июня 2027 (6 мес.)».
 *  Взносы — в конце месяца, текущий месяц не считается (как whenAt() в макете).
 *  Накоплено — «нужная сумма собрана»; взносов нет — null. */
export function fundEtaText(left: number, perMonth: number | null, todayIso: string): string | null {
  if (!(left > 0)) return 'нужная сумма собрана';
  if (!(Number(perMonth) > 0)) return null;
  const m = Math.ceil(left / Number(perMonth));
  const ym = shiftYm(todayIso.slice(0, 7), m);
  return `при ${money(Number(perMonth))} в месяц — к концу ${MONTHS_GEN[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)} (${m} мес.)`;
}

/** Строители сотрудника: 2, а с уровня Цитадели с employeeBuilders — больше. */
export function employeeBuilders(citadelLevel: number, levels: CitadelLevelDef[]): number {
  let n: number = BUILDERS.employee;
  for (const l of levels || []) {
    if (l.level <= citadelLevel && l.employeeBuilders && l.employeeBuilders > n) n = l.employeeBuilders;
  }
  return n;
}

/** «Строители: 1 из 3 заняты (= приоритеты недели)» / «… — больше 2 сразу, фокус теряется». */
export function buildersText(busy: number, total: number, who: 'ceo' | 'employee'): string {
  const base = `Строители: ${busy} из ${total} заняты`;
  if (who === 'ceo') return `${base} (= приоритеты недели)`;
  return busy > total ? `${base} — больше ${total} задач сразу, фокус теряется` : base;
}

// ─── Битва месяца ───────────────────────────────────────────────────────

/** План бизнеса, %: среднее по зданиям min(1, факт/план) (как planPct в compute()). */
export function townPlanPct(buildings: { fact: number; plan: number }[]): number {
  const list = buildings || [];
  if (!list.length) return 0;
  const sum = list.reduce((s, b) => s + (b.plan > 0 ? Math.min(1, pos(b.fact) / b.plan) : 0), 0);
  return Math.round((sum / list.length) * 100);
}

/** Звёзды битвы: ★ — 50%+, ★★ — 75%+, ★★★ — 100%. */
export function warStars(planPct: number): number {
  return WAR_STARS.filter(th => (Number(planPct) || 0) >= th).length;
}

export function warNextText(stars: number): string {
  return stars >= WAR_STARS.length ? 'максимум звёзд' : `до ${stars + 1}-й звезды — план ${WAR_STARS[stars]}%`;
}

// ─── Награды ────────────────────────────────────────────────────────────

/** Что известно о человеке для наград; не передано — не получена. */
export interface AchievementStats {
  doneTotal?: number;
  bestStreak?: number;
  earlyTotal?: number;
  /** Указы основателя, закрытые в срок. */
  founderOnTime?: number;
  level?: number;
  goalHit?: boolean;
  teamQuest?: boolean;
  /** Основатель: пожаров потушено делегированием. */
  firesDelegated?: number;
  /** Основатель: максимум делегированных задач за неделю. */
  delegatedWeekMax?: number;
  /** Основатель: все 1:1 месяца проведены. */
  oneOnOneMonthAll?: boolean;
  /** Основатель: недель подряд с долей стратегии 30%+. */
  strategyWeeksRun?: number;
}

const ACHIEVEMENT_CHECKS: Record<string, (s: AchievementStats) => boolean> = {
  'first-100': s => (s.doneTotal ?? 0) >= 100,
  'streak-7': s => (s.bestStreak ?? 0) >= 7,
  'streak-30': s => (s.bestStreak ?? 0) >= 30,
  'early-bird': s => (s.earlyTotal ?? 0) >= 10,
  'goal-hit': s => !!s.goalHit,
  'team-quest': s => !!s.teamQuest,
  'mayor-order': s => (s.founderOnTime ?? 0) >= 5,
  'level-10': s => (s.level ?? 0) >= 10,
  'fire-fighter': s => (s.firesDelegated ?? 0) >= 3,
  'delegator': s => (s.delegatedWeekMax ?? 0) >= 5,
  'one-on-one': s => !!s.oneOnOneMonthAll,
  'strategist': s => (s.strategyWeeksRun ?? 0) >= 4,
};

/** Награды для экрана: сотруднику — общие, основателю — все. */
export function achievementViews(stats: AchievementStats, who: 'ceo' | 'employee'): AchievementView[] {
  return ACHIEVEMENTS
    .filter(a => who === 'ceo' || a.who === 'all')
    .map(a => ({ ...a, unlocked: !!ACHIEVEMENT_CHECKS[a.id]?.(stats || {}) }));
}

// ─── Фокус основателя: энергия команды, движение проектов, внимание (04.12.2026) ───
// Главная цель владельца: «чтобы моё внимание уделялось всем проектам, я явно видел сверху,
// куда всё двигается, и лучше управлял командой и её энергией». WeBrand — главный, приносит
// деньги; Namo, Sabt, Samad — проекты. Всё ниже — чистые функции, вход — цифры из CRM.

export interface EnergyInput {
  /** Открытые задачи с дедлайном в ближайшие 7 дней (включая просроченные). */
  dueWeek: number;
  /** Просроченные открытые задачи. */
  overdue: number;
  /** Часы по «Сменам» за календарную неделю (null — смен нет). */
  weekHours: number | null;
  /** Опоздания в этом месяце (без оправданных). */
  lateMonth: number;
  /** В скольких бизнесах у человека задачи на этой неделе. */
  businesses: number;
  /** Сейчас в отпуске/на больничном. */
  away?: boolean;
}

/** Норма задач на неделю (по одной на рабочий день) — выше неё человек «разряжается». */
export const ENERGY_TASKS_NORM = 5;

/**
 * Энергия 0–100: начинаем со 100 и вычитаем, что разряжает. Причины — понятные фразы,
 * совет — главный ход основателю по самой сильной причине. Отпуск — «заряжается», 100.
 */
export function energyOf(e: EnergyInput, gender: 'm' | 'f' = 'm'): EnergyView {
  if (e.away) return { value: 100, level: 'high', reasons: ['в отпуске — заряжается'], advice: null };
  const parts: { cut: number; reason: string; advice: string }[] = [];
  const extra = Math.max(0, e.dueWeek - ENERGY_TASKS_NORM);
  if (extra > 0) parts.push({ cut: Math.min(40, extra * 8), reason: `${e.dueWeek} ${plural(e.dueWeek, 'задача', 'задачи', 'задач')} на неделю при норме ${ENERGY_TASKS_NORM}`, advice: `передайте ${Math.min(extra, 3)} ${plural(Math.min(extra, 3), 'задачу', 'задачи', 'задач')} или сдвиньте сроки` });
  if (e.weekHours !== null && e.weekHours > 45) parts.push({ cut: Math.min(30, Math.round((e.weekHours - 45) * 3)), reason: `${fmtNum(e.weekHours)} ч за неделю`, advice: byGender(gender, 'дайте ему отдохнуть — меньше часов на следующей неделе', 'дайте ей отдохнуть — меньше часов на следующей неделе') });
  if (e.overdue > 0) parts.push({ cut: Math.min(24, e.overdue * 6), reason: `просрочено ${e.overdue}`, advice: 'разберите просрочки на 1:1 — что мешает' });
  if (e.lateMonth > 0) parts.push({ cut: Math.min(15, e.lateMonth * 3), reason: `опозданий в месяце: ${e.lateMonth}`, advice: 'спросите на 1:1, что с режимом' });
  if (e.businesses > 1) parts.push({ cut: Math.min(16, (e.businesses - 1) * 8), reason: `работает в ${e.businesses} ${plural(e.businesses, 'бизнесе', 'бизнесах', 'бизнесах')} — переключения`, advice: 'оставьте один бизнес на эту неделю' });
  const value = Math.max(0, Math.min(100, 100 - parts.reduce((a, p) => a + p.cut, 0)));
  const main = parts.slice().sort((a, b) => b.cut - a.cut)[0];
  return {
    value,
    level: value >= 70 ? 'high' : value >= 40 ? 'mid' : 'low',
    reasons: parts.length ? parts.map(p => p.reason) : ['нагрузка в норме'],
    advice: value < 70 && main ? main.advice : null,
  };
}

/**
 * Движение бизнеса: задачи (и цифры) этой недели против прошлой. Нет активности 7+ дней — «стоит».
 */
export function momentumOf(m: { doneWeek: number; doneLastWeek: number; daysIdle: number }): PortfolioTown['momentum'] {
  const base = { doneWeek: m.doneWeek, doneLastWeek: m.doneLastWeek, daysIdle: m.daysIdle };
  if (m.daysIdle >= 7) return { ...base, dir: 'stopped', text: `стоит ${m.daysIdle} ${plural(m.daysIdle, 'день', 'дня', 'дней')} — нет движения` };
  if (m.doneLastWeek === 0 && m.doneWeek === 0) return { ...base, dir: 'flat', text: 'движения пока мало' };
  if (m.doneWeek >= Math.max(1, m.doneLastWeek) * 1.2) return { ...base, dir: 'up', text: `ускоряется: ${m.doneWeek} против ${m.doneLastWeek} на прошлой неделе` };
  if (m.doneWeek <= m.doneLastWeek * 0.8) return { ...base, dir: 'down', text: `замедляется: ${m.doneWeek} против ${m.doneLastWeek} на прошлой неделе` };
  return { ...base, dir: 'flat', text: `идёт ровно: ${m.doneWeek} за неделю` };
}

/**
 * Внимание основателя по бизнесам за неделю. points — его действия в CRM по бизнесу
 * (поставил задачу, комментарий, встреча, приоритет недели), target — цель в %.
 * Возвращает долю, цель и фразу: «мало внимания: 4% при цели 15%».
 */
export function attentionOf(rows: { townId: string; points: number; target: number; daysSince: number | null }[]): Record<string, PortfolioTown['attention']> {
  const total = rows.reduce((a, r) => a + r.points, 0);
  const out: Record<string, PortfolioTown['attention']> = {};
  for (const r of rows) {
    const share = total > 0 ? Math.round(r.points / total * 100) : 0;
    const never = r.daysSince === null;
    const text = never ? 'вы здесь ещё ничего не делали'
      : r.daysSince! >= 7 ? `${r.daysSince} ${plural(r.daysSince!, 'день', 'дня', 'дней')} без вашего внимания`
      : r.target > 0 && share < r.target * 0.5 ? `мало внимания: ${share}% при цели ${r.target}%`
      : r.target > 0 && share > r.target * 1.5 ? `больше цели: ${share}% при цели ${r.target}%`
      : `в норме: ${share}% при цели ${r.target}%`;
    out[r.townId] = { share, target: r.target, points: r.points, daysSince: r.daysSince, text };
  }
  return out;
}

/**
 * Три главных хода основателя по всему портфелю — по силе сигнала:
 * стоящий проект → проект без внимания → человек «на нуле» → просрочки → свободные люди.
 */
export function portfolioMoves(
  towns: Pick<PortfolioTown, 'townId' | 'name' | 'momentum' | 'attention'>[],
  people: { userId: string; name: string; energy: EnergyView | null; overdue: number }[],
  freeNames: string[],
  max = 3,
): { text: string; townId: string | null; userId: string | null; kind: 'attention' | 'energy' | 'stalled' | 'overdue' | 'free' }[] {
  const moves: { w: number; text: string; townId: string | null; userId: string | null; kind: 'attention' | 'energy' | 'stalled' | 'overdue' | 'free' }[] = [];
  for (const t of towns) {
    if (t.momentum.dir === 'stopped') moves.push({ w: 100 + t.momentum.daysIdle, text: `${t.name}: ${t.momentum.text}. Дайте задачу или назначьте ответственного`, townId: t.townId, userId: null, kind: 'stalled' });
    else if (t.attention.daysSince === null || t.attention.daysSince >= 7 || (t.attention.target > 0 && t.attention.share < t.attention.target * 0.5))
      moves.push({ w: 90 + Math.min(10, t.attention.daysSince ?? 10), text: `${t.name}: ${t.attention.text}`, townId: t.townId, userId: null, kind: 'attention' });
  }
  for (const p of people) {
    if (p.energy && p.energy.level === 'low') moves.push({ w: 70 + (40 - p.energy.value), text: `${p.name}: энергия ${p.energy.value}% — ${p.energy.advice || p.energy.reasons[0]}`, townId: null, userId: p.userId, kind: 'energy' });
    else if (p.overdue >= 2) moves.push({ w: 50 + p.overdue, text: `${p.name}: просрочено ${p.overdue} — разберите на 1:1`, townId: null, userId: p.userId, kind: 'overdue' });
  }
  if (freeNames.length) moves.push({ w: 40, text: `Свободны: ${freeNames.join(', ')} — отправьте в проект без людей`, townId: null, userId: null, kind: 'free' });
  return moves.sort((a, b) => b.w - a.w).slice(0, max).map(({ w: _w, ...m }) => m);
}

