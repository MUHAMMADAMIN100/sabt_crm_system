import {
  Injectable, OnModuleInit, Logger, NotFoundException, BadRequestException, Optional, ServiceUnavailableException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, DataSource, EntityManager, In } from 'typeorm';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { FinanceTransaction, FinanceTxType, FinanceTxStatus } from './finance-transaction.entity';
import { FinanceAccount } from './entities/finance-account.entity';
import { FinanceCategory } from './entities/finance-category.entity';
import { FinanceProject } from './entities/finance-project.entity';
import { FinanceEmployee } from './entities/finance-employee.entity';
import { FinanceSubscription } from './entities/finance-subscription.entity';
import { FinanceDebt } from './entities/finance-debt.entity';
import { FinancePlannedPayment } from './entities/finance-planned-payment.entity';
import { FinanceAsset } from './entities/finance-asset.entity';
import { FinanceBackup } from './entities/finance-backup.entity';
import { FinanceForecastAdjustment } from './entities/finance-forecast-adjustment.entity';
import { FinanceActivity } from './entities/finance-activity.entity';
import { FinancePayrollPeriod } from './entities/finance-payroll-period.entity';
import { LateFineDecision } from './entities/late-fine-decision.entity';
import { FinanceInstallment, InstallmentPayment } from './entities/finance-installment.entity';
import {
  allocatePayment, capParts, deductionParts, isSkipped as installmentSkipped, sumParts,
  schedule as scheduleInstallment, summarize as summarizeInstallment, DeductionPart, ScheduleEntry,
  missedParts, plannedFor as installmentPlannedFor, receivedIn, shiftYm as installmentShiftYm,
} from './installments.logic';
import {
  vacationHint, vacationMonthCost, ScheduleRowLike, VacationDecision, VacationHint, VacationRecordLike,
} from './vacation-pay.logic';
import { WEBRAND_BACKUP } from './webrand-backup.data';
import { FinanceScheduler } from './finance.scheduler';
import {
  buildFinanceReport, describeReportFields, reportMoney, REPORT_TYPE_LABEL,
  reportFallbackExpenseGroup, reportRecipientName,
  ReportTx, ReportTxStatus, ReportPlan, ReportPayrollRow, ReportEmployee, ReportDebt,
  ReportBank, ReportInstallment, ReportSubscription, ReportAsset, ReportActivity,
} from './finance-report';
import { TelegramService } from '../telegram/telegram.service';
import { CrmFeedbackService } from '../crm-feedback/crm-feedback.service';
import { reportFinanceCronFailure } from './cron-failure';
import { impersonationStore } from '../auth/impersonation';
import {
  calendarPays, FinClient, FinPlan, FinTx, calendarDueCycle as smmCalendarDueCycle, paymentItems as smmPaymentItems,
} from '../smm-control/smm-payments.logic';
import { appendHistory, projectChanges, tariffFor, tariffStartYm } from './project-history.logic';
import {
  cycleDueDate, cycleTariff, firstCycleYm, firstDueDateOf, firstDueOf, firstPeriodAmountOf, firstPeriodError,
  firstPeriodFields, hasFirstPeriodRules, isCalendarCycles, nextCycleYm, normFirstDueDate, normFirstPeriodAmount,
  normPayDay,
} from './smm-first-period.logic';
import { cleanStageInput, projectStages, projectTotal, stageLabel, stageViews } from './project-stages.logic';
import {
  checkPrepay, coverOf, prepayGroupOf, prepayHistoryText, prepayMonths, splitPrepay,
} from './smm-prepay.logic';
import {
  DirSums, INCOME_DIRS, journalMonths, maintenanceNotCame, matrixWindowStart, receivedOutsideMonth, unpaidByMonth,
} from './income-expected.logic';
import {
  datedExpenseLine, expenseMonthKind, expenseMonthTotal, ExpenseLines, otherExpenseLine,
  payrollTotals, PayrollTotals, payrollYmForExpense, salaryExpenseLine, salaryPayDate,
} from './expense-month.logic';
import {
  isEarningFinanceProject as isEarning,
  isPostedFinanceTransaction,
  isPostedFinanceTransactionAsOf,
  remainingFinanceAmount,
  repairFinanceSalaryHistory,
  salaryPeriodForDate,
  salaryForFinanceMonth as salaryForMonth,
  workedInFinanceMonth,
} from './finance-calculations';
import {
  NOTION_ACCOUNTS, NOTION_PROJECT_RENAMES, NOTION_PROJECTS,
  NOTION_CONFIRMED_SALARY_HISTORY, NOTION_EMPLOYEES, NOTION_PAYROLL_HISTORY, NOTION_TRANSACTIONS,
} from './notion-snapshot.data';
import {
  NOTION_HISTORY_METADATA,
  NOTION_HISTORY_TOTALS,
  NOTION_HISTORY_TRANSACTIONS,
  NotionHistoryTransaction,
} from './notion-history.data';

// ─── helpers ────────────────────────────────────────────────────────
const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// ─── Сопоставление «строка ведомости ↔ аккаунт CRM» по имени ──────────
/** Таджикские буквы к русским: у нас одного человека пишут и «Муҳаммад», и
 *  «Мухаммад», а в ведомости и в CRM — по-разному. Раньше эти буквы вообще
 *  выбрасывались как «не буквы»: «Муҳаммад» превращалось в «му аммад», имя
 *  распадалось на два слова, и строка ведомости не находилась — человек
 *  открывал профиль и не видел своей зарплаты. */
const TJ_TO_RU: Record<string, string> = {
  'ғ': 'г', 'ӣ': 'и', 'қ': 'к', 'ӯ': 'у', 'ҳ': 'х', 'ҷ': 'ч',
};
/** Слова имени: без регистра, без «ё», таджикские буквы приведены к русским,
 *  без лишних знаков и пробелов. */
const nameWords = (s?: string | null): string[] =>
  String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[ғӣқӯҳҷ]/g, ch => TJ_TO_RU[ch] || ch)
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim().split(/\s+/).filter(Boolean);
/** Ключ имени — слова по алфавиту: «Зарипова Умрона» = «Умрона Зарипова». */
const nameKey = (s?: string | null): string => nameWords(s).sort().join(' ');
const isSubsetOf = (a: string[], b: string[]) => a.every(w => b.includes(w));

/** Единственная строка ведомости, которой соответствует аккаунт.
 *
 *  Сначала полное совпадение набора слов (порядок и регистр не важны,
 *  «ё» = «е»). Потом — «одно имя внутри другого»: в CRM человек может быть
 *  записан с отчеством, а в ведомости без него. Оба шага срабатывают ТОЛЬКО
 *  при единственном кандидате с обеих сторон: два «Умрона» лучше не угадать
 *  вовсе, чем показать человеку чужую зарплату. Однословные имена не
 *  сопоставляем — по одной фамилии легко попасть не в того.
 */
export function matchEmployeeToUser<T extends { id: string; userId?: string | null; name: string }>(
  user: { id: string; name: string },
  allUsers: Array<{ id: string; name: string }>,
  employees: T[],
): T | null {
  const words = nameWords(user.name);
  if (words.length < 2) return null;
  const key = words.slice().sort().join(' ');
  // Тёзка в CRM — не угадываем, кто из них.
  if (allUsers.filter(u => nameKey(u.name) === key).length !== 1) return null;

  // Строки уволенных не привязываем: у ушедшего тёзки строка остаётся в
  // ведомости, и новый человек увидел бы чужую зарплату. Заодно уволенный
  // дубль больше не мешает найти действующую строку того же человека.
  const free = employees.filter(e => !e.userId
    && !['fired', 'inactive'].includes(String((e as any).status || 'active')));
  const exact = free.filter(e => nameKey(e.name) === key);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;

  const near = free.filter(e => {
    const w = nameWords(e.name);
    return w.length >= 2 && (isSubsetOf(w, words) || isSubsetOf(words, w));
  });
  if (near.length === 1) {
    // Сокращённое имя не должно подойти сразу двоим сотрудникам CRM.
    const nearWords = nameWords(near[0].name);
    const rivals = allUsers.filter(u => {
      const w = nameWords(u.name);
      return w.length >= 2 && (isSubsetOf(nearWords, w) || isSubsetOf(w, nearWords));
    });
    return rivals.length === 1 ? near[0] : null;
  }
  if (near.length > 1) return null;

  // Последняя попытка: совпало всё, кроме ОДНОГО слова, и это слово —
  // другое написание того же: «Сирожиддиновна» против «Сироджиддиновна»,
  // «Шаймарданович» против «Шаймардонович». Из-за одной буквы человек не
  // видел своей зарплаты.
  //
  // Строго: расходиться может ровно одно слово с каждой стороны, и у этих
  // слов должно совпасть начало. Без этого условия под правило попал бы
  // однофамилец с тем же именем — «Сафоев Мухаммад Фарходович» и «Сафоев
  // Мухаммад Алиевич» — а показать чужую зарплату хуже, чем не показать
  // никакую. Плюс кандидат должен быть единственным с обеих сторон.
  const VARIANT_PREFIX = 4;
  const sameStart = (a: string, b: string) =>
    a.slice(0, VARIANT_PREFIX) === b.slice(0, VARIANT_PREFIX)
    && a.length >= VARIANT_PREFIX && b.length >= VARIANT_PREFIX;
  /** Отличается ровно одним словом, и это слово похоже на то же самое. */
  const oneWordApart = (a: string[], b: string[]): boolean => {
    const restA = a.filter(w => !b.includes(w));
    const restB = b.filter(w => !a.includes(w));
    if (restA.length !== 1 || restB.length !== 1) return false;
    if (a.length - restA.length < 2) return false;   // общего меньше двух слов
    return sameStart(restA[0], restB[0]);
  };
  const kin = free.filter(e => oneWordApart(words, nameWords(e.name)));
  if (kin.length !== 1) return null;
  const kinWords = nameWords(kin[0].name);
  const kinRivals = allUsers.filter(u => {
    const w = nameWords(u.name);
    return w.length >= 2 && (nameKey(u.name) === nameKey(kin[0].name) || oneWordApart(w, kinWords));
  });
  return kinRivals.length === 1 ? kin[0] : null;
}

const NOTION_HISTORY_CUTOVER_YM = '2026-06';
const NOTION_HISTORY_CUTOFF_DATE = '2026-06-01';
// PostgreSQL advisory locks use signed int32 for this overload. Стабильный
// ключ сериализует startup-import между несколькими инстансами Railway.
const NOTION_HISTORY_ADVISORY_LOCK_KEY = 20_260_201;

/** До перехода накоплений на модель «счёт → счёт» они записывались как
 * пополнение одного accountId. Такие строки нельзя переосмыслить без знания
 * исходного счёта, поэтому сохраняем прежнее влияние на баланс. */
function isLegacySaving(t: Pick<FinanceTransaction, 'type' | 'accountId' | 'fromAccountId' | 'toAccountId'>): boolean {
  return t.type === FinanceTxType.SAVING
    && !!t.accountId
    && !t.fromAccountId
    && !t.toAccountId;
}

/** ym = 'YYYY-MM' → диапазон дат месяца [from, to]. */
function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}

const ymOf = (iso: string): string => (iso || '').slice(0, 7);

/** Сегодня по Душанбе — сервер (Railway) живёт в UTC: операции с 00:00 до
 *  05:00 местного получали бы вчерашнюю дату, а на стыке месяцев уезжали бы
 *  в прошлый месяц (авансы, циклы, «текущий месяц» автопланов). */
function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(new Date());
}

function currentYm(): string { return ymOf(todayISO()); }

/** Месяц начисления зарплатной операции (15.11.2026): salaryYm, а у старых
 *  строк без него — календарный месяц даты. Так их уже считает ведомость
 *  (salaryTxForMonth, история выплат, закрытие и отмена месяца) — одно
 *  правило для ведомости, прогноза, журнала и напоминаний. Правило «до 10-го
 *  — прошлый месяц» (salaryPeriodForDate) только ПОДСТАВЛЯЕТ salaryYm новым
 *  выплатам, старые строки им не переосмысляем. */
function salaryYmOf(t: { salaryYm?: string | null; date: string }): string {
  return t.salaryYm || ymOf(t.date);
}

/** Полных месяцев эксплуатации от даты покупки до asOf (неполный месяц не
 *  считаем, месяц покупки — тоже). Одно правило для карточки и обзора. */
function assetMonthsBetween(purchaseDate: string | null | undefined, asOf: string): number {
  const p = purchaseDate ? String(purchaseDate).slice(0, 10) : '';
  if (p.length < 10 || p >= asOf) return 0;
  const [py, pm, pd] = p.split('-').map(Number);
  const [ty, tm, td] = asOf.slice(0, 10).split('-').map(Number);
  let months = (ty - py) * 12 + (tm - pm);
  if (td < pd) months -= 1;
  return Math.max(0, months);
}

/** Накопленная амортизация (15.11.2026): цена × min(месяцы, срок) / срок с
 *  одним округлением — за весь срок списывается ровно цена, остаток доходит
 *  до нуля (раньше округлённая доля × срок оставляла копейки). */
function assetDepreciated(price: number, life: number, elapsed: number): number {
  if (!(life > 0) || !(price > 0)) return 0;
  return r2(price * Math.min(Math.max(0, elapsed), life) / life);
}

/** Сдвиг месяца 'YYYY-MM' на delta месяцев. */
function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** День месяца оплаты (1..31) по дате контракта, или null. */
function contractDay(contractDate?: string | null): number | null {
  if (!contractDate || contractDate.length < 10) return null;
  const d = Number(contractDate.slice(8, 10));
  return Number.isFinite(d) && d > 0 ? d : null;
}

/** Ориентировочный срок сотрудничества (мес.): 1..60 → число, иначе null
 *  («бессрочно»). */
function normRetentionMonths(v: any): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : null;
}

/** Дата оплаты в указанном месяце (ISO) с учётом длины месяца. */
function dueDateForMonth(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return `${ym}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

/** ISO-дата + delta дней. */
function addDays(iso: string, delta: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Срок второй части после получения первой — 15 дней (правило компании). */
const PART2_DUE_DAYS = 15;

/** Бонус сотрудника за месяц (jsonb bonuses: { '2026-07': 500 }). */
function bonusOf(e: { bonuses?: Record<string, number> | null }, ym: string): number {
  return r2(Number((e.bonuses || {})[ym]) || 0);
}

/** Аванс сотрудника за месяц (помесячно, как бонус). Legacy-колонка advance
 *  в расчётах больше не участвует (решение владельца: обнулить историю). */
function advanceOf(e: { advances?: Record<string, number> | null }, ym: string): number {
  return r2(Number((e.advances || {})[ym]) || 0);
}

/** Классификация зарплатной операции по комментарию: аванс и бонус
 *  ВЫДАЮТСЯ СРАЗУ отдельными операциями (просьба владельца), финальная
 *  выплата — всё остальное. */
function isAdvanceTx(t: { comment?: string | null }): boolean {
  return (t.comment || '').trim().toLowerCase().startsWith('аванс');
}
/** Заметка пользователя без служебного маркера типа операции.
 *  Маркер («Зарплата»/«Аванс»/«Бонус») обязан оставаться первым словом —
 *  по нему операция и относится к своей колонке ведомости. */
function salaryNoteOf(comment?: string | null): string | null {
  const raw = (comment || '').trim();
  const m = raw.match(/^(зарплата|аванс|бонус|премия)[ \t]*[—–-][ \t]*(.+)$/i);
  return m ? m[2].trim() || null : null;
}

function isBonusTx(t: { comment?: string | null }): boolean {
  return /^(бонус|премия)(?:$|\s|[—–-])/i.test((t.comment || '').trim());
}

/** Штраф сотрудника за месяц — вычитается из «к выплате». */
function fineOf(e: { fines?: Record<string, number> | null }, ym: string): number {
  return r2(Number((e.fines || {})[ym]) || 0);
}

/** Отпускные/нерабочие за месяц — удержание, вычитается из «к выплате». */
function vacationOf(e: { vacations?: Record<string, number> | null }, ym: string): number {
  return r2(Number((e.vacations || {})[ym]) || 0);
}

type DeductionEntry = { id: string; date: string; amount: number; note?: string | null; dateFrom?: string | null; dateTo?: string | null };

/** Журнал удержания (штраф/отпускные) за месяц. Если журнала нет, а старое
 *  число (fines[ym]/vacations[ym]) есть — показываем его одной legacy-записью
 *  со стабильным id, чтобы её можно было удалить/дополнить как обычную. */
function readDeductionEntries(
  e: any, entriesField: 'fineEntries' | 'vacationEntries' | 'bonusEntries',
  scalarField: 'fines' | 'vacations' | 'bonuses', ym: string,
): DeductionEntry[] {
  const stored = (e[entriesField] || {})[ym];
  if (Array.isArray(stored) && stored.length) {
    return stored
      .map((x: any) => ({
        id: String(x.id), date: String(x.date).slice(0, 10), amount: r2(Number(x.amount) || 0), note: x.note ?? null,
        dateFrom: x.dateFrom ? String(x.dateFrom).slice(0, 10) : null,
        dateTo: x.dateTo ? String(x.dateTo).slice(0, 10) : null,
      }))
      .filter(x => x.amount > 0)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  const scalar = r2(Number((e[scalarField] || {})[ym]) || 0);
  if (scalar > 0) return [{ id: `legacy-${ym}`, date: `${ym}-01`, amount: scalar, note: null, dateFrom: null, dateTo: null }];
  return [];
}

/** Снапшот выплаченного месяца (месяц заморожен, правки его не меняют). */
function snapOf(e: { salarySnapshots?: Record<string, any> | null }, ym: string) {
  return (e.salarySnapshots || {})[ym] || null;
}

const RU_MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
/** «ноября 2026» — для текстов ошибок. */
function ymGenitive(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${RU_MONTHS_GEN[m - 1] || ym} ${y}`;
}
const RU_MONTHS_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
/** «ноябрь 2026» — для текстов ошибок. */
function ymNominative(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${RU_MONTHS_NOM[m - 1] || ym} ${y}`;
}
/** «1 200 с.» — для текстов ошибок. */
function som(n: number): string {
  return `${r2(n).toLocaleString('ru-RU').replace(/\u00a0/g, ' ')} с.`;
}

/** Удержано за рассрочки в выплаченном месяце — из снимка, как штраф. */
function snapInstallment(snap: any): number {
  return r2(Number(snap?.installment) || 0);
}

/** Выдано сверх положенного за месяц (01.12.2026): выплаты минус
 *  (оклад + бонус − штраф − отпускные − рассрочка по плану). Только показ —
 *  на «к выплате» и удержания не влияет. overpaidInstallment — какая часть
 *  лишнего покрыта тем, что рассрочки удержат меньше плана. */
function salaryOverpay(owed: number, plannedInstallment: number, paid: number) {
  const overpaid = r2(Math.max(0, paid - Math.max(0, owed - plannedInstallment)));
  return { overpaid, overpaidInstallment: r2(Math.min(plannedInstallment, overpaid)) };
}

/** Рассрочка по плану — в снимок, только если удержали меньше: иначе после
 *  фиксации месяца не видно, что выдали лишнее. */
function plannedInstallmentSnap(planned: number, withheld: number): { installmentPlanned?: number } {
  return planned > withheld + 0.005 ? { installmentPlanned: r2(planned) } : {};
}

/** То же для выплаченного месяца — по снимку. Старые снимки (аванс отдельно
 *  от paid) не считаем: там сумма выплат записана по-другому. */
function snapshotOverpay(snap: any, salary: number) {
  if (snap?.paidIncludesAdvance !== true) return { overpaid: 0, overpaidInstallment: 0 };
  const withheld = snapInstallment(snap);
  const planned = Math.max(withheld, r2(Number(snap.installmentPlanned) || 0));
  const owed = Math.max(0, salary + (Number(snap.bonus) || 0) - (Number(snap.fine) || 0) - (Number(snap.vacation) || 0));
  const { overpaid } = salaryOverpay(owed, planned, r2(Number(snap.paid) || 0));
  return { overpaid, overpaidInstallment: r2(Math.min(planned - withheld, overpaid)) };
}

/** Сколько сотрудник получил за закрытый месяц.
 *
 * В старой схеме paid мог быть только финальной выплатой, а аванс хранился
 * отдельно. В новой paid уже включает все операции. Если журнал доступен,
 * различаем эти случаи по реальным операциям; флаг нужен для новых снимков,
 * у которых журнал позже мог быть архивирован. */
function recordedSalarySnapshotPaid(
  snapshot: any,
  operationPaid?: number,
  operationAdvance?: number,
): number {
  if (!snapshot) return 0;
  const paid = r2(Number(snapshot.paid) || 0);
  const advance = r2(Number(snapshot.advance) || 0);
  if (Number.isFinite(operationPaid) && Number(operationPaid) > 0) {
    const operationTotal = r2(Number(operationPaid));
    const advanceInJournal = r2(Number(operationAdvance) || 0);
    const missingLegacyAdvance = Math.max(0, advance - advanceInJournal);
    const journalCandidate = r2(operationTotal + missingLegacyAdvance);
    // Для старых снимков без version-флага определяем семантику по журналу:
    // если в нём есть аванс и сумма совпадает с snapshot.paid, paid уже был
    // общим итогом; неполный журнал не должен занижать сохранённый snapshot.
    const snapshotIncludesAdvance = snapshot.paidIncludesAdvance === true
      || (snapshot.paidIncludesAdvance == null
        && advanceInJournal > 0
        && operationTotal >= paid - 0.005);
    const snapshotCandidate = r2(snapshotIncludesAdvance ? paid : paid + advance);
    return r2(Math.max(snapshotCandidate, journalCandidate));
  }
  return r2(snapshot.paidIncludesAdvance ? paid : paid + advance);
}

/** Действующий якорь SMM-цикла: дата последней полной оплаты или дата контракта. */
function smmAnchor(p: { cycleAnchor?: string | null; contractDate?: string | null }): string | null {
  return p.cycleAnchor || p.contractDate || null;
}

/** Состояние SMM-цикла вне сущности (15.11.2026): jsonb-колонка "smmCycle"
 *  у finance_projects. Создаётся в onModuleInit и в сущности не описана —
 *  без неё (старая схема) всё работает как раньше, только без этих правил. */
type SmmCycleState = {
  /** Паузы: с какого дня и на сколько дней при возврате сдвинули сроки. */
  pauses?: Array<{ from: string; days: number }>;
  /** Вручную удалённые планы: план следующего цикла месяца (next) или
   *  остаток цикла (rest) при данной полученной сумме — сверка их не
   *  создаёт заново. */
  dismissed?: Array<{ ym: string; kind: 'next' | 'rest'; received?: number }>;
  /** С этого дня действует правленая дата договора: более ранние оплаты
   *  месяц цикла задают, а день — уже договор. */
  contractFrom?: string | null;
};

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** На сколько дней паузы сдвигают срок, выведенный из оплаты от ref: время
 *  паузы после ref (пауза поставлена после оплаты — целиком; оплата пришла
 *  во время паузы — остаток паузы). Паузы, закончившиеся до ref, не в счёт. */
function pauseShiftAfter(state: SmmCycleState | null | undefined, ref: string | null | undefined): number {
  if (!ref) return 0;
  const at = String(ref).slice(0, 10);
  let days = 0;
  for (const p of state?.pauses || []) {
    const d = Math.max(0, Math.trunc(Number(p?.days) || 0));
    const from = String(p?.from || '').slice(0, 10);
    if (!d || !ISO_DAY_RE.test(from)) continue;
    const end = addDays(from, d);
    if (end <= at) continue;
    const start = from > at ? from : at;
    days += Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);
  }
  return days;
}

const DEFAULT_ACCOUNTS = [
  { key: 'alif', name: 'Alif', position: 0 },
  { key: 'dushanbe_city', name: 'Dushanbe City', position: 1 },
  { key: 'cash', name: 'Наличные', position: 2 },
];

const DEFAULT_CATEGORIES: Array<Partial<FinanceCategory>> = [
  // Доходы
  { name: 'SMM', type: 'income', key: 'smm', builtin: true, icon: 'smm', color: '#16a34a', position: 0 },
  { name: 'SMM часть 1', type: 'income', key: 'smm1', builtin: true, icon: 'smm', color: '#16a34a', position: 1 },
  { name: 'SMM часть 2', type: 'income', key: 'smm2', builtin: true, icon: 'smm', color: '#22c55e', position: 2 },
  { name: 'Development', type: 'income', key: 'development', builtin: true, icon: 'development', color: '#2563eb', position: 3 },
  { name: 'Design', type: 'income', key: 'design', builtin: true, icon: 'design', color: '#a855f7', position: 4 },
  { name: 'Обслуживание', type: 'income', key: 'maintenance', builtin: true, icon: 'maintenance', color: '#0f766e', position: 17 },
  { name: 'Возврат долга', type: 'income', key: 'debt_return', builtin: true, icon: 'undo', color: '#14b8a6', position: 5 },
  { name: 'Прочее', type: 'income', key: null, builtin: false, icon: 'box', color: '#64748b', position: 6 },
  // Расходы
  { name: 'Зарплата', type: 'expense', key: 'salary', builtin: true, icon: 'banknote', color: '#f59e0b', position: 7 },
  { name: 'Реклама (ADS)', type: 'expense', key: null, builtin: false, icon: 'megaphone', color: '#ef4444', position: 8 },
  { name: 'Аренда', type: 'expense', key: 'rent', builtin: true, icon: 'building', color: '#8b5cf6', position: 9 },
  { name: 'Подписки', type: 'expense', key: 'subscription', builtin: true, icon: 'creditCard', color: '#ec4899', position: 10 },
  { name: 'Транспорт', type: 'expense', key: null, builtin: false, icon: 'car', color: '#06b6d4', position: 11 },
  { name: 'Печать', type: 'expense', key: null, builtin: false, icon: 'printer', color: '#6366f1', position: 12 },
  { name: 'Налоги', type: 'expense', key: null, builtin: false, icon: 'percent', color: '#b45309', position: 13 },
  { name: 'Долг', type: 'expense', key: 'debt', builtin: true, icon: 'receipt', color: '#e11d48', position: 14 },
  // Покупка сотруднику в рассрочку — пишется, только если владелец попросил.
  { name: 'Рассрочки сотрудникам', type: 'expense', key: 'installment', builtin: true, icon: 'installment', color: '#47aaa4', position: 18 },
  { name: 'Прочее', type: 'expense', key: null, builtin: false, icon: 'box', color: '#64748b', position: 15 },
  // Накопление
  { name: 'Накопление', type: 'saving', key: null, builtin: false, icon: 'piggy', color: '#10b981', position: 16 },
];

/** Направление → системный ключ категории дохода. */
const DIRECTION_CATEGORY_KEY: Record<string, string> = {
  smm: 'smm', development: 'development', design: 'design', maintenance: 'maintenance',
};

/** Справочники + индексы по id (кэш на один запрос). */
/** Кредит или рассрочка компании в банке — живёт в «Рассрочках», не в «Долгах». */
const isBankDebt = (d?: { kind?: string | null } | null) => d?.kind === 'bank';
/** Снимок месяца — единственная запись о выплате (старые месяцы из Notion). */
export const SNAPSHOT_ONLY_PAYOUTS = 'Выплаты за этот месяц записаны без операций — открыть его нельзя, иначе история пропадёт';
/** Правка операции, связанной с рассрочкой или банком (11.12.2026). */
export const LINKED_INSTALLMENT_EDIT =
  'Эта оплата связана с рассрочкой. Чтобы изменить сумму, дату или тип, отмените её и проведите заново на странице «Рассрочки»';
export const LINKED_BANK_EDIT =
  'Это платёж банку по графику. Чтобы изменить сумму, дату или тип, отмените его и проведите заново на странице «Рассрочки»';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Повтор только что записанной операции (QA 17.12.2026): двойной клик,
 *  повтор сети или повтор после 502 во время выкладки. */
export const DUPLICATE_OPERATION = 'Такая операция только что записана — проверьте журнал, прежде чем повторять';
/** Сумма штрафа за опоздание не прочиталась из настроек смен (QA 17.12.2026). */
export const FINE_SETTINGS_UNREADABLE = 'Не удалось прочитать сумму штрафа из настроек смен — штрафы не проведены';
/** «Подпись» операции для антидубля createOperation (QA 17.12.2026): ключ
 *  advisory-блокировки и параметры поиска такой же операции за минуту.
 *  Комментарий и категория входят в подпись: аванс и бонус одной суммы
 *  отличаются только комментарием — это две разные выплаты, не дубль. */
function operationSignature(b: Partial<FinanceTransaction>): { key: string; params: unknown[] } {
  const params: unknown[] = [
    String(b.type), r2(b.amount), String(b.date ?? '').slice(0, 10),
    b.accountId ?? null, b.employeeId ?? null, b.debtId ?? null, b.subscriptionId ?? null,
    b.projectId ?? null, b.salaryYm ?? null, b.categoryId ?? null, String(b.comment ?? ''),
  ];
  return { key: `fin-op:${params.map(p => (p == null ? '' : String(p))).join('|')}`, params };
}
/** Историческая импортированная операция (Notion или «до CRM») — вручную её
 *  не отменяют и не правят (как в removeTransaction / updateTransaction). */
const isImportedTx = (t: { source?: string | null; externalId?: string | null; affectsBalance?: boolean | null }) =>
  !!t.source || !!t.externalId || t.affectsBalance === false;
/** Запись «Отпуск за свой счёт» одного отпуска в одном месяце (QA 17.12.2026):
 *  id постоянный — повторное «Удержать» заменяет запись, а не дописывает. */
export const vacationEntryId = (vacationId: string, ym: string) => `vac-${vacationId}-${ym}`;
/** Дата транша: срок плановой оплаты, у старых без срока — 10-е её месяца. */
const trancheDate = (p: { dueDate?: string | null; ym: string }) => (p.dueDate ? String(p.dueDate).slice(0, 10) : `${p.ym}-10`);
/** «6 500 с.» — для сообщений об ошибках. */
const fmtSom = (x: number) => `${Math.round(Number(x) || 0).toLocaleString('ru-RU')} с.`;
/** Подписка/аренда действует в месяце: с даты начала по дату окончания
 *  (то же правило, что в таблице «Аренда и подписки» и в планировании). */
const subLiveIn = (s: { dueDate?: string | null; endDate?: string | null }, ym: string) => {
  const startYm = s.dueDate ? String(s.dueDate).slice(0, 7) : null;
  const endYm = s.endDate ? String(s.endDate).slice(0, 7) : null;
  return !(startYm && ym < startYm) && !(endYm && ym > endYm);
};
/** Дата планового платежа банку: его срок, у старых — 1-е число месяца. */
const bankPpDate = (p: { dueDate?: string | null; ym: string }) => (p.dueDate ? String(p.dueDate).slice(0, 10) : `${p.ym}-01`);

/** Деньги месяца для «Схем бизнеса» (18.12.2026) — см. FinanceService.schemesMoney. */
export interface FinanceSchemesMoney {
  ym: string;
  /** «Доход за месяц» «Обзора». */
  income: number;
  /** «Расход по операциям» «Обзора». */
  expense: number;
  /** Карточки «Дохода» по направлениям (smm, development, design, maintenance). */
  dirs: Array<{
    direction: string; received: number; expected: number; plan: number;
    projectCount: number; pausedCount: number; pausedTariff: number;
  }>;
  /** «Просрочено» календаря «Планирования»: каждая не пришедшая в срок оплата. */
  late: Array<{ projectId: string; name: string; direction: string; date: string; amount: number }>;
  /** Сколько разных клиентов заплатили в месяце, по направлению. */
  payers: Record<string, number>;
  /** SMM: платили в прошлом месяце (prev) и из них остались (kept). */
  smmRenewal: { prev: number; kept: number };
}

interface FinMaps {
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  projects: FinanceProject[];
  employees: FinanceEmployee[];
  subscriptions: FinanceSubscription[];
  debts: FinanceDebt[];
  /** Настоящие долги — без кредитов и рассрочек банков. */
  realDebts: FinanceDebt[];
  acc: Map<string, FinanceAccount>;
  cat: Map<string, FinanceCategory>;
  proj: Map<string, FinanceProject>;
  emp: Map<string, FinanceEmployee>;
  sub: Map<string, FinanceSubscription>;
  debt: Map<string, FinanceDebt>;
}

@Injectable()
export class FinanceService implements OnModuleInit {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    @InjectRepository(FinanceTransaction) private txRepo: Repository<FinanceTransaction>,
    @InjectRepository(FinanceAccount) private accRepo: Repository<FinanceAccount>,
    @InjectRepository(FinanceCategory) private catRepo: Repository<FinanceCategory>,
    @InjectRepository(FinanceProject) private projRepo: Repository<FinanceProject>,
    @InjectRepository(FinanceEmployee) private empRepo: Repository<FinanceEmployee>,
    @InjectRepository(FinanceSubscription) private subRepo: Repository<FinanceSubscription>,
    @InjectRepository(FinanceDebt) private debtRepo: Repository<FinanceDebt>,
    @InjectRepository(FinancePlannedPayment) private ppRepo: Repository<FinancePlannedPayment>,
    @InjectRepository(FinanceAsset) private assetRepo: Repository<FinanceAsset>,
    @InjectRepository(FinanceBackup) private backupRepo: Repository<FinanceBackup>,
    @InjectRepository(FinanceForecastAdjustment) private forecastAdjRepo: Repository<FinanceForecastAdjustment>,
    @InjectRepository(FinancePayrollPeriod) private payrollPeriodRepo: Repository<FinancePayrollPeriod>,
    @InjectRepository(LateFineDecision) private lateRepo: Repository<LateFineDecision>,
    private ds: DataSource,
    private scheduler: FinanceScheduler,
    // TelegramModule помечен @Global — берём сервис без импорта модуля,
    // то есть без нового ребра в графе зависимостей.
    private telegram: TelegramService,
    // Последним и необязательным: старые тесты собирают сервис по позициям.
    @InjectRepository(FinanceInstallment) private instRepo?: Repository<FinanceInstallment>,
    // QA 17.12.2026: журнал ошибок CRM — сбои кронов финансов видны основателю.
    // Последним и необязательным: тесты собирают сервис по позициям.
    @Optional() private crmErrors?: CrmFeedbackService,
  ) {}

  // ─── SCHEMA: таблицы/колонки создаём вручную (на проде synchronize off) ──
  async onModuleInit() {
    const run = async (sql: string) => {
      try { await this.ds.query(sql); }
      catch (e: any) { this.logger.warn(`finance DDL skipped: ${String(e?.message || e).slice(0, 160)}`); }
    };

    await run(`CREATE TABLE IF NOT EXISTS finance_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key varchar(32),
      name varchar(120) NOT NULL, "startBalance" numeric(15,2) NOT NULL DEFAULT 0,
      color varchar(16), kind varchar(16),
      position int NOT NULL DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS finance_categories (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(120) NOT NULL,
      type varchar(16) NOT NULL, key varchar(32), builtin boolean NOT NULL DEFAULT false,
      position int NOT NULL DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS finance_projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(200) NOT NULL,
      direction varchar(16) NOT NULL DEFAULT 'smm', tariff numeric(15,2) NOT NULL DEFAULT 0,
      status varchar(16) DEFAULT 'active',
      note text, position int NOT NULL DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS finance_employees (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(200) NOT NULL,
      role varchar(120), salary numeric(15,2) NOT NULL DEFAULT 0,
      status varchar(16) NOT NULL DEFAULT 'active', position int NOT NULL DEFAULT 0,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS finance_subscriptions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(200) NOT NULL,
      kind varchar(16) NOT NULL DEFAULT 'subscription', amount numeric(15,2) NOT NULL DEFAULT 0,
      active boolean NOT NULL DEFAULT true, position int NOT NULL DEFAULT 0,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE TABLE IF NOT EXISTS finance_debts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(200) NOT NULL,
      "totalAmount" numeric(15,2) NOT NULL DEFAULT 0, "monthlyPayment" numeric(15,2) NOT NULL DEFAULT 0,
      note text, position int NOT NULL DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now())`);

    // Новые колонки справочников (расширенная финансовая модель).
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "contractDate" date`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "cycleAnchor" date`);
    // SMM: первый неполный месяц и день оплаты (решение владельца 18.12.2026,
    // smm-first-period.logic). То же делает миграция SmmFirstPeriod; NULL — как раньше.
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "firstDueDate" date`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "firstPeriodAmount" numeric(15,2)`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "payDay" smallint`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "archived" boolean NOT NULL DEFAULT false`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "multiMonth" boolean NOT NULL DEFAULT false`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "status" varchar(16) DEFAULT 'active'`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "retentionMonths" int`);
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "salesManagerId" uuid`);
    // История ответственного менеджера (сущность её читает). Миграция 1831000
    // на чистой базе пропускается — таблицы ещё нет, колонку создаём тут (15.11.2026).
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "salesManagerHistory" jsonb`);
    await run(`ALTER TABLE finance_accounts ADD COLUMN IF NOT EXISTS "color" varchar(16)`);
    await run(`ALTER TABLE finance_accounts ADD COLUMN IF NOT EXISTS "kind" varchar(16)`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "advance" numeric(15,2) NOT NULL DEFAULT 0`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "hireDate" date`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "terminationDate" date`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "employmentHistory" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "bonuses" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "category" varchar(80)`);
    // Помесячные авансы/штрафы + снапшоты выплаченных месяцев (месяцы независимы).
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "advances" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "fines" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "vacations" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "fineEntries" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "vacationEntries" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "bonusEntries" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "salarySnapshots" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "salaryHistory" jsonb`);
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "legacyPayrollHistory" jsonb`);
    // Привязка к аккаунту CRM: сотрудник видит свою зарплату в профиле.
    await run(`ALTER TABLE finance_employees ADD COLUMN IF NOT EXISTS "userId" uuid`);
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS "ux_finance_employees_user"
      ON finance_employees ("userId") WHERE "userId" IS NOT NULL`);
    // Колонка есть — достраиваем привязки по именам (идемпотентно).
    try { await this.backfillEmployeeLinks(); }
    catch (e: any) { this.logger.warn(`привязка ЗП к аккаунтам пропущена: ${String(e?.message || e).slice(0, 160)}`); }
    // Журнал активности финансов (кто/что/когда) — пишет интерцептор.
    await run(`CREATE TABLE IF NOT EXISTS finance_activity (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "userId" uuid, action varchar(160) NOT NULL, route varchar(200) NOT NULL,
      details jsonb, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fin_activity_created ON finance_activity ("createdAt" DESC)`);
    await run(`CREATE TABLE IF NOT EXISTS finance_forecast_adjustments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(160) NOT NULL,
      type varchar(12) NOT NULL, amount numeric(15,2) NOT NULL,
      "startYm" varchar(7) NOT NULL, "endYm" varchar(7), recurrence varchar(12) NOT NULL DEFAULT 'once',
      scenario varchar(16) NOT NULL DEFAULT 'all', note text,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    // Workflow зарплатных периодов. Таблица не переносит и не переписывает
    // старые операции: у legacy salaryYm остаётся nullable + fallback по date.
    await run(`CREATE TABLE IF NOT EXISTS finance_payroll_periods (
      ym varchar(7) PRIMARY KEY, status varchar(16) NOT NULL DEFAULT 'open',
      "closedAt" timestamptz, "closedById" uuid, "reopenedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_payroll_period_status_ym"
      ON finance_payroll_periods (status, ym DESC)`);
    // Рассрочки сотрудников (вещь куплена компанией, возврат частями).
    await run(`CREATE TABLE IF NOT EXISTS finance_installments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "employeeId" uuid NOT NULL,
      name varchar(200) NOT NULL, "totalAmount" numeric(15,2) NOT NULL DEFAULT 0,
      "monthlyAmount" numeric(15,2) NOT NULL DEFAULT 0, "startYm" varchar(7) NOT NULL,
      "paidBefore" numeric(15,2) NOT NULL DEFAULT 0, overrides jsonb, payments jsonb,
      "purchaseTxId" uuid, note text,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_installments_employee" ON finance_installments ("employeeId")`);
    // Способ возврата и дата платежа (27.10.2026).
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS method varchar(16) NOT NULL DEFAULT 'salary'`);
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS "dueDay" int`);
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS "dueDates" jsonb`);
    // Отметки «удержано из зарплаты» по месяцам (27.10.2026).
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS marks jsonb`);
    // Рассрочка через банк: банк, день оплаты банку и «Долг» с графиком (30.10.2026).
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS "bankName" varchar(100)`);
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS "bankDueDay" int`);
    await run(`ALTER TABLE finance_installments ADD COLUMN IF NOT EXISTS "debtId" uuid`);
    await run(`ALTER TABLE finance_categories ADD COLUMN IF NOT EXISTS "icon" varchar(40)`);
    await run(`ALTER TABLE finance_categories ADD COLUMN IF NOT EXISTS "color" varchar(16)`);
    await run(`ALTER TABLE finance_debts ADD COLUMN IF NOT EXISTS "counterparty" varchar(200)`);
    await run(`ALTER TABLE finance_debts ADD COLUMN IF NOT EXISTS "paidBefore" numeric(15,2) NOT NULL DEFAULT 0`);
    // Таблицы subscriptions/debts на проде созданы старой версией БЕЗ position —
    // без этих ALTER'ов любые SELECT/INSERT по ним падают и рушат сид целиком.
    await run(`ALTER TABLE finance_subscriptions ADD COLUMN IF NOT EXISTS "position" int NOT NULL DEFAULT 0`);
    await run(`ALTER TABLE finance_debts ADD COLUMN IF NOT EXISTS "position" int NOT NULL DEFAULT 0`);
    await run(`ALTER TABLE finance_debts ADD COLUMN IF NOT EXISTS "dueDay" int`);
    // Кредиты и рассрочки банков — в «Рассрочках», не в «Долгах» (30.10.2026).
    await run(`ALTER TABLE finance_debts ADD COLUMN IF NOT EXISTS kind varchar(16) NOT NULL DEFAULT 'debt'`);
    // «Вернуть до» настоящего долга (31.10.2026).
    await run(`ALTER TABLE finance_debts ADD COLUMN IF NOT EXISTS "dueDate" date`);
    // Отметки «оплачено без операции» по месяцам (см. FinanceSubscription.paidMarks).
    await run(`ALTER TABLE finance_subscriptions ADD COLUMN IF NOT EXISTS "paidMarks" jsonb`);
    // День оплаты подписки/аренды — для напоминаний.
    await run(`ALTER TABLE finance_subscriptions ADD COLUMN IF NOT EXISTS "dueDay" int`);
    await run(`ALTER TABLE finance_subscriptions ADD COLUMN IF NOT EXISTS "dueDate" date`);
    await run(`ALTER TABLE finance_subscriptions ADD COLUMN IF NOT EXISTS "endDate" date`);
    // Дата постановки проекта на паузу (статус 'paused').
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "pausedAt" date`);
    // Состояние SMM-цикла (паузы, удалённые автопланы, правка договора) —
    // только сырым SQL, в сущности колонки нет (15.11.2026).
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "smmCycle" jsonb`);
    // История изменений проекта (02.12.2026); миграция 1841000 на чистой базе
    // пропускается — таблицы ещё нет.
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "history" jsonb`);
    // Этапы проекта разработки (03.12.2026); миграция 1843000 на чистой базе
    // пропускается — таблиц ещё нет.
    await run(`ALTER TABLE finance_projects ADD COLUMN IF NOT EXISTS "stages" jsonb`);
    // Архивные счета: скрыты из карточек и селектов, история цела.
    await run(`ALTER TABLE finance_accounts ADD COLUMN IF NOT EXISTS "archived" boolean NOT NULL DEFAULT false`);

    // Снимки данных (автобэкап кроном + ручные из настроек).
    await run(`CREATE TABLE IF NOT EXISTS finance_backups (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind varchar(16) NOT NULL DEFAULT 'auto',
      stats jsonb, data jsonb NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now())`);

    // Плановые оплаты (SMM части, матрицы Dev/Design, график долгов).
    await run(`CREATE TABLE IF NOT EXISTS finance_planned_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "projectId" uuid, "debtId" uuid,
      ym varchar(7), "partNo" int DEFAULT 1, amount numeric(15,2) DEFAULT 0,
      status varchar(16) DEFAULT 'expected', "receivedTxId" uuid, auto boolean DEFAULT false,
      "createdAt" timestamptz DEFAULT now())`);
    await run(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS "dueDate" date`);
    await run(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS "stageId" varchar(40)`);
    // Оплата SMM вперёд со скидкой (17.12.2026): скидка месяца и признак
    // предоплаты (см. smm-prepay.logic). То же делает миграция SmmPrepay.
    await run(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS discount numeric(15,2) NOT NULL DEFAULT 0`);
    await run(`ALTER TABLE finance_planned_payments ADD COLUMN IF NOT EXISTS prepay boolean NOT NULL DEFAULT false`);

    // Инвентарь (оборудование + линейная амортизация).
    await run(`CREATE TABLE IF NOT EXISTS finance_assets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(200) NOT NULL,
      category varchar(60), "purchaseDate" date, price numeric(15,2) NOT NULL DEFAULT 0,
      "serviceMonths" int NOT NULL DEFAULT 0, status varchar(16) NOT NULL DEFAULT 'in_use',
      assignee varchar(200), serial varchar(120), "warrantyUntil" date, note text,
      position int NOT NULL DEFAULT 0, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    // План «Прочего» на месяцы (01.11.2026): примерные расходы на амортизацию
    // и развитие. Нет строки на месяц — берём среднее по прошлым месяцам.
    await run(`CREATE TABLE IF NOT EXISTS finance_other_plans (
      ym varchar(7) PRIMARY KEY, amount numeric(15,2) NOT NULL,
      "updatedAt" timestamptz NOT NULL DEFAULT now())`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fpp_project ON finance_planned_payments("projectId")`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fpp_debt ON finance_planned_payments("debtId")`);
    await run(`CREATE INDEX IF NOT EXISTS idx_fpp_ym ON finance_planned_payments(ym)`);

    // Новые колонки транзакции + перевод enum-полей в varchar (динамические справочники)
    for (const col of [
      `ADD COLUMN IF NOT EXISTS "accountId" uuid`,
      `ADD COLUMN IF NOT EXISTS "fromAccountId" uuid`,
      `ADD COLUMN IF NOT EXISTS "toAccountId" uuid`,
      `ADD COLUMN IF NOT EXISTS "categoryId" uuid`,
      `ADD COLUMN IF NOT EXISTS "projectId" uuid`,
      `ADD COLUMN IF NOT EXISTS "employeeId" uuid`,
      `ADD COLUMN IF NOT EXISTS "debtId" uuid`,
      `ADD COLUMN IF NOT EXISTS "subscriptionId" uuid`,
      `ADD COLUMN IF NOT EXISTS comment text`,
    ]) await run(`ALTER TABLE finance_transactions ${col}`);

    // Смена типа с USING переписывает таблицу операций целиком (и все её
    // индексы) под блокировкой, даже когда тип уже нужный, — так было при
    // каждом запуске сервера. Сначала смотрим, какой тип стоит сейчас, и
    // меняем только то, что ещё не переведено (27.11.2026). Не узнали типы —
    // выполняем всё, как раньше.
    const txColumnTypes = new Map<string, string>();
    try {
      const cols: Array<{ name: string; type: string; len: number | null }> = await this.ds.query(
        `SELECT column_name AS name, data_type AS type, character_maximum_length AS len
           FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'finance_transactions'`);
      for (const c of cols || []) txColumnTypes.set(c.name, `${c.type}:${c.len ?? ''}`);
    } catch (e: any) {
      this.logger.warn(`finance column types not read: ${String(e?.message || e).slice(0, 160)}`);
    }
    const isVarchar = (column: string, length: number) => txColumnTypes.get(column) === `character varying:${length}`;

    if (!isVarchar('type', 16)) await run(`ALTER TABLE finance_transactions ALTER COLUMN type TYPE varchar(16) USING type::text`);
    await run(`ALTER TABLE finance_transactions ALTER COLUMN account DROP NOT NULL`);
    if (!isVarchar('account', 32)) await run(`ALTER TABLE finance_transactions ALTER COLUMN account TYPE varchar(32) USING account::text`);
    await run(`ALTER TABLE finance_transactions ALTER COLUMN description DROP NOT NULL`);
    await run(`ALTER TABLE finance_transactions ALTER COLUMN category DROP NOT NULL`);
    if (!isVarchar('category', 120)) await run(`ALTER TABLE finance_transactions ALTER COLUMN category TYPE varchar(120) USING category::text`);
    if (!isVarchar('status', 16)) {
      await run(`ALTER TABLE finance_transactions ALTER COLUMN status DROP DEFAULT`);
      await run(`ALTER TABLE finance_transactions ALTER COLUMN status TYPE varchar(16) USING status::text`);
    }
    await run(`ALTER TABLE finance_transactions ALTER COLUMN status SET DEFAULT 'completed'`);
    if (!isVarchar('paymentMethod', 16)) await run(`ALTER TABLE finance_transactions ALTER COLUMN "paymentMethod" TYPE varchar(16) USING "paymentMethod"::text`);
    // Месяц начисления ЗП. Старые строки намеренно не переписываем: все
    // зарплатные выборки поддерживают fallback на месяц фактической даты.
    await run(`ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS "salaryYm" varchar(7)`);
    await run(`ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS "recipientId" uuid`);
    await run(`ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS source varchar(32)`);
    await run(`ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS "externalId" varchar(100)`);
    await run(`ALTER TABLE finance_transactions ADD COLUMN IF NOT EXISTS "affectsBalance" boolean NOT NULL DEFAULT true`);
    await run(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_fin_tx_source_external"
      ON finance_transactions (source, "externalId")
      WHERE source IS NOT NULL AND "externalId" IS NOT NULL`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_tx_posted_date_type"
      ON finance_transactions (date, type)
      WHERE COALESCE(status, 'completed') = 'completed'`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_tx_employee_salary_ym"
      ON finance_transactions ("employeeId", "salaryYm")`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_tx_project_date"
      ON finance_transactions ("projectId", date)`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_tx_subscription_date"
      ON finance_transactions ("subscriptionId", date)`);
    await run(`CREATE INDEX IF NOT EXISTS "IDX_fin_tx_debt_date"
      ON finance_transactions ("debtId", date)`);

    await this.seedDefaults();

    // Разовое обновление иконок/цветов дефолтных категорий (стиль референса,
    // разные цвета). Каждый UPDATE срабатывает ТОЛЬКО если иконка/цвет ещё
    // старые дефолтные — ручные правки пользователя не затрагиваем.
    // Маркер в finance_activity гарантирует однократность.
    try {
      const mark = 'SYSTEM category-icons-v2';
      const done = await this.ds.query(`SELECT 1 FROM finance_activity WHERE route = $1 LIMIT 1`, [mark]);
      if (!done.length) {
        const upd = async (sql: string, params: any[]) => { try { await this.ds.query(sql, params); } catch (e: any) { this.logger.warn(`cat-icon upd: ${String(e?.message || e).slice(0, 120)}`); } };
        // ВАЖНО: иконку и цвет обновляем РАЗДЕЛЬНО, каждый — только если
        // соответствующее старое значение ещё дефолтное. Иначе комбинированный
        // UPDATE по одному лишь old-icon затирал бы кастомный ЦВЕТ (цвет можно
        // было менять и раньше через палитру, иконку — нет).
        await upd(`UPDATE finance_categories SET color=$1 WHERE key='development' AND color=$2`, ['#2563eb', '#0ea5e9']);
        await upd(`UPDATE finance_categories SET icon=$1 WHERE key='debt_return' AND icon=$2`, ['undo', 'plus']);
        await upd(`UPDATE finance_categories SET icon=$1 WHERE key='salary' AND icon=$2`, ['banknote', 'salary']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE key='salary' AND color=$2`, ['#f59e0b', '#f97316']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE key='rent' AND color=$2`, ['#8b5cf6', '#e11d48']);
        await upd(`UPDATE finance_categories SET icon=$1 WHERE key='subscription' AND icon=$2`, ['creditCard', 'transactions']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE key='subscription' AND color=$2`, ['#ec4899', '#d946ef']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE key='debt' AND color=$2`, ['#e11d48', '#d97706']);
        // Не-builtin дефолты — по имени+типу, если иконка/цвет ещё дефолтные.
        await upd(`UPDATE finance_categories SET icon=$1 WHERE name='Реклама (ADS)' AND type='expense' AND icon=$2`, ['megaphone', 'target']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE name='Транспорт' AND type='expense' AND color=$2`, ['#06b6d4', '#0891b2']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE name='Печать' AND type='expense' AND color=$2`, ['#6366f1', '#7c3aed']);
        await upd(`UPDATE finance_categories SET icon=$1 WHERE name='Накопление' AND type='saving' AND icon=$2`, ['piggy', 'income']);
        await upd(`UPDATE finance_categories SET color=$1 WHERE name='Накопление' AND type='saving' AND color=$2`, ['#10b981', '#7c3aed']);
        await upd(`UPDATE finance_categories SET icon=$1 WHERE name='Прочее' AND icon=$2`, ['box', 'dots']);
        await this.ds.query(
          `INSERT INTO finance_activity (action, route, details) VALUES ('Иконки/цвета категорий обновлены (стиль референса)', $1, '{}'::jsonb)`,
          [mark],
        );
        this.logger.log('finance category icons v2 applied');
      }
    } catch (e: any) {
      this.logger.warn(`category-icons migration failed: ${String(e?.message || e).slice(0, 160)}`);
    }

    // Бэкфилл: старые записи с enum-счётом → на новый accountId по ключу.
    await run(`UPDATE finance_transactions t SET "accountId" = a.id
      FROM finance_accounts a WHERE t."accountId" IS NULL AND t.account IS NOT NULL AND a.key = t.account`);
    // Legacy: сотрудники со статусом 'inactive' → 'fired'.
    await run(`UPDATE finance_employees SET status = 'fired' WHERE status = 'inactive'`);

    // Разовая правка (18.07.2026): ранее июль-2026 был принудительно «закрыт»
    // снапшотами (когда месяц ЗП определялся датой операции). С вводом
    // «месяца начисления» (salaryYm) июль снова становится ОТКРЫТЫМ месяцем —
    // пересчитываем снапшот июля по операциям месяца начисления: где выплат
    // нет, заморозка снимается и можно вносить авансы/штрафы/бонусы за июль.
    // Балансы НЕ затрагиваются (снапшоты денег не двигают). Маркер в
    // finance_activity — однократность; старый маркер auto-close-2026-07
    // оставлен как есть, повторно месяц не закрываем.
    try {
      const mark = 'SYSTEM reopen-2026-07-salaryYm';
      const done = await this.ds.query(
        `SELECT 1 FROM finance_activity WHERE route = $1 LIMIT 1`, [mark],
      );
      if (!done.length) {
        const emps = await this.empRepo.find();
        for (const e of emps) await this.refreshSalarySnapshot(e.id, '2026-07');
        await this.ds.query(
          `INSERT INTO finance_activity (action, route, details)
           VALUES ('Июль 2026 переоткрыт (ввод «месяца начисления» зарплаты)', $1, '{}'::jsonb)`,
          [mark],
        );
        this.logger.log('salary reopen 2026-07 (salaryYm) done');
      }
    } catch (e: any) {
      this.logger.warn(`salary reopen migration failed: ${String(e?.message || e).slice(0, 160)}`);
    }

    // Для Навруза ранняя фиксированная ставка 4 000 с марта подтверждена
    // владельцем и записывается явно — аванс/финальная выплата её не меняют.
    // Для остальных сотрудников ставки из сумм выплат не угадываем. Июнь/
    // июль, операции, авансы и балансы не изменяем.
    //
    // Март–май переносим в отдельное поле как ИСТОРИЧЕСКИЕ ФАКТЫ. Это не
    // salaryHistory, не закрытый снапшот и не банковская проводка: в старой
    // таблице нет точной даты, счёта и разбивки суммы.
    try {
      const mark = 'SYSTEM notion-payroll-history-pre-june-v3';
      const done = await this.ds.query(
        `SELECT 1 FROM finance_activity WHERE route = $1 LIMIT 1`, [mark],
      );
      if (!done.length) {
        const employees = await this.empRepo.find();
        const paymentsByName = new Map(NOTION_PAYROLL_HISTORY.map(row => [row.name, row.paidByYm]));
        const confirmedRatesByName = new Map(NOTION_CONFIRMED_SALARY_HISTORY.map(row => [row.name, row]));
        let repairedHistories = 0;
        let importedMonths = 0;
        for (const employee of employees) {
          const paidByYm = paymentsByName.get(employee.name);
          const confirmedRate = confirmedRatesByName.get(employee.name);
          if (!confirmedRate && !paidByYm) continue;

          let changed = false;
          if (confirmedRate) {
            const history = { ...(employee.salaryHistory || {}) };
            if (Number(history[confirmedRate.effectiveYm]) !== confirmedRate.salary) {
              history[confirmedRate.effectiveYm] = confirmedRate.salary;
              employee.salaryHistory = history;
              repairedHistories++;
              changed = true;
            }
          }

          if (paidByYm) {
            const history = { ...(employee.legacyPayrollHistory || {}) };
            for (const [ym, paid] of Object.entries(paidByYm)) {
              if (ym >= '2026-06' || history[ym]) continue;
              history[ym] = {
                paid: r2(paid),
                source: 'notion',
              };
              importedMonths++;
              changed = true;
            }
            employee.legacyPayrollHistory = history;
          }

          if (changed) {
            await this.empRepo.save(employee);
          }
        }
        await this.ds.query(
          `INSERT INTO finance_activity (action, route, details)
           VALUES ('История зарплат Notion (март–май) добавлена', $1, $2::jsonb)`,
          [mark, JSON.stringify({ repairedHistories, importedMonths, untouchedFromYm: '2026-06' })],
        );
        this.logger.log(`notion payroll history: ${repairedHistories} histories, ${importedMonths} months`);
      }
    } catch (e: any) {
      this.logger.warn(`notion payroll-history migration failed: ${String(e?.message || e).slice(0, 160)}`);
    }

    // Старая миграция salary-history-from-snapshots-v1 ошибочно принимала
    // сумму закрытой ведомости (иногда аванс или остаток) за установленный
    // оклад. Удаляем только совпадающие со snapshot точки. Явные изменения
    // из журнала действий и подтверждённые ставки сохраняются.
    try {
      const mark = 'SYSTEM salary-history-remove-snapshot-artifacts-v2';
      const done = await this.ds.query(
        `SELECT 1 FROM finance_activity WHERE route = $1 LIMIT 1`, [mark],
      );
      if (!done.length) {
        const employees = await this.empRepo.find();
        const activityRows = await this.ds.query(
          `SELECT route, details FROM finance_activity
           WHERE route LIKE 'PATCH %/employees/%'
             AND details ? 'salaryEffectiveYm'
             AND details ? 'salary'`,
        );
        const explicitByEmployee = new Map<string, Record<string, number>>();
        for (const row of activityRows) {
          const employeeId = String(row.route || '').match(/\/employees\/([^/?\s]+)/)?.[1];
          const details = typeof row.details === 'string' ? JSON.parse(row.details) : row.details;
          const ym = String(details?.salaryEffectiveYm || '');
          if (!employeeId || !YM_RE.test(ym)) continue;
          explicitByEmployee.set(employeeId, {
            ...(explicitByEmployee.get(employeeId) || {}),
            [ym]: r2(details.salary),
          });
        }
        const baselineByName = new Map(NOTION_EMPLOYEES.map(row => [row.name, row.salary]));
        const confirmedByName = new Map<string, Record<string, number>>();
        for (const row of NOTION_CONFIRMED_SALARY_HISTORY) {
          confirmedByName.set(row.name, {
            ...(confirmedByName.get(row.name) || {}),
            [row.effectiveYm]: row.salary,
          });
        }
        let repaired = 0;
        for (const employee of employees) {
          const nextHistory = repairFinanceSalaryHistory(employee, {
            asOfYm: currentYm(),
            baselineSalary: baselineByName.get(employee.name),
            confirmedRates: confirmedByName.get(employee.name),
            explicitRates: explicitByEmployee.get(employee.id),
          });
          if (JSON.stringify(nextHistory) === JSON.stringify(employee.salaryHistory || {})) continue;
          employee.salaryHistory = nextHistory;
          await this.empRepo.save(employee);
          repaired++;
        }
        await this.ds.query(
          `INSERT INTO finance_activity (action, route, details)
           VALUES ('Ложные ставки из выплат удалены из истории окладов', $1, $2::jsonb)`,
          [mark, JSON.stringify({ repaired })],
        );
        this.logger.log(`snapshot salary-history artifacts removed: ${repaired}`);
      }
    } catch (e: any) {
      this.logger.warn(`salary-history artifact cleanup failed: ${String(e?.message || e).slice(0, 160)}`);
    }

    // Полный денежный архив Notion (февраль–май) нужен для P&L и просмотра
    // прошлых месяцев. Он намеренно НЕ меняет текущие остатки счетов: в июне
    // CRM начала вести баланс со своего startBalance.
    try {
      const summary = await this.importNotionHistoricalTransactions();
      if (summary.imported > 0) {
        this.logger.log(`notion transaction history: ${summary.imported} rows imported`);
      }
    } catch (e: any) {
      // Импорт атомарный и повторится при следующем запуске. Остальная CRM
      // должна подняться даже при временной проблеме справочников/БД.
      this.logger.warn(`notion transaction-history migration failed: ${String(e?.message || e).slice(0, 200)}`);
    }

    // Идемпотентная сверка SMM-циклов восстанавливает пропущенные остатки у
    // уже проведённых частичных оплат. Это важно после обновления логики:
    // денежную транзакцию не переписываем, добавляем только недостающий план.
    try {
      const smmProjects = (await this.projRepo.find())
        .filter(project => project.direction === 'smm' && isEarning(project));
      for (const project of smmProjects) await this.ensureSmmFollowUps(project.id);
    } catch (e: any) {
      this.logger.warn(`smm startup reconciliation failed: ${String(e?.message || e).slice(0, 200)}`);
    }

    // Разовая отмена ложных штрафов за опоздание 10–12.11.2026 — после
    // старта, чтобы не задерживать подъём сервера. Ровно один раз (15.11.2026):
    // раньше она шла после КАЖДОГО запуска и отменяла бы и законные штрафы
    // за эти дни, выставленные позже. Маркер в finance_activity — как у
    // остальных разовых SYSTEM-миграций.
    setTimeout(() => {
      void (async () => {
        const mark = 'SYSTEM refund-wrong-late-fines-2026-11-10';
        try {
          const done = await this.ds.query(`SELECT 1 FROM finance_activity WHERE route = $1 LIMIT 1`, [mark]);
          if (done.length) return;
          const r = await this.refundWrongLateFines();
          await this.ds.query(
            `INSERT INTO finance_activity (action, route, details)
             VALUES ('Отменены ложные штрафы за опоздание 10–12.11.2026', $1, $2::jsonb)`,
            [mark, JSON.stringify(r)],
          );
          if (r.refunded || r.failed) this.logger.log(`Ложные штрафы 10–12.11: отменено ${r.refunded}, не удалось ${r.failed}, сообщений ${r.notified}`);
        } catch (e: any) {
          this.logger.warn(`refundWrongLateFines failed: ${String(e?.message || e).slice(0, 200)}`);
        }
      })();
    }, 20_000).unref?.();
  }

  /** Точные итоги набора исторических проводок — одновременно аудит импорта
   *  и защита от случайной порчи сгенерированного файла. */
  private notionHistoryTotals(rows: readonly NotionHistoryTransaction[]) {
    const byMonth: Record<string, { count: number; income: number; expense: number; transfer: number }> = {};
    let income = 0, expense = 0, transfer = 0;
    for (const row of rows) {
      const ym = ymOf(row.date);
      byMonth[ym] ||= { count: 0, income: 0, expense: 0, transfer: 0 };
      byMonth[ym].count++;
      byMonth[ym][row.type] = r2(byMonth[ym][row.type] + Number(row.amount));
      if (row.type === 'income') income += Number(row.amount);
      else if (row.type === 'expense') expense += Number(row.amount);
      else transfer += Number(row.amount);
    }
    return {
      byMonth,
      all: {
        count: rows.length,
        income: r2(income),
        expense: r2(expense),
        transfer: r2(transfer),
        net: r2(income - expense),
      },
    };
  }

  /** Идемпотентный импорт денежной истории Notion до cutover CRM.
   *
   * Одна SERIALIZABLE-транзакция содержит safety snapshot, все новые строки
   * и запись аудита. При любой ошибке не сохраняется ничего. Уникальная пара
   * source/externalId дополнительно защищает от двух параллельных запусков.
   */
  private async importNotionHistoricalTransactions(
    rows: readonly NotionHistoryTransaction[] = NOTION_HISTORY_TRANSACTIONS,
  ) {
    const allowedTypes = new Set(['income', 'expense', 'transfer']);
    const allowedAccountKeys = new Set(['alif', 'cash', 'dushanbe_city']);
    const externalIds = new Set<string>();
    const eligible: NotionHistoryTransaction[] = [];
    let cutoffRejected = 0;

    for (const row of rows) {
      const externalId = String(row.externalId || '').trim();
      if (!externalId || externalId.length > 100) {
        throw new BadRequestException('Архив Notion: некорректный externalId');
      }
      if (externalIds.has(externalId)) {
        throw new BadRequestException(`Архив Notion: повторяющийся externalId ${externalId}`);
      }
      externalIds.add(externalId);

      const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(row.date)
        && !Number.isNaN(Date.parse(`${row.date}T00:00:00Z`))
        && new Date(`${row.date}T00:00:00Z`).toISOString().slice(0, 10) === row.date;
      if (!isoDate) throw new BadRequestException(`Архив Notion: неверная дата ${row.date}`);
      if (!allowedTypes.has(row.type)) {
        throw new BadRequestException(`Архив Notion: неверный тип ${row.type}`);
      }
      if (!Number.isFinite(Number(row.amount)) || Number(row.amount) <= 0) {
        throw new BadRequestException(`Архив Notion ${externalId}: неверная сумма`);
      }
      for (const key of [row.accountKey, row.fromKey, row.toKey].filter(Boolean) as string[]) {
        if (!allowedAccountKeys.has(key)) {
          throw new BadRequestException(`Архив Notion ${externalId}: неизвестный счёт ${key}`);
        }
      }
      if (row.date >= NOTION_HISTORY_CUTOFF_DATE) {
        cutoffRejected++;
        continue;
      }
      if (row.type === 'transfer') {
        if (!row.fromKey || !row.toKey || row.fromKey === row.toKey) {
          throw new BadRequestException(`Архив Notion ${externalId}: неверные счета перевода`);
        }
      } else if (!row.accountKey) {
        throw new BadRequestException(`Архив Notion ${externalId}: не указан счёт`);
      }
      eligible.push(row);
    }

    // Сгенерированный production-набор должен совпадать с проверенными
    // контрольными суммами до начала любых записей в БД.
    if (rows === NOTION_HISTORY_TRANSACTIONS) {
      const actual = this.notionHistoryTotals(eligible);
      const expected = NOTION_HISTORY_TOTALS;
      if (JSON.stringify(actual.byMonth) !== JSON.stringify(expected.byMonth)
        || actual.all.count !== expected.all.count
        || actual.all.income !== expected.all.income
        || actual.all.expense !== expected.all.expense
        || actual.all.transfer !== expected.all.transfer) {
        throw new BadRequestException('Архив Notion: контрольные суммы не совпадают');
      }
    }

    return this.ds.transaction('SERIALIZABLE', async em => {
      await em.query('SELECT pg_advisory_xact_lock($1)', [NOTION_HISTORY_ADVISORY_LOCK_KEY]);
      const txRepo = em.getRepository(FinanceTransaction);
      const accountRepo = em.getRepository(FinanceAccount);
      const categoryRepo = em.getRepository(FinanceCategory);
      const activityRepo = em.getRepository(FinanceActivity);
      const [existing, accounts, categories] = await Promise.all([
        txRepo.find({ where: { source: 'notion' } as any }),
        accountRepo.find(),
        categoryRepo.find(),
      ]);
      const accountByKey = new Map(accounts
        .filter(account => account.key)
        .map(account => [account.key as string, account]));
      const categoryAliases: Record<string, { name: string; type: 'income' | 'expense' }> = {
        other_income: { name: 'Прочее', type: 'income' },
        other_expense: { name: 'Прочее', type: 'expense' },
        transport: { name: 'Транспорт', type: 'expense' },
        print: { name: 'Печать', type: 'expense' },
        ads: { name: 'Реклама (ADS)', type: 'expense' },
      };
      const categoryFor = (row: NotionHistoryTransaction) => {
        if (!row.categoryKey) return null;
        const type = row.type === 'income' ? 'income' : row.type === 'expense' ? 'expense' : 'transfer';
        const alias = categoryAliases[row.categoryKey];
        const category = alias
          ? categories.find(item => item.name === alias.name && item.type === alias.type)
          : categories.find(item => item.key === row.categoryKey && item.type === type);
        if (!category) {
          throw new BadRequestException(
            `Архив Notion ${row.externalId}: категория ${row.categoryKey} (${type}) не найдена`,
          );
        }
        return category;
      };
      const accountFor = (key: string | null, row: NotionHistoryTransaction) => {
        if (!key) return null;
        const account = accountByKey.get(key);
        if (!account) {
          throw new BadRequestException(`Архив Notion ${row.externalId}: счёт ${key} не найден`);
        }
        return account;
      };

      // externalId означает «эта точная строка уже импортирована», а не просто
      // совпадение ключа. Если запись была вручную/ошибочно искажена, падение
      // безопаснее молчаливого пропуска или автопочинки финансовой истории.
      const existingByExternalId = new Map<string, FinanceTransaction>();
      for (const tx of existing) {
        if (!tx.externalId) {
          throw new BadRequestException(`Архив Notion: существующая операция ${tx.id} без externalId`);
        }
        if (existingByExternalId.has(tx.externalId)) {
          throw new BadRequestException(`Архив Notion: в БД повторяется externalId ${tx.externalId}`);
        }
        existingByExternalId.set(tx.externalId, tx);
      }
      const presentIds = new Set<string>();
      for (const row of eligible) {
        const tx = existingByExternalId.get(row.externalId);
        if (!tx) continue;
        const account = accountFor(row.accountKey, row);
        const from = accountFor(row.fromKey, row);
        const to = accountFor(row.toKey, row);
        const category = categoryFor(row);
        const mismatches: string[] = [];
        if (tx.type !== row.type) mismatches.push('тип');
        if (r2(tx.amount) !== r2(row.amount)) mismatches.push('сумма');
        if (tx.date !== row.date) mismatches.push('дата');
        if ((tx.accountId ?? null) !== (account?.id ?? null)) mismatches.push('счёт');
        if ((tx.fromAccountId ?? null) !== (from?.id ?? null)) mismatches.push('счёт списания');
        if ((tx.toAccountId ?? null) !== (to?.id ?? null)) mismatches.push('счёт зачисления');
        if ((tx.categoryId ?? null) !== (category?.id ?? null)) mismatches.push('категория');
        if (tx.status !== FinanceTxStatus.COMPLETED) mismatches.push('статус');
        if (tx.affectsBalance !== false) mismatches.push('влияние на баланс');
        if (mismatches.length) {
          throw new BadRequestException(
            `Архив Notion ${row.externalId}: существующая операция не совпадает с источником (${mismatches.join(', ')})`,
          );
        }
        presentIds.add(row.externalId);
      }
      const missing = eligible.filter(row => !presentIds.has(row.externalId));
      const datasetTotals = this.notionHistoryTotals(eligible);
      if (!missing.length) {
        return {
          imported: 0,
          alreadyPresent: presentIds.size,
          cutoffRejected,
          totals: datasetTotals,
          safetyBackupId: null,
        };
      }

      const entities = missing.map(row => {
        const account = accountFor(row.accountKey, row);
        const from = accountFor(row.fromKey, row);
        const to = accountFor(row.toKey, row);
        const category = categoryFor(row);
        const title = String(row.name || '').trim() || 'Операция Notion';
        const note = String(row.comment || '').trim();
        const comment = note && note !== title ? `${title} — ${note}` : title;
        return txRepo.create({
          type: row.type as FinanceTxType,
          amount: r2(row.amount),
          date: row.date,
          status: FinanceTxStatus.COMPLETED,
          accountId: account?.id ?? null,
          fromAccountId: from?.id ?? null,
          toAccountId: to?.id ?? null,
          categoryId: category?.id ?? null,
          projectId: null,
          employeeId: null,
          debtId: null,
          subscriptionId: null,
          salaryYm: null,
          comment,
          account: row.accountKey ?? null,
          splits: null,
          category: category?.name ?? null,
          description: note || title,
          counterparty: title,
          project: null,
          paymentMethod: null,
          source: 'notion',
          externalId: row.externalId,
          affectsBalance: false,
          createdById: null,
        });
      });

      // Точка возврата создаётся только если действительно появились новые
      // строки, непосредственно перед их вставкой и в той же транзакции.
      const before = await this.exportAllWithManager(em);
      const safetyBackup = await this.saveBackupWithManager(em, 'pre_import', before);
      await txRepo.save(entities, { chunk: 500 });
      const importedTotals = this.notionHistoryTotals(missing);
      const details = {
        source: NOTION_HISTORY_METADATA.source,
        range: {
          from: NOTION_HISTORY_METADATA.dateFromInclusive,
          toExclusive: NOTION_HISTORY_CUTOFF_DATE,
        },
        affectsBalance: false,
        imported: missing.length,
        alreadyPresent: presentIds.size,
        cutoffRejected,
        safetyBackupId: safetyBackup.id,
        importedTotals,
        datasetTotals,
      };
      await activityRepo.save(activityRepo.create({
        userId: null,
        action: 'Исторические операции Notion импортированы',
        route: 'SYSTEM notion-historical-transactions-v1',
        details,
      }));
      return {
        imported: missing.length,
        alreadyPresent: presentIds.size,
        cutoffRejected,
        totals: datasetTotals,
        importedTotals,
        safetyBackupId: safetyBackup.id,
      };
    });
  }

  private async seedDefaults() {
    try {
      if (await this.accRepo.count() === 0) {
        await this.accRepo.save(DEFAULT_ACCOUNTS.map(a => this.accRepo.create({ ...a, startBalance: 0 })));
      }
      if (await this.catRepo.count() === 0) {
        await this.catRepo.save(DEFAULT_CATEGORIES.map(c => this.catRepo.create(c)));
      } else {
        // Системные категории, появившиеся позже первого сида.
        for (const key of ['maintenance', 'installment']) {
          if (await this.catRepo.findOne({ where: { key } })) continue;
          const def = DEFAULT_CATEGORIES.find(c => c.key === key);
          if (def) await this.catRepo.save(this.catRepo.create(def));
        }
        await this.backfillCategoryIcons();
      }
      // Реальные legacy-снимки нельзя незаметно загружать в новую/очищенную
      // базу. Они доступны только для явной одноразовой миграции.
      if (process.env.FINANCE_SEED_LEGACY_DATA === 'true') {
        await this.seedWebRand();
        await this.seedNotionSnapshot();
        await this.linkNotionSubscriptionPayments();
        await this.linkNotionSmmParts();
      }
    } catch (e: any) {
      this.logger.warn(`finance seed skipped: ${String(e?.message || e).slice(0, 200)}`);
    }
  }

  /** Оплаты SMM-клиентов из Notion, разнесённые по частям (июнь–июль 2026):
   *  полученные части привязываются к УЖЕ существующим операциям журнала
   *  (денег не двигает — балансы не меняются), ожидаемые получают срок из
   *  заметок Notion («24/28/30 июля второй транш», «9 июля за июль», «за июль
   *  не оплачено»). Идемпотентно: по ключу (проект, месяц, часть); разовая
   *  правка данных — после 2026-08-15 не выполняется. */
  private async linkNotionSmmParts() {
    if (todayISO() > '2026-08-15') return;
    const projByName = new Map((await this.projRepo.find()).map(p => [p.name, p]));

    const findTx = async (comment: string, date: string, amount: number) => {
      const txs = await this.txRepo.find({ where: { type: FinanceTxType.INCOME, date, comment } as any });
      return txs.find(t => Number(t.amount) === amount) ?? null;
    };
    const ensure = async (
      projName: string, ym: string, partNo: number, amount: number,
      status: 'received' | 'expected',
      opts: { due?: string; tx?: [string, string, number] } = {},
    ) => {
      const p = projByName.get(projName);
      if (!p) return;
      if (await this.ppRepo.findOne({ where: { projectId: p.id, ym, partNo } as any })) return;
      let receivedTxId: string | null = null;
      if (status === 'received' && opts.tx) {
        const tx = await findTx(...opts.tx);
        if (!tx) return; // операция журнала не найдена — не выдумываем оплату
        receivedTxId = tx.id;
      }
      await this.ppRepo.save(this.ppRepo.create({
        projectId: p.id, ym, partNo, amount, status,
        receivedTxId, dueDate: opts.due ?? null, auto: false,
      }));
    };

    // Частично оплаченные: часть 1 = операция журнала, часть 2 = срок из заметки.
    await ensure('Клиника Жасмин', '2026-06', 1, 1500, 'received', { tx: ['Клиника Жасмин — остаток 2к от 3500', '2026-06-26', 1500] });
    await ensure('Клиника Жасмин', '2026-06', 2, 2000, 'expected', { due: '2026-07-24' });
    await ensure('Сеченак', '2026-06', 1, 2100, 'received', { tx: ['Оплата за Сеченак — Тариф 3500', '2026-06-30', 2100] });
    await ensure('Сеченак', '2026-06', 2, 1400, 'expected', { due: '2026-07-28' });
    // Индотач: 800 + 850 = 1650 одной частью (обе оплаты 4 июля, привязка к большей).
    await ensure('Клиника Индотач', '2026-07', 1, 1650, 'received', { tx: ['Проект Индотач — У Мухаммада', '2026-07-04', 850] });
    await ensure('Клиника Индотач', '2026-07', 2, 1850, 'expected', { due: '2026-07-30' });
    // Аке: июнь закрыт двумя частями (первая — в сиде), июль ждём к 9-му.
    await ensure('Аке Нем Центр', '2026-06', 2, 1750, 'received', { tx: ['Оплата за Аке', '2026-06-30', 1750] });
    await ensure('Аке Нем Центр', '2026-07', 1, 3500, 'expected', { due: '2026-07-09' });
    // Ирам синема: июльская оплата целиком.
    await ensure('Iram cinema', '2026-07', 1, 3500, 'received', { tx: ['Ирам синема', '2026-07-02', 3500] });
    // «За июль не оплачено» — ожидаем с начала месяца (день контракта = 1-е).
    await ensure('Asan', '2026-07', 1, 2500, 'expected', { due: '2026-07-01' });
    await ensure('Furug clinic', '2026-07', 1, 3000, 'expected', { due: '2026-07-01' });
  }

  /** Оплаты аренды/подписок июля из снимка Notion: привязывает уже
   *  существующие операции журнала к позициям (балансы счетов не меняются —
   *  деньги уже списаны этими операциями) и отмечает Adobe оплаченным без
   *  операции (2026-07-02). Идемпотентно: операции ищутся по точному
   *  фингерпринту (комментарий+дата+сумма) и только пока не привязаны;
   *  после 2026-08-15 не выполняется вовсе — это разовая правка данных. */
  private async linkNotionSubscriptionPayments() {
    if (todayISO() > '2026-08-15') return;
    const subs = await this.subRepo.find();
    const byName = new Map(subs.map(s => [s.name, s]));

    const link = async (subName: string, comment: string, date: string, amounts: number[]) => {
      const s = byName.get(subName);
      if (!s) return;
      const txs = await this.txRepo.find({ where: { type: FinanceTxType.EXPENSE, date, comment } as any });
      for (const t of txs) {
        if (!t.subscriptionId && amounts.includes(Number(t.amount))) {
          t.subscriptionId = s.id;
          await this.txRepo.save(t);
        }
      }
    };
    await link('Аренда офиса', 'Аренда офиса 2', '2026-07-06', [2000, 4000]);
    await link('Claude', 'Подписка на клауд', '2026-07-04', [1860]);

    const adobe = byName.get('Adobe');
    if (adobe && !(adobe.paidMarks || []).some(x => x.ym === '2026-07')) {
      adobe.paidMarks = [...(adobe.paidMarks || []), { ym: '2026-07', date: '2026-07-02' }];
      await this.subRepo.save(adobe);
    }
  }

  /** Снимок реальных данных из Notion (2026-07-07): счета, клиенты, авансы,
   *  журнал операций. Применяется ОДИН раз — только пока журнал пуст; после
   *  первой транзакции (своей или из снимка) больше никогда не трогает БД. */
  private async seedNotionSnapshot() {
    if ((await this.txRepo.count()) > 0) return;

    // Счета: имена как в Notion + стартовые остатки, дающие точные балансы.
    const accounts = await this.accRepo.find();
    const accByKey = new Map(accounts.filter(a => a.key).map(a => [a.key as string, a]));
    for (const na of NOTION_ACCOUNTS) {
      const a = accByKey.get(na.key);
      if (!a) continue;
      a.name = na.name;
      a.startBalance = na.startBalance;
      if (!a.color) a.color = na.color;
      await this.accRepo.save(a);
    }

    // Клиенты: чиним искажённые имена старого сида (id сохраняются — плановые
    // оплаты не ломаются), затем приводим карточки к Notion; недостающих создаём.
    const projects = await this.projRepo.find();
    const projByName = new Map(projects.map(p => [p.name, p]));
    for (const [oldName, newName] of Object.entries(NOTION_PROJECT_RENAMES)) {
      const p = projByName.get(oldName);
      if (!p || projByName.has(newName)) continue;
      projByName.delete(oldName);
      p.name = newName;
      projByName.set(newName, p);
    }
    for (let i = 0; i < NOTION_PROJECTS.length; i++) {
      const np = NOTION_PROJECTS[i];
      const p = projByName.get(np.name) ?? this.projRepo.create({ name: np.name, direction: 'smm' });
      p.tariff = np.tariff;
      p.contractDate = np.contractDate;
      p.note = np.note;
      p.archived = np.archived;
      p.status = np.archived ? 'archived' : 'active';
      p.position = i;
      await this.projRepo.save(p);
      projByName.set(np.name, p);
    }
    // Dev-проекты (Javonon, Arhideya) не из Notion — просто сдвигаем в конец списка.
    let tailPos = NOTION_PROJECTS.length;
    for (const p of projects.filter(x => x.direction !== 'smm').sort((a, b) => a.position - b.position)) {
      p.position = tailPos++;
      await this.projRepo.save(p);
    }

    // Сотрудники: ЗП и авансы из Notion; недостающих создаём.
    const empByName = new Map((await this.empRepo.find()).map(e => [e.name, e]));
    for (const ne of NOTION_EMPLOYEES) {
      const e = empByName.get(ne.name)
        ?? this.empRepo.create({ name: ne.name, role: ne.role, hireDate: ne.hireDate, status: 'active', position: empByName.size });
      e.salary = ne.salary;
      if (!e.salaryHistory || !Object.keys(e.salaryHistory).length) {
        e.salaryHistory = { [ymOf(ne.hireDate)]: ne.salary };
      }
      e.advance = ne.advance;
      await this.empRepo.save(e);
    }

    // Категории журнала: находим по имени+типу (создаём, если удалили).
    const cats = await this.catRepo.find();
    const catOf = async (name: string, type: string): Promise<FinanceCategory> => {
      const found = cats.find(c => c.name === name && c.type === type);
      if (found) return found;
      const created = await this.catRepo.save(this.catRepo.create({ name, type: type as any, position: cats.length }));
      cats.push(created);
      return created;
    };

    // Журнал: 24 операции одним save() (одна транзакция БД — всё или ничего).
    // createdAt убывает с индексом: внутри одного дня порядок как в Notion.
    const base = Date.parse('2026-07-07T12:00:00.000Z');
    const rows: FinanceTransaction[] = [];
    for (let i = 0; i < NOTION_TRANSACTIONS.length; i++) {
      const t = NOTION_TRANSACTIONS[i];
      const cat = t.cat ? await catOf(t.cat[0], t.cat[1]) : null;
      rows.push(this.txRepo.create({
        type: t.type as FinanceTxType,
        amount: t.amount,
        date: t.date,
        accountId: t.account ? accByKey.get(t.account)?.id ?? null : null,
        fromAccountId: t.from ? accByKey.get(t.from)?.id ?? null : null,
        toAccountId: t.to ? accByKey.get(t.to)?.id ?? null : null,
        categoryId: cat?.id ?? null,
        category: cat?.name ?? null,
        account: t.account ?? null,
        projectId: t.project ? projByName.get(t.project)?.id ?? null : null,
        comment: t.comment,
        status: FinanceTxStatus.COMPLETED,
        createdAt: new Date(base - i * 60000),
      }));
    }
    await this.txRepo.save(rows);
    this.logger.log(`finance: применён снимок Notion — ${rows.length} операций, ${NOTION_PROJECTS.length} клиентов, ${NOTION_EMPLOYEES.length} сотрудников`);
  }

  /** Проставить icon/color существующим категориям (по позиции) — идемпотентно. */
  private async backfillCategoryIcons() {
    const cats = await this.catRepo.find();
    const byPos = new Map(DEFAULT_CATEGORIES.map(c => [c.position, c]));
    const changed: FinanceCategory[] = [];
    for (const c of cats) {
      if (c.icon == null || c.color == null) {
        const d = byPos.get(c.position);
        if (d) {
          if (c.icon == null && d.icon != null) c.icon = d.icon;
          if (c.color == null && d.color != null) c.color = d.color;
          changed.push(c);
        }
      }
    }
    if (changed.length) await this.catRepo.save(changed);
  }

  /** Демо-данные WebRand (из Dexie-бэкапа). Каждый блок — только если
   *  целевая таблица пуста; никогда не дублирует и не затирает данные. */
  private async seedWebRand() {
    const backup = this.readWebRandBackup();
    if (!backup) return;

    // Счета: стартовые балансы (только если ещё 0 — не затираем) + цвета точек (§4.1).
    const startByKey: Record<string, number> = { alif: 1090, dushanbe_city: 1644, cash: 5500 };
    const startByName: Record<string, number> = { Alif: 1090, DC: 1644, 'Dushanbe City': 1644, 'Наличные': 5500 };
    const colorByKey: Record<string, string> = { alif: '#22c55e', dushanbe_city: '#f59e0b', cash: '#94a3b8' };
    const colorByName: Record<string, string> = { Alif: '#22c55e', DC: '#f59e0b', 'Dushanbe City': '#f59e0b', 'Наличные': '#94a3b8' };
    const accounts = await this.accRepo.find();
    for (const a of accounts) {
      let dirty = false;
      const sb = a.key && startByKey[a.key] != null ? startByKey[a.key] : startByName[a.name];
      if (sb != null && Number(a.startBalance) === 0) { a.startBalance = sb; dirty = true; }
      const col = (a.key && colorByKey[a.key]) || colorByName[a.name];
      if (col && !a.color) { a.color = col; dirty = true; }
      if (dirty) await this.accRepo.save(a);
    }

    // Проекты/клиенты.
    if ((await this.projRepo.count()) === 0 && Array.isArray(backup.clients)) {
      const rows = backup.clients.map((c: any, i: number) => this.projRepo.create({
        name: c.name,
        direction: ['smm', 'development', 'design', 'maintenance'].includes(c.group) ? c.group : 'smm',
        tariff: Number(c.tariff) || 0,
        contractDate: c.contractDate || null,
        archived: c.status === 'archived',
        multiMonth: !!c.multiMonth,
        note: c.note ?? null,
        position: i,
      }));
      if (rows.length) await this.projRepo.save(rows);
    }

    // Сотрудники.
    if ((await this.empRepo.count()) === 0 && Array.isArray(backup.employees)) {
      const rows = backup.employees.map((e: any, i: number) => this.empRepo.create({
        name: e.name, role: e.role ?? null, salary: Number(e.salary) || 0,
        advance: Number(e.advance) || 0, hireDate: e.hireDate || null,
        status: e.status === 'fired' ? 'fired' : 'active', position: i,
      }));
      if (rows.length) await this.empRepo.save(rows);
    }

    // Аренда/подписки.
    if ((await this.subRepo.count()) === 0 && Array.isArray(backup.subscriptions)) {
      const rows = backup.subscriptions.map((s: any, i: number) => this.subRepo.create({
        name: s.name, kind: s.kind === 'rent' ? 'rent' : 'subscription',
        amount: Number(s.amount) || 0, active: s.active !== false, position: i,
      }));
      if (rows.length) await this.subRepo.save(rows);
    }

    // Долги.
    if ((await this.debtRepo.count()) === 0 && Array.isArray(backup.debts)) {
      const rows = backup.debts.map((d: any, i: number) => this.debtRepo.create({
        name: d.name, counterparty: d.counterparty ?? null, totalAmount: Number(d.totalAmount) || 0,
        monthlyPayment: Number(d.monthlyPayment) || 0, paidBefore: Number(d.paidBefore) || 0,
        note: d.note ?? null, position: i,
      }));
      if (rows.length) await this.debtRepo.save(rows);
    }

    // Плановые оплаты — резолвим по имени (backup id ≠ наш uuid).
    if ((await this.ppRepo.count()) === 0 && Array.isArray(backup.plannedPayments)) {
      const clientNameById = new Map<string, string>((backup.clients || []).map((c: any) => [c.id, c.name]));
      const debtNameById = new Map<string, string>((backup.debts || []).map((d: any) => [d.id, d.name]));
      const projByName = new Map((await this.projRepo.find()).map(p => [p.name, p]));
      const debtByName = new Map((await this.debtRepo.find()).map(d => [d.name, d]));
      const rows: FinancePlannedPayment[] = [];
      for (const pp of backup.plannedPayments) {
        let projectId: string | null = null;
        let debtId: string | null = null;
        if (pp.clientId) {
          const nm = clientNameById.get(pp.clientId);
          const p = nm ? projByName.get(nm) : null;
          if (!p) continue;
          projectId = p.id;
        } else if (pp.debtId) {
          const nm = debtNameById.get(pp.debtId);
          const d = nm ? debtByName.get(nm) : null;
          if (!d) continue;
          debtId = d.id;
        } else continue;
        rows.push(this.ppRepo.create({
          projectId, debtId, ym: pp.ym, partNo: Number(pp.partNo) || 1,
          amount: Number(pp.amount) || 0, status: pp.status === 'received' ? 'received' : 'expected', auto: false,
        }));
      }
      if (rows.length) await this.ppRepo.save(rows);
    }
  }

  /** Прочитать Dexie-бэкап WebRand по нескольким возможным путям. */
  private readWebRandBackup(): any | null {
    const file = 'webrand-backup-2026-07-01.json';
    const candidates = [
      path.resolve(process.cwd(), '..', 'fin-webrand', file),
      path.resolve(process.cwd(), 'fin-webrand', file),
      path.resolve(__dirname, '..', '..', '..', '..', 'fin-webrand', file),
      path.resolve(__dirname, '..', '..', '..', '..', '..', 'fin-webrand', file),
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch { /* пропускаем */ }
    }
    // Файл на проде (Railway) отсутствует — используем встроенный снимок,
    // чтобы первичный посев работал в любом окружении.
    return WEBRAND_BACKUP ?? null;
  }

  // ─── справочники: helpers ────────────────────────────────────────
  private async maps(): Promise<FinMaps> {
    const [accounts, categories, projects, employees, subscriptions, debts] = await Promise.all([
      this.accRepo.find(), this.catRepo.find(), this.projRepo.find(),
      this.empRepo.find(), this.subRepo.find(), this.debtRepo.find(),
    ]);
    return {
      accounts, categories, projects, employees, subscriptions, debts,
      realDebts: debts.filter(d => !isBankDebt(d)),
      acc: new Map(accounts.map(a => [a.id, a])),
      cat: new Map(categories.map(c => [c.id, c])),
      proj: new Map(projects.map(p => [p.id, p])),
      emp: new Map(employees.map(e => [e.id, e])),
      sub: new Map(subscriptions.map(s => [s.id, s])),
      debt: new Map(debts.map(d => [d.id, d])),
    };
  }

  /** Направление дохода: по проекту, иначе по ключу категории. */
  private directionOf(tx: FinanceTransaction, m: FinMaps): string | null {
    if (tx.projectId && m.proj.has(tx.projectId)) return m.proj.get(tx.projectId)!.direction;
    const key = tx.categoryId ? m.cat.get(tx.categoryId)?.key : null;
    if (key === 'smm' || key === 'smm1' || key === 'smm2') return 'smm';
    if (key === 'development') return 'development';
    if (key === 'design') return 'design';
    // Доход «Обслуживание» без проекта (14.11.2026): раньше не попадал ни в
    // одно направление — в общем доходе был, в карточках и графике нет.
    if (key === 'maintenance') return 'maintenance';
    return null;
  }

  private catKey(tx: FinanceTransaction, m: FinMaps): string | null {
    return tx.categoryId ? (m.cat.get(tx.categoryId)?.key ?? null) : null;
  }

  /** Группа дашборда: направления дохода; расход → salary/rent_subs/debts/
   *  installments (платежи банкам по кредитам и рассрочкам компании). */
  private groupOf(tx: FinanceTransaction, m: FinMaps): string | null {
    if (tx.type === FinanceTxType.INCOME) return this.directionOf(tx, m);
    if (tx.type === FinanceTxType.EXPENSE) {
      const key = this.catKey(tx, m);
      if (tx.employeeId || key === 'salary') return 'salary';
      if (tx.subscriptionId || key === 'rent' || key === 'subscription') return 'rent_subs';
      if (tx.debtId) return isBankDebt(m.debt.get(tx.debtId)) ? 'installments' : 'debts';
      if (key === 'debt') return 'debts';
    }
    return null;
  }

  /** Фактические операции на текущую дату. Pending, отменённые и будущие
   * проводки остаются в журнале/прогнозе, но ещё не являются фактом. */
  private active(txs: FinanceTransaction[]) {
    return this.postedAsOf(txs);
  }

  /** Проведённые, включая датированные будущим — для планового денежного
   * потока. В текущий факт они попадут только в свою дату. */
  private posted(txs: FinanceTransaction[]) {
    return txs.filter(isPostedFinanceTransaction);
  }

  /** Проводки, влияющие на остаток на указанную дату. */
  private postedAsOf(txs: FinanceTransaction[], asOf = todayISO()) {
    return txs.filter(t => isPostedFinanceTransactionAsOf(t, asOf));
  }

  private periodRepo(manager?: EntityManager): Repository<FinancePayrollPeriod> {
    return manager ? manager.getRepository(FinancePayrollPeriod) : this.payrollPeriodRepo;
  }

  private async payrollPeriod(ym: string, manager?: EntityManager): Promise<FinancePayrollPeriod> {
    if (!YM_RE.test(ym)) throw new BadRequestException('Некорректный зарплатный период');
    const repo = this.periodRepo(manager);
    const existing = await repo.findOne({ where: { ym } });
    if (existing) return existing;
    try {
      return await repo.save(repo.create({
        ym, status: 'open', closedAt: null, closedById: null, reopenedAt: null,
      }));
    } catch (error) {
      // Два параллельных GET при первом открытии месяца могут одновременно
      // создать строку. PRIMARY KEY делает это безопасным; проигравший читает
      // уже созданное состояние вместо ответа 500.
      const concurrent = await repo.findOne({ where: { ym } });
      if (concurrent) return concurrent;
      throw error;
    }
  }

  private async assertPayrollPeriodOpen(ym: string, manager?: EntityManager): Promise<FinancePayrollPeriod> {
    const period = await this.payrollPeriod(ym, manager);
    if (period.status === 'closed') {
      throw new BadRequestException(
        `Зарплатный период ${ym} закрыт. Сначала переоткройте его в ведомости`,
      );
    }
    return period;
  }

  /** Основная зарплатная ведомость: предыдущий календарный месяц остаётся
   *  выбранным, пока его явно не закрыли после всех выплат. Затем открываем
   *  текущий месяц; дата самой выплаты при этом по-прежнему живёт отдельно. */
  private async defaultPayrollPeriod(): Promise<FinancePayrollPeriod> {
    const current = currentYm();
    const previous = await this.payrollPeriod(shiftYm(current, -1));
    if (previous.status === 'open') return previous;

    const currentPeriod = await this.payrollPeriod(current);
    if (currentPeriod.status === 'open') return currentPeriod;

    return this.payrollPeriod(shiftYm(current, 1));
  }

  /** Состояние выбранного периода и основной доступный открытый период. */
  async salaryPeriodState(ym?: string) {
    const primary = await this.defaultPayrollPeriod();
    const requestedYm = ym && YM_RE.test(ym) ? ym : primary.ym;
    const selected = requestedYm === primary.ym
      ? primary
      : await this.payrollPeriod(requestedYm);
    return {
      ym: selected.ym,
      status: selected.status,
      closedAt: selected.closedAt ?? null,
      closedById: selected.closedById ?? null,
      reopenedAt: selected.reopenedAt ?? null,
      latestOpenYm: primary.ym,
    };
  }

  /** Зарплатные операции МЕСЯЦА НАЧИСЛЕНИЯ ym: salaryYm = ym, а для старых
   *  операций без salaryYm — по дате (fallback). Деньги/баланс/журнал живут
   *  по date; здесь — только атрибуция «за какой месяц». Отменённые исключены. */
  private async salaryTxForMonth(
    ym: string,
    employeeId?: string,
    manager?: EntityManager,
  ): Promise<FinanceTransaction[]> {
    const { from, to } = monthRange(ym);
    const qb = (manager ? manager.getRepository(FinanceTransaction) : this.txRepo).createQueryBuilder('t')
      .where('t.type = :type', { type: FinanceTxType.EXPENSE })
      .andWhere('t."employeeId" IS NOT NULL')
      .andWhere(`COALESCE(t.status,'completed') = 'completed'`)
      .andWhere('t.date <= :asOf', { asOf: todayISO() })
      .andWhere('(t."salaryYm" = :ym OR (t."salaryYm" IS NULL AND t.date BETWEEN :from AND :to))', { ym, from, to });
    if (employeeId) qb.andWhere('t."employeeId" = :eid', { eid: employeeId });
    return qb.getMany();
  }

  /** То же, что salaryTxForMonth, но из уже загруженных проведённых на
   *  сегодня расходов (allExp = active): без запроса к базе на каждый месяц.
   *  Условия совпадают с запросом: расход сотруднику, начислен за ym, а у
   *  старых операций без salaryYm — по дате. */
  private salaryTxFrom(allExp: FinanceTransaction[], ym: string): FinanceTransaction[] {
    const { from, to } = monthRange(ym);
    return allExp.filter(t => t.type === FinanceTxType.EXPENSE && t.employeeId != null
      && (t.salaryYm === ym || (t.salaryYm == null && t.date >= from && t.date <= to)));
  }

  /** Пожизненный баланс счёта = startBalance + приходы − расходы + переводы. */
  private lifetimeBalance(a: FinanceAccount, txs: FinanceTransaction[]): number {
    let bal = Number(a.startBalance);
    for (const t of txs) {
      if (t.affectsBalance === false) continue;
      const amt = Number(t.amount);
      if (t.type === FinanceTxType.INCOME && t.accountId === a.id) bal += amt;
      else if (t.type === FinanceTxType.EXPENSE && t.accountId === a.id) bal -= amt;
      else if (isLegacySaving(t) && t.accountId === a.id) bal += amt;
      else if (t.type === FinanceTxType.TRANSFER || t.type === FinanceTxType.SAVING) {
        if (t.fromAccountId === a.id) bal -= amt;
        if (t.toAccountId === a.id) bal += amt;
      }
    }
    return r2(bal);
  }

  /** Остаток по долгу = totalAmount − paidBefore − Σ погашений (расходы с debtId). */
  private debtRemaining(debt: FinanceDebt, allExp: FinanceTransaction[]): number {
    const repaid = allExp.filter(t => t.debtId === debt.id).reduce((s, t) => s + Number(t.amount), 0);
    return r2(Math.max(0, Number(debt.totalAmount) - Number(debt.paidBefore) - repaid));
  }

  private sum(arr: FinanceTransaction[]) { return r2(arr.reduce((s, t) => s + Number(t.amount), 0)); }

  // ─── Ограничение доступа уволенного со-основателя ────────────────
  // Со-основатель (co_founder) ушёл из компании: ему НЕ показываем доход по
  // направлению Development с 1 августа 2026 — ни как операции, ни в итогах/
  // сводках/прогнозе. Для всех остальных ролей данные без изменений.
  private static readonly COFOUNDER_DEV_INCOME_FROM = '2026-08-01';
  /** Раньше доход разработки скрывался от сооснователя. Роль убрана
   *  25.09.2026 — скрывать больше не от кого. */
  private hidesDevIncome(_role?: string): boolean { return false; }
  /** Убрать операции дохода по Development с 1 августа (для co_founder). */
  private scopeIncomeTx(txs: FinanceTransaction[], m: FinMaps, role?: string): FinanceTransaction[] {
    if (!this.hidesDevIncome(role)) return txs;
    const from = FinanceService.COFOUNDER_DEV_INCOME_FROM;
    return txs.filter(t => !(t.type === FinanceTxType.INCOME && t.projectId
      && m.proj.get(t.projectId)?.direction === 'development' && String(t.date || '') >= from));
  }
  /** Убрать план-платежи по Development с 1 августа (для co_founder). */
  private scopePlanned(planned: FinancePlannedPayment[], m: FinMaps, role?: string): FinancePlannedPayment[] {
    if (!this.hidesDevIncome(role)) return planned;
    const from = FinanceService.COFOUNDER_DEV_INCOME_FROM;
    const fromYm = from.slice(0, 7);
    return planned.filter(p => !(p.projectId && m.proj.get(p.projectId)?.direction === 'development'
      && (p.dueDate ? String(p.dueDate) >= from : (p.ym || '') >= fromYm)));
  }
  /** Убрать САМИ проекты по Development, добавленные с 1 августа (для co_founder):
   *  их не должно быть видно даже без денег. Дата — по createdAt проекта. */
  private scopeProjects<T extends { direction?: string | null; createdAt?: any }>(projects: T[], role?: string): T[] {
    if (!this.hidesDevIncome(role)) return projects;
    const from = FinanceService.COFOUNDER_DEV_INCOME_FROM;
    return projects.filter(p => !(p.direction === 'development' && String(p.createdAt ? new Date(p.createdAt).toISOString() : '') >= from));
  }

  // ─── ОБЗОР ───────────────────────────────────────────────────────
  async overview(ym: string, role?: string) {
    const { from, to } = monthRange(ym);
    // Независимые чтения — разом (08.11.2026): раньше шли по очереди, и обзор
    // отвечал ~1,4 с. Порядок вызовов прежний, считается всё так же.
    const cur = currentYm();
    const [m, allTxRaw, plannedRaw, subs, salaryAccrualTx, instMap, assets, otherPlans] = await Promise.all([
      this.maps(), this.txRepo.find(), this.ppRepo.find(), this.subRepo.find(),
      this.salaryTxForMonth(ym), this.installmentsByEmployee(), this.assetRepo.find(),
      // Свои цифры «Прочего» — только текущему и будущим месяцам, как на «Расходе».
      ym >= cur ? this.otherPlansMap() : Promise.resolve(new Map<string, number>()),
    ]);
    const allTx = this.active(allTxRaw);
    const balanceTx = this.postedAsOf(allTx);
    // Доход по Development с 1 августа скрыт для уволенного со-основателя.
    const scopedTx = this.scopeIncomeTx(allTx, m, role);
    const monthTx = scopedTx.filter(t => t.date >= from && t.date <= to);
    const planned = this.scopePlanned(plannedRaw, m, role);

    const monthIncome = monthTx.filter(t => t.type === FinanceTxType.INCOME);
    const monthExpense = monthTx.filter(t => t.type === FinanceTxType.EXPENSE);
    const income = this.sum(monthIncome);
    const expense = this.sum(monthExpense);

    // Балансы счетов (пожизненные); архивные счета в карточки не выводим.
    const balances = [...m.accounts]
      .filter(a => !a.archived)
      .sort((a, b) => a.position - b.position || (a.createdAt < b.createdAt ? -1 : 1))
      .map(a => ({
        accountId: a.id, name: a.name, color: a.color ?? null,
        kind: a.kind ?? (a.key === 'cash' ? 'cash' : 'bank'), balance: this.lifetimeBalance(a, balanceTx),
      }));

    // Разбивка месяца по категориям.
    const incomeByCategory: Array<{
      categoryId: string | null; name: string; icon: string | null; color: string | null;
      total: number; plan?: number;
    }> = this.byCategoryList(monthIncome, m);
    const expenseByCategory = this.byCategoryList(monthExpense, m);

    // Доход по направлениям — тем же расчётом, что карточки «Дохода» и график
    // «Доход по месяцам» (16.12.2026). Владелец: «чтобы цифры совпадали».
    // Было: план разработки брался по месяцу записи части, и часть Payk на
    // 55 000 с. со сроком 06.01.2027 (записана в декабрь) попадала в декабрь —
    // «Обзор» показывал Development 30 000 / 95 000 и «ожидается ещё 70 500»,
    // а «Доход» — 40 000 и 15 950. SMM брал тарифы (32 000), а «Доход» —
    // получено + ждём (34 000). Теперь «план» направления = получено + ждём
    // (ждём — по сроку каждой части, как в «Планировании»).
    const dirs = ['smm', 'development', 'design', 'maintenance'];
    const earningProjectIds = new Set(m.projects.filter(isEarning).map(p => p.id));
    const dirCards = this.incomeDirectionsFrom(ym, m, plannedRaw, allTxRaw, role);
    const incomePlan = dirCards.map(d => ({
      direction: d.direction, plan: r2(d.received + d.expected), fact: d.received, expected: d.expected,
    }));

    // «Получено / получим» на карточке «Доход за месяц» — те же получено + ждём
    // направления. План вешаем только на базовую категорию направления, чтобы
    // подкатегории SMM 1/2 не задваивали его; направление без операций
    // получает строку с нулём.
    for (const dir of dirs) {
      const planMonth = incomePlan.find(x => x.direction === dir)?.plan ?? 0;
      if (planMonth <= 0) continue;
      const baseCat = m.categories.find(c => c.key === dir);
      if (!baseCat) continue;
      let row = incomeByCategory.find(r => r.categoryId === baseCat.id);
      if (!row) {
        row = { categoryId: baseCat.id, name: baseCat.name, icon: baseCat.icon ?? null, color: baseCat.color ?? null, total: 0 };
        incomeByCategory.push(row);
      }
      row.plan = planMonth;
    }
    incomeByCategory.sort((a, b) => b.total - a.total || (b.plan ?? 0) - (a.plan ?? 0));

    // Зарплата: построчно, с учётом снапшотов (замороженный месяц — остаток 0,
    // план = фактически выплаченному). Аванс/бонус — выдачи операциями.
    const activeEmps = m.employees.filter(e => workedInFinanceMonth(e, ym));
    const salaryFund = r2(activeEmps.reduce((s, e) => s + salaryForMonth(e, ym), 0));
    // «Потрачено на ЗП» — движение денег по ДАТЕ (для карточки расхода/сверки
    // со счётом). Обязательство и остаток к выплате — по месяцу НАЧИСЛЕНИЯ.
    const salaryPaid = this.sum(monthExpense.filter(t => this.groupOf(t, m) === 'salary'));
    let salaryToPayAcc = 0, salaryPlanAcc = 0, salaryAdvAcc = 0, salaryBonAcc = 0;
    for (const e of activeEmps) {
      const txs = salaryAccrualTx.filter(t => t.employeeId === e.id);
      const paid = r2(txs.reduce((s, t) => s + Number(t.amount), 0));
      const adv = r2(txs.filter(isAdvanceTx).reduce((s, t) => s + Number(t.amount), 0));
      const snap = snapOf(e, ym);
      if (snap) {
        salaryPlanAcc += recordedSalarySnapshotPaid(snap, paid, adv);
        salaryAdvAcc += r2(Number(snap.advance) || 0);
        salaryBonAcc += r2(Number(snap.bonus) || 0);
        continue;
      }
      // Бонус накопительный (bonusOf), в «выплачено» бонус-операции не входят.
      const bon = bonusOf(e, ym);
      const paidNoBonus = r2(txs.filter(t => !isBonusTx(t)).reduce((s, t) => s + Number(t.amount), 0));
      const owed = Math.max(0, salaryForMonth(e, ym) + bon - fineOf(e, ym) - vacationOf(e, ym));
      const due = r2(owed - sumParts(this.installmentDeduction(instMap.get(e.id), e, ym, owed)));
      salaryPlanAcc += due;
      salaryToPayAcc += Math.max(0, due - paidNoBonus);
      salaryAdvAcc += adv; salaryBonAcc += bon;
    }
    const salaryToPay = r2(salaryToPayAcc);
    const salaryPlan = r2(salaryPlanAcc);
    // Выплачено за этот месяц (авансы + выплаты) — «уже выдано» на карточке
    // «Зарплата за декабрь · выплата 10 января» (16.12.2026).
    const salaryAccruedPaid = r2(activeEmps.reduce((s, e) => s + salaryAccrualTx
      .filter(t => t.employeeId === e.id && !isBonusTx(t)).reduce((a, t) => a + Number(t.amount), 0), 0));
    const salaryAdvances = r2(salaryAdvAcc);
    const salaryBonuses = r2(salaryBonAcc);

    // Аренда/подписки — только действующие в этом месяце (28.11.2026): то же
    // правило, что на «Расходе» и в таблице «Аренда и подписки», иначе
    // закончившаяся подписка завышала «Регулярные / мес» на «Обзоре».
    const subsMonthly = r2(subs.filter(s => s.active && subLiveIn(s, ym)).reduce((s, x) => s + Number(x.amount), 0));

    // Долги — только настоящие; кредиты и рассрочки банков — отдельной строкой.
    const totalDebt = r2(m.realDebts.reduce((s, d) => s + this.debtRemaining(d, allTx), 0));

    // «Расход по статьям» — тот же расчёт месяца, что на «Расходе» (16.12.2026,
    // владелец: «за ноябрь плачу зарплату 10 декабря… чтобы цифры совпадали»).
    // Было: зарплата «потрачено 41 595 / план 43 085» — деньги, ушедшие по дате
    // в декабре (в основном доплата за ноябрь), против ведомости за декабрь,
    // которую выдадут только 10 января; итог 68 030 с. Стало: как карточки
    // «Расхода» — зарплата = ведомость за прошлый месяц (её выдают 10-го),
    // аренда, долги, банки и «Прочее» — оплачено + осталось; итог равен
    // «Всего расходов за месяц» на «Расходе». Деньги не меняются — только
    // то, как «Обзор» их показывает.
    const allExp = allTx.filter(t => t.type === FinanceTxType.EXPENSE);
    const month = this.expenseMonth(ym, {
      m, allExp, planned: plannedRaw, instMap, plans: otherPlans,
      avg: ym >= cur ? this.otherAverage(allExp, m) : { amount: 0, from: null, to: null, count: 0 },
      bankDebts: m.debts.filter(isBankDebt),
    }, monthExpense);
    const L = month.lines;
    const expensePlan = [
      { group: 'salary', plan: L.salary.total, fact: L.salary.fact },
      { group: 'rent_subs', plan: L.rent.total, fact: L.rent.fact },
      { group: 'debts', plan: L.debts.total, fact: L.debts.fact },
      { group: 'installments', plan: L.installments.total, fact: L.installments.fact },
      { group: 'other', plan: L.other.total, fact: L.other.fact },
    ];
    // Зарплата со счетов в этом месяце по месяцам ведомости — почему она не
    // равна ведомости за прошлый месяц: часть той ведомости выдали авансами
    // ещё в прошлом месяце, а авансы за этот месяц войдут в следующий.
    const salaryCashFor = r2(this.sum(monthExpense.filter(t => t.employeeId
      && salaryYmOf(t) === month.payrollYm)));
    const salaryCashAhead = r2(this.sum(monthExpense.filter(t => t.employeeId
      && salaryYmOf(t) > month.payrollYm)));
    const salaryCash = {
      total: salaryPaid, payrollYm: month.payrollYm, payDate: month.payDate,
      forPayroll: salaryCashFor, ahead: salaryCashAhead,
      other: r2(Math.max(0, salaryPaid - salaryCashFor - salaryCashAhead)),
      // Выдано по той ведомости ещё до этого месяца (авансы) — по датам операций.
      payrollPaidBefore: this.sum(this.salaryTxFrom(allExp, month.payrollYm).filter(t => String(t.date) < from)),
    };

    const expectedIncome = r2(planned
      .filter(p => p.status === 'expected' && p.projectId && earningProjectIds.has(p.projectId))
      .reduce((s, p) => s + Number(p.amount), 0));

    // Доход: ожидается ещё в ЭТОМ месяце и прогноз приходящего месяца — как
    // карточки «Дохода» и точки графика «Доход по месяцам» (16.12.2026):
    // ждём — по сроку каждой части (часть со сроком в январе — в январе),
    // у SMM и обслуживания без плана — тариф.
    const expectedThisMonth = r2(dirCards.reduce((s, d) => s + d.expected, 0));
    const nextYm = shiftYm(ym, 1);
    const forecastNextMonth = r2(this.incomeDirectionsFrom(nextYm, m, plannedRaw, allTxRaw, role)
      .reduce((s, d) => s + d.received + d.expected, 0));
    const incomeAllTime = this.sum(allTx.filter(t => t.type === FinanceTxType.INCOME));
    const expenseAllTime = this.sum(allTx.filter(t => t.type === FinanceTxType.EXPENSE));

    // Амортизация за просматриваемый месяц: прирост накопленной амортизации
    // к концу месяца — те же полные месяцы и та же формула, что в карточке
    // инвентаря (15.11.2026; раньше считался и месяц покупки, а доля не
    // округлялась). Списанные/проданные не считаем.
    const prevMonthEnd = monthRange(shiftYm(ym, -1)).to;
    const amortMonthly = r2(assets.reduce((s, a) => {
      const price = Number(a.price) || 0;
      const life = Number(a.serviceMonths) || 0;
      if (price <= 0 || life <= 0 || !a.purchaseDate) return s;
      if (a.status === 'written_off' || a.status === 'sold') return s;
      return s
        + assetDepreciated(price, life, assetMonthsBetween(a.purchaseDate, to))
        - assetDepreciated(price, life, assetMonthsBetween(a.purchaseDate, prevMonthEnd));
    }, 0));

    // Динамика 12 месяцев (по просматриваемый включительно) для графика тренда.
    const monthlySeries = Array.from({ length: 12 }, (_, i) => shiftYm(ym, i - 11)).map(mm => {
      const { from: mf, to: mt } = monthRange(mm);
      const mTx = allTx.filter(t => t.date >= mf && t.date <= mt);
      const inc = this.sum(mTx.filter(t => t.type === FinanceTxType.INCOME));
      const exp = this.sum(mTx.filter(t => t.type === FinanceTxType.EXPENSE));
      return { ym: mm, income: inc, expense: exp, profit: r2(inc - exp) };
    });

    const stats = {
      expectedIncome, expectedThisMonth, forecastNextMonth, incomeAllTime, expenseAllTime,
      salaryToPay, salaryFund, salaryAdvances, salaryBonuses, salaryPaid, totalDebt, subsMonthly,
      amortMonthly,
      // Ведомость за этот месяц (её выдают 10-го следующего): всего и уже выдано.
      salaryPlan, salaryAccruedPaid,
      salaryCash,
    };

    const transactions = await this.decorate(this.sortByDateDesc(monthTx), m);

    return {
      ym, income, expense, profit: r2(income - expense),
      balances, incomeByCategory, expenseByCategory, incomePlan, expensePlan, stats, transactions,
      monthlySeries,
      // Месяц «Расхода» целиком: оплачено, осталось, всего; зарплата — за какой
      // месяц и когда её выдают (16.12.2026).
      expenseMonth: {
        kind: month.kind, total: month.total, payrollYm: month.payrollYm, payDate: month.payDate,
        otherSource: month.otherSource, rentOutside: month.rentOutside,
      },
      // Legacy-алиасы (совместимость со старым фронтом).
      incomeByDirection: incomePlan.map(x => ({ direction: x.direction, received: x.fact, plan: x.plan })),
      expectedIncome, salaryFund, salaryPaid, salaryToPay, totalDebt, regularMonthly: subsMonthly,
    };
  }

  /** Разбивка набора операций по категориям (для дашборда), desc по сумме. */
  private byCategoryList(txs: FinanceTransaction[], m: FinMaps) {
    const map = new Map<string | null, number>();
    for (const t of txs) {
      const key = t.categoryId ?? null;
      map.set(key, (map.get(key) ?? 0) + Number(t.amount));
    }
    return [...map.entries()].map(([categoryId, total]) => {
      const c = categoryId ? m.cat.get(categoryId) : null;
      return {
        categoryId, name: c?.name ?? 'Без категории',
        icon: c?.icon ?? null, color: c?.color ?? null, total: r2(total),
      };
    }).sort((a, b) => b.total - a.total);
  }

  /** Разбивка карточки на под-типы для мини-окна при наведении.
   *  kind='category' (id=categoryId | 'none' для «Без категории», txType),
   *  kind='group' (id=salary|rent_subs|debts|other — статьи расхода),
   *  kind='direction' (id=smm|development|design|maintenance — направления дохода).
   *  Считается по РЕАЛЬНЫМ операциям месяца (как карточки), деньги не трогаем. */
  async breakdown(ym: string, kind: string, id: string, txType?: string, role?: string) {
    const { from, to } = monthRange(ym);
    const m = await this.maps();
    const agg = new Map<string, number>();
    const add = (label: string, amount: number) => agg.set(label, r2((agg.get(label) || 0) + Number(amount)));

    // Направление дохода: карточка «Дохода» и «Получено за месяц» внутри
    // направления считают поступления месяца по дате операции (directionOf) —
    // разбивка считает так же, иначе сумма окна разойдётся с карточкой
    // (комментарий поправлен 11.12.2026: здесь было про плановые оплаты).
    if (kind === 'direction') {
      const actualIncome = this.scopeIncomeTx(this.active(await this.txRepo.find({
        where: { date: Between(from, to), type: FinanceTxType.INCOME } as any,
      })), m, role);
      let count = 0;
      for (const tx of actualIncome) {
        // Историческая строка Notion не привязывается к живому проекту:
        // направление берём из category key, а подпись — из исходного title.
        if (this.directionOf(tx, m) !== id) continue;
        add((tx.projectId && m.proj.get(tx.projectId)?.name)
          || tx.counterparty || tx.comment
          || (tx.categoryId && m.cat.get(tx.categoryId)?.name)
          || 'Без проекта', Number(tx.amount));
        count++;
      }
      return this.finalizeBreakdown(agg, count);
    }

    // Категория / статья расхода — по РЕАЛЬНЫМ операциям месяца (совпадает
    // с суммами карточек, которые тоже по операциям и дате).
    const all = this.scopeIncomeTx(this.active(await this.txRepo.find({ where: { date: Between(from, to) } as any })), m, role);
    let txs: FinanceTransaction[] = [];
    let salaryMode = false;
    if (kind === 'category') {
      const t = txType === 'income' ? FinanceTxType.INCOME : FinanceTxType.EXPENSE;
      txs = all.filter(x => x.type === t && ((id && id !== 'none') ? x.categoryId === id : !x.categoryId));
      salaryMode = !!id && m.cat.get(id)?.key === 'salary';
    } else if (kind === 'group') {
      if (id === 'other') {
        txs = all.filter(x => x.type === FinanceTxType.EXPENSE && !['salary', 'rent_subs', 'debts', 'installments'].includes(this.groupOf(x, m) || ''));
      } else {
        txs = all.filter(x => x.type === FinanceTxType.EXPENSE && this.groupOf(x, m) === id);
        salaryMode = id === 'salary';
      }
    }

    const labelOf = (t: FinanceTransaction): string => {
      // Зарплата — по месяцу ведомости (16.12.2026, владелец: «за ноябрь плачу
      // 10 декабря»): «Зарплата за ноябрь», «Авансы за декабрь», а не просто
      // «Зарплата» и «Авансы» вперемешку за разные месяцы.
      if (salaryMode) {
        const what = isAdvanceTx(t) ? 'Авансы' : isBonusTx(t) ? 'Бонусы' : 'Зарплата';
        if (!t.employeeId) return what;
        const sym = salaryYmOf(t);
        return `${what} за ${RU_MONTHS_NOM[Number(sym.slice(5, 7)) - 1] || sym}`;
      }
      // Подписки/аренда: имя позиции хранится в комментарии операции.
      if (kind === 'group' && id === 'rent_subs') return (t.comment || '').trim() || 'Аренда/подписка';
      if (kind === 'group' && (id === 'debts' || id === 'installments')) return (t.debtId && m.debt.get(t.debtId)?.name) || (t.comment || '').trim() || 'Долг';
      return (t.comment || '').trim() || 'Без описания';
    };
    for (const t of txs) add(labelOf(t), Number(t.amount));
    // «Аренда и подписки»: оплаченное без списания со счёта — тоже оплачено
    // в месяце, как на карточке «Расхода» (16.12.2026).
    let outsideCount = 0;
    if (kind === 'group' && id === 'rent_subs') {
      for (const sub of m.subscriptions) {
        if (!(Number(sub.amount) > 0) || !(sub.paidMarks || []).some(x => x.ym === ym)) continue;
        const rest = remainingFinanceAmount(Number(sub.amount), this.sum(txs.filter(t => t.subscriptionId === sub.id)));
        if (rest <= 0.005) continue;
        add(`${sub.name} · без списания`, rest);
        outsideCount++;
      }
    }
    return this.finalizeBreakdown(agg, txs.length + outsideCount);
  }

  /** Сборка результата разбивки: сортировка по убыванию, топ-8 + «Прочее». */
  private finalizeBreakdown(agg: Map<string, number>, count: number) {
    const rows = [...agg.entries()].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
    const total = r2(rows.reduce((s, r) => s + r.amount, 0));
    const TOP = 8;
    const items = rows.length > TOP
      ? [...rows.slice(0, TOP), { label: 'Прочее', amount: r2(rows.slice(TOP).reduce((s, r) => s + r.amount, 0)) }]
      : rows;
    return { items, total, count };
  }

  private sortByDateDesc(txs: FinanceTransaction[]): FinanceTransaction[] {
    return [...txs].sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (a.createdAt?.getTime?.() ?? 0) < (b.createdAt?.getTime?.() ?? 0) ? 1 : -1;
    });
  }

  // ─── ДОХОД: направления и детализация ────────────────────────────
  async incomeDirections(ym: string, role?: string) {
    const { from, to } = monthRange(ym);
    const [m, plannedRaw, monthIncomeRaw] = await Promise.all([
      this.maps(), this.ppRepo.find(),
      this.txRepo.find({ where: { type: FinanceTxType.INCOME, date: Between(from, to) } as any }),
    ]);
    return this.incomeDirectionsFrom(ym, m, plannedRaw, monthIncomeRaw, role);
  }

  /** Карточки «Дохода» по уже загруженным данным (16.12.2026): тем же
   *  расчётом пользуется «Обзор» — «получено / план» направлений, «ожидается
   *  ещё в этом месяце» и прогноз приходящего месяца там равны карточкам
   *  «Дохода» и точкам графика «Доход по месяцам». txRaw — любые операции,
   *  здесь берутся доходы выбранного месяца. */
  private incomeDirectionsFrom(
    ym: string, m: FinMaps, plannedRaw: FinancePlannedPayment[], txRaw: FinanceTransaction[], role?: string,
  ) {
    const planned = this.scopePlanned(plannedRaw, m, role);
    const { from, to } = monthRange(ym);
    // Проведённые операции месяца, включая датированные будущим: «получено» —
    // только по сегодня, будущие — в «ждём» (как на графике).
    const postedIncome = this.scopeIncomeTx(this.posted(txRaw.filter(t =>
      t.type === FinanceTxType.INCOME && String(t.date) >= from && String(t.date) <= to)), m, role);
    const actualIncome = this.active(postedIncome);
    // «Ждём» — по правилам календаря «Планирования» и графика (11.12.2026):
    // раньше — только сохранённые планы месяца, и у обслуживания (его планы
    // в базу не пишутся) «ожидается» не было никогда, а SMM-клиент без плана
    // выпадал. Теперь сумма «получено + ждём» на карточке равна точке месяца
    // на графике «Доход по месяцам». В прошлом месяце «ждём» — то, что так и
    // не пришло.
    const today = todayISO();
    const unpaid = this.unpaidIncome(m, planned, postedIncome, from, to, today, role).get(ym);
    // Development-доход у со-основателя «как будто 0» с 1 августа.
    const hideDevPlan = this.hidesDevIncome(role) && ym >= FinanceService.COFOUNDER_DEV_INCOME_FROM.slice(0, 7);
    // План месяца — как в обзоре (15.11.2026): SMM и обслуживание платят
    // тариф каждый месяц, а у разработки и дизайна тариф — сумма договора
    // целиком, поэтому их план — платежи этого месяца (получено деньгами +
    // ещё ожидается).
    const MONTHLY_DIRS = new Set(['smm', 'maintenance']);
    return INCOME_DIRS.map(dir => {
      const projs = this.scopeProjects(m.projects.filter(p => p.direction === dir && isEarning(p)), role);
      const earningIds = new Set(projs.map(p => p.id));
      const forMonth = planned.filter(p => p.ym === ym && p.projectId && earningIds.has(p.projectId));
      const received = this.sum(actualIncome.filter(t => this.directionOf(t, m) === dir));
      // Прошедший месяц обслуживания — сумма красных ячеек таблицы (11.12.2026),
      // как «Не пришло за месяц» внутри: «Планирование» прошлые месяцы
      // обслуживания не прогнозирует, и здесь было 0 при красных ячейках.
      const expected = dir === 'maintenance' && ym < ymOf(today)
        ? this.maintenanceNotCameFor(projs, planned, postedIncome, ym, today)
        : unpaid?.[dir] ?? 0;
      const paused = m.projects.filter(p => p.direction === dir && !p.archived && p.status === 'paused');
      const plan = (hideDevPlan && dir === 'development') ? 0
        // 18.12.2026: в первом неполном месяце SMM — его сумма (cycleTariff;
        // без полей первого периода — ровно tariffFor, как раньше).
        : MONTHLY_DIRS.has(dir) ? r2(projs.reduce((s, p) => s + cycleTariff(p, ym), 0))
        : r2(forMonth
          .filter(p => p.status === 'expected' || (p.status === 'received' && p.receivedTxId))
          .reduce((s, p) => s + Number(p.amount), 0));
      return {
        direction: dir, received,
        plan,
        projectCount: projs.length, expected,
        pausedCount: paused.length,
        pausedTariff: r2(paused.reduce((s, p) => s + Number(p.tariff), 0)),
      };
    });
  }

  async incomeDirectionDetail(direction: string, ym: string, start?: string, role?: string) {
    const m = await this.maps();
    // Development-план у со-основателя с 1 августа скрыт (см. scopePlanned).
    const planned = this.scopePlanned(await this.ppRepo.find(), m, role);
    const today = todayISO();

    if (direction === 'smm') {
      const projects = m.projects.filter(p => p.direction === 'smm');
      // Пауза — вне рабочей таблицы (фронт показывает их отдельной группой).
      const active = projects.filter(isEarning);
      const archived = projects.filter(p =>
        p.archived || ['done', 'archived'].includes(p.status || ''));
      // Планы, попавшие в ячейки строк, — для честных итогов частей в tfoot.
      const displayedPlans: FinancePlannedPayment[] = [];
      const rows = active.map(p => {
        const pPlans = planned.filter(x => x.projectId === p.id);
        const tariff = Number(p.tariff);
        const monthPlans = pPlans.filter(x => x.ym === ym);

        // Отображаемый цикл. Первый транш платят в день подписания — цикл
        // может начаться в прошлом месяце и перетечь в текущий (остаток
        // через 15 дней). Если в просматриваемом месяце планов нет,
        // показываем последний прошлый цикл: пока он не закрыт, либо если
        // он закрыт оплатой уже в этом месяце (якорь попал в этот месяц).
        let cyclePlans = monthPlans;
        if (!monthPlans.length) {
          const prevYm = [...new Set(pPlans.filter(x => x.ym < ym).map(x => x.ym))].sort().pop();
          if (prevYm) {
            const prev = pPlans.filter(x => x.ym === prevYm);
            const prevPaid = r2(prev.filter(x => x.status === 'received').reduce((s, x) => s + coverOf(x), 0));
            const unclosed = tariff > 0 && prevPaid < cycleTariff(p, prevYm) - 0.005;
            const closedThisYm = !!p.cycleAnchor && ymOf(p.cycleAnchor) === ym;
            if (unclosed || closedThisYm) cyclePlans = prev;
          }
        }
        displayedPlans.push(...cyclePlans);

        // В слоте может оказаться два плана (частичная оплата = received +
        // expected-остаток): показываем received (с ним работает «↩»),
        // остаток виден отдельной строкой «остаток …». Сортировка — для
        // детерминизма (repo.find() без ORDER BY).
        const partOf = (n: number) => {
          const x = cyclePlans
            .filter(y => y.partNo === n)
            .sort((a, b) => (a.status === b.status
              ? (a.createdAt?.getTime?.() ?? 0) - (b.createdAt?.getTime?.() ?? 0)
              : a.status === 'received' ? -1 : 1))[0];
          return x ? { plannedId: x.id, amount: Number(x.amount), status: x.status, txId: x.receivedTxId, dueDate: x.dueDate ?? null } : null;
        };
        const paidLife = r2(pPlans.filter(x => x.status === 'received').reduce((s, x) => s + Number(x.amount), 0));
        const cyclePaid = r2(cyclePlans.filter(x => x.status === 'received').reduce((s, x) => s + Number(x.amount), 0));
        // Закрыт ли цикл: деньги + скидка оплаты вперёд (17.12.2026).
        const cycleCover = r2(cyclePlans.filter(x => x.status === 'received').reduce((s, x) => s + coverOf(x), 0));
        // Ближайший ожидаемый платёж ЛЮБОГО месяца: у частично оплаченных
        // остаток может числиться в прошлом месяце — иначе срок не виден
        // (жалоба «не показывает, когда должны»).
        const nextPlan = pPlans
          .filter(x => x.status === 'expected')
          .sort((a, b) => ((a.dueDate ?? `${a.ym}-01`) < (b.dueDate ?? `${b.ym}-01`) ? -1 : 1))[0] ?? null;
        // Срок и остаток строки (таблица «срок · оплата», 13.10.2026). Правила
        // те же, что у блока «Оплаты клиентов» для менеджеров
        // (smm-payments.logic): владелец и менеджер видят одно и то же
        // «просрочено». Клиент без ожидаемого плана получает срок по дню
        // договора — раньше такая строка показывала только значок.
        // 18.12.2026: и поля первого неполного месяца / дня оплаты — срок по
        // ним (smm-first-period.logic); пустые — правила прежние.
        const dueClient: FinClient = {
          id: p.id, name: p.name, direction: p.direction, tariff,
          contractDate: p.contractDate, cycleAnchor: p.cycleAnchor,
          archived: !!p.archived, status: p.status,
          ...firstPeriodFields(p),
        };
        const duePlans: FinPlan[] = pPlans.map(x => ({
          id: x.id, projectId: p.id, ym: x.ym, partNo: x.partNo, status: x.status,
          dueDate: x.dueDate ?? null, amount: Number(x.amount), discount: Number(x.discount) || 0, paidAt: null,
        }));
        const dueItem = smmPaymentItems(dueClient, duePlans, today).find(it => it.state !== 'paid') ?? null;
        const duePlanned = !!dueItem && dueItem.key.startsWith('plan:');
        // «Осталось получить» по строке: ожидаемые планы этого и прошлых
        // месяцев; если плана нет вовсе — тариф, когда срок по дню договора
        // уже наступил или наступит в просматриваемом месяце.
        const openPlans = pPlans.filter(x => x.status === 'expected' && x.ym <= ym);
        const dueCounts = !!dueItem && !duePlanned && ymOf(dueItem.date) <= ym;
        // QA 17.12.2026: срок без плана — тариф ЕГО цикла (месяц срока) по
        // истории проекта, как «оплачено»/«не закрыт» этой же строки, а не
        // сегодняшний: после смены тарифа долг за прошлый цикл — по старому.
        // 18.12.2026: цикл срока — по новым правилам (первый цикл бывает со
        // сроком в следующем месяце), его сумма — cycleTariff (первый неполный
        // месяц важнее истории тарифа). Без новых полей — месяц срока и
        // tariffFor, как раньше.
        const dueYm = !dueCounts ? null
          : hasFirstPeriodRules(p)
            ? (smmCalendarDueCycle(dueClient, duePlans, today)?.ym ?? ymOf(dueItem!.date))
            : ymOf(dueItem!.date);
        const dueTariff = dueYm ? cycleTariff(p, dueYm) : 0;
        const remaining = openPlans.length
          ? r2(openPlans.reduce((s, x) => s + Number(x.amount), 0))
          : dueTariff;
        const overdue = openPlans.length
          ? r2(openPlans.filter(x => x.dueDate && x.dueDate < today).reduce((s, x) => s + Number(x.amount), 0))
          : (dueCounts && dueItem!.state === 'late' ? dueTariff : 0);
        return {
          project: {
            id: p.id, name: p.name, direction: p.direction, tariff, contractDate: p.contractDate, archived: p.archived, note: p.note, status: p.status, retentionMonths: p.retentionMonths ?? null,
            // Первый неполный месяц и день оплаты (18.12.2026) — для формы и окна оплаты.
            ...firstPeriodFields(p),
          },
          due: dueItem ? { date: dueItem.date, state: dueItem.state, planned: duePlanned } : null,
          remaining, overdue,
          // Полученные части отображаемого цикла — для «✓ сумма» с отменой.
          receivedParts: cyclePlans
            .filter(x => x.status === 'received')
            .sort((a, b) => a.partNo - b.partNo || ((a.createdAt?.getTime?.() ?? 0) - (b.createdAt?.getTime?.() ?? 0)))
            .map(x => ({ plannedId: x.id, amount: Number(x.amount), partNo: x.partNo, txId: x.receivedTxId })),
          // Месяц отображаемого цикла (17.12.2026): с него начинается оплата
          // вперёд из окна «Отметить оплату».
          cycleYm: cyclePlans[0]?.ym ?? ym,
          // Дата цикла «катится»: контракт 20.01 → в просмотре февраля 20.02.
          cycleDate: this.smmCycleDate(p, ym),
          part1: partOf(1), part2: partOf(2), paidLife, monthPaid: cyclePaid,
          nextDue: nextPlan ? { plannedId: nextPlan.id, ym: nextPlan.ym, amount: Number(nextPlan.amount), dueDate: nextPlan.dueDate ?? null } : null,
          // «Оплачено» — про отображаемый цикл (не пожизненно).
          fullyPaid: tariff > 0 && cycleCover >= cycleTariff(p, cyclePlans[0]?.ym ?? ym) - 0.005,
          alert: this.smmAlert(p, pPlans, today),
          // Оплата вперёд, которой закрыт отображаемый цикл (17.12.2026): за
          // какие месяцы, сколько пришло и какая скидка; isFirst — месяц, с
          // которого она начинается (там видна скидка).
          prepaid: (() => {
            const pre = cyclePlans.find(x => x.status === 'received' && x.prepay && x.receivedTxId);
            const g = pre ? prepayGroupOf(pPlans, pre.receivedTxId) : null;
            return g ? { ...g, isFirst: g.fromYm === pre!.ym, cycleYm: pre!.ym, plannedId: pre!.id } : null;
          })(),
        };
      });
      // Свежая дата — сверху. Сортируем по отображаемой дате цикла, чтобы
      // колонка «Дата контракта» читалась упорядоченно в любом месяце.
      rows.sort((a, b) => (b.cycleDate ?? '').localeCompare(a.cycleDate ?? '')
        || a.project.name.localeCompare(b.project.name, 'ru'));
      const activeIds = new Set(active.map(p => p.id));
      const monthActive = planned.filter(x => x.projectId && activeIds.has(x.projectId) && x.ym === ym);
      const expected = r2(monthActive.filter(x => x.status === 'expected').reduce((s, x) => s + Number(x.amount), 0));
      // Полученные деньги — по ВСЕМ проектам направления (включая
      // приостановленные/архивные): оплата физически пришла на счёт в этом
      // месяце, пауза/архив проекта её не отменяют. Иначе доход за месяц
      // «обнуляется» сразу после постановки проекта на паузу (баг).
      const dirIds = new Set(projects.map(p => p.id));
      const monthReceived = planned.filter(x => x.projectId && dirIds.has(x.projectId) && x.ym === ym && x.status === 'received');
      // Оплата вперёд (17.12.2026) — доход месяца оплаты, как на счёте
      // (решение владельца): вся сумма операции в месяце её даты, а не доля
      // в каждом оплаченном месяце.
      const prepayTxIds = [...new Set(planned
        .filter(x => x.projectId && dirIds.has(x.projectId) && x.status === 'received' && x.prepay && x.receivedTxId)
        .map(x => x.receivedTxId as string))];
      const prepayTx = prepayTxIds.length
        ? (await this.txRepo.find({ where: { id: In(prepayTxIds) } })).filter(t => isPostedFinanceTransaction(t))
        : [];
      const prepayCash = r2(prepayTx.filter(t => ymOf(String(t.date)) === ym).reduce((s, t) => s + Number(t.amount), 0));
      const receivedCash = r2(monthReceived
        .filter(x => x.receivedTxId && !x.prepay)
        .reduce((s, x) => s + Number(x.amount), 0) + prepayCash);
      const spentOffAccount = r2(monthReceived.filter(x => !x.receivedTxId).reduce((s, x) => s + Number(x.amount), 0));
      // Итоги частей — по планам, отображаемым в ячейках строк (включая
      // перетёкшие циклы прошлого месяца), чтобы tfoot совпадал с таблицей.
      const part1 = r2(displayedPlans.filter(x => x.partNo === 1).reduce((s, x) => s + Number(x.amount), 0));
      const part2 = r2(displayedPlans.filter(x => x.partNo === 2).reduce((s, x) => s + Number(x.amount), 0));
      // Когда получено: дата операции последней полученной части цикла.
      const paidTxIds = [...new Set(rows.flatMap(r => r.receivedParts.map(x => x.txId).filter(Boolean) as string[]))];
      const paidTx = paidTxIds.length ? await this.txRepo.find({ where: { id: In(paidTxIds) } }) : [];
      const paidDate = new Map(paidTx.map(t => [t.id, t.date]));
      const rowsOut = rows.map(r => ({
        ...r,
        paidAt: r.receivedParts
          .map(x => (x.txId ? paidDate.get(x.txId) ?? null : null))
          .filter(Boolean)
          .sort()
          .pop() ?? null,
      }));
      // Сводка, которая сходится с таблицей: «ожидается» включает и
      // просроченное без плана; «получено» отдельно называет деньги от
      // проектов, которых в таблице нет (пауза, архив).
      const remainingSum = r2(rows.reduce((s, r) => s + r.remaining, 0));
      const overdueSum = r2(rows.reduce((s, r) => s + r.overdue, 0));
      const receivedInactive = r2(monthReceived
        .filter(x => x.receivedTxId && !x.prepay && !activeIds.has(x.projectId as string))
        .reduce((s, x) => s + Number(x.amount), 0)
        + prepayTx
          .filter(t => ymOf(String(t.date)) === ym && !activeIds.has(t.projectId as string))
          .reduce((s, t) => s + Number(t.amount), 0));
      return {
        kind: 'smm', rows: rowsOut,
        summary: {
          expected: remainingSum, overdue: overdueSum,
          receivedCash, receivedInactive,
          receivedTable: r2(rows.reduce((s, r) => s + (r.monthPaid || 0), 0)),
          total: r2(remainingSum + receivedCash),
        },
        stats: { expected, receivedCash, spentOffAccount, total: r2(expected + receivedCash) },
        totals: { tariff: r2(active.reduce((s, p) => s + Number(p.tariff), 0)), part1, part2, full: r2(part1 + part2) },
        needPay: rows.filter(r => r.alert === 'pay').length,
        needRest: rows.filter(r => r.alert === 'rest').length,
        archived: archived.map(p => ({ id: p.id, name: p.name, tariff: Number(p.tariff), contractDate: p.contractDate })),
      };
    }

    if (direction === 'development' || direction === 'maintenance') {
      // Со-основателю не показываем dev-проекты, добавленные с 1 августа.
      const active = this.scopeProjects(m.projects.filter(p => p.direction === direction && isEarning(p)), role);
      const ids = new Set(active.map(p => p.id));
      // Окно «сайт × 6 месяцев» содержит выбранный месяц (11.12.2026): раньше
      // начиналось с первого договора, и текущий месяц уходил за край таблицы.
      const winStart = start || (direction === 'maintenance'
        ? matrixWindowStart(this.defaultStart(active, planned), ym)
        : this.defaultStart(active, planned));
      const months = Array.from({ length: 6 }, (_, i) => shiftYm(winStart, i));
      // Все проведённые поступления, включая датированные будущим: будущие —
      // в «ждём», «получено» — только по сегодня.
      const postedIncome = this.scopeIncomeTx(this.posted(await this.txRepo.find({ where: { type: FinanceTxType.INCOME } as any })), m, role);
      const devIncome = this.active(postedIncome);
      // Обслуживание — регулярный месячный доход. Отсутствующие планы
      // вычисляются для представления, но GET ничего не пишет в БД. План
      // материализуется только при явном сохранении/получении пользователем.
      const viewPlans = [...planned];
      if (direction === 'maintenance') {
        // Оплата из «Транзакций» без плана закрывает месяц своей даты
        // (11.12.2026) — как в «Планировании» и на графике. Раньше месяц висел
        // «просрочено», хотя деньги пришли.
        const linked = new Set(planned.map(pp => pp.receivedTxId).filter(Boolean) as string[]);
        const journal = journalMonths(postedIncome
          .filter(t => t.projectId && ids.has(t.projectId))
          .map(t => ({ id: t.id, projectId: t.projectId!, date: String(t.date).slice(0, 10), amount: Number(t.amount) || 0 })), linked, today);
        for (const project of active) {
          const firstYm = project.contractDate ? ymOf(project.contractDate) : months[0];
          const dueDay = contractDay(project.contractDate) ?? 1;
          for (const month of months) {
            const existing = viewPlans.find(pp => pp.projectId === project.id && pp.ym === month);
            if (existing) continue;
            const paid = journal.get(`${project.id}|${month}`);
            if (paid) {
              // Деньги с будущей датой ещё не пришли — ячейка «ждём» на эту дату.
              const came = paid.came;
              const fromJournal = this.ppRepo.create({
                projectId: project.id, ym: month, partNo: 1, amount: paid.amount,
                status: came ? 'received' : 'expected', receivedTxId: came ? paid.txId : null,
                dueDate: paid.date, auto: false,
              });
              fromJournal.id = `journal:${project.id}:${month}`;
              viewPlans.push(fromJournal);
              continue;
            }
            // QA 17.12.2026: тариф своего месяца (история проекта), как «план»
            // карточки «Обслуживание»: после смены тарифа прошлые месяцы — по
            // старому, а не по сегодняшнему.
            const tariff = tariffFor(project, month);
            if (tariff <= 0 || month < firstYm) continue;
            const virtual = this.ppRepo.create({
              projectId: project.id,
              ym: month,
              partNo: 1,
              amount: tariff,
              status: 'expected',
              dueDate: dueDateForMonth(month, dueDay),
              auto: false,
            });
            virtual.id = `virtual:${project.id}:${month}`;
            viewPlans.push(virtual);
          }
        }
      }
      // Даты операций — для «когда получили» на полученных планах ячеек.
      const txDates = new Map(devIncome.map(t => [t.id, t.date]));
      const { rows, totals } = this.buildMatrix(active, viewPlans, months, txDates);
      // Итоги — за просматриваемый месяц ym (15.11.2026). С 11.12.2026 по
      // тем же правилам, что карточка направления на «Доходе» и график:
      // «получено» — деньги, пришедшие в этом месяце (в том числе внесённые в
      // «Транзакциях» и оплата прошлого месяца), «ждём» — календарь
      // «Планирования». Раньше «получено» брало только плановые оплаты с
      // месяцем ym, и оплата из журнала давала «0 с.».
      const { from, to } = monthRange(ym);
      const monthIncome = devIncome.filter(t => String(t.date) >= from && String(t.date) <= to && this.directionOf(t, m) === direction);
      const stReceived = this.sum(monthIncome);
      // Пришло не от проектов таблицы: без проекта, от проекта на паузе или в архиве.
      const stReceivedOther = this.sum(monthIncome.filter(t => !t.projectId || !ids.has(t.projectId)));
      // Прошедший месяц обслуживания (11.12.2026): «Не пришло за месяц» = сумма
      // красных «просроч.» ячеек таблицы. Календарь «Планирования» прошлые
      // месяцы обслуживания не прогнозирует — было «0 с.» над красными ячейками.
      const stExpected = direction === 'maintenance' && ym < ymOf(today)
        ? this.maintenanceNotCameFor(active, planned, postedIncome, ym, today)
        : this.unpaidIncome(m, planned, postedIncome, from, to, today, role, direction).get(ym)?.[direction as keyof DirSums] ?? 0;
      return {
        kind: 'matrix', months, rows, totals,
        stats: { expected: stExpected, received: stReceived, receivedOther: stReceivedOther, total: totals.tariff },
      };
    }

    if (direction === 'design') {
      const designAll = m.projects.filter(p => p.direction === 'design' && isEarning(p));
      const simpleClients = designAll.filter(p => !p.multiMonth);
      const matrixClients = designAll.filter(p => p.multiMonth);
      const winStart = start || this.defaultStart(designAll, planned);
      const months = Array.from({ length: 6 }, (_, i) => shiftYm(winStart, i));
      const incomeRaw = await this.txRepo.find({ where: { type: FinanceTxType.INCOME } as any });
      const allIncome = this.active(incomeRaw);
      const clientPaid = (id: string) => r2(allIncome.filter(t => t.projectId === id).reduce((s, t) => s + Number(t.amount), 0));

      const simple = simpleClients.map(p => {
        const pPlans = planned.filter(x => x.projectId === p.id);
        return {
          project: { id: p.id, name: p.name, direction: p.direction, tariff: Number(p.tariff), contractDate: p.contractDate, note: p.note, status: p.status, archived: p.archived, retentionMonths: p.retentionMonths ?? null },
          paidLife: r2(pPlans.filter(x => x.status === 'received').reduce((s, x) => s + Number(x.amount), 0)),
          paid: clientPaid(p.id),
        };
      });
      const matrix = { ...this.buildMatrix(matrixClients, planned, months, new Map(allIncome.map(t => [t.id, t.date]))), months };

      // Итоги — за просматриваемый месяц ym, а не за текущий (15.11.2026).
      const { from, to } = monthRange(ym);
      const received = r2(allIncome
        .filter(t => t.date >= from && t.date <= to && this.directionOf(t, m) === 'design')
        .reduce((s, t) => s + Number(t.amount), 0));
      // QA 17.12.2026: «ждём» — тем же расчётом, что карточка «Дизайн» на
      // «Доходе», «Обзор» и график (календарь «Планирования», unpaidIncome),
      // как у Development и «Обслуживания». Раньше страница считала своё:
      // планы с месяцем ym (а не по сроку) плюс «тариф − оплачено» у разовых
      // клиентов с договором в ym — и цифра на странице расходилась с карточкой.
      const postedIncome = this.scopeIncomeTx(this.posted(incomeRaw), m, role);
      const expected = this.unpaidIncome(m, planned, postedIncome, from, to, today, role, 'design').get(ym)?.design ?? 0;
      const total = r2(designAll.reduce((s, p) => s + Number(p.tariff), 0));
      return { kind: 'design', months, simple, matrix, stats: { expected, received, total } };
    }

    throw new BadRequestException('Неизвестное направление');
  }

  /** Дата цикла в просматриваемом месяце: день якоря (последней полной
   *  оплаты, иначе контракта), спроецированный в ym. В месяце самого якоря —
   *  его точная дата. */
  private smmCycleDate(p: FinanceProject, ym: string): string | null {
    // 18.12.2026: в календарных месяцах (день оплаты, сумма первого месяца
    // или «Ждём оплату») после первого цикла дата цикла — число в месяце ym.
    const first = firstCycleYm(p);
    if (isCalendarCycles(p) && first && ym > first) return cycleDueDate(p, ym, null);
    const anchor = smmAnchor(p);
    const day = contractDay(anchor);
    if (!anchor || day === null) return anchor ?? null;
    return ymOf(anchor) === ym ? anchor : dueDateForMonth(ym, day);
  }

  /** Напоминание по циклу оплаты SMM: 'pay' | 'rest' | null.
   *  Основной сигнал — просроченные expected-планы (авто-план следующего
   *  цикла и остатки создаются самой системой), поэтому подсветка согласована
   *  с бейджами сроков в таблице. Календарный фолбэк — для проектов без
   *  планов (заведены до автологики). */
  private smmAlert(p: FinanceProject, pPlans: FinancePlannedPayment[], today: string): 'pay' | 'rest' | null {
    if (Number(p.tariff) <= 0) return null;
    const anchor = smmAnchor(p);
    const day = contractDay(anchor);
    if (!anchor || day === null) return null;

    const overdue = pPlans.filter(x => x.status === 'expected' && x.dueDate && x.dueDate <= today);
    if (overdue.length) {
      // Просрочен остаток уже начатого цикла → «получить остаток».
      const isRest = overdue.some(o => pPlans.some(r => r.ym === o.ym && r.status === 'received'));
      return isRest ? 'rest' : 'pay';
    }
    if (pPlans.some(x => x.status === 'expected' && x.dueDate)) return null; // срок ещё впереди

    // 18.12.2026: с первым неполным месяцем / днём оплаты календарный срок —
    // тот же, что у строки и у менеджеров (smm-payments.logic): просрочен
    // или сегодня и ничего не пришло — «получить оплату».
    if (hasFirstPeriodRules(p) && firstCycleYm(p)) {
      const due = smmCalendarDueCycle(
        {
          id: p.id, name: p.name, direction: p.direction, tariff: Number(p.tariff) || 0,
          contractDate: p.contractDate, cycleAnchor: p.cycleAnchor, archived: !!p.archived, status: p.status,
          ...firstPeriodFields(p),
        },
        pPlans.map(x => ({
          id: x.id, projectId: p.id, ym: x.ym, partNo: x.partNo, status: x.status,
          dueDate: x.dueDate ?? null, amount: Number(x.amount), discount: Number(x.discount) || 0, paidAt: null,
        })),
        today,
      );
      return due && due.item.state !== 'wait' ? 'pay' : null;
    }

    // Фолбэк: календарный срок по дню якоря в текущем/прошлом месяце.
    const todayYm = ymOf(today);
    let due = dueDateForMonth(todayYm, day);
    if (due > today) due = dueDateForMonth(shiftYm(todayYm, -1), day);
    // Срок не позже даты последней полной оплаты — цикл покрыт ею.
    if (p.cycleAnchor && due <= p.cycleAnchor) return null;
    // До начала контракта долгов нет.
    if (!p.cycleAnchor && p.contractDate && due < p.contractDate) return null;
    const recv = pPlans.filter(x => x.ym === ymOf(due) && x.status === 'received').reduce((s, x) => s + coverOf(x), 0);
    if (recv >= cycleTariff(p, ymOf(due)) - 0.005) return null;
    if (recv <= 0) return 'pay';
    const daysIn = Math.floor((new Date(today).getTime() - new Date(due).getTime()) / 86400000);
    return daysIn >= 24 ? 'rest' : null;
  }

  /** Старт окна матрицы = самый ранний из дат контракта / плановых оплат / текущего месяца. */
  private defaultStart(projs: FinanceProject[], planned: FinancePlannedPayment[]): string {
    const ids = new Set(projs.map(p => p.id));
    const ms = [
      ...projs.map(p => (p.contractDate ? p.contractDate.slice(0, 7) : null)).filter(Boolean) as string[],
      ...planned.filter(p => p.projectId && ids.has(p.projectId)).map(p => p.ym),
      currentYm(),
    ].sort();
    return ms[0] ?? currentYm();
  }


  /** Матрица «проект × месяц»: строки с ячейками и итоги по месяцам.
   *  txDates — дата операции по receivedTxId: «когда получили» в ячейке. */
  private buildMatrix(clients: FinanceProject[], planned: FinancePlannedPayment[], months: string[], txDates?: Map<string, string>) {
    const ids = new Set(clients.map(c => c.id));
    const rows = clients.map(p => {
      const pPlans = planned.filter(x => x.projectId === p.id);
      const paidLife = r2(pPlans.filter(x => x.status === 'received').reduce((s, x) => s + Number(x.amount), 0));
      const scheduledLife = r2(pPlans.reduce((s, x) => s + Number(x.amount), 0));
      const cells = months.map(mm => {
        const cp = pPlans.filter(x => x.ym === mm);
        return {
          ym: mm,
          plans: cp.map(x => ({
            id: x.id, amount: Number(x.amount), status: x.status, txId: x.receivedTxId, dueDate: x.dueDate ?? null,
            virtual: String(x.id).startsWith('virtual:'),
            // Оплата из «Транзакций» без плана (11.12.2026): править — в журнале.
            journal: String(x.id).startsWith('journal:'),
            receivedAt: x.receivedTxId ? (txDates?.get(x.receivedTxId) ?? null) : null,
          })),
          received: r2(cp.filter(x => x.status === 'received').reduce((s, x) => s + Number(x.amount), 0)),
          expected: r2(cp.filter(x => x.status === 'expected').reduce((s, x) => s + Number(x.amount), 0)),
        };
      });
      // Плоский список ВСЕХ частей проекта (не только окно месяцев) — для
      // представления «список частей по датам». Дата = срок оплаты (план) или
      // фактическая дата (получено), иначе 1-е число месяца плана.
      const parts = pPlans
        .map(x => {
          const receivedAt = x.receivedTxId ? (txDates?.get(x.receivedTxId) ?? null) : null;
          const effDate = x.dueDate ?? receivedAt ?? `${x.ym}-01`;
          return {
            id: x.id, amount: Number(x.amount), status: x.status, ym: x.ym,
            dueDate: x.dueDate ?? null, receivedAt, effDate,
            virtual: String(x.id).startsWith('virtual:'), journal: String(x.id).startsWith('journal:'),
            txId: x.receivedTxId, stageId: x.stageId ?? null,
          };
        })
        .sort((a, b) => (a.effDate < b.effDate ? -1 : a.effDate > b.effDate ? 1 : 0));
      // Этапы-доработки (03.12.2026): total — договор + этапы; stages — сколько
      // оплачено и запланировано по каждому. Без этапов — как раньше.
      const stages = projectStages(p);
      return {
        project: {
          id: p.id, name: p.name, direction: p.direction, tariff: Number(p.tariff), note: p.note, multiMonth: p.multiMonth,
          contractDate: p.contractDate, status: p.status, archived: p.archived, total: projectTotal(p),
        },
        paidLife, scheduledLife, cells, parts,
        stages: stages.length ? stageViews(p, pPlans.filter(x => !String(x.id).startsWith('virtual:') && !String(x.id).startsWith('journal:'))) : [],
      };
    });
    const totals = {
      tariff: r2(clients.reduce((s, p) => s + projectTotal(p), 0)),
      perMonth: months.map(mm => ({
        ym: mm,
        total: r2(planned.filter(x => x.ym === mm && x.projectId && ids.has(x.projectId)).reduce((s, x) => s + Number(x.amount), 0)),
      })),
    };
    return { rows, totals };
  }

  // ─── РАСХОД: сводка и детализация ────────────────────────────────
  async expenseSummary(ym: string) {
    const { from, to } = monthRange(ym);
    const cur = currentYm();
    // Независимые чтения — разом (08.11.2026), раньше по очереди. Свои цифры
    // «Прочего» нужны только текущему и будущим месяцам (11.12.2026).
    const [m, monthExpRaw, allExpRaw, subs, planned, instMap, plans] = await Promise.all([
      this.maps(),
      this.txRepo.find({ where: { date: Between(from, to), type: FinanceTxType.EXPENSE } as any }),
      this.txRepo.find({ where: { type: FinanceTxType.EXPENSE } as any }),
      this.subRepo.find(), this.ppRepo.find(),
      this.installmentsByEmployee(),
      ym >= cur ? this.otherPlansMap() : Promise.resolve(new Map<string, number>()),
    ]);
    const monthExp = this.active(monthExpRaw);
    const allExp = this.active(allExpRaw);

    // Месяц по статьям (11.12.2026) — тем же расчётом, что график и вид
    // «3 / 6 месяцев / 1 год»: карточки, «Всего расходов» и линии графика
    // показывают одни и те же числа.
    const month = this.expenseMonth(ym, {
      m, allExp, planned, instMap, plans,
      avg: ym >= cur ? this.otherAverage(allExp, m) : { amount: 0, from: null, to: null, count: 0 },
      bankDebts: m.debts.filter(isBankDebt),
    }, monthExp);

    // Только действующие в этом месяце — как в таблице «Аренда и подписки»
    // и в расходе по месяцам вперёд (01.11.2026).
    const activeSubs = subs.filter(s => s.active && subLiveIn(s, ym));
    const subsCount = activeSubs.length;
    const subMonthly = r2(activeSubs.reduce((s, x) => s + Number(x.amount), 0));
    const subsSpent = this.sum(monthExp.filter(t => this.groupOf(t, m) === 'rent_subs'));
    // Позиции, оплаченные за месяц: операцией журнала или отметкой без операции.
    const subRemaining = (s: FinanceSubscription) => {
      if ((s.paidMarks || []).some(x => x.ym === ym)) return 0;
      const paid = this.sum(monthExp.filter(t => t.subscriptionId === s.id));
      return remainingFinanceAmount(Number(s.amount), paid);
    };
    const subsPaidCount = activeSubs.filter(s => subRemaining(s) === 0).length;
    // Осталось оплатить за месяц — карточка «Аренда и подписки» уменьшается
    // с каждой оплатой, как у зарплаты.
    const subsToPay = r2(activeSubs.reduce((sum, s) => sum + subRemaining(s), 0));

    const debtsSpent = this.sum(monthExp.filter(t => this.groupOf(t, m) === 'debts'));
    const totalRemaining = r2(m.realDebts.reduce((s, d) => s + this.debtRemaining(d, allExp), 0));
    // К отдаче в месяце (01.11.2026): транши месяца + сумма вне траншей со
    // сроком «вернуть до» в этом месяце; в текущем — и не отданное раньше.
    const debtDue = this.debtsDueIn(ym, m.realDebts, allExp, planned);
    // Транши долгов на этот месяц (31.10.2026) — вместо «платёж/мес».
    const debtsMonthly = this.debtTranchesForYm(planned, m.realDebts, ym);
    const debtCount = m.realDebts.filter(d => this.debtRemaining(d, allExp) > 0).length;
    // Карточка «Рассрочки» — платежи банкам этого месяца, как ЗП и аренда.
    const banks = {
      ...this.bankStats(await this.bankDebtsView(m.debts, allExp, planned)),
      month: this.banksDueIn(ym, m.debts.filter(isBankDebt), allExp, planned),
    };

    const otherSpent = this.sum(monthExp.filter(t => this.isOtherExpense(t, m)));

    return {
      ym,
      // Месяц целиком (11.12.2026): по статьям оплачено (fact), осталось
      // (left) и всего; total — «Всего расходов за месяц» над карточками.
      month: {
        kind: month.kind, lines: month.lines, total: month.total,
        otherSource: month.otherSource,
      },
      // Зарплата месяца — ведомость за прошлый месяц (выдают 10-го), те же
      // «Выплачено» и «К выплате», что на странице ведомости (11.12.2026).
      salary: {
        payrollYm: month.payrollYm, payDate: month.payDate,
        paid: month.payroll.paid, toPay: month.payroll.toPay,
        count: month.payroll.count, paidCount: month.payroll.paidCount,
        outsidePayroll: month.salaryOutsidePayroll,
        total: month.lines.salary.total,
      },
      subscriptions: { spent: subsSpent, count: subsCount, paidCount: subsPaidCount, monthly: subMonthly, toPay: subsToPay, outside: month.rentOutside },
      debts: {
        spent: debtsSpent, count: debtCount, remaining: totalRemaining, monthly: debtsMonthly,
        dueMonth: debtDue.amount, toPay: debtDue.amount, overdue: debtDue.overdue,
        dueCount: new Set(debtDue.items.map(x => x.debtId)).size, dueItems: debtDue.items.slice(0, 4),
      },
      other: { spent: otherSpent },
      installments: { ...this.installmentsCard(instMap, m.employees), banks },
    };
  }

  // ─── Расход по месяцам (01.11.2026) ───────────────────────────────
  // «Долги» и «Рассрочки» на «Расходе» считаются по месяцу, как ЗП и аренда;
  // «3 месяца / 6 месяцев / 1 год» — сколько отдать в каждом месяце от
  // текущего вперёд (вариант Б: карточки + таблица статья × месяц).

  /** «Прочее» — расход вне ЗП, аренды/подписок, долгов и банков. */
  private isOtherExpense(t: FinanceTransaction, m: FinMaps) {
    return !['salary', 'rent_subs', 'debts', 'installments'].includes(this.groupOf(t, m) || '');
  }

  /** Итог ведомости за месяц начисления — теми же строками, что страница
   *  «Зарплата» (salaryRowOf), поэтому «Расход» показывает ровно её
   *  «Выплачено за месяц» и «К выплате за месяц» (11.12.2026). Подсказки
   *  отпусков на суммы не влияют — их здесь не грузим. Будущие месяцы — по
   *  текущим окладам. */
  private payrollTotalsOf(
    ym: string, employees: FinanceEmployee[], instMap: Map<string, FinanceInstallment[]>,
    salaryTx: FinanceTransaction[],
  ): PayrollTotals {
    const vacCtx = { vacations: [] as VacationRecordLike[], schedules: [] as ScheduleRowLike[] };
    return payrollTotals(employees
      .filter(e => workedInFinanceMonth(e, ym))
      .map(e => this.salaryRowOf(e, ym, { salaryTx, instMap, vacCtx })));
  }

  /** Расход месяца по статьям (11.12.2026, владелец: «на карточке одна
   *  зарплата, внутри другая, на графике третья»). Одно правило для карточек,
   *  «Всего расходов», графика и вида «3 / 6 месяцев / 1 год»
   *  (expense-month.logic): зарплата — ведомость за прошлый месяц
   *  (выплачено + к выплате); остальное — оплачено в месяце по дате плюс
   *  остаток в текущем и будущих месяцах. monthExp — уже загруженные расходы
   *  месяца (сводка читает их отдельным запросом), иначе — из allExp. */
  private expenseMonth(
    ym: string,
    ctx: Pick<Awaited<ReturnType<FinanceService['planContext']>>, 'm' | 'allExp' | 'planned' | 'instMap' | 'plans' | 'avg' | 'bankDebts'>,
    monthExpIn?: FinanceTransaction[],
  ) {
    const { m, allExp, planned, instMap, plans, avg, bankDebts } = ctx;
    const cur = currentYm();
    const future = ym >= cur;
    const monthExp = monthExpIn ?? allExp.filter(t => String(t.date).slice(0, 7) === ym);
    const ofGroup = (g: string) => this.sum(monthExp.filter(t => this.groupOf(t, m) === g));

    // Зарплата: ведомость за прошлый месяц — её выдают 10-го числа этого.
    const payrollYm = payrollYmForExpense(ym);
    const payrollTx = this.salaryTxFrom(allExp, payrollYm);
    const payroll = this.payrollTotalsOf(payrollYm, m.employees, instMap, payrollTx);
    // Зарплата вне ведомости — иначе эти деньги не попали бы ни в одну
    // статью: операции категории «Зарплата» без сотрудника (по дате) и
    // выплаты за прошлый месяц сотруднику без строки в его ведомости.
    const payrollIds = new Set(m.employees.filter(e => workedInFinanceMonth(e, payrollYm)).map(e => e.id));
    const salaryOutsidePayroll = r2(
      this.sum(monthExp.filter(t => !t.employeeId && this.groupOf(t, m) === 'salary'))
      + this.sum(payrollTx.filter(t => !payrollIds.has(String(t.employeeId)))),
    );

    // Оплачено вне счетов (16.12.2026): позиция отмечена «оплачена без
    // списания» — деньги ушли мимо счетов CRM, но месяц оплачен. Раньше такая
    // сумма не входила ни в «оплачено», ни в «осталось»: «Аренда и подписки»
    // на «Расходе» — 10 560 с., а в самой таблице и на «Обзоре» — 10 660 с.
    const rentOutside = r2(m.subscriptions
      .filter(s => Number(s.amount) > 0 && (s.paidMarks || []).some(x => x.ym === ym))
      .reduce((sum, s) => sum + remainingFinanceAmount(Number(s.amount), this.sum(monthExp.filter(t => t.subscriptionId === s.id))), 0));
    // Аренда и подписки: осталось по действующим в месяце позициям.
    const rentLeft = future ? r2(m.subscriptions
      .filter(s => s.active && Number(s.amount) > 0 && subLiveIn(s, ym))
      .reduce((sum, s) => {
        if ((s.paidMarks || []).some(x => x.ym === ym)) return sum;
        return sum + remainingFinanceAmount(Number(s.amount), this.sum(monthExp.filter(t => t.subscriptionId === s.id)));
      }, 0)) : 0;
    const debts = this.debtsDueIn(ym, m.realDebts, allExp, planned);
    const banks = this.banksDueIn(ym, bankDebts, allExp, planned);
    const own = plans.get(ym);
    const estimate = own ?? avg.amount;

    const lines: ExpenseLines = {
      salary: salaryExpenseLine(ym, payroll, salaryOutsidePayroll),
      rent: datedExpenseLine(ym, cur, r2(ofGroup('rent_subs') + rentOutside), rentLeft),
      debts: datedExpenseLine(ym, cur, ofGroup('debts'), debts.amount),
      installments: datedExpenseLine(ym, cur, ofGroup('installments'), banks.toPay),
      other: otherExpenseLine(ym, cur, this.sum(monthExp.filter(t => this.isOtherExpense(t, m))), estimate),
    };
    return {
      ym, kind: expenseMonthKind(ym, cur), lines, total: expenseMonthTotal(lines),
      payrollYm, payDate: salaryPayDate(ym), payroll, salaryOutsidePayroll, rentOutside,
      installmentsCount: future ? banks.count : 0,
      otherSource: (future ? (own !== undefined ? 'plan' : 'avg') : null) as 'plan' | 'avg' | null,
    };
  }

  /** К отдаче по настоящим долгам в месяце: намеченные транши месяца и
   *  сумма вне траншей со сроком «вернуть до» в нём. В текущем месяце — плюс
   *  то, что не отдали в прошлых месяцах (overdue). */
  private debtsDueIn(ym: string, debts: FinanceDebt[], allExp: FinanceTransaction[], planned: FinancePlannedPayment[]) {
    const carry = ym === currentYm();
    const items: Array<{ debtId: string; name: string; date: string; amount: number; overdue: boolean }> = [];
    for (const d of debts) {
      const remaining = this.debtRemaining(d, allExp);
      if (remaining <= 0.005) continue;
      const tranches = planned.filter(p => p.debtId === d.id && p.status === 'expected');
      for (const p of tranches) {
        const date = trancheDate(p);
        const pym = date.slice(0, 7);
        if (pym === ym || (carry && pym < ym)) items.push({ debtId: d.id, name: d.name, date, amount: r2(p.amount), overdue: pym < ym });
      }
      const unplanned = r2(Math.max(0, remaining - tranches.reduce((s, p) => s + Number(p.amount), 0)));
      const due = d.dueDate ? String(d.dueDate).slice(0, 10) : null;
      if (due && unplanned > 0.005) {
        const dym = due.slice(0, 7);
        if (dym === ym || (carry && dym < ym)) items.push({ debtId: d.id, name: d.name, date: due, amount: unplanned, overdue: dym < ym });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    return {
      amount: r2(items.reduce((s, x) => s + x.amount, 0)),
      overdue: r2(items.filter(x => x.overdue).reduce((s, x) => s + x.amount, 0)),
      items,
    };
  }

  /** Платежи банкам в месяце: к оплате (в текущем — и не оплаченные в
   *  прошлых месяцах), сколько и на какую сумму уже оплачено. */
  private banksDueIn(ym: string, bankDebts: FinanceDebt[], allExp: FinanceTransaction[], planned: FinancePlannedPayment[]) {
    const carry = ym === currentYm();
    const all = new Set(bankDebts.map(d => d.id));
    const open = new Set(bankDebts.filter(d => this.debtRemaining(d, allExp) > 0.005).map(d => d.id));
    let toPay = 0, overdue = 0, count = 0, paid = 0, paidCount = 0;
    for (const p of planned) {
      if (!p.debtId || !all.has(p.debtId)) continue;
      const pym = bankPpDate(p).slice(0, 7);
      const a = Number(p.amount) || 0;
      if (p.status === 'received') {
        if (pym === ym) { paid += a; paidCount++; }
        continue;
      }
      if (p.status !== 'expected' || !open.has(p.debtId)) continue;
      if (pym === ym) { toPay += a; count++; }
      else if (carry && pym < ym) { toPay += a; overdue += a; count++; }
    }
    return { toPay: r2(toPay), overdue: r2(overdue), count, paid: r2(paid), paidCount };
  }

  /** Свои цифры «Прочего» по месяцам. */
  private async otherPlansMap(): Promise<Map<string, number>> {
    const rows: Array<{ ym: string; amount: string }> = await this.ds.query(`SELECT ym, amount FROM finance_other_plans`);
    return new Map(rows.map(r => [r.ym, r2(r.amount)]));
  }

  /** Среднее «Прочего» за прошлые месяцы в CRM (с июня 2026, до прошлого
   *  месяца включительно; текущий не закончился — не берём). */
  private otherAverage(allExp: FinanceTransaction[], m: FinMaps) {
    const to = shiftYm(currentYm(), -1);
    const other = allExp.filter(t => this.isOtherExpense(t, m));
    const firstYm = this.crmFirstYm(allExp);
    if (!firstYm || firstYm > to) return { amount: 0, from: null as string | null, to: null as string | null, count: 0 };
    let count = 0, sum = 0;
    for (let ym = firstYm; ym <= to; ym = shiftYm(ym, 1)) {
      count++;
      sum += this.sum(other.filter(t => String(t.date).slice(0, 7) === ym));
    }
    return { amount: r2(sum / count), from: firstYm, to, count };
  }

  /** «3 месяца / 6 месяцев / 1 год» на «Расходе»: по каждому месяцу от
   *  текущего вперёд — сколько отдать по статьям. Текущий месяц — только
   *  неоплаченное; «Прочее» — своя цифра на месяц, иначе среднее. */
  async expensePlan(monthsRaw: number) {
    const months = [3, 6, 12].includes(Number(monthsRaw)) ? Number(monthsRaw) : 3;
    const start = currentYm();
    const ctx = await this.planContext();
    const rows: Array<ReturnType<FinanceService['planMonth']>> = [];
    for (let i = 0; i < months; i++) rows.push(this.planMonth(shiftYm(start, i), ctx));
    const sumOf = (k: 'salary' | 'rent' | 'debts' | 'installments' | 'other' | 'total') => r2(rows.reduce((s, r) => s + Number(r[k] || 0), 0));
    const { m, avg } = ctx;
    return {
      start, months, rows,
      totals: {
        salary: sumOf('salary'), rent: sumOf('rent'), debts: sumOf('debts'),
        installments: sumOf('installments'), installmentsCount: rows.reduce((s, r) => s + r.installmentsCount, 0),
        other: sumOf('other'), total: sumOf('total'),
      },
      subsCount: m.subscriptions.filter(s => s.active && subLiveIn(s, start)).length,
      other: { avg: avg.amount, avgFrom: avg.from, avgTo: avg.to, avgMonths: avg.count, ownMonths: rows.filter(r => r.otherSource === 'plan').length },
    };
  }

  /** Всё, что нужно для расчёта расхода по месяцам, — одним заходом в базу. */
  private async planContext() {
    const [m, allExpRaw, planned, instMap, plans] = await Promise.all([
      this.maps(),
      this.txRepo.find({ where: { type: FinanceTxType.EXPENSE } as any }),
      this.ppRepo.find(), this.installmentsByEmployee(), this.otherPlansMap(),
    ]);
    const allExp = this.active(allExpRaw);
    const avg = this.otherAverage(allExp, m);
    return { m, allExp, planned, instMap, plans, avg, bankDebts: m.debts.filter(isBankDebt) };
  }

  /** Сколько осталось отдать в месяце (текущем или будущем) по статьям.
   *  В текущем — только неоплаченное (и не оплаченное раньше). Это «осталось»
   *  того же расчёта месяца, что карточки и график (11.12.2026): зарплата —
   *  к выплате по ведомости прошлого месяца. */
  private planMonth(ym: string, ctx: Awaited<ReturnType<FinanceService['planContext']>>) {
    const mo = this.expenseMonth(ym, ctx);
    const { lines } = mo;
    return {
      ym, salary: lines.salary.left, rent: lines.rent.left, debts: lines.debts.left,
      installments: lines.installments.left, installmentsCount: mo.installmentsCount,
      other: lines.other.left, otherSource: (mo.otherSource ?? 'avg') as 'plan' | 'avg',
      total: mo.total.left,
    };
  }

  /** График «Расхода» (01.11.2026, линия на каждую статью): прошлые месяцы —
   *  сколько ушло, текущий — ушло и сколько осталось, будущие — план.
   *  Месяц: 12 месяцев вокруг выбранного (не раньше начала CRM); период —
   *  его месяцы от текущего. С 11.12.2026 точки — тот же расчёт месяца, что
   *  карточки (expenseMonth): зарплата месяца — ведомость за прошлый месяц,
   *  а не деньги, ушедшие на зарплату по дате. */
  async expenseChart(ymRaw?: string, periodRaw?: number) {
    const ctx = await this.planContext();
    const cur = currentYm();
    const period = [3, 6, 12].includes(Number(periodRaw)) ? Number(periodRaw) : 0;
    let from = cur;
    let count = period;
    if (!period) {
      const ym = YM_RE.test(ymRaw || '') ? ymRaw! : cur;
      const crmStart = this.crmFirstYm(ctx.allExp) ?? cur;
      from = shiftYm(ym, -5);
      if (from < crmStart) from = crmStart;
      count = 12;
    }
    const rows: Array<Record<string, any>> = [];
    for (let i = 0; i < count; i++) {
      const mo = this.expenseMonth(shiftYm(from, i), ctx);
      const part = (k: 'fact' | 'left') => ({
        salary: mo.lines.salary[k], rent: mo.lines.rent[k], debts: mo.lines.debts[k],
        installments: mo.lines.installments[k], other: mo.lines.other[k],
      });
      rows.push({
        ym: mo.ym, kind: mo.kind, fact: part('fact'), left: part('left'),
        otherSource: mo.otherSource, payrollYm: mo.payrollYm,
      });
    }
    return { from, months: count, current: cur, rows };
  }

  /** График «Дохода» (13.11.2026, как у «Расхода»): линия на каждое
   *  направление. Прошлые месяцы — сколько пришло; текущий — пришло и сколько
   *  ещё ждём; будущие — план по правилам календаря «Планирования»
   *  (calendarPays: плановые оплаты, у SMM и обслуживания без плана — тариф).
   *  12 месяцев вокруг выбранного, не раньше первого месяца CRM. */
  async incomeChart(ymRaw?: string, role?: string) {
    const [m, txRaw, plannedRaw] = await Promise.all([
      this.maps(),
      this.txRepo.find({ where: { type: FinanceTxType.INCOME } as any }),
      this.ppRepo.find(),
    ]);
    // Проведённые, включая датированные будущим: «пришло» — по сегодня, как
    // на карточках; будущие — в «ждём» через календарь.
    const postedTx = this.scopeIncomeTx(this.posted(txRaw), m, role);
    const incomeTx = this.active(postedTx);
    const planned = this.scopePlanned(plannedRaw, m, role);
    const cur = currentYm();
    const today = todayISO();
    const ym = YM_RE.test(ymRaw || '') ? ymRaw! : cur;
    const crmStart = this.crmFirstYm(incomeTx) ?? cur;
    let from = shiftYm(ym, -5);
    if (from < crmStart) from = crmStart;
    const count = 12;
    const last = shiftYm(from, count - 1);
    const dirs = ['smm', 'development', 'design', 'maintenance'];
    const zero = (): Record<string, number> => Object.fromEntries(dirs.map(d => [d, 0]));
    const fact = new Map<string, Record<string, number>>();
    const left = new Map<string, Record<string, number>>();
    const add = (map: Map<string, Record<string, number>>, key: string, dir: string, amount: number) => {
      const row = map.get(key) ?? zero();
      row[dir] = r2(row[dir] + amount);
      map.set(key, row);
    };

    // Пришло — те же операции, что «получено» на карточках направлений.
    for (const t of incomeTx) {
      const tym = ymOf(String(t.date));
      const dir = this.directionOf(t, m);
      if (tym < from || tym > last || !dir || !dirs.includes(dir)) continue;
      add(fact, tym, dir, Number(t.amount) || 0);
    }

    // Ждём — ещё не полученные оплаты текущего и будущих месяцев по дате в
    // календаре: плановые, прогноз по тарифу и операции с будущей датой.
    // То же правило — у «ждём» на карточках «Дохода» (11.12.2026).
    if (last >= cur) {
      const unpaid = this.unpaidIncome(m, planned, postedTx, `${cur}-01`, monthRange(last).to, today, role);
      for (const [iym, row] of unpaid) {
        if (iym < cur || iym > last) continue;
        left.set(iym, { ...row });
      }
    }

    const rows = Array.from({ length: count }, (_, i) => {
      const key = shiftYm(from, i);
      return {
        ym: key, kind: key < cur ? 'fact' : key === cur ? 'current' : 'plan',
        fact: fact.get(key) ?? zero(), left: left.get(key) ?? zero(),
      };
    });
    return { from, months: count, current: cur, rows };
  }

  /** «Ждём» по направлениям за [from, to] (11.12.2026) — по правилам
   *  календаря «Планирования» (calendarPays), общим для графика «Дохода»,
   *  карточек направлений и страниц Development и «Обслуживание». postedTx —
   *  проведённые операции дохода, включая датированные будущим. */
  /** «Не пришло» за прошедший месяц обслуживания — сумма красных ячеек
   *  таблицы «Обслуживание» (11.12.2026). sites — сайты в работе, уже в
   *  области видимости роли; postedIncome — проведённые поступления (с будущими). */
  private maintenanceNotCameFor(
    sites: FinanceProject[], planned: FinancePlannedPayment[], postedIncome: FinanceTransaction[], ym: string, today: string,
  ): number {
    const ids = new Set(sites.map(p => p.id));
    const linked = new Set(planned.map(pp => pp.receivedTxId).filter(Boolean) as string[]);
    const journal = journalMonths(postedIncome
      .filter(t => t.projectId && ids.has(t.projectId))
      .map(t => ({ id: t.id, projectId: t.projectId!, date: String(t.date).slice(0, 10), amount: Number(t.amount) || 0 })), linked, today);
    return maintenanceNotCame(
      // QA 17.12.2026: тариф месяца ym по истории проекта — как виртуальная
      // ячейка таблицы и «план» карточки, а не сегодняшний.
      sites.map(p => ({ id: p.id, tariff: tariffFor(p, ym), contractDate: p.contractDate ? String(p.contractDate).slice(0, 10) : null })),
      planned.map(pp => ({ projectId: pp.projectId ?? null, ym: pp.ym, status: pp.status, amount: Number(pp.amount) || 0 })),
      journal, ym);
  }

  private unpaidIncome(
    m: FinMaps, planned: FinancePlannedPayment[], postedTx: FinanceTransaction[],
    from: string, to: string, today: string, role?: string, onlyDir?: string,
  ): Map<string, DirSums> {
    const { clients, plans, txs } = this.calendarInputs(m, planned, postedTx, role, onlyDir);
    return unpaidByMonth(clients, plans, txs, from, to, today);
  }

  /** Клиенты, плановые оплаты и поступления в виде, который ждёт календарь
   *  «Планирования» (calendarPays). 18.12.2026: вынесено из unpaidIncome без
   *  изменений — тем же видом пользуется «Просрочено» в schemesMoney. */
  private calendarInputs(
    m: FinMaps, planned: FinancePlannedPayment[], postedTx: FinanceTransaction[], role?: string, onlyDir?: string,
  ) {
    const plans: FinPlan[] = planned.filter(p => p.projectId).map(p => ({
      id: p.id, projectId: p.projectId!, ym: p.ym, partNo: Number(p.partNo) || 1, status: p.status,
      dueDate: p.dueDate ? String(p.dueDate).slice(0, 10) : null, amount: Number(p.amount) || 0,
      discount: Number(p.discount) || 0, paidAt: null, receivedTxId: p.receivedTxId ?? null,
    }));
    const txs: FinTx[] = postedTx.filter(t => t.projectId && t.type === FinanceTxType.INCOME).map(t => ({
      id: t.id, projectId: t.projectId!, date: String(t.date).slice(0, 10), amount: Number(t.amount) || 0,
      plain: !t.employeeId && !t.subscriptionId && !t.debtId,
    }));
    const dirs: readonly string[] = INCOME_DIRS;
    const clients = this.scopeProjects(m.projects.filter(p => dirs.includes(p.direction)
      && (!onlyDir || p.direction === onlyDir) && isEarning(p)), role)
      .map(p => ({
        id: p.id, name: p.name, direction: p.direction, tariff: Number(p.tariff) || 0,
        contractDate: p.contractDate ? String(p.contractDate).slice(0, 10) : null,
        cycleAnchor: p.cycleAnchor ? String(p.cycleAnchor).slice(0, 10) : null,
        archived: !!p.archived, status: p.status ?? null, retentionMonths: p.retentionMonths ?? null,
        // Первый неполный месяц и день оплаты SMM (18.12.2026): прогноз
        // календаря по ним; пустые — как раньше.
        ...firstPeriodFields(p),
      }));
    return { clients, plans, txs };
  }

  // ─── «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §3.2) ──────────
  /**
   * Деньги месяца ym для доски основателя — теми же расчётами, что экраны
   * «Финансов», своих правил нет. Только чтение. Одна загрузка: справочники,
   * операции окна (прошлый месяц ym, сам ym и текущий месяц) и плановые оплаты.
   *  - income / expense — «Доход за месяц» и «Расход по операциям» «Обзора»:
   *    проведённые на сегодня операции с датой в месяце;
   *  - dirs — карточки «Дохода» (incomeDirectionsFrom): получено, ждём, план,
   *    клиентов в работе и на паузе, тарифы клиентов на паузе;
   *  - late — «Просрочено» календаря «Планирования» (calendarPays): ещё не
   *    пришедшие оплаты действующих клиентов со сроком раньше сегодня и не
   *    позже конца ym (у прошлого месяца — его долги, которые так и не пришли);
   *  - payers — сколько разных клиентов заплатили в ym по направлению (как
   *    «Оплатили» в «Игре»);
   *  - smmRenewal — SMM-клиенты, плативших в прошлом месяце, и сколько из них
   *    осталось: заплатили в ym или по-прежнему в работе (как «Удержание
   *    SMM-клиентов» в «Компасе»).
   * Текущий месяц в окне нужен всегда: его оплаты закрывают прогноз
   * «Планирования», без них «Просрочено» показало бы лишнее.
   */
  async schemesMoney(ym: string): Promise<FinanceSchemesMoney> {
    if (!YM_RE.test(String(ym || ''))) throw new BadRequestException('Месяц — в виде ГГГГ-ММ');
    const { from, to } = monthRange(ym);
    const today = todayISO();
    const cur = currentYm();
    const prevYm = shiftYm(ym, -1);
    const winFrom = [monthRange(prevYm).from, monthRange(shiftYm(cur, -1)).from].sort()[0];
    const winTo = [to, monthRange(cur).to].sort()[1];
    const [m, txRaw, plannedRaw] = await Promise.all([
      this.maps(),
      this.txRepo.find({ where: { date: Between(winFrom, winTo) } as any }),
      this.ppRepo.find(),
    ]);

    // Как overview: проведённые на сегодня, операции месяца — по дате.
    const allTx = this.scopeIncomeTx(this.active(txRaw), m);
    const monthTx = allTx.filter(t => t.date >= from && t.date <= to);
    const monthIncome = monthTx.filter(t => t.type === FinanceTxType.INCOME);
    const income = this.sum(monthIncome);
    const expense = this.sum(monthTx.filter(t => t.type === FinanceTxType.EXPENSE));

    // Карточки «Дохода» — тот же расчёт, что incomeDirections и «Обзор».
    const dirs = this.incomeDirectionsFrom(ym, m, plannedRaw, txRaw).map(d => ({
      direction: d.direction as string, received: d.received, expected: d.expected, plan: d.plan,
      projectCount: d.projectCount, pausedCount: d.pausedCount, pausedTariff: d.pausedTariff,
    }));

    // «Просрочено» — календарь «Планирования» на тех же входных данных, что «ждём».
    const planned = this.scopePlanned(plannedRaw, m);
    const postedTx = this.scopeIncomeTx(this.posted(txRaw), m);
    const { clients, plans, txs } = this.calendarInputs(m, planned, postedTx);
    const late: FinanceSchemesMoney['late'] = [];
    for (const c of clients) {
      for (const it of calendarPays(c, plans, txs, from, to, today)) {
        if (it.state !== 'late' || it.date > to) continue;
        late.push({ projectId: c.id, name: c.name, direction: c.direction, date: it.date, amount: r2(it.amount) });
      }
    }

    // Кто заплатил в месяце — разные клиенты по направлению.
    const payerSets = new Map<string, Set<string>>();
    for (const t of monthIncome) {
      const dir = t.projectId ? this.directionOf(t, m) : null;
      if (!dir) continue;
      const set = payerSets.get(dir) ?? new Set<string>();
      set.add(t.projectId!);
      payerSets.set(dir, set);
    }
    const payers: Record<string, number> = {};
    for (const dir of INCOME_DIRS) payers[dir] = payerSets.get(dir)?.size ?? 0;

    // Продление SMM: платили в прошлом месяце → заплатили в ym или ещё в работе.
    const prev = monthRange(prevYm);
    const prevPayers = new Set(allTx
      .filter(t => t.type === FinanceTxType.INCOME && t.projectId && t.date >= prev.from && t.date <= prev.to
        && m.proj.get(t.projectId)?.direction === 'smm')
      .map(t => t.projectId as string));
    const paidNow = new Set(monthIncome.filter(t => t.projectId).map(t => t.projectId as string));
    const kept = [...prevPayers].filter(id => paidNow.has(id) || isEarning(m.proj.get(id) ?? { archived: true })).length;

    return { ym, income, expense, dirs, late, payers, smmRenewal: { prev: prevPayers.size, kept } };
  }

  /** Первый месяц CRM с операциями (с июня 2026 — до него архив Notion). */
  private crmFirstYm(allExp: FinanceTransaction[]): string | null {
    return allExp
      .map(t => String(t.date).slice(0, 7))
      .filter(x => x >= NOTION_HISTORY_CUTOVER_YM)
      .sort()[0] ?? null;
  }

  /** Страница «Прочее»: среднее и план на 12 месяцев вперёд. */
  async otherPlan() {
    const m = await this.maps();
    const allExp = this.active(await this.txRepo.find({ where: { type: FinanceTxType.EXPENSE } as any }));
    const avg = this.otherAverage(allExp, m);
    const plans = await this.otherPlansMap();
    const start = currentYm();
    const months = Array.from({ length: 12 }, (_, i) => {
      const ym = shiftYm(start, i);
      const own = plans.get(ym);
      return { ym, amount: own ?? null, estimate: own ?? avg.amount };
    });
    return { avg: avg.amount, avgFrom: avg.from, avgTo: avg.to, avgMonths: avg.count, months };
  }

  /** Своя цифра «Прочего» на месяц; amount = null — вернуть среднее. */
  async setOtherPlan(dto: { ym: string; amount?: number | null }) {
    const ym = String(dto.ym || '');
    if (!YM_RE.test(ym)) throw new BadRequestException('Некорректный месяц');
    if (ym < currentYm()) throw new BadRequestException('План ставится на текущий и будущие месяцы');
    if (dto.amount === null || dto.amount === undefined) {
      await this.ds.query(`DELETE FROM finance_other_plans WHERE ym = $1`, [ym]);
      return { ym, amount: null };
    }
    const amount = r2(dto.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new BadRequestException('Сумма не может быть меньше нуля');
    await this.ds.query(
      `INSERT INTO finance_other_plans (ym, amount, "updatedAt") VALUES ($1, $2, now())
       ON CONFLICT (ym) DO UPDATE SET amount = EXCLUDED.amount, "updatedAt" = now()`,
      [ym, amount],
    );
    return { ym, amount };
  }

  /** Строка зарплатной ведомости одного сотрудника за месяц начисления.
   *  Вынесена из expenseDetail (08.11.2026), чтобы «Моя зарплата» считала
   *  ровно свою строку тем же кодом, а не всю ведомость ради одной.
   *  salaryTx/instMap могут быть уже урезаны до этого сотрудника: строка
   *  смотрит только на его операции и рассрочки. */
  private salaryRowOf(
    e: FinanceEmployee, ym: string,
    ctx: {
      salaryTx: FinanceTransaction[];
      instMap: Map<string, FinanceInstallment[]>;
      vacCtx: { vacations: VacationRecordLike[]; schedules: ScheduleRowLike[] };
    },
  ) {
    const { salaryTx, instMap, vacCtx } = ctx;
    const paidOf = (id: string) => r2(salaryTx.filter(t => t.employeeId === id).reduce((s, t) => s + Number(t.amount), 0));
    // Бонус НАКОПИТЕЛЬНЫЙ (выдаётся с зарплатой) — операциями «Бонус» не
    // создаётся, поэтому в «выплачено» открытого месяца их НЕ считаем.
    const paidNoBonusOf = (id: string) => r2(salaryTx.filter(t => t.employeeId === id && !isBonusTx(t)).reduce((s, t) => s + Number(t.amount), 0));
    // Аванс выдаётся сразу отдельной операцией — колонка показывает выданное.
    const advPaidOf = (id: string) => r2(salaryTx.filter(t => t.employeeId === id && isAdvanceTx(t)).reduce((s, t) => s + Number(t.amount), 0));
    // Снапшот фиксирует выплаты и корректировки месяца, но не является
    // источником оклада: старые версии могли записать туда аванс/остаток.
    // Ставку всегда берём из salaryHistory соответствующего периода.
    const snap = snapOf(e, ym);
    // История столбцов доступна и для ЗАМОРОЖЕННОГО месяца — только для
    // чтения, чтобы после выплаты можно было посмотреть, что было.
    // Аванс — реальные операции (счёт/дата); бонус/штраф/отпускные — журнал.
    const txEntries = (pred: (t: FinanceTransaction) => boolean) => salaryTx
      .filter(t => t.employeeId === e.id && pred(t))
      .map(t => ({ id: t.id, date: (t.date || '').slice(0, 10), amount: r2(Number(t.amount) || 0), accountId: t.accountId ?? null, comment: t.comment ?? null, salaryYm: t.salaryYm ?? null }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const advanceEntries = txEntries(isAdvanceTx);
    const bonusJournal = readDeductionEntries(e as any, 'bonusEntries', 'bonuses', ym);
    const fineEntries = readDeductionEntries(e as any, 'fineEntries', 'fines', ym);
    const vacationEntries = readDeductionEntries(e as any, 'vacationEntries', 'vacations', ym);
    if (snap) {
      const operationPaid = paidOf(e.id);
      const operationAdvance = advPaidOf(e.id);
      const paid = recordedSalarySnapshotPaid(snap, operationPaid, operationAdvance);
      // Старые замороженные месяцы: бонус был операцией — если журнал пуст,
      // показываем бонус-операции (для чтения истории).
      const bonusEntries = bonusJournal.length ? bonusJournal : txEntries(isBonusTx);
      const snapParts: DeductionPart[] = Object.entries(snap.installments || {})
        .map(([id, amount]) => ({
          id, amount: r2(Number(amount) || 0),
          name: instMap.get(e.id)?.find(i => i.id === id)?.name || 'Рассрочка',
        }))
        .filter(x => x.amount > 0);
      return {
        id: e.id, name: e.name, role: e.role, userId: e.userId ?? null, category: e.category ?? null,
        hireDate: e.hireDate, terminationDate: e.terminationDate,
        salaryHistory: e.salaryHistory || {},
        salary: salaryForMonth(e, ym), advance: r2(Number(snap.advance) || 0),
        bonus: r2(Number(snap.bonus) || 0), fine: r2(Number(snap.fine) || 0),
        vacation: r2(Number(snap.vacation) || 0),
        installment: snapInstallment(snap),
        installmentParts: this.installmentRowView(instMap.get(e.id), e, ym, snapParts, true),
        status: e.status, paid, toPay: 0,
        ...snapshotOverpay(snap, salaryForMonth(e, ym)),
        frozen: true, paidAt: snap.paidAt ?? null,
        advanceEntries, bonusEntries, fineEntries, vacationEntries,
      };
    }
    const paid = paidNoBonusOf(e.id); // аванс + финальная ЗП (без бонус-операций)
    const advance = advPaidOf(e.id); // уже выдано (входит в paid)
    const bonus = bonusOf(e, ym);    // НАКОПИТЕЛЬНЫЙ — прибавляется к «к выплате»
    const fine = fineOf(e, ym);      // удерживается при финальной выплате
    const vacation = vacationOf(e, ym); // отпуск/невыходы — тоже удержание
    // Рассрочка — удержание, как штраф, но не больше того, что причитается.
    const owed = Math.max(0, salaryForMonth(e, ym) + bonus - fine - vacation);
    const instParts = this.installmentDeduction(instMap.get(e.id), e, ym, owed);
    const installment = sumParts(instParts);
    return {
      id: e.id, name: e.name, role: e.role, userId: e.userId ?? null, category: e.category ?? null,
      hireDate: e.hireDate, terminationDate: e.terminationDate,
      salary: salaryForMonth(e, ym), salaryHistory: e.salaryHistory || {},
      advance, bonus, fine, vacation, status: e.status, paid,
      installment,
      installmentParts: this.installmentRowView(instMap.get(e.id), e, ym, instParts, false),
      advanceEntries,
      bonusEntries: bonusJournal,
      fineEntries,
      vacationEntries,
      // Отпуск в этом месяце: «за свой счёт» ждёт решения владельца.
      vacationHints: this.vacationHintsFor(e, ym, vacCtx, vacationEntries),
      // Обязательство месяца = оклад + выданные бонусы − штраф − отпускные;
      // аванс и бонус уже внутри «выплачено», поэтому остаток =
      // оклад − штраф − отпускные − (финальные выплаты + авансы).
      toPay: r2(Math.max(0, owed - installment - paid)),
      ...salaryOverpay(owed, installment, paid),
      frozen: false, paidAt: null,
    };
  }

  async expenseDetail(kind: string, ym: string, start?: string) {
    const { from, to } = monthRange(ym);

    if (kind === 'salary') {
      // Зарплатная таблица собирается по МЕСЯЦУ НАЧИСЛЕНИЯ (salaryYm), а не по
      // дате: выплата за июнь 10 июля попадает в июньскую таблицу.
      // Независимые чтения — разом (08.11.2026); справочники и расходы месяца
      // этой ветке не нужны — раньше грузились впустую.
      const [period, emps, salaryTx, instMap, vacCtx] = await Promise.all([
        this.salaryPeriodState(ym),
        this.empRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } }),
        this.salaryTxForMonth(ym),
        this.installmentsByEmployee(),
        this.vacationContext(from, to),
      ]);
      const activeEmps = emps.filter(e => workedInFinanceMonth(e, ym));
      const rows = activeEmps.map(e => this.salaryRowOf(e, ym, { salaryTx, instMap, vacCtx }));
      const fund = r2(rows.reduce((s, e) => s + Number(e.salary), 0));
      const advances = r2(rows.reduce((s, e) => s + Number(e.advance), 0));
      const bonuses = r2(rows.reduce((s, e) => s + Number(e.bonus), 0));
      const fines = r2(rows.reduce((s, e) => s + Number(e.fine || 0), 0));
      const vacations = r2(rows.reduce((s, e) => s + Number((e as any).vacation || 0), 0));
      const installments = r2(rows.reduce((s, e) => s + Number((e as any).installment || 0), 0));
      const paid = r2(rows.reduce((s, e) => s + Number(e.paid), 0));
      // Все выплачены → фронт автоматически показывает следующий месяц.
      const allPaid = rows.length > 0 && rows.every(r => r.frozen || r.toPay <= 0);
      return {
        kind: 'salary',
        period,
        cards: { fund, advances, bonuses, fines, vacations, installments, paid, toPay: r2(rows.reduce((s, e) => s + Number(e.toPay), 0)) },
        rows,
        allPaid,
        // Полный набор полей: модалка редактирования открывается и из этой
        // таблицы — усечённая строка затирала category/hireDate.
        fired: emps.filter(e => e.status !== 'active').map(e => ({
          id: e.id, name: e.name, role: e.role, userId: e.userId ?? null, category: e.category ?? null,
          hireDate: e.hireDate, terminationDate: e.terminationDate,
          salary: salaryForMonth(e, ym), salaryHistory: e.salaryHistory || {}, advance: advanceOf(e, ym), status: e.status,
        })),
      };
    }

    const [m, monthExpRaw] = await Promise.all([
      this.maps(),
      this.txRepo.find({ where: { date: Between(from, to), type: FinanceTxType.EXPENSE } as any }),
    ]);
    const monthExp = this.active(monthExpRaw);

    if (kind === 'subscriptions') {
      const all = await this.subRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } });
      // Подписка относится к месяцу, только пока действует: с «даты начала»
      // (первое списание) по «дату окончания». Раньше список брал все подряд,
      // и переключатель месяца ни на что не влиял: строка висела в месяцах,
      // где календарь планирования её не рисует, и всё равно попадала в
      // «Аренда + подписки / мес». Правило теперь то же, что в планировании.
      const liveInMonth = (s: FinanceSubscription) => {
        const startYm = s.dueDate ? String(s.dueDate).slice(0, 7) : null;
        const endYm = s.endDate ? String(s.endDate).slice(0, 7) : null;
        if (startYm && ym < startYm) return false;
        if (endYm && ym > endYm) return false;
        return true;
      };
      // Оплаченное за месяц показываем даже вне окна: деньги ушли, и прятать
      // строку нельзя — иначе таблица не сходится с журналом операций.
      const subs = all.filter(s => liveInMonth(s) || monthExp.some(t => t.subscriptionId === s.id));
      const rows = subs.map(s => {
        const txs = monthExp.filter(t => t.subscriptionId === s.id);
        const dates = txs.map(t => t.date).sort();
        // Отметка «оплачено без операции» за выбранный месяц (денег не двигает).
        const mark = (s.paidMarks || []).find(x => x.ym === ym) ?? null;
        return {
          id: s.id, name: s.name, kind: s.kind, amount: Number(s.amount), active: s.active,
          // dueDate/endDate нужны форме редактирования: без них модалка
          // открывалась с пустыми датами и сохранение стирало и окно
          // действия, и день оплаты.
          dueDay: s.dueDay ?? null, dueDate: s.dueDate ?? null, endDate: s.endDate ?? null,
          paidMonth: this.sum(txs), lastPaidDate: dates.length ? dates[dates.length - 1] : null,
          paidMark: mark ? mark.date : null,
        };
      });
      return {
        kind: 'subscriptions', rows,
        monthly: r2(subs.filter(s => s.active).reduce((sum, x) => sum + Number(x.amount), 0)),
        // Сколько позиций не действует в этом месяце — иначе строка просто
        // пропадает из таблицы, и непонятно, потерялась она или так надо.
        hiddenCount: all.length - subs.length,
      };
    }

    if (kind === 'debts') {
      // Только настоящие долги: кредиты и рассрочки банков — в «Рассрочках».
      // С 31.10.2026 — карточки: сколько осталось, что уже отдали, намеченные
      // транши. Помесячной таблицы больше нет.
      const debts = (await this.debtRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } })).filter(d => !isBankDebt(d));
      const allExp = this.active(await this.txRepo.find({ where: { type: FinanceTxType.EXPENSE } as any }));
      const planned = await this.ppRepo.find();
      const board = this.debtsBoard(debts, allExp, planned, ym, m);
      return { kind: 'debts', rows: board.rows, stats: board.stats };
    }

    // other
    const other = monthExp.filter(t => !['salary', 'rent_subs', 'debts', 'installments'].includes(this.groupOf(t, m) || ''));
    const total = this.sum(other);
    const map = new Map<string | null, number>();
    for (const t of other) { const k = t.categoryId ?? null; map.set(k, (map.get(k) ?? 0) + Number(t.amount)); }
    const rows = [...map.entries()].map(([categoryId, tot]) => {
      const c = categoryId ? m.cat.get(categoryId) : null;
      return {
        categoryId, name: c?.name ?? 'Без категории', icon: c?.icon ?? null, color: c?.color ?? null,
        total: r2(tot), share: total > 0 ? Math.round((tot / total) * 100) : 0,
      };
    }).sort((a, b) => b.total - a.total);
    return { kind: 'other', rows, total };
  }

  // ─── СЧЕТА и БАЛАНСЫ ─────────────────────────────────────────────
  /** allTx — уже начатая загрузка всех операций (27.11.2026): «Планирование»
   *  читает ту же таблицу целиком, второй раз за запрос её не грузим. */
  async accountsBalances(allTx?: Promise<FinanceTransaction[]>) {
    const accounts = await this.accRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } });
    const txs = this.postedAsOf(await (allTx ?? this.txRepo.find())).filter(t => t.affectsBalance !== false);
    const perAccount = accounts.map(a => {
      let income = 0, expense = 0, transferIn = 0, transferOut = 0, saving = 0, legacySaving = 0;
      for (const t of txs) {
        const amt = Number(t.amount);
        if (t.type === FinanceTxType.INCOME && t.accountId === a.id) income += amt;
        else if (t.type === FinanceTxType.EXPENSE && t.accountId === a.id) expense += amt;
        else if (isLegacySaving(t) && t.accountId === a.id) {
          saving += amt;
          legacySaving += amt;
        }
        else if (t.type === FinanceTxType.TRANSFER || t.type === FinanceTxType.SAVING) {
          if (t.fromAccountId === a.id) transferOut += amt;
          if (t.toAccountId === a.id) transferIn += amt;
          if (t.type === FinanceTxType.SAVING && t.toAccountId === a.id) saving += amt;
        }
      }
      const balance = r2(Number(a.startBalance) + income + legacySaving + transferIn - expense - transferOut);
      return {
        id: a.id, key: a.key, name: a.name, startBalance: Number(a.startBalance),
        income: r2(income), expense: r2(expense), saving: r2(saving),
        transferIn: r2(transferIn), transferOut: r2(transferOut), balance,
      };
    });
    return {
      perAccount,
      total: {
        startBalance: r2(perAccount.reduce((s, a) => s + a.startBalance, 0)),
        balance: r2(perAccount.reduce((s, a) => s + a.balance, 0)),
        income: r2(perAccount.reduce((s, a) => s + a.income, 0)),
        expense: r2(perAccount.reduce((s, a) => s + a.expense, 0)),
      },
    };
  }

  /** Остаток на счетах на конец каждого дня месяца — кривая в «Транзакциях».
   *
   *  Правила ровно те же, что у accountsBalances: только проведённые
   *  (completed) операции, affectsBalance !== false, доход и расход — по своему
   *  счёту, перевод между своими счетами итог не меняет. Поэтому последняя
   *  точка кривой совпадает с «Текущим балансом» на Планировании.
   *
   *  Здесь только ФАКТ: будущие дни — null. До перехода на CRM (июнь 2026)
   *  учёт вёлся в Notion без остатков по счетам — эти дни тоже null, чтобы не
   *  рисовать ровную линию из стартового остатка, которой на деле не было. */
  async balanceByDay(ym?: string) {
    const month = YM_RE.test(ym || '') ? (ym as string) : currentYm();
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    const today = todayISO();
    const first = `${month}-01`;
    const accounts = await this.accRepo.find();
    const ids = new Set(accounts.map(a => a.id));
    const own = (id?: string | null) => !!id && ids.has(id);
    const delta = (t: FinanceTransaction): number => {
      const amt = Number(t.amount) || 0;
      if (t.type === FinanceTxType.INCOME) return own(t.accountId) ? amt : 0;
      if (t.type === FinanceTxType.EXPENSE) return own(t.accountId) ? -amt : 0;
      if (isLegacySaving(t)) return own(t.accountId) ? amt : 0;
      if (t.type === FinanceTxType.TRANSFER || t.type === FinanceTxType.SAVING) {
        return (own(t.toAccountId) ? amt : 0) - (own(t.fromAccountId) ? amt : 0);
      }
      return 0;
    };
    const txs = (await this.txRepo.find())
      .filter(t => isPostedFinanceTransaction(t) && t.affectsBalance !== false);
    let run = accounts.reduce((sum, a) => sum + (Number(a.startBalance) || 0), 0);
    const byDate = new Map<string, number>();
    for (const t of txs) {
      const d = String(t.date || '').slice(0, 10);
      if (d < first) run += delta(t);
      else if (d.slice(0, 7) === month) byDate.set(d, (byDate.get(d) ?? 0) + delta(t));
    }
    const days: Array<{ date: string; balance: number | null }> = [];
    for (let d = 1; d <= last; d++) {
      const iso = `${month}-${String(d).padStart(2, '0')}`;
      run += byDate.get(iso) ?? 0;
      const known = iso >= NOTION_HISTORY_CUTOFF_DATE && iso <= today;
      days.push({ date: iso, balance: known ? r2(run) : null });
    }
    return { ym: month, since: NOTION_HISTORY_CUTOFF_DATE, today, days };
  }

  // ─── ФИНАНСОВОЕ ПЛАНИРОВАНИЕ ─────────────────────────────────────
  async forecast(start = currentYm(), months = 12, scenario = 'base', role?: string) {
    if (!YM_RE.test(start)) start = currentYm();
    months = Math.min(24, Math.max(3, Number(months) || 12));
    if (!['base', 'conservative', 'optimistic'].includes(scenario)) scenario = 'base';
    const yms = Array.from({ length: months }, (_, i) => shiftYm(start, i));
    // Все операции нужны и остаткам счетов, и прогнозу — читаем один раз.
    const allTxLoad = this.txRepo.find();
    let [balances, projects, employees, subscriptions, debts, plans, allTx, adjustments, categories] = await Promise.all([
      this.accountsBalances(allTxLoad), this.projRepo.find(), this.empRepo.find(), this.subRepo.find(),
      this.debtRepo.find(), this.ppRepo.find(), allTxLoad, this.forecastAdjRepo.find({ order: { createdAt: 'DESC' } }),
      this.catRepo.find(),
    ]);
    const instMap = await this.installmentsByEmployee();
    // Со-основатель не видит доход по Development с 1 августа — режем операции и планы.
    if (this.hidesDevIncome(role)) {
      const from = FinanceService.COFOUNDER_DEV_INCOME_FROM;
      const fromYm = from.slice(0, 7);
      const devIds = new Set(projects.filter(p => p.direction === 'development').map(p => p.id));
      allTx = allTx.filter(t => !(t.type === FinanceTxType.INCOME && t.projectId && devIds.has(t.projectId) && String(t.date || '') >= from));
      plans = plans.filter(p => !(p.projectId && devIds.has(p.projectId) && (p.dueDate ? String(p.dueDate) >= from : (p.ym || '') >= fromYm)));
    }
    const postedTxs = this.posted(allTx);
    const availableFrom = postedTxs.length
      ? postedTxs.reduce(
        (earliest, tx) => tx.date < earliest ? tx.date : earliest,
        postedTxs[0].date,
      ).slice(0, 7)
      : null;
    const txs = this.postedAsOf(postedTxs);
    const futureTxs = postedTxs.filter(t => t.date > todayISO());
    // Дата проведённых поступлений по id — для оплаченных заранее циклов.
    const incomeTxDate = new Map(postedTxs
      .filter(t => t.type === FinanceTxType.INCOME)
      .map(t => [t.id, String(t.date).slice(0, 10)] as [string, string]));
    const projectMap = new Map(projects.map(p => [p.id, p]));
    const employeeMap = new Map(employees.map(e => [e.id, e]));
    const subscriptionMap = new Map(subscriptions.map(s => [s.id, s]));
    const debtMap = new Map(debts.map(d => [d.id, d]));
    const categoryMap = new Map(categories.map(c => [c.id, c]));
    const accountMap = new Map(balances.perAccount.map(account => [account.id, account]));
    const incomeFactor = scenario === 'conservative' ? .75 : scenario === 'optimistic' ? 1.1 : 1;
    const expenseFactor = scenario === 'conservative' ? 1.1 : 1;
    // До июня источник истины — архив Notion с начальным остатком 0. В июне
    // CRM уже стартовала со своим startBalance, поэтому на границе делаем
    // явный reset базы. Так не выдумываем старый остаток из сегодняшнего
    // baseline и не позволяем cutover-истории менять текущие счета.
    const cashNet = (items: FinanceTransaction[]) => r2(
      this.sum(items.filter(t => t.type === FinanceTxType.INCOME))
      - this.sum(items.filter(t => t.type === FinanceTxType.EXPENSE))
      + this.sum(items.filter(isLegacySaving)),
    );
    const historical = postedTxs.filter(t => t.affectsBalance === false);
    const balanceTxs = postedTxs.filter(t => t.affectsBalance !== false);
    const historicalOpeningAt = (ym: string) =>
      cashNet(historical.filter(t => ymOf(t.date) < ym));
    const crmOpeningAt = (ym: string) => r2(
      Number(balances.total.startBalance)
      + cashNet(balanceTxs.filter(t => ymOf(t.date) < ym)),
    );
    let usingCrmBasis = start >= NOTION_HISTORY_CUTOVER_YM;
    let opening = usingCrmBasis ? crmOpeningAt(start) : historicalOpeningAt(start);
    const debtRemaining = new Map(debts.map(d => [d.id, this.debtRemaining(d, txs.filter(t => t.type === FinanceTxType.EXPENSE))]));
    const rows = yms.map(ym => {
      let balanceReset = false;
      if (!usingCrmBasis && ym >= NOTION_HISTORY_CUTOVER_YM) {
        opening = crmOpeningAt(ym);
        usingCrmBasis = true;
        balanceReset = true;
      }
      const balanceBasis = usingCrmBasis ? 'crm_cutover' : 'notion_history';
      const incomeSources: any[] = [], expenseSources: any[] = [];
      const actual = txs.filter(t => ymOf(t.date) === ym);
      const actualIncomeTx = actual.filter(t => t.type === FinanceTxType.INCOME);
      const actualExpenseTx = actual.filter(t => t.type === FinanceTxType.EXPENSE);
      const scheduled = futureTxs.filter(t => ymOf(t.date) === ym);
      const scheduledIncomeTx = scheduled.filter(t => t.type === FinanceTxType.INCOME);
      const scheduledExpenseTx = scheduled.filter(t => t.type === FinanceTxType.EXPENSE);
      const actualLegacySaving = this.sum(actual.filter(isLegacySaving));
      const scheduledLegacySaving = this.sum(scheduled.filter(isLegacySaving));
      const categoryKey = (t: FinanceTransaction) => t.categoryId ? categoryMap.get(t.categoryId)?.key ?? null : null;
      // Старые/ручные операции могли быть записаны только в категорию, без
      // ссылки на конкретного сотрудника/подписку/долг. Эти суммы тоже
      // гасят обязательства месяца, распределяясь по строкам ниже.
      let unlinkedSalaryPaid = this.sum(actualExpenseTx.filter(t => !t.employeeId && categoryKey(t) === 'salary'));
      let unlinkedSubPaid = this.sum(actualExpenseTx.filter(t => !t.subscriptionId && ['rent', 'subscription'].includes(categoryKey(t) || '')));
      let unlinkedDebtPaid = this.sum(actualExpenseTx.filter(t => !t.debtId && categoryKey(t) === 'debt'));
      for (const t of actualIncomeTx) {
        const imported = t.source === 'notion';
        incomeSources.push({
          key: `actual:${t.id}`,
          label: (t.projectId ? projectMap.get(t.projectId)?.name : null) || t.comment || 'Проведённый доход',
          amount: Number(t.amount), kind: imported ? 'Архив Notion · получено' : 'Уже получено', actual: true,
          imported, source: t.source ?? null, date: t.date,
          categoryName: t.categoryId ? categoryMap.get(t.categoryId)?.name ?? t.category ?? null : t.category ?? null,
          accountName: t.accountId ? accountMap.get(t.accountId)?.name ?? null : null,
        });
      }
      for (const t of actualExpenseTx) {
        const imported = t.source === 'notion';
        expenseSources.push({
          key: `actual:${t.id}`,
          label: (t.employeeId ? employeeMap.get(t.employeeId)?.name : null)
            || (t.subscriptionId ? subscriptionMap.get(t.subscriptionId)?.name : null)
            || (t.debtId ? debtMap.get(t.debtId)?.name : null)
            || t.comment || 'Проведённый расход',
          amount: Number(t.amount), kind: imported
            ? 'Архив Notion · оплачено'
            : t.employeeId ? 'Зарплата · оплачено' : 'Уже оплачено',
          actual: true, salary: !!t.employeeId || categoryKey(t) === 'salary',
          imported, source: t.source ?? null, date: t.date,
          categoryName: t.categoryId ? categoryMap.get(t.categoryId)?.name ?? t.category ?? null : t.category ?? null,
          accountName: t.accountId ? accountMap.get(t.accountId)?.name ?? null : null,
        });
      }
      for (const t of scheduledIncomeTx) {
        incomeSources.push({
          key: `scheduled:${t.id}`,
          label: (t.projectId ? projectMap.get(t.projectId)?.name : null)
            || t.comment || 'Запланированный доход',
          amount: Number(t.amount), kind: `Запланировано на ${t.date}`, actual: false,
        });
      }
      for (const t of scheduledExpenseTx) {
        expenseSources.push({
          key: `scheduled:${t.id}`,
          label: (t.employeeId ? employeeMap.get(t.employeeId)?.name : null)
            || (t.subscriptionId ? subscriptionMap.get(t.subscriptionId)?.name : null)
            || (t.debtId ? debtMap.get(t.debtId)?.name : null)
            || t.comment || 'Запланированный расход',
          amount: Number(t.amount), kind: `Запланировано на ${t.date}`,
          actual: false, salary: !!t.employeeId,
        });
      }
      const canProject = ym >= currentYm();
      const explicit = new Set<string>();
      for (const pp of plans.filter(p => canProject && p.ym === ym && p.status === 'expected' && p.projectId)) {
        const project = projectMap.get(pp.projectId!);
        if (!project || !isEarning(project)) continue;
        explicit.add(project.id);
        incomeSources.push({ key: `plan:${pp.id}`, label: project.name, amount: r2(Number(pp.amount) * incomeFactor), kind: 'Плановая оплата' });
      }
      for (const project of projects.filter(p => canProject && isEarning(p) && ['smm', 'maintenance'].includes(p.direction))) {
        const received = this.sum(postedTxs.filter(t =>
          t.type === FinanceTxType.INCOME
          && t.projectId === project.id
          && ymOf(t.date) === ym));
        // QA 17.12.2026: цикл ym, оплаченный заранее (план ym получен
        // операцией прошлого месяца) или вне счёта, второй раз не ждём; сумма
        // цикла — тариф месяца ym по истории проекта (оплаченные циклы — по
        // старому тарифу), а не сегодняшний.
        const paidElsewhere = receivedOutsideMonth(
          // Скидка оплаты вперёд закрывает месяц так же, как деньги (17.12.2026).
          plans.filter(pp => pp.projectId === project.id).map(pp => ({
            ym: pp.ym, status: pp.status, amount: coverOf(pp), receivedTxId: pp.receivedTxId ?? null,
          })),
          ym, incomeTxDate);
        // 18.12.2026: первый неполный месяц SMM — его сумма (cycleTariff).
        const remaining = Math.max(0, cycleTariff(project, ym) - received - paidElsewhere);
        if (!explicit.has(project.id) && remaining > 0)
          incomeSources.push({ key: `recurring:${project.id}`, label: project.name, amount: r2(remaining * incomeFactor), kind: project.direction === 'maintenance' ? 'Обслуживание' : 'Регулярный доход' });
      }
      for (const employee of employees.filter(e => canProject)) {
        // Зарплата — денежный поток следующего месяца: начисление за июль
        // выплачивается в августе. Закрытый снапшотом период уже оплачен.
        const salaryYm = shiftYm(ym, -1);
        if (!workedInFinanceMonth(employee, salaryYm)) continue;
        if (snapOf(employee, salaryYm)) continue;
        // Старые строки без salaryYm — по календарному месяцу, как в ведомости (15.11.2026).
        const empSalaryTx = postedTxs.filter(t => t.type === FinanceTxType.EXPENSE && t.employeeId === employee.id &&
          salaryYmOf(t) === salaryYm);
        // Бонус накопительный (bonusOf) — операциями не выдаётся, поэтому в
        // «выплачено» бонус-операции (если остались старые) не считаем.
        const exactPaid = this.sum(empSalaryTx.filter(t => !isBonusTx(t)));
        const owed = Math.max(0, salaryForMonth(employee, salaryYm) + bonusOf(employee, salaryYm) - fineOf(employee, salaryYm) - vacationOf(employee, salaryYm));
        const due = owed - sumParts(this.installmentDeduction(instMap.get(employee.id), employee, salaryYm, owed));
        let amount = Math.max(0, due - exactPaid);
        const covered = Math.min(amount, unlinkedSalaryPaid);
        amount -= covered;
        unlinkedSalaryPaid = r2(unlinkedSalaryPaid - covered);
        if (amount) expenseSources.push({ key: `salary:${employee.id}`, label: employee.name, amount: r2(amount * expenseFactor), kind: 'Зарплата · ожидается', salary: true });
      }
      for (const sub of subscriptions.filter(s => canProject && s.active && Number(s.amount) > 0)) {
        const markedPaid = (sub.paidMarks || []).some(x => x.ym === ym);
        const exactPaid = this.sum([...actualExpenseTx, ...scheduledExpenseTx].filter(t => t.subscriptionId === sub.id));
        let amount = markedPaid ? 0 : Math.max(0, Number(sub.amount) - exactPaid);
        const covered = Math.min(amount, unlinkedSubPaid);
        amount -= covered;
        unlinkedSubPaid = r2(unlinkedSubPaid - covered);
        if (amount) expenseSources.push({ key: `sub:${sub.id}`, label: sub.name, amount: r2(amount * expenseFactor), kind: 'Подписка / аренда' });
      }
      for (const debt of debts) {
        if (!canProject) continue;
        let remaining = debtRemaining.get(debt.id) || 0;
        if (remaining <= 0) continue;
        const scheduled = plans.filter(p => p.ym === ym && p.debtId === debt.id).reduce((s, p) => s + Number(p.amount), 0);
        const exactPaid = this.sum([...actualExpenseTx, ...scheduledExpenseTx].filter(t => t.debtId === debt.id));
        const scheduledPaid = this.sum(scheduledExpenseTx.filter(t => t.debtId === debt.id));
        if (scheduledPaid > 0) {
          // Уменьшаем ЛОКАЛЬНЫЙ remaining, а не только карту, иначе финальный
          // debtRemaining.set(remaining − amount) ниже перетирал это уменьшение
          // (использовал stale remaining) → долг переоценивался в след. месяцах.
          remaining = r2(Math.max(0, remaining - scheduledPaid));
          debtRemaining.set(debt.id, remaining);
        }
        // Настоящий долг без транша в этом месяце — платить нечего; помесячная
        // подстановка осталась только у банков.
        let dueThisMonth = Math.max(0, (scheduled || (isBankDebt(debt) ? Number(debt.monthlyPayment) || 0 : 0)) - exactPaid);
        const covered = Math.min(dueThisMonth, unlinkedDebtPaid);
        dueThisMonth -= covered;
        unlinkedDebtPaid = r2(unlinkedDebtPaid - covered);
        const amount = Math.min(remaining, dueThisMonth);
        if (amount > 0) {
          expenseSources.push({ key: `debt:${debt.id}`, label: debt.name, amount: r2(amount * expenseFactor), kind: 'Погашение долга' });
          debtRemaining.set(debt.id, r2(remaining - amount));
        }
      }
      for (const adj of adjustments.filter(a => canProject && (a.scenario === 'all' || a.scenario === scenario) &&
        a.startYm <= ym && (!a.endYm || a.endYm >= ym) && (a.recurrence === 'monthly' || a.startYm === ym))) {
        (adj.type === 'income' ? incomeSources : expenseSources).push({
          key: `adjustment:${adj.id}`, label: adj.name, amount: Number(adj.amount), kind: 'Ручная корректировка', adjustmentId: adj.id,
        });
      }
      const income = r2(incomeSources.reduce((s, x) => s + x.amount, 0));
      const expense = r2(expenseSources.reduce((s, x) => s + x.amount, 0));
      const actualIncome = this.sum(actualIncomeTx);
      const actualExpense = this.sum(actualExpenseTx);
      const plannedIncome = r2(Math.max(0, income - actualIncome));
      const plannedExpense = r2(Math.max(0, expense - actualExpense));
      const closingBalance = r2(opening + income - expense + actualLegacySaving + scheduledLegacySaving);
      const row = { ym, openingBalance: opening, income, expense, net: r2(income - expense), closingBalance,
        balanceNow: ym === currentYm() ? Number(balances.total.balance) : null,
        actualIncome, actualExpense, plannedIncome, plannedExpense,
        incomeSources, expenseSources, warning: closingBalance < 0,
        balanceBasis, balanceReset };
      opening = closingBalance;
      return row;
    });
    return { start, months, scenario, availableFrom, openingBalance: Number(balances.total.balance), rows, adjustments,
      summary: { expectedIncome: r2(rows.reduce((s, r) => s + r.income, 0)), expectedExpense: r2(rows.reduce((s, r) => s + r.expense, 0)),
        result: r2(rows.reduce((s, r) => s + r.net, 0)), endingBalance: rows.at(-1)?.closingBalance ?? opening,
        minBalance: rows.length ? Math.min(...rows.map(r => r.closingBalance)) : opening,
        cashGapYm: rows.find(r => r.closingBalance < 0)?.ym ?? null } };
  }

  listForecastAdjustments() { return this.forecastAdjRepo.find({ order: { createdAt: 'DESC' } }); }
  async createForecastAdjustment(dto: any) {
    if (!String(dto.name || '').trim()) throw new BadRequestException('Название обязательно');
    if (!['income', 'expense'].includes(dto.type)) throw new BadRequestException('Неверный тип');
    if (!YM_RE.test(dto.startYm || '')) throw new BadRequestException('Укажите месяц');
    return this.forecastAdjRepo.save(this.forecastAdjRepo.create({
      name: String(dto.name).trim(), type: dto.type, amount: Math.max(0, Number(dto.amount) || 0),
      startYm: dto.startYm, endYm: YM_RE.test(dto.endYm || '') ? dto.endYm : null,
      recurrence: dto.recurrence === 'monthly' ? 'monthly' : 'once',
      scenario: ['base', 'conservative', 'optimistic'].includes(dto.scenario) ? dto.scenario : 'all',
      note: String(dto.note || '').trim() || null,
    }));
  }
  async updateForecastAdjustment(id: string, dto: any) {
    const row = await this.forecastAdjRepo.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Корректировка не найдена');
    // Только свои поля и с теми же проверками, что при создании (15.11.2026):
    // раньше Object.assign(row, dto) принимал любые ключи (id, createdAt…).
    const d = dto && typeof dto === 'object' ? dto : {};
    if (d.name !== undefined) {
      const name = String(d.name ?? '').trim();
      if (!name) throw new BadRequestException('Название обязательно');
      row.name = name.slice(0, 160);
    }
    if (d.type !== undefined) {
      if (!['income', 'expense'].includes(d.type)) throw new BadRequestException('Неверный тип');
      row.type = d.type;
    }
    if (d.amount !== undefined) {
      const amount = Number(d.amount);
      if (!Number.isFinite(amount) || amount < 0) throw new BadRequestException('Сумма должна быть числом не меньше нуля');
      row.amount = r2(amount);
    }
    if (d.startYm !== undefined) {
      if (!YM_RE.test(String(d.startYm || ''))) throw new BadRequestException('Укажите месяц');
      row.startYm = d.startYm;
    }
    if (d.endYm !== undefined) {
      if (d.endYm && !YM_RE.test(String(d.endYm))) throw new BadRequestException('Некорректный месяц окончания');
      row.endYm = d.endYm || null;
    }
    if (row.endYm && row.endYm < row.startYm) throw new BadRequestException('Месяц окончания раньше месяца начала');
    if (d.recurrence !== undefined) {
      if (!['once', 'monthly'].includes(d.recurrence)) throw new BadRequestException('Неверная периодичность');
      row.recurrence = d.recurrence;
    }
    if (d.scenario !== undefined) {
      if (!['all', 'base', 'conservative', 'optimistic'].includes(d.scenario)) throw new BadRequestException('Неверный сценарий');
      row.scenario = d.scenario;
    }
    if (d.note !== undefined) row.note = String(d.note ?? '').trim() || null;
    return this.forecastAdjRepo.save(row);
  }
  async removeForecastAdjustment(id: string) { await this.forecastAdjRepo.delete(id); return { ok: true }; }

  // ─── ТРАНЗАКЦИИ ──────────────────────────────────────────────────
  private async decorate(txs: FinanceTransaction[], m: FinMaps) {
    return txs.map(t => {
      const cat = t.categoryId ? m.cat.get(t.categoryId) : null;
      const project = t.projectId ? m.proj.get(t.projectId) : null;
      const employee = t.employeeId ? m.emp.get(t.employeeId) : null;
      const recipient = (t as any).recipientId ? m.emp.get((t as any).recipientId) : null;
      const debt = t.debtId ? m.debt.get(t.debtId) : null;
      const subscription = t.subscriptionId ? m.sub.get(t.subscriptionId) : null;
      return {
        id: t.id, date: t.date, type: t.type, amount: Number(t.amount), status: t.status, comment: t.comment,
        createdAt: t.createdAt, updatedAt: t.updatedAt,
        createdById: t.createdById ?? null, createdByName: t.createdBy?.name ?? null,
        source: t.source ?? null, externalId: t.externalId ?? null,
        imported: t.source === 'notion',
        affectsBalance: t.affectsBalance !== false,
        legacyDescription: t.description ?? null, counterparty: t.counterparty ?? null,
        legacyProject: t.project ?? null, paymentMethod: t.paymentMethod ?? null,
        salaryYm: t.salaryYm ?? null,
        categoryId: t.categoryId, categoryName: cat?.name ?? (t.category ?? null),
        categoryIcon: cat?.icon ?? null, categoryColor: cat?.color ?? null,
        group: this.groupOf(t, m),
        projectId: t.projectId, projectName: project?.name ?? null,
        projectDirection: project?.direction ?? null, projectTariff: project ? Number(project.tariff) : null,
        employeeId: t.employeeId, employeeName: employee?.name ?? null,
        employeeRole: employee?.role ?? null, employeeCategory: employee?.category ?? null,
        recipientId: (t as any).recipientId ?? null, recipientName: recipient?.name ?? null,
        debtId: t.debtId, debtName: debt?.name ?? null,
        debtCounterparty: debt?.counterparty ?? null,
        subscriptionId: t.subscriptionId, subscriptionName: subscription?.name ?? null,
        subscriptionKind: subscription?.kind ?? null,
        accountId: t.accountId, accountName: t.accountId ? m.acc.get(t.accountId)?.name ?? null : null,
        fromAccountId: t.fromAccountId, fromAccountName: t.fromAccountId ? m.acc.get(t.fromAccountId)?.name ?? null : null,
        toAccountId: t.toAccountId, toAccountName: t.toAccountId ? m.acc.get(t.toAccountId)?.name ?? null : null,
      };
    });
  }

  async listTransactions(f: {
    type?: string;
    search?: string;
    from?: string;
    to?: string;
    status?: string;
    projectId?: string;
    viewerRole?: string;
    page?: number;
    pageSize?: number;
  } = {}) {
    const m = await this.maps();
    // От автора операции нужно только имя (27.11.2026): экраны финансов
    // просят до 1000 операций разом, и к каждой ехала вся карточка сотрудника.
    const qb = this.txRepo.createQueryBuilder('t')
      .leftJoin('t.createdBy', 'createdBy')
      .addSelect(['createdBy.id', 'createdBy.name']);
    if (f.status === 'cancelled') {
      qb.where(`COALESCE(t.status,'completed') = 'cancelled'`);
    } else if (f.status === 'all') {
      qb.where('1 = 1');
    } else {
      qb.where(`COALESCE(t.status,'completed') <> 'cancelled'`);
    }
    if (f.type) qb.andWhere('t.type = :type', { type: f.type });
    if (f.projectId) qb.andWhere('t."projectId" = :pid', { pid: f.projectId });
    // Дату границы подрезаем до последнего дня её месяца: «2026-09-31» такого
    // дня не существует, и Postgres отвергал ВЕСЬ запрос, а не одну границу.
    // Экран планирования из-за этого терял разовые операции месяца целиком.
    const safeDay = (d?: string): string | undefined => {
      if (!d) return undefined;
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d));
      if (!m) return undefined;
      const [, y, mo, day] = m;
      if (Number(mo) < 1 || Number(mo) > 12) return undefined;
      const last = new Date(Number(y), Number(mo), 0).getDate();
      const dd = Math.min(Math.max(Number(day) || 1, 1), last);
      return `${y}-${mo}-${String(dd).padStart(2, '0')}`;
    };
    const from = safeDay(f.from);
    const to = safeDay(f.to);
    if (from) qb.andWhere('t.date >= :from', { from });
    if (to) qb.andWhere('t.date <= :to', { to });
    if (f.search) qb.andWhere('(t.comment ILIKE :s OR t.category ILIKE :s)', { s: `%${f.search}%` });
    // Уволенный со-основатель не видит операции дохода по Development с 1 августа.
    if (this.hidesDevIncome(f.viewerRole)) {
      const devIds = [...m.proj.values()].filter((p: any) => p.direction === 'development').map((p: any) => p.id);
      if (devIds.length) {
        qb.andWhere('NOT (t.type = :cofInc AND t."projectId" IN (:...cofDev) AND t.date >= :cofFrom)',
          { cofInc: FinanceTxType.INCOME, cofDev: devIds, cofFrom: FinanceService.COFOUNDER_DEV_INCOME_FROM });
      }
    }
    qb.orderBy('t.date', 'DESC').addOrderBy('t.createdAt', 'DESC');

    const page = Math.max(1, f.page ?? 1);
    const pageSize = Math.min(100000, Math.max(1, f.pageSize ?? 100));
    const total = await qb.getCount();
    const items = await qb.skip((page - 1) * pageSize).take(pageSize).getMany();
    return { items: await this.decorate(items, m), total, page, pageSize };
  }

  /** Создать операцию любого типа из модалки «+ Операция». */
  async createOperation(dto: any, createdById?: string) {
    const amount = Number(dto.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const type = dto.type as FinanceTxType;
    if (![FinanceTxType.INCOME, FinanceTxType.EXPENSE, FinanceTxType.TRANSFER, FinanceTxType.SAVING].includes(type))
      throw new BadRequestException('Неизвестный тип операции');
    const date = dto.date || todayISO();

    const base: Partial<FinanceTransaction> = {
      type, amount, date, comment: dto.comment ?? null, createdById,
      status: FinanceTxStatus.COMPLETED,
      source: null, externalId: null, affectsBalance: true,
    };

    if (type === FinanceTxType.TRANSFER || type === FinanceTxType.SAVING) {
      if (!dto.fromAccountId || !dto.toAccountId) throw new BadRequestException('Укажите счёт списания и зачисления');
      if (dto.fromAccountId === dto.toAccountId) throw new BadRequestException('Счета перевода должны отличаться');
      base.fromAccountId = dto.fromAccountId;
      base.toAccountId = dto.toAccountId;
      if (type === FinanceTxType.SAVING) {
        base.categoryId = dto.categoryId ?? null;
        if (dto.categoryId) base.category = (await this.catRepo.findOne({ where: { id: dto.categoryId } }))?.name ?? null;
      }
    } else {
      if (!dto.accountId) throw new BadRequestException('Укажите счёт');
      base.accountId = dto.accountId;
      base.categoryId = dto.categoryId ?? null;
      if (dto.categoryId) base.category = (await this.catRepo.findOne({ where: { id: dto.categoryId } }))?.name ?? null;
      // Проект — и для дохода, и для обычного расхода (чтобы видеть траты по
      // проекту внутри него). Для ЗП/долга фронт проект не шлёт.
      if (type === FinanceTxType.INCOME || type === FinanceTxType.EXPENSE) {
        base.projectId = dto.projectId ?? null;
        // Кому выдано / от кого получено (сотрудник) — ИНФОРМАЦИОННО, не зарплата.
        base.recipientId = dto.recipientId ?? null;
      }
      if (type === FinanceTxType.EXPENSE) {
        base.employeeId = dto.employeeId ?? null;
        base.debtId = dto.debtId ?? null;
        base.subscriptionId = dto.subscriptionId ?? null;
        const links = [base.employeeId, base.debtId, base.subscriptionId].filter(Boolean);
        if (links.length > 1) {
          throw new BadRequestException('Расход можно привязать только к одному обязательству');
        }
        // Платёж банку — только в «Рассрочках» (14.11.2026): там он закрывает
        // платёж по графику. Из журнала он уменьшал остаток, а платёж месяца
        // оставался «не оплачен» — и его оплачивали второй раз.
        if (base.debtId && isBankDebt(await this.debtRepo.findOne({ where: { id: base.debtId } }))) {
          throw new BadRequestException('Платёж банку отмечается в «Рассрочках» — там он закроет платёж по графику');
        }
        // Месяц начисления ЗП: явный из формы, иначе — по правилу «10-е → 10-е»
        // (зарплатный период даты), а не по календарному месяцу.
        if (base.employeeId) {
          base.salaryYm = (typeof dto.salaryYm === 'string' && YM_RE.test(dto.salaryYm))
            ? dto.salaryYm : salaryPeriodForDate(date);
          await this.assertPayrollPeriodOpen(base.salaryYm);
          const employee = await this.empRepo.findOne({ where: { id: base.employeeId } });
          if (employee && snapOf(employee, base.salaryYm)) {
            throw new BadRequestException(
              `Зарплата сотрудника за ${base.salaryYm} уже выплачена и зафиксирована. Сначала откройте его месяц для правок в зарплатной ведомости`,
            );
          }
        }
      }
    }
    for (const accId of [base.accountId, base.fromAccountId, base.toAccountId]) await this.assertAccountUsable(accId);
    // QA 17.12.2026: антидубль для операций, закрывающих обязательство
    // (выплата ЗП, долг, подписка, оплата проекта). Двойной клик, повтор сети
    // или повтор после 502 во время выкладки записывали выплату дважды.
    // Проверка и запись — в одной транзакции под advisory-блокировкой по
    // «подписи» операции: два одновременных запроса не проскочат проверку оба.
    // Обычный расход без привязки не трогаем — две одинаковые поездки на такси
    // за минуту бывают на самом деле.
    const guarded = (type === FinanceTxType.EXPENSE || type === FinanceTxType.INCOME)
      && !!(base.employeeId || base.debtId || base.subscriptionId || base.projectId);
    const saved = guarded
      ? await this.ds.transaction(async (em) => {
          const sig = operationSignature(base);
          await em.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [sig.key]);
          const dup: Array<{ id: string }> = await em.query(
            `SELECT id FROM finance_transactions
              WHERE type = $1
                AND COALESCE(status, 'completed') = 'completed'
                AND amount = $2::numeric
                AND date = $3::date
                AND "accountId" IS NOT DISTINCT FROM $4::uuid
                AND "employeeId" IS NOT DISTINCT FROM $5::uuid
                AND "debtId" IS NOT DISTINCT FROM $6::uuid
                AND "subscriptionId" IS NOT DISTINCT FROM $7::uuid
                AND "projectId" IS NOT DISTINCT FROM $8::uuid
                AND "salaryYm" IS NOT DISTINCT FROM $9::varchar
                AND "categoryId" IS NOT DISTINCT FROM $10::uuid
                AND COALESCE(comment, '') = $11
                AND "createdAt" > now() - interval '60 seconds'
              LIMIT 1`,
            sig.params,
          );
          if (dup?.length) throw new BadRequestException(DUPLICATE_OPERATION);
          const repo = em.getRepository(FinanceTransaction);
          return repo.save(repo.create(base));
        })
      : await this.txRepo.save(this.txRepo.create(base));
    await this.syncSmmPartLink(saved.id);
    // Отдали долг через журнал — как «Отдать»: оплата видна в плане и
    // закрывает ближайшие транши.
    if (saved.type === FinanceTxType.EXPENSE && saved.debtId) {
      await this.syncDebtPaymentLink(saved.id, { consume: Number(saved.amount) });
    }
    // Выплата ЗП: если остаток месяца НАЧИСЛЕНИЯ закрыт — фиксируем снапшот
    // (месяц замораживается, будущие правки бонусов/авансов его не меняют).
    if (saved.type === FinanceTxType.EXPENSE && saved.employeeId) {
      await this.refreshSalarySnapshot(saved.employeeId, saved.salaryYm ?? ymOf(saved.date));
    }
    return saved;
  }

  /** Счёт новой операции существует и не в архиве (15.11.2026): архивный
   *  счёт скрыт из остатков — проведённые на него деньги пропадали из
   *  балансов, а несуществующий давал 500 вместо понятной ошибки. */
  private async assertAccountUsable(id: string | null | undefined, em?: EntityManager): Promise<void> {
    if (!id) return;
    const repo = em ? em.getRepository(FinanceAccount) : this.accRepo;
    const a = await repo.findOne({ where: { id } });
    if (!a || a.archived) throw new BadRequestException('Счёт не найден или в архиве');
  }

  /** Платёж по рассрочке сотрудника и платёж банку (11.12.2026): их сумма и
   *  дата записаны ещё и в рассрочке (payments[] с разбивкой по месяцам) или
   *  в графике банка (полученная плановая оплата). Правка только операции
   *  разводила их — рассрочка и график показывали старую сумму. Поэтому
   *  сумму, дату, тип и долг здесь не меняем; комментарий, счёт и категорию
   *  — можно. Покупка в рассрочку (purchaseTxId) — обычный расход: её сумма
   *  нигде больше не хранится, править можно. */
  private async assertLinkedMoneyUnchanged(t: FinanceTransaction, dto: any): Promise<void> {
    const amountChanged = dto.amount != null && Math.abs(Number(dto.amount) - Number(t.amount)) > 0.005;
    const dateChanged = dto.date !== undefined && String(dto.date ?? '').slice(0, 10) !== String(t.date ?? '').slice(0, 10);
    const typeChanged = dto.type !== undefined && dto.type !== t.type;
    const debtChanged = dto.debtId !== undefined && (dto.debtId || null) !== (t.debtId || null);
    if (!amountChanged && !dateChanged && !typeChanged && !debtChanged) return;
    if (this.instRepo) {
      const rows: Array<{ id: string }> = await this.instRepo.query(
        `SELECT id FROM finance_installments WHERE COALESCE(payments, '[]'::jsonb) @> $1::jsonb LIMIT 1`,
        [JSON.stringify([{ txId: t.id }])],
      );
      if (rows?.length) throw new BadRequestException(LINKED_INSTALLMENT_EDIT);
    }
    if (t.debtId && isBankDebt(await this.debtRepo.findOne({ where: { id: t.debtId } }))) {
      throw new BadRequestException(LINKED_BANK_EDIT);
    }
    // Перенести обычный расход на банк тоже нельзя — как и создать (createOperation).
    if (debtChanged && dto.debtId && isBankDebt(await this.debtRepo.findOne({ where: { id: dto.debtId } }))) {
      throw new BadRequestException('Платёж банку отмечается в «Рассрочках» — там он закроет платёж по графику');
    }
  }

  /** Пересчитать снапшот выплаченного месяца сотрудника: закрыт остаток —
   *  фиксируем (или обновляем paid); выплату откатили — размораживаем. */
  private async refreshSalarySnapshot(employeeId: string, ym: string) {
    // Строка сотрудника под блокировкой (15.11.2026): снапшоты, штрафы,
    // бонусы — jsonb одной строки; без блокировки параллельная правка
    // (штраф, другая выплата) затиралась сохранением всей строки.
    await this.ds.transaction(async (em) => {
      const repo = em.getRepository(FinanceEmployee);
      const e = await repo.findOne({ where: { id: employeeId }, lock: { mode: 'pessimistic_write' } });
      if (!e) return;
      // Операции месяца НАЧИСЛЕНИЯ (по salaryYm, с fallback на дату для старых).
      const monthExp = await this.salaryTxForMonth(ym, employeeId, em);
      // Бонус накопительный (выдаётся с зарплатой) — бонус-операции в «выплачено»
      // не считаем; сумма бонуса берётся из журнала (bonusOf).
      const paid = r2(monthExp.filter(t => !isBonusTx(t)).reduce((s, t) => s + Number(t.amount), 0));
      const advance = r2(monthExp.filter(isAdvanceTx).reduce((s, t) => s + Number(t.amount), 0));
      const snap = snapOf(e, ym);
      // Оклад не восстанавливаем из старого снапшота: его единственный источник
      // — установленная ставка salaryHistory за расчётный месяц.
      const salary = salaryForMonth(e, ym);
      const bonus = snap ? r2(Number(snap.bonus) || 0) : bonusOf(e, ym);
      const fine = snap ? r2(Number(snap.fine) || 0) : fineOf(e, ym);
      const vacation = snap ? r2(Number(snap.vacation) || 0) : vacationOf(e, ym);
      // Аванс/бонус уже выданы операциями (входят в paid): обязательство =
      // оклад + бонусы − штраф − отпускные − рассрочка.
      const owed = Math.max(0, salary + bonus - fine - vacation);
      const insts = this.instRepo
        ? await em.getRepository(FinanceInstallment).find({ where: { employeeId: e.id }, order: { createdAt: 'ASC' } })
        : [];
      const plannedParts = snap ? [] : this.installmentDeduction(insts, e, ym, owed);
      const plannedInstallment = snap ? snapInstallment(snap) : sumParts(plannedParts);
      const due = r2(owed - plannedInstallment);
      const map = { ...(e.salarySnapshots || {}) };
      if (due > 0 && paid >= due - 0.005) {
        // В снимок — сколько удержали НА САМОМ ДЕЛЕ (15.11.2026): при переплате
        // выдали больше «к выплате», и рассрочки удержано меньше — не больше
        // того, что осталось от причитающегося после выплат.
        const instSnap = snap
          ? { installment: snapInstallment(snap), installments: snap.installments }
          : this.installmentSnapshot(capParts(plannedParts, Math.max(0, r2(owed - paid))));
        map[ym] = {
          salary, bonus, advance, fine, vacation, paid,
          ...(instSnap.installment ? instSnap : {}),
          ...plannedInstallmentSnap(
            snap ? Number(snap.installmentPlanned) || 0 : plannedInstallment, instSnap.installment,
          ),
          paidAt: snap?.paidAt || todayISO(),
          paidIncludesAdvance: true,
        };
      } else {
        delete map[ym];
      }
      e.salarySnapshots = Object.keys(map).length ? map : null;
      await repo.save(e);
    });
  }

  async updateTransaction(id: string, dto: any) {
    const t = await this.txRepo.findOne({ where: { id } });
    if (!t) throw new NotFoundException('Операция не найдена');
    if (t.source || t.externalId || t.affectsBalance === false) {
      throw new BadRequestException('Историческую импортированную операцию нельзя изменить вручную');
    }
    if (t.status === FinanceTxStatus.CANCELLED) {
      throw new BadRequestException('Отменённую операцию нельзя изменять');
    }
    if (dto.amount != null) {
      const a = Number(dto.amount);
      if (!Number.isFinite(a) || a <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    }
    await this.assertLinkedMoneyUnchanged(t, dto);
    const patch: any = {};
    for (const k of ['amount', 'date', 'comment', 'categoryId', 'accountId', 'fromAccountId', 'toAccountId', 'projectId', 'employeeId', 'recipientId', 'debtId', 'subscriptionId', 'type', 'salaryYm']) {
      if (dto[k] !== undefined) patch[k] = dto[k];
    }
    // Смена типа чистит неприменимые поля (§5.11): перевод/накопление используют
    // from/to; income/expense — один accountId. Иначе после
    // transfer→income остаются старые from/to и операция выпадает из балансов.
    if (patch.type !== undefined && patch.type !== t.type) {
      if (patch.type === FinanceTxType.TRANSFER || patch.type === FinanceTxType.SAVING) {
        patch.accountId = patch.accountId ?? null;
        if (patch.type === FinanceTxType.TRANSFER) patch.categoryId = patch.categoryId ?? null;
        patch.projectId = null; patch.employeeId = null; patch.debtId = null; patch.subscriptionId = null; patch.salaryYm = null;
      } else {
        patch.fromAccountId = null; patch.toAccountId = null;
        if (patch.type !== FinanceTxType.INCOME) patch.projectId = patch.projectId ?? null;
        if (patch.type !== FinanceTxType.EXPENSE) { patch.employeeId = null; patch.debtId = null; patch.subscriptionId = null; patch.salaryYm = null; }
      }
    }
    // salaryYm имеет смысл только для expense с сотрудником (зеркально
    // createOperation): не пишем «мёртвый» salaryYm и чистим его при снятии
    // сотрудника у расхода. 'employeeId' in patch — снятие (employeeId=null)
    // чистит, а обычная правка ЗП (employeeId не прислан) сохраняет.
    const effType = patch.type ?? t.type;
    const effEmp = 'employeeId' in patch ? patch.employeeId : t.employeeId;
    if (effType !== FinanceTxType.EXPENSE || !effEmp) patch.salaryYm = null;
    if (patch.categoryId !== undefined) patch.category = patch.categoryId ? (await this.catRepo.findOne({ where: { id: patch.categoryId } }))?.name ?? null : null;
    const next: any = { ...t, ...patch };
    if (next.type === FinanceTxType.TRANSFER || next.type === FinanceTxType.SAVING) {
      // Старую одиночную запись накопления разрешаем править, не меняя её
      // финансовый смысл. При выборе двух счетов UI мигрирует её в перевод.
      const preservedLegacySaving = t.type === FinanceTxType.SAVING
        && isLegacySaving(t)
        && next.type === FinanceTxType.SAVING
        && isLegacySaving(next);
      if (!preservedLegacySaving) {
        if (!next.fromAccountId || !next.toAccountId) throw new BadRequestException('Укажите счёт списания и зачисления');
        if (next.fromAccountId === next.toAccountId) throw new BadRequestException('Счета должны отличаться');
      }
    } else if (!next.accountId) {
      throw new BadRequestException('Укажите счёт');
    }
    if (next.type === FinanceTxType.EXPENSE
      && [next.employeeId, next.debtId, next.subscriptionId].filter(Boolean).length > 1) {
      throw new BadRequestException('Расход можно привязать только к одному обязательству');
    }
    // Нельзя обойти блокировку закрытого периода через журнал: защищаем как
    // исходный зарплатный период, так и новый при переносе операции.
    // Месяц начисления — тем же правилом, каким операцию считает ведомость
    // (salaryYmOf: старые строки без salaryYm — по календарному месяцу),
    // иначе проверялся один месяц, а пересчитывался другой (15.11.2026).
    const salaryPeriods = new Set<string>();
    if (t.employeeId) salaryPeriods.add(salaryYmOf(t));
    if (next.employeeId) salaryPeriods.add(salaryYmOf(next));
    for (const ym of salaryPeriods) await this.assertPayrollPeriodOpen(ym);
    // Помимо глобального периода уважаем per-employee заморозку (снапшот
    // выплаченного месяца): править зарплатную операцию замороженного месяца
    // нельзя — иначе через журнал операций можно молча изменить «неизменяемые»
    // данные. Снапшот создаётся при полной выплате даже при открытом периоде.
    const frozenChecks: Array<[string, string]> = [];
    if (t.employeeId) frozenChecks.push([t.employeeId, salaryYmOf(t)]);
    if (next.employeeId) frozenChecks.push([next.employeeId, salaryYmOf(next)]);
    for (const [empId, ym] of frozenChecks) {
      const emp = await this.empRepo.findOne({ where: { id: empId } });
      if (emp && snapOf(emp, ym)) throw new BadRequestException('Месяц у сотрудника уже выплачен и зафиксирован — операцию нельзя изменить. Сначала откройте его месяц для правок в зарплатной ведомости');
    }
    // Перенос операции на другой счёт — только на рабочий; старую операцию
    // на архивном счёте править можно, пока счёт не меняют.
    for (const k of ['accountId', 'fromAccountId', 'toAccountId'] as const) {
      if (patch[k] && patch[k] !== (t as any)[k]) await this.assertAccountUsable(patch[k]);
    }
    await this.txRepo.update(id, patch);
    await this.syncSmmPartLink(id, t.date);
    if (t.debtId || patch.debtId) await this.syncDebtPaymentLink(id, { prevDebtId: t.debtId });
    // Правка выплаты ЗП (сумма/дата/сотрудник) — пересчитать снапшоты
    // затронутых месяцев: и старого сотрудника/месяца, и нового.
    const after = await this.txRepo.findOne({ where: { id } });
    const touched = new Set<string>();
    if (t.employeeId) touched.add(`${t.employeeId}:${t.salaryYm ?? ymOf(t.date)}`);
    if (after?.employeeId) touched.add(`${after.employeeId}:${after.salaryYm ?? ymOf(after.date)}`);
    for (const key of touched) {
      const [empId, ym] = key.split(':');
      await this.refreshSalarySnapshot(empId, ym);
    }
    return after;
  }

  async removeTransaction(id: string) {
    const { tx, projectId } = await this.ds.transaction(async em => {
      const txRepo = em.getRepository(FinanceTransaction);
      const ppRepo = em.getRepository(FinancePlannedPayment);
      const tx = await txRepo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tx) throw new NotFoundException('Операция не найдена');
      if (tx.source || tx.externalId || tx.affectsBalance === false) {
        throw new BadRequestException('Историческую импортированную операцию нельзя отменить вручную');
      }
      if (tx.employeeId) {
        await this.assertPayrollPeriodOpen(tx.salaryYm ?? ymOf(tx.date), em);
      }
      // Идемпотентно восстанавливаем связанные планы даже после сбоя старой
      // неатомарной версии отмены.
      const linked = await ppRepo.find({ where: { receivedTxId: id } });
      // Оплата вперёд (17.12.2026): первый месяц снова ждёт оплату по тарифу,
      // остальные месяцы группы удаляются.
      // Обычные планы отбираем ДО отмены группы: вернувшийся в «ждём» первый
      // месяц уже не prepay и второй раз обрабатываться не должен.
      const plain = linked.filter(x => !x.prepay);
      if (plain.length < linked.length) await this.undoPrepayGroup(em, id);
      for (const p of plain) {
        if (p.auto) await ppRepo.delete(p.id);
        else {
          p.status = 'expected';
          p.receivedTxId = null;
          await ppRepo.save(p);
        }
      }
      if (tx.status !== FinanceTxStatus.CANCELLED) {
        // Ledger не удаляем: отменённая проводка остаётся доступной для аудита,
        // но исключается из факта и балансов.
        tx.status = FinanceTxStatus.CANCELLED;
        await txRepo.save(tx);
      }
      // Платёж по рассрочке ссылается на свою операцию (payments[].txId), а
      // покупка — через purchaseTxId (15.11.2026). Отменили операцию в
      // журнале — платёж уходит из рассрочки в той же транзакции; иначе она
      // так и оставалась «погашенной» без денег на счёте.
      if (this.instRepo) {
        const instRepo = em.getRepository(FinanceInstallment);
        const instRows: Array<{ id: string }> = await em.query(
          `SELECT id FROM finance_installments
            WHERE "purchaseTxId" = $1
               OR COALESCE(payments, '[]'::jsonb) @> $2::jsonb
            FOR UPDATE`,
          [id, JSON.stringify([{ txId: id }])],
        );
        for (const row of instRows || []) {
          const inst = await instRepo.findOne({ where: { id: row.id } });
          if (!inst) continue;
          const payments = (inst.payments || []).filter(p => p.txId !== id);
          inst.payments = payments.length ? payments : null;
          if (inst.purchaseTxId === id) inst.purchaseTxId = null;
          await instRepo.save(inst);
        }
      }
      return {
        tx,
        projectId: tx.projectId ?? linked.find(x => x.projectId)?.projectId ?? null,
      };
    });
    if (tx.employeeId) await this.refreshSalarySnapshot(tx.employeeId, tx.salaryYm ?? ymOf(tx.date));
    if (projectId) await this.resyncSmmAfterUndo(projectId);
    return { ok: true, cancelled: true };
  }

  /** Синхронизирует авто-плановую оплату SMM (часть 1/2) с операцией журнала,
   *  чтобы она отображалась в таблице SMM (категория smm1/smm2 + проект). */
  private async syncSmmPartLink(txId: string, prevDate?: string | null) {
    const tx = await this.txRepo.findOne({ where: { id: txId } });
    // Операция оплаты вперёд (17.12.2026): на неё ссылаются несколько
    // месяцев — правка суммы делит её заново, второй план не создаём.
    const prepayGroup = ((await this.ppRepo.find({ where: { receivedTxId: txId } })) || []).filter(x => x.prepay);
    if (prepayGroup.length) {
      await this.resplitPrepay(prepayGroup, tx);
      return;
    }
    const existing = await this.ppRepo.findOne({ where: { auto: true, receivedTxId: txId } });
    // Оплата уже связана с плановой через «Получено»/«Оплатить» (14.11.2026):
    // второй план на ту же операцию не создаём (смена категории на «SMM
    // часть 1» задваивала оплату цикла), а сумму плана держим равной
    // операции — правка суммы в журнале раньше не меняла таблицу SMM.
    const manual = await this.ppRepo.findOne({ where: { auto: false, receivedTxId: txId } });
    if (manual?.projectId) {
      if (existing) await this.ppRepo.delete(existing.id);
      if (tx && isPostedFinanceTransaction(tx) && tx.type === FinanceTxType.INCOME
        && Math.abs(Number(manual.amount) - Number(tx.amount)) > 0.005 && Number(tx.amount) > 0) {
        manual.amount = r2(Number(tx.amount));
        await this.ppRepo.save(manual);
      }
      await this.ensureSmmFollowUps(manual.projectId);
      return;
    }
    const key = tx?.categoryId ? (await this.catRepo.findOne({ where: { id: tx.categoryId } }))?.key ?? null : null;
    const partNo = key === 'smm2' ? 2 : key === 'smm1' ? 1 : null;
    const shouldExist = !!(tx
      && isPostedFinanceTransaction(tx)
      && tx.type === FinanceTxType.INCOME
      && tx.projectId
      && partNo);

    if (shouldExist && tx && partNo) {
      const data = {
        projectId: tx.projectId, ym: tx.date.slice(0, 7), partNo, amount: Number(tx.amount),
        status: 'received' as const, receivedTxId: txId, auto: true,
      };
      if (existing) {
        // Месяц даты оплаты не сменился — цикл, к которому её отнесли при
        // создании, сохраняем (15.11.2026): правка суммы или комментария не
        // должна переносить оплату части 2 из её цикла в месяц даты.
        const keepYm = !!prevDate && prevDate.slice(0, 7) === data.ym;
        await this.ppRepo.update(existing.id, keepYm ? { ...data, ym: existing.ym } : data);
      } else {
        // Новая оплата из журнала закрывает ожидаемые планы своего цикла на
        // свою сумму (15.11.2026): раньше рядом с полученной оставалась
        // ожидаемая — фантомная «просрочка» и ежедневные напоминания.
        const projectId = tx.projectId as string;
        await this.ds.transaction(async (em) => {
          await em.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [`fin-smm:${projectId}`]);
          const repo = em.getRepository(FinancePlannedPayment);
          const project = await em.getRepository(FinanceProject).findOne({ where: { id: projectId } });
          const isSmm = project?.direction === 'smm';
          const ym = isSmm ? await this.smmPaymentCycleYm(repo, projectId, tx.date, partNo) : data.ym;
          await repo.save(repo.create({ ...data, ym }));
          if (isSmm) await this.consumeSmmExpected(repo, projectId, ym, partNo, Number(tx.amount));
        });
      }
      await this.ensureSmmFollowUps(tx.projectId);
    } else if (existing) {
      await this.ppRepo.delete(existing.id);
    }
  }

  /** Состояние SMM-цикла проекта (см. SmmCycleState). Нет колонки или
   *  строки — пустое: правила работают как до 15.11.2026. Колонку читаем
   *  через to_jsonb(строки): на старой схеме без неё запрос не падает, и
   *  его можно звать внутри транзакции — после её блокировки. */
  private async smmCycleState(projectId: string, em?: EntityManager): Promise<SmmCycleState> {
    try {
      const runner: { query(sql: string, params?: any[]): Promise<any> } = em ?? this.ds;
      const rows: Array<{ s: any }> = await runner.query(
        `SELECT to_jsonb(fp)->'smmCycle' AS s FROM finance_projects fp WHERE fp.id = $1`, [projectId]);
      const s = rows?.[0]?.s;
      return s && typeof s === 'object' && !Array.isArray(s) ? (s as SmmCycleState) : {};
    } catch {
      return {};
    }
  }

  /** Дописать запись в список состояния цикла одним UPDATE — без чтения и
   *  перезаписи всей строки, параллельные правки не теряются (15.11.2026). */
  private async pushSmmCycleMark(
    projectId: string, key: 'pauses' | 'dismissed',
    item: { from: string; days: number } | { ym: string; kind: 'next' | 'rest'; received?: number },
  ): Promise<void> {
    try {
      await this.ds.query(
        `UPDATE finance_projects
            SET "smmCycle" = jsonb_set(COALESCE("smmCycle", '{}'::jsonb), '{${key}}',
                  COALESCE("smmCycle"->'${key}', '[]'::jsonb) || $2::jsonb)
          WHERE id = $1`,
        [projectId, JSON.stringify([item])],
      );
    } catch (e: any) {
      this.logger.warn(`smm cycle mark (${key}) not saved: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  /** Запомнить день правки даты договора (15.11.2026): оплаты до него день
   *  цикла больше не задают (см. recomputeSmmAnchor). */
  private async setSmmContractFrom(projectId: string, date: string): Promise<void> {
    try {
      await this.ds.query(
        `UPDATE finance_projects
            SET "smmCycle" = COALESCE("smmCycle", '{}'::jsonb) || jsonb_build_object('contractFrom', $2::text)
          WHERE id = $1`,
        [projectId, date],
      );
    } catch (e: any) {
      this.logger.warn(`smm contract date mark not saved: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  /** Цикл (месяц плана), к которому относится новая оплата SMM из журнала
   *  (15.11.2026). Раньше — всегда месяц даты оплаты, но срок плана бывает
   *  в следующем месяце: часть 2 (+15 дней) и сдвиг паузы переносят его
   *  туда. Оплата тогда попадала в «пустой» месяц, а план цикла висел
   *  ложной просрочкой. Берём ожидаемый план своего месяца или со сроком в
   *  месяце оплаты: сначала той же части, потом самый ранний по сроку. Нет
   *  такого — месяц даты оплаты, как раньше. */
  private async smmPaymentCycleYm(
    repo: Repository<FinancePlannedPayment>, projectId: string, date: string, partNo: number,
  ): Promise<string> {
    const ym = String(date).slice(0, 7);
    const dueOf = (x: FinancePlannedPayment) => String(x.dueDate ?? `${x.ym}-01`).slice(0, 10);
    const fits = (await repo.find({ where: { projectId, status: 'expected' } as any }))
      .filter(x => x.ym === ym || dueOf(x).slice(0, 7) === ym)
      .sort((a, b) => ((a.partNo === partNo ? 0 : 1) - (b.partNo === partNo ? 0 : 1))
        || dueOf(a).localeCompare(dueOf(b))
        || String(a.ym).localeCompare(String(b.ym)));
    return fits[0]?.ym ?? ym;
  }

  /** Новая оплата из журнала закрывает ожидаемые планы своего месяца на свою
   *  сумму (15.11.2026): сначала той же части, потом остальные по сроку;
   *  последний — частично. Больше, чем пришло, не закрывает. */
  private async consumeSmmExpected(
    repo: Repository<FinancePlannedPayment>, projectId: string, ym: string, partNo: number, amount: number,
  ): Promise<void> {
    const open = (await repo.find({ where: { projectId, ym, status: 'expected' } as any }))
      .sort((a, b) => ((a.partNo === partNo ? 0 : 1) - (b.partNo === partNo ? 0 : 1))
        || String(a.dueDate ?? `${a.ym}-01`).localeCompare(String(b.dueDate ?? `${b.ym}-01`))
        || ((a.createdAt?.getTime?.() ?? 0) - (b.createdAt?.getTime?.() ?? 0)));
    let left = r2(amount);
    for (const x of open) {
      if (left <= 0.005) break;
      const a = r2(Number(x.amount));
      if (a <= left + 0.005) {
        await repo.delete(x.id);
        left = r2(left - a);
      } else {
        x.amount = r2(a - left);
        await repo.save(x);
        left = 0;
      }
    }
  }

  /** Автологика цикла оплат SMM. После получения оплаты:
   *  — если тариф цикла покрыт не полностью — создаёт ожидаемую часть 2 на
   *    остаток со сроком «дата оплаты части 1 + 15 дней»;
   *  — если цикл оплачен полностью — создаёт ожидаемый платёж следующего
   *    цикла ко дню контракта и уведомляет финансовых пользователей.
   *  Ничего не создаёт, если план на месяц/следующий месяц уже есть.
   *
   *  15.11.2026: сверки одного проекта идут строго по очереди (advisory-lock
   *  в транзакции — две оплаты подряд или оплата + сверка при старте больше
   *  не создают два одинаковых плана); сроки, выведенные из оплат,
   *  сдвигаются на паузы после этих оплат; вручную удалённые планы заново не
   *  создаются. */
  private async ensureSmmFollowUps(projectId?: string | null) {
    if (!projectId) return;
    let created: { p: FinanceProject; next: FinancePlannedPayment } | null = null;
    try {
      created = await this.ds.transaction(async (em) => {
        await em.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [`fin-smm:${projectId}`]);
        // Состояние цикла — ПОСЛЕ блокировки (15.11.2026): прочитанное до неё
        // могло не видеть паузу или удаление, записанные параллельной сверкой.
        const state = await this.smmCycleState(projectId, em);
        return this.smmFollowUpsIn(em, projectId, state);
      });
    } catch (e: any) {
      this.logger.warn(`smm follow-up skipped: ${String(e?.message || e).slice(0, 160)}`);
      // Ревью 18.12.2026: сверку зовёт и смена дня оплаты — сбой виден
      // основателю в журнале ошибок CRM, а не только в логах сервера.
      await this.reportSmmFollowUpFailure(projectId, e);
      return;
    }
    // Уведомление — после коммита: план следующего цикла уже сохранён.
    if (created) {
      try {
        await this.scheduler.notifyCycleCompleted(created.p, created.next);
      } catch (e: any) {
        this.logger.warn(`smm cycle notify failed: ${String(e?.message || e).slice(0, 160)}`);
      }
    }
  }

  /** Сбой сверки цикла SMM — в журнал ошибок CRM (ревью 18.12.2026), как
   *  reportFinanceCronFailure у кронов. Никогда не бросает. */
  private async reportSmmFollowUpFailure(projectId: string, error: unknown): Promise<void> {
    if (!this.crmErrors) return;
    const err = error as { message?: unknown; stack?: unknown } | null | undefined;
    const text = String((err && err.message) || error || 'без текста').slice(0, 300);
    try {
      await this.crmErrors.record({
        source: 'server',
        kind: 'SmmFollowUpError',
        message: `Финансы: сверка цикла SMM ${projectId} — ${text}`,
        stack: typeof err?.stack === 'string' ? err.stack : null,
        path: `finance/smm-follow-up/${projectId}`,
        method: 'SYNC',
        status: null,
      });
    } catch (e: any) {
      this.logger.warn(`crm error log for smm follow-up failed: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  /** Тело сверки ensureSmmFollowUps внутри её транзакции. Возвращает план
   *  следующего цикла, если он только что создан (для уведомления). */
  private async smmFollowUpsIn(
    em: EntityManager, projectId: string, state: SmmCycleState,
  ): Promise<{ p: FinanceProject; next: FinancePlannedPayment } | null> {
    const ppRepo = em.getRepository(FinancePlannedPayment);
    const txRepo = em.getRepository(FinanceTransaction);
    const p = await em.getRepository(FinanceProject).findOne({ where: { id: projectId } });
    const tariff = Number(p?.tariff) || 0;
    if (!p || p.direction !== 'smm' || !isEarning(p) || tariff <= 0) return null;

    const plans = await ppRepo.find({ where: { projectId } });
    const received = plans.filter(x => x.status === 'received');
    if (!received.length) return null;
    // Якорь всегда актуализируем: сюда попадают и правки транзакций
    // (syncSmmPartLink), меняющие даты/суммы уже полученных оплат.
    const coverDate = await this.recomputeSmmAnchor(p, plans, state, em);
    // Текущий цикл = месяц последней полученной оплаты.
    const yms = received.map(x => x.ym).sort();
    const lastYm = yms[yms.length - 1];
    const cycleParts = received.filter(x => x.ym === lastYm);
    // Деньги + скидка оплаты вперёд (17.12.2026): скидка — не долг клиента.
    const cycleReceived = r2(cycleParts.reduce((s, x) => s + coverOf(x), 0));
    const monthPlans = plans.filter(x => x.ym === lastYm);
    // Тариф этого цикла (02.12.2026): после смены тарифа закрытые циклы
    // считаются по старому. 18.12.2026: в первом неполном месяце — его сумма.
    const dueThisCycle = cycleTariff(p, lastYm);

    if (cycleReceived < dueThisCycle - 0.005) {
      // Срок остатка отсчитывается именно от ПЕРВОЙ фактической оплаты
      // цикла, а не от последующей доплаты или даты запуска сервера.
      const datedParts: Array<{ part: FinancePlannedPayment; date: string }> = [];
      for (const part of cycleParts) {
        const tx = part.receivedTxId
          ? await txRepo.findOne({ where: { id: part.receivedTxId } })
          : null;
        if (tx?.date) datedParts.push({ part, date: tx.date });
      }
      const preferred = datedParts.some(x => x.part.partNo === 1)
        ? datedParts.filter(x => x.part.partNo === 1)
        : datedParts;
      preferred.sort((a, b) => a.date.localeCompare(b.date)
        || ((a.part.createdAt?.getTime?.() ?? 0) - (b.part.createdAt?.getTime?.() ?? 0)));
      const baseDate = preferred[0]?.date
        || dueDateForMonth(lastYm, contractDay(p.contractDate) ?? 1);
      // Пауза после первой оплаты сдвигает и срок остатка (15.11.2026): тот
      // же сдвиг, что сделал возврат с паузы, — сверка его больше не теряет.
      const dueDate = addDays(addDays(baseDate, PART2_DUE_DAYS), pauseShiftAfter(state, baseDate));
      const remainder = r2(dueThisCycle - cycleReceived);

      // Если до частичной оплаты уже был план полной первой части, он не
      // должен блокировать остаток: превращаем его в часть 2 и уменьшаем.
      // Существующий авто-остаток также актуализируем после правки операции.
      const expected = monthPlans
        .filter(x => x.status === 'expected')
        .sort((a, b) => (a.partNo === b.partNo ? 0 : a.partNo === 2 ? -1 : 1))[0];
      if (expected) {
        expected.partNo = 2;
        expected.amount = remainder;
        // Ручной срок сохраняем как договорённость; системный план всегда
        // следует правилу «первая оплата + 15 дней».
        if (expected.auto || !expected.dueDate) expected.dueDate = dueDate;
        await ppRepo.save(expected);
      } else if (!(state.dismissed || []).some(d => d?.kind === 'rest' && d.ym === lastYm
        && Math.abs((Number(d.received) || 0) - cycleReceived) < 0.005)) {
        // Остаток, удалённый вручную при той же полученной сумме, заново не
        // создаём (15.11.2026); новая оплата цикла меняет сумму — правило
        // снова в силе.
        // Наличие уже полученной части 2 больше не блокирует следующий
        // остаток: UI показывает полученную сумму в ячейке, а остаток — в
        // блоке полной оплаты.
        await ppRepo.save(ppRepo.create({
          projectId, ym: lastYm, partNo: 2, amount: remainder,
          status: 'expected', dueDate, auto: true,
        }));
      }
      return null;
    }

    // Первый неполный месяц покрыт (18.12.2026): авто-остаток этого цикла,
    // созданный по прежнему правилу (заплатили половину тарифа — система
    // ждала вторую половину), больше не нужен. Ручные планы не трогаем.
    // Только у проектов с суммой первого месяца — у остальных как раньше.
    if (firstPeriodAmountOf(p) != null && lastYm === firstCycleYm(p)) {
      const staleRest = monthPlans.filter(x => x.status === 'expected' && x.auto && x.partNo === 2);
      if (staleRest.length) await ppRepo.delete(staleRest.map(x => x.id));
    }

    // Цикл покрыт. Якорь = дата платежа, закрывшего последний цикл:
    // просрочка сдвигает следующий срок, отмена оплаты откатывает якорь
    // (recomputeSmmAnchor детерминированно выводит его из оплат).
    const anchor = smmAnchor(p);
    let day = contractDay(anchor) ?? 1;
    // День договора 29–31 и оплата в последний день короткого месяца
    // (срок был урезан концом месяца): дальше — снова день договора, а не
    // 28-е навсегда (14.11.2026).
    const cDay = contractDay(p.contractDate);
    if (anchor && cDay && cDay > day) {
      const [ay, am] = String(anchor).slice(0, 7).split('-').map(Number);
      if (day === new Date(ay, am, 0).getDate()) day = cDay;
    }

    // Следующий цикл — через месяц от max(последний покрытый цикл, месяц
    // якоря): досрочная оплата, датированная предыдущим месяцем, не должна
    // коллизировать с только что оплаченным планом (иначе цепочка авто-
    // планирования молча обрывалась). 18.12.2026: в календарных месяцах (день
    // оплаты, сумма первого месяца или «Ждём оплату») — следующий месяц после
    // покрытого (первая оплата в январе январь не пропускает),
    // срок — его число, не раньше первой оплаты (nextCycleYm, cycleDueDate);
    // иначе прежнее правило.
    const anchorYm = anchor ? ymOf(anchor) : lastYm;
    const calendar = isCalendarCycles(p);
    const nextYm = nextCycleYm(p, lastYm, anchorYm);
    // Месяц плана — это цикл; пауза после закрывшей цикл оплаты сдвигает
    // только срок (15.11.2026) — ровно как при возврате с паузы.
    const pauseShift = pauseShiftAfter(state, coverDate);
    const dueOfCycle = (ym: string) => addDays(
      (calendar ? cycleDueDate(p, ym, day) : null) ?? dueDateForMonth(ym, day), pauseShift);
    const nextDue = dueOfCycle(nextYm);
    // Ревью 18.12.2026 (день оплаты задали клиенту, который уже платил): в
    // календарных месяцах цикл раньше уже стоящего ожидаемого плана не
    // создаём — клиент платил от даты оплаты, этот месяц для него покрыт;
    // только срок того плана встаёт на число месяца.
    const existingNext = plans.find(x => x.ym === nextYm)
      ?? (calendar ? plans.filter(x => x.status === 'expected' && x.ym > nextYm)
        .sort((a, b) => a.ym.localeCompare(b.ym))[0] : undefined);
    if (existingNext) {
      // Авто-план — подтягиваем срок под новый якорь. Ручной (правленный
      // пользователем через PATCH) не трогаем: договорённость важнее.
      if (existingNext.status === 'expected' && existingNext.auto) {
        existingNext.dueDate = existingNext.ym === nextYm ? nextDue : dueOfCycle(existingNext.ym);
        await ppRepo.save(existingNext);
      }
      return null;
    }
    // План следующего цикла удалили вручную — не возвращаем его и не шлём
    // «Цикл оплачен» повторно (15.11.2026). В календарных месяцах — и план
    // более позднего месяца (18.12.2026): более ранний цикл тогда не создаём.
    if ((state.dismissed || []).some(d => d?.kind === 'next' && (d.ym === nextYm || (calendar && d.ym > nextYm)))) return null;
    const next = await ppRepo.save(ppRepo.create({
      projectId, ym: nextYm, partNo: 1, amount: cycleTariff(p, nextYm),
      status: 'expected', dueDate: nextDue, auto: true,
    }));
    return { p, next };
  }

  /** Пересчитать якорь цикла из фактических оплат: дата транзакции платежа,
   *  которым последний покрытый цикл достиг тарифа. Кумулятив считается в
   *  порядке дат транзакций — ввод задним числом и доплаты после закрытия
   *  цикла якорь не двигают. Платёж без транзакции (вне счёта) в сумме
   *  участвует, но дату не задаёт — для него берётся день цикла по договору,
   *  а не «сегодня». Сохраняет проект, если якорь изменился.
   *
   *  15.11.2026: правка даты договора авторитетна — оплата, сделанная до
   *  правки (state.contractFrom), оставляет месяц цикла, а день берётся из
   *  нового договора; следующая оплата снова катит якорь от себя. Возвращает
   *  дату закрывшей цикл оплаты (от неё считаются сдвиги паузы). */
  private async recomputeSmmAnchor(
    p: FinanceProject, plans: FinancePlannedPayment[],
    state?: SmmCycleState | null, manager?: EntityManager,
  ): Promise<string | null> {
    const txRepo = manager ? manager.getRepository(FinanceTransaction) : this.txRepo;
    const projRepo = manager ? manager.getRepository(FinanceProject) : this.projRepo;
    const tariff = Number(p.tariff) || 0;
    let coverDate: string | null = null;
    if (tariff > 0) {
      const received = plans.filter(x => x.status === 'received');
      const byYm = new Map<string, FinancePlannedPayment[]>();
      for (const x of received) {
        if (!byYm.has(x.ym)) byYm.set(x.ym, []);
        byYm.get(x.ym)!.push(x);
      }
      const coveredYms = [...byYm.keys()]
        .filter(ym => byYm.get(ym)!.reduce((s, x) => s + coverOf(x), 0) >= cycleTariff(p, ym) - 0.005)
        .sort();
      const lastYm = coveredYms[coveredYms.length - 1];
      if (lastYm) {
        const fallbackDate = dueDateForMonth(lastYm, contractDay(p.contractDate) ?? 1);
        const parts: Array<{ date: string; amount: number; created: number }> = [];
        for (const x of byYm.get(lastYm)!) {
          const tx = x.receivedTxId ? await txRepo.findOne({ where: { id: x.receivedTxId } }) : null;
          parts.push({ date: tx?.date || fallbackDate, amount: coverOf(x), created: x.createdAt?.getTime?.() ?? 0 });
        }
        parts.sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
        let acc = 0;
        for (const part of parts) {
          acc += part.amount;
          if (acc >= cycleTariff(p, lastYm) - 0.005) { coverDate = part.date; break; }
        }
      }
    }
    let anchor = coverDate;
    const contractFrom = state?.contractFrom ? String(state.contractFrom).slice(0, 10) : null;
    const cDay = contractDay(p.contractDate);
    if (anchor && contractFrom && anchor < contractFrom && cDay) {
      anchor = dueDateForMonth(ymOf(anchor), cDay);
    }
    if ((p.cycleAnchor ?? null) !== anchor) {
      p.cycleAnchor = anchor;
      // Точечно, а не всей строкой: параллельная правка проекта не теряется.
      await projRepo.update(p.id, { cycleAnchor: anchor });
    }
    return coverDate;
  }

  /** После отмены/удаления оплаты SMM: пересчитать якорь и удалить осиротевшие
   *  авто-планы будущих циклов, созданные уже отменённой полной оплатой —
   *  иначе фантомный expected-план навсегда глушит авто-планирование. */
  private async resyncSmmAfterUndo(projectId?: string | null) {
    if (!projectId) return;
    try {
      const p = await this.projRepo.findOne({ where: { id: projectId } });
      if (!p || p.direction !== 'smm') return;
      const plans = await this.ppRepo.find({ where: { projectId } });
      await this.recomputeSmmAnchor(p, plans, await this.smmCycleState(projectId));
      const tariff = Number(p.tariff) || 0;
      if (tariff <= 0) return;

      const sums = new Map<string, number>();
      for (const x of plans.filter(y => y.status === 'received')) {
        sums.set(x.ym, (sums.get(x.ym) ?? 0) + coverOf(x));
      }
      const coveredYms = [...sums.entries()].filter(([ym, s]) => s >= cycleTariff(p, ym) - 0.005).map(([ym]) => ym).sort();
      const lastCovered = coveredYms[coveredYms.length - 1] ?? null;
      // Авто-план уместен в месяце имеющихся оплат (остаток, часть 2) или в
      // месяце следующего цикла. Авто-expected в любом другом месяце — сирота.
      const validYms = new Set<string>(sums.keys());
      if (lastCovered) {
        validYms.add(shiftYm(lastCovered, 1));
        // Тот же месяц, что выбирает ensureSmmFollowUps: от max(последний
        // покрытый цикл, месяц якоря). Цикл, оплаченный в следующем месяце,
        // ставит план на месяц позже — раньше любой откат удалял его как
        // «сироту» (14.11.2026). recomputeSmmAnchor уже обновил p.cycleAnchor.
        const anchorYm = p.cycleAnchor ? ymOf(String(p.cycleAnchor)) : null;
        if (anchorYm && anchorYm > lastCovered) validYms.add(shiftYm(anchorYm, 1));
      }
      const orphans = plans.filter(x => x.auto && x.status === 'expected' && !validYms.has(x.ym));
      if (orphans.length) await this.ppRepo.delete(orphans.map(x => x.id));
      // Ревью 18.12.2026 (K4): отменили оплату первого месяца — он снова ждёт
      // свою сумму (4 150, а не 8 300 переплаты) и свой срок; план, съеденный
      // оплатой из журнала, возвращается. Удалённый вручную план — нет.
      // Только у проектов с «Ждём оплату» / суммой первого месяца.
      if (firstCycleYm(p) && (firstDueDateOf(p) || firstPeriodAmountOf(p) != null)) {
        const state = await this.smmCycleState(projectId);
        await this.inSmmProjectTx(async (em, lock) => {
          await lock(p.id);
          await this.syncSmmFirstPeriodPlanIn(em.getRepository(FinancePlannedPayment), p, null, { dismissed: state.dismissed });
        });
      }
    } catch (e: any) {
      this.logger.warn(`smm undo resync skipped: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  // ─── ПЛАНОВЫЕ ОПЛАТЫ ─────────────────────────────────────────────
  async listPlannedPayments(f: { projectId?: string; debtId?: string; ym?: string; viewerRole?: string } = {}) {
    const where: any = {};
    if (f.projectId) where.projectId = f.projectId;
    if (f.debtId) where.debtId = f.debtId;
    if (f.ym) where.ym = f.ym;
    let rows = await this.ppRepo.find({ where, order: { ym: 'ASC', partNo: 'ASC' } });
    // Со-основатель не видит план дохода по Development с 1 августа.
    if (this.hidesDevIncome(f.viewerRole)) {
      const from = FinanceService.COFOUNDER_DEV_INCOME_FROM;
      const fromYm = from.slice(0, 7);
      const devIds = new Set((await this.projRepo.find({ where: { direction: 'development' } as any })).map(p => p.id));
      rows = rows.filter(p => !(p.projectId && devIds.has(p.projectId) && (p.dueDate ? String(p.dueDate) >= from : (p.ym || '') >= fromYm)));
    }
    return rows.map(p => ({ ...p, amount: Number(p.amount) }));
  }

  async createPlannedPayment(dto: any) {
    if (!dto.projectId && !dto.debtId) throw new BadRequestException('Укажите проект или долг');
    if (dto.projectId && dto.debtId) throw new BadRequestException('Оплата относится либо к проекту, либо к долгу');
    if (!dto.ym) throw new BadRequestException('Укажите месяц');
    const amount = Number(dto.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const stageId = await this.checkStage(dto.projectId, dto.stageId);
    return this.ppRepo.save(this.ppRepo.create({
      projectId: dto.projectId ?? null, debtId: dto.debtId ?? null, ym: dto.ym,
      partNo: Number(dto.partNo) || 1, amount, status: 'expected', auto: false,
      dueDate: dto.dueDate ?? null, stageId,
    }));
  }

  /** Этап части оплаты должен быть у этого проекта (03.12.2026). Пусто —
   *  основной договор. */
  private async checkStage(projectId: string | null | undefined, stageId: unknown): Promise<string | null> {
    if (stageId == null || stageId === '') return null;
    const p = projectId ? await this.projRepo.findOne({ where: { id: projectId } }) : null;
    if (!p || !projectStages(p).some(s => s.id === stageId)) throw new BadRequestException('Этап не найден — обновите страницу');
    return String(stageId);
  }

  // ─── Этапы проекта разработки (03.12.2026) ─────────────────────────

  private async stageProject(id: string): Promise<FinanceProject> {
    const p = await this.projRepo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Проект не найден');
    return p;
  }

  private stageInput(dto: any, partial = false) {
    try { return cleanStageInput(dto, partial); }
    catch (e: any) { throw new BadRequestException(e?.message || 'Проверьте этап'); }
  }

  private stageHistory(p: FinanceProject, actor: { id?: string | null; name?: string | null } | null | undefined,
    field: string, from: string | null, to: string | null) {
    p.history = appendHistory(p.history, {
      at: new Date().toISOString(), by: actor?.id ?? null, byName: actor?.name ?? null,
      changes: [{ field, from, to }],
    });
  }

  /** Новый этап-доработка: название и сумма. Сумма проекта растёт на неё. */
  async addProjectStage(id: string, dto: any, actor?: { id?: string | null; name?: string | null } | null) {
    const p = await this.stageProject(id);
    if (p.direction !== 'development') throw new BadRequestException('Этапы — только у проектов разработки');
    const { name, amount } = this.stageInput(dto) as { name: string; amount: number };
    const stage = { id: randomUUID(), name, amount, createdAt: new Date().toISOString() };
    p.stages = [...projectStages(p), stage];
    this.stageHistory(p, actor, 'stageAdded', null, stageLabel(stage));
    await this.projRepo.save(p);
    return stage;
  }

  async updateProjectStage(id: string, stageId: string, dto: any, actor?: { id?: string | null; name?: string | null } | null) {
    const p = await this.stageProject(id);
    const stages = projectStages(p);
    const i = stages.findIndex(s => s.id === stageId);
    if (i < 0) throw new NotFoundException('Этап не найден');
    const patch = this.stageInput(dto, true);
    const before = stages[i];
    const after = { ...before, ...patch };
    if (after.name === before.name && after.amount === before.amount) return before;
    stages[i] = after;
    p.stages = stages;
    this.stageHistory(p, actor, 'stageChanged', stageLabel(before), stageLabel(after));
    await this.projRepo.save(p);
    return after;
  }

  /** Удалить этап можно, только если у него нет частей оплаты: деньги не
   *  должны молча переехать в основной договор. */
  async removeProjectStage(id: string, stageId: string, actor?: { id?: string | null; name?: string | null } | null) {
    const p = await this.stageProject(id);
    const stages = projectStages(p);
    const stage = stages.find(s => s.id === stageId);
    if (!stage) throw new NotFoundException('Этап не найден');
    const parts = await this.ppRepo.count({ where: { projectId: id, stageId } as any });
    if (parts > 0) throw new BadRequestException('У этапа есть части оплаты — сначала удалите их или перенесите в другой этап');
    p.stages = stages.filter(s => s.id !== stageId);
    if (!p.stages.length) p.stages = null;
    this.stageHistory(p, actor, 'stageRemoved', stageLabel(stage), null);
    await this.projRepo.save(p);
    return { ok: true };
  }

  /** Создать связанную операцию под плановую оплату (доход для проекта / расход для долга). */
  private async buildLinkedTx(
    em: EntityManager, pp: { projectId?: string | null; debtId?: string | null; amount: number },
    accountId: string, date: string, comment?: string,
  ): Promise<FinanceTransaction> {
    const txRepo = em.getRepository(FinanceTransaction);
    const catRepo = em.getRepository(FinanceCategory);
    if (pp.projectId) {
      const project = await em.getRepository(FinanceProject).findOne({ where: { id: pp.projectId } });
      const key = DIRECTION_CATEGORY_KEY[project?.direction ?? 'smm'] ?? 'smm';
      const cat = await catRepo.findOne({ where: { key } });
      return txRepo.save(txRepo.create({
        type: FinanceTxType.INCOME, amount: Number(pp.amount), date, accountId,
        projectId: pp.projectId, categoryId: cat?.id ?? null, category: cat?.name ?? null,
        // Имя проекта в описании — в журнале видно, ЗА ЧТО пришли деньги.
        comment: comment ?? (project?.name ? `Оплата проекта — ${project.name}` : 'Оплата проекта'),
        status: FinanceTxStatus.COMPLETED,
      }));
    }
    const cat = await catRepo.findOne({ where: { key: 'debt' } });
    return txRepo.save(txRepo.create({
      type: FinanceTxType.EXPENSE, amount: Number(pp.amount), date, accountId,
      debtId: pp.debtId, categoryId: cat?.id ?? null, category: cat?.name ?? null,
      comment: comment ?? 'Погашение долга', status: FinanceTxStatus.COMPLETED,
    }));
  }

  /** Правка ожидаемого плана: сумма и/или срок (для received сумма привязана
   *  к операции журнала — правьте её или отмените оплату). */
  async updatePlannedPayment(id: string, dto: any) {
    const pp = await this.ppRepo.findOne({ where: { id } });
    if (!pp) throw new NotFoundException('Плановая оплата не найдена');
    // Перенос части в другой этап — только учёт, деньги не трогает: можно и
    // у полученной (03.12.2026).
    if (dto.stageId !== undefined) {
      pp.stageId = await this.checkStage(pp.projectId, dto.stageId);
      if (dto.amount === undefined && dto.dueDate === undefined) {
        const moved = await this.ppRepo.save(pp);
        return { ...moved, amount: Number(moved.amount) };
      }
    }
    if (pp.status === 'received') throw new BadRequestException('Полученную оплату нельзя править — отмените её или измените операцию в журнале');
    if (dto.amount !== undefined) {
      const amount = Number(dto.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
      pp.amount = r2(amount);
    }
    if (dto.dueDate !== undefined) pp.dueDate = dto.dueDate || null;
    // Ручная правка делает план «ручным»: авто-логика цикла больше не
    // перезапишет его срок и не удалит как сироту при откатах.
    pp.auto = false;
    const saved = await this.ppRepo.save(pp);
    return { ...saved, amount: Number(saved.amount) };
  }

  async receivePlannedPayment(id: string, dto: any) {
    if (!dto.accountId) throw new BadRequestException('Укажите счёт');
    const date = String(dto.date || todayISO()).slice(0, 10);
    // Будущей датой «получено» не ставим (15.11.2026): план закрывался, а
    // операция до своей даты не попадала ни в доход, ни в остатки — деньги
    // «висели» нигде. Как у «Отдать» по долгу: отмечаем, когда пришли.
    if (date > todayISO()) throw new BadRequestException('Дата получения не может быть в будущем — отметьте оплату, когда деньги придут');
    return this.ds.transaction(async (em) => {
      const ppRepo = em.getRepository(FinancePlannedPayment);
      // FOR UPDATE: двойной клик «Получено» не должен дважды пройти сплит
      // (дубли остатков + двойной доход).
      const pp = await ppRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!pp) throw new NotFoundException('Плановая оплата не найдена');
      if (pp.status === 'received') throw new BadRequestException('Оплата уже получена');
      // Счёт — как у обычной операции (11.12.2026): архивный скрыт из остатков.
      await this.assertAccountUsable(dto.accountId, em);
      const planned = Number(pp.amount);
      const amount = dto.amount !== undefined ? r2(Number(dto.amount)) : planned;
      if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
      if (amount > planned + 0.005) throw new BadRequestException('Сумма больше запланированной — сначала увеличьте план');
      // Частичная оплата: полученная часть закрывается этим планом, на разницу
      // остаётся ожидаемый план с тем же сроком.
      if (amount < planned - 0.005) {
        // SMM, частично оплачена часть 1: остаток кладём во «вторую часть»,
        // если слот свободен — обе видны в таблице частей. Иначе тот же слот
        // (в ячейке приоритет у received, остаток виден в строке «остаток…»).
        let restPartNo = pp.partNo;
        let restDue: string | null = pp.dueDate ?? null;
        if (pp.projectId) {
          const proj = await em.getRepository(FinanceProject).findOne({ where: { id: pp.projectId } });
          if (proj?.direction === 'smm') {
            if (pp.partNo === 1) {
              const slotBusy = await ppRepo.findOne({ where: { projectId: pp.projectId, ym: pp.ym, partNo: 2 } });
              if (!slotBusy) restPartNo = 2;
            }
            // Срок остатка SMM — по правилу «первая оплата цикла + 15 дней»
            // (его ставит ensureSmmFollowUps). Раньше остаток копировал старый
            // срок и сразу был просрочен (14.11.2026).
            restDue = null;
          }
        }
        await ppRepo.save(ppRepo.create({
          projectId: pp.projectId, debtId: pp.debtId, ym: pp.ym, partNo: restPartNo,
          amount: r2(planned - amount), status: 'expected', dueDate: restDue, auto: false,
          // Остаток — в том же этапе разработки (03.12.2026).
          stageId: pp.stageId ?? null,
        }));
        pp.amount = amount;
      }
      const tx = await this.buildLinkedTx(em, { projectId: pp.projectId, debtId: pp.debtId, amount }, dto.accountId, date);
      pp.status = 'received';
      pp.receivedTxId = tx.id;
      await ppRepo.save(pp);
      return { ...pp, amount: Number(pp.amount) };
    }).then(async (res) => {
      // После коммита: автологика частей/цикла SMM (часть 2, следующий цикл).
      if (res.projectId) await this.ensureSmmFollowUps(res.projectId);
      return res;
    });
  }

  async unreceivePlannedPayment(id: string, actor?: { id?: string | null; name?: string | null } | null) {
    return this.ds.transaction(async (em) => {
      const ppRepo = em.getRepository(FinancePlannedPayment);
      const pp = await ppRepo.findOne({ where: { id } });
      if (!pp) throw new NotFoundException('Плановая оплата не найдена');
      // Оплата вперёд отменяется только целиком (17.12.2026): у всех её
      // месяцев одна операция.
      if (pp.prepay && pp.receivedTxId) {
        const back = await this.undoPrepayGroup(em, pp.receivedTxId, actor);
        if (back) return { ...back, amount: Number(back.amount) };
      }
      if (pp.receivedTxId) {
        await em.getRepository(FinanceTransaction).update(pp.receivedTxId, { status: FinanceTxStatus.CANCELLED });
      }
      pp.status = 'expected';
      pp.receivedTxId = null;
      await ppRepo.save(pp);
      return { ...pp, amount: Number(pp.amount) };
    }).then(async (res) => {
      // Откат оплаты: якорь и авто-планы пересчитываются из оставшихся оплат.
      if (res.projectId) await this.resyncSmmAfterUndo(res.projectId);
      return res;
    });
  }

  async removePlannedPayment(id: string, actor?: { id?: string | null; name?: string | null } | null) {
    return this.ds.transaction(async (em) => {
      const ppRepo = em.getRepository(FinancePlannedPayment);
      const pp = await ppRepo.findOne({ where: { id } });
      if (!pp) throw new NotFoundException('Плановая оплата не найдена');
      // Месяц оплаты вперёд не удаляется по одному (17.12.2026): отменяем
      // всю оплату, как «↩».
      if (pp.prepay && pp.receivedTxId) {
        const back = await this.undoPrepayGroup(em, pp.receivedTxId, actor);
        if (back) return { ok: true, projectId: back.projectId ?? null, dismiss: null };
      }
      // Удалили ожидаемый план SMM — запоминаем, чтобы сверка не создала его
      // снова и не прислала «Цикл оплачен» повторно (15.11.2026). Есть оплаты
      // в этом месяце — это остаток цикла (при данной сумме), нет — план цикла.
      let dismiss: { ym: string; kind: 'next' | 'rest'; received?: number } | null = null;
      if (pp.projectId && pp.status === 'expected') {
        const project = await em.getRepository(FinanceProject).findOne({ where: { id: pp.projectId } });
        if (project?.direction === 'smm') {
          const sameYm = await ppRepo.find({ where: { projectId: pp.projectId, ym: pp.ym } });
          const received = r2(sameYm.filter(x => x.status === 'received').reduce((s, x) => s + coverOf(x), 0));
          dismiss = received > 0 ? { ym: pp.ym, kind: 'rest', received } : { ym: pp.ym, kind: 'next' };
        }
      }
      if (pp.receivedTxId) {
        await em.getRepository(FinanceTransaction).update(pp.receivedTxId, { status: FinanceTxStatus.CANCELLED });
      }
      await ppRepo.delete(id);
      return { ok: true, projectId: pp.projectId ?? null, dismiss };
    }).then(async (res) => {
      if (res.projectId && res.dismiss) await this.pushSmmCycleMark(res.projectId, 'dismissed', res.dismiss);
      if (res.projectId) await this.resyncSmmAfterUndo(res.projectId);
      return { ok: true };
    });
  }

  /** Оплатить сразу: связанная операция + плановая оплата (received, auto=false). */
  async payNow(dto: any) {
    if (!dto.projectId && !dto.debtId) throw new BadRequestException('Укажите проект или долг');
    if (dto.projectId && dto.debtId) throw new BadRequestException('Оплата относится либо к проекту, либо к долгу');
    if (!dto.accountId) throw new BadRequestException('Укажите счёт');
    if (!dto.ym) throw new BadRequestException('Укажите месяц');
    const amount = Number(dto.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const date = String(dto.date || todayISO()).slice(0, 10);
    // Будущая дата — та же «оплата нигде», что и у «Получено» (15.11.2026).
    if (date > todayISO()) throw new BadRequestException('Дата оплаты не может быть в будущем — проведите её, когда деньги придут');
    const stageId = await this.checkStage(dto.projectId, dto.stageId);
    return this.ds.transaction(async (em) => {
      // Антидубль: повторная отправка (даблклик, ретрай сети) с теми же
      // параметрами в течение минуты не должна провести оплату дважды.
      const dupQb = em.getRepository(FinancePlannedPayment).createQueryBuilder('pp')
        .where('pp.ym = :ym AND pp.status = :st AND pp.amount = :amt', { ym: dto.ym, st: 'received', amt: r2(amount) })
        .andWhere(`pp.createdAt > now() - interval '60 seconds'`);
      if (dto.projectId) dupQb.andWhere('pp.projectId = :id', { id: dto.projectId });
      else dupQb.andWhere('pp.debtId = :id', { id: dto.debtId });
      if (await dupQb.getOne()) throw new BadRequestException('Такая оплата только что проведена — проверьте журнал');
      // Счёт — как у обычной операции (11.12.2026): архивный скрыт из остатков.
      await this.assertAccountUsable(dto.accountId, em);
      // QA 17.12.2026: оплата SMM-цикла закрывает ожидаемые планы своего
      // месяца на свою сумму — как оплата из журнала (syncSmmPartLink →
      // consumeSmmExpected). Сайт зовёт «Оплатить сразу», только когда
      // ожидаемого плана в месяце нет, но по устаревшей странице (другая
      // вкладка, авто-план остатка появился позже) рядом с полученной
      // оставалась ожидаемая — двойное «ждём» и ложное «просрочено». Сверки
      // цикла проекта идут по очереди (та же блокировка, что у сверки).
      const isSmm = !!dto.projectId
        && (await em.getRepository(FinanceProject).findOne({ where: { id: dto.projectId } }))?.direction === 'smm';
      if (isSmm) await em.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [`fin-smm:${dto.projectId}`]);

      const tx = await this.buildLinkedTx(em, { projectId: dto.projectId ?? null, debtId: dto.debtId ?? null, amount }, dto.accountId, date, dto.comment);
      const pp = em.getRepository(FinancePlannedPayment).create({
        projectId: dto.projectId ?? null, debtId: dto.debtId ?? null, ym: dto.ym,
        partNo: Number(dto.partNo) || 1, amount, status: 'received', receivedTxId: tx.id, auto: false, stageId,
      });
      const saved = await em.getRepository(FinancePlannedPayment).save(pp);
      if (isSmm) {
        await this.consumeSmmExpected(em.getRepository(FinancePlannedPayment), dto.projectId, dto.ym, Number(dto.partNo) || 1, amount);
      }
      return { ...saved, amount: Number(saved.amount) };
    }).then(async (res) => {
      if (res.projectId) await this.ensureSmmFollowUps(res.projectId);
      return res;
    });
  }

  /** Оплата SMM вперёд на несколько месяцев со скидкой (решение владельца
   *  17.12.2026). Деньги — одной операцией дохода на всю сумму: это доход
   *  месяца оплаты, как на счёте. Каждый оплаченный месяц — полученный план
   *  со своей долей и скидкой (prepay = true, одна операция на всех).
   *  Ожидаемые планы этих месяцев закрываются; следующий платёж — после
   *  оплаченных месяцев по тарифу (ensureSmmFollowUps). */
  async prepaySmm(dto: any, actor?: { id?: string | null; name?: string | null } | null) {
    if (!dto.projectId) throw new BadRequestException('Укажите проект');
    if (!dto.accountId) throw new BadRequestException('Укажите счёт');
    const startYm = String(dto.startYm || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(startYm)) throw new BadRequestException('Укажите первый оплаченный месяц');
    const date = String(dto.date || todayISO()).slice(0, 10);
    // Будущая дата — та же «оплата нигде», что и у «Получено» (15.11.2026).
    if (date > todayISO()) throw new BadRequestException('Дата оплаты не может быть в будущем — проведите её, когда деньги придут');
    const amount = r2(Number(dto.amount));
    const result = await this.ds.transaction(async (em) => {
      const projRepo = em.getRepository(FinanceProject);
      const ppRepo = em.getRepository(FinancePlannedPayment);
      // Сверки цикла проекта идут по очереди — та же блокировка, что у
      // ensureSmmFollowUps и «Оплатить сразу». Повторное нажатие ждёт её и
      // дальше упирается в «уже есть оплата».
      await em.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [`fin-smm:${dto.projectId}`]);
      const p = await projRepo.findOne({ where: { id: dto.projectId } });
      if (!p) throw new NotFoundException('Проект не найден');
      if (p.direction !== 'smm') throw new BadRequestException('Оплата вперёд — только у SMM-проектов');
      if (p.archived || ['done', 'archived'].includes(p.status || '')) {
        throw new BadRequestException('Проект в архиве — сначала верните его в работу');
      }
      // Ревью 18.12.2026: как на сайте (canPrepay) — оплата вперёд только с
      // первого полного месяца: неполный первый месяц в неё не входит.
      const firstPartYm = firstPeriodAmountOf(p) != null ? firstCycleYm(p) : null;
      if (firstPartYm && prepayMonths(startYm, Number(dto.months)).includes(firstPartYm)) {
        throw new BadRequestException('Предоплату можно внести с первого полного месяца');
      }
      const months = prepayMonths(startYm, Number(dto.months)).map(ym => ({ ym, tariff: cycleTariff(p, ym) }));
      const check = checkPrepay(amount, months);
      if (!check.ok) throw new BadRequestException(check.error);
      await this.assertAccountUsable(dto.accountId, em);

      const plans = await ppRepo.find({ where: { projectId: p.id } });
      const yms = new Set(months.map(m => m.ym));
      const busy = plans.filter(x => yms.has(x.ym) && x.status === 'received').map(x => x.ym).sort()[0];
      if (busy) {
        throw new BadRequestException(`За ${ymNominative(busy)} уже есть оплата — начните оплату вперёд с месяца, за который клиент ещё не платил`);
      }
      const group = { fromYm: months[0].ym, toYm: months[months.length - 1].ym, total: amount, discount: check.discount };
      const text = prepayHistoryText(group);
      const comment = String(dto.comment || '').trim() || `Оплата вперёд ${text} — ${p.name}`;
      const tx = await this.buildLinkedTx(em, { projectId: p.id, amount }, dto.accountId, date, comment);
      // Ожидаемые планы оплаченных месяцев закрыты этой оплатой. Срок плана
      // первого месяца храним у его полученной части: отмена вернёт месяц
      // с тем же сроком.
      const open = plans.filter(x => yms.has(x.ym) && x.status === 'expected');
      const firstDue = open.filter(x => x.ym === startYm && x.dueDate).map(x => String(x.dueDate)).sort()[0] ?? null;
      if (open.length) await ppRepo.delete(open.map(x => x.id));
      const split = splitPrepay(amount, months);
      for (const [i, row] of split.entries()) {
        await ppRepo.save(ppRepo.create({
          projectId: p.id, ym: row.ym, partNo: 1, amount: row.amount, discount: row.discount,
          status: 'received', receivedTxId: tx.id, auto: false, prepay: true,
          dueDate: i === 0 ? firstDue : null,
        }));
      }
      // История проекта: «Оплата вперёд: дек.–фев.: 14 850 с., скидка 1 650 с.».
      const history = appendHistory(p.history, {
        at: new Date().toISOString(), by: actor?.id ?? null, byName: actor?.name ?? null,
        changes: [{ field: 'prepaid', from: null, to: text }],
      });
      await projRepo.update(p.id, { history } as any);
      return {
        ok: true, projectId: p.id, txId: tx.id, fromYm: group.fromYm, toYm: group.toYm,
        months: months.length, total: amount, full: check.full, discount: check.discount,
      };
    });
    // После коммита: якорь цикла и план следующего платежа после оплаченных месяцев.
    await this.ensureSmmFollowUps(result.projectId);
    return result;
  }

  /** Отменить оплату вперёд целиком (17.12.2026): операция отменяется, первый
   *  оплаченный месяц снова ждёт оплату по тарифу (с прежним сроком), остальные
   *  месяцы группы удаляются — их план появится сам, когда до них дойдёт цикл.
   *  Возвращает вернувшийся в «ждём» план или null, если группы нет. */
  private async undoPrepayGroup(
    em: EntityManager, txId: string, actor?: { id?: string | null; name?: string | null } | null,
  ): Promise<FinancePlannedPayment | null> {
    const ppRepo = em.getRepository(FinancePlannedPayment);
    const group = (await ppRepo.find({ where: { receivedTxId: txId } }))
      .filter(x => x.prepay)
      .sort((a, b) => a.ym.localeCompare(b.ym));
    if (!group.length) return null;
    const summary = prepayGroupOf(group, txId);
    const projRepo = em.getRepository(FinanceProject);
    const p = group[0].projectId ? await projRepo.findOne({ where: { id: group[0].projectId } }) : null;
    await em.getRepository(FinanceTransaction).update(txId, { status: FinanceTxStatus.CANCELLED });
    const [first, ...rest] = group;
    if (rest.length) await ppRepo.delete(rest.map(x => x.id));
    first.amount = p ? cycleTariff(p, first.ym) : coverOf(first);
    first.discount = 0;
    first.prepay = false;
    first.status = 'expected';
    first.receivedTxId = null;
    first.auto = false;
    await ppRepo.save(first);
    if (p && summary) {
      const history = appendHistory(p.history, {
        at: new Date().toISOString(), by: actor?.id ?? null, byName: actor?.name ?? null,
        changes: [{ field: 'prepaidCancelled', from: prepayHistoryText(summary), to: null }],
      });
      await projRepo.update(p.id, { history } as any);
    }
    return first;
  }

  /** Сумму операции оплаты вперёд поправили в журнале (17.12.2026): делим её
   *  по месяцам заново и пересчитываем скидку каждого месяца. */
  private async resplitPrepay(group: FinancePlannedPayment[], tx: FinanceTransaction | null) {
    if (!tx || !isPostedFinanceTransaction(tx) || tx.type !== FinanceTxType.INCOME || !(Number(tx.amount) > 0)) return;
    const total = r2(group.reduce((s, x) => s + Number(x.amount), 0));
    const projectId = group[0].projectId;
    if (!projectId || Math.abs(total - Number(tx.amount)) <= 0.005) {
      if (projectId) await this.ensureSmmFollowUps(projectId);
      return;
    }
    const p = await this.projRepo.findOne({ where: { id: projectId } });
    if (!p) return;
    const sorted = [...group].sort((a, b) => a.ym.localeCompare(b.ym));
    const split = splitPrepay(Number(tx.amount), sorted.map(x => ({ ym: x.ym, tariff: cycleTariff(p, x.ym) })));
    for (const [i, row] of split.entries()) {
      await this.ppRepo.update(sorted[i].id, { amount: row.amount, discount: row.discount });
    }
    await this.ensureSmmFollowUps(projectId);
  }

  /** Отменить все оплаты проекта (кнопка «Отменить оплату» у разовых работ):
   *  планы удаляются, а связанные проводки помечаются отменёнными в одной
   *  транзакции — раньше фронт делал это по одной и обрыв сети оставлял
   *  полусостояние. */
  async cancelProjectPayments(projectId: string) {
    const p = await this.projRepo.findOne({ where: { id: projectId } });
    if (!p) throw new NotFoundException('Проект не найден');
    await this.ds.transaction(async (em) => {
      const pps = await em.getRepository(FinancePlannedPayment).find({ where: { projectId } });
      const txIds = pps.map(x => x.receivedTxId).filter(Boolean) as string[];
      if (txIds.length) {
        await em.getRepository(FinanceTransaction).createQueryBuilder()
          .update().set({ status: FinanceTxStatus.CANCELLED })
          .whereInIds(txIds).execute();
      }
      if (pps.length) await em.getRepository(FinancePlannedPayment).delete(pps.map(x => x.id));
    });
    await this.resyncSmmAfterUndo(projectId);
    return { ok: true };
  }

  /** Снять расходы месяца по сотруднику или подписке одной транзакцией
   *  (отмена выплаты ЗП / оплаты позиции — замена клиентского цикла удалений). */
  async removeMonthExpenses(dto: { ym: string; employeeId?: string; subscriptionId?: string; kind?: 'advance' | 'bonus' | 'salary' }) {
    if (!dto.employeeId && !dto.subscriptionId) throw new BadRequestException('Укажите сотрудника или подписку');
    if (dto.employeeId && dto.subscriptionId) throw new BadRequestException('Либо сотрудник, либо подписка');
    if (dto.employeeId) await this.assertPayrollPeriodOpen(dto.ym);
    const { from, to } = monthRange(dto.ym);
    const result = await this.ds.transaction(async (em) => {
      const repo = em.getRepository(FinanceTransaction);
      let txs: FinanceTransaction[];
      if (dto.employeeId) {
        // Отмена выплаты ЗП — по МЕСЯЦУ НАЧИСЛЕНИЯ (salaryYm), с fallback на
        // дату для старых операций без salaryYm.
        txs = await repo.createQueryBuilder('t')
          .where('t.type = :type', { type: FinanceTxType.EXPENSE })
          .andWhere(`COALESCE(t.status,'completed') = 'completed'`)
          .andWhere('t."employeeId" = :eid', { eid: dto.employeeId })
          .andWhere('(t."salaryYm" = :ym OR (t."salaryYm" IS NULL AND t.date BETWEEN :from AND :to))', { ym: dto.ym, from, to })
          .getMany();
        // kind — удалить только авансы или только бонусы (по комментарию).
        if (dto.kind === 'advance') txs = txs.filter(isAdvanceTx);
        else if (dto.kind === 'bonus') txs = txs.filter(isBonusTx);
        // 'salary' — только выплаты зарплаты: «Отменить выплату» больше не
        // снимает заодно авансы и бонусы месяца (15.11.2026).
        else if (dto.kind === 'salary') txs = txs.filter(t => !isAdvanceTx(t) && !isBonusTx(t));
      } else {
        txs = await repo.find({ where: { type: FinanceTxType.EXPENSE, date: Between(from, to), subscriptionId: dto.subscriptionId } as any });
        txs = txs.filter(isPostedFinanceTransaction);
      }
      // QA 17.12.2026: историю, импортированную из Notion (source/externalId)
      // и записи «до CRM» (affectsBalance = false), здесь не отменяем — то же
      // правило, что у отмены одной операции (removeTransaction). Раньше
      // «Отменить выплату» месяца снимала и их. Если отменять нечего, кроме
      // истории, — говорим об этом прямо, а не молча «отменили 0».
      const imported = txs.filter(isImportedTx).length;
      txs = txs.filter(t => !isImportedTx(t));
      if (!txs.length && imported) {
        throw new BadRequestException('Операции этого месяца — импортированная история, отменить их здесь нельзя');
      }
      if (txs.length) {
        await repo.createQueryBuilder().update()
          .set({ status: FinanceTxStatus.CANCELLED })
          .whereInIds(txs.map(t => t.id)).execute();
      }
      return { removed: txs.length, imported };
    });
    // Откат выплат ЗП за месяц — размораживаем снапшот.
    if (dto.employeeId) await this.refreshSalarySnapshot(dto.employeeId, dto.ym);
    return { ok: true, removed: result.removed, skippedImported: result.imported };
  }

  // ─── ГРАФИК ДОЛГОВ ───────────────────────────────────────────────
  /** Авто-распределить остаток долга по месяцам от текущего месяца. Оплаченные
   *  платежи сохраняются, ожидаемые — перегенерируются. notBefore — платежи с
   *  датой раньше не ставим (долг из рассрочки через банк заводят сегодня: его
   *  15-е этого месяца, если уже прошло, — не просрочка, а платёж до CRM). */
  private async regenerateDebtSchedule(debtId: string, notBefore?: string) {
    const debt = await this.debtRepo.findOne({ where: { id: debtId } });
    if (!debt) return;
    // График по месяцам — только у банков. У настоящих долгов транши ставит
    // человек; трогать их здесь нельзя (31.10.2026).
    if (!isBankDebt(debt)) return;
    const monthly = Number(debt.monthlyPayment) || 0;
    const plans = await this.ppRepo.find({ where: { debtId } });
    const expectedIds = plans.filter(p => p.status === 'expected').map(p => p.id);
    if (expectedIds.length) await this.ppRepo.delete(expectedIds);
    if (monthly <= 0) return;

    const received = plans.filter(p => p.status === 'received');
    const receivedSum = received.reduce((s, p) => s + Number(p.amount), 0);
    const receivedMonths = new Set(received.map(p => p.ym));
    let remaining = r2(Math.max(0, Number(debt.totalAmount) - Number(debt.paidBefore) - receivedSum));

    const news: FinancePlannedPayment[] = [];
    // День планового погашения — из настройки долга (1..31); по умолчанию 10-е.
    const dueDay = this.normDueDay(debt.dueDay) ?? 10;
    // С самого раннего НЕОПЛАЧЕННОГО месяца графика, а не с текущего
    // (15.11.2026): иначе просроченные платежи при перестройке тихо уезжали
    // в будущее и переставали быть просрочкой.
    const earliestUnpaid = plans.filter(p => p.status === 'expected').map(p => p.ym).filter(x => YM_RE.test(x || '')).sort()[0];
    let ym = earliestUnpaid && earliestUnpaid < currentYm() ? earliestUnpaid : currentYm();
    let guard = 0;
    while (remaining > 0 && guard < 240) {
      guard++;
      if (!receivedMonths.has(ym) && (!notBefore || dueDateForMonth(ym, dueDay) >= notBefore)) {
        const amount = r2(Math.min(monthly, remaining));
        news.push(this.ppRepo.create({ debtId, ym, partNo: 1, amount, status: 'expected', auto: false, dueDate: dueDateForMonth(ym, dueDay) }));
        remaining = r2(remaining - amount);
      }
      ym = shiftYm(ym, 1);
    }
    if (news.length) await this.ppRepo.save(news);
  }

  async regenerateDebtScheduleById(debtId: string) {
    const debt = await this.debtRepo.findOne({ where: { id: debtId } });
    if (!debt) throw new NotFoundException('Долг не найден');
    await this.regenerateDebtSchedule(debtId);
    return { ok: true };
  }

  // ─── CRUD справочников ───────────────────────────────────────────
  // Счета
  listAccounts() { return this.accRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } }); }
  async createAccount(dto: any) {
    if (!dto.name?.trim()) throw new BadRequestException('Название обязательно');
    const position = (await this.accRepo.count());
    return this.accRepo.save(this.accRepo.create({
      name: dto.name.trim(), startBalance: Number(dto.startBalance) || 0,
      color: dto.color ?? null, kind: dto.kind ?? null, position,
    }));
  }
  async updateAccount(id: string, dto: any) {
    const a = await this.accRepo.findOne({ where: { id } });
    if (!a) throw new NotFoundException('Счёт не найден');
    // Счёт с деньгами — не в архив (11.12.2026): архивный счёт выпадает из
    // остатков, и деньги на нём молча пропадали из итогов. Остаток — той же
    // функцией, что показывает «Настройки → Счета» (с учётом нового
    // стартового остатка, если его меняют тем же запросом).
    if (dto.archived && !a.archived) {
      const row = (await this.accountsBalances()).perAccount.find(x => x.id === id);
      const startDelta = dto.startBalance !== undefined ? (Number(dto.startBalance) || 0) - Number(a.startBalance) : 0;
      const balance = r2((row?.balance ?? 0) + startDelta);
      if (balance > 0.005) throw new BadRequestException(`На счёте ${som(balance)} — сначала переведите их на другой счёт`);
      if (balance < -0.005) throw new BadRequestException(`Остаток счёта ниже нуля на ${som(-balance)} — сначала выровняйте его переводом с другого счёта`);
    }
    if (dto.name !== undefined) a.name = String(dto.name).trim();
    if (dto.startBalance !== undefined) a.startBalance = Number(dto.startBalance) || 0;
    if (dto.color !== undefined) a.color = dto.color ?? null;
    if (dto.kind !== undefined) a.kind = dto.kind ?? null;
    if (dto.archived !== undefined) a.archived = !!dto.archived;
    return this.accRepo.save(a);
  }
  async removeAccount(id: string) {
    const used = await this.txRepo.count({ where: [{ accountId: id }, { fromAccountId: id }, { toAccountId: id }] as any });
    if (used > 0) throw new BadRequestException('По счёту есть операции — удаление запрещено');
    await this.accRepo.delete(id);
    return { ok: true };
  }

  // Категории
  listCategories() { return this.catRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } }); }
  async createCategory(dto: any) {
    if (!dto.name?.trim()) throw new BadRequestException('Название обязательно');
    const type = ['income', 'expense', 'saving', 'transfer'].includes(dto.type) ? dto.type : 'expense';
    const position = (await this.catRepo.count()) + 100;
    return this.catRepo.save(this.catRepo.create({
      name: dto.name.trim(), type, key: null, builtin: false,
      icon: dto.icon ?? 'dots', color: dto.color ?? '#64748b', position,
    }));
  }
  async updateCategory(id: string, dto: any) {
    const c = await this.catRepo.findOne({ where: { id } });
    if (!c) throw new NotFoundException('Категория не найдена');
    if (dto.name !== undefined) c.name = String(dto.name).trim();
    if (dto.type !== undefined && !c.builtin && ['income', 'expense', 'saving', 'transfer'].includes(dto.type)) c.type = dto.type;
    if (dto.icon !== undefined) c.icon = dto.icon;
    if (dto.color !== undefined) c.color = dto.color;
    return this.catRepo.save(c);
  }
  async removeCategory(id: string) {
    const c = await this.catRepo.findOne({ where: { id } });
    if (!c) throw new NotFoundException('Категория не найдена');
    if (c.builtin) throw new BadRequestException('Системную категорию нельзя удалить');
    // По категории есть операции — не удаляем (11.12.2026): они оставались
    // «без категории» и выпадали из своей статьи в «Расходе» и отчётах.
    // Отменённые не считаем — их не перенести, и в итоги они не входят.
    const used = await this.txRepo.createQueryBuilder('t')
      .where('t."categoryId" = :id', { id })
      .andWhere(`COALESCE(t.status, 'completed') <> :cancelled`, { cancelled: FinanceTxStatus.CANCELLED })
      .getCount();
    if (used > 0) {
      const word = used % 10 === 1 && used % 100 !== 11 ? 'операция'
        : [2, 3, 4].includes(used % 10) && ![12, 13, 14].includes(used % 100) ? 'операции' : 'операций';
      throw new BadRequestException(`По категории есть ${used} ${word} — сначала перенесите ${used === 1 ? 'её' : 'их'} в другую категорию`);
    }
    await this.catRepo.delete(id);
    return { ok: true };
  }

  // Проекты/клиенты
  async listProjects(role?: string) {
    const rows = await this.projRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } });
    // Со-основателю не отдаём dev-проекты, добавленные с 1 августа.
    return this.scopeProjects(rows, role);
  }
  async createProject(dto: any, actor?: { id?: string | null; name?: string | null } | null) {
    if (!dto.name?.trim()) throw new BadRequestException('Название обязательно');
    const direction = ['smm', 'development', 'design', 'maintenance'].includes(dto.direction) ? dto.direction : 'smm';
    let status = ['lead', 'active', 'paused', 'done', 'archived'].includes(dto.status) ? dto.status : 'active';
    const archived = !!dto.archived || status === 'archived';
    if (archived) status = 'archived';
    const position = await this.projRepo.count();
    const tariff = Number(dto.tariff) || 0;
    // SMM: первый неполный месяц и день оплаты (решение владельца 18.12.2026).
    // У других направлений этих правил нет — поля не храним.
    const first = direction === 'smm'
      ? { firstDueDate: normFirstDueDate(dto.firstDueDate), firstPeriodAmount: normFirstPeriodAmount(dto.firstPeriodAmount), payDay: normPayDay(dto.payDay) }
      : { firstDueDate: null, firstPeriodAmount: null, payDay: null };
    // Ревью 18.12.2026: поля без даты договора, «Ждём оплату» раньше договора,
    // сумма первого месяца больше тарифа и непонятная дата — отказ, а не
    // молча пустое правило.
    if (direction === 'smm') {
      const err = firstPeriodError({ contractDate: dto.contractDate ?? null, tariff, ...first }, dto.firstDueDate);
      if (err) throw new BadRequestException(err);
    }
    const firstChanges = (['firstDueDate', 'firstPeriodAmount', 'payDay'] as const)
      .filter(f => first[f] != null)
      .map(f => ({ field: f, from: null, to: first[f] }));
    const entity = this.projRepo.create({
      name: dto.name.trim(), direction, tariff, note: dto.note ?? null,
      contractDate: dto.contractDate ?? null, archived, multiMonth: !!dto.multiMonth,
      retentionMonths: normRetentionMonths(dto.retentionMonths),
      status, pausedAt: status === 'paused' ? todayISO() : null, position,
      ...first,
      // Первая запись истории — «проект добавлен» с тарифом (02.12.2026);
      // с 18.12.2026 — и первый неполный месяц / день оплаты, если заданы.
      history: [{
        at: new Date().toISOString(), by: actor?.id ?? null, byName: actor?.name ?? null,
        changes: [{ field: 'created', from: null, to: r2(tariff) }, ...firstChanges],
      }],
    });
    // Ждём первую оплату в свой день и на свою сумму — ожидаемый план первого
    // цикла (18.12.2026). Ревью 18.12.2026: проект и план — одной транзакцией:
    // сбой плана не оставляет клиента без плана, а повтор не заводит второго.
    if (direction === 'smm' && (first.firstDueDate || first.firstPeriodAmount != null)) {
      const res = await this.inSmmProjectTx(async (em, lock) => {
        const saved = await em.getRepository(FinanceProject).save(entity);
        await lock(saved.id);
        const plan = await this.syncSmmFirstPeriodPlanIn(em.getRepository(FinancePlannedPayment), saved, null);
        return { saved, plan };
      });
      return { ...res.saved, firstPeriodPlan: res.plan };
    }
    return this.projRepo.save(entity);
  }

  /** Транзакция правки SMM-проекта с его планами (ревью 18.12.2026): lock(id) —
   *  та же очередь по проекту, что у сверки цикла (advisory-lock
   *  'fin-smm:<id>'). Без транзакций (старые тесты) — те же репозитории
   *  сервиса без блокировки. */
  private async inSmmProjectTx<T>(
    fn: (em: { getRepository: EntityManager['getRepository'] }, lock: (id: string) => Promise<void>) => Promise<T>,
  ): Promise<T> {
    if (typeof (this.ds as any)?.transaction !== 'function') {
      const repos = new Map<any, any>([[FinanceProject, this.projRepo], [FinancePlannedPayment, this.ppRepo]]);
      return fn({ getRepository: ((e: any) => repos.get(e)) as any }, async () => undefined);
    }
    return this.ds.transaction(async (em) => fn(em, async (id: string) => {
      await em.query(`SELECT pg_advisory_xact_lock(hashtext($1::text))`, [`fin-smm:${id}`]);
    }));
  }

  /** План первого цикла SMM под «Ждём первую оплату» и сумму первого
   *  неполного месяца (решение владельца 18.12.2026). prev — поля и дата
   *  договора до правки (null — проект только что создан или сверка после
   *  отмены оплаты). Идемпотентно: сравнивает план с нужной суммой и сроком,
   *  повтор ничего не меняет. Результат — для ответа API (firstPeriodPlan):
   *   • 'received' — в первом цикле уже есть полученные оплаты: планы не
   *     трогаем, покрытие пересчитает сверка цикла (вызывающий зовёт
   *     ensureSmmFollowUps);
   *   • 'skipped' — план не поправить: в месяце несколько ожидаемых оплат или
   *     только вторая часть — владелец правит их в «Планировании»;
   *   • 'ok' — план на месте (создан, поправлен или уже был верным).
   *
   *  • Ожидаемого плана первого цикла нет, а поля заданы — создаём план части 1
   *    на cycleTariff со сроком firstDueOf (не авто: это договорённость
   *    владельца, сверка его срок не перепишет). Удалённый вручную план
   *    (dismissed) сверка после отмены оплаты заново не создаёт.
   *  • Есть один ожидаемый план части 1 — сумма = сумма первого месяца, срок =
   *    «Ждём первую оплату», если они заданы. Поле убрали — возвращаем тариф /
   *    дату договора, только если план стоял на прежнем значении этого поля
   *    (его ставила эта логика): ручную договорённость не трогаем.
   *  • Ревью 18.12.2026 (K1): дату договора перенесли в другой месяц —
   *    открытый план первого цикла прежнего месяца переезжает в новый первый
   *    цикл (месяц, срок и сумма — по правилам), второго не создаём. Прежний
   *    уже оплачен — его не трогаем и нового плана первого цикла не создаём. */
  private async syncSmmFirstPeriodPlanIn(
    ppRepo: Repository<FinancePlannedPayment>,
    p: FinanceProject,
    prev: { firstDueDate: string | null; firstPeriodAmount: number | null; contractDate: string | null } | null,
    opts: { dismissed?: SmmCycleState['dismissed'] } = {},
  ): Promise<'ok' | 'skipped' | 'received'> {
    const ym = firstCycleYm(p);
    if (p.direction !== 'smm' || !ym) return 'ok';
    const all = (await ppRepo.find({ where: { projectId: p.id } })) || [];
    const now = firstPeriodFields(p);
    const ruled = !!now.firstDueDate || now.firstPeriodAmount != null;
    const want = cycleTariff(p, ym);
    const nowDue = firstDueOf(p);

    const oldYm = prev ? firstCycleYm({ contractDate: prev.contractDate }) : null;
    if (oldYm && oldYm !== ym) {
      const oldPlans = all.filter(x => x.ym === oldYm);
      if (oldPlans.some(x => x.status === 'received')) return 'received';
      const oldOpen = oldPlans.filter(x => x.status === 'expected');
      if (ruled && oldOpen.length) {
        // В новом месяце уже есть свои планы или в прежнем их несколько —
        // какой из них первый, не угадать: не создаём второй и не оставляем
        // молча — владелец правит в «Планировании» (тост на сайте).
        if (oldOpen.length !== 1 || oldOpen[0].partNo !== 1 || all.some(x => x.ym === ym)) return 'skipped';
        const moved = oldOpen[0];
        moved.ym = ym;
        moved.dueDate = nowDue;
        if (want > 0) moved.amount = want;
        await ppRepo.save(moved);
        return 'ok';
      }
    }

    const plans = all.filter(x => x.ym === ym);
    if (plans.some(x => x.status === 'received')) return 'received';
    const open = plans.filter(x => x.status === 'expected');
    if (!open.length) {
      if (!ruled || want <= 0) return 'ok';
      if ((opts.dismissed || []).some(d => d?.kind === 'next' && d.ym === ym)) return 'ok';
      await ppRepo.save(ppRepo.create({
        projectId: p.id, ym, partNo: 1, amount: want, status: 'expected', dueDate: nowDue, auto: false,
      }));
      return 'ok';
    }
    const single = open.length === 1 && open[0].partNo === 1 ? open[0] : null;
    if (!single) return ruled ? 'skipped' : 'ok';
    let changed = false;
    const wasAmount = r2(Number(single.amount) || 0);
    const amountOurs = now.firstPeriodAmount != null
      || (prev?.firstPeriodAmount != null && Math.abs(wasAmount - prev.firstPeriodAmount) < 0.005);
    if (amountOurs && want > 0 && Math.abs(wasAmount - want) >= 0.005) { single.amount = want; changed = true; }
    const prevDue = prev ? (prev.firstDueDate ?? (prev.contractDate ? String(prev.contractDate).slice(0, 10) : null)) : null;
    const wasDue = single.dueDate ? String(single.dueDate).slice(0, 10) : null;
    const dueOurs = !!now.firstDueDate || (prevDue != null && wasDue === prevDue);
    if (dueOurs && nowDue && wasDue !== nowDue) { single.dueDate = nowDue; changed = true; }
    if (changed) await ppRepo.save(single);
    return 'ok';
  }

  /** actor — кто меняет: запись в историю проекта (02.12.2026). */
  async updateProject(id: string, dto: any, actor?: { id?: string | null; name?: string | null } | null) {
    const p = await this.projRepo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Проект не найден');
    // Первый неполный месяц и день оплаты SMM (18.12.2026) — в чистом виде:
    // «4150.00» из базы и 4150 из формы не отличие.
    const firstBefore = firstPeriodFields(p);
    const contractBefore = p.contractDate ? String(p.contractDate).slice(0, 10) : null;
    const before = {
      name: p.name, direction: p.direction, tariff: p.tariff, contractDate: p.contractDate, status: p.status,
      archived: p.archived, retentionMonths: p.retentionMonths, multiMonth: p.multiMonth, note: p.note,
      ...firstBefore,
    };
    const oldTariff = r2(Number(p.tariff) || 0);
    if (dto.name !== undefined) p.name = String(dto.name).trim();
    if (dto.direction !== undefined && ['smm', 'development', 'design', 'maintenance'].includes(dto.direction)) p.direction = dto.direction;
    if (dto.tariff !== undefined) p.tariff = Number(dto.tariff) || 0;
    if (dto.note !== undefined) p.note = dto.note;
    let contractChanged = false;
    if (dto.contractDate !== undefined) {
      // Ручная правка даты контракта задаёт новую точку отсчёта цикла —
      // катящийся якорь сбрасывается и заново выставится ближайшей оплатой.
      // Та же дата (форма прислала её вместе с другими полями) якорь не
      // трогает (14.11.2026): иначе правка тарифа сдвигала срок оплаты.
      const next = dto.contractDate ? String(dto.contractDate).slice(0, 10) : null;
      const prev = p.contractDate ? String(p.contractDate).slice(0, 10) : null;
      if (next !== prev) {
        p.contractDate = next;
        p.cycleAnchor = null;
        contractChanged = true;
      }
    }
    if (dto.multiMonth !== undefined) p.multiMonth = !!dto.multiMonth;
    if (dto.retentionMonths !== undefined) p.retentionMonths = normRetentionMonths(dto.retentionMonths);
    // SMM: «Ждём первую оплату», сумма первого неполного месяца, день оплаты
    // (решение владельца 18.12.2026). null — очистить (правила прежние).
    if (dto.firstDueDate !== undefined) p.firstDueDate = normFirstDueDate(dto.firstDueDate);
    if (dto.firstPeriodAmount !== undefined) p.firstPeriodAmount = normFirstPeriodAmount(dto.firstPeriodAmount);
    if (dto.payDay !== undefined) p.payDay = normPayDay(dto.payDay);
    // У других направлений этих правил нет (проект перевели из SMM) — поля чистим.
    if (p.direction !== 'smm' && hasFirstPeriodRules(p)) {
      p.firstDueDate = null;
      p.firstPeriodAmount = null;
      p.payDay = null;
    }
    const firstAfter = firstPeriodFields(p);
    const firstChanged = firstAfter.firstDueDate !== firstBefore.firstDueDate
      || firstAfter.firstPeriodAmount !== firstBefore.firstPeriodAmount;
    const payDayChanged = firstAfter.payDay !== firstBefore.payDay;
    // Ревью 18.12.2026: без даты договора поля не действуют, «Ждём оплату» не
    // раньше договора, сумма первого месяца не больше тарифа, дата — понятная.
    // То же и при очистке даты договора у проекта с этими полями.
    if (p.direction === 'smm') {
      const err = firstPeriodError(p, dto.firstDueDate);
      if (err) throw new BadRequestException(err);
    }
    const validStatus = dto.status !== undefined
      && ['lead', 'active', 'paused', 'done', 'archived'].includes(dto.status);
    let nextStatus = validStatus ? dto.status : p.status;
    let nextArchived = dto.archived !== undefined ? !!dto.archived : p.archived;
    if (dto.archived === false) {
      // Явный возврат из архива (кнопка «Вернуть») имеет приоритет: снимаем
      // флаг и, если статус остался «архивным» (archived/done), возвращаем в
      // рабочий. Иначе проект остаётся в списке архива (он включает и done).
      nextArchived = false;
      if (!validStatus && ['archived', 'done'].includes(nextStatus || '')) {
        nextStatus = 'active';
      }
    } else if (nextStatus === 'archived' || dto.archived === true) {
      nextStatus = 'archived';
      nextArchived = true;
    } else if (validStatus) {
      // Явный перевод архивного проекта в рабочий статус тоже восстанавливает его.
      nextArchived = false;
    }
    if (nextStatus !== p.status) {
      const prev = p.status;
      if (nextStatus === 'paused' && prev !== 'paused') {
        p.pausedAt = todayISO();
      } else if (prev === 'paused' && nextStatus !== 'paused') {
        if (nextStatus === 'archived') p.pausedAt = null;
        else await this.resumeFromPause(p);
      }
      p.status = nextStatus;
    }
    p.archived = nextArchived;
    // История (02.12.2026): что поменялось, кто и когда. Новый тариф действует
    // с первого цикла, за который ещё ничего не заплатили.
    const changes = projectChanges(before, p);
    const tariffChanged = r2(Number(p.tariff) || 0) !== oldTariff;
    const plans = tariffChanged ? ((await this.ppRepo.find({ where: { projectId: p.id } })) || []) : null;
    if (plans) {
      const c = changes.find(x => x.field === 'tariff');
      if (c) c.fromYm = tariffStartYm(plans, currentYm());
    }
    if (changes.length) {
      p.history = appendHistory(p.history, {
        at: new Date().toISOString(), by: actor?.id ?? null, byName: actor?.name ?? null, changes,
      });
    }
    // Первый неполный месяц / «Ждём первую оплату» поменяли или прислали (повтор
    // сохранения), или перенесли договор при заданных полях — план первого
    // цикла под них (18.12.2026). Ревью 18.12.2026: проект и план — одной
    // транзакцией, сверка плана идемпотентна.
    const ruledNow = !!firstAfter.firstDueDate || firstAfter.firstPeriodAmount != null;
    const needFirstSync = p.direction === 'smm' && (firstChanged
      || (ruledNow && (contractChanged || dto.firstDueDate !== undefined || dto.firstPeriodAmount !== undefined)));
    let saved: FinanceProject;
    let firstPeriodPlan: 'ok' | 'skipped' | 'received' | undefined;
    if (needFirstSync) {
      const prev = { ...firstBefore, contractDate: contractBefore };
      const res = await this.inSmmProjectTx(async (em, lock) => {
        // Очередь — до записи проекта: сверка цикла держит ту же блокировку и
        // пишет якорь в эту же строку (иначе взаимная блокировка).
        await lock(p.id);
        const s = await em.getRepository(FinanceProject).save(p);
        const ppRepo = em.getRepository(FinancePlannedPayment);
        await this.syncSmmPlansToTariff(s, tariffChanged ? oldTariff : null, plans, ppRepo);
        return { s, plan: await this.syncSmmFirstPeriodPlanIn(ppRepo, s, prev) };
      });
      saved = res.s;
      firstPeriodPlan = res.plan;
    } else {
      saved = await this.projRepo.save(p);
      if (saved.direction === 'smm') await this.syncSmmPlansToTariff(saved, tariffChanged ? oldTariff : null, plans);
    }
    // Уже есть оплата первого цикла — пересчитать покрытие сверкой. День
    // оплаты поменяли — сверка ставит срок ожидаемого авто-плана на число
    // месяца; планов за уже покрытые циклы и раньше стоящего плана она не
    // создаёт (ревью 18.12.2026).
    const followUps = contractChanged || firstPeriodPlan === 'received' || payDayChanged;
    if (contractChanged && saved.direction === 'smm') {
      // Правка даты договора авторитетна и после сверки (15.11.2026): оплаты
      // до сегодняшнего дня больше не задают день цикла (recomputeSmmAnchor),
      // а авто-план следующего цикла сразу встаёт на новый день.
      await this.setSmmContractFrom(saved.id, todayISO());
    }
    if (followUps && saved.direction === 'smm') await this.ensureSmmFollowUps(saved.id);
    // Результат плана первого цикла — сайту: 'skipped' — показать владельцу,
    // что план надо поправить в «Планировании» (ревью 18.12.2026).
    return firstPeriodPlan ? { ...saved, firstPeriodPlan } : saved;
  }

  /** История изменений проекта: новые записи сверху (02.12.2026). */
  async projectHistory(id: string) {
    const p = await this.projRepo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Проект не найден');
    return { id: p.id, tariff: r2(Number(p.tariff) || 0), history: [...(p.history || [])].reverse() };
  }

  /** Ожидаемые платежи SMM — под тариф (02.12.2026): только циклы, где клиент
   *  ещё ничего не платил и стоит один платёж. Авто-план (его ставит система
   *  по тарифу) — всегда по тарифу своего цикла; ручной — только если в нём
   *  стоял ровно старый тариф: договорённость на другую сумму не трогаем. */
  private async syncSmmPlansToTariff(
    p: FinanceProject, oldTariff: number | null, known?: FinancePlannedPayment[] | null,
    // Репозиторий транзакции правки проекта (18.12.2026); без него — сервиса.
    repo?: Repository<FinancePlannedPayment>,
  ): Promise<number> {
    const ppRepo = repo ?? this.ppRepo;
    const plans = known ?? ((await ppRepo.find({ where: { projectId: p.id } })) || []);
    const paid = new Set(plans.filter(x => x.status === 'received').map(x => x.ym));
    // Решение владельца 18.12.2026: план первого неполного месяца стоит на его
    // сумме — под новый тариф его не подгоняем.
    const keepYm = firstPeriodAmountOf(p) != null ? firstCycleYm(p) : null;
    const fix: FinancePlannedPayment[] = [];
    for (const x of plans) {
      if (x.status !== 'expected' || paid.has(x.ym) || x.partNo !== 1) continue;
      if (keepYm && x.ym === keepYm) continue;
      if (plans.filter(y => y.ym === x.ym).length !== 1) continue;
      const want = tariffFor(p, x.ym);
      const cur = r2(Number(x.amount) || 0);
      if (want <= 0 || Math.abs(cur - want) < 0.005) continue;
      if (!x.auto && !(oldTariff != null && Math.abs(cur - oldTariff) < 0.005)) continue;
      x.amount = want;
      fix.push(x);
    }
    if (fix.length) await ppRepo.save(fix);
    return fix.length;
  }

  /** Возврат проекта с паузы: сроки замороженных ожидаемых платежей и якорь
   *  SMM-цикла сдвигаются на длительность паузы — без ложной «просрочки»
   *  за время простоя. Планы без dueDate (ячейки матриц Dev/Design) не
   *  трогаем — их месяцы правят вручную.
   *
   *  SMM (15.11.2026): сверка выводит якорь из дат оплат и раньше теряла
   *  сдвиг — появлялся второй план цикла, срок откатывался (сразу
   *  «просрочено») или дублировалась часть 2. Теперь пауза запоминается в
   *  состоянии цикла, сверка прибавляет её к срокам сама, а месяц плана (это
   *  цикл, по нему сверка находит план) остаётся прежним. */
  private async resumeFromPause(p: FinanceProject) {
    const pausedAt = p.pausedAt;
    p.pausedAt = null;
    if (!pausedAt) return;
    const shift = Math.max(0, Math.round(
      (Date.parse(todayISO() + 'T00:00:00Z') - Date.parse(pausedAt + 'T00:00:00Z')) / 86400000));
    if (shift <= 0) return;
    const isSmm = p.direction === 'smm';
    const pps = await this.ppRepo.find({ where: { projectId: p.id, status: 'expected' } });
    const shifted = pps.filter(pp => pp.dueDate);
    for (const pp of shifted) {
      pp.dueDate = addDays(pp.dueDate as string, shift);
      if (!isSmm) pp.ym = ymOf(pp.dueDate);
    }
    if (shifted.length) await this.ppRepo.save(shifted);
    if (isSmm) {
      await this.pushSmmCycleMark(p.id, 'pauses', { from: String(pausedAt).slice(0, 10), days: shift });
    } else if (p.cycleAnchor) {
      p.cycleAnchor = addDays(p.cycleAnchor, shift);
    }
  }
  async removeProject(id: string) {
    const p = await this.projRepo.findOne({ where: { id } });
    if (!p) throw new NotFoundException('Проект не найден');
    // Финансовая история неизменна: «удаление» только архивирует справочник.
    p.archived = true;
    p.status = 'archived';
    p.pausedAt = null;
    await this.projRepo.save(p);
    return { ok: true, archived: true };
  }

  // Сотрудники
  listEmployees() { return this.empRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } }); }

  // ─── Опоздания: решение по каждому дню ───────────────────────────────
  //
  //  Копилка за месяц не работала: провести можно было только всё разом,
  //  отменить — никак. Теперь день разбирается в тот же день, и по каждому
  //  человеку остаётся решение: оштрафован или прощён.

  /** Кто опоздал в этот день и что с ним решено.
   *
   *  Смены читаем прямым запросом: зависимость от модуля смен ради одного
   *  списка не нужна, а кольца в графе модулей нам уже дорого обходились.
   *  Порог тот же, что в табеле: начало смены этого человека плюс допуск —
   *  по графику, который действовал В ЭТОТ ДЕНЬ. Дни с отгулом, отпуском и
   *  больничным не считаются опозданием вовсе. */
  async lateOfDay(date?: string, amountOverride?: number) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(date || '')
      ? (date as string)
      : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dushanbe' });
    // Сумма — из настроек смен, а не жёсткие 100 (15.11.2026); 0 — штраф
    // за опоздание выключен. Явная сумма (> 0) — только если её передали.
    const amountPerLate = amountOverride != null && Number.isFinite(Number(amountOverride)) && Number(amountOverride) > 0
      ? r2(amountOverride)
      : await this.configuredFineAmount();
    // Порог у каждого свой: смена начинается когда начинается ИМЕННО у него,
    // «плавающим» (выездные съёмки) опоздание не считается вовсе, а день с
    // отгулом или одобренной заранее просьбой «приду позже» не считается.
    // "startedAt" — timestamp БЕЗ пояса, в нём лежит время по Гринвичу (UTC).
    // Поэтому сначала говорим базе «это UTC», и только потом переводим в
    // Душанбе. Одно «AT TIME ZONE 'Asia/Dushanbe'» делает обратное: считает
    // гринвичское время душанбинским и сдвигает его на 5 часов НАЗАД — пришёл
    // в 08:35, а система видела 22:35 и штрафовала тех, кто пришёл вовремя
    // (10–12.11.2026).
    const rows: Array<{ userId: string; name: string; role: string; first: string; startTime: string; grace: number; floating: boolean; workdays: string; excused: boolean }> = await this.ds.query(
      `SELECT s."employeeId" AS "userId", u."name", u."role",
              to_char((min(s."startedAt") AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dushanbe', 'HH24:MI') AS first,
              COALESCE(CASE WHEN p."followsCompany" THEN NULL ELSE p."startTime" END, c."startTime", '09:00') AS "startTime",
              COALESCE(CASE WHEN p."followsCompany" THEN NULL ELSE p."graceMinutes" END, c."graceMinutes", 30) AS grace,
              COALESCE(CASE WHEN p."followsCompany" THEN NULL ELSE p."floating" END, c."floating", false) AS floating,
              COALESCE(CASE WHEN p."followsCompany" THEN NULL ELSE p."workdays" END, c."workdays", '1,2,3,4,5,6') AS workdays,
              EXISTS (SELECT 1 FROM late_notices n
                       WHERE n."userId"::text = s."employeeId"::text AND n."date" = $1::date
                         AND n."status" = 'approved') AS excused
         FROM work_shifts s
         JOIN users u ON u.id = s."employeeId"
         -- График, действовавший В ЭТОТ ДЕНЬ: из строк с "validFrom" не позже
         -- дня берём самую свежую. p — личная, c — общая (у общей "userId"
         -- пустой). Личная сильнее, а пометка "followsCompany" возвращает
         -- человека к общей. Без этого сентябрьская правка меняла бы
         -- августовские опоздания.
         LEFT JOIN LATERAL (
           SELECT x."startTime", x."graceMinutes", x."floating", x."workdays", x."followsCompany"
             FROM work_schedules x
            WHERE x."userId" = s."employeeId" AND x."validFrom" <= $1
            ORDER BY x."validFrom" DESC LIMIT 1) p ON true
         LEFT JOIN LATERAL (
           SELECT x."startTime", x."graceMinutes", x."floating", x."workdays"
             FROM work_schedules x
            WHERE x."userId" IS NULL AND x."validFrom" <= $1
            ORDER BY x."validFrom" DESC LIMIT 1) c ON true
        WHERE s."date" = $1
          AND NOT EXISTS (
            SELECT 1 FROM shift_absences a
             WHERE a."employeeId"::text = s."employeeId"::text AND a."date" = s."date")
        GROUP BY s."employeeId", u."name", u."role",
                 p."startTime", p."graceMinutes", p."floating", p."workdays", p."followsCompany",
                 c."startTime", c."graceMinutes", c."floating", c."workdays"`,
      [day],
    );
    const dow = (() => { const d = new Date(`${day}T00:00:00`).getDay(); return d === 0 ? 7 : d; })();
    const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const late = rows.filter(r => {
      if (r.floating || r.excused) return false;
      if (!String(r.workdays).split(',').map(x => Number(x.trim())).includes(dow)) return false;
      return mins(r.first) > mins(r.startTime) + Number(r.grace || 0);
    });
    const decisions = await this.lateRepo.find({ where: { date: day } });
    const emps = await this.empRepo.find();
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const items = late.map(r => {
      const emp = emps.find(e => e.userId === r.userId) || null;
      const d = decisions.find(x => x.userId === r.userId) || null;
      return {
        userId: r.userId,
        name: r.name,
        role: r.role,
        arrivedAt: r.first,
        startsAt: r.startTime,
        lateMinutes: toMin(r.first) - toMin(r.startTime),
        employeeId: emp?.id ?? null,
        // Без строки в ведомости штраф провести некуда — говорим об этом
        // прямо, а не молча пропускаем человека.
        linked: !!emp,
        decision: d?.decision ?? null,
        amount: d ? r2(Number(d.amount) || 0) : amountPerLate,
      };
    }).sort((a, b) => b.lateMinutes - a.lateMinutes);
    return {
      date: day,
      amountPerLate,
      pending: items.filter(i => !i.decision),
      fined: items.filter(i => i.decision === 'fined'),
      forgiven: items.filter(i => i.decision === 'forgiven'),
    };
  }

  /** Сумма штрафа за опоздание из настроек смен (15.11.2026). Настроенный 0
   *  — штраф выключен (раньше «0 || 100» превращал его в 100). Нет строки
   *  настроек — 100, как default колонки.
   *  QA 17.12.2026: ошибка базы больше не превращается в 100 — раньше любой
   *  сбой молча подменял настроенную сумму (и 0 = «штраф выключен») сотней.
   *  Теперь — ошибка 503: штраф не проводится, сбой виден в журнале ошибок. */
  private async configuredFineAmount(): Promise<number> {
    let rows: Array<{ fineAmount: string | number | null }>;
    try {
      rows = await this.ds.query(`SELECT "fineAmount" FROM shift_settings LIMIT 1`);
    } catch (e: any) {
      this.logger.error(`shift_settings.fineAmount не прочитан: ${String(e?.message || e).slice(0, 200)}`);
      throw new ServiceUnavailableException(FINE_SETTINGS_UNREADABLE);
    }
    if (!rows?.length || rows[0].fineAmount == null) return 100;
    const n = Number(rows[0].fineAmount);
    return Number.isFinite(n) && n >= 0 ? r2(n) : 100;
  }

  /** Оштрафовать выбранных за этот день. */
  async applyLateFines(dto: { date?: string; amount?: number; userIds?: string[] }, byId?: string) {
    const requested = Number(dto.amount);
    const amount = Number.isFinite(requested) && requested > 0 ? r2(requested) : await this.configuredFineAmount();
    if (!(amount > 0)) throw new BadRequestException('Штраф за опоздание выключен (сумма 0 в настройках смен) — укажите сумму');
    const view = await this.lateOfDay(dto.date, amount);
    const ym = view.date.slice(0, 7);
    let created = 0;
    const finedUserIds: string[] = [];
    const skippedFrozen: string[] = [];
    for (const item of view.pending) {
      if (dto.userIds?.length && !dto.userIds.includes(item.userId)) continue;
      if (!item.employeeId) continue;
      // Месяц сотрудника уже выплачен и зафиксирован снимком (11.12.2026):
      // штраф туда не впишешь. Раньше запись штрафа падала с ошибкой, и цикл
      // обрывался — остальные опоздавшие (и автоштраф по крону) оставались
      // без штрафа. Теперь человека пропускаем — он остаётся в «не разобрано»,
      // решение за владельцем, — и идём дальше.
      const target = await this.empRepo.findOne({ where: { id: item.employeeId } });
      if (target && snapOf(target, ym)) {
        this.logger.warn(`Штраф за опоздание ${view.date}: месяц ${ym} у сотрудника ${item.employeeId} уже выплачен — пропущен`);
        skippedFrozen.push(item.userId);
        continue;
      }
      const note = `Опоздание ${view.date.slice(8, 10)}.${view.date.slice(5, 7)} — пришёл в ${item.arrivedAt}`;
      // Сначала решение — оно уникально по человеку и дню (15.11.2026): крон
      // и ручное «Оштрафовать» одновременно больше не пишут штраф дважды —
      // второй упирается в уникальный индекс и человека пропускает.
      let decisionId: string;
      try {
        const decision = await this.lateRepo.save(this.lateRepo.create({
          userId: item.userId, date: view.date, decision: 'fined',
          employeeId: item.employeeId, entryId: null,
          amount, ym, createdById: byId ?? null,
        }));
        decisionId = decision.id;
      } catch (e: any) {
        if ((e?.code ?? e?.driverError?.code) === '23505') continue; // уже решено параллельно
        throw e;
      }
      try {
        await this.addEmployeeDeduction(item.employeeId, {
          kind: 'fine', ym, amount, date: view.date, note,
        });
      } catch (e) {
        // Штраф не записался (например, период закрыт) — решение снимаем,
        // человек остаётся в списке «не разобрано».
        await this.lateRepo.delete({ id: decisionId }).catch(() => undefined);
        throw e;
      }
      // id записи журнала нужен для отмены: находим свежесозданную по дате и
      // комментарию — разбирать текст при отмене потом не придётся.
      const emp = await this.empRepo.findOne({ where: { id: item.employeeId } });
      const entry = readDeductionEntries(emp as any, 'fineEntries', 'fines', ym)
        .filter(e => e.date === view.date && e.note === note)
        .slice(-1)[0];
      await this.lateRepo.update({ id: decisionId }, { entryId: entry?.id ?? null });
      created++;
      finedUserIds.push(item.userId);
    }
    return { ok: true, created, date: view.date, finedUserIds, skippedFrozen: skippedFrozen.length };
  }

  /** Простить: день разобран, завтра в списке не всплывёт. */
  async forgiveLate(dto: { date?: string; userIds?: string[] }, byId?: string) {
    const view = await this.lateOfDay(dto.date);
    let forgiven = 0;
    for (const item of view.pending) {
      if (dto.userIds?.length && !dto.userIds.includes(item.userId)) continue;
      await this.lateRepo.save(this.lateRepo.create({
        userId: item.userId, date: view.date, decision: 'forgiven',
        employeeId: item.employeeId, entryId: null, amount: 0,
        ym: view.date.slice(0, 7), createdById: byId ?? null,
      }));
      forgiven++;
    }
    return { ok: true, forgiven, date: view.date };
  }

  /** Итог дня: штрафуем тех, кто опоздал и не предупредил заранее.
   *
   *  Час запуска и сумма — в настройках смен; крон ходит каждый час и
   *  делает работу только в свой час. Человеку сразу уходит сообщение:
   *  узнавать о штрафе в день зарплаты — худшее, что может быть. */
  @Cron('5 * * * *', { timeZone: 'Asia/Dushanbe' })
  async autoFineLate() {
    // QA 17.12.2026: сбой (например, настройки смен не прочитались) — штраф не
    // проводим, ошибку пишем в журнал ошибок CRM, крон не роняем.
    try {
      await this.runAutoFineLate();
    } catch (e: any) {
      await reportFinanceCronFailure(this.logger, this.crmErrors, 'auto-fine-late', 'автоштраф за опоздание не проведён', e);
    }
  }

  private async runAutoFineLate() {
    const cfg: Array<{ autoFine: boolean; fineAmount: string; runHour: number; noticeDaysBefore: number }> =
      await this.ds.query(`SELECT "autoFine", "fineAmount", "runHour", "noticeDaysBefore" FROM shift_settings LIMIT 1`);
    const st = cfg[0];
    if (!st?.autoFine) return;
    const nowHour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dushanbe', hour: '2-digit', hour12: false }));
    if (nowHour !== Number(st.runHour)) return;
    // Настроенная сумма как есть (15.11.2026): 0 — автоштраф не выставляем
    // (раньше «0 || 100» штрафовал на 100).
    const amount = r2(Number(st.fineAmount));
    if (!(amount > 0)) return;
    const view = await this.lateOfDay(undefined, amount);
    if (!view.pending.length) return;
    const res = await this.applyLateFines({ date: view.date, amount });
    // Сообщение только тем, кому штраф реально прошёл (параллельно решённых
    // вручную — простили или уже оштрафовали — пропускаем).
    const fined = new Set(res.finedUserIds);
    for (const item of view.pending) {
      if (!item.employeeId || !fined.has(item.userId)) continue;
      await this.telegram.sendToUser(
        item.userId,
        `Штраф за опоздание ${view.date.slice(8, 10)}.${view.date.slice(5, 7)} — ${amount} с.\n` +
        `Смена начинается в ${item.startsAt}, вы отметились в ${item.arrivedAt}. Предупреждать о позднем приходе нужно заранее — тогда штрафа нет.`,
      ).catch(() => undefined);
    }
    this.logger.log(`Авто-штрафы за ${view.date}: ${res.created}${res.skippedFrozen ? `, пропущено (месяц уже выплачен): ${res.skippedFrozen}` : ''}`);
  }

  /** Отменить решение: штраф уходит из журнала, человек снова в списке. */
  async cancelLateDecision(dto: { date?: string; userId?: string }) {
    // QA 17.12.2026: без даты или сотрудника TypeORM выбрасывает undefined из
    // условия, и findOne находил ЛЮБОЕ решение — отменялся чужой штраф.
    const date = typeof dto?.date === 'string' ? dto.date : '';
    const userId = typeof dto?.userId === 'string' ? dto.userId : '';
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) || !UUID_RE.test(userId)) {
      throw new BadRequestException('Укажите дату и сотрудника');
    }
    const row = await this.lateRepo.findOne({ where: { date, userId } });
    if (!row) throw new BadRequestException('Решение не найдено');
    if (row.decision === 'fined' && row.employeeId && row.entryId) {
      // Закрытый месяц не трогаем: после выплаты зарплата зафиксирована
      // снапшотом, и удаление записи ничего бы не изменило.
      await this.assertPayrollPeriodOpen(row.ym || date.slice(0, 7));
      await this.removeEmployeeDeduction(row.employeeId, row.entryId, { kind: 'fine', ym: row.ym || undefined });
    }
    await this.lateRepo.delete({ id: row.id });
    return { ok: true };
  }

  /** Отмена ВСЕХ штрафов за опоздание 10–12.11.2026 — решение владельца.
   *
   *  В эти дни список опоздавших считался по неверному времени (см.
   *  lateOfDay): штраф получали пришедшие вовремя, а опоздавшие — нет.
   *  Решение не удаляем, а переводим в «прощено»: по верному времени
   *  действительно опоздавший иначе снова всплыл бы в списке, а владелец
   *  решил простить эти дни целиком. Сначала убираем запись из журнала, потом
   *  меняем решение — если упадёт посередине, повтор доделает без вреда. */
  async refundWrongLateFines(from = '2026-11-10', to = '2026-11-12') {
    const rows = await this.lateRepo.createQueryBuilder('d')
      .where('d.decision = :fined', { fined: 'fined' })
      .andWhere('d.date BETWEEN :from AND :to', { from, to })
      .orderBy('d.date', 'ASC')
      .getMany();
    let refunded = 0;
    let failed = 0;
    const byUser = new Map<string, { dates: string[]; total: number }>();
    for (const row of rows) {
      try {
        const date = String(row.date).slice(0, 10);
        const ym = row.ym || date.slice(0, 7);
        if (row.employeeId) {
          await this.assertPayrollPeriodOpen(ym);
          let ids = row.entryId ? [row.entryId] : [];
          if (!ids.length) {
            // Запись не нашлась при начислении — ищем её так же, как её
            // создавал applyLateFines: тот же день и «Опоздание …» в комментарии.
            const emp = await this.empRepo.findOne({ where: { id: row.employeeId } });
            ids = readDeductionEntries(emp as any, 'fineEntries', 'fines', ym)
              .filter(e => e.date === date && String(e.note || '').startsWith('Опоздание '))
              .map(e => e.id);
          }
          for (const entryId of ids) {
            await this.removeEmployeeDeduction(row.employeeId, entryId, { kind: 'fine', ym });
          }
        }
        await this.lateRepo.update({ id: row.id }, { decision: 'forgiven', amount: 0, entryId: null });
        refunded++;
        const acc = byUser.get(row.userId) || { dates: [], total: 0 };
        acc.dates.push(`${date.slice(8, 10)}.${date.slice(5, 7)}`);
        acc.total = r2(acc.total + (Number(row.amount) || 0));
        byUser.set(row.userId, acc);
      } catch (e: any) {
        failed++;
        this.logger.warn(`refund late fine ${row.id} failed: ${String(e?.message || e).slice(0, 160)}`);
      }
    }
    let notified = 0;
    for (const [userId, { dates, total }] of byUser) {
      const list = dates.length > 1 ? `${dates.slice(0, -1).join(', ')} и ${dates[dates.length - 1]}` : dates[0];
      const text = dates.length > 1
        ? `✅ Штрафы за опоздание ${list} (всего ${total} с.) отменены — это была ошибка системы: она неверно считала время прихода. В зарплате их больше нет. Извините.`
        : `✅ Штраф за опоздание ${list} (${total} с.) отменён — это была ошибка системы: она неверно считала время прихода. В зарплате его больше нет. Извините.`;
      await this.telegram.sendToUser(userId, text).then(() => { notified++; }).catch(() => undefined);
    }
    return { refunded, failed, notified };
  }

  // ─── ЛИЧНАЯ ЗАРПЛАТА: сотрудник видит только свою строку ведомости ─────
  /** Ищем строку по привязке к аккаунту. Привязки нет — один раз
   *  сопоставляем по ТОЧНОМУ совпадению имени и запоминаем результат.
   *  Совпадение должно быть единственным с обеих сторон: два одинаковых
   *  имени не сопоставляем вовсе — пусть владелец свяжет вручную. */
  /** Строки ведомости, привязанные к ОТКЛЮЧЁННЫМ аккаунтам, считаем свободными
   *  (только в памяти — в базу пишется лишь та, что нашла нового хозяина).
   *  Чаще всего это старый аккаунт того же человека: ему завели новый, а
   *  строка осталась на старом — и в профиле «зарплата не привязана», а в
   *  настройках строку не видно, потому что она «занята». Перепривязка идёт
   *  только по тем же строгим правилам имени и единственному кандидату. */
  private async freeInactiveLinks(emps: FinanceEmployee[]): Promise<FinanceEmployee[]> {
    const ids = [...new Set(emps.map(e => e.userId).filter(Boolean) as string[])];
    if (!ids.length) return emps;
    const off: Array<{ id: string }> = await this.ds.query(
      `SELECT id FROM users WHERE id = ANY($1::uuid[]) AND "isActive" = false`, [ids]);
    const offIds = new Set(off.map(r => r.id));
    if (offIds.size) for (const e of emps) if (e.userId && offIds.has(e.userId)) e.userId = null as any;
    return emps;
  }

  private async resolveMyEmployee(userId: string): Promise<FinanceEmployee | null> {
    const linked = await this.empRepo.findOne({ where: { userId } });
    if (linked) return linked;
    const me: Array<{ name: string }> = await this.ds.query(
      `SELECT name FROM users WHERE id = $1`, [userId]);
    // Отключённые аккаунты (часто — старый аккаунт того же человека) не
    // считаются тёзками: раньше такой «двойник» блокировал привязку, и
    // человек не видел зарплату (Рохила, 02.10.2026).
    const users: Array<{ id: string; name: string }> = await this.ds.query(
      `SELECT id, name FROM users WHERE "isActive" IS DISTINCT FROM false OR id = $1`, [userId]);
    const emps = await this.freeInactiveLinks(await this.empRepo.find());
    const found = matchEmployeeToUser({ id: userId, name: me[0]?.name || '' }, users, emps);
    if (!found) return null;
    found.userId = userId;
    // Уникальный индекс: если этот аккаунт кто-то занял параллельно —
    // просто считаем, что привязки нет, и ничего не ломаем.
    try { await this.empRepo.save(found); } catch { return null; }
    await this.logAutoLink(userId, found.id);
    return found;
  }

  /** Привязка строки ведомости к аккаунту по имени — запись в журнал
   *  финансов (28.11.2026): имя аккаунта может поменять не только сам
   *  человек, поэтому каждая такая привязка должна быть видна основателю.
   *  «Войти как» следов не оставляет — как и весь журнал. */
  private async logAutoLink(userId: string, employeeId: string) {
    if (impersonationStore.getStore()) return;
    try {
      const repo = this.ds.getRepository(FinanceActivity);
      await repo.save(repo.create({
        userId, action: 'Зарплатная строка привязана к аккаунту по имени', route: 'AUTO employee-link',
        details: { employeeId } as any,
      }));
    } catch (e: any) {
      this.logger.warn(`employee auto-link activity log failed: ${e?.message || e}`);
    }
  }

  /** Разовая достройка привязок при старте. Без неё человек увидит свою
   *  зарплату только после того, как САМ откроет профиль, а владелец до
   *  этого момента видит его как «не привязан» и идёт связывать руками. */
  private async backfillEmployeeLinks() {
    const emps = await this.freeInactiveLinks(await this.empRepo.find());
    if (!emps.some(e => !e.userId)) return;
    const users: Array<{ id: string; name: string }> = await this.ds.query(
      `SELECT u.id, u.name FROM users u
        WHERE u."isActive" IS DISTINCT FROM false
          AND NOT EXISTS (SELECT 1 FROM finance_employees fe WHERE fe."userId" = u.id)`);
    let linked = 0;
    for (const u of users) {
      const hit = matchEmployeeToUser(u, users, emps);
      if (!hit) continue;
      hit.userId = u.id;
      try { await this.empRepo.save(hit); linked++; }
      catch { hit.userId = null; continue; }
      await this.logAutoLink(u.id, hit.id);
    }
    if (linked) this.logger.log(`Зарплатные строки привязаны к аккаунтам: ${linked}`);
  }


  /** Зарплата запрашивающего за месяц + история закрытых месяцев.
   *  Цифры считает тот же код строки ведомости (salaryRowOf), что видит
   *  владелец, — расхождений быть не может; наружу отдаём ровно одну строку
   *  и только нужные поля.
   *
   *  С 08.11.2026 считаем только свою строку: раньше ради неё собиралась вся
   *  ведомость (все сотрудники, все рассрочки, все выплаты месяца), а чтение
   *  статуса периода ещё и создавало строки периодов в базе. Строке нужны
   *  лишь её операции и рассрочки — их и грузим. Кэша нет: зарплаты между
   *  людьми не делим. */
  async mySalary(userId: string, ym?: string) {
    const month = YM_RE.test(ym || '') ? (ym as string) : currentYm();
    const emp = await this.resolveMyEmployee(userId);
    if (!emp) return { linked: false, ym: month, employee: null, row: null, history: [] };
    const { from, to } = monthRange(month);
    const [salaryTx, insts, vacCtx, empTxRaw] = await Promise.all([
      this.salaryTxForMonth(month, emp.id),
      this.installmentsOf(emp.id),
      this.vacationContext(from, to),
      // Все выплаты человеку — для истории закрытых месяцев (15.11.2026).
      this.txRepo.find({ where: { employeeId: emp.id, type: FinanceTxType.EXPENSE } as any }),
    ]);
    const empTx = this.active(empTxRaw);
    // В ведомости строка есть, только если человек работал в этом месяце.
    const found: any = workedInFinanceMonth(emp, month)
      ? this.salaryRowOf(emp, month, { salaryTx, instMap: new Map([[emp.id, insts]]), vacCtx })
      : null;
    const row = found ? {
      ym: month,
      salary: found.salary, advance: found.advance, bonus: found.bonus,
      fine: found.fine, vacation: found.vacation, paid: found.paid,
      installment: found.installment ?? 0,
      installmentParts: (found.installmentParts || []).filter((x: any) => x.amount > 0)
        // received — «удержано» вместо «на рассрочку» (02.12.2026).
        .map((x: any) => ({ id: x.id, name: x.name, amount: x.amount, received: !!x.received })),
      toPay: found.toPay, frozen: found.frozen, paidAt: found.paidAt ?? null,
      advanceEntries: found.advanceEntries || [],
      bonusEntries: found.bonusEntries || [],
      fineEntries: found.fineEntries || [],
      vacationEntries: found.vacationEntries || [],
    } : null;
    const snaps = emp.salarySnapshots || {};
    const history = Object.keys(snaps)
      .filter(k => YM_RE.test(k) && k !== month)
      .sort().reverse().slice(0, 12)
      .map(k => {
        const s: any = snaps[k] || {};
        // Как в истории выплат владельца (employeePayoutHistory), 15.11.2026:
        // оклад — установленная ставка месяца (в старых снимках там мог
        // лежать аванс или остаток), «выплачено» — снимок, сверенный с
        // операциями (в старых снимках paid был без аванса).
        const periodTx = empTx.filter(t => salaryYmOf(t) === k);
        const operationPaid = r2(periodTx.reduce((sum, t) => sum + Number(t.amount), 0));
        const operationAdvance = r2(periodTx.filter(isAdvanceTx).reduce((sum, t) => sum + Number(t.amount), 0));
        return {
          ym: k,
          salary: salaryForMonth(emp, k), bonus: r2(Number(s.bonus) || 0),
          advance: r2(Number(s.advance) || 0), fine: r2(Number(s.fine) || 0),
          vacation: r2(Number(s.vacation) || 0), installment: snapInstallment(s),
          paid: recordedSalarySnapshotPaid(s, operationPaid, operationAdvance),
          paidAt: s.paidAt ?? null,
        };
      });
    // Свои рассрочки — только просмотр: менять суммы может лишь владелец.
    const installments = insts
      .map(i => this.installmentPersonalView(i, emp))
      // закрытую показываем ещё пару месяцев — человеку видно, что всё
      .filter(v => !v.done || (!!v.lastAt && v.lastAt >= shiftYm(currentYm(), -2)));
    return {
      linked: true, ym: month,
      employee: {
        name: emp.name, role: emp.role, category: emp.category ?? null,
        hireDate: emp.hireDate, status: emp.status,
        salary: r2(Number(emp.salary) || 0),
      },
      row, history, installments,
    };
  }
  private normStatus(v: any): 'active' | 'fired' { return v === 'fired' || v === 'inactive' ? 'fired' : 'active'; }
  /** Аккаунт может стоять максимум у одной строки ведомости: иначе человек
   *  в своём профиле увидит две разные «свои» зарплаты. */
  private async assertUserLinkFree(userId: string, exceptId?: string) {
    const taken = await this.empRepo.findOne({ where: { userId } });
    if (taken && taken.id !== exceptId) {
      throw new BadRequestException(`Этот аккаунт уже привязан к сотруднику «${taken.name}»`);
    }
  }
  /** Готовит salaryHistory с учётом плана будущих окладов. Прошлые/текущие
   * ставки (ym <= текущего месяца) сохраняются как есть, будущие (ym >
   * текущего) полностью заменяются переданным планом. Текущий оклад не
   * трогаем — план влияет только на свой месяц и дальше. */
  private async applyPlannedSalaries(
    existing: Record<string, number> | null,
    planned: unknown,
  ): Promise<Record<string, number>> {
    const cur = currentYm();
    const cleaned: Record<string, number> = {};
    if (planned && typeof planned === 'object') {
      for (const [ym, raw] of Object.entries(planned as Record<string, unknown>)) {
        if (!YM_RE.test(ym)) throw new BadRequestException(`Неверный месяц плана: «${ym}»`);
        if (ym <= cur) throw new BadRequestException('Планировать оклад можно только на будущие месяцы');
        const amount = Number(raw);
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new BadRequestException(`Неверная сумма плана для ${ym}`);
        }
        await this.assertPayrollPeriodOpen(ym);
        cleaned[ym] = Math.round(amount * 100) / 100;
      }
    }
    const base = Object.fromEntries(
      Object.entries(existing || {}).filter(([ym]) => ym <= cur),
    );
    return { ...base, ...cleaned };
  }

  async createEmployee(dto: any) {
    if (!dto.name?.trim()) throw new BadRequestException('Имя обязательно');
    const position = await this.empRepo.count();
    const salary = Number(dto.salary) || 0;
    const status = this.normStatus(dto.status);
    const hireDate = dto.hireDate ?? null;
    const terminationDate = dto.terminationDate ?? (status === 'fired' ? todayISO() : null);
    if (status === 'active' && terminationDate) {
      throw new BadRequestException('У активного сотрудника не может быть даты увольнения');
    }
    if (hireDate && terminationDate && terminationDate < hireDate) {
      throw new BadRequestException('Дата увольнения не может быть раньше даты приёма');
    }
    const effectiveYm = YM_RE.test(dto.salaryEffectiveYm || '')
      ? dto.salaryEffectiveYm : ymOf(dto.hireDate || todayISO());
    await this.assertPayrollPeriodOpen(effectiveYm);
    const salaryHistory = dto.plannedSalaries !== undefined
      ? await this.applyPlannedSalaries({ [effectiveYm]: salary }, dto.plannedSalaries)
      : { [effectiveYm]: salary };
    const userId = dto.userId || null;
    if (userId) await this.assertUserLinkFree(userId);
    return this.empRepo.save(this.empRepo.create({
      name: dto.name.trim(), role: dto.role ?? null, userId, salary,
      salaryHistory,
      advance: Number(dto.advance) || 0, hireDate,
      terminationDate, employmentHistory: null,
      category: (dto.category ?? '').trim() || null,
      status, position,
    }));
  }
  async updateEmployee(id: string, dto: any) {
    // Строка сотрудника под блокировкой до сохранения (15.11.2026): правка
    // карточки сохраняет всю строку, и без блокировки затирала параллельно
    // записанные штрафы, бонусы и снапшоты выплат (jsonb той же строки).
    return this.ds.transaction(em => this.updateEmployeeIn(em, id, dto));
  }
  private async updateEmployeeIn(em: EntityManager, id: string, dto: any) {
    const repo = em.getRepository(FinanceEmployee);
    const e = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!e) throw new NotFoundException('Сотрудник не найден');
    const oldStatus = e.status;
    const oldHireDate = e.hireDate;
    const oldTerminationDate = e.terminationDate;
    if (dto.name !== undefined) e.name = String(dto.name).trim();
    if (dto.role !== undefined) e.role = dto.role;
    if (dto.userId !== undefined) {
      const userId = dto.userId || null;
      if (userId) await this.assertUserLinkFree(userId, e.id);
      e.userId = userId;
    }
    if (dto.category !== undefined) e.category = String(dto.category ?? '').trim() || null;
    if (dto.salary !== undefined) {
      const salary = Number(dto.salary) || 0;
      const changed = salary !== Number(e.salary);
      const effectiveYm = YM_RE.test(dto.salaryEffectiveYm || '') ? dto.salaryEffectiveYm : currentYm();
      if (changed || dto.salaryEffectiveYm) await this.assertPayrollPeriodOpen(effectiveYm);
      e.salary = salary;
      if (changed || dto.salaryEffectiveYm) e.salaryHistory = { ...(e.salaryHistory || {}), [effectiveYm]: salary };
    }
    // План будущих окладов — заменяет будущие ставки, текущий оклад не трогает.
    if (dto.plannedSalaries !== undefined) {
      e.salaryHistory = await this.applyPlannedSalaries(e.salaryHistory, dto.plannedSalaries);
    }
    if (dto.advance !== undefined) e.advance = Number(dto.advance) || 0;
    const nextStatus = dto.status !== undefined ? this.normStatus(dto.status) : e.status;
    const employmentMonths = new Set<string>();
    // Закрытость месяца проверяем, только если дату правда меняют (14.11.2026):
    // форма присылает дату приёма всегда, и у сотрудника, принятого в
    // закрытом месяце, нельзя было поменять даже имя или оклад. Меняют —
    // проверяем и старый, и новый месяц: оба затрагивают ведомость.
    const day = (v: unknown) => (v ? String(v).slice(0, 10) : null);
    if (dto.hireDate !== undefined && day(dto.hireDate) !== day(oldHireDate)) {
      if (dto.hireDate) employmentMonths.add(ymOf(dto.hireDate));
      if (oldHireDate) employmentMonths.add(ymOf(String(oldHireDate)));
    }
    if (dto.terminationDate !== undefined && day(dto.terminationDate) !== day(oldTerminationDate)) {
      if (dto.terminationDate) employmentMonths.add(ymOf(dto.terminationDate));
      if (oldTerminationDate) employmentMonths.add(ymOf(String(oldTerminationDate)));
    }
    if (dto.status !== undefined && nextStatus !== oldStatus) {
      employmentMonths.add(ymOf(dto.terminationDate || dto.hireDate || todayISO()));
    }
    for (const month of employmentMonths) await this.assertPayrollPeriodOpen(month);
    const reactivating = oldStatus === 'fired' && nextStatus === 'active';
    if (reactivating) {
      // Архивируем значения ДО применения DTO: форма закономерно присылает
      // terminationDate=null при выборе «Работает».
      if (oldHireDate && oldTerminationDate) {
        e.employmentHistory = [
          ...(e.employmentHistory || []),
          { hireDate: oldHireDate, terminationDate: oldTerminationDate },
        ];
      }
      const requestedHireDate = dto.hireDate || null;
      // Старые клиенты формы могли прислать прежнюю дату приёма обратно.
      // Это не новый период — используем сегодняшнюю дату безопасным default.
      const rehireDate = !requestedHireDate || requestedHireDate === oldHireDate
        ? todayISO()
        : requestedHireDate;
      if (oldTerminationDate && rehireDate <= oldTerminationDate) {
        throw new BadRequestException('Дата повторного приёма должна быть позже даты увольнения');
      }
      e.hireDate = rehireDate;
      e.terminationDate = null;
    } else {
      if (dto.hireDate !== undefined) e.hireDate = dto.hireDate || null;
      if (dto.terminationDate !== undefined) e.terminationDate = dto.terminationDate || null;
    }
    if (dto.status !== undefined) {
      if (nextStatus === 'fired' && oldStatus !== 'fired' && dto.terminationDate === undefined) {
        e.terminationDate = todayISO();
      }
      e.status = nextStatus;
    }
    if (e.status === 'active' && e.terminationDate) {
      throw new BadRequestException('У активного сотрудника не может быть даты увольнения');
    }
    if (e.hireDate && e.terminationDate && e.terminationDate < e.hireDate) {
      throw new BadRequestException('Дата увольнения не может быть раньше даты приёма');
    }
    return repo.save(e);
  }
  async removeEmployee(id: string) {
    const e = await this.empRepo.findOne({ where: { id } });
    if (!e) throw new NotFoundException('Сотрудник не найден');
    await this.assertPayrollPeriodOpen(currentYm());
    // Сохраняем ведомости и связи журнала; исключаем только будущие начисления.
    e.status = 'fired';
    e.terminationDate = e.terminationDate || todayISO();
    await this.empRepo.save(e);
    return { ok: true, archived: true };
  }

  /** Задать бонус сотрудника за месяц (0 — убрать). Хранится в jsonb bonuses,
   *  расход создаётся отдельно — при выплате, вместе с окладом. */
  /** Закрыть зарплатный месяц можно только по фактически проведённым выплатам.
   *  Снапшот фиксирует историю, но никогда не погашает обязательство без денег. */
  async closeSalaryMonth(ym: string, closedById?: string) {
    // Строка периода создаётся до транзакции: неудачная вставка внутри неё
    // (гонка двух первых чтений) оборвала бы всю транзакцию.
    await this.payrollPeriod(ym);
    // Всё — в одной транзакции под блокировками (15.11.2026): период и строки
    // сотрудников заблокированы, параллельная правка штрафа/выплаты не
    // затирается сохранением снапшотов и не проскакивает между проверкой
    // «все оплачены» и закрытием.
    const res = await this.ds.transaction(async (em) => {
      const periodRepo = this.periodRepo(em);
      const period = await periodRepo.findOne({ where: { ym }, lock: { mode: 'pessimistic_write' } })
        ?? periodRepo.create({ ym, status: 'open', closedAt: null, closedById: null, reopenedAt: null });
      if (period.status === 'closed') return { alreadyClosed: true as const, closed: 0, period };
      const empRepo = em.getRepository(FinanceEmployee);
      const emps = await empRepo.find({ lock: { mode: 'pessimistic_write' } });
      // Выплаченное за месяц — по МЕСЯЦУ НАЧИСЛЕНИЯ (salaryYm), с fallback на дату.
      const monthExp = await this.salaryTxForMonth(ym, undefined, em);
      const instMap = await this.installmentsByEmployee(em);
      const toClose: FinanceEmployee[] = [];
      let skipped = 0;
      for (const e of emps) {
        if (!workedInFinanceMonth(e, ym) || snapOf(e, ym)) continue;
        const employeeTx = monthExp.filter(t => t.employeeId === e.id);
        // Бонус накопительный (выдаётся с зарплатой) — бонус-операции в «выплачено»
        // не считаем; финальная выплата ЗП уже включает бонус.
        const paid = r2(employeeTx.filter(t => !isBonusTx(t)).reduce((s, t) => s + Number(t.amount), 0));
        const paidAdvance = r2(employeeTx.filter(isAdvanceTx).reduce((s, t) => s + Number(t.amount), 0));
        const bonus = bonusOf(e, ym);
        const salary = salaryForMonth(e, ym);
        const fine = fineOf(e, ym);
        const vacation = vacationOf(e, ym);
        // Обязательство месяца = оклад + бонусы − штраф − отпускные (как в
        // expenseDetail/refreshSalarySnapshot). Отпускные тоже удержание, иначе
        // при неоплачиваемом отпуске UI показывает «выплачено», а закрыть нельзя.
        const owed = Math.max(0, salary + bonus - fine - vacation);
        const plannedParts = this.installmentDeduction(instMap.get(e.id), e, ym, owed);
        const due = r2(owed - sumParts(plannedParts));
        if (paid < due - 0.005) {
          skipped++;
          continue;
        }
        // В снимок — сколько рассрочки удержали на самом деле (15.11.2026):
        // при переплате — меньше плана, не больше остатка от причитающегося.
        const instSnap = this.installmentSnapshot(capParts(plannedParts, Math.max(0, r2(owed - paid))));
        const map = { ...(e.salarySnapshots || {}) };
        map[ym] = {
          // QA 17.12.2026: аванс — только выданный операциями, как в
          // refreshSalarySnapshot и в строке ведомости. Раньше без
          // аванс-операций сюда попадало старое поле advances[ym] (это не
          // выплата), и recordedSalarySnapshotPaid прибавлял его к выплаченному
          // как «аванс вне журнала» — в закрытом месяце появлялось
          // несуществующее «выплачено»/«лишнее». Старые снимки не переписываем.
          salary, bonus,
          advance: paidAdvance, fine, vacation,
          ...(instSnap.installment ? instSnap : {}),
          ...plannedInstallmentSnap(sumParts(plannedParts), instSnap.installment),
          paid, paidAt: todayISO(), paidIncludesAdvance: true,
        };
        e.salarySnapshots = map;
        toClose.push(e);
      }
      // Никаких частичных изменений: сначала убеждаемся, что оплачены все,
      // и только затем сохраняем снапшоты и глобально закрываем период.
      if (skipped) {
        throw new BadRequestException('Месяц нельзя закрыть: сначала проведите оставшиеся выплаты по счетам');
      }
      if (toClose.length) await empRepo.save(toClose);
      period.status = 'closed';
      period.closedAt = new Date();
      period.closedById = closedById || null;
      period.reopenedAt = null;
      await periodRepo.save(period);
      return { alreadyClosed: false as const, closed: toClose.length, period };
    });
    if (res.alreadyClosed) {
      const state = await this.salaryPeriodState(ym);
      return { ok: true, closed: 0, skipped: 0, alreadyClosed: true, ...state };
    }
    const period = res.period;
    const next = await this.payrollPeriod(shiftYm(ym, 1));
    return {
      ok: true, closed: res.closed, skipped: 0, alreadyClosed: false,
      ym, status: period.status, closedAt: period.closedAt,
      latestOpenYm: next.status === 'open' ? next.ym : (await this.salaryPeriodState(ym)).latestOpenYm,
    };
  }

  /** Переоткрыть месяц ЗП: снять заморозку (удалить снапшоты выплаченного
   *  месяца) БЕЗ удаления зарплатных операций и без движения денег.
   *  Нужно, чтобы поправить/дозаполнить авансы/бонусы/штрафы за уже
   *  закрытый месяц (во frozen-месяц их не впишешь). Балансы не меняются. */
  async reopenSalaryMonth(ym: string) {
    await this.payrollPeriod(ym);
    // Одна транзакция под блокировками строк (15.11.2026) — как у закрытия:
    // снятие снапшота не затирает параллельную правку того же сотрудника.
    return this.ds.transaction(async (em) => {
      const periodRepo = this.periodRepo(em);
      const period = await periodRepo.findOne({ where: { ym }, lock: { mode: 'pessimistic_write' } })
        ?? periodRepo.create({ ym, status: 'open', closedAt: null, closedById: null, reopenedAt: null });
      const empRepo = em.getRepository(FinanceEmployee);
      const emps = await empRepo.find({ lock: { mode: 'pessimistic_write' } });
      // Та же защита, что в unlockEmployeeMonth (11.12.2026): у старых месяцев
      // (перенос из Notion) выплата записана только в снимке, операций нет —
      // снять снимок значит потерять историю выплат. Проверяем всех ДО
      // снятия: месяц открывается целиком или никак (бот salary_month_reopen
      // идёт сюда же через POST /finance/salary/reopen-month).
      const frozen = emps.filter(e => snapOf(e, ym));
      if (frozen.length) {
        const paidBy = new Map<string, number>();
        for (const t of await this.salaryTxForMonth(ym, undefined, em)) {
          if (!t.employeeId || isBonusTx(t)) continue;
          paidBy.set(t.employeeId, r2((paidBy.get(t.employeeId) || 0) + Number(t.amount)));
        }
        const lost = frozen.filter(e => (paidBy.get(e.id) || 0) < recordedSalarySnapshotPaid(snapOf(e, ym)) - 0.005);
        if (lost.length) {
          throw new BadRequestException(`${SNAPSHOT_ONLY_PAYOUTS} (${lost.map(e => e.name).join(', ')})`);
        }
      }
      let reopened = 0;
      for (const e of emps) {
        if (!snapOf(e, ym)) continue;
        const map = { ...(e.salarySnapshots || {}) };
        delete map[ym];
        e.salarySnapshots = Object.keys(map).length ? map : null;
        await empRepo.save(e);
        reopened++;
      }
      period.status = 'open';
      period.closedAt = null;
      period.closedById = null;
      period.reopenedAt = new Date();
      await periodRepo.save(period);
      return { ok: true, reopened, ym, status: period.status, latestOpenYm: ym };
    });
  }

  /** Открыть месяц ОДНОГО сотрудника для правок (01.12.2026): снять снимок
   *  без отмены операций и движения денег. Снимок ставится сам, как только
   *  выдачи закрыли сумму, — в том числе одним авансом, — а «Переоткрыть
   *  месяц» доступно лишь для закрытого периода: в открытом исправить
   *  было нечем. Закрытый период по-прежнему переоткрывают целиком. */
  async unlockEmployeeMonth(id: string, ym?: string) {
    if (!ym || !YM_RE.test(ym)) throw new BadRequestException('Укажите месяц');
    return this.ds.transaction(async (em) => {
      const repo = em.getRepository(FinanceEmployee);
      const e = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Сотрудник не найден');
      await this.assertPayrollPeriodOpen(ym, em);
      const snap = snapOf(e, ym);
      if (!snap) return { ok: true, unlocked: false, ym };
      // Старые месяцы (перенос из Notion): выплата записана только в снимке,
      // операций нет. Снять его — значит потерять историю выплат.
      const ops = await this.salaryTxForMonth(ym, id, em);
      const paid = r2(ops.filter(t => !isBonusTx(t)).reduce((s, t) => s + Number(t.amount), 0));
      if (paid < recordedSalarySnapshotPaid(snap) - 0.005) {
        throw new BadRequestException(SNAPSHOT_ONLY_PAYOUTS);
      }
      const map = { ...(e.salarySnapshots || {}) };
      delete map[ym];
      e.salarySnapshots = Object.keys(map).length ? map : null;
      await repo.save(e);
      return { ok: true, unlocked: true, ym };
    });
  }

  /** Журнал активности финансов: кто/что/когда (пишет интерцептор). */
  async listActivity(limit = 50, offset = 0) {
    const l = Math.min(200, Math.max(1, Number(limit) || 50));
    const o = Math.max(0, Number(offset) || 0);
    const rows = await this.ds.query(
      `SELECT a.id, a.action, a.route, a.details, a."createdAt", a."userId",
              u.name AS "userName", u.avatar AS "userAvatar"
       FROM finance_activity a
       LEFT JOIN users u ON u.id = a."userId"
       ORDER BY a."createdAt" DESC
       LIMIT $1 OFFSET $2`,
      [l, o],
    ).catch(() => []);
    const totalRow = await this.ds.query(`SELECT COUNT(*)::int AS count FROM finance_activity`).catch(() => [{ count: 0 }]);
    // Старые записи журнала уже содержат UUID. Резолвим их при чтении, чтобы
    // улучшение работало для всей истории без изменения исходного аудита.
    const [m, subscriptions, assets, plans] = await Promise.all([
      this.maps(),
      this.subRepo.find(),
      this.assetRepo.find(),
      this.ppRepo.find(),
    ]);
    const sub = new Map(subscriptions.map(x => [x.id, x.name]));
    const asset = new Map(assets.map(x => [x.id, x.name]));
    const plan = new Map(plans.map(x => [x.id, x]));
    const account = new Map(m.accounts.map(x => [x.id, x.name]));
    const category = new Map(m.categories.map(x => [x.id, x.name]));
    const project = new Map(m.projects.map(x => [x.id, x.name]));
    const employee = new Map(m.employees.map(x => [x.id, x.name]));
    const debt = new Map(m.debts.map(x => [x.id, x.name]));
    const typeLabel: Record<string, string> = {
      income: 'Доход', expense: 'Расход', transfer: 'Перевод', saving: 'Накопление',
    };
    const statusLabel: Record<string, string> = {
      active: 'Активный', paused: 'На паузе', lead: 'Лид', done: 'Завершён',
      archived: 'В архиве', expected: 'Ожидается', received: 'Получено', fired: 'Уволен',
    };
    const kindLabel: Record<string, string> = {
      advance: 'Аванс', bonus: 'Бонус', salary: 'Зарплата', rent: 'Аренда', subscription: 'Подписка',
    };
    const shortId = (v: any) => typeof v === 'string' && /^[0-9a-f-]{30,}$/i.test(v)
      ? `…${v.slice(-6)}` : v;
    const decorated = rows.map((row: any) => {
      const details = { ...(row.details || {}) };
      const replace = (key: string, lookup: Map<string, any>) => {
        if (details[key]) details[key] = lookup.get(details[key]) || shortId(details[key]);
      };
      replace('accountId', account);
      replace('fromAccountId', account);
      replace('toAccountId', account);
      replace('categoryId', category);
      replace('projectId', project);
      replace('employeeId', employee);
      replace('debtId', debt);
      replace('subscriptionId', sub);
      replace('assetId', asset);
      if (details.type) details.type = typeLabel[details.type] || details.type;
      if (details.status) details.status = statusLabel[details.status] || details.status;
      if (details.kind) details.kind = kindLabel[details.kind] || details.kind;
      if (details.id) {
        const p = plan.get(details.id);
        if (row.route?.includes('/planned-payments') && p) {
          const owner = p.projectId ? m.proj.get(p.projectId)?.name : p.debtId ? m.debt.get(p.debtId)?.name : null;
          details.id = `${owner || 'Плановая оплата'} · ${p.ym}`;
        } else {
          details.id = shortId(details.id);
        }
      }
      return { ...row, details };
    });
    return { rows: decorated, total: totalRow?.[0]?.count ?? 0 };
  }

  /** Бонус за месяц (итог одним числом) — накопительный, идёт ЧЕРЕЗ журнал
   *  (скаляр bonuses[ym] = Σ записей), прибавляется к «к выплате». */
  async setEmployeeBonus(id: string, dto: { ym?: string; amount?: any }) {
    return this.setDeductionTotal(id, 'bonus', dto, 'Бонус');
  }

  /** История оклада и выплат сотруднику: аванс/бонус/зарплата — что, когда,
   *  сколько и с какого счёта. months=0 означает всю доступную историю. */
  async employeePayoutHistory(id: string, months = 12) {
    const e = await this.empRepo.findOne({ where: { id } });
    if (!e) throw new NotFoundException('Сотрудник не найден');
    const m = await this.maps();
    const insts = await this.installmentsOf(id);
    const txs = this.active(await this.txRepo.find({
      where: { employeeId: id, type: FinanceTxType.EXPENSE } as any,
      order: { date: 'DESC' },
    }));
    const monthLimit = Number.isFinite(Number(months)) && Number(months) > 0
      ? Math.min(1200, Math.max(1, Math.trunc(Number(months))))
      : null;
    const minYm = monthLimit ? shiftYm(currentYm(), -(monthLimit - 1)) : null;
    const rows = txs
      .map(t => {
        const kind = isAdvanceTx(t) ? 'advance' : isBonusTx(t) ? 'bonus' : 'salary';
        const premium = /^(премия)(?:$|\s|[—–-])/i.test((t.comment || '').trim());
        const splitNames = (t.splits || []).map(split => {
          const account = m.accounts.find(a => a.key === split.account);
          return account?.name || split.account;
        }).filter(Boolean);
        const legacyAccount = t.account
          ? m.accounts.find(a => a.key === t.account)?.name || t.account
          : null;
        return {
          id: t.id,
          kind,
          kindLabel: kind === 'advance' ? 'Аванс' : kind === 'bonus' ? (premium ? 'Премия' : 'Бонус') : 'Зарплата',
          amount: r2(Number(t.amount)),
          date: t.date,
          salaryYm: t.salaryYm || ymOf(t.date),
          accountName: (t.accountId && m.acc.get(t.accountId)?.name)
            || legacyAccount
            || (splitNames.length ? splitNames.join(' + ') : null),
          // Заметка без служебного маркера — то, что ввёл пользователь.
          note: salaryNoteOf(t.comment),
        };
      })
      .filter(r => !minYm || r.salaryYm >= minYm)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

    // История ставки хранится по месяцу вступления изменения в силу.
    // Последовательные одинаковые точки не выдаём как «изменение».
    let previousSalary: number | null = null;
    const allSalaryChanges: Array<{
      effectiveYm: string;
      salary: number;
      previousSalary: number | null;
      delta: number | null;
    }> = [];
    for (const [effectiveYm, rawSalary] of Object.entries(e.salaryHistory || {})
      .filter(([month]) => YM_RE.test(month))
      .sort(([a], [b]) => a.localeCompare(b))) {
      const salary = r2(Number(rawSalary) || 0);
      if (previousSalary != null && Math.abs(salary - previousSalary) < 0.005) continue;
      allSalaryChanges.push({
        effectiveYm,
        salary,
        previousSalary,
        delta: previousSalary == null ? null : r2(salary - previousSalary),
      });
      previousSalary = salary;
    }
    const asOfYm = currentYm();
    const currentChangeYm = allSalaryChanges
      .filter(change => change.effectiveYm <= asOfYm)
      .map(change => change.effectiveYm)
      .sort()
      .pop() || null;
    const salaryChanges = allSalaryChanges
      .filter(change => !minYm || change.effectiveYm >= minYm)
      .map(change => ({
        ...change,
        isCurrent: change.effectiveYm === currentChangeYm,
        isFuture: change.effectiveYm > asOfYm,
      }))
      .reverse();

    // История — это не только банковские операции. В старой июньской
    // ведомости авансы/бонусы и зафиксированный оклад хранились в снимке,
    // а в журнал попадала лишь финальная выплата (например 4 000 из оклада
    // 5 000 после аванса 1 000). Возвращаем начисления отдельно: пользователь
    // видит правильный оклад, а реальные операции не переписываются и не
    // задваиваются.
    const snapshotMap = e.salarySnapshots || {};
    const legacyPayrollMap = e.legacyPayrollHistory || {};
    const periodYms = new Set<string>([
      ...rows.map(r => r.salaryYm),
      ...Object.keys(snapshotMap).filter(ym => ym <= asOfYm && (!minYm || ym >= minYm)),
      ...Object.keys(legacyPayrollMap).filter(ym => YM_RE.test(ym) && ym <= asOfYm && (!minYm || ym >= minYm)),
      ...Object.keys(e.advances || {}).filter(ym => YM_RE.test(ym) && ym <= asOfYm && (!minYm || ym >= minYm)),
      ...Object.keys(e.bonuses || {}).filter(ym => YM_RE.test(ym) && ym <= asOfYm && (!minYm || ym >= minYm)),
      ...Object.keys(e.fines || {}).filter(ym => YM_RE.test(ym) && ym <= asOfYm && (!minYm || ym >= minYm)),
    ]);
    const periods = [...periodYms]
      .filter(ym => workedInFinanceMonth(e, ym))
      .sort((a, b) => b.localeCompare(a))
      .map(ym => {
        const snapshot = snapshotMap[ym];
        const legacyPayroll = legacyPayrollMap[ym];
        const periodRows = rows.filter(r => r.salaryYm === ym);
        const txAdvance = r2(periodRows.filter(r => r.kind === 'advance').reduce((s, r) => s + r.amount, 0));
        const txBonus = r2(periodRows.filter(r => r.kind === 'bonus').reduce((s, r) => s + r.amount, 0));
        const txSalary = r2(periodRows.filter(r => r.kind === 'salary').reduce((s, r) => s + r.amount, 0));
        const paidByOperations = r2(periodRows.reduce((s, r) => s + r.amount, 0));
        // Историческая таблица Notion сохранила только общую сумму месяца.
        // Не превращаем её в ставку, начисление, снапшот или банковскую
        // операцию. Если позже появилась операция CRM, показываем обе записи
        // для сверки, но не заменяем и не суммируем их молча.
        if (legacyPayroll && !snapshot) {
          return {
            ym,
            salary: null,
            advance: txAdvance,
            bonus: txBonus,
            fine: fineOf(e, ym),
            accrued: null,
            paidByOperations,
            finalPayment: txSalary,
            bonusPaid: txBonus,
            totalPaid: r2(Number(legacyPayroll.paid) || 0),
            remaining: null,
            previousSalary: null,
            salaryDelta: null,
            unclassifiedPayment: r2(Number(legacyPayroll.paid) || 0),
            recordedPaid: r2(Number(legacyPayroll.paid) || 0),
            legacyCrmPaid: paidByOperations,
            legacySource: legacyPayroll.source,
            frozen: false,
          };
        }
        // Единственный источник ставки — salaryHistory/current salary. Суммы
        // снапшота и операций описывают выплаты, но не могут создавать
        // повышение/понижение или подменять установленный оклад месяца.
        const salary = salaryForMonth(e, ym);
        const advance = snapshot
          ? r2(Number(snapshot.advance) || 0)
          : txAdvance > 0 ? txAdvance : advanceOf(e, ym);
        // Бонус накопительный: для открытого месяца берём журнал (bonusOf),
        // а не выданные операции. До 03.09.2026 премию выдавали отдельной
        // операцией без записи в журнал — тогда начислено = выданное, иначе
        // история показывала ложную «переплату» (ведомость такой месяц
        // считает закрытым: бонус-операции не входят в её «выплачено»).
        const bonus = snapshot
          ? r2(Number(snapshot.bonus) || 0)
          : bonusOf(e, ym) || txBonus;
        const fine = snapshot ? r2(Number(snapshot.fine) || 0) : fineOf(e, ym);
        const vacation = snapshot ? r2(Number(snapshot.vacation) || 0) : vacationOf(e, ym);
        const owed = Math.max(0, salary + bonus - fine - vacation);
        const installment = snapshot
          ? snapInstallment(snapshot)
          : sumParts(this.installmentDeduction(insts, e, ym, owed));
        const accrued = r2(owed - installment);
        // В старых снимках paid мог означать финальную выплату БЕЗ ранее
        // выданного аванса; в новых — уже всю сумму. Журнал и version-флаг
        // различают обе формы, не удваивая аванс и не скрывая переплату.
        const recordedPaid = snapshot
          ? recordedSalarySnapshotPaid(snapshot, paidByOperations, txAdvance)
          : paidByOperations;
        // Legacy-аванс мог сохраниться только в помесячном поле без операции.
        // Он всё равно является частью выплаты этого расчётного месяца.
        const legacyAdvance = Math.max(0, advance - txAdvance);
        const totalPaid = snapshot ? recordedPaid : r2(paidByOperations + legacyAdvance);
        const remaining = r2(accrued - totalPaid);
        const previousYm = shiftYm(ym, -1);
        const previousSalary = workedInFinanceMonth(e, previousYm)
          ? salaryForMonth(e, previousYm)
          : null;
        const salaryDelta = previousSalary == null ? null : r2(salary - previousSalary);
        // Для старых снимков часть общей выплаты может не иметь отдельной
        // банковской строки. Показываем её отдельно, не называя зарплатой.
        const unclassifiedPayment = r2(Math.max(
          0,
          totalPaid - advance - txSalary - txBonus,
        ));
        return {
          ym, salary, advance, bonus, fine, vacation, installment,
          accrued,
          paidByOperations,
          finalPayment: txSalary,
          bonusPaid: txBonus,
          totalPaid,
          remaining,
          previousSalary,
          salaryDelta,
          unclassifiedPayment,
          recordedPaid,
          legacySource: null,
          frozen: !!snapshot,
        };
      });

    const periodSum = (key: 'salary' | 'advance' | 'bonus' | 'fine' | 'vacation' | 'accrued') =>
      r2(periods.reduce((s, period) => s + Number(period[key]), 0));
    return {
      employeeId: id,
      name: e.name,
      currentSalary: salaryForMonth(e, currentYm()),
      salaryChanges,
      rows,
      periods,
      totals: {
        advance: periodSum('advance'),
        bonus: periodSum('bonus'),
        fine: periodSum('fine'),
        vacation: periodSum('vacation'),
        salary: periodSum('salary'),
        accrued: periodSum('accrued'),
        paidByOperations: r2(rows.reduce((s, r) => s + r.amount, 0)),
        all: periodSum('accrued'),
      },
    };
  }

  /** Аванс за месяц (помесячно, как бонус). */
  async setEmployeeAdvance(id: string, dto: { ym?: string; amount?: any }) {
    return this.setEmployeeMonthField(id, 'advances', dto, 'Аванс');
  }

  /** Штраф за месяц (итог одним числом) — идёт ЧЕРЕЗ журнал удержаний, чтобы
   *  скаляр и записи не расходились. Вычитается из «к выплате». */
  async setEmployeeFine(id: string, dto: { ym?: string; amount?: any }) {
    return this.setDeductionTotal(id, 'fine', dto, 'Штраф');
  }

  /** Отпускные/нерабочие за месяц (итог одним числом) — тоже через журнал. */
  async setEmployeeVacation(id: string, dto: { ym?: string; amount?: any }) {
    return this.setDeductionTotal(id, 'vacation', dto, 'Отпускные');
  }

  /** Задать ИТОГ удержания за месяц одним числом: заменяет журнал месяца одной
   *  записью (или очищает при 0). Так скаляр = Σ записей — источник истины один. */
  private async setDeductionTotal(
    id: string, kind: 'fine' | 'vacation' | 'bonus', dto: { ym?: string; amount?: any }, label: string,
  ) {
    const amount = r2(Number(dto.amount) || 0);
    if (amount < 0) throw new BadRequestException(`${label} не может быть отрицательным`);
    const ym = dto.ym || currentYm();
    return this.mutateDeduction(id, kind, ym, () => amount > 0
      ? [{ id: randomUUID(), date: `${ym}-01`, amount, note: null, dateFrom: null, dateTo: null }]
      : []);
  }

  private async setEmployeeMonthField(
    id: string, field: 'advances',
    dto: { ym?: string; amount?: any }, label: string,
  ) {
    // Блокировка строки на время read-modify-write — иначе два параллельных
    // изменения одного сотрудника перезапишут друг друга (lost update).
    return this.ds.transaction(async (em) => {
      const repo = em.getRepository(FinanceEmployee);
      const e = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Сотрудник не найден');
      const ym = dto.ym || currentYm();
      await this.assertPayrollPeriodOpen(ym, em);
      // Выплаченный месяц заморожен — менять его суммы нельзя (месяцы независимы).
      if (snapOf(e, ym)) throw new BadRequestException('Месяц уже выплачен и зафиксирован. Сначала откройте его для правок в зарплатной ведомости');
      const amount = r2(Number(dto.amount) || 0);
      if (amount < 0) throw new BadRequestException(`${label} не может быть отрицательным`);
      const map = { ...((e as any)[field] || {}) };
      if (amount > 0) map[ym] = amount;
      else delete map[ym];
      (e as any)[field] = Object.keys(map).length ? map : null;
      return repo.save(e);
    });
  }

  // ── Журнал удержаний (штраф/отпускные) с датами и комментарием ──────────
  // Записи — источник истины; скалярную сумму месяца (fines[ym]/vacations[ym])
  // держим синхронной (= Σ записей), поэтому вся зарплатная математика,
  // читающая fineOf/vacationOf, продолжает работать без изменений.
  private async mutateDeduction(
    id: string, kind: 'fine' | 'vacation' | 'bonus', ymRaw: string | undefined,
    apply: (list: DeductionEntry[]) => DeductionEntry[],
  ) {
    // Блокировка строки: read-modify-write журнала без гонок (два параллельных
    // изменения одного сотрудника не затрут друг друга — lost update).
    return this.ds.transaction(async (em) => {
      const repo = em.getRepository(FinanceEmployee);
      const e = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!e) throw new NotFoundException('Сотрудник не найден');
      const ym = ymRaw || currentYm();
      await this.assertPayrollPeriodOpen(ym, em);
      if (snapOf(e, ym)) throw new BadRequestException('Месяц уже выплачен и зафиксирован. Сначала откройте его для правок в зарплатной ведомости');
      const entriesField = kind === 'fine' ? 'fineEntries' : kind === 'vacation' ? 'vacationEntries' : 'bonusEntries';
      const scalarField = kind === 'fine' ? 'fines' : kind === 'vacation' ? 'vacations' : 'bonuses';
      // materialize: legacy-число превращаем в реальную запись, затем применяем.
      let list = readDeductionEntries(e as any, entriesField, scalarField, ym);
      list = apply([...list])
        .map(x => ({
          id: String(x.id), date: String(x.date).slice(0, 10), amount: r2(Number(x.amount) || 0),
          note: (x.note ?? '').toString().trim() || null,
          dateFrom: x.dateFrom ? String(x.dateFrom).slice(0, 10) : null,
          dateTo: x.dateTo ? String(x.dateTo).slice(0, 10) : null,
        }))
        .filter(x => x.amount > 0);
      const emap = { ...((e as any)[entriesField] || {}) };
      if (list.length) emap[ym] = list; else delete emap[ym];
      (e as any)[entriesField] = Object.keys(emap).length ? emap : null;
      // синхронизируем скалярную сумму месяца
      const sum = r2(list.reduce((s, x) => s + x.amount, 0));
      const smap = { ...((e as any)[scalarField] || {}) };
      if (sum > 0) smap[ym] = sum; else delete smap[ym];
      (e as any)[scalarField] = Object.keys(smap).length ? smap : null;
      return repo.save(e);
    });
  }

  async addEmployeeDeduction(id: string, dto: { kind: 'fine' | 'vacation' | 'bonus'; ym?: string; amount?: any; date?: string; dateFrom?: string; dateTo?: string; note?: string }) {
    const amount = r2(Number(dto.amount) || 0);
    if (amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    // Отпускные/нерабочие задаются периодом «от–до»; штраф — одной датой.
    // Если прислали только одну границу — период считаем однодневным.
    const rawFrom = dto.dateFrom ? dto.dateFrom.slice(0, 10) : null;
    const rawTo = dto.dateTo ? dto.dateTo.slice(0, 10) : null;
    const from = rawFrom || rawTo;
    const to = rawTo || rawFrom;
    if (from && to && to < from) throw new BadRequestException('«Дата до» раньше «даты от»');
    const entry: DeductionEntry = {
      id: randomUUID(), date: (from || dto.date || todayISO()).slice(0, 10), amount,
      note: (dto.note || '').trim() || null, dateFrom: from, dateTo: to,
    };
    return this.mutateDeduction(id, dto.kind, dto.ym, list => [...list, entry]);
  }

  async removeEmployeeDeduction(id: string, entryId: string, dto: { kind: 'fine' | 'vacation' | 'bonus'; ym?: string }) {
    return this.mutateDeduction(id, dto.kind, dto.ym, list => list.filter(x => x.id !== entryId));
  }

  async updateEmployeeDeductionNote(id: string, entryId: string, dto: { kind: 'fine' | 'vacation' | 'bonus'; ym?: string; note?: string }) {
    const note = (dto.note || '').trim() || null;
    return this.mutateDeduction(id, dto.kind, dto.ym, list => list.map(x => x.id === entryId ? { ...x, note } : x));
  }

  // ─── Отпуск в зарплате (29.10.2026, вариант Б) ───────────────────
  //  Отпуск «за свой счёт» сам не вычитается: ведомость подсказывает сумму
  //  (оклад ÷ рабочие дни месяца по графику × рабочие дни отпуска), а
  //  владелец жмёт «Удержать» или «Не удерживать». Отпуска пишет карточка
  //  сотрудника (employee_vacations), графики — табель (work_schedules).

  /** Отпуска, задевающие промежуток, и все строки графиков. Без таблиц
   *  (миграция не прошла) ведомость работает как раньше, без подсказок. */
  private async vacationContext(from: string, to: string) {
    const safe = async <T>(sql: string, params: unknown[]): Promise<T[]> => {
      try { return await this.ds.query(sql, params); } catch { return []; }
    };
    const vacations = await safe<VacationRecordLike>(
      `SELECT id, "userId", to_char("dateFrom", 'YYYY-MM-DD') AS "dateFrom",
              to_char("dateUntil", 'YYYY-MM-DD') AS "dateUntil", paid, decisions
         FROM employee_vacations
        WHERE "dateFrom" <= $2 AND "dateUntil" >= $1
        ORDER BY "dateFrom"`,
      [from, to],
    );
    const schedules = await safe<ScheduleRowLike>(
      `SELECT "userId", to_char("validFrom", 'YYYY-MM-DD') AS "validFrom", workdays, "followsCompany" FROM work_schedules`,
      [],
    );
    return { vacations, schedules };
  }

  /** Подсказки по отпускам строки ведомости. Отпуск привязан к аккаунту,
   *  строка ведомости — тоже (finance_employees.userId). */
  private vacationHintsFor(
    e: FinanceEmployee, ym: string,
    ctx: { vacations: VacationRecordLike[]; schedules: ScheduleRowLike[] },
    entries: DeductionEntry[],
  ): VacationHint[] {
    if (!e.userId) return [];
    const ids = new Set(entries.map(x => x.id));
    const salary = salaryForMonth(e, ym);
    return ctx.vacations
      .filter(v => v.userId === e.userId)
      .map(v => vacationHint(v, ctx.schedules, salary, ym, ids))
      .filter((h): h is VacationHint => !!h);
  }

  /** «Удержать» (своя сумма — amount) или «Не удерживать». Удержание —
   *  обычная запись «Отпускные» с датами отпуска в этом месяце. Прошлое
   *  удержание по этому отпуску (даты потом поменяли) заменяем, а при
   *  «Не удерживать» убираем. */
  async decideVacationHint(id: string, dto: { vacationId: string; ym: string; action: 'withhold' | 'dismiss'; amount?: number }) {
    const e = await this.empRepo.findOne({ where: { id } });
    if (!e) throw new NotFoundException('Сотрудник не найден');
    const { from, to } = monthRange(dto.ym);
    const ctx = await this.vacationContext(from, to);
    const v = ctx.vacations.find(x => x.id === dto.vacationId && !!e.userId && x.userId === e.userId);
    if (!v) throw new NotFoundException('Отпуск не найден — обновите страницу');
    const entries = readDeductionEntries(e as any, 'vacationEntries', 'vacations', dto.ym);
    const ids = new Set(entries.map(x => x.id));
    const hint = vacationHint(v, ctx.schedules, salaryForMonth(e, dto.ym), dto.ym, ids);
    if (!hint) throw new BadRequestException('В этом месяце рабочих дней отпуска нет');
    if (hint.paid) throw new BadRequestException('Отпуск оплачиваемый — из зарплаты не вычитаем');
    const prevId = v.decisions?.[dto.ym]?.entryId;
    const prev = prevId && ids.has(prevId) ? prevId : null;
    let decision: VacationDecision;
    if (dto.action === 'withhold') {
      const amount = dto.amount !== undefined ? r2(dto.amount) : hint.amount;
      if (!(amount > 0)) throw new BadRequestException('Сумма должна быть больше нуля');
      // QA 17.12.2026: id записи постоянный для пары «отпуск + месяц». Раньше
      // он был случайным, и двойной клик / повтор запроса (оба прочитали
      // решения до записи) добавлял второе «Отпуск за свой счёт» — удержание
      // вдвое. Теперь повтор под блокировкой строки сотрудника (mutateDeduction)
      // заменяет запись, а не дописывает. Сумма та же, что и раньше.
      const entry: DeductionEntry = {
        id: vacationEntryId(dto.vacationId, dto.ym), date: hint.monthFrom, amount, note: 'Отпуск за свой счёт',
        dateFrom: hint.monthFrom, dateTo: hint.monthUntil,
      };
      await this.mutateDeduction(id, 'vacation', dto.ym, list => [...list.filter(x => x.id !== prev && x.id !== entry.id), entry]);
      decision = { decision: 'withheld', from: hint.monthFrom, until: hint.monthUntil, entryId: entry.id, amount };
    } else {
      if (prev) await this.mutateDeduction(id, 'vacation', dto.ym, list => list.filter(x => x.id !== prev));
      decision = { decision: 'dismissed', from: hint.monthFrom, until: hint.monthUntil };
    }
    await this.ds.query(
      `UPDATE employee_vacations
          SET decisions = COALESCE(decisions, '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb), "updatedAt" = now()
        WHERE id = $1`,
      [v.id, dto.ym, JSON.stringify(decision)],
    );
    return { ok: true };
  }

  /** Сколько отпуск стоит по месяцам — для карточки сотрудника, пока
   *  выбирают даты. Человека нет в ведомости — только дни, без сумм. */
  async vacationPreview(q: { userId: string; from: string; until: string }) {
    if (q.until < q.from) throw new BadRequestException('Дата «по» раньше даты «с»');
    const e = await this.empRepo.findOne({ where: { userId: q.userId } as any });
    const { schedules } = await this.vacationContext(q.from, q.until);
    const months: Array<{ ym: string; days: number; monthWorkdays: number; amount: number | null }> = [];
    for (let ym = q.from.slice(0, 7); ym <= q.until.slice(0, 7) && months.length < 13; ym = shiftYm(ym, 1)) {
      const cost = vacationMonthCost(schedules, q.userId, e ? salaryForMonth(e, ym) : 0, q.from, q.until, ym);
      if (cost) months.push({ ym, days: cost.days, monthWorkdays: cost.monthWorkdays, amount: e ? cost.amount : null });
    }
    return { linked: !!e, workdays: months.reduce((s, m) => s + m.days, 0), months };
  }

  // ─── Рассрочки сотрудников ──────────────────────────────────────
  // Компания купила сотруднику вещь, он возвращает частями. Способ у каждой
  // рассрочки свой (27.10.2026): «из зарплаты» — удерживаем в день выплаты
  // ЗП (колонка «Рассрочка» в ведомости), «платит отдельно» — к своему числу
  // месяца, владелец отмечает «получено». Менять может только владелец;
  // сотрудник видит своё в профиле.

  private async installmentsOf(employeeId: string): Promise<FinanceInstallment[]> {
    if (!this.instRepo) return [];
    return this.instRepo.find({ where: { employeeId }, order: { createdAt: 'ASC' } });
  }

  private async installmentsByEmployee(manager?: EntityManager): Promise<Map<string, FinanceInstallment[]>> {
    const map = new Map<string, FinanceInstallment[]>();
    if (!this.instRepo) return map;
    const repo = manager ? manager.getRepository(FinanceInstallment) : this.instRepo;
    for (const i of await repo.find({ order: { createdAt: 'ASC' } })) {
      const list = map.get(i.employeeId) || [];
      list.push(i);
      map.set(i.employeeId, list);
    }
    return map;
  }

  private installmentWorked(e?: FinanceEmployee | null): ((ym: string) => boolean) | undefined {
    return e ? (ym: string) => workedInFinanceMonth(e, ym) : undefined;
  }

  private installmentSummary(i: FinanceInstallment, e?: FinanceEmployee | null) {
    return summarizeInstallment(i, e?.salarySnapshots, this.installmentWorked(e), todayISO());
  }

  private installmentSchedule(i: FinanceInstallment, e?: FinanceEmployee | null) {
    return scheduleInstallment(i, e?.salarySnapshots, todayISO(), this.installmentWorked(e));
  }

  /** Удержание за месяц по рассрочкам «из зарплаты» — не больше, чем
   *  сотруднику причитается (owed = оклад + бонус − штраф − отпускные). */
  private installmentDeduction(
    insts: FinanceInstallment[] | undefined, e: FinanceEmployee, ym: string, owed: number,
  ): DeductionPart[] {
    if (!insts?.length) return [];
    return capParts(deductionParts(insts, e.salarySnapshots, ym, this.installmentWorked(e)), owed);
  }

  /** Поля снимка выплаченного месяца: итог и разбивка по рассрочкам. */
  private installmentSnapshot(parts: DeductionPart[]): { installment: number; installments?: Record<string, number> } {
    const installment = sumParts(parts);
    if (!(installment > 0)) return { installment: 0 };
    return { installment, installments: Object.fromEntries(parts.map(p => [p.id, p.amount])) };
  }

  /** Рассрочки «из зарплаты» в раскрытой строке ведомости. Выплаченный
   *  месяц — только то, что реально удержали; открытый — ещё и пропуски. */
  private installmentRowView(
    insts: FinanceInstallment[] | undefined, e: FinanceEmployee, ym: string,
    parts: DeductionPart[], frozen: boolean,
  ) {
    const amountOf = new Map(parts.map(p => [p.id, p.amount]));
    const known = new Set((insts || []).map(i => i.id));
    const snaps = e.salarySnapshots;
    // «Не списано» (02.12.2026): в выплаченном месяце — его недобор, в
    // открытом — недобор прошлого месяца, если он уже выплачен.
    const missedYm = frozen ? ym : installmentShiftYm(ym, -1);
    const missedOf = new Map(missedParts(insts || [], snaps, missedYm, this.installmentWorked(e)).map(m => [m.id, m]));
    const views = (insts || [])
      .filter(i => i.method !== 'separate' || amountOf.has(i.id))
      .filter(i => i.startYm <= ym || amountOf.has(i.id))
      .map(i => {
        const sm = this.installmentSummary(i, e);
        const monthly = r2(i.monthlyAmount);
        const planned = installmentPlannedFor(i, ym);
        const m = missedOf.get(i.id);
        // «Удержать и эти N с.» поднимает сумму месяца — поднятое закрывает
        // недобор прошлого месяца.
        const extra = !frozen && i.overrides?.[ym] != null ? r2(Math.max(0, planned - monthly)) : 0;
        const missed = m ? r2(Math.max(0, m.amount - extra)) : 0;
        const caughtUp = m ? r2(Math.min(m.amount, extra)) : 0;
        return {
          id: i.id, name: i.name, amount: amountOf.get(i.id) || 0,
          monthly, total: r2(i.totalAmount), planned,
          paid: sm.paid, remaining: sm.remaining, endDate: sm.endDate, done: sm.done,
          skipped: installmentSkipped(i, ym),
          custom: i.overrides?.[ym] != null && Number(i.overrides[ym]) > 0,
          received: i.method !== 'separate' && receivedIn(i, snaps, ym),
          receivedAt: i.marks?.[ym]?.date ?? null,
          missed: missed > 0 ? { ym: missedYm, amount: missed, got: m!.got } : null,
          caughtUp: caughtUp > 0 ? { ym: missedYm, amount: caughtUp } : null,
        };
      });
    // Рассрочку удалили, а удержание в выплаченном месяце осталось — показываем.
    for (const p of parts) {
      if (known.has(p.id)) continue;
      views.push({
        id: p.id, name: p.name, amount: p.amount, monthly: 0, total: 0, planned: 0, paid: 0, remaining: 0,
        endDate: null, done: true, skipped: false, custom: false,
        received: true, receivedAt: null, missed: null, caughtUp: null,
      });
    }
    return frozen ? views.filter(v => v.amount > 0 || v.missed) : views.filter(v => v.amount > 0 || !v.done);
  }

  private installmentDto(i: FinanceInstallment) {
    return {
      id: i.id, employeeId: i.employeeId, name: i.name,
      totalAmount: r2(i.totalAmount), monthlyAmount: r2(i.monthlyAmount), startYm: i.startYm,
      paidBefore: r2(i.paidBefore), overrides: i.overrides || {},
      method: i.method === 'separate' ? 'separate' : 'salary',
      dueDay: i.dueDay ?? null, dueDates: i.dueDates || {}, marks: i.marks || {},
      payments: (i.payments || [])
        .map(p => ({ ...p, amount: r2(p.amount) }))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
      purchaseTxId: i.purchaseTxId ?? null, note: i.note ?? null, createdAt: i.createdAt,
      bankName: i.bankName ?? null, bankDueDay: i.bankDueDay ?? null, debtId: i.debtId ?? null,
    };
  }

  /** История возврата: удержания выплаченных месяцев и отмеченные
   *  «удержано из зарплаты», платежи деньгами и «вернули до CRM» — новыми сверху. */
  private installmentHistory(i: FinanceInstallment, snaps: Record<string, any> | null | undefined, plan?: ScheduleEntry[]) {
    // received (02.12.2026): удержание из зарплаты владелец отметил «получил» —
    // до отметки сотрудник видит «на рассрочку».
    type Entry = { key: string; kind: 'salary' | 'manual' | 'before'; ym: string | null; date: string | null; amount: number; note: string | null; received: boolean };
    const out: Entry[] = [];
    for (const [ym, s] of Object.entries(snaps || {})) {
      const amount = r2(Number(s?.installments?.[i.id]) || 0);
      if (YM_RE.test(ym) && amount > 0) out.push({ key: `s-${ym}`, kind: 'salary', ym, date: s?.paidAt ?? null, amount, note: null, received: receivedIn(i, snaps, ym) });
    }
    for (const e of plan || []) {
      if (e.marked && e.withheld > 0) out.push({ key: `m-${e.ym}`, kind: 'salary', ym: e.ym, date: e.paidAt, amount: e.withheld, note: null, received: true });
    }
    for (const p of i.payments || []) {
      out.push({ key: p.id, kind: 'manual', ym: (p.date || '').slice(0, 7), date: p.date, amount: r2(p.amount), note: p.note ?? null, received: true });
    }
    if (Number(i.paidBefore) > 0) out.push({ key: 'before', kind: 'before', ym: null, date: null, amount: r2(i.paidBefore), note: null, received: true });
    const at = (x: Entry) => x.date || (x.ym ? `${x.ym}-28` : '');
    return out.sort((a, b) => at(b).localeCompare(at(a)));
  }

  private installmentPersonalView(i: FinanceInstallment, e: FinanceEmployee) {
    const sm = this.installmentSummary(i, e);
    const history = this.installmentHistory(i, e.salarySnapshots, this.installmentSchedule(i, e));
    const last = history.find(h => h.kind !== 'before');
    return {
      id: i.id, name: i.name, total: r2(i.totalAmount), monthly: r2(i.monthlyAmount),
      method: i.method === 'separate' ? 'separate' : 'salary', dueDay: i.dueDay ?? null,
      ...sm, history,
      lastAt: last ? (last.date || last.ym) : null,
    };
  }

  /** Карточка «Рассрочки» на «Расходе»: сколько должны, ближайший платёж и
   *  просрочка — то же, что сверху на странице рассрочек. */
  private installmentsCard(instMap: Map<string, FinanceInstallment[]>, emps: FinanceEmployee[]) {
    let remaining = 0, total = 0, paid = 0, count = 0, lateAmount = 0, lateCount = 0;
    let next: { date: string; amount: number; employeeName: string } | null = null;
    const people = new Set<string>();
    for (const e of emps) {
      for (const i of instMap.get(e.id) || []) {
        const sm = this.installmentSummary(i, e);
        total += Number(i.totalAmount) || 0;
        paid += sm.paid;
        remaining += sm.remaining;
        if (sm.done) continue;
        count++;
        people.add(e.id);
        if (sm.overdue) { lateAmount += sm.overdue.amount; lateCount += sm.overdue.count; }
        if (sm.next && (!next || sm.next.date < next.date)) next = { date: sm.next.date, amount: sm.next.amount, employeeName: e.name };
      }
    }
    return {
      remaining: r2(remaining), total: r2(total), paid: r2(paid), count, people: people.size, next,
      overdue: lateCount ? { amount: r2(lateAmount), count: lateCount } : null,
    };
  }

  /** Кредиты и рассрочки компании в банках (30.10.2026, вариант Б): остаток,
   *  платёж, ближайший плановый платёж и рассрочка сотрудника, если это её
   *  банковская часть. Оплаты — расходы с debtId, как у долгов. */
  private async bankDebtsView(debts: FinanceDebt[], allExp: FinanceTransaction[], pps?: FinancePlannedPayment[]) {
    const banks = debts.filter(isBankDebt);
    if (!banks.length) return [];
    const ids = banks.map(d => d.id);
    const plans = pps ?? await this.ppRepo.find({ where: { debtId: In(ids) } as any });
    const insts = this.instRepo ? await this.instRepo.find() : [];
    const today = todayISO();
    return banks.map(d => {
      const remaining = this.debtRemaining(d, allExp);
      const total = r2(d.totalAmount);
      const nextPp = plans
        .filter(p => p.debtId === d.id && p.status === 'expected')
        .sort((a, b) => String(a.dueDate || a.ym).localeCompare(String(b.dueDate || b.ym)))[0];
      const nextDate = nextPp ? (nextPp.dueDate || `${nextPp.ym}-01`) : null;
      // График платежей банку (01.11.2026): оплаченные и предстоящие по датам —
      // в раскрытом блоке на странице «Рассрочки».
      const plan = plans
        .filter(p => p.debtId === d.id)
        .map(p => {
          const date = p.dueDate || `${p.ym}-01`;
          const paid = p.status === 'received';
          return { id: p.id, date, amount: r2(p.amount), paid, overdue: !paid && date < today };
        })
        .sort((a, b) => a.date.localeCompare(b.date));
      return {
        id: d.id, name: d.name, bank: d.counterparty || null,
        total, paidBefore: r2(d.paidBefore), monthly: r2(d.monthlyPayment), dueDay: d.dueDay ?? null,
        remaining, paid: r2(Math.max(0, total - remaining)),
        progress: total > 0 ? Math.min(100, Math.round(((total - remaining) / total) * 100)) : 0,
        done: remaining <= 0.005,
        next: nextPp && nextDate && remaining > 0.005
          ? { id: nextPp.id, date: nextDate, amount: r2(Math.min(Number(nextPp.amount), remaining)), planned: r2(nextPp.amount), overdue: nextDate < today }
          : null,
        plan,
        installmentId: insts.find(i => i.debtId === d.id)?.id ?? null,
        note: d.note ?? null,
      };
    });
  }

  /** Итог по банкам: сколько осталось, платёж в месяц, ближайший платёж. */
  private bankStats(list: Awaited<ReturnType<FinanceService['bankDebtsView']>>) {
    const active = list.filter(b => !b.done);
    const next = active.filter(b => b.next).sort((a, b) => a.next!.date.localeCompare(b.next!.date))[0];
    return {
      remaining: r2(active.reduce((s, b) => s + b.remaining, 0)),
      // Сумма открытых кредитов и сколько из неё уже заплатили — полоса на
      // карточке «Рассрочки» в «Расходе» (01.11.2026: там теперь только банки).
      total: r2(active.reduce((s, b) => s + b.total, 0)),
      paid: r2(active.reduce((s, b) => s + Math.max(0, b.total - b.remaining), 0)),
      monthly: r2(active.reduce((s, b) => s + Math.min(b.monthly, b.remaining), 0)),
      count: active.length,
      closed: list.length - active.length,
      next: next ? { ...next.next!, name: next.name, bank: next.bank } : null,
    };
  }

  /** Страница «Рассрочки»: банки (кредиты и рассрочки компании) и рассрочки
   *  сотрудникам — график с датами, ближайший платёж, просрочка, история. */
  async installmentsBoard() {
    const period = await this.salaryPeriodState();
    const [list, emps] = await Promise.all([
      this.instRepo ? this.instRepo.find({ order: { createdAt: 'ASC' } }) : Promise.resolve([] as FinanceInstallment[]),
      this.empRepo.find(),
    ]);
    const empById = new Map(emps.map(e => [e.id, e]));
    const rows = list.map(i => {
      const e = empById.get(i.employeeId) || null;
      const plan = this.installmentSchedule(i, e);
      return {
        installment: this.installmentDto(i),
        employee: e ? { id: e.id, name: e.name, role: e.role, status: e.status } : null,
        ...this.installmentSummary(i, e),
        // received — удержание выплаченного месяца отмечено «получил» (02.12.2026).
        schedule: plan.map(x => ({ ...x, received: x.frozen ? receivedIn(i, e?.salarySnapshots, x.ym) : x.marked })),
        history: this.installmentHistory(i, e?.salarySnapshots, plan),
      };
    });
    // Сверху — с просрочкой, потом по ближайшей дате, закрытые — вниз.
    const rank = (r: typeof rows[number]) => (r.done ? 2 : r.overdue ? 0 : 1);
    rows.sort((a, b) => rank(a) - rank(b) || String(a.next?.date || '9').localeCompare(String(b.next?.date || '9')));
    const active = rows.filter(r => !r.done);
    const nextRow = active.filter(r => r.next).sort((a, b) => a.next!.date.localeCompare(b.next!.date))[0];
    const late = active.filter(r => r.overdue);
    const allDebts = await this.debtRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } });
    const bankIds = allDebts.filter(isBankDebt).map(d => d.id);
    const bankExp = bankIds.length
      ? this.active(await this.txRepo.find({ where: { type: FinanceTxType.EXPENSE, debtId: In(bankIds) } as any }))
      : [];
    const banks = await this.bankDebtsView(allDebts, bankExp);
    return {
      rows,
      banks,
      bankStats: this.bankStats(banks),
      today: todayISO(),
      latestOpenYm: period.latestOpenYm,
      stats: {
        remaining: r2(rows.reduce((s, r) => s + r.remaining, 0)),
        total: r2(rows.reduce((s, r) => s + Number(r.installment.totalAmount), 0)),
        paid: r2(rows.reduce((s, r) => s + r.paid, 0)),
        count: active.length,
        people: new Set(active.map(r => r.installment.employeeId)).size,
        next: nextRow ? { ...nextRow.next!, employeeName: nextRow.employee?.name ?? null, method: nextRow.installment.method } : null,
        overdue: late.length
          ? { amount: r2(late.reduce((s, r) => s + (r.overdue?.amount || 0), 0)), count: late.reduce((s, r) => s + (r.overdue?.count || 0), 0), since: late.map(r => r.overdue!.since).sort()[0] }
          : null,
      },
    };
  }

  /** Платежи по рассрочкам для календаря «Планирование» за месяц ym.
   *  Просроченные из прошлых месяцев отдаём только в текущем месяце — их
   *  ставят на сегодня, как остаток зарплаты. */
  async installmentsCalendar(ym: string) {
    if (!YM_RE.test(ym || '')) throw new BadRequestException('Некорректный месяц');
    const [list, emps] = await Promise.all([
      this.instRepo ? this.instRepo.find() : Promise.resolve([] as FinanceInstallment[]),
      this.empRepo.find(),
    ]);
    const empById = new Map(emps.map(e => [e.id, e]));
    const isCurrent = ym === currentYm();
    const items: any[] = [];
    for (const i of list) {
      const e = empById.get(i.employeeId) || null;
      const sm = this.installmentSummary(i, e);
      for (const x of this.installmentSchedule(i, e)) {
        if (!(x.amount > 0)) continue;
        const inMonth = x.date.slice(0, 7) === ym;
        const carried = isCurrent && x.status === 'overdue' && x.date.slice(0, 7) < ym;
        if (!inMonth && !carried) continue;
        items.push({
          key: `${i.id}:${x.ym}`, installmentId: i.id, ym: x.ym, date: x.date,
          amount: x.amount, outstanding: x.outstanding, status: x.status,
          method: i.method === 'separate' ? 'separate' : 'salary',
          employeeName: e?.name ?? 'Сотрудник', name: i.name, remaining: sm.remaining,
          // Выплаченный месяц без отметки «получил» — «на рассрочку» (02.12.2026).
          received: x.frozen ? receivedIn(i, e?.salarySnapshots, x.ym) : x.status === 'done',
        });
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }

  private async findInstallment(id: string): Promise<FinanceInstallment> {
    const inst = this.instRepo ? await this.instRepo.findOne({ where: { id } }) : null;
    if (!inst) throw new NotFoundException('Рассрочка не найдена');
    return inst;
  }

  private async categoryIdByKey(key: string): Promise<string | null> {
    return (await this.catRepo.findOne({ where: { key } }))?.id ?? null;
  }

  /** Покупку пишем расходом, только если владелец указал счёт. */
  private async recordInstallmentPurchase(
    inst: FinanceInstallment, emp: FinanceEmployee,
    purchase: { accountId: string; date?: string; amount?: number }, userId?: string,
  ): Promise<string> {
    const amount = r2(purchase.amount ?? inst.totalAmount);
    const tx = await this.createOperation({
      type: FinanceTxType.EXPENSE, amount, date: purchase.date || todayISO(),
      accountId: purchase.accountId, categoryId: await this.categoryIdByKey('installment'),
      comment: `Рассрочка: ${inst.name} — ${emp.name}`,
    }, userId);
    return tx.id;
  }

  /** Первый месяц: из зарплаты — не раньше открытой ведомости; отдельно —
   *  не раньше текущего месяца (прошлое вписывают в «Уже вернули»). */
  private async assertInstallmentStart(method: string, startYm: string) {
    if (method === 'separate') {
      if (startYm < currentYm()) {
        throw new BadRequestException(`Первый платёж — не раньше ${ymGenitive(currentYm())}. Что вернули раньше — впишите в «Уже вернули»`);
      }
      return;
    }
    const { latestOpenYm } = await this.salaryPeriodState();
    if (startYm < latestOpenYm) {
      throw new BadRequestException(`Удерживать можно с зарплаты за ${ymNominative(latestOpenYm)}: прошлые месяцы уже выплачены. Что вернули раньше — впишите в «Уже вернули»`);
    }
  }

  private normInstallmentDueDay(v: any): number {
    const n = Math.trunc(Number(v));
    if (!(n >= 1 && n <= 31)) throw new BadRequestException('День оплаты — число от 1 до 31');
    return n;
  }

  /** Рассрочка через банк → «Долг» с графиком банку (30.10.2026): платежи
   *  встают в «Планирование» в день оплаты банку, «Оплачено» пишет расход.
   *  Суммы — как у сотрудника (сверху банка компания не берёт). Банк сняли —
   *  долг уходит. Долг ведёт карточка рассрочки: правка долга вручную
   *  перезапишется при следующем сохранении рассрочки. */
  private async syncInstallmentDebt(inst: FinanceInstallment, emp: FinanceEmployee | null) {
    const existing = inst.debtId ? await this.debtRepo.findOne({ where: { id: inst.debtId } }) : null;
    if (!inst.bankName || !inst.bankDueDay) {
      if (existing) await this.removeDebt(existing.id);
      inst.debtId = null;
      return;
    }
    const surname = (emp?.name || '').trim().split(/\s+/)[0] || 'сотрудник';
    const fields = {
      name: `${inst.name} — ${surname}`.slice(0, 200),
      counterparty: inst.bankName,
      totalAmount: r2(inst.totalAmount),
      monthlyPayment: r2(inst.monthlyAmount),
      paidBefore: r2(inst.paidBefore),
      dueDay: inst.bankDueDay,
      note: `Рассрочка сотрудника${emp?.name ? ` — ${emp.name}` : ''}`,
      kind: 'bank' as const,
    };
    const scheduleKey = (x: { totalAmount: any; paidBefore: any; monthlyPayment: any; dueDay?: any }) =>
      [Number(x.totalAmount), Number(x.paidBefore), Number(x.monthlyPayment), x.dueDay ?? null].join('|');
    const before = existing ? scheduleKey(existing) : null;
    const debt = existing
      ? await this.debtRepo.save(Object.assign(existing, fields))
      : await this.debtRepo.save(this.debtRepo.create({ ...fields, position: await this.debtRepo.count() }));
    inst.debtId = debt.id;
    // График банка — заново, только если он новый или поменялись сумма,
    // платёж или день (14.11.2026): иначе правка заметки рассрочки стирала
    // просроченные платежи банку.
    if (before !== null && before === scheduleKey(debt)) return;
    const createdOn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dushanbe' }).format(debt.createdAt || new Date());
    await this.regenerateDebtSchedule(debt.id, createdOn);
  }

  async createInstallment(dto: {
    employeeId: string; name: string; totalAmount: number; monthlyAmount: number;
    startYm?: string; paidBefore?: number; note?: string;
    method?: 'salary' | 'separate'; dueDay?: number;
    bankName?: string | null; bankDueDay?: number;
    purchase?: { accountId: string; date?: string; amount?: number };
  }, userId?: string) {
    if (!this.instRepo) throw new BadRequestException('Рассрочки пока недоступны');
    const emp = await this.empRepo.findOne({ where: { id: dto.employeeId } });
    if (!emp) throw new NotFoundException('Сотрудник не найден');
    const name = (dto.name || '').trim();
    const total = r2(dto.totalAmount);
    const monthly = r2(dto.monthlyAmount);
    const before = r2(dto.paidBefore || 0);
    const method = dto.method === 'separate' ? 'separate' : 'salary';
    if (!name) throw new BadRequestException('Укажите, что куплено');
    if (!(total > 0)) throw new BadRequestException('Стоимость должна быть больше нуля');
    if (!(monthly > 0)) throw new BadRequestException('Сумма в месяц должна быть больше нуля');
    if (before < 0 || before > total) throw new BadRequestException('«Уже вернули» не может быть больше стоимости');
    const dueDay = method === 'separate' ? this.normInstallmentDueDay(dto.dueDay) : null;
    const { latestOpenYm } = await this.salaryPeriodState();
    const fallbackStart = method === 'separate' ? currentYm() : latestOpenYm;
    const startYm = dto.startYm && YM_RE.test(dto.startYm) ? dto.startYm : fallbackStart;
    await this.assertInstallmentStart(method, startYm);
    const bankName = (dto.bankName || '').trim().slice(0, 100) || null;
    const bankDueDay = bankName ? this.normInstallmentDueDay(dto.bankDueDay) : null;
    let inst = await this.instRepo.save(this.instRepo.create({
      employeeId: emp.id, name, totalAmount: total, monthlyAmount: monthly, startYm,
      paidBefore: before, overrides: null, payments: null, purchaseTxId: null,
      method, dueDay, dueDates: null, bankName, bankDueDay, debtId: null,
      note: (dto.note || '').trim() || null,
    }));
    // Через банк покупку целиком в расходы не пишем: расходом будет каждый
    // платёж банку, иначе деньги посчитаются дважды.
    if (dto.purchase?.accountId && !bankName) {
      inst.purchaseTxId = await this.recordInstallmentPurchase(inst, emp, dto.purchase, userId);
    }
    if (bankName) await this.syncInstallmentDebt(inst, emp);
    inst = await this.instRepo.save(inst);
    return this.installmentDto(inst);
  }

  async updateInstallment(id: string, dto: {
    name?: string; totalAmount?: number; monthlyAmount?: number; startYm?: string;
    paidBefore?: number; note?: string | null;
    method?: 'salary' | 'separate'; dueDay?: number;
    bankName?: string | null; bankDueDay?: number;
    purchase?: { accountId: string; date?: string; amount?: number };
  }, userId?: string) {
    const inst = await this.findInstallment(id);
    const emp = await this.empRepo.findOne({ where: { id: inst.employeeId } });
    if (dto.name !== undefined) {
      const name = (dto.name || '').trim();
      if (!name) throw new BadRequestException('Укажите, что куплено');
      inst.name = name;
    }
    if (dto.totalAmount !== undefined) {
      if (!(r2(dto.totalAmount) > 0)) throw new BadRequestException('Стоимость должна быть больше нуля');
      inst.totalAmount = r2(dto.totalAmount);
    }
    if (dto.monthlyAmount !== undefined) {
      if (!(r2(dto.monthlyAmount) > 0)) throw new BadRequestException('Сумма в месяц должна быть больше нуля');
      inst.monthlyAmount = r2(dto.monthlyAmount);
    }
    if (dto.paidBefore !== undefined) {
      if (r2(dto.paidBefore) < 0) throw new BadRequestException('«Уже вернули» не может быть меньше нуля');
      inst.paidBefore = r2(dto.paidBefore);
    }
    const methodChanged = dto.method !== undefined && (dto.method === 'separate' ? 'separate' : 'salary') !== (inst.method === 'separate' ? 'separate' : 'salary');
    if (dto.method !== undefined) inst.method = dto.method === 'separate' ? 'separate' : 'salary';
    if (inst.method === 'separate') {
      if (dto.dueDay !== undefined || !inst.dueDay) inst.dueDay = this.normInstallmentDueDay(dto.dueDay ?? inst.dueDay);
    }
    if ((dto.startYm !== undefined && dto.startYm !== inst.startYm) || methodChanged) {
      const next = dto.startYm ?? inst.startYm;
      if (!YM_RE.test(next)) throw new BadRequestException('Некорректный месяц');
      if (next !== inst.startYm) {
        const deducted = Object.keys(inst.marks || {}).length > 0
          || this.installmentHistory(inst, emp?.salarySnapshots).some(h => h.kind === 'salary');
        if (deducted) throw new BadRequestException('Из зарплаты уже удерживали — первый месяц не поменять');
      }
      await this.assertInstallmentStart(inst.method, next);
      inst.startYm = next;
    }
    if (dto.note !== undefined) inst.note = (dto.note || '').trim() || null;
    if (dto.bankName !== undefined) inst.bankName = (dto.bankName || '').trim().slice(0, 100) || null;
    if (inst.bankName) {
      if (dto.bankDueDay !== undefined || !inst.bankDueDay) inst.bankDueDay = this.normInstallmentDueDay(dto.bankDueDay ?? inst.bankDueDay);
    } else {
      inst.bankDueDay = null;
    }
    const sm = this.installmentSummary(inst, emp);
    if (sm.paid > r2(inst.totalAmount) + 0.005) {
      throw new BadRequestException(`Стоимость меньше уже возвращённого (${som(sm.paid)})`);
    }
    if (dto.purchase?.accountId && !inst.purchaseTxId && emp && !inst.bankName) {
      inst.purchaseTxId = await this.recordInstallmentPurchase(inst, emp, dto.purchase, userId);
    }
    // Банк, сумма, стоимость или название поменялись — долг банку следом.
    if (inst.bankName || inst.debtId) await this.syncInstallmentDebt(inst, emp);
    return this.installmentDto(await this.instRepo!.save(inst));
  }

  /** Удаляет рассрочку и отменяет операции, записанные вместе с ней (покупку и
   *  платежи на счёт). Удержания выплаченных месяцев остаются в их снимках —
   *  зарплатная история не меняется. */
  async removeInstallment(id: string) {
    const inst = await this.findInstallment(id);
    const txIds = [inst.purchaseTxId, ...(inst.payments || []).map(p => p.txId)].filter((x): x is string => !!x);
    await this.instRepo!.delete(id);
    // QA 17.12.2026: что не удалось отменить — в ответ (failedTx), а не только
    // в лог сервера. Раньше ответ был «ok», а операция оставалась на счёте;
    // сайт по failedTx показывает предупреждение «проверьте журнал».
    const failedTx: string[] = [];
    // Долг банку уходит вместе с рассрочкой; уже оплаченные платежи банку
    // остаются расходами на счетах.
    if (inst.debtId) {
      try { await this.removeDebt(inst.debtId); }
      catch (e: any) {
        this.logger.warn(`installment debt ${inst.debtId} not removed: ${String(e?.message || e).slice(0, 120)}`);
        failedTx.push(`Долг банку ${inst.debtId}`);
      }
    }
    let cancelled = 0;
    for (const txId of txIds) {
      try { await this.removeTransaction(txId); cancelled++; }
      catch (e: any) {
        this.logger.warn(`installment tx ${txId} not cancelled: ${String(e?.message || e).slice(0, 120)}`);
        failedTx.push(txId);
      }
    }
    return { ok: true, cancelled, failedTx };
  }

  /** Своя сумма на месяц: 0 — пропустить, null — как обычно. */
  async setInstallmentMonth(id: string, dto: { ym: string; amount?: number | null }) {
    const inst = await this.findInstallment(id);
    if (!YM_RE.test(dto.ym || '')) throw new BadRequestException('Некорректный месяц');
    if (dto.ym < inst.startYm) throw new BadRequestException(`Рассрочка начинается с ${ymGenitive(inst.startYm)}`);
    if (inst.method !== 'separate') {
      const emp = await this.empRepo.findOne({ where: { id: inst.employeeId } });
      if (emp && snapOf(emp, dto.ym)) throw new BadRequestException('Зарплата за этот месяц уже выплачена — сумму не поменять');
      await this.assertPayrollPeriodOpen(dto.ym);
    }
    const map = { ...(inst.overrides || {}) };
    if (dto.amount == null || r2(dto.amount) === r2(inst.monthlyAmount)) delete map[dto.ym];
    else {
      const amount = r2(dto.amount);
      if (amount < 0) throw new BadRequestException('Сумма не может быть меньше нуля');
      map[dto.ym] = amount;
    }
    inst.overrides = Object.keys(map).length ? map : null;
    return this.installmentDto(await this.instRepo!.save(inst));
  }

  /** Перенести дату платежа месяца («платит отдельно»). null — вернуть число. */
  async setInstallmentDue(id: string, dto: { ym: string; date?: string | null }) {
    const inst = await this.findInstallment(id);
    if (inst.method !== 'separate') throw new BadRequestException('Из зарплаты удерживаем в день выплаты — дату не перенести');
    if (!YM_RE.test(dto.ym || '')) throw new BadRequestException('Некорректный месяц');
    if (dto.ym < inst.startYm) throw new BadRequestException(`Рассрочка начинается с ${ymGenitive(inst.startYm)}`);
    const map = { ...(inst.dueDates || {}) };
    if (!dto.date) delete map[dto.ym];
    else {
      const date = String(dto.date).slice(0, 10);
      if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) throw new BadRequestException('Некорректная дата');
      map[dto.ym] = date;
    }
    inst.dueDates = Object.keys(map).length ? map : null;
    return this.installmentDto(await this.instRepo!.save(inst));
  }

  /** Деньги внесли мимо зарплаты: доход «Возврат долга» на счёт. Платёж
   *  закрывает выбранный месяц, остаток — ближайшие открытые; месяцы «из
   *  зарплаты», закрытые деньгами, из зарплаты уже не удерживаются. */
  async addInstallmentPayment(id: string, dto: { amount: number; date?: string; note?: string; accountId: string; ym?: string }, userId?: string) {
    await this.findInstallment(id);
    const amount = r2(dto.amount);
    if (!(amount > 0)) throw new BadRequestException('Сумма должна быть больше нуля');
    if (!dto.accountId) throw new BadRequestException('Выберите счёт, куда пришли деньги');
    if (dto.ym && !YM_RE.test(dto.ym)) throw new BadRequestException('Некорректный месяц');
    const date = String(dto.date || todayISO()).slice(0, 10);
    // Будущей датой не принимаем (15.11.2026): месяц закрывался сразу, а
    // доход до своей даты не попадал ни в остатки, ни в отчёты.
    if (date > todayISO()) throw new BadRequestException('Дата поступления не может быть в будущем — отметьте платёж, когда деньги придут');
    const categoryId = await this.categoryIdByKey('debt_return');
    // Доход и платёж в рассрочке — одной транзакцией под блокировкой строки
    // рассрочки (15.11.2026): раньше сбой между ними оставлял деньги на счёте
    // без платежа (или наоборот), а двойной клик мог пройти проверку остатка
    // дважды.
    const saved = await this.ds.transaction(async (em) => {
      const instRepo = em.getRepository(FinanceInstallment);
      const inst = await instRepo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!inst) throw new NotFoundException('Рассрочка не найдена');
      // Доход пишется здесь напрямую, мимо createOperation, — та же проверка
      // счёта, что у обычной операции (15.11.2026).
      await this.assertAccountUsable(dto.accountId, em);
      const emp = await em.getRepository(FinanceEmployee).findOne({ where: { id: inst.employeeId } });
      const sm = this.installmentSummary(inst, emp);
      if (amount > sm.remaining + 0.005) throw new BadRequestException(`Больше остатка: осталось ${som(sm.remaining)}`);
      const alloc = allocatePayment(inst, emp?.salarySnapshots, amount, todayISO(), this.installmentWorked(emp), dto.ym || null);
      const category = categoryId
        ? (await em.getRepository(FinanceCategory).findOne({ where: { id: categoryId } }))?.name ?? null
        : null;
      // Те же поля, что пишет createOperation для дохода без проекта.
      const txRepo = em.getRepository(FinanceTransaction);
      const tx = await txRepo.save(txRepo.create({
        type: FinanceTxType.INCOME, amount, date, accountId: dto.accountId,
        categoryId, category, projectId: null, recipientId: null,
        comment: `Рассрочка: ${inst.name} — ${emp?.name ?? 'сотрудник'}`,
        createdById: userId, status: FinanceTxStatus.COMPLETED,
        source: null, externalId: null, affectsBalance: true,
      }));
      const payment: InstallmentPayment = {
        id: randomUUID(), date, amount, note: (dto.note || '').trim() || null, txId: tx.id,
        alloc: alloc.length ? alloc : null,
      };
      inst.payments = [...(inst.payments || []), payment];
      return instRepo.save(inst);
    });
    return this.installmentDto(saved);
  }

  /** «Получил» за месяц (способ «из зарплаты»): месяц зелёный, в ведомости и
   *  у сотрудника — «удержано» вместо «на рассрочку». Удержание в ведомости
   *  остаётся. После выплаты зарплаты (02.12.2026) отметка тоже ставится —
   *  только подтверждение, суммы берутся из снимка. */
  async setInstallmentMark(id: string, dto: { ym: string; on: boolean }) {
    const inst = await this.findInstallment(id);
    if (inst.method === 'separate') throw new BadRequestException('Платит отдельно — отметьте «Получено»');
    if (!YM_RE.test(dto.ym || '')) throw new BadRequestException('Некорректный месяц');
    const emp = await this.empRepo.findOne({ where: { id: inst.employeeId } });
    const snap = emp ? snapOf(emp, dto.ym) : null;
    const map = { ...(inst.marks || {}) };
    if (!dto.on) delete map[dto.ym];
    else if (snap) {
      if (!(Number(snap.installments?.[inst.id]) > 0)) {
        throw new BadRequestException('Из зарплаты за этот месяц по этой рассрочке ничего не удержали');
      }
      map[dto.ym] = { date: todayISO() };
    } else {
      const entry = this.installmentSchedule(inst, emp).find(e => e.ym === dto.ym && e.status !== 'skip');
      if (!entry) throw new BadRequestException('В этом месяце удержания нет');
      if (!entry.marked && entry.outstanding <= 0) throw new BadRequestException('Месяц уже закрыт деньгами');
      map[dto.ym] = { date: todayISO() };
    }
    inst.marks = Object.keys(map).length ? map : null;
    return this.installmentDto(await this.instRepo!.save(inst));
  }

  async removeInstallmentPayment(id: string, paymentId: string) {
    const inst = await this.findInstallment(id);
    const payment = (inst.payments || []).find(p => p.id === paymentId);
    if (!payment) throw new NotFoundException('Платёж не найден');
    inst.payments = (inst.payments || []).filter(p => p.id !== paymentId);
    if (!inst.payments.length) inst.payments = null;
    const saved = await this.instRepo!.save(inst);
    // QA 17.12.2026: доход, который не удалось отменить, — в ответ (failedTx),
    // а не только в лог: платёж из рассрочки ушёл, а деньги остались на счёте.
    const failedTx: string[] = [];
    if (payment.txId) {
      try { await this.removeTransaction(payment.txId); }
      catch (e: any) {
        this.logger.warn(`installment payment tx not cancelled: ${String(e?.message || e).slice(0, 120)}`);
        failedTx.push(payment.txId);
      }
    }
    return { ...this.installmentDto(saved), failedTx };
  }

  // Подписки/аренда
  listSubscriptions() { return this.subRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } }); }
  /** День оплаты 1..31 либо null (сброс/не задан). */
  private normDueDay(v: any): number | null {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
  }
  async createSubscription(dto: any) {
    if (!dto.name?.trim()) throw new BadRequestException('Название обязательно');
    const position = await this.subRepo.count();
    const dueDate = dto.dueDate ? String(dto.dueDate).slice(0, 10) : null;
    const dueDay = dueDate ? Number(dueDate.slice(8, 10)) : this.normDueDay(dto.dueDay);
    return this.subRepo.save(this.subRepo.create({
      name: dto.name.trim(), kind: dto.kind === 'rent' ? 'rent' : 'subscription',
      amount: Number(dto.amount) || 0, active: dto.active !== false,
      dueDay, dueDate, endDate: dto.endDate ? String(dto.endDate).slice(0, 10) : null, position,
    }));
  }
  async updateSubscription(id: string, dto: any) {
    const s = await this.subRepo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Позиция не найдена');
    if (dto.name !== undefined) s.name = String(dto.name).trim();
    if (dto.kind !== undefined) s.kind = dto.kind === 'rent' ? 'rent' : 'subscription';
    if (dto.amount !== undefined) s.amount = Number(dto.amount) || 0;
    if (dto.active !== undefined) s.active = !!dto.active;
    if (dto.dueDate !== undefined) {
      s.dueDate = dto.dueDate ? String(dto.dueDate).slice(0, 10) : null;
      s.dueDay = s.dueDate ? Number(s.dueDate.slice(8, 10)) : this.normDueDay(dto.dueDay);
    } else if (dto.dueDay !== undefined) {
      s.dueDay = this.normDueDay(dto.dueDay);
    }
    if (dto.endDate !== undefined) s.endDate = dto.endDate ? String(dto.endDate).slice(0, 10) : null;
    return this.subRepo.save(s);
  }
  async removeSubscription(id: string) { await this.subRepo.delete(id); return { ok: true }; }

  /** Отметить месяц оплаченным БЕЗ операции в журнале — деньги по счетам
   *  не двигаются (оплата прошла вне системы или уже учтена в балансе). */
  async markSubscriptionPaid(id: string, dto: { ym?: string; date?: string }) {
    const s = await this.subRepo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Позиция не найдена');
    const ym = dto.ym || currentYm();
    const date = dto.date || todayISO();
    s.paidMarks = [...(s.paidMarks || []).filter(x => x.ym !== ym), { ym, date }];
    return this.subRepo.save(s);
  }

  /** Снять отметку «оплачено без операции» за месяц. */
  async unmarkSubscriptionPaid(id: string, dto: { ym?: string }) {
    const s = await this.subRepo.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Позиция не найдена');
    const ym = dto.ym || currentYm();
    s.paidMarks = (s.paidMarks || []).filter(x => x.ym !== ym);
    return this.subRepo.save(s);
  }

  // Долги
  async listDebts() {
    const debts = await this.debtRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } });
    const allExp = this.active(await this.txRepo.find({ where: { type: FinanceTxType.EXPENSE } as any }));
    return debts.map(d => ({
      ...d,
      totalAmount: Number(d.totalAmount), monthlyPayment: Number(d.monthlyPayment), paidBefore: Number(d.paidBefore),
      remaining: this.debtRemaining(d, allExp),
      paid: this.sum(allExp.filter(t => t.debtId === d.id)),
    }));
  }
  async createDebt(dto: any) {
    if (!dto.name?.trim()) throw new BadRequestException('Название обязательно');
    const bank = dto.kind === 'bank';
    const total = Number(dto.totalAmount) || 0;
    const paidBefore = Number(dto.paidBefore) || 0;
    const tranches = bank ? [] : this.cleanTranches(dto.tranches);
    if (!bank) this.assertTranchesFit(tranches, r2(Math.max(0, total - paidBefore)));
    const position = await this.debtRepo.count();
    const d = await this.debtRepo.save(this.debtRepo.create({
      name: dto.name.trim(), counterparty: dto.counterparty ?? null, totalAmount: total,
      // Платёж в месяц и день оплаты — только у банков; настоящий долг
      // отдают сразу или траншами (31.10.2026).
      monthlyPayment: bank ? Number(dto.monthlyPayment) || 0 : 0, paidBefore, note: dto.note?.trim() || null,
      dueDay: bank ? this.normDueDay(dto.dueDay) : null, position,
      kind: bank ? 'bank' : 'debt',
      dueDate: bank ? null : (dto.dueDate || null),
    }));
    // Первый платёж — не раньше сегодняшнего дня (14.11.2026): кредит, взятый
    // 14-го с днём оплаты 10-го, сразу получал просроченный платёж 10-го,
    // хотя окно заведения показывало первый платёж в следующем месяце.
    if (bank) await this.regenerateDebtSchedule(d.id, todayISO());
    else await this.writeDebtTranches(d.id, tranches);
    return d;
  }
  async updateDebt(id: string, dto: any) {
    const d = await this.debtRepo.findOne({ where: { id } });
    if (!d) throw new NotFoundException('Долг не найден');
    const bank = isBankDebt(d);
    // Что задаёт график банка — до правки, чтобы не перестраивать его зря.
    const scheduleBefore = [Number(d.totalAmount), Number(d.paidBefore), Number(d.monthlyPayment), d.dueDay ?? null].join('|');
    if (dto.name !== undefined) d.name = String(dto.name).trim();
    if (dto.counterparty !== undefined) d.counterparty = dto.counterparty ?? null;
    if (dto.totalAmount !== undefined) d.totalAmount = Number(dto.totalAmount) || 0;
    if (dto.paidBefore !== undefined) d.paidBefore = Number(dto.paidBefore) || 0;
    if (bank && dto.monthlyPayment !== undefined) d.monthlyPayment = Number(dto.monthlyPayment) || 0;
    if (bank && dto.dueDay !== undefined) d.dueDay = this.normDueDay(dto.dueDay);
    if (!bank && dto.dueDate !== undefined) d.dueDate = dto.dueDate || null;
    if (dto.note !== undefined) d.note = dto.note?.trim() || null;
    let tranches: Array<{ date: string; amount: number }> | null = null;
    if (!bank && dto.tranches !== undefined) {
      tranches = this.cleanTranches(dto.tranches);
      const paid = this.sum(await this.debtPaymentsTx(id));
      this.assertTranchesFit(tranches, r2(Math.max(0, Number(d.totalAmount) - Number(d.paidBefore) - paid)));
    }
    const saved = await this.debtRepo.save(d);
    // График банка перестраиваем, только если поменялись сумма, платёж или
    // день (14.11.2026): правка названия или заметки стирала просроченные
    // платежи и перенесённые даты.
    const scheduleAfter = [Number(d.totalAmount), Number(d.paidBefore), Number(d.monthlyPayment), d.dueDay ?? null].join('|');
    if (bank && scheduleAfter !== scheduleBefore) await this.regenerateDebtSchedule(id);
    else if (tranches) await this.writeDebtTranches(id, tranches);
    else await this.trimDebtTranches(id);
    return saved;
  }
  async removeDebt(id: string) {
    await this.ppRepo.delete({ debtId: id } as any);
    await this.debtRepo.delete(id);
    return { ok: true };
  }

  // ─── Долги: транши и «Отдать» (31.10.2026) ────────────────────────
  // Настоящий долг отдают сразу или частями, не помесячно. Намеченные транши —
  // ожидаемые плановые оплаты с датой (видны в «Планировании»). Каждая
  // отдача — расход с debtId плюс отданная плановая оплата (auto) на дату.
  // Отдали — закрываются ближайшие транши; план не бывает больше остатка.

  /** Проведённые расходы по долгу (то, что уже отдали). */
  private async debtPaymentsTx(debtId: string) {
    return this.active(await this.txRepo.find({ where: { type: FinanceTxType.EXPENSE, debtId } as any }));
  }

  private cleanTranches(list: any): Array<{ date: string; amount: number }> {
    if (!Array.isArray(list)) return [];
    return list
      .map((t: any) => ({ date: String(t?.date || '').slice(0, 10), amount: r2(Number(t?.amount) || 0) }))
      .filter(t => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && t.amount > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  private assertTranchesFit(tranches: Array<{ amount: number }>, remaining: number) {
    const sum = r2(tranches.reduce((s, t) => s + t.amount, 0));
    if (sum > remaining + 0.005) {
      throw new BadRequestException(`Транши — ${fmtSom(sum)}, а осталось отдать ${fmtSom(remaining)}. Уменьшите транши`);
    }
  }

  /** Заменить ещё не отданные транши списком из формы. */
  private async writeDebtTranches(debtId: string, tranches: Array<{ date: string; amount: number }>) {
    const expected = await this.ppRepo.find({ where: { debtId, status: 'expected' } as any });
    if (expected.length) await this.ppRepo.delete(expected.map(p => p.id));
    if (!tranches.length) return;
    await this.ppRepo.save(tranches.map(t => this.ppRepo.create({
      debtId, ym: t.date.slice(0, 7), partNo: 1, amount: t.amount, status: 'expected', auto: false, dueDate: t.date,
    })));
  }

  /** Ожидаемые транши долга по порядку дат. */
  private async debtTranches(debtId: string) {
    const rows = await this.ppRepo.find({ where: { debtId, status: 'expected' } as any });
    return rows.sort((a, b) => trancheDate(a).localeCompare(trancheDate(b))
      || new Date(a.createdAt as any).getTime() - new Date(b.createdAt as any).getTime());
  }

  /** Отдали amount — закрываем ближайшие транши (последний — частично). */
  private async consumeDebtTranches(debtId: string, amount: number) {
    let left = r2(amount);
    for (const p of await this.debtTranches(debtId)) {
      if (left <= 0.005) break;
      const a = Number(p.amount);
      if (a <= left + 0.005) { await this.ppRepo.delete(p.id); left = r2(left - a); }
      else { p.amount = r2(a - left); await this.ppRepo.save(p); left = 0; }
    }
  }

  /** План не больше остатка: лишнее снимаем с ближайших траншей. */
  private async trimDebtTranches(debtId: string) {
    const debt = await this.debtRepo.findOne({ where: { id: debtId } });
    if (!debt || isBankDebt(debt)) return;
    const remaining = this.debtRemaining(debt, await this.debtPaymentsTx(debtId));
    const planned = r2((await this.debtTranches(debtId)).reduce((s, p) => s + Number(p.amount), 0));
    const excess = r2(planned - remaining);
    if (excess > 0.005) await this.consumeDebtTranches(debtId, excess);
  }

  /** Расход по настоящему долгу из журнала: держим рядом отданную плановую
   *  оплату (как у «Отдать») — оплата видна в «Планировании» на свою дату.
   *  consume — новая оплата: закрывает ближайшие транши. */
  private async syncDebtPaymentLink(txId: string, opts: { consume?: number; prevDebtId?: string | null } = {}) {
    const tx = await this.txRepo.findOne({ where: { id: txId } });
    const debt = tx?.debtId ? await this.debtRepo.findOne({ where: { id: tx.debtId } }) : null;
    const existing = (await this.ppRepo.find({ where: { receivedTxId: txId } })).find(p => p.debtId) ?? null;
    const shouldExist = !!(tx && debt && !isBankDebt(debt)
      && isPostedFinanceTransaction(tx) && tx.type === FinanceTxType.EXPENSE);
    if (shouldExist && tx && debt) {
      const date = String(tx.date).slice(0, 10);
      const data = { debtId: debt.id, ym: date.slice(0, 7), amount: r2(Number(tx.amount)), dueDate: date, status: 'received' as const, receivedTxId: txId };
      if (existing) await this.ppRepo.update(existing.id, data);
      else await this.ppRepo.save(this.ppRepo.create({ ...data, partNo: 1, auto: true }));
      if (opts.consume) await this.consumeDebtTranches(debt.id, opts.consume);
    } else if (existing?.auto) {
      await this.ppRepo.delete(existing.id);
    }
    const touched = new Set([tx?.debtId, opts.prevDebtId].filter(Boolean) as string[]);
    for (const id of touched) await this.trimDebtTranches(id);
  }

  /** «Отдать»: любая сумма, сегодня или задним числом. */
  async payDebt(id: string, dto: any) {
    const debt = await this.debtRepo.findOne({ where: { id } });
    if (!debt) throw new NotFoundException('Долг не найден');
    if (isBankDebt(debt)) throw new BadRequestException('Платёж банку отмечается в «Рассрочках»');
    if (!dto.accountId) throw new BadRequestException('Укажите счёт');
    const amount = r2(Number(dto.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Сумма должна быть больше нуля');
    const date = String(dto.date || todayISO()).slice(0, 10);
    if (date > todayISO()) throw new BadRequestException('Будущий платёж добавьте траншем — «Отдать» записывает то, что уже отдали');
    const res = await this.ds.transaction(async (em) => {
      // Остаток проверяем внутри транзакции под блокировкой строки долга
      // (15.11.2026): две параллельные «Отдать» больше не проходят проверку
      // обе и не уводят долг в переплату.
      const locked = await em.getRepository(FinanceDebt).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!locked) throw new NotFoundException('Долг не найден');
      const paidTx = this.active(await em.getRepository(FinanceTransaction).find({ where: { type: FinanceTxType.EXPENSE, debtId: id } as any }));
      const remaining = this.debtRemaining(locked, paidTx);
      if (amount > remaining + 0.005) throw new BadRequestException(`Это больше, чем осталось отдать (${fmtSom(remaining)})`);
      const ppRepo = em.getRepository(FinancePlannedPayment);
      // Антидубль: двойной клик или повтор сети не должен отдать дважды.
      const dup = await ppRepo.createQueryBuilder('pp')
        .where('pp.debtId = :id AND pp.status = :st AND pp.amount = :amt', { id, st: 'received', amt: amount })
        .andWhere(`pp.createdAt > now() - interval '60 seconds'`)
        .getOne();
      if (dup) throw new BadRequestException('Такая оплата только что проведена — проверьте журнал');
      // Счёт — как у обычной операции (11.12.2026): архивный скрыт из остатков.
      await this.assertAccountUsable(dto.accountId, em);
      const tx = await this.buildLinkedTx(em, { debtId: id, amount }, dto.accountId, date, dto.comment?.trim() || undefined);
      await ppRepo.save(ppRepo.create({
        debtId: id, ym: date.slice(0, 7), partNo: 1, amount, status: 'received', receivedTxId: tx.id, auto: true, dueDate: date,
      }));
      return tx;
    });
    await this.consumeDebtTranches(id, amount);
    await this.trimDebtTranches(id);
    return { ok: true, txId: res.id };
  }

  /** Отменить отдачу: расход отменяется, из плана она уходит. Закрытые ею
   *  транши не возвращаются — план правят в форме долга. */
  async cancelDebtPayment(id: string, txId: string) {
    const tx = await this.txRepo.findOne({ where: { id: txId } });
    if (!tx || tx.debtId !== id) throw new NotFoundException('Оплата не найдена');
    // auto — отмена удаляет связанную плановую оплату, а не возвращает её траншем.
    await this.ppRepo.update({ receivedTxId: txId } as any, { auto: true });
    return this.removeTransaction(txId);
  }

  /** Σ траншей настоящих долгов, назначенных на месяц (и отданных, и нет). */
  private debtTranchesForYm(planned: FinancePlannedPayment[], debts: FinanceDebt[], ym: string): number {
    const ids = new Set(debts.map(d => d.id));
    return r2(planned.filter(p => p.debtId && ids.has(p.debtId) && p.ym === ym).reduce((s, p) => s + Number(p.amount), 0));
  }

  /** Страница «Долги»: карточка на каждый долг + плитки сверху. */
  private debtsBoard(debts: FinanceDebt[], allExp: FinanceTransaction[], planned: FinancePlannedPayment[], ym: string, m: FinMaps) {
    const today = todayISO();
    const rows = debts.map(d => {
      const total = r2(d.totalAmount);
      const paidBefore = r2(d.paidBefore);
      const payTx = allExp.filter(t => t.debtId === d.id).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const paid = this.sum(payTx);
      const remaining = this.debtRemaining(d, allExp);
      const tranches = planned
        .filter(p => p.debtId === d.id && p.status === 'expected')
        .map(p => ({ id: p.id, date: trancheDate(p), amount: r2(p.amount) }))
        .sort((a, b) => a.date.localeCompare(b.date));
      const plannedSum = r2(tranches.reduce((s, t) => s + t.amount, 0));
      return {
        id: d.id, name: d.name, note: d.note ?? null, counterparty: d.counterparty ?? null,
        totalAmount: total, paidBefore, paid, remaining,
        dueDate: d.dueDate ? String(d.dueDate).slice(0, 10) : null,
        closed: remaining <= 0.005,
        overdue: !!d.dueDate && String(d.dueDate).slice(0, 10) < today && remaining > 0.005,
        payments: payTx.map(t => ({
          txId: t.id, date: String(t.date).slice(0, 10), amount: r2(t.amount),
          account: (t.accountId && m.acc.get(t.accountId)?.name) || null,
        })),
        tranches,
        // Не распределено по траншам — отдадут «когда получится».
        unplanned: r2(Math.max(0, remaining - plannedSum)),
      };
    });
    const active = rows.filter(r => !r.closed);
    // Ближайший срок — намеченный транш или «вернуть до» для суммы вне
    // траншей (01.11.2026: долг без траншей со сроком 2 нояб. не попадал в
    // плитку, показывался транш другого долга на 10-е).
    const next = active
      .flatMap(r => [
        ...r.tranches.map(t => ({ ...t, debtId: r.id, name: r.name, kind: 'tranche' as const })),
        ...(r.dueDate && r.unplanned > 0.005
          ? [{ id: `due:${r.id}`, date: r.dueDate, amount: r.unplanned, debtId: r.id, name: r.name, kind: 'due' as const }]
          : []),
      ])
      .sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'tranche' ? -1 : 1))[0] ?? null;
    const monthPays = rows.flatMap(r => r.payments.filter(p => p.date.slice(0, 7) === ym).map(p => ({ ...p, name: r.name })));
    return {
      rows,
      stats: {
        totalDebt: r2(active.reduce((s, r) => s + r.remaining, 0)),
        count: active.length,
        closedCount: rows.length - active.length,
        next,
        paidMonth: {
          amount: r2(monthPays.reduce((s, p) => s + p.amount, 0)),
          count: monthPays.length,
          names: [...new Set(monthPays.map(p => p.name))],
        },
      },
    };
  }

  // ─── Инвентарь (оборудование + амортизация) ──────────────────────
  /** Полных месяцев эксплуатации от даты покупки до сегодня (не меньше 0). */
  private assetMonthsElapsed(purchaseDate: string | null): number {
    // Общее правило с обзором (15.11.2026): неполный месяц не считаем.
    return assetMonthsBetween(purchaseDate, todayISO());
  }

  /** Расчёт линейной амортизации: цена равными долями за срок службы.
   *  Для списанных/проданных остаточную стоимость считаем нулевой. */
  private decorateAsset(a: FinanceAsset) {
    const price = Number(a.price) || 0;
    const life = Number(a.serviceMonths) || 0;
    // monthlyDep — для показа; накопленное считаем без округления доли
    // (15.11.2026): к концу срока остаток ровно 0.
    const monthlyDep = life > 0 ? r2(price / life) : 0;
    const elapsed = this.assetMonthsElapsed(a.purchaseDate);
    const depreciated = assetDepreciated(price, life, elapsed);
    const residualRaw = life > 0 ? r2(Math.max(0, price - depreciated)) : price;
    const active = a.status === 'in_use' || a.status === 'repair';
    return {
      ...a, price,
      monthlyDep, depreciated: active ? depreciated : price,
      residual: active ? residualRaw : 0,
      monthsElapsed: elapsed,
      wornOut: life > 0 && elapsed >= life,
    };
  }

  async listAssets() {
    const rows = await this.assetRepo.find({ order: { position: 'ASC', createdAt: 'ASC' } });
    return rows.map(a => this.decorateAsset(a));
  }

  async createAsset(dto: any) {
    if (!dto.name?.trim()) throw new BadRequestException('Название обязательно');
    const position = await this.assetRepo.count();
    const saved = await this.assetRepo.save(this.assetRepo.create({
      name: dto.name.trim(), category: dto.category?.trim() || null,
      purchaseDate: dto.purchaseDate || null, price: r2(Number(dto.price) || 0),
      serviceMonths: Math.max(0, Number(dto.serviceMonths) || 0),
      status: ['in_use', 'repair', 'written_off', 'sold'].includes(dto.status) ? dto.status : 'in_use',
      assignee: dto.assignee?.trim() || null, serial: dto.serial?.trim() || null,
      warrantyUntil: dto.warrantyUntil || null, note: dto.note?.trim() || null, position,
    }));
    return this.decorateAsset(saved);
  }

  async updateAsset(id: string, dto: any) {
    const a = await this.assetRepo.findOne({ where: { id } });
    if (!a) throw new NotFoundException('Позиция инвентаря не найдена');
    if (dto.name !== undefined) a.name = String(dto.name).trim();
    if (dto.category !== undefined) a.category = dto.category?.trim() || null;
    if (dto.purchaseDate !== undefined) a.purchaseDate = dto.purchaseDate || null;
    if (dto.price !== undefined) a.price = r2(Number(dto.price) || 0);
    if (dto.serviceMonths !== undefined) a.serviceMonths = Math.max(0, Number(dto.serviceMonths) || 0);
    if (dto.status !== undefined && ['in_use', 'repair', 'written_off', 'sold'].includes(dto.status)) a.status = dto.status;
    if (dto.assignee !== undefined) a.assignee = dto.assignee?.trim() || null;
    if (dto.serial !== undefined) a.serial = dto.serial?.trim() || null;
    if (dto.warrantyUntil !== undefined) a.warrantyUntil = dto.warrantyUntil || null;
    if (dto.note !== undefined) a.note = dto.note?.trim() || null;
    return this.decorateAsset(await this.assetRepo.save(a));
  }

  async removeAsset(id: string) { await this.assetRepo.delete(id); return { ok: true }; }

  // ─── Финансовый отчёт (Excel) ────────────────────────────────────
  /** Вся история финансов одним файлом Excel, 13 листов (06.11.2026, макет
   *  утверждён владельцем). Считается теми же правилами, что и экраны
   *  «Финансов»: статьи расхода — groupOf, направления — directionOf,
   *  зарплата — та же ведомость expenseDetail('salary') за каждый месяц. */
  async financeReport(userId?: string): Promise<{ buffer: Buffer; filename: string }> {
    const today = todayISO();
    const curYm = currentYm();
    const exportedAt = new Date();
    const [m, txAll, plans, assets, users, board, actRows, transportRows] = await Promise.all([
      this.maps(),
      this.txRepo.find(),
      this.ppRepo.find(),
      this.listAssets(),
      this.ds.query(`SELECT id, name FROM users`).catch(() => [] as any[]),
      // Отчёт не должен падать целиком из-за одного блока: без рассрочек
      // файл всё равно полезен (и это видно — лист будет пустым).
      this.installmentsBoard().catch((e: any) => {
        this.logger.warn(`finance report: installments skipped: ${e?.message || e}`);
        return { rows: [], banks: [] } as any;
      }),
      this.ds.query(
        `SELECT a.action, a.route, a.details, a."createdAt", a."userId", u.name AS "userName"
         FROM finance_activity a LEFT JOIN users u ON u.id = a."userId"
         ORDER BY a."createdAt" DESC`,
      ).catch(() => [] as any[]),
      // Расходы, которыми оплачены заявки «Транспорт по работе» (11.12.2026).
      this.ds.query(`SELECT "financeTxId" AS id FROM transport_requests WHERE "financeTxId" IS NOT NULL`)
        .catch(() => [] as any[]),
    ]);
    const transportTxIds = new Set<string>((transportRows as any[]).map(x => String(x.id)));
    const userName = new Map<string, string>((users as any[]).map(u => [String(u.id), String(u.name || '')]));
    const accName = (id?: string | null) => (id ? m.acc.get(id)?.name ?? null : null);
    const DIR_LABEL: Record<string, string> = { smm: 'SMM', development: 'Development', design: 'Design', maintenance: 'Обслуживание' };
    const GROUP_LABEL: Record<string, string> = {
      salary: 'Зарплата', rent_subs: 'Аренда и подписки', debts: 'Долги', installments: 'Кредиты банкам', transport: 'Транспорт', other: 'Прочее',
    };
    const PROJECT_STATUS: Record<string, string> = { active: 'Активный', paused: 'На паузе', lead: 'Лид', done: 'Завершён', archived: 'В архиве' };

    // ── Операции: по дате, затем по времени внесения. Номер = строка листа.
    const sorted = [...txAll].sort((a, b) => String(a.date).localeCompare(String(b.date))
      || new Date(a.createdAt as any).getTime() - new Date(b.createdAt as any).getTime());
    const txs: ReportTx[] = sorted.map((t, i) => {
      const date = String(t.date).slice(0, 10);
      const status: ReportTxStatus = t.status === FinanceTxStatus.CANCELLED ? 'cancelled'
        : t.status === FinanceTxStatus.PENDING ? 'pending'
          : date > today ? 'future' : 'posted';
      const direction = t.type === FinanceTxType.INCOME ? this.directionOf(t, m) : null;
      let expenseGroup: string | null = null;
      if (t.type === FinanceTxType.EXPENSE) {
        expenseGroup = this.groupOf(t, m);
        if (!expenseGroup) {
          const catName = (t.categoryId ? m.cat.get(t.categoryId)?.name : null) ?? t.category ?? '';
          expenseGroup = reportFallbackExpenseGroup(catName, transportTxIds.has(t.id));
        }
      }
      return {
        id: t.id, no: i + 1, date, type: t.type, status, amount: r2(Number(t.amount) || 0),
        accountId: t.accountId ?? null, fromAccountId: t.fromAccountId ?? null, toAccountId: t.toAccountId ?? null,
        legacySaving: isLegacySaving(t), affectsBalance: t.affectsBalance !== false,
        accountName: accName(t.accountId) ?? (t.account || null),
        fromName: accName(t.fromAccountId), toName: accName(t.toAccountId),
        categoryId: t.categoryId ?? null,
        category: (t.categoryId ? m.cat.get(t.categoryId)?.name : null) ?? t.category ?? null,
        groupKey: t.type === FinanceTxType.INCOME ? direction : expenseGroup,
        groupLabel: t.type === FinanceTxType.INCOME
          ? (direction ? DIR_LABEL[direction] ?? direction : null)
          : expenseGroup ? GROUP_LABEL[expenseGroup] : null,
        directionLabel: direction ? DIR_LABEL[direction] ?? direction : null,
        projectId: t.projectId ?? null,
        project: (t.projectId ? m.proj.get(t.projectId)?.name : null) ?? t.project ?? null,
        employeeId: t.employeeId ?? null,
        employee: t.employeeId ? m.emp.get(t.employeeId)?.name ?? null : null,
        recipient: reportRecipientName(t.recipientId, id => m.emp.get(id)?.name, id => userName.get(id)),
        salaryYm: t.employeeId ? (t.salaryYm || null) : null,
        debtId: t.debtId ?? null, debt: t.debtId ? m.debt.get(t.debtId)?.name ?? null : null,
        subscriptionId: t.subscriptionId ?? null,
        subscription: t.subscriptionId ? m.sub.get(t.subscriptionId)?.name ?? null : null,
        counterparty: t.counterparty ?? null, comment: t.comment ?? null, description: t.description ?? null,
        paymentMethod: t.paymentMethod ?? null, source: t.source ?? null,
        createdBy: t.createdById ? userName.get(t.createdById) ?? null : null,
        createdAt: t.createdAt ? new Date(t.createdAt as any) : null,
        updatedAt: t.updatedAt ? new Date(t.updatedAt as any) : null,
      };
    });
    const txById = new Map(txs.map(t => [t.id, t]));

    // ── Ожидаемые оплаты клиентов.
    const reportPlans: ReportPlan[] = plans.filter(p => p.projectId).map(p => {
      const proj = m.proj.get(p.projectId!);
      const rtx = p.receivedTxId ? txById.get(p.receivedTxId) : null;
      const live = rtx && rtx.status !== 'cancelled' ? rtx : null;
      const st = proj ? (proj.archived ? 'archived' : proj.status || 'active') : 'archived';
      return {
        id: p.id,
        project: proj?.name ?? 'Проект удалён',
        direction: proj?.direction ? DIR_LABEL[proj.direction] ?? proj.direction : null,
        manager: proj?.salesManagerId ? userName.get(proj.salesManagerId) ?? null : null,
        // QA 17.12.2026: у SMM и обслуживания — тариф цикла этой оплаты по
        // истории проекта (оплаченные циклы — по старому), у разработки и
        // дизайна тариф — сумма договора, как и была.
        tariff: proj
          ? (['smm', 'maintenance'].includes(proj.direction) ? cycleTariff(proj, p.ym) : r2(Number(proj.tariff) || 0))
          : null,
        projectStatus: PROJECT_STATUS[st] || st,
        earning: proj ? isEarning(proj) : false,
        ym: p.ym, partNo: Number(p.partNo) || 1, amount: r2(Number(p.amount) || 0),
        dueDate: p.dueDate ? String(p.dueDate).slice(0, 10) : null,
        status: p.status,
        // Ссылка на отменённую или удалённую операцию — то же, что её нет.
        receivedTxId: live ? p.receivedTxId : null,
        receivedTx: live ? { no: live.no, date: live.date, amount: live.amount, account: live.accountName } : null,
        auto: !!p.auto,
        prepay: !!p.prepay,
        discount: r2(Number(p.discount) || 0),
      };
    });

    // ── Зарплата: ведомость каждого месяца с первой зарплатной операции.
    const payMonths = txs.filter(t => t.employeeId && t.status !== 'cancelled').map(t => t.salaryYm || t.date.slice(0, 7)).sort();
    const payroll: ReportPayrollRow[] = [];
    if (payMonths.length) {
      let guard = 0;
      for (let ym = payMonths[0]; ym <= curYm && guard < 120; ym = shiftYm(ym, 1), guard++) {
        let d: any = null;
        try { d = await this.expenseDetail('salary', ym); }
        catch (e: any) { this.logger.warn(`finance report: payroll ${ym} skipped: ${e?.message || e}`); continue; }
        const period = d?.period || {};
        for (const row of d?.rows || []) {
          payroll.push({
            ym, employee: row.name, role: row.role ?? null,
            salary: r2(row.salary), bonus: r2(row.bonus), fine: r2(row.fine), vacation: r2(row.vacation || 0),
            installment: r2(row.installment || 0), advance: r2(row.advance), paid: r2(row.paid), toPay: r2(row.toPay),
            frozen: !!row.frozen, periodStatus: period.status ?? null,
            closedAt: period.closedAt ? new Date(period.closedAt) : null, paidAt: row.paidAt ?? null,
          });
        }
      }
    }

    const employees: ReportEmployee[] = m.employees.map(e => ({
      name: e.name, role: e.role ?? null, status: e.status ?? null,
      hireDate: e.hireDate ?? null, terminationDate: e.terminationDate ?? null,
      salaryNow: r2(salaryForMonth(e, curYm)), salaryHistory: (e.salaryHistory || {}) as Record<string, number>,
      hasCrmUser: !!e.userId, category: e.category ?? null,
    }));

    // ── Долги (без банков), кредиты банкам и рассрочки сотрудникам.
    const postedExp = txAll.filter(t => t.type === FinanceTxType.EXPENSE && isPostedFinanceTransactionAsOf(t, today));
    const debts: ReportDebt[] = m.realDebts.map(d => ({
      id: d.id, name: d.name, counterparty: d.counterparty ?? null,
      total: r2(d.totalAmount), paidBefore: r2(d.paidBefore),
      paidInCrm: this.sum(postedExp.filter(t => t.debtId === d.id)),
      remaining: this.debtRemaining(d, postedExp),
      dueDate: d.dueDate ? String(d.dueDate).slice(0, 10) : null, note: d.note ?? null,
      createdAt: d.createdAt ? new Date(d.createdAt as any) : null,
      tranches: plans.filter(p => p.debtId === d.id).map(p => ({
        date: p.dueDate ? String(p.dueDate).slice(0, 10) : `${p.ym}-01`, amount: r2(p.amount), received: p.status === 'received',
      })),
    }));
    const banks: ReportBank[] = (board.banks || []).map((b: any) => ({
      name: b.name, bank: b.bank ?? null, total: r2(b.total), paidBefore: r2(b.paidBefore), monthly: r2(b.monthly),
      dueDay: b.dueDay ?? null, paid: r2(b.paid), remaining: r2(b.remaining), done: !!b.done,
      next: b.next ? { date: b.next.date, amount: r2(b.next.amount), overdue: !!b.next.overdue } : null,
      plan: (b.plan || []).map((p: any) => ({ date: p.date, amount: r2(p.amount), paid: !!p.paid, overdue: !!p.overdue })),
      note: b.note ?? null,
    }));
    const installments: ReportInstallment[] = (board.rows || []).map((x: any) => ({
      employee: x.employee?.name ?? '—', name: x.installment?.name ?? '', method: x.installment?.method ?? 'salary',
      total: r2(x.installment?.totalAmount), monthly: r2(x.installment?.monthlyAmount), startYm: x.installment?.startYm ?? null,
      paid: r2(x.paid), remaining: r2(x.remaining), done: !!x.done,
      next: x.next ? { date: x.next.date, amount: r2(x.next.amount) } : null,
      overdue: x.overdue ? { amount: r2(x.overdue.amount), count: Number(x.overdue.count) || 0, since: x.overdue.since } : null,
      schedule: (x.schedule || []).map((e: any) => ({
        ym: e.ym, date: e.date, amount: r2(e.amount), outstanding: r2(e.outstanding), status: String(e.status || ''),
      })),
    }));

    const subscriptions: ReportSubscription[] = m.subscriptions.map(s => ({
      id: s.id, name: s.name, kind: s.kind ?? null, amount: r2(s.amount), dueDay: s.dueDay ?? null, active: s.active !== false,
      start: s.dueDate ? String(s.dueDate).slice(0, 10) : null, end: s.endDate ? String(s.endDate).slice(0, 10) : null,
      marks: (s.paidMarks || []).map(x => ({ ym: x.ym, date: x.date ?? null })),
    }));

    const reportAssets: ReportAsset[] = (assets as any[]).map(a => ({
      name: a.name, category: a.category ?? null, purchaseDate: a.purchaseDate ? String(a.purchaseDate).slice(0, 10) : null,
      price: r2(a.price), serviceMonths: Number(a.serviceMonths) || 0, monthlyDep: r2(a.monthlyDep),
      depreciated: r2(a.depreciated), residual: r2(a.residual), status: a.status ?? null, assignee: a.assignee ?? null,
      serial: a.serial ?? null, warrantyUntil: a.warrantyUntil ? String(a.warrantyUntil).slice(0, 10) : null,
      note: a.note ?? null, wornOut: !!a.wornOut,
    }));

    // ── Журнал: поля и id — человеческими словами, как на странице «Активность».
    const refs: Record<string, Map<string, string>> = {
      accountId: new Map(m.accounts.map(x => [x.id, x.name])), fromAccountId: new Map(m.accounts.map(x => [x.id, x.name])),
      toAccountId: new Map(m.accounts.map(x => [x.id, x.name])), categoryId: new Map(m.categories.map(x => [x.id, x.name])),
      projectId: new Map(m.projects.map(x => [x.id, x.name])), employeeId: new Map(m.employees.map(x => [x.id, x.name])),
      debtId: new Map(m.debts.map(x => [x.id, x.name])), subscriptionId: new Map(m.subscriptions.map(x => [x.id, x.name])),
      assetId: new Map((assets as any[]).map(x => [x.id, x.name])),
    };
    const activity: ReportActivity[] = (actRows as any[]).map(row => {
      const det = row.details || {};
      const before = det.before && typeof det.before === 'object' ? det.before : null;
      const after = det.after && typeof det.after === 'object' ? det.after : null;
      const subject = after || before || (det.input && typeof det.input === 'object' ? det.input : null) || det;
      const objName = subject?.name
        || (subject?.amount != null ? `${REPORT_TYPE_LABEL[subject.type] || ''} ${reportMoney(subject.amount)}`.trim() : null)
        || (subject?.projectId && refs.projectId.get(subject.projectId))
        || (subject?.employeeId && refs.employeeId.get(subject.employeeId))
        || null;
      return {
        at: new Date(row.createdAt), user: row.userName ?? null, action: String(row.action || ''), route: row.route ?? null,
        object: objName ? String(objName) : null,
        before: describeReportFields(before, refs), after: describeReportFields(after, refs),
        input: describeReportFields(det.input && typeof det.input === 'object' ? det.input : (before || after ? null : det), refs),
      };
    });

    const exportedBy = userId ? userName.get(userId) ?? null : null;
    const buffer = await buildFinanceReport({
      exportedAt, exportedBy, today, thresholds: { lateDays: 3, bigExpense: 500 },
      accounts: m.accounts.map(a => ({
        id: a.id, name: a.name, kind: a.kind ?? (a.key === 'cash' ? 'cash' : 'bank'), startBalance: r2(a.startBalance), archived: !!a.archived,
      })),
      txs, plans: reportPlans, payroll, employees, debts, banks, installments, subscriptions,
      assets: reportAssets, activity,
    });

    // Кто и когда скачал всю историю финансов — тоже в журнал.
    await this.logReportDownload(userId, { operations: txs.length, months: payMonths.length ? payroll.length : 0 });
    const d = today.split('-');
    return { buffer, filename: `SABT — финансы — вся история — ${d[2]}.${d[1]}.${d[0]}.xlsx` };
  }

  /** Запись «Скачал финансовый отчёт» в журнал финансов. Под «Войти как» —
   *  ничего (11.12.2026, решение владельца 13.11.2026: «Войти как» не
   *  оставляет следов) — как logAutoLink и FinanceActivityInterceptor. */
  private async logReportDownload(userId: string | undefined, input: { operations: number; months: number }) {
    if (impersonationStore.getStore()) return;
    try {
      const repo = this.ds.getRepository(FinanceActivity);
      await repo.save(repo.create({
        userId: userId ?? null, action: 'Скачал финансовый отчёт (Excel)', route: 'GET /api/finance/export/report',
        details: { input } as any,
      }));
    } catch (e: any) {
      this.logger.warn(`finance report activity log failed: ${e?.message || e}`);
    }
  }

  // ─── Резервная копия / сброс ─────────────────────────────────────
  private async exportAllWithManager(em: EntityManager) {
    const [accounts, categories, projects, employees, subscriptions, debts, plannedPayments, transactions, assets, forecastAdjustments, installments] = await Promise.all([
      em.getRepository(FinanceAccount).find(),
      em.getRepository(FinanceCategory).find(),
      em.getRepository(FinanceProject).find(),
      em.getRepository(FinanceEmployee).find(),
      em.getRepository(FinanceSubscription).find(),
      em.getRepository(FinanceDebt).find(),
      em.getRepository(FinancePlannedPayment).find(),
      em.getRepository(FinanceTransaction).find(),
      em.getRepository(FinanceAsset).find(),
      em.getRepository(FinanceForecastAdjustment).find(),
      this.instRepo ? em.getRepository(FinanceInstallment).find() : Promise.resolve([] as FinanceInstallment[]),
    ]);
    // Разделы, которых раньше в копии не было (15.11.2026): закрытые
    // зарплатные периоды, решения по опозданиям, план «Прочего», состояние
    // SMM-циклов и решения по отпускам за свой счёт. Сырые таблицы и колонки
    // читаем, только если они есть: ошибка запроса оборвала бы транзакцию.
    const payrollPeriods = await em.getRepository(FinancePayrollPeriod).find();
    const lateFineDecisions = await em.getRepository(LateFineDecision).find();
    const otherPlans: Array<{ ym: string; amount: string | number }> = await this.relationExists(em, 'finance_other_plans')
      ? await em.query(`SELECT ym, amount FROM finance_other_plans ORDER BY ym`)
      : [];
    const smmCycleStates: Array<{ id: string; smmCycle: any }> = await this.relationExists(em, 'finance_projects', 'smmCycle')
      ? await em.query(`SELECT id, "smmCycle" FROM finance_projects WHERE "smmCycle" IS NOT NULL`)
      : [];
    const vacationDecisions: Array<{ id: string; decisions: any }> = await this.relationExists(em, 'employee_vacations', 'decisions')
      ? await em.query(`SELECT id, decisions FROM employee_vacations WHERE decisions IS NOT NULL`)
      : [];
    return {
      version: 2, exportedAt: new Date().toISOString(),
      accounts, categories, projects, employees, subscriptions, debts,
      plannedPayments, transactions, assets, forecastAdjustments, installments,
      payrollPeriods, lateFineDecisions, otherPlans, smmCycleStates, vacationDecisions,
    };
  }

  /** Есть ли таблица (и колонка) — без ошибки, которая оборвала бы
   *  транзакцию бэкапа на старой схеме (15.11.2026). */
  private async relationExists(em: EntityManager, table: string, column?: string): Promise<boolean> {
    const rows: Array<{ ok: boolean }> = column
      ? await em.query(
        `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2) AS ok`,
        [table, column])
      : await em.query(`SELECT to_regclass($1::text) IS NOT NULL AS ok`, [table]);
    return !!rows?.[0]?.ok;
  }

  async exportAll() {
    // Все таблицы читаются из одного repeatable-read snapshot: параллельная
    // оплата не может попасть в экспорт наполовину (план без проводки).
    return this.ds.transaction('REPEATABLE READ', em => this.exportAllWithManager(em));
  }

  private backupStats(data: Awaited<ReturnType<FinanceService['exportAllWithManager']>>) {
    return {
      transactions: data.transactions.length, plannedPayments: data.plannedPayments.length,
      projects: data.projects.length, employees: data.employees.length,
      accounts: data.accounts.length, debts: data.debts.length,
      subscriptions: data.subscriptions.length, assets: data.assets.length,
      forecastAdjustments: data.forecastAdjustments.length,
      installments: data.installments.length,
      payrollPeriods: data.payrollPeriods?.length ?? 0,
      lateFineDecisions: data.lateFineDecisions?.length ?? 0,
      otherPlans: data.otherPlans?.length ?? 0,
    };
  }

  /** Блокирует финансовые таблицы на время destructive-операции. Уже
   * начавшиеся записи сначала коммитятся и попадут в safety snapshot; новые
   * ждут завершения импорта/сброса и не могут исчезнуть между снимком и DELETE. */
  private async lockFinanceTables(em: EntityManager) {
    await em.query(`
      LOCK TABLE
        finance_planned_payments,
        finance_transactions,
        finance_forecast_adjustments,
        finance_installments,
        finance_assets,
        finance_debts,
        finance_subscriptions,
        finance_employees,
        finance_projects,
        finance_categories,
        finance_accounts,
        finance_payroll_periods,
        late_fine_decisions
      IN ACCESS EXCLUSIVE MODE
    `);
  }

  private async saveBackupWithManager(
    em: EntityManager,
    kind: 'pre_restore' | 'pre_import' | 'pre_reset',
    data: Awaited<ReturnType<FinanceService['exportAllWithManager']>>,
  ) {
    const repo = em.getRepository(FinanceBackup);
    return repo.save(repo.create({ kind, stats: this.backupStats(data), data }));
  }

  private async replaceFinanceData(em: EntityManager, data: any) {
    const txRepo = em.getRepository(FinanceTransaction);
    const ppRepo = em.getRepository(FinancePlannedPayment);
    const assetRepo = em.getRepository(FinanceAsset);
    const forecastAdjRepo = em.getRepository(FinanceForecastAdjustment);
    const debtRepo = em.getRepository(FinanceDebt);
    const subRepo = em.getRepository(FinanceSubscription);
    const empRepo = em.getRepository(FinanceEmployee);
    const projRepo = em.getRepository(FinanceProject);
    const catRepo = em.getRepository(FinanceCategory);
    const accRepo = em.getRepository(FinanceAccount);
    const instRepo: Repository<FinanceInstallment> | undefined = em.getRepository(FinanceInstallment);
    for (const repo of [txRepo, ppRepo, forecastAdjRepo, instRepo, assetRepo, debtRepo, subRepo, empRepo, projRepo, catRepo, accRepo]) {
      if (repo) await repo.createQueryBuilder().delete().execute();
    }
    const save = async (repo: Repository<any>, rows: any[]) => {
      if (rows.length) await repo.save(rows, { chunk: 500 });
    };
    await save(accRepo, data.accounts);
    await save(catRepo, data.categories);
    await save(projRepo, data.projects);
    await save(empRepo, data.employees);
    await save(subRepo, data.subscriptions);
    await save(debtRepo, data.debts);
    await save(ppRepo, data.plannedPayments);
    await save(txRepo, data.transactions);
    await save(assetRepo, data.assets || []);
    await save(forecastAdjRepo, data.forecastAdjustments || []);
    // Старые снимки без рассрочек восстанавливаются как «рассрочек нет».
    if (instRepo) await save(instRepo, data.installments || []);

    // Разделы с 15.11.2026. В старой копии раздела нет — текущие строки не
    // трогаем: иначе восстановление переоткрыло бы закрытые месяцы и вернуло
    // разобранные опоздания в список.
    if (Array.isArray(data.payrollPeriods)) {
      const periodRepo = em.getRepository(FinancePayrollPeriod);
      await periodRepo.createQueryBuilder().delete().execute();
      await save(periodRepo, data.payrollPeriods);
    }
    if (Array.isArray(data.lateFineDecisions)) {
      const lateRepo = em.getRepository(LateFineDecision);
      await lateRepo.createQueryBuilder().delete().execute();
      await save(lateRepo, data.lateFineDecisions);
    }
    if (Array.isArray(data.otherPlans) && await this.relationExists(em, 'finance_other_plans')) {
      await em.query(`DELETE FROM finance_other_plans`);
      for (const row of data.otherPlans) {
        const amount = Number(row?.amount);
        if (!YM_RE.test(String(row?.ym || '')) || !Number.isFinite(amount)) continue;
        await em.query(
          `INSERT INTO finance_other_plans (ym, amount, "updatedAt") VALUES ($1, $2, now())`,
          [row.ym, r2(amount)],
        );
      }
    }
    if (Array.isArray(data.smmCycleStates) && await this.relationExists(em, 'finance_projects', 'smmCycle')) {
      for (const row of data.smmCycleStates) {
        if (!row?.id || !row.smmCycle || typeof row.smmCycle !== 'object') continue;
        await em.query(`UPDATE finance_projects SET "smmCycle" = $2::jsonb WHERE id = $1`, [row.id, JSON.stringify(row.smmCycle)]);
      }
    }
    if (Array.isArray(data.vacationDecisions) && await this.relationExists(em, 'employee_vacations', 'decisions')) {
      // Отпуска живут в карточке сотрудника — их не трогаем, только решения
      // финансов («удержать / не удерживать»): они ссылаются на записи ведомости.
      await em.query(`UPDATE employee_vacations SET decisions = NULL WHERE decisions IS NOT NULL`);
      for (const row of data.vacationDecisions) {
        if (!row?.id || !row.decisions || typeof row.decisions !== 'object') continue;
        await em.query(`UPDATE employee_vacations SET decisions = $2::jsonb WHERE id = $1`, [row.id, JSON.stringify(row.decisions)]);
      }
    }
  }

  // ─── Снимки данных (автобэкап) ───────────────────────────────────
  /** Ежедневный снимок в 02:00 Душанбе — страховка от случайной порчи данных
   *  (инлайн-правки журнала, неудачный импорт). */
  @Cron('0 2 * * *', { timeZone: 'Asia/Dushanbe' })
  async autoBackup() {
    try {
      await this.createBackupSnapshot('auto');
    } catch (e: any) {
      // QA 17.12.2026: не только в лог сервера (его владелец не видит), но и в
      // журнал ошибок CRM с сообщением основателю.
      await reportFinanceCronFailure(this.logger, this.crmErrors, 'auto-backup', 'автоснимок в 02:00 не создан', e);
    }
  }

  /** Держим последние 30 авто-снимков и 10 ручных/предвосстановительных. */
  private async pruneBackups() {
    const all = await this.backupRepo.find({ order: { createdAt: 'DESC' } as any, select: ['id', 'kind', 'createdAt'] as any });
    const over = (kinds: string[], keep: number) =>
      all.filter(b => kinds.includes(b.kind)).slice(keep).map(b => b.id);
    const ids = [...over(['auto'], 30), ...over(['manual', 'pre_restore', 'pre_import', 'pre_reset'], 10)];
    if (ids.length) await this.backupRepo.delete(ids);
  }

  private async safePruneBackups() {
    try {
      await this.pruneBackups();
    } catch (e: any) {
      // Основная операция уже могла успешно закоммититься. Ошибка служебной
      // ротации не должна провоцировать пользователя повторять import/reset.
      this.logger.warn(`finance backup pruning failed: ${String(e?.message || e).slice(0, 160)}`);
    }
  }

  async createBackupSnapshot(kind: 'auto' | 'manual' | 'pre_restore' | 'pre_import' | 'pre_reset' = 'manual') {
    const data = await this.exportAll();
    const stats = this.backupStats(data);
    const saved = await this.backupRepo.save(this.backupRepo.create({ kind, stats, data }));
    await this.safePruneBackups();
    return { id: saved.id, kind: saved.kind, createdAt: saved.createdAt, stats };
  }

  /** Список снимков без тяжёлого поля data. */
  async listBackups() {
    const rows = await this.backupRepo.find({
      order: { createdAt: 'DESC' } as any,
      select: ['id', 'kind', 'stats', 'createdAt'] as any,
    });
    return rows;
  }

  async getBackup(id: string) {
    const b = await this.backupRepo.findOne({ where: { id } });
    if (!b) throw new NotFoundException('Снимок не найден');
    return b;
  }

  /** Восстановить данные из снимка; текущее состояние прежде сохраняется
   *  отдельным снимком pre_restore — восстановление всегда обратимо. */
  async restoreBackup(id: string) {
    const b = await this.getBackup(id);
    return this.importAll(b.data, 'pre_restore');
  }

  /** Полная проверка файла выполняется ДО снимка и удаления данных. */
  private validateImport(data: any) {
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new BadRequestException('Неверный формат файла');
    if (data.version != null && ![1, 2].includes(Number(data.version)))
      throw new BadRequestException(`Версия резервной копии ${data.version} не поддерживается`);
    const required = ['accounts', 'categories', 'projects', 'employees', 'subscriptions', 'debts', 'plannedPayments', 'transactions'];
    for (const key of required) {
      if (!Array.isArray(data[key])) throw new BadRequestException(`В резервной копии отсутствует раздел «${key}»`);
    }
    if (data.accounts.length === 0 || data.categories.length === 0)
      throw new BadRequestException('Резервная копия должна содержать счета и категории');
    if (data.assets != null && !Array.isArray(data.assets))
      throw new BadRequestException('Раздел «assets» должен быть массивом');
    if (data.forecastAdjustments != null && !Array.isArray(data.forecastAdjustments))
      throw new BadRequestException('Раздел «forecastAdjustments» должен быть массивом');
    if (data.installments != null && !Array.isArray(data.installments))
      throw new BadRequestException('Раздел «installments» должен быть массивом');
    // Разделы с 15.11.2026 — необязательны (старые копии без них валидны).
    for (const key of ['payrollPeriods', 'lateFineDecisions', 'otherPlans', 'smmCycleStates', 'vacationDecisions']) {
      if (data[key] != null && !Array.isArray(data[key]))
        throw new BadRequestException(`Раздел «${key}» должен быть массивом`);
    }
    if (Array.isArray(data.payrollPeriods)) {
      for (const p of data.payrollPeriods) {
        if (!p || !YM_RE.test(String(p.ym || '')) || !['open', 'closed'].includes(p.status))
          throw new BadRequestException('Зарплатные периоды: неверная запись');
      }
    }
    if (Array.isArray(data.lateFineDecisions)) {
      for (const d of data.lateFineDecisions) {
        if (!d?.id || !d.userId || !d.date || !['fined', 'forgiven'].includes(d.decision))
          throw new BadRequestException('Решения по опозданиям: неверная запись');
      }
    }
    const ids = (rows: any[], label: string) => {
      const seen = new Set<string>();
      for (const row of rows) {
        if (!row || typeof row !== 'object' || !row.id) throw new BadRequestException(`${label}: запись без id`);
        if (seen.has(row.id)) throw new BadRequestException(`${label}: повторяющийся id ${row.id}`);
        seen.add(row.id);
      }
      return seen;
    };
    ids(data.accounts, 'Счета');
    ids(data.categories, 'Категории');
    ids(data.projects, 'Проекты');
    ids(data.employees, 'Сотрудники');
    ids(data.debts, 'Долги');
    ids(data.subscriptions, 'Подписки');
    ids(data.plannedPayments, 'Плановые оплаты');
    ids(data.transactions, 'Транзакции');
    if (data.assets?.length) ids(data.assets, 'Инвентарь');
    if (data.installments?.length) ids(data.installments, 'Рассрочки');
    const externalPairs = new Set<string>();
    for (const tx of data.transactions) {
      const amount = Number(tx.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException(`Транзакция ${tx.id}: неверная сумма`);
      if (tx.source === 'notion') {
        if (!String(tx.externalId || '').trim()) {
          throw new BadRequestException(`Транзакция ${tx.id}: архив Notion требует externalId`);
        }
        if (tx.affectsBalance !== false) {
          throw new BadRequestException(`Транзакция ${tx.id}: архив Notion должен иметь affectsBalance=false`);
        }
      }
      if (tx.source != null && tx.externalId != null) {
        const pair = `${String(tx.source)}\u0000${String(tx.externalId)}`;
        if (externalPairs.has(pair)) {
          throw new BadRequestException(
            `Транзакции: повторяющаяся пара source/externalId ${tx.source}/${tx.externalId}`,
          );
        }
        externalPairs.add(pair);
      }
    }
  }

  /** Приводит старые backup-версии к текущей модели до записи. Иначе v1
   * с legacy account восстановится «успешно», но деньги появятся на счетах
   * только после рестарта и runtime-бэкфилла. */
  private normalizeImportData(data: any) {
    const normalized = JSON.parse(JSON.stringify(data));
    const rawVersion = normalized.version == null ? 1 : Number(normalized.version);
    if (![1, 2].includes(rawVersion)) {
      throw new BadRequestException(`Версия резервной копии ${normalized.version} не поддерживается`);
    }
    const legacyV1 = rawVersion === 1;
    if (legacyV1 && !Array.isArray(normalized.plannedPayments)) {
      normalized.plannedPayments = [];
    }
    const accountByKey = new Map<string, string>(
      (Array.isArray(normalized.accounts) ? normalized.accounts : [])
        .filter((account: any) => account?.key && account?.id)
        .map((account: any) => [String(account.key), String(account.id)]),
    );
    if (Array.isArray(normalized.transactions)) normalized.transactions = normalized.transactions.map((tx: any) => {
      if (!tx.accountId && tx.account && accountByKey.has(String(tx.account))) {
        tx.accountId = accountByKey.get(String(tx.account));
      }
      tx.source ??= null;
      tx.externalId ??= null;
      // Архив до cutover никогда не должен влиять на стартовый баланс CRM,
      // даже если старый backup был создан до появления этого флага.
      tx.affectsBalance = tx.source === 'notion' ? false : tx.affectsBalance !== false;
      return tx;
    });
    if (Array.isArray(normalized.projects)) normalized.projects = normalized.projects.map((project: any) => {
      if (project.archived || project.status === 'archived') {
        project.archived = true;
        project.status = 'archived';
      } else {
        project.archived = false;
      }
      return project;
    });
    if (Array.isArray(normalized.employees)) normalized.employees = normalized.employees.map((employee: any) => {
      if (employee.status === 'inactive') employee.status = 'fired';
      // Для legacy backup текущая ставка — единственный доступный baseline.
      // Закрепляем её при импорте, чтобы последующее повышение не переписало
      // задним числом все старые месяцы через fallback employee.salary.
      if (!employee.salaryHistory || !Object.keys(employee.salaryHistory).length) {
        const effectiveYm = ymOf(employee.hireDate || employee.createdAt || todayISO());
        employee.salaryHistory = { [effectiveYm]: r2(employee.salary) };
      }
      return employee;
    });
    normalized.version = 2;
    normalized.assets ||= [];
    normalized.forecastAdjustments ||= [];
    normalized.installments ||= [];
    return normalized;
  }

  /** Импорт атомарный: при любой ошибке PostgreSQL откатывает очистку и
   *  все вставки. Перед обычным импортом дополнительно сохраняем pre_import. */
  async importAll(
    data: any,
    safetyKind: false | 'pre_import' | 'pre_restore' = 'pre_import',
  ) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new BadRequestException('Неверный формат файла');
    }
    const normalized = this.normalizeImportData(data);
    this.validateImport(normalized);
    let safetyBackupId: string | null = null;
    await this.ds.transaction('SERIALIZABLE', async em => {
      await this.lockFinanceTables(em);
      if (safetyKind) {
        const before = await this.exportAllWithManager(em);
        safetyBackupId = (await this.saveBackupWithManager(em, safetyKind, before)).id;
      }
      await this.replaceFinanceData(em, normalized);
    });
    if (safetyKind) await this.safePruneBackups();
    return { ok: true, safetyBackupId };
  }

  /** Полный сброс финансовых данных. reseed=true → пересоздаёт дефолты. */
  async resetAll(reseed = true) {
    let safetyBackupId: string | null = null;
    await this.ds.transaction('SERIALIZABLE', async em => {
      await this.lockFinanceTables(em);
      const before = await this.exportAllWithManager(em);
      safetyBackupId = (await this.saveBackupWithManager(em, 'pre_reset', before)).id;
      // Полный сброс чистит и разделы с 15.11.2026: периоды, решения по
      // опозданиям, план «Прочего», решения по отпускам.
      await this.replaceFinanceData(em, {
        accounts: [], categories: [], projects: [], employees: [],
        subscriptions: [], debts: [], plannedPayments: [], transactions: [],
        assets: [], forecastAdjustments: [],
        payrollPeriods: [], lateFineDecisions: [], otherPlans: [], smmCycleStates: [], vacationDecisions: [],
      });
      if (reseed) {
        const accRepo = em.getRepository(FinanceAccount);
        const catRepo = em.getRepository(FinanceCategory);
        await accRepo.save(DEFAULT_ACCOUNTS.map(a => accRepo.create({ ...a, startBalance: 0 })));
        await catRepo.save(DEFAULT_CATEGORIES.map(c => catRepo.create(c)));
      }
    });
    await this.safePruneBackups();
    return { ok: true, safetyBackupId };
  }
}
