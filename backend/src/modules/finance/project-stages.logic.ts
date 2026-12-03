/** Этапы проекта разработки (решение владельца 03.12.2026): кроме основного
 *  договора (тариф проекта) у проекта бывают доработки — «этапы» со своим
 *  названием и суммой. Части оплаты привязаны к этапу (stageId; пусто —
 *  основной договор). Сумма проекта = договор + этапы. Чистая логика без БД. */

export interface ProjectStage { id: string; name: string; amount: number; createdAt: string }

export interface StagePart { stageId?: string | null; amount: number | string; status: string }

export interface StageView {
  /** null — основной договор. */
  id: string | null;
  name: string;
  amount: number;
  paid: number;
  /** Запланировано и получено вместе. */
  scheduled: number;
  remaining: number;
  done: boolean;
}

export const MAIN_STAGE_NAME = 'Основной договор';
export const STAGE_NAME_MAX = 120;
export const STAGE_AMOUNT_MAX = 1_000_000_000;

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

export function projectStages(p: { stages?: ProjectStage[] | null }): ProjectStage[] {
  return Array.isArray(p.stages) ? p.stages.filter(s => s && s.id && s.name) : [];
}

/** Сумма проекта: основной договор + все этапы. */
export function projectTotal(p: { tariff: number | string; stages?: ProjectStage[] | null }): number {
  return r2(Number(p.tariff || 0) + projectStages(p).reduce((s, x) => s + r2(x.amount), 0));
}

/** Части этапа: у основного договора — без stageId и с исчезнувшим этапом. */
export function partsOfStage(stageId: string | null, parts: StagePart[], known: Set<string>): StagePart[] {
  return parts.filter(x => (stageId === null ? !x.stageId || !known.has(String(x.stageId)) : x.stageId === stageId));
}

/** Сколько оплачено и запланировано по каждому этапу. */
export function stageViews(p: { tariff: number | string; stages?: ProjectStage[] | null }, parts: StagePart[]): StageView[] {
  const stages = projectStages(p);
  const known = new Set(stages.map(s => s.id));
  const view = (id: string | null, name: string, amount: number): StageView => {
    const own = partsOfStage(id, parts, known);
    const paid = r2(own.filter(x => x.status === 'received').reduce((s, x) => s + r2(x.amount), 0));
    const scheduled = r2(own.reduce((s, x) => s + r2(x.amount), 0));
    return { id, name, amount: r2(amount), paid, scheduled, remaining: r2(Math.max(0, amount - paid)), done: amount > 0 && paid >= amount - 0.005 };
  };
  return [view(null, MAIN_STAGE_NAME, r2(p.tariff)), ...stages.map(s => view(s.id, s.name, s.amount))];
}

/** Проверка ввода этапа: название 1–120 символов, сумма больше нуля. */
export function cleanStageInput(dto: { name?: unknown; amount?: unknown }, partial = false): { name?: string; amount?: number } {
  const out: { name?: string; amount?: number } = {};
  if (dto.name !== undefined || !partial) {
    const name = String(dto.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) throw new Error('Напишите название этапа');
    out.name = name.slice(0, STAGE_NAME_MAX);
  }
  if (dto.amount !== undefined || !partial) {
    const amount = r2(dto.amount);
    if (!(amount > 0) || amount > STAGE_AMOUNT_MAX) throw new Error('Сумма этапа должна быть больше нуля');
    out.amount = amount;
  }
  return out;
}

/** Подпись этапа для истории проекта: «Интеграция с 1С — 25 000 с.» */
export function stageLabel(s: { name: string; amount: number }): string {
  // Без toLocaleString: разделитель разрядов в разных версиях Node разный.
  const n = String(Math.round(Number(s.amount) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${s.name} — ${n} с.`;
}
