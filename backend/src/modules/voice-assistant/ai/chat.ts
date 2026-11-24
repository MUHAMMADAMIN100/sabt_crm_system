import { AiProviderError, chatProviders, ChatProvider, classifyAiFailure, ProviderId } from './providers';

/** Сообщения и инструменты — в формате OpenAI Chat Completions. */
export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, any> };
}

export interface ChatReply {
  content: string | null;
  toolCalls: ToolCall[];
  provider: ProviderId;
}

const TIMEOUT_MS = 60_000;

export interface ChatOptions {
  /** Без рассуждения модели: ответ за ~2 с вместо ~5 с (ИИ «Директа», 24.11.2026). */
  fast?: boolean;
}

/** Самое быстрое рассуждение, какое модель принимает; '' — у модели его нет. */
export function fastestEffort(model: string): '' | 'none' | 'minimal' | 'low' {
  if (/^(gpt-5\.\d|gpt-6)/.test(model)) return 'none';
  if (/^gpt-5(-mini|-nano)?(-\d{4}-\d{2}-\d{2})?$/.test(model)) return 'minimal';
  if (/^o\d/.test(model)) return 'low';
  return '';
}

/**
 * Один шаг разговора с ИИ. Идём по поставщикам по порядку; preferred — тот,
 * что уже ответил в этом разговоре (чтобы шаги одной команды шли через
 * одного поставщика, пока он жив).
 */
export async function chatStep(
  messages: ChatMessage[],
  tools: ToolSpec[],
  preferred?: ProviderId,
  options: ChatOptions = {},
): Promise<ChatReply> {
  const all = chatProviders();
  const ordered = preferred
    ? [...all.filter((p) => p.id === preferred), ...all.filter((p) => p.id !== preferred)]
    : all;
  const errors: AiProviderError[] = [];
  for (const p of ordered) {
    try {
      return await callProvider(p, messages, tools, options);
    } catch (e: any) {
      errors.push(e instanceof AiProviderError ? e : new AiProviderError(p.id, 'unknown', null, String(e?.message || e)));
    }
  }
  throw new AllChatFailed(errors);
}

export class AllChatFailed extends Error {
  constructor(readonly errors: AiProviderError[]) {
    super(errors.map((e) => e.message).join(' | ') || 'нет поставщиков ИИ');
  }
}

async function callProvider(p: ChatProvider, messages: ChatMessage[], tools: ToolSpec[], options: ChatOptions): Promise<ChatReply> {
  try {
    return await callOnce(p, messages, tools, options);
  } catch (e: any) {
    // Новые модели OpenAI (gpt-5.4+) в chat/completions не принимают
    // reasoning_effort вместе с инструментами — повторяем с 'none'.
    if (e instanceof AiProviderError && e.status === 400 && /reasoning/i.test(e.message) && !(p as any).noReasoning) {
      return callOnce({ ...p, reasoning: 'none' as any, noReasoning: true } as any, messages, tools, options);
    }
    throw e;
  }
}

/**
 * OpenAI — через Responses API: там модели gpt-5.x могут рассуждать и
 * одновременно вызывать инструменты (в chat/completions для gpt-5.4 с
 * инструментами разрешено только reasoning_effort='none', и модель чаще
 * ошибается — прогон 09.11.2026). OPENAI_API_MODE=chat — старый путь.
 */
