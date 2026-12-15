// Расход: обзор статей /finance/expense — порт fin-webrand/src/pages/Expense.tsx (ТЗ 4.1).
// 01.11.2026 (решения владельца): «Долги» и «Рассрочки» считаются по месяцу,
// как ЗП и аренда; кнопки «1 год / 6 месяцев / 3 месяца» — расход по месяцам
// вперёд от текущего (вариант Б: карточки + таблица статья × месяц). Назад к
// одному месяцу — нажать текущий месяц справа.
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { financeApi } from '@/services/api.service';
import { money, moneyBare, EXPENSE_GROUPS, OTHER_GROUP, BANK_GROUP, useYmParam, withYm, shiftYm, monthLabel, pluralRu, currentYm, todayISO } from './finlib';
import FinIcon, { CatIcon } from './FinIcon';
import BreakdownHover from './BreakdownHover';
import MonthNav from './MonthNav';
import { keepMonth, FinLoading, FinLoadError } from './FinKit';
import { INSTALLMENT_COLOR } from './InstallmentsSection';
import ExpenseLineChart, { SERIES as CHART_SERIES } from './ExpenseLineChart';
import './finance.css';

/** «октябрь» — месяц словом, для подписей «за октябрь». */
function monthName(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('ru-RU', { month: 'long' });
}

const PERIODS = [{ n: 12, label: '1 год' }, { n: 6, label: '6 месяцев' }, { n: 3, label: '3 месяца' }];
const MONTHS_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const prepOf = (ym: string) => MONTHS_PREP[Number(ym.slice(5, 7)) - 1] ?? 'этом месяце';
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const dayOf = (iso: string, month: 'long' | 'short' = 'long') =>
  new Date(String(iso).slice(0, 10) + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month });

export default function FinanceExpensePage() {
  const [ym, setYm] = useYmParam();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const pRaw = Number(params.get('p'));
  const period = [3, 6, 12].includes(pRaw) ? pRaw : 0;
  // Период всегда от текущего месяца вперёд; выход — снова текущий месяц.
  const setPeriod = (n: number) => setParams((prev) => {
    const p = new URLSearchParams(prev);
    if (n) p.set('p', String(n)); else p.delete('p');
    p.set('ym', currentYm());
    return p;
  }, { replace: true });

  const start = currentYm();
  const end = shiftYm(start, Math.max(0, period - 1));
  // Соседний месяц заранее — карточки, ведомость ЗП и график (08.11.2026).
  const qc = useQueryClient();
  const prefetch = (m: string) => {
    qc.prefetchQuery({ queryKey: ['finance', 'expenseSummary', m], queryFn: () => financeApi.expenseSummary(m) });
    const s = shiftYm(m, -1);
    qc.prefetchQuery({ queryKey: ['finance', 'expenseDetail', 'salary', s], queryFn: () => financeApi.expenseDetail('salary', s) });
    qc.prefetchQuery({ queryKey: ['finance', 'expenseChart', m], queryFn: () => financeApi.expenseChart(m, 0) });
  };

  return (
    <div className="fin-root">
      <div className="page-head">
        <div>
          <h1 className="flex"><FinIcon name="expense" size={22} /> Расход</h1>
          <p>{period
            ? `${cap(monthLabel(start, true))} — ${monthLabel(end, true)} · ${period === 12 ? 'год' : pluralRu(period, 'месяц', 'месяца', 'месяцев')} вперёд`
            : 'Нажмите карточку, чтобы открыть детали'}</p>
        </div>
        <div className="fin-exp-ctrl">
          <div className="fin-segments" role="group" aria-label="Расход на месяцы вперёд">
            {PERIODS.map((x) => (
              <button key={x.n} type="button" className={period === x.n ? 'active' : ''} aria-pressed={period === x.n} onClick={() => setPeriod(x.n)}>{x.label}</button>
            ))}
          </div>
          {period ? (
            <button type="button" className="fin-exp-month" onClick={() => setPeriod(0)} title="Вернуться к одному месяцу">
              {cap(monthLabel(start, true))}
            </button>
          ) : <MonthNav ym={ym} onChange={setYm} prefetch={prefetch} />}
        </div>
      </div>
      {period ? <PeriodView months={period} onOpen={(path, cardYm) => navigate(withYm(path, cardYm))} /> : <MonthView ym={ym} />}
    </div>
  );
}

