/**
 * «Игра» — тесты чистых правил (04.12.2026, docs/GAME_SPEC.md §4).
 * В CI TZ=UTC: даты — строки YYYY-MM-DD по Душанбе.
 */
import {
  achievementViews, buildersText, buildUtilities, byGender, ceoWeekXp, chestReady, citadelLevelsView,
  citadelReq, dayLabel, dayLabelLong, daysText, dayWord, dushanbeDayOf, employeeBuilders, expectedByNow,
  fmtHours, fmtMinutes, fmtNum, fundEtaText, funnelView, genderize, guessGender, houseLevel, houseStage,
  houseState, levelOf, levelStart, levelThresholds, money, nextDecoration, normRole, paceText, pctOf,
  firstName, gameNames, looksLikeSurname, nameParts, pickQuests, plural, presenceOf, QuestCandidate, resourceViews, restOk, restoreAllowed, restoreText,
  shiftMood, shiftStatusText, streakOf, taskTiming, titleOf, townPlanPct, trendOf, utilitiesSummary,
  warNextText, warStars, xpOfCeoWeeks, xpOfTasks,
  energyOf, momentumOf, attentionOf, portfolioMoves,
} from './game.logic';
import {
  ACHIEVEMENTS, CEO_XP_RULES, CHEST_DECORATIONS, DEFAULT_CITADEL, DEFAULT_WORLD, START_DATE, TITLES,
  XP_RULES, defaultCitadel, defaultLook, defaultWorld, roleLabel, CRAFT_RULES, RULES_SIMPLE, craftOfRole, DEFAULT_PROPS,
} from './game-defaults';
import { GAME_DDL, GAME_NOTIFICATION_TYPES } from '../../database/migrations/1844000000000-Game';
import { NotificationType } from '../notifications/notification.entity';
import { UserRole } from '../users/user.entity';

const NB = ' ';
const LEVELS = DEFAULT_CITADEL.levels;

describe('числа и слова', () => {
  it('plural', () => {
    expect(plural(1, 'кирпич', 'кирпича', 'кирпичей')).toBe('кирпич');
    expect(plural(3, 'кирпич', 'кирпича', 'кирпичей')).toBe('кирпича');
    expect(plural(5, 'кирпич', 'кирпича', 'кирпичей')).toBe('кирпичей');
    expect(plural(11, 'кирпич', 'кирпича', 'кирпичей')).toBe('кирпичей');
    expect(plural(21, 'кирпич', 'кирпича', 'кирпичей')).toBe('кирпич');
    expect(plural(112, 'кирпич', 'кирпича', 'кирпичей')).toBe('кирпичей');
  });

  it('money — пробелы тысяч неразрывные, «с.»', () => {
    expect(money(180000)).toBe(`180${NB}000${NB}с.`);
    expect(money(72400.6)).toBe(`72${NB}401${NB}с.`);
    expect(money(999)).toBe(`999${NB}с.`);
    expect(money(1234567)).toBe(`1${NB}234${NB}567${NB}с.`);
    expect(money(0)).toBe(`0${NB}с.`);
    expect(money(null)).toBe(`0${NB}с.`);
    expect(money(-5000)).toBe(`-5${NB}000${NB}с.`);
  });

  it('fmtNum — запятая', () => {
    expect(fmtNum(1.25)).toBe('1,3');
    expect(fmtNum(2)).toBe('2');
  });

  it('fmtHours — как fmt() макета, рабочий день 8 ч', () => {
    expect(fmtHours(0)).toBe('сейчас');
    expect(fmtHours(-3)).toBe('сейчас');
    expect(fmtHours(5)).toBe('5 ч');
    expect(fmtHours(1.5)).toBe('1,5 ч');
    expect(fmtHours(8)).toBe('8 ч');
    expect(fmtHours(16)).toBe('2 дн');
    expect(fmtHours(19)).toBe('2 дн 3 ч');
    expect(fmtHours(8.5)).toBe('1 дн 0,5 ч');
  });

  it('dayWord — сегодня / завтра / «6 дек»', () => {
    expect(dayWord(0, '2026-12-04')).toBe('сегодня');
    expect(dayWord(8, '2026-12-04')).toBe('сегодня');
    expect(dayWord(9, '2026-12-04')).toBe('завтра');
    expect(dayWord(16, '2026-12-04')).toBe('завтра');
    expect(dayWord(17, '2026-12-04')).toBe('6 дек');
    expect(dayWord(8 * 30, '2026-12-04')).toBe('2 янв');
  });

  it('dayLabel / dayLabelLong', () => {
    expect(dayLabel('2026-12-06')).toBe('6 дек');
    expect(dayLabel('2026-05-01')).toBe('1 мая');
    expect(dayLabelLong('2026-12-31')).toBe('31 декабря');
  });

  it('fmtMinutes', () => {
    expect(fmtMinutes(12)).toBe('12 мин');
    expect(fmtMinutes(60)).toBe('1 ч');
    expect(fmtMinutes(65)).toBe('1 ч 5 мин');
  });

  it('dushanbeDayOf — день по Душанбе (UTC+5), не по серверу', () => {
    expect(dushanbeDayOf(new Date('2026-12-04T19:30:00Z'))).toBe('2026-12-05');
    expect(dushanbeDayOf('2026-12-04T18:59:59Z')).toBe('2026-12-04');
    expect(dushanbeDayOf('2026-12-04')).toBe('2026-12-04');
    expect(dushanbeDayOf(null)).toBeNull();
    expect(dushanbeDayOf('мусор')).toBeNull();
  });

  it('trendOf и pctOf', () => {
    expect(trendOf(120, 90)).toBe('up');
    expect(trendOf(90, 110)).toBe('down');
    expect(trendOf(50, 50)).toBe('flat');
    expect(pctOf(19, 36)).toBe(53);
    expect(pctOf(50, 36)).toBe(100);
    expect(pctOf(5, 0)).toBe(0);
  });
});

