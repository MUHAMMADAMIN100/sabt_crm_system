import { createHash, createHmac } from 'crypto';
import { describeWebhook, parseInstagramWebhook } from './instagram-events';
import { isMediaLink, signedByMeta, MessengerError } from './meta-http';
import { failureOf, messagePreview, replyUntil, splitText } from './direct-text';
import { DirectFiles } from './direct-files';
import { DirectService, snippetOf } from './direct.service';
import { InstagramApi, openToken, sealToken } from './instagram.api';
import { bindsOnReply, canLead, canReply, canTransfer, clearsUnreadOnOpen, isSalesManager, isTop } from './direct-access';

const ACCOUNT = '17841400000000001';
const CLIENT = '987654321';

const envelope = (messaging: unknown[]) => ({ object: 'instagram', entry: [{ id: ACCOUNT, time: 1, messaging }] });

describe('parseInstagramWebhook — разбор уведомлений Instagram', () => {
  it('сообщение клиента: текст, отправитель — собеседник, время из timestamp', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1762240000000, message: { mid: 'm1', text: 'Сколько стоит сайт?' } },
    ]));
    expect(event).toMatchObject({ kind: 'message', outgoing: false, contactId: CLIENT, accountId: ACCOUNT, externalId: 'm1', text: 'Сколько стоит сайт?' });
    expect((event as any).sentAt.getTime()).toBe(1762240000000);
  });

  it('эхо (is_echo) — исходящее, переписка с получателем', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: ACCOUNT }, recipient: { id: CLIENT }, timestamp: 1, message: { mid: 'm2', text: 'Здравствуйте!', is_echo: true } },
    ]));
    expect(event).toMatchObject({ kind: 'message', outgoing: true, contactId: CLIENT });
  });

  it('кнопка «Тестировать» Meta шлёт формат changes — он тоже читается', () => {
    const body = { object: 'instagram', entry: [{ id: '0', time: 1, changes: [{ field: 'messages', value: {
      sender: { id: '12334' }, recipient: { id: '23245' }, timestamp: '1527459824', message: { mid: 'random_mid', text: 'random_text' },
    } }] }] };
    const events = parseInstagramWebhook(body);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'message', externalId: 'random_mid', text: 'random_text', accountId: '0' });
  });

  it('вложения: фото, голосовое, рилс, неизвестное', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, message: { mid: 'm3', attachments: [
        { type: 'image', payload: { url: 'https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1' } },
        { type: 'audio', payload: { url: 'https://cdn.fbsbx.com/v/a.mp4' } },
        { type: 'ig_reel', payload: { url: 'https://www.instagram.com/reel/x', title: 'Подпись' } },
        { type: 'weird_new_type', payload: {} },
      ] } },
    ]));
    expect((event as any).attachments.map((a: any) => a.kind)).toEqual(['image', 'audio', 'reel', 'unsupported']);
    expect((event as any).attachments[2].title).toBe('Подпись');
  });

  it('ответ на сторис агентства — сторис первой во вложениях', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, message: { mid: 'm4', text: '🔥', reply_to: { story: { url: 'https://cdn.fbsbx.com/s.mp4', id: 's1' } } } },
    ]));
    expect((event as any).attachments[0]).toMatchObject({ kind: 'story', url: 'https://cdn.fbsbx.com/s.mp4' });
  });

  it('ссылка не http(s) не пропускается — защита от javascript:', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, message: { mid: 'm5', attachments: [{ type: 'image', payload: { url: 'javascript:alert(1)' } }] } },
    ]));
    expect((event as any).attachments[0].url).toBeNull();
  });

  it('удаление, реакция, снятие реакции, прочтение', () => {
    const events = parseInstagramWebhook(envelope([
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, message: { mid: 'm6', is_deleted: true } },
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, reaction: { mid: 'm2', action: 'react', emoji: '😍' } },
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, reaction: { mid: 'm2', action: 'unreact' } },
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, read: { mid: 'm2' } },
    ]));
    expect(events.map(e => e.kind)).toEqual(['deleted', 'reaction', 'reaction', 'read']);
    expect((events[1] as any).emoji).toBe('😍');
    expect((events[2] as any).emoji).toBeNull();
    expect((events[1] as any).byContact).toBe(true);
  });

  it('чужой объект и битые элементы не ломают разбор', () => {
    expect(parseInstagramWebhook({ object: 'page', entry: [] })).toEqual([]);
    expect(parseInstagramWebhook(null)).toEqual([]);
    const events = parseInstagramWebhook(envelope([null, { sender: {} }, { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, message: { text: 'без mid' } },
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, message: { mid: 'ok', text: 'норм' } }]));
    expect(events.map((e: any) => e.externalId)).toEqual(['ok']);
  });

  it('описание для журнала не содержит слов клиента', () => {
    const line = describeWebhook(envelope([{ sender: { id: CLIENT }, recipient: { id: ACCOUNT }, message: { mid: 'x', text: 'секретный текст' } }]));
    expect(line).not.toContain('секретный');
    expect(line).toContain('object=instagram');
  });
});

describe('signedByMeta — подпись уведомления', () => {
  const secret = 'app-secret';
  const body = Buffer.from(JSON.stringify({ object: 'instagram', entry: [] }));
  const sign = (b: Buffer, s = secret) => `sha256=${createHmac('sha256', s).update(b).digest('hex')}`;

  it('верная подпись сырого тела — принимаем', () => {
    expect(signedByMeta(body, sign(body), secret)).toBe(true);
  });
  it('чужой секрет, изменённое тело, нет подписи, нет секрета — отказ', () => {
    expect(signedByMeta(body, sign(body, 'other'), secret)).toBe(false);
    expect(signedByMeta(Buffer.from(body.toString() + ' '), sign(body), secret)).toBe(false);
    expect(signedByMeta(body, undefined, secret)).toBe(false);
    expect(signedByMeta(body, sign(body), '')).toBe(false);
    expect(signedByMeta(undefined, sign(body), secret)).toBe(false);
  });
});