// ─── Один месяц ───────────────────────────────────────────

type Part = { fact: number; left: number; total: number };
type LineKey = 'salary' | 'rent' | 'debts' | 'installments' | 'other';
const ZERO: Part = { fact: 0, left: 0, total: 0 };

/** «10 дек.» — день выплаты ЗП на карточке. */
const shortDay = (iso: string) => dayOf(iso, 'short');

/** Оплачено / осталось под суммой карточки — одинаково у всех статей
 *  (11.12.2026). Пока осталось ноль, строк нет: сумма и есть оплаченное. */
function SplitRows({ line, paidWord, leftWord, approx }: { line: Part; paidWord: string; leftWord: string; approx?: boolean }) {
  if (!(line.left > 0.005)) return null;
  return (
    <dl className="fin-exp-split">
      <div><dt>{paidWord}</dt><dd>{money(line.fact)}</dd></div>
      <div><dt>{leftWord}</dt><dd>{approx ? '≈ ' : ''}{money(line.left)}</dd></div>
    </dl>
  );
}

/** «Всего расходов за декабрь» (11.12.2026, владелец: «в самом верху —
 *  общая сумма всех расходов за этот месяц»). Сумма тех же карточек ниже. */
function MonthTotal({ ym, total, approx, past }: { ym: string; total: Part; approx: boolean; past: boolean }) {
  return (
    <section className="card fin-exp-total" aria-labelledby="fin-exp-total-h">
      <div className="fin-exp-total-main">
        <h2 id="fin-exp-total-h">Всего расходов за {monthName(ym)}</h2>
        <div className="value">{approx ? '≈ ' : ''}{money(total.total)}</div>
      </div>
      {total.left > 0.005 ? (
        <dl className="fin-exp-total-parts">
          <div><dt>оплачено</dt><dd>{money(total.fact)}</dd></div>
          <div><dt>осталось оплатить</dt><dd>{approx ? '≈ ' : ''}{money(total.left)}</dd></div>
        </dl>
      ) : total.total > 0 && !past ? (
        // В прошлом месяце «всё оплачено» не пишем: неотданное по долгам и
        // банкам перешло в текущий месяц и в эту сумму не входит.
        <div className="fin-exp-total-parts"><span className="badge ok"><FinIcon name="check" size={12} /> всё оплачено</span></div>
      ) : null}
    </section>
  );
}

