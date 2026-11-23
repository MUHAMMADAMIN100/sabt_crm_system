import { transcribe } from './speech';

/** Голосовые клиентов Директа (23.11.2026): свой формат файла и своя подсказка. */
describe('transcribe — параметры для голосовых из Instagram', () => {
  const env = { ...process.env };
  let sent: FormData[] = [];

  beforeEach(() => {
    sent = [];
    process.env = { ...env, OPENAI_API_KEY: 'test-key', GROQ_API_KEY: '', GEMINI_API_KEY: '' };
    (global as any).fetch = jest.fn(async (_url: string, init: { body: FormData }) => {
      sent.push(init.body);
      return { ok: true, status: 200, text: async () => JSON.stringify({ text: 'Здравствуйте, нужен сайт' }) };
    });
  });
  afterAll(() => { process.env = env; });

  it('отправляет файл с переданным именем и типом и свою подсказку', async () => {
    const r = await transcribe(Buffer.from([1, 2, 3]), '', { prompt: 'Клиент агентства WebRand', filename: 'voice.m4a', mime: 'audio/mp4' });
    expect(r.text).toBe('Здравствуйте, нужен сайт');
    const file = sent[0].get('file') as File;
    expect(file.name).toBe('voice.m4a');
    expect(file.type).toBe('audio/mp4');
    expect(sent[0].get('prompt')).toBe('Клиент агентства WebRand');
  });

  it('без параметров — как раньше: voice.ogg и подсказка команд CRM', async () => {
    await transcribe(Buffer.from([1, 2, 3]), '');
    const file = sent[0].get('file') as File;
    expect(file.name).toBe('voice.ogg');
    expect(String(sent[0].get('prompt'))).toMatch(/CRM/);
  });
});
