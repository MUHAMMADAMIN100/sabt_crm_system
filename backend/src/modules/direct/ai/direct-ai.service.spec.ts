import { DirectAiService } from './direct-ai.service';
import { AllChatFailed } from '../../voice-assistant/ai/chat';
import type { AgentResult } from './direct-ai.agent';

/**
 * Оркестровка ИИ-ассистента «Директа» на заглушках: SQL проверяется на стенде,
 * здесь — решения: когда отвечать, когда молчать, кому и как передавать.
 */
const agentResult = (over: Partial<AgentResult> = {}): AgentResult => ({
  reply: 'Здравствуйте! Чем можем помочь?', name: null, phone: null, direction: null, askedPhone: false, handover: null, ...over,
});

function make(over: Record<string, any> = {}) {
  const s: any = Object.create(DirectAiService.prototype);
  s.logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };
  s.timers = new Map();
  const session: any = { conversationId: 'c1', state: 'active', name: null, phone: null, direction: null, phoneAsks: 0, summary: null, answeredUntil: null };
  s.sessions = {
    findOne: jest.fn(async () => ({ ...session })),
    update: jest.fn(async () => undefined),
    query: jest.fn(async () => [[{ conversationId: 'c1' }], 1]),
    insert: jest.fn(async () => undefined),
  };
  s.handoversRepo = { save: jest.fn(async (x: any) => x), create: (x: any) => x };
  s.conversations = { findOne: jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: null, contactName: 'Алишер', contactUsername: 'alisher' })) };
  s.direct = {
    sendAiText: jest.fn(async () => ({ status: 'sent' })),
    assignFromAi: jest.fn(async () => true),
    linkLead: jest.fn(async () => undefined),
    addSystemEvent: jest.fn(async () => undefined),
    lastStaffOutAt: jest.fn(async () => null),
    pushConversation: jest.fn(async () => undefined),
    announceFree: jest.fn(async () => undefined),
    markWaiting: jest.fn(async () => undefined),
  };
  s.clients = { create: jest.fn(async (dto: any) => ({ id: 'new-lead', ...dto })) };
  s.distribution = {
    pick: jest.fn(async () => ({ manager: { id: 'm1', name: 'Анна', directions: ['smm'], onShift: true, absent: false, lastAiAt: null }, onShift: true })),
    findLeads: jest.fn(async () => []),
    clockFor: jest.fn(async () => null),
    owner: jest.fn(async () => null),
  };
  s.loadSettings = jest.fn(async () => ({ accounts: { acc: { enabled: true } }, about: 'О компании' }));
  s.claim = jest.fn(async () => ({ ...session }));
  s.release = jest.fn(async () => undefined);
  s.history = jest.fn(async () => ({ turns: [{ role: 'client', text: 'Нужен СММ', at: new Date('2026-11-23T10:00:00Z') }], lastClientAt: new Date('2026-11-23T10:00:00Z') }));
  s.transcribePending = jest.fn(async () => undefined);
  s.newClientSince = jest.fn(async () => false);
  s.agent = jest.fn(async () => agentResult());
  s.schedule = jest.fn();
  s.markStatus = jest.fn(async () => undefined);
  s.signalFounders = jest.fn(async () => undefined);
  s.notifyManager = jest.fn(async () => undefined);
  s.markLeadToCall = jest.fn(async () => undefined);
  s.claimHandover = jest.fn(async () => true);
  s.confirmClaim = jest.fn(async () => true);
  s.turnTimeoutMs = 5000;
  Object.assign(s, over);
  return { s, session };
}

describe('DirectAiService.handleClient — берёт ли ИИ сообщение', () => {
  it('свободный чат, ИИ включён — создаёт разговор и ставит ответ в очередь', async () => {
    const { s } = make();
    s.sessions.findOne = jest.fn(async () => null);
    expect(await s.handleClient('c1', 'm1')).toBe(true);
    expect(s.sessions.insert).toHaveBeenCalled();
    expect(s.schedule).toHaveBeenCalledWith('c1');
  });

  it('ИИ выключен для аккаунта — не берёт', async () => {
    const { s } = make({ loadSettings: jest.fn(async () => ({ accounts: {}, about: '' })) });
    s.sessions.findOne = jest.fn(async () => null);
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.schedule).not.toHaveBeenCalled();
  });

  it('ИИ вёл разговор, а чат закрепили за менеджером — ИИ останавливается и не берёт', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: 'm1', leadId: null }));
    s.stop = jest.fn(async () => true);
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.stop).toHaveBeenCalledWith('c1', 'taken');
  });

  it('ИИ уже передал клиента — сообщение идёт людям', async () => {
    const { s } = make();
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'done' }));
    expect(await s.handleClient('c1', 'm1')).toBe(false);
  });
});

