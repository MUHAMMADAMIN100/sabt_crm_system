// «Игра» — города бизнесов (04.12.2026, docs/GAME_SPEC.md §5): справочники и
// чистые функции для страниц «Карта бизнесов» и «Город бизнеса». Без React —
// чтобы правки мира (построить, переместить, снести, улучшить) проверялись тестами.
import type { BuildingKind, BuildingSource, GameWorldConfig, Town, TownBuilding, WorldView } from '@/types/game'
import { buildingLook } from '@/lib/game/compute'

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

/** Уровень здания для подписи «ур. N» — один и тот же в «Городе» и в «Изменить карту» (v3.1, тест):
 *  дом-продукт (mode 'level') — сколько улучшений подтверждено; обычный — уровень из карты (b.level).
 *  Вид дома у стройки «с нуля» (доля плана) уровнем не подписывается. */
export function levelOf(b: Pick<TownBuilding, 'fact' | 'plan' | 'level' | 'mode'>, fromZero: boolean): number {
  if (b.mode === 'level') return buildingLook({ fact: num(b.fact), plan: num(b.plan), level: num(b.level), mode: b.mode }, fromZero).level
  return Math.max(1, Math.min(5, Math.round(num(b.level)) || 1))
}

/** Роли сторон WeBrand — по направлениям бизнеса-агентства (Town.crm.directions). */
const DIRECTION_ROLES: Record<string, string[]> = {
  smm: ['smm_director', 'smm_specialist', 'sales_manager_smm', 'videographer', 'video_editor', 'designer', 'producer', 'targetologist', 'stories_checker'],
  development: ['dev_director', 'pm_dev', 'developer', 'sales_manager_dev'],
}

/**
 * Команда бизнеса (id людей из WorldView.team): портфель сервера → town.team → люди с задачами
 * здесь. Одна функция для обзора «Бизнесы» (Город и Схема). v3.1 (прод, 05.12.2026): у WeBrand
 * (агентство — база, «наши же люди») сервер мог не найти ни одной задачи недели по направлению —
 * карточка писала «Команды пока нет», хотя в городе люди есть. Тогда команда агентства — люди его
 * направлений по роли (без основателя и админа), без направлений — все.
 */