describe('род', () => {
  it('genderize — женские окончания, только целые слова, заглавная сохраняется', () => {
    expect(genderize('пришёл в 09:12, опоздал на 12 мин', 'f')).toBe('пришла в 09:12, опоздала на 12 мин');
    expect(genderize('занят ещё 5 ч', 'f')).toBe('занята ещё 5 ч');
    expect(genderize('свободен', 'f')).toBe('свободна');
    expect(genderize('Занят до вечера', 'f')).toBe('Занята до вечера');
    expect(genderize('ещё не отметился', 'f')).toBe('ещё не отметилась');
    // уже женская форма и части слов не трогаем
    expect(genderize('занята, незанятый', 'f')).toBe('занята, незанятый');
    expect(genderize('пришёл в 09:12, опоздал на 12 мин', 'm')).toBe('пришёл в 09:12, опоздал на 12 мин');
  });

  it('byGender', () => {
    expect(byGender('f', 'свободен', 'свободна')).toBe('свободна');
    expect(byGender('m', 'свободен', 'свободна')).toBe('свободен');
  });

  it('guessGender — запасной вариант по имени', () => {
    expect(guessGender('Мадина')).toBe('f');
    expect(guessGender('Нигина Каримова')).toBe('f');
    expect(guessGender('Далер')).toBe('m');
    expect(guessGender('Рустам Рахимзода')).toBe('m');
    expect(guessGender('Сафарзода Шахзод')).toBe('m');
    expect(guessGender('Илья')).toBe('m');
    expect(guessGender('')).toBe('m');
  });
});

describe('уровни и звания', () => {
  it('пороги 100·n(n−1)/2', () => {
    expect([1, 2, 3, 4, 5, 10, 13].map(levelStart)).toEqual([0, 100, 300, 600, 1000, 4500, 7800]);
    expect(levelThresholds(4)).toEqual([
      { level: 1, from: 0 }, { level: 2, from: 100 }, { level: 3, from: 300 }, { level: 4, from: 600 },
    ]);
  });

  it('levelOf — уровень, прогресс, звание сотрудника (шаг 3)', () => {
    const l = levelOf(2350, 'smm_specialist');
    expect(l).toEqual({
      level: 7, from: 2100, to: 2800, into: 250, need: 700, pct: 36,
      title: 'Контент-мейкер', nextTitle: 'Мастер контента', levelsToNextTitle: 3,
    });
    expect(levelOf(0, 'smm_specialist')).toMatchObject({ level: 1, from: 0, to: 100, into: 0, pct: 0, title: 'Новичок ленты', levelsToNextTitle: 3 });
    expect(levelOf(99, 'videographer').level).toBe(1);
    expect(levelOf(100, 'videographer')).toMatchObject({ level: 2, into: 0, title: 'Стажёр-оператор', levelsToNextTitle: 2 });
    expect(levelOf(600, 'videographer')).toMatchObject({ level: 4, title: 'Оператор' });
  });

  it('levelOf — основатель: шаг 4', () => {
    const l = levelOf(6900, 'founder');
    expect(l.level).toBe(12);
    expect(l.title).toBe('Губернатор');
    expect(l.nextTitle).toBe('Магнат');
    expect(l.levelsToNextTitle).toBe(1);
  });

  it('levelOf — высшее звание: следующего нет', () => {
    const l = levelOf(levelStart(20), 'developer');
    expect(l.level).toBe(20);
    expect(l.title).toBe('Легенда кода');
    expect(l.nextTitle).toBeNull();
    expect(l.levelsToNextTitle).toBeNull();
  });

  it('levelOf — мусор и отрицательное → уровень 1; неизвестная роль → общие звания', () => {
    expect(levelOf(-50, 'developer').level).toBe(1);
    expect(levelOf(NaN as any, 'developer').level).toBe(1);
    expect(levelOf(0, 'кто-то').title).toBe('Новичок');
  });

  it('designer (упразднена) → звания монтажёра-дизайнера', () => {
    expect(normRole('designer')).toBe('video_editor');
    expect(normRole(null)).toBe('employee');
    expect(titleOf('designer', 1)).toBe('Стажёр монтажа');
    expect(titleOf('video_editor', 4)).toBe('Монтажёр');
  });

  it('у каждой действующей роли есть звания (5 штук)', () => {
    for (const r of Object.values(UserRole)) {
      if (r === UserRole.DESIGNER) continue;
      expect(TITLES[r]).toHaveLength(5);
    }
  });
});

describe('опыт за задачи', () => {
  it('taskTiming — по дням Душанбе', () => {
    expect(taskTiming('2026-12-04', '2026-12-03')).toBe('early');
    expect(taskTiming('2026-12-04', '2026-12-04')).toBe('onTime');
    expect(taskTiming('2026-12-04', '2026-12-05')).toBe('late');
    expect(taskTiming(null, '2026-12-05')).toBeNull();
    expect(taskTiming('2026-12-04', null)).toBeNull();
  });

  it('xpOfTasks: в срок +10, раньше +15, поздно +3, без дедлайна — не считается', () => {
    const r = xpOfTasks([
      { deadlineDay: '2026-12-04', doneDay: '2026-12-04' },
      { deadlineDay: '2026-12-04', doneDay: '2026-12-01' },
      { deadlineDay: '2026-12-04', doneDay: '2026-12-06' },
      { deadlineDay: null, doneDay: '2026-12-04' },
    ]);
    expect(r).toEqual({ xp: 28, early: 1, onTime: 1, late: 1, bricks: 2, counted: 3, onTimePct: 67 });
  });

  it('xpOfTasks: пусто', () => {
    expect(xpOfTasks([])).toEqual({ xp: 0, early: 0, onTime: 0, late: 0, bricks: 0, counted: 0, onTimePct: null });
  });
});

describe('опыт основателя', () => {
  it('ceoWeekXp — по ceoXpRules', () => {
    // 2×30 + 3×20 + 4×15 + 25 + 50 + 10×5
    expect(ceoWeekXp({ prioritiesDone: 2, oneOnOneHeld: 3, delegated: 4, submitted: true, leaderIndex: 72, strategyHours: 10 })).toBe(305);
    // индекс 69 — без +50; часы 2,5 → 2 полных
    expect(ceoWeekXp({ prioritiesDone: 1, oneOnOneHeld: null, delegated: null, submitted: false, leaderIndex: 69, strategyHours: 2.5 })).toBe(40);
    expect(ceoWeekXp({ prioritiesDone: 0, submitted: false })).toBe(0);
  });

  it('xpOfCeoWeeks — сумма недель', () => {
    expect(xpOfCeoWeeks([
      { prioritiesDone: 3, submitted: true, leaderIndex: 70 },
      { prioritiesDone: 1, submitted: false, delegated: 2 },
    ])).toBe(90 + 25 + 50 + 30 + 30);
    expect(xpOfCeoWeeks([])).toBe(0);
  });
});

