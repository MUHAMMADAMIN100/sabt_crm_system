// «Игра» — сборка ответов без базы (04.12.2026): к какому бизнесу задача, внимание
// основателя, распределение людей, движение, опыт «сам себе», серия, срок задачи,
// приватность, проверка карты бизнесов.
import { DEFAULT_TOWNS } from './game-defaults';
import {
  allocationByUser, allocationItems, applyPersonPrivacy, attentionInputs, autoMatchProjects, buildTownIndex,
  deadlineAfterHours, energyFor, investedShareOf, milestoneOf, momentumInputs, normalizeStoredTowns, streakDays,
  townOfTask, validateWorldTowns, xpOfClosed, utilitiesOf, crmStatusOf, restartStartups, teamByRoles,
  canDecideTown, canRequestTown, defaultMayor, factRequestView, isMoneyBuilding, projectTownsFor, seasonState, startupsV3,
  validateFactRequest, validateFactValue, withBuildingFact, mergeWorldSave,
  noMoneyTowns, noMoneyCitadel, validateRequestInput, personProps, utilitiesWithProps, validatePropsCatalog, activityOf,
  activityPublic, addStage, patchStage, deleteStage, roadOp, autoPlace, nextStageId, craftUnits, stepQuest, orderedBuildings,
  craftWeight, isMoneyUnit, eventCoins, normalizeCitadel, validateCitadelLevels,
} from './game-views';
import { COIN_POINTS, DEFAULT_CITADEL, DEFAULT_PROPS } from './game-defaults';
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
    // v3.1: монеты — только своя-не-себе задача в срок.
    expect(r.coins).toBe(1);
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
  const hidden: any = { energy: { value: 50 }, crm: { status: 'working' } };
  it('чужой человек для сотрудника — без энергии и статуса CRM; поля зарплаты нет вовсе', () => {
    const p = applyPersonPrivacy(base, hidden, { id: 'u2', founderView: false, payHidden: false });
    expect(p.energy).toBeNull();
    expect(p.crm).toBeNull();
    expect('salary' in p).toBe(false);
  });
  it('себе — энергия и статус; зарплаты нет (v3.1: поля нет в контракте)', () => {
    const own = applyPersonPrivacy(base, hidden, { id: 'u1', founderView: false, payHidden: false });
    expect('salary' in own).toBe(false);
    expect(own.energy).toEqual({ value: 50 });
  });
  it('основателю — энергия и статус CRM, но не зарплата', () => {
    const p = applyPersonPrivacy(base, hidden, { id: 'f1', founderView: true, payHidden: false });
    expect('salary' in p).toBe(false);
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
    // Шаги — из DEFAULT_TOWNS (с 05.12.2026 это v3: MVP уже есть = 1).
    expect(sabt.stage).toBe('MVP');
    expect(sabt.buildings).toHaveLength(4);
    expect(sabt.buildings.map(b => b.fact)).toEqual([1, 0, 0, 0]);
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

describe('стартапы v3 и мэр (05.12.2026)', () => {
  const SAMAD = '1b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b';
  const PM = '2b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b';
  const OWN = '3b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b';
  const people = [
    { id: 'f1', name: 'Мухаммад', role: 'founder', isFounder: true },
    { id: PM, name: 'Алишер Пулатов', role: 'pm_dev' },
    { id: SAMAD, name: 'Завков САМАД', role: 'developer' },
  ];

  it('мэр по умолчанию: слово имени «Самад» → первый pm_dev → null', () => {
    expect(defaultMayor(people)).toBe(SAMAD);
    expect(defaultMayor(people.filter(p => p.id !== SAMAD))).toBe(PM);
    expect(defaultMayor([people[0]])).toBeNull();
    // «Самадов» — не «Самад»: слово целиком.
    expect(defaultMayor([{ id: 'x', name: 'Самадов Тимур', role: 'developer' }])).toBeNull();
  });

  it('здания и дороги — новые; проекты CRM, команда, внимание и мэр — сохраняются', () => {
    const old = towns().map(t => (t.id === 'samad' ? { ...t, team: [OWN], attentionTarget: 20, mayorId: OWN } : t));
    old.find(t => t.id === 'cast')!.goal = 'Первая цель: 50 анкет в базе и 3 сделки с брендами';
    old.find(t => t.id === 'sabt')!.goal = 'Своя цель основателя';
    const out = startupsV3(old, people);
    const cast = out.find(t => t.id === 'cast')!;
    expect(cast.stage).toBe('Разработка');
    expect(cast.buildings[0].source.type).toBe('casting_base');
    expect(cast.crm.projectIds).toEqual(['p-namo']);
    expect(cast.mayorId).toBe(SAMAD);
    expect(cast.goal).not.toMatch(/50 анкет/);
    expect(out.find(t => t.id === 'sabt')!.goal).toBe('Своя цель основателя');
    const samad = out.find(t => t.id === 'samad')!;
    expect(samad.team).toEqual([OWN]);
    expect(samad.attentionTarget).toBe(20);
    expect(samad.mayorId).toBe(OWN);
    expect(samad.buildings.map(b => b.name)).not.toContain('Интервью с застройщиками');
    expect(samad.buildings[0]).toMatchObject({ name: 'Прототип', mode: 'level', fact: 1 });
    expect(out.find(t => t.id === 'smm')).toEqual(old.find(t => t.id === 'smm'));
    // Убранный основателем стартап не возвращается.
    expect(startupsV3(old.filter(t => t.id !== 'samad'), people).map(t => t.id)).toEqual(['smm', 'dev', 'cast', 'sabt']);
  });

  it('карта: mode count/level и mayorId uuid или null; старые записи — mayorId null', () => {
    const t = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions } }));
    t[2].mayorId = SAMAD;
    const ok = validateWorldTowns(t);
    expect(ok[2].mayorId).toBe(SAMAD);
    expect(ok[0].mayorId).toBeNull();
    expect(ok[2].buildings[1].mode).toBe('level');
    expect(ok[2].buildings[0].mode).toBeUndefined();
    expect(ok[2].buildings[0].source.type).toBe('casting_base');
    const bad1 = JSON.parse(JSON.stringify(t));
    bad1[2].mayorId = 'не-id';
    expect(() => validateWorldTowns(bad1)).toThrow();
    const bad2 = JSON.parse(JSON.stringify(t));
    bad2[2].buildings[1].mode = 'tower';
    expect(() => validateWorldTowns(bad2)).toThrow();
    const bad3 = JSON.parse(JSON.stringify(t));
    bad3[2].buildings[1].source = { type: 'won_deals' };
    expect(() => validateWorldTowns(bad3)).toThrow(/level/);
    const stored = { towns: towns().map(x => { const c: any = { ...x }; delete c.mayorId; return c; }) };
    expect(normalizeStoredTowns(stored, []).every(x => x.mayorId === null)).toBe(true);
  });
});

