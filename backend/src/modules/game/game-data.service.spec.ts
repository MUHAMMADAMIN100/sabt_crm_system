// Чистые помощники чтения данных «Игры» (04.12.2026). SQL проверяется на
// рабочей базе глазами; здесь — даты циклов, статусы и разбор графика.
import {
  CONTENT_WEIGHT_SQL, GameDataService, TASK_WEIGHT_SQL, inRow, lateMinutes, leadStageIndex, parseWorkdays, shiftStatusOf, smmCycleWindows, weekDaysOf,
} from './game-data.service';

describe('smmCycleWindows', () => {
  it('без дня старта цикла — календарные месяцы, новые первыми', () => {
    expect(smmCycleWindows('2026-12-04', '2026-12', null, 2)).toEqual([
      { start: '2026-12-01', end: '2026-12-31' },
      { start: '2026-11-01', end: '2026-11-30' },
      { start: '2026-10-01', end: '2026-10-31' },
    ]);
  });

  it('день старта 15 — циклы с 15-го по 14-е, как в «Контроле»', () => {
    expect(smmCycleWindows('2026-12-04', '2026-12', 15, 2)).toEqual([
      { start: '2026-11-15', end: '2026-12-14' },
      { start: '2026-10-15', end: '2026-11-14' },
      { start: '2026-09-15', end: '2026-10-14' },
    ]);
  });

  it('день старта 31 в феврале — цикл с последнего дня, циклы идут без дыр', () => {
    const w = smmCycleWindows('2026-03-05', '2026-03', 31, 1);
    expect(w).toEqual([
      { start: '2026-02-28', end: '2026-03-30' },
      { start: '2026-01-31', end: '2026-02-27' },
    ]);
  });

  it('по умолчанию шесть прошлых циклов', () => {
    expect(smmCycleWindows('2026-12-04', '2026-12', null)).toHaveLength(7);
  });
});

describe('inRow', () => {
  it('считает подряд с начала списка', () => {
    expect(inRow([true, true, false, true])).toBe(2);
    expect(inRow([false, true])).toBe(0);
    expect(inRow([])).toBe(0);
  });
});

describe('leadStageIndex', () => {
  it('этаж по единой воронке', () => {
    expect(leadStageIndex('new')).toBe(0);
    expect(leadStageIndex('contract')).toBe(4);
    expect(leadStageIndex('won')).toBe(5);
  });
  it('устаревшие статусы — как перенесла миграция 1835', () => {
    expect(leadStageIndex('negotiating')).toBe(1);
    expect(leadStageIndex('on_hold')).toBe(1);
    expect(leadStageIndex('unknown')).toBe(0);
    expect(leadStageIndex(null)).toBe(0);
  });
});

describe('lateMinutes', () => {
  it('минуты от начала смены по графику', () => {
    expect(lateMinutes(true, '09:42', '09:00')).toBe(42);
    expect(lateMinutes(true, '14:31', '14:00')).toBe(31);
  });
  it('не опоздал или нет времени — null', () => {
    expect(lateMinutes(false, '09:42', '09:00')).toBeNull();
    expect(lateMinutes(true, null, '09:00')).toBeNull();
  });
});

describe('shiftStatusOf', () => {
  it('отработанная смена важнее отпуска и выходного', () => {
    expect(shiftStatusOf({ status: 'working' }, true, false)).toBe('working');
    expect(shiftStatusOf({ status: 'closed' }, false, true)).toBe('closed');
  });
  it('отметки табеля', () => {
    expect(shiftStatusOf({ status: 'off', absenceKind: 'sick' }, false, true)).toBe('sick');
    expect(shiftStatusOf({ status: 'off', absenceKind: 'vacation' }, false, true)).toBe('vacation');
    expect(shiftStatusOf({ status: 'off', absenceKind: 'dayoff' }, false, true)).toBe('off');
  });
  it('нет смены: отпуск по карточке, выходной по графику, иначе «не отметился»', () => {
    expect(shiftStatusOf({ status: 'absent' }, true, true)).toBe('vacation');
    expect(shiftStatusOf({ status: 'absent' }, false, false)).toBe('off');
    expect(shiftStatusOf({ status: 'absent' }, false, true)).toBe('absent');
  });
});

describe('weekDaysOf', () => {
  it('неделя пн–вс, в которую входит день', () => {
    expect(weekDaysOf('2026-12-04')).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    ]);
    expect(weekDaysOf('2026-11-30')[0]).toBe('2026-11-30');
  });
});

