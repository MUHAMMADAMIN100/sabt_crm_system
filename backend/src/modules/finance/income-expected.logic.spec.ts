import { journalMonths, maintenanceNotCame, matrixWindowStart, unpaidByMonth } from './income-expected.logic';

// «Доход» (11.12.2026): одно правило «ждём» для карточек, страниц и графика,
// и оплаты обслуживания из «Транзакций», закрывающие свой месяц.

describe('unpaidByMonth — «ждём» по календарю «Планирования»', () => {
  const TODAY = '2026-12-11';
  const site = {
    id: 's1', name: 'Сайт', direction: 'maintenance', tariff: 500, contractDate: '2026-06-20',
    cycleAnchor: null, archived: false, status: 'active', retentionMonths: null,
  };
  const dev = { ...site, id: 'd1', name: 'Лендинг', direction: 'development', tariff: 30_000 };

  it('обслуживание без плана — тариф в день договора; полученное в «ждём» не входит', () => {
    const map = unpaidByMonth([site, dev], [
      { id: 'p1', projectId: 'd1', ym: '2026-12', partNo: 1, status: 'expected', dueDate: '2026-12-25', amount: 10_000, paidAt: null },
      { id: 'p2', projectId: 'd1', ym: '2026-12', partNo: 1, status: 'received', dueDate: '2026-12-02', amount: 5_000, paidAt: null, receivedTxId: 't2' },
    ], [{ id: 't2', projectId: 'd1', date: '2026-12-02', amount: 5_000, plain: true }], '2026-12-01', '2027-01-31', TODAY);
    expect(map.get('2026-12')).toEqual({ smm: 0, development: 10_000, design: 0, maintenance: 500 });
    expect(map.get('2027-01')).toEqual({ smm: 0, development: 0, design: 0, maintenance: 500 });
  });

  it('просрочка прошлых месяцев в окно не попадает', () => {
    const map = unpaidByMonth([dev], [
      { id: 'old', projectId: 'd1', ym: '2026-11', partNo: 1, status: 'expected', dueDate: '2026-11-10', amount: 7_000, paidAt: null },
    ], [], '2026-12-01', '2026-12-31', TODAY);
    expect(map.get('2026-11')).toBeUndefined();
    expect(map.get('2026-12')).toBeUndefined();
  });

  it('в прошлом месяце «ждём» — то, что так и не пришло', () => {
    const map = unpaidByMonth([dev], [
      { id: 'old', projectId: 'd1', ym: '2026-11', partNo: 1, status: 'expected', dueDate: '2026-11-10', amount: 7_000, paidAt: null },
    ], [], '2026-11-01', '2026-11-30', TODAY);
    expect(map.get('2026-11')?.development).toBe(7_000);
  });
});

describe('journalMonths — обслуживание, оплаченное в «Транзакциях»', () => {
  it('суммирует операции сайта по месяцу даты; привязанные к плану не берёт', () => {
    const map = journalMonths([
      { id: 'a', projectId: 's1', date: '2026-12-03', amount: 300 },
      { id: 'b', projectId: 's1', date: '2026-12-09', amount: 200 },
      { id: 'c', projectId: 's1', date: '2026-11-28', amount: 500 },
      { id: 'linked', projectId: 's1', date: '2026-10-05', amount: 500 },
    ], new Set(['linked']), '2026-12-11');
    expect(map.get('s1|2026-12')).toEqual({ amount: 500, txId: 'b', date: '2026-12-09', came: true });
    expect(map.get('s1|2026-11')).toEqual({ amount: 500, txId: 'c', date: '2026-11-28', came: true });
    expect(map.has('s1|2026-10')).toBe(false);
  });

  it('пришедшее и будущее в одном месяце не сливаются: ячейка — пришедшие деньги', () => {
    const map = journalMonths([
      { id: 'now', projectId: 's1', date: '2026-12-03', amount: 300 },
      { id: 'later', projectId: 's1', date: '2026-12-20', amount: 200 },
      { id: 'jan', projectId: 's1', date: '2027-01-15', amount: 500 },
      { id: 'jan2', projectId: 's1', date: '2027-01-05', amount: 100 },
    ], new Set(), '2026-12-11');
    expect(map.get('s1|2026-12')).toEqual({ amount: 300, txId: 'now', date: '2026-12-03', came: true });
    // Только будущие — сумма и ближайшая дата.
    expect(map.get('s1|2027-01')).toEqual({ amount: 600, txId: 'jan2', date: '2027-01-05', came: false });
  });
});

