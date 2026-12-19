import { NotFoundException } from '@nestjs/common';
import { SalesService } from './sales.service';
import { SalesAnalyticsService } from './sales-analytics.service';

// База Samad (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md §1 п.5–7): звонки,
// письма, встречи и комментарии по клиентам Samad — те же действия, что в
// «Продажах», но через /samad-clients/leads/:id/*; правил «свой лид / своё
// направление» там нет, KPI продаж не начисляется. /sales/* — только WeBrand.

const NOW = new Date('2026-12-19T10:00:00Z');
const LEAD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MP = { id: '11111111-1111-4111-8111-111111111111', name: 'Фарход', role: 'sales_manager_smm', secondaryRole: null };
const PM = { id: '22222222-2222-4222-8222-222222222222', name: 'Самад', role: 'pm_dev', secondaryRole: null };

function makeSales(lead: Record<string, unknown> | null) {
  const calls: Array<{ sql: string; params: any[] }> = [];
  const manager: any = {
    query: jest.fn(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      return sql.includes('RETURNING id, kind') ? [{ id: 'e1', data: { text: 'ok' }, createdAt: NOW }] : [];
    }),
  };
  manager.transaction = jest.fn(async (fn: (m: any) => Promise<any>) => fn(manager));
  const full = lead && {
    id: LEAD_ID, name: 'ЖК «Навруз»', status: 'new', ownerId: MP.id, direction: null,
    nextContactAt: null, meetingResult: null, repeatCallAt: null, callType: null, emailStatus: null,
    callRequested: false, handoffAt: null, handoffById: null, handoffData: null, projectId: null, ...lead,
  };
  const leadRepo: any = {
    manager,
    findOne: jest.fn(async (o: any) => (full
      ? (o?.relations ? { ...full, owner: { id: MP.id, name: MP.name } } : { ...full })
      : null)),
    update: jest.fn(async () => undefined),
    find: jest.fn(async () => []),
  };
  const userRepo: any = { findOne: jest.fn(async (o: any) => [MP, PM].find(u => u.id === o?.where?.id) ?? null), find: jest.fn(async () => []) };
  const taskRepo: any = { create: jest.fn((v: any) => v), save: jest.fn(async (v: any) => v), findOne: jest.fn(async () => null), update: jest.fn() };
  const clients: any = { updateWithAuth: jest.fn(async () => ({})), resyncMeetingTask: jest.fn(async () => undefined) };
  const svc = new SalesService(leadRepo, userRepo, taskRepo, clients, { create: jest.fn() } as any, { sendToUser: jest.fn() } as any, { broadcast: jest.fn() } as any);
  const kpi = () => calls.filter(c => c.sql.includes('INSERT INTO lead_actions'));
  const events = () => calls.filter(c => c.sql.includes('INSERT INTO lead_events'));
  return { svc, calls, leadRepo, clients, kpi, events };
}

beforeEach(() => { jest.useFakeTimers().setSystemTime(NOW); });
afterEach(() => { jest.useRealTimers(); });

