// «Игра» — сборка ответов без базы (04.12.2026): к какому бизнесу задача, внимание
// основателя, распределение людей, движение, опыт «сам себе», серия, срок задачи,
// приватность, проверка карты бизнесов.
import { DEFAULT_TOWNS } from './game-defaults';
import {
  allocationByUser, allocationItems, applyPersonPrivacy, attentionInputs, autoMatchProjects, buildTownIndex,
  deadlineAfterHours, energyFor, investedShareOf, milestoneOf, momentumInputs, normalizeStoredTowns, streakDays,
  townOfTask, validateWorldTowns, xpOfClosed, utilitiesOf, crmStatusOf, restartStartups, teamByRoles,
} from './game-views';
import { attentionOf } from './game.logic';
import type { Town } from './game.types';

const towns = (): Town[] => JSON.parse(JSON.stringify(DEFAULT_TOWNS)).map((t: Town) =>
  t.id === 'sabt' ? { ...t, crm: { projectIds: ['p-sabt'], directions: [] } }
    : t.id === 'cast' ? { ...t, crm: { projectIds: ['p-namo'], directions: [] } } : t);

describe('townOfTask', () => {
  const idx = buildTownIndex(towns());
  it('проект бизнеса — его город', () => {
    expect(townOfTask({ projectId: 'p-sabt', projectType: 'SMM', linkTown: null }, idx)).toBe('sabt');
  });
  it('WeBrand — по направлению проекта, если проект не отнесён к другим', () => {
    expect(townOfTask({ projectId: 'p-x', projectType: 'SMM', linkTown: null }, idx)).toBe('smm');
    expect(townOfTask({ projectId: 'p-y', projectType: 'Web сайт', linkTown: null }, idx)).toBe('dev');
  });
  it('закрепление в игре важнее проекта', () => {
    expect(townOfTask({ projectId: 'p-sabt', projectType: 'SMM', linkTown: 'samad' }, idx)).toBe('samad');
  });
  it('без проекта и закрепления — ни к какому', () => {
    expect(townOfTask({ projectId: null, projectType: null, linkTown: null }, idx)).toBeNull();
    expect(townOfTask({ projectId: 'p-z', projectType: 'Другое', linkTown: null }, idx)).toBeNull();
  });
});

describe('autoMatchProjects', () => {
  it('подбирает проекты по имени без учёта регистра, только пустым стартапам', () => {
    const base: Town[] = JSON.parse(JSON.stringify(DEFAULT_TOWNS));
    const r = autoMatchProjects(base, [
      { id: 'a', name: 'NAMO — маркетплейс' },
      { id: 'b', name: 'Сабт CRM' },
      { id: 'c', name: 'Samad застройщики' },
      { id: 'd', name: 'Кофейня (SMM)' },
      { id: 'e', name: 'Старый Sabt', archived: true },
    ]);
    expect(r.matched).toBe(3);
    expect(r.towns.find(t => t.id === 'cast')!.crm.projectIds).toEqual(['a']);
    expect(r.towns.find(t => t.id === 'sabt')!.crm.projectIds).toEqual(['b']);
    expect(r.towns.find(t => t.id === 'samad')!.crm.projectIds).toEqual(['c']);
    expect(r.towns.find(t => t.id === 'smm')!.crm.projectIds).toEqual([]);
  });
  it('если проекты уже выбраны — не трогает', () => {
    const r = autoMatchProjects(towns(), [{ id: 'z', name: 'Sabt 2' }]);
    expect(r.towns.find(t => t.id === 'sabt')!.crm.projectIds).toEqual(['p-sabt']);
  });
});