describe('splitText — 1000 байт на сообщение Instagram', () => {
  it('короткий текст — одно сообщение', () => {
    expect(splitText('  Привет  ')).toEqual(['Привет']);
  });
  it('длинный русский текст режется по словам, каждая часть ≤ 1000 байт', () => {
    const text = Array.from({ length: 200 }, (_, i) => `слово${i}`).join(' ');
    const parts = splitText(text);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(Buffer.byteLength(part)).toBeLessThanOrEqual(1000);
    expect(parts.join(' ')).toBe(text);
  });
  it('эмодзи не режется пополам, слово без пробелов режется по пределу', () => {
    const parts = splitText('😀'.repeat(400));
    for (const part of parts) {
      expect(Buffer.byteLength(part)).toBeLessThanOrEqual(1000);
      expect(part).not.toMatch(/�/);
    }
    expect(parts.join('')).toBe('😀'.repeat(400));
  });
});

describe('окно ответа и коды ошибок', () => {
  it('ответить можно 24 часа после последнего сообщения клиента', () => {
    expect(replyUntil({ lastIncomingAt: new Date('2026-11-04T10:00:00Z') })!.toISOString()).toBe('2026-11-05T10:00:00.000Z');
    expect(replyUntil({ lastIncomingAt: null })).toBeNull();
  });
  it('коды Meta переводятся для людей', () => {
    expect(failureOf(new MessengerError(190, null, ''))).toBe('TOKEN_INVALID');
    expect(failureOf(new MessengerError(10, 2534022, ''))).toBe('WINDOW_CLOSED');
    expect(failureOf(new MessengerError(551, null, ''))).toBe('UNAVAILABLE');
    expect(failureOf(new MessengerError(0, null, ''))).toBe('NETWORK');
    expect(failureOf(new Error('x'))).toBe('REJECTED');
  });
  it('превью: текст, вложение, удалённое', () => {
    expect(messagePreview({ text: 'Здравствуйте' }, [])).toBe('Здравствуйте');
    expect(messagePreview({ text: null }, ['audio'])).toBe('Голосовое сообщение');
    expect(messagePreview({ text: 'x', deletedAt: new Date() }, [])).toBe('Сообщение удалено');
  });
});

describe('isMediaLink — качаем только с серверов Meta', () => {
  it('cdn Meta — да; чужие хосты, http и внутренняя сеть — нет', () => {
    expect(isMediaLink('https://lookaside.fbsbx.com/x', 'graph.instagram.com')).toBe(true);
    expect(isMediaLink('https://scontent.cdninstagram.com/v/x.jpg', 'graph.instagram.com')).toBe(true);
    expect(isMediaLink('http://lookaside.fbsbx.com/x', 'graph.instagram.com')).toBe(false);
    expect(isMediaLink('https://evil.com/fbsbx.com', 'graph.instagram.com')).toBe(false);
    expect(isMediaLink('https://fbsbx.com.evil.com/x', 'graph.instagram.com')).toBe(false);
    expect(isMediaLink('http://169.254.169.254/latest', 'graph.instagram.com')).toBe(false);
    expect(isMediaLink('не ссылка', 'graph.instagram.com')).toBe(false);
  });
});

describe('DirectFiles — проверка файлов и подписанные ссылки', () => {
  const files = new DirectFiles();
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const pdf = Buffer.from('%PDF-1.7 ...');

  it('JPG и PDF принимаются, тип — по первым байтам', () => {
    expect(files.checkOutgoing({ originalname: 'kp.pdf', size: pdf.length, buffer: pdf }).kind).toBe('file');
    expect(files.checkOutgoing({ originalname: 'photo.JPEG', size: jpg.length, buffer: jpg })).toMatchObject({ kind: 'image', extension: '.jpg' });
  });
  it('подмена расширения, чужой тип и пустой файл — отказ', () => {
    expect(() => files.checkOutgoing({ originalname: 'virus.pdf', size: jpg.length, buffer: jpg })).toThrow();
    expect(() => files.checkOutgoing({ originalname: 'page.html', size: 3, buffer: Buffer.from('<a>') })).toThrow();
    expect(() => files.checkOutgoing(undefined)).toThrow();
  });
  it('русское имя файла не превращается в кракозябры', () => {
    const latin1 = Buffer.from('КП WebRand.pdf', 'utf8').toString('latin1');
    expect(files.checkOutgoing({ originalname: latin1, size: pdf.length, buffer: pdf }).name).toBe('КП WebRand.pdf');
  });
  it('подписанная ссылка работает сутки и только для своего файла', () => {
    const now = Date.now();
    const path = files.signedPath('media', 'abc', now);
    const url = new URL(`http://x${path}`);
    const e = url.searchParams.get('e')!;
    const s = url.searchParams.get('s')!;
    expect(files.verify('media', 'abc', e, s, now)).toBe(true);
    expect(files.verify('media', 'other', e, s, now)).toBe(false);
    expect(files.verify('avatar', 'abc', e, s, now)).toBe(false);
    expect(files.verify('media', 'abc', e, s, now + 26 * 60 * 60 * 1000)).toBe(false);
    expect(files.verify('media', 'abc', e, 'forged', now)).toBe(false);
  });
  it('в пределах часа ссылка одна и та же — браузер берёт файл из кэша', () => {
    const hour = Math.floor(Date.now() / 3_600_000) * 3_600_000;
    expect(files.signedPath('avatar', 'x', hour + 1_000)).toBe(files.signedPath('avatar', 'x', hour + 3_500_000));
    expect(files.signedPath('avatar', 'x', hour + 1_000)).not.toBe(files.signedPath('avatar', 'x', hour + 3_700_000));
  });
});