describe('matrixWindowStart — выбранный месяц всегда в окне таблицы', () => {
  it('четыре месяца до выбранного, но не раньше первого договора', () => {
    expect(matrixWindowStart('2026-03', '2026-12')).toBe('2026-08');
    expect(matrixWindowStart('2026-10', '2026-12')).toBe('2026-10');
    expect(matrixWindowStart('2026-12', '2026-12')).toBe('2026-12');
    expect(matrixWindowStart('2026-06', '2027-02')).toBe('2026-10');
    // Выбран месяц раньше первого договора — окно с него.
    expect(matrixWindowStart('2026-10', '2026-08')).toBe('2026-08');
  });
});

describe('maintenanceNotCame: «не пришло» за прошедший месяц = красные ячейки таблицы (11.12.2026)', () => {
  const site = (id: string, tariff: number, contractDate: string | null) => ({ id, tariff, contractDate });

  it('октябрь, сайт без оплаты — тариф (раньше над красной ячейкой было 0 с.)', () => {
    expect(maintenanceNotCame([site('A', 500, '2026-06-20')], [], new Map(), '2026-10')).toBe(500);
  });

  it('оплачено в «Транзакциях» или через «Получено» — не долг', () => {
    const journal = journalMonths([{ id: 't1', projectId: 'A', date: '2026-10-07', amount: 500 }], new Set(), '2026-12-11');
    expect(maintenanceNotCame([site('A', 500, '2026-06-20')], [], journal, '2026-10')).toBe(0);
    const plans = [{ projectId: 'A', ym: '2026-10', status: 'received', amount: 500 }];
    expect(maintenanceNotCame([site('A', 500, '2026-06-20')], plans, new Map(), '2026-10')).toBe(0);
  });

  it('сохранённая неоплаченная часть — её сумма, а не тариф', () => {
    const plans = [{ projectId: 'A', ym: '2026-10', status: 'expected', amount: 350 }];
    expect(maintenanceNotCame([site('A', 500, '2026-06-20')], plans, new Map(), '2026-10')).toBe(350);
  });

  it('две части в месяце — как ячейка: по первой', () => {
    const paidFirst = [
      { projectId: 'A', ym: '2026-10', status: 'received', amount: 300 },
      { projectId: 'A', ym: '2026-10', status: 'expected', amount: 200 },
    ];
    // Ячейка зелёная — долга в цифре нет.
    expect(maintenanceNotCame([site('A', 500, '2026-06-20')], paidFirst, new Map(), '2026-10')).toBe(0);
    const bothWait = [
      { projectId: 'A', ym: '2026-10', status: 'expected', amount: 300 },
      { projectId: 'A', ym: '2026-10', status: 'expected', amount: 200 },
    ];
    // Ячейка красная с суммой первой части.
    expect(maintenanceNotCame([site('A', 500, '2026-06-20')], bothWait, new Map(), '2026-10')).toBe(300);
  });

  it('до месяца договора и без тарифа — ячейки нет, долга нет; сайты складываются', () => {
    const sites = [site('A', 500, '2026-06-20'), site('B', 300, '2026-11-02'), site('Z', 0, null), site('N', 200, null)];
    // B — договор с ноября, Z — без тарифа, N — без даты договора (как в таблице — каждый месяц).
    expect(maintenanceNotCame(sites, [], new Map(), '2026-10')).toBe(700);
  });
});
