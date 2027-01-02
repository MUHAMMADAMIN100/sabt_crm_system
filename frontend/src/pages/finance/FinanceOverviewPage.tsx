// Обзор (дашборд) раздела «Финансы». Порт fin-webrand/src/pages/Dashboard.tsx (Этап 1 ТЗ).
// Данные: financeApi.overview(ym) через react-query вместо Dexie-хуков эталона.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import './finance.css';
import { money, apiErr, INCOME_GROUPS, EXPENSE_GROUPS, BANK_GROUP, OTHER_GROUP, useYmParam, withYm, todayISO, currentYm, shiftYm, pluralRu } from './finlib';
import FinIcon, { CatIcon } from './FinIcon';
import BreakdownHover from './BreakdownHover';
import MonthNav from './MonthNav';
import TxTable from './TxTable';
import TransactionModal from './TransactionModal';
import { keepMonth, FinLoading, FinLoadError, invalidateFinance } from './FinKit';
import { financeApi, transportApi } from '@/services/api.service';
import { MonthlyFlowComparison, OverviewCashFlowChart } from './FinanceCharts';
import { AccountLabel } from './AccountIdentity';

/** «ноябрь» — месяц словом, для подписей «за ноябрь». */
function monthName(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('ru-RU', { month: 'long' });
}
const MONTHS_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
/** «в декабре» — месяц в предложном падеже. */
const monthPrep = (ym: string) => MONTHS_PREP[Number(ym.slice(5, 7)) - 1] ?? 'этом месяце';
/** «10 дек.» — день выплаты ЗП. */
const shortDay = (iso: string) => new Date(String(iso).slice(0, 10) + 'T00:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });

/** Ошибка при скачивании файла приходит Blob'ом — достаём из него текст. */
async function blobErr(e: any): Promise<string> {
  const data = e?.response?.data;
  if (data instanceof Blob) {
    try {
      const j = JSON.parse(await data.text());
      if (j?.message) return Array.isArray(j.message) ? j.message.join('\n') : String(j.message);
    } catch { /* не JSON — ниже общий текст */ }
  }
  return apiErr(e);
}

export default function FinanceOverviewPage() {
  const [ym, setYm] = useYmParam();
  const [modal, setModal] = useState<{ open: boolean; initial?: any }>({ open: false });
  const [exporting, setExporting] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery({
    queryKey: ['finance', 'overview', ym],
    queryFn: () => financeApi.overview(ym),
    ...keepMonth,
  });
  // Заявки на транспорт (02.01.2027): пункта «Транспорт» в меню больше нет — ждущие
  // оплаты заявки видны строкой здесь. Ключ — как у страницы транспорта за текущий
  // месяц (общий кэш); ждущие сервер отдаёт все, за любой месяц.
  const transportQ = useQuery<{ totals?: { pendingCount?: number; pendingSum?: number } }>({
    queryKey: ['transport-list', currentYm()],
    queryFn: () => transportApi.list(currentYm()),
    staleTime: 60_000,
    retry: false,
  });
  const transportPending = Number(transportQ.data?.totals?.pendingCount) || 0;
  const prefetch = (m: string) => qc.prefetchQuery({ queryKey: ['finance', 'overview', m], queryFn: () => financeApi.overview(m) });

  const ov: any = data || {};
  const balances: any[] = ov.balances || [];
  const income: number = ov.income || 0;
  const expense: number = ov.expense || 0;
  const profit: number = ov.profit ?? income - expense;
  const incCats: any[] = ov.incomeByCategory || [];
  const expCats: any[] = ov.expenseByCategory || [];
  const txns: any[] = ov.transactions || [];
  const stats: any = ov.stats || {};

  // Доход по направлениям: план/факт из бэка (incomePlan), метаданные из INCOME_GROUPS
  const incomeRows = useMemo(() => INCOME_GROUPS.map((g) => {
    const p = (ov.incomePlan || []).find((x: any) => x.direction === g.key);
    return { ...g, plan: p?.plan || 0, fact: p?.fact || 0 };
  }), [ov.incomePlan]);
  const incomeReceivedTotal = incomeRows.reduce((s, r) => s + r.fact, 0);

  // Расход по статьям (16.12.2026) — те же числа, что карточки «Расхода»:
  // зарплата — ведомость за прошлый месяц (её выдают 10-го), остальное —
  // оплачено + осталось; «Прочее» — с оценкой по плану или среднему.
  // Владелец: «за ноябрь плачу 10 декабря… чтобы цифры совпадали».
  const expenseRows = useMemo(() => [...EXPENSE_GROUPS, BANK_GROUP, OTHER_GROUP].map((g) => {
    const p = (ov.expensePlan || []).find((x: any) => x.group === g.key);
    return { ...g, plan: p?.plan || 0, fact: p?.fact || 0 };
  }).filter((r) => r.key === 'salary' || r.key === 'rent_subs' || r.key === 'debts' || r.plan > 0 || r.fact > 0), [ov.expensePlan]);
  const em: any = ov.expenseMonth || null;
  const expenseTotal: number = em?.total?.total ?? expenseRows.reduce((s, r) => s + r.plan, 0);
  const expenseLeft: number = em?.total?.left ?? expenseRows.reduce((s, r) => s + Math.max(0, r.plan - r.fact), 0);
  const otherApprox = expenseRows.some((r) => r.key === 'other' && r.plan - r.fact > 0.005);
  const payrollYm: string = em?.payrollYm || shiftYm(ym, -1);
  const payDate: string = em?.payDate || `${ym}-10`;
  const salaryCash: any = stats.salaryCash || null;
  const pastMonth = ym < currentYm();

  const handleDelete = async (t: any) => {
    const id = typeof t === 'string' || typeof t === 'number' ? t : t?.id;
    try {
      await financeApi.removeTransaction(id);
      invalidateFinance(qc);
    } catch (e: any) {
      toast.error(apiErr(e));
    }
  };

  /** Финансовый отчёт (06.11.2026): вся история одним файлом Excel —
   *  13 листов с проверками, итогами по месяцам, счетами, зарплатой, долгами
   *  и журналом. Собирает сервер — теми же правилами, что и экраны. */
  const downloadReport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await financeApi.downloadReport();
      const [y, m, d] = todayISO().split('-');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SABT — финансы — вся история — ${d}.${m}.${y}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('Отчёт скачан');
    } catch (e) {
      toast.error(await blobErr(e));
    } finally {
      setExporting(false);
    }
  };

  if (isLoading || isError) {
    return (
      <div className="fin-root">
        <div className="page-head">
          <div><h1 className="flex"><FinIcon name="overview" size={22} /> Обзор</h1><p>Доход, расход и баланс за выбранный месяц</p></div>
          <MonthNav ym={ym} onChange={setYm} prefetch={prefetch} />
        </div>
        {isError ? <FinLoadError onRetry={() => refetch()} /> : <FinLoading />}
      </div>
    );
  }

  return (
    <div className={'fin-root' + (isPlaceholderData ? ' fin-stale' : '')}>
      <div className="page-head">
        <div>
          <h1 className="flex"><FinIcon name="overview" size={22} /> Обзор</h1>
          <p>Доход, расход и баланс за выбранный месяц</p>
        </div>
        <div className="flex">
          <MonthNav ym={ym} onChange={setYm} prefetch={prefetch} />
          <button className="btn ghost" onClick={downloadReport} disabled={exporting}
            title="Excel: вся история финансов — 13 листов, с проверками, где цифры не сходятся">
            <FinIcon name="download" size={16} /> {exporting ? 'Готовлю отчёт…' : 'Скачать отчёт'}
          </button>
          <button className="btn primary" onClick={() => setModal({ open: true })}><FinIcon name="plus" size={16} /> Операция</button>
        </div>
      </div>

      {transportPending > 0 && (
        <Link to="/finance/transport" className="card fin-transport-due">
          <FinIcon name="car" size={18} />
          <span><b>Транспорт сотрудникам</b> — {pluralRu(transportPending, 'заявка ждёт', 'заявки ждут', 'заявок ждут')} оплаты, {money(Number(transportQ.data?.totals?.pendingSum) || 0)}</span>
          <span className="fin-transport-due-go">Открыть</span>
        </Link>
      )}

      <div className="cards grid-balances" style={{ marginBottom: 14 }}>
        {balances.map((a) => (
          <div className="card stat" key={a.accountId}>
            <div className="label"><AccountLabel name={a.name} color={a.color} /></div>
            <div className="value">{money(a.balance)}</div>
          </div>
        ))}
      </div>

      <div className="cards grid-overview" style={{ marginBottom: 22 }}>
        {/* Три среза в одной карточке: текущий месяц (заголовок),
            приходящий месяц (прогноз) и за всё время — без дублей внизу. */}
        <SummaryContainer
          title="Доход за месяц" hint="все операции месяца · по категориям"
          legendRight="получено / получим за месяц"
          icon="income" color="var(--green)" total={income}
          rows={incCats} ym={ym} txType="income" onClick={() => navigate(withYm('/finance/income', ym))}
          footerRows={[
            // QA 17.12.2026: месяц словами («Прогноз на январь») вместо «приходящий».
            { label: `Прогноз на ${monthName(shiftYm(ym, 1))}`, value: `≈ ${money(stats.forecastNextMonth || 0)}` },
            { label: 'Доход за всё время', value: money(stats.incomeAllTime || 0), cls: 'pos' },
          ]}
        />
        {/* Деньги со счетов по дате операций — как «Транзакции» и остатки
            счетов. По статьям, с ведомостью за прошлый месяц, — ниже. */}
        <SummaryContainer
          title="Расход по операциям" hint="ушло со счетов в месяце · по категориям"
          icon="expense" color="var(--red)" total={expense}
          rows={expCats} ym={ym} txType="expense" onClick={() => navigate(withYm('/finance/expense', ym))}
          footerRows={[
            // Фонд ЗП, а не остаток к выплате (14.11.2026): после выплаты строка
            // «в месяц» сжималась почти до одних подписок.
            // Подпись называет слагаемые (27.11.2026): оба числа есть на плитках ниже.
            { label: 'Фонд ЗП + аренда и подписки / мес', value: money((stats.salaryFund || 0) + (stats.subsMonthly || 0)) },
            { label: 'Расход за всё время', value: money(stats.expenseAllTime || 0), cls: 'neg' },
          ]}
        />
        <MonthlyFlowComparison income={income} expense={expense} profit={profit} amortization={stats.amortMonthly || 0} />
      </div>

      {/* Тренд: месяц виден в контексте года, а не изолированно. */}
      <OverviewCashFlowChart rows={ov.monthlySeries || []} selectedYm={ym} />

      <div className="cards grid-2" style={{ marginBottom: 22 }}>
        <div className="card">
          <div className="summary-head">
            <span className="t" style={{ color: 'var(--green)' }}><FinIcon name="income" size={18} /> Доход по направлениям</span>
            {/* Главная цифра — фактически получено за месяц (сумма планов
                с полными тарифами Dev только запутывала). */}
            <span className="total" style={{ color: 'var(--green)' }}>{money(incomeReceivedTotal)}</span>
          </div>
          <div className="brk-legend"><span>только проекты · за месяц</span><span>получено / всего с ожидаемым</span></div>
          <div className="brk">
            {incomeRows.map((r) => (
              <BreakdownHover key={r.key} className="brk-row" ym={ym} kind="direction" id={r.key} title={r.label} color={r.color} icon={r.icon}>
                <span className="name" style={{ color: r.color }}><CatIcon icon={r.icon} color={r.color} size={22} /><span style={{ color: 'var(--text)' }}>{r.label}</span></span>
                <span className="num"><span className="muted" style={{ fontWeight: 500 }}>{money(r.fact)}</span> / {money(r.plan)}</span>
              </BreakdownHover>
            ))}
          </div>
          <div className="between" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed var(--border)' }}>
            {/* Как «ждём» на карточках «Дохода»: по сроку каждой части (16.12.2026). */}
            <span className="mini muted">{pastMonth ? 'Не пришло за месяц' : 'Ожидается ещё в этом месяце'}</span>
            <b>{money(stats.expectedThisMonth || 0)}</b>
          </div>
          <button className="btn ghost sm fin-open-details" onClick={() => navigate(withYm('/finance/income', ym))}>Открыть доходы <FinIcon name="arrowRight" size={14} /></button>
        </div>

        <div className="card">
          <div className="summary-head">
            <span className="t" style={{ color: 'var(--red)' }}><FinIcon name="expense" size={18} /> Расход по статьям</span>
            <span className="total" style={{ color: 'var(--red)' }}>{otherApprox ? '≈ ' : ''}{money(expenseTotal)}</span>
          </div>
          <div className="brk-legend"><span>как на «Расходе» · за месяц</span><span>оплачено / всего</span></div>
          <div className="brk">
            {expenseRows.map((r) => {
              const approx = r.key === 'other' && r.plan - r.fact > 0.005;
              const num = <span className="num"><span className="muted" style={{ fontWeight: 500 }}>{money(r.fact)}</span> / {approx ? '≈ ' : ''}{money(r.plan)}</span>;
              // Зарплата — ведомость за прошлый месяц: окно «оплачено по дате»
              // показало бы другую сумму (так же, как на «Расходе»), поэтому
              // строка просто ведёт в ведомость.
              if (r.key === 'salary') {
                return (
                  <button key={r.key} type="button" className="brk-row fin-breakdown-trigger" style={{ cursor: 'pointer' }}
                    title={`Ведомость за ${monthName(payrollYm)} — её выдают ${shortDay(payDate)}`}
                    onClick={() => navigate(withYm('/finance/expense/salary', payrollYm))}>
                    <span className="name" style={{ color: r.color }}>
                      <CatIcon icon={r.icon} color={r.color} size={22} />
                      <span style={{ color: 'var(--text)' }}>{r.label} за {monthName(payrollYm)} <span className="mini muted">· выплата {shortDay(payDate)}</span></span>
                    </span>
                    {num}
                  </button>
                );
              }
              return (
                <BreakdownHover key={r.key} className="brk-row" ym={ym} kind="group" id={r.key} title={r.label} color={r.color} icon={r.icon}>
                  <span className="name" style={{ color: r.color }}><CatIcon icon={r.icon} color={r.color} size={22} /><span style={{ color: 'var(--text)' }}>{r.label}</span></span>
                  {num}
                </BreakdownHover>
              );
            })}
          </div>
          <div className="between" style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed var(--border)' }}>
            <span className="mini muted">Осталось оплатить</span>
            <b>{otherApprox ? '≈ ' : ''}{money(expenseLeft)}</b>
          </div>
          {/* Почему зарплата здесь не равна «Зарплате» в карточке «Расход по
              операциям» (16.12.2026): там деньги, ушедшие в этом месяце по
              дате, здесь — ведомость за прошлый месяц. */}
          {salaryCash && salaryCash.total > 0.005 && (
            <p className="mini muted" style={{ margin: '8px 0 0' }}>
              Со счетов на зарплату в {monthPrep(ym)} ушло {money(salaryCash.total)}
              {salaryCash.forPayroll > 0.005 ? `: за ${monthName(salaryCash.payrollYm)} — ${money(salaryCash.forPayroll)}` : ''}
              {salaryCash.ahead > 0.005 ? `, авансы за ${monthName(ym)} — ${money(salaryCash.ahead)}` : ''}
              {/* Без своей точки (16.12.2026): сумма и так кончается на «с.» — было «3 250 с.. Ещё». */}
              {salaryCash.other > 0.005 ? `, прочее — ${money(salaryCash.other)}` : ''}
              {salaryCash.payrollPaidBefore > 0.005 ? ` Ещё ${money(salaryCash.payrollPaidBefore)} за ${monthName(salaryCash.payrollYm)} выдали раньше, авансами.` : ''}
            </p>
          )}
          <button className="btn ghost sm fin-open-details" onClick={() => navigate(withYm('/finance/expense', ym))}>Открыть расходы <FinIcon name="arrowRight" size={14} /></button>
        </div>
      </div>

      <div className="cards grid-4" style={{ marginBottom: 22 }}>
        <button type="button" className="card stat clickable" onClick={() => navigate(withYm('/finance/income', ym))}>
          <div className="label"><FinIcon name="income" size={15} /> Ожидается к получению</div>
          <div className="value pos">{money(stats.expectedIncome || 0)}</div>
          {/* Сумма за ВСЕ месяцы (27.11.2026): на «Доходе» видно только
              ожидаемое за месяц, и это число нигде больше не встречалось. */}
          <div className="sub">по планам оплат за все месяцы · в этом — {money(stats.expectedThisMonth || 0)}</div>
        </button>
        {/* Ведомость этого месяца — её выдают 10-го следующего (16.12.2026):
            «К выплате ЗП за месяц» в декабре было непонятно — за какой месяц
            и когда. */}
        <button type="button" className="card stat clickable" onClick={() => navigate(withYm('/finance/expense/salary', ym))}>
          <div className="label"><FinIcon name="salary" size={15} /> Зарплата за {monthName(ym)} · выплата {shortDay(`${shiftYm(ym, 1)}-10`)}</div>
          <div className="value">{money(stats.salaryToPay || 0)}</div>
          <div className="sub">
            {stats.salaryPlan != null
              ? `к выплате · всего ${money(stats.salaryPlan)}${(stats.salaryAccruedPaid || 0) > 0.005 ? `, уже выдано ${money(stats.salaryAccruedPaid)}` : ''}`
              : `фонд ${money(stats.salaryFund || 0)} − удержания − уже выплачено`}
          </div>
        </button>
        <button type="button" className="card stat clickable" onClick={() => navigate(withYm('/finance/expense/debts', ym))}>
          <div className="label"><FinIcon name="receipt" size={15} /> Всего должны</div>
          <div className="value neg">{money(stats.totalDebt || 0)}</div>
          <div className="sub">остаток по долгам</div>
        </button>
        <button type="button" className="card stat clickable" onClick={() => navigate(withYm('/finance/expense/rent_subs', ym))}>
          <div className="label"><FinIcon name="transactions" size={15} /> Регулярные / мес</div>
          <div className="value">{money(stats.subsMonthly || 0)}</div>
          <div className="sub">аренда + подписки</div>
        </button>
      </div>

      <div className="between" style={{ marginBottom: 12 }}>
        <div className="section-title" style={{ margin: 0 }}>Последние операции</div>
        <button className="btn ghost sm" onClick={() => navigate(`/finance/transactions?ym=${ym}`)}>Все операции →</button>
      </div>
      {/* Только 7 последних (08.11.2026): полный журнал месяца — в «Транзакциях». */}
      <TxTable txns={txns.slice(0, 7)} onEdit={(t: any) => setModal({ open: true, initial: t })} onDelete={handleDelete} />

      {modal.open && <TransactionModal initial={modal.initial} onClose={() => setModal({ open: false })} />}
    </div>
  );
}

