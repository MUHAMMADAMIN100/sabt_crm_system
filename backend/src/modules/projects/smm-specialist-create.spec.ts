import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ProjectsService } from './projects.service';

/** 27.11.2026: SMM-специалист создаёт только SMM-проекты — как и его
 *  руководитель. Проверка стоит в начале create(), до обращений к базе,
 *  поэтому сервис собираем без репозиториев. */
function make() {
  const svc: any = Object.create(ProjectsService.prototype);
  // Всё, что идёт в create() после проверок направления, сюда не доходит:
  // следующая за ними проверка менеджера останавливает вызов.
  svc.validateManagerAssignment = jest.fn(async () => { throw new Error('ПРОВЕРКИ НАПРАВЛЕНИЯ ПРОЙДЕНЫ'); });
  return svc as ProjectsService;
}

const dto = (projectType: string, extra: Record<string, any> = {}) => ({ name: 'Проект', projectType, ...extra } as any);

describe('Создание проекта SMM-специалистом', () => {
  it('проект разработки или дизайна — отказ', async () => {
    for (const type of ['Лендинг', 'Web сайт', 'Дизайн']) {
      await expect(make().create(dto(type), 'u1', 'smm_specialist'))
        .rejects.toThrow('SMM-специалист может создавать только SMM-проекты');
      await expect(make().create(dto(type), 'u1', 'smm_specialist'))
        .rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('вторая роль SMM-специалиста при основной без своего направления — то же правило', async () => {
    await expect(make().create(dto('Лендинг'), 'u1', 'videographer', 'smm_specialist'))
      .rejects.toThrow('SMM-специалист может создавать только SMM-проекты');
  });

  it('SMM-проект — проверку направления проходит (дальше — обычные правила создания)', async () => {
    // Без тарифа и без allowNoTariff срабатывает следующая проверка — про тариф.
    await expect(make().create(dto('SMM'), 'u1', 'smm_specialist'))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(make().create(dto('SMM', { allowNoTariff: true }), 'u1', 'smm_specialist'))
      .rejects.toThrow('ПРОВЕРКИ НАПРАВЛЕНИЯ ПРОЙДЕНЫ');
  });

  it('руководство и руководитель разработки второй ролью — по своим правилам', async () => {
    await expect(make().create(dto('Лендинг'), 'u1', 'smm_specialist', 'dev_director'))
      .rejects.toThrow('ПРОВЕРКИ НАПРАВЛЕНИЯ ПРОЙДЕНЫ');
    await expect(make().create(dto('Лендинг'), 'u1', 'admin', 'smm_specialist'))
      .rejects.toThrow('ПРОВЕРКИ НАПРАВЛЕНИЯ ПРОЙДЕНЫ');
  });

  it('другим ролям правило не мешает', async () => {
    await expect(make().create(dto('Лендинг'), 'u1', 'dev_director'))
      .rejects.toThrow('ПРОВЕРКИ НАПРАВЛЕНИЯ ПРОЙДЕНЫ');
  });
});
