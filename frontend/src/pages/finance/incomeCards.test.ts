import { describe, expect, it } from 'vitest';
import { incomeCardNote, incomeMonthSummary } from './incomeCards';

// «Доход» (11.12.2026): карточка показывает, сколько пришло и примерно сколько
// будет за месяц; в прошлом месяце — сколько так и не пришло.
const sp = (s: string | null | undefined) => (s ?? '').replace(/\s/g, ' ');

describe('incomeCardNote — подпись «ждём» на карточке направления', () => {
  it('текущий месяц: ждём ещё и всего ≈ получено + ждём', () => {
    const note = incomeCardNote({ direction: 'maintenance', received: 1000, expected: 300 }, '2026-12', '2026-12');
    expect(note?.late).toBe(false);
    expect(sp(note?.text)).toBe('ждём ещё 300 с. · всего ≈ 1 300 с.');
  });

  it('прошлый месяц: не пришло', () => {
    const note = incomeCardNote({ direction: 'smm', received: 5000, expected: 4000 }, '2026-10', '2026-12');
    expect(note).toEqual({ text: expect.stringMatching(/^не пришло 4\s000\sс\.$/), late: true });
  });

  it('ждать нечего — подписи нет', () => {
    expect(incomeCardNote({ direction: 'design', received: 2000, expected: 0 }, '2026-12', '2026-12')).toBeNull();
    expect(incomeCardNote({ direction: 'design' }, '2026-12', '2026-12')).toBeNull();
  });
});

describe('incomeMonthSummary — итог месяца под карточками', () => {
  const dirs = [
    { direction: 'smm', received: 20000, expected: 5000 },
    { direction: 'maintenance', received: 1000, expected: 300 },
  ];

  it('текущий месяц: получено, ждём и всего', () => {
    expect(sp(incomeMonthSummary(dirs, '2026-12', '2026-12')))
      .toBe('Декабрь 2026: получено 21 000 с., ждём ещё 5 300 с. — всего ≈ 26 300 с.');
  });

  it('прошлый месяц: пришло и не пришло', () => {
    expect(sp(incomeMonthSummary(dirs, '2026-10', '2026-12')))
      .toBe('Октябрь 2026: пришло 21 000 с., не пришло 5 300 с.');
  });

  it('всё пришло — только «получено»', () => {
    expect(sp(incomeMonthSummary([{ direction: 'smm', received: 700, expected: 0 }], '2026-12', '2026-12')))
      .toBe('Декабрь 2026: получено 700 с.');
  });
});