async function callResponses(p: ChatProvider, messages: ChatMessage[], tools: ToolSpec[], options: ChatOptions): Promise<ChatReply> {
  const instructions = messages.filter((m) => m.role === 'system').map((m) => (m as any).content).join('\n\n');
  const input: any[] = [];
  for (const m of messages) {
    if (m.role === 'user') input.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      if (m.content) input.push({ role: 'assistant', content: m.content });
      for (const c of m.tool_calls || []) {
        input.push({ type: 'function_call', call_id: c.id, name: c.function.name, arguments: c.function.arguments || '{}' });
      }
    } else if (m.role === 'tool') {
      input.push({ type: 'function_call_output', call_id: m.tool_call_id, output: m.content });
    }
  }
  const body: Record<string, any> = {
    model: p.model,
    instructions,
    input,
    max_output_tokens: 4000,
    store: false,
  };
  if (tools.length) {
    body.tools = tools.map((t) => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters, strict: false }));
    body.tool_choice = 'auto';
  }
  const effort = options.fast
    ? fastestEffort(p.model)
    : process.env.OPENAI_REASONING || (/^(gpt-5|gpt-6|o\d)/.test(p.model) ? 'low' : '');
  if (effort && !(p as any).noReasoning) body.reasoning = { effort };

  let res: Response;
  try {
    res = await fetch(`${p.baseUrl}/responses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e: any) {
    throw new AiProviderError(p.id, 'network', null, String(e?.message || e));
  }
  const raw = await res.text();
  if (!res.ok) throw new AiProviderError(p.id, classifyAiFailure(res.status, raw), res.status, raw.slice(0, 400));
  let json: any;
  try { json = JSON.parse(raw); } catch {
    throw new AiProviderError(p.id, 'unknown', res.status, `неожиданный ответ: ${raw.slice(0, 120)}`);
  }
  const out: any[] = Array.isArray(json?.output) ? json.output : [];
  // gpt-5.x иногда отдаёт ответ дважды: черновик (commentary) и итог
  // (final_answer) — берём только итог, иначе текст удваивается (24.11.2026).
  const said = out.filter((o) => o?.type === 'message');
  const finals = said.filter((o) => o.phase === 'final_answer');
  const text = (finals.length ? finals : said)
    .flatMap((o) => (Array.isArray(o.content) ? o.content : []))
    .filter((c: any) => c?.type === 'output_text')
    .map((c: any) => String(c.text || ''))
    .join('')
    .trim();
  const toolCalls: ToolCall[] = out
    .filter((o) => o?.type === 'function_call' && o.name)
    .map((o, i) => ({
      id: String(o.call_id || o.id || `call_${Date.now().toString(36)}_${i}`),
      type: 'function' as const,
      function: { name: String(o.name), arguments: String(o.arguments || '{}') },
    }));
  return { content: text || null, toolCalls, provider: p.id };
}

async function callOnce(p: ChatProvider, messages: ChatMessage[], tools: ToolSpec[], options: ChatOptions): Promise<ChatReply> {
  if (p.id === 'openai' && process.env.OPENAI_API_MODE !== 'chat') return callResponses(p, messages, tools, options);
  const body: Record<string, any> = {
    model: p.model,
    messages,
  };
  if (tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if (p.id === 'openai') {
    body.max_completion_tokens = 4000;
    const reasoning = options.fast && !(p as any).noReasoning ? fastestEffort(p.model) || undefined : p.reasoning;
    if (reasoning) body.reasoning_effort = reasoning;
    else body.temperature = 0.1;
  } else if (p.id === 'groq') {
    body.max_completion_tokens = 4000;
    if (p.reasoning) body.reasoning_effort = p.reasoning;
    body.temperature = 0.1;
  } else {
    body.temperature = 0.1;
  }

  let res: Response;
  try {
    res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${p.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e: any) {
    throw new AiProviderError(p.id, 'network', null, String(e?.message || e));
  }
  const raw = await res.text();
  if (!res.ok) throw new AiProviderError(p.id, classifyAiFailure(res.status, raw), res.status, raw.slice(0, 400));
  let json: any;
  try { json = JSON.parse(raw); } catch {
    throw new AiProviderError(p.id, 'unknown', res.status, `неожиданный ответ: ${raw.slice(0, 120)}`);
  }
  const msg = json?.choices?.[0]?.message;
  if (!msg) throw new AiProviderError(p.id, 'unknown', res.status, 'пустой ответ');
  const toolCalls: ToolCall[] = Array.isArray(msg.tool_calls)
    ? msg.tool_calls
      .filter((c: any) => c?.function?.name)
      .map((c: any, i: number) => ({
        id: String(c.id || `call_${Date.now().toString(36)}_${i}`),
        type: 'function' as const,
        function: { name: String(c.function.name), arguments: String(c.function.arguments || '{}') },
      }))
    : [];
  return { content: typeof msg.content === 'string' ? msg.content : null, toolCalls, provider: p.id };
}
