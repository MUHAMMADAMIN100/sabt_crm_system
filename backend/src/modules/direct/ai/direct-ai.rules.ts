/**
 * Правила ИИ-ассистента «Директа» без базы — их проверяют тесты
 * (решения владельца 23.11.2026: docs/superpowers/specs/2026-11-23-direct-ai-leads-design.md).
 */
import type { AiDirection, AiSessionState } from './direct-ai.entity';

export type { AiDirection } from './direct-ai.entity';

const HOUR_MS = 60 * 60 * 1000;
/** Сотрудник писал в чат недавно — ИИ не влезает в живой разговор. */
export const STAFF_QUIET_MS = 24 * HOUR_MS;

/** Кусок текста, похожий на телефон: цифры с пробелами, скобками, дефисами. */
const PHONE_CHUNK = /\+?\d[\d\s\-()]{6,}\d/g;

/**
 * Номер клиента в одном виде. Таджикский (9 цифр, 992 + 9, или 8/0 + 9) —
 * «+992 988 64 55 43»; российский с 8 или 7 (11 цифр) — «+7…»; другой
 * международный — только если написан с «+» или «00». Два номера подряд —
 * берём первый. Остальное — не номер.
 */
export function normalizePhone(raw: string): string | null {
  for (const chunk of String(raw || '').match(PHONE_CHUNK) ?? []) {
    const whole = classifyPhone(chunk);
    if (whole) return whole;
    // «988645543 900112233» — несколько номеров одной строкой: копим куски слева.
    const parts = chunk.trim().split(/\s+/);
    for (let i = 0; i < parts.length; i++) {
      let acc = '';
      for (let j = i; j < parts.length; j++) {
        acc = acc ? `${acc} ${parts[j]}` : parts[j];
        const n = acc.replace(/\D/g, '').length;
        if (n > 15) break;
        const found = n >= 9 ? classifyPhone(acc) : null;
        if (found) return found;
      }
    }
  }
  return null;
}