function MonthView({ ym }: { ym: string }) {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['finance', 'expenseSummary', ym],
    queryFn: () => financeApi.expenseSummary(ym),
    ...keepMonth,
  });
  // График грузим сразу, вместе с карточками (08.11.2026). Раньше он начинал
  // грузиться, только когда карточки уже пришли: «Расход» открывался 3,4 с.
  useQuery({
    queryKey: ['finance', 'expenseChart', ym],
    queryFn: () => financeApi.expenseChart(ym, 0),
    ...keepMonth,
  });

  if (isLoading) return <FinLoading cards={5} />;
  if (isError) return <FinLoadError onRetry={() => refetch()} />;

  // Месяц по статьям (11.12.2026): карточки, «Всего» и график — одним
  // расчётом сервера. Сумма карточки = оплачено + осталось.
  const lines: Partial<Record<LineKey, Part>> = data?.month?.lines ?? {};
  const line = (k: LineKey): Part => lines[k] ?? ZERO;
  const total: Part = data?.month?.total ?? ZERO;
  const otherApprox = line('other').left > 0.005;

  const salary = EXPENSE_GROUPS.find((g) => g.key === 'salary')!;
  const rent = EXPENSE_GROUPS.find((g) => g.key === 'rent_subs')!;
  const debts = EXPENSE_GROUPS.find((g) => g.key === 'debts')!;
  const subs = data?.subscriptions ?? {};
  const sal = data?.salary ?? {};
  // Зарплата месяца — ведомость за прошлый месяц, её выдают 10-го.
  const salaryYm: string = sal.payrollYm || shiftYm(ym, -1);
  const payDate: string = sal.payDate || `${ym}-10`;

  const head = (g: { icon: string; color: string; label: string }) => (
    <div className="summary-head"><span className="t" style={{ color: g.color }}><CatIcon icon={g.icon} color={g.color} size={30} /> {g.label}</span></div>
  );
  const value = (p: Part, approx = false) => <div className="value">{approx ? '≈ ' : ''}{money(p.total)}</div>;
  const progress = (paid: number, all: number, word: string, allWord: string) => (
    all > 0 ? (
      <div className="fin-exp-status">
        {paid >= all
          ? <span className="badge ok"><FinIcon name="check" size={12} /> {allWord}</span>
          : <span className="mini muted">{word} {paid} из {all}</span>}
      </div>
    ) : null
  );

  return (
    <div className={isPlaceholderData ? 'fin-stale-box' : undefined}>
      <MonthTotal ym={ym} total={total} approx={otherApprox} past={data?.month?.kind === 'fact'} />
      <div className="cards grid-5 fin-exp-cards">
        {/* Зарплата (11.12.2026): число — ведомость за прошлый месяц
            (выплачено + к выплате), ровно то, что видно внутри. Окна
            «оплачено по дате» здесь нет — оно показывало другую сумму. */}
        <button type="button" className="card clickable fin-inst-card-btn" aria-label={`Открыть «${salary.label}»`}
          aria-describedby="fin-exp-salary-body"
          onClick={() => navigate(withYm('/finance/expense/salary', salaryYm))}>
          {head(salary)}
          {value(line('salary'))}
          <div className="fin-exp-body" id="fin-exp-salary-body">
            <div className="mini muted">за {monthName(salaryYm)} · выплата {shortDay(payDate)}</div>
            <SplitRows line={line('salary')} paidWord="выплачено" leftWord="осталось выплатить" />
            {/* Зарплатные операции без строки в ведомости (без сотрудника,
                уволенному раньше) — в сумме карточки, но не внутри. */}
            {Number(sal.outsidePayroll) > 0.005 && (
              <div className="mini muted" title="Зарплата без сотрудника или сотруднику без строки в ведомости — внутри её нет">вне ведомости — {money(sal.outsidePayroll)}</div>
            )}
            {progress(Number(sal.paidCount) || 0, Number(sal.count) || 0, 'выплачено', 'всё выплачено')}
          </div>
          <div className="fin-exp-open mini muted">Ведомость за {monthName(salaryYm)} →</div>
        </button>

        <BreakdownHover className="card clickable" ym={ym} kind="group" id="rent_subs" sumNote="Оплачено в этом месяце" title={rent.label} color={rent.color} icon={rent.icon}
          onClick={() => navigate(withYm('/finance/expense/rent_subs', ym))}>
          {head(rent)}
          {value(line('rent'))}
          <div className="fin-exp-body">
            <div className="mini muted">{pluralRu(Number(subs.count) || 0, 'позиция', 'позиции', 'позиций')}</div>
            <SplitRows line={line('rent')} paidWord="оплачено" leftWord="осталось оплатить" />
            {/* Отмечено «оплачено без списания» — в сумме, но не в журнале (16.12.2026). */}
            {Number(subs.outside) > 0.005 && (
              <div className="mini muted" title="Отмечено оплаченным без списания со счёта — этих денег нет в «Транзакциях»">в т.ч. без списания со счёта — {money(subs.outside)}</div>
            )}
            {progress(subs.paidCount ?? 0, subs.count ?? 0, 'оплачено', 'всё оплачено')}
          </div>
          <div className="fin-exp-open mini muted">Открыть →</div>
        </BreakdownHover>

        <BreakdownHover className="card clickable" ym={ym} kind="group" id="debts" sumNote="Оплачено в этом месяце" title={debts.label} color={debts.color} icon={debts.icon}
          onClick={() => navigate(withYm('/finance/expense/debts', ym))}>
          {head(debts)}
          {value(line('debts'))}
          <DebtsMonth ym={ym} d={data?.debts} line={line('debts')} past={data?.month?.kind === 'fact'} />
          <div className="fin-exp-open mini muted">Открыть →</div>
        </BreakdownHover>

        <InstallmentsCard ym={ym} banks={data?.installments?.banks} line={line('installments')} past={data?.month?.kind === 'fact'}
          onOpen={() => navigate('/finance/expense/installments')} />

        <BreakdownHover className="card clickable" ym={ym} kind="group" id="other" sumNote="Оплачено в этом месяце" title={OTHER_GROUP.label} color={OTHER_GROUP.color} icon={OTHER_GROUP.icon}
          onClick={() => navigate(withYm('/finance/expense/other', ym))}>
          {head(OTHER_GROUP)}
          {value(line('other'), otherApprox)}
          <div className="fin-exp-body">
            <div className="mini muted">реклама, транспорт, налоги…</div>
            <SplitRows line={line('other')} paidWord="потрачено"
              leftWord={data?.month?.otherSource === 'plan' ? 'ещё по вашему плану' : 'ещё по среднему'} approx />
          </div>
          <div className="fin-exp-open mini muted">Открыть →</div>
        </BreakdownHover>
      </div>
      <ExpenseLineChart ym={ym} period={0} />
    </div>
  );
}

