import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { dushanbeToday } from '../employees/vacation';

/** Заявки Навруза (16.12.2026):
 *  — «проект на паузе»: статус on_hold, с какого дня — smmData.pausedAt,
 *    прежний статус — smmData.pausedFrom (снятие паузы его возвращает);
 *  — «тгк сделайте сюда»: отметка smmData.telegram в профиле проекта.
 *  Сервис без базы, как smm-profile-tiktok.spec.ts. */
function make(over: any = {}, smmData: any = {}) {
  const project: any = { id: 'p', name: 'Sabt', projectType: 'SMM', status: 'planning', isArchived: false, smmData, members: [], ...over };
  const svc: any = Object.create(ProjectsService.prototype);
  svc.repo = {
    findOne: jest.fn(async () => project),
    update: jest.fn(async (_id: string, set: any) => Object.assign(project, set)),
    manager: {
      query: jest.fn(async (sql: string, params: any[]) => {
        if (/UPDATE projects/.test(sql)) {
          const set = JSON.parse(params[0]);
          const unset: string[] = params[2] || [];
          project.smmData = { ...(project.smmData || {}), ...set };
          for (const k of unset) delete project.smmData[k];
        }
        return [];
      }),
    },
  };
  svc.userRepo = { find: jest.fn(async () => []) };
  svc.activityLog = { log: jest.fn() };
  svc.gateway = { broadcast: jest.fn() };
  svc.getSmmProfile = jest.fn(async () => ({ telegram: project.smmData?.telegram === true }));
  return { svc: svc as ProjectsService & any, project };
}

const SPEC = { id: 's', role: 'smm_specialist', name: 'Навруз' };

describe('проект на паузе', () => {
  it('ставит свой SMM-специалист: статус on_hold, дата и прежний статус запомнены', async () => {
    const { svc, project } = make({}, { smmSpecialistIds: ['s'] });
    await expect(svc.setPaused('p', true, SPEC)).resolves.toMatchObject({ paused: true, pausedAt: dushanbeToday() });
    expect(project.status).toBe('on_hold');
    expect(project.smmData).toMatchObject({ pausedAt: dushanbeToday(), pausedFrom: 'planning' });
    // Отрезок паузы для KPI — открытый, с сегодняшнего дня.
    expect(project.smmData.pauses).toEqual([{ from: dushanbeToday(), to: null }]);
    expect(svc.activityLog.log).toHaveBeenCalledWith(expect.objectContaining({ details: expect.objectContaining({ paused: true }) }));
    expect(svc.gateway.broadcast).toHaveBeenCalledWith('projects:changed', { projectId: 'p' });
  });

  it('снятие паузы возвращает прежний статус и убирает отметки', async () => {
    const { svc, project } = make({ status: 'on_hold' }, {
      smmSpecialistIds: ['s'], pausedAt: '2026-12-09', pausedFrom: 'planning', pauses: [{ from: '2026-12-09', to: null }],
    });
    await svc.setPaused('p', false, SPEC);
    expect(project.status).toBe('planning');
    // Отрезок закрыт вчерашним днём (сегодня проект уже работает).
    expect(project.smmData.pauses).toHaveLength(1);
    expect(project.smmData.pauses[0].from).toBe('2026-12-09');
    expect(project.smmData.pauses[0].to < dushanbeToday()).toBe(true);
    expect(project.smmData.pausedAt).toBeUndefined();
    expect(project.smmData.pausedFrom).toBeUndefined();
  });

  it('прежнего статуса нет — после паузы «в работе»', async () => {
    const { svc, project } = make({ status: 'on_hold' });
    await svc.setPaused('p', false, { id: 'f', role: 'founder' });
    expect(project.status).toBe('in_progress');
  });

  it('повтор ничего не пишет', async () => {
    const { svc } = make({ status: 'on_hold' });
    await svc.setPaused('p', true, { id: 'f', role: 'founder' });
    expect(svc.repo.update).not.toHaveBeenCalled();
  });

  it('чужой проект — 403, архив и не SMM — 400', async () => {
    await expect(make({}, { smmSpecialistIds: ['other'] }).svc.setPaused('p', true, SPEC)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make({ isArchived: true, status: 'archived' }).svc.setPaused('p', true, { id: 'f', role: 'founder' }))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(make({ projectType: 'WEBSITE' }).svc.setPaused('p', true, { id: 'f', role: 'founder' }))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Telegram-канал проекта', () => {
  it('свой SMM-специалист включает и выключает, по умолчанию выключено', async () => {
    const { svc, project } = make({}, { smmSpecialistIds: ['s'] });
    expect(project.smmData.telegram).toBeUndefined();
    await svc.setSmmProfile('p', { telegram: true }, SPEC);
    expect(project.smmData.telegram).toBe(true);
    await svc.setSmmProfile('p', { telegram: false }, SPEC);
    expect(project.smmData.telegram).toBeUndefined();
  });

  it('продюсер Telegram не переключает', async () => {
    const { svc, project } = make();
    await svc.setSmmProfile('p', { telegram: true }, { id: 'pr', role: 'producer' });
    expect(project.smmData.telegram).toBeUndefined();
  });
});