describe('распределение и вложения в проекты', () => {
  const idx = buildTownIndex(towns());
  const rows = [
    { uid: 'u1', taskId: 't1', projectId: 'p-x', projectType: 'SMM', linkTown: null, done: true },
    { uid: 'u1', taskId: 't2', projectId: 'p-x', projectType: 'SMM', linkTown: null, done: false },
    { uid: 'u1', taskId: 't3', projectId: 'p-sabt', projectType: null, linkTown: null, done: false },
    { uid: 'u1', taskId: 't4', projectId: null, projectType: null, linkTown: null, done: false },
    { uid: 'u1', taskId: 't4', projectId: null, projectType: null, linkTown: null, done: false },
  ];
  it('доли — проценты от всех задач недели человека, повтор пары не считается', () => {
    const a = allocationByUser(rows, idx);
    expect(a.u1.total).toBe(4);
    const items = allocationItems(a.u1, towns());
    expect(items.map(i => [i.townId, i.share, i.tasks])).toEqual([['smm', 50, 2], ['sabt', 25, 1]]);
  });
  it('сколько WeBrand отдаёт проектам — % задач не в WeBrand', () => {
    expect(investedShareOf(allocationByUser(rows, idx), idx)).toBe(25);
  });
});

describe('движение бизнеса', () => {
  it('складывает проекты бизнеса и считает дни без закрытых задач', () => {
    const idx = buildTownIndex(towns());
    const m = momentumInputs([
      { projectId: 'p-x', projectType: 'SMM', linkTown: null, doneWeek: 3, doneLastWeek: 1, lastDay: '2026-12-03' },
      { projectId: 'p-y', projectType: 'SMM', linkTown: null, doneWeek: 2, doneLastWeek: 2, lastDay: '2026-12-04' },
      { projectId: 'p-sabt', projectType: null, linkTown: null, doneWeek: 0, doneLastWeek: 0, lastDay: '2026-11-20' },
    ], idx, '2026-12-04');
    expect(m.smm).toEqual({ doneWeek: 5, doneLastWeek: 3, daysIdle: 0 });
    expect(m.sabt.daysIdle).toBe(14);
    expect(m.samad.daysIdle).toBeNull();
  });
});

describe('внимание основателя', () => {
  it('очки: задача 3, комментарий 1, встреча 3, приоритет 5; дни с последнего действия', () => {
    const t = towns();
    const idx = buildTownIndex(t);
    const rows = attentionInputs([
      { kind: 'task', projectId: 'p-x', projectType: 'SMM', linkTown: null, day: '2026-12-02' },
      { kind: 'comment', projectId: 'p-x', projectType: 'SMM', linkTown: null, day: '2026-12-03' },
      { kind: 'meeting', projectId: 'p-sabt', projectType: null, linkTown: null, day: '2026-12-01' },
      { kind: 'priority', projectId: 'p-sabt', projectType: null, linkTown: null, day: '2026-11-30' },
      { kind: 'task', projectId: 'p-namo', projectType: null, linkTown: null, day: '2026-11-10' },
    ], t, idx, '2026-11-30', '2026-12-06', '2026-12-04');
    const by = Object.fromEntries(rows.map(r => [r.townId, r]));
    expect(by.smm).toMatchObject({ points: 4, target: 30, daysSince: 1 });
    expect(by.sabt).toMatchObject({ points: 8, target: 15, daysSince: 3 });
    expect(by.cast).toMatchObject({ points: 0, daysSince: 24 });
    expect(by.samad.daysSince).toBeNull();
    const att = attentionOf(rows);
    expect(att.sabt.share).toBe(67);
    expect(att.samad.text).toBe('вы здесь ещё ничего не делали');
  });
});

describe('xpOfClosed — правило «сам себе» (решение владельца 04.12.2026)', () => {
  it('задача самому себе — не больше +5 и без кирпича', () => {
    const r = xpOfClosed([
      { deadlineDay: '2026-12-04', factDay: '2026-12-04', selfMade: false },
      { deadlineDay: '2026-12-05', factDay: '2026-12-03', selfMade: true },
      { deadlineDay: '2026-12-01', factDay: '2026-12-03', selfMade: true },
    ]);
    expect(r.xp).toBe(10 + 5 + 3);
    expect(r.bricks).toBe(1);
    expect(r.early).toBe(0);
    expect(r.onTimePct).toBe(67);
  });
  it('без срока — не считается', () => {
    expect(xpOfClosed([{ deadlineDay: null, factDay: '2026-12-04', selfMade: false }]).counted).toBe(0);
  });
});

