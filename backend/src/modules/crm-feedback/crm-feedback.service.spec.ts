import { CrmFeedbackService } from './crm-feedback.service';
import { isCrmOwner } from './crm-feedback.access';

// Журнал ошибок и отзывы (03.12.2026): запись, Telegram основателю, отзывы.
describe('CrmFeedbackService', () => {
  const make = (insertRow: any = { id: 'e1', inserted: true, prevResolvedAt: null }) => {
    const query = jest.fn(async (sql: string, _params?: any[]) => {
      if (sql.includes('INSERT INTO crm_error_logs')) return [insertRow];
      if (sql.includes("role::text = 'founder'")) return [{ id: 'f1' }];
      if (sql.includes('INSERT INTO crm_feedback')) return [{ id: 'fb1', status: 'new' }];
      return [];
    });
    const telegram = { sendToUser: jest.fn().mockResolvedValue(undefined), appUrl: 'https://crm.test' };
    const svc = new CrmFeedbackService({ query } as any, telegram as any);
    return { svc, query, telegram };
  };
  const user = { id: 'u1', name: 'Сабрина', role: 'sales_manager_dev' };

  it('новая ошибка с сайта — запись и сообщение основателю', async () => {
    const { svc, query, telegram } = make();
    await svc.reportClientError({ message: "Cannot read properties of undefined (reading 'amount')", path: '/finance' }, user);
    expect(query.mock.calls.some(c => String(c[0]).includes('INSERT INTO crm_error_logs'))).toBe(true);
    expect(telegram.sendToUser).toHaveBeenCalledWith('f1', expect.stringContaining('Новая ошибка в CRM'));
  });

  it('повтор открытой ошибки — без сообщения', async () => {
    const { svc, telegram } = make({ id: 'e1', inserted: false, prevResolvedAt: null });
    await svc.record({ source: 'server', message: 'boom', path: '/api/x', method: 'GET', status: 500 }, user);
    expect(telegram.sendToUser).not.toHaveBeenCalled();
  });

  it('обрыв связи с сайта не пишется', async () => {
    const { svc, query } = make();
    await expect(svc.reportClientError({ message: 'Network Error' }, user)).resolves.toMatchObject({ skipped: true });
    expect(query).not.toHaveBeenCalled();
  });

  it('сбой самого журнала не роняет запрос', async () => {
    const query = jest.fn().mockRejectedValue(new Error('db down'));
    const svc = new CrmFeedbackService({ query } as any);
    await expect(svc.record({ source: 'server', message: 'x' }, null)).resolves.toBeUndefined();
  });

  it('отзыв: проверяет текст и скриншот, сохраняет контекст', async () => {
    const { svc, query } = make();
    await expect(svc.createFeedback(user, { text: 'ок' })).rejects.toThrow('Напишите');
    await expect(svc.createFeedback(user, { text: 'Кнопка не работает', image: 'data:text/html;base64,AA' })).rejects.toThrow('Скриншот');
    await svc.createFeedback(user, { text: 'Кнопка не работает', kind: 'bug', context: { path: '/finance', evil: 1 } });
    const call = query.mock.calls.find(c => String(c[0]).includes('INSERT INTO crm_feedback'))!;
    const params = call[1] as any[];
    expect(params[3]).toBe('bug');
    expect(JSON.parse(params[5])).toMatchObject({ path: '/finance' });
    expect(JSON.parse(params[5]).evil).toBeUndefined();
  });

  it('журнал и все отзывы — только основатель и не через «Войти как»', () => {
    expect(isCrmOwner({ id: 'f1', role: 'founder' })).toBe(true);
    expect(isCrmOwner({ id: 'a1', role: 'admin' })).toBe(false);
    expect(isCrmOwner({ id: 'f1', role: 'founder', impersonatorId: 'x' })).toBe(false);
    expect(isCrmOwner({ id: 'f1', role: 'founder', isBlocked: true })).toBe(false);
  });
});
