import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { LeadBase, leadBaseOf, leadPageOf } from './client-lead.entity';
import { leadAgendaItems, leadLink } from './lead-agenda';
import { SAMAD_PERM, SamadCandidate, canUseSamad, samadOwnerCandidateError } from './samad-access';
import { GRANTABLE, hasGrant } from '../auth/permissions';
import { CLIENT_LEAD_BASE_DDL, ClientLeadBase1853000000000 } from '../../database/migrations/1853000000000-ClientLeadBase';
import { ClientLeadBaseSamad1854000000000 } from '../../database/migrations/1854000000000-ClientLeadBaseSamad';

// База клиентов Samad (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md). Владелец
// 19.12.2026: вторая база — клиенты-застройщики проекта Samad, копия «Базы
// клиентов» с нуля; доступ (право samad.clients) владелец включает сам.
// Таблица одна (client_leads.base); /clients — только WeBrand, база Samad —
// своими адресами; KPI продаж клиентам Samad не начисляется.

type Call = { sql: string; params: any[] };

const L1 = '0b0b0b0b-0000-4000-8000-000000000001';
const L2 = '0b0b0b0b-0000-4000-8000-000000000002';
const BOSS = '0c0c0c0c-0000-4000-8000-000000000001';      // основатель
const SAMAD_PM = '0c0c0c0c-0000-4000-8000-000000000002';   // pm_dev с правом samad.clients
const SAMAD_MP = '0c0c0c0c-0000-4000-8000-000000000003';   // МП СММ с правом samad.clients
const DESIGNER = '0c0c0c0c-0000-4000-8000-000000000004';  // без права
const ADMIN = '0c0c0c0c-0000-4000-8000-000000000005';     // админ без права
const DENIED = '0c0c0c0c-0000-4000-8000-000000000006';    // право выдано и отнято запретом
const GONE = '0c0c0c0c-0000-4000-8000-000000000007';      // право есть, но заблокирован

type Person = SamadCandidate & { name: string; role: string; avatar: string | null };
const person = (id: string, name: string, role: string, extra: string[] | null = null, patch: Partial<Person> = {}): Person => ({
  id, name, role, secondaryRole: null, isActive: true, isBlocked: false,
  extraPermissions: extra, deniedPermissions: null, avatar: null, ...patch,
});

const USERS: Record<string, Person> = {
  [BOSS]: person(BOSS, 'Основатель', 'founder'),
  [SAMAD_PM]: person(SAMAD_PM, 'Самад', 'pm_dev', [SAMAD_PERM], { avatar: '/a/samad.png' }),
  [SAMAD_MP]: person(SAMAD_MP, 'Алишер', 'sales_manager_smm', [SAMAD_PERM]),
  [DESIGNER]: person(DESIGNER, 'Фарид', 'video_editor'),
  [ADMIN]: person(ADMIN, 'Админ', 'admin'),
  [DENIED]: person(DENIED, 'Нигина', 'pm_dev', [SAMAD_PERM], { deniedPermissions: [SAMAD_PERM] }),
  [GONE]: person(GONE, 'Бывший', 'pm_dev', [SAMAD_PERM], { isBlocked: true }),
};

const pm = { id: SAMAD_PM, role: 'pm_dev', secondaryRole: null, name: 'Самад' };
const mp = { id: SAMAD_MP, role: 'sales_manager_smm', secondaryRole: null, name: 'Алишер' };
const boss = { id: BOSS, role: 'founder', secondaryRole: null, name: 'Основатель' };

