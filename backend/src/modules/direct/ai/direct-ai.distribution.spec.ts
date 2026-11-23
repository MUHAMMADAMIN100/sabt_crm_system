import { DirectAiDistribution, directionsOf } from './direct-ai.distribution';

describe('DirectAiDistribution — запросы к базе', () => {
  it('отсутствия сравниваются как текст: shift_absences."employeeId" — varchar, а users.id — uuid', async () => {
    const sqls: string[] = [];
    const users = { query: jest.fn(async (sql: string) => { sqls.push(sql); return []; }) };
    await new DirectAiDistribution(users as any).candidates();
    expect(sqls[0]).toMatch(/sa\."employeeId"::text = u\.id::text/);
    expect(sqls[0]).toMatch(/ws\."employeeId"::text = u\.id::text/);
  });

  it('направления по основной и второй роли', () => {
    expect(directionsOf({ role: 'sales_manager_smm', secondaryRole: 'sales_manager_dev' })).toEqual(['smm', 'development']);
    expect(directionsOf({ role: 'designer', secondaryRole: 'sales_manager_smm' })).toEqual(['smm']);
    expect(directionsOf({ role: 'admin' })).toEqual([]);
  });
});
