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
});