describe('SalesService — действия по клиенту Samad', () => {
  it('ищем клиента в своей базе; не нашли — 404', async () => {
    const t = makeSales(null);
    await expect(t.svc.logCall(LEAD_ID, { result: 'reached' } as any, PM as any, 'samad')).rejects.toBeInstanceOf(NotFoundException);
    expect(t.leadRepo.findOne).toHaveBeenCalledWith({ where: { id: LEAD_ID, base: 'samad' } });
    const w = makeSales(null);
    await expect(w.svc.logCall(LEAD_ID, { result: 'reached' } as any, MP as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(w.leadRepo.findOne).toHaveBeenCalledWith({ where: { id: LEAD_ID, base: 'webrand' } });
  });

  it('звонок по чужому клиенту Samad — можно (не продажник); лента есть, KPI нет; этап — с base = samad', async () => {
    const t = makeSales({ base: 'samad', ownerId: MP.id });
    await t.svc.logCall(LEAD_ID, { result: 'reached', outcome: 'interested' } as any, PM as any, 'samad');
    expect(t.events()).toHaveLength(1);
    expect(t.kpi()).toEqual([]);
    expect(t.clients.updateWithAuth).toHaveBeenCalledWith(LEAD_ID, { status: 'waiting' }, PM, 'samad');
  });

  it('то же в WeBrand не продажнику по чужому лиду — 403 (правила продаж не тронуты)', async () => {
    const t = makeSales({ base: 'webrand', direction: 'smm', ownerId: MP.id });
    await expect(t.svc.logCall(LEAD_ID, { result: 'reached' } as any, PM as any)).rejects.toThrow('Это лид другого менеджера');
  });

  it('письмо и «встреча состоялась» по клиенту Samad — без KPI', async () => {
    const t = makeSales({ base: 'samad', nextContactAt: new Date('2026-12-19T05:00:00Z') });
    await t.svc.logEmail(LEAD_ID, {} as any, PM as any, 'samad');
    await t.svc.meetingResult(LEAD_ID, { held: true } as any, PM as any, 'samad');
    // «Встреча состоялась» двигает этап — тоже через ClientsService с базой Samad.
    expect(t.clients.updateWithAuth).toHaveBeenCalledWith(LEAD_ID, { status: 'meeting' }, PM, 'samad');
    expect(t.kpi()).toEqual([]);
    expect(t.events().length).toBeGreaterThan(0);
  });

  it('лента и комментарий клиента Samad — любому с доступом', async () => {
    const t = makeSales({ base: 'samad', ownerId: MP.id });
    await expect(t.svc.events(LEAD_ID, PM as any, 'samad')).resolves.toEqual([]);
    const c = await t.svc.addComment(LEAD_ID, { text: ' Позвонить в понедельник ' } as any, PM as any, 'samad');
    expect(c.user).toEqual({ id: PM.id, name: PM.name });
    expect(t.leadRepo.findOne.mock.calls.every((x: any[]) => x[0].where.base === 'samad')).toBe(true);
  });
});

describe('«Продажи» — только база WeBrand', () => {
  it('«Сегодня» продаж: только клиенты WeBrand', async () => {
    const t = makeSales({});
    await t.svc.agenda(MP as any);
    expect(t.leadRepo.find.mock.calls[0][0].where.base).toBe('webrand');
  });

  it('передача в работу (handoff) ищет лид только в WeBrand', async () => {
    const t = makeSales(null);
    await expect(t.svc.handoff(LEAD_ID, { direction: 'smm' } as any, MP as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(t.leadRepo.findOne).toHaveBeenCalledWith({ where: { id: LEAD_ID, base: 'webrand' } });
  });

  it('«Заявки от продаж» — только WeBrand', async () => {
    const t = makeSales({});
    await t.svc.handoffs({ id: 'f', role: 'founder', name: 'Основатель' } as any);
    const q = t.calls.find(c => c.sql.includes('FROM client_leads c'))!;
    expect(q.sql).toContain(`c.base = 'webrand'`);
  });

  it('связать с проектом можно только лид WeBrand', async () => {
    const t = makeSales(null);
    await expect(t.svc.linkProject(LEAD_ID, { projectId: 'p1' } as any, { id: 'f', role: 'founder', name: 'Основатель' } as any))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(t.leadRepo.findOne).toHaveBeenCalledWith({ where: { id: LEAD_ID, base: 'webrand' } });
  });

  it('аналитика продаж: каждый запрос к client_leads — с base = webrand', async () => {
    const calls: Array<{ sql: string; params: any[] }> = [];
    const manager = { query: jest.fn(async (sql: string, params: any[] = []) => { calls.push({ sql, params }); return []; }) };
    const svc = new SalesAnalyticsService(
      { manager } as any, { find: jest.fn(async () => []) } as any, { find: jest.fn(async () => []) } as any,
      { kpi: jest.fn(async () => ({ overallPercent: 0, restDay: false })) } as any, { receivedOf: jest.fn(async () => 0) } as any,
    );
    await svc.analytics('2026-12-01', '2026-12-19');
    const leadQueries = calls.filter(c => c.sql.includes('FROM client_leads'));
    expect(leadQueries.length).toBeGreaterThanOrEqual(4);
    for (const q of leadQueries) expect(q.sql).toContain(`c.base = 'webrand'`);
  });
});