describe('streakDays', () => {
  it('просрочку закрыли за 24 ч — день спасён, но только один раз в неделю', () => {
    const r = streakDays({ workdays: [1, 2, 3, 4, 5, 6], offDays: [] }, [
      { day: '2026-12-01', taskId: 'a', title: 'А', deadlineAt: '2026-12-01T13:00:00.000Z', closedAt: '2026-12-02T10:00:00.000Z' },
      { day: '2026-12-02', taskId: 'b', title: 'Б', deadlineAt: '2026-12-02T13:00:00.000Z', closedAt: '2026-12-03T10:00:00.000Z' },
    ], '2026-11-30', '2026-12-03');
    expect(r.days.map(d => [d.date, d.missed, d.rescued])).toEqual([
      ['2026-11-30', false, false], ['2026-12-01', true, true], ['2026-12-02', true, false], ['2026-12-03', false, false],
    ]);
    expect(r.lastRescueDay).toBe('2026-12-01');
  });
});

describe('deadlineAfterHours', () => {
  it('до 18:00 по Душанбе — считаем с сегодня, срок 18:00', () => {
    expect(deadlineAfterHours(new Date('2026-12-04T06:00:00Z'), 4).toISOString()).toBe('2026-12-04T13:00:00.000Z');
    expect(deadlineAfterHours(new Date('2026-12-04T06:00:00Z'), 16).toISOString()).toBe('2026-12-05T13:00:00.000Z');
    expect(deadlineAfterHours(new Date('2026-12-04T06:00:00Z'), 17).toISOString()).toBe('2026-12-06T13:00:00.000Z');
  });
  it('после 18:00 — с завтра', () => {
    expect(deadlineAfterHours(new Date('2026-12-04T14:00:00Z'), 2).toISOString()).toBe('2026-12-05T13:00:00.000Z');
  });
});

describe('energyFor', () => {
  it('очередь, переработка и разброс по бизнесам разряжают', () => {
    const open = Array.from({ length: 8 }, (_, i) => ({ deadlineDay: i < 2 ? '2026-12-01' : '2026-12-08', overdue: i < 2 }));
    const e = energyFor({ open, today: '2026-12-04', weekHours: 52, lateMonth: 0, businesses: 3, away: false, gender: 'f' })!;
    expect(e.level).toBe('low');
    expect(e.reasons.join(' | ')).toMatch(/8 задач на неделю/);
  });
  it('в отпуске — 100, даже без данных о задачах', () => {
    expect(energyFor({ open: null, today: '2026-12-04', weekHours: null, lateMonth: 0, businesses: 0, away: true, gender: 'm' })!.value).toBe(100);
  });
});

describe('applyPersonPrivacy (ТЗ §7)', () => {
  const base: any = { id: 'u1', name: 'Сабрина' };
  const hidden: any = { energy: { value: 50 }, crm: { status: 'working' }, salary: { toPay: 100 } };
  it('чужой человек для сотрудника — без энергии, статуса CRM и зарплаты', () => {
    const p = applyPersonPrivacy(base, hidden, { id: 'u2', founderView: false, payHidden: false });
    expect(p.energy).toBeNull();
    expect(p.crm).toBeNull();
    expect(p.salary).toBeNull();
  });
  it('себе — всё, но зарплата скрыта под «Войти как»', () => {
    expect(applyPersonPrivacy(base, hidden, { id: 'u1', founderView: false, payHidden: false }).salary).toEqual({ toPay: 100 });
    const imp = applyPersonPrivacy(base, hidden, { id: 'u1', founderView: false, payHidden: true });
    expect(imp.salary).toBeNull();
    expect(imp.energy).toEqual({ value: 50 });
  });
  it('основателю — всё', () => {
    const p = applyPersonPrivacy(base, hidden, { id: 'f1', founderView: true, payHidden: false });
    expect(p.salary).toEqual({ toPay: 100 });
    expect(p.crm).toEqual({ status: 'working' });
  });
});