function makeService(opts: { leads?: any[]; found?: any[]; respond?: (sql: string, params: any[]) => any } = {}) {
  const calls: Call[] = [];
  const respond = opts.respond ?? (() => []);
  const manager = {
    query: jest.fn(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      return respond(sql, params);
    }),
  };
  const queue = [...(opts.leads ?? [])];
  let last: any = null;
  const qb: any = {};
  for (const m of ['where', 'andWhere', 'leftJoin', 'leftJoinAndSelect', 'addSelect', 'select', 'groupBy',
    'orderBy', 'addOrderBy', 'limit', 'offset']) {
    qb[m] = jest.fn(() => qb);
  }
  qb.getOne = jest.fn(async () => (last ? { ...last } : null));
  qb.getMany = jest.fn(async () => []);
  qb.getManyAndCount = jest.fn(async () => [[], 0]);
  qb.getRawMany = jest.fn(async () => []);
  qb.getCount = jest.fn(async () => 0);
  qb.getRawOne = jest.fn(async () => ({ total: '0', forecast: '0' }));
  const repo: any = {
    manager,
    createQueryBuilder: jest.fn(() => qb),
    findOne: jest.fn(async () => {
      const l = queue.length ? queue.shift() : last;
      last = l;
      return l ? { ...l } : null;
    }),
    find: jest.fn(async () => opts.found ?? []),
    update: jest.fn(async () => ({ affected: 1 })),
    create: jest.fn((x: any) => ({ id: L1, ...x })),
    save: jest.fn(async (x: any) => { last = x; return x; }),
    delete: jest.fn(async () => ({ affected: 1 })),
    query: jest.fn(async () => []),
  };
  const userRepo: any = {
    findOne: jest.fn(async ({ where }: any) => USERS[where?.id] ?? null),
    find: jest.fn(async () => Object.values(USERS)),
  };
  const telegram: any = { appUrl: 'https://crm.test', sendToUser: jest.fn(async () => undefined) };
  const notifications: any = { create: jest.fn(async () => undefined) };
  const taskRepo: any = { delete: jest.fn(async () => undefined), findOne: jest.fn(), update: jest.fn(), create: jest.fn(), save: jest.fn() };
  const svc = new ClientsService(
    repo, taskRepo, { manager, createQueryBuilder: jest.fn(() => qb) } as any, userRepo, {} as any,
    { log: jest.fn() } as any, { broadcast: jest.fn() } as any, notifications, telegram,
  );
  const kpiWrites = () => calls.filter(c => /INSERT INTO (lead_actions|lead_progress)/.test(c.sql));
  const baseFilters = () => [...qb.where.mock.calls, ...qb.andWhere.mock.calls]
    .filter((c: any[]) => c[0] === 'c.base = :base')
    .map((c: any[]) => c[1]?.base);
  return { svc, calls, repo, qb, userRepo, telegram, notifications, taskRepo, kpiWrites, baseFilters };
}

const lead = (patch: Record<string, any> = {}) => ({
  id: L1, name: 'ЖК «Навруз»', ownerId: SAMAD_MP, status: 'new', direction: null, base: 'samad', lostReason: null,
  rejectionReason: null, nextContactAt: null, onHold: false, meetingResult: null, callType: null, ...patch,
});

// ─── Схема ─────────────────────────────────────────────────────────────