/** «Долги» за месяц: отдали и осталось отдать (транши и сроки «вернуть до»);
 *  весь долг — мелкой строкой. В прошлом месяце неотданное переходит в
 *  текущий — в сумму прошлого месяца не входит. */
function DebtsMonth({ ym, d, line, past }: { ym: string; d?: any; line: Part; past: boolean }) {
  const due = Number(d?.toPay ?? d?.dueMonth) || 0;
  const overdue = Number(d?.overdue) || 0;
  const items: any[] = d?.dueItems ?? [];
  const remaining = Number(d?.remaining) || 0;
  const caption = past
    ? (line.fact > 0 ? `в ${prepOf(ym)} отдали` : `в ${prepOf(ym)} не отдавали`)
    : line.left > 0
      ? `отдать в ${prepOf(ym)} · ${pluralRu(Number(d?.dueCount) || 1, 'долг', 'долга', 'долгов')}`
      : line.fact > 0 ? `в ${prepOf(ym)} всё отдали` : `в ${prepOf(ym)} отдавать нечего`;
  return (
    <div className="fin-exp-body">
      <div className="mini muted">{caption}</div>
      <SplitRows line={line} paidWord="отдали" leftWord="осталось отдать" />
      {!past && line.left <= 0.005 && line.fact > 0 && (
        <div className="fin-exp-status"><span className="badge ok"><FinIcon name="check" size={12} /> отдали {money(line.fact)}</span></div>
      )}
      {past && due > 0 && <div className="mini" style={{ color: 'var(--red)' }}>не отдали {money(due)} — перенесено в текущий месяц</div>}
      {!past && overdue > 0 && <div className="mini" style={{ color: 'var(--red)' }}>не отдано с прошлых месяцев {money(overdue)}</div>}
      {!past && items.length > 0 && (
        <div className="mini muted">
          {/* Срок транша прошёл — красным (16.12.2026): «Пиров Човидо — 2 500,
              14 дек.» 16-го выглядело как обычный будущий платёж. */}
          {items.slice(0, 2).map((x, i) => {
            const late = String(x.date).slice(0, 10) < todayISO();
            return (
              <span key={`${x.debtId}-${x.date}-${i}`}>
                {i > 0 ? ' · ' : ''}{x.name} — {moneyBare(x.amount)}, {dayOf(x.date, 'short')}
                {late && <span style={{ color: 'var(--red)' }}> · срок прошёл</span>}
              </span>
            );
          })}
          {items.length > 2 ? ` · ещё ${items.length - 2}` : ''}
        </div>
      )}
      {remaining > 0 && <div className="fin-exp-all">всего должны <b>{money(remaining)}</b></div>}
    </div>
  );
}

/** «Рассрочки» за месяц: платежи банкам этого месяца — оплачено и осталось,
 *  ближайший платёж; сколько всего осталось банкам — мелкой строкой. */
