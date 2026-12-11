// Данные для действий в карточке операции «Планирования» (11.12.2026).
//
// Календарь (planItems.ts) собирает операции для показа. Чтобы из карточки
// можно было отметить оплату «как на родной странице», нужны сами записи:
// план оплаты, долг, позиция аренды/подписки, операция журнала. Их не тащим
// в planItems.ts, а находим здесь по id операции в тех же загруженных
// источниках, из которых календарь собран.

/** Вид операции календаря — от него зависят действия в карточке. */
export type PlanItemKind =
  | 'project-plan'          // плановая оплата клиента (SMM, разработка, дизайн, обслуживание)
  | 'bank'                  // платёж банку по кредиту/рассрочке компании
  | 'debt-tranche'          // транш настоящего долга
  | 'debt-due'              // долг «вернуть до» — остаток вне траншей
  | 'subscription'          // аренда или подписка за месяц
  | 'subscription-part'     // уже оплаченная часть аренды/подписки
  | 'salary'                // зарплата: остаток или выплаты дня
  | 'forecast-smm'          // прогноз SMM по тарифу (плана нет)
  | 'forecast-maintenance'  // прогноз обслуживания по тарифу (плана нет)
  | 'installment'           // рассрочка сотрудника
  | 'tx'                    // обычная операция журнала
  | 'misc'                  // «Прочее · N операций» — мелочь одной строкой
  | 'other';

export interface PlanItemSources {
  /** Месяц календаря, 'YYYY-MM'. */
  ym: string;
  planned: any[];
  projects: any[];
  debts: any[];
  subscriptions: any[];
  /** Операции журнала за месяц календаря (все статусы). */
  txItems: any[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Вид по id операции (и по долгу — банк или настоящий долг). */
export function planItemKind(item: any): PlanItemKind {
  const id = String(item?.id || '');
  if (id.startsWith('pp-')) {
    if (item.debtId || item.type === 'expense') return item.debtKind === 'bank' ? 'bank' : 'debt-tranche';
    return 'project-plan';
  }
  if (id.startsWith('due-')) return 'debt-due';
  if (id.startsWith('subpaid-')) return 'subscription-part';
  if (id.startsWith('sub-')) return 'subscription';
  if (id.startsWith('salary-') || id.startsWith('salpaid-')) return 'salary';
  if (id.startsWith('fc-')) return item.direction === 'maintenance' ? 'forecast-maintenance' : 'forecast-smm';
  if (id.startsWith('inst-')) return 'installment';
  if (id.startsWith('tx-')) return 'tx';
  if (id.startsWith('misc-')) return 'misc';
  return 'other';
}

/** Операция календаря + записи, нужные её действиям. Суммы и статус —
 *  как показал календарь; здесь только «что это за запись». */
export function resolvePlanItem(item: any, src: PlanItemSources): any {
  const id = String(item?.id || '');
  const out: any = { ...item };
  const debtInfo = (debtId: string | null | undefined) => {
    const debt = debtId ? src.debts.find((d) => d.id === debtId) : null;
    out.debtId = debtId ?? null;
    out.debt = debt ?? null;
    out.debtKind = debt?.kind === 'bank' ? 'bank' : 'debt';
    out.debtRemaining = debt?.remaining != null ? Number(debt.remaining) : null;
  };

  if (id.startsWith('pp-')) {
    const planId = id.slice(3);
    const p = src.planned.find((x) => x.id === planId);
    out.planId = planId;
    out.receivedTxId = p?.receivedTxId ?? null;
    if (p?.debtId) {
      debtInfo(p.debtId);
    } else {
      out.projectId = p?.projectId ?? null;
      out.planYm = p?.ym ?? null;
      out.planDueDate = p?.dueDate ? String(p.dueDate).slice(0, 10) : null;
    }
  } else if (id.startsWith('due-')) {
    debtInfo(id.slice(4));
  } else if (id.startsWith('sub-') || id.startsWith('subpaid-')) {
    const subId = id.startsWith('sub-') ? id.slice(4) : id.slice(8);
    const s = src.subscriptions.find((x) => x.id === subId) ?? null;
    // Оплачено за месяц — как в календаре: операции с этой позицией и отметка.
    const paid = src.txItems
      .filter((t) => t.subscriptionId === subId && t.status !== 'cancelled')
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    out.subscriptionId = subId;
    out.sub = s;
    out.subAmount = Number(s?.amount) || 0;
    out.subPaid = r2(paid);
    out.subPaidMark = !!(s?.paidMarks || []).find((pm: any) => pm.ym === src.ym);
  } else if (id.startsWith('fc-')) {
    const proj = src.projects.find((p) => id === `fc-${p.id}-${src.ym}`);
    out.projectId = proj?.id ?? id.slice(3, -8);
  } else if (id.startsWith('tx-')) {
    out.tx = src.txItems.find((t) => t.id === id.slice(3)) ?? null;
  } else if (id.startsWith('misc-')) {
    const ids: string[] = Array.isArray(item.txIds) ? item.txIds : [];
    out.txs = ids.map((txId) => src.txItems.find((t) => t.id === txId)).filter(Boolean);
  }
  return out;
}