describe('серия', () => {
  const d = (date: string, o: Partial<{ workday: boolean; absent: boolean; missed: boolean; rescued: boolean }> = {}) =>
    ({ date, workday: o.workday ?? true, absent: o.absent ?? false, missed: o.missed ?? false, rescued: o.rescued });

  it('подряд идущие рабочие дни; выходные и отпуск пропускаются', () => {
    const r = streakOf([
      d('2026-12-01'), d('2026-12-02'),
      d('2026-12-05', { workday: false }), d('2026-12-06', { workday: false }),
      d('2026-12-03', { absent: true }),
      d('2026-12-04'),
    ]);
    expect(r).toEqual({ streak: 3, best: 3, lastMissed: null, ifRescued: 3 });
  });

  it('пропущенный дедлайн обрывает серию; лучшая — сохраняется', () => {
    const r = streakOf([
      d('2026-11-24'), d('2026-11-25'), d('2026-11-26'), d('2026-11-27'),
      d('2026-11-30', { missed: true }),
      d('2026-12-01'), d('2026-12-02'),
    ]);
    expect(r.streak).toBe(2);
    expect(r.best).toBe(4);
    expect(r.lastMissed).toBe('2026-11-30');
    expect(r.ifRescued).toBe(4 + 1 + 2);
  });

  it('спасённый день считается обычным', () => {
    const r = streakOf([d('2026-12-01'), d('2026-12-02', { missed: true, rescued: true }), d('2026-12-03')]);
    expect(r).toEqual({ streak: 3, best: 3, lastMissed: null, ifRescued: 3 });
  });

  it('пропуск в пропущенный (нерабочий) день не считается', () => {
    const r = streakOf([d('2026-12-01'), d('2026-12-05', { workday: false, missed: true }), d('2026-12-07')]);
    expect(r.streak).toBe(2);
  });

  it('пусто — 0', () => {
    expect(streakOf([])).toEqual({ streak: 0, best: 0, lastMissed: null, ifRescued: 0 });
  });

  it('восстановление — раз в неделю (пн–вс)', () => {
    expect(restoreAllowed(null, '2026-12-04')).toBe(true);
    expect(restoreAllowed('2026-11-30', '2026-12-04')).toBe(false);
    expect(restoreAllowed('2026-11-29', '2026-12-04')).toBe(true);
    expect(restoreText('Отчёты клиентам', 12)).toBe('Закройте «Отчёты клиентам» за 24 ч — серия 12 дней вернётся');
    expect(restoreText('Отчёт', 3)).toContain('3 дня');
  });
});

describe('квесты дня', () => {
  const T = (taskId: string, o: Partial<QuestCandidate> = {}): QuestCandidate => ({
    taskId, title: o.title ?? taskId, deadline: o.deadlineDay ?? null, deadlineDay: o.deadlineDay ?? null,
    fromFounder: o.fromFounder ?? false, projectName: o.projectName ?? null, done: o.done ?? false, doneDay: o.doneDay ?? null,
  });
  const today = '2026-12-04';

  it('порядок: просроченные → сегодня → указы; не больше 3', () => {
    const q = pickQuests([
      T('order', { fromFounder: true }),
      T('today', { deadlineDay: today }),
      T('future', { deadlineDay: '2026-12-10' }),
      T('late2', { deadlineDay: '2026-12-03' }),
      T('late1', { deadlineDay: '2026-12-01' }),
    ], today);
    expect(q.map(x => x.taskId)).toEqual(['late1', 'late2', 'today']);
    expect(q[0]).toEqual({ taskId: 'late1', title: 'late1', deadline: '2026-12-01', late: true, fromFounder: false, xp: 3, projectName: null, done: false, kind: 'task', weight: 1 });
    expect(q[2]).toMatchObject({ late: false, xp: 10 });
  });

  it('v3: опыт квеста × вес сложности', () => {
    const q = pickQuests([{ ...T('w', { deadlineDay: today }), weight: 3 }], today);
    expect(q[0]).toMatchObject({ xp: 30, weight: 3, kind: 'task' });
  });

  it('указ основателя: дедлайн впереди — +15 (раньше срока), без дедлайна — 0', () => {
    const q = pickQuests([
      T('a', { fromFounder: true, deadlineDay: '2026-12-10' }),
      T('b', { fromFounder: true }),
    ], today);
    expect(q.map(x => [x.taskId, x.xp, x.fromFounder])).toEqual([['a', 15, true], ['b', 0, true]]);
  });

  it('закрытые сегодня остаются на месте, закрытые раньше — не квесты', () => {
    const q = pickQuests([
      T('old', { deadlineDay: '2026-12-01', done: true, doneDay: '2026-12-02' }),
      T('late', { deadlineDay: '2026-12-01', done: true, doneDay: today }),
      T('today', { deadlineDay: today, done: true, doneDay: today }),
      T('order', { fromFounder: true }),
    ], today);
    expect(q.map(x => x.taskId)).toEqual(['late', 'today', 'order']);
    expect(q[0]).toMatchObject({ done: true, late: true, xp: 3 });
    expect(q[1]).toMatchObject({ done: true, late: false, xp: 10 });
    expect(chestReady(q)).toBe(false);
    expect(chestReady(q.slice(0, 2))).toBe(true);
  });

  it('без подходящих задач — квестов и сундука нет', () => {
    const q = pickQuests([T('future', { deadlineDay: '2026-12-20' })], today);
    expect(q).toEqual([]);
    expect(chestReady(q)).toBe(false);
  });

  it('украшения за сундук — по порядку, потом по кругу', () => {
    expect(nextDecoration([])).toBe(CHEST_DECORATIONS[0]);
    expect(nextDecoration([CHEST_DECORATIONS[0]])).toBe(CHEST_DECORATIONS[1]);
    expect(nextDecoration([...CHEST_DECORATIONS])).toBe(CHEST_DECORATIONS[0]);
  });
});

