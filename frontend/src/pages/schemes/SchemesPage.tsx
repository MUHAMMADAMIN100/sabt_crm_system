// «Схемы бизнеса» (18.12.2026, docs/SCHEMES_SPEC.md §4): все проекты и направления на одной доске.
// Владелец 18.12.2026: «Прототип мне полностью понравился… начни интеграцию в основной сайт».
// Доска — код прототипа (engine.ts), страница только грузит данные, сохраняет доску и ведёт в разделы CRM.
// Только основатель (canSeeCeo): под «Войти как» не открывается — там деньги всех проектов.
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { useAuthStore } from '@/store/auth.store'
import { canSeeCeo } from '@/lib/permissions'
import { schemesApi, schemesKeys, serverMessage } from '@/services/schemes.api'
import type { SavedBoard, SchemeTaskBody, SchemesData } from '@/types/schemes'
import { dushanbeToday } from './adapt'
import { mountSchemes } from './engine'
import './schemes.css'

/** Кнопки «Открыть в …» доски → разделы CRM. Этапы воронки заявок живут в «Клиентах» (вид «Воронка»). */
export const CRM_PATHS: Record<string, string> = {
  'Финансы': '/finance',
  'Финансы → Доход': '/finance/income',
  'Продажи': '/clients?view=board',
  'Клиенты': '/clients',
  'Задачи': '/tasks',
  'СММ': '/smm',
  'Разработка': '/dev',
  'Кастинг': '/casting',
  'База Samad': '/clients/samad',   // 19.12.2026: «Договоры Samad» в схеме Samad
}

interface SchemesInstance {
  destroy: () => void
  setData: (d: SchemesData) => void
  setTasks: (t: unknown[]) => void
}

const SAVE_TOAST = 'schemes-save'

/** Сохранение доски живёт дольше страницы: ушли со «Схем» — последняя правка всё равно дойдёт.
 *  Задержка 800 мс; не сохранилось — тост и повтор (2 с, 4 с … до минуты); 400/413 — текст сервера, без повтора
 *  до следующей правки. При закрытии вкладки — keepalive. */
const saver = (() => {
  let latest: SavedBoard | null = null     // последняя доска, которую сервер ещё не подтвердил
  let dirty = false                        // latest ещё не отправляли
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight: Promise<void> | null = null
  let backoff = 0
  const arm = (ms: number) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void send() }, ms)
  }
  async function send(): Promise<void> {
    while (inflight) await inflight
    if (!dirty || !latest) return
    const b = latest
    dirty = false
    const run = schemesApi.saveBoard(b).then(
      () => {
        backoff = 0
        toast.dismiss(SAVE_TOAST)
        if (latest === b) latest = null
      },
      (e: any) => {
        dirty = true
        const status = e?.response?.status
        if (status === 400 || status === 413) {           // повтор не поможет — сказать, что не так
          backoff = 0
          toast.error(serverMessage(e) || 'Доска не сохранилась', { id: SAVE_TOAST })
          return
        }
        backoff = Math.min(60_000, backoff ? backoff * 2 : 2_000)
        toast.error('Не сохранилось, повторим', { id: SAVE_TOAST })
        arm(backoff)
      },
    )
    inflight = run
    try { await run } finally { inflight = null }
  }
  return {
    queue(b: SavedBoard) {
      latest = b
      dirty = true
      if (!backoff || !timer) arm(backoff || 800)
    },
    /** Отправить сейчас (уход со страницы, перед загрузкой доски). */
    flush(): Promise<void> {
      if (timer) { clearTimeout(timer); timer = null }
      return send()
    },
    /** Вкладка закрывается: обычный запрос браузер оборвёт — keepalive. */
    leave() { if (latest) schemesApi.saveBoardOnLeave(latest) },
    /** Ещё не подтверждённая сервером доска (её и показываем, а не старую с сервера). */
    pending: () => latest,
  }
})()

export default function SchemesPage() {
  const user = useAuthStore(s => s.user)
  // Маршрут пускает основателя по роли, а «Войти как» видно только здесь (как «Кабинет CEO»)
  if (!canSeeCeo(user)) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <section className="card mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-10 text-center">
          <h1 className="font-semibold text-surface-900 dark:text-surface-50">Нет доступа</h1>
          <p className="text-sm text-surface-500 dark:text-surface-400">
            {user?.impersonator
              ? 'Под чужой учёткой схемы бизнеса не открываются. Вернитесь в свой аккаунт.'
              : 'Схемы бизнеса доступны только основателю.'}
          </p>
          <Link to="/" className="btn-secondary mt-2 min-h-[44px] lg:min-h-[36px]">На главную</Link>
        </section>
      </div>
    )
  }
  return <SchemesBoard />
}

function readDebug(): boolean {
  try { return localStorage.getItem('schemes-debug') === '1' } catch { return false }
}

