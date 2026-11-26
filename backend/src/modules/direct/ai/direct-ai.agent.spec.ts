import { AgentInput, runAgent } from './direct-ai.agent';
import type { ChatMessage, ChatReply, ToolCall, ToolSpec } from '../../voice-assistant/ai/chat';

/** Поддельный ИИ: отдаёт заранее заданные ответы по очереди и запоминает, что ему прислали. */
function fakeChat(replies: Array<{ content?: string | null; calls?: Array<[string, Record<string, unknown>]> }>) {
  const seen: ChatMessage[][] = [];
  let n = 0;
  const chat = async (messages: ChatMessage[], _tools: ToolSpec[]): Promise<ChatReply> => {
    seen.push(JSON.parse(JSON.stringify(messages)));
    const r = replies[Math.min(n, replies.length - 1)];
    n++;
    const toolCalls: ToolCall[] = (r.calls ?? []).map(([name, args], i) => ({
      id: `c${n}_${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) },
    }));
    return { content: r.content ?? null, toolCalls, provider: 'openai' };
  };
  return { chat, seen, calls: () => n };
}

const input = (over: Partial<AgentInput> = {}): AgentInput => ({
  about: 'WebRand — digital-агентство: сайты, дизайн, СММ.',
  history: [{ role: 'client', text: 'Здравствуйте, нужен сайт для кафе', at: new Date('2026-11-23T10:00:00Z') }],
  known: { name: null, phone: null, direction: null, phoneAsks: 0 },
  now: new Date('2026-11-23T10:00:05Z'),
  ...over,
});

describe('runAgent — разговор ИИ с клиентом', () => {
  it('сохраняет номер в едином виде и передаёт клиента', async () => {
    const f = fakeChat([
      { calls: [['save_contact', { name: 'Алишер', phone: '988645543' }], ['set_direction', { direction: 'development' }]] },
      { calls: [['handover', { reason: 'phone_received', summary: 'Сайт для кафе' }]] },
      { content: 'Спасибо, Алишер! Менеджер скоро вам позвонит.' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.phone).toBe('+992 988 64 55 43');
    expect(r.name).toBe('Алишер');
    expect(r.direction).toBe('development');
    expect(r.handover).toEqual({ reason: 'phone_received', topic: null, summary: 'Сайт для кафе' });
    expect(r.reply).toBe('Спасибо, Алишер! Менеджер скоро вам позвонит.');
  });

  it('неполный номер не сохраняется, ИИ получает «переспросите»', async () => {
    const f = fakeChat([
      { calls: [['save_contact', { phone: '123' }]] },
      { content: 'Кажется, в номере не хватает цифр — напишите, пожалуйста, полностью.' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.phone).toBeNull();
    const toolAnswer = f.seen[1].find(m => m.role === 'tool') as { content: string };
    expect(toolAnswer.content).toMatch(/неполн/i);
  });

  it('передача «номер получен» без номера отвергается', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'phone_received', summary: 'x' }]] },
      { content: 'Подскажите, пожалуйста, ваш номер телефона.' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.handover).toBeNull();
    const toolAnswer = f.seen[1].find(m => m.role === 'tool') as { content: string };
    expect(toolAnswer.content).toMatch(/номер/i);
  });

  it('номер, известный с прошлого хода, позволяет передать клиента', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'phone_received', summary: 'СММ для салона' }]] },
      { content: 'Спасибо! Менеджер свяжется с вами.' },
    ]);
    const r = await runAgent(input({ known: { name: 'Мадина', phone: '+992 900 11 22 33', direction: 'smm', phoneAsks: 1 } }), f.chat);
    expect(r.handover?.reason).toBe('phone_received');
  });

  it('просьба номера в ответе считается попыткой', async () => {
    const f = fakeChat([{ content: 'Оставьте, пожалуйста, ваш номер телефона — менеджер перезвонит.' }]);
    const r = await runAgent(input(), f.chat);
    expect(r.askedPhone).toBe(true);
  });

  it('обычный ответ без просьбы номера — не попытка', async () => {
    const f = fakeChat([{ content: 'Здравствуйте! Подскажите, какой сайт нужен — визитка или с меню и заказами?' }]);
    const r = await runAgent(input(), f.chat);
    expect(r.askedPhone).toBe(false);
  });

  it('не крутится бесконечно: 4 шага + один запрос текста, дальше — сбой, а не тишина', async () => {
    const f = fakeChat([{ calls: [['set_direction', { direction: 'smm' }]] }]);
    await expect(runAgent(input(), f.chat)).rejects.toThrow(/пуст/i);
    expect(f.calls()).toBe(5);
  });

  it('после передачи без прощального текста — своё короткое прощание', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'not_sales', topic: 'вакансия', summary: 'Ищет работу дизайнером' }]] },
      { content: null },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.handover).toEqual({ reason: 'not_sales', topic: 'вакансия', summary: 'Ищет работу дизайнером' });
    expect(r.reply).toBeTruthy();
  });

  it('цена в ответе — ИИ переписывает без цены', async () => {
    const f = fakeChat([
      { content: 'Сайт стоит от 3000 сомони.' },
      { content: 'Стоимость зависит от задачи — её рассчитает менеджер.' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.reply).toBe('Стоимость зависит от задачи — её рассчитает менеджер.');
    expect(r.reply).not.toMatch(/сомони/);
  });

  it('цена осталась и во второй раз — безопасная фраза вместо ответа', async () => {
    const f = fakeChat([{ content: 'Сайт стоит 3000 сомони.' }]);
    const r = await runAgent(input(), f.chat);
    expect(r.reply).not.toMatch(/\d/);
  });

  it('длинный ответ и разметка режутся', async () => {
    const f = fakeChat([{ content: '**Здравствуйте!** ' + 'а'.repeat(900) }]);
    const r = await runAgent(input(), f.chat);
    expect(r.reply!.length).toBeLessThanOrEqual(600);
    expect(r.reply).not.toContain('**');
  });

  it('подсказка: описание компании, запрет цен, язык клиента, известное о клиенте', async () => {
    const f = fakeChat([{ content: 'Здравствуйте!' }]);
    await runAgent(input({ known: { name: 'Мадина', phone: null, direction: null, phoneAsks: 2 } }), f.chat);
    const system = f.seen[0].filter(m => m.role === 'system').map(m => (m as { content: string }).content).join('\n');
    expect(system).toContain('WebRand — digital-агентство: сайты, дизайн, СММ.');
    expect(system).toMatch(/цен/i);
    expect(system).toMatch(/язык/i);
    expect(system).toContain('Мадина');
    expect(system).toMatch(/2 из 2/);
  });

  it('история: клиент — user, ИИ и сотрудники — assistant', async () => {
    const f = fakeChat([{ content: 'Хорошо!' }]);
    await runAgent(input({
      history: [
        { role: 'client', text: 'Привет', at: new Date('2026-11-23T09:00:00Z') },
        { role: 'ai', text: 'Здравствуйте! Чем помочь?', at: new Date('2026-11-23T09:00:10Z') },
        { role: 'staff', text: 'Добрый день, это Анна', at: new Date('2026-11-22T09:00:00Z') },
        { role: 'client', text: 'Нужен СММ', at: new Date('2026-11-23T09:01:00Z') },
      ],
    }), f.chat);
    const roles = f.seen[0].filter(m => m.role !== 'system').map(m => m.role);
    expect(roles).toEqual(['user', 'assistant', 'assistant', 'user']);
  });
});

describe('runAgent — ответ есть всегда (ревью 23.11.2026)', () => {
  it('все шаги ушли на инструменты — ещё один запрос за текстом ответа', async () => {
    const f = fakeChat([
      { calls: [['set_direction', { direction: 'smm' }]] },
      { calls: [['set_direction', { direction: 'smm' }]] },
      { calls: [['set_direction', { direction: 'smm' }]] },
      { calls: [['set_direction', { direction: 'smm' }]] },
      { content: 'Подскажите, пожалуйста, как к вам обращаться?' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.reply).toBe('Подскажите, пожалуйста, как к вам обращаться?');
  });

  it('ИИ так и не написал текст и не передал клиента — это сбой, а не тишина', async () => {
    const f = fakeChat([{ content: '   ' }]);
    await expect(runAgent(input(), f.chat)).rejects.toThrow(/пуст/i);
  });

  it('просьба написать номер полностью после отвергнутого номера — не новая попытка', async () => {
    const f = fakeChat([
      { calls: [['save_contact', { phone: '12345' }]] },
      { content: 'Кажется, в номере не хватает цифр — напишите номер телефона полностью, пожалуйста.' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.askedPhone).toBe(false);
  });

  // Без рассуждения модель передаёт «нужен менеджер» сразу (замер 24.11.2026:
  // 6 из 6) — правило «сначала попроси номер» держит код.
  it('«нужен менеджер», а номер ещё не просили — передача отклонена, ИИ просит номер', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'needs_human', summary: 'Просит живого менеджера' }]] },
      { content: 'Конечно! Оставьте, пожалуйста, номер телефона — менеджер позвонит.' },
    ]);
    const r = await runAgent(input({ history: [{ role: 'client', text: 'Мне нужен живой менеджер', at: new Date('2026-11-23T10:00:00Z') }] }), f.chat);
    expect(r.handover).toBeNull();
    expect(r.askedPhone).toBe(true);
    const toolAnswer = f.seen[1].find(m => m.role === 'tool') as { content: string };
    expect(toolAnswer.content).toMatch(/сначала.*номер/i);
  });

  it('номер уже просили — «нужен менеджер» передаёт клиента', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'needs_human', summary: 'Просит живого менеджера' }]] },
      { content: 'Хорошо, подключаю менеджера.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: null, phoneAsks: 1 } }), f.chat);
    expect(r.handover?.reason).toBe('needs_human');
  });

  // 25.11.2026: ИИ прощался вопросом («Чем ещё помочь?») и замолкал — клиент ждал ответа.
  it('прощание при передаче — без вопросов: прощание с вопросом ИИ переписывает', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'phone_refused', summary: 'Нужен СММ, номер не дал' }]] },
      { content: 'Хорошо, продолжим здесь. Чем именно можем помочь?' },
      { content: 'Хорошо, менеджер продолжит общение с вами здесь, в Директе.' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.reply).toBe('Хорошо, менеджер продолжит общение с вами здесь, в Директе.');
  });

  it('прощание с вопросом дважды — стандартное прощание', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'phone_refused', summary: 'x' }]] },
      { content: 'Хорошо. Что ещё подсказать?' },
      { content: 'Поняли. Есть ещё вопросы?' },
    ]);
    const r = await runAgent(input(), f.chat);
    expect(r.reply).toBe('Хорошо, без проблем! Менеджер продолжит общение с вами здесь, в Директе.');
  });

  // 25.11.2026: менеджера нет — ИИ продолжает отвечать (решение владельца).
  it('клиент уже передан команде — ИИ знает это из подсказки', async () => {
    const f = fakeChat([{ content: 'SMM — это ведение соцсетей, контент и реклама.' }]);
    await runAgent(input({ known: { name: null, phone: null, direction: 'smm', phoneAsks: 2, handedOver: true } }), f.chat);
    expect((f.seen[0][0] as { content: string }).content).toMatch(/УЖЕ ПЕРЕДАН/);
  });

  it('клиент уже передан — повторная передача «нужен менеджер» отклоняется', async () => {
    const f = fakeChat([
      { calls: [['handover', { reason: 'needs_human', summary: 'x' }]] },
      { content: 'Менеджер уже в курсе и свяжется с вами. SMM — это ведение соцсетей.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: 'smm', phoneAsks: 2, handedOver: true } }), f.chat);
    expect(r.handover).toBeNull();
    const toolAnswer = f.seen[1].find(m => m.role === 'tool') as { content: string };
    expect(toolAnswer.content).toMatch(/уже передан/i);
  });

  it('клиент уже передан и дал номер — «номер получен» проходит', async () => {
    const f = fakeChat([
      { calls: [['save_contact', { phone: '900112233' }], ['handover', { reason: 'phone_received', summary: 'СММ' }]] },
      { content: 'Спасибо! Менеджер свяжется с вами по этому номеру.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: 'smm', phoneAsks: 2, handedOver: true } }), f.chat);
    expect(r.handover?.reason).toBe('phone_received');
    expect(r.phone).toBe('+992 900 11 22 33');
  });

  // 26.11.2026: ИИ в чате менеджера — подстраховка, клиента не передаёт.
  it('чат менеджера — ИИ знает, кто ведёт клиента', async () => {
    const f = fakeChat([{ content: 'Сабрина скоро ответит вам.' }]);
    await runAgent(input({ known: { name: null, phone: null, direction: null, phoneAsks: 2, assistManager: 'Сабрина' } }), f.chat);
    expect((f.seen[0][0] as { content: string }).content).toMatch(/КЛИЕНТА ВЕДЁТ МЕНЕДЖЕР Сабрина/);
  });

  it('чат менеджера — передача отклоняется, номер сохраняется', async () => {
    const f = fakeChat([
      { calls: [['save_contact', { phone: '900112233' }], ['handover', { reason: 'phone_received', summary: 'x' }]] },
      { content: 'Спасибо! Сабрина свяжется с вами.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: null, phoneAsks: 2, assistManager: 'Сабрина' } }), f.chat);
    expect(r.handover).toBeNull();
    expect(r.phone).toBe('+992 900 11 22 33');
    const tools = f.seen[1].filter(m => m.role === 'tool') as { content: string }[];
    expect(tools.some(t => /ведёт менеджер/.test(t.content))).toBe(true);
  });

  it('чат менеджера — ответ с просьбой номера ИИ переписывает', async () => {
    const f = fakeChat([
      { content: 'Да, это помощник WebRand. Если удобно, оставьте номер телефона.' },
      { content: 'Да, это автоматический помощник WebRand — Сабрина скоро ответит вам здесь.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: null, phoneAsks: 2, assistManager: 'Сабрина' } }), f.chat);
    expect(r.reply).toBe('Да, это автоматический помощник WebRand — Сабрина скоро ответит вам здесь.');
  });

  it('чат менеджера — просит номер и после переписывания: стандартная фраза с именем менеджера', async () => {
    const f = fakeChat([
      { content: 'Оставьте, пожалуйста, ваш номер.' },
      { content: 'Напишите номер телефона, и менеджер перезвонит.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: null, phoneAsks: 2, assistManager: 'Сабрина' } }), f.chat);
    expect(r.reply).toBe('Сабрина скоро ответит вам здесь, в Директе.');
  });

  it('чат менеджера — «свяжется по этому номеру» после номера клиента — не просьба, не переписываем', async () => {
    const f = fakeChat([
      { calls: [['save_contact', { phone: '900112233' }]] },
      { content: 'Спасибо! Сабрина свяжется с вами по этому номеру.' },
    ]);
    const r = await runAgent(input({ known: { name: null, phone: null, direction: null, phoneAsks: 2, assistManager: 'Сабрина' } }), f.chat);
    expect(r.reply).toBe('Спасибо! Сабрина свяжется с вами по этому номеру.');
    expect(f.calls()).toBe(2);
  });

  // 26.11.2026: клиент пишет по-таджикски, а ИИ отвечал по-русски или вперемешку.
  const tj = (text: string) => input({ history: [
    { role: 'client', text: 'нужен интернет магазин', at: new Date('2026-11-26T10:00:00Z') },
    { role: 'ai', text: 'Понятно, поможем с интернет-магазином.', at: new Date('2026-11-26T10:00:05Z') },
    { role: 'client', text, at: new Date('2026-11-26T10:01:00Z') },
  ] });

  it('клиент написал по-таджикски, ответ вперемешку с русским — ИИ переписывает целиком по-таджикски', async () => {
    const f = fakeChat([
      { content: 'Хуб, бо интернет-магазин кӯмак мекунем. Напишите, пожалуйста, что именно нужно по магазину.' },
      { content: 'Хуб, бо интернет-магазин кӯмак мекунем. Лутфан нависед, барои мағоза чӣ лозим аст.' },
    ]);
    const r = await runAgent(tj('ба ман интернет магазин лозим'), f.chat);
    expect(r.reply).toBe('Хуб, бо интернет-магазин кӯмак мекунем. Лутфан нависед, барои мағоза чӣ лозим аст.');
    const ask = f.seen[1][f.seen[1].length - 1] as { content: string };
    expect(ask.content).toMatch(/таджикск/);
  });

  it('клиент написал по-таджикски, ответ полностью по-русски — тоже переписывает', async () => {
    const f = fakeChat([
      { content: 'Понятно, поможем с интернет-магазином. Сабрина скоро ответит вам здесь.' },
      { content: 'Фаҳмо, бо интернет-магазин кӯмак мекунем.' },
    ]);
    const r = await runAgent(tj('Салом, сайт лозим'), f.chat);
    expect(r.reply).toBe('Фаҳмо, бо интернет-магазин кӯмак мекунем.');
  });

  it('клиент пишет по-русски — русский ответ не трогаем', async () => {
    const f = fakeChat([{ content: 'Понятно, поможем с интернет-магазином. Напишите, что именно нужно.' }]);
    const r = await runAgent(tj('А сколько по времени?'), f.chat);
    expect(r.reply).toBe('Понятно, поможем с интернет-магазином. Напишите, что именно нужно.');
    expect(f.calls()).toBe(1);
  });

  it('таджикский ответ на таджикское сообщение — не трогаем', async () => {
    const f = fakeChat([{ content: 'Фаҳмо, ба шумо интернет-магазин лозим аст. Сабрина зуд ҷавоб медиҳад.' }]);
    const r = await runAgent(tj('ба ман интернет магазин лозим'), f.chat);
    expect(f.calls()).toBe(1);
    expect(r.reply).toMatch(/Фаҳмо/);
  });
});
