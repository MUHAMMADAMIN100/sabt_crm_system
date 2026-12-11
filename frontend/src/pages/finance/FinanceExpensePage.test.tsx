import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import FinanceExpensePage from './FinanceExpensePage';
import { money } from './finlib';

// «Расход» (11.12.2026, владелец): сверху «Всего расходов за месяц», ниже
// карточки статей; сумма карточки = оплачено + осталось, «Зарплата» —
// ведомость за прошлый месяц (то же, что видно внутри).
const lines = {
  salary: { fact: 58_595, left: 0, total: 58_595 },
  rent: { fact: 8_000, left: 4_000, total: 12_000 },
  debts: { fact: 0, left: 10_000, total: 10_000 },
  installments: { fact: 2_500, left: 2_500, total: 5_000 },
  other: { fact: 3_000, left: 7_000, total: 10_000 },
};
const total = { fact: 72_095, left: 23_500, total: 95_595 };

const mocks = vi.hoisted(() => ({
  expenseSummary: vi.fn(),
  expensePlan: vi.fn(),
  expenseChart: vi.fn(() => new Promise(() => undefined)),
  expenseDetail: vi.fn(() => new Promise(() => undefined)),
  breakdown: vi.fn(async () => ({ items: [], total: 0 })),
}));

vi.mock('@/services/api.service', () => ({
  financeApi: {
    expenseSummary: mocks.expenseSummary,
    expensePlan: mocks.expensePlan,
    expenseChart: mocks.expenseChart,
    expenseDetail: mocks.expenseDetail,
    breakdown: mocks.breakdown,
  },
}));

mocks.expenseSummary.mockImplementation(async () => ({
  ym: '2026-12',
  month: { kind: 'current', otherSource: 'avg', lines, total },
  salary: { payrollYm: '2026-11', payDate: '2026-12-10', paid: 58_595, toPay: 0, count: 14, paidCount: 14, withoutEmployee: 0, total: 58_595 },
  subscriptions: { count: 3, paidCount: 2, toPay: 4_000, spent: 8_000, monthly: 12_000 },
  debts: { toPay: 10_000, dueMonth: 10_000, spent: 0, overdue: 0, dueItems: [], remaining: 50_000, dueCount: 1 },
  other: { spent: 3_000 },
  installments: { banks: { remaining: 30_000, month: { toPay: 2_500, overdue: 0, count: 1, paid: 2_500, paidCount: 1 } } },
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

function renderPage(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/finance/expense" element={<FinanceExpensePage />} />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const valueOf = (el: HTMLElement) => el.querySelector('.value')?.textContent;

describe('FinanceExpensePage — один месяц', () => {
  it('сверху «Всего расходов за декабрь» — сумма карточек ниже', async () => {
    const { container } = renderPage('/finance/expense?ym=2026-12');

    const heading = await screen.findByRole('heading', { name: 'Всего расходов за декабрь' });
    const strip = heading.closest('section')!;
    // «Прочее» ещё по среднему — итог помечен «≈».
    expect(valueOf(strip)).toBe(`≈ ${money(total.total)}`);
    expect(within(strip).getByText('осталось оплатить')).toBeInTheDocument();

    const cards = Array.from(container.querySelectorAll<HTMLElement>('.fin-exp-cards > .card'));
    expect(cards).toHaveLength(5);
    const order = ['salary', 'rent', 'debts', 'installments', 'other'] as const;
    order.forEach((key, i) => {
      const expected = money(lines[key].total);
      expect(valueOf(cards[i])).toBe(key === 'other' ? `≈ ${expected}` : expected);
    });
    expect(order.reduce((sum, key) => sum + lines[key].total, 0)).toBe(total.total);
  });

  it('«Зарплата» — ведомость за прошлый месяц, и открывает её же', async () => {
    renderPage('/finance/expense?ym=2026-12');

    const card = await screen.findByRole('button', { name: 'Открыть «Зарплата»' });
    expect(valueOf(card)).toBe(money(58_595));
    expect(within(card).getByText(/^за ноябрь · выплата 10/)).toBeInTheDocument();
    expect(within(card).getByText('Ведомость за ноябрь →')).toBeInTheDocument();

    fireEvent.click(card);
    expect(screen.getByTestId('location')).toHaveTextContent('/finance/expense/salary?ym=2026-11');
  });

  it('у всех карточек одни и те же четыре области — для выравнивания по строкам', async () => {
    const { container } = renderPage('/finance/expense?ym=2026-12');
    await screen.findByRole('heading', { name: 'Всего расходов за декабрь' });

    for (const card of Array.from(container.querySelectorAll<HTMLElement>('.fin-exp-cards > .card'))) {
      const regions = Array.from(card.children).map((el) => el.className.split(' ')[0]);
      expect(regions).toEqual(['summary-head', 'value', 'fin-exp-body', 'fin-exp-open']);
    }
  });
});

describe('FinanceExpensePage — период вперёд', () => {
  it('сверху «Всего расходов за 3 месяца» — «Итого» таблицы', async () => {
    mocks.expensePlan.mockResolvedValue({
      start: '2026-12', months: 3,
      rows: [
        { ym: '2026-12', salary: 0, rent: 4_000, debts: 10_000, installments: 2_500, other: 7_000, otherSource: 'avg', total: 23_500 },
        { ym: '2027-01', salary: 60_000, rent: 12_000, debts: 0, installments: 2_500, other: 10_000, otherSource: 'avg', total: 84_500 },
        { ym: '2027-02', salary: 60_000, rent: 12_000, debts: 0, installments: 2_500, other: 10_000, otherSource: 'avg', total: 84_500 },
      ],
      totals: { salary: 120_000, rent: 28_000, debts: 10_000, installments: 7_500, installmentsCount: 3, other: 27_000, total: 192_500 },
      subsCount: 3, other: { avg: 10_000, avgFrom: '2026-06', avgTo: '2026-11', avgMonths: 6, ownMonths: 0 },
    });
    const { container } = renderPage('/finance/expense?p=3');

    const heading = await screen.findByRole('heading', { name: 'Всего расходов за 3 месяца' });
    expect(valueOf(heading.closest('section')!)).toBe(money(192_500));
    expect(container.querySelector('.fin-exp-plan tfoot .sum')?.textContent).toBe(money(192_500));
  });
});