describe('дома', () => {
  it('houseStage', () => {
    expect(houseStage(0)).toBe('pit');
    expect(houseStage(1)).toBe('foundation');
    expect(houseStage(25)).toBe('walls');
    expect(houseStage(59)).toBe('walls');
    expect(houseStage(60)).toBe('roof');
    expect(houseStage(100)).toBe('done');
    expect(houseStage(140)).toBe('done');
  });

  it('expectedByNow — сегодня включительно (4 декабря из 31)', () => {
    expect(expectedByNow({ plan: 31, start: '2026-12-01', end: '2026-12-31', today: '2026-12-04' })).toBe(4);
    expect(expectedByNow({ plan: 20, start: '2026-12-01', end: '2026-12-31', today: '2026-12-04' })).toBe(3);
    expect(expectedByNow({ plan: 20, start: '2026-12-01', end: '2026-12-31', today: '2027-01-10' })).toBe(20);
    expect(expectedByNow({ plan: 20, start: '2026-12-01', end: '2026-12-31', today: '2026-11-20' })).toBe(0);
  });

  it('houseState — порядок: просрочка, риск, выполнено, темп', () => {
    expect(houseState({ plan: 20, done: 3, expected: 3, late: 1, lateWhat: 'Отчёт за ноябрь' }))
      .toEqual({ state: 'late', stateText: 'просрочка: Отчёт за ноябрь' });
    expect(houseState({ plan: 20, done: 3, expected: 3, late: 2 }).stateText).toBe('просрочек: 2');
    expect(houseState({ plan: 20, done: 3, expected: 3, late: true }).stateText).toBe('есть просрочка');
    expect(houseState({ plan: 20, done: 3, expected: 3, risk: 'Продление под вопросом' }))
      .toEqual({ state: 'risk', stateText: 'Продление под вопросом' });
    expect(houseState({ plan: 20, done: 20, expected: 3 }).state).toBe('done');
    expect(houseState({ plan: 20, done: 3, expected: 3 })).toEqual({ state: 'ok', stateText: 'идёт по графику' });
    expect(houseState({ plan: 20, done: 2, expected: 3 }).state).toBe('slow');
    expect(houseState({ plan: 20, done: 1, expected: 3 }))
      .toEqual({ state: 'behind', stateText: 'отстаёт: к сегодня нужно 3, сделано 1' });
    expect(houseState({ plan: 0, done: 0, expected: 0 })).toEqual({ state: 'ok', stateText: 'план не задан' });
  });

  it('paceText', () => {
    const base = { today: '2026-12-04', end: '2026-12-31' };
    // 28 дней включая сегодня: (56 − 0) / 28 = 2
    expect(paceText({ ...base, plan: 56, done: 0 })).toBe('чтобы успеть к 31 декабря — 2 в день');
    expect(paceText({ ...base, plan: 40, done: 6 })).toBe('чтобы успеть к 31 декабря — 1,2 в день');
    expect(paceText({ ...base, plan: 10, done: 4 })).toBe('чтобы успеть к 31 декабря — 6 за 28 дней');
    expect(paceText({ ...base, plan: 6, done: 2, kind: 'shoots' })).toBe('до 31 декабря осталось съёмок: 4');
    expect(paceText({ ...base, plan: 6, done: 2, kind: 'edit' })).toBe('до 31 декабря осталось работ: 4');
    expect(paceText({ ...base, plan: 6, done: 6 })).toBe('план выполнен');
    expect(paceText({ ...base, plan: 0, done: 0 })).toBe('план не задан');
    expect(paceText({ plan: 6, done: 2, today: '2027-01-02', end: '2026-12-31' })).toBe('срок прошёл, не сделано: 4');
  });

  it('houseLevel — периодов подряд по плану с конца', () => {
    expect(houseLevel([true, false, true, true])).toBe(2);
    expect(houseLevel([true, true, false])).toBe(0);
    expect(houseLevel([])).toBe(0);
  });

  it('funnelView — этажи воронки с подписями CRM', () => {
    const f = funnelView('meeting');
    expect(f.floors).toBe(3);
    expect(f.pct).toBe(50);
    expect(f.stageName).toBe('Встреча');
    expect(f.funnel.map(x => x.name)).toEqual(['Новый', 'Контакт', 'Встреча', 'КП', 'Договор', 'Выиграно']);
    expect(f.funnel.map(x => x.done)).toEqual([true, true, true, false, false, false]);
    expect(f.funnel.filter(x => x.now).map(x => x.name)).toEqual(['Встреча']);
    expect(funnelView('won').pct).toBe(100);
    expect(funnelView('непонятно').floors).toBe(1);
  });
});

describe('коммуналка', () => {
  it('utilitiesSummary — выключенное перечисляется, null не считается', () => {
    expect(utilitiesSummary({ ai: false, tg: false, shift: true, rest: true })).toEqual({ summary: 'не хватает: свет, вода', offCount: 2 });
    expect(utilitiesSummary({ ai: true, tg: true, shift: null, rest: true })).toEqual({ summary: 'всё подключено', offCount: 0 });
    expect(utilitiesSummary({ ai: true, tg: true, shift: false, rest: false }).summary).toBe('не хватает: тепло, сад');
  });

  it('restOk — больше 45 ч за неделю — сад завял', () => {
    expect(restOk(45)).toBe(true);
    expect(restOk(45.5)).toBe(false);
    expect(restOk(null)).toBeNull();
  });

  it('buildUtilities — сад по часам недели', () => {
    expect(buildUtilities({ ai: true, tg: false, shift: true, weekHours: 52 })).toEqual({
      ai: true, tg: false, shift: true, rest: false, weekHours: 52, offCount: 2, summary: 'не хватает: вода, сад',
    });
    expect(buildUtilities({ ai: true, tg: true, shift: null, rest: null, weekHours: null }).summary).toBe('всё подключено');
  });
});

describe('смена', () => {
  it('shiftStatusText — с правильным родом', () => {
    expect(shiftStatusText({ status: 'working', startedLabel: '09:12', lateMin: 12 }, 'f')).toBe('пришла в 09:12, опоздала на 12 мин');
    expect(shiftStatusText({ status: 'working', startedLabel: '08:52', lateMin: 0 }, 'm')).toBe('пришёл в 08:52 — вовремя');
    expect(shiftStatusText({ status: 'paused', startedLabel: '10:05', lateMin: 65 }, 'm')).toBe('пришёл в 10:05, опоздал на 1 ч 5 мин, сейчас перерыв');
    expect(shiftStatusText({ status: 'closed', startedLabel: '09:00', lateMin: null }, 'f')).toBe('пришла в 09:00 — вовремя, смена закрыта');
    expect(shiftStatusText({ status: 'absent', startedLabel: null, lateMin: null }, 'f')).toBe('ещё не отметилась');
    expect(shiftStatusText({ status: 'vacation', startedLabel: null, lateMin: null, vacationTill: '2026-12-07' }, 'f')).toBe('в отпуске до 7 дек');
    expect(shiftStatusText({ status: 'sick', startedLabel: null, lateMin: null }, 'm')).toBe('на больничном');
    expect(shiftStatusText({ status: 'off', startedLabel: null, lateMin: null }, 'm')).toBe('сегодня выходной');
  });

  it('shiftMood и presenceOf', () => {
    expect(shiftMood('working', 12)).toBe('late');
    expect(shiftMood('working', 0)).toBe('ok');
    expect(shiftMood('vacation', null)).toBe('vacation');
    expect(shiftMood('absent', null)).toBe('absent');
    expect(presenceOf('paused')).toBe('break');
    expect(presenceOf('sick')).toBe('vacation');
    expect(presenceOf('absent')).toBe('away');
    expect(presenceOf('closed')).toBe('away');
    expect(presenceOf('off')).toBe('off');
  });
});