describe('сезон с нуля (05.12.2026)', () => {
  it('сундуки и украшения до даты начала не считаются', () => {
    const st = { chests: { '2026-11-20': true, '2026-12-01': true, '2026-12-06': true }, decorations: ['Фонарь', 'Клумба', 'Скамейка'], x: 1 };
    const s = seasonState(st, '2026-12-05');
    expect(s.chests).toEqual({ '2026-12-06': true });
    expect(s.decorations).toEqual(['Скамейка']);
    expect(s.x).toBe(1);
    expect(seasonState(st, '2026-11-01')).toBe(st);
    expect(seasonState({ chests: { '2026-11-01': true }, decorations: [] }, '2026-12-05').decorations).toEqual([]);
  });
});

describe('заявки «сделали результат» и цифра мэра (05.12.2026)', () => {
  const MAYOR = '4b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b';
  const DEV = '5b6f6c2e-6f5d-4e7a-9a0b-1c2d3e4f5a6b';
  const world = () => towns().map(t => (t.id === 'cast' ? { ...t, team: [DEV], mayorId: MAYOR } : t));
  const cast = () => world().find(t => t.id === 'cast')!;
  const b = (id: string) => cast().buildings.find(x => x.id === id)!;

  it('кто подаёт и кто решает', () => {
    expect(canRequestTown(cast(), DEV, false)).toBe(true);
    expect(canRequestTown(cast(), MAYOR, false)).toBe(true);
    expect(canRequestTown(cast(), 'other', false)).toBe(false);
    expect(canRequestTown(cast(), 'f1', true)).toBe(true);
    expect(canDecideTown(cast(), MAYOR, false)).toBe(true);
    expect(canDecideTown(cast(), DEV, false)).toBe(false);
    expect(canDecideTown({ mayorId: null }, DEV, false)).toBe(false);
    expect(canDecideTown({ mayorId: null }, 'f1', true)).toBe(true);
  });

  it('проверка заявки: CRM-источник — нет, дом-продукт — ровно 1, иначе 0 < delta ≤ 1e9, заметка ≤ 300', () => {
    expect(() => validateFactRequest(b('a'), 5, '')).toThrow(/CRM/);
    expect(validateFactRequest(b('b'), 1, '  новая страница ')).toEqual({ delta: 1, note: 'новая страница' });
    expect(() => validateFactRequest(b('b'), 2, '')).toThrow();
    expect(validateFactRequest(b('e'), 2500.55, undefined)).toEqual({ delta: 2500.6, note: '' });
    expect(() => validateFactRequest(b('e'), 0, '')).toThrow();
    expect(() => validateFactRequest(b('e'), 2e9, '')).toThrow();
    expect(() => validateFactRequest(b('e'), 10, 'x'.repeat(301))).toThrow(/300/);
    expect(validateFactValue(b('b'), 3.4)).toBe(3);
    expect(() => validateFactValue(b('a'), 3)).toThrow(/CRM/);
    expect(() => validateFactValue(b('e'), -1)).toThrow();
  });

  it('цифра в сохранённой карте: прибавить и вписать — копия, без мутаций', () => {
    const stored = { towns: world(), season1At: '2026-12-05' };
    const next = withBuildingFact(stored, 'cast', 'e', { add: 1500 })!;
    expect(next.towns.find((t: Town) => t.id === 'cast').buildings.find((x: any) => x.id === 'e').fact).toBe(1500);
    expect(next.season1At).toBe('2026-12-05');
    expect(stored.towns.find(t => t.id === 'cast')!.buildings.find(x => x.id === 'e')!.fact).toBe(0);
    const again = withBuildingFact(next, 'cast', 'e', { add: 500 })!;
    expect(again.towns.find((t: Town) => t.id === 'cast').buildings.find((x: any) => x.id === 'e').fact).toBe(2000);
    expect(withBuildingFact(next, 'cast', 'e', { set: 7 })!.towns.find((t: Town) => t.id === 'cast').buildings.find((x: any) => x.id === 'e').fact).toBe(7);
    expect(withBuildingFact(stored, 'cast', 'zz', { add: 1 })).toBeNull();
    expect(withBuildingFact(null, 'cast', 'e', { add: 1 })).toBeNull();
    // v3 (ревью): цифра поднимает версию только своего города — черновик со старой цифрой получит 409
    const revOf = (w: any, id: string) => w.towns.find((t: Town) => t.id === id).rev || 0;
    expect(revOf(again, 'cast')).toBe(revOf(stored, 'cast') + 2);
    expect(revOf(again, 'smm')).toBe(revOf(stored, 'smm'));
  });

  it('бизнес-стройки v3: команда и мэр видят все здания (денег нет), canEdit — мэру', () => {
    const names = new Map([[MAYOR, 'Самад']]);
    const dev = projectTownsFor(DEV, world(), false, names);
    expect(dev.map(t => t.townId)).toEqual(['cast']);
    expect(dev[0]).toMatchObject({ isMayor: false, mayorName: 'Самад', stage: 'Разработка', canEdit: false });
    expect(dev[0].buildings.map(x => x.name)).toEqual(['База лиц', 'Сайт', 'Телеграм-бот', 'Телеграм-канал', 'Платящие клиенты']);
    expect(dev[0].buildings[4]).toMatchObject({ unit: 'клиентов', plan: 3, source: 'manual' });
    expect(dev[0].buildings[1]).toMatchObject({ mode: 'level', source: 'manual' });
    expect(dev[0].buildings[0]).toMatchObject({ mode: 'count', source: 'casting_base' });
    const mayor = projectTownsFor(MAYOR, world(), false, names);
    expect(mayor[0]).toMatchObject({ isMayor: true, canEdit: true });
    expect(mayor[0].buildings.some(x => isMoneyBuilding({ source: { type: x.source }, unit: x.unit }))).toBe(false);
    // старое денежное здание до разовой правки не показывается никому
    const old = world().map(t => (t.id === 'cast' ? { ...t, buildings: [...t.buildings, { ...t.buildings[4], id: 'z', unit: 'с.', plan: 10000 }] } : t));
    expect(projectTownsFor(MAYOR, old, true, names)[0].buildings.map(x => x.id)).not.toContain('z');
    expect(projectTownsFor('nobody', world(), false, names)).toEqual([]);
  });

  it('заявка для экрана: названия из карты, имя — без фамилии', () => {
    const v = factRequestView({
      id: 'r1', townId: 'cast', buildingId: 'b', userId: DEV, userName: 'Бобоев Мухаммад', delta: 1, note: '', status: 'pending',
      createdAt: '2026-12-05T06:00:00.000Z', decidedAt: null, decidedByName: null, reason: null,
    }, world());
    expect(v).toMatchObject({ townName: 'Namo', buildingName: 'Сайт', unit: 'улучшений', userName: 'Мухаммад', status: 'pending' });
    expect(factRequestView({ ...v, userName: null, townId: 'gone' } as any, world()).townName).toBe('gone');
  });
});