describe('кто ведёт чат — правила закрепления (решение владельца 06.11.2026)', () => {
  const smm = { id: 'smm', role: 'sales_manager_smm' };
  const dev = { id: 'dev', role: 'sales_manager_dev' };
  const designerSales = { id: 'ds', role: 'designer', secondaryRole: 'sales_manager_dev' };
  const admin = { id: 'adm', role: 'admin' };
  const founder = { id: 'fnd', role: 'founder' };
  const adminAlsoSales = { id: 'adm2', role: 'admin', secondaryRole: 'sales_manager_smm' };
  const designer = { id: 'des', role: 'designer' };

  it('менеджер продаж — по основной или второй роли; руководство им не считается', () => {
    expect(isSalesManager(smm)).toBe(true);
    expect(isSalesManager(dev)).toBe(true);
    expect(isSalesManager(designerSales)).toBe(true);
    expect(isSalesManager(designer)).toBe(false);
    expect(isSalesManager(admin)).toBe(false);
    expect(isSalesManager(adminAlsoSales)).toBe(false);
    expect(isTop(founder)).toBe(true);
    expect(isTop(smm)).toBe(false);
  });

  it('первый ответ менеджера продаж в свободном чате закрепляет; руководство — нет', () => {
    expect(bindsOnReply(smm, null)).toBe(true);
    expect(bindsOnReply(designerSales, null)).toBe(true);
    expect(bindsOnReply(admin, null)).toBe(false);
    expect(bindsOnReply(founder, null)).toBe(false);
    expect(bindsOnReply(adminAlsoSales, null)).toBe(false);
    // уже закреплён — второй ответ ничего не меняет
    expect(bindsOnReply(dev, 'smm')).toBe(false);
  });

  it('закреплённый чат пишет только его менеджер и руководство; свободный — любой', () => {
    expect(canReply(smm, null)).toBe(true);
    expect(canReply(dev, null)).toBe(true);
    expect(canReply(smm, 'smm')).toBe(true);
    expect(canReply(dev, 'smm')).toBe(false);
    expect(canReply(designerSales, 'smm')).toBe(false);
    expect(canReply(admin, 'smm')).toBe(true);
    expect(canReply(founder, 'smm')).toBe(true);
  });

  it('передать чат: руководство — любой, менеджер — только свой', () => {
    expect(canTransfer(admin, 'smm')).toBe(true);
    expect(canTransfer(founder, null)).toBe(true);
    expect(canTransfer(smm, 'smm')).toBe(true);
    expect(canTransfer(dev, 'smm')).toBe(false);
    // свободный чат менеджер не «передаёт» — он закрепляется ответом
    expect(canTransfer(smm, null)).toBe(false);
  });

  it('вести клиентов может только работающий менеджер продаж с доступом к «Директу»', () => {
    expect(canLead({ ...smm, isActive: true, isBlocked: false })).toBe(true);
    expect(canLead(designerSales)).toBe(true);
    expect(canLead({ ...smm, isActive: false })).toBe(false); // уволен
    expect(canLead({ ...smm, isBlocked: true })).toBe(false); // заблокирован
    expect(canLead({ ...smm, deniedPermissions: ['clients.view'] })).toBe(false); // доступ к Базе клиентов отняли
    expect(canLead(designer)).toBe(false);
    expect(canLead(admin)).toBe(false);
  });
});

describe('инструменты чата (13.11.2026)', () => {
  const files = new DirectFiles();
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(16)]);

  it('видео MP4 и MOV принимаются как видео, подделка — нет', () => {
    expect(files.checkOutgoing({ originalname: 'ролик.mp4', size: mp4.length, buffer: mp4 })).toMatchObject({ kind: 'video', extension: '.mp4' });
    expect(files.checkOutgoing({ originalname: 'clip.MOV', size: mp4.length, buffer: mp4 })).toMatchObject({ kind: 'video', extension: '.mov' });
    expect(() => files.checkOutgoing({ originalname: 'fake.mp4', size: 5, buffer: Buffer.from('hello') })).toThrow();
    expect(() => files.checkOutgoing({ originalname: 'big.mp4', size: 26 * 1024 * 1024, buffer: mp4 })).toThrow(/25 МБ/);
  });

  it('кусок текста вокруг найденного: с многоточиями, без лишних пробелов', () => {
    const long = `${'а'.repeat(100)} нужен   прайс на таргет ${'б'.repeat(100)}`;
    const s = snippetOf(long, 'прайс', 20);
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
    expect(s).toContain('нужен прайс на таргет');
    expect(snippetOf('коротко про прайс', 'ПРАЙС')).toBe('коротко про прайс');
  });

  it('реакция агентства (эхо из приложения) разбирается, а не теряется', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: ACCOUNT }, recipient: { id: CLIENT }, timestamp: 1, reaction: { mid: 'm9', action: 'react', reaction: 'love', emoji: '❤️' } },
    ]));
    expect(event).toMatchObject({ kind: 'reaction', externalId: 'm9', emoji: '❤️', byContact: false, contactId: CLIENT });
  });

  it('цитата клиента: на какое сообщение ответил', () => {
    const [event] = parseInstagramWebhook(envelope([
      { sender: { id: CLIENT }, recipient: { id: ACCOUNT }, timestamp: 1, message: { mid: 'm10', text: 'А что входит?', reply_to: { mid: 'm5' } } },
    ]));
    expect(event).toMatchObject({ kind: 'message', replyToId: 'm5' });
  });
});

describe('ключи дополнительных аккаунтов Instagram', () => {
  it('шифруются и читаются обратно; в базе не видно самого ключа', () => {
    const sealed = sealToken('IGAAtest-token-123');
    expect(sealed).not.toContain('IGAAtest');
    expect(openToken(sealed)).toBe('IGAAtest-token-123');
    expect(sealToken('IGAAtest-token-123')).not.toBe(sealed); // каждый раз свой IV
  });
  it('испорченный или чужой ключ не читается — аккаунт просит переподключения', () => {
    const sealed = sealToken('secret');
    const parts = sealed.split('.');
    parts[3] = Buffer.from('другое').toString('base64url');
    expect(openToken(parts.join('.'))).toBeNull();
    expect(openToken('мусор')).toBeNull();
    expect(openToken(null)).toBeNull();
  });
});