describe('миграция 1853 ClientLeadBase', () => {
  it('DDL безопасный: колонка с DEFAULT и индекс, всё IF NOT EXISTS', () => {
    expect(CLIENT_LEAD_BASE_DDL).toEqual([
      `ALTER TABLE client_leads ADD COLUMN IF NOT EXISTS base varchar(16) NOT NULL DEFAULT 'webrand'`,
      `CREATE INDEX IF NOT EXISTS idx_client_leads_base ON client_leads (base)`,
    ]);
    for (const sql of CLIENT_LEAD_BASE_DDL) expect(sql).not.toMatch(/\b(DROP|UPDATE|DELETE|TRUNCATE)\b/i);
  });

  it('up: таблицы ещё нет — ничего не делает; есть — выполняет DDL по порядку', async () => {
    const none = { hasTable: jest.fn(async () => false), query: jest.fn(async () => undefined) };
    await new ClientLeadBase1853000000000().up(none as any);
    expect(none.hasTable).toHaveBeenCalledWith('client_leads');
    expect(none.query).not.toHaveBeenCalled();

    const q = { hasTable: jest.fn(async () => true), query: jest.fn(async () => undefined) };
    await new ClientLeadBase1853000000000().up(q as any);
    expect(q.query.mock.calls.map((c: any[]) => c[0])).toEqual(CLIENT_LEAD_BASE_DDL);
  });

  it('down: только своё — индекс и колонка', async () => {
    const q = { query: jest.fn(async () => undefined) };
    await new ClientLeadBase1853000000000().down(q as any);
    expect(q.query.mock.calls.map((c: any[]) => c[0])).toEqual([
      'DROP INDEX IF EXISTS idx_client_leads_base',
      'ALTER TABLE IF EXISTS client_leads DROP COLUMN IF EXISTS base',
    ]);
  });

  it('миграция 1854 (19.12.2026): «База Sabt» → «База Samad» — клиенты и выданные права, без удаления', async () => {
    const q = { hasTable: jest.fn(async () => true), hasColumn: jest.fn(async () => true), query: jest.fn(async () => undefined) };
    await new ClientLeadBaseSamad1854000000000().up(q as any);
    const sqls: string[] = q.query.mock.calls.map((c: any[]) => c[0]);
    expect(sqls).toHaveLength(3);
    expect(sqls[0]).toBe(`UPDATE client_leads SET base = 'samad' WHERE base = 'sabt'`);
    expect(sqls[1]).toContain('UPDATE users SET "extraPermissions"');
    expect(sqls[2]).toContain('UPDATE users SET "deniedPermissions"');
    for (const s of sqls.slice(1)) {
      expect(s).toContain(`WHEN x = 'sabt.clients' THEN 'samad.clients'`);
      expect(s).toContain(`? 'sabt.clients'`);
    }
    for (const s of sqls) expect(s).not.toMatch(/\b(DROP|DELETE|TRUNCATE)\b/i);

    // Таблиц ещё нет — ничего не делает.
    const none = { hasTable: jest.fn(async () => false), hasColumn: jest.fn(async () => false), query: jest.fn(async () => undefined) };
    await new ClientLeadBaseSamad1854000000000().up(none as any);
    expect(none.query).not.toHaveBeenCalled();

    // Колонок прав ещё нет (чистая база: их добавляет AuthService после миграций) — только клиенты.
    const fresh = { hasTable: jest.fn(async () => true), hasColumn: jest.fn(async () => false), query: jest.fn(async () => undefined) };
    await new ClientLeadBaseSamad1854000000000().up(fresh as any);
    const freshSql: string[] = fresh.query.mock.calls.map((c: any[]) => c[0]);
    expect(freshSql).toEqual([`UPDATE client_leads SET base = 'samad' WHERE base = 'sabt'`]);

    // Назад — обратно в sabt.
    const d = { hasTable: jest.fn(async () => true), hasColumn: jest.fn(async () => true), query: jest.fn(async () => undefined) };
    await new ClientLeadBaseSamad1854000000000().down(d as any);
    const back: string[] = d.query.mock.calls.map((c: any[]) => c[0]);
    expect(back[0]).toBe(`UPDATE client_leads SET base = 'sabt' WHERE base = 'samad'`);
    expect(back[1]).toContain(`WHEN x = 'samad.clients' THEN 'sabt.clients'`);
  });

  it('сервис на старте выполняет тот же DDL (сервер не падает, если миграция отстала)', async () => {
    const t = makeService();
    await t.svc.onModuleInit();
    const sqls = t.calls.map(c => c.sql);
    for (const ddl of CLIENT_LEAD_BASE_DDL) expect(sqls).toContain(ddl);
    // Разовая догрузка ленты событий — только по клиентам WeBrand.
    const backfill = t.calls.filter(c => c.sql.includes('INSERT INTO lead_actions'));
    expect(backfill).toHaveLength(1);
    expect(backfill[0].sql).toContain(`c.base = 'webrand'`);
  });
});

describe('база лида и ссылки', () => {
  const cases: Array<[{ base?: string | null } | null, LeadBase, string]> = [
    [{ base: 'samad' }, 'samad', '/clients/samad'],
    [{ base: 'webrand' }, 'webrand', '/clients'],
    [{}, 'webrand', '/clients'],
    [null, 'webrand', '/clients'],
    [{ base: 'чужое' }, 'webrand', '/clients'],
  ];
  it.each(cases)('%j → %s, страница %s', (l, base, page) => {
    expect(leadBaseOf(l)).toBe(base);
    expect(leadPageOf(leadBaseOf(l))).toBe(page);
  });

  it('напоминания ответственному — для обеих баз, ссылка на свою базу', () => {
    expect(leadLink('L1')).toBe('/clients?id=L1');
    expect(leadLink('L1', 'webrand')).toBe('/clients?id=L1');
    expect(leadLink('L1', 'samad')).toBe('/clients/samad?id=L1');
    const at = new Date('2026-12-19T10:00:00Z');
    const items = leadAgendaItems([
      { ...lead({ id: 'S1', nextContactAt: at }), meetingTaskId: null, repeatCallAt: null },
      { ...lead({ id: 'W1', base: 'webrand', nextContactAt: at }), meetingTaskId: null, repeatCallAt: null },
    ] as any, new Set(), new Date('2026-12-18T19:00:00Z'), new Date('2026-12-19T18:59:59Z'));
    expect(items.map(i => [i.leadId, i.base])).toEqual([['S1', 'samad'], ['W1', 'webrand']]);
  });
});