// ═══ v3 (05.12.2026, отзыв владельца) ═══════════════════════════════════

describe('v3: денег в игре нет (п.15)', () => {
  const legacy = (): Town[] => towns().map(t => {
    if (t.id === 'smm') {
      return { ...t, districts: [['Клиенты и деньги', 1, 2]], buildings: t.buildings.map(b => (b.id === 'i' ? { ...b, name: 'Оплата', unit: 'с.', plan: 0, source: { type: 'revenue', direction: 'smm' } } : b)) } as Town;
    }
    if (t.id === 'samad') return { ...t, buildings: t.buildings.map(b => (b.id === 'd' ? { ...b, name: 'Оплаты', unit: 'с.', plan: 10000, fact: 2500 } : b)) };
    if (t.id === 'sabt') return { ...t, buildings: [...t.buildings, { ...t.buildings[0], id: 'q', type: 'bank', name: 'Выручка', unit: '', mode: undefined, source: { type: 'manual' } }] };
    return t;
  });

  it('разовая правка: «Оплата» с суммой → «Оплатили» штуками (CRM) или «Платящие клиенты» (вручную), без старых сумм', () => {
    const out = noMoneyTowns(legacy());
    const smm = out.find(t => t.id === 'smm')!;
    expect(smm.buildings.find(b => b.id === 'i')).toMatchObject({ name: 'Оплатили', unit: 'клиентов', plan: 11, fact: 0, source: { type: 'paid_clients', direction: 'smm' } });
    expect(smm.districts[0][0]).toBe('Клиенты');
    const samad = out.find(t => t.id === 'samad')!.buildings.find(b => b.id === 'd')!;
    expect(samad).toMatchObject({ name: 'Платящие клиенты', unit: 'клиентов', plan: 1, fact: 0, source: { type: 'manual' }, type: 'bank' });
    expect(out.find(t => t.id === 'sabt')!.buildings.find(b => b.id === 'q')).toMatchObject({ name: 'Платящие клиенты', plan: 5, unit: 'клиентов' });
    // идемпотентно и не трогает обычные здания
    expect(noMoneyTowns(out)).toEqual(out);
    expect(out.find(t => t.id === 'smm')!.buildings.find(b => b.id === 'a')).toEqual(towns()[0].buildings[0]);
    expect(JSON.stringify(out)).not.toMatch(/\d\s?(с\.|сомони)/);
  });

  it('карта по умолчанию уже без денег; валидатор отклоняет revenue и денежные единицы', () => {
    expect(JSON.stringify(DEFAULT_TOWNS)).not.toMatch(/'revenue'|"revenue"|"с\."|сомони/);
    const rev = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions } }));
    (rev[0].buildings[0] as any).source = { type: 'revenue', direction: 'smm' };
    expect(() => validateWorldTowns(rev)).toThrow(/нет денег/);
    for (const unit of ['с.', 'сомони', '$', 'руб', 'USD']) {
      const m = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions } }));
      m[2].buildings[0].unit = unit;
      expect(() => validateWorldTowns(m)).toThrow(/нет денег/);
    }
    expect(isMoneyUnit('клиентов')).toBe(false);
    expect(isMoneyUnit('сом.')).toBe(true);
  });

  it('Цитадель v3.1: старые уровни (золото в сомони, кирпичи, кристаллы) → только монеты команды; счёта фонда нет', () => {
    const legacy = [0, 1, 2, 3, 4].map(i => ({
      ...DEFAULT_CITADEL.levels[i], need: { gold: [0, 45000, 72000, 108000, 180000][i], bricks: 600 * i, crystals: 8 * i } as any,
    }));
    const old = { ...DEFAULT_CITADEL, accountId: 'acc1', need: 180000, levels: legacy };
    const c = noMoneyCitadel(old);
    expect(c.accountId).toBeNull();
    expect(c.need).toBe(0);
    expect(c.levels.map(l => l.need)).toEqual([0, 1000, 3000, 6000, 10000].map(coins => ({ coins })));
    expect(noMoneyCitadel(c)).toEqual(c);
    expect(JSON.stringify(c)).not.toMatch(/gold|bricks|crystals/);
    // Сохранённые настройки без coins → монеты по уровню по умолчанию; свои coins основателя — как есть.
    const n = normalizeCitadel({ level: 2, levels: [{ ...legacy[0] }, { ...legacy[1], need: { coins: 777 } }, { ...legacy[2] }] }, DEFAULT_CITADEL);
    expect(n.levels.map(l => l.need.coins)).toEqual([0, 777, 3000]);
    expect(DEFAULT_CITADEL.levels.map(l => l.need.coins)).toEqual([0, 1000, 3000, 6000, 10000]);
  });

  it('v3.1: уровни Цитадели от основателя — только монеты (gold / bricks / crystals не сохраняются)', () => {
    const lv = validateCitadelLevels([
      { level: 1, name: 'Котлован', need: { coins: 0 }, unlocks: 'Клан' },
      { level: 2, name: 'Фундамент', need: { coins: 1200, gold: 45000, bricks: 600 }, unlocks: 'Фонари' },
    ]);
    expect(lv.map(l => l.need)).toEqual([{ coins: 0 }, { coins: 1200 }]);
    expect(() => validateCitadelLevels([{ level: 1, name: 'А', need: { coins: -1 }, unlocks: '' }, { level: 2, name: 'Б', need: {}, unlocks: '' }])).toThrow();
  });

  it('v3.1: строителей нет — старые «что открывает» со строителями и деньгами → по умолчанию; employeeBuilders не хранится', () => {
    const saved = DEFAULT_CITADEL.levels.map(l => ({ ...l }));
    saved[2] = { ...saved[2], unlocks: 'Квартал «Студия» в каждом городе, у сотрудников 3 строителя вместо 2', employeeBuilders: 3 };
    saved[3] = { ...saved[3], unlocks: 'Премия 500 с. каждому' };
    saved.push({ level: 6, name: 'Шпиль', need: { coins: 15000 }, task: null, unlocks: 'Свой свет, 4 строителя' } as any);
    const n = normalizeCitadel({ level: 3, levels: saved }, DEFAULT_CITADEL);
    expect(n.levels[2].unlocks).toBe('Квартал «Студия» в каждом городе');
    expect(n.levels[3].unlocks).toBe(DEFAULT_CITADEL.levels[3].unlocks);
    expect(n.levels[5].unlocks).toBe('Свой свет');
    expect(n.levels[1].unlocks).toBe(DEFAULT_CITADEL.levels[1].unlocks);
    expect(JSON.stringify(n)).not.toMatch(/строител|employeeBuilders/);
    const lv = validateCitadelLevels([
      { level: 1, name: 'А', need: { coins: 0 }, unlocks: 'Клан', employeeBuilders: 3 },
      { level: 2, name: 'Б', need: { coins: 10 }, unlocks: 'Фонари' },
    ]);
    expect(lv.some(l => 'employeeBuilders' in l)).toBe(false);
  });

  it('v3.1: монеты за события — только результат в срок', () => {
    expect(eventCoins({ kind: 'chest', amount: 20 })).toBe(COIN_POINTS.chest);
    expect(eventCoins({ kind: 'result', amount: 10, sub: 'result' })).toBe(COIN_POINTS.result);
    expect(eventCoins({ kind: 'result', amount: 5, sub: 'idea' })).toBe(0);
    expect(eventCoins({ kind: 'result', amount: 5, sub: 'learning' })).toBe(0);
    expect(eventCoins({ kind: 'goal', amount: 30 })).toBe(COIN_POINTS.goal);
    expect(eventCoins({ kind: 'goal', amount: 0 })).toBe(0);
    expect(eventCoins({ kind: 'craft', amount: 30, stage: '3' })).toBe(COIN_POINTS.devStage);
    expect(eventCoins({ kind: 'craft', amount: 100, stage: 6 })).toBe(COIN_POINTS.devDone);
    expect(eventCoins({ kind: 'craft', amount: 0, stage: 3 })).toBe(0);
    expect(eventCoins({ kind: 'dev_checkin', amount: 5 })).toBe(COIN_POINTS.goalCheckin);
    expect(eventCoins({ kind: 'dev_done', amount: 50 })).toBe(COIN_POINTS.goalDone);
    expect(COIN_POINTS.goalDone).toBeGreaterThan(COIN_POINTS.goalCheckin);
    expect(eventCoins({ kind: 'praise', amount: 20 })).toBe(0);
  });

  it('статус CRM: штрафы — 0 (это деньги)', () => {
    const s = crmStatusOf({ status: 'working', workday: true, startedLabel: '09:00', lateMin: null, excused: false, vacation: null }, { late: 2, fined: 2, forgiven: 1 }, 80, 'm')!;
    expect(s.fined).toBe(0);
    expect(s.forgiven).toBe(0);
    expect(s.lateMonth).toBe(2);
  });
});

