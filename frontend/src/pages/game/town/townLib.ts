// «Игра» — города бизнесов (04.12.2026, docs/GAME_SPEC.md §5): справочники и
// чистые функции для страниц «Карта бизнесов» и «Город бизнеса». Без React —
// чтобы правки мира (построить, переместить, снести, улучшить) проверялись тестами.
import type { BuildingKind, BuildingSource, GameWorldConfig, Town, TownBuilding, WorldView } from '@/types/game'

/** Размер участка города (координаты зданий) и картинки здания — как в макете Town.dc.html. */
export const WORLD_W = 1264
export const WORLD_H = 740
export const BSIZE = 132
/** Рабочий день в часах — так считает compute(). */
export const DAY_HOURS = 8

export const snap8 = (v: number) => Math.round(v / 8) * 8
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** Число из поля ввода: «1 200,5» → 1200.5; мусор → 0. */
export function num(v: unknown): number {
  const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

export interface KindInfo { kind: BuildingKind; name: string; what: string; color: string }

/** Типы зданий-этапов: название, что внутри, цвет по умолчанию (как KIND в макете). */
export const BUILDING_KINDS: KindInfo[] = [
  { kind: 'post', name: 'Почта', what: 'заявки', color: '#60A5FA' },
  { kind: 'office', name: 'Офис', what: 'договоры и сметы', color: '#60A5FA' },
  { kind: 'library', name: 'Библиотека', what: 'планы', color: '#A78BFA' },
  { kind: 'studio', name: 'Студия', what: 'съёмка', color: '#2DD4BF' },
  { kind: 'workshop', name: 'Мастерская', what: 'монтаж и дизайн', color: '#2DD4BF' },
  { kind: 'tower', name: 'Башня вещания', what: 'публикация', color: '#2DD4BF' },
  { kind: 'archive', name: 'Склад', what: 'отчёты и сдача', color: '#FB7185' },
  { kind: 'crossroad', name: 'Развилка', what: 'решение «да / нет»', color: '#FBBF24' },
  { kind: 'bank', name: 'Банк', what: 'оплаты', color: '#4ADE80' },
  { kind: 'lab', name: 'Лаборатория', what: 'разработка', color: '#A78BFA' },
]
const HALL: KindInfo = { kind: 'hall', name: 'Ратуша', what: 'цель месяца', color: '#FBBF24' }

export function kindInfo(k: BuildingKind | string): KindInfo {
  return BUILDING_KINDS.find(x => x.kind === k) ?? (k === 'hall' ? HALL : { kind: 'post', name: 'Здание', what: 'этап', color: '#94A3B8' })
}

export const BUILDING_COLORS: [string, string][] = [
  ['#60A5FA', 'Синий'], ['#A78BFA', 'Фиолетовый'], ['#2DD4BF', 'Бирюзовый'], ['#4ADE80', 'Зелёный'],
  ['#FBBF24', 'Жёлтый'], ['#FB7185', 'Розовый'], ['#94A3B8', 'Серый'],
]

type SourceType = BuildingSource['type']
/** Откуда берётся «сделано» (GAME_SPEC §5). Для manual число пишет основатель, иначе — CRM. */
export const SOURCE_OPTIONS: { value: SourceType; label: string; withDirection: boolean }[] = [
  { value: 'manual', label: 'Вручную', withDirection: false },
  { value: 'tasks_done', label: 'Задачи здания', withDirection: false },
  { value: 'won_deals', label: 'Выигранные сделки', withDirection: true },
  { value: 'new_leads', label: 'Новые заявки', withDirection: true },
  { value: 'revenue', label: 'Выручка, сомони', withDirection: true },
  { value: 'content_published', label: 'Публикации СММ', withDirection: false },
]
export const DIRECTION_OPTIONS: { value: NonNullable<BuildingSource['direction']>; label: string }[] = [
  { value: 'smm', label: 'СММ' },
  { value: 'development', label: 'Разработка' },
]

export function sourceNeedsDirection(t: SourceType): boolean {
  return SOURCE_OPTIONS.some(o => o.value === t && o.withDirection)
}

/** «Выигранные сделки · СММ» — подпись источника. */
export function sourceLabel(s: BuildingSource): string {
  const base = SOURCE_OPTIONS.find(o => o.value === s.type)?.label ?? 'Вручную'
  if (!sourceNeedsDirection(s.type) || !s.direction) return base
  return `${base} · ${DIRECTION_OPTIONS.find(d => d.value === s.direction)?.label ?? ''}`
}

/** Источник после смены типа: направление нужно только сделкам, заявкам и выручке. */
export function withSourceType(s: BuildingSource, type: SourceType): BuildingSource {
  return sourceNeedsDirection(type) ? { type, direction: s.direction ?? 'smm' } : { type }
}

// ---- Слова ----
export function plural(n: number, one: string, few: string, many: string): string {
  const m = Math.abs(n) % 10, h = Math.abs(n) % 100
  if (m === 1 && h !== 11) return one
  if (m >= 2 && m <= 4 && (h < 12 || h > 14)) return few
  return many
}

/** Родительный падеж имени: «У Мадины», «у Тимура». */
export function genitive(name: string): string {
  const l = name.slice(-1), p = name.slice(-2, -1)
  if (l === 'а') return name.slice(0, -1) + ('гкхжчшщ'.includes(p) ? 'и' : 'ы')
  if (l === 'я') return name.slice(0, -1) + 'и'
  if (l === 'й') return name.slice(0, -1) + 'я'
  if (l === 'ь') return name.slice(0, -1) + 'я'
  return name + 'а'
}

/** Роль строчными для табличек («видеограф»), аббревиатуры не трогаем («СММ-специалист»). */
export function lowerRole(r: string): string {
  return r.length > 1 && r.charAt(1) !== r.charAt(1).toUpperCase() ? r.charAt(0).toLowerCase() + r.slice(1) : r
}

/** «WeBrand · СММ» → «СММ» (во вкладках бренд уже стоит подписью группы). */
export function townShortName(t: Pick<Town, 'name' | 'brand'>): string {
  const pre = t.brand ? `${t.brand} · ` : ''
  return pre && t.name.startsWith(pre) ? t.name.slice(pre.length) : t.name
}

/** Вкладки городов: бизнесы-агентства группой по бренду, стартапы и площадки — «Продукты». */
export function groupTowns<T extends Pick<Town, 'kind' | 'brand'>>(towns: T[]): { name: string; towns: T[] }[] {
  const out: { name: string; towns: T[] }[] = []
  towns.forEach(t => {
    const name = t.kind === 'agency' ? (t.brand || 'WeBrand') : 'Продукты'
    let g = out.find(x => x.name === name)
    if (!g) { g = { name, towns: [] }; out.push(g) }
    g.towns.push(t)
  })
  return out
}

// ---- Правки мира (основатель) ----

/** Конфиг для PUT /game/world: только поля Town — без jobs (их хранит CRM как задачи). */
export function toConfig(towns: (Town & { jobs?: unknown })[]): GameWorldConfig {
  return {
    towns: towns.map(t => ({
      id: t.id, brand: t.brand, name: t.name, kind: t.kind, stage: t.stage, sub: t.sub, color: t.color,
      goal: t.goal, hall: { x: t.hall.x, y: t.hall.y },
      districts: t.districts.map(d => [d[0], d[1], d[2]] as [string, number, number]),
      buildings: t.buildings.map(b => ({
        id: b.id, type: b.type, color: b.color, name: b.name, unit: b.unit,
        plan: num(b.plan), fact: num(b.fact), level: Math.max(1, Math.min(5, Math.round(num(b.level)) || 1)),
        x: Math.round(b.x), y: Math.round(b.y),
        source: b.source.direction ? { type: b.source.type, direction: b.source.direction } : { type: b.source.type },
        // дом-продукт (05.12.2026): без поля — обычная цифра «из плана»
        ...(b.mode === 'level' ? { mode: 'level' as const } : {}),
      })),
      roads: t.roads.map(r => [r[0], r[1]] as [string, string]),
      crm: {
        projectIds: Array.from(new Set(t.crm?.projectIds ?? [])),
        directions: Array.from(new Set(t.crm?.directions ?? [])),
      },
      attentionTarget: Math.max(0, Math.min(100, Math.round(num(t.attentionTarget)))),
      // команда бизнеса (04.12.2026): старый черновик без поля — пустая (считается по задачам)
      team: Array.from(new Set((t.team ?? []).filter(id => typeof id === 'string' && id))),
      // мэр бизнеса (05.12.2026): в старом черновике поля нет — только основатель
      mayorId: typeof t.mayorId === 'string' && t.mayorId ? t.mayorId : null,
    })),
  }
}

/**
 * Новый id здания: короткий (в game_task_links — varchar(40)), не занятый ни в
 * черновике, ни на сервере (reserved). Метка времени — чтобы снесённое серверное
 * «b5» не вернулось новым зданием с чужими задачами (ревью 04.12.2026).
 */
export function newBuildingId(towns: Pick<Town, 'buildings'>[], reserved: Iterable<string> = [], now = Date.now()): string {
  const used = new Set<string>(reserved)
  towns.forEach(t => t.buildings.forEach(b => used.add(b.id)))
  const base = `b${now.toString(36)}`
  let n = 0
  let id = base
  while (used.has(id)) id = `${base}${++n}`
  return id
}

function overlaps(t: Pick<Town, 'buildings' | 'hall'>, x: number, y: number, skipId?: string): boolean {
  const pad = 24
  const busy = t.buildings.some(o => o.id !== skipId
    && x < o.x + BSIZE + pad && x + BSIZE + pad > o.x && y < o.y + BSIZE + pad && y + BSIZE + pad > o.y)
  const hall = x < t.hall.x + BSIZE + pad && x + BSIZE + pad > t.hall.x && y < t.hall.y + BSIZE + pad && y + BSIZE + pad > t.hall.y
  return busy || hall
}

/** Свободный участок рядом с точкой (как «Построить рядом» в макете). null — места нет. */
export function freeSpotNear(t: Pick<Town, 'buildings' | 'hall'>, x: number, y: number): { x: number; y: number } | null {
  const offs = [[0, 0], [176, 0], [0, 176], [-176, 0], [0, -176], [176, 176], [176, -176], [-176, 176], [-176, -176], [264, 0], [0, 264], [-264, 0], [0, -264]]
  for (const [dx, dy] of offs) {
    const nx = snap8(x + dx), ny = snap8(y + dy)
    if (nx < 0 || ny < 0 || nx > WORLD_W - BSIZE || ny > WORLD_H - BSIZE) continue
    if (!overlaps(t, nx, ny)) return { x: nx, y: ny }
  }
  return null
}

/** Место для здания по точке клика на земле: центр здания под курсором, шаг сетки 8. */
export function spotFromGround(gx: number, gy: number): { x: number; y: number } {
  return { x: snap8(clamp(gx - BSIZE / 2, 0, WORLD_W - BSIZE)), y: snap8(clamp(gy - BSIZE / 2, 0, WORLD_H - BSIZE)) }
}

export function addBuilding(towns: Town[], townId: string, kind: BuildingKind, at: { x: number; y: number }, roadFrom?: string | null, reserved: Iterable<string> = []): { towns: Town[]; id: string } {
  const id = newBuildingId(towns, reserved)
  const info = kindInfo(kind)
  const b: TownBuilding = {
    id, type: kind, color: info.color, name: 'Новое здание', unit: 'задач', plan: 10, fact: 0, level: 1,
    x: at.x, y: at.y, source: { type: 'tasks_done' },
  }
  return {
    id,
    towns: towns.map(t => t.id !== townId ? t : {
      ...t,
      buildings: [...t.buildings, b],
      roads: roadFrom ? [...t.roads, [roadFrom, id] as [string, string]] : t.roads,
    }),
  }
}

export function patchBuilding(towns: Town[], townId: string, id: string, fields: Partial<TownBuilding>): Town[] {
  return towns.map(t => t.id !== townId ? t : { ...t, buildings: t.buildings.map(b => b.id === id ? { ...b, ...fields } : b) })
}

/** Снести: здание и все дороги к нему. Задачи CRM, закреплённые за зданием, сервер не удаляет. */
export function removeBuilding(towns: Town[], townId: string, id: string): Town[] {
  return towns.map(t => t.id !== townId ? t : {
    ...t,
    buildings: t.buildings.filter(b => b.id !== id),
    roads: t.roads.filter(r => r[0] !== id && r[1] !== id),
  })
}

/** Дорога между двумя зданиями; повтор (в любую сторону) не добавляется. */
export function addRoad(towns: Town[], townId: string, a: string, b: string): Town[] {
  if (a === b) return towns
  return towns.map(t => {
    if (t.id !== townId) return t
    const dup = t.roads.some(r => (r[0] === a && r[1] === b) || (r[0] === b && r[1] === a))
    return dup ? t : { ...t, roads: [...t.roads, [a, b] as [string, string]] }
  })
}

export function removeRoad(towns: Town[], townId: string, a: string, b: string): Town[] {
  return towns.map(t => t.id !== townId ? t : {
    ...t, roads: t.roads.filter(r => !((r[0] === a && r[1] === b) || (r[0] === b && r[1] === a))),
  })
}

/** Улучшение (как в макете): уровень +1 (максимум 5), цель растёт на четверть, сделанное остаётся. */
export function upgradedFields(b: Pick<TownBuilding, 'level' | 'plan'>): { level: number; plan: number } | null {
  const L = num(b.level) || 1
  if (L >= 5) return null
  const P0 = num(b.plan)
  return { level: L + 1, plan: Math.max(P0 + 1, Math.ceil(P0 * 1.25)) }
}

/** Здания без сохранения на сервере: к ним ещё нельзя закрепить человека (сервер их не знает). */
export function unsavedBuildingIds(draft: Pick<Town, 'id' | 'buildings'>[] | null, server: WorldView['towns']): Set<string> {
  const out = new Set<string>()
  if (!draft) return out
  draft.forEach(t => {
    const st = server.find(s => s.id === t.id)
    t.buildings.forEach(b => { if (!st || !st.buildings.some(x => x.id === b.id)) out.add(`${t.id}:${b.id}`) })
  })
  return out
}

/** Подходящие роли для зданий — подсказка «Главного хода», кого куда закрепить. */
export const ROLE_KINDS: Record<string, BuildingKind[]> = {
  videographer: ['studio', 'tower'],
  smm_specialist: ['tower', 'library'],
  smm_director: ['library', 'tower'],
  video_editor: ['workshop', 'lab'],
  designer: ['workshop', 'lab'],
  sales_manager_smm: ['office', 'post', 'crossroad'],
  sales_manager_dev: ['office', 'post', 'crossroad'],
  developer: ['lab'],
  pm_dev: ['lab', 'office'],
  dev_director: ['lab', 'office'],
  producer: ['studio', 'library'],
  targetologist: ['tower', 'post'],
  stories_checker: ['tower'],
}