describe('DirectAiService.respond — ход ИИ', () => {
  it('отвечает клиенту и запоминает, на что ответил', async () => {
    const { s } = make();
    await s.respond('c1');
    expect(s.direct.sendAiText).toHaveBeenCalledWith('c1', 'Здравствуйте! Чем можем помочь?');
    expect(s.sessions.update).toHaveBeenCalledWith('c1', expect.objectContaining({ answeredUntil: new Date('2026-11-23T10:00:00Z') }));
    expect(s.release).toHaveBeenCalledWith('c1');
  });

  it('сотрудник ответил, пока ИИ думал, — устаревший ответ не уходит', async () => {
    const { s, session } = make();
    s.sessions.findOne = jest.fn(async () => ({ ...session, state: 'stopped' }));
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
  });

  it('клиент дописал, пока ИИ думал, — ответ уходит и назначается следующий ход', async () => {
    const { s } = make({ newClientSince: jest.fn(async () => true) });
    await s.respond('c1');
    expect(s.direct.sendAiText).toHaveBeenCalled();
    expect(s.schedule).toHaveBeenCalledWith('c1');
  });

  it('попытка номера считается', async () => {
    const { s } = make({ agent: jest.fn(async () => agentResult({ askedPhone: true })) });
    await s.respond('c1');
    expect(s.sessions.update).toHaveBeenCalledWith('c1', expect.objectContaining({ phoneAsks: 1 }));
  });

  it('ИИ недоступен — клиент уходит менеджеру без номера, основатель узнаёт', async () => {
    const { s } = make({ agent: jest.fn(async () => { throw new AllChatFailed([]); }) });
    s.handover = jest.fn(async () => undefined);
    await s.respond('c1');
    expect(s.handover).toHaveBeenCalledWith('c1', 'ai_failed', expect.anything());
    expect(s.markStatus).toHaveBeenCalledWith(false, expect.any(String));
    expect(s.release).toHaveBeenCalledWith('c1');
  });

  it('ИИ решил передать клиента — передача после ответа', async () => {
    const { s } = make({
      agent: jest.fn(async () => agentResult({
        reply: 'Спасибо! Менеджер скоро позвонит.', phone: '+992 988 64 55 43', name: 'Алишер',
        handover: { reason: 'phone_received', topic: null, summary: 'СММ для кафе' },
      })),
    });
    s.handover = jest.fn(async () => undefined);
    await s.respond('c1');
    expect(s.direct.sendAiText).toHaveBeenCalledWith('c1', 'Спасибо! Менеджер скоро позвонит.');
    expect(s.handover).toHaveBeenCalledWith('c1', 'phone_received', { topic: null, summary: 'СММ для кафе' });
  });

  it('ход уже занят другим — ничего не делает', async () => {
    const { s } = make({ claim: jest.fn(async () => null) });
    await s.respond('c1');
    expect(s.agent).not.toHaveBeenCalled();
  });
});

