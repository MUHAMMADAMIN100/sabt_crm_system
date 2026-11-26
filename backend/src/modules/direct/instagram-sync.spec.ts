import { parseConversations, parseMessageRefs, parseTime, syncedEvent } from './instagram-sync';
import { DirectSync, SYNC_MAX_CONVERSATIONS } from './direct-sync.service';

/**
 * Подтягивание переписок, о которых Meta не прислала уведомление (26.11.2026):
 * чаты в «Запросах» Instagram и пропущенные вебхуки. Conversations API:
 * /me/conversations → /{conversation}?fields=messages → /{message}?fields=…
 */
describe('разбор ответов Conversations API', () => {
  it('время: ISO с +0000, unix-секунды числом и строкой; мусор — null', () => {
    expect(parseTime('2026-11-26T10:00:00+0000')?.toISOString()).toBe('2026-11-26T10:00:00.000Z');
    expect(parseTime(1795000000)?.toISOString()).toBe(new Date(1795000000 * 1000).toISOString());
    expect(parseTime('1795000000')?.toISOString()).toBe(new Date(1795000000 * 1000).toISOString());
    expect(parseTime('вчера')).toBeNull();
    expect(parseTime(null)).toBeNull();
  });

  it('список переписок: id и время обновления; битые элементы пропускаются', () => {
    const r = parseConversations({ data: [{ id: 'c1', updated_time: '2026-11-26T10:00:00+0000' }, { id: 'c2' }, 'x'] });
    expect(r).toEqual([{ id: 'c1', updatedAt: new Date('2026-11-26T10:00:00Z') }]);
  });

  it('сообщения переписки: id и время', () => {
    const r = parseMessageRefs({ id: 'c1', messages: { data: [{ id: 'm1', created_time: '2026-11-26T10:00:00+0000' }, { id: 'm2' }] } });
    expect(r).toEqual([{ id: 'm1', createdAt: new Date('2026-11-26T10:00:00Z') }]);
  });

  const base = { id: 'mid.1', created_time: '2026-11-26T10:00:00+0000' };

  it('сообщение клиента — входящее, собеседник — отправитель', () => {
    const e = syncedEvent('acc', { ...base, from: { id: 'client', username: 'alisher' }, to: { data: [{ id: 'acc' }] }, message: 'Здравствуйте' });
    expect(e).toEqual({
      kind: 'message', outgoing: false, accountId: 'acc', contactId: 'client', externalId: 'mid.1',
      sentAt: new Date('2026-11-26T10:00:00Z'), text: 'Здравствуйте', attachments: [], replyToId: null,
    });
  });

  it('сообщение агентства (из приложения) — исходящее, собеседник — получатель', () => {
    const e = syncedEvent('acc', { ...base, from: { id: 'acc' }, to: { data: [{ id: 'client' }] }, message: 'Добрый день!' });
    expect(e).toMatchObject({ outgoing: true, contactId: 'client', text: 'Добрый день!' });
  });

  it('вложения: фото, видео, голосовое, файл, публикация, сторис; без текста и вложений — «не поддерживается»', () => {
    const e = syncedEvent('acc', {
      ...base, from: { id: 'client' }, to: { data: [{ id: 'acc' }] },
      attachments: { data: [
        { image_data: { url: 'https://cdn.fbsbx.com/i.jpg' } },
        { video_data: { url: 'https://cdn.fbsbx.com/v.mp4' } },
        { mime_type: 'audio/mpeg', file_url: 'https://cdn.fbsbx.com/a.mp4' },
        { mime_type: 'application/pdf', file_url: 'https://cdn.fbsbx.com/f.pdf', name: 'КП.pdf' },
      ] },
      shares: { data: [{ link: 'https://www.instagram.com/p/xyz' }] },
      story: { mention: { link: 'https://cdn.fbsbx.com/s.jpg' } },
    });
    expect(e && e.kind === 'message' && e.attachments.map(a => [a.kind, a.url])).toEqual([
      ['image', 'https://cdn.fbsbx.com/i.jpg'],
      ['video', 'https://cdn.fbsbx.com/v.mp4'],
      ['audio', 'https://cdn.fbsbx.com/a.mp4'],
      ['file', 'https://cdn.fbsbx.com/f.pdf'],
      ['share', 'https://www.instagram.com/p/xyz'],
      ['story', 'https://cdn.fbsbx.com/s.jpg'],
    ]);
    const empty = syncedEvent('acc', { ...base, from: { id: 'client' }, to: { data: [{ id: 'acc' }] } });
    expect(empty && empty.kind === 'message' && empty.attachments.map(a => a.kind)).toEqual(['unsupported']);
  });

  it('без отправителя, получателя или времени — не событие', () => {
    expect(syncedEvent('acc', { ...base, to: { data: [{ id: 'acc' }] }, message: 'x' })).toBeNull();
    expect(syncedEvent('acc', { ...base, from: { id: 'client' }, message: 'x' })).toBeNull();
    expect(syncedEvent('acc', { id: 'm', from: { id: 'client' }, to: { data: [{ id: 'acc' }] }, message: 'x' })).toBeNull();
  });
});