describe('маркер основного аккаунта в базе (15.11.2026)', () => {
  const saved = { ...process.env };
  const fp = (t: string) => createHash('sha256').update(t).digest('hex').slice(0, 16);
  beforeEach(() => {
    process.env.INSTAGRAM_ACCESS_TOKEN = 'env-token';
    process.env.INSTAGRAM_APP_SECRET = 'app-secret';
    delete process.env.INSTAGRAM_ACCOUNT_ID;
  });
  afterEach(() => { process.env = { ...saved }; });

  const repo = (value: any) => {
    const store: any = { row: value === undefined ? null : { key: 'instagram', value } };
    return {
      store,
      findOne: jest.fn(async () => store.row),
      save: jest.fn(async (row: any) => { store.row = row; return row; }),
    };
  };

  it('после продления маркер пишется шифром, открытого token в базе нет', async () => {
    const r = repo({ source: fp('env-token'), username: 'webrand.tj' });
    const api = new InstagramApi(r as any);
    await api.update({ token: 'IGAA-fresh-token', refreshedAt: '2026-11-15T00:00:00Z' });
    const value = r.store.row.value;
    expect(value.token).toBeUndefined();
    expect(JSON.stringify(value)).not.toContain('IGAA-fresh-token');
    expect(openToken(value.tokenSealed)).toBe('IGAA-fresh-token');
    expect((await api.state())?.token).toBe('IGAA-fresh-token');
  });

  it('старая запись с открытым маркером читается и перешифровывается', async () => {
    const r = repo({ source: fp('env-token'), token: 'IGAA-legacy' });
    const api = new InstagramApi(r as any);
    expect((await api.state())?.token).toBe('IGAA-legacy');
    await api.sealLegacyToken();
    expect(r.store.row.value.token).toBeUndefined();
    expect((await api.state())?.token).toBe('IGAA-legacy');
  });

  it('новый маркер в окружении побеждает сохранённый', async () => {
    const r = repo({ source: fp('old-env'), tokenSealed: sealToken('IGAA-old') });
    expect((await new InstagramApi(r as any).state())?.token).toBe('env-token');
  });
});

describe('просмотр админом не снимает «непрочитанное» (решение владельца 16.11.2026)', () => {
  const smm = { id: 'smm', role: 'sales_manager_smm' };
  const dev = { id: 'dev', role: 'sales_manager_dev' };
  const admin = { id: 'adm', role: 'admin' };
  const founder = { id: 'fnd', role: 'founder' };
  const adminAsSmm = { ...smm, impersonatorRole: 'admin' };
  const founderAsSmm = { ...smm, impersonatorRole: 'founder' };
  const fired = { ...dev, isActive: false };

  it('админ, открыв чат, ничего не снимает — ни в свободном, ни в закреплённом', () => {
    expect(clearsUnreadOnOpen(admin, null)).toBe(false);
    expect(clearsUnreadOnOpen(admin, smm)).toBe(false);
    expect(clearsUnreadOnOpen(admin, fired)).toBe(false);
  });

  it('«Войти как» от админа: читает админ, а не менеджер — тоже не снимает', () => {
    expect(clearsUnreadOnOpen(adminAsSmm, null)).toBe(false);
    expect(clearsUnreadOnOpen(adminAsSmm, smm)).toBe(false);
    // основатель «Войти как» — как сам менеджер, правило только для админа
    expect(clearsUnreadOnOpen(founderAsSmm, null)).toBe(true);
  });

  it('остальные — как раньше: свободный снимает любой, закреплённый — тот, кто ведёт', () => {
    expect(clearsUnreadOnOpen(founder, null)).toBe(true);
    expect(clearsUnreadOnOpen(smm, null)).toBe(true);
    expect(clearsUnreadOnOpen(smm, smm)).toBe(true);
    expect(clearsUnreadOnOpen(dev, smm)).toBe(false);
    expect(clearsUnreadOnOpen(founder, smm)).toBe(false);
    // тот, кто вёл, уволен — чат как свободный
    expect(clearsUnreadOnOpen(smm, fired)).toBe(true);
    expect(clearsUnreadOnOpen(founder, fired)).toBe(true);
  });

  const service = (conversation: any) => {
    const s: any = Object.create(DirectService.prototype);
    s.conversations = { findOne: jest.fn(async () => conversation), update: jest.fn(async () => undefined) };
    s.notifications = { markReadByLink: jest.fn(async () => 1) };
    s.ping = jest.fn();
    s.pushConversation = jest.fn(async () => undefined);
    s.manageable = jest.fn(async () => conversation);
    s.get = jest.fn(async () => conversation);
    return s;
  };

  it('админ открыл чат: отметка в базе не меняется, его уведомления о чате гаснут, «в чате» видно', async () => {
    const s = service({ id: 'c1', unreadCount: 3, markedUnread: true, assignee: null });
    await s.markRead(admin, 'c1');
    expect(s.conversations.update).not.toHaveBeenCalled();
    expect(s.notifications.markReadByLink).toHaveBeenCalledWith('adm', '/direct?c=c1');
    expect(s.ping).toHaveBeenCalledWith('adm', 'c1');
  });

  it('менеджер открыл свободный чат: прочитан у всех', async () => {
    const s = service({ id: 'c1', unreadCount: 3, markedUnread: true, assignee: null });
    await s.markRead(smm, 'c1');
    expect(s.conversations.update).toHaveBeenCalledWith('c1', { unreadCount: 0, markedUnread: false });
    expect(s.pushConversation).toHaveBeenCalledWith('c1');
  });

  it('«Пометить прочитанным» снимает и новые сообщения клиента, а не только ручную отметку', async () => {
    const s = service({ id: 'c1', unreadCount: 2, markedUnread: false, assignee: null });
    await s.setMarkedUnread(admin, 'c1', false);
    expect(s.conversations.update).toHaveBeenCalledWith('c1', { markedUnread: false, unreadCount: 0 });
    await s.setMarkedUnread(admin, 'c1', true);
    expect(s.conversations.update).toHaveBeenLastCalledWith('c1', { markedUnread: true });
  });
});

