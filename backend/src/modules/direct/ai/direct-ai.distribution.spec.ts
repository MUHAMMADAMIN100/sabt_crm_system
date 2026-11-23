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

describe('DirectAiDistribution.clockFor — с какого момента 30 минут, если менеджер не на смене', () => {
  const make = (sched: any) => {
    const users = {
      query: jest.fn(async (sql: string) => (/FROM work_schedules/.test(sql) ? [sched] : [])),
    };
    return new DirectAiDistribution(users as any);
  };
  const company = { userId: null, validFrom: '2000-01-01', startTime: '09:00', endTime: '18:00', workdays: '1,2,3,4,5,6', floating: false, followsCompany: false };

  it('рабочее время (понедельник 14:00) — сразу', async () => {
    const at = new Date('2026-11-23T09:00:00Z');
    expect(await make(company).clockFor('m1', at)).toEqual(at);
  });
  it('вечер (понедельник 20:00) — со вторника 09:00', async () => {
    expect(await make(company).clockFor('m1', new Date('2026-11-23T15:00:00Z'))).toEqual(new Date('2026-11-24T04:00:00Z'));
  });
});
