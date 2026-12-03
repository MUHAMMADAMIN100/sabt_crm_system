import { cleanStageInput, projectTotal, stageLabel, stageViews } from './project-stages.logic';

// Этапы проекта разработки (03.12.2026): доработки со своей суммой.
describe('project-stages', () => {
  const chrono = {
    tariff: 10000,
    stages: [{ id: 's1', name: 'Интеграция с 1С', amount: 25000, createdAt: '2026-12-03T00:00:00Z' }],
  };
  const parts = [
    { stageId: null, amount: 4000, status: 'received' },
    { stageId: null, amount: 6000, status: 'received' },
    { stageId: 's1', amount: 10000, status: 'received' },
    { stageId: 's1', amount: 15000, status: 'expected' },
  ];

  it('сумма проекта — договор плюс этапы', () => {
    expect(projectTotal(chrono)).toBe(35000);
    expect(projectTotal({ tariff: '10000.00', stages: null })).toBe(10000);
  });

  it('у каждого этапа свои «оплачено» и «осталось»', () => {
    const [main, s1] = stageViews(chrono, parts);
    expect(main).toMatchObject({ id: null, name: 'Основной договор', amount: 10000, paid: 10000, remaining: 0, done: true });
    expect(s1).toMatchObject({ id: 's1', name: 'Интеграция с 1С', amount: 25000, paid: 10000, scheduled: 25000, remaining: 15000, done: false });
  });

  it('части удалённого этапа считаются в основном договоре — деньги не теряются', () => {
    const [main] = stageViews({ tariff: 10000, stages: [] }, [{ stageId: 'gone', amount: 500, status: 'received' }]);
    expect(main.paid).toBe(500);
  });

  it('проверка ввода: название и сумма больше нуля', () => {
    expect(cleanStageInput({ name: '  Интеграция   с 1С ', amount: '25000' })).toEqual({ name: 'Интеграция с 1С', amount: 25000 });
    expect(() => cleanStageInput({ name: '', amount: 1 })).toThrow('Напишите название этапа');
    expect(() => cleanStageInput({ name: 'X', amount: 0 })).toThrow('больше нуля');
    expect(cleanStageInput({ amount: 300 }, true)).toEqual({ amount: 300 });
  });

  it('подпись для истории проекта', () => {
    expect(stageLabel({ name: 'Интеграция с 1С', amount: 25000 })).toBe('Интеграция с 1С — 25 000 с.');
  });
});