describe('parseWorkdays', () => {
  it('разбор графика, пусто — пн–сб', () => {
    expect(parseWorkdays('1,2,3,4,5')).toEqual([1, 2, 3, 4, 5]);
    expect(parseWorkdays('7, 1,1')).toEqual([1, 7]);
    expect(parseWorkdays('')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(parseWorkdays(null)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe('GameDataService — ошибка источника не роняет игру', () => {
  const failing = { query: jest.fn().mockRejectedValue(new Error('нет таблицы')) } as any;
  const svc = new GameDataService(failing);

  it('числа и списки — null', async () => {
    await expect(svc.bricks({ fromIso: '2026-10-01' })).resolves.toBeNull();
    await expect(svc.openTasks('u1')).resolves.toBeNull();
    await expect(svc.housesSmm('u1', '2026-12')).resolves.toBeNull();
    await expect(svc.activeUsers()).resolves.toBeNull();
  });

  it('словари по людям — без ключей', async () => {
    await expect(svc.taskFacts(['u1'], '2026-12-01', '2026-12-04')).resolves.toEqual({});
    await expect(svc.telegramLinked(['u1'])).resolves.toEqual({});
    await expect(svc.weekHours(['u1'], '2026-11-30')).resolves.toEqual({});
    // v3: «чем занят» и шаги ремесла — тоже без ключей / пусто.
    await expect(svc.activityFacts(['u1'])).resolves.toEqual({});
    await expect(svc.leadSteps(['u1'], '2026-12-01')).resolves.toEqual([]);
    await expect(svc.craftItems('u1', ['edit'])).resolves.toBeNull();
    await expect(svc.stepSignals('u1', '2026-12-04')).resolves.toEqual({ timeLog: false, card: false, lead: false, ids: [] });
    await expect(svc.shootDays(['u1'], '2026-12-01')).resolves.toEqual([]);
    await expect(svc.devStages()).resolves.toBeNull();
  });

  it('без сервисов соседних модулей — «нет данных»', async () => {
    await expect(svc.shiftToday(['u1'])).resolves.toEqual({});
    await expect(svc.kpi(['u1'], '2026-12')).resolves.toEqual({});
    await expect(svc.ceoWeek({ id: 'f', role: 'founder' })).resolves.toBeNull();
  });

  it('v3: денег в игре нет — зарплата, фонд и выручка не читаются вовсе', () => {
    const proto = GameDataService.prototype as any;
    expect(proto.salary).toBeUndefined();
    expect(proto.fundBalance).toBeUndefined();
    expect(proto.fundMonths).toBeUndefined();
  });

  it('v3: «Оплатили» — клиенты штуками (COUNT DISTINCT), суммы не выбираются', async () => {
    const sqls: string[] = [];
    const ds = { query: jest.fn((sql: string) => { sqls.push(sql); return Promise.resolve([{ n: 4 }]); }) } as any;
    const facts = await new GameDataService(ds).buildingFacts({ towns: [{ id: 'smm', buildings: [{ id: 'i', source: { type: 'paid_clients', direction: 'smm' } }] }] } as any, '2026-12');
    expect(facts.smm.i).toBe(4);
    const sql = sqls.find(x => x.includes('finance_transactions'))!;
    expect(sql).toContain('COUNT(DISTINCT');
    expect(sql).not.toMatch(/SUM\(/i);
  });

  it('v3 (ревью): вес — без storyPoints (правит исполнитель) и без durationMin (длительность съёмки)', () => {
    expect(TASK_WEIGHT_SQL('t')).not.toContain('storyPoints');
    expect(TASK_WEIGHT_SQL('t')).toContain('estimatedHours');
    expect(CONTENT_WEIGHT_SQL('ci')).not.toContain('durationMin');
  });

  it('v3 (ревью): шаги лидов — первое событие по всем людям, лимит в день, выигрыш только с проектом', async () => {
    const sqls: string[] = [];
    const ds = { query: jest.fn((sql: string) => { sqls.push(sql); return Promise.resolve([{ uid: 'u1', lead: 'l1', to: 'won', day: '2026-12-04', won_ok: false }]); }) } as any;
    const rows = await new GameDataService(ds).leadSteps(['u1'], '2026-12-01');
    expect(rows).toEqual([{ userId: 'u1', leadId: 'l1', to: 'won', day: '2026-12-04', wonOk: false }]);
    const sql = sqls[0];
    // DISTINCT ON — до фильтра по людям (в CTE firsts нет user_id = ANY)
    expect(sql.slice(0, sql.indexOf('mine AS'))).not.toContain('ANY($1');
    expect(sql).toContain('client_leads');
    expect(sql).toContain('"projectId" IS NOT NULL');
    expect(sql).toMatch(/n <= \d+/);
  });

  it('aiLight: нет журнала ai_usage — право всё равно считается', async () => {
    const ds = {
      query: jest.fn((sql: string) => (sql.includes('ai_usage')
        ? Promise.reject(new Error('relation "ai_usage" does not exist'))
        : Promise.resolve([{ id: 'u1', role: 'smm_specialist', secondaryRole: null, extraPermissions: null, deniedPermissions: ['ai.chat'] },
          { id: 'u2', role: 'developer', secondaryRole: null, extraPermissions: null, deniedPermissions: null }]))),
    } as any;
    const res = await new GameDataService(ds).aiLight(['u1', 'u2']);
    expect(res.u1).toEqual({ allowed: false, lastUsedAt: null, usedLast7: false });
    expect(res.u2).toEqual({ allowed: true, lastUsedAt: null, usedLast7: false });
  });
});