function SchemesBoard() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [debug] = useState(readDebug)
  const [ym, setYm] = useState(() => dushanbeToday().slice(0, 7))
  const hostRef = useRef<HTMLDivElement>(null)
  const instRef = useRef<SchemesInstance | null>(null)
  const shownRef = useRef<SchemesData | null>(null)     // месяц, который сейчас на доске
  const tasksRef = useRef<unknown>(null)

  // Доска — всегда свежая с сервера (не из кэша), но сначала дождаться своей несохранённой правки
  const boardQ = useQuery({
    queryKey: schemesKeys.board,
    queryFn: async () => {
      await saver.flush().catch(() => {})
      const r = await schemesApi.getBoard()
      const p = saver.pending()
      return p ? { ...r, board: p } : r
    },
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
  })
  const dataQ = useQuery({
    queryKey: schemesKeys.data(ym),
    queryFn: () => schemesApi.getData(ym),
    placeholderData: keepPreviousData,
  })
  const tasksQ = useQuery({ queryKey: schemesKeys.tasks, queryFn: schemesApi.getTasks })

  // Ставим доску один раз — когда пришли доска и цифры первого месяца
  const ready = boardQ.isFetchedAfterMount && boardQ.isSuccess && !!dataQ.data && !dataQ.isPlaceholderData
  const [mounted, setMounted] = useState(false)
  const latch = useRef(false)
  if (ready) latch.current = true
  const go = latch.current

  useEffect(() => {
    if (!go || !hostRef.current) return
    const data = dataQ.data as SchemesData
    const inst = mountSchemes(hostRef.current, {
      data,
      board: boardQ.data?.board ?? null,
      tasks: tasksQ.data ?? [],
      ym: data.ym,
      onMonth: (next: string) => setYm(next),
      saveBoard: (b: SavedBoard) => { if (!debug) saver.queue(b) },
      createTask: async (body: SchemeTaskBody) => {
        try {
          const t = await schemesApi.createTask(body)
          // список задач и «Открытые задачи» (сервер сбрасывает кэш цифр после новой задачи)
          void qc.invalidateQueries({ queryKey: schemesKeys.tasks })
          void qc.invalidateQueries({ queryKey: ['schemes', 'data'] })
          return t
        } catch (e: any) {
          const msg = e?.response?.status === 400 ? serverMessage(e) : ''
          throw Object.assign(new Error(msg || 'Задача не создана'), { userMessage: msg || undefined })
        }
      },
      openCrm: (section: string) => navigate(CRM_PATHS[section] || '/'),
      debug,
    }) as SchemesInstance
    instRef.current = inst
    shownRef.current = data
    tasksRef.current = tasksQ.data ?? null
    setMounted(true)
    return () => {
      inst.destroy()
      instRef.current = null
      void saver.flush()                                   // ушли со страницы — правка не ждёт задержки
    }
    // Ставим один раз: дальше доска сама получает setData / setTasks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go])

  // Пришли цифры другого месяца (или обновились) — на доску
  useEffect(() => {
    const inst = instRef.current, d = dataQ.data
    if (!inst || !d || dataQ.isPlaceholderData || d === shownRef.current) return
    shownRef.current = d
    inst.setData(d)
  }, [dataQ.data, dataQ.isPlaceholderData, mounted])

  // Месяц не загрузился — сказать и вернуть на доску прежний
  useEffect(() => {
    if (!dataQ.isError || dataQ.isFetching) return
    const inst = instRef.current, shown = shownRef.current
    if (!inst || !shown) return
    toast.error(serverMessage(dataQ.error) || 'Не удалось загрузить месяц. Проверьте интернет', { id: 'schemes-month' })
    inst.setData(shown)
    if (shown.ym !== ym) setYm(shown.ym)
  }, [dataQ.isError, dataQ.isFetching, dataQ.error, ym])

  // Задачи обновились — список задач в схемах
  useEffect(() => {
    const inst = instRef.current
    if (!inst || !tasksQ.data || tasksQ.data === tasksRef.current) return
    tasksRef.current = tasksQ.data
    inst.setTasks(tasksQ.data)
  }, [tasksQ.data, mounted])

  // Вкладку закрыли или увели в фон — несохранённая доска уходит сразу
  useEffect(() => {
    const onHide = () => saver.leave()
    const onVis = () => { if (document.visibilityState === 'hidden') void saver.flush() }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  const failed = !mounted && (boardQ.isError || (dataQ.isError && !dataQ.data))
  const retry = () => { void boardQ.refetch(); void dataQ.refetch(); void tasksQ.refetch() }

  return (
    <div className="relative h-full min-h-0">
      <div ref={hostRef} className="h-full" data-testid="schemes-host" />
      {!mounted && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0f1115] p-4 text-center" role="status">
          {failed ? (
            <>
              <p className="text-sm text-surface-300">
                {serverMessage(boardQ.error || dataQ.error) || 'Схемы не загрузились. Проверьте интернет.'}
              </p>
              <button type="button" className="btn-secondary min-h-[44px] lg:min-h-[36px]" onClick={retry}>Повторить</button>
            </>
          ) : (
            <p className="text-sm text-surface-400">Загружаю схемы…</p>
          )}
        </div>
      )}
    </div>
  )
}
