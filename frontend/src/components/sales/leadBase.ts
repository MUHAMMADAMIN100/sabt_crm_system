/**
 * Две базы клиентов (19.12.2026, docs/SAMAD_CLIENTS_SPEC.md): «База WeBrand»
 * (/clients, как было) и «База Samad» (/clients/samad, клиенты-застройщики).
 * Страница, карточка лида и все её окна одни и те же; база приходит через
 * контекст LeadBaseContext (его ставит ClientsPage). Вне страницы — нижняя
 * панель, Панель, Директ, Календарь — контекста нет, и база по умолчанию
 * WeBrand: там всё работает ровно как раньше.
 *
 * Здесь — адреса API, ключи React Query и что у базы есть. Для WeBrand —
 * прежние leadsApi / salesApi / clientsApi и прежние ключи без изменений.
 */
import { createContext, useContext } from 'react'
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { clientsApi } from '@/services/api.service'
import { leadsApi, salesApi } from '@/services/sales.api'
import { samadClientsApi, samadClientsKeys } from '@/services/samadClients.api'
import { invalidateSales, salesKeys } from '@/lib/salesQueries'
import type {
  CallInput, LeadEvent, LeadListPage, LeadListParams, LeadStats, MeetingInput, SalesLead,
} from '@/types/sales'
import { SOURCE_OPTIONS, SPHERE_SUGGESTIONS, canWorkLead } from './leadUtils'

export type LeadBase = 'webrand' | 'samad'

/** База текущего экрана. По умолчанию — WeBrand. */
export const LeadBaseContext = createContext<LeadBase>('webrand')

export function useLeadBase(): LeadBase {
  return useContext(LeadBaseContext)
}

/** Адрес страницы базы. */
export const BASE_PATH: Record<LeadBase, string> = {
  webrand: '/clients',
  samad: '/clients/samad',
}

/** Ссылка, открывающая карточку лида на странице его базы. */
export function leadHref(base: LeadBase, id: string): string {
  return `${BASE_PATH[base]}?lead=${encodeURIComponent(id)}`
}

/** Что есть у базы. В Samad (§1.4–1.5, §2) нет направления (СММ/Разработка),
 *  KPI менеджеров, передачи в работу и переписки «Директа». */
export interface LeadBaseFeatures {
  direction: boolean
  kpi: boolean
  handoff: boolean
  direct: boolean
}

export const BASE_FEATURES: Record<LeadBase, LeadBaseFeatures> = {
  webrand: { direction: true, kpi: true, handoff: true, direct: true },
  samad: { direction: false, kpi: false, handoff: false, direct: false },
}

/** Справочники формы клиента. Владелец 19.12.2026: «База Samad» — сфера
 *  застройщики, поэтому у нового клиента сфера сразу «Застройка»; источники —
 *  как в WeBrand и ещё «WhatsApp» (рядом с «Instagram»). */
export interface LeadBaseForm {
  /** Источники — выпадающий список и подсказки. */
  sources: string[]
  /** Сфера нового клиента по умолчанию ('' — пусто). */
  sphere: string
  /** Подсказки к полю «Сфера». */
  spheres: string[]
}

export const SAMAD_SPHERE = 'Застройка'

export const BASE_FORM: Record<LeadBase, LeadBaseForm> = {
  webrand: { sources: SOURCE_OPTIONS, sphere: '', spheres: SPHERE_SUGGESTIONS },
  samad: {
    sources: ['Instagram', 'WhatsApp', ...SOURCE_OPTIONS.filter(s => s !== 'Instagram' && s !== 'WhatsApp')],
    sphere: SAMAD_SPHERE,
    spheres: [SAMAD_SPHERE, 'Другое'],
  },
}

// ── Адреса API ──────────────────────────────────────────────────────

export interface LeadApi {
  page: (params: LeadListParams) => Promise<LeadListPage>
  board: (params?: { owner?: 'me' | 'all' | string; search?: string }) => Promise<SalesLead[]>
  stats: () => Promise<LeadStats>
  get: (id: string) => Promise<SalesLead>
  create: (data: Partial<SalesLead> & { force?: boolean }) => Promise<SalesLead>
  update: (id: string, data: Partial<SalesLead>) => Promise<SalesLead>
  remove: (id: string) => Promise<unknown>
  claim: (id: string) => Promise<SalesLead>
  callRequest: (ids: string[], flag: boolean) => Promise<any>
  logCall: (leadId: string, data: CallInput) => Promise<SalesLead>
  logEmail: (leadId: string, data?: { comment?: string }) => Promise<SalesLead>
  meetingResult: (leadId: string, data: MeetingInput) => Promise<SalesLead>
  events: (leadId: string) => Promise<LeadEvent[]>
  comment: (leadId: string, text: string) => Promise<LeadEvent>
}