export function townTeamIds(
  T: Pick<Town, 'kind' | 'team' | 'crm'> & { jobs?: { npc: string }[] },
  portfolioIds: string[] | null | undefined,
  people: { id: string; role?: string | null }[],
): string[] {
  const known = new Set(people.map(p => p.id))
  const only = (ids: string[]) => Array.from(new Set(ids)).filter(id => known.has(id))
  for (const ids of [portfolioIds ?? [], T.team ?? [], (T.jobs ?? []).map(j => j.npc)]) {
    const out = only(ids)
    if (out.length) return out
  }
  if (T.kind !== 'agency') return []
  const dirs = (T.crm?.directions ?? []).filter(d => DIRECTION_ROLES[d])
  const staff = people.filter(p => p.role !== 'founder' && p.role !== 'admin')
  const fit = dirs.length ? staff.filter(p => dirs.some(d => DIRECTION_ROLES[d].includes(String(p.role ?? '')))) : staff
  return only(fit.map(p => p.id))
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
/** Откуда берётся «сделано» (GAME_SPEC §5). Для manual число пишет основатель, иначе — CRM.
 *  v3 (п.15): денег в игре нет — «Выручки» в списке нет, вместо неё «Оплатили» (клиентов, штуки). */
export const SOURCE_OPTIONS: { value: SourceType; label: string; withDirection: boolean }[] = [
  { value: 'manual', label: 'Вручную', withDirection: false },
  { value: 'tasks_done', label: 'Задачи здания', withDirection: false },
  { value: 'won_deals', label: 'Выигранные сделки', withDirection: true },
  { value: 'new_leads', label: 'Новые заявки', withDirection: true },
  { value: 'paid_clients', label: 'Оплатили (клиентов)', withDirection: true },
  { value: 'content_published', label: 'Публикации СММ', withDirection: false },
  { value: 'casting_base', label: 'Анкеты кастинга', withDirection: false },
]

/** Старое денежное здание (revenue) в черновике показываем как «Оплатили» — сервер переводит так же. */
export function sourceType(t: SourceType): SourceType {
  return t === 'revenue' ? 'paid_clients' : t
}
export const DIRECTION_OPTIONS: { value: NonNullable<BuildingSource['direction']>; label: string }[] = [
  { value: 'smm', label: 'СММ' },
  { value: 'development', label: 'Разработка' },
]

export function sourceNeedsDirection(t: SourceType): boolean {
  return SOURCE_OPTIONS.some(o => o.value === sourceType(t) && o.withDirection)
}

/** «Выигранные сделки · СММ» — подпись источника. */
export function sourceLabel(s: BuildingSource): string {
  const base = SOURCE_OPTIONS.find(o => o.value === sourceType(s.type))?.label ?? 'Вручную'
  if (!sourceNeedsDirection(s.type) || !s.direction) return base
  return `${base} · ${DIRECTION_OPTIONS.find(d => d.value === s.direction)?.label ?? ''}`
}

/** Источник после смены типа: направление нужно только сделкам, заявкам и оплатам клиентов. */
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

/** Путь стартапа по умолчанию — как у сервера (STARTUP_PATH). */
export const STARTUP_PATH = ['Идея', 'Исследование', 'MVP', 'Пилоты', 'Первые клиенты', 'Рост']

/** Свои слова стадий бизнеса → шаг пути. */
const STAGE_ALIAS: Record<string, string> = {
  'идея': 'Идея', 'исследование': 'Исследование', 'исследования': 'Исследование', 'анализ': 'Исследование',
  'разработка': 'MVP', 'прототип': 'MVP', 'mvp': 'MVP',
  'запуск': 'Пилоты', 'пилот': 'Пилоты', 'пилоты': 'Пилоты', 'тест': 'Пилоты', 'тестирование': 'Пилоты',
  'первые клиенты': 'Первые клиенты', 'продажи': 'Первые клиенты', 'первые продажи': 'Первые клиенты', 'первые деньги': 'Первые клиенты',
  'рост': 'Рост', 'масштаб': 'Рост', 'масштабирование': 'Рост',
}

/**
 * Шаг пути стартапа по стадии бизнеса: индекс в path или -1 (стадия не на пути — ни один шаг
 * не горит). Ошибка 05.12: у Namo стадия «Разработка», путь подсвечивал «Идея» (indexOf → -1 → 0).
 */
export function startupStep(stage: string | null | undefined, path: string[]): number {
  const s = String(stage ?? '').trim()
  if (!s || !path.length) return -1
  const low = (v: string) => v.trim().toLowerCase().replace(/ё/g, 'е')
  const k = low(s)
  const exact = path.findIndex(p => low(p) === k)
  if (exact >= 0) return exact
  const alias = STAGE_ALIAS[k]
  return alias ? path.findIndex(p => low(p) === low(alias)) : -1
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
        // v3: место выбрала схема (авто) — сервер может двигать; перетащили — больше не двигается
        ...(b.auto ? { auto: true } : {}),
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
      // v3 (ревью): версия схемы, с которой начат черновик — сервер ответит 409, если карту уже поменяли
      ...(typeof t.rev === 'number' ? { rev: t.rev } : {}),
    })),
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const roadKey = (r: [string, string]) => `${r[0]}>${r[1]}`

/** Поля, которые поменял черновик (d против базы o), — поверх свежих (f). */
function mergeFields<T extends object>(f: T, o: T, d: T, skip: string[] = []): T {
  const out = { ...f } as Record<string, unknown>
  const dd = d as Record<string, unknown>, oo = o as Record<string, unknown>
  for (const k of new Set([...Object.keys(dd), ...Object.keys(oo)])) {
    if (skip.includes(k) || same(dd[k], oo[k])) continue
    if (k in dd) out[k] = dd[k]
    else delete out[k]
  }
  return out as T
}

/**
 * Ревью v3: сохранение вернуло 409 («Карту поменяли») — черновик основателя кладём на свежую
 * карту сервера. Что черновик поменял относительно base (карта в начале черновика) — берём из
 * черновика; остальное (этапы и дороги мэра, цифры по одобренным заявкам) — с сервера.
 * rev — всегда свежий. Без base — черновик как есть, только с новыми rev.
 */
