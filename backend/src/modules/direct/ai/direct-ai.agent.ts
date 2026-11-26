/**
 * Один ход ИИ-ассистента «Директа»: читает переписку, отвечает клиенту и
 * через инструменты запоминает имя, номер, направление и решает передать
 * клиента менеджеру. Ничего не пишет в базу — это делает DirectAiService.
 */
import { chatStep, type ChatMessage, type ToolSpec } from '../../voice-assistant/ai/chat';
import type { AiDirection } from './direct-ai.entity';
import { normalizePhone } from './direct-ai.rules';
import { DEFAULT_FAREWELL, NO_PRICE_REPLY, systemPrompt, type KnownContact } from './direct-ai.prompt';

export interface AgentTurn {
  role: 'client' | 'ai' | 'staff';
  text: string;
  at: Date;
}

export interface AgentInput {
  about: string;
  history: AgentTurn[];
  known: KnownContact;
  now: Date;
}

export type AgentHandoverReason = 'phone_received' | 'phone_refused' | 'needs_human' | 'not_sales';

export interface AgentResult {
  reply: string | null;
  name: string | null;
  phone: string | null;
  direction: AiDirection | null;
  /** В ответе ИИ попросил номер — это попытка (не больше двух). */
  askedPhone: boolean;
  handover: { reason: AgentHandoverReason; topic: string | null; summary: string | null } | null;
}

type Chat = (messages: ChatMessage[], tools: ToolSpec[]) => Promise<{ content: string | null; toolCalls: { id: string; function: { name: string; arguments: string } }[] }>;

/** Обращений к ИИ за ход — чтобы не крутиться бесконечно на инструментах. */
const MAX_STEPS = 4;
const MAX_REPLY = 600;
const REASONS: AgentHandoverReason[] = ['phone_received', 'phone_refused', 'needs_human', 'not_sales'];
const DIRECTIONS: AiDirection[] = ['smm', 'development', 'unknown'];

const TOOLS: ToolSpec[] = [
  {
    type: 'function',
    function: {
      name: 'save_contact',
      description: 'Запомнить имя и/или номер телефона клиента, как только он их написал.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Как обращаться к клиенту' },
          phone: { type: 'string', description: 'Номер телефона так, как его написал клиент' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'set_direction',
      description: 'Что нужно клиенту: smm (соцсети, дизайн, брендинг, съёмка, реклама), development (сайты, приложения, боты, CRM, оплата), unknown.',
      parameters: {
        type: 'object',
        properties: { direction: { type: 'string', enum: DIRECTIONS } },
        required: ['direction'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'handover',
      description: 'Закончить разговор и передать клиента людям.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', enum: REASONS },
          topic: { type: 'string', description: 'Для not_sales: тема одним-двумя словами (вакансия, жалоба, сотрудничество…)' },
          summary: { type: 'string', description: '1–2 строки по-русски для менеджера: что хочет клиент' },
        },
        required: ['reason', 'summary'],
      },
    },
  },
];

/** Цена в тексте: число рядом с валютой или валюта перед числом. */
const PRICE = /\d[\d\s.,]*\s*(сомон|смн|tjs|сом(?![а-яё])|somoni|\$|usd|долл|руб|₽|€|евро)|(\$|€)\s*\d/i;
/** Именно просьба оставить номер («оставьте номер», «рақам фиристед»), а не «свяжется по этому номеру». */
const REQUESTS_PHONE = /(оставьте|оставите|напишите|пришлите|отправьте|укажите|дайте|скиньте|поделитесь)[^.!?\n]{0,40}(номер|телефон)|(номер|телефон)[^.!?\n]{0,30}(оставьте|напишите|пришлите|отправьте|укажите)|рақам[^.!?\n]{0,40}(монед|нависед|фиристед|гузоред|диҳед)|(leave|send|share)[^.!?\n]{0,30}(number|phone)/i;
const NOT_CYR = '(?<![а-яёӣӯқғҳҷ])';
const NOT_CYR_END = '(?![а-яёӣӯқғҳҷ])';
/** Сообщение клиента по-таджикски: буквы ӣ ӯ қ ғ ҳ ҷ или частые слова (бывает и без особых букв: «ба ман сайт лозим»). */
const TAJIK = new RegExp(`[ӣӯқғҳҷ]|${NOT_CYR}(лозим|ман|мехоҳам|мехохам|барои|аст|салом|рақам|ракам|ҳаст|хаст|нест|мумкин|кадом|чанд|нарх|ташаккур|раҳмат|рахмат|шумо|лутфан|сохтан|кардан|мекунед|медиҳед|медихед)${NOT_CYR_END}`, 'i');
/** Русские служебные слова в ответе — значит, ответ (или его часть) не по-таджикски. */
const RUSSIAN = new RegExp(`${NOT_CYR}(пожалуйста|напишите|нужно|именно|здесь|продолжим|поможем|можем|если|ваш[а-яё]*|вам|вас|спасибо|сколько|стоимость|оставьте|подскажите|расскажите|что|скоро|ответит)${NOT_CYR_END}`, 'i');

