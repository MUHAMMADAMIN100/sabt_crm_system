import { Between, In, IsNull, Not, Repository } from 'typeorm';
import { ClientLead, ClientLeadStatus, LeadBase, leadBaseOf, leadPageOf } from './client-lead.entity';
import { Task } from '../tasks/task.entity';

/**
 * Встречи и повторные звонки по своим клиентам — для утреннего плана,
 * напоминания «через час» и /today в Telegram (14.11.2026).
 *
 * Форма клиента обещает: «Появится в Календаре на выбранный час и придёт
 * напоминание». Менеджеру продаж задачу под встречу не создаём (см.
 * ClientsService.syncMeetingTask), поэтому читаем лиды напрямую. Встречу,
 * у которой есть задача-двойник (владелец не МП), пропускаем — по ней
 * напомнит сама задача, иначе вышло бы два сообщения.
 *
 * Не напоминаем (15.11.2026, единая воронка): закрытые сделки (won и lost),
 * лиды «на паузе» и встречу, по которой уже отмечен итог (meetingResult —
 * «состоялась»/«не состоялась»): о прошедшей встрече напоминать нечего.
 *
 * База Samad (19.12.2026, SAMAD_CLIENTS_SPEC §1 п.6): это личные напоминания
 * ответственному — они работают для обеих баз; ссылка ведёт на карточку
 * клиента своей базы. «Сегодня» продаж (/sales/agenda) — только WeBrand.
 */

export type LeadAgendaKind = 'meeting' | 'call';

export interface LeadAgendaItem {
  leadId: string;
  ownerId: string;
  name: string;
  kind: LeadAgendaKind;
  at: Date;
  /** База клиента — для ссылки на карточку (19.12.2026). */
  base: LeadBase;
}

const TZ = 'Asia/Dushanbe';

export const LEAD_AGENDA_LABEL: Record<LeadAgendaKind, string> = {
  meeting: 'Встреча',
  call: 'Перезвонить',
};

export const LEAD_AGENDA_ICON: Record<LeadAgendaKind, string> = {
  meeting: '🤝',
  call: '📞',
};

/** Карточка клиента: /clients?id= открывает форму лида (как из Календаря);
 *  клиент базы Samad — /clients/samad?id= (19.12.2026). */
export const leadLink = (leadId: string, base?: LeadBase | null) => `${leadPageOf(base)}?id=${leadId}`;

/** «15:00» по Душанбе. */
export const leadTime = (d: Date) =>
  new Date(d).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: TZ });

/** «Встреча: Кафе «Сафо» — 15:00» — без HTML. */
export const leadAgendaText = (it: LeadAgendaItem) =>
  `${LEAD_AGENDA_LABEL[it.kind]}: ${it.name} — ${leadTime(it.at)}`;

const inWindow = (d: Date | null | undefined, from: Date, to: Date) => {
  if (!d) return false;
  const t = new Date(d).getTime();
  return t >= from.getTime() && t <= to.getTime();
};

type LeadRow = Pick<ClientLead, 'id' | 'name' | 'ownerId' | 'status' | 'nextContactAt' | 'repeatCallAt' | 'meetingTaskId'>
  & Partial<Pick<ClientLead, 'onHold' | 'meetingResult' | 'base'>>;

/** Закрытые этапы — по ним дел нет. */
const CLOSED: ClientLeadStatus[] = [ClientLeadStatus.WON, ClientLeadStatus.LOST];

/** Чистая часть: из лидов — пункты окна [from, to]. liveTaskIds — задачи-
 *  двойники встреч, которые ещё есть в базе. */
export function leadAgendaItems(leads: LeadRow[], liveTaskIds: Set<string>, from: Date, to: Date): LeadAgendaItem[] {
  const out: LeadAgendaItem[] = [];
  for (const l of leads) {
    if (!l.ownerId || CLOSED.includes(l.status) || l.onHold) continue;
    const name = String(l.name || '').trim() || 'Клиент';
    const base = leadBaseOf(l);
    if (!l.meetingResult && inWindow(l.nextContactAt, from, to) && !(l.meetingTaskId && liveTaskIds.has(l.meetingTaskId))) {
      out.push({ leadId: l.id, ownerId: l.ownerId, name, kind: 'meeting', at: new Date(l.nextContactAt), base });
    }
    if (inWindow(l.repeatCallAt, from, to)) {
      out.push({ leadId: l.id, ownerId: l.ownerId, name, kind: 'call', at: new Date(l.repeatCallAt as Date), base });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Встречи и звонки по лидам в окне; ownerId — только свои. */
export async function fetchLeadAgenda(
  leadRepo: Repository<ClientLead>,
  taskRepo: Repository<Task>,
  from: Date,
  to: Date,
  ownerId?: string,
): Promise<LeadAgendaItem[]> {
  const base: Record<string, any> = {
    status: Not(In(CLOSED)),
    onHold: false,
    ownerId: ownerId || Not(IsNull()),
  };
  const leads = await leadRepo.find({
    where: [
      // Встреча с отмеченным итогом — уже не повод напоминать.
      { ...base, nextContactAt: Between(from, to), meetingResult: IsNull() },
      { ...base, repeatCallAt: Between(from, to) },
    ] as any,
    select: ['id', 'name', 'ownerId', 'status', 'nextContactAt', 'repeatCallAt', 'meetingTaskId', 'onHold', 'meetingResult', 'base'],
  });
  if (!leads || leads.length === 0) return [];

  const twinIds = leads.map(l => l.meetingTaskId).filter((id): id is string => !!id);
  const live = twinIds.length
    ? await taskRepo.find({ where: { id: In(twinIds) } as any, select: ['id'] })
    : [];
  return leadAgendaItems(leads, new Set(live.map(t => t.id)), from, to);
}
