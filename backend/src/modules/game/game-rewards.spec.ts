import { GameRewardsService } from './game-rewards.service';
import {
  DEFAULT_REWARDS, buildCoinsView, claimBlock, claimView, coinBalance, coinsWord, goalOf, hasMoney, normalizeCatalog,
  rewardFeedItem, validateGrant, validateRewardCatalog,
} from './game-rewards.logic';
import { GAME_REWARDS_DDL, GAME_REWARD_NOTIFICATION_TYPES } from './game-rewards.ddl';
import { NotificationType } from '../notifications/notification.entity';
import type { RewardDef } from './game.types';

/**
 * «Игра» v3 — монеты и награды без денег (05.12.2026, LOGIC.md §5).
 * Чистые правила + поток заявки на поддельной базе (game_settings, game_reward_claims, game_events).
 */

const founder = { id: 'f1', name: 'Сабит Основатель', role: 'founder', isActive: true };
const azam = { id: 'u1', name: 'Азам Каримов', role: 'video_editor', isActive: true };
const farzod = { id: 'u2', name: 'Фарзод Бобоев', role: 'smm', isActive: true };
const active = [founder, azam, farzod].map(u => ({ ...u, secondaryRole: null, isFounder: u.role === 'founder', gender: null, avatar: null }));

const def = (p: Partial<RewardDef>): RewardDef => ({
  id: 'x', name: 'Приз', icon: 'gift', price: 10, note: '', active: true, stockMonth: null, minLevel: null, public: false, order: 1, ...p,
});

async function throws(fn: () => Promise<any>): Promise<boolean> {
  try {
    await fn();
    return false;
  } catch {
    return true;
  }
}

