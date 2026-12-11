// Вид операции календаря и записи для действий карточки (11.12.2026).
import { describe, expect, it } from 'vitest';
import { planItemKind, resolvePlanItem, type PlanItemSources } from './planItemData';

const src: PlanItemSources = {
  ym: '2026-11',
  planned: [
    { id: 'p1', projectId: 'p-dev', ym: '2026-11', dueDate: '2026-11-03T00:00:00', status: 'received', receivedTxId: 't-got' },
    { id: 'b1', debtId: 'd-bank', ym: '2026-11', dueDate: '2026-11-15', status: 'expected' },
    { id: 't1', debtId: 'd1', ym: '2026-11', dueDate: '2026-11-20', status: 'expected' },
  ],
  projects: [{ id: 'p-smm', direction: 'smm' }, { id: 'p-m', direction: 'maintenance' }],
  debts: [
    { id: 'd-bank', name: 'Кредит', kind: 'bank', remaining: 20000 },
    { id: 'd1', name: 'Фарход', kind: 'debt', remaining: '3000' },
  ],
  subscriptions: [{ id: 's1', name: 'Аренда', amount: 6000, paidMarks: [{ ym: '2026-11', date: '2026-11-10' }] }],
  txItems: [
    { id: 'tr1', subscriptionId: 's1', amount: 2000, status: 'completed' },
    { id: 'tr2', subscriptionId: 's1', amount: 500, status: 'cancelled' },
    { id: 'm1', amount: 100 }, { id: 'm2', amount: 50 },
    { id: 'tx5', amount: 800, comment: 'Хостинг' },
  ],
};

describe('planItemKind', () => {
  it('различает виды по id и долгу', () => {
    expect(planItemKind({ id: 'pp-p1', type: 'income' })).toBe('project-plan');
    expect(planItemKind({ id: 'pp-b1', type: 'expense', debtKind: 'bank' })).toBe('bank');
    expect(planItemKind({ id: 'pp-t1', type: 'expense', debtId: 'd1', debtKind: 'debt' })).toBe('debt-tranche');
    expect(planItemKind({ id: 'due-d1' })).toBe('debt-due');
    expect(planItemKind({ id: 'sub-s1' })).toBe('subscription');
    expect(planItemKind({ id: 'subpaid-s1' })).toBe('subscription-part');
    expect(planItemKind({ id: 'salary-rest' })).toBe('salary');
    expect(planItemKind({ id: 'salpaid-2026-11-05' })).toBe('salary');
    expect(planItemKind({ id: 'fc-p-smm-2026-11', direction: 'smm' })).toBe('forecast-smm');
    expect(planItemKind({ id: 'fc-p-m-2026-11', direction: 'maintenance' })).toBe('forecast-maintenance');
    expect(planItemKind({ id: 'inst-i1-2026-11' })).toBe('installment');
    expect(planItemKind({ id: 'tx-tx5' })).toBe('tx');
    expect(planItemKind({ id: 'misc-2026-11-12' })).toBe('misc');
    expect(planItemKind({ id: 'что-то' })).toBe('other');
  });
});

describe('resolvePlanItem', () => {
  it('план клиента: id плана, операция получения, месяц и срок', () => {
    const r = resolvePlanItem({ id: 'pp-p1', type: 'income', amount: 4000 }, src);
    expect(r).toMatchObject({ planId: 'p1', receivedTxId: 't-got', projectId: 'p-dev', planYm: '2026-11', planDueDate: '2026-11-03', amount: 4000 });
    expect(planItemKind(r)).toBe('project-plan');
  });

  it('платёж банку и транш долга: долг, вид, остаток числом', () => {
    const bank = resolvePlanItem({ id: 'pp-b1', type: 'expense' }, src);
    expect(bank).toMatchObject({ planId: 'b1', debtId: 'd-bank', debtKind: 'bank', debtRemaining: 20000 });
    expect(planItemKind(bank)).toBe('bank');
    const tranche = resolvePlanItem({ id: 'pp-t1', type: 'expense' }, src);
    expect(tranche).toMatchObject({ debtId: 'd1', debtKind: 'debt', debtRemaining: 3000 });
    expect(tranche.debt.name).toBe('Фарход');
    expect(planItemKind(tranche)).toBe('debt-tranche');
    expect(resolvePlanItem({ id: 'due-d1' }, src)).toMatchObject({ debtId: 'd1', debtRemaining: 3000 });
  });

  it('аренда: позиция, оплачено операциями без отменённых, отметка месяца', () => {
    const r = resolvePlanItem({ id: 'sub-s1' }, src);
    expect(r).toMatchObject({ subscriptionId: 's1', subAmount: 6000, subPaid: 2000, subPaidMark: true });
    expect(r.sub.name).toBe('Аренда');
    expect(resolvePlanItem({ id: 'sub-s1' }, { ...src, ym: '2026-12' }).subPaidMark).toBe(false);
    expect(resolvePlanItem({ id: 'subpaid-s1' }, src).subscriptionId).toBe('s1');
  });

  it('прогноз: проект по id (в id проекта могут быть дефисы)', () => {
    expect(resolvePlanItem({ id: 'fc-p-smm-2026-11' }, src).projectId).toBe('p-smm');
    expect(resolvePlanItem({ id: 'fc-other-2026-11' }, src).projectId).toBe('other');
  });

  it('операция журнала и «Прочее»: сами операции', () => {
    expect(resolvePlanItem({ id: 'tx-tx5' }, src).tx).toMatchObject({ id: 'tx5', comment: 'Хостинг' });
    expect(resolvePlanItem({ id: 'tx-нет' }, src).tx).toBeNull();
    expect(resolvePlanItem({ id: 'misc-2026-11-12', txIds: ['m1', 'm2', 'нет'] }, src).txs.map((t: any) => t.id)).toEqual(['m1', 'm2']);
  });

  it('исходную операцию не меняет', () => {
    const item = { id: 'pp-p1', amount: 1 };
    resolvePlanItem(item, src);
    expect(item).toEqual({ id: 'pp-p1', amount: 1 });
  });
});