// ─── Доступ ────────────────────────────────────────────────────────────

describe('право samad.clients', () => {
  it('в каталоге «Клиенты», нативно только у основателя', () => {
    expect(GRANTABLE[SAMAD_PERM]).toEqual({ label: 'База Samad — просмотр и работа', category: 'Клиенты', roles: ['founder'] });
  });

  const cases: Array<[string, SamadCandidate, boolean]> = [
    ['основатель', USERS[BOSS], true],
    ['основатель второй ролью', { ...USERS[DESIGNER], secondaryRole: 'founder' }, true],
    ['админ без права', USERS[ADMIN], false],
    ['админ с выданным правом', { ...USERS[ADMIN], extraPermissions: [SAMAD_PERM] }, true],
    ['сотрудник с правом', USERS[SAMAD_PM], true],
    ['сотрудник без права', USERS[DESIGNER], false],
    ['право выдано, но запрещено', USERS[DENIED], false],
  ];
  it.each(cases)('%s → %s', (_label, u, ok) => {
    expect(hasGrant({ ...u, deniedPermissions: u.deniedPermissions ?? null } as any, SAMAD_PERM)).toBe(ok);
    expect(canUseSamad(u)).toBe(ok);
  });
});

describe('ответственный в базе Samad', () => {
  const cases: Array<[string, SamadCandidate | null, string | null]> = [
    ['основатель', USERS[BOSS], null],
    ['сотрудник с правом (не продажник)', USERS[SAMAD_PM], null],
    ['МП с правом', USERS[SAMAD_MP], null],
    ['без права', USERS[DESIGNER], 'Ответственным в базе Samad может быть основатель или сотрудник с доступом к базе Samad'],
    ['админ без права', USERS[ADMIN], 'Ответственным в базе Samad может быть основатель или сотрудник с доступом к базе Samad'],
    ['право отнято запретом', USERS[DENIED], 'Ответственным в базе Samad может быть основатель или сотрудник с доступом к базе Samad'],
    ['заблокирован', USERS[GONE], 'Сотрудник неактивен или заблокирован'],
    ['неактивен', { ...USERS[SAMAD_PM], isActive: false }, 'Сотрудник неактивен или заблокирован'],
    ['не найден', null, 'Сотрудник не найден'],
  ];
  it.each(cases)('%s', (_label, c, err) => {
    expect(samadOwnerCandidateError(c)).toBe(err);
  });

  it('GET /samad-clients/owners: основатель и все с правом; без права, с запретом и заблокированные — нет', async () => {
    const t = makeService();
    const owners = await t.svc.samadOwners();
    expect(owners).toEqual([
      { id: BOSS, name: 'Основатель', avatar: null },
      { id: SAMAD_PM, name: 'Самад', avatar: '/a/samad.png' },
      { id: SAMAD_MP, name: 'Алишер', avatar: null },
    ]);
    const q = t.userRepo.find.mock.calls[0][0];
    expect(q.where).toEqual({ isActive: true, isBlocked: false });
    expect(q.select).toEqual(expect.arrayContaining(['extraPermissions', 'deniedPermissions']));
  });

  it('GET /samad-clients/settings: нормы есть, комиссий и менеджеров нет', async () => {
    const t = makeService();
    const s = await t.svc.samadSettings();
    expect(Object.keys(s.norms).sort()).toEqual(['development', 'smm']);
    expect(s.commission).toEqual({});
    expect(s.managers).toEqual([]);
  });
});

// ─── Списки: только своя база ──────────────────────────────────────────