/** Поддельная база: разбирает SQL сервиса по ключевым фразам. */
function make(opts: { xp?: Record<string, number>; level?: Record<string, number>; settings?: Record<string, any>; broken?: boolean } = {}) {
  const settings: Record<string, any> = { ...(opts.settings || {}) };
  const claims: any[] = [];
  const events: any[] = [];
  const calls = { bells: [] as any[], tg: [] as any[], changed: [] as string[] };
  let seq = 0;
  const now = () => new Date().toISOString();
  const ret = (c: any) => ({ ...c });
  const ds: any = {
    async query(sql: string, p: any[] = []) {
      if (opts.broken) throw new Error('db down');
      if (sql.includes('pg_advisory_xact_lock')) return [];
      if (sql.startsWith('SELECT value FROM game_settings')) return settings[p[0]] !== undefined ? [{ value: settings[p[0]] }] : [];
      if (sql.includes('INSERT INTO game_settings') && sql.includes('jsonb_build_object')) {
        settings[p[0]] = { ...(settings[p[0]] || {}), [p[1]]: p[2] };
        return [];
      }
      if (sql.includes('UPDATE game_settings SET value = value -')) {
        const v = { ...(settings[p[1]] || {}) };
        delete v[p[0]];
        settings[p[1]] = v;
        return [[], 1];
      }
      if (sql.includes('INSERT INTO game_settings')) {
        settings[p[0]] = JSON.parse(p[1]);
        return [];
      }
      if (sql.includes('GROUP BY "userId"')) {
        const ids: string[] = p[0];
        return ids.map(uid => ({
          uid,
          held: claims.filter(c => c.userId === uid && c.status === 'pending').reduce((s, c) => s + c.price, 0),
          spent: claims.filter(c => c.userId === uid && c.status === 'approved').reduce((s, c) => s + c.price, 0),
        }));
      }
      if (sql.includes('GROUP BY "rewardId"')) {
        const out: Record<string, number> = {};
        for (const c of claims.filter(x => x.userId === p[0] && (x.status === 'pending' || x.status === 'approved'))) out[c.rewardId] = (out[c.rewardId] || 0) + 1;
        return Object.entries(out).map(([rewardId, n]) => ({ rewardId, n }));
      }
      if (sql.includes('FROM game_events')) {
        return events.filter(e => e.kind === 'coins' && p[0].includes(e.userId))
          .map(e => ({ uid: e.userId, coins: e.amount, reason: e.text, day: e.at.slice(0, 10), at: e.at }));
      }
      if (sql.includes('INSERT INTO game_events')) {
        events.push({ userId: p[0], actorId: p[1], kind: p[2], amount: p[3], text: p[4], meta: JSON.parse(p[5]), at: now() });
        return [];
      }
      if (sql.includes('INSERT INTO game_reward_claims')) {
        const c = {
          id: `00000000-0000-4000-8000-00000000000${++seq}`, userId: p[0], rewardId: p[1], rewardName: p[2], icon: p[3], price: p[4],
          note: p[5], status: 'pending', reason: null, when: null, decidedBy: null, decidedAt: null, createdAt: now(),
        };
        claims.push(c);
        return [ret(c)];
      }
      if (sql.includes(`SET status = 'cancelled'`)) {
        const c = claims.find(x => x.id === p[0] && x.userId === p[1] && x.status === 'pending');
        if (!c) return [[], 0];
        c.status = 'cancelled';
        return [[ret(c)], 1];
      }
      if (sql.includes('UPDATE game_reward_claims SET status = $2')) {
        const c = claims.find(x => x.id === p[0] && x.status === 'pending');
        if (!c) return [[], 0];
        Object.assign(c, { status: p[1], when: p[2], reason: p[3], decidedBy: p[4], decidedAt: now() });
        return [[ret(c)], 1];
      }
      if (sql.includes('FROM game_reward_claims WHERE id::text = $1')) {
        const c = claims.find(x => x.id === p[0]);
        return c ? [{ userId: c.userId, status: c.status }] : [];
      }
      if (sql.includes('FROM game_reward_claims c')) {
        let list = [...claims];
        if (sql.includes('c."userId"::text = $1')) list = list.filter(c => c.userId === p[0]);
        if (sql.includes('c.status = $')) list = list.filter(c => c.status === 'pending');
        return list.map(c => ({ ...c, userName: active.find(u => u.id === c.userId)?.name, decidedByName: active.find(u => u.id === c.decidedBy)?.name }));
      }
      throw new Error(`unexpected SQL: ${sql.slice(0, 80)}`);
    },
    async transaction(fn: (m: any) => Promise<any>) {
      return fn(ds);
    },
  };
  const data: any = { activeUsers: async () => active };
  const gateway: any = { notifyUser: (id: string) => calls.changed.push(id) };
  const notifications: any = { create: async (n: any) => { calls.bells.push(n); return n; } };
  const telegram: any = { appUrl: 'https://crm', sendToUser: async (id: string, text: string) => { calls.tg.push({ id, text }); } };
  const svc = new GameRewardsService(ds, data, gateway, undefined, notifications, telegram);
  const xp = opts.xp || {};
  const lv = opts.level || {};
  const person = (id: string) => ({ id, xp: xp[id] || 0, weekXp: 0, level: { level: lv[id] || 1 } });
  svc.useXpSource({
    me: async (u: any) => ({ me: person(u.id) } as any),
    team: async () => ({ people: [azam, farzod].map(u => person(u.id)) } as any),
  });
  return { svc, settings, claims, events, calls };
}

const MONEY = /\d\s?(с\.|сомони)/;

