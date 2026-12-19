import { CalendarService } from '../calendar/calendar.service';
import { DirectAiDistribution } from '../direct/ai/direct-ai.distribution';
import { GameDataService } from '../game/game-data.service';
import { GameStoreService } from '../game/game-store.service';
import { newLeads, wonDeals } from '../goals/goal-sources';
import { KpiService } from '../kpi/kpi.service';
import { SchemesService } from '../schemes/schemes.service';

// База Samad (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §1 п.5): клиенты Samad
// нигде не считаются как WeBrand — KPI продаж, «Игра», «Схемы бизнеса», цели
// «Компаса», ИИ-распределение «Директа». Встречи Samad в календаре видит
// ответственный и те, у кого есть доступ к базе Samad (§1 п.6).

const WEBRAND = `base = 'webrand'`;

/** Заглушка DataSource / менеджера: запоминает SQL, отвечает пусто. */
function sqlLog(answer: (sql: string) => unknown = () => []) {
  const sqls: string[] = [];
  const db = { query: jest.fn(async (sql: string) => { sqls.push(String(sql)); return answer(String(sql)); }) };
  return { db, sqls, leads: () => sqls.filter(s => s.includes('client_leads')) };
}

describe('KPI продаж: подробности «Новые компании» — только WeBrand', () => {
  it('построитель лидов получает c.base = webrand (и направление менеджера)', async () => {
    const where: string[] = [];
    const qb: any = {};
    for (const m of ['where', 'andWhere', 'orderBy']) qb[m] = jest.fn((sql: string) => { if (m !== 'orderBy') where.push(sql); return qb; });
    qb.getMany = jest.fn(async () => []);
    const svc: any = Object.create(KpiService.prototype);
    svc.logger = { warn: jest.fn(), log: jest.fn() };
    svc.userRepo = { findOne: jest.fn(async () => ({ id: 'u1', role: 'sales_manager_smm', secondaryRole: null })) };
    svc.leadRepo = { createQueryBuilder: jest.fn(() => qb), manager: { query: jest.fn(async () => []) } };
    await expect(svc.getMetricDetails('u1', 'new_companies', '2026-12-01', '2026-12-19')).resolves.toEqual([]);
    expect(where).toContain(`c.base = 'webrand'`);
    expect(where).toContain('(c.direction = :dir OR c.direction IS NULL)');
  });
});

describe('«Игра» — только клиенты WeBrand', () => {
  it('дома продажника (housesSales)', async () => {
    const t = sqlLog();
    await new GameDataService(t.db as any).housesSales('u1');
    expect(t.leads().length).toBeGreaterThan(0);
    for (const s of t.leads()) expect(s).toContain(`c.${WEBRAND}`);
  });

  it('шаги лидов (leadSteps): свои лиды — только WeBrand', async () => {
    const t = sqlLog();
    await new GameDataService(t.db as any).leadSteps(['u1'], '2026-12-01');
    expect(t.sqls[0]).toContain(`l.${WEBRAND}`);
  });

  it('шаг за сегодня (stepSignals): смена этапа клиента Samad — не шаг', async () => {
    const t = sqlLog();
    await new GameDataService(t.db as any).stepSignals('u1', '2026-12-19');
    const ev = t.sqls.find(s => s.includes('FROM lead_events e'))!;
    expect(ev).toContain(`NOT EXISTS (SELECT 1 FROM client_leads cs WHERE cs.id = e.lead_id AND cs.base <> 'webrand')`);
  });

  it('счёт домов (houseCounts): лиды в работе — только WeBrand', async () => {
    const t = sqlLog();
    await new GameStoreService(t.db as any).houseCounts(['u1'], '2026-12-01', '2026-12-31');
    expect(t.sqls[0]).toContain(`FROM client_leads c`);
    expect(t.sqls[0]).toContain(`c.${WEBRAND}`);
  });
});

describe('цели «Компаса» и «Схемы бизнеса» — только WeBrand', () => {
  const WIN = { from: '2026-12-01', to: '2026-12-19' };

  it('выигранные сделки: основной и запасной запрос', async () => {
    const t = sqlLog();
    await wonDeals(t.db as any, WIN);
    expect(t.sqls[0]).toContain(`c.${WEBRAND}`);
    // Без журнала вех — запасной путь, тоже только WeBrand.
    let first = true;
    const f = sqlLog(() => { if (first) { first = false; throw new Error('relation "lead_progress" does not exist'); } return [{ n: 0 }]; });
    await wonDeals(f.db as any, WIN);
    expect(f.sqls).toHaveLength(2);
    for (const s of f.sqls) expect(s).toContain(`c.${WEBRAND}`);
  });

  it('новые лиды', async () => {
    const t = sqlLog();
    await newLeads(t.db as any, WIN);
    expect(t.sqls[0]).toContain(`c.${WEBRAND}`);
  });

  it('«Схемы»: когорта, вехи и проигранные — каждый запрос к client_leads', async () => {
    const t = sqlLog();
    const svc = new SchemesService(t.db as any, undefined as any, { create: jest.fn() } as any, undefined as any);
    await (svc as any).leadRows('2026-01-01', '2026-12-31');
    expect(t.leads().length).toBeGreaterThanOrEqual(3);
    for (const s of t.leads()) expect(s).toContain(`c.${WEBRAND}`);
  });
});