describe('v3: вес сложности и «чистовик» (п.3)', () => {
  const row = (extra: any = {}) => ({ deadlineDay: '2026-12-05', factDay: '2026-12-05', selfMade: false, ...extra });
  it('опыт × вес; чистовик +5 × вес; своя задача — без веса и без бонуса', () => {
    expect(xpOfClosed([row({ weight: 2 })]).xp).toBe(20);
    expect(xpOfClosed([row({ weight: 3, clean: true })]).xp).toBe(30 + 15);
    expect(xpOfClosed([row({ weight: 3, clean: true, factDay: '2026-12-07' })]).xp).toBe(9);
    expect(xpOfClosed([row({ weight: 3, selfMade: true, clean: true })]).xp).toBe(5);
    expect(xpOfClosed([row({ weight: 2 })]).bricks).toBe(1);
    // v3.1: монеты — в срок × вес, без правок — ещё × вес; опоздание и своя задача — 0.
    expect(xpOfClosed([row({ weight: 2 })]).coins).toBe(2);
    expect(xpOfClosed([row({ weight: 3, clean: true })]).coins).toBe(6);
    expect(xpOfClosed([row({ weight: 3, clean: true, factDay: '2026-12-07' })]).coins).toBe(0);
    expect(xpOfClosed([row({ weight: 3, selfMade: true, clean: true })]).coins).toBe(0);
    expect(craftWeight(undefined)).toBe(1);
    expect(craftWeight(7)).toBe(3);
  });
});