describe('списки и счётчики — только своя база', () => {
  it('list: база Samad — фильтр base=samad, направления нет', async () => {
    const t = makeService();
    await t.svc.list({}, mp as any, 'smm' as any, 'samad');
    expect(t.baseFilters()).toEqual(['samad']);
    expect(t.qb.andWhere.mock.calls.some((c: any[]) => String(c[0]).includes(':dir'))).toBe(false);
  });

  it('list: по умолчанию — база WeBrand и направление менеджера', async () => {
    const t = makeService();
    await t.svc.list({}, mp as any, 'smm' as any);
    expect(t.baseFilters()).toEqual(['webrand']);
    expect(t.qb.andWhere).toHaveBeenCalledWith('(c.direction::text = :dir OR c.direction IS NULL)', { dir: 'smm' });
  });

  const boards: Array<[LeadBase | undefined, LeadBase]> = [['samad', 'samad'], ['webrand', 'webrand'], [undefined, 'webrand']];
  it.each(boards)('board(%s) → base=%s', async (base, expected) => {
    const t = makeService();
    await t.svc.board({}, boss as any, null, base);
    expect(t.baseFilters()).toEqual([expected]);
  });

  it('findAll: база из фильтра; без неё — WeBrand', async () => {
    const t = makeService();
    await t.svc.findAll({ base: 'samad' });
    await t.svc.findAll({});
    expect(t.baseFilters()).toEqual(['samad', 'webrand']);
  });

  it('stats: все четыре счётчика — по своей базе', async () => {
    const t = makeService();
    await t.svc.stats(undefined, 'samad');
    expect(t.baseFilters()).toEqual(['samad', 'samad', 'samad', 'samad']);
    const w = makeService();
    await w.svc.stats('smm' as any);
    expect(w.baseFilters()).toEqual(['webrand', 'webrand', 'webrand', 'webrand']);
  });

  it('findOne: ищем в своей базе; клиент другой базы — 404', async () => {
    const t = makeService();
    await expect(t.svc.findOne(L1, undefined, 'samad')).rejects.toBeInstanceOf(NotFoundException);
    expect(t.qb.where).toHaveBeenCalledWith('c.id = :id', { id: L1 });
    expect(t.baseFilters()).toEqual(['samad']);
    const w = makeService();
    await expect(w.svc.findOne(L1)).rejects.toBeInstanceOf(NotFoundException);
    expect(w.baseFilters()).toEqual(['webrand']);
  });
});

// ─── Создание ──────────────────────────────────────────────────────────

describe('создание клиента Samad', () => {
  it('base = samad, направления нет (даже если прислали), ответственный — сам; KPI не пишем', async () => {
    const t = makeService();
    await t.svc.createWithAuth(
      { name: 'ЖК «Навруз»', direction: 'smm', base: 'webrand', callType: 'cold' } as any, pm as any, { base: 'samad' },
    );
    const created = t.repo.create.mock.calls[0][0];
    expect(created.base).toBe('samad');
    expect(created.direction).toBeNull();
    expect(created.ownerId).toBe(SAMAD_PM);
    expect(t.kpiWrites()).toEqual([]);
    // Лента событий — есть (карточка клиента Samad — как у WeBrand).
    expect(t.calls.some(c => c.sql.includes('INSERT INTO lead_events'))).toBe(true);
  });

  it('база из тела запроса не берётся: без opts.base — WeBrand', async () => {
    const t = makeService();
    await t.svc.create({ name: 'Кафе', base: 'samad' } as any, BOSS, { id: BOSS });
    expect(t.repo.create.mock.calls[0][0].base).toBe('webrand');
  });

  it('дубли ищем только внутри своей базы (шестой параметр)', async () => {
    const t = makeService();
    await t.svc.createWithAuth({ name: 'ЖК «Навруз»', contactPhone: '900112233' } as any, pm as any, { base: 'samad' });
    const q = t.calls.find(c => c.sql.includes('regexp_replace') && c.sql.includes('FROM client_leads c'))!;
    expect(q.sql).toContain('AND c.base = $6');
    expect(q.params[5]).toBe('samad');
    expect(q.params[0]).toBeNull();
    const w = makeService();
    await w.svc.findDuplicates({ name: 'Кафе' });
    expect(w.calls[0].params[5]).toBe('webrand');
  });

  const owners: Array<[string, string | null | undefined, string | null]> = [
    ['не указан — себе', undefined, SAMAD_PM],
    ['без ответственного', null, null],
    ['основатель', BOSS, BOSS],
    ['коллега с правом', SAMAD_MP, SAMAD_MP],
  ];
  it.each(owners)('ответственный: %s', async (_label, asked, expected) => {
    const t = makeService();
    const dto: Record<string, any> = { name: 'ЖК' };
    if (asked !== undefined) dto.ownerId = asked;
    await t.svc.createWithAuth(dto as any, pm as any, { base: 'samad' });
    expect(t.repo.create.mock.calls[0][0].ownerId).toBe(expected);
  });

  it('ответственный без права, заблокированный или с запретом — 400, клиент не создаётся', async () => {
    for (const id of [DESIGNER, ADMIN, GONE, DENIED]) {
      const t = makeService();
      await expect(t.svc.createWithAuth({ name: 'ЖК', ownerId: id } as any, pm as any, { base: 'samad' }))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(t.repo.save).not.toHaveBeenCalled();
    }
  });
});

