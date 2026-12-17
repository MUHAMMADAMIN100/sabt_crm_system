/** «Доход»: сколько ещё ждём и какие месяцы обслуживания оплачены из журнала —
 *  чистая логика без базы (11.12.2026).
 *
 *  Владелец 11.12.2026: «Обслуживание — там суммы платят, а здесь 0 сомони».
 *  Карточки «Дохода», страницы направлений, график и «Планирование» считали
 *  «получено» и «ждём» каждый по-своему. Здесь одно правило «ждём» — календарь
 *  «Планирования» (calendarPays): график и карточки берут его отсюда. */

import { calendarPays, FinClient, FinPlan, FinTx } from '../smm-control/smm-payments.logic';

export const INCOME_DIRS = ['smm', 'development', 'design', 'maintenance'] as const;
export type IncomeDir = typeof INCOME_DIRS[number];
export type DirSums = Record<IncomeDir, number>;

const r2 = (n: number) => Math.round(n * 100) / 100;
const ymOf = (iso: string) => iso.slice(0, 7);

export const zeroDirs = (): DirSums => ({ smm: 0, development: 0, design: 0, maintenance: 0 });

/**
 * Ещё не пришедшие деньги клиентов по месяцам и направлениям за [from, to]
 * (даты 'YYYY-MM-DD') — то, что «Планирование» и график показывают как «ждём»:
 * ожидаемые оплаты в свой срок, прогноз SMM и обслуживания по тарифу, где в
 * месяце нет ни плана, ни поступления, операции с будущей датой. В прошлом
 * месяце это то, что так и не пришло (просрочено). Полученное сюда не входит —
 * оно в «получено» по дате операции.
 */
export function unpaidByMonth(
  clients: Array<FinClient & { retentionMonths?: number | null }>,
  plans: FinPlan[], txs: FinTx[], from: string, to: string, today: string,
): Map<string, DirSums> {
  const out = new Map<string, DirSums>();
  for (const c of clients) {
    const dir = c.direction as IncomeDir;
    if (!INCOME_DIRS.includes(dir)) continue;
    for (const it of calendarPays(c, plans, txs, from, to, today)) {
      if (it.state === 'paid' || it.date < from || it.date > to) continue;
      const key = ymOf(it.date);
      const row = out.get(key) ?? zeroDirs();
      row[dir] = r2(row[dir] + it.amount);
      out.set(key, row);
    }
  }
  return out;
}

/** Поступление по проекту для отметок обслуживания. */
export interface ProjectIncome { id: string; projectId: string; date: string; amount: number }

/** Месяц сайта, оплаченный в «Транзакциях» без плановой оплаты. came —
 *  деньги уже пришли (дата ≤ сегодня); иначе это оплаты с будущей датой. */
export interface JournalMonth { amount: number; txId: string; date: string; came: boolean }

/**
 * Обслуживание, оплаченное в «Транзакциях» (11.12.2026): операция дохода с
 * сайтом, но без плановой оплаты, закрывает месяц своей даты — как в
 * «Планировании» и графике. Раньше таблица «Обслуживание» такие деньги не
 * видела: месяц висел «просрочено», «Получено за месяц» — 0 с. Операции,
 * привязанные к плановой оплате (linked), уже видны в своём месяце плана.
 * Ключ — `${projectId}|${YYYY-MM}`. Если в месяце деньги уже пришли — сумма
 * пришедших, txId и date последней из них; иначе — оплаты с будущей датой
 * (сумма, ближайшая дата). Пришедшее и будущее в одну ячейку не сливаем:
 * иначе уже полученные деньги выглядели бы «ждём».
 */
export function journalMonths(txs: ProjectIncome[], linked: Set<string>, today: string): Map<string, JournalMonth> {
  const came = new Map<string, JournalMonth>();
  const future = new Map<string, JournalMonth>();
  for (const t of txs) {
    if (!t.projectId || linked.has(t.id)) continue;
    const key = `${t.projectId}|${ymOf(t.date)}`;
    const isCame = t.date <= today;
    const map = isCame ? came : future;
    const cur = map.get(key);
    const amount = r2((cur?.amount ?? 0) + (Number(t.amount) || 0));
    // У пришедших — последняя операция (когда закрыли месяц), у будущих — ближайшая.
    const pick = !cur || (isCame ? t.date >= cur.date : t.date < cur.date);
    map.set(key, { amount, txId: pick ? t.id : cur!.txId, date: pick ? t.date : cur!.date, came: isCame });
  }
  for (const [key, v] of future) if (!came.has(key)) came.set(key, v);
  return came;
}