/** Просьба номера: сам ИИ попросил телефон в ответе. */
const ASKS_PHONE = /номер|телефон|рақам|raqam|phone|number/i;

const parse = (raw: string): Record<string, any> => {
  try {
    const v = JSON.parse(raw || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
};

const clean = (text: string | null): string | null => {
  if (!text) return null;
  const plain = text.replace(/\*\*(.+?)\*\*/gs, '$1').replace(/__(.+?)__/gs, '$1').replace(/^#+\s*/gm, '').trim();
  if (!plain) return null;
  return plain.length > MAX_REPLY ? plain.slice(0, MAX_REPLY).trim() : plain;
};

function toMessages(input: AgentInput): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(input.about, input.known, input.now) }];
  for (const t of input.history) {
    if (!t.text) continue;
    if (t.role === 'client') messages.push({ role: 'user', content: t.text });
    else if (t.role === 'ai') messages.push({ role: 'assistant', content: t.text });
    else messages.push({ role: 'assistant', content: `[Менеджер WebRand]: ${t.text}` });
  }
  return messages;
}

/** Без рассуждения модели: ответ клиенту за ~2 с вместо ~5 с (решение владельца 24.11.2026). */
const fastChat: Chat = (messages, tools) => chatStep(messages, tools, undefined, { fast: true });

export async function runAgent(input: AgentInput, chat: Chat = fastChat): Promise<AgentResult> {
  const result: AgentResult = {
    reply: null, name: null, phone: null, direction: null, askedPhone: false, handover: null,
  };
  const messages = toMessages(input);
  const phoneKnown = () => !!(result.phone || input.known.phone);
  const turn = { phoneRejected: false };

  for (let step = 0; step < MAX_STEPS; step++) {
    const answer = await chat(messages, TOOLS);
    if (!answer.toolCalls.length) {
      result.reply = clean(answer.content);
      break;
    }
    messages.push({ role: 'assistant', content: answer.content, tool_calls: answer.toolCalls.map(c => ({ id: c.id, type: 'function', function: c.function })) });
    for (const call of answer.toolCalls) {
      messages.push({ role: 'tool', tool_call_id: call.id, content: applyTool(call.function.name, parse(call.function.arguments), result, phoneKnown, turn, input.known.phoneAsks > 0, !!input.known.handedOver, !!input.known.assistManager) });
    }
    // Ход кончился на инструментах — последний текст (если был) и есть ответ.
    if (step === MAX_STEPS - 1) result.reply = clean(answer.content);
  }

  // Ход ушёл на инструменты, а текста нет — просим ответ ещё раз: молчать
  // клиенту нельзя (ревью 23.11.2026).
  if (!result.reply && !result.handover) {
    messages.push({ role: 'user', content: '[Система]: теперь напиши клиенту ответ обычным текстом, без инструментов.' });
    result.reply = clean((await chat(messages, TOOLS)).content);
  }

  // Цена в ответе — один раз просим переписать, потом — безопасная фраза.
  if (result.reply && PRICE.test(result.reply)) {
    messages.push({ role: 'assistant', content: result.reply });
    messages.push({ role: 'user', content: '[Система]: в твоём ответе есть цена. Цены называть нельзя. Перепиши ответ без цен и сумм, тем же языком.' });
    const again = await chat(messages, []);
    const fixed = clean(again.content);
    result.reply = fixed && !PRICE.test(fixed) ? fixed : NO_PRICE_REPLY;
  }

  // Прощание с вопросом: клиент отвечает, а ИИ уже замолк (25.11.2026) — переписать раз, потом стандартное.
  if (result.reply && result.handover && result.reply.includes('?')) {
    messages.push({ role: 'assistant', content: result.reply });
    messages.push({ role: 'user', content: '[Система]: это прощание — дальше ответит менеджер. Перепиши без вопросов, тем же языком: скажи, что менеджер свяжется или продолжит здесь.' });
    const again = clean((await chat(messages, [])).content);
    result.reply = again && !again.includes('?') && !PRICE.test(again) ? again : DEFAULT_FAREWELL[result.handover.reason];
  }

  // Клиент пишет по-таджикски, а ответ по-русски или вперемешку (26.11.2026) — переписать целиком.
  const lastClient = [...input.history].reverse().find(t => t.role === 'client')?.text ?? '';
  if (result.reply && TAJIK.test(lastClient) && RUSSIAN.test(result.reply)) {
    messages.push({ role: 'assistant', content: result.reply });
    messages.push({ role: 'user', content: '[Система]: клиент пишет по-таджикски. Перепиши весь ответ целиком на таджикском языке (кириллицей), без русских фраз; смысл тот же.' });
    const again = clean((await chat(messages, [])).content);
    if (again && !PRICE.test(again)) result.reply = again;
  }

  // Чат менеджера: номер не просим (решение 26.11.2026) — переписать раз, потом стандартная фраза.
  const assist = input.known.assistManager;
  if (assist && result.reply && !phoneKnown() && REQUESTS_PHONE.test(result.reply)) {
    messages.push({ role: 'assistant', content: result.reply });
    messages.push({ role: 'user', content: `[Система]: номер не проси — клиента ведёт менеджер ${assist}. Перепиши ответ без просьбы номера, тем же языком.` });
    const again = clean((await chat(messages, [])).content);
    result.reply = again && !REQUESTS_PHONE.test(again) && !PRICE.test(again) ? again : `${assist} скоро ответит вам здесь, в Директе.`;
  }

  if (!result.reply && result.handover) result.reply = DEFAULT_FAREWELL[result.handover.reason];
  // Ни ответа, ни передачи — это сбой ИИ: сервис сразу отдаст клиента людям.
  if (!result.reply) throw new Error('ИИ вернул пустой ответ');
  // «Напишите номер полностью» после отвергнутого номера — не новая просьба.
  result.askedPhone = !phoneKnown() && !result.handover && !turn.phoneRejected && ASKS_PHONE.test(result.reply);
  return result;
}

