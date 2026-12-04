/**
 * «Игра» v3 (05.12.2026, п.7–8): «чем занят сейчас» в главном городе — данные и слова.
 *
 * Сервер кладёт ActivityView в CityHouse.activity (GET /game/city) и отдаёт лёгкий опрос
 * GET /game/city/activity (раз в 60 с). Пока сервер его не отдаёт (старый бэкенд) — активность
 * выводится из presence по «Сменам»: на смене — в офисе, перерыв — у кофе, дома — спит, отпуск — чемодан.
 * Задача (название) приходит только самому человеку и основателю; остальные видят вид работы и бизнес.
 * Денег здесь нет и быть не может (п.15).
 */
import api from '@/lib/api'
import type { ActivityView, CityActivityView, CityHouse, CityView } from '@/types/game'
import { KIND_IC } from './cityArt'

export const cityActivityKey = ['game', 'city', 'activity'] as const
export const fetchCityActivity = () => api.get<CityActivityView>('/game/city/activity').then((r) => r.data)

const STATE_OF: Record<CityHouse['presence'], ActivityView['state']> = {
  working: 'work', break: 'break', away: 'sleep', off: 'off', vacation: 'vacation',
}
const TEXT_OF: Record<ActivityView['state'], string> = {
  work: 'В офисе', break: 'Перерыв', sleep: 'Дома, спит', off: 'Выходной', vacation: 'Отдыхает',
}

/** Активность дома: с сервера, иначе — по presence. */
export function activityOf(h: CityHouse): ActivityView {
  if (h.activity) return h.activity
  const state = STATE_OF[h.presence] ?? 'sleep'
  return {
    state, place: state === 'work' || state === 'break' ? 'office' : 'home',
    kind: null, kindLabel: null, townId: null, townName: null, color: null,
    text: TEXT_OF[state], source: state === 'work' ? 'shift' : null, since: null, task: null,
  }
}

/** Свежий опрос активности поверх /game/city (presence и activity по userId). */
export function mergeActivity(city: CityView, a: CityActivityView | null | undefined): CityView {
  if (!a?.people?.length) return city
  const by = new Map(a.people.map((p) => [p.userId, p]))
  let changed = false
  const houses = city.houses.map((h) => {
    const p = by.get(h.userId)
    if (!p) return h
    changed = true
    return { ...h, presence: p.presence ?? h.presence, activity: p.activity ?? h.activity }
  })
  return changed ? { ...city, houses } : city
}

/** Где стоит человечек в главном городе. */
export type Spot = 'desk' | 'coffee' | 'meeting' | 'field' | 'home' | 'sleep' | 'vacation'

export function spotOf(a: ActivityView): Spot {
  if (a.state === 'vacation') return 'vacation'
  if (a.state === 'sleep' || a.state === 'off') return 'sleep'
  if (a.state === 'break') return 'coffee'
  if (a.place === 'meeting' || a.kind === 'meeting') return 'meeting'
  if (a.place === 'field') return 'field'
  if (a.place === 'home') return 'home'
  return 'desk'
}

/** В офисе (за столом, у кофе или в переговорной). */
export const inOffice = (s: Spot) => s === 'desk' || s === 'coffee' || s === 'meeting'

/** Что написать в пузыре; null — пузыря нет (задачи в работе нет). */
export function doingText(a: ActivityView): string | null {
  if (a.state === 'break') return 'Перерыв'
  if (a.state !== 'work') return null
  if (a.task?.title) return a.task.title
  if (!a.kind && !a.townName) return null
  if (a.kind === 'meeting') return a.townName ? `Встреча · ${a.townName}` : 'Встреча'
  return [a.kindLabel, a.townName].filter(Boolean).join(' · ') || null
}

/** Значок пузыря (линия 24×24). */
export function doingIcon(a: ActivityView): string {
  if (a.state === 'break') return KIND_IC.coffee
  if (a.place === 'field' && a.kind !== 'shoot') return KIND_IC.field
  return KIND_IC[a.kind ?? 'tasks'] ?? KIND_IC.tasks
}

/** Статус словом для окна человека. */
export function stateWord(a: ActivityView, privateOk: boolean): string {
  switch (a.state) {
    case 'work': return 'На смене'
    case 'break': return 'Перерыв'
    case 'sleep': return 'Дома — спит'
    case 'off': return 'Выходной'
    default: return privateOk ? 'Отпуск' : 'Отдыхает'
  }
}

/** «Где» для окна человека. */
export function placeWord(a: ActivityView, privateOk: boolean): string {
  if (a.state === 'vacation') return privateOk ? 'В отпуске' : 'Отдыхает'
  if (a.state === 'sleep' || a.state === 'off') return 'Дома'
  if (a.place === 'field') return 'На выезде'
  if (a.place === 'meeting' || a.kind === 'meeting') return 'В переговорной'
  if (a.place === 'home') return 'Дома'
  return a.state === 'break' ? 'В офисе, у кофе' : 'В офисе'
}

/** «с 09:05» по ISO (местное время). */
export function sinceText(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `с ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