function InstallmentsCard({ ym, banks, line, past, onOpen }: { ym: string; banks?: any; line: Part; past: boolean; onOpen: () => void }) {
  const mo = banks?.month ?? { toPay: 0, overdue: 0, count: 0, paid: 0, paidCount: 0 };
  const all = (Number(mo.count) || 0) + (Number(mo.paidCount) || 0);
  const paidCount = Number(mo.paidCount) || 0;
  const remaining = Number(banks?.remaining) || 0;
  const next = banks?.next;
  return (
    <button type="button" className="card clickable fin-inst-card-btn" aria-label="Открыть «Рассрочки»" aria-describedby="fin-exp-inst-body" onClick={onOpen}>
      <div className="summary-head"><span className="t" style={{ color: INSTALLMENT_COLOR }}><CatIcon icon="installment" color={INSTALLMENT_COLOR} size={30} /> Рассрочки</span></div>
      <div className="value">{money(line.total)}</div>
      <div className="fin-exp-body" id="fin-exp-inst-body">
        <div className="mini muted">
          {all > 0 ? `банкам в ${prepOf(ym)} · ${pluralRu(all, 'платёж', 'платежа', 'платежей')}` : `в ${prepOf(ym)} платежей банкам нет`}
        </div>
        <SplitRows line={line} paidWord="оплачено" leftWord="осталось оплатить" />
        {all > 0 && (
          <div className="fin-exp-status">
            {paidCount >= all
              ? <span className="badge ok"><FinIcon name="check" size={12} /> всё оплачено</span>
              : <span className="mini muted">оплачено {paidCount} из {all}</span>}
          </div>
        )}
        {past && Number(mo.toPay) > 0 && <div className="mini" style={{ color: 'var(--red)' }}>не оплатили {money(mo.toPay)} — перенесено в текущий месяц</div>}
        {!past && Number(mo.overdue) > 0 && <div className="mini" style={{ color: 'var(--red)' }}>не оплачено с прошлых месяцев {money(mo.overdue)}</div>}
        {!past && next && (
          <div className="mini" style={{ color: next.overdue ? 'var(--red)' : 'var(--muted)' }}>
            {next.overdue ? 'не оплачено' : 'ближайший'} · {dayOf(next.date)}, {money(next.amount)}{next.bank ? ` · ${next.bank}` : ''}
          </div>
        )}
        {remaining > 0 && <div className="fin-exp-all">всего банкам <b>{money(remaining)}</b></div>}
      </div>
      <div className="fin-exp-open mini muted">Открыть →</div>
    </button>
  );
}

// ─── Период вперёд (вариант Б) ────────────────────────────

type PlanRow = { ym: string; salary: number; rent: number; debts: number; installments: number; other: number; otherSource: 'plan' | 'avg'; total: number };