describe('Награды — без денег', () => {
  it('суммы денег распознаются, обычные слова — нет', () => {
    for (const s of ['500 с.', 'Премия 500 с', '100 сомони', '$20', '20$', '300 руб', '1 000 с.']) expect(hasMoney(s)).toBe(true);
    for (const s of ['Обед с командой', '1:1 с основателем о росте', 'Уйти на 2 часа раньше', 'Выходной день', '15 сек']) expect(hasMoney(s)).toBe(false);
  });

  it('каталог по умолчанию — 8 неденежных наград, цены из LOGIC', () => {
    const list = validateRewardCatalog(DEFAULT_REWARDS);
    expect(list).toHaveLength(8);
    expect(list.every(r => !hasMoney(r.name) && !hasMoney(r.note))).toBe(true);
    const price = Object.fromEntries(list.map(r => [r.id, r.price]));
    expect(price).toEqual({ early2h: 30, pick_task: 25, hero_week: 40, one_on_one: 40, team_lunch: 60, day_off: 120, course: 100, decor: 15 });
    expect(list.find(r => r.id === 'day_off')!.stockMonth).toBe(1);
  });

  it('каталог: деньги в названии и описании, повтор id, плохая цена и иконка — ошибка', () => {
    expect(() => validateRewardCatalog([def({ name: 'Премия 500 с.' })])).toThrow();
    expect(() => validateRewardCatalog([def({ note: 'на 100 сомони' })])).toThrow();
    expect(() => validateRewardCatalog([def({ id: 'a' }), def({ id: 'a' })])).toThrow();
    expect(() => validateRewardCatalog([def({ price: 0 })])).toThrow();
    expect(() => validateRewardCatalog([def({ price: 1.5 })])).toThrow();
    expect(() => validateRewardCatalog([def({ icon: 'money' as any })])).toThrow();
    expect(() => validateRewardCatalog(Array.from({ length: 31 }, (_, i) => def({ id: `r${i}` })))).toThrow();
    expect(validateRewardCatalog([def({ id: 'b', order: 2 }), def({ id: 'a', order: 1 })]).map(r => r.id)).toEqual(['a', 'b']);
  });

  it('сохранённый каталог: нет записи — по умолчанию, пустой — пустой, битые пропускаются', () => {
    expect(normalizeCatalog(undefined)).toHaveLength(8);
    expect(normalizeCatalog([])).toHaveLength(0);
    expect(normalizeCatalog([def({ id: 'ok' }), { id: 'bad id' }, def({ id: 'ok' })]).map(r => r.id)).toEqual(['ok']);
  });

  it('бонус основателя: 1–100 монет, причина без сумм', () => {
    expect(validateGrant({ coins: 5, reason: 'за рилс' })).toEqual({ coins: 5, reason: 'за рилс' });
    expect(() => validateGrant({ coins: 0, reason: 'x' })).toThrow();
    expect(() => validateGrant({ coins: 101, reason: 'x' })).toThrow();
    expect(() => validateGrant({ coins: 2.5, reason: 'x' })).toThrow();
    expect(() => validateGrant({ coins: 5, reason: '' })).toThrow();
    expect(() => validateGrant({ coins: 5, reason: 'вместо 200 с.' })).toThrow();
  });
});

describe('Награды — схема', () => {
  it('DDL идемпотентна, типы уведомлений есть в enum', () => {
    expect(GAME_REWARDS_DDL.every(sql => /IF NOT EXISTS/.test(sql))).toBe(true);
    const values = Object.values(NotificationType) as string[];
    for (const t of GAME_REWARD_NOTIFICATION_TYPES) expect(values).toContain(t);
  });
});

