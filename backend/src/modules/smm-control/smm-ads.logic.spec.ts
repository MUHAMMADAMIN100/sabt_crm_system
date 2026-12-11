import { adCellOf, adPhase, AdRow, checkDay, checkMoney, checkPeriod, legacyInMonth, overlaps, statusByDates, sumOrNull } from './smm-ads.logic';

const ad = (o: Partial<AdRow>): AdRow => ({
  id: 'a', projectId: 'p', start: '2026-12-01', end: '2026-12-20', status: 'running',
  budget: 1500, spent: null, result: null, budgetSource: 'client', reportedAt: null, reportedById: null, ...o,
});
const NO_LEGACY = { running: false, since: null };

describe('Реклама «Контроля»: фаза по датам', () => {
  it('идёт с первого до последнего дня включительно', () => {
    expect(adPhase(ad({}), '2026-12-01')).toBe('running');
    expect(adPhase(ad({}), '2026-12-20')).toBe('running');
    expect(adPhase(ad({}), '2026-12-21')).toBe('finished');
    expect(adPhase(ad({}), '2026-11-30')).toBe('planned');
  });
  it('остановленная (finished) завершена и в свой последний день', () => {
    expect(adPhase(ad({ status: 'finished', end: '2026-12-09' }), '2026-12-09')).toBe('finished');
  });
  it('статус «запланирована» от помощника не мешает: решают даты', () => {
    expect(adPhase(ad({ status: 'planned' }), '2026-12-09')).toBe('running');
  });
  it('статус для записи — по датам', () => {
    expect(statusByDates('2026-12-10', '2026-12-20', '2026-12-09')).toBe('planned');
    expect(statusByDates('2026-12-01', '2026-12-08', '2026-12-09')).toBe('finished');
    expect(statusByDates('2026-12-09', '2026-12-09', '2026-12-09')).toBe('running');
  });
});

describe('Ячейка «Реклама»', () => {
  it('идущая кампания: с/до, сумма и потрачено — тем, кто ведёт проект', () => {
    const cell = adCellOf([ad({ spent: 400 })], NO_LEGACY, '2026-12-09', true);
    expect(cell).toMatchObject({ running: true, since: '2026-12-01', until: '2026-12-20', budget: 1500, spent: 400, legacy: false });
  });
  it('без права на деньги — только даты', () => {
    const cell = adCellOf([ad({ spent: 400 })], NO_LEGACY, '2026-12-09', false);
    expect(cell.running).toBe(true);
    expect(cell).not.toHaveProperty('budget');
    expect(cell).not.toHaveProperty('spent');
  });
  it('две кампании сразу: суммы складываются, «до» — поздний конец', () => {
    const cell = adCellOf([ad({ id: 'a' }), ad({ id: 'b', start: '2026-12-05', end: '2026-12-31', budget: 500, spent: 100 })],
      NO_LEGACY, '2026-12-09', true);
    expect(cell).toMatchObject({ since: '2026-12-01', until: '2026-12-31', budget: 2000, spent: 100 });
  });
  it('старая отметка «идёт» без дат — legacy; кампания с датами важнее неё', () => {
    expect(adCellOf([], { running: true, since: '2026-10-12' }, '2026-12-09', true))
      .toMatchObject({ running: true, since: '2026-10-12', until: null, legacy: true });
    expect(adCellOf([ad({})], { running: true, since: '2026-10-12' }, '2026-12-09', true))
      .toMatchObject({ legacy: false, since: '2026-12-01' });
  });
  it('нет идущей — показываем ближайшую запланированную', () => {
    const cell = adCellOf([ad({ start: '2026-12-15', end: '2026-12-25' }), ad({ start: '2026-12-12', end: '2026-12-13' })],
      NO_LEGACY, '2026-12-09', true);
    expect(cell).toMatchObject({ running: false, next: '2026-12-12' });
  });
});

describe('Старая отметка «идёт» в отчёте месяца', () => {
  const DEC = ['2026-12-01', '2026-12-31'] as const;
  it('идёт с 9 дек — в отчёте декабря; без даты — тоже', () => {
    expect(legacyInMonth({ running: true, since: '2026-12-09' }, ...DEC, '2026-12-11')).toBe(true);
    expect(legacyInMonth({ running: true, since: null }, ...DEC, '2026-12-11')).toBe(true);
    expect(legacyInMonth({ running: true, since: '2026-10-12' }, ...DEC, '2026-12-11')).toBe(true);
  });
  it('не в будущем месяце, не до начала и не без отметки', () => {
    expect(legacyInMonth({ running: true, since: '2026-12-09' }, '2027-01-01', '2027-01-31', '2026-12-11')).toBe(false);
    expect(legacyInMonth({ running: true, since: '2026-12-09' }, '2026-11-01', '2026-11-30', '2026-12-11')).toBe(false);
    expect(legacyInMonth({ running: false, since: '2026-12-09' }, ...DEC, '2026-12-11')).toBe(false);
  });
  it('без даты — только текущий месяц; с датой — и прошлые месяцы с того дня', () => {
    expect(legacyInMonth({ running: true, since: null }, '2026-11-01', '2026-11-30', '2026-12-11')).toBe(false);
    expect(legacyInMonth({ running: true, since: null }, '2020-01-01', '2020-01-31', '2026-12-11')).toBe(false);
    expect(legacyInMonth({ running: true, since: '2026-10-12' }, '2026-11-01', '2026-11-30', '2026-12-11')).toBe(true);
    expect(legacyInMonth({ running: true, since: '2026-10-12' }, '2026-09-01', '2026-09-30', '2026-12-11')).toBe(false);
  });
});

describe('Проверки ввода', () => {
  it('даты', () => {
    expect(checkDay('2026-12-09', 'Начало')).toBe('2026-12-09');
    expect(() => checkDay('', 'Начало')).toThrow('Начало: укажите дату');
    expect(() => checkDay('2026-02-30', 'Конец')).toThrow('такой даты нет');
    expect(() => checkPeriod('2026-12-10', '2026-12-09')).toThrow('Конец рекламы раньше начала');
    expect(() => checkPeriod('2026-01-01', '2027-03-01')).toThrow('дольше года');
  });
  it('суммы', () => {
    expect(checkMoney('1 500,5', 'Сумма', true)).toBe(1500.5);
    expect(checkMoney('', 'Потрачено', false)).toBeNull();
    expect(() => checkMoney('', 'Сумма запуска', true)).toThrow('укажите сумму');
    expect(() => checkMoney(0, 'Сумма запуска', true)).toThrow('больше нуля');
    expect(() => checkMoney(-5, 'Потрачено', false)).toThrow('числом');
    expect(checkMoney(0, 'Потрачено', false)).toBe(0);
  });
  it('пересечение с месяцем и суммы', () => {
    expect(overlaps(ad({ start: '2026-11-25', end: '2026-12-02' }), '2026-12-01', '2026-12-31')).toBe(true);
    expect(overlaps(ad({ start: '2026-11-01', end: '2026-11-30' }), '2026-12-01', '2026-12-31')).toBe(false);
    expect(sumOrNull([null, undefined])).toBeNull();
    expect(sumOrNull([100.1, null, 0.2])).toBe(100.3);
  });
});
