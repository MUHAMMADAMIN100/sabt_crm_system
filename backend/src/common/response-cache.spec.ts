import { cachedResponse, clearResponseCache } from './response-cache';

describe('короткий кэш ответов', () => {
  afterEach(() => jest.useRealTimers());

  it('обычная запись стирается общим сбросом', async () => {
    let n = 0;
    const calc = async () => ++n;
    expect(await cachedResponse('t:plain', 60_000, calc)).toBe(1);
    expect(await cachedResponse('t:plain', 60_000, calc)).toBe(1);
    clearResponseCache();
    expect(await cachedResponse('t:plain', 60_000, calc)).toBe(2);
  });

  it('keepOnChange переживает общий сброс, но живёт не дольше TTL', async () => {
    jest.useFakeTimers({ now: new Date('2026-11-28T06:00:00Z') });
    let n = 0;
    const calc = async () => ++n;
    const opts = { keepOnChange: true };
    expect(await cachedResponse('t:kept', 600_000, calc, opts)).toBe(1);
    clearResponseCache();
    expect(await cachedResponse('t:kept', 600_000, calc, opts)).toBe(1);
    jest.setSystemTime(new Date('2026-11-28T06:10:00Z'));
    expect(await cachedResponse('t:kept', 600_000, calc, opts)).toBe(2);
  });

  it('ошибку keepOnChange не запоминает', async () => {
    let n = 0;
    const opts = { keepOnChange: true };
    await expect(cachedResponse('t:err', 600_000, async () => { n++; throw new Error('x'); }, opts)).rejects.toThrow('x');
    expect(await cachedResponse('t:err', 600_000, async () => ++n, opts)).toBe(2);
  });
});