function PeriodView({ months, onOpen }: { months: number; onOpen: (path: string, ym: string) => void }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['finance', 'expensePlan', months],
    queryFn: () => financeApi.expensePlan(months),
  });
  // График периода — тоже сразу, не после таблицы.
  useQuery({ queryKey: ['finance', 'expenseChart', `p${months}`], queryFn: () => financeApi.expenseChart(currentYm(), months) });
  if (isLoading) return <FinLoading cards={5} />;
  if (isError || !data) return <FinLoadError onRetry={() => refetch()} />;

  const rows: PlanRow[] = data.rows ?? [];
  const t = data.totals ?? {};
  const n = Math.max(1, rows.length);
  const start: string = data.start;
  const other = data.other ?? {};
  const perMonth = (x: number) => `≈ ${money(Math.round((Number(x) || 0) / n))} в месяц`;
  const maxDebt = rows.reduce<PlanRow | null>((best, r) => (r.debts > (best?.debts ?? 0) ? r : best), null);
  const salary = EXPENSE_GROUPS.find((g) => g.key === 'salary')!;
  const rent = EXPENSE_GROUPS.find((g) => g.key === 'rent_subs')!;
  const debts = EXPENSE_GROUPS.find((g) => g.key === 'debts')!;
  const avgRange = other.avgFrom && other.avgTo
    ? (other.avgFrom === other.avgTo ? monthLabel(other.avgFrom, true) : `${monthLabel(other.avgFrom, true)} — ${monthLabel(other.avgTo, true)}`)
    : null;

  const cards: Array<{ g: { key: string; label: string; icon: string; color: string }; value: number; lines: string[]; path: string; ym: string }> = [
    // Зарплата месяца — ведомость за прошлый месяц, как на карточке месяца
    // (11.12.2026): в декабре — остаток за ноябрь, в январе — за декабрь…
    { g: salary, value: t.salary, lines: [perMonth(t.salary), `за ${monthName(shiftYm(start, -1))} — ${monthName(shiftYm(start, n - 2))}, по текущим окладам`], path: '/finance/expense/salary', ym: shiftYm(start, -1) },
    { g: rent, value: t.rent, lines: [perMonth(t.rent), pluralRu(Number(data.subsCount) || 0, 'позиция', 'позиции', 'позиций')], path: '/finance/expense/rent_subs', ym: start },
    {
      g: debts, value: t.debts, path: '/finance/expense/debts', ym: start,
      lines: [perMonth(t.debts), maxDebt && maxDebt.debts > 0 ? `больше всего — ${monthLabel(maxDebt.ym, true)}, ${moneyBare(maxDebt.debts)}` : 'отдавать нечего'],
    },
    {
      g: { ...BANK_GROUP, label: 'Рассрочки' }, value: t.installments, path: '/finance/expense/installments', ym: start,
      lines: [perMonth(t.installments), t.installmentsCount > 0 ? `${pluralRu(t.installmentsCount, 'платёж', 'платежа', 'платежей')} банкам` : 'платежей банкам нет'],
    },
    {
      g: OTHER_GROUP, value: t.other, path: '/finance/expense/other', ym: start,
      lines: [perMonth(t.other), other.ownMonths > 0 ? `ваш план — ${other.ownMonths} мес., остальное — среднее` : `оценка по среднему ${money(other.avg ?? 0)}`],
    },
  ];
  // Точки статей — цветами линий графика под таблицей (одни и те же ряды).
  const tableRows: Array<{ key: keyof PlanRow; label: string; color: string; total: number }> = CHART_SERIES
    .map((sr) => ({ key: sr.key as keyof PlanRow, label: sr.label, color: sr.color, total: Number(t[sr.key]) || 0 }));

  const periodWord = months === 12 ? 'год' : pluralRu(months, 'месяц', 'месяца', 'месяцев');

  return (
    <>
      {/* «Всего расходов за период» (11.12.2026) — сумма карточек ниже и
          «Итого» таблицы. Текущий месяц — только неоплаченное. */}
      <section className="card fin-exp-total" aria-labelledby="fin-exp-total-h">
        <div className="fin-exp-total-main">
          <h2 id="fin-exp-total-h">Всего расходов за {periodWord}</h2>
          <div className="value">{money(t.total || 0)}</div>
          <p className="mini muted">в {prepOf(start)} — только то, что ещё не оплачено</p>
        </div>
        <dl className="fin-exp-total-parts">
          <div><dt>в среднем в месяц</dt><dd>≈ {money(Math.round((Number(t.total) || 0) / n))}</dd></div>
        </dl>
      </section>
      <div className="cards grid-5 fin-exp-cards">
        {cards.map((c) => (
          <button key={c.g.key} type="button" className="card clickable fin-inst-card-btn" onClick={() => onOpen(c.path, c.ym)}>
            <div className="summary-head"><span className="t" style={{ color: c.g.color }}><CatIcon icon={c.g.icon} color={c.g.color} size={30} /> {c.g.label}</span></div>
            <div className="value">{money(c.value)}</div>
            <div className="fin-exp-body">
              {c.lines.map((l) => <div key={l} className="mini muted">{l}</div>)}
            </div>
            <div className="fin-exp-open mini muted">Открыть →</div>
          </button>
        ))}
      </div>

      {/* График — сразу под карточками, месяцы выбранного периода. */}
      <ExpenseLineChart ym={start} period={months} />

      <div className="table-wrap fin-exp-plan">
        <table>
          <thead>
            <tr>
              <th>Статья</th>
              {rows.map((r) => <th key={r.ym} className="num">{monthLabel(r.ym)}</th>)}
              <th className="num sum">За {periodWord}</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((tr) => (
              <tr key={tr.key}>
                <td><span className="cat"><i style={{ background: tr.color }} />{tr.label}</span></td>
                {rows.map((r) => {
                  const est = tr.key === 'other' && r.otherSource === 'avg';
                  return (
                    <td key={r.ym} className={`num${est ? ' est' : ''}`} title={est ? 'среднее — своей цифры на месяц нет' : undefined}>
                      {est && Number(r[tr.key]) > 0 ? '≈ ' : ''}{moneyBare(Number(r[tr.key]) || 0)}
                    </td>
                  );
                })}
                <td className="num sum">{moneyBare(tr.total || 0)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Итого</td>
              {rows.map((r) => <td key={r.ym} className="num">{moneyBare(r.total)}</td>)}
              <td className="num sum">{money(t.total || 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mini muted fin-table-note">
        Текущий месяц — только то, что ещё не оплачено. Зарплата месяца — ведомость за прошлый месяц (её выдают 10-го), будущие — по текущим окладам.
        {' '}«Прочее» — ваш план на месяц (страница «Прочее»), где его нет — среднее {money(other.avg ?? 0)}
        {avgRange ? ` за ${avgRange}` : ''} (≈ серым).
      </p>
    </>
  );
}