export function rebaseDraft(draft: Town[], base: Town[] | null, fresh: (Town & { jobs?: unknown })[]): Town[] {
  return fresh.map(({ jobs: _jobs, ...f }) => {
    const d = draft.find(t => t.id === f.id)
    const o = base?.find(t => t.id === f.id)
    if (!d) return f
    if (!o) return { ...d, rev: f.rev }
    if (same(d, o)) return f
    const t = mergeFields(f, o, d, ['buildings', 'roads', 'rev', 'jobs'])
    const oB = new Map(o.buildings.map(b => [b.id, b]))
    const fB = new Map(f.buildings.map(b => [b.id, b]))
    const dIds = new Set(d.buildings.map(b => b.id))
    const buildings: TownBuilding[] = []
    for (const db of d.buildings) {
      const ob = oB.get(db.id), fb = fB.get(db.id)
      if (!ob) buildings.push(db)                       // новое в черновике
      else if (!fb) { if (!same(db, ob)) buildings.push(db) } // снесли на сервере: остаётся, только если правили
      else buildings.push(mergeFields(fb, ob, db))
    }
    // новое на сервере (этап мэра); снесённое черновиком (было в базе, нет в черновике) не возвращается
    for (const fb of f.buildings) if (!oB.has(fb.id) && !dIds.has(fb.id)) buildings.push(fb)
    const ids = new Set(buildings.map(b => b.id))
    const oR = new Set(o.roads.map(roadKey)), dR = new Set(d.roads.map(roadKey))
    const roads = [
      ...f.roads.filter(r => !(oR.has(roadKey(r)) && !dR.has(roadKey(r)))), // убранные черновиком — убрать
      ...d.roads.filter(r => !oR.has(roadKey(r))),                          // проложенные черновиком — добавить
    ].filter((r, i, all) => ids.has(r[0]) && ids.has(r[1]) && all.findIndex(x => hasRoad({ roads: [x] }, r[0], r[1])) === i)
    return { ...t, buildings, roads, rev: f.rev }
  })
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

// ─── v3 (05.12.2026, п.12): схема ↔ город — одни данные ─────────────────────────────────
// Этап схемы = здание города, стрелка = дорога. Правки схемы идут в тот же черновик мира
// (draftStore) и уходят тем же PUT /game/world, поэтому новое в схеме сразу видно в «Городе».

/** Участки авто-места (как у сервера, LOGIC §7): x ∈ {90, 330, 570, 810, 1050}, y = 70 + 200·k. */
const LOT_X = [90, 330, 570, 810, 1050]
const LOT_Y0 = 70
const LOT_DY = 200
const LOT_GAP = 20
const COORD_MAX = 4000

/** Тип нового этапа по источнику цифры (как у сервера). */
export const STAGE_TYPE_BY_SOURCE: Partial<Record<SourceType, BuildingKind>> = {
  manual: 'office', new_leads: 'post', won_deals: 'office', content_published: 'tower',
  paid_clients: 'bank', casting_base: 'library', tasks_done: 'workshop',
}

/** Единицы для подсказки в поле (только штуки — денег в игре нет). */
export const UNIT_OPTIONS = ['шт.', 'клиентов', 'роликов', 'постов', 'заявок', 'договоров', 'анкет', 'задач']

/** Денежная единица («с.», «сомони», «$», «руб»…) — в игре нельзя (п.15). */
export function isMoneyUnit(u: string): boolean {
  const s = String(u || '').trim().toLowerCase().replace(/ё/g, 'е')
  if (!s) return false
  return /^(с|c)\.?$/.test(s) || /сомон|somon|tjs|руб|rub|доллар|usd|евро|eur|тенге|\$|€|₽|деньг|выручк/.test(s)
}

/** Проверка полей этапа: текст ошибки или null. Имя 1–40, план — целое ≥ 0, единица ≤ 12 и не деньги. */
export function stageError(f: { name?: string; unit?: string; plan?: number }): { field: 'name' | 'unit' | 'plan'; text: string } | null {
  if (f.name !== undefined) {
    const n = f.name.trim()
    if (!n) return { field: 'name', text: 'Нужно название' }
    if (n.length > 40) return { field: 'name', text: 'Не длиннее 40 символов' }
  }
  if (f.unit !== undefined) {
    if (f.unit.trim().length > 12) return { field: 'unit', text: 'Не длиннее 12 символов' }
    if (isMoneyUnit(f.unit)) return { field: 'unit', text: 'Без денег — только штуки' }
  }
  if (f.plan !== undefined && (!Number.isInteger(f.plan) || f.plan < 0)) return { field: 'plan', text: 'Целое число от 0' }
  return null
}

/** Есть ли дорога между этапами (в любую сторону). */
export function hasRoad(t: Pick<Town, 'roads'>, a: string, b: string): boolean {
  return t.roads.some(r => (r[0] === a && r[1] === b) || (r[0] === b && r[1] === a))
}

/** Конец цепочки: последнее здание без исходящей дороги (иначе последнее в списке). */
export function chainEnd(t: Pick<Town, 'buildings' | 'roads'>): string | null {
  const list = t.buildings
  if (!list.length) return null
  const from = new Set(t.roads.map(r => r[0]))
  for (let i = list.length - 1; i >= 0; i--) if (!from.has(list[i].id)) return list[i].id
  return list[list.length - 1].id
}

/**
 * Авто-место нового этапа (LOGIC §7): участок сетки, не задевающий (с отступом 20) ни здание, ни
 * ратушу, ближайший к якорю (соединённому зданию; нет — к концу цепочки). Сначала — внутри карты
 * города (WORLD_W × WORLD_H), если там тесно — ниже карты (рамку подгоняет вид города).
 * При равенстве — меньший y, потом меньший x. null — места нет совсем.
 */
export function autoSpot(t: Pick<Town, 'buildings' | 'roads' | 'hall'>, anchorId: string | null): { x: number; y: number } | null {
  const boxes = [...t.buildings.map(b => ({ x: b.x, y: b.y })), { x: t.hall.x, y: t.hall.y }]
  const anchor = t.buildings.find(b => b.id === anchorId) ?? null
  const ax = anchor ? anchor.x : LOT_X[0]
  const ay = anchor ? anchor.y : LOT_Y0
  const free = (x: number, y: number) => boxes.every(b => Math.abs(b.x - x) >= BSIZE + LOT_GAP || Math.abs(b.y - y) >= BSIZE + LOT_GAP)
  const pick = (maxY: number) => {
    let best: { x: number; y: number; d: number } | null = null
    for (let k = 0; LOT_Y0 + LOT_DY * k <= maxY; k++) {
      const y = LOT_Y0 + LOT_DY * k
      for (const x of LOT_X) {
        if (!free(x, y)) continue
        const d = (x - ax) ** 2 + (y - ay) ** 2
        if (!best || d < best.d || (d === best.d && (y < best.y || (y === best.y && x < best.x)))) best = { x, y, d }
      }
    }
    return best ? { x: best.x, y: best.y } : null
  }
  return pick(WORLD_H - BSIZE) ?? freeSpotNear(t, ax, ay) ?? pick(COORD_MAX - BSIZE)
}

export interface StageDraftInput {
  name: string
  unit?: string
  plan?: number
  source?: BuildingSource
  type?: BuildingKind
  /** После какого этапа (дорога afterId → новый). null — в конец цепочки. */
  afterId?: string | null
  /** Вставить в связь: дорога afterId → insertTo становится afterId → новый → insertTo. */
  insertTo?: string | null
}

/** Новый этап в черновике: id, тип по источнику, цвет города, авто-место, дорога к нему. */
export function addStage(towns: Town[], townId: string, input: StageDraftInput, reserved: Iterable<string> = []): { towns: Town[]; id: string } | null {
  const t = towns.find(x => x.id === townId)
  if (!t) return null
  const afterId = input.afterId && t.buildings.some(b => b.id === input.afterId) ? input.afterId : null
  const anchor = afterId ?? chainEnd(t)
  const spot = autoSpot(t, anchor)
  if (!spot) return null
  const id = newBuildingId(towns, reserved)
  const source: BuildingSource = input.source ?? { type: 'manual' }
  const b: TownBuilding = {
    id, type: input.type ?? STAGE_TYPE_BY_SOURCE[source.type] ?? 'office',
    color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#60A5FA',
    name: input.name, unit: input.unit ?? 'шт.', plan: input.plan ?? 1, fact: 0, level: 1,
    x: spot.x, y: spot.y, source, auto: true,
  }
  let roads = [...t.roads]
  const to = input.insertTo ?? null
  const cut = afterId && to ? roads.findIndex(r => (r[0] === afterId && r[1] === to) || (r[0] === to && r[1] === afterId)) : -1
  if (cut >= 0) {
    const [p, q] = roads[cut]
    roads.splice(cut, 1, [p, id], [id, q])
  } else if (anchor) {
    roads.push([anchor, id])
  }
  return { id, towns: towns.map(x => (x.id === townId ? { ...x, buildings: [...x.buildings, b], roads } : x)) }
}

export interface DraftChanges {
  added: number; removed: number; changed: number; roadsAdded: number; roadsRemoved: number; other: number; total: number
  /** Новые здания (id) — «Показать в городе». */
  addedIds: string[]
}

const bKey = (b: TownBuilding) => JSON.stringify([
  b.name, b.unit, num(b.plan), b.source.type === 'manual' ? num(b.fact) : 0, b.type, b.color, Math.round(b.x), Math.round(b.y),
  b.source.type, b.source.direction ?? '', b.mode ?? 'count', num(b.level),
])
const tKey = (t: Town) => JSON.stringify([
  t.name, t.goal, t.stage, t.sub, t.color, t.hall.x, t.hall.y, num(t.attentionTarget), t.team ?? [], t.mayorId ?? null,
  t.crm?.projectIds ?? [], t.crm?.directions ?? [],
])

/** Сколько правок в черновике относительно сервера (кнопка «Сохранить (N)» и тост после сохранения).
 *  townId — только этот бизнес. */
export function draftChanges(draft: Town[] | null, server: Town[], townId?: string): DraftChanges {
  const out: DraftChanges = { added: 0, removed: 0, changed: 0, roadsAdded: 0, roadsRemoved: 0, other: 0, total: 0, addedIds: [] }
  if (!draft) return out
  draft.forEach(t => {
    if (townId && t.id !== townId) return
    const st = server.find(x => x.id === t.id)
    if (!st) { out.other++; return }
    const sb = new Map(st.buildings.map(b => [b.id, b]))
    t.buildings.forEach(b => {
      const o = sb.get(b.id)
      if (!o) { out.added++; out.addedIds.push(b.id) } else if (bKey(o) !== bKey(b)) out.changed++
    })
    const ids = new Set(t.buildings.map(b => b.id))
    st.buildings.forEach(b => { if (!ids.has(b.id)) out.removed++ })
    const rk = (r: [string, string]) => `${r[0]}>${r[1]}`
    const sr = new Set(st.roads.map(rk)), dr = new Set(t.roads.map(rk))
    dr.forEach(k => { if (!sr.has(k)) out.roadsAdded++ })
    sr.forEach(k => { if (!dr.has(k)) out.roadsRemoved++ })
    if (tKey(t) !== tKey(st)) out.other++
  })
  out.total = out.added + out.removed + out.changed + out.roadsAdded + out.roadsRemoved + out.other
  return out
}

/** «+1 здание, +1 дорога» — что поменялось в городе после сохранения. Пусто — ''. */
export function changesText(c: DraftChanges): string {
  const parts: string[] = []
  if (c.added) parts.push(`+${c.added} ${plural(c.added, 'здание', 'здания', 'зданий')}`)
  if (c.removed) parts.push(`−${c.removed} ${plural(c.removed, 'здание', 'здания', 'зданий')}`)
  if (c.roadsAdded) parts.push(`+${c.roadsAdded} ${plural(c.roadsAdded, 'дорога', 'дороги', 'дорог')}`)
  if (c.roadsRemoved) parts.push(`−${c.roadsRemoved} ${plural(c.roadsRemoved, 'дорога', 'дороги', 'дорог')}`)
  if (c.changed) parts.push(`${c.changed} ${plural(c.changed, 'правка', 'правки', 'правок')}`)
  return parts.join(', ')
}
