// «Планирование» (/finance/planning) — денежный календарь месяца, вариант А
// (выбор владельца 03.11.2026): итоги месяца, фильтры, значки статуса,
// просроченное красным. Режим «К прогнозу» и корректировки убраны — месяцы
// вперёд теперь в «Расходе» → «3 месяца / 6 месяцев / 1 год».
// 11.12.2026: карточка «Просрочено» убрана; в карточке операции — те же
// действия, что на её родной странице (PlanItemActions.tsx).
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { financeApi } from '@/services/api.service';
import { apiErr, currentYm, shiftYm, todayISO, useYmParam } from './finlib';
import { FinLoadError, FinLoading, finConfirm, invalidateFinanceAll, keepMonth } from './FinKit';
import FinIcon from './FinIcon';
import MonthNav from './MonthNav';
import PlanCalendar from './PlanCalendar';
import PlanItemActions, { type PlanForm } from './PlanItemActions';
import TransactionModal from './TransactionModal';
import { DebtFormModal, SubFormModal } from './FinForms';
import { buildLateOther, buildMonthItems } from './planItems';
import { resolvePlanItem } from './planItemData';
import './finance.css';

export default function FinancePlanningPage() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  // Форма родной страницы, открытая из карточки операции (11.12.2026):
  // правка операции, позиции аренды/подписки, плана долга.
  const [form, setForm] = useState<PlanForm | null>(null);
  // Месяц — в адресе (?ym=, с заменой шага, 08.11.2026), как на других
  // страницах «Финансов»: вернулись «Назад» из долгов или SMM — тот же месяц.
  const [calYm, setCalYm] = useYmParam();
  // ── Данные календаря: всё движение денег по датам ──────────────────
  // Зарплата выдаётся 10-го числа за ПРЕДЫДУЩИЙ месяц (работали в августе —
  // платим 10 сентября). Значит в месяце calYm платим ЗП за salaryYm = calYm − 1.
  const salaryYm = shiftYm(calYm, -1);
  const plannedQ = useQuery({ queryKey: ['finance', 'planned-payments'], queryFn: () => financeApi.plannedPayments() });
  const projectsQ = useQuery({ queryKey: ['finance', 'projects'], queryFn: () => financeApi.projects() });
  // Рассрочки сотрудников (27.10.2026): дата каждого платежа — в календаре.
  const instQ = useQuery({
    queryKey: ['finance', 'installments', 'calendar', calYm],
    queryFn: () => financeApi.installmentsCalendar(calYm),
    ...keepMonth,
  });
  const debtsQ = useQuery({ queryKey: ['finance', 'debts'], queryFn: () => financeApi.debts() });
  // SMM-оплаты не лежат плановыми платежами — сроки считает страница SMM.
  // Берём её же данные на сегодня (тот же ключ, кэш общий), чтобы просрочки
  // SMM-клиентов попали в строку «и ещё N просрочено с прошлых месяцев»
  // (08.11.2026: не было Комерцбанка и Chrono).
  const nowYm = currentYm();
  const smmQ = useQuery({
    queryKey: ['finance', 'income-direction', 'smm', nowYm, ''],
    queryFn: () => financeApi.incomeDirectionDetail('smm', nowYm),
  });
  const subsQ = useQuery({ queryKey: ['finance', 'subscriptions'], queryFn: () => financeApi.subscriptions() });
  // Зарплата для календаря — тот же источник, что страница «Зарплата»:
  // expenseDetail('salary') → «К выплате» (toPay) за месяц. Совпадает с экраном.
  const salaryQ = useQuery({
    queryKey: ['finance', 'expenseDetail', 'salary', salaryYm],
    queryFn: () => financeApi.expenseDetail('salary', salaryYm),
    ...keepMonth,
  });
  // Операции журнала за месяц — берём только будущие разовые (не привязанные к
  // зарплате/подписке/долгу, чтобы не задваивать эти источники).
  const txMonthQ = useQuery({
    queryKey: ['finance', 'transactions', 'month-plan', calYm],
    queryFn: () => {
      // Последний день месяца считаем, а не пишем «31»: в сентябре такой даты
      // нет, Postgres отвергал ВЕСЬ запрос.
      const [y, m] = calYm.split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      return financeApi.transactions({
        from: `${calYm}-01`,
        to: `${calYm}-${String(last).padStart(2, '0')}`,
        status: 'all', pageSize: 1000,
      });
    },
    ...keepMonth,
  });
  // Всё движение денег месяца и просроченное других месяцев — planItems.ts
  // (там же правила и тесты).
  const calTxns = useMemo(() => buildMonthItems({
    calYm, today: todayISO(),
    planned: plannedQ.data || [], projects: projectsQ.data || [], debts: debtsQ.data || [],
    subscriptions: subsQ.data || [], salary: salaryQ.data, txItems: txMonthQ.data?.items || [],
    installments: instQ.data || [],
  }), [calYm, plannedQ.data, projectsQ.data, debtsQ.data, subsQ.data, salaryQ.data, txMonthQ.data, instQ.data]);
  const lateOther = useMemo(() => buildLateOther({
    calYm, today: todayISO(),
    planned: plannedQ.data || [], projects: projectsQ.data || [], debts: debtsQ.data || [],
    smmRows: (smmQ.data as any)?.rows || [],
  }), [calYm, plannedQ.data, projectsQ.data, debtsQ.data, smmQ.data]);

  // Записи, по которым карточка операции находит план, долг, позицию или
  // операцию журнала для своих действий (11.12.2026).
  const itemSources = {
    ym: calYm, planned: plannedQ.data || [], projects: projectsQ.data || [], debts: debtsQ.data || [],
    subscriptions: subsQ.data || [], txItems: txMonthQ.data?.items || [],
  };

  // Перетаскивание операции на другой день сохраняет дату в записи:
  // разовая → дата операции, план-платёж → срок оплаты, подписка → день оплаты.
  const canMovePlanItem = (item: any) => {
    const id = String(item.id || '');
    if (id.startsWith('tx-')) return true;               // разовая операция
    if (id.startsWith('pp-')) return !item.done;         // план-платёж, пока ожидается
    if (id.startsWith('sub-')) return !item.done;        // подписка, пока не оплачена
    if (id.startsWith('inst-')) return !item.done && item.installmentMethod === 'separate'; // рассрочка «отдельно»
    return false;                                        // зарплата, прогноз — не двигаем
  };
  async function movePlanItem(item: any, dateISO: string): Promise<boolean | void> {
    const id = String(item.id || '');
    // QA 17.12.2026: у аренды и подписки день оплаты — один на все месяцы.
    // Перетаскивание молча меняло его для КАЖДОГО будущего месяца — теперь
    // спрашиваем; «Отмена» возвращает строку на прежний день (false).
    const subDay = id.startsWith('sub-') ? (Number(dateISO.slice(8, 10)) || 1) : 0;
    if (subDay && !(await finConfirm(
      `Перенести оплату «${item.comment || 'аренды или подписки'}» на ${subDay}-е число каждого месяца?`,
      { title: 'Перенос оплаты', confirmLabel: 'Перенести' },
    ))) return false;
    try {
      if (id.startsWith('tx-')) await financeApi.updateTransaction(id.slice(3), { date: dateISO });
      else if (id.startsWith('pp-')) await financeApi.updatePlanned(id.slice(3), { dueDate: dateISO });
      else if (subDay) await financeApi.updateSubscription(id.slice(4), { dueDay: subDay });
      else if (id.startsWith('inst-')) await financeApi.setInstallmentDue(item.installmentId, { ym: item.installmentYm, date: dateISO });
      else return;
      if (subDay) toast.success(`День оплаты: ${subDay}-е`);
      invalidateFinanceAll(qc);
    } catch (e) { toast.error(apiErr(e)); throw e; }
  }

  const all = [plannedQ, projectsQ, instQ, debtsQ, subsQ, salaryQ, txMonthQ];
  const loading = all.some((q) => q.isLoading);
  const failed = all.find((q) => q.isError);
  const stale = instQ.isPlaceholderData || salaryQ.isPlaceholderData || txMonthQ.isPlaceholderData;
  // Соседний месяц заранее (08.11.2026) — те же три запроса, что зависят от месяца.
  const prefetch = (m: string) => {
    const sy = shiftYm(m, -1);
    const [y, mm] = m.split('-').map(Number);
    const last = new Date(y, mm, 0).getDate();
    qc.prefetchQuery({ queryKey: ['finance', 'installments', 'calendar', m], queryFn: () => financeApi.installmentsCalendar(m) });
    qc.prefetchQuery({ queryKey: ['finance', 'expenseDetail', 'salary', sy], queryFn: () => financeApi.expenseDetail('salary', sy) });
    qc.prefetchQuery({
      queryKey: ['finance', 'transactions', 'month-plan', m],
      queryFn: () => financeApi.transactions({ from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}`, status: 'all', pageSize: 1000 }),
    });
  };
  return (
    <div className={'fin-root' + (stale ? ' fin-stale' : '')}>
      <div className="page-head">
        <div><h1 className="flex"><FinIcon name="chart" size={22} /> Планирование</h1><p>Сколько придёт и уйдёт в месяце и когда</p></div>
        <div className="flex" style={{ gap: 8 }}>
          <MonthNav ym={calYm} onChange={setCalYm} prefetch={prefetch} />
          <button className="btn primary" onClick={() => setAdding(true)}><FinIcon name="plus" size={16} /> Платёж</button>
        </div>
      </div>
      {failed ? <FinLoadError onRetry={() => all.forEach((q) => q.isError && q.refetch())} />
        : loading ? <FinLoading cards={3} /> : (
          <PlanCalendar ym={calYm} txns={calTxns} lateOther={lateOther}
            renderStatusControl={(item, close) => (
              <PlanItemActions item={resolvePlanItem(item, itemSources)} ym={calYm} onClose={close}
                onOpenForm={(f) => { close(); setForm(f); }} />
            )}
            onMoveItem={movePlanItem} canMoveItem={canMovePlanItem} />
        )}
      {adding && <TransactionModal onClose={() => setAdding(false)} />}
      {form?.kind === 'tx' && <TransactionModal initial={form.tx} onClose={() => setForm(null)} />}
      {form?.kind === 'sub' && <SubFormModal sub={form.sub} onClose={() => setForm(null)} />}
      {form?.kind === 'debt' && <DebtFormModal debt={form.debt} onClose={() => setForm(null)} />}
    </div>
  );
}
