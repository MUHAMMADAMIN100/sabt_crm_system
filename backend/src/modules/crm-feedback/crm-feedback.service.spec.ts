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

  it('под «Войти как» ошибка в журнал не пишется', async () => {
    const { svc, query } = make();
    await svc.record({ source: 'server', message: 'boom', status: 500 }, { id: 'u1', impersonatorId: 'f1' });
    expect(query).not.toHaveBeenCalled();
  });

  it('сверх лимита 10 в час — без сообщения, но следующее сообщение говорит, сколько пропущено', async () => {
    const { svc, telegram } = make();
    for (let i = 0; i < 12; i++) await svc.record({ source: 'server', message: `boom ${'x'.repeat(i)}`, status: 500 }, user);
    expect(telegram.sendToUser).toHaveBeenCalledTimes(10);
    (svc as any).sentAt.length = 0;
    await svc.record({ source: 'server', message: 'после часа', status: 500 }, user);
    expect(telegram.sendToUser).toHaveBeenLastCalledWith('f1', expect.stringContaining('Ещё 2 новых ошибок'));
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

  describe('статус отзыва — автор узнаёт сам', () => {
    const withUpdate = (row: any) => {
      const query = jest.fn(async (sql: string, _params?: any[]) => (sql.includes('UPDATE crm_feedback') ? [[row], 1] : []));
      const telegram = { sendToUser: jest.fn().mockResolvedValue(undefined), appUrl: 'https://crm.test' };
      const notifications = { create: jest.fn().mockResolvedValue({}) };
      return { svc: new CrmFeedbackService({ query } as any, telegram as any, notifications as any), telegram, notifications };
    };
    const base = { id: 'fb1', userId: 'u1', text: 'Не вижу рассрочку', updatedAt: 'x', resolvedAt: null };

    it('«Сделано» с ответом — колокольчик и Telegram автору', async () => {
      const { svc, telegram, notifications } = withUpdate({ ...base, status: 'done', ownerNote: 'Исправили', prevStatus: 'new', prevNote: null });
      const res = await svc.updateFeedback('fb1', { status: 'done', ownerNote: 'Исправили' }, { id: 'f1' });
      expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({
        userId: 'u1', title: 'Ваша заявка о CRM: Сделано', link: '/?feedback=mine',
      }));
      expect(telegram.sendToUser).toHaveBeenCalledWith('u1', expect.stringContaining('Ответ руководителя: Исправили'));
      expect((res as any).userId).toBeUndefined();
    });

    it('ничего не поменялось — тишина; свой отзыв владельцу не шлём', async () => {
      const same = withUpdate({ ...base, status: 'accepted', ownerNote: null, prevStatus: 'accepted', prevNote: null });
      await same.svc.updateFeedback('fb1', { status: 'accepted' }, { id: 'f1' });
      expect(same.telegram.sendToUser).not.toHaveBeenCalled();
      const own = withUpdate({ ...base, userId: 'f1', status: 'done', ownerNote: null, prevStatus: 'new', prevNote: null });
      await own.svc.updateFeedback('fb1', { status: 'done' }, { id: 'f1' });
      expect(own.notifications.create).not.toHaveBeenCalled();
    });
  });

  it('журнал и все отзывы — только основатель и не через «Войти как»', () => {
    expect(isCrmOwner({ id: 'f1', role: 'founder' })).toBe(true);
    expect(isCrmOwner({ id: 'a1', role: 'admin' })).toBe(false);
    expect(isCrmOwner({ id: 'f1', role: 'founder', impersonatorId: 'x' })).toBe(false);
    expect(isCrmOwner({ id: 'f1', role: 'founder', isBlocked: true })).toBe(false);
  });
});
