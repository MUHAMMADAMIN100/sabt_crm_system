// Подписи карточек «Дохода» (11.12.2026). Владелец: «по факту неправильно…
// нужно нормальнее показать, примерно сколько дохода может быть».
// «Получено» — деньги, пришедшие в месяце (по дате операции); «ждём» —
// по правилам «Планирования» и графика «Доход по месяцам» (сервер,
// income-expected.logic). Поэтому «получено + ждём» на карточке равно точке
// месяца на графике.
import { money, monthLabel } from './finlib';

export interface IncomeDirRow {
  direction: string;
  received?: number;
  expected?: number;
}

/** Строка под суммой карточки: в текущем и будущих месяцах — «ждём ещё N ·
 *  всего ≈ M», в прошлом — «не пришло N» (просрочено). Ждать нечего — null. */
export function incomeCardNote(d: IncomeDirRow, ym: string, curYm: string): { text: string; late: boolean } | null {
  const received = Number(d.received) || 0;
  const expected = Number(d.expected) || 0;
  if (expected <= 0.005) return null;
  if (ym < curYm) return { text: `не пришло ${money(expected)}`, late: true };
  return { text: `ждём ещё ${money(expected)} · всего ≈ ${money(received + expected)}`, late: false };
}

/** Итог месяца под карточками: сколько пришло, сколько ждём и сколько всего.
 *  Точку в конце не ставим: сумма уже кончается на «с.». */
export function incomeMonthSummary(dirs: IncomeDirRow[], ym: string, curYm: string): string {
  const received = dirs.reduce((s, d) => s + (Number(d.received) || 0), 0);
  const expected = dirs.reduce((s, d) => s + (Number(d.expected) || 0), 0);
  const month = monthLabel(ym, true);
  const head = month.charAt(0).toUpperCase() + month.slice(1);
  if (ym < curYm) {
    return `${head}: пришло ${money(received)}${expected > 0.005 ? `, не пришло ${money(expected)}` : ''}`;
  }
  if (expected <= 0.005) return `${head}: получено ${money(received)}`;
  return `${head}: получено ${money(received)}, ждём ещё ${money(expected)} — всего ≈ ${money(received + expected)}`;
}
