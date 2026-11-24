import { chatStep, fastestEffort } from './chat';

/**
 * Быстрый режим (ИИ «Директа», 24.11.2026): без рассуждения модели — ответ
 * за ~2 с вместо ~5 с. Голосовой бот зовёт chatStep без опции — как раньше.
 */
describe('chatStep — быстрый режим', () => {
  const saved = { ...process.env };
  let bodies: any[];

  beforeEach(() => {
    for (const k of ['OPENAI_MODEL', 'OPENAI_REASONING', 'OPENAI_API_MODE', 'GROQ_API_KEY', 'GEMINI_API_KEY']) delete process.env[k];
    process.env.OPENAI_API_KEY = 'test-key';
    bodies = [];
    (global as any).fetch = jest.fn(async (url: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      const json = String(url).endsWith('/responses')
        ? { output: [{ type: 'message', content: [{ type: 'output_text', text: 'Здравствуйте!' }] }] }
        : { choices: [{ message: { content: 'Здравствуйте!' } }] };
      return { ok: true, status: 200, text: async () => JSON.stringify(json) };
    });
  });

  afterEach(() => {
    process.env = { ...saved };
    delete (global as any).fetch;
  });

  const ask = (options?: { fast?: boolean }) => chatStep([{ role: 'user', content: 'Привет' }], [], undefined, options);

  it('fastestEffort — самое быстрое рассуждение, какое модель принимает', () => {
    expect(fastestEffort('gpt-5.4-mini')).toBe('none');
    expect(fastestEffort('gpt-6')).toBe('none');
    expect(fastestEffort('gpt-5-mini')).toBe('minimal');
    expect(fastestEffort('gpt-5')).toBe('minimal');
    expect(fastestEffort('o4-mini')).toBe('low');
    expect(fastestEffort('gpt-4.1-mini')).toBe('');
  });

  it('быстрый режим — рассуждение выключено', async () => {
    await ask({ fast: true });
    expect(bodies[0].reasoning).toEqual({ effort: 'none' });
  });

  it('без опции — рассуждение как раньше (голосовой бот)', async () => {
    await ask();
    expect(bodies[0].reasoning).toEqual({ effort: 'low' });
  });

  it('OPENAI_REASONING не перекрывает быстрый режим', async () => {
    process.env.OPENAI_REASONING = 'medium';
    await ask({ fast: true });
    expect(bodies[0].reasoning).toEqual({ effort: 'none' });
  });

  it('модель без рассуждения — параметр не шлём', async () => {
    process.env.OPENAI_MODEL = 'gpt-4.1-mini';
    await ask({ fast: true });
    expect(bodies[0]).not.toHaveProperty('reasoning');
  });

  it('старый путь chat/completions — reasoning_effort none', async () => {
    process.env.OPENAI_API_MODE = 'chat';
    process.env.OPENAI_REASONING = 'medium';
    await ask({ fast: true });
    expect(bodies[0].reasoning_effort).toBe('none');
  });
});