// ─── Правка, «Взять себе», «Позвонить», удаление ──────────────────────

describe('правка клиента Samad', () => {
  it('ищем в своей базе; клиент WeBrand по адресу Samad — 404', async () => {
    const t = makeService();
    await expect(t.svc.updateWithAuth(L1, { name: 'X' }, pm as any, 'samad')).rejects.toBeInstanceOf(NotFoundException);
    expect(t.repo.findOne).toHaveBeenCalledWith({ where: { id: L1, base: 'samad' } });
    const w = makeService();
    await expect(w.svc.updateWithAuth(L1, { name: 'X' }, boss as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(w.repo.findOne).toHaveBeenCalledWith({ where: { id: L1, base: 'webrand' } });
  });

  it('не uuid — 404 без запроса в базу', async () => {
    const t = makeService();
    await expect(t.svc.updateWithAuth('list', {}, pm as any, 'samad')).rejects.toBeInstanceOf(NotFoundException);
    expect(t.repo.findOne).not.toHaveBeenCalled();
  });

  it('любой с доступом правит чужого клиента; этап вперёд — без KPI; направление не меняется', async () => {
    const t = makeService({ leads: [lead({ ownerId: SAMAD_MP, status: 'new' }), lead({ ownerId: SAMAD_MP, status: 'meeting' })] });
    await t.svc.updateWithAuth(L1, { status: 'meeting', direction: 'smm' } as any, pm as any, 'samad');
    const patch = t.repo.update.mock.calls[0][1];
    expect(patch.status).toBe('meeting');
    expect(patch).not.toHaveProperty('direction');
    expect(t.kpiWrites()).toEqual([]);
    // Смена этапа — в ленте клиента.
    expect(t.calls.some(c => c.sql.includes('INSERT INTO lead_events') && c.params[2] === 'stage')).toBe(true);
  });

  it('то же в WeBrand даёт KPI «продвижение» (контроль заглушки)', async () => {
    const t = makeService({ leads: [lead({ base: 'webrand', direction: 'smm', status: 'new' }), lead({ base: 'webrand', direction: 'smm', status: 'meeting' })] });
    await t.svc.updateWithAuth(L1, { status: 'meeting' } as any, boss as any);
    expect(t.calls.some(c => c.sql.includes('INSERT INTO lead_progress'))).toBe(true);
  });

  it('base из тела запроса не меняется', async () => {
    const t = makeService({ leads: [lead(), lead()] });
    await t.svc.updateWithAuth(L1, { name: 'ЖК 2', base: 'webrand' } as any, pm as any, 'samad');
    expect(t.repo.update.mock.calls[0][1]).not.toHaveProperty('base');
  });

  const ownerChanges: Array<[string, string | null, boolean]> = [
    ['снять ответственного', null, true],
    ['основателю', BOSS, true],
    ['коллеге с правом', SAMAD_PM, true],
    ['сотруднику без права', DESIGNER, false],
    ['админу без права', ADMIN, false],
    ['заблокированному', GONE, false],
  ];
  it.each(ownerChanges)('смена ответственного: %s', async (_label, to, ok) => {
    const t = makeService({ leads: [lead({ ownerId: SAMAD_MP }), lead({ ownerId: to })] });
    const run = t.svc.updateWithAuth(L1, { ownerId: to } as any, mp as any, 'samad');
    if (ok) {
      await expect(run).resolves.toBeTruthy();
      expect(t.repo.update.mock.calls[0][1].ownerId).toBe(to);
    } else {
      await expect(run).rejects.toBeInstanceOf(BadRequestException);
      expect(t.repo.update).not.toHaveBeenCalled();
    }
  });
});

describe('«Взять себе» в базе Samad', () => {
  it('не продажник с доступом берёт клиента без ответственного; направление не ставится', async () => {
    const t = makeService({ leads: [lead({ ownerId: null })] });
    await t.svc.claim(L1, pm as any, 'samad');
    expect(t.repo.findOne.mock.calls[0][0]).toEqual({ where: { id: L1, base: 'samad' } });
    const [cond, patch] = t.repo.update.mock.calls[0];
    expect(cond.id).toBe(L1);
    expect(patch.ownerId).toBe(SAMAD_PM);
    expect(patch).not.toHaveProperty('direction');
  });

  it('в WeBrand тот же человек взять не может (правила продаж не тронуты)', async () => {
    const t = makeService({ leads: [lead({ ownerId: null, base: 'webrand', direction: 'smm' })] });
    await expect(t.svc.claim(L1, pm as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(t.repo.findOne.mock.calls[0][0]).toEqual({ where: { id: L1, base: 'webrand' } });
  });
});

describe('«Позвонить» в базе Samad', () => {
  const found = [
    lead({ id: L1, name: 'ЖК «Навруз»', ownerId: SAMAD_MP }),
    lead({ id: L2, name: 'ЖК «Сомон»', ownerId: SAMAD_PM }),
  ];

  it('ставит любой с доступом; только клиенты Samad; уведомление — со ссылкой на базу Samad, себе — нет', async () => {
    const t = makeService({ found });
    const res = await t.svc.setCallRequest([L1, L2], true, pm as any, 'samad');
    expect(res.updated).toBe(2);
    expect(t.repo.find.mock.calls[0][0].where.base).toBe('samad');
    expect(t.notifications.create).toHaveBeenCalledTimes(1);
    expect(t.notifications.create).toHaveBeenCalledWith(expect.objectContaining({
      userId: SAMAD_MP, link: '/clients/samad?callRequested=1',
    }));
    expect(t.telegram.sendToUser).toHaveBeenCalledTimes(1);
    expect(t.telegram.sendToUser.mock.calls[0][0]).toBe(SAMAD_MP);
    expect(t.telegram.sendToUser.mock.calls[0][1]).toContain('https://crm.test/clients/samad?callRequested=1');
  });

  it('в WeBrand ставить может только руководство; ссылка — /clients', async () => {
    const t = makeService({ found: [lead({ base: 'webrand', direction: 'smm', ownerId: SAMAD_MP })] });
    await expect(t.svc.setCallRequest([L1], true, pm as any)).rejects.toBeInstanceOf(ForbiddenException);
    const b = makeService({ found: [lead({ base: 'webrand', direction: 'smm', ownerId: SAMAD_MP })] });
    await b.svc.setCallRequest([L1], true, boss as any);
    expect(b.repo.find.mock.calls[0][0].where.base).toBe('webrand');
    expect(b.notifications.create).toHaveBeenCalledWith(expect.objectContaining({ link: '/clients?callRequested=1' }));
  });
});

describe('удаление клиента Samad', () => {
  it('любой с доступом удаляет чужого клиента своей базы', async () => {
    const t = makeService({ leads: [lead({ ownerId: SAMAD_MP })] });
    await expect(t.svc.removeWithAuth(L1, pm as any, 'samad')).resolves.toEqual({ message: 'Lead deleted' });
    expect(t.repo.findOne).toHaveBeenCalledWith({ where: { id: L1, base: 'samad' } });
    expect(t.repo.delete).toHaveBeenCalledWith(L1);
  });

  it('клиента другой базы нет — 404, ничего не удаляем', async () => {
    const t = makeService();
    await expect(t.svc.removeWithAuth(L1, pm as any, 'samad')).rejects.toBeInstanceOf(NotFoundException);
    expect(t.repo.delete).not.toHaveBeenCalled();
  });

  it('в WeBrand правила прежние: чужого лида МП удалить не может', async () => {
    const t = makeService({ leads: [lead({ base: 'webrand', direction: 'smm', ownerId: SAMAD_PM })] });
    await expect(t.svc.removeWithAuth(L1, mp as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(t.repo.findOne).toHaveBeenCalledWith({ where: { id: L1, base: 'webrand' } });
  });
});

describe('KPI менеджера — только клиенты WeBrand', () => {
  it('счётчики KPI из client_leads фильтруют base = webrand', async () => {
    const t = makeService();
    await t.svc.kpi(SAMAD_MP, 'smm' as any, '2026-12-01', '2026-12-19').catch(() => undefined);
    // «Новые компании» — построитель с фильтром базы.
    expect(t.qb.where).toHaveBeenCalledWith('c.ownerId = :oid', { oid: SAMAD_MP });
    expect(t.qb.andWhere).toHaveBeenCalledWith(`c.base = 'webrand'`);
  });
});
