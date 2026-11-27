import { ForbiddenException } from '@nestjs/common';
import { TimeTrackerService } from './time-tracker.service';

/** 27.11.2026: чужое время и сводку руководитель направления смотрит только
 *  у своей команды; руководству компании и руководителю SMM — без изменений. */
const EMP = '22222222-2222-4222-8222-222222222222';

function make(target: { role: string | null; secondaryRole: string | null } | null) {
  const svc: any = Object.create(TimeTrackerService.prototype);
  const query = jest.fn(async () => (target ? [target] : []));
  svc.taskRepo = { manager: { query } };
  return { svc: svc as TimeTrackerService, query };
}

describe('Учёт времени: чужие записи', () => {
  it('руководитель разработки: своя команда — можно, сотрудник SMM — 403', async () => {
    const own = make({ role: 'developer', secondaryRole: null });
    await expect(own.svc.assertCanViewEmployee({ id: 'dd-1', role: 'dev_director' }, EMP)).resolves.toBeUndefined();
    expect(own.query).toHaveBeenCalledWith(expect.stringContaining('FROM users WHERE id = $1'), [EMP]);

    const foreign = make({ role: 'smm_specialist', secondaryRole: null });
    await expect(foreign.svc.assertCanViewEmployee({ id: 'dd-1', role: 'dev_director' }, EMP))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('вторая роль считается с обеих сторон', async () => {
    // Руководитель разработки второй ролью поверх менеджера продаж.
    const lead = { id: 'sm-1', role: 'sales_manager_dev', secondaryRole: 'dev_director' };
    const own = make({ role: 'videographer', secondaryRole: 'developer' });
    await expect(own.svc.assertCanViewEmployee(lead, EMP)).resolves.toBeUndefined();

    const foreign = make({ role: 'videographer', secondaryRole: 'video_editor' });
    await expect(foreign.svc.assertCanViewEmployee(lead, EMP)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('несуществующий сотрудник и мусорный id — 403 без запроса с этим id', async () => {
    const missing = make(null);
    await expect(missing.svc.assertCanViewEmployee({ id: 'pm-1', role: 'pm_dev' }, EMP))
      .rejects.toBeInstanceOf(ForbiddenException);

    const junk = make({ role: 'developer', secondaryRole: null });
    await expect(junk.svc.assertCanViewEmployee({ id: 'pm-1', role: 'pm_dev' }, 'not-a-uuid'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(junk.query).not.toHaveBeenCalled();
  });

  it('своё время, руководство компании и руководитель SMM — без проверки', async () => {
    const { svc, query } = make({ role: 'smm_specialist', secondaryRole: null });
    await svc.assertCanViewEmployee({ id: EMP, role: 'pm_dev' }, EMP);
    await svc.assertCanViewEmployee({ id: 'f-1', role: 'founder' }, EMP);
    await svc.assertCanViewEmployee({ id: 'a-1', role: 'admin', secondaryRole: 'dev_director' }, EMP);
    await svc.assertCanViewEmployee({ id: 's-1', role: 'smm_director' }, EMP);
    expect(query).not.toHaveBeenCalled();
  });
});
