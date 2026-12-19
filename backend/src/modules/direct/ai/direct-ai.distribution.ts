/**
 * Кому ИИ-ассистент отдаёт клиента — данные из базы для правил
 * pickManager / chooseReturning / nextWorkStart (direct-ai.rules.ts).
 */
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/user.entity';
import { canLead } from '../direct-access';
import { dushanbeToday, VACATION_NOW_SQL } from '../../employees/vacation';
import { instagramKey, phoneKey } from '../../clients/lead-duplicates';
import { Candidate, FoundLead, inWorkHours, nextWorkStart, pickManager } from './direct-ai.rules';
import type { AiDirection } from './direct-ai.entity';

const ROLE_DIRECTION: Record<string, 'smm' | 'development'> = {
  sales_manager_smm: 'smm',
  sales_manager_dev: 'development',
};

/** Направления продаж по основной и второй роли. */
export function directionsOf(u: { role?: string | null; secondaryRole?: string | null }): ('smm' | 'development')[] {
  const out = new Set<'smm' | 'development'>();
  for (const r of [u.role, u.secondaryRole]) if (r && ROLE_DIRECTION[r]) out.add(ROLE_DIRECTION[r]);
  return [...out];
}

@Injectable()
export class DirectAiDistribution {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  /** Менеджеры продаж, которые могут вести клиентов, — со сменой, отсутствием и очередью.
   *  Ключи сотрудников сравниваем текстом: shift_absences."employeeId" — varchar,
   *  а users.id — uuid (и на старой схеме прода типы могут отличаться). */
  async candidates(): Promise<Candidate[]> {
    const today = dushanbeToday();
    const rows: any[] = await this.users.query(
      `SELECT u.id, u.name, u.role, u."secondaryRole", u."extraPermissions", u."deniedPermissions", u."isActive", u."isBlocked",
              EXISTS (SELECT 1 FROM work_shifts ws WHERE ws."employeeId"::text = u.id::text AND ws."endedAt" IS NULL) AS "onShift",
              (EXISTS (SELECT 1 FROM shift_absences sa WHERE sa."employeeId"::text = u.id::text AND sa.date = $1::date)
                OR EXISTS (SELECT 1 FROM employees e WHERE e."userId"::text = u.id::text AND ${VACATION_NOW_SQL('e', '$1::date')})) AS absent,
              (SELECT max(h."createdAt") FROM direct_ai_handovers h WHERE h."managerId" = u.id) AS "lastAiAt"
         FROM users u
        WHERE u."isActive" = true AND COALESCE(u."isBlocked", false) = false`,
      [today],
    );
    return rows
      .filter(u => canLead(u))
      .map(u => ({
        id: u.id,
        name: u.name || '',
        directions: directionsOf(u),
        onShift: !!u.onShift,
        absent: !!u.absent,
        lastAiAt: u.lastAiAt ? new Date(u.lastAiAt) : null,
      }));
  }

  async pick(direction: AiDirection): Promise<{ manager: Candidate; onShift: boolean } | null> {
    return pickManager(await this.candidates(), direction);
  }

  /** Владелец прошлого лида — если он ещё может вести клиентов. */
  async owner(userId: string | null): Promise<{ id: string; name: string; onShift: boolean } | null> {
    if (!userId) return null;
    const found = (await this.candidates()).find(c => c.id === userId);
    return found ? { id: found.id, name: found.name, onShift: found.onShift } : null;
  }

  /** Прошлые лиды клиента — по телефону (9 последних цифр) и Instagram, во всех направлениях.
   *  Только база WeBrand (19.12.2026, SAMAD_CLIENTS_SPEC §1 п.5): лиды Instagram
   *  идут только в WeBrand — клиента Samad ИИ не цепляет и «Позвонить» на нём не ставит. */
  async findLeads(phone: string | null, username: string | null): Promise<FoundLead[]> {
    const pk = phoneKey(phone);
    const ik = instagramKey(username);
    if (!pk && !ik) return [];
    const rows: any[] = await this.users.query(
      `SELECT id, "ownerId", status::text AS status, direction::text AS direction, "updatedAt", "contactPhone", "contactInstagram", "contactInfo"
         FROM client_leads
        WHERE base = 'webrand'
          AND (($1::text IS NOT NULL AND (regexp_replace(COALESCE("contactPhone", ''), '\\D', '', 'g') LIKE '%' || $1
                                         OR regexp_replace(COALESCE("contactInfo", ''), '\\D', '', 'g') LIKE '%' || $1 || '%'))
           OR ($2::text IS NOT NULL AND lower(COALESCE("contactInstagram", '')) LIKE '%' || $2 || '%'))`,
      [pk, ik],
    );
    return rows
      .filter(r => (pk && (phoneKey(r.contactPhone) === pk || String(r.contactInfo || '').replace(/\D+/g, '').includes(pk)))
        || (ik && instagramKey(r.contactInstagram) === ik))
      .map(r => ({ id: r.id, ownerId: r.ownerId, status: r.status, direction: r.direction, updatedAt: new Date(r.updatedAt) }));
  }

  /**
   * С какого момента 30 минут на звонок, если менеджер не на смене: сейчас его
   * рабочее время по графику — сразу; иначе — начало ближайшего рабочего дня
   * (ночью, в выходной, в день отсутствия). Плавающий график — null: отсчёт
   * начнётся, когда он откроет смену.
   */
  async clockFor(userId: string, at: Date): Promise<Date | null> {
    const rows: any[] = await this.users.query(
      `SELECT "userId", "validFrom", "startTime", "endTime", workdays, floating, "followsCompany"
         FROM work_schedules
        WHERE ("userId"::text = $1::text OR "userId" IS NULL) AND "validFrom" <= $2::date
        ORDER BY "validFrom" DESC`,
      [userId, dushanbeToday()],
    );
    const mine = rows.find(r => r.userId === userId);
    const company = rows.find(r => r.userId === null);
    const row = mine && !mine.followsCompany ? mine : company;
    const sched = {
      startTime: row?.startTime || '09:00',
      endTime: row?.endTime || '18:00',
      workdays: row?.workdays || '1,2,3,4,5,6',
      floating: !!row?.floating,
    };
    const absences: any[] = await this.users.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS d FROM shift_absences WHERE "employeeId"::text = $1::text AND date >= $2::date`,
      [userId, dushanbeToday()],
    );
    const absent = new Set(absences.map(a => a.d));
    if (inWorkHours(at, sched, absent)) return at;
    return nextWorkStart(at, sched, absent);
  }
}
