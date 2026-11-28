import { useEffect, useRef } from 'react'
import { io, Socket } from 'socket.io-client'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useAuthStore } from '@/store/auth.store'
import { tokenStore } from '@/lib/api'
import { playDirectChime } from '@/lib/directSound'
import { setSocketConnected } from '@/lib/socketState'
import { applyDirectConversation, refreshDirectLead, upsertDirectMessage } from '@/pages/direct/directCache'
import { getTaskChangeSync, setTaskChangeUserGetter } from '@/lib/taskChangeSync'

/**
 * Подключение к WebSocket. Токен входа уходит двумя путями: httpOnly cookie
 * (её socket.io отправит в handshake при `withCredentials: true`) и
 * Bearer-токен из localStorage (tokenStore, lib/api.ts) в `auth.token` — для
 * браузеров, где сторонние cookie заблокированы (фронт и бэк на разных
 * доменах). Это основной рабочий токен, а не «legacy» (15.11.2026).
 */
export function useSocket(authMarker: string | null) {
  const qc = useQueryClient()
  const socketRef = useRef<Socket | null>(null)

  useEffect(() => {
    if (!authMarker) return

    const wsUrl = import.meta.env.VITE_API_URL || window.location.origin
    const socket = io(`${wsUrl}/ws`, {
      // httpOnly cookie auth_token уйдёт в handshake благодаря
      // withCredentials. Gateway читает её из handshake.headers.cookie.
      // Параллельно отдаём токен через auth.token — это fallback для
      // браузеров, где cookies заблокированы (Chrome anti-tracking).
      withCredentials: true,
      // Функция, а не объект (15.11.2026): socket.io зовёт её при КАЖДОМ
      // подключении, и переподключение после обновления токена идёт со
      // свежим, а не с тем, что был при первом входе (сервер рвал такой
      // сокет как протухший).
      auth: (cb: (data: object) => void) => {
        const bearer = tokenStore.getAccess()
        cb(bearer ? { token: bearer } : {})
      },
      // websocket — основной; polling — fallback, если WS режет прокси/сеть.
      // Без fallback сокет мог вообще не подняться → доска не обновлялась.
      transports: ['websocket', 'polling'],
      // Не сдаёмся после 5 попыток — иначе после разрыва realtime «умирал»
      // до перезагрузки страницы.
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    })

    // Повторных refetchQueries после invalidateQueries больше нет (08.11.2026):
    // invalidate сам перезапрашивает всё, что на экране, и каждый запрос
    // уходил дважды. При первом подключении данные только что загружены —
    // перезапрашиваем всё только после обрыва связи.
    let connectedOnce = false
    socket.on('connect', () => {
      setSocketConnected(true)
      if (connectedOnce) qc.refetchQueries({ type: 'active' })
      connectedOnce = true
    })

    // When admin updates this user's role/profile — refresh auth store and notify
    socket.on('me:changed', async (changes: any) => {
      try {
        await useAuthStore.getState().fetchMe()
        if (changes?.role) {
          toast.success('Ваша роль обновлена администратором', { icon: '👤', duration: 4000 })
        }
      } catch {}
    })

    // Персональные доступы изменили — если это мне, мгновенно подтягиваем
    // /auth/me, чтобы новые возможности открылись без перезахода.
    socket.on('access:changed', async (payload: any) => {
      const myId = useAuthStore.getState().user?.id
      if (payload?.userId && payload.userId === myId) {
        try {
          await useAuthStore.getState().fetchMe()
          toast.success('Ваши доступы обновлены', { icon: '🔓', duration: 4000 })
        } catch {}
      }
    })

    // Мгновенный logout при блокировке учётки администратором.
    // Бэкенд эмитит auth:blocked адресно через notifyUser(userId, ...).
    socket.on('auth:blocked', (payload: any) => {
      const reason = payload?.reason ? ` Причина: ${payload.reason}` : ''
      toast.error(`Ваш аккаунт заблокирован администратором.${reason}`, {
        duration: 6000,
        icon: '🔒',
      })
      // Чистим токен и перебрасываем на /auth. logout() сам обнулит store.
      ;(async () => {
        try { await useAuthStore.getState().logout() } catch {}
        // Защита: если logout не довёл — точно вычистить и редирект.
        try { localStorage.removeItem('token') } catch {}
        if (!window.location.pathname.includes('/auth')) {
          window.location.href = '/auth'
        }
      })()
    })

    socket.on('notification', (notif: any) => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
      qc.invalidateQueries({ queryKey: ['notifications-count'] })
      qc.invalidateQueries({ queryKey: ['unread-count'] })
      toast(notif.title || 'Новое уведомление', { icon: '🔔' })
    })

    socket.on('employees:changed', () => {
      qc.invalidateQueries({ queryKey: ['employees'] })
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['employee'] })
      qc.invalidateQueries({ queryKey: ['employee-tasks'] })
      qc.invalidateQueries({ queryKey: ['employee-stories'] })
      qc.invalidateQueries({ queryKey: ['employee-efficiency'] })
      qc.invalidateQueries({ queryKey: ['employee-workload'] })
      qc.invalidateQueries({ queryKey: ['emp-eff'] })
      qc.invalidateQueries({ queryKey: ['emp-activity'] })
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] })
      qc.invalidateQueries({ queryKey: ['analytics-overview'] })
      qc.invalidateQueries({ queryKey: ['payroll'] })
    })

    socket.on('projects:changed', () => {
      qc.invalidateQueries({ queryKey: ['projects'] })
      qc.invalidateQueries({ queryKey: ['projects-archived'] })
      qc.invalidateQueries({ queryKey: ['project'] })
      qc.invalidateQueries({ queryKey: ['project-ads'] })
      qc.invalidateQueries({ queryKey: ['project-announcements'] })
      qc.invalidateQueries({ queryKey: ['overview'] })
      qc.invalidateQueries({ queryKey: ['proj-status'] })
      qc.invalidateQueries({ queryKey: ['proj-perf'] })
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] })
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['files'] })
      qc.invalidateQueries({ queryKey: ['files-project'] })
      // Загруженность, KPI и риски зависят от состава проектов.
      qc.invalidateQueries({ queryKey: ['analytics-workload'] })
      qc.invalidateQueries({ queryKey: ['kpi-all'] })
      qc.invalidateQueries({ queryKey: ['risks-projects'] })
      qc.invalidateQueries({ queryKey: ['workload-pm'] })
      qc.invalidateQueries({ queryKey: ['workload-pm-all'] })
      qc.invalidateQueries({ queryKey: ['workload-team-all'] })
      // Раздел «СММ» строится из проектов (15.11.2026): умный календарь,
      // карточка СММ-проекта, нагрузка специалистов и менеджеров, «Контроль».
      // Ключи — префиксы, как и выше: ['smm-calendar', …] и т. п.
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      qc.invalidateQueries({ queryKey: ['smm-profile'] })
      qc.invalidateQueries({ queryKey: ['smm-specialist-load'] })
      qc.invalidateQueries({ queryKey: ['smm-manager-load'] })
      qc.invalidateQueries({ queryKey: ['smm-control'] })
    })

    socket.on('stories:changed', () => {
      // Все возможные ключи запросов, использующие stories — иначе руководители
      // не видит отметки SMM-команды без ручного refresh.
      qc.invalidateQueries({ queryKey: ['stories'] })
      qc.invalidateQueries({ queryKey: ['employee-stories'] })
      qc.invalidateQueries({ queryKey: ['stories-all'] })
      qc.invalidateQueries({ queryKey: ['project-stories'] })   // ProjectDetailPage SMM heatmap
      qc.invalidateQueries({ queryKey: ['stories-global'] })    // Global calendar (Founder/HeadSMM)
      qc.invalidateQueries({ queryKey: ['stories-my-month'] })  // степпер в кабинете SMM-специалиста
      qc.invalidateQueries({ queryKey: ['stories-check'] })     // «Проверка сторис»
      qc.invalidateQueries({ queryKey: ['stories-check-day'] }) // «Проверка сторис» — день (15.11.2026)
      // Умный календарь кормит страницу «Сторисы» и «Сторис за месяц» в
      // карточке проекта — без него отметка доезжала не на все экраны.
      qc.invalidateQueries({ queryKey: ['smm-calendar'] })
      // Активный refetch — чтобы данные пришли мгновенно, не по визиту
    })

    // «Задачи изменились» (08.11.2026, третья волна): события за 400 мс
    // собираются в одно обновление, эхо своей правки из этой вкладки
    // пропускается (она уже обновила всё сама в invalidateAfterTaskChange),
    // карточка проекта — только затронутого, а тяжёлый список проектов —
    // лишь когда могли измениться счётчики задач, и не чаще раза в 10 с.
    // Подробности и правила — lib/taskChangeSync.ts.
    setTaskChangeUserGetter(() => useAuthStore.getState().user?.id)
    const taskSync = getTaskChangeSync(qc)
    socket.on('tasks:changed', (payload: any) => taskSync.receive(payload))

    // Комментарии, результаты работ и вложения — карточка задачи обновляется
    // у всех, кто её сейчас открыл, без перезагрузки.
    socket.on('comments:changed', () => {
      // Реальный ключ карточки — ['task-comments', taskId] (TaskDrawer).
      qc.invalidateQueries({ queryKey: ['task-comments'] })
      qc.invalidateQueries({ queryKey: ['task'] })
    })

    socket.on('task-results:changed', () => {
      qc.invalidateQueries({ queryKey: ['task-results'] })
      qc.invalidateQueries({ queryKey: ['task'] })
    })

    socket.on('files:changed', () => {
      qc.invalidateQueries({ queryKey: ['files'] })
      qc.invalidateQueries({ queryKey: ['files-project'] })
      qc.invalidateQueries({ queryKey: ['task-files'] })
    })

    socket.on('reports:changed', () => {
      qc.invalidateQueries({ queryKey: ['reports'] })
      qc.invalidateQueries({ queryKey: ['my-reports'] })
      qc.invalidateQueries({ queryKey: ['analytics-dashboard'] })
    })

    // Real-time KPI продаж: бэк броадкастит при любом изменении лида
    // (create/update/remove) — сразу инвалидируем и рефечим все KPI-кэши
    // и список клиентов. Это убирает необходимость F5 на дашборде MP и
    // у founder, когда менеджер двигает лида / меняет «Тип звонка».
    socket.on('leads:changed', (payload: any) => {
      qc.invalidateQueries({ queryKey: ['clients'] })
      // Единая воронка (15.11.2026): доска, список с пагинацией, карточка
      // лида (['leads', …]) и «Сегодня»/история (['sales', …]) — тоже из
      // этих данных; без этого чужая правка была видна только после F5.
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['sales'] })
      qc.invalidateQueries({ queryKey: ['clients-stats'] })
      qc.invalidateQueries({ queryKey: ['sales-kpi'] })
      qc.invalidateQueries({ queryKey: ['kpi-user'] })
      qc.invalidateQueries({ queryKey: ['kpi-all'] })
      qc.invalidateQueries({ queryKey: ['kpi-details'] })
      // Встречи клиентов отображаются в Календаре — обновляем и его,
      // чтобы назначенная встреча появилась без F5.
      qc.invalidateQueries({ queryKey: ['calendar'] })
      // Встреча/звонок по клиенту — личная задача владельца лида
      // (clients.service.syncMeetingTask), отдельного tasks:changed у неё нет.
      // Обновляем его списки задач: без этого задача появлялась только по
      // опросу страницы задач, а его больше нет при живом сокете (08.11.2026).
      const myId = useAuthStore.getState().user?.id
      if (myId && payload?.ownerId === myId) {
        qc.invalidateQueries({ queryKey: ['tasks'] })
        qc.invalidateQueries({ queryKey: ['my-tasks'] })
        qc.invalidateQueries({ queryKey: ['own-tasks'] })
      }
    })

    // «Директ». Сервер шлёт события только тем, у кого есть доступ к переписке.
    // direct:message — само сообщение (новое или со сменой статуса): лента
    // обновляется сразу, без запроса к серверу.
    socket.on('direct:message', (payload: any) => {
      const id = payload?.conversationId
      const message = payload?.message
      if (!id || !message?.id) return
      upsertDirectMessage(qc, id, message)
      if (message.direction === 'in' && !message.deleted) playDirectChime(id, payload?.assigneeId)
      // Карточка клиента справа: новые фото, файлы, заметки.
      if (message.direction === 'note' || message.attachments?.length) qc.invalidateQueries({ queryKey: ['direct', 'details', id] })
    })
    // Мои напоминания поменялись (сработало, снято ответом клиенту) — список
    // пересобирается: сработавшее поднимается наверх.
    socket.on('direct:reminders', (payload: any) => {
      qc.invalidateQueries({ queryKey: ['direct', 'reminders'] })
      qc.invalidateQueries({ queryKey: ['direct', 'list'] })
      if (payload?.conversationId) qc.invalidateQueries({ queryKey: ['direct', 'details', payload.conversationId] })
    })
    // Руководство подключило или отключило аккаунт Instagram.
    socket.on('direct:status', () => {
      qc.invalidateQueries({ queryKey: ['direct', 'status'] })
      qc.invalidateQueries({ queryKey: ['direct', 'list'] })
      qc.invalidateQueries({ queryKey: ['direct', 'counts'] })
    })
    // Справочник меток изменился (руководство добавило, переименовало, удалило).
    socket.on('direct:labels', () => {
      qc.invalidateQueries({ queryKey: ['direct', 'labels'] })
      qc.invalidateQueries({ queryKey: ['direct', 'list'] })
      qc.invalidateQueries({ queryKey: ['direct', 'conversation'] })
    })
    // direct:conversation — строка чата: превью, непрочитанные, «ждёт ответа».
    socket.on('direct:conversation', (payload: any) => {
      if (payload?.conversation?.id) applyDirectConversation(qc, payload.conversation)
    })
    // direct:changed — всё остальное (фото профиля, файлы, реакции,
    // «прочитано», удаление): перечитываем затронутое.
    socket.on('direct:changed', (payload: any) => {
      const id = payload?.conversationId
      qc.invalidateQueries({ queryKey: ['direct', 'list'] })
      qc.invalidateQueries({ queryKey: ['direct', 'counts'] })
      qc.invalidateQueries({ queryKey: ['direct', 'unread'] })
      if (id) {
        qc.invalidateQueries({ queryKey: ['direct', 'conversation', id] })
        qc.invalidateQueries({ queryKey: ['direct', 'messages', id] })
        // Карточка клиента: файл клиента досохранился, коллега удалил заметку (27.11.2026).
        qc.invalidateQueries({ queryKey: ['direct', 'details', id] })
      }
    })
    // Лид чата изменили в Базе клиентов (этап, телефон, ответственный) — шапка
    // открытого чата и карточка клиента перечитываются (27.11.2026).
    socket.on('leads:changed', (payload: any) => refreshDirectLead(qc, payload?.leadId))

    // Доска разработки: любое изменение (карточку двинули, задачу создали,
    // комментарий добавили) → сразу обновляем кэши доски и KPI у всех,
    // у кого она открыта. Без F5.
    socket.on('dev-tracker:changed', () => {
      qc.invalidateQueries({ queryKey: ['dev-tracker'] })
    })
    // «Кабинет CEO» (28.11.2026): правка с другого устройства основателя —
    // неделя, динамика и виджет перечитываются. Событие идёт только в его комнату.
    socket.on('ceo:changed', () => {
      qc.invalidateQueries({ queryKey: ['ceo'] })
    })

    // Сервер принудительно рвёт сокет при протухшем JWT ('io server
    // disconnect') — в этом случае socket.io НЕ переподключается сам, и
    // реалтайм умирал до перезагрузки страницы. Пробуем вернуться сами.
    socket.on('disconnect', (reason: string) => {
      setSocketConnected(false)
      if (reason === 'io server disconnect') {
        setTimeout(() => { try { socket.connect() } catch { /* уже закрыт */ } }, 2000)
      }
    })

    socketRef.current = socket
    return () => { setSocketConnected(false); taskSync.reset(); socket.disconnect() }
  }, [authMarker, qc])

  return socketRef
}
