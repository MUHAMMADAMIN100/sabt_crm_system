/** Журнал ошибок CRM и отзывы сотрудников — чистая логика без БД
 *  (решение владельца 03.12.2026). Тестируется в crm-feedback.logic.spec.ts. */
import { createHash } from 'crypto';
import { escapeHtml } from '../../common/html-escape';

export const ERROR_SOURCES = ['server', 'client'] as const;
export type ErrorSource = typeof ERROR_SOURCES[number];

export const FEEDBACK_KINDS = ['bug', 'idea', 'question'] as const;
export const FEEDBACK_STATUSES = ['new', 'accepted', 'done', 'rejected'] as const;
export type FeedbackStatus = typeof FEEDBACK_STATUSES[number];

/** Не больше стольких сообщений об ошибках в Telegram за час — чтобы сбой
 *  на всех страницах сразу не завалил основателя сотней сообщений. */
export const TELEGRAM_ERRORS_PER_HOUR = 10;
/** Скриншот к отзыву: data:image/…;base64, после сжатия на сайте ~200–400 КБ. */
export const FEEDBACK_IMAGE_MAX_CHARS = 2_000_000;

export const clampText = (v: unknown, max: number): string | null => {
  if (v == null) return null;
  const s = String(v).replace(/\u0000/g, '').trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** Ошибки сайта, которые не про нашу CRM: обрыв связи, расширения браузера,
 *  служебный шум. Их не пишем — иначе журнал утонет. */
const CLIENT_NOISE: RegExp[] = [
  /ResizeObserver loop/i,
  // Флаг m: проверяем «сообщение\nстек», и без него $ не совпадал бы с концом строки сообщения.
  /^Script error\.?$/im,
  /Network Error/i,
  /Failed to fetch/i,
  /Load failed/i,
  /NetworkError when attempting/i,
  /timeout of \d+ms exceeded/i,
  /\b(AbortError|CanceledError|canceled)\b/i,
  /Request aborted/i,
  /chrome-extension:|moz-extension:|safari-extension:/i,
  /Non-Error promise rejection captured/i,
];

export function isClientNoise(message: string, stack?: string | null): boolean {
  const text = `${message || ''}\n${stack || ''}`;
  return CLIENT_NOISE.some(re => re.test(text));
}

/** Путь без конкретных id: «/finance/salary/7f3c…» и «/finance/salary/9a1b…» —
 *  одно место. Query-строку отбрасываем. */
export function normalizePath(path?: string | null): string {
  const p = String(path || '').split('?')[0].split('#')[0];
  return p
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
    .slice(0, 300);
}

/** Текст без изменчивых деталей (id, числа, кавычки) — чтобы одна и та же
 *  ошибка с разными данными считалась одной. */
export function normalizeMessage(message?: string | null): string {
  return String(message || '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/\d+/g, 'N')
    .replace(/["'«»`][^"'«»`]{0,80}["'«»`]/g, '"…"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/** Отпечаток ошибки: источник + нормализованный текст + место. */
export function errorFingerprint(source: string, message: string, path?: string | null, method?: string | null): string {
  const key = [source, (method || '').toUpperCase(), normalizePath(path), normalizeMessage(message)].join('|');
  return createHash('sha256').update(key).digest('hex').slice(0, 40);
}

/** Сообщать ли основателю в Telegram: новая ошибка или вернулась после
 *  «Решено» — да; повтор открытой — нет (видно в журнале счётчиком). */
export function shouldNotify(p: { inserted: boolean; prevResolvedAt: Date | string | null }): boolean {
  return p.inserted || !!p.prevResolvedAt;
}

/** Ограничитель «не больше N за час» — список времён отправки в памяти. */
export function underHourlyCap(sentAt: number[], now: number, cap = TELEGRAM_ERRORS_PER_HOUR): boolean {
  const hourAgo = now - 3600_000;
  while (sentAt.length && sentAt[0] < hourAgo) sentAt.shift();
  return sentAt.length < cap;
}

/** Сообщение в Telegram об ошибке (HTML, всё пользовательское экранировано). */
export function errorTelegramText(e: {
  source: string; message: string; path?: string | null; method?: string | null; status?: number | null;
  userName?: string | null; reappeared?: boolean; suppressed?: number;
}, appUrl?: string | null): string {
  const where = e.source === 'server'
    ? `Сервер · ${escapeHtml(e.method || '')} ${escapeHtml(e.path || '')}${e.status ? ` · ${e.status}` : ''}`
    : `Сайт · ${escapeHtml(e.path || '')}`;
  const lines = [
    `⚠️ <b>${e.reappeared ? 'Ошибка вернулась' : 'Новая ошибка в CRM'}</b>`,
    where,
    `<code>${escapeHtml(clampText(e.message, 300) || '')}</code>`,
  ];
  if (e.userName) lines.push(`Сотрудник: ${escapeHtml(e.userName)}`);
  // Пока действовал лимит 10 в час, сообщения не уходили — говорим, сколько.
  if (e.suppressed) lines.push(`Ещё ${e.suppressed} новых ошибок пришли без сообщения (лимит 10 в час) — они в журнале.`);
  const base = String(appUrl || '').replace(/\/+$/, '');
  if (base) lines.push(`${base}/crm-errors`);
  return lines.join('\n');
}

/** Статус отзыва для людей (03.12.2026): «Принят» → «В работе». */
export const FEEDBACK_STATUS_TITLE: Record<string, string> = {
  new: 'Снова на рассмотрении', accepted: 'В работе', done: 'Сделано', rejected: 'Отклонено',
};

/** Сообщение автору отзыва, когда владелец сменил статус или ответил. */
export function feedbackUpdateText(p: {
  status: string; text: string; ownerNote?: string | null; statusChanged: boolean; noteChanged: boolean;
}, appUrl?: string | null): { title: string; message: string; telegram: string } {
  const statusTitle = FEEDBACK_STATUS_TITLE[p.status] ?? p.status;
  const title = p.statusChanged ? `Ваша заявка о CRM: ${statusTitle}` : 'Ответ на вашу заявку о CRM';
  const snippet = clampText(p.text, 120) || '';
  const note = p.noteChanged && p.ownerNote ? clampText(p.ownerNote, 500) : null;
  const message = note ? `«${snippet}» — ${note}` : `«${snippet}»`;
  const lines = [`📝 <b>${escapeHtml(title)}</b>`, `«${escapeHtml(snippet)}»`];
  if (note) lines.push(`Ответ руководителя: ${escapeHtml(note)}`);
  const base = String(appUrl || '').replace(/\/+$/, '');
  if (base) lines.push(`${base}/?feedback=mine`);
  return { title, message, telegram: lines.join('\n') };
}

export interface FeedbackContext {
  path?: string | null;
  search?: string | null;
  title?: string | null;
  heading?: string | null;
  modal?: string | null;
  openedAt?: string | null;
  startedTypingAt?: string | null;
  viewport?: { w: number; h: number } | null;
  dpr?: number | null;
  userAgent?: string | null;
  buildId?: string | null;
  recentPaths?: Array<{ path: string; title?: string | null; at?: string | null }>;
  recentErrors?: string[];
}

const num = (v: unknown, max: number): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n * 100) / 100, max) : null;
};

/** Контекст отзыва: только известные поля и разумные размеры — что угодно
 *  другое от клиента отбрасываем. */
export function sanitizeFeedbackContext(raw: any): FeedbackContext {
  const c = raw && typeof raw === 'object' ? raw : {};
  const vp = c.viewport && typeof c.viewport === 'object'
    ? { w: num(c.viewport.w, 20000) ?? 0, h: num(c.viewport.h, 20000) ?? 0 } : null;
  return {
    path: clampText(c.path, 500),
    search: clampText(c.search, 500),
    title: clampText(c.title, 200),
    heading: clampText(c.heading, 200),
    modal: clampText(c.modal, 200),
    openedAt: clampText(c.openedAt, 40),
    startedTypingAt: clampText(c.startedTypingAt, 40),
    viewport: vp,
    dpr: num(c.dpr, 10),
    userAgent: clampText(c.userAgent, 300),
    buildId: clampText(c.buildId, 64),
    recentPaths: (Array.isArray(c.recentPaths) ? c.recentPaths : []).slice(-10)
      .map((x: any) => ({ path: clampText(x?.path, 500) || '', title: clampText(x?.title, 200), at: clampText(x?.at, 40) }))
      .filter((x: any) => x.path),
    recentErrors: (Array.isArray(c.recentErrors) ? c.recentErrors : []).slice(-5)
      .map((x: any) => clampText(x, 300)).filter(Boolean) as string[],
  };
}

/** Скриншот: только картинка data:image/(jpeg|png|webp);base64 и не больше лимита. */
export function validFeedbackImage(v: unknown): string | null {
  if (typeof v !== 'string' || !v) return null;
  if (v.length > FEEDBACK_IMAGE_MAX_CHARS) return null;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : null;
}