describe('коммуналка и статус CRM', () => {
  it('нет права на ИИ — свет не считается; не пришёл в рабочий день — холодно', () => {
    const shift: any = { status: 'absent', workday: true, startedLabel: null, lateMin: null, excused: false, vacation: null };
    const u = utilitiesOf({ ai: { allowed: false, usedLast7: false }, tg: true, shift, weekHours: 10 });
    expect(u.ai).toBeNull();
    expect(u.shift).toBe(false);
    expect(u.summary).toBe('не хватает: тепло');
  });
  it('опоздание — текст с родом', () => {
    const s: any = { status: 'working', workday: true, startedLabel: '09:12', lateMin: 12, excused: false, vacation: null };
    expect(crmStatusOf(s, { late: 2, fined: 1, forgiven: 0 }, 80, 'f')!.statusText).toBe('пришла в 09:12, опоздала на 12 мин');
  });
});

describe('milestoneOf', () => {
  it('стартап — следующая стадия пути', () => {
    expect(milestoneOf({ kind: 'startup', stage: 'MVP', goal: '', buildings: [] })).toBe('Следующая стадия: «Пилоты» (сейчас «MVP»)');
  });
  it('WeBrand — цель и план месяца', () => {
    expect(milestoneOf({ kind: 'agency', stage: 'Бизнес', goal: 'Цель', buildings: [{ fact: 5, plan: 10 }] })).toBe('Цель — план месяца выполнен на 50%');
  });
});

describe('validateWorldTowns', () => {
  it('принимает карту по умолчанию, связь с CRM и id новых зданий', () => {
    const t = towns();
    t[0].buildings.push({ ...t[0].buildings[0], id: 'b' + Date.now().toString(36), source: { type: 'manual' } });
    t[0].crm = { projectIds: ['0b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b'], directions: ['smm'] };
    t[1].crm.projectIds = [];
    t[3].crm.projectIds = [];
    t[2].crm.projectIds = [];
    const clean = validateWorldTowns(t);
    expect(clean).toHaveLength(5);
    expect(clean[0].crm.projectIds).toHaveLength(1);
    expect(clean[0].attentionTarget).toBe(30);
  });
  it('факт здания из CRM обнуляется — его считает сервер; ручной — сохраняется', () => {
    const t = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions } }));
    t[0].buildings[0].fact = 999;
    t[0].buildings[2].fact = 7;
    const clean = validateWorldTowns(t);
    expect(clean[0].buildings[0].fact).toBe(0);
    expect(clean[0].buildings[2].fact).toBe(7);
  });
  it('неизвестный тип здания, лишние здания, чужая дорога — ошибка', () => {
    const bad = towns().map(x => ({ ...x, crm: { projectIds: [], directions: [] } }));
    (bad[0].buildings[0] as any).type = 'castle';
    expect(() => validateWorldTowns(bad)).toThrow();
    const many = towns().map(x => ({ ...x, crm: { projectIds: [], directions: [] } }));
    many[0].buildings = Array.from({ length: 31 }, (_, i) => ({ ...many[0].buildings[0], id: `x${i}` }));
    expect(() => validateWorldTowns(many)).toThrow();
    const road = towns().map(x => ({ ...x, crm: { projectIds: [], directions: [] } }));
    road[0].roads = [['a', 'zzz']];
    expect(() => validateWorldTowns(road)).toThrow();
    expect(() => validateWorldTowns({})).toThrow();
  });
});

