import { describe, expect, it } from 'vitest';
import { projectChangeText } from './FinForms';

// История проекта (02.12.2026): правки карточки человеческим языком.
describe('projectChangeText', () => {
  it('тариф — с какого месяца', () => {
    const t = projectChangeText({ field: 'tariff', from: 5500, to: 3500, fromYm: '2026-12' });
    expect(t).toMatch(/^Тариф: 5\s500\sс\. → 3\s500\sс\. · с декабр/);
  });

  it('статус, архив, создание', () => {
    expect(projectChangeText({ field: 'status', from: 'active', to: 'paused' })).toBe('Статус: Активный → На паузе');
    expect(projectChangeText({ field: 'archived', from: false, to: true })).toBe('Убран в архив');
    expect(projectChangeText({ field: 'created', from: null, to: 0 })).toBe('Проект добавлен');
    expect(projectChangeText({ field: 'contractDate', from: '2026-10-29', to: '2026-11-01' })).toBe('Дата контракта: 29.10.2026 → 01.11.2026');
  });

  // SMM: первый неполный месяц и день, когда ждём деньги (18.12.2026).
  it('первый неполный месяц, первая оплата и день оплаты', () => {
    expect(projectChangeText({ field: 'firstPeriodAmount', from: null, to: 4150 })).toMatch(/^Первый неполный месяц: 4\s150\sс\.$/);
    expect(projectChangeText({ field: 'firstPeriodAmount', from: 4150, to: null })).toBe('Первый неполный месяц убран');
    expect(projectChangeText({ field: 'firstDueDate', from: null, to: '2026-12-20' })).toMatch(/^Ждём первую оплату: 20 дек/);
    expect(projectChangeText({ field: 'firstDueDate', from: '2026-12-20', to: null })).toBe('Ждём первую оплату: в день договора');
    expect(projectChangeText({ field: 'payDay', from: null, to: 1 })).toBe('Дальше ждём оплату: 1-го числа');
    expect(projectChangeText({ field: 'payDay', from: 1, to: null })).toBe('Дальше ждём оплату: от даты прошлой оплаты');
  });
});
