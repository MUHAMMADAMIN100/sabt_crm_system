import { appendHistory, projectChanges, tariffFor, tariffStartYm, ProjectHistoryEntry } from './project-history.logic';

const entry = (changes: ProjectHistoryEntry['changes'], at = '2026-12-02T06:00:00Z'): ProjectHistoryEntry =>
  ({ at, by: 'u1', byName: 'Владелец', changes });

describe('project-history: тариф по месяцам (02.12.2026)', () => {
  it('без истории — текущий тариф во всех месяцах', () => {
    expect(tariffFor({ tariff: '3500.00' }, '2026-01')).toBe(3500);
  });

  it('новый тариф — с месяца fromYm, раньше — старый', () => {
    const p = { tariff: 3500, history: [entry([{ field: 'tariff', from: 5500, to: 3500, fromYm: '2026-12' }])] };
    expect(tariffFor(p, '2026-11')).toBe(5500);
    expect(tariffFor(p, '2026-12')).toBe(3500);
    expect(tariffFor(p, '2027-03')).toBe(3500);
  });

  it('повторная правка с более ранним месяцем перекрывает предыдущую', () => {
    const p = {
      tariff: 4000,
      history: [
        entry([{ field: 'tariff', from: 5500, to: 3500, fromYm: '2026-12' }]),
        entry([{ field: 'tariff', from: 3500, to: 4000, fromYm: '2026-11' }], '2026-12-03T06:00:00Z'),
      ],
    };
    expect(tariffFor(p, '2026-10')).toBe(5500);
    expect(tariffFor(p, '2026-11')).toBe(4000);
    expect(tariffFor(p, '2026-12')).toBe(4000);
  });

  it('прочие записи истории на тариф не влияют', () => {
    const p = { tariff: 3500, history: [entry([{ field: 'created', from: null, to: 5500 }, { field: 'name', from: 'A', to: 'B' }])] };
    expect(tariffFor(p, '2026-10')).toBe(3500);
  });
});

describe('project-history: с какого месяца новый тариф', () => {
  it('первый цикл, за который ничего не платили', () => {
    expect(tariffStartYm([
      { ym: '2026-10', status: 'received' }, { ym: '2026-11', status: 'expected' }, { ym: '2026-12', status: 'expected' },
    ], '2026-12')).toBe('2026-11');
  });

  it('частично оплаченный цикл остаётся на старом тарифе', () => {
    expect(tariffStartYm([
      { ym: '2026-11', status: 'received' }, { ym: '2026-11', status: 'expected' },
    ], '2026-12')).toBe('2026-12');
  });

  it('оплат и планов нет — текущий месяц', () => {
    expect(tariffStartYm([], '2026-12')).toBe('2026-12');
  });

  // QA 17.12.2026: забытый старый план не тянет новый тариф в оплаченные циклы.
  it('старый неоплаченный план раньше последней оплаты не в счёт — первый открытый после неё', () => {
    const plans = [
      { ym: '2026-08', status: 'expected' },
      { ym: '2026-09', status: 'received' }, { ym: '2026-10', status: 'received' },
      { ym: '2026-11', status: 'expected' },
    ];
    expect(tariffStartYm(plans, '2026-12')).toBe('2026-11');
  });

  it('старый неоплаченный план и больше открытых нет — месяц после последней оплаты', () => {
    const fromYm = tariffStartYm([
      { ym: '2026-08', status: 'expected' }, { ym: '2026-10', status: 'received' },
    ], '2026-12');
    expect(fromYm).toBe('2026-11');
    // Оплаченный октябрь остаётся по старому тарифу, ноябрь — уже по новому.
    const p = { tariff: 3500, history: [entry([{ field: 'tariff', from: 5500, to: 3500, fromYm }])] };
    expect(tariffFor(p, '2026-10')).toBe(5500);
    expect(tariffFor(p, '2026-11')).toBe(3500);
  });
});

describe('project-history: что поменялось', () => {
  it('сравнивает только поля карточки и без ложных отличий 3500 / «3500.00»', () => {
    expect(projectChanges(
      { name: 'Akispharma', tariff: '5500.00', contractDate: '2026-10-29', status: 'active', retentionMonths: 3, note: null },
      { name: 'Akispharma', tariff: 3500, contractDate: '2026-10-29', status: 'active', retentionMonths: 3, note: '' },
    )).toEqual([{ field: 'tariff', from: 5500, to: 3500 }]);
  });

  it('хранит не больше 200 записей', () => {
    let h: ProjectHistoryEntry[] = [];
    for (let i = 0; i < 205; i++) h = appendHistory(h, entry([{ field: 'note', from: null, to: String(i) }]));
    expect(h).toHaveLength(200);
    expect(h[199].changes[0].to).toBe('204');
  });
});