describe('Цитадель', () => {
  // v3: золото — результаты бизнесов (штуки): 30 (+6 в месяц), кирпичи 1260 (+48 в день), кристаллы 14 (+2 в неделю).
  const res = { gold: 30, bricks: 1260, crystals: 14 };
  const rates = { goldPerMonth: 6, bricksPerDay: 48, crystalsPerWeek: 2 };

  it('daysText', () => {
    expect(daysText(0)).toBe('готово');
    expect(daysText(-1)).toBe('не растёт');
    expect(daysText(5)).toBe('через 5 дн');
    expect(daysText(21)).toBe('через ~3 нед');
    expect(daysText(90)).toBe('через ~3 мес');
    expect(daysText(44970)).toBe('при нынешнем темпе — больше года');
  });

  it('citadelReq — требования ур. 3 и узкое место (как clanOut)', () => {
    const r = citadelReq(res, 2, LEVELS, rates);
    expect(r.nextLevel).toBe(3);
    expect(r.nextName).toBe('Стены');
    expect(r.task).toContain('помещение');
    expect(r.req).toEqual([
      { key: 'gold', name: 'Золото', have: 30, need: 25, pct: 100, days: 0, etaText: 'готово' },
      // (1500 − 1260) / 48 = 5
      { key: 'bricks', name: 'Кирпичи', have: 1260, need: 1500, pct: 84, days: 5, etaText: 'через 5 дн' },
      // (20 − 14) / (2/7) = 21
      { key: 'crystals', name: 'Кристаллы', have: 14, need: 20, pct: 70, days: 21, etaText: 'через ~3 нед' },
    ]);
    expect(r.ready).toBe(false);
    expect(r.bottleneck).toBe('Кристаллы');
    expect(r.etaText).toBe('Цитадель ур. 3 через ~3 нед — узкое место: кристаллы (выигранные сделки в «Продажах»)');
  });

  it('citadelReq — золото узкое место: штуки и срок по темпу результатов', () => {
    const r = citadelReq({ gold: 13, bricks: 1500, crystals: 20 }, 2, LEVELS, rates);
    // (25 − 13) / (6 / 30) = 60 дней
    expect(r.req[0]).toEqual({ key: 'gold', name: 'Золото', have: 13, need: 25, pct: 52, days: 60, etaText: 'через ~2 мес' });
    expect(r.bottleneck).toBe('Золото');
    expect(r.etaText).toContain('результаты бизнесов');
  });

  it('citadelReq — всё набрано: можно улучшать', () => {
    const r = citadelReq({ gold: 26, bricks: 1600, crystals: 25 }, 2, LEVELS, rates);
    expect(r.ready).toBe(true);
    expect(r.bottleneck).toBeNull();
    expect(r.etaText).toBe('Можно улучшать!');
  });

  it('citadelReq — нет данных о золоте и ресурс не растёт', () => {
    const r = citadelReq({ gold: null, bricks: 1600, crystals: 10 }, 2, LEVELS, { goldPerMonth: null, bricksPerDay: 0, crystalsPerWeek: 0 });
    expect(r.req[0]).toMatchObject({ have: null, pct: 0, days: -1, etaText: 'нет данных' });
    expect(r.req[1]).toMatchObject({ days: 0, etaText: 'готово' });
    expect(r.req[2]).toMatchObject({ days: -1, etaText: 'не растёт' });
    expect(r.ready).toBe(false);
    expect(r.bottleneck).toBe('Золото');
    expect(r.etaText).toBe('Цитадель ур. 3 — узкое место: золото (нет данных)');
  });

  it('citadelReq — высший уровень', () => {
    const r = citadelReq(res, 5, LEVELS, rates);
    expect(r).toMatchObject({ nextLevel: null, req: [], ready: false, bottleneck: null, etaText: 'Цитадель построена полностью' });
  });

  it('citadelLevelsView — v3: золото штуками (результаты бизнесов)', () => {
    const ceo = citadelLevelsView(LEVELS, 2, true);
    expect(ceo).toHaveLength(5);
    expect(ceo[1]).toMatchObject({ level: 2, done: true, current: true, need: { gold: 10, bricks: 600, crystals: 8 } });
    expect(ceo.map(l => l.need.gold)).toEqual([0, 10, 25, 45, 80]);
    expect(ceo[2]).toMatchObject({ level: 3, done: false, current: false });
    const emp = citadelLevelsView(LEVELS, 2, false);
    expect(emp.every(l => l.need.gold === null)).toBe(true);
    expect(emp[2].need.bricks).toBe(1500);
  });

  it('resourceViews — проценты к следующему уровню; золото — штуки, без «с.»', () => {
    const ceo = resourceViews(res, 2, LEVELS, rates, true);
    expect(ceo.map(r => [r.key, r.value, r.need, r.pct])).toEqual([
      ['gold', 30, 25, 100], ['bricks', 1260, 1500, 84], ['crystals', 14, 20, 70],
    ]);
    expect(ceo[0].rateText).toBe('+6 в месяц');
    expect(ceo[0].what).toBe('результаты бизнесов: одобренные заявки и этапы по плану');
    expect(ceo[1].rateText).toBe('+48 в день');
    expect(ceo[2].rateText).toBe('+2 в неделю');
    const emp = resourceViews(res, 2, LEVELS, rates, false);
    expect(emp[0]).toMatchObject({ value: null, need: null, pct: 100, rateText: null });
    const top = resourceViews(res, 5, LEVELS, rates, true);
    expect(top.every(r => r.pct === 100)).toBe(true);
  });

  it('fundEtaText — как whenAt() макета', () => {
    // осталось 107 600 при 20 000 в месяц → 6 мес. → конец июня 2027
    expect(fundEtaText(107600, 20000, '2026-12-04')).toBe(`при 20${NB}000${NB}с. в месяц — к концу июня 2027 (6 мес.)`);
    expect(fundEtaText(0, 20000, '2026-12-04')).toBe('нужная сумма собрана');
    expect(fundEtaText(1000, 0, '2026-12-04')).toBeNull();
  });

  it('строители: сотруднику 2, с Цитадели ур. 3 — 3', () => {
    expect(employeeBuilders(2, LEVELS)).toBe(2);
    expect(employeeBuilders(3, LEVELS)).toBe(3);
    expect(buildersText(1, 3, 'ceo')).toBe('Строители: 1 из 3 заняты (= приоритеты недели)');
    expect(buildersText(2, 2, 'employee')).toBe('Строители: 2 из 2 заняты');
    expect(buildersText(4, 2, 'employee')).toBe('Строители: 4 из 2 заняты — больше 2 задач сразу, фокус теряется');
  });
});