describe('v3: заявки по бизнесу — result / learning / idea (п.5)', () => {
  const cast = () => towns().find(t => t.id === 'cast')!;
  it('result — здание и delta обязательны; learning / idea — title обязателен, здание по желанию', () => {
    expect(validateRequestInput(cast(), { buildingId: 'b', delta: 1 })).toMatchObject({ kind: 'result', buildingId: 'b', delta: 1 });
    expect(() => validateRequestInput(cast(), { delta: 1 })).toThrow(/здание/);
    expect(validateRequestInput(cast(), { kind: 'learning', title: 'Разбор конкурентов', link: 'https://x.tj/a' }))
      .toEqual({ kind: 'learning', buildingId: '', delta: 0, title: 'Разбор конкурентов', note: '', link: 'https://x.tj/a' });
    expect(() => validateRequestInput(cast(), { kind: 'idea' })).toThrow();
    expect(() => validateRequestInput(cast(), { kind: 'idea', title: 'Бот', link: 'javascript:alert(1)' })).toThrow(/http/);
    expect(validateRequestInput(cast(), { kind: 'idea', title: 'Бот', buildingId: 'c' }).buildingId).toBe('c');
    expect(() => validateRequestInput(cast(), { kind: 'idea', title: 'Бот', buildingId: 'zz' })).toThrow();
    expect(() => validateRequestInput(cast(), { kind: 'gift', title: 'x' })).toThrow();
  });
  it('заявка для экрана: вид, заголовок; без здания — пустое имя здания', () => {
    const v = factRequestView({
      id: 'r1', townId: 'cast', buildingId: '', userId: 'u', userName: 'Али Бобоев', delta: 0, note: '', status: 'approved',
      createdAt: '2026-12-05T06:00:00.000Z', decidedAt: null, decidedByName: null, reason: null, kind: 'learning', title: 'Урок', link: null, xp: 5,
    }, towns());
    expect(v).toMatchObject({ kind: 'learning', title: 'Урок', buildingName: '', xp: 5, userName: 'Али' });
  });
});

describe('v3: свойства и приборы дома (п.10)', () => {
  const auto = { ai: true, tg: false, shift: true, rest: null };
  it('ручная отметка важнее автоопределения; не нужно роли — null; без отметки ручное — null', () => {
    const p = personProps(DEFAULT_PROPS, { internet: { has: false, note: 'нет дома' }, tg: { has: true } }, auto, 'smm_specialist', 'founder');
    const by = (id: string) => p.find(x => x.id === id)!;
    expect(by('internet')).toMatchObject({ has: false, source: 'founder', note: 'нет дома' });
    expect(by('tg')).toMatchObject({ has: true, source: 'founder', autoHas: false });
    expect(by('ai')).toMatchObject({ has: true, source: 'auto' });
    expect(by('subs')).toMatchObject({ has: null, source: 'none' });
    expect(by('camera')).toMatchObject({ has: null, source: 'none' });
    const self = personProps(DEFAULT_PROPS, { internet: { has: false, note: 'нет дома' } }, auto, 'smm_specialist', 'self');
    expect(self.every(x => x.note === null && x.autoHas === null)).toBe(true);
  });
  it('прибор гаснет только от явного «нет»; себе — причины, чужим — «не всё подключено»; оснащение — значки', () => {
    const props = personProps(DEFAULT_PROPS, { internet: { has: false }, laptop: { has: true } }, auto, 'videographer', 'founder');
    const base: any = { ai: true, tg: false, shift: true, rest: null, weekHours: 30, summary: '', offCount: 0 };
    const own = utilitiesWithProps(base, props, 'self');
    expect(own.ai).toBe(false);
    expect(own.tg).toBe(false);
    expect(own.shift).toBe(true);
    expect(own.rest).toBeNull();
    expect(own.summary).toBe('нет: интернет, telegram');
    expect(own.channels!.find(c => c.key === 'light')!.missing).toEqual(['Интернет']);
    expect(own.gear).toEqual([{ id: 'laptop', name: 'Ноутбук', icon: 'laptop' }]);
    const other = utilitiesWithProps(base, props, 'other');
    expect(other.summary).toBe('не всё подключено');
    expect(other.channels!.every(c => !c.missing.length)).toBe(true);
  });
  it('каталог: встроенные удалить нельзя, можно переименовать; лишние поля встроенных не меняются', () => {
    const renamed = DEFAULT_PROPS.map(p => (p.id === 'subs' ? { ...p, name: 'Подписка Instagram', utility: 'water', auto: 'tg' } : p));
    const ok = validatePropsCatalog([...renamed, { id: 'mic', name: 'Микрофон', icon: 'mic', utility: null, auto: null, roles: ['videographer'], builtIn: true }], DEFAULT_PROPS);
    expect(ok.find(p => p.id === 'subs')).toMatchObject({ name: 'Подписка Instagram', utility: 'light', auto: null, builtIn: true });
    expect(ok.find(p => p.id === 'mic')).toMatchObject({ builtIn: false, roles: ['videographer'] });
    expect(() => validatePropsCatalog(DEFAULT_PROPS.filter(p => p.id !== 'internet'), DEFAULT_PROPS)).toThrow(/удалить нельзя/);
  });
});