// Карточка-сводка «Доход»/«Расход»: разбивка по категориям операций месяца.
// rows приходят из overview.incomeByCategory/expenseByCategory:
// {categoryId,name,icon,color,total,plan?} — plan есть только у базовых категорий
// направлений дохода (план месяца из таблиц направлений) → строка «получено / получим».
function SummaryContainer({ title, hint, legendRight, icon, color, total, rows, onClick, footerRows, ym, txType }: {
  title: string; hint?: string; legendRight?: string; icon: string; color: string; total: number;
  rows: any[]; onClick: () => void;
  footerRows?: Array<{ label: string; value: string; cls?: string }>;
  ym?: string; txType?: 'income' | 'expense';
}) {
  return (
    <div className="card">
      <div className="summary-head">
        <span className="t" style={{ color }}><FinIcon name={icon} size={18} /> {title}</span>
        <span className="total" style={{ color }}>{money(total)}</span>
      </div>
      {hint && <div className="brk-legend"><span>{hint}</span><span>{legendRight}</span></div>}
      <div className="brk">
        {rows.length === 0 && <div className="mini muted" style={{ padding: '6px 0' }}>Нет операций</div>}
        {rows.map((r) => (
          <BreakdownHover
            key={r.categoryId ?? 'none'} className="brk-row"
            ym={ym || ''} kind="category" id={r.categoryId ?? 'none'} txType={txType}
            title={r.name ?? 'Без категории'} color={r.color} icon={r.icon}
          >
            <span className="name" style={{ color: r.color }}>
              <CatIcon icon={r.icon} color={r.color} size={22} /><span style={{ color: 'var(--text)' }}>{r.name ?? 'Без категории'}</span>
            </span>
            {r.plan > 0
              ? <span className="num"><span className="muted" style={{ fontWeight: 500 }}>{money(r.total)}</span> / {money(r.plan)}</span>
              : <span className="num">{money(r.total)}</span>}
          </BreakdownHover>
        ))}
      </div>
      {footerRows && footerRows.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {footerRows.map((f) => (
            <div className="between" key={f.label}>
              <span className="mini muted">{f.label}</span>
              <b className={f.cls}>{f.value}</b>
            </div>
          ))}
        </div>
      )}
      <button className="btn ghost sm fin-open-details" onClick={onClick}>Открыть детали <FinIcon name="arrowRight" size={14} /></button>
    </div>
  );
}
