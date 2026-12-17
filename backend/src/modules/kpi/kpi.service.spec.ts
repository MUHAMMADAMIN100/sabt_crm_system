import { ACTIVE_DAYS_SQL, ADS_KPI_FROM, ADS_REPORT_SQL, CONTENT_ON_TIME_SQL, KpiService } from './kpi.service';
import { closedOnTimeSql, NOT_CONTENT_PLAN_COPY_SQL } from '../tasks/task-ontime.sql';

/** «Один KPI» (15.11.2026, SALES_SPEC §6): у менеджера продаж /kpi/user —
 *  те же 5 метрик и тот же общий процент, что /clients/kpi. */

const salesKpi = (over: Record<string, any> = {}) => ({
  periodFrom: '', periodTo: '', overallPercent: 37, restDay: false, workDays: 10,
  items: [
    { key: 'funnel_progress', label: 'Продвижения по воронке', target: 200, value: 50, percent: 25, done: false },
    { key: 'new_companies', label: 'Новые компании в базе', target: 150, value: 60, percent: 40, done: false },
    { key: 'cold_calls', label: 'Звонки', target: 200, value: 100, percent: 50, done: false },
    { key: 'personal_emails', label: 'Персональные письма', target: 100, value: 30, percent: 30, done: false },
    { key: 'meetings', label: 'Встречи / созвоны', target: 20, value: 8, percent: 40, done: false },
  ],
  ...over,
});

function make(user: Record<string, any>, kpi: any = salesKpi()) {
  const svc: any = Object.create(KpiService.prototype);
  svc.logger = { warn: jest.fn(), log: jest.fn() };
  const manager = { query: jest.fn(async () => []) };
  const repo = (extra: Record<string, any> = {}) => ({
    manager, find: jest.fn(async () => []), findOne: jest.fn(async () => null), ...extra,
  });
  svc.userRepo = repo({ find: jest.fn(async () => [user]) });
  for (const k of ['employeeRepo', 'taskRepo', 'sessionRepo', 'storyRepo', 'projectRepo', 'leadRepo', 'activityRepo']) svc[k] = repo();
  svc.clientsService = { kpi: jest.fn(async () => kpi) };
  // any: clientsService у сервиса приватный, а тесту нужен его мок.
  return svc;
}

describe('KpiService — KPI менеджера продаж', () => {
  it('основная роль МП: только 5 метрик продаж и общий процент из /clients/kpi', async () => {
    const svc = make({ id: 'u1', role: 'sales_manager_dev', secondaryRole: null });
    const k = await svc.computeUserKpi('u1', '2026-11-01', '2026-11-30');
    expect(svc.clientsService.kpi).toHaveBeenCalledWith('u1', 'development', '2026-11-01', '2026-11-30');
    expect(k!.items.map(i => i.key)).toEqual([
      'sales_funnel_progress', 'sales_new_companies', 'sales_cold_calls', 'sales_personal_emails', 'sales_meetings',
    ]);
    expect(k!.overallPercent).toBe(37);
    expect(k!.noData).toBe(false);
  });

  it('МП второй ролью тоже считается менеджером продаж (направление — по второй роли)', async () => {
    const svc = make({ id: 'u2', role: 'smm_specialist', secondaryRole: 'sales_manager_smm' });
    const k = await svc.computeUserKpi('u2', '2026-11-01', '2026-11-30');
    expect(svc.clientsService.kpi).toHaveBeenCalledWith('u2', 'smm', '2026-11-01', '2026-11-30');
    expect(k!.items).toHaveLength(5);
    expect(k!.items.some(i => i.key === 'content_on_time' || i.key === 'deadline_rate')).toBe(false);
    expect(k!.overallPercent).toBe(37);
  });

  it('выходной (нет рабочих дней) — оценки нет, как в /clients/kpi', async () => {
    const svc = make({ id: 'u1', role: 'sales_manager_smm' }, salesKpi({ restDay: true, workDays: 0, overallPercent: 0 }));
    const k = await svc.computeUserKpi('u1', '2026-11-15', '2026-11-15');
    expect(k!.items).toEqual([]);
    expect(k!.noData).toBe(true);
    expect(k!.overallPercent).toBe(0);
  });

  it('не МП — KPI продаж не спрашиваем', async () => {
    const svc = make({ id: 'd', role: 'developer', secondaryRole: null });
    await svc.computeUserKpi('d', '2026-11-01', '2026-11-30');
    expect(svc.clientsService.kpi).not.toHaveBeenCalled();
  });
});