describe('v3: «чем занят сейчас» (п.7, 8)', () => {
  const tw = towns();
  const work = { source: 'task' as const, taskId: 't1', title: 'Рилс для салона', projectName: 'Салон', since: '2026-12-05T05:00:00.000Z', townId: 'smm', kind: 'edit' as const };
  const base = { shiftStatus: 'working', work, roleCraft: 'edit' as const, towns: tw, mayorOf: [], full: true, gender: 'm' as const };
  it('на смене — вид работы и бизнес; задача и время — только полному виду', () => {
    const a = activityOf({ ...base, presence: 'working' });
    expect(a).toMatchObject({ state: 'work', place: 'office', kind: 'edit', kindLabel: 'Монтаж', townName: 'WeBrand · СММ', text: 'Монтаж · WeBrand · СММ', source: 'task' });
    expect(a.task).toEqual({ id: 't1', title: 'Рилс для салона', projectName: 'Салон' });
    const pub = activityPublic(a);
    expect(pub.task).toBeNull();
    expect(pub.since).toBeNull();
    expect(activityOf({ ...base, presence: 'working', full: false }).task).toBeNull();
  });
  it('съёмка — на выезде; встреча — переговорная; нет работы — «В офисе»', () => {
    expect(activityOf({ ...base, presence: 'working', work: { ...work, source: 'shoot', kind: 'shoot' } })).toMatchObject({ place: 'field', text: 'На выезде · WeBrand · СММ' });
    expect(activityOf({ ...base, presence: 'working', work: { ...work, source: 'meeting', kind: 'meeting' } }).place).toBe('meeting');
    expect(activityOf({ ...base, presence: 'working', work: null })).toMatchObject({ state: 'work', place: 'office', text: 'В офисе', kind: null });
  });
  it('не на смене: дома спит, выходной, отпуск (чужим — «Отдыхает»), перерыв', () => {
    expect(activityOf({ ...base, presence: 'away' })).toMatchObject({ state: 'sleep', place: 'home', text: 'Дома, спит', task: null });
    expect(activityOf({ ...base, presence: 'off', shiftStatus: 'off' })).toMatchObject({ state: 'off', text: 'Выходной' });
    expect(activityOf({ ...base, presence: 'vacation', shiftStatus: 'sick' }).text).toBe('Больничный');
    expect(activityOf({ ...base, presence: 'vacation', shiftStatus: 'sick', full: false }).text).toBe('Отдыхает');
    expect(activityOf({ ...base, presence: 'break' })).toMatchObject({ state: 'break', place: 'office' });
  });
  it('мэр по своему бизнесу без особого вида работы — «Управление»', () => {
    const a = activityOf({ ...base, presence: 'working', roleCraft: 'dev', mayorOf: ['smm'], work: { ...work, kind: null } });
    expect(a.kind).toBe('pm');
    expect(a.kindLabel).toBe('Управление');
  });
});

