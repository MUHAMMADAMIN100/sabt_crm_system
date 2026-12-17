/** Предоплата SMM на несколько месяцев со скидкой (решение владельца 17.12.2026).
 *
 *  Клиент платит сразу за N месяцев (2–12), часто со скидкой. Деньги приходят
 *  одной операцией и считаются доходом месяца оплаты (как на счёте). Каждый
 *  оплаченный месяц — своя полученная плановая оплата (prepay = true) с долей
 *  суммы и скидкой этого месяца; все они ссылаются на одну операцию
 *  (receivedTxId) — это и есть «группа» предоплаты.
 *
 *  Месяц цикла закрыт, когда «деньги + скидка» ≥ тариф месяца (coverOf):
 *  скидка — не долг клиента. Без скидки (discount = 0) правила прежние. */

const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const PREPAY_MONTHS_MIN = 2;
export const PREPAY_MONTHS_MAX = 12;

function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Сколько закрывает полученная плановая оплата: деньги + скидка месяца. */
export function coverOf(x: { amount: unknown; discount?: unknown }): number {
  return r2(Number(x.amount) + (Number(x.discount) || 0));
}

/** Месяцы предоплаты подряд, начиная со startYm. */
export function prepayMonths(startYm: string, n: number): string[] {
  if (!YM_RE.test(startYm)) return [];
  const count = Math.trunc(Number(n) || 0);
  return Array.from({ length: Math.max(0, count) }, (_, i) => shiftYm(startYm, i));
}

export interface PrepaySplitRow {
  ym: string;
  /** Тариф месяца (по истории проекта). */
  tariff: number;
  /** Доля полученных денег, приходящаяся на месяц. */
  amount: number;
  /** Скидка месяца: тариф − доля, не меньше нуля. */
  discount: number;
}

/** Делит полученную сумму по месяцам пропорционально тарифу каждого месяца
 *  (после смены тарифа месяцы стоят по-разному); копейки округления добирает
 *  последний месяц, чтобы сумма долей ровно равнялась операции. */
export function splitPrepay(total: number, months: Array<{ ym: string; tariff: number }>): PrepaySplitRow[] {
  const sum = r2(total);
  const full = r2(months.reduce((s, m) => s + (Number(m.tariff) || 0), 0));
  if (!months.length || full <= 0) return [];
  let left = sum;
  return months.map((m, i) => {
    const tariff = r2(m.tariff);
    const amount = i === months.length - 1 ? r2(left) : r2((sum * tariff) / full);
    left = r2(left - amount);
    return { ym: m.ym, tariff, amount, discount: r2(Math.max(0, tariff - amount)) };
  });
}

export interface PrepayCheck {
  ok: boolean;
  /** Полная цена: сумма тарифов месяцев. */
  full: number;
  /** Скидка всего: полная цена − полученное (не меньше нуля). */
  discount: number;
  /** Почему нельзя — текст для владельца. */
  error?: string;
}

/** Проверка ввода предоплаты: число месяцев, сумма, тарифы. */
export function checkPrepay(total: number, months: Array<{ ym: string; tariff: number }>): PrepayCheck {
  const n = months.length;
  const full = r2(months.reduce((s, m) => s + (Number(m.tariff) || 0), 0));
  const sum = r2(total);
  const out = (error?: string): PrepayCheck => ({ ok: !error, full, discount: r2(Math.max(0, full - sum)), error });
  if (n < PREPAY_MONTHS_MIN || n > PREPAY_MONTHS_MAX) {
    return out(`Оплата вперёд — от ${PREPAY_MONTHS_MIN} до ${PREPAY_MONTHS_MAX} месяцев`);
  }
  if (full <= 0) return out('У проекта не указан тариф — сначала укажите его в карточке проекта');
  if (!Number.isFinite(sum) || sum <= 0) return out('Сумма должна быть больше нуля');
  if (sum > full + 0.005) return out(`Получено больше полной цены (${fmt(full)} с.) — проверьте сумму или число месяцев`);
  return out();
}

/** Сводка группы предоплаты (все планы одной операции) для показа. */
export interface PrepayGroup {
  txId: string;
  fromYm: string;
  toYm: string;
  months: number;
  /** Получено деньгами всего. */
  total: number;
  /** Скидка всего. */
  discount: number;
}

export function prepayGroupOf(
  plans: Array<{ ym: string; amount: unknown; discount?: unknown; prepay?: boolean | null; receivedTxId?: string | null; status?: string }>,
  txId: string | null | undefined,
): PrepayGroup | null {
  if (!txId) return null;
  const mine = plans
    .filter(x => x.prepay && x.receivedTxId === txId && (x.status ?? 'received') === 'received')
    .sort((a, b) => a.ym.localeCompare(b.ym));
  if (!mine.length) return null;
  return {
    txId,
    fromYm: mine[0].ym,
    toYm: mine[mine.length - 1].ym,
    months: mine.length,
    total: r2(mine.reduce((s, x) => s + Number(x.amount), 0)),
    discount: r2(mine.reduce((s, x) => s + (Number(x.discount) || 0), 0)),
  };
}

const MONTH_SHORT_NOM = ['янв.', 'фев.', 'мар.', 'апр.', 'май', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.'];

/** «12 300» — сумма с неразрывными пробелами, без «с.». */
function fmt(n: number): string {
  const v = r2(n);
  const [int, frac] = Math.abs(v).toFixed(2).split('.');
  const s = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${v < 0 ? '−' : ''}${s}${frac !== '00' ? `,${frac}` : ''}`;
}

/** «дек.–фев.» (годы разные — с годом: «дек. 2026 – фев. 2027»). */
export function prepayPeriodLabel(fromYm: string, toYm: string): string {
  const [fy, fm] = fromYm.split('-').map(Number);
  const [ty, tm] = toYm.split('-').map(Number);
  if (fy === ty) return `${MONTH_SHORT_NOM[fm - 1]}–${MONTH_SHORT_NOM[tm - 1]}`;
  return `${MONTH_SHORT_NOM[fm - 1]} ${fy} – ${MONTH_SHORT_NOM[tm - 1]} ${ty}`;
}

/** Текст для истории проекта: «дек.–фев.: 14 850 с., скидка 1 650 с.». */
export function prepayHistoryText(g: { fromYm: string; toYm: string; total: number; discount: number }): string {
  const base = `${prepayPeriodLabel(g.fromYm, g.toYm)}: ${fmt(g.total)} с.`;
  return g.discount > 0.005 ? `${base}, скидка ${fmt(g.discount)} с.` : base;
}