function applyTool(name: string, args: Record<string, any>, result: AgentResult, phoneKnown: () => boolean, turn: { phoneRejected: boolean }, askedBefore: boolean, handedOver: boolean, assist = false): string {
  if (name === 'save_contact') {
    const notes: string[] = [];
    const nameArg = typeof args.name === 'string' ? args.name.trim().slice(0, 200) : '';
    if (nameArg) {
      result.name = nameArg;
      notes.push(`имя сохранено: ${nameArg}`);
    }
    if (typeof args.phone === 'string' && args.phone.trim()) {
      const phone = normalizePhone(args.phone);
      if (phone) {
        result.phone = phone;
        notes.push(`номер сохранён: ${phone}`);
      } else {
        turn.phoneRejected = true;
        notes.push('номер неполный или не похож на телефон — вежливо попроси написать номер полностью');
      }
    }
    return notes.join('; ') || 'нечего сохранять';
  }
  if (name === 'set_direction') {
    const d = String(args.direction || '');
    if (!DIRECTIONS.includes(d as AiDirection)) return 'неизвестное направление: smm, development или unknown';
    result.direction = d as AiDirection;
    return `направление: ${d}`;
  }
  if (name === 'handover') {
    const reason = String(args.reason || '') as AgentHandoverReason;
    if (!REASONS.includes(reason)) return 'неизвестная причина передачи';
    // Чат менеджера: ИИ только подстраховывает, клиента не передаёт (26.11.2026).
    if (assist) return 'клиента уже ведёт менеджер — передавать не нужно, просто ответь клиенту';
    // Клиент уже передан команде (менеджера нет): повторно — только с номером.
    if (handedOver && reason !== 'phone_received') {
      return 'клиент уже передан команде, менеджер уведомлён — передавать снова не нужно, просто ответь клиенту';
    }
    if (reason === 'phone_received' && !phoneKnown()) {
      return 'номер ещё не сохранён — сначала получи номер телефона и вызови save_contact';
    }
    // Правило подсказки «сначала попроси номер» держит код: без рассуждения
    // модель передаёт «нужен менеджер» сразу (замер 24.11.2026).
    if (reason === 'needs_human' && !phoneKnown() && !askedBefore) {
      return 'номер ещё не просили — сначала вежливо попроси номер телефона (менеджер позвонит и всё решит); передавать пока рано';
    }
    const topic = typeof args.topic === 'string' && args.topic.trim() ? args.topic.trim().slice(0, 80) : null;
    const summary = typeof args.summary === 'string' && args.summary.trim() ? args.summary.trim().slice(0, 500) : null;
    result.handover = { reason, topic, summary };
    return 'передано — коротко попрощайся с клиентом на его языке, без вопросов: дальше ответит менеджер';
  }
  return `нет такого инструмента: ${name}`;
}