describe('DirectSync — подтягивание переписок', () => {
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const account = { accountId: 'acc', token: 't', invalid: false, primary: true, key: 'instagram' };

  function make(convs: { id: string; updatedAt: Date }[], messages: Record<string, { id: string; createdAt: Date }[]>) {
    const s: any = Object.create(DirectSync.prototype);
    s.logger = { warn: jest.fn(), log: jest.fn() };
    s.seen = new Map();
    s.instagram = {
      accounts: jest.fn(async () => [account]),
      conversations: jest.fn(async () => convs),
      conversationMessages: jest.fn(async (_a: any, id: string) => messages[id] ?? []),
      message: jest.fn(async (_a: any, mid: string) => ({
        id: mid, created_time: iso(now - 60_000), from: { id: 'client' }, to: { data: [{ id: 'acc' }] }, message: `текст ${mid}`,
      })),
    };
    s.direct = {
      unknownMessageIds: jest.fn(async (ids: string[]) => ids.filter(i => i.startsWith('new'))),
      applySynced: jest.fn(async () => undefined),
    };
    return s;
  }

  it('берёт переписки, обновлённые за сутки; качает только неизвестные CRM сообщения; отдаёт их по порядку', async () => {
    const s = make(
      [{ id: 'c1', updatedAt: new Date(now - 60_000) }, { id: 'old', updatedAt: new Date(now - 30 * 3600_000) }],
      { c1: [{ id: 'new2', createdAt: new Date(now - 30_000) }, { id: 'known', createdAt: new Date(now - 50_000) }, { id: 'new1', createdAt: new Date(now - 90_000) }] },
    );
    await s.syncAccount(account);
    expect(s.instagram.conversationMessages).toHaveBeenCalledTimes(1);
    expect(s.instagram.conversationMessages).toHaveBeenCalledWith(account, 'c1');
    expect(s.instagram.message.mock.calls.map((c: any[]) => c[1]).sort()).toEqual(['new1', 'new2']);
    expect(s.direct.applySynced).toHaveBeenCalledTimes(1);
    expect(s.direct.applySynced.mock.calls[0][0].map((e: any) => e.externalId)).toHaveLength(2);
  });

  it('переписку с тем же временем обновления второй раз не трогает', async () => {
    const s = make([{ id: 'c1', updatedAt: new Date(now - 60_000) }], { c1: [{ id: 'new1', createdAt: new Date(now - 60_000) }] });
    await s.syncAccount(account);
    await s.syncAccount(account);
    expect(s.instagram.conversationMessages).toHaveBeenCalledTimes(1);
  });

  it('сообщения старше суток не тянет (старую переписку не переносим)', async () => {
    const s = make([{ id: 'c1', updatedAt: new Date(now - 60_000) }], { c1: [{ id: 'new-old', createdAt: new Date(now - 30 * 3600_000) }] });
    await s.syncAccount(account);
    expect(s.instagram.message).not.toHaveBeenCalled();
    expect(s.direct.applySynced).not.toHaveBeenCalled();
  });

  it(`за один проход — не больше ${SYNC_MAX_CONVERSATIONS} переписок, остальные — в следующий`, async () => {
    const convs = Array.from({ length: SYNC_MAX_CONVERSATIONS + 5 }, (_, i) => ({ id: `c${i}`, updatedAt: new Date(now - (i + 1) * 1000) }));
    const s = make(convs, {});
    await s.syncAccount(account);
    expect(s.instagram.conversationMessages).toHaveBeenCalledTimes(SYNC_MAX_CONVERSATIONS);
    await s.syncAccount(account);
    expect(s.instagram.conversationMessages).toHaveBeenCalledTimes(SYNC_MAX_CONVERSATIONS + 5);
  });

  it('сбой одной переписки не мешает другим; сбойная повторится в следующий раз', async () => {
    const s = make([{ id: 'bad', updatedAt: new Date(now - 1000) }, { id: 'c1', updatedAt: new Date(now - 2000) }], {});
    s.instagram.conversationMessages = jest.fn(async (_a: any, id: string) => { if (id === 'bad') throw new Error('Meta 500'); return []; });
    await s.syncAccount(account);
    expect(s.seen.has('bad')).toBe(false);
    expect(s.seen.has('c1')).toBe(true);
  });

  it('аккаунт с недействительным ключом или без id — пропускается', async () => {
    const s = make([], {});
    s.instagram.accounts = jest.fn(async () => [{ ...account, invalid: true }, { ...account, accountId: null }]);
    s.syncAccount = jest.fn();
    await s.run();
    expect(s.syncAccount).not.toHaveBeenCalled();
  });
});