describe('normalizeStoredTowns', () => {
  it('старая запись без crm и цели внимания получает значения по умолчанию', () => {
    const old = { towns: DEFAULT_TOWNS.map(t => { const { crm: _c, attentionTarget: _a, ...rest } = t; return rest; }) };
    const t = normalizeStoredTowns(old, []);
    expect(t.find(x => x.id === 'smm')!.crm.directions).toEqual(['smm']);
    expect(t.find(x => x.id === 'dev')!.attentionTarget).toBe(25);
  });
  it('пусто — карта по умолчанию', () => {
    expect(normalizeStoredTowns(null, DEFAULT_TOWNS)).toHaveLength(5);
  });
});

describe('свет первую неделю журнала ИИ (04.12.2026)', () => {
  it('до 11.12 — свет = право на ИИ; после — нужен запрос за 7 дней', () => {
    const spy = jest.spyOn(Date, 'now');
    spy.mockReturnValue(Date.parse('2026-12-05T10:00:00+05:00'));
    expect(utilitiesOf({ ai: { allowed: true, usedLast7: false }, tg: true, shift: null, weekHours: null }).ai).toBe(true);
    spy.mockReturnValue(Date.parse('2026-12-12T10:00:00+05:00'));
    expect(utilitiesOf({ ai: { allowed: true, usedLast7: false }, tg: true, shift: null, weekHours: null }).ai).toBe(false);
    spy.mockRestore();
  });
});


describe('стартапы с нуля и команда (04.12.2026)', () => {
  const U1 = '0b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b';
  const users = [
    { id: 'f1', role: 'founder', isFounder: true },
    { id: 'dev1', role: 'developer', isFounder: false },
    { id: 'pm1', role: 'smm_specialist', secondaryRole: 'pm_dev', isFounder: false },
    { id: 'prod1', role: 'producer', isFounder: false },
    { id: 'smm1', role: 'smm_specialist', isFounder: false },
  ];
  it('команда по ролям: основная или вторая роль, без основателя', () => {
    expect(teamByRoles('sabt', users)).toEqual(['dev1', 'pm1']);
    expect(teamByRoles('cast', users)).toEqual(['prod1']);
    expect(teamByRoles('smm', users)).toEqual([]);
  });
  it('шаги стартапов — простые примеры с нуля; проекты CRM, внимание и команда сохраняются', () => {
    const old = towns().map(t => (t.id === 'samad' ? { ...t, team: [U1], attentionTarget: 20 } : t));
    old.find(t => t.id === 'sabt')!.buildings[0].fact = 9;
    const out = restartStartups(old, users);
    const sabt = out.find(t => t.id === 'sabt')!;
    expect(sabt.stage).toBe('Идея');
    expect(sabt.buildings).toHaveLength(4);
    expect(sabt.buildings.every(b => b.fact === 0)).toBe(true);
    expect(sabt.crm.projectIds).toEqual(['p-sabt']);
    expect(sabt.team).toEqual(['dev1', 'pm1']);
    const samad = out.find(t => t.id === 'samad')!;
    expect(samad.team).toEqual([U1]);
    expect(samad.attentionTarget).toBe(20);
    expect(out.find(t => t.id === 'smm')).toEqual(old.find(t => t.id === 'smm'));
  });
  it('стартапа нет на карте — добавляется', () => {
    const out = restartStartups(towns().filter(t => t.id !== 'samad'), users);
    expect(out.map(t => t.id)).toEqual(['smm', 'dev', 'cast', 'sabt', 'samad']);
  });
  it('команда в карте: только id людей, без повторов; старые записи — пустая', () => {
    const t = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions } }));
    t[3].team = [U1, U1];
    expect(validateWorldTowns(t)[3].team).toEqual([U1]);
    t[3].team = ['не-id'];
    expect(() => validateWorldTowns(t)).toThrow();
    const stored = { towns: towns().map(x => { const c: any = { ...x }; delete c.team; return c; }) };
    expect(normalizeStoredTowns(stored, []).every(x => Array.isArray(x.team) && x.team.length === 0)).toBe(true);
  });
});
