/* ==========================================================================
   C2. 작업대 (Workbench) — Interactive Static Prototype
   Uses window.MUNGS (../shared/data.js + ../shared/calc.js) exclusively.
   ========================================================================== */
(function () {
  'use strict'

  var M = window.MUNGS
  var D = M.data
  var FMT = M.fmt

  var READY_PAGES = ['home', 'calendar', 'stock', 'shopping', 'production', 'recipes', 'consult', 'system']

  var ICONS = {
    today: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><rect x="3" y="4" width="18" height="17"/><path d="M3 9h18M8 2v4M16 2v4M8 14h4"/></svg>',
    class: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><path d="M4 5h16v14H4zM9 5v14M13 10h4M13 14h4"/></svg>',
    customer: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17.5" cy="9.5" r="2.5"/><path d="M16 14.5c2.5.4 5 2.3 5 5.5"/></svg>',
    material: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
    make: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><path d="M4 19h16M6 15h12l-1-8H7l-1 8zM9 7V4h6v3"/></svg>',
    office: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    consult: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v3M8 21h8"/></svg>',
    system: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    panel: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16"/><path d="M15 4v16"/></svg>',
    more: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    back: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>'
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function isMobile() {
    return window.matchMedia('(max-width: 900px)').matches
  }

  function nowTimeLabel() {
    var d = new Date()
    var hh = String(d.getHours()).padStart(2, '0')
    var mm = String(d.getMinutes()).padStart(2, '0')
    var ss = String(d.getSeconds()).padStart(2, '0')
    return hh + ':' + mm + ':' + ss
  }

  function findNavMeta(pageId) {
    if (pageId === 'system') return { group: { id: 'office', label: '디자인' }, item: { id: 'system', label: '구성 요소 견본', ready: true } }
    for (var i = 0; i < M.nav.length; i++) {
      var g = M.nav[i]
      for (var j = 0; j < g.items.length; j++) {
        if (g.items[j].id === pageId) return { group: g, item: g.items[j] }
      }
    }
    return { group: M.nav[0], item: M.nav[0].items[0] }
  }

  // Application in-memory state (resets on reload)
  var state = {
    role: 'owner', // 'owner' | 'staff'
    page: 'home',
    railGroup: 'today',
    subnavOpen: true,
    inspectorOpen: !isMobile(),
    mobileDrawerOpen: false,
    lastSaved: '초기 데이터 로드됨',

    // Selection per view
    homeSelected: { kind: 'booking', id: 'b12' },
    calendarDate: D.today,

    // Stock view state
    stockFrom: D.today,
    stockTo: M.addDays(D.today, 5),
    stockCat: 'all',
    stockStatus: 'all',
    stockSort: { col: 'status', dir: 'asc' },
    stockSelectedId: 'i06',
    stockEditError: '',

    // Shopping view state
    shopFrom: D.today,
    shopTo: M.addDays(D.today, 2),
    shopSelectedId: null,
    shopChecked: {},
    shopSort: { col: 'supplier', dir: 'asc' },

    // Production view state
    prodRunId: 'run12',
    prodSelected: { kind: 'product', id: 'p1' },
    prodSort: { col: 'shortage', dir: 'desc' },

    // Recipes view state
    recipeId: 'r1',
    recipeAddCat: 'meat',
    recipeAddIng: 'i01',
    recipeAddGrams: '100',
    recipeAddError: '',
    recipeSort: { col: 'grams', dir: 'desc' },

    // Consult view state
    consultBookingId: D.consult.bookingId,
    consultDrafts: { b12: D.consult.draft },
    recording: false,
    recordingSec: 0,
    recordingTimer: null,

    // Calendar note error
    calNoteError: '',

    // Command palette
    paletteOpen: false,
    paletteQuery: '',
    paletteIdx: 0
  }

  // Keyboard navigable row registry for current view
  var currentRowList = []

  function isOwner() {
    return state.role === 'owner'
  }

  function showToast(msg, tone) {
    var root = document.getElementById('toast-root')
    if (!root) return
    var el = document.createElement('div')
    el.className = 'wb-toast' + (tone ? ' ' + tone : '')
    el.textContent = msg
    root.appendChild(el)
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el)
    }, 2600)
  }

  function markSaved(label) {
    state.lastSaved = (label || '저장됨') + ' · ' + nowTimeLabel()
  }

  function visibleItems(group) {
    return group.items.filter(function (it) {
      return isOwner() || !it.ownerOnly
    })
  }

  function parseHash() {
    var h = (location.hash || '#home').replace(/^#/, '').trim()
    return h || 'home'
  }

  function navigate(pageId, opts) {
    var meta = findNavMeta(pageId)
    if (meta.item.ownerOnly && !isOwner()) {
      showToast('직원 권한에서는 접근할 수 없는 화면입니다.', 'warn')
      pageId = 'home'
      meta = findNavMeta('home')
    }
    state.page = pageId
    if (pageId !== 'system') state.railGroup = meta.group.id
    state.mobileDrawerOpen = false
    if (opts && opts.openInspector && isMobile()) {
      state.inspectorOpen = true
    } else if (isMobile() && !(opts && opts.keepInspector)) {
      state.inspectorOpen = false
    }
    if (location.hash !== '#' + pageId) {
      history.replaceState(null, '', '#' + pageId)
    }
    render()
  }

  // =========================================================================
  // Shared Helpers
  // =========================================================================
  function statusBadge(status, label) {
    var cls = status === 'short' ? 'short' : status === 'risk' ? 'risk' : status === 'ok' ? 'ok' : status === 'planned' ? 'info' : 'neutral'
    return '<span class="wb-sig ' + cls + '">' + esc(label) + '</span>'
  }

  function bookingStatusLabel(s) {
    return s === 'completed' ? '완료' : s === 'cancelled' ? '취소' : '예정'
  }

  function bookingStatusClass(s) {
    return s === 'completed' ? 'ok' : s === 'cancelled' ? 'neutral' : 'info'
  }

  function sortIndicator(sortObj, col) {
    if (sortObj.col !== col) return ''
    return '<span class="wb-sort-arrow">' + (sortObj.dir === 'asc' ? '▲' : '▼') + '</span>'
  }

  function toggleSort(sortObj, col) {
    if (sortObj.col === col) {
      sortObj.dir = sortObj.dir === 'asc' ? 'desc' : 'asc'
    } else {
      sortObj.col = col
      sortObj.dir = 'asc'
    }
    render()
  }

  function getActivePeriodLabel() {
    if (state.page === 'stock') return state.stockFrom + ' ~ ' + state.stockTo
    if (state.page === 'shopping') return state.shopFrom + ' ~ ' + state.shopTo
    if (state.page === 'calendar') return '2026-12 (' + state.calendarDate + ')'
    if (state.page === 'production') {
      var rp = M.runPreview(state.prodRunId)
      return rp.run.startDate + ' ~ ' + rp.run.endDate
    }
    return D.today + ' (' + M.weekday(D.today) + ')'
  }

  // =========================================================================
  // View Renderers: Each returns { mainHtml, inspectorHtml, inspectorTitle, toolbarExtra, rows }
  // =========================================================================

  // 1. HOME (#home)
  function renderHome() {
    var sum = M.todaySummary()
    var rows = []
    sum.bookings.forEach(function (v) { rows.push({ kind: 'booking', id: v.booking.id }) })
    sum.pastOpen.forEach(function (v) { rows.push({ kind: 'past', id: v.booking.id }) })
    sum.attention.forEach(function (a) { rows.push({ kind: 'stock', id: a.ingredient.id }) })
    sum.tasks.forEach(function (t) { rows.push({ kind: 'task', id: t.id }) })
    sum.unread.forEach(function (n) { rows.push({ kind: 'notif', id: n.id }) })

    // Ensure valid selection
    var selExists = rows.some(function (r) { return r.kind === state.homeSelected.kind && r.id === state.homeSelected.id })
    if (!selExists && rows.length) state.homeSelected = rows[0]

    var isSel = function (kind, id) {
      return state.homeSelected.kind === kind && state.homeSelected.id === id
    }

    var metrics = ''
      + '<div class="wb-metrics-strip">'
      + '<div class="wb-metric"><span class="wb-metric-label">오늘 수업</span><span class="wb-metric-val">' + sum.bookings.length + '건</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">어제 미완료</span><span class="wb-metric-val ' + (sum.pastOpen.length ? 'amber' : 'green') + '">' + sum.pastOpen.length + '건</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">기간 재고 부족 (+5일)</span><span class="wb-metric-val ' + (sum.stock.counts.short ? 'red' : 'green') + '">' + sum.stock.counts.short + ' / 예상 ' + sum.stock.counts.risk + '</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">다음 생산</span><span class="wb-metric-val">' + (sum.nextRun ? 'D-' + sum.nextRun.dDay : '-') + '</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">미확인 알림</span><span class="wb-metric-val ' + (sum.unread.length ? 'amber' : '') + '">' + sum.unread.length + '건</span></div>'
      + '</div>'

    var html = metrics + '<div class="wb-main-scroll">'

    // Today's bookings table
    html += '<div class="wb-sec-head"><span>오늘 수업 (' + FMT.date(sum.date) + ') · ' + sum.bookings.length + '건</span><button type="button" class="wb-btn sm" data-action="go" data-page="consult">수업 진행 열기</button></div>'
    html += '<table class="wb-table"><thead><tr><th>시간</th><th>강아지</th><th>보호자</th><th class="col-hide-m">메뉴</th><th class="col-hide-m">담당</th><th>상태</th></tr></thead><tbody>'
    sum.bookings.forEach(function (v) {
      var bk = v.booking
      var menuText = v.menus.map(function (m) { return m.recipe.name + ' ' + FMT.scale(m.scale) }).join(', ')
      html += '<tr class="wb-row' + (isSel('booking', bk.id) ? ' selected' : '') + '" data-home-sel="booking:' + bk.id + '">'
        + '<td class="mono">' + esc(bk.time) + '</td>'
        + '<td><strong>' + esc(v.dog.name) + '</strong> <span class="wb-pane-sub">(' + esc(v.dog.breed) + ')</span></td>'
        + '<td>' + esc(v.owner.name) + '</td>'
        + '<td class="col-hide-m">' + esc(menuText) + '</td>'
        + '<td class="col-hide-m">' + esc(bk.staff) + '</td>'
        + '<td>' + statusBadge(bookingStatusClass(bk.status), bookingStatusLabel(bk.status)) + '</td>'
        + '</tr>'
    })
    html += '</tbody></table>'

    // Past open classes (어제 미완료)
    if (sum.pastOpen.length) {
      html += '<div class="wb-sec-head"><span style="color:var(--signal-amber)">이전 미완료 수업 확인 필요 · ' + sum.pastOpen.length + '건</span><span>22시 완료 확인 대상</span></div>'
      html += '<table class="wb-table"><thead><tr><th>날짜·시간</th><th>강아지</th><th>보호자</th><th class="col-hide-m">메뉴</th><th>메모</th></tr></thead><tbody>'
      sum.pastOpen.forEach(function (v) {
        var bk = v.booking
        var menuText = v.menus.map(function (m) { return m.recipe.name }).join(', ')
        html += '<tr class="wb-row' + (isSel('past', bk.id) ? ' selected' : '') + '" data-home-sel="past:' + bk.id + '">'
          + '<td class="mono">' + FMT.md(bk.date) + ' ' + esc(bk.time) + '</td>'
          + '<td><strong>' + esc(v.dog.name) + '</strong></td>'
          + '<td>' + esc(v.owner.name) + '</td>'
          + '<td class="col-hide-m">' + esc(menuText) + '</td>'
          + '<td class="wrap">' + esc(bk.note || '완료 처리 대기') + '</td>'
          + '</tr>'
      })
      html += '</tbody></table>'
    }

    // Today's notes & Next production strip
    html += '<div class="wb-sec-head"><span>오늘 메모 · 다음 생산 일정</span><button type="button" class="wb-btn sm" data-action="go" data-page="calendar">캘린더</button></div>'
    html += '<table class="wb-table"><tbody>'
    sum.notes.forEach(function (n) {
      html += '<tr class="wb-row"><td class="mono" style="width:90px">오늘 메모</td><td class="wrap">' + esc(n.text) + '</td><td class="num" style="width:80px">' + esc(n.actor) + '</td></tr>'
    })
    if (sum.nextRun) {
      var nr = sum.nextRun
      var itemDesc = nr.items.map(function (it) { return it.product.name + ' ' + it.targetQuantity + '개(' + FMT.scale(it.scale) + ')' }).join(' · ')
      html += '<tr class="wb-row" data-action="go" data-page="production"><td class="mono"><span class="wb-sig risk">D-' + nr.dDay + '</span></td><td class="wrap"><strong>' + esc(nr.run.name) + '</strong> (' + FMT.md(nr.run.startDate) + '~' + FMT.md(nr.run.endDate) + ') — ' + esc(itemDesc) + '</td><td class="num">부족 ' + nr.shortCount + '종</td></tr>'
    }
    html += '</tbody></table>'

    // Stock attention (+5d)
    html += '<div class="wb-sec-head"><span>기간 재고 주의 (' + FMT.md(sum.stock.from) + '~' + FMT.md(sum.stock.to) + ') · 부족 ' + sum.stock.counts.short + ' / 예상 ' + sum.stock.counts.risk + '</span><button type="button" class="wb-btn sm" data-action="go" data-page="stock">재고 전체</button></div>'
    html += '<table class="wb-table"><thead><tr><th>재료</th><th class="col-hide-m">분류</th><th>상태</th><th class="num">재고</th><th class="num col-hide-m">입고예정</th><th class="num">필요량</th></tr></thead><tbody>'
    sum.attention.forEach(function (r) {
      html += '<tr class="wb-row' + (isSel('stock', r.ingredient.id) ? ' selected' : '') + '" data-home-sel="stock:' + r.ingredient.id + '">'
        + '<td><strong>' + esc(r.ingredient.name) + '</strong></td>'
        + '<td class="col-hide-m">' + esc(M.categoryLabel[r.ingredient.category]) + '</td>'
        + '<td>' + statusBadge(r.status, r.statusLabel) + '</td>'
        + '<td class="num">' + FMT.g(r.ingredient.stock) + '</td>'
        + '<td class="num col-hide-m">' + (r.ingredient.incoming ? '+' + FMT.g(r.ingredient.incoming) : '-') + '</td>'
        + '<td class="num ' + (r.status === 'short' ? 'wb-num-red' : 'wb-num-amber') + '">' + FMT.g(r.required) + '</td>'
        + '</tr>'
    })
    html += '</tbody></table>'

    // Tasks & Unread notifications
    html += '<div class="wb-sec-head"><span>할 일 (~' + FMT.md(M.addDays(sum.date, 2)) + ') · 읽지 않은 알림 (' + sum.unread.length + ')</span></div>'
    html += '<table class="wb-table"><thead><tr><th style="width:76px">구분</th><th>내용</th><th class="col-hide-m" style="width:88px">기한/시각</th><th style="width:76px">상태</th></tr></thead><tbody>'
    sum.tasks.forEach(function (t) {
      html += '<tr class="wb-row' + (isSel('task', t.id) ? ' selected' : '') + '" data-home-sel="task:' + t.id + '">'
        + '<td class="mono">할 일</td>'
        + '<td class="wrap">' + (t.done ? '<s style="color:var(--text-muted)">' + esc(t.title) + '</s>' : esc(t.title)) + ' <span class="wb-pane-sub">· ' + esc(t.assignee) + '</span></td>'
        + '<td class="mono col-hide-m">' + FMT.md(t.due) + '</td>'
        + '<td>' + statusBadge(t.done ? 'ok' : 'neutral', t.done ? '완료' : '진행') + '</td>'
        + '</tr>'
    })
    sum.unread.forEach(function (n) {
      html += '<tr class="wb-row' + (isSel('notif', n.id) ? ' selected' : '') + '" data-home-sel="notif:' + n.id + '">'
        + '<td class="mono">알림</td>'
        + '<td class="wrap"><strong>' + esc(n.title) + '</strong> — ' + esc(n.body) + '</td>'
        + '<td class="mono col-hide-m">' + esc(n.createdAt.slice(11, 16)) + '</td>'
        + '<td>' + statusBadge('risk', '안 읽음') + '</td>'
        + '</tr>'
    })
    html += '</tbody></table></div>'

    // Build Home Inspector
    var insTitle = '오늘 상세 검사창'
    var insHtml = ''
    var sel = state.homeSelected
    if (sel.kind === 'booking' || sel.kind === 'past') {
      var bk = D.bookings.filter(function (x) { return x.id === sel.id })[0]
      if (bk) {
        var bv = M.bookingsOn(bk.date).filter(function (x) { return x.booking.id === bk.id })[0]
        insTitle = '수업 · ' + bv.dog.name + ' (' + bv.owner.name + ')'
        insHtml += '<div class="wb-block">'
          + '<div class="wb-block-title"><span>예약 정보</span>' + statusBadge(bookingStatusClass(bk.status), bookingStatusLabel(bk.status)) + '</div>'
          + '<dl class="wb-kv">'
          + '<dt>일시</dt><dd class="mono">' + FMT.date(bk.date) + ' ' + esc(bk.time) + '</dd>'
          + '<dt>강아지</dt><dd>' + esc(bv.dog.name) + ' · ' + esc(bv.dog.breed) + ' (' + bv.dog.weight + 'kg)</dd>'
          + '<dt>보호자</dt><dd>' + esc(bv.owner.name) + ' · <span class="mono">' + esc(bv.owner.contact) + '</span></dd>'
          + '<dt>메뉴</dt><dd>' + esc(bv.menus.map(function (m) { return m.recipe.name + ' ' + FMT.scale(m.scale) }).join(', ')) + '</dd>'
          + '<dt>담당</dt><dd>' + esc(bk.staff) + '</dd>'
          + (isOwner() ? '<dt>수업료</dt><dd class="mono">' + FMT.won(bk.price) + '</dd>' : '')
          + '<dt>예약 메모</dt><dd>' + esc(bk.note || '-') + '</dd>'
          + '</dl>'
          + '</div>'
        if (bv.dog.allergies.length || bv.dog.medicalNote) {
          insHtml += '<div class="wb-block"><div class="wb-block-title">주의 사항</div>'
            + (bv.dog.allergies.length ? '<div><span class="wb-alert-tag">알레르기: ' + esc(bv.dog.allergies.join(', ')) + '</span></div>' : '')
            + (bv.dog.medicalNote ? '<div class="wb-help-msg">' + esc(bv.dog.medicalNote) + '</div>' : '')
            + (bv.dog.note ? '<div class="wb-help-msg">' + esc(bv.dog.note) + '</div>' : '')
            + '</div>'
        }
        insHtml += '<div class="wb-inline-row">'
          + '<button type="button" class="wb-btn primary" data-action="open-consult" data-id="' + bk.id + '">수업 진행으로 열기</button>'
          + (bk.status === 'planned' ? '<button type="button" class="wb-btn success" data-action="complete-booking" data-id="' + bk.id + '">완료 처리</button>' : '')
          + '</div>'
      }
    } else if (sel.kind === 'stock') {
      var stRow = sum.stock.rows.filter(function (x) { return x.ingredient.id === sel.id })[0]
      if (stRow) {
        insTitle = '재료 · ' + stRow.ingredient.name
        insHtml += renderStockInspectorBody(stRow, true)
      }
    } else if (sel.kind === 'task') {
      var task = D.tasks.filter(function (x) { return x.id === sel.id })[0]
      if (task) {
        insTitle = '할 일 상세'
        insHtml += '<div class="wb-block">'
          + '<div class="wb-block-title"><span>업무</span>' + statusBadge(task.done ? 'ok' : 'neutral', task.done ? '완료' : '진행') + '</div>'
          + '<strong>' + esc(task.title) + '</strong>'
          + '<dl class="wb-kv"><dt>담당</dt><dd>' + esc(task.assignee) + '</dd><dt>기한</dt><dd class="mono">' + FMT.date(task.due) + '</dd></dl>'
          + '</div>'
          + '<button type="button" class="wb-btn ' + (task.done ? '' : 'success') + '" data-action="toggle-task" data-id="' + task.id + '">' + (task.done ? '미완료로 되돌리기' : '완료 표시') + '</button>'
      }
    } else if (sel.kind === 'notif') {
      var nf = D.notifications.filter(function (x) { return x.id === sel.id })[0]
      if (nf) {
        insTitle = '알림 상세'
        insHtml += '<div class="wb-block">'
          + '<div class="wb-block-title"><span>' + esc(nf.kind) + '</span>' + statusBadge(nf.read ? 'neutral' : 'risk', nf.read ? '읽음' : '안 읽음') + '</div>'
          + '<strong>' + esc(nf.title) + '</strong>'
          + '<p style="margin:0;color:var(--text)">' + esc(nf.body) + '</p>'
          + '<div class="wb-help-msg mono">' + esc(nf.createdAt.replace('T', ' ').slice(0, 16)) + '</div>'
          + '</div>'
          + '<div class="wb-inline-row">'
          + '<button type="button" class="wb-btn primary" data-action="notif-go" data-id="' + nf.id + '" data-screen="' + esc(nf.screen) + '">관련 화면으로 이동</button>'
          + (!nf.read ? '<button type="button" class="wb-btn" data-action="notif-read" data-id="' + nf.id + '">읽음 처리</button>' : '')
          + '</div>'
      }
    }

    return { mainHtml: html, inspectorHtml: insHtml, inspectorTitle: insTitle, rows: rows }
  }

  // 2. CALENDAR (#calendar)
  function renderCalendar() {
    var cal = M.calendar(2026, 12)
    var allDays = []
    cal.weeks.forEach(function (w) { w.forEach(function (d) { allDays.push(d) }) })
    var selectedDay = allDays.filter(function (d) { return d.date === state.calendarDate })[0] || allDays.filter(function (d) { return d.isToday })[0]

    var html = '<div class="wb-pane-bar">'
      + '<div class="wb-pane-title-wrap"><h1 class="wb-pane-title">2026년 12월 캘린더</h1><span class="wb-pane-sub">날짜를 선택하면 오른쪽 검사창에서 상세·메모를 편집합니다.</span></div>'
      + '<div class="wb-inline-row"><button type="button" class="wb-btn sm" data-action="cal-today">오늘 (' + FMT.md(D.today) + ')</button></div>'
      + '</div>'
      + '<div class="wb-main-scroll"><div class="wb-cal-wrap">'
      + '<div class="wb-cal-head"><div class="wb-cal-wd sun">일</div><div class="wb-cal-wd">월</div><div class="wb-cal-wd">화</div><div class="wb-cal-wd">수</div><div class="wb-cal-wd">목</div><div class="wb-cal-wd">금</div><div class="wb-cal-wd sat">토</div></div>'
      + '<div class="wb-cal-grid">'

    allDays.forEach(function (d) {
      var cls = 'wb-cal-cell' + (d.inMonth ? '' : ' out-month') + (d.isToday ? ' is-today' : '') + (d.date === selectedDay.date ? ' is-selected' : '')
      html += '<button type="button" class="' + cls + '" data-cal-date="' + d.date + '">'
        + '<div class="wb-cal-day-row"><span class="wb-cal-daynum">' + d.day + '</span>'
        + (d.notes.length ? '<span class="wb-cal-note-pin">메모 ' + d.notes.length + '</span>' : '')
        + '</div>'
      d.runs.forEach(function (r) {
        html += '<div class="wb-cal-run">생산 · ' + esc(r.name) + '</div>'
      })
      d.bookings.slice(0, 2).forEach(function (bv) {
        html += '<div class="wb-cal-bk ' + bv.booking.status + '"><span class="mono">' + esc(bv.booking.time) + '</span> ' + esc(bv.dog.name) + '·' + esc(bv.owner.name) + '</div>'
      })
      if (d.bookings.length > 2) {
        html += '<div class="wb-cal-note-line mono">+' + (d.bookings.length - 2) + '건</div>'
      }
      if (d.notes.length && d.bookings.length < 2) {
        html += '<div class="wb-cal-note-line">' + esc(d.notes[0].text) + '</div>'
      }
      html += '</button>'
    })
    html += '</div></div></div>'

    // Inspector for selected date
    var insTitle = FMT.date(selectedDay.date) + ' 상세'
    var insHtml = ''
    if (selectedDay.runs.length) {
      insHtml += '<div class="wb-block"><div class="wb-block-title"><span>생산 기간</span><span class="wb-sig risk">겹침 주의</span></div>'
      selectedDay.runs.forEach(function (r) {
        insHtml += '<div><strong>' + esc(r.name) + '</strong> <span class="mono wb-help-msg">' + FMT.md(r.startDate) + '~' + FMT.md(r.endDate) + '</span></div>'
          + (r.note ? '<div class="wb-help-msg">' + esc(r.note) + '</div>' : '')
      })
      insHtml += '<button type="button" class="wb-btn sm" data-action="go" data-page="production">생산 화면 보기</button></div>'
    }

    insHtml += '<div class="wb-block"><div class="wb-block-title"><span>예약 목록</span><span class="mono">' + selectedDay.bookings.length + '건</span></div>'
    if (!selectedDay.bookings.length) {
      insHtml += '<div class="wb-help-msg">등록된 수업 예약이 없습니다.</div>'
    } else {
      selectedDay.bookings.forEach(function (bv) {
        var bk = bv.booking
        insHtml += '<div style="padding:6px 0;border-bottom:1px solid var(--line);display:flex;flex-direction:column;gap:3px">'
          + '<div class="wb-inline-row" style="justify-content:space-between">'
          + '<span><strong class="mono">' + esc(bk.time) + '</strong> ' + esc(bv.dog.name) + ' (' + esc(bv.owner.name) + ')</span>'
          + statusBadge(bookingStatusClass(bk.status), bookingStatusLabel(bk.status))
          + '</div>'
          + '<div class="wb-help-msg">' + esc(bv.menus.map(function (m) { return m.recipe.name + ' ' + FMT.scale(m.scale) }).join(', ')) + ' · 담당 ' + esc(bk.staff) + (isOwner() ? ' · ' + FMT.won(bk.price) : '') + '</div>'
          + (bk.note ? '<div class="wb-help-msg">메모: ' + esc(bk.note) + '</div>' : '')
          + '<div><button type="button" class="wb-btn sm" data-action="open-consult" data-id="' + bk.id + '">수업 진행</button></div>'
          + '</div>'
      })
    }
    insHtml += '</div>'

    // Day Notes + Add form
    insHtml += '<div class="wb-block"><div class="wb-block-title"><span>날짜 메모</span><span class="mono">' + selectedDay.notes.length + '건</span></div>'
    if (!selectedDay.notes.length) {
      insHtml += '<div class="wb-help-msg">등록된 날짜 메모가 없습니다.</div>'
    } else {
      selectedDay.notes.forEach(function (n) {
        insHtml += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:4px 0;border-bottom:1px solid var(--line)">'
          + '<div><div>' + esc(n.text) + '</div><div class="wb-help-msg">' + esc(n.actor) + '</div></div>'
          + '<button type="button" class="wb-btn sm ghost" data-action="del-daynote" data-id="' + n.id + '" title="삭제">삭제</button>'
          + '</div>'
      })
    }
    insHtml += '<form id="wb-daynote-form" class="wb-field" style="margin-top:4px">'
      + '<label class="wb-label" for="wb-daynote-input">새 날짜 메모 추가</label>'
      + '<input id="wb-daynote-input" class="wb-input' + (state.calNoteError ? ' is-error' : '') + '" type="text" placeholder="예: 택배 도착, 오븐 점검, 휴무" autocomplete="off">'
      + (state.calNoteError ? '<span class="wb-error-msg">' + esc(state.calNoteError) + '</span>' : '')
      + '<button type="submit" class="wb-btn primary">메모 저장 (Enter)</button>'
      + '</form></div>'

    return { mainHtml: html, inspectorHtml: insHtml, inspectorTitle: insTitle, rows: allDays.map(function (d) { return { kind: 'cal', id: d.date } }) }
  }

  // 3. STOCK (#stock)
  function renderStockInspectorBody(row, fromHome) {
    var ing = row.ingredient
    var html = '<div class="wb-block">'
      + '<div class="wb-block-title"><span>' + esc(M.categoryLabel[ing.category]) + ' · ' + esc(ing.storage) + '</span>' + statusBadge(row.status, row.statusLabel) + '</div>'
      + '<dl class="wb-kv">'
      + '<dt>현재 재고</dt><dd class="mono">' + FMT.g(ing.stock) + '</dd>'
      + '<dt>입고 예정</dt><dd class="mono">' + (ing.incoming ? '+' + FMT.g(ing.incoming) : '0g') + '</dd>'
      + '<dt>기간 필요량</dt><dd class="mono">' + FMT.g(row.required) + '</dd>'
      + '<dt>안전재고</dt><dd class="mono">' + FMT.g(ing.safety) + '</dd>'
      + '<dt>예상 잔여</dt><dd class="mono ' + (row.after < 0 ? 'wb-num-red' : row.after < ing.safety ? 'wb-num-amber' : 'wb-num-green') + '">' + FMT.g(row.after) + '</dd>'
      + '<dt>구매처</dt><dd>' + esc(ing.supplier) + '</dd>'
      + '<dt>포장 단위</dt><dd class="mono">' + FMT.g(ing.packGrams) + (isOwner() ? ' / ' + FMT.won(ing.packPrice) : '') + '</dd>'
      + '</dl>'
      + '</div>'
      + '<form id="wb-stock-edit-form" class="wb-block" data-ing-id="' + ing.id + '">'
      + '<div class="wb-block-title"><span>재고 수량 수정 (실사 반영)</span><span class="mono">Enter 저장</span></div>'
      + '<div class="wb-field">'
      + '<label class="wb-label" for="wb-stock-qty-input">새 재고 수량 (g)</label>'
      + '<input id="wb-stock-qty-input" class="wb-input mono' + (state.stockEditError ? ' is-error' : '') + '" type="number" min="0" step="10" value="' + ing.stock + '">'
      + (state.stockEditError ? '<span class="wb-error-msg">' + esc(state.stockEditError) + '</span>' : '<span class="wb-help-msg">0g 이상 정수 입력 · 저장 시 부족 상태 즉시 재계산</span>')
      + '</div>'
      + '<div class="wb-inline-row">'
      + '<button type="button" class="wb-btn sm" data-action="stock-bump" data-delta="-100">-100g</button>'
      + '<button type="button" class="wb-btn sm" data-action="stock-bump" data-delta="100">+100g</button>'
      + '<button type="button" class="wb-btn sm" data-action="stock-bump" data-delta="500">+500g</button>'
      + '<button type="submit" class="wb-btn primary" style="margin-left:auto">반영</button>'
      + '</div>'
      + '</form>'
    if (fromHome) {
      html += '<button type="button" class="wb-btn" data-action="jump-stock" data-id="' + ing.id + '">재고 화면에서 보기</button>'
    }
    return html
  }

  function renderStock() {
    var data = M.stockRows(state.stockFrom, state.stockTo)
    var filtered = data.rows.filter(function (r) {
      if (state.stockCat !== 'all' && r.ingredient.category !== state.stockCat) return false
      if (state.stockStatus !== 'all' && r.status !== state.stockStatus) return false
      return true
    })

    var orderMap = { short: 0, risk: 1, ok: 2 }
    var col = state.stockSort.col
    var mul = state.stockSort.dir === 'asc' ? 1 : -1
    filtered.sort(function (a, b) {
      var av, bv
      if (col === 'name') { av = a.ingredient.name; bv = b.ingredient.name; return av.localeCompare(bv, 'ko') * mul }
      if (col === 'stock') { av = a.ingredient.stock; bv = b.ingredient.stock }
      else if (col === 'incoming') { av = a.ingredient.incoming; bv = b.ingredient.incoming }
      else if (col === 'required') { av = a.required; bv = b.required }
      else if (col === 'safety') { av = a.ingredient.safety; bv = b.ingredient.safety }
      else if (col === 'after') { av = a.after; bv = b.after }
      else { av = orderMap[a.status]; bv = orderMap[b.status] }
      return (av - bv) * mul || a.ingredient.name.localeCompare(b.ingredient.name, 'ko')
    })

    var selRow = data.rows.filter(function (r) { return r.ingredient.id === state.stockSelectedId })[0] || filtered[0] || data.rows[0]
    if (selRow) state.stockSelectedId = selRow.ingredient.id

    var daySpan = Math.round((new Date(state.stockTo) - new Date(state.stockFrom)) / 864e5)

    var html = '<div class="wb-pane-bar">'
      + '<div class="wb-pane-title-wrap"><h1 class="wb-pane-title">재고 현황</h1><span class="wb-pane-sub mono">' + state.stockFrom + ' ~ ' + state.stockTo + '</span></div>'
      + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      + '<div class="wb-seg" role="group" aria-label="기간 프리셋">'
      + '<button type="button" data-stock-days="2" aria-pressed="' + (daySpan === 2) + '">+2일</button>'
      + '<button type="button" data-stock-days="5" aria-pressed="' + (daySpan === 5) + '">+5일</button>'
      + '<button type="button" data-stock-days="14" aria-pressed="' + (daySpan === 14) + '">+14일</button>'
      + '</div>'
      + '<input class="wb-input mono" style="width:124px;min-height:24px;padding:2px 6px" type="date" id="wb-stock-to" value="' + state.stockTo + '" aria-label="종료 날짜">'
      + '</div></div>'

    html += '<div class="wb-metrics-strip">'
      + '<div class="wb-metric"><span class="wb-metric-label">전체 재료</span><span class="wb-metric-val">' + data.rows.length + '종</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">부족</span><span class="wb-metric-val red">' + data.counts.short + '종</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">부족 예상</span><span class="wb-metric-val amber">' + data.counts.risk + '종</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">여유</span><span class="wb-metric-val green">' + data.counts.ok + '종</span></div>'
      + '</div>'

    // Filter bar (4 categories + status)
    html += '<div class="wb-pane-bar" style="background:#14171A">'
      + '<div class="wb-seg" role="group" aria-label="분류 필터">'
      + '<button type="button" data-stock-cat="all" aria-pressed="' + (state.stockCat === 'all') + '">전체</button>'
    M.categories.forEach(function (c) {
      html += '<button type="button" data-stock-cat="' + c.id + '" aria-pressed="' + (state.stockCat === c.id) + '">' + esc(c.label) + '</button>'
    })
    html += '</div>'
      + '<div class="wb-seg" role="group" aria-label="상태 필터">'
      + '<button type="button" data-stock-status="all" aria-pressed="' + (state.stockStatus === 'all') + '">전체</button>'
      + '<button type="button" data-stock-status="short" aria-pressed="' + (state.stockStatus === 'short') + '">부족</button>'
      + '<button type="button" data-stock-status="risk" aria-pressed="' + (state.stockStatus === 'risk') + '">예상</button>'
      + '<button type="button" data-stock-status="ok" aria-pressed="' + (state.stockStatus === 'ok') + '">여유</button>'
      + '</div></div>'

    html += '<div class="wb-main-scroll"><table class="wb-table"><thead><tr>'
      + '<th class="sortable" data-stock-sort="name">재료명' + sortIndicator(state.stockSort, 'name') + '</th>'
      + '<th class="col-hide-m">분류</th>'
      + '<th class="sortable" data-stock-sort="status">상태' + sortIndicator(state.stockSort, 'status') + '</th>'
      + '<th class="num sortable" data-stock-sort="stock">재고' + sortIndicator(state.stockSort, 'stock') + '</th>'
      + '<th class="num sortable col-hide-m" data-stock-sort="incoming">입고예정' + sortIndicator(state.stockSort, 'incoming') + '</th>'
      + '<th class="num sortable" data-stock-sort="required">필요량' + sortIndicator(state.stockSort, 'required') + '</th>'
      + '<th class="num sortable col-hide-m" data-stock-sort="safety">안전재고' + sortIndicator(state.stockSort, 'safety') + '</th>'
      + '<th class="num sortable col-hide-m" data-stock-sort="after">예상잔여' + sortIndicator(state.stockSort, 'after') + '</th>'
      + '</tr></thead><tbody>'

    if (!filtered.length) {
      html += '<tr><td colspan="8"><div class="wb-empty"><div class="wb-empty-title">조건에 맞는 재료가 없습니다</div><span>분류 또는 상태 필터를 초기화해 주세요.</span></div></td></tr>'
    } else {
      filtered.forEach(function (r) {
        var i = r.ingredient
        var afterCls = r.after < 0 ? 'wb-num-red' : r.after < i.safety ? 'wb-num-amber' : 'wb-num-green'
        html += '<tr class="wb-row' + (i.id === state.stockSelectedId ? ' selected' : '') + '" data-stock-sel="' + i.id + '">'
          + '<td><strong>' + esc(i.name) + '</strong></td>'
          + '<td class="col-hide-m" style="color:var(--text-muted)">' + esc(M.categoryLabel[i.category]) + '</td>'
          + '<td>' + statusBadge(r.status, r.statusLabel) + '</td>'
          + '<td class="num">' + FMT.g(i.stock) + '</td>'
          + '<td class="num col-hide-m">' + (i.incoming ? '+' + FMT.g(i.incoming) : '-') + '</td>'
          + '<td class="num">' + FMT.g(r.required) + '</td>'
          + '<td class="num col-hide-m">' + FMT.g(i.safety) + '</td>'
          + '<td class="num col-hide-m ' + afterCls + '">' + FMT.g(r.after) + '</td>'
          + '</tr>'
      })
    }
    html += '</tbody></table></div>'

    var insTitle = selRow ? '재료 · ' + selRow.ingredient.name : '재료 상세'
    var insHtml = selRow ? renderStockInspectorBody(selRow, false) : '<div class="wb-empty">재료를 선택하세요.</div>'

    return {
      mainHtml: html,
      inspectorHtml: insHtml,
      inspectorTitle: insTitle,
      rows: filtered.map(function (r) { return { kind: 'stock', id: r.ingredient.id } })
    }
  }

  // 4. SHOPPING (#shopping)
  function renderShopping() {
    var data = M.shopping(state.shopFrom, state.shopTo)
    var daySpan = Math.round((new Date(state.shopTo) - new Date(state.shopFrom)) / 864e5)

    if (!state.shopSelectedId || !data.rows.some(function (r) { return r.ingredient.id === state.shopSelectedId })) {
      state.shopSelectedId = data.rows.length ? data.rows[0].ingredient.id : null
    }

    var checkedRows = data.rows.filter(function (r) { return !!state.shopChecked[r.ingredient.id] })
    var checkedPacks = checkedRows.reduce(function (s, x) { return s + x.packs }, 0)
    var checkedAmount = checkedRows.reduce(function (s, x) { return s + x.amount }, 0)

    var html = '<div class="wb-pane-bar">'
      + '<div class="wb-pane-title-wrap"><h1 class="wb-pane-title">장보기 목록</h1><span class="wb-pane-sub mono">' + state.shopFrom + ' ~ ' + state.shopTo + '</span></div>'
      + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      + '<div class="wb-seg" role="group" aria-label="장보기 기간">'
      + '<button type="button" data-shop-days="2" aria-pressed="' + (daySpan === 2) + '">+2일(기본)</button>'
      + '<button type="button" data-shop-days="5" aria-pressed="' + (daySpan === 5) + '">+5일</button>'
      + '<button type="button" data-shop-days="14" aria-pressed="' + (daySpan === 14) + '">+14일</button>'
      + '</div>'
      + '<button type="button" class="wb-btn sm" data-action="shop-check-all">전체 체크</button>'
      + '</div></div>'

    html += '<div class="wb-metrics-strip">'
      + '<div class="wb-metric"><span class="wb-metric-label">구매 대상</span><span class="wb-metric-val">' + data.rows.length + '종</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">구매처</span><span class="wb-metric-val">' + data.bySupplier.length + '곳</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">장바구니 체크</span><span class="wb-metric-val green">' + checkedRows.length + '종 / ' + checkedPacks + '팩</span></div>'
      + (isOwner() ? '<div class="wb-metric"><span class="wb-metric-label">예상 합계</span><span class="wb-metric-val">' + FMT.won(data.amount) + '</span></div>' : '')
      + '</div>'

    html += '<div class="wb-main-scroll">'
    if (!data.rows.length) {
      html += '<div class="wb-empty"><div class="wb-empty-title">구매가 필요한 재료가 없습니다</div><span>선택한 기간(' + state.shopFrom + ' ~ ' + state.shopTo + ')의 모든 재료가 여유 상태입니다.</span></div>'
    } else {
      html += '<table class="wb-table"><thead><tr><th style="width:32px">담기</th><th>재료</th><th>상태</th><th class="num col-hide-m">부족·필요</th><th class="num">팩 수</th><th class="num col-hide-m">총 중량</th>'
        + (isOwner() ? '<th class="num">예상 금액</th>' : '')
        + '</tr></thead><tbody>'
      data.bySupplier.forEach(function (sup) {
        html += '<tr class="wb-group-row"><td colspan="' + (isOwner() ? 7 : 6) + '">' + esc(sup.supplier) + ' · ' + sup.rows.length + '품목' + (isOwner() ? ' · 소계 ' + FMT.won(sup.amount) : '') + '</td></tr>'
        sup.rows.forEach(function (r) {
          var id = r.ingredient.id
          var checked = !!state.shopChecked[id]
          html += '<tr class="wb-row' + (id === state.shopSelectedId ? ' selected' : '') + '" data-shop-sel="' + id + '">'
            + '<td><input type="checkbox" data-shop-chk="' + id + '" ' + (checked ? 'checked' : '') + ' aria-label="' + esc(r.ingredient.name) + ' 장바구니 체크"></td>'
            + '<td><strong>' + esc(r.ingredient.name) + '</strong></td>'
            + '<td>' + statusBadge(r.status, r.statusLabel) + '</td>'
            + '<td class="num col-hide-m">' + FMT.g(r.need) + '</td>'
            + '<td class="num">' + r.packs + '팩</td>'
            + '<td class="num col-hide-m">' + FMT.g(r.grams) + '</td>'
            + (isOwner() ? '<td class="num">' + FMT.won(r.amount) + '</td>' : '')
            + '</tr>'
        })
      })
      html += '</tbody></table>'
    }
    html += '</div>'

    var selRow = data.rows.filter(function (r) { return r.ingredient.id === state.shopSelectedId })[0]
    var insTitle = '장바구니 준비'
    var insHtml = '<div class="wb-block">'
      + '<div class="wb-block-title"><span>체크 요약</span><span class="wb-sig info">실제 결제 없음</span></div>'
      + '<dl class="wb-kv">'
      + '<dt>체크 품목</dt><dd class="mono">' + checkedRows.length + ' / ' + data.rows.length + '종</dd>'
      + '<dt>총 팩 수</dt><dd class="mono">' + checkedPacks + '팩</dd>'
      + (isOwner() ? '<dt>체크 금액</dt><dd class="mono">' + FMT.won(checkedAmount) + '</dd>' : '')
      + '</dl>'
      + '<button type="button" class="wb-btn primary" data-action="shop-prepare" ' + (!checkedRows.length ? 'disabled' : '') + '>장바구니 담기 준비 완료</button>'
      + '<span class="wb-help-msg">실제 외부 주문·결제는 수행하지 않으며, 구매처별 장보기 체크 상태로만 저장합니다.</span>'
      + '</div>'

    if (selRow) {
      insTitle = '장보기 · ' + selRow.ingredient.name
      insHtml += '<div class="wb-block">'
        + '<div class="wb-block-title"><span>선택 품목 상세</span>' + statusBadge(selRow.status, selRow.statusLabel) + '</div>'
        + '<dl class="wb-kv">'
        + '<dt>구매처</dt><dd>' + esc(selRow.ingredient.supplier) + '</dd>'
        + '<dt>기간 필요</dt><dd class="mono">' + FMT.g(selRow.required) + '</dd>'
        + '<dt>부족분(안전포함)</dt><dd class="mono">' + FMT.g(selRow.need) + '</dd>'
        + '<dt>포장 단위</dt><dd class="mono">' + FMT.g(selRow.ingredient.packGrams) + (isOwner() ? ' · ' + FMT.won(selRow.ingredient.packPrice) : '') + '</dd>'
        + '<dt>권장 구매</dt><dd class="mono">' + selRow.packs + '팩 (' + FMT.g(selRow.grams) + ')</dd>'
        + (isOwner() ? '<dt>예상 금액</dt><dd class="mono">' + FMT.won(selRow.amount) + '</dd>' : '')
        + '</dl></div>'
    }

    return {
      mainHtml: html,
      inspectorHtml: insHtml,
      inspectorTitle: insTitle,
      rows: data.rows.map(function (r) { return { kind: 'shop', id: r.ingredient.id } })
    }
  }

  // 5. PRODUCTION (#production)
  function renderProduction() {
    var pv = M.runPreview(state.prodRunId)
    var rows = []
    pv.items.forEach(function (it) { rows.push({ kind: 'product', id: it.product.id }) })
    pv.needs.forEach(function (n) { rows.push({ kind: 'need', id: n.ingredient.id }) })

    var html = '<div class="wb-pane-bar">'
      + '<div class="wb-pane-title-wrap"><h1 class="wb-pane-title">' + esc(pv.run.name) + '</h1><span class="wb-pane-sub mono">' + pv.run.startDate + ' ~ ' + pv.run.endDate + ' (' + pv.days + '일 · D-' + pv.dDay + ')</span></div>'
      + '<div class="wb-inline-row"><button type="button" class="wb-btn sm" data-action="prod-to-shop">기간 장보기 열기</button></div>'
      + '</div>'

    html += '<div class="wb-metrics-strip">'
      + '<div class="wb-metric"><span class="wb-metric-label">생산 일정</span><span class="wb-metric-val">D-' + pv.dDay + '</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">부족 재료</span><span class="wb-metric-val ' + (pv.shortCount ? 'red' : 'green') + '">' + pv.shortCount + '종</span></div>'
      + (isOwner() ? '<div class="wb-metric"><span class="wb-metric-label">예상 재료 원가</span><span class="wb-metric-val">' + FMT.won(pv.cost) + '</span></div>' : '')
      + (isOwner() ? '<div class="wb-metric"><span class="wb-metric-label">예상 매출</span><span class="wb-metric-val green">' + FMT.won(pv.amount) + '</span></div>' : '')
      + '</div>'

    html += '<div class="wb-main-scroll">'
    html += '<div class="wb-sec-head"><span>제품 목표 수량 · 배수 산출 (목표 수량 변경 시 즉시 재계산)</span><span>' + esc(pv.run.note || '') + '</span></div>'
    html += '<table class="wb-table"><thead><tr><th>판매 제품</th><th class="num">목표 수량</th><th class="num col-hide-m">정확 배수</th><th class="num">적용 배수</th><th class="num">예상 수량</th><th class="num col-hide-m">남는 수량</th>'
      + (isOwner() ? '<th class="num col-hide-m">예상 매출</th>' : '')
      + '</tr></thead><tbody>'
    pv.items.forEach(function (it) {
      var sel = state.prodSelected.kind === 'product' && state.prodSelected.id === it.product.id
      html += '<tr class="wb-row' + (sel ? ' selected' : '') + '" data-prod-sel="product:' + it.product.id + '">'
        + '<td><strong>' + esc(it.product.name) + '</strong> <span class="wb-pane-sub">(1배 ' + it.unitsPerBatch + '개)</span></td>'
        + '<td class="num"><input class="wb-input mono" style="width:74px;min-height:22px;padding:1px 6px" type="number" min="1" step="1" data-prod-qty="' + it.product.id + '" value="' + it.targetQuantity + '" aria-label="' + esc(it.product.name) + ' 목표 수량"></td>'
        + '<td class="num col-hide-m">' + it.exactScale + '배</td>'
        + '<td class="num"><strong>' + FMT.scale(it.scale) + '</strong></td>'
        + '<td class="num">' + it.expectedQuantity + '개</td>'
        + '<td class="num col-hide-m">' + (it.surplus > 0 ? '+' + it.surplus + '개' : '0개') + '</td>'
        + (isOwner() ? '<td class="num col-hide-m">' + FMT.won(it.amount) + '</td>' : '')
        + '</tr>'
    })
    html += '</tbody></table>'

    // Grouped ingredient requirements
    html += '<div class="wb-sec-head"><span>분류별 재료 필요량 · 앞선 일정 예약분 포함</span><span class="mono">' + pv.needs.length + '종</span></div>'
    html += '<table class="wb-table"><thead><tr><th>재료</th><th class="num">생산 필요</th><th class="num col-hide-m">앞선 예약</th><th class="num">보유</th><th class="num col-hide-m">입고예정</th><th class="num">부족량</th>'
      + (isOwner() ? '<th class="num col-hide-m">원가</th>' : '')
      + '</tr></thead><tbody>'

    pv.groups.forEach(function (g) {
      html += '<tr class="wb-group-row"><td colspan="' + (isOwner() ? 7 : 6) + '">' + esc(g.category.label) + ' · ' + g.rows.length + '종</td></tr>'
      g.rows.forEach(function (n) {
        var sel = state.prodSelected.kind === 'need' && state.prodSelected.id === n.ingredient.id
        html += '<tr class="wb-row' + (sel ? ' selected' : '') + '" data-prod-sel="need:' + n.ingredient.id + '">'
          + '<td><strong>' + esc(n.ingredient.name) + '</strong></td>'
          + '<td class="num">' + FMT.g(n.required) + '</td>'
          + '<td class="num col-hide-m">' + (n.reservedBefore ? FMT.g(n.reservedBefore) : '-') + '</td>'
          + '<td class="num">' + FMT.g(n.stock) + '</td>'
          + '<td class="num col-hide-m">' + (n.incoming ? '+' + FMT.g(n.incoming) : '-') + '</td>'
          + '<td class="num ' + (n.shortage > 0 ? 'wb-num-red' : 'wb-num-green') + '">' + (n.shortage > 0 ? '-' + FMT.g(n.shortage) : '충분') + '</td>'
          + (isOwner() ? '<td class="num col-hide-m">' + FMT.won(n.cost) + '</td>' : '')
          + '</tr>'
      })
    })
    html += '</tbody></table></div>'

    // Inspector
    var insTitle = '생산 상세'
    var insHtml = ''
    if (state.prodSelected.kind === 'product') {
      var pItem = pv.items.filter(function (x) { return x.product.id === state.prodSelected.id })[0] || pv.items[0]
      insTitle = '제품 · ' + pItem.product.name
      insHtml += '<div class="wb-block">'
        + '<div class="wb-block-title"><span>배수 계산 상세</span><span class="mono">1배 = ' + pItem.unitsPerBatch + '개</span></div>'
        + '<dl class="wb-kv">'
        + '<dt>레시피</dt><dd>' + esc(pItem.recipe.name) + ' (v' + pItem.recipe.version + ')</dd>'
        + '<dt>목표 수량</dt><dd class="mono">' + pItem.targetQuantity + '개</dd>'
        + '<dt>정확 배수</dt><dd class="mono">' + pItem.exactScale + '배</dd>'
        + '<dt>적용 배수</dt><dd class="mono"><strong>' + FMT.scale(pItem.scale) + '</strong> → ' + pItem.expectedQuantity + '개</dd>'
        + '<dt>남는 수량</dt><dd class="mono">' + pItem.surplus + '개</dd>'
        + (isOwner() ? '<dt>재료 원가</dt><dd class="mono">' + FMT.won(pItem.cost) + '</dd><dt>예상 매출</dt><dd class="mono">' + FMT.won(pItem.amount) + '</dd>' : '')
        + '</dl>'
        + '<div class="wb-label">배수 제안 바로 적용</div>'
        + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      pItem.suggestions.forEach(function (sg) {
        insHtml += '<button type="button" class="wb-btn sm' + (sg.scale === pItem.scale ? ' active' : '') + '" data-prod-apply="' + pItem.product.id + ':' + sg.quantity + '">' + FMT.scale(sg.scale) + ' (' + sg.quantity + '개)</button>'
      })
      insHtml += '</div></div>'
    } else {
      var nItem = pv.needs.filter(function (x) { return x.ingredient.id === state.prodSelected.id })[0]
      if (nItem) {
        insTitle = '재료 · ' + nItem.ingredient.name
        insHtml += '<div class="wb-block">'
          + '<div class="wb-block-title"><span>' + esc(M.categoryLabel[nItem.category]) + '</span>' + statusBadge(nItem.shortage > 0 ? 'short' : 'ok', nItem.shortage > 0 ? '부족' : '충분') + '</div>'
          + '<dl class="wb-kv">'
          + '<dt>생산 필요량</dt><dd class="mono">' + FMT.g(nItem.required) + '</dd>'
          + '<dt>앞선 예약분</dt><dd class="mono">' + FMT.g(nItem.reservedBefore) + '</dd>'
          + '<dt>현재 재고</dt><dd class="mono">' + FMT.g(nItem.stock) + '</dd>'
          + '<dt>입고 예정</dt><dd class="mono">' + FMT.g(nItem.incoming) + '</dd>'
          + '<dt>부족량</dt><dd class="mono ' + (nItem.shortage > 0 ? 'wb-num-red' : 'wb-num-green') + '">' + FMT.g(nItem.shortage) + '</dd>'
          + (isOwner() ? '<dt>필요 원가</dt><dd class="mono">' + FMT.won(nItem.cost) + '</dd>' : '')
          + '</dl>'
          + '<button type="button" class="wb-btn sm" data-action="jump-stock" data-id="' + nItem.ingredient.id + '">재고 화면에서 조정</button>'
          + '</div>'
      }
    }

    if (isOwner()) {
      insHtml += '<div class="wb-block"><div class="wb-block-title"><span>기간 수익 요약</span><span class="mono">가상 기준</span></div>'
        + '<dl class="wb-kv">'
        + '<dt>총 재료 원가</dt><dd class="mono">' + FMT.won(pv.cost) + '</dd>'
        + '<dt>예상 매출</dt><dd class="mono">' + FMT.won(pv.amount) + '</dd>'
        + '<dt>예상 이익률</dt><dd class="mono wb-num-green">' + (pv.amount ? FMT.pct((pv.amount - pv.cost) / pv.amount) : '-') + '</dd>'
        + '</dl></div>'
    }

    return { mainHtml: html, inspectorHtml: insHtml, inspectorTitle: insTitle, rows: rows }
  }

  // 6. RECIPES (#recipes)
  function renderRecipes() {
    var det = M.recipeDetail(state.recipeId)
    var html = '<div class="wb-pane-bar">'
      + '<div class="wb-pane-title-wrap"><h1 class="wb-pane-title">레시피 · ' + esc(det.recipe.name) + '</h1><span class="wb-pane-sub mono">v' + det.recipe.version + ' · 완성 ' + FMT.g(det.recipe.yield) + '</span></div>'
      + '<div class="wb-seg" role="group" aria-label="레시피 선택">'
    D.recipes.forEach(function (r) {
      html += '<button type="button" data-rec-sel="' + r.id + '" aria-pressed="' + (r.id === state.recipeId) + '">' + esc(r.name) + '</button>'
    })
    html += '</div></div>'

    html += '<div class="wb-metrics-strip">'
      + '<div class="wb-metric"><span class="wb-metric-label">배합 총 중량 (1배)</span><span class="wb-metric-val">' + FMT.g(det.total) + '</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">완성 중량</span><span class="wb-metric-val">' + FMT.g(det.recipe.yield) + '</span></div>'
      + '<div class="wb-metric"><span class="wb-metric-label">재료 수</span><span class="wb-metric-val">' + det.recipe.parts.length + '종</span></div>'
      + (isOwner() ? '<div class="wb-metric"><span class="wb-metric-label">1배 원가</span><span class="wb-metric-val">' + FMT.won(det.cost) + '</span></div>' : '')
      + '</div>'

    html += '<div class="wb-main-scroll">'
    html += '<div class="wb-sec-head"><span>분류별 배합 재료 (1배 기준)</span><span>사용 제품: ' + (det.usedBy.length ? det.usedBy.map(function (p) { return p.name }).join(', ') : '수업 전용') + '</span></div>'
    html += '<table class="wb-table"><thead><tr><th>재료</th><th class="col-hide-m">보관</th><th class="num">중량 (g)</th><th class="num col-hide-m">비중</th>'
      + (isOwner() ? '<th class="num">재료 원가</th>' : '')
      + '<th style="width:52px"></th></tr></thead><tbody>'
    det.groups.forEach(function (g) {
      html += '<tr class="wb-group-row"><td colspan="' + (isOwner() ? 6 : 5) + '">' + esc(g.category.label) + ' · ' + g.rows.length + '종</td></tr>'
      g.rows.forEach(function (row) {
        html += '<tr class="wb-row">'
          + '<td><strong>' + esc(row.ingredient.name) + '</strong></td>'
          + '<td class="col-hide-m" style="color:var(--text-muted)">' + esc(row.ingredient.storage) + '</td>'
          + '<td class="num">' + FMT.g(row.grams) + '</td>'
          + '<td class="num col-hide-m">' + (det.total ? FMT.pct(row.grams / det.total) : '-') + '</td>'
          + (isOwner() ? '<td class="num">' + FMT.won(row.cost) + '</td>' : '')
          + '<td class="num"><button type="button" class="wb-btn sm ghost" data-rec-del="' + row.ingredient.id + '">제거</button></td>'
          + '</tr>'
      })
    })
    html += '</tbody></table>'

    html += '<div class="wb-sec-head"><span>조리 방법</span><span class="mono">v' + det.recipe.version + '</span></div>'
      + '<div style="padding:12px;line-height:1.6;color:var(--text)">' + esc(det.recipe.method) + '</div>'
      + '</div>'

    // Inspector: 2-step category -> ingredient selector + add form
    var catIngs = D.ingredients.filter(function (i) { return i.category === state.recipeAddCat })
    if (!catIngs.some(function (i) { return i.id === state.recipeAddIng })) {
      state.recipeAddIng = catIngs.length ? catIngs[0].id : ''
    }

    var insTitle = '재료 추가 · 2단계 선택'
    var insHtml = '<form id="wb-rec-add-form" class="wb-block">'
      + '<div class="wb-block-title"><span>1) 분류 선택 → 2) 재료 선택</span><span class="mono">즉시 반영</span></div>'
      + '<div class="wb-field">'
      + '<label class="wb-label" for="wb-rec-cat">1단계: 재료 분류</label>'
      + '<select id="wb-rec-cat" class="wb-select">'
    M.categories.forEach(function (c) {
      insHtml += '<option value="' + c.id + '"' + (c.id === state.recipeAddCat ? ' selected' : '') + '>' + esc(c.label) + '</option>'
    })
    insHtml += '</select></div>'
      + '<div class="wb-field">'
      + '<label class="wb-label" for="wb-rec-ing">2단계: 재료 선택 (' + esc(M.categoryLabel[state.recipeAddCat]) + ' ' + catIngs.length + '종)</label>'
      + '<select id="wb-rec-ing" class="wb-select">'
    catIngs.forEach(function (i) {
      insHtml += '<option value="' + i.id + '"' + (i.id === state.recipeAddIng ? ' selected' : '') + '>' + esc(i.name) + ' (' + esc(i.storage) + ')</option>'
    })
    insHtml += '</select></div>'
      + '<div class="wb-field">'
      + '<label class="wb-label" for="wb-rec-grams">중량 (g)</label>'
      + '<input id="wb-rec-grams" class="wb-input mono' + (state.recipeAddError ? ' is-error' : '') + '" type="number" min="1" step="5" value="' + esc(state.recipeAddGrams) + '">'
      + (state.recipeAddError ? '<span class="wb-error-msg">' + esc(state.recipeAddError) + '</span>' : '<span class="wb-help-msg">이미 포함된 재료면 중량을 합산합니다.</span>')
      + '</div>'
      + '<button type="submit" class="wb-btn primary">레시피에 재료 추가</button>'
      + '</form>'

    insHtml += '<div class="wb-block"><div class="wb-block-title"><span>연결 판매 제품</span><span class="mono">' + det.usedBy.length + '개</span></div>'
    if (!det.usedBy.length) {
      insHtml += '<div class="wb-help-msg">연결된 판매 제품이 없습니다 (수업 전용 레시피).</div>'
    } else {
      det.usedBy.forEach(function (p) {
        insHtml += '<dl class="wb-kv"><dt>제품명</dt><dd>' + esc(p.name) + '</dd><dt>1배 수량</dt><dd class="mono">' + p.unitsPerBatch + '개</dd>' + (isOwner() ? '<dt>판매가</dt><dd class="mono">' + FMT.won(p.price) + '</dd>' : '') + '</dl>'
      })
    }
    insHtml += '</div>'

    return {
      mainHtml: html,
      inspectorHtml: insHtml,
      inspectorTitle: insTitle,
      rows: D.recipes.map(function (r) { return { kind: 'recipe', id: r.id } })
    }
  }

  // 7. CONSULT (#consult) — Wide 3-pane workspace
  function renderConsult() {
    var cv = M.consultView()
    var bk = D.bookings.filter(function (x) { return x.id === state.consultBookingId })[0] || cv.view.booking
    var bv = M.bookingsOn(bk.date).filter(function (x) { return x.booking.id === bk.id })[0] || cv.view
    var rec = M.recipeDetail(bk.menus[0].recipeId)
    var ageYears = Math.floor((new Date(D.today) - new Date(bv.dog.birthDate)) / (365.25 * 864e5))
    var draft = state.consultDrafts[bk.id] != null ? state.consultDrafts[bk.id] : (bk.id === D.consult.bookingId ? D.consult.draft : '')
    var isDefaultDog = bk.id === D.consult.bookingId

    var html = '<div class="wb-rec-bar">'
      + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      + '<strong style="font-size:15px">' + esc(bv.dog.name) + '</strong>'
      + '<span class="wb-pane-sub">' + esc(bv.dog.breed) + ' · ' + ageYears + '세 · ' + bv.dog.weight + 'kg (목표 ' + bv.dog.targetWeight + 'kg) · 보호자 ' + esc(bv.owner.name) + '</span>'
      + statusBadge(bookingStatusClass(bk.status), bookingStatusLabel(bk.status))
      + '</div>'
      + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      + '<span class="wb-rec-timer' + (state.recording ? ' active' : '') + '"><span class="wb-status-dot' + (state.recording ? ' rec' : '') + '"></span>' + (state.recording ? '녹음 중 ' + FMT.duration(state.recordingSec) : '녹음 대기') + '</span>'
      + '<button type="button" class="wb-btn ' + (state.recording ? 'danger' : '') + '" data-action="toggle-rec">' + (state.recording ? '녹음 중지 · 저장' : '녹음 켜기') + '</button>'
      + '<button type="button" class="wb-btn primary" data-action="save-consult">메모 저장</button>'
      + '<button type="button" class="wb-btn success" data-action="complete-consult">' + (bk.status === 'completed' ? '완료됨 (예정으로)' : '수업 완료 처리') + '</button>'
      + '</div></div>'

    html += '<div class="wb-consult-grid">'

    // Column 1: Dog Profile & Previous History
    html += '<div class="wb-consult-col"><div class="wb-sec-head"><span>1. 강아지 프로필 · 이전 기록</span><span>' + esc(bv.owner.name) + '</span></div><div class="wb-consult-pad">'
      + '<div class="wb-block">'
      + '<div class="wb-block-title"><span>기본 정보</span><span class="mono">' + esc(bv.owner.contact) + '</span></div>'
      + '<dl class="wb-kv">'
      + '<dt>체중 / 목표</dt><dd class="mono">' + bv.dog.weight + 'kg → ' + bv.dog.targetWeight + 'kg</dd>'
      + '<dt>활동량</dt><dd>' + (bv.dog.activity === 'high' ? '높음' : bv.dog.activity === 'low' ? '낮음' : '보통') + '</dd>'
      + '<dt>선호 재료</dt><dd>' + esc(bv.dog.preferred.length ? bv.dog.preferred.join(', ') : '-') + '</dd>'
      + '<dt>특이사항</dt><dd>' + esc(bv.dog.note || '-') + '</dd>'
      + '<dt>의료 메모</dt><dd>' + esc(bv.dog.medicalNote || '-') + '</dd>'
      + '</dl>'
      + (bv.dog.allergies.length || bv.dog.avoid.length
        ? '<div class="wb-inline-row" style="flex-wrap:wrap"><span class="wb-alert-tag">주의 재료: ' + esc(bv.dog.avoid.concat(bv.dog.allergies).filter(function (v, idx, a) { return a.indexOf(v) === idx }).join(', ')) + '</span></div>'
        : '<div class="wb-help-msg">등록된 알레르기·주의 재료 없음</div>')
      + '</div>'

    html += '<div class="wb-block"><div class="wb-block-title"><span>이전 상담 기록</span><span class="mono">' + (isDefaultDog ? cv.history.length : 0) + '건</span></div>'
    if (isDefaultDog) {
      cv.history.forEach(function (h) {
        html += '<div style="padding:6px 0;border-bottom:1px solid var(--line)"><div class="mono wb-help-msg">' + FMT.date(h.date) + '</div><div style="margin-top:2px">' + esc(h.text) + '</div></div>'
      })
    } else {
      html += '<div class="wb-help-msg">이전 상담 기록이 없습니다.</div>'
    }
    html += '</div></div></div>'

    // Column 2: Large Consult Note Editor + Recordings
    html += '<div class="wb-consult-col"><div class="wb-sec-head"><span>2. 상담 메모 (넓은 입력 영역)</span><span class="wb-help-msg">녹음 전 보호자 동의를 받아 주세요</span></div>'
      + '<div class="wb-consult-editor-wrap">'
      + '<label class="sr-only" for="wb-consult-memo">상담 메모</label>'
      + '<textarea id="wb-consult-memo" class="wb-consult-textarea" placeholder="체중 변화, 기호도, 알레르기 반응, 다음 수업 계획을 입력하세요.">' + esc(draft) + '</textarea>'
      + '<div class="wb-block">'
      + '<div class="wb-block-title"><span>녹음 목록</span><span class="mono">' + cv.recordings.length + '건</span></div>'
    cv.recordings.forEach(function (r) {
      var mb = (r.bytes / 1000000).toFixed(1) + 'MB'
      html += '<div class="wb-inline-row" style="justify-content:space-between;padding:4px 0;border-bottom:1px solid var(--line)">'
        + '<span class="mono">' + esc(r.createdAt.slice(0, 16).replace('T', ' ')) + '</span>'
        + '<span class="mono wb-help-msg">' + FMT.duration(r.durationSeconds) + ' · ' + mb + '</span>'
        + '</div>'
    })
    html += '</div></div></div>'

    // Column 3: Recipe & Today Queue
    html += '<div class="wb-consult-col"><div class="wb-sec-head"><span>3. 레시피 · 오늘 순서</span><span class="mono">' + FMT.scale(bk.menus[0].scale) + '</span></div><div class="wb-consult-pad">'
      + '<div class="wb-block"><div class="wb-block-title"><span>' + esc(rec.recipe.name) + '</span><span class="mono">' + FMT.g(rec.total * bk.menus[0].scale) + '</span></div>'
      + '<table class="wb-table"><thead><tr><th>재료</th><th class="num">중량</th></tr></thead><tbody>'
    rec.groups.forEach(function (g) {
      g.rows.forEach(function (row) {
        html += '<tr class="wb-row"><td>' + esc(row.ingredient.name) + '</td><td class="num">' + FMT.g(row.grams * bk.menus[0].scale) + '</td></tr>'
      })
    })
    html += '</tbody></table>'
      + (isOwner() ? '<div class="wb-help-msg mono">1배 원가 ' + FMT.won(rec.cost) + ' · 수업료 ' + FMT.won(bk.price) + '</div>' : '')
      + '</div>'

    html += '<div class="wb-block"><div class="wb-block-title"><span>오늘 수업 순서</span><span class="mono">' + cv.queue.length + '건</span></div>'
    cv.queue.forEach(function (q) {
      var active = q.booking.id === bk.id
      html += '<button type="button" class="wb-subnav-item" style="border:1px solid var(--line);border-radius:3px" aria-current="' + (active ? 'page' : 'false') + '" data-action="open-consult" data-id="' + q.booking.id + '">'
        + '<span class="wb-subnav-item-left"><span class="mono">' + esc(q.booking.time) + '</span> ' + esc(q.dog.name) + ' (' + esc(q.owner.name) + ')</span>'
        + statusBadge(bookingStatusClass(q.booking.status), bookingStatusLabel(q.booking.status))
        + '</button>'
    })
    html += '</div></div></div>'

    html += '</div>'

    return { mainHtml: html, inspectorHtml: '', inspectorTitle: '', hideInspector: true, rows: [] }
  }

  // 8. DESIGN SYSTEM SPECIMEN (#system)
  function renderSystem() {
    var swatches = [
      ['--bg', '#111315', '바탕 Canvas'],
      ['--surface', '#181B1E', '패널 Surface'],
      ['--surface-2', '#1E2226', '보조 면'],
      ['--line', '#2A2F34', '1px 구분선'],
      ['--row-selected', '#1F2A36', '선택 행'],
      ['--focus', '#4C9AFF', '포커스·주 액션'],
      ['--signal-red', '#F0524D', '부족 · 경고'],
      ['--signal-amber', '#E8A317', '부족 예상'],
      ['--signal-green', '#3FB68B', '여유 · 완료']
    ]

    var html = '<div class="wb-pane-bar"><div class="wb-pane-title-wrap"><h1 class="wb-pane-title">C2 작업대 구성 요소 견본 (#system)</h1><span class="wb-pane-sub">토큰 · 타이포 · 버튼 · 입력 · 표 · 상태 · 토스트 · 빈 화면</span></div></div>'
      + '<div class="wb-main-scroll"><div class="wb-sys-wrap">'

    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">1. 색 토큰</h2><div class="wb-swatch-row">'
    swatches.forEach(function (sw) {
      html += '<div class="wb-swatch"><div class="wb-swatch-chip" style="background:' + sw[1] + '"></div><div class="wb-swatch-meta"><strong class="mono">' + sw[0] + '</strong><span class="mono" style="color:var(--text-muted)">' + sw[1] + ' · ' + sw[2] + '</span></div></div>'
    })
    html += '</div></section>'

    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">2. 글자 크기 단계</h2>'
      + '<div class="wb-block">'
      + '<div style="font-size:17px;font-weight:600">17px · 제목 / 핵심 수치 (<span class="mono">2,800g</span>)</div>'
      + '<div style="font-size:15px;font-weight:600">15px · 패널 제목 — 닭가슴살 단호박 화식</div>'
      + '<div style="font-size:13px">13px · 본문 기본 (Pretendard 13px, 행간 1.45, 표 행 높이 28px)</div>'
      + '<div style="font-size:12px;color:var(--text-muted)">12px · 보조 텍스트 / 표 헤더</div>'
      + '<div style="font-size:11px;color:var(--text-muted)" class="mono">11px · MONO STATUS / KEYBOARD HINT (Ctrl+K, ↑↓, Enter)</div>'
      + '</div></section>'

    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">3. 버튼 (높이 28px, 모서리 3px)</h2>'
      + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      + '<button type="button" class="wb-btn primary">주 버튼 (Primary)</button>'
      + '<button type="button" class="wb-btn">보조 버튼 (Secondary)</button>'
      + '<button type="button" class="wb-btn success">완료 버튼 (Success)</button>'
      + '<button type="button" class="wb-btn danger">위험 버튼 (Danger)</button>'
      + '<button type="button" class="wb-btn ghost">고스트 (Ghost)</button>'
      + '<button type="button" class="wb-btn" disabled>비활성 (Disabled)</button>'
      + '</div></section>'

    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">4. 입력 (텍스트 · 숫자 g · 날짜 · 선택 · 오류)</h2>'
      + '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">'
      + '<div class="wb-field"><label class="wb-label">텍스트 입력</label><input class="wb-input" type="text" value="오후 3시 고구마 택배"></div>'
      + '<div class="wb-field"><label class="wb-label">숫자 입력 (g)</label><input class="wb-input mono" type="number" value="1200"></div>'
      + '<div class="wb-field"><label class="wb-label">날짜 입력</label><input class="wb-input mono" type="date" value="' + D.today + '"></div>'
      + '<div class="wb-field"><label class="wb-label">선택</label><select class="wb-select"><option>육류·생선</option><option>채소·과일</option><option>곡물</option><option>기타</option></select></div>'
      + '<div class="wb-field"><label class="wb-label">오류 상태</label><input class="wb-input mono is-error" type="number" value="-50"><span class="wb-error-msg">0g 이상 정수를 입력해 주세요.</span></div>'
      + '</div></section>'

    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">5. 상태 표시 · 토스트</h2>'
      + '<div class="wb-inline-row" style="flex-wrap:wrap">'
      + statusBadge('short', '부족')
      + statusBadge('risk', '부족 예상')
      + statusBadge('ok', '여유 · 완료')
      + statusBadge('info', '예정')
      + statusBadge('neutral', '취소 · 비활성')
      + '<button type="button" class="wb-btn sm" data-action="demo-toast-ok">성공 토스트</button>'
      + '<button type="button" class="wb-btn sm" data-action="demo-toast-warn">주의 토스트</button>'
      + '<button type="button" class="wb-btn sm" data-action="demo-toast-err">오류 토스트</button>'
      + '</div></section>'

    var sampleRows = M.stockRows(D.today, M.addDays(D.today, 5)).rows.slice(0, 4)
    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">6. 표 (고정 머리 · 숫자 오른쪽 고정폭 정렬)</h2>'
      + '<table class="wb-table" style="border:1px solid var(--line)"><thead><tr><th>재료</th><th>상태</th><th class="num">재고</th><th class="num">필요량</th>' + (isOwner() ? '<th class="num">포장가</th>' : '') + '</tr></thead><tbody>'
    sampleRows.forEach(function (r, idx) {
      html += '<tr class="wb-row' + (idx === 1 ? ' selected' : '') + '"><td>' + esc(r.ingredient.name) + '</td><td>' + statusBadge(r.status, r.statusLabel) + '</td><td class="num">' + FMT.g(r.ingredient.stock) + '</td><td class="num">' + FMT.g(r.required) + '</td>' + (isOwner() ? '<td class="num">' + FMT.won(r.ingredient.packPrice) + '</td>' : '') + '</tr>'
    })
    html += '</tbody></table></section>'

    html += '<section class="wb-sys-sec"><h2 class="wb-pane-title">7. 빈 화면</h2>'
      + '<div class="wb-block"><div class="wb-empty"><div class="wb-empty-title">표시할 항목이 없습니다</div><span>필터를 변경하거나 Ctrl+K 명령 팔레트로 다른 화면으로 이동하세요.</span></div></div></section>'

    html += '</div></div>'
    return { mainHtml: html, inspectorHtml: '', inspectorTitle: '', hideInspector: true, rows: [] }
  }

  // Out-of-scope placeholder
  function renderOutOfScope(pageId) {
    var meta = findNavMeta(pageId)
    var html = '<div class="wb-pane-bar"><div class="wb-pane-title-wrap"><h1 class="wb-pane-title">' + esc(meta.item.label) + '</h1><span class="wb-pane-sub">시안 범위 밖 화면</span></div></div>'
      + '<div class="wb-main-scroll"><div class="wb-empty">'
      + '<div class="wb-empty-title">시안 범위 밖 화면입니다</div>'
      + '<p style="margin:0;max-width:420px"><strong>' + esc(meta.group.label) + ' &gt; ' + esc(meta.item.label) + '</strong> 화면은 이번 디자인 비교 시안 7종 범위 밖입니다. 대표가 시안을 선정한 뒤 실제 앱 적용 단계에서 동일한 작업대 시스템으로 구현합니다.</p>'
      + '<div class="wb-inline-row" style="margin-top:8px"><button type="button" class="wb-btn primary" data-action="go" data-page="home">오늘로 돌아가기</button><button type="button" class="wb-btn" data-action="go" data-page="system">구성 요소 견본</button></div>'
      + '</div></div>'
    return { mainHtml: html, inspectorHtml: '', inspectorTitle: '', hideInspector: true, rows: [] }
  }

  // =========================================================================
  // Command Palette (Ctrl+K)
  // =========================================================================
  function buildPaletteItems(query) {
    var q = (query || '').trim().toLowerCase()
    var list = []

    // Screens
    M.nav.forEach(function (g) {
      visibleItems(g).forEach(function (it) {
        list.push({ kind: '화면', label: it.label, sub: g.label + (it.ready ? '' : ' · 범위 밖'), action: { type: 'page', id: it.id } })
      })
    })
    list.push({ kind: '화면', label: '구성 요소 견본', sub: 'C2 디자인 시스템 (#system)', action: { type: 'page', id: 'system' } })

    // Dogs
    D.dogs.forEach(function (dog) {
      var owner = M.owner(dog.ownerId)
      list.push({ kind: '강아지', label: dog.name + ' (' + dog.breed + ')', sub: '보호자 ' + owner.name + ' · ' + dog.weight + 'kg', action: { type: 'dog', id: dog.id } })
    })

    // Recipes
    D.recipes.forEach(function (r) {
      list.push({ kind: '레시피', label: r.name, sub: 'v' + r.version + ' · 완성 ' + FMT.g(r.yield), action: { type: 'recipe', id: r.id } })
    })

    // Ingredients
    D.ingredients.forEach(function (ing) {
      list.push({ kind: '재료', label: ing.name, sub: M.categoryLabel[ing.category] + ' · 재고 ' + FMT.g(ing.stock), action: { type: 'ingredient', id: ing.id } })
    })

    if (!q) return list.slice(0, 14)
    return list.filter(function (x) {
      return x.label.toLowerCase().indexOf(q) >= 0 || x.sub.toLowerCase().indexOf(q) >= 0 || x.kind.indexOf(q) >= 0
    }).slice(0, 16)
  }

  function executePaletteAction(act) {
    closePalette()
    if (act.type === 'page') {
      navigate(act.id)
    } else if (act.type === 'ingredient') {
      state.stockSelectedId = act.id
      state.stockCat = 'all'
      state.stockStatus = 'all'
      state.inspectorOpen = true
      navigate('stock', { openInspector: true })
    } else if (act.type === 'recipe') {
      state.recipeId = act.id
      navigate('recipes')
    } else if (act.type === 'dog') {
      var bks = D.bookings.filter(function (b) { return b.dogId === act.id })
      var todayBk = bks.filter(function (b) { return b.date === D.today })[0]
      if (todayBk) {
        state.consultBookingId = todayBk.id
        navigate('consult')
      } else if (bks.length) {
        state.calendarDate = bks[bks.length - 1].date
        state.inspectorOpen = true
        navigate('calendar', { openInspector: true })
      } else {
        navigate('calendar')
      }
    }
  }

  function renderPalette() {
    var root = document.getElementById('palette-root')
    if (!state.paletteOpen) {
      root.hidden = true
      root.innerHTML = ''
      return
    }
    var items = buildPaletteItems(state.paletteQuery)
    if (state.paletteIdx >= items.length) state.paletteIdx = Math.max(0, items.length - 1)

    root.hidden = false
    var html = '<div class="wb-palette" role="dialog" aria-modal="true" aria-label="명령 팔레트">'
      + '<div class="wb-palette-input-row">'
      + ICONS.search
      + '<input id="wb-palette-input" class="wb-palette-input" type="text" placeholder="화면, 재료, 강아지, 레시피 검색…" value="' + esc(state.paletteQuery) + '" autocomplete="off">'
      + '<span class="wb-kbd">Esc</span>'
      + '</div>'
      + '<div class="wb-palette-list">'
    if (!items.length) {
      html += '<div class="wb-empty" style="padding:20px">일치하는 결과가 없습니다.</div>'
    } else {
      items.forEach(function (it, idx) {
        html += '<button type="button" class="wb-palette-item' + (idx === state.paletteIdx ? ' active' : '') + '" data-pal-idx="' + idx + '">'
          + '<span><strong>' + esc(it.label) + '</strong> <span class="wb-pane-sub">' + esc(it.sub) + '</span></span>'
          + '<span class="wb-palette-kind">' + esc(it.kind) + '</span>'
          + '</button>'
      })
    }
    html += '</div>'
      + '<div class="wb-palette-foot"><span>↑↓ 이동 · Enter 실행 · Esc 닫기</span><span class="mono">' + items.length + '건</span></div>'
      + '</div>'
    root.innerHTML = html

    var inp = document.getElementById('wb-palette-input')
    if (inp) {
      inp.focus()
      inp.setSelectionRange(inp.value.length, inp.value.length)
      inp.addEventListener('input', function () {
        state.paletteQuery = inp.value
        state.paletteIdx = 0
        renderPalette()
      })
    }
    root.querySelectorAll('[data-pal-idx]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = +btn.getAttribute('data-pal-idx')
        var cur = buildPaletteItems(state.paletteQuery)[idx]
        if (cur) executePaletteAction(cur.action)
      })
    })
  }

  function openPalette() {
    state.paletteOpen = true
    state.paletteQuery = ''
    state.paletteIdx = 0
    renderPalette()
  }

  function closePalette() {
    state.paletteOpen = false
    renderPalette()
  }

  // =========================================================================
  // Master Shell Render
  // =========================================================================
  function render() {
    var root = document.getElementById('app')
    root.setAttribute('data-role', state.role)

    var meta = findNavMeta(state.page)
    var unreadCount = D.notifications.filter(function (n) { return !n.read }).length
    var view
    if (state.page === 'home') view = renderHome()
    else if (state.page === 'calendar') view = renderCalendar()
    else if (state.page === 'stock') view = renderStock()
    else if (state.page === 'shopping') view = renderShopping()
    else if (state.page === 'production') view = renderProduction()
    else if (state.page === 'recipes') view = renderRecipes()
    else if (state.page === 'consult') view = renderConsult()
    else if (state.page === 'system') view = renderSystem()
    else view = renderOutOfScope(state.page)

    currentRowList = view.rows || []

    var activeGroup = M.nav.filter(function (g) { return g.id === state.railGroup })[0] || M.nav[0]
    var showInspector = !view.hideInspector && state.inspectorOpen
    var showSubnav = state.subnavOpen && state.page !== 'consult'

    var html = ''

    // Row 1: Concept Strip
    html += '<div class="wb-concept-bar">'
      + '<div class="wb-concept-left">'
      + '<span class="wb-concept-id">C2</span>'
      + '<span class="wb-concept-name">작업대 Workbench</span>'
      + '<span class="wb-concept-sep">|</span>'
      + '<a class="wb-back-link" href="../index.html">' + ICONS.back + ' 시안 비교</a>'
      + '<span class="wb-concept-sep wb-desktop-only">|</span>'
      + '<a class="wb-back-link wb-desktop-only" href="#system" data-action="go" data-page="system">구성 요소 견본</a>'
      + '</div>'
      + '<div class="wb-concept-right">'
      + '<div class="wb-role-switch" role="group" aria-label="역할 전환">'
      + '<button type="button" class="wb-role-btn" data-role-set="owner" aria-pressed="' + (state.role === 'owner') + '">대표 ' + esc(D.people.owner.name) + '</button>'
      + '<button type="button" class="wb-role-btn" data-role-set="staff" aria-pressed="' + (state.role === 'staff') + '">직원 ' + esc(D.people.staff.name) + '</button>'
      + '</div></div></div>'

    // Row 2: Top 32px Toolbar
    html += '<header class="wb-toolbar">'
      + '<div class="wb-breadcrumb">'
      + '<span class="wb-bc-group">' + esc(meta.group.label) + '</span>'
      + '<span class="wb-bc-slash">/</span>'
      + '<span class="wb-bc-page">' + esc(meta.item.label) + '</span>'
      + '</div>'
      + '<div class="wb-toolbar-center">'
      + '<button type="button" class="wb-cmd-trigger" data-action="open-palette" aria-label="명령 팔레트 열기">'
      + '<span style="display:inline-flex;align-items:center;gap:6px">' + ICONS.search + '<span>화면·재료·강아지 검색…</span></span>'
      + '<span class="wb-kbd">Ctrl+K</span>'
      + '</button>'
      + '</div>'
      + '<div class="wb-toolbar-right">'
      + '<span class="wb-pane-sub mono wb-desktop-only">' + esc(getActivePeriodLabel()) + '</span>'
      + (!view.hideInspector
        ? '<button type="button" class="wb-btn sm' + (showInspector ? ' active' : '') + '" data-action="toggle-inspector" title="검사창 접기/열기 (I)">' + ICONS.panel + '<span class="wb-desktop-only">검사창</span></button>'
        : '')
      + '</div></header>'

    // Mobile Sub-menu segmented strip
    var mobileGroupItems = visibleItems(activeGroup)
    html += '<div class="wb-mobile-substrip" aria-label="하위 메뉴">'
    mobileGroupItems.forEach(function (it) {
      html += '<button type="button" class="wb-mobile-seg" aria-current="' + (state.page === it.id ? 'page' : 'false') + '" data-action="go" data-page="' + it.id + '">' + esc(it.label) + '</button>'
    })
    html += '</div>'

    // Row 3: Workspace Body
    html += '<div class="wb-body">'

    // Desktop Icon Rail (56px)
    html += '<nav class="wb-rail" aria-label="주요 묶음">'
      + '<div class="wb-rail-group">'
    M.nav.forEach(function (g) {
      var active = state.railGroup === g.id && state.page !== 'consult' && state.page !== 'system'
      var badge = g.id === 'today' && unreadCount > 0 ? '<span class="wb-rail-badge">' + unreadCount + '</span>' : ''
      html += '<button type="button" class="wb-rail-btn" aria-current="' + (active ? 'true' : 'false') + '" data-rail-group="' + g.id + '" title="' + esc(g.label) + '">'
        + ICONS[g.id] + '<span class="wb-rail-label">' + esc(g.label) + '</span>' + badge
        + '</button>'
    })
    html += '</div>'
      + '<div class="wb-rail-bottom">'
      + '<button type="button" class="wb-rail-consult" aria-current="' + (state.page === 'consult' ? 'page' : 'false') + '" data-action="go" data-page="consult" title="수업 진행 (상담 화면)">'
      + ICONS.consult + '<span class="wb-rail-label">수업진행</span>'
      + '</button>'
      + '<button type="button" class="wb-rail-sys" aria-current="' + (state.page === 'system' ? 'page' : 'false') + '" data-action="go" data-page="system" title="구성 요소 견본 (#system)">'
      + ICONS.system
      + '</button>'
      + '</div></nav>'

    // Desktop Sub-nav Panel (220px)
    html += '<aside class="wb-subnav' + (showSubnav ? '' : ' collapsed') + '" aria-label="하위 메뉴">'
      + '<div class="wb-subnav-head"><span>' + esc(activeGroup.label) + ' 메뉴</span><span class="mono">MUNGS</span></div>'
      + '<div class="wb-subnav-scroll">'
    M.nav.forEach(function (g) {
      var items = visibleItems(g)
      if (!items.length) return
      html += '<div class="wb-subnav-section">'
        + '<div class="wb-subnav-section-title"><span>' + esc(g.label) + '</span><span class="mono">' + items.length + '</span></div>'
      items.forEach(function (it) {
        var cur = state.page === it.id
        var tag = it.primary ? '<span class="wb-subnav-tag primary">상담</span>'
          : (it.id === 'notifications' && unreadCount ? '<span class="wb-subnav-tag warn">' + unreadCount + '</span>' : (!it.ready ? '<span class="wb-subnav-tag">예정</span>' : ''))
        html += '<button type="button" class="wb-subnav-item' + (it.ready ? '' : ' is-dim') + '" aria-current="' + (cur ? 'page' : 'false') + '" data-action="go" data-page="' + it.id + '">'
          + '<span class="wb-subnav-item-left">' + esc(it.label) + '</span>' + tag
          + '</button>'
      })
      html += '</div>'
    })
    html += '</div>'
      + '<div class="wb-subnav-foot">'
      + '<div><span class="wb-kbd">↑↓</span> 행 이동 · <span class="wb-kbd">Enter</span> 편집</div>'
      + '<div><span class="wb-kbd">Ctrl+K</span> 명령 팔레트 · <span class="wb-kbd">I</span> 검사창</div>'
      + '</div></aside>'

    // Main Split (List | Inspector)
    html += '<div class="wb-split">'
      + '<main class="wb-main" id="wb-main">' + view.mainHtml + '</main>'
      + '<aside class="wb-inspector' + (showInspector ? '' : ' collapsed') + '" aria-label="상세 검사창">'
      + '<div class="wb-inspector-head"><span class="wb-inspector-title">' + esc(view.inspectorTitle || '검사창') + '</span>'
      + '<button type="button" class="wb-btn sm ghost" data-action="toggle-inspector" aria-label="검사창 닫기">' + ICONS.close + '</button></div>'
      + '<div class="wb-inspector-body">' + (view.inspectorHtml || '') + '</div>'
      + '</aside>'
      + '</div>'

    html += '</div>' // .wb-body

    // Row 4: Desktop Status Bar (24px)
    html += '<footer class="wb-statusbar">'
      + '<div class="wb-status-group">'
      + '<span><span class="wb-status-dot' + (state.recording ? ' rec' : '') + '"></span>' + esc(state.recording ? '녹음 진행 중 ' + FMT.duration(state.recordingSec) : state.lastSaved) + '</span>'
      + '<span class="mono">역할: ' + (isOwner() ? '대표 (' + D.people.owner.name + ')' : '직원 (' + D.people.staff.name + ' · 금액 숨김)') + '</span>'
      + '</div>'
      + '<div class="wb-status-group mono">'
      + '<span>기간: ' + esc(getActivePeriodLabel()) + '</span>'
      + '<span>행 ' + currentRowList.length + '</span>'
      + '</div></footer>'

    // Mobile Bottom 5-Tab Bar (오늘 · 수업 · 재료 · 생산 · 더보기)
    html += '<nav class="wb-mobile-tabs" aria-label="모바일 하단 메뉴">'
      + '<button type="button" class="wb-mobile-tab" aria-current="' + (state.railGroup === 'today' && !state.mobileDrawerOpen ? 'true' : 'false') + '" data-m-tab="today">' + ICONS.today + '<span>오늘</span></button>'
      + '<button type="button" class="wb-mobile-tab" aria-current="' + (state.railGroup === 'class' && !state.mobileDrawerOpen ? 'true' : 'false') + '" data-m-tab="class">' + ICONS.class + '<span>수업</span></button>'
      + '<button type="button" class="wb-mobile-tab" aria-current="' + (state.railGroup === 'material' && !state.mobileDrawerOpen ? 'true' : 'false') + '" data-m-tab="material">' + ICONS.material + '<span>재료</span></button>'
      + '<button type="button" class="wb-mobile-tab" aria-current="' + (state.railGroup === 'make' && !state.mobileDrawerOpen ? 'true' : 'false') + '" data-m-tab="make">' + ICONS.make + '<span>생산</span></button>'
      + '<button type="button" class="wb-mobile-tab" aria-current="' + (state.mobileDrawerOpen || state.railGroup === 'customer' || state.railGroup === 'office' || state.page === 'system' ? 'true' : 'false') + '" data-m-tab="more">' + ICONS.more + '<span>더보기</span></button>'
      + '</nav>'

    // Mobile More Drawer
    html += '<div class="wb-mobile-drawer"' + (state.mobileDrawerOpen ? '' : ' hidden') + '>'
      + '<div class="wb-inspector-head"><span class="wb-inspector-title">전체 메뉴 · 더보기</span><button type="button" class="wb-btn sm ghost" data-action="close-drawer">' + ICONS.close + ' 닫기</button></div>'
      + '<div class="wb-inspector-body">'
      + '<button type="button" class="wb-btn success" data-action="go" data-page="consult">수업 진행 (상담 화면) 열기</button>'
      + '<button type="button" class="wb-btn" data-action="go" data-page="system">구성 요소 견본 (#system)</button>'
    M.nav.forEach(function (g) {
      var items = visibleItems(g)
      html += '<div class="wb-block"><div class="wb-block-title"><span>' + esc(g.label) + '</span></div>'
      items.forEach(function (it) {
        html += '<button type="button" class="wb-btn' + (state.page === it.id ? ' active' : '') + '" style="justify-content:space-between;width:100%" data-action="go" data-page="' + it.id + '"><span>' + esc(it.label) + '</span><span class="mono" style="font-size:11px;color:var(--text-muted)">' + (it.ready ? '' : '범위 밖') + '</span></button>'
      })
      html += '</div>'
    })
    html += '</div></div>'

    root.innerHTML = html
    bindEvents()
  }

  // =========================================================================
  // Event Binding
  // =========================================================================
  function bindEvents() {
    var root = document.getElementById('app')

    // Role switch
    root.querySelectorAll('[data-role-set]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var r = btn.getAttribute('data-role-set')
        if (r === state.role) return
        state.role = r
        var meta = findNavMeta(state.page)
        if (meta.item.ownerOnly && !isOwner()) state.page = 'home'
        showToast(r === 'owner' ? '대표(' + D.people.owner.name + ') 화면으로 전환했습니다.' : '직원(' + D.people.staff.name + ') 화면으로 전환했습니다. 금액과 대표 전용 메뉴가 숨겨집니다.')
        render()
      })
    })

    // Rail group click
    root.querySelectorAll('[data-rail-group]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var gid = btn.getAttribute('data-rail-group')
        if (state.railGroup === gid && state.page !== 'consult' && state.page !== 'system') {
          state.subnavOpen = !state.subnavOpen
          render()
          return
        }
        state.railGroup = gid
        state.subnavOpen = true
        var g = M.nav.filter(function (x) { return x.id === gid })[0]
        var first = visibleItems(g)[0]
        if (first) navigate(first.id)
      })
    })

    // Mobile bottom 5-tab bar
    root.querySelectorAll('[data-m-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = btn.getAttribute('data-m-tab')
        if (t === 'more') {
          state.mobileDrawerOpen = !state.mobileDrawerOpen
          render()
          return
        }
        state.mobileDrawerOpen = false
        state.railGroup = t
        var g = M.nav.filter(function (x) { return x.id === t })[0]
        var first = visibleItems(g)[0]
        if (first) navigate(first.id)
      })
    })

    // Generic actions
    root.querySelectorAll('[data-action]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        var act = el.getAttribute('data-action')
        if (act === 'go') {
          e.preventDefault()
          navigate(el.getAttribute('data-page'))
        } else if (act === 'open-palette') {
          openPalette()
        } else if (act === 'toggle-inspector') {
          state.inspectorOpen = !state.inspectorOpen
          render()
        } else if (act === 'close-drawer') {
          state.mobileDrawerOpen = false
          render()
        } else if (act === 'open-consult') {
          state.consultBookingId = el.getAttribute('data-id')
          navigate('consult')
        } else if (act === 'complete-booking') {
          var id = el.getAttribute('data-id')
          var bk = D.bookings.filter(function (x) { return x.id === id })[0]
          if (bk) {
            bk.status = 'completed'
            markSaved('수업 완료 처리')
            showToast('수업을 완료 처리했습니다.')
            render()
          }
        } else if (act === 'toggle-task') {
          var tid = el.getAttribute('data-id')
          var t = D.tasks.filter(function (x) { return x.id === tid })[0]
          if (t) {
            t.done = !t.done
            markSaved(t.done ? '할 일 완료' : '할 일 재개')
            showToast(t.done ? '할 일을 완료 표시했습니다.' : '할 일을 미완료로 되돌렸습니다.')
            render()
          }
        } else if (act === 'notif-read') {
          var nid = el.getAttribute('data-id')
          var nf = D.notifications.filter(function (x) { return x.id === nid })[0]
          if (nf) {
            nf.read = true
            markSaved('알림 읽음')
            showToast('알림을 읽음으로 표시했습니다.')
            render()
          }
        } else if (act === 'notif-go') {
          var nid2 = el.getAttribute('data-id')
          var scr = el.getAttribute('data-screen')
          var nf2 = D.notifications.filter(function (x) { return x.id === nid2 })[0]
          if (nf2) nf2.read = true
          navigate(scr || 'home')
        } else if (act === 'jump-stock') {
          state.stockSelectedId = el.getAttribute('data-id')
          state.stockCat = 'all'
          state.stockStatus = 'all'
          state.inspectorOpen = true
          navigate('stock', { openInspector: true })
        } else if (act === 'cal-today') {
          state.calendarDate = D.today
          render()
        } else if (act === 'del-daynote') {
          var dnid = el.getAttribute('data-id')
          var idx = D.dayNotes.findIndex(function (x) { return x.id === dnid })
          if (idx >= 0) {
            D.dayNotes.splice(idx, 1)
            markSaved('메모 삭제')
            showToast('날짜 메모를 삭제했습니다.')
            render()
          }
        } else if (act === 'stock-bump') {
          var inp = document.getElementById('wb-stock-qty-input')
          if (inp) {
            var cur = Math.max(0, (parseInt(inp.value, 10) || 0) + parseInt(el.getAttribute('data-delta'), 10))
            inp.value = String(cur)
          }
        } else if (act === 'shop-check-all') {
          var sdata = M.shopping(state.shopFrom, state.shopTo)
          var allChecked = sdata.rows.every(function (r) { return !!state.shopChecked[r.ingredient.id] })
          sdata.rows.forEach(function (r) { state.shopChecked[r.ingredient.id] = !allChecked })
          render()
        } else if (act === 'shop-prepare') {
          markSaved('장바구니 준비 저장')
          showToast('체크한 품목을 장바구니 준비 목록으로 기록했습니다 (실제 결제 없음).')
          render()
        } else if (act === 'prod-to-shop') {
          var pv = M.runPreview(state.prodRunId)
          state.shopFrom = D.today
          state.shopTo = pv.run.endDate
          navigate('shopping')
        } else if (act === 'toggle-rec') {
          toggleRecording()
        } else if (act === 'save-consult') {
          var ta = document.getElementById('wb-consult-memo')
          if (ta) state.consultDrafts[state.consultBookingId] = ta.value
          markSaved('상담 메모 저장')
          showToast('상담 메모를 메모리에 저장했습니다.')
          render()
        } else if (act === 'complete-consult') {
          var cbk = D.bookings.filter(function (x) { return x.id === state.consultBookingId })[0]
          if (cbk) {
            cbk.status = cbk.status === 'completed' ? 'planned' : 'completed'
            markSaved(cbk.status === 'completed' ? '수업 완료' : '예정 복원')
            showToast(cbk.status === 'completed' ? '수업을 완료 처리했습니다.' : '수업 상태를 예정으로 되돌렸습니다.')
            render()
          }
        } else if (act === 'demo-toast-ok') {
          showToast('작업이 정상 저장되었습니다.')
        } else if (act === 'demo-toast-warn') {
          showToast('재고 부족 예상 재료가 있습니다.', 'warn')
        } else if (act === 'demo-toast-err') {
          showToast('입력값을 확인해 주세요 (0g 이상 정수).', 'error')
        }
      })
    })

    // Home row selection
    root.querySelectorAll('[data-home-sel]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        var parts = tr.getAttribute('data-home-sel').split(':')
        state.homeSelected = { kind: parts[0], id: parts[1] }
        if (isMobile()) state.inspectorOpen = true
        render()
      })
    })

    // Calendar date selection & daynote form
    root.querySelectorAll('[data-cal-date]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.calendarDate = btn.getAttribute('data-cal-date')
        state.calNoteError = ''
        if (isMobile()) state.inspectorOpen = true
        render()
      })
    })
    var dnForm = document.getElementById('wb-daynote-form')
    if (dnForm) {
      dnForm.addEventListener('submit', function (e) {
        e.preventDefault()
        var inp = document.getElementById('wb-daynote-input')
        var val = (inp.value || '').trim()
        if (!val) {
          state.calNoteError = '메모 내용을 입력해 주세요.'
          render()
          return
        }
        state.calNoteError = ''
        D.dayNotes.push({
          id: 'n' + Date.now(),
          date: state.calendarDate,
          text: val,
          actor: isOwner() ? D.people.owner.name : D.people.staff.name
        })
        markSaved('날짜 메모 추가')
        showToast(FMT.md(state.calendarDate) + ' 메모를 저장했습니다.')
        render()
      })
    }

    // Stock filters, sort, period, row click, edit form
    root.querySelectorAll('[data-stock-days]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.stockFrom = D.today
        state.stockTo = M.addDays(D.today, +btn.getAttribute('data-stock-days'))
        render()
      })
    })
    var stockToInp = document.getElementById('wb-stock-to')
    if (stockToInp) {
      stockToInp.addEventListener('change', function () {
        if (stockToInp.value >= state.stockFrom) {
          state.stockTo = stockToInp.value
          render()
        } else {
          showToast('종료 날짜는 오늘 이후여야 합니다.', 'error')
        }
      })
    }
    root.querySelectorAll('[data-stock-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.stockCat = btn.getAttribute('data-stock-cat'); render() })
    })
    root.querySelectorAll('[data-stock-status]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.stockStatus = btn.getAttribute('data-stock-status'); render() })
    })
    root.querySelectorAll('[data-stock-sort]').forEach(function (th) {
      th.addEventListener('click', function () { toggleSort(state.stockSort, th.getAttribute('data-stock-sort')) })
    })
    root.querySelectorAll('[data-stock-sel]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.stockSelectedId = tr.getAttribute('data-stock-sel')
        state.stockEditError = ''
        if (isMobile()) state.inspectorOpen = true
        render()
      })
    })
    var stockForm = document.getElementById('wb-stock-edit-form')
    if (stockForm) {
      stockForm.addEventListener('submit', function (e) {
        e.preventDefault()
        var ingId = stockForm.getAttribute('data-ing-id')
        var inp = document.getElementById('wb-stock-qty-input')
        var val = Number(inp.value)
        if (!Number.isFinite(val) || val < 0 || Math.floor(val) !== val) {
          state.stockEditError = '0g 이상의 정수를 입력해 주세요.'
          render()
          return
        }
        state.stockEditError = ''
        var ing = M.ingredient(ingId)
        if (ing) {
          ing.stock = val
          markSaved(ing.name + ' 재고 수정')
          showToast(ing.name + ' 재고를 ' + FMT.g(val) + '로 반영했습니다.')
          render()
        }
      })
    }

    // Shopping events
    root.querySelectorAll('[data-shop-days]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shopFrom = D.today
        state.shopTo = M.addDays(D.today, +btn.getAttribute('data-shop-days'))
        render()
      })
    })
    root.querySelectorAll('[data-shop-chk]').forEach(function (chk) {
      chk.addEventListener('click', function (e) { e.stopPropagation() })
      chk.addEventListener('change', function () {
        state.shopChecked[chk.getAttribute('data-shop-chk')] = chk.checked
        render()
      })
    })
    root.querySelectorAll('[data-shop-sel]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.shopSelectedId = tr.getAttribute('data-shop-sel')
        if (isMobile()) state.inspectorOpen = true
        render()
      })
    })

    // Production events
    root.querySelectorAll('[data-prod-sel]').forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.tagName === 'INPUT') return
        var p = tr.getAttribute('data-prod-sel').split(':')
        state.prodSelected = { kind: p[0], id: p[1] }
        if (isMobile()) state.inspectorOpen = true
        render()
      })
    })
    root.querySelectorAll('[data-prod-qty]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var pid = inp.getAttribute('data-prod-qty')
        var val = Math.max(1, Math.floor(Number(inp.value) || 1))
        var run = D.productionRuns.filter(function (r) { return r.id === state.prodRunId })[0]
        var it = run && run.items.filter(function (x) { return x.productId === pid })[0]
        if (it) {
          it.targetQuantity = val
          markSaved('생산 목표 수량 변경')
          showToast('목표 수량을 ' + val + '개로 재계산했습니다.')
          render()
        }
      })
    })
    root.querySelectorAll('[data-prod-apply]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.getAttribute('data-prod-apply').split(':')
        var run = D.productionRuns.filter(function (r) { return r.id === state.prodRunId })[0]
        var it = run && run.items.filter(function (x) { return x.productId === p[0] })[0]
        if (it) {
          it.targetQuantity = +p[1]
          markSaved('배수 제안 적용')
          showToast('목표 수량을 ' + p[1] + '개로 맞췄습니다.')
          render()
        }
      })
    })

    // Recipes events
    root.querySelectorAll('[data-rec-sel]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.recipeId = btn.getAttribute('data-rec-sel')
        state.recipeAddError = ''
        render()
      })
    })
    root.querySelectorAll('[data-rec-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var rec = M.recipe(state.recipeId)
        var ingId = btn.getAttribute('data-rec-del')
        if (rec.parts.length <= 1) {
          showToast('레시피에는 최소 1개의 재료가 필요합니다.', 'warn')
          return
        }
        rec.parts = rec.parts.filter(function (p) { return p.ingredientId !== ingId })
        markSaved('레시피 재료 제거')
        showToast(M.ingredient(ingId).name + ' 재료를 제거했습니다.')
        render()
      })
    })
    var recCatSel = document.getElementById('wb-rec-cat')
    if (recCatSel) {
      recCatSel.addEventListener('change', function () {
        state.recipeAddCat = recCatSel.value
        var first = D.ingredients.filter(function (i) { return i.category === state.recipeAddCat })[0]
        state.recipeAddIng = first ? first.id : ''
        render()
      })
    }
    var recIngSel = document.getElementById('wb-rec-ing')
    if (recIngSel) {
      recIngSel.addEventListener('change', function () { state.recipeAddIng = recIngSel.value })
    }
    var recForm = document.getElementById('wb-rec-add-form')
    if (recForm) {
      recForm.addEventListener('submit', function (e) {
        e.preventDefault()
        var gInp = document.getElementById('wb-rec-grams')
        var g = Number(gInp.value)
        state.recipeAddGrams = gInp.value
        if (!Number.isFinite(g) || g <= 0) {
          state.recipeAddError = '1g 이상의 중량을 입력해 주세요.'
          render()
          return
        }
        state.recipeAddError = ''
        var rec = M.recipe(state.recipeId)
        var existing = rec.parts.filter(function (p) { return p.ingredientId === state.recipeAddIng })[0]
        if (existing) existing.grams += Math.round(g)
        else rec.parts.push({ ingredientId: state.recipeAddIng, grams: Math.round(g) })
        markSaved('레시피 재료 추가')
        showToast(M.ingredient(state.recipeAddIng).name + ' ' + FMT.g(g) + '를 추가했습니다.')
        render()
      })
    }

    // Consult memo auto-draft in memory
    var memoTa = document.getElementById('wb-consult-memo')
    if (memoTa) {
      memoTa.addEventListener('input', function () {
        state.consultDrafts[state.consultBookingId] = memoTa.value
      })
    }
  }

  function toggleRecording() {
    if (state.recording) {
      clearInterval(state.recordingTimer)
      state.recordingTimer = null
      var sec = Math.max(1, state.recordingSec)
      state.recording = false
      state.recordingSec = 0
      D.consult.recordings.unshift({
        id: 'rec' + Date.now(),
        createdAt: D.today + 'T' + nowTimeLabel() + '+09:00',
        durationSeconds: sec,
        bytes: sec * 7800
      })
      markSaved('녹음 저장')
      showToast('녹음(' + FMT.duration(sec) + ')을 목록에 저장했습니다.')
      render()
    } else {
      state.recording = true
      state.recordingSec = 0
      showToast('녹음을 시작했습니다. 보호자 동의를 확인해 주세요.')
      render()
      state.recordingTimer = setInterval(function () {
        state.recordingSec += 1
        var timerEl = document.querySelector('.wb-rec-timer')
        if (timerEl) {
          timerEl.innerHTML = '<span class="wb-status-dot rec"></span>녹음 중 ' + FMT.duration(state.recordingSec)
        }
      }, 1000)
    }
  }

  // =========================================================================
  // Global Keyboard Shortcuts (Ctrl+K, ↑↓, Enter, Esc, I)
  // =========================================================================
  function moveSelection(delta) {
    if (!currentRowList.length) return
    var curIdx = -1
    if (state.page === 'home') {
      curIdx = currentRowList.findIndex(function (r) { return r.kind === state.homeSelected.kind && r.id === state.homeSelected.id })
    } else if (state.page === 'stock') {
      curIdx = currentRowList.findIndex(function (r) { return r.id === state.stockSelectedId })
    } else if (state.page === 'shopping') {
      curIdx = currentRowList.findIndex(function (r) { return r.id === state.shopSelectedId })
    } else if (state.page === 'production') {
      curIdx = currentRowList.findIndex(function (r) { return r.kind === state.prodSelected.kind && r.id === state.prodSelected.id })
    } else if (state.page === 'calendar') {
      curIdx = currentRowList.findIndex(function (r) { return r.id === state.calendarDate })
    } else if (state.page === 'recipes') {
      curIdx = currentRowList.findIndex(function (r) { return r.id === state.recipeId })
    }

    var nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(currentRowList.length - 1, curIdx + delta))
    var target = currentRowList[nextIdx]
    if (!target) return

    if (state.page === 'home') state.homeSelected = { kind: target.kind, id: target.id }
    else if (state.page === 'stock') state.stockSelectedId = target.id
    else if (state.page === 'shopping') state.shopSelectedId = target.id
    else if (state.page === 'production') state.prodSelected = { kind: target.kind, id: target.id }
    else if (state.page === 'calendar') state.calendarDate = target.id
    else if (state.page === 'recipes') state.recipeId = target.id

    render()
    var selEl = document.querySelector('.wb-row.selected, .wb-cal-cell.is-selected')
    if (selEl && selEl.scrollIntoView) selEl.scrollIntoView({ block: 'nearest' })
  }

  document.addEventListener('keydown', function (e) {
    // Ctrl+K / Cmd+K
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      if (state.paletteOpen) closePalette()
      else openPalette()
      return
    }

    // Palette active keyboard handling
    if (state.paletteOpen) {
      var items = buildPaletteItems(state.paletteQuery)
      if (e.key === 'Escape') {
        e.preventDefault()
        closePalette()
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        state.paletteIdx = Math.min(items.length - 1, state.paletteIdx + 1)
        renderPalette()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        state.paletteIdx = Math.max(0, state.paletteIdx - 1)
        renderPalette()
      } else if (e.key === 'Enter' && items[state.paletteIdx]) {
        e.preventDefault()
        executePaletteAction(items[state.paletteIdx].action)
      }
      return
    }

    var tag = document.activeElement && document.activeElement.tagName
    var inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

    if (e.key === 'Escape') {
      if (state.mobileDrawerOpen) {
        state.mobileDrawerOpen = false
        render()
      } else if (isMobile() && state.inspectorOpen) {
        state.inspectorOpen = false
        render()
      } else if (inField) {
        document.activeElement.blur()
      }
      return
    }

    if (inField) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      moveSelection(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      moveSelection(-1)
    } else if (e.key === 'Enter') {
      var insInput = document.querySelector('.wb-inspector input, .wb-inspector select')
      if (insInput) {
        e.preventDefault()
        if (!state.inspectorOpen) {
          state.inspectorOpen = true
          render()
          insInput = document.querySelector('.wb-inspector input, .wb-inspector select')
        }
        if (insInput) {
          insInput.focus()
          if (insInput.select) insInput.select()
        }
      }
    } else if (e.key.toLowerCase() === 'i') {
      e.preventDefault()
      state.inspectorOpen = !state.inspectorOpen
      render()
    }
  })

  // Backdrop click closes palette
  document.getElementById('palette-root').addEventListener('click', function (e) {
    if (e.target.id === 'palette-root') closePalette()
  })

  window.addEventListener('hashchange', function () {
    var p = parseHash()
    if (p !== state.page) navigate(p)
  })

  // Initial load
  navigate(parseHash(), { keepInspector: !isMobile() })
})()
