import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import type { DirectConversation, DirectMessage, DirectReminder } from '@/services/direct.api'
import { useAuthStore } from '@/store/auth.store'
import { isTopUser } from './directAccess'

/**
 * Живые обновления «Директа» прямо в кэш страницы: сервер присылает по
 * вебсокету само сообщение или строку чата, и лента со списком меняются
 * сразу, без повторного запроса. Сверка с сервером — фоном, чуть позже.
 */

type MessagePage = { items: DirectMessage[]; hasMore: boolean }
type ListPage = { items: DirectConversation[]; total: number }

const bySentAt = (a: DirectMessage, b: DirectMessage) =>
  new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Добавляет или обновляет сообщение в открытой ленте чата. */
export function upsertDirectMessage(qc: QueryClient, conversationId: string, message: DirectMessage): void {
  qc.setQueryData<InfiniteData<MessagePage>>(['direct', 'messages', conversationId], old => {
    if (!old?.pages?.length) return old
    let found = false
    const pages = old.pages.map(page => ({
      ...page,
      items: page.items.map(m => {
        if (m.id !== message.id) return m
        found = true
        // clientId приходит только в живом событии — не теряем его при обновлении.
        return { ...m, ...message, clientId: message.clientId ?? m.clientId ?? null }
      }),
    }))
    if (!found) {
      // pages[0] — самые свежие сообщения, по возрастанию времени.
      const newest = pages[0]
      pages[0] = { ...newest, items: [...newest.items, message].sort(bySentAt) }
    }
    return { ...old, pages }
  })
}

/** Как фильтрует сервер: «Непрочитанные» и «Ждут ответа» у менеджера — его
 *  чаты и свободные, у руководства — все. Архив — только во вкладке «Архив». */
const matchesView = (c: DirectConversation, view: string, me: string | undefined, top: boolean) => {
  if (view === 'archived') return !!c.archived
  if (c.archived) return false
  const myWork = top || !c.assignee || c.assignee.id === me
  return view === 'unread' ? (c.unreadCount > 0 || c.markedUnread) && myWork
    : view === 'waiting' ? !!c.waitingSince && myWork
      : view === 'mine' ? !!me && c.assignee?.id === me
        : view === 'free' ? !c.assignee
          : true
}

/**
 * Порядок списка — как на сервере: закреплённые, потом чаты, где моё
 * напоминание уже сработало, потом по последнему сообщению.
 */
export function compareChats(reminders: DirectReminder[] | undefined, now = Date.now()) {
  const due = new Set((reminders ?? []).filter(r => new Date(r.remindAt).getTime() <= now).map(r => r.conversationId))
  return (a: DirectConversation, b: DirectConversation) =>
    Number(b.pinned) - Number(a.pinned)
    || Number(due.has(b.id)) - Number(due.has(a.id))
    || new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
    || (a.id < b.id ? 1 : -1)
}

const reconcileTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** Сверка с сервером через пару секунд после серии событий — на случай,
 *  если какое-то событие потерялось. */
function reconcileLater(qc: QueryClient, key: string, queryKey: readonly unknown[]) {
  clearTimeout(reconcileTimers.get(key))
  reconcileTimers.set(key, setTimeout(() => {
    reconcileTimers.delete(key)
    qc.invalidateQueries({ queryKey })
  }, 2500))
}

/** У чата появился другой лид (или его не стало) либо у лида сменился этап. */
export const leadChanged = (a: Pick<DirectConversation, 'lead'>, b: Pick<DirectConversation, 'lead'>): boolean =>
  (a.lead?.id ?? null) !== (b.lead?.id ?? null) || (a.lead?.status ?? null) !== (b.lead?.status ?? null)

/** Лид изменили в Базе клиентов (этап, телефон, ответственный, удалили): чаты
 *  этого лида перечитывают шапку и карточку клиента — раньше там оставалось
 *  старое, пока в чат не придёт новое сообщение (27.11.2026). */
export function refreshDirectLead(qc: QueryClient, leadId: string | null | undefined): void {
  if (!leadId) return
  for (const [key, c] of qc.getQueriesData<DirectConversation>({ queryKey: ['direct', 'conversation'] })) {
    if (c?.lead?.id !== leadId) continue
    qc.invalidateQueries({ queryKey: key, exact: true })
    qc.invalidateQueries({ queryKey: ['direct', 'details', c.id] })
  }
}

/** Обновляет строку чата в шапке и во всех загруженных списках. */
export function applyDirectConversation(qc: QueryClient, conversation: DirectConversation): void {
  const before = qc.getQueryData<DirectConversation>(['direct', 'conversation', conversation.id])
  qc.setQueryData<DirectConversation>(['direct', 'conversation', conversation.id], conversation)
  // Лид у чата появился или сменил этап (ИИ передал клиента, коллега завёл лид) —
  // карточка клиента справа перечитывается: раньше в ней оставалось «Лид ещё не
  // создан» с кнопкой «Создать лид» (27.11.2026).
  if (before && leadChanged(before, conversation)) qc.invalidateQueries({ queryKey: ['direct', 'details', conversation.id] })

  const user = useAuthStore.getState().user
  const me = user?.id
  const top = isTopUser(user)
  const order = compareChats(qc.getQueryData<DirectReminder[]>(['direct', 'reminders']))
  for (const [key, data] of qc.getQueriesData<InfiniteData<ListPage>>({ queryKey: ['direct', 'list'] })) {
    // Ключ списка: ['direct', 'list', вкладка, поиск, менеджер, фильтры].
    const [, , view = 'all', search = '', assigneeId = '', filters = ''] = key as [string, string, string?, string?, string?, string?]
    // Поиск и фильтры (метка, лид, напоминание) считает сервер — такой список перечитываем.
    if (!data?.pages?.length || search || filters) {
      qc.invalidateQueries({ queryKey: key, exact: true })
      continue
    }
    const wasThere = data.pages.some(p => p.items.some(c => c.id === conversation.id))
    const fits = matchesView(conversation, view, me, top) && (!assigneeId || conversation.assignee?.id === assigneeId)
    const pages = data.pages.map(p => ({ ...p, items: p.items.filter(c => c.id !== conversation.id) }))
    if (fits) {
      // Свежий чат — на своё место: закреплённые, напоминания, по времени.
      pages[0] = { ...pages[0], items: [conversation, ...pages[0].items].sort(order) }
    }
    const delta = (fits ? 1 : 0) - (wasThere ? 1 : 0)
    qc.setQueryData<InfiniteData<ListPage>>(key, {
      ...data,
      pages: pages.map((p, i) => (i === 0 ? { ...p, total: Math.max(0, p.total + delta) } : p)),
    })
  }
  qc.invalidateQueries({ queryKey: ['direct', 'counts'] })
  qc.invalidateQueries({ queryKey: ['direct', 'unread'] })
  reconcileLater(qc, 'list', ['direct', 'list'])
}
