jest.mock('../../voice-assistant/ai/chat', () => ({
  chatStep: jest.fn(async () => ({ content: 'Здравствуйте! Чем можем помочь?', toolCalls: [], provider: 'openai' })),
}));

import { chatStep } from '../../voice-assistant/ai/chat';
import { runAgent } from './direct-ai.agent';

/** ИИ «Директа» отвечает без рассуждения модели — ~2 с вместо ~5 с (24.11.2026). */
describe('runAgent — быстрый режим по умолчанию', () => {
  it('без своего chat зовёт chatStep с { fast: true }', async () => {
    const r = await runAgent({
      about: 'WebRand',
      history: [{ role: 'client', text: 'Здравствуйте', at: new Date('2026-11-24T10:00:00Z') }],
      known: { name: null, phone: null, direction: null, phoneAsks: 0 },
      now: new Date('2026-11-24T10:00:01Z'),
    });
    expect(r.reply).toBe('Здравствуйте! Чем можем помочь?');
    expect(chatStep).toHaveBeenCalledWith(expect.any(Array), expect.any(Array), undefined, { fast: true });
  });
});
