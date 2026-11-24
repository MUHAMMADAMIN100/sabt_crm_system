import { chatStep } from './chat';

/**
 * Responses API у gpt-5.x иногда отдаёт ответ дважды: черновик (phase
 * commentary) и итог (phase final_answer). Клиенту — только итог (24.11.2026).
 */
describe('chatStep — черновик и итог модели', () => {
  const saved = { ...process.env };
  let output: any[];

  beforeEach(() => {
    for (const k of ['OPENAI_MODEL', 'OPENAI_REASONING', 'OPENAI_API_MODE', 'GROQ_API_KEY', 'GEMINI_API_KEY']) delete process.env[k];
    process.env.OPENAI_API_KEY = 'test-key';
    (global as any).fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ output }) }));
  });

  afterEach(() => {
    process.env = { ...saved };
    delete (global as any).fetch;
  });

  const msg = (text: string, phase?: string) => ({ type: 'message', ...(phase ? { phase } : {}), content: [{ type: 'output_text', text }] });

  it('черновик + итог с тем же текстом — текст один раз', async () => {
    output = [msg('Здравствуйте! Поможем с сайтом.', 'commentary'), msg('Здравствуйте! Поможем с сайтом.', 'final_answer')];
    const r = await chatStep([{ role: 'user', content: 'Нужен сайт' }], [], undefined, { fast: true });
    expect(r.content).toBe('Здравствуйте! Поможем с сайтом.');
  });

  it('итога нет (черновик перед вызовом инструмента) — текст как раньше', async () => {
    output = [msg('Сохраняю направление.', 'commentary'), { type: 'function_call', call_id: 'c1', name: 'set_direction', arguments: '{"direction":"smm"}' }];
    const r = await chatStep([{ role: 'user', content: 'Нужен СММ' }], []);
    expect(r.content).toBe('Сохраняю направление.');
    expect(r.toolCalls).toHaveLength(1);
  });

  it('без phase (старые модели) — весь текст, как раньше', async () => {
    output = [msg('Часть 1. '), msg('Часть 2.')];
    const r = await chatStep([{ role: 'user', content: 'Привет' }], []);
    expect(r.content).toBe('Часть 1. Часть 2.');
  });
});