describe('v3: схема ↔ город (п.12)', () => {
  const hasRoad = (roads: [string, string][], a: string, b: string) => roads.some(r => r[0] === a && r[1] === b);
  const sabt = () => ({ ...towns().find(t => t.id === 'sabt')!, rev: 4 });
  it('новый этап: следующий id, тип по источнику, цвет города, авто-место, дорога от конца цепочки', () => {
    const { town, id } = addStage(sabt(), { rev: 4, name: 'Отзывы', unit: 'отзывов', plan: 10 }, { founder: false });
    expect(id).toBe('e');
    const b = town.buildings.find(x => x.id === 'e')!;
    expect(b).toMatchObject({ type: 'office', color: '#38BDF8', fact: 0, level: 1, auto: true, source: { type: 'manual' } });
    expect(hasRoad(town.roads, 'd', 'e')).toBe(true);
    expect(town.rev).toBe(5);
    // свободный участок: не задевает ни здания, ни ратушу
    for (const o of [...sabt().buildings, { x: sabt().hall.x, y: sabt().hall.y }]) {
      expect(Math.abs(o.x - b.x) >= 152 || Math.abs(o.y - b.y) >= 152).toBe(true);
    }
  });
  it('вставка в разрыв, CRM-источник — только основателю, деньги — 400', () => {
    const ins = addStage(sabt(), { rev: 4, name: 'Демо', unit: 'демо', plan: 2, afterId: 'b', insert: true }, { founder: true }).town;
    expect(hasRoad(ins.roads, 'b', 'e')).toBe(true);
    expect(hasRoad(ins.roads, 'e', 'c')).toBe(true);
    expect(hasRoad(ins.roads, 'b', 'c')).toBe(false);
    // v3 (ревью): у этапа два выхода — режется именно выбранная связь; нет такой — ошибка
    const fork = { ...sabt(), roads: [...sabt().roads, ['b', 'd']] as [string, string][] };
    const ins2 = addStage(fork, { rev: 4, name: 'Демо', unit: 'демо', plan: 2, afterId: 'b', insertTo: 'd' }, { founder: false }).town;
    expect(hasRoad(ins2.roads, 'b', 'c')).toBe(true);
    expect(hasRoad(ins2.roads, 'b', 'd')).toBe(false);
    expect(hasRoad(ins2.roads, 'b', 'e') && hasRoad(ins2.roads, 'e', 'd')).toBe(true);
    expect(() => addStage(fork, { rev: 4, name: 'Демо', unit: 'демо', plan: 2, afterId: 'b', insert: true, insertTo: 'a' }, { founder: true })).toThrow(/Связь/);
    expect(() => addStage(sabt(), { rev: 4, name: 'Лиды', unit: 'лидов', plan: 5, source: { type: 'new_leads' } }, { founder: false })).toThrow(/основател/);
    const crm = addStage(sabt(), { rev: 4, name: 'Оплатили', unit: 'клиентов', plan: 5, source: { type: 'paid_clients' } }, { founder: true }).town;
    expect(crm.buildings.find(x => x.id === 'e')!.type).toBe('bank');
    expect(() => addStage(sabt(), { rev: 4, name: 'Оплата', unit: 'с.', plan: 5 }, { founder: true })).toThrow(/нет денег/);
    expect(() => addStage(sabt(), { rev: 4, name: 'Оплата', unit: 'шт', plan: 5, source: { type: 'revenue' } }, { founder: true })).toThrow(/нет денег/);
  });
  it('правка: x/y → auto = false; источник — только основатель; удалить этап — вместе с дорогами', () => {
    const p = patchStage(sabt(), 'b', { rev: 4, name: 'Instagram и TikTok', x: 420, y: 130 }, { founder: false, day: '2026-12-05' });
    expect(p.buildings.find(x => x.id === 'b')).toMatchObject({ name: 'Instagram и TikTok', x: 420, y: 130, auto: false });
    expect(p.buildings.find(x => x.id === 'b')!.planAt).toBeUndefined();
    // v3 (ревью): сменили план — день смены (цель этого месяца по этапу не засчитывается)
    const lowered = patchStage(sabt(), 'b', { rev: 4, plan: 1 }, { founder: false, day: '2026-12-05' });
    expect(lowered.buildings.find(x => x.id === 'b')!.planAt).toBe('2026-12-05');
    expect(addStage(sabt(), { rev: 4, name: 'Отзывы', unit: 'шт', plan: 1 }, { founder: false, day: '2026-12-05' }).town.buildings.find(x => x.id === 'e')!.planAt).toBe('2026-12-05');
    expect(() => patchStage(sabt(), 'b', { rev: 4, source: { type: 'new_leads' } }, { founder: false })).toThrow();
    const d = deleteStage(sabt(), 'b');
    expect(d.buildings.map(x => x.id)).toEqual(['a', 'c', 'd']);
    expect(d.roads).toEqual([['c', 'd']]);
    expect(() => deleteStage(sabt(), 'zz')).toThrow();
  });
  it('дороги: соединить, повтор — ошибка, разъединить', () => {
    const r = roadOp(sabt(), 'a', 'd', 'add');
    expect(hasRoad(r.roads, 'a', 'd')).toBe(true);
    expect(() => roadOp(r, 'a', 'd', 'add')).toThrow();
    expect(hasRoad(roadOp(r, 'a', 'd', 'remove').roads, 'a', 'd')).toBe(false);
    expect(() => roadOp(sabt(), 'a', 'a', 'add')).toThrow();
    expect(() => roadOp(sabt(), 'a', 'zz', 'add')).toThrow();
  });
  it('id: a…z, потом s1; авто-место ближе к якорю; порядок зданий по цепочке', () => {
    const all = Array.from({ length: 26 }, (_, i) => ({ id: String.fromCharCode(97 + i) }));
    expect(nextStageId(all)).toBe('s1');
    expect(nextStageId([{ id: 'a' }, { id: 'c' }])).toBe('b');
    expect(autoPlace({ buildings: [], roads: [], hall: { x: 2000, y: 2000 } }, null)).toEqual({ x: 90, y: 70 });
    expect(orderedBuildings({ buildings: [{ id: 'c' }, { id: 'a' }, { id: 'b' }], roads: [['a', 'b'], ['b', 'c']] }).map(b => b.id)).toEqual(['a', 'b', 'c']);
  });
  it('карта хранит auto и rev', () => {
    const t = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions }, rev: 3 }));
    t[0].buildings[0].auto = true;
    const clean = validateWorldTowns(t);
    expect(clean[0].rev).toBe(3);
    expect(clean[0].buildings[0].auto).toBe(true);
    expect(clean[0].buildings[1].auto).toBeUndefined();
  });
  it('PUT карты: чужая версия — конфликт; rev растёт только у изменённых; своя цифра — без rev; planAt переносится', () => {
    const stored = towns().map(x => ({ ...x, crm: { projectIds: [], directions: x.crm.directions }, rev: 3 }));
    stored[0].buildings[0] = { ...stored[0].buildings[0], planAt: '2026-11-02' };
    const sent = (list: Town[]) => new Map(list.map(t => [t.id, t.rev || 0]));
    // мэр успел добавить этап (rev 4), основатель шлёт черновик с rev 3
    const mayor = stored.map(t => (t.id === 'sabt' ? addStage(t, { rev: 3, name: 'Отзывы', unit: 'шт', plan: 1 }, { founder: false }).town : t));
    expect(mergeWorldSave(validateWorldTowns(stored), mayor, sent(stored), '2026-12-05')).toEqual({ conflict: ['sabt'] });
    // без изменений — версии те же; старый клиент без rev — без проверки
    const same = mergeWorldSave(validateWorldTowns(stored), stored, sent(stored), '2026-12-05') as { towns: Town[] };
    expect(same.towns.map(t => t.rev)).toEqual(stored.map(() => 3));
    expect('towns' in mergeWorldSave(validateWorldTowns(stored), mayor, new Map(), '2026-12-05')).toBe(true);
    // своя «быстрая цифра» — версия та же; новый план и новое здание — planAt = сегодня, старое — переносится
    const edit = JSON.parse(JSON.stringify(stored));
    const manual = edit[0].buildings.findIndex((b: any) => b.source.type === 'manual');
    edit[0].buildings[manual].fact = 7;
    const f = mergeWorldSave(validateWorldTowns(edit), stored, sent(stored), '2026-12-05') as { towns: Town[] };
    expect(f.towns[0].rev).toBe(3);
    edit[0].buildings[1].plan = (edit[0].buildings[1].plan || 0) + 5;
    const g = mergeWorldSave(validateWorldTowns(edit), stored, sent(stored), '2026-12-05') as { towns: Town[] };
    expect(g.towns[0].rev).toBe(4);
    expect(g.towns[1].rev).toBe(3);
    expect(g.towns[0].buildings[0].planAt).toBe('2026-11-02');
    expect(g.towns[0].buildings[1].planAt).toBe('2026-12-05');
  });
});