/** Первый месяц окна таблицы «проект × 6 месяцев» (11.12.2026): раньше окно
 *  начиналось с самого раннего договора, и выбранный месяц (обычно текущий)
 *  оказывался за краем — сверху «Получено за декабрь», а в таблице июнь–ноябрь.
 *  Теперь выбранный месяц всегда в окне: четыре месяца до него и один после,
 *  но не раньше первого договора. */
export function matrixWindowStart(earliest: string, ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - 4, 1));
  const back = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  if (earliest > ym) return ym;
  return earliest > back ? earliest : back;
}

/** Сайт обслуживания в работе (не на паузе, не в архиве) — строка таблицы. */
export interface MaintSite { id: string; tariff: number; contractDate: string | null }
/** Сохранённая плановая оплата обслуживания. */
export interface MaintPlan { projectId: string | null; ym: string; status: string; amount: number }

/**
 * «Не пришло» за ПРОШЕДШИЙ месяц обслуживания = сумма красных «просроч.»
 * ячеек таблицы этого месяца (11.12.2026). Тестировщик: в октябре у сайта без
 * оплаты ячейка красная, а над таблицей «Не пришло за месяц: 0 с.» —
 * «Планирование» прогнозирует обслуживание только с текущего месяца. Решение
 * (владелец поручил решать самим): для прошлого месяца цифра над таблицей и
 * на карточке «Дохода» — по ячейкам таблицы; «Планирование» и график прошлые
 * долги не добавляют, их не трогаем.
 * Правило ячейки — как в incomeDirectionDetail: есть сохранённая оплата
 * месяца — по первой из них, как ячейка (не получена — долг); месяц
 * оплачен в «Транзакциях» — оплачено; иначе тариф, если он есть и месяц не
 * раньше месяца договора.
 */
export function maintenanceNotCame(
  sites: MaintSite[], plans: MaintPlan[], journal: Map<string, JournalMonth>, ym: string,
): number {
  let sum = 0;
  for (const s of sites) {
    // Ячейка показывает первую сохранённую часть месяца (порядок тот же, что
    // в buildMatrix) — её и считаем, чтобы цифра равнялась красным ячейкам.
    const first = plans.find(p => p.projectId === s.id && p.ym === ym);
    if (first) {
      if (first.status !== 'received') sum += Number(first.amount) || 0;
      continue;
    }
    const paid = journal.get(`${s.id}|${ym}`);
    if (paid) {
      if (!paid.came) sum += paid.amount;
      continue;
    }
    const tariff = r2(Number(s.tariff) || 0);
    const firstYm = s.contractDate ? ymOf(s.contractDate) : '';
    if (tariff > 0 && ym >= firstYm) sum += tariff;
  }
  return r2(sum);
}

/** Полученная плановая оплата проекта — для «Прогноза». */
export interface ReceivedPlanLike { ym: string; status: string; amount: number; receivedTxId?: string | null }

/**
 * Цикл ym, оплаченный не деньгами месяца ym (QA 17.12.2026): полученные
 * плановые оплаты с месяцем ym, чьи деньги пришли в другом месяце — клиент
 * заплатил за январь ещё в декабре — или отмечены без операции (вне счёта).
 * «Прогноз» считает регулярный доход месяца как «тариф − поступления с датой
 * в ym», и такой цикл прогнозировался второй раз: январь ждал полный тариф,
 * хотя деньги уже в декабре. Оплата, чья операция датирована ym, уже есть в
 * поступлениях месяца — второй раз её не вычитаем; операция отменена или
 * удалена (нет среди проведённых) — денег не было, тоже не в счёт.
 * incomeTxDate — дата каждой проведённой операции дохода по id.
 */
export function receivedOutsideMonth(
  plans: ReceivedPlanLike[], ym: string, incomeTxDate: Map<string, string>,
): number {
  let sum = 0;
  for (const p of plans) {
    if (p.ym !== ym || p.status !== 'received') continue;
    if (p.receivedTxId) {
      const date = incomeTxDate.get(p.receivedTxId);
      if (!date || ymOf(date) === ym) continue;
    }
    sum += Number(p.amount) || 0;
  }
  return r2(sum);
}