describe('ИИ-ассистент в Директе: крючки и отправка (23.11.2026)', () => {
  /** Сервис без Nest: только то, что трогают проверяемые методы. */
  const make = (opts: { waiting?: any[]; recentAi?: any[] } = {}) => {
    const s: any = Object.create(DirectService.prototype);
    s.logger = { warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
    s.clientHandlers = [];
    s.staffListeners = [];
    s.profileLoads = new Map();
    const saved: any[] = [];
    const queries: string[] = [];
    const em = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
        if (/FOR UPDATE/.test(sql) && /"externalId" IS NULL/.test(sql)) return opts.waiting ?? [];
        if (/"byAi" = true AND "sentAt" >=/.test(sql)) return opts.recentAi ?? [];
        return [];
      }),
      getRepository: () => ({ create: (x: any) => x, save: jest.fn(async (x: any) => { const row = { id: 'm-new', ...x }; saved.push(row); return row; }) }),
    };
    s.conversations = {
      manager: { transaction: async (cb: any) => cb(em) },
      findOne: jest.fn(async () => ({ id: 'c1', contactId: 'client', accountId: 'acc', assigneeId: null })),
      query: jest.fn(async () => [{ assigneeId: null }]),
    };
    s.messagesRepo = {
      findOne: jest.fn(async () => null),
      query: jest.fn(async (sql: string) => (/"byAi" = true/.test(sql) ? (opts.recentAi ?? []) : [])),
      create: (x: any) => x,
      save: jest.fn(async (x: any) => { const row = { id: 'm-out', ...x }; saved.push(row); return row; }),
    };
    s.attachments = { save: jest.fn(), create: (x: any) => x, find: jest.fn(async () => []) };
    s.openConversation = jest.fn(async () => ({ conversation: { id: 'c1' }, created: false }));
    s.saveIncomingAttachments = jest.fn(async () => []);
    s.answered = jest.fn(async () => undefined);
    s.users = { findOne: jest.fn(async () => ({ id: 'u1', name: 'Анна', role: 'sales_manager_smm' })) };
    s.bindOnReplySafe = jest.fn(async () => undefined);
    s.pushMessage = jest.fn(async () => undefined);
    s.touchLastMessage = jest.fn(async () => undefined);
    s.transmit = jest.fn(async () => ({ status: 'sent' }));
    s.background = jest.fn();
    return { s, saved, queries, em };
  };
  const echo = (text = 'Здравствуйте! Чем можем помочь?') => ({
    kind: 'message' as const, outgoing: true, accountId: 'acc', contactId: 'client', externalId: 'mid-1',
    text, sentAt: new Date(), attachments: [], replyToId: null,
  });

  it('эхо ждущего сообщения ИИ узнаётся (поиск ждущих включает byAi) и не останавливает ИИ', async () => {
    const { s, queries } = make({ waiting: [{ id: 'ai-msg', status: 'sending', authorId: null, sentAt: new Date() }] });
    const staff = jest.fn();
    s.onStaffOutgoing(staff);
    await s.applyEcho(echo());
    expect(queries.find(q => /FOR UPDATE/.test(q))).toMatch(/"byAi" = true/);
    expect(staff).not.toHaveBeenCalled();
    expect(s.bindOnReplySafe).not.toHaveBeenCalled();
  });

  it('написанное в приложении Instagram останавливает ИИ (источник app)', async () => {
    const { s } = make();
    const staff = jest.fn();
    s.onStaffOutgoing(staff);
    await s.applyEcho(echo('Добрый день, это Анна из WebRand'));
    // Третий аргумент — binds (28.11.2026): из приложения чат ни за кем не закрепляется.
    expect(staff).toHaveBeenCalledWith('c1', 'app', undefined);
  });

  it('эхо, не узнанное как ждущее, но совпадающее с недавним ответом ИИ: без дубля, mid — строке ИИ, не остановка', async () => {
    const { s, saved, queries } = make({ recentAi: [{ id: 'ai-1', text: 'Здравствуйте!  Чем можем помочь?', externalId: null, status: 'failed' }] });
    const staff = jest.fn();
    s.onStaffOutgoing(staff);
    await s.applyEcho(echo('Здравствуйте! Чем можем помочь?'));
    expect(staff).not.toHaveBeenCalled();
    expect(saved.filter(m => m.direction === 'out')).toHaveLength(0);
    expect(queries.some(q => /UPDATE direct_messages SET "externalId"/.test(q))).toBe(true);
    expect(s.answered).toHaveBeenCalledWith('c1', null, expect.any(Date), expect.anything(), false);
  });

  it('эхо прерванного перезапуском ответа ИИ — не в «Скорость ответа» (ответ не человека)', async () => {
    const { s } = make({ waiting: [{ id: 'ai-msg', status: 'failed', authorId: null, byAi: true, sentAt: new Date() }] });
    await s.applyEcho(echo());
    expect(s.answered).toHaveBeenCalledWith('c1', null, expect.any(Date), expect.anything(), false);
  });

  it('ИИ отпустил свободный чат — менеджеры узнают о нём, как о новом сообщении', async () => {
    const { s } = make();
    s.announce = jest.fn(async () => undefined);
    s.messagesRepo.findOne = jest.fn(async () => ({ id: 'm-in', text: 'Нужен сайт', direction: 'in' }));
    s.attachments.find = jest.fn(async () => []);
    await s.announceFree('c1');
    expect(s.announce).toHaveBeenCalledWith('c1', 'Нужен сайт', false);
  });

  it('сотрудник отправил из CRM — ИИ узнаёт сразу (источник crm)', async () => {
    const { s } = make();
    const staff = jest.fn();
    s.onStaffOutgoing(staff);
    await s.deliver({ id: 'u1', name: 'Анна' }, { id: 'c1' }, { text: 'Здравствуйте' }, '');
    expect(staff).toHaveBeenCalledWith('c1', 'crm', false);
  });

  it('ИИ узнаёт, закрепит ли ответ чат: менеджер продаж в свободном — да, основатель — нет (28.11.2026)', async () => {
    const { s } = make();
    const staff = jest.fn();
    s.onStaffOutgoing(staff);
    await s.deliver({ id: 'u1', name: 'Анна', role: 'sales_manager_smm' }, { id: 'c1', assigneeId: null }, { text: 'Здравствуйте' }, '');
    await s.deliver({ id: 'f1', name: 'Основатель', role: 'founder' }, { id: 'c1', assigneeId: null }, { text: 'Здравствуйте' }, '');
    expect(staff).toHaveBeenNthCalledWith(1, 'c1', 'crm', true);
    expect(staff).toHaveBeenNthCalledWith(2, 'c1', 'crm', false);
  });

  it('sendAiText пишет «от ИИ» без автора и не считается ответом сотрудника', async () => {
    const { s, saved } = make();
    const staff = jest.fn();
    s.onStaffOutgoing(staff);
    await s.sendAiText('c1', 'Здравствуйте! Чем можем помочь?');
    const out = saved.find(m => m.direction === 'out');
    expect(out).toEqual(expect.objectContaining({ byAi: true, authorId: null, text: 'Здравствуйте! Чем можем помочь?' }));
    expect(staff).not.toHaveBeenCalled();
    expect(s.transmit).toHaveBeenCalled();
  });

  it('сообщение ИИ в ленте: подпись «ИИ-ассистент», не «из приложения»', () => {
    const { s } = make();
    s.files = { signedPath: () => '' };
    const dto = s.messageDto({ id: 'm', direction: 'out', authorId: null, author: null, byAi: true, transcript: null, text: 'Привет', sentAt: new Date() }, []);
    expect(dto.fromApp).toBe(false);
    expect(dto.byAi).toBe(true);
    expect(dto.author).toEqual({ id: 'ai', name: 'ИИ-ассистент' });
  });

  it('у голосового клиента в ленте — расшифровка', () => {
    const { s } = make();
    s.files = { signedPath: () => '' };
    const dto = s.messageDto({ id: 'm', direction: 'in', authorId: null, author: null, byAi: false, transcript: 'Нужен сайт', text: null, sentAt: new Date() }, []);
    expect(dto.transcript).toBe('Нужен сайт');
  });

  it('новое сообщение клиента: ИИ взял чат — менеджеров не беспокоим; не взял — как раньше', async () => {
    for (const took of [true, false]) {
      const { s } = make();
      s.announce = jest.fn(async () => undefined);
      s.releaseStranded = jest.fn(async () => false);
      s.refreshProfile = jest.fn(async () => undefined);
      s.fetchFiles = jest.fn(async () => undefined);
      s.em = undefined;
      s.conversations.manager.transaction = async (cb: any) => cb({
        query: jest.fn(async () => [{ unreadCount: 1 }]),
        getRepository: () => ({ create: (x: any) => x, save: jest.fn(async (x: any) => ({ id: 'm-in', ...x })) }),
      });
      s.openConversation = jest.fn(async () => ({ conversation: { id: 'c1', profileCheckedAt: new Date() }, created: false }));
      s.setClientMessageHandler(jest.fn(async () => took));
      let job: Promise<void> | null = null;
      s.background = (p: Promise<void>) => { job = p; };
      await s.applyIncoming({ ...echo('Нужен сайт'), outgoing: false });
      await job;
      expect(s.announce).toHaveBeenCalledTimes(took ? 0 : 1);
    }
  });

  // ─── Скорость ответа ИИ (24.11.2026) ───────────────────────────────

  const presence = (over: Record<string, any> = {}) => {
    const { s } = make();
    const order: string[] = [];
    s.instagram = {
      account: jest.fn(async () => ({ accountId: 'acc', token: 't' })),
      markSeen: jest.fn(async () => { order.push('seen'); }),
      typing: jest.fn(async () => { order.push('typing'); }),
      ...over,
    };
    return { s, order };
  };

  it('ИИ взял сообщение: у клиента «Просмотрено», затем «печатает…»', async () => {
    const { s, order } = presence();
    await s.showAiTyping('c1');
    expect(s.instagram.markSeen).toHaveBeenCalledWith({ accountId: 'acc', token: 't' }, 'client');
    expect(s.instagram.typing).toHaveBeenCalledWith({ accountId: 'acc', token: 't' }, 'client');
    expect(order).toEqual(['seen', 'typing']);
  });

  it('Instagram отверг «Просмотрено» — «печатает…» всё равно уходит, ошибка не всплывает', async () => {
    const { s } = presence({ markSeen: jest.fn(async () => { throw new Error('(#100) unsupported'); }) });
    await expect(s.showAiTyping('c1')).resolves.toBeUndefined();
    expect(s.instagram.typing).toHaveBeenCalled();
  });

  it('аккаунт не подключён — ничего не шлём и не падаем', async () => {
    const { s } = presence({ account: jest.fn(async () => null) });
    await expect(s.showAiTyping('c1')).resolves.toBeUndefined();
    expect(s.instagram.markSeen).not.toHaveBeenCalled();
    expect(s.instagram.typing).not.toHaveBeenCalled();
  });

  it('новый клиент: ИИ берёт сообщение, не дожидаясь профиля; profileReady ждёт профиль', async () => {
    const { s } = make();
    let finishProfile!: () => void;
    s.refreshProfile = jest.fn(() => new Promise<void>(r => { finishProfile = r; }));
    s.releaseStranded = jest.fn(async () => false);
    s.fetchFiles = jest.fn(async () => undefined);
    s.announce = jest.fn(async () => undefined);
    s.openConversation = jest.fn(async () => ({ conversation: { id: 'c1', profileCheckedAt: null }, created: true }));
    const handler = jest.fn(async () => true);
    s.setClientMessageHandler(handler);
    let job: Promise<void> | null = null;
    s.background = (p: Promise<void>) => { job = p; };
    await s.applyIncoming({ ...echo('Нужен сайт'), outgoing: false });
    await new Promise(r => setImmediate(r));
    expect(handler).toHaveBeenCalled();
    expect(s.fetchFiles).toHaveBeenCalled();
    let ready = false;
    const waiting = s.profileReady('c1').then(() => { ready = true; });
    await new Promise(r => setImmediate(r));
    expect(ready).toBe(false);
    finishProfile();
    await waiting;
    await job;
    expect(ready).toBe(true);
    expect(s.refreshProfile).toHaveBeenCalledTimes(1);
  });

  it('профиль не грузится — profileReady не ждёт', async () => {
    const { s } = make();
    await expect(s.profileReady('c1')).resolves.toBeUndefined();
  });

  it('InstagramApi.markSeen шлёт sender_action mark_seen ключом аккаунта', async () => {
    const api: any = Object.create(InstagramApi.prototype);
    api.request = jest.fn(async () => ({}));
    await api.markSeen({ accountId: 'acc', token: 't' }, 'client');
    expect(api.request).toHaveBeenCalledWith('me/messages', {
      method: 'POST', body: { recipient: { id: 'client' }, sender_action: 'mark_seen' }, token: 't',
    });
  });
});

