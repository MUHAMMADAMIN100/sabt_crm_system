// Самолечение первого запуска CRM (16.12.2026, проверка после выкладки).
//
// Vercel отдаёт «файл не найден» (404) для /assets/ с тем же заголовком «хранить
// год», что и настоящие файлы (vercel.json). Если в первые минуты выкладки браузер
// получил 404 на новый файл сборки, он запоминает этот 404 — и CRM открывается
// белым экраном, пока кеш не очистят (так было 16.12.2026 с vendor-query-*.js).
// Части страниц, которые догружаются потом, уже лечит PageErrorBoundary
// (purgeAssetCache), а вот первый запуск лечить некому — приложение не стартовало.
//
// Здесь: если файл сборки (/assets/*.js|css) не загрузился, пока CRM ещё не на
// экране, скачиваем файлы страницы заново мимо кеша (cache: 'reload' перезаписывает
// запомненный 404) и один раз перезагружаемся. Не чаще раза в минуту; не помогло —
// вместо белого экрана короткая надпись. Обычный скрипт, не модуль: стоит в
// index.html раньше файлов сборки и успевает подписаться на их ошибки.
(function () {
  var KEY = 'sabt-asset-heal-at'
  var started = false
  var api = (window.sabtAssetHeal = {
    reload: function () { location.reload() },
    heal: heal,
  })

  function booted() {
    var root = document.getElementById('root')
    return !!(root && root.firstChild)
  }

  function assetUrls(extra) {
    var out = extra ? [extra] : []
    var els = document.querySelectorAll('script[src*="/assets/"], link[href*="/assets/"]')
    for (var i = 0; i < els.length; i++) {
      var u = els[i].getAttribute('src') ? els[i].src : els[i].href
      if (u && out.indexOf(u) === -1) out.push(u)
    }
    return out
  }

  // Надпись — только если CRM так и не появилась (через 3 с), чтобы не мигать зря.
  function showMessage() {
    setTimeout(function () {
      if (booted() || document.getElementById('sabt-boot-failed') || !document.body) return
      var p = document.createElement('p')
      p.id = 'sabt-boot-failed'
      p.setAttribute('role', 'alert')
      p.style.cssText = 'margin:40px auto;max-width:420px;padding:16px 20px;border-radius:12px;background:#fff;color:#111827;font:16px/1.5 system-ui,sans-serif;text-align:center'
      p.textContent = 'CRM не загрузилась. Проверьте интернет и обновите страницу через минуту.'
      document.body.appendChild(p)
    }, 3000)
  }

  function heal(failedUrl) {
    if (started || booted()) return
    var last = 0
    try { last = Number(sessionStorage.getItem(KEY)) || 0 } catch (e) { /* приватный режим */ }
    if (Date.now() - last < 60000) { showMessage(); return }
    started = true
    // Метку не сохранить (старый приватный режим Safari) — не перезагружаем, иначе
    // при настоящем сбое страница крутилась бы по кругу: только перекачка и надпись.
    var stored = false
    try { sessionStorage.setItem(KEY, String(Date.now())); stored = sessionStorage.getItem(KEY) !== null } catch (e) { /* приватный режим */ }
    var done = function () { if (booted()) return; if (stored) api.reload(); else showMessage() }
    if (typeof fetch !== 'function' || typeof Promise !== 'function') { done(); return }
    var urls = assetUrls(failedUrl)
    var all = []
    for (var i = 0; i < urls.length; i++) {
      all.push(fetch(urls[i], { cache: 'reload', credentials: 'same-origin' }).catch(function () {}))
    }
    var timeout = new Promise(function (resolve) { setTimeout(resolve, 6000) })
    Promise.race([Promise.all(all), timeout]).then(done, done)
  }

  // Ошибки загрузки файлов не всплывают — ловим на погружении.
  function onError(e) {
    var el = e && e.target
    if (!el || el === window || !el.tagName) return
    var tag = el.tagName.toUpperCase()
    var url = tag === 'SCRIPT' ? el.src : tag === 'LINK' ? el.href : ''
    if (!url || !/\/assets\/[^/?#]+\.(?:js|css)(?:[?#]|$)/.test(url)) return
    heal(url)
  }
  api.onError = onError // тестам — снять подписку
  window.addEventListener('error', onError, true)
})()