// Через стрелки, а не ссылками на методы: моки в тестах подменяют модули
// целиком, и вызов должен идти в то, что лежит в модуле в момент вызова.
const WEBRAND_API: LeadApi = {
  page: params => leadsApi.page(params),
  board: params => leadsApi.board(params),
  stats: () => clientsApi.stats() as Promise<LeadStats>,
  get: id => clientsApi.get(id) as Promise<SalesLead>,
  create: data => leadsApi.create(data),
  update: (id, data) => leadsApi.update(id, data),
  remove: id => clientsApi.remove(id),
  claim: id => leadsApi.claim(id),
  callRequest: (ids, flag) => clientsApi.callRequest(ids, flag),
  logCall: (leadId, data) => salesApi.logCall(leadId, data),
  logEmail: (leadId, data) => salesApi.logEmail(leadId, data),
  meetingResult: (leadId, data) => salesApi.meetingResult(leadId, data),
  events: leadId => salesApi.events(leadId),
  comment: (leadId, text) => salesApi.comment(leadId, text),
}

const SAMAD_API: LeadApi = {
  page: params => samadClientsApi.page(params),
  board: params => samadClientsApi.board(params),
  stats: () => samadClientsApi.stats(),
  get: id => samadClientsApi.get(id),
  create: data => samadClientsApi.create(data),
  update: (id, data) => samadClientsApi.update(id, data),
  remove: id => samadClientsApi.remove(id),
  claim: id => samadClientsApi.claim(id),
  callRequest: (ids, flag) => samadClientsApi.callRequest(ids, flag),
  logCall: (leadId, data) => samadClientsApi.logCall(leadId, data),
  logEmail: (leadId, data) => samadClientsApi.logEmail(leadId, data),
  meetingResult: (leadId, data) => samadClientsApi.meetingResult(leadId, data),
  events: leadId => samadClientsApi.events(leadId),
  comment: (leadId, text) => samadClientsApi.comment(leadId, text),
}

export function leadApiOf(base: LeadBase): LeadApi {
  return base === 'samad' ? SAMAD_API : WEBRAND_API
}

// ── Ключи React Query ───────────────────────────────────────────────

export interface LeadKeys {
  /** Все лиды базы (список, доска, карточки) — поиск лида в кэше. */
  leads: QueryKey
  /** Все доски базы — для мгновенного переноса карточки между колонками. */
  boardAll: QueryKey
  list: (params: unknown) => QueryKey
  board: (params: unknown) => QueryKey
  lead: (id: string) => QueryKey
  stats: QueryKey
  events: (leadId: string) => QueryKey
}

/** WeBrand — прежние ключи (lib/salesQueries) без изменений. */
const WEBRAND_KEYS: LeadKeys = {
  leads: ['leads'],
  boardAll: ['leads', 'board'],
  list: salesKeys.list,
  board: salesKeys.board,
  lead: salesKeys.lead,
  stats: ['clients-stats'],
  events: salesKeys.events,
}

const SAMAD_KEYS: LeadKeys = {
  leads: samadClientsKeys.leads,
  boardAll: samadClientsKeys.boardAll,
  list: samadClientsKeys.list,
  board: samadClientsKeys.board,
  lead: samadClientsKeys.lead,
  stats: samadClientsKeys.stats,
  events: samadClientsKeys.events,
}

export function leadKeysOf(base: LeadBase): LeadKeys {
  return base === 'samad' ? SAMAD_KEYS : WEBRAND_KEYS
}

/** Обновить всё, что показывает лидов своей базы. WeBrand — как раньше
 *  (invalidateSales); Samad — только свой корень ['samad-clients']. */
export function invalidateLeadBase(qc: QueryClient, base: LeadBase): void {
  if (base === 'samad') qc.invalidateQueries({ queryKey: samadClientsKeys.all })
  else invalidateSales(qc)
}

// ── Права внутри базы ───────────────────────────────────────────────

type RoleUser = { id?: string; role?: string | null; secondaryRole?: string | null } | null | undefined

/** Может ли пользователь работать с лидом. В базе Samad (§1.2–1.3) право
 *  samad.clients даёт всё: любой, кто открыл страницу, ведёт любого клиента;
 *  правила «менеджер своего направления» к ней не относятся. */
export function canWorkLeadIn(base: LeadBase, u: RoleUser, lead: Pick<SalesLead, 'ownerId' | 'direction'>): boolean {
  if (base === 'samad') return !!u
  return canWorkLead(u, lead)
}