describe('битва месяца', () => {
  it('warStars — пороги 50/75/100', () => {
    expect([0, 49, 50, 74, 75, 99, 100, 130].map(warStars)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(warNextText(0)).toBe('до 1-й звезды — план 50%');
    expect(warNextText(2)).toBe('до 3-й звезды — план 100%');
    expect(warNextText(3)).toBe('максимум звёзд');
  });

  it('townPlanPct — среднее min(1, факт/план), без плана — 0', () => {
    expect(townPlanPct([{ fact: 5, plan: 10 }, { fact: 20, plan: 10 }, { fact: 0, plan: 0 }])).toBe(50);
    expect(townPlanPct([])).toBe(0);
  });
});

describe('награды', () => {
  it('сотрудник видит только общие; открытие по порогам', () => {
    const v = achievementViews({ doneTotal: 100, bestStreak: 7, earlyTotal: 9, level: 10 }, 'employee');
    expect(v).toHaveLength(8);
    expect(v.filter(a => a.unlocked).map(a => a.id)).toEqual(['first-100', 'streak-7', 'level-10']);
  });

  it('основатель видит все 12', () => {
    const v = achievementViews({ firesDelegated: 3, delegatedWeekMax: 5, oneOnOneMonthAll: true, strategyWeeksRun: 3 }, 'ceo');
    expect(v).toHaveLength(12);
    expect(v.filter(a => a.unlocked).map(a => a.id)).toEqual(['fire-fighter', 'delegator', 'one-on-one']);
  });
});

describe('начальные данные', () => {
  it('5 городов: smm, dev, cast, sabt, samad — без задач', () => {
    expect(DEFAULT_WORLD.towns.map(t => t.id)).toEqual(['smm', 'dev', 'cast', 'sabt', 'samad']);
    for (const t of DEFAULT_WORLD.towns) {
      expect((t as any).jobs).toBeUndefined();
      const ids = new Set(t.buildings.map(b => b.id));
      expect(ids.size).toBe(t.buildings.length);
      for (const [a, b] of t.roads) {
        expect(ids.has(a)).toBe(true);
        expect(ids.has(b)).toBe(true);
      }
    }
  });

  it('источники зданий из CRM — по ТЗ §5', () => {
    const src = (town: string, name: string) => DEFAULT_WORLD.towns.find(t => t.id === town)!.buildings.find(b => b.name === name)!.source;
    expect(src('smm', 'Заявки')).toEqual({ type: 'new_leads', direction: 'smm' });
    expect(src('smm', 'Договоры')).toEqual({ type: 'won_deals', direction: 'smm' });
    expect(src('smm', 'Публикация')).toEqual({ type: 'content_published' });
    // v3: денег нет — «Оплатили» = сколько клиентов оплатили (штуки).
    expect(src('smm', 'Оплатили')).toEqual({ type: 'paid_clients', direction: 'smm' });
    expect(src('dev', 'Заявки')).toEqual({ type: 'new_leads', direction: 'development' });
    expect(src('dev', 'Сдача')).toEqual({ type: 'won_deals', direction: 'development' });
    expect(src('dev', 'Оплатили')).toEqual({ type: 'paid_clients', direction: 'development' });
    expect(src('smm', 'Съёмка')).toEqual({ type: 'manual' });
    // 05.12.2026: у стартапов всё ручное, кроме «Базы лиц» Namo — число анкет из кастинга CRM.
    const manualOnly = DEFAULT_WORLD.towns.filter(t => ['cast', 'sabt', 'samad'].includes(t.id))
      .every(t => t.buildings.every(b => b.source.type === 'manual' || (t.id === 'cast' && b.name === 'База лиц')));
    expect(manualOnly).toBe(true);
    expect(src('cast', 'База лиц')).toEqual({ type: 'casting_base' });
  });

  it('«сделано» по умолчанию — 0 у всех зданий: цифры из макета в CRM не идут (04.12.2026)', () => {
    // 05.12.2026: кроме MVP Sabt и прототипа Samad — они уже есть (стартовый fact = 1).
    const started = new Set(['sabt/a', 'samad/a']);
    for (const t of DEFAULT_WORLD.towns) {
      for (const b of t.buildings) expect(b.fact).toBe(started.has(`${t.id}/${b.id}`) ? 1 : 0);
    }
  });

  it('стартапы v3 (05.12.2026): дома-продукты, «Платящие клиенты» штуками, база лиц из кастинга, мэр не задан', () => {
    const by = (id: string) => DEFAULT_WORLD.towns.find(t => t.id === id)!;
    const cast = by('cast');
    expect(cast.stage).toBe('Разработка');
    expect(cast.buildings.map(b => b.name)).toEqual(['База лиц', 'Сайт', 'Телеграм-бот', 'Телеграм-канал', 'Платящие клиенты']);
    expect(cast.buildings[0]).toMatchObject({ unit: 'анкет', plan: 300, source: { type: 'casting_base' } });
    expect(cast.buildings.filter(b => b.mode === 'level').map(b => b.plan)).toEqual([10, 10, 10]);
    expect(cast.buildings[4]).toMatchObject({ type: 'bank', unit: 'клиентов', plan: 3, source: { type: 'manual' } });
    expect(by('sabt').stage).toBe('MVP');
    expect(by('sabt').buildings.map(b => [b.name, b.plan])).toEqual([['MVP', 10], ['Instagram', 100], ['Клиенты', 10], ['Платящие клиенты', 5]]);
    expect(by('samad').stage).toBe('Прототип');
    expect(by('samad').buildings.map(b => [b.name, b.plan])).toEqual([['Прототип', 10], ['Пилот', 1], ['Договоры', 2], ['Платящие клиенты', 1]]);
    expect(by('samad').buildings.some(b => /интервью/i.test(b.name))).toBe(false);
    for (const t of DEFAULT_WORLD.towns) {
      expect(t.mayorId).toBeNull();
      for (const [a, b] of t.roads) expect(t.buildings.some(x => x.id === a) && t.buildings.some(x => x.id === b)).toBe(true);
    }
  });

  it('defaultWorld/defaultCitadel — копии, константы не портятся', () => {
    const w = defaultWorld();
    w.towns[0].buildings[0].plan = 999;
    expect(DEFAULT_WORLD.towns[0].buildings[0].plan).toBe(40);
    const c = defaultCitadel();
    c.level = 5;
    expect(DEFAULT_CITADEL.level).toBe(1);
  });

  it('Цитадель по умолчанию', () => {
    // 05.12.2026, «сезон с нуля»: Цитадель с уровня 1, игра считается с 5 декабря.
    // v3: денег нет — суммы на студию нет, золото — результаты бизнесов (штуки).
    expect(DEFAULT_CITADEL).toMatchObject({ title: 'Своя студия', accountId: null, need: 0, level: 1 });
    expect(LEVELS.map(l => l.name)).toEqual(['Котлован', 'Фундамент', 'Стены', 'Башни', 'Флаг']);
    expect(START_DATE).toBe('2026-12-05');
  });

  it('v3: ремесло каждой роли — одна фраза; правила сотрудника — 5 фраз; свойства по умолчанию', () => {
    expect(RULES_SIMPLE).toHaveLength(5);
    expect(RULES_SIMPLE.every(r => r.text.length <= 70 && !/\d/.test(r.text))).toBe(true);
    expect(craftOfRole('video_editor')!.kind).toBe('edit');
    expect(craftOfRole('designer')!.kind).toBe('edit');
    expect(craftOfRole('smm_specialist')!.kind).toBe('smm');
    expect(craftOfRole('stories_checker')!.kind).toBe('smm');
    expect(craftOfRole('videographer')!.kind).toBe('shoot');
    expect(craftOfRole('sales_manager_dev')!.kind).toBe('sales');
    expect(craftOfRole('developer')!.kind).toBe('dev');
    expect(craftOfRole('pm_dev')!.kind).toBe('pm');
    expect(craftOfRole('targetologist')!.kind).toBe('tasks');
    expect(craftOfRole('employee', 'videographer')!.kind).toBe('shoot');
    expect(craftOfRole('founder')).toBeNull();
    expect(CRAFT_RULES.every(c => c.line.split('.').filter(Boolean).length <= 2)).toBe(true);
    expect(DEFAULT_PROPS.filter(p => p.builtIn).map(p => p.id)).toEqual(['internet', 'ai', 'subs', 'tg', 'shift', 'rest', 'laptop', 'camera']);
  });

  it('правила опыта и награды', () => {
    expect(ACHIEVEMENTS).toHaveLength(12);
    expect(XP_RULES[0][1]).toBe('+10 × вес');
    expect(JSON.stringify(XP_RULES)).not.toMatch(/\d\s?(с\.|сомони)/);
    expect(CEO_XP_RULES.map(r => r[1].split(' ')[0])).toEqual(['+30', '+20', '+15', '+25', '+50', '+5']);
  });

  it('defaultLook — одинаково для одного id, аксессуар по роли', () => {
    const a = defaultLook('user-1', 'videographer', 'm');
    expect(defaultLook('user-1', 'videographer', 'm')).toEqual(a);
    expect(a.acc).toBe('camera');
    expect(['short', 'cap', 'curly']).toContain(a.hairStyle);
    expect(['long', 'bun', 'curly']).toContain(defaultLook('user-1', 'smm_specialist', 'f').hairStyle);
    expect(defaultLook('x', 'smm_specialist', 'f').acc).toBe('phone');
    expect(defaultLook('x', 'video_editor', 'm').acc).toBe('headphones');
    expect(defaultLook('x', 'pm_dev', 'm').acc).toBe('clipboard');
    expect(defaultLook('x', 'developer', 'm')).toMatchObject({ acc: 'none', tie: false });
    expect(defaultLook('x', 'sales_manager_smm', 'f').tie).toBe(true);
    expect(defaultLook('x', 'sales_manager_dev', 'm').tie).toBe(true);
    // разные id дают разную внешность хотя бы иногда
    const looks = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => JSON.stringify(defaultLook(id, 'employee', 'm'))));
    expect(looks.size).toBeGreaterThan(1);
  });

  it('roleLabel', () => {
    expect(roleLabel('smm_specialist')).toBe('СММ-специалист');
    expect(roleLabel('videographer')).toBe('Видеограф');
    expect(roleLabel('designer')).toBe('Монтажёр-дизайнер');
    expect(roleLabel(undefined)).toBe('Сотрудник');
  });
});