describe('Монеты — правила', () => {
  it('заработано = опыт/10 + бонусы; минус ждут и потрачено; не меньше 0', () => {
    expect(coinBalance({ xp: 255, granted: 0, held: 0, spent: 0 })).toBe(25);
    expect(coinBalance({ xp: 255, granted: 5, held: 10, spent: 3 })).toBe(17);
    expect(coinBalance({ xp: 10, granted: 0, held: 30, spent: 0 })).toBe(0);
    expect(coinBalance({ xp: -50, granted: 0, held: 0, spent: 0 })).toBe(0);
  });

  it('монета / монеты / монет', () => {
    expect([1, 2, 5, 11, 21, 40].map(n => `${n} ${coinsWord(n)}`)).toEqual(['1 монета', '2 монеты', '5 монет', '11 монет', '21 монета', '40 монет']);
  });

  it('почему нельзя: основатель, монеты, лимит месяца, уровень', () => {
    const lunch = def({ id: 'team_lunch', price: 60, stockMonth: 1 });
    expect(claimBlock(lunch, { balance: 20, level: 3, usedMonth: 0, founder: false })).toBe('ещё 40 монет');
    expect(claimBlock(lunch, { balance: 80, level: 3, usedMonth: 1, founder: false })).toBe('уже брали в этом месяце');
    expect(claimBlock(def({ minLevel: 5 }), { balance: 80, level: 3, usedMonth: 0, founder: false })).toBe('с 5-го уровня');
    expect(claimBlock(lunch, { balance: 80, level: 3, usedMonth: 0, founder: true })).toBe('Награды получает команда');
    expect(claimBlock(lunch, { balance: 80, level: 3, usedMonth: 0, founder: false })).toBeNull();
  });

  it('цель-копилка: выбранная; иначе самая дешёвая из недоступных; всё по карману — самая дорогая', () => {
    const cat = [def({ id: 'a', price: 15 }), def({ id: 'b', price: 60 }), def({ id: 'c', price: 120 })];
    expect(goalOf(cat, 'c', 30, 1)).toMatchObject({ rewardId: 'c', left: 90, pct: 25, chosen: true });
    expect(goalOf(cat, null, 30, 1)).toMatchObject({ rewardId: 'b', left: 30, pct: 50, chosen: false });
    expect(goalOf(cat, null, 500, 1)).toMatchObject({ rewardId: 'c', left: 0, pct: 100 });
    expect(goalOf([], null, 30, 1)).toBeNull();
  });

  it('вид монет: за неделю, последние — новые сверху, не больше 10', () => {
    const grants = Array.from({ length: 12 }, (_, i) => ({ coins: 1, reason: `за ${i}`, day: '2026-12-07', at: `2026-12-07T10:${String(10 + i)}:00.000Z` }));
    const v = buildCoinsView({ xp: 100, weekXp: 40, level: 2, grants, held: 0, spent: 0, weekStart: '2026-12-07', catalog: DEFAULT_REWARDS, goalId: null });
    expect(v.balance).toBe(22);
    expect(v.earnedWeek).toBe(16);
    expect(v.recent).toHaveLength(10);
    expect(v.recent[0].text).toBe('бонус: за 11');
  });

  it('заявка в игре — только имя; лента без чисел монет', () => {
    const c = claimView({
      id: 'c1', userId: 'u1', rewardId: 'team_lunch', rewardName: 'Обед с командой', icon: 'weird', price: 60, note: null, status: 'approved',
      reason: null, when: 'пт', decidedBy: 'f1', decidedAt: '2026-12-05T10:00:00Z', createdAt: '2026-12-04T10:00:00Z', userName: 'Азам Каримов', decidedByName: 'Сабит Основатель',
    });
    expect(c).toMatchObject({ userName: 'Азам', decidedByName: 'Сабит', icon: 'gift', note: '' });
    const f = rewardFeedItem({ userId: 'u1', userName: 'Азам Каримов', actorName: 'Сабит Основатель', kind: 'coins', text: 'за рилс', createdAt: 'x' })!;
    expect(f).toMatchObject({ name: 'Азам', amount: 0, text: 'бонус от основателя: «за рилс»' });
    expect(rewardFeedItem({ userId: 'u1', userName: 'Азам', actorName: null, kind: 'reward', text: 'Обед с командой', createdAt: 'x' })!.kind).toBe('reward');
    expect(rewardFeedItem({ userId: 'u1', userName: 'Азам', actorName: null, kind: 'praise', text: '', createdAt: 'x' })).toBeNull();
  });
});