function classifyPhone(chunk: string): string | null {
  const trimmed = chunk.trim();
  let digits = trimmed.replace(/\D/g, '');
  let plus = trimmed.startsWith('+');
  if (!plus && digits.startsWith('00')) {
    digits = digits.slice(2);
    plus = true;
  }
  if (digits.length === 9) return tajik(digits);
  if (digits.length === 12 && digits.startsWith('992')) return tajik(digits.slice(3));
  if (digits.length === 10 && !plus && (digits.startsWith('8') || digits.startsWith('0'))) return tajik(digits.slice(1));
  if (digits.length === 11 && (digits.startsWith('8') || digits.startsWith('7'))) return `+7${digits.slice(1)}`;
  if (plus && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

const tajik = (d: string) => `+992 ${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;

/** Менеджер писал клиенту недавно — это живой разговор, ИИ не вмешивается. */
export const ASSIST_QUIET_MS = 10 * 60 * 1000;

/** Отвечает ли ИИ в чате, закреплённом за менеджером (решение владельца 26.11.2026):
 *  сразу, днём и ночью, — кроме живого разговора и остановки кнопкой. */
export function mayAssist(c: { aiEnabled: boolean; stopReason?: string | null; lastStaffOutAt: Date | null }, now: Date): boolean {
  if (!c.aiEnabled || c.stopReason === 'manual') return false;
  return !c.lastStaffOutAt || now.getTime() - c.lastStaffOutAt.getTime() >= ASSIST_QUIET_MS;
}

/** Берёт ли ИИ этот чат: свободный, без лида, ИИ включён, людей в разговоре нет.
 *  Остановленный ИИ возвращается, когда команда не писала клиенту сутки
 *  (решение владельца 24.11.2026); остановленный кнопкой — никогда. */
export function mayEngage(c: {
  aiEnabled: boolean;
  assigneeId: string | null;
  leadId: string | null;
  sessionState: AiSessionState | null;
  stopReason?: string | null;
  /** ИИ передал клиента, а менеджера нет (лид ИИ ничей) — продолжает (25.11.2026). */
  resumeDone?: boolean;
  lastStaffOutAt: Date | null;
}, now: Date): boolean {
  if (!c.aiEnabled || c.assigneeId || c.leadId) return false;
  if (c.sessionState === 'done' && !c.resumeDone) return false;
  if (c.sessionState === 'stopped' && c.stopReason === 'manual') return false;
  if (c.lastStaffOutAt && now.getTime() - c.lastStaffOutAt.getTime() < STAFF_QUIET_MS) return false;
  return true;
}

/** Менеджер продаж — кандидат на клиента от ИИ. */
export interface Candidate {
  id: string;
  name: string;
  directions: ('smm' | 'development')[];
  onShift: boolean;
  /** Отпуск, больничный, отгул на сегодня. */
  absent: boolean;
  /** Когда последний раз получал клиента от ИИ. */
  lastAiAt: Date | null;
}

/**
 * Кому отдать клиента: менеджеры направления (непонятно — все), кроме
 * отсутствующих; кто на смене — приоритетнее; среди них — кто дольше всех
 * не получал клиента от ИИ; при равенстве — по имени.
 */
export function pickManager(cands: Candidate[], direction: AiDirection): { manager: Candidate; onShift: boolean } | null {
  const fit = cands.filter(c => !c.absent && (direction === 'unknown' || c.directions.includes(direction)));
  if (!fit.length) return null;
  const working = fit.filter(c => c.onShift);
  const pool = working.length ? working : fit;
  const sorted = [...pool].sort((a, b) => {
    const ta = a.lastAiAt ? a.lastAiAt.getTime() : -Infinity;
    const tb = b.lastAiAt ? b.lastAiAt.getTime() : -Infinity;
    if (ta !== tb) return ta < tb ? -1 : 1;
    return a.name.localeCompare(b.name, 'ru');
  });
  return { manager: sorted[0], onShift: working.length > 0 };
}

/** Найденный по телефону/Instagram прошлый лид клиента. */
export interface FoundLead {
  id: string;
  ownerId: string | null;
  status: string;
  direction: string | null;
  updatedAt: Date;
}

const CLOSED = new Set(['won', 'lost']);

/**
 * Вернувшийся клиент (решение 10): открытый лид того же направления — чат к
 * нему (attach); иначе новый лид со ссылкой на самый свежий прошлый (previous).
 */
export function chooseReturning(found: FoundLead[], direction: AiDirection): { attach: string | null; previous: string | null } {
  if (!found.length) return { attach: null, previous: null };
  const fresh = [...found].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const open = fresh.find(l => !CLOSED.has(l.status)
    && (direction === 'unknown' || !l.direction || l.direction === direction));
  if (open) return { attach: open.id, previous: null };
  return { attach: null, previous: fresh[0].id };
}

/**
 * С какого момента идут 30 минут на звонок: на смене — с передачи; иначе с
 * того, что наступит раньше после передачи: начала смены или начала рабочего
 * дня по графику. Ничего не известно — null (крон пересчитает позже).
 */
export function clockStart(handoverAt: Date, onShift: boolean, shiftStartedAt: Date | null, scheduleStartAt: Date | null): Date | null {
  if (onShift) return handoverAt;
  const later = [shiftStartedAt, scheduleStartAt]
    .filter((d): d is Date => !!d && d.getTime() > handoverAt.getTime())
    .sort((a, b) => a.getTime() - b.getTime());
  return later[0] ?? null;
}

/** Душанбе живёт по UTC+5 круглый год (без перевода часов). */
const DUSHANBE_OFFSET_MS = 5 * HOUR_MS;

/**
 * Начало ближайшего рабочего дня человека после момента after: по его
 * графику (время начала, дни недели 1 — пн … 7 — вс), пропуская дни
 * отсутствия (YYYY-MM-DD по Душанбе). Плавающий график — начала нет (null).
 */
export function nextWorkStart(
  after: Date,
  sched: { startTime: string; workdays: string; floating: boolean },
  absent: Set<string>,
): Date | null {
  if (sched.floating) return null;
  const days = new Set(String(sched.workdays || '').split(',').map(d => Number(d.trim())).filter(Boolean));
  const [h, m] = (sched.startTime || '09:00').split(':').map(Number);
  const local = new Date(after.getTime() + DUSHANBE_OFFSET_MS);
  for (let i = 0; i < 14; i++) {
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + i));
    const iso = day.toISOString().slice(0, 10);
    const weekday = day.getUTCDay() || 7;
    if (!days.has(weekday) || absent.has(iso)) continue;
    const start = new Date(day.getTime() + ((h || 0) * 60 + (m || 0)) * 60_000 - DUSHANBE_OFFSET_MS);
    if (start.getTime() > after.getTime()) return start;
  }
  return null;
}

/**
 * Сейчас рабочее время человека по графику (Душанбе): рабочий день, нет
 * отсутствия, между началом и концом смены. Плавающий график — неизвестно (false).
 */
export function inWorkHours(
  at: Date,
  sched: { startTime: string; endTime: string; workdays: string; floating: boolean },
  absent: Set<string>,
): boolean {
  if (sched.floating) return false;
  const local = new Date(at.getTime() + DUSHANBE_OFFSET_MS);
  const iso = local.toISOString().slice(0, 10);
  const weekday = local.getUTCDay() || 7;
  const days = new Set(String(sched.workdays || '').split(',').map(d => Number(d.trim())).filter(Boolean));
  if (!days.has(weekday) || absent.has(iso)) return false;
  const minutes = (hhmm: string, fallback: string) => {
    const [h, m] = (hhmm || fallback).split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const now = local.getUTCHours() * 60 + local.getUTCMinutes();
  return now >= minutes(sched.startTime, '09:00') && now < minutes(sched.endTime, '18:00');
}
