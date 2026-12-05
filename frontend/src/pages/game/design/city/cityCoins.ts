/**
 * «Игра» v3.1 (владелец 05.12.2026): одна валюта — монеты. Главный город читает монеты команды,
 * прогресс «Своей студии» (Цитадели) из монет и дома людей: уровень → стадия дома, дома развития
 * (личные цели), купленные в магазине здания. Денег в игре нет вообще — ни сумм, ни сомони.
 *
 * Поля v3.1 отдаёт сервер (зона c1); пока их нет — всё необязательно и без падений:
 *   CityView.coins?: { team: number }                         — монеты всей команды за сезон;
 *   CitadelView.coins?: { have: number; need: number | null; pct: number } — до следующего уровня;
 *   CitadelLevel.need.coins?: number                          — сколько монет нужно уровню;
 *   CityHouse.level?: number                                  — уровень человека (стадия дома, как в «Моём городе»);
 *   CityHouse.devHouses?: { building: number; built: number } — дома развития (без названий целей);
 *   CityHouse.owned?: { styleKey; kind; name }[]              — купленное в своём городе.
 * Также понимается ресурс / требование с key = 'coins'. Нет монет — только проценты.
 */
import type { CitadelLevel, CitadelView, CityHouse, CityView } from '@/types/game'
import { houseStageForLevel, type HouseStage } from '@/components/game/houses/HouseVariants'

type Rec = Record<string, unknown>
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const rec = (v: unknown): Rec | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null)
const clampPct = (v: number) => Math.max(0, Math.min(100, Math.round(v)))

/** «Своя студия» (Цитадель) по монетам команды. */
export interface Studio {
  level: number
  name: string
  title: string
  next: number | null
  nextName: string | null
  /** Монеты команды к следующему уровню: есть / нужно. null — сервер ещё не считает монеты. */
  have: number | null
  need: number | null
  pct: number
  ready: boolean
  unlocks: string | null
}

export function studioOf(c: CitadelView): Studio {
  const co = rec((c as unknown as Rec).coins)
  const rq = c.req.find((q) => (q.key as string) === 'coins') ?? null
  const have = co ? num(co.have) ?? num(co.value) : rq ? rq.have : null
  const need = co ? num(co.need) : rq ? rq.need : null
  let pct: number
  if (!c.nextLevel) pct = 100
  else if (co && num(co.pct) != null) pct = num(co.pct)!
  else if (rq) pct = Number(rq.pct) || 0
  else if (have != null && need) pct = (have / need) * 100
  else pct = c.req.length ? c.req.reduce((a, q) => a + (Number(q.pct) || 0), 0) / c.req.length : 100
  return {
    level: c.level, name: c.name, title: c.title || 'Своя студия', next: c.nextLevel, nextName: c.nextName,
    have, need, pct: clampPct(pct), ready: !!c.ready && !!c.nextLevel, unlocks: c.unlocks,
  }
}

/** Сколько монет команды нужно уровню (null — сервер ещё не отдаёт). */
export function levelCoins(l: CitadelLevel): number | null {
  return num(rec(l.need)?.coins)
}

/** Монеты всей команды (null — нет данных). */
export function teamCoins(city: CityView): number | null {
  const o = city as unknown as Rec
  const direct = num(o.coins)
  if (direct != null) return direct
  const co = rec(o.coins)
  if (co) {
    const t = num(co.team) ?? num(co.total) ?? num(co.value)
    if (t != null) return t
  }
  const t2 = num(o.teamCoins)
  if (t2 != null) return t2
  const r = city.resources.find((x) => (x.key as string) === 'coins')
  if (r && r.value != null) return r.value
  return null
}

/** Купленное здание или украшение рядом с домом. */
export interface OwnedThing { key: string; kind: 'building' | 'decor'; name: string }

export interface HouseExtra {
  level: number | null
  stage: HouseStage
  dev: { building: number; built: number }
  owned: OwnedThing[]
}

/** Стадия дома по уровню человека — та же, что в «Моём городе» (houseStageForLevel); нет уровня — готов. */
export function stageForLevel(level: number | null): HouseStage {
  return level == null ? 4 : houseStageForLevel(level)
}

const DECOR = new Set(['tree', 'trees', 'fountain', 'lamp', 'lamps', 'flowers', 'statue', 'garden'])

export function houseExtra(h: CityHouse): HouseExtra {
  const o = h as unknown as Rec
  const lv = num(o.level) ?? num(rec(o.level)?.level)
  const st = num(o.houseStage)
  const dv = o.devHouses
  const dr = rec(dv)
  const dev = dr
    ? { building: Math.max(0, num(dr.building) ?? 0), built: Math.max(0, num(dr.built) ?? 0) }
    : { building: 0, built: Math.max(0, num(dv) ?? 0) }
  const owned: OwnedThing[] = Array.isArray(o.owned)
    ? (o.owned as unknown[]).map(rec).filter((x): x is Rec => !!x && typeof x.styleKey === 'string').map((x) => {
      const key = String(x.styleKey)
      return { key, kind: x.kind === 'decor' || DECOR.has(key) ? 'decor' : 'building', name: typeof x.name === 'string' ? x.name : '' }
    })
    : []
  return {
    level: lv,
    stage: st != null ? (Math.max(1, Math.min(5, Math.round(st))) as HouseStage) : stageForLevel(lv),
    dev,
    owned,
  }
}

/** Подпись дома без цифр-ресурсов: уровень, дома развития и купленное — для подсказки. */
export function houseExtraText(x: HouseExtra): string {
  const parts: string[] = []
  if (x.level != null) parts.push(`Уровень ${x.level}`)
  const d = x.dev.building + x.dev.built
  if (d) parts.push(`развитие: ${x.dev.built ? `${x.dev.built} готово` : ''}${x.dev.built && x.dev.building ? ', ' : ''}${x.dev.building ? `${x.dev.building} строится` : ''}`)
  if (x.owned.length) parts.push(`куплено: ${x.owned.length}`)
  return parts.join(' · ')
}

/** «монета / монеты / монет». */
export function coinsWord(n: number): string {
  const a = Math.abs(n) % 100, b = a % 10
  if (a > 10 && a < 20) return 'монет'
  if (b === 1) return 'монета'
  if (b >= 2 && b <= 4) return 'монеты'
  return 'монет'
}

/** Монета (значок 24×24). */
export const COIN_LAYERS: { d: string; f: string }[] = [
  { d: 'M12 2.6a9.6 9.6 0 1 0 0 19.2a9.6 9.6 0 1 0 0-19.2z', f: '#B45309' },
  { d: 'M12 2.4a9.2 9.2 0 1 0 0 18.4a9.2 9.2 0 1 0 0-18.4z', f: '#FBBF24' },
  { d: 'M12 5.2a6.4 6.4 0 1 0 0 12.8a6.4 6.4 0 1 0 0-12.8z M12 6.6a5 5 0 1 1 0 10a5 5 0 1 1 0-10z', f: '#F59E0B' },
  { d: 'M11.1 8.2h1.8v7.4h-1.8z', f: '#B45309' },
]