describe('миграция', () => {
  it('всё IF NOT EXISTS, без разрушающих команд', () => {
    for (const sql of GAME_DDL) {
      expect(sql).toMatch(/IF NOT EXISTS/);
      // «ON DELETE CASCADE» у внешнего ключа — не удаление данных. Из ALTER
      // допустимо только добавление колонки (04.12.2026: "lastLevel").
      const rest = sql.replace(/ALTER TABLE \w+ ADD COLUMN IF NOT EXISTS/g, '');
      expect(rest).not.toMatch(/\b(DROP|TRUNCATE|ALTER|UPDATE)\b|\bDELETE\s+FROM\b/i);
    }
    const tables = GAME_DDL.map(s => /CREATE TABLE IF NOT EXISTS (\w+)/.exec(s)?.[1]).filter(Boolean);
    expect(tables).toEqual(['game_settings', 'game_task_links', 'game_user_state', 'game_events', 'ai_usage', 'game_fact_requests']);
    expect(GAME_DDL.join('\n')).toMatch(/game_fact_requests \(status, "townId"\)/);
    expect(GAME_NOTIFICATION_TYPES).toContain('game_request');
  });

  it('типы уведомлений игры есть в enum', () => {
    const values = Object.values(NotificationType) as string[];
    for (const t of GAME_NOTIFICATION_TYPES) expect(values).toContain(t);
  });
});