describe('v3: ремесло роли (п.3, 14)', () => {
  const idx = buildTownIndex(towns());
  const now = new Date('2026-12-05T06:00:00Z');
  const item = (extra: any = {}) => ({
    id: 'c1', title: 'Открытие салона', projectId: 'p-smm', projectName: 'Салон', projectType: 'SMM', stage: 'edit', status: 'in_production',
    deadlineAt: '2026-12-06T10:00:00.000Z', deadlineDay: '2026-12-06', weight: 2, rework: false, movedToday: false, ...extra,
  });
  const base = { items: [] as any[], houses: [] as any[], tasks: [] as any[], mayorTowns: [] as any[], idx, towns: towns(), moved: new Set<string>(), now };
  it('монтаж: карточки «В работе → На проверке → Сдан», правки гасят чистовик, опыт — для подсказки', () => {
    const u = craftUnits({ ...base, kind: 'edit', items: [item(), item({ id: 'c2', status: 'on_review', rework: true, weight: 3, deadlineAt: '2026-12-04T10:00:00.000Z' })] });
    expect(u.map(x => x.id)).toEqual(['c2', 'c1']);
    expect(u[0]).toMatchObject({ stage: 1, clean: false, late: true, weight: 3, xpIfOnTime: 30, townName: 'WeBrand · СММ' });
    expect(u[1]).toMatchObject({ title: 'Ролик: Открытие салона', stage: 0, clean: null, xpIfOnTime: 30, stages: ['В работе', 'На проверке', 'Сдан'] });
  });
  it('съёмка: выезд = проект + день', () => {
    const u = craftUnits({ ...base, kind: 'shoot', items: [item({ stage: 'shoot', status: 'planned' }), item({ id: 'c3', stage: 'shoot', status: 'preparing', weight: 3 })] });
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ id: 'p-smm:2026-12-06', title: 'Выезд: Салон', weight: 3, stage: 1, xpIfOnTime: 50 });
  });
  it('мэр: бизнесы по цепочке зданий; нет единиц — открытые задачи', () => {
    const cast = towns().find(t => t.id === 'cast')!;
    const pm = craftUnits({ ...base, kind: 'pm', mayorTowns: [cast] });
    expect(pm[0]).toMatchObject({ id: 'cast', stages: ['База лиц', 'Сайт', 'Телеграм-бот', 'Телеграм-канал', 'Платящие клиенты'], stage: 0 });
    const t = craftUnits({ ...base, kind: 'dev', tasks: [{ taskId: 't1', title: 'API', status: 'in_progress', deadlineAt: null, overdue: false, projectId: null, projectName: null, weight: 2 }] });
    expect(t[0]).toMatchObject({ id: 't1', stage: 1, weight: 2, xpIfOnTime: 20 });
  });
  it('шаг дня: квест по самой старой работе, done — было движение', () => {
    const u = craftUnits({ ...base, kind: 'edit', items: [item({ movedToday: true })] });
    expect(stepQuest(u, false)).toMatchObject({ kind: 'step', unitId: 'c1', done: true, title: 'Двинуть «Ролик: Открытие салона»' });
    expect(stepQuest([], true)).toBeNull();
    // v3 (ревью): у СММ с двумя клиентами — любой шаг дня закрывает квест
    const two = craftUnits({ ...base, kind: 'edit', items: [item(), item({ id: 'c2', deadlineAt: '2026-12-07T10:00:00.000Z' })] });
    expect(stepQuest(two, false)!.done).toBe(false);
    expect(stepQuest(two, true)!.done).toBe(true);
  });
});
