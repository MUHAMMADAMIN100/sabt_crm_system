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
    showAiTyping: jest.fn(async () => undefined),
    profileReady: jest.fn(async () => undefined),
  };
  s.presence = new Map();
  s.presenceWaitMs = 3000;
  s.profileWaitMs = 5000;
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
  s.clientWroteMore = jest.fn(async () => false);
  s.agent = jest.fn(async () => agentResult());
  s.schedule = jest.fn();
  s.markStatus = jest.fn(async () => undefined);
  s.signalFounders = jest.fn(async () => undefined);
  s.notifyManager = jest.fn(async () => undefined);
  s.markLeadToCall = jest.fn(async () => undefined);
  s.claimHandover = jest.fn(async () => true);
  s.confirmClaim = jest.fn(async () => true);
  s.turnTimeoutMs = 5000;
  s.rewriteBudgetMs = 10_000;
  s.ownLead = jest.fn(async () => false);
  s.users = { findOne: jest.fn(async () => ({ id: 'm1', name: 'Сабрина Облокулова' })) };
  s.assistPhone = jest.fn(async () => undefined);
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

  it('ИИ взял сообщение — у клиента сразу «Просмотрено» и «печатает…»', async () => {
    const { s } = make();
    expect(await s.handleClient('c1', 'm1')).toBe(true);
    expect(s.direct.showAiTyping).toHaveBeenCalledWith('c1');
    expect(s.presence.has('c1')).toBe(true);
  });

  it('«печатает…» упало — ИИ всё равно берёт сообщение', async () => {
    const { s } = make();
    s.direct.showAiTyping = jest.fn(async () => { throw new Error('graph down'); });
    expect(await s.handleClient('c1', 'm1')).toBe(true);
    await expect(s.presence.get('c1')).resolves.toBeUndefined();
  });

  it('ИИ не взял сообщение — «печатает…» не шлём', async () => {
    const { s } = make({ loadSettings: jest.fn(async () => ({ accounts: {}, about: '' })) });
    s.sessions.findOne = jest.fn(async () => null);
    await s.handleClient('c1', 'm1');
    expect(s.direct.showAiTyping).not.toHaveBeenCalled();
  });

  it('ход стартует без паузы', () => {
    jest.useFakeTimers();
    try {
      const { s } = make();
      s.schedule = (DirectAiService.prototype as any).schedule;
      s.respond = jest.fn(async () => undefined);
      s.schedule('c1');
      jest.advanceTimersByTime(0);
      expect(s.respond).toHaveBeenCalledWith('c1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('голосовое: готовность файла проверяется каждые 0,5 с', async () => {
    jest.useFakeTimers();
    try {
      const { s } = make();
      s.sessions.query = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ storedName: 'voice.m4a' }]);
      const stored = s.waitStored('m1');
      await jest.advanceTimersByTimeAsync(500);
      await expect(stored).resolves.toBe('voice.m4a');
    } finally {
      jest.useRealTimers();
    }
  });

  it('ИИ выключен для аккаунта — не берёт', async () => {
    const { s } = make({ loadSettings: jest.fn(async () => ({ accounts: {}, about: '' })) });
    s.sessions.findOne = jest.fn(async () => null);
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.schedule).not.toHaveBeenCalled();
  });

  // Было (23.11): чат менеджера ИИ не трогает никогда. Стало (26.11): молчит только в живом разговоре.
  it('чат закрепили за менеджером, и он только что написал клиенту — ИИ не вмешивается', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: 'm1', leadId: null }));
    s.direct.lastStaffOutAt = jest.fn(async () => new Date());
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.schedule).not.toHaveBeenCalled();
  });

  it('ИИ был остановлен ответом сотрудника, команда молчит сутки — ИИ снова ведёт чат', async () => {
    const { s } = make();
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'stopped', stopReason: 'staff_app' }));
    s.direct.lastStaffOutAt = jest.fn(async () => new Date(Date.now() - 25 * 3600_000));
    expect(await s.handleClient('c1', 'm1')).toBe(true);
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/SET state = 'active'[\s\S]*WHERE "conversationId" = \$1 AND state = 'stopped'/), ['c1']);
    expect(s.direct.addSystemEvent).toHaveBeenCalledWith('c1', expect.stringMatching(/ИИ снова ведёт чат/));
    expect(s.schedule).toHaveBeenCalledWith('c1');
  });

  it('ИИ остановлен кнопкой — сообщение идёт людям, ИИ не возвращается', async () => {
    const { s } = make();
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'stopped', stopReason: 'manual' }));
    s.direct.lastStaffOutAt = jest.fn(async () => new Date(Date.now() - 30 * 24 * 3600_000));
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.schedule).not.toHaveBeenCalled();
  });

  it('ИИ ведёт клиента без менеджера (свой лид без владельца) — продолжает отвечать', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'ai-lead' }));
    s.ownLead = jest.fn(async () => true);
    expect(await s.handleClient('c1', 'm1')).toBe(true);
    expect(s.ownLead).toHaveBeenCalledWith('c1', 'ai-lead');
    expect(s.schedule).toHaveBeenCalledWith('c1');
  });

  it('лид завёл человек, пока ИИ вёл чат, — ИИ останавливается', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'staff-lead' }));
    s.stop = jest.fn(async () => true);
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.stop).toHaveBeenCalledWith('c1', 'taken');
  });

  it('ИИ без менеджера отвечает клиенту и знает, что клиент уже передан', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'ai-lead' }));
    s.ownLead = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.agent).toHaveBeenCalledWith(expect.objectContaining({ known: expect.objectContaining({ handedOver: true }) }));
    expect(s.direct.sendAiText).toHaveBeenCalled();
  });

  it('ИИ передал клиента до выкладки, менеджера так и нет — ИИ продолжает отвечать', async () => {
    const { s } = make();
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'done' }));
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'ai-lead' }));
    s.ownLead = jest.fn(async () => true);
    expect(await s.handleClient('c1', 'm1')).toBe(true);
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/SET state = 'active'[\s\S]*state = 'done'/), ['c1']);
    expect(s.direct.addSystemEvent).toHaveBeenCalledWith('c1', expect.stringMatching(/менеджера пока нет/));
    expect(s.schedule).toHaveBeenCalledWith('c1');
  });

  // 26.11.2026: в чате менеджера ИИ отвечает сразу, кроме живого разговора.
  const assigned = { id: 'c1', accountId: 'acc', assigneeId: 'm1', leadId: 'lead-1' };

  it('чат менеджера, менеджер давно не писал — ИИ отвечает, а менеджер всё равно получает уведомление', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => assigned);
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'stopped', stopReason: 'staff_crm' }));
    s.direct.lastStaffOutAt = jest.fn(async () => new Date(Date.now() - 60 * 60_000));
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/SET state = 'active'[\s\S]*state IN \('stopped', 'done'\)/), ['c1']);
    expect(s.schedule).toHaveBeenCalledWith('c1');
  });

  it('чат менеджера, менеджер писал 3 минуты назад — ИИ молчит', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => assigned);
    s.direct.lastStaffOutAt = jest.fn(async () => new Date(Date.now() - 3 * 60_000));
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.schedule).not.toHaveBeenCalled();
  });

  it('чат менеджера, ИИ остановлен кнопкой — молчит', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => assigned);
    s.sessions.findOne = jest.fn(async () => ({ conversationId: 'c1', state: 'stopped', stopReason: 'manual' }));
    expect(await s.handleClient('c1', 'm1')).toBe(false);
    expect(s.schedule).not.toHaveBeenCalled();
  });

  it('чат менеджера: ИИ отвечает от имени команды, номер не просит, клиента не передаёт', async () => {
    const { s } = make({ agent: jest.fn(async () => agentResult({ reply: 'Сабрина скоро ответит.', handover: { reason: 'needs_human', topic: null, summary: 'x' } })) });
    s.conversations.findOne = jest.fn(async () => assigned);
    s.handover = jest.fn(async () => undefined);
    await s.respond('c1');
    expect(s.agent).toHaveBeenCalledWith(expect.objectContaining({ known: expect.objectContaining({ assistManager: 'Сабрина', phoneAsks: 2 }) }));
    expect(s.direct.sendAiText).toHaveBeenCalledWith('c1', 'Сабрина скоро ответит.');
    expect(s.handover).not.toHaveBeenCalled();
  });

  it('чат менеджера: клиент написал номер — в лид и «Позвонить» этому же менеджеру', async () => {
    const { s } = make({ agent: jest.fn(async () => agentResult({ reply: 'Спасибо! Сабрина свяжется.', phone: '+992 900 11 22 33' })) });
    s.conversations.findOne = jest.fn(async () => assigned);
    s.handover = jest.fn(async () => undefined);
    await s.respond('c1');
    expect(s.assistPhone).toHaveBeenCalledWith('c1', '+992 900 11 22 33', null);
    expect(s.handover).not.toHaveBeenCalled();
  });

  it('чат менеджера: менеджер ответил, пока ИИ думал, — ответ ИИ не уходит', async () => {
    const { s } = make();
    s.conversations.findOne = jest.fn(async () => assigned);
    let calls = 0;
    s.direct.lastStaffOutAt = jest.fn(async () => (++calls > 1 ? new Date() : null));
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
  });

  it('крон «замолчал на час» чаты менеджеров не трогает', async () => {
    const { s } = make();
    const sqls: string[] = [];
    s.sessions.query = jest.fn(async (sql: string) => { sqls.push(sql); return []; });
    await s.silentConversations();
    expect(sqls[0]).toMatch(/"assigneeId" IS NOT NULL/);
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

  it('клиент пишет без остановки — не больше 2 переписываний, ответ уходит, следующий ход после release', async () => {
    const order: string[] = [];
    const { s } = make({ clientWroteMore: jest.fn(async () => true) });
    s.release = jest.fn(async () => { order.push('release'); });
    s.schedule = jest.fn(() => { order.push('schedule'); });
    await s.respond('c1');
    expect(s.agent).toHaveBeenCalledTimes(3);
    expect(s.direct.sendAiText).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['release', 'schedule']);
  });

  it('клиент дописал, пока ИИ сочинял, — первый ответ не уходит, ИИ пишет заново с учётом всего', async () => {
    const { s } = make({
      clientWroteMore: jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false),
      agent: jest.fn()
        .mockResolvedValueOnce(agentResult({ reply: 'Здравствуйте!' }))
        .mockResolvedValueOnce(agentResult({ reply: 'Здравствуйте! Да, поможем с сайтом для магазина.' })),
    });
    await s.respond('c1');
    expect(s.agent).toHaveBeenCalledTimes(2);
    expect(s.direct.sendAiText).toHaveBeenCalledTimes(1);
    expect(s.direct.sendAiText).toHaveBeenCalledWith('c1', 'Здравствуйте! Да, поможем с сайтом для магазина.');
    expect(s.schedule).not.toHaveBeenCalled();
  });

  it('дописанное ищется по тому, что ИИ видел (id сообщений), а не по времени Meta', async () => {
    const { s } = make();
    s.history = jest.fn(async () => ({
      turns: [{ role: 'client', text: 'Нужен СММ', at: new Date('2026-11-23T10:00:00Z') }],
      lastClientAt: new Date('2026-11-23T10:00:00Z'), seenIds: ['in-1'], clientLast: true,
    }));
    await s.respond('c1');
    expect(s.clientWroteMore).toHaveBeenCalledWith('c1', ['in-1']);
  });

  it('ход с переписываниями укладывается в общий срок — потом клиент уходит людям', async () => {
    const { s } = make({
      clientWroteMore: jest.fn(async () => true),
      agent: jest.fn()
        .mockImplementationOnce(() => new Promise(r => setTimeout(() => r(agentResult()), 100)))
        .mockImplementation(() => new Promise(() => undefined)),
    });
    s.turnTimeoutMs = 150;
    s.handover = jest.fn(async () => undefined);
    const started = Date.now();
    await s.respond('c1');
    expect(Date.now() - started).toBeLessThan(220);
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    expect(s.handover).toHaveBeenCalledWith('c1', 'ai_failed', expect.anything());
  });

  it('ход затянулся — больше не переписываем, уходит готовый ответ', async () => {
    const { s } = make({
      clientWroteMore: jest.fn(async () => true),
      agent: jest.fn(() => new Promise(r => setTimeout(() => r(agentResult()), 100))),
    });
    s.rewriteBudgetMs = 150;
    await s.respond('c1');
    expect(s.agent).toHaveBeenCalledTimes(2);
    expect(s.direct.sendAiText).toHaveBeenCalledTimes(1);
  });

  it('сотрудник ответил, пока ждали «печатает…», — ответ ИИ не уходит', async () => {
    const { s } = make();
    s.presence.set('c1', new Promise<void>(r => setTimeout(() => {
      s.direct.lastStaffOutAt = jest.fn(async () => new Date());
      r();
    }, 30)));
    s.stop = jest.fn(async () => true);
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    expect(s.stop).toHaveBeenCalledWith('c1', 'staff_crm');
  });

  it('ход перехватили во время переписывания — ничего не отправляем', async () => {
    const { s } = make({
      clientWroteMore: jest.fn(async () => true),
      confirmClaim: jest.fn(async () => false),
    });
    await s.respond('c1');
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    expect(s.release).toHaveBeenCalledWith('c1');
  });

  it('ответ не обгоняет «печатает…»: ждём его перед отправкой', async () => {
    const { s } = make();
    let shown!: () => void;
    s.presence.set('c1', new Promise<void>(r => { shown = r; }));
    const turn = s.respond('c1');
    await new Promise(r => setTimeout(r, 20));
    expect(s.direct.sendAiText).not.toHaveBeenCalled();
    shown();
    await turn;
    expect(s.direct.sendAiText).toHaveBeenCalled();
  });

  it('«печатает…» зависло — ответ всё равно уходит, не позже срока ожидания', async () => {
    const { s } = make();
    s.presenceWaitMs = 30;
    s.presence.set('c1', new Promise<void>(() => undefined));
    await s.respond('c1');
    expect(s.direct.sendAiText).toHaveBeenCalled();
  });

  it('клиент написал последним (сообщение пришло позже, со старым временем Meta) — ИИ отвечает', async () => {
    const { s, session } = make();
    s.claim = jest.fn(async () => ({ ...session, answeredUntil: new Date('2026-11-23T10:00:00Z') }));
    s.history = jest.fn(async () => ({
      turns: [{ role: 'client', text: 'Нужен СММ', at: new Date('2026-11-23T10:00:00Z') }],
      lastClientAt: new Date('2026-11-23T10:00:00Z'), seenIds: ['in-1', 'in-2'], clientLast: true,
    }));
    await s.respond('c1');
    expect(s.agent).toHaveBeenCalled();
    expect(s.direct.sendAiText).toHaveBeenCalled();
  });

  it('последним был ответ ИИ и нового нет — молчим', async () => {
    const { s, session } = make();
    s.claim = jest.fn(async () => ({ ...session, answeredUntil: new Date('2026-11-23T10:00:00Z') }));
    s.history = jest.fn(async () => ({
      turns: [{ role: 'client', text: 'Нужен СММ', at: new Date('2026-11-23T10:00:00Z') }],
      lastClientAt: new Date('2026-11-23T10:00:00Z'), seenIds: ['in-1'], clientLast: false,
    }));
    await s.respond('c1');
    expect(s.agent).not.toHaveBeenCalled();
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
        callRequestedByName: 'ИИ-ассистент', leadSource: 'Instagram', status: 'new', direction: 'smm', ownerId: 'm1',
      }),
      'm1', expect.anything(), expect.objectContaining({ force: true }),
    );
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', 'm1', expect.stringContaining('Анна'));
    expect(s.direct.linkLead).toHaveBeenCalledWith('c1', 'new-lead');
    expect(s.notifyManager).toHaveBeenCalled();
    expect(s.claimHandover).toHaveBeenCalledWith('c1');
  });

  it('передача ждёт профиль клиента (@ник для лида и повторного клиента)', async () => {
    const { s } = make();
    withSession({})(s);
    let loaded!: () => void;
    s.direct.profileReady = jest.fn(() => new Promise<void>(r => { loaded = r; }));
    const job = s.handover('c1', 'phone_received', { summary: 'СММ для кафе' });
    await new Promise(r => setTimeout(r, 20));
    expect(s.conversations.findOne).not.toHaveBeenCalled();
    loaded();
    await job;
    expect(s.direct.profileReady).toHaveBeenCalledWith('c1');
    expect(s.clients.create).toHaveBeenCalled();
  });

  it('профиль завис — передача не ждёт дольше срока', async () => {
    const { s } = make();
    withSession({})(s);
    s.profileWaitMs = 30;
    s.direct.profileReady = jest.fn(() => new Promise<void>(() => undefined));
    await s.handover('c1', 'phone_received', { summary: 'СММ для кафе' });
    expect(s.clients.create).toHaveBeenCalled();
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

  // 25.11.2026 (решение владельца): менеджера нет — ИИ продолжает отвечать клиенту.
  it('менеджера нет, клиент отказался от номера — лид без менеджера, ИИ продолжает отвечать', async () => {
    const { s } = make();
    withSession({ phone: null })(s);
    s.distribution.pick = jest.fn(async () => null);
    await s.handover('c1', 'phone_refused', {});
    expect(s.clients.create).toHaveBeenCalled();
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', null, expect.stringMatching(/ИИ продолжает отвечать/));
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/SET state = 'active'[\s\S]*state = 'done'/), ['c1', 2]);
    expect(s.direct.markWaiting).not.toHaveBeenCalled();
    expect(s.signalFounders).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/ИИ продолжает/), expect.any(String));
  });

  it('менеджера нет, а ИИ сломался — ИИ не продолжает, клиент ждёт людей', async () => {
    const { s } = make();
    withSession({ phone: null })(s);
    s.distribution.pick = jest.fn(async () => null);
    await s.handover('c1', 'ai_failed', {});
    expect(s.sessions.query).not.toHaveBeenCalledWith(expect.stringMatching(/SET state = 'active'/), expect.anything());
    expect(s.direct.markWaiting).toHaveBeenCalledWith('c1');
  });

  it('ИИ вёл клиента без менеджера, клиент дал номер, менеджер появился — его же лид менеджеру, нового лида нет', async () => {
    const { s } = make();
    withSession({ phone: '+992 900 11 22 33' })(s);
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'ai-lead', contactName: 'Алишер', contactUsername: 'alisher' }));
    s.ownLead = jest.fn(async () => true);
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.markLeadToCall).toHaveBeenCalledWith('ai-lead', 'm1');
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', 'm1', expect.any(String));
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/"contactPhone" = COALESCE/), ['ai-lead', '+992 900 11 22 33']);
  });

  // 27.11.2026: клиент без менеджера пишет дальше — отметка, запись в журнале и сигнал основателю не повторяются.
  const noManagerAgain = (recently: boolean) => {
    const { s } = make();
    withSession({ phone: '+992 900 11 22 33' })(s);
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'ai-lead', contactName: 'Алишер', contactUsername: 'alisher' }));
    s.ownLead = jest.fn(async () => true);
    s.distribution.pick = jest.fn(async () => null);
    s.handedOverRecently = jest.fn(async () => recently);
    return s;
  };

  it('клиент уже передан без менеджера, менеджера по-прежнему нет — без повторной отметки и сигнала, ИИ отвечает дальше', async () => {
    const s = noManagerAgain(true);
    await s.handover('c1', 'phone_received', {});
    expect(s.handedOverRecently).toHaveBeenCalledWith('c1', 'ai-lead', 'phone_received');
    expect(s.direct.assignFromAi).not.toHaveBeenCalled();
    expect(s.markLeadToCall).not.toHaveBeenCalled();
    expect(s.handoversRepo.save).not.toHaveBeenCalled();
    expect(s.signalFounders).not.toHaveBeenCalled();
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/SET state = 'active'[\s\S]*state = 'done'/), ['c1']);
    expect(s.direct.pushConversation).toHaveBeenCalledWith('c1');
  });

  it('…а причина новая или прошёл час — основатель снова получает сигнал', async () => {
    const s = noManagerAgain(false);
    await s.handover('c1', 'phone_received', {});
    expect(s.clients.create).not.toHaveBeenCalled();
    expect(s.direct.assignFromAi).toHaveBeenCalledWith('c1', null, expect.stringMatching(/ИИ продолжает отвечать/));
    expect(s.handoversRepo.save).toHaveBeenCalledWith(expect.objectContaining({ leadId: 'ai-lead', managerId: null, reason: 'phone_received' }));
    expect(s.signalFounders).toHaveBeenCalledTimes(1);
  });

  it('«уже передавали»: последняя передача лида без менеджера за час — по той же причине', async () => {
    const { s } = make();
    s.sessions.query = jest.fn(async () => [{ reason: 'phone_received' }]);
    expect(await s.handedOverRecently('c1', 'ai-lead', 'phone_received')).toBe(true);
    expect(await s.handedOverRecently('c1', 'ai-lead', 'needs_human')).toBe(false);
    expect(s.sessions.query).toHaveBeenCalledWith(expect.stringMatching(/"managerId" IS NULL[\s\S]*interval '1 hour'/), ['c1', 'ai-lead']);
    s.sessions.query = jest.fn(async () => []);
    expect(await s.handedOverRecently('c1', 'ai-lead', 'phone_received')).toBe(false);
  });

  it('лид завёл человек — передача не перебивает (как раньше)', async () => {
    const { s } = make();
    withSession({})(s);
    s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId: null, leadId: 'staff-lead' }));
    s.ownLead = jest.fn(async () => false);
    await s.handover('c1', 'phone_received', {});
    expect(s.direct.assignFromAi).not.toHaveBeenCalled();
  });

  it('клиент без менеджера молчит — крон «замолчал на час» его не трогает', async () => {
    const { s } = make();
    const sqls: string[] = [];
    s.sessions.query = jest.fn(async (sql: string) => { sqls.push(sql); return []; });
    await s.silentConversations();
    expect(sqls[0]).toMatch(/"leadId" IS NOT NULL/);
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

  it('I1: руководитель ответил из CRM в свободном чате ИИ — менеджеры узнают о клиенте (28.11.2026)', async () => {
    let listener: any;
    const { s } = make();
    s.direct.setClientMessageHandler = jest.fn();
    s.direct.onStaffOutgoing = jest.fn((fn: any) => { listener = fn; });
    s.onModuleInit();
    listener('c1', 'crm', false);
    await new Promise(r => setTimeout(r, 0));
    expect(s.direct.announceFree).toHaveBeenCalledWith('c1');
  });

  it('I1: ответ менеджера продаж закрепляет чат, ИИ не вёл чат или чат закреплён — не объявляем', async () => {
    for (const [binds, stopped, assigneeId] of [[true, true, null], [false, false, null], [false, true, 'm1']] as const) {
      let listener: any;
      const { s } = make();
      s.conversations.findOne = jest.fn(async () => ({ id: 'c1', accountId: 'acc', assigneeId, leadId: null }));
      if (!stopped) s.sessions.query = jest.fn(async () => [[], 0]);
      s.direct.setClientMessageHandler = jest.fn();
      s.direct.onStaffOutgoing = jest.fn((fn: any) => { listener = fn; });
      s.onModuleInit();
      listener('c1', 'crm', binds);
      await new Promise(r => setTimeout(r, 0));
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