describe('GameRewardsService — поток заявки', () => {
  it('магазин сотрудника: баланс из опыта, только активные, почему нельзя, без денег', async () => {
    const { svc } = make({ xp: { u1: 450 }, settings: { rewards: [...DEFAULT_REWARDS, def({ id: 'off', active: false })] } });
    const v = await svc.view(azam as any);
    expect(v.coins.balance).toBe(45);
    expect(v.catalog.some(r => r.id === 'off')).toBe(false);
    expect(v.catalog.find(r => r.id === 'early2h')).toMatchObject({ canClaim: true, why: null });
    expect(v.catalog.find(r => r.id === 'team_lunch')).toMatchObject({ canClaim: false, why: 'ещё 15 монет' });
    expect(v.toReview).toHaveLength(0);
    expect(MONEY.test(JSON.stringify(v))).toBe(false);
  });

  it('заявка: монеты замораживаются, основателю колокольчик game_reward и Telegram', async () => {
    const { svc, claims, calls } = make({ xp: { u1: 450 } });
    const c = await svc.claim(azam as any, { rewardId: 'early2h', note: 'в пятницу' });
    expect(c).toMatchObject({ status: 'pending', price: 30, userName: 'Азам', note: 'в пятницу' });
    expect(claims).toHaveLength(1);
    expect(calls.bells.map(b => [b.userId, b.type])).toEqual([['f1', 'game_reward']]);
    expect(calls.tg[0].id).toBe('f1');
    expect(calls.changed).toContain('u1');
    const v = await svc.view(azam as any);
    expect(v.coins).toMatchObject({ balance: 15, held: 30 });
    expect(v.claims).toHaveLength(1);
  });

  it('не хватает монет, лимит месяца, основатель, «Войти как», деньги в пожелании — отказ без записи', async () => {
    const { svc, claims } = make({ xp: { u1: 2000, f1: 5000 } });
    expect(await throws(() => svc.claim(azam as any, { rewardId: 'day_off' }))).toBe(false);
    expect(await throws(() => svc.claim(azam as any, { rewardId: 'day_off' }))).toBe(true); // stockMonth 1
    expect(await throws(() => svc.claim(azam as any, { rewardId: 'nope' }))).toBe(true);
    expect(await throws(() => svc.claim(farzod as any, { rewardId: 'early2h' }))).toBe(true); // 0 монет
    expect(await throws(() => svc.claim(founder as any, { rewardId: 'decor' }))).toBe(true);
    expect(await throws(() => svc.claim({ ...azam, impersonatorId: 'f1' } as any, { rewardId: 'decor' }))).toBe(true);
    expect(await throws(() => svc.claim(azam as any, { rewardId: 'decor', note: 'или 100 сомони' }))).toBe(true);
    expect(claims).toHaveLength(1);
  });

  it('отменить может только автор, пока ждёт; монеты возвращаются', async () => {
    const { svc } = make({ xp: { u1: 450, u2: 450 } });
    const c = await svc.claim(azam as any, { rewardId: 'early2h' });
    expect(await throws(() => svc.cancel(farzod as any, c.id))).toBe(true);
    expect((await svc.cancel(azam as any, c.id)).status).toBe('cancelled');
    expect(await throws(() => svc.cancel(azam as any, c.id))).toBe(true);
    expect((await svc.view(azam as any)).coins).toMatchObject({ balance: 45, held: 0 });
  });

  it('основатель вручает: публичная — в ленту, сотруднику game_reward_decided; повторно — нельзя', async () => {
    const { svc, events, calls } = make({ xp: { u1: 700 } });
    const c = await svc.claim(azam as any, { rewardId: 'team_lunch' });
    expect(await throws(() => svc.approve(azam as any, c.id, {}))).toBe(true);
    const done = await svc.approve(founder as any, c.id, { when: 'пт, 15 дек' });
    expect(done).toMatchObject({ status: 'approved', when: 'пт, 15 дек', decidedByName: 'Сабит' });
    expect(events.map(e => [e.kind, e.userId, e.text])).toEqual([['reward', 'u1', 'Обед с командой']]);
    expect(calls.bells.filter(b => b.userId === 'u1').map(b => b.type)).toEqual(['game_reward_decided']);
    expect(await throws(() => svc.approve(founder as any, c.id, {}))).toBe(true);
    expect((await svc.view(azam as any)).coins).toMatchObject({ balance: 10, held: 0 });
  });

  it('непубличная награда в ленту не идёт; отказ возвращает монеты', async () => {
    const { svc, events } = make({ xp: { u1: 450 } });
    const a = await svc.claim(azam as any, { rewardId: 'early2h' });
    await svc.approve(founder as any, a.id, {});
    expect(events).toHaveLength(0);
    const b = await svc.claim(azam as any, { rewardId: 'decor' });
    const r = await svc.reject(founder as any, b.id, { reason: 'в другой раз' });
    expect(r).toMatchObject({ status: 'rejected', reason: 'в другой раз' });
    expect((await svc.view(azam as any)).coins).toMatchObject({ balance: 15, held: 0 });
    expect(await throws(() => svc.reject(founder as any, b.id, {}))).toBe(true);
  });

  it('основателю — ждущие решения; pendingClaims для команды и карты', async () => {
    const { svc } = make({ xp: { u1: 450 } });
    await svc.claim(azam as any, { rewardId: 'early2h' });
    expect((await svc.view(founder as any)).toReview.map(c => c.userName)).toEqual(['Азам']);
    expect((await svc.pendingClaims()).map(c => c.rewardId)).toEqual(['early2h']);
  });

  it('бонус монетами: событие coins, сотруднику колокольчик; себе и с суммой денег — нельзя', async () => {
    const { svc, events, calls } = make({ xp: { u1: 100 } });
    const coins = await svc.grant(founder as any, { userId: 'u1', coins: 5, reason: 'за отличный рилс' });
    expect(coins.balance).toBe(15);
    expect(coins.recent[0]).toMatchObject({ delta: 5, text: 'бонус: за отличный рилс' });
    expect(events.map(e => [e.kind, e.amount])).toEqual([['coins', 5]]);
    expect(calls.bells.map(b => [b.userId, b.type])).toEqual([['u1', 'game_reward_decided']]);
    expect(await throws(() => svc.grant(founder as any, { userId: 'f1', coins: 5, reason: 'x' }))).toBe(true);
    expect(await throws(() => svc.grant(founder as any, { userId: 'u1', coins: 5, reason: '+300 с.' }))).toBe(true);
    expect(await throws(() => svc.grant(azam as any, { userId: 'u2', coins: 5, reason: 'x' }))).toBe(true);
    expect((await svc.balances({ u1: 100, u2: 0 }))).toEqual({ u1: 15, u2: 0 });
  });

  it('каталог сохраняет только основатель и без денег; магазин сразу его видит', async () => {
    const { svc, settings } = make({ xp: { u1: 450 } });
    expect(await throws(() => svc.saveCatalog(azam as any, [def({ id: 'a' })]))).toBe(true);
    expect(await throws(() => svc.saveCatalog(founder as any, [def({ id: 'a', name: 'Бонус 500 с.' })]))).toBe(true);
    await svc.saveCatalog(founder as any, [def({ id: 'pizza', name: 'Пицца в офис', icon: 'cup', price: 20, public: true })]);
    expect(settings.rewards.map((r: any) => r.id)).toEqual(['pizza']);
    expect((await svc.view(azam as any)).catalog.map(r => r.id)).toEqual(['pizza']);
    expect((await svc.activeCatalog()).map(r => r.name)).toEqual(['Пицца в офис']);
  });

  it('цель-копилка: выбрать и снять', async () => {
    const { svc } = make({ xp: { u1: 450 } });
    expect((await svc.setGoal(azam as any, { rewardId: 'day_off' })).goal).toMatchObject({ rewardId: 'day_off', left: 75, chosen: true });
    expect((await svc.setGoal(azam as any, { rewardId: null })).goal).toMatchObject({ rewardId: 'team_lunch', chosen: false });
    expect(await throws(() => svc.setGoal(azam as any, { rewardId: 'nope' }))).toBe(true);
  });

  it('сбой базы — пустые монеты для «Моего города», игра не падает', async () => {
    const { svc } = make({ broken: true });
    expect(await svc.coinsFor('u1', { xp: 500 })).toEqual({ balance: 0, held: 0, earnedWeek: 0, recent: [], goal: null });
    expect(await svc.pendingClaims()).toEqual([]);
  });
});