/** 27.11.2026: агрегации считаются только тем, кто их читает. Результат KPI
 *  прежний — меняется лишь число запросов (профиль считает KPI за 7 месяцев). */
describe('KpiService — запросы только по нужным метрикам', () => {
  // Все репозитории мока делят один manager — здесь видны все сырые запросы.
  const sqlOf = (svc: any): string[] => svc.taskRepo.manager.query.mock.calls.map((c: any[]) => String(c[0]));

  it('менеджеру продаж общие агрегации не считаются вовсе', async () => {
    const svc = make({ id: 'u1', role: 'sales_manager_dev', secondaryRole: null });
    const k = await svc.computeUserKpi('u1', '2026-11-01', '2026-11-30');
    expect(sqlOf(svc)).toEqual([]);
    expect(k!.items).toHaveLength(5);
  });

  it('разработчику — активные дни и задачи в срок, без публикаций', async () => {
    const svc = make({ id: 'd', role: 'developer', secondaryRole: null });
    await svc.computeUserKpi('d', '2026-11-01', '2026-11-30');
    const sql = sqlOf(svc);
    expect(sql).toContain(ACTIVE_DAYS_SQL);
    expect(sql.some(s => s.includes('FROM tasks t'))).toBe(true);
    expect(sql).not.toContain(CONTENT_ON_TIME_SQL);
    expect(sql).not.toContain(ADS_REPORT_SQL);
  });

  it('SMM-специалисту — публикации и задачи в срок, без активных дней', async () => {
    const svc = make({ id: 's', role: 'smm_specialist', secondaryRole: null });
    await svc.computeUserKpi('s', '2026-11-01', '2026-11-30');
    const sql = sqlOf(svc);
    expect(sql).toContain(CONTENT_ON_TIME_SQL);
    expect(sql.some(s => s.includes('FROM tasks t'))).toBe(true);
    expect(sql).not.toContain(ACTIVE_DAYS_SQL);
    expect(sql).toContain(ADS_REPORT_SQL);
  });
});

/** Решения владельца 16.12.2026 (заявки Навруза): публикации проекта на
 *  время паузы в KPI не считаются; реклама — пункт «Отчёт по рекламе в срок»,
 *  как KPI SMM и без денег. */
