// Переходник к compute() из lib/game/compute.ts (04.12.2026): страницы бизнесов
// берут типы отсюда. Добавляем к людям пол — для окончаний («свободна», «закреплена»).
import type { WorldView } from '@/types/game'
import {
  compute, type BuildingCalc, type BuildingJob, type BuildingState, type ComputeResult, type TownCalc,
  type WorkerCalc as BaseWorker,
} from '@/lib/game/compute'

export type { BuildingCalc, BuildingState, TownCalc }
export type JobAt = BuildingJob
export type WorkerCalc = BaseWorker & { gender: 'm' | 'f' }
export type WorldCalc = Omit<ComputeResult, 'workers'> & { workers: WorkerCalc[] }

export function calcWorld(team: WorldView['team'], towns: WorldView['towns']): WorldCalc {
  const R = compute(team, towns)
  const g = new Map(team.map(m => [m.id, m.gender]))
  return { ...R, workers: R.workers.map(w => ({ ...w, gender: g.get(w.id) === 'f' ? 'f' : 'm' })) }
}
