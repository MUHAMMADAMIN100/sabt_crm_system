import { UsersController } from './users.controller';

/** GET /users/:id (27.11.2026): чужую учётную запись целиком видят те, у
 *  кого открыт раздел «Сотрудники»; остальным — имя, роль и фото. */

const USER = {
  id: 'u1', name: 'Сотрудник Первый', email: 'first@example.com', role: 'videographer', secondaryRole: null,
  avatar: 'db:1', isActive: true, isBlocked: true, blockReason: 'причина',
  extraPermissions: ['finance.manage'], deniedPermissions: null, twoFactorEnabled: false,
};

function make() {
  const service = { findOne: jest.fn(async () => ({ ...USER })) };
  return new UsersController(service as any);
}

const req = (user: any) => ({ user: { secondaryRole: null, extraPermissions: null, deniedPermissions: null, ...user } });

describe('GET /users/:id — чужая учётная запись', () => {
  it('обычному сотруднику — только имя, роль и фото', async () => {
    const res = await make().findOne('u1', req({ id: 'v', role: 'developer' }));
    expect(res).toEqual({
      id: 'u1', name: 'Сотрудник Первый', role: 'videographer', secondaryRole: null, avatar: 'db:1', isActive: true,
    });
  });

  it('себе и тем, у кого открыт раздел «Сотрудники», — целиком', async () => {
    await expect(make().findOne('u1', req({ id: 'u1', role: 'videographer' })))
      .resolves.toMatchObject({ email: 'first@example.com', extraPermissions: ['finance.manage'] });
    await expect(make().findOne('u1', req({ id: 'a', role: 'admin' })))
      .resolves.toMatchObject({ blockReason: 'причина' });
    await expect(make().findOne('u1', req({ id: 'd', role: 'dev_director' })))
      .resolves.toMatchObject({ email: 'first@example.com' });
  });

  it('личный запрет на раздел «Сотрудники» закрывает и чужую учётку', async () => {
    const res: any = await make().findOne('u1', req({ id: 'a', role: 'admin', deniedPermissions: ['employees.view'] }));
    expect(res).not.toHaveProperty('email');
    expect(res).not.toHaveProperty('blockReason');
  });
});