describe('KpiService — пауза и реклама', () => {
  it('публикации в срок не считают дни паузы проекта', () => {
    expect(CONTENT_ON_TIME_SQL).toContain(`p."smmData"->'pauses'`);
    expect(CONTENT_ON_TIME_SQL).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM jsonb_array_elements/);
  });

  // Решение владельца 17.12.2026: несданная публикация на сегодня ждёт конца
  // дня — в 00:30 KPI Навруза падал с 87 до 79 % из-за 16 сегодняшних карточек.
  // То же для задач и сторис (решение владельца 17.12.2026).
  it('задачи в срок: срок сегодня — только сданные, «сегодня» — день по Душанбе', async () => {
    const svc = make({ id: 'd', role: 'developer', secondaryRole: null });
    await svc.computeUserKpi('d', '2026-12-01', '2026-12-31');
    const call = svc.taskRepo.manager.query.mock.calls.find((c: any[]) => String(c[0]).includes('FROM tasks t') && String(c[0]).includes('WITH mine'));
    expect(call).toBeDefined();
    expect(String(call[0])).toContain(`(t.deadline AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Dushanbe')::date < $4::date`);
    expect(String(call[0])).not.toContain('t.deadline <= $4');
    expect(call[1][3]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('план сторис: сегодняшний проекто-день без историй в план не идёт', async () => {
    const svc = make({ id: 's', role: 'smm_specialist', secondaryRole: null });
    await svc.computeUserKpi('s', '2026-12-01', '2026-12-31');
    const call = svc.taskRepo.manager.query.mock.calls.find((c: any[]) => String(c[0]).includes('story_logs') && String(c[0]).includes('AS planned'));
    expect(call).toBeDefined();
    expect(String(call[0])).toContain('COALESCE(l.total, 0) = 0 AND g.day < $4::date');
    expect(call[1][3]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('публикации в срок: сегодняшнее — только сданное', () => {
    expect(CONTENT_ON_TIME_SQL).toContain(`ci."publishDate"::date < $4::date OR ci.status::text = 'published'`);
    expect(CONTENT_ON_TIME_SQL).not.toContain(`ci."publishDate"::date <= $4::date`);
  });

  it('реклама — без сумм, отчёт в течение 2 дней, с 16.12.2026', () => {
    expect(ADS_REPORT_SQL).not.toMatch(/budget|spent/);
    expect(ADS_REPORT_SQL).toContain(`a."endDate"::date + 2`);
    expect(ADS_KPI_FROM).toBe('2026-12-16');
  });

  it('SMM-специалист: отчёт по рекламе — отдельный пункт, входит в общий процент', async () => {
    const svc = make({ id: 's', role: 'smm_specialist', secondaryRole: null });
    svc.taskRepo.manager.query.mockImplementation(async (sql: string) => {
      if (sql === ADS_REPORT_SQL) return [{ uid: 's', planned: 2, earned: 1.4 }];
      if (sql === CONTENT_ON_TIME_SQL) return [{ uid: 's', planned: 10, earned: 10 }];
      return [];
    });
    const k = await svc.computeUserKpi('s', '2026-12-01', '2026-12-31');
    const ads = k!.items.find((i: any) => i.key === 'ads_report');
    expect(ads).toMatchObject({ label: 'Отчёт по рекламе в срок', target: 2, value: 1.4, percent: 70, done: false });
    expect(k!.overallPercent).toBe(85);
  });

  it('рекламы не было — пункта нет, процент не меняется', async () => {
    const svc = make({ id: 's', role: 'smm_specialist', secondaryRole: null });
    svc.taskRepo.manager.query.mockImplementation(async (sql: string) =>
      sql === CONTENT_ON_TIME_SQL ? [{ uid: 's', planned: 10, earned: 10 }] : []);
    const k = await svc.computeUserKpi('s', '2026-12-01', '2026-12-31');
    expect(k!.items.map((i: any) => i.key)).toEqual(['content_on_time']);
    expect(k!.overallPercent).toBe(100);
  });
});

/** Владелец 17.12.2026 («разберись с задачами в срок»): задачу без часа
 *  закрывали вечером в день срока — шла «с опозданием»; копии публикаций из
 *  контент-плана никто не закрывал — шли «не сдана». */
describe('KpiService — задачи в срок по дню, без копий плана', () => {
  it('расчёт: в срок — по дню срока, копии плана не считаются', async () => {
    const svc = make({ id: 'd', role: 'developer', secondaryRole: null });
    await svc.computeUserKpi('d', '2026-12-01', '2026-12-31');
    const call = svc.taskRepo.manager.query.mock.calls.find((c: any[]) => String(c[0]).includes('WITH mine'));
    expect(call).toBeDefined();
    expect(String(call[0])).toContain(`WHEN ${closedOnTimeSql('closed_at', 'deadline')} THEN 1.0`);
    expect(String(call[0])).not.toMatch(/WHEN closed_at <= deadline/);
    expect(String(call[0])).toContain(NOT_CONTENT_PLAN_COPY_SQL);
  });

  it('подробности: «в срок» берётся из SQL (по дню), копии плана отсеяны', async () => {
    const user = { id: 'd', role: 'developer', secondaryRole: null };
    const svc = make(user);
    svc.userRepo.findOne = jest.fn(async () => user);
    svc.taskRepo.manager.query.mockImplementation(async (sql: string) =>
      String(sql).includes('AS on_day')
        ? [
            // Срок 12:00, сдана в 20:00 того же дня — в срок.
            { id: 't1', title: 'Отчёт', deadline: new Date('2026-12-10T07:00:00Z'), status: 'done', closed_at: new Date('2026-12-10T15:00:00Z'), on_day: true },
            { id: 't2', title: 'Макет', deadline: new Date('2026-12-10T07:00:00Z'), status: 'done', closed_at: new Date('2026-12-11T05:00:00Z'), on_day: false },
            { id: 't3', title: 'Сайт', deadline: new Date('2026-12-10T07:00:00Z'), status: 'new', closed_at: null, on_day: null },
          ]
        : []);
    const rows = await svc.getMetricDetails('d', 'task_delivery', '2026-12-01', '2026-12-31');
    expect(rows.map((r: any) => r.subtitle)).toEqual(['в срок', 'с опозданием', 'не сдана']);
    const call = svc.taskRepo.manager.query.mock.calls.find((c: any[]) => String(c[0]).includes('AS on_day'));
    expect(String(call[0])).toContain(NOT_CONTENT_PLAN_COPY_SQL);
  });
});