describe('DirectAiService.handover — кому и как передать', () => {
  const withSession = (extra: any) => (s: any) => {
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'active', name: 'Алишер', phone: '+992 988 64 55 43', direction: 'smm', phoneAsks: 1, summary: 'СММ для кафе', ...extra }));
  };

  it('номер получен — лид «от ИИ» с «Позвонить» у менеджера на смене', async () => {
    const { s } = make();
    withSession({})(s);
    await s.handover('c1', 'phone_received', { summary: 'СММ для кафе' });
    expect(s.clients.create).toHaveBeenCalledWith(
      expect.objectContaining({
        contactPhone: '+992 988 64 55 43', contactInstagram: '@alisher', fromAi: true, callRequested: true,
        callRequestedByName: 'ИИ-ассистент', leadSource: 'instagram', status: 'new', direction: 'smm', ownerId: 'm1',
      }),
      'm1', expect.anything(), expect.objectContaining({ force: true }),
    );
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', 'm1', expect.stringContaining('Анна'));
    expect(s.direct.linkLead).toHaveBeenCalledWith('c1', 'new-lead');
    expect(s.notifyManager).toHaveBeenCalled();
    expect(s.claimHandover).toHaveBeenCalledWith('c1');
  });

  it('менеджеров нет — лид без менеджера, чат свободный, сигнал основателю', async () => {
    const { s } = make();
    withSession({})(s);
    s.distribution.pick = jest.fn(async () => null);
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).toHaveBeenCalledWith(expect.objectContaining({ ownerId: null }), null, expect.anything(), expect.anything());
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', null, expect.any(String));
    expect(s.signalFounders).toHaveBeenCalled();
  });

  it('вернулся клиент с открытым лидом того же направления — к старому лиду и его менеджеру', async () => {
    const { s } = make();
    withSession({})(s);
    s.distribution.findLeads = jest.fn(async () => [{ id: 'old', ownerId: 'm2', status: 'meeting', direction: 'smm', updatedAt: new Date() }]);
    s.distribution.owner = jest.fn(async () => ({ id: 'm2', name: 'Бахром', onShift: false }));
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.direct.linkLead).toHaveBeenCalledWith('c1', 'old');
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', 'm2', expect.any(String));
    expect(s.markLeadToCall).toHaveBeenCalledWith('old', null);
  });

  it('вернулся клиент с закрытым лидом — новый лид со ссылкой на старый', async () => {
    const { s } = make();
    withSession({})(s);
    s.distribution.findLeads = jest.fn(async () => [{ id: 'old', ownerId: 'm2', status: 'won', direction: 'smm', updatedAt: new Date() }]);
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).toHaveBeenCalledWith(expect.objectContaining({ previousLeadId: 'old' }), 'm1', expect.anything(), expect.anything());
  });

  it('не про продажи — без лида и без менеджера, отметка и сигнал основателю', async () => {
    const { s } = make();
    withSession({})(s);
    await s.handover('c1', 'not_sales', { topic: 'вакансия', summary: 'Ищет работу' });
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.direct.assignFromAi).not.toHaveBeenCalled();
    expect(s.direct.addSystemEvent).toHaveBeenCalledWith('c1', expect.stringContaining('вакансия'));
    expect(s.signalFounders).toHaveBeenCalled();
  });

  it('клиент замолчал — менеджеру без лида и без «Позвонить»', async () => {
    const { s } = make();
    withSession({ phone: null })(s);
    await s.handover('c1', 'silent', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', 'm1', expect.any(String));
    expect(s.handoversRepo.save).toHaveBeenCalledWith(expect.objectContaining({ leadId: null, clockStartAt: null }));
  });

  it('чат уже взял человек — передача не перебивает', async () => {
    const { s } = make();
    withSession({})(s);
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: 'm9', leadId: null }));
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.direct.assignFromAi).not.toHaveBeenCalled();
  });
});

describe('DirectAiService.tick — поминутный крон', () => {
  const quiet = (s: any) => {
    s.stuckConversations = jest.fn(async () => []);
    s.pendingConversations = jest.fn(async () => []);
    s.silentConversations = jest.fn(async () => []);
    s.markContacted = jest.fn(async () => undefined);
    s.refreshClocks = jest.fn(async () => undefined);
    s.dueAlerts = jest.fn(async () => []);
    s.claimAlert = jest.fn(async () => true);
    s.alert = jest.fn(async () => undefined);
  };

  it('после перезапуска подхватывает неотвеченное сообщение', async () => {
    const { s } = make();
    quiet(s);
    s.pendingConversations = jest.fn(async () => ['c1']);
    s.respond = jest.fn(async () => undefined);
    await s.tick();
    expect(s.respond).toHaveBeenCalledWith('c1');
  });

  it('клиент молчит час после ИИ — передача «замолчал»', async () => {
    const { s } = make();
    quiet(s);
    s.silentConversations = jest.fn(async () => ['c1']);
    s.handover = jest.fn(async () => undefined);
    await s.tick();
    expect(s.handover).toHaveBeenCalledWith('c1', 'silent', {});
  });

  it('30 минут без звонка — сигнал один раз', async () => {
    const { s } = make();
    quiet(s);
    s.dueAlerts = jest.fn(async () => [{ id: 'h1', conversationId: 'c1', managerId: 'm1', leadId: 'l1' }]);
    s.claimAlert = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await s.tick();
    await s.tick();
    expect(s.alert).toHaveBeenCalledTimes(1);
  });
});