describe('Директ: подтянутые из Instagram сообщения (26.11.2026)', () => {
  const ev = (over: Record<string, any> = {}) => ({
    kind: 'message' as const, outgoing: false, accountId: 'acc', contactId: 'client', externalId: 'mid.s1',
    sentAt: new Date('2026-11-26T10:00:00Z'), text: 'Здравствуйте', attachments: [], replyToId: null, ...over,
  });
  const make = (twin: boolean) => {
    const s: any = Object.create(DirectService.prototype);
    s.logger = { warn: jest.fn(), log: jest.fn() };
    s.instagram = { accounts: jest.fn(async () => [{ accountId: 'acc', primary: true }]) };
    s.messagesRepo = { query: jest.fn(async () => (twin ? [{ id: 'm-old' }] : [])) };
    s.applyIncoming = jest.fn(async () => undefined);
    s.applyEcho = jest.fn(async () => undefined);
    s.touchWebhook = jest.fn();
    return s;
  };

  it('новое сообщение клиента идёт тем же путём, что из уведомления', async () => {
    const s = make(false);
    expect(await s.applySynced([ev()])).toBe(1);
    expect(s.applyIncoming).toHaveBeenCalledWith(expect.objectContaining({ externalId: 'mid.s1' }));
    expect(s.touchWebhook).not.toHaveBeenCalled();
  });

  it('ответ агентства из приложения — как эхо', async () => {
    const s = make(false);
    await s.applySynced([ev({ outgoing: true, text: 'Добрый день' })]);
    expect(s.applyEcho).toHaveBeenCalled();
  });

  it('такое же сообщение уже есть (тот же чат, сторона, текст, время ±5 с) — дубль не создаём', async () => {
    const s = make(true);
    expect(await s.applySynced([ev()])).toBe(0);
    expect(s.applyIncoming).not.toHaveBeenCalled();
    expect(s.messagesRepo.query).toHaveBeenCalledWith(expect.stringMatching(/abs\(extract\(epoch/), ['acc', 'client', 'in', new Date('2026-11-26T10:00:00Z'), 'Здравствуйте']);
  });

  it('чужой аккаунт — пропуск', async () => {
    const s = make(false);
    await s.applySynced([ev({ accountId: 'other' })]);
    expect(s.applyIncoming).not.toHaveBeenCalled();
  });

  it('InstagramApi: список переписок, сообщения переписки, подробности сообщения', async () => {
    const api: any = Object.create(InstagramApi.prototype);
    api.request = jest.fn(async (path: string) => {
      if (path === 'me/conversations') return { data: [{ id: 'c1', updated_time: '2026-11-26T10:00:00+0000' }] };
      if (path === 'c1') return { messages: { data: [{ id: 'm1', created_time: '2026-11-26T10:00:00+0000' }] } };
      return { id: 'm1', message: 'x' };
    });
    const acc = { accountId: 'acc', token: 't' };
    expect(await api.conversations(acc)).toEqual([{ id: 'c1', updatedAt: new Date('2026-11-26T10:00:00Z') }]);
    expect(api.request).toHaveBeenCalledWith('me/conversations', { query: { platform: 'instagram', limit: '25' }, token: 't' });
    expect(await api.conversationMessages(acc, 'c1')).toEqual([{ id: 'm1', createdAt: new Date('2026-11-26T10:00:00Z') }]);
    expect(api.request).toHaveBeenCalledWith('c1', { query: { fields: 'messages' }, token: 't' });
    await api.message(acc, 'm1');
    expect(api.request).toHaveBeenLastCalledWith('m1', { query: { fields: 'id,created_time,from,to,message,attachments,shares,story' }, token: 't' });
  });

  it('InstagramApi.message: поля вложений не приняты (код 100) — повтор с базовыми полями', async () => {
    const api: any = Object.create(InstagramApi.prototype);
    api.request = jest.fn()
      .mockRejectedValueOnce(new MessengerError(100, null, 'Tried accessing nonexisting field (story)'))
      .mockResolvedValueOnce({ id: 'm1', message: 'x' });
    expect(await api.message({ accountId: 'acc', token: 't' }, 'm1')).toEqual({ id: 'm1', message: 'x' });
    expect(api.request).toHaveBeenLastCalledWith('m1', { query: { fields: 'id,created_time,from,to,message' }, token: 't' });
  });

  it('unknownMessageIds — каких сообщений CRM ещё не знает', async () => {
    const s: any = Object.create(DirectService.prototype);
    s.messagesRepo = { query: jest.fn(async () => [{ externalId: 'a' }]) };
    expect(await s.unknownMessageIds(['a', 'b'])).toEqual(['b']);
    expect(await s.unknownMessageIds([])).toEqual([]);
  });
});

describe('Директ: чат после передачи без номера — в «Ждут ответа» (23.11.2026)', () => {
  it('markWaiting ставит «ждёт ответа», если его нет, и обновляет чат у всех', async () => {
    const s: any = Object.create(DirectService.prototype);
    const sqls: string[] = [];
    s.conversations = { query: jest.fn(async (sql: string) => { sqls.push(sql); return []; }) };
    s.pushConversation = jest.fn(async () => undefined);
    await s.markWaiting('c1');
    expect(sqls[0]).toMatch(/"waitingSince" = COALESCE\("waitingSince", now\(\)\)/);
    expect(s.pushConversation).toHaveBeenCalledWith('c1');
  });
});

describe('«Аналитика» Директа: архив не идёт в «ждут ответа» и «свободные» (27.11.2026)', () => {
  it('счётчики считаются как вкладки списка — без чатов из архива', async () => {
    const s: any = Object.create(DirectService.prototype);
    const sqls: string[] = [];
    const query = jest.fn(async (sql: string) => { sqls.push(sql); return []; });
    s.replies = { query };
    s.conversations = { query };
    s.managers = jest.fn(async () => []);
    s.namesOf = jest.fn(async () => new Map());
    const stats = await s.stats({ id: 'f1', role: 'founder' });
    expect(sqls.find(q => /min\("waitingSince"\)/.test(q))).toMatch(/"waitingSince" IS NOT NULL AND "archivedAt" IS NULL/);
    expect(sqls.find(q => /"newClients"/.test(q))).toMatch(/FILTER \(WHERE "waitingSince" IS NOT NULL AND "archivedAt" IS NULL\)/);
    expect(sqls.find(q => /"assigneeId" IS NULL/.test(q))).toMatch(/"assigneeId" IS NULL AND "archivedAt" IS NULL/);
    expect(stats).toMatchObject({ people: [], waiting: { count: 0, since: null }, freeClients: 0 });
  });

  it('менеджеру продаж «Аналитика» по-прежнему закрыта', async () => {
    const s: any = Object.create(DirectService.prototype);
    await expect(s.stats({ id: 'm1', role: 'sales_manager_smm' })).rejects.toThrow('только руководству');
  });
});

describe('Директ: ответ ИИ в чате менеджера не снимает «Ждут ответа» (28.11.2026)', () => {
  it('ответ ИИ снимает ожидание только в свободном чате; ответ человека — как раньше', async () => {
    const s: any = Object.create(DirectService.prototype);
    const sqls: string[] = [];
    const em = { query: jest.fn(async (sql: string) => { sqls.push(sql); return []; }), getRepository: jest.fn() };
    await s.answered('c1', null, new Date(), em, false);
    expect(sqls[0]).toMatch(/SET "waitingSince" = NULL.*WHERE id = \$1 AND "assigneeId" IS NULL/);
    await s.answered('c1', 'u1', new Date(), em, true);
    expect(sqls[1]).not.toMatch(/"assigneeId" IS NULL/);
  });
});

describe('Директ: лид от ИИ без ответственного — к менеджеру чата (28.11.2026)', () => {
  const make = (lead: any) => {
    const s: any = Object.create(DirectService.prototype);
    s.logger = { warn: jest.fn() };
    s.conversations = { query: jest.fn(async () => (lead ? [lead] : [])) };
    s.clients = { update: jest.fn(async () => ({})) };
    return s;
  };
  const anna = { id: 'm1', name: 'Анна', role: 'sales_manager_smm' } as any;

  it('ничей лид от ИИ своего направления или без направления — владельцем становится менеджер, правкой с историей', async () => {
    for (const direction of ['smm', null]) {
      const s = make({ id: 'l1', ownerId: null, direction, fromAi: true });
      await s.adoptAiLead('c1', anna, 'f1');
      expect(s.clients.update).toHaveBeenCalledWith('l1', { ownerId: 'm1' }, 'f1');
    }
  });

  it('лид с владельцем, не от ИИ, чужого направления или чат без лида — не трогаем', async () => {
    for (const lead of [
      { id: 'l1', ownerId: 'm2', direction: 'smm', fromAi: true },
      { id: 'l1', ownerId: null, direction: 'smm', fromAi: false },
      { id: 'l1', ownerId: null, direction: 'development', fromAi: true },
      null,
    ]) {
      const s = make(lead);
      await s.adoptAiLead('c1', anna, 'm1');
      expect(s.clients.update).not.toHaveBeenCalled();
    }
  });

  it('сбой правки лида не роняет закрепление чата', async () => {
    const s = make({ id: 'l1', ownerId: null, direction: 'smm', fromAi: true });
    s.clients.update = jest.fn(async () => { throw new Error('db'); });
    await expect(s.adoptAiLead('c1', anna, 'm1')).resolves.toBeUndefined();
    expect(s.logger.warn).toHaveBeenCalled();
  });

  it('первый ответ менеджера закрепил свободный чат — лид чата переходит к нему', async () => {
    const s: any = Object.create(DirectService.prototype);
    s.conversations = { query: jest.fn(async () => [[], 1]) };
    s.addEvent = jest.fn(async () => undefined);
    s.adoptAiLead = jest.fn(async () => undefined);
    await s.bindOnReply('c1', anna);
    expect(s.adoptAiLead).toHaveBeenCalledWith('c1', anna, 'm1');
  });
});