describe('«Директ»: ИИ не цепляет клиентов Samad', () => {
  it('прошлые лиды клиента ищем только в WeBrand', async () => {
    const t = sqlLog();
    await new DirectAiDistribution(t.db as any).findLeads('+992 900 11 22 33', 'navruz_tj');
    expect(t.sqls[0]).toContain(`WHERE ${WEBRAND}`);
  });
});

describe('Календарь: встречи клиентов Samad', () => {
  function chain(rows: unknown[] = []) {
    const where: Array<{ sql: string; params?: any }> = [];
    const qb: any = {};
    for (const m of ['leftJoinAndSelect', 'leftJoin', 'addSelect']) qb[m] = jest.fn(() => qb);
    qb.where = jest.fn((sql: string, params?: any) => { where.push({ sql, params }); return qb; });
    qb.andWhere = jest.fn((sql: string, params?: any) => { where.push({ sql, params }); return qb; });
    qb.getMany = jest.fn(async () => rows);
    return { qb, where };
  }
  function make(leadRows: unknown[] = []) {
    const tasks = chain();
    const projects = chain();
    const leads = chain(leadRows);
    const svc: any = Object.create(CalendarService.prototype);
    svc.logger = { warn: jest.fn() };
    svc.taskRepo = { createQueryBuilder: jest.fn(() => tasks.qb), manager: { query: jest.fn(async () => []) } };
    svc.projectRepo = { createQueryBuilder: jest.fn(() => projects.qb) };
    svc.leadRepo = { createQueryBuilder: jest.fn(() => leads.qb) };
    svc.payments = { forManager: jest.fn(async () => []) };
    return { svc: svc as CalendarService, leads };
  }
  const SAMAD_CLAUSE = `(c.base = 'webrand' OR c.ownerId = :samadViewer)`;

  it('без доступа к базе Samad — чужие встречи и перезвоны Samad скрыты, свои видны', async () => {
    const { svc, leads } = make();
    await svc.getEvents('2026-12-01', '2026-12-31', undefined, undefined, undefined, 'u-1', 'admin', null, false);
    const clauses = leads.where.filter(w => w.sql === SAMAD_CLAUSE);
    expect(clauses).toHaveLength(2);
    for (const c of clauses) expect(c.params).toEqual({ samadViewer: 'u-1' });
  });

  it('с доступом — без этого условия', async () => {
    const { svc, leads } = make();
    await svc.getEvents('2026-12-01', '2026-12-31', undefined, undefined, undefined, 'u-1', 'founder', null, true);
    expect(leads.where.some(w => w.sql === SAMAD_CLAUSE)).toBe(false);
  });

  it('ответственный Samad не из продаж (pm_dev с правом) видит свои встречи и перезвоны Samad', async () => {
    const { svc, leads } = make();
    await svc.getEvents('2026-12-01', '2026-12-31', undefined, undefined, undefined, 'u-1', 'pm_dev', null, true);
    const own = leads.where.filter(w => w.sql === 'c.ownerId = :leadViewer');
    expect(own).toHaveLength(2);
    for (const w of own) expect(w.params).toEqual({ leadViewer: 'u-1' });
    expect(leads.where.filter(w => w.sql === `c.base = 'samad'`)).toHaveLength(2);
  });

  it('pm_dev без права и чужой календарь (employeeId) — встреч клиентов нет, как раньше', async () => {
    const none = make();
    await none.svc.getEvents('2026-12-01', '2026-12-31', undefined, undefined, undefined, 'u-1', 'pm_dev', null, false);
    expect(none.leads.where).toEqual([]);
    const other = make();
    await other.svc.getEvents('2026-12-01', '2026-12-31', 'u-2', undefined, undefined, 'u-1', 'pm_dev', null, true);
    expect(other.leads.where).toEqual([]);
  });

  it('событие встречи знает базу клиента и ведёт на страницу своей базы', async () => {
    const at = new Date('2026-12-20T06:00:00Z');
    const { svc } = make([
      { id: 'S1', name: 'ЖК «Навруз»', base: 'samad', nextContactAt: at, repeatCallAt: at, status: 'waiting', ownerId: 'u-1' },
      { id: 'W1', name: 'Кафе', base: 'webrand', nextContactAt: at, repeatCallAt: at, status: 'waiting', ownerId: 'u-1' },
    ]);
    const events: any[] = await svc.getEvents('2026-12-01', '2026-12-31', undefined, undefined, undefined, 'u-1', 'founder', null, true);
    const meeting = (id: string) => events.find(e => e.id === `client-meeting-${id}`);
    const call = (id: string) => events.find(e => e.id === `client-repeat-call-${id}`);
    expect([meeting('S1').clientBase, meeting('S1').link]).toEqual(['samad', '/clients/samad?id=S1']);
    expect([meeting('W1').clientBase, meeting('W1').link]).toEqual(['webrand', '/clients?id=W1']);
    expect([call('S1').clientBase, call('S1').link]).toEqual(['samad', '/clients/samad?id=S1']);
  });
});