describe('DirectAiService — настройки и остановка: кто может', () => {
  const admin = { id: 'a', role: 'admin', name: 'Админ' } as any;
  const founder = { id: 'f', role: 'founder', name: 'Основатель' } as any;
  const smm = { id: 'm1', role: 'sales_manager_smm', name: 'Анна' } as any;

  const withAccounts = (s: any) => {
    s.instagram = { accounts: jest.fn(async () => [{ accountId: 'acc', username: 'webrand.tj', primary: true }]) };
    s.settings = { findOne: jest.fn(async () => null), save: jest.fn(async (x: any) => x) };
    s.loadSettings = DirectAiService.prototype.loadSettings;
    s.settingsCache = null;
  };

  it('настройки ИИ — основателю и админу; менеджеру продаж — 403', async () => {
    const { s } = make();
    withAccounts(s);
    await expect(s.getSettings(smm)).rejects.toThrow(/основателя и администратора/);
    await expect(s.saveSettings(smm, { accountId: 'acc', enabled: true })).rejects.toThrow(/основателя и администратора/);
    const got = await s.getSettings(admin);
    expect(got.accounts).toEqual([{ accountId: 'acc', username: 'webrand.tj', primary: true, enabled: false }]);
    expect(got.about.length).toBeGreaterThan(50);
  });

  it('включение для аккаунта сохраняется; чужой аккаунт — 404', async () => {
    const { s } = make();
    withAccounts(s);
    await s.saveSettings(founder, { accountId: 'acc', enabled: true });
    expect(s.settings.save).toHaveBeenCalledWith(expect.objectContaining({ key: 'ai', value: expect.objectContaining({ accounts: { acc: { enabled: true } } }) }));
    await expect(s.saveSettings(founder, { accountId: 'other', enabled: true })).rejects.toThrow(/не подключён/);
  });

  it('«Остановить ИИ»: менеджер — в свободном или своём чате; в чужом — 403', async () => {
    const { s } = make();
    s.stop = jest.fn(async () => true);
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', assigneeId: null }));
    expect(await s.stopManual(smm, 'c1')).toEqual({ stopped: true });
    expect(s.stop).toHaveBeenCalledWith('c1', 'manual', 'Анна');
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', assigneeId: 'other' }));
    await expect(s.stopManual(smm, 'c1')).rejects.toThrow(/вправе/);
  });
});

describe('DirectAiService — передача сама сломалась', () => {
  it('ошибка базы при передаче: ИИ не застревает — чат отдаётся людям', async () => {
    const { s } = make({
      agent: jest.fn(async () => agentResult({ reply: 'Спасибо!', phone: '+992 900 00 00 00', handover: { reason: 'phone_received', topic: null, summary: 'x' } })),
    });
    s.handover = jest.fn(async () => { throw new Error('оператор не существует: character varying = uuid'); });
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.stop).toHaveBeenCalledWith('c1', 'error');
    expect(s.release).toHaveBeenCalledWith('c1');
  });
});

describe('DirectAiService — человек успел ответить раньше, чем ИИ взял чат', () => {
  it('админ ответил в первые секунды (чат не закрепляется) — ИИ не пишет поверх', async () => {
    const { s } = make();
    s.direct.lastStaffOutAt = jest.fn(async () => new Date(Date.now() - 3000));
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    expect(s.stop).toHaveBeenCalledWith('c1', 'staff_crm');
  });

  it('сотрудник написал, пока ИИ думал, — ответ не уходит', async () => {
    const { s } = make();
    let calls = 0;
    s.direct.lastStaffOutAt = jest.fn(async () => (++calls > 1 ? new Date() : null));
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    expect(s.stop).toHaveBeenCalledWith('c1', 'staff_crm');
  });
});