describe('фокус основателя: энергия, движение, внимание', () => {
  it('энергия: перегруз, переработки, два бизнеса — низкая, с советом', () => {
    const e = energyOf({ dueWeek: 9, overdue: 2, weekHours: 49, lateMonth: 5, businesses: 2 });
    // 100 − 32 (4 лишних задачи) − 12 (49 ч) − 12 (2 просрочки) − 15 (5 опозданий) − 8 (2 бизнеса) = 21
    expect(e.value).toBe(21);
    expect(e.level).toBe('low');
    expect(e.reasons[0]).toBe('9 задач на неделю при норме 5');
    expect(e.advice).toBe('передайте 3 задачи или сдвиньте сроки');
  });
  it('энергия: всё в норме и отпуск', () => {
    expect(energyOf({ dueWeek: 4, overdue: 0, weekHours: 40, lateMonth: 0, businesses: 1 })).toEqual({ value: 100, level: 'high', reasons: ['нагрузка в норме'], advice: null });
    expect(energyOf({ dueWeek: 9, overdue: 3, weekHours: 0, lateMonth: 0, businesses: 1, away: true }).value).toBe(100);
  });
  it('энергия: совет учитывает род', () => {
    expect(energyOf({ dueWeek: 7, overdue: 0, weekHours: 60, lateMonth: 0, businesses: 1 }, 'f').advice).toContain('ей');
  });
  it('движение: стоит, ускоряется, замедляется, ровно', () => {
    expect(momentumOf({ doneWeek: 0, doneLastWeek: 3, daysIdle: 9 }).dir).toBe('stopped');
    expect(momentumOf({ doneWeek: 0, doneLastWeek: 3, daysIdle: 9 }).text).toBe('стоит 9 дней — нет движения');
    expect(momentumOf({ doneWeek: 12, doneLastWeek: 8, daysIdle: 0 }).dir).toBe('up');
    expect(momentumOf({ doneWeek: 5, doneLastWeek: 8, daysIdle: 1 }).dir).toBe('down');
    expect(momentumOf({ doneWeek: 8, doneLastWeek: 8, daysIdle: 0 }).dir).toBe('flat');
  });
  it('внимание: доли и фразы', () => {
    const a = attentionOf([
      { townId: 'webrand', points: 40, target: 55, daysSince: 0 },
      { townId: 'namo', points: 8, target: 15, daysSince: 2 },
      { townId: 'sabt', points: 2, target: 15, daysSince: 3 },
      { townId: 'samad', points: 0, target: 15, daysSince: 9 },
    ]);
    expect(a.webrand.share).toBe(80);
    expect(a.webrand.text).toBe('в норме: 80% при цели 55%');
    expect(a.sabt.text).toBe('мало внимания: 4% при цели 15%');
    expect(a.samad.text).toBe('9 дней без вашего внимания');
  });
  it('главные ходы: стоящий проект впереди, потом внимание, потом энергия', () => {
    const towns = [
      { townId: 'samad', name: 'Samad', momentum: momentumOf({ doneWeek: 0, doneLastWeek: 0, daysIdle: 10 }), attention: attentionOf([{ townId: 'samad', points: 0, target: 15, daysSince: 10 }]).samad },
      { townId: 'sabt', name: 'Sabt', momentum: momentumOf({ doneWeek: 2, doneLastWeek: 2, daysIdle: 1 }), attention: { share: 3, target: 15, points: 1, daysSince: 2, text: 'мало внимания: 3% при цели 15%' } },
    ];
    const people = [{ userId: 't', name: 'Тимур', energy: energyOf({ dueWeek: 9, overdue: 2, weekHours: 49, lateMonth: 5, businesses: 2 }), overdue: 2 }];
    const m = portfolioMoves(towns, people, ['Шахзод']);
    expect(m.map(x => x.kind)).toEqual(['stalled', 'attention', 'energy']);
    expect(m[0].text).toBe('Samad: стоит 10 дней — нет движения. Дайте задачу или назначьте ответственного');
  });
});


describe('имена в игре (04.12.2026)', () => {
  it('только имя; у тёзок — буква фамилии', () => {
    expect(firstName('  Сабрина  Каримова ')).toBe('Сабрина');
    expect(firstName(null)).toBe('');
    const m = gameNames([
      { id: '1', name: 'Азам Каримов' }, { id: '2', name: 'Азам Набиев' }, { id: '3', name: 'Тимур' }, { id: '4', name: 'Нигина Саидова' },
    ]);
    expect([...m.values()]).toEqual(['Азам К.', 'Азам Н.', 'Тимур', 'Нигина']);
  });

  it('05.12.2026: «Фамилия Имя» — берётся имя (второе слово)', () => {
    expect(firstName('Бобоев Мухаммад')).toBe('Мухаммад');
    expect(firstName('Завков Самад')).toBe('Самад');
    expect(firstName('Исроилзода Фаррух')).toBe('Фаррух');
    expect(firstName('Туразода Сабрина')).toBe('Сабрина');
    expect(firstName('Каримова Нигина')).toBe('Нигина');
    // Обычный порядок не трогаем; оба слова похожи на фамилию — первое.
    expect(firstName('Мухаммад Бобоев')).toBe('Мухаммад');
    expect(firstName('Дмитрий Петров')).toBe('Дмитрий');
    expect(firstName('Бобоев')).toBe('Бобоев');
    // Имя на -ина/-ий тоже «похоже на фамилию» — но после явной фамилии (-ов, -зода…) берётся оно.
    expect(firstName('Петров Дмитрий')).toBe('Дмитрий');
    expect(firstName('Нигина Саидова')).toBe('Нигина');
    expect(firstName('Сабрина Каримова')).toBe('Сабрина');
    expect(nameParts('Бобоев Мухаммад')).toEqual({ first: 'Мухаммад', last: 'Бобоев' });
  });

  it('похоже на фамилию: окончания, короткие слова — нет', () => {
    for (const w of ['Бобоев', 'Завков', 'Каримова', 'Саидова', 'Пушкин', 'Исроилзода', 'Мамедзаде', 'Акопян', 'Шарипиён', 'Вишневский']) {
      expect(looksLikeSurname(w)).toBe(true);
    }
    for (const w of ['Мухаммад', 'Самад', 'Али', 'Ян', 'Ов', 'Тимур']) expect(looksLikeSurname(w)).toBe(false);
  });

  it('тёзки при «Фамилия Имя» — «Имя Ф.» по настоящей фамилии', () => {
    const m = gameNames([
      { id: '1', name: 'Бобоев Мухаммад' }, { id: '2', name: 'Мухаммад Каримов' }, { id: '3', name: 'Туразода Сабрина' },
    ]);
    expect([...m.values()]).toEqual(['Мухаммад Б.', 'Мухаммад К.', 'Сабрина']);
  });
});