describe('DirectAiService — исправления по ревью (23.11.2026)', () => {
  const quiet = (s: any) => {
    s.stuckConversations = jest.fn(async () => []);
    s.pendingConversations = jest.fn(async () => []);
    s.silentConversations = jest.fn(async () => []);
    s.markContacted = jest.fn(async () => undefined);
    s.refreshClocks = jest.fn(async () => undefined);
    s.dueAlerts = jest.fn(async () => []);
  };
  const withSession = (s: any, extra: any = {}) => {
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'active', name: 'Алишер', phone: '+992 988 64 55 43', direction: 'smm', phoneAsks: 1, summary: 'СММ', ...extra }));
  };

  it('C1: ИИ ведёт чат, а клиент ждёт ответа дольше 3 минут — страховка отдаёт клиента людям', async () => {
    const { s } = make();
    quiet(s);
    s.stuckConversations = jest.fn(async () => ['c1']);
    s.handover = jest.fn(async () => undefined);
    await s.tick();
    expect(s.handover).toHaveBeenCalledWith('c1', 'ai_failed', {});
  });

  it('I1: ИИ отпустил свободный чат (выключили / сбой / ответ из приложения) — менеджеры узнают', async () => {
    for (const reason of ['disabled', 'error', 'staff_app']) {
      const { s } = make();
      s.signalFounders = jest.fn(async () => undefined);
      await s.stop('c1', reason);
      expect(s.direct.announceFree).toHaveBeenCalledWith('c1');
    }
  });

  it('I1: человек сам взял чат (CRM, кнопка, закрепили) — объявлять незачем', async () => {
    for (const reason of ['staff_crm', 'manual', 'taken']) {
      const { s } = make();
      await s.stop('c1', reason, 'Анна');
      expect(s.direct.announceFree).not.toHaveBeenCalled();
    }
  });

  it('I1: закреплённый чат после остановки не объявляется всем', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: 'm1', leadId: null }));
    s.signalFounders = jest.fn(async () => undefined);
    await s.stop('c1', 'error');
    expect(s.direct.announceFree).not.toHaveBeenCalled();
  });

  it('I1: выключили ИИ для аккаунта — все его разговоры останавливаются', async () => {
    const { s } = make();
    s.instagram = { accounts: jest.fn(async () => [{ accountId: 'acc', username: 'webrand.tj', primary: true }]) };
    s.settings = { findOne: jest.fn(async () => ({ key: 'ai', value: { accounts: { acc: { enabled: true } } } })), save: jest.fn(async (x: any) => x) };
    s.loadSettings = DirectAiService.prototype.loadSettings;
    s.settingsCache = null;
    s.activeSessionsOf = jest.fn(async () => ['c1', 'c2']);
    s.stop = jest.fn(async () => true);
    await s.saveSettings({ id: 'f', role: 'founder', name: 'Основатель' }, { accountId: 'acc', enabled: false });
    expect(s.activeSessionsOf).toHaveBeenCalledWith('acc');
    expect(s.stop).toHaveBeenCalledWith('c1', 'disabled');
    expect(s.stop).toHaveBeenCalledWith('c2', 'disabled');
  });

  it('I1: ход ИИ, а аккаунт уже выключен — ИИ не отвечает и отпускает чат', async () => {
    const { s } = make({ loadSettings: jest.fn(async () => ({ accounts: { acc: { enabled: false } }, about: '' })) });
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.agent).not.toHaveBeenCalled();
    expect(s.stop).toHaveBeenCalledWith('c1', 'disabled');
  });

  it('I3: номер получен, а ИИ клиента не передал — передача кодом', async () => {
    const { s } = make({ agent: jest.fn(async () => agentResult({ reply: 'Как к вам обращаться?', phone: '+992 988 64 55 43' })) });
    s.handover = jest.fn(async () => undefined);
    await s.respond('c1');
    expect(s.direct.sendAiText).toHaveBeenCalled();
    expect(s.handover).toHaveBeenCalledWith('c1', 'phone_received', expect.anything());
  });

  it('I3: клиент замолчал, но номер уже есть — это «номер получен»: лид и «Позвонить»', async () => {
    const { s } = make();
    withSession(s);
    await s.handover('c1', 'silent', {});
    expect(s.clients.create).toHaveBeenCalledWith(expect.objectContaining({ contactPhone: '+992 988 64 55 43', callRequested: true }), 'm1', expect.anything(), expect.anything());
    expect(s.handoversRepo.save).toHaveBeenCalledWith(expect.objectContaining({ reason: 'phone_received' }));
  });

  it('I4: ИИ думает дольше срока — клиент уходит людям, ответ не ждём', async () => {
    const { s } = make({ agent: jest.fn(() => new Promise(() => undefined)) });
    s.turnTimeoutMs = 30;
    s.handover = jest.fn(async () => undefined);
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    expect(s.handover).toHaveBeenCalledWith('c1', 'ai_failed', expect.anything());
  });

  it('I4: ход перехватил другой процесс — ответ не уходит', async () => {
    const { s } = make({ confirmClaim: jest.fn(async () => false) });
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
  });

  it('I5: менеджер не на смене — начало отсчёта считает распределение (рабочее время — сразу)', async () => {
    const { s } = make();
    withSession(s);
    const at = new Date('2026-11-23T09:00:00Z');
    s.distribution.pick = jest.fn(async () => ({ manager: { id: 'm1', name: 'Анна', directions: ['smm'], onShift: false, absent: false, lastAiAt: null }, onShift: false }));
    s.distribution.clockFor = jest.fn(async () => at);
    await s.handover('c1', 'phone_received', {});
    expect(s.distribution.clockFor).toHaveBeenCalledWith('m1', expect.any(Date));
    expect(s.handoversRepo.save).toHaveBeenCalledWith(expect.objectContaining({ clockStartAt: at, onShift: false }));
  });

  it('I6: этап лида в момент передачи запоминается («связался» — если он сменится)', async () => {
    const { s } = make();
    withSession(s);
    s.distribution.findLeads = jest.fn(async () => [{ id: 'old', ownerId: 'm2', status: 'meeting', direction: 'smm', updatedAt: new Date() }]);
    s.distribution.owner = jest.fn(async () => ({ id: 'm2', name: 'Бахром', onShift: true }));
    await s.handover('c1', 'phone_received', {});
    expect(s.handoversRepo.save).toHaveBeenCalledWith(expect.objectContaining({ leadId: 'old', leadStatus: 'meeting' }));
  });

  it('I6: «связался» сравнивает этап с этапом при передаче', async () => {
    const { s } = make();
    const sqls: string[] = [];
    s.sessions.query = jest.fn(async (sql: string) => { sqls.push(sql); return []; });
    await s.markContacted();
    expect(sqls[0]).toMatch(/l\.status::text <> COALESCE\(h\."leadStatus", 'new'\)/);
  });

  it('M4: передачу уже сделал другой процесс — второй ничего не создаёт', async () => {
    const { s } = make({ claimHandover: jest.fn(async () => false) });
    withSession(s);
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.direct.assignFromAi).not.toHaveBeenCalled();
  });

  it('M4: чат успел взять человек во время передачи — лид не заводим, уведомлений нет', async () => {
    const { s } = make();
    withSession(s);
    s.direct.assignFromAi = jest.fn(async () => false);
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.notifyManager).not.toHaveBeenCalled();
  });

  it('M5: клиент без номера ждёт ответа в Директе — чат в «Ждут ответа» у менеджера', async () => {
    for (const reason of ['phone_refused', 'needs_human', 'ai_failed']) {
      const { s } = make();
      withSession(s, { phone: null });
      await s.handover('c1', reason, {});
      expect(s.direct.markWaiting).toHaveBeenCalledWith('c1');
    }
  });

  it('M10: ошибка передачи — не «ИИ не отвечает» основателю, а остановка ИИ', async () => {
    const { s } = make({ agent: jest.fn(async () => agentResult({ phone: '+992 900 00 00 00', handover: { reason: 'phone_received', topic: null, summary: 'x' } })) });
    s.handover = jest.fn(async () => { throw new Error('сбой базы'); });
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.markStatus).not.toHaveBeenCalledWith(false, expect.anything());
    expect(s.stop).toHaveBeenCalledWith('c1', 'error');
  });
});
