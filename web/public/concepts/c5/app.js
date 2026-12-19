/* C5. 격자 (Swiss Grid) — MungsManager 정적 디자인 시안 */
(function () {
  'use strict'
  var M = window.MUNGS
  var D = M.data

  var state = {
    role: 'owner',
    route: 'home',
    mobileGroup: 'today',
    // 재고
    stockFrom: D.today,
    stockTo: M.addDays(D.today, 5),
    stockCat: 'all',
    stockOnlyAlert: false,
    stockSort: { col: 'status', dir: 'asc' },
    stockEditId: null,
    // 장보기
    shopFrom: D.today,
    shopTo: M.addDays(D.today, 2),
    shopSort: { col: 'status', dir: 'asc' },
    checkedShop: {},
    // 캘린더
    calDate: D.today,
    // 생산
    prodSort: { col: 'shortage', dir: 'desc' },
    // 레시피
    recipeId: D.recipes[0].id,
    recipeSort: { col: 'grams', dir: 'desc' },
    addPartCat: 'meat',
    // 수업 진행
    consultBookingId: D.consult.bookingId,
    recording: false,
    recSeconds: 0,
    recTimer: null,
    // 카운트 애니메이션 트리거
    animateKpi: false
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }
  function isOwner() { return state.role === 'owner' }

  function toast(msg) {
    var box = document.getElementById('toastRegion')
    var el = document.createElement('div')
    el.className = 'toast'
    el.textContent = msg
    box.appendChild(el)
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el) }, 2600)
  }

  function parseRoute() {
    var raw = (location.hash || '#home').replace(/^#/, '').trim()
    return raw || 'home'
  }

  function visibleNav() {
    return M.nav.map(function (g, idx) {
      var items = g.items.filter(function (it) { return isOwner() || !it.ownerOnly })
      return { id: g.id, no: '0' + (idx + 1), label: g.label, items: items }
    }).filter(function (g) { return g.items.length > 0 })
  }

  function groupOfRoute(route) {
    var groups = visibleNav()
    for (var i = 0; i < groups.length; i++) {
      for (var j = 0; j < groups[i].items.length; j++) {
        if (groups[i].items[j].id === route) return groups[i].id
      }
    }
    return groups[0].id
  }

  var iconCheck = '<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><path d="M2 7.5L5.5 11L12 3" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>'
  var iconMic = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="5.5" y="2" width="5" height="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M5 14.5h6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'

  /* --------------------------------------------------------------------------
     정렬 헬퍼
     -------------------------------------------------------------------------- */
  var statusRank = { short: 0, risk: 1, ok: 2 }

  function sortHead(tableKey, col, label, sortState, extraCls) {
    var act = sortState.col === col
    var tri = act ? (sortState.dir === 'asc' ? '▲' : '▼') : '↕'
    return '<th class="' + (extraCls || '') + '"><button type="button" class="sort-btn' + (act ? ' active' : '') + '" data-sort-table="' + tableKey + '" data-sort-col="' + col + '">' +
      '<span>' + esc(label) + '</span><span class="sort-tri">' + tri + '</span></button></th>'
  }

  function sortList(list, col, dir, getter) {
    var m = dir === 'asc' ? 1 : -1
    return list.slice().sort(function (a, b) {
      var av = getter(a, col), bv = getter(b, col)
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * m
      return String(av).localeCompare(String(bv), 'ko') * m
    })
  }

  /* --------------------------------------------------------------------------
     인라인 가로 막대 차트 (재고 / 필요량+안전)
     -------------------------------------------------------------------------- */
  function renderStockBar(r) {
    var i = r.ingredient
    var denom = r.required + i.safety
    var pct = denom > 0 ? Math.min(100, Math.round((i.stock / denom) * 100)) : 100
    var title = '보유 ' + M.fmt.g(i.stock) + ' / 기준 ' + M.fmt.g(denom) + ' (필요 ' + M.fmt.g(r.required) + ' + 안전 ' + M.fmt.g(i.safety) + ')'
    return '<div class="bar-wrap" title="' + esc(title) + '">' +
      '<div class="bar-track" role="img" aria-label="' + esc(title) + '">' +
      '<div class="bar-fill ' + r.status + '" style="width:' + Math.max(4, pct) + '%"></div>' +
      '</div>' +
      '<div class="bar-cap num"><span>' + M.fmt.g(i.stock) + '</span><span>기준 ' + M.fmt.g(denom) + ' (' + pct + '%)</span></div>' +
      '</div>'
  }

  function renderSimpleBar(val, maxVal, isSignal, leftText, rightText) {
    var pct = maxVal > 0 ? Math.min(100, Math.round((val / maxVal) * 100)) : 0
    return '<div class="bar-wrap" title="' + esc(leftText + ' / ' + rightText) + '">' +
      '<div class="bar-track"><div class="bar-fill' + (isSignal ? ' short' : '') + '" style="width:' + Math.max(pct > 0 ? 4 : 0, pct) + '%"></div></div>' +
      '<div class="bar-cap num"><span>' + esc(leftText) + '</span><span>' + esc(rightText) + '</span></div>' +
      '</div>'
  }

  /* --------------------------------------------------------------------------
     숫자 변경 시 짧은 카운트 애니메이션 (prefers-reduced-motion 존중)
     -------------------------------------------------------------------------- */
  function runCountAnimations() {
    if (!state.animateKpi) return
    state.animateKpi = false
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    document.querySelectorAll('[data-count-to]').forEach(function (el) {
      var target = Number(el.dataset.countTo)
      var suffix = el.dataset.countSuffix || ''
      if (!Number.isFinite(target)) return
      var start = performance.now(), dur = 240
      function tick(now) {
        var t = Math.min(1, (now - start) / dur)
        var cur = Math.round(target * (0.4 + 0.6 * t))
        el.textContent = cur.toLocaleString('ko-KR') + suffix
        if (t < 1) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }

  /* --------------------------------------------------------------------------
     240px 고정 번호 목차 & 모바일 2단 띠 렌더링
     -------------------------------------------------------------------------- */
  function renderChrome() {
    var person = D.people[state.role]
    var groups = visibleNav()
    var activeGroupId = groupOfRoute(state.route)
    var unreadCount = D.notifications.filter(function (n) { return !n.read }).length

    document.getElementById('railMeta').textContent = D.today + ' · ' + person.label + ' ' + person.name
    document.getElementById('railConsult').classList.toggle('active', state.route === 'consult')
    document.getElementById('systemLink').classList.toggle('active', state.route === 'system')
    document.querySelectorAll('.role-switch button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.role === state.role ? 'true' : 'false')
    })

    // 데스크톱 왼쪽 240px 번호 목차 (01~06 항상 펼침)
    document.getElementById('railNav').innerHTML = groups.map(function (g) {
      var isAct = g.id === activeGroupId
      var itemsHtml = g.items.map(function (it) {
        var act = it.id === state.route
        var badge = it.id === 'notifications' && unreadCount > 0 ? '<span class="rail-badge">' + unreadCount + '</span>' : ''
        var off = !it.ready ? '<span class="rail-off">·</span>' : ''
        return '<a class="rail-link' + (act ? ' active' : '') + '" href="#' + it.id + '"><span>' + esc(it.label) + '</span>' + (badge || off) + '</a>'
      }).join('')
      return '<div class="rail-group' + (isAct ? ' active' : '') + '">' +
        '<div class="rail-group-title"><span class="rail-no">' + g.no + '</span><span>' + esc(g.label) + '</span></div>' +
        '<div class="rail-items">' + itemsHtml + '</div></div>'
    }).join('')

    // 모바일 상단 번호 띠 + 하위 메뉴 띠
    var mobG = groups.filter(function (g) { return g.id === state.mobileGroup })[0] ? state.mobileGroup : activeGroupId
    document.getElementById('mobileGroups').innerHTML = groups.map(function (g) {
      return '<button type="button" class="m-group-btn' + (g.id === mobG ? ' active' : '') + '" data-mob-group="' + g.id + '"><span class="m-no">' + g.no + '</span><span>' + esc(g.label) + '</span></button>'
    }).join('')

    var activeMobGroup = groups.filter(function (g) { return g.id === mobG })[0] || groups[0]
    document.getElementById('mobileSubs').innerHTML = activeMobGroup.items.map(function (it) {
      return '<a class="m-sub-link' + (it.id === state.route ? ' active' : '') + '" href="#' + it.id + '">' + esc(it.label) + '</a>'
    }).join('') + '<a class="m-sub-link signal" href="#consult">수업 진행 →</a>'
  }

  /* --------------------------------------------------------------------------
     화면 1: 오늘 (#home)
     -------------------------------------------------------------------------- */
  function renderHome() {
    var s = M.todaySummary()
    var doneCnt = s.bookings.filter(function (x) { return x.booking.status === 'completed' }).length
    var openTasks = s.tasks.filter(function (t) { return !t.done }).length
    var next = s.nextRun

    var pastHtml = s.pastOpen.map(function (v) {
      return '<div class="alert-strip"><div><span>어제 미완료 수업 · ' + M.fmt.date(v.booking.date) + ' ' + v.booking.time + ' ' +
        esc(v.dog.name) + ' (' + esc(v.owner.name) + ') — ' + esc(v.menus[0].recipe.name) + '</span></div>' +
        '<button type="button" class="btn sm" data-complete-booking="' + v.booking.id + '">완료 처리</button></div>'
    }).join('')

    var bkHtml = s.bookings.map(function (v, idx) {
      var bk = v.booking
      var done = bk.status === 'completed'
      return '<li><div class="s-list-main">' +
        '<div class="s-list-title"><span class="orange num">0' + (idx + 1) + '</span> <span class="num">' + bk.time + '</span> · ' + esc(v.dog.name) + ' <span class="muted">(' + esc(v.owner.name) + ')</span></div>' +
        '<div class="s-list-sub">' + esc(v.menus[0].recipe.name) + ' ' + M.fmt.scale(v.menus[0].scale) + ' · 담당 ' + esc(bk.staff) + (bk.note ? ' · ' + esc(bk.note) : '') + (isOwner() ? ' · ' + M.fmt.won(bk.price) : '') + '</div></div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">' +
        '<span class="sig-tag ' + (done ? 'done' : 'planned') + '">' + (done ? '완료' : '예정') + '</span>' +
        '<button type="button" class="btn sm" data-open-consult="' + bk.id + '">진행</button></div></li>'
    }).join('')

    var attnHtml = s.attention.slice(0, 6).map(function (r) {
      return '<tr><td><strong>' + esc(r.ingredient.name) + '</strong><div class="m-meta">' + M.categoryLabel[r.ingredient.category] + '</div></td>' +
        '<td class="bar-cell">' + renderStockBar(r) + '</td>' +
        '<td class="num"><span class="sig-tag ' + r.status + '">' + r.statusLabel + '</span></td></tr>'
    }).join('')

    var notiHtml = s.unread.length ? s.unread.map(function (n) {
      return '<li><div class="s-list-main"><div class="s-list-title orange">' + esc(n.title) + '</div><div class="s-list-sub">' + esc(n.body) + '</div></div>' +
        '<button type="button" class="btn sm" data-read-noti="' + n.id + '" data-go="' + n.screen + '">확인</button></li>'
    }).join('') : '<li class="muted">읽지 않은 알림이 없습니다.</li>'

    var noteHtml = s.notes.length ? s.notes.map(function (n) {
      return '<li><div class="s-list-main">' + esc(n.text) + '</div><span class="muted" style="font-size:12px">' + esc(n.actor) + '</span></li>'
    }).join('') : '<li class="muted">오늘 메모가 없습니다.</li>'

    var taskHtml = s.tasks.map(function (t) {
      return '<li><button type="button" class="sq-check s-list-main" data-toggle-task="' + t.id + '">' +
        '<span class="sq-box' + (t.done ? ' checked' : '') + '">' + (t.done ? iconCheck : '') + '</span>' +
        '<span class="sq-title' + (t.done ? ' done' : '') + '">' + esc(t.title) + '</span></button>' +
        '<span class="muted num" style="font-size:12px;flex-shrink:0">' + esc(t.assignee) + ' · ' + M.fmt.md(t.due) + '</span></li>'
    }).join('')

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">01 / TODAY OVERVIEW · ' + D.today + '</span><h1 class="hero-title">오늘</h1>' +
      '<p class="hero-sub">' + M.fmt.long(D.today) + ' — 수업·재고·생산 핵심 수치</p></div>' +
      '<div class="hero-actions-wrap"><a class="btn signal" href="#consult">수업 진행</a><a class="btn" href="#shopping">장보기</a></div>' +
      '</div>' +
      pastHtml +
      '<div class="kpi-band">' +
      '<div class="kpi-cell"><span class="kpi-label">01 오늘 수업</span><span class="kpi-val" data-count-to="' + s.bookings.length + '" data-count-suffix="건">' + s.bookings.length + '건</span><span class="kpi-note">완료 ' + doneCnt + ' · 예정 ' + (s.bookings.length - doneCnt) + '</span></div>' +
      '<div class="kpi-cell signal"><span class="kpi-label">02 재고 부족 (+5일)</span><span class="kpi-val orange" data-count-to="' + s.stock.counts.short + '" data-count-suffix="종">' + s.stock.counts.short + '종</span><span class="kpi-note">부족 예상 ' + s.stock.counts.risk + '종 · 여유 ' + s.stock.counts.ok + '종</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">03 다음 생산</span><span class="kpi-val">' + (next ? 'D-' + next.dDay : '—') + '</span><span class="kpi-note">' + (next ? esc(next.run.name) + ' (' + M.fmt.md(next.run.startDate) + '–' + M.fmt.md(next.run.endDate) + ')' : '예정 없음') + '</span></div>' +
      '<div class="kpi-cell' + (s.unread.length ? ' signal' : '') + '"><span class="kpi-label">04 읽지 않은 알림</span><span class="kpi-val' + (s.unread.length ? ' orange' : '') + '">' + s.unread.length + '건</span><span class="kpi-note">남은 할 일 ' + openTasks + '건</span></div>' +
      '</div>' +
      '<div class="grid-12">' +
      '<section class="zone span-7">' +
      '<div class="zone-head"><h2>오늘 수업</h2><a class="btn sm" href="#calendar">12월 캘린더 →</a></div>' +
      '<ul class="s-list">' + bkHtml + '</ul>' +
      '<div style="margin-top:28px"><div class="zone-head"><h2>재고 부족 · 예상 (+5일)</h2><a class="btn sm" href="#stock">전체 32종 →</a></div>' +
      '<table class="swiss-table fold-m"><thead><tr><th>재료</th><th>재고 / 필요+안전</th><th class="num">상태</th></tr></thead><tbody>' + attnHtml + '</tbody></table></div>' +
      '</section>' +
      '<section class="zone span-5">' +
      '<div class="zone-head"><h2>읽지 않은 알림</h2><span class="zone-meta num">' + s.unread.length + '</span></div>' +
      '<ul class="s-list">' + notiHtml + '</ul>' +
      (next ? '<div style="margin-top:28px" class="zone signal"><div class="zone-head"><h2>다음 생산 D-' + next.dDay + '</h2><a class="btn sm" href="#production">계획 보기 →</a></div>' +
        '<p style="font-weight:800">' + esc(next.run.name) + ' <span class="muted num">(' + M.fmt.md(next.run.startDate) + '–' + M.fmt.md(next.run.endDate) + ')</span></p>' +
        '<p class="muted" style="font-size:13px;margin-top:4px">' + next.items.map(function (it) { return esc(it.product.name) + ' ' + it.targetQuantity + '개 (' + M.fmt.scale(it.scale) + ')' }).join(' / ') + '</p>' +
        '<p style="font-size:13px;font-weight:700;margin-top:6px"><span class="orange">부족 ' + next.shortCount + '종</span>' + (isOwner() ? ' · 원가 ' + M.fmt.won(next.cost) + ' · 매출 ' + M.fmt.won(next.amount) : '') + '</p></div>' : '') +
      '<div style="margin-top:28px" class="zone"><div class="zone-head"><h2>오늘 메모</h2><span class="zone-meta">' + M.fmt.md(D.today) + '</span></div>' +
      '<ul class="s-list">' + noteHtml + '</ul>' +
      '<form data-add-note="' + D.today + '" style="display:flex;gap:8px;margin-top:10px">' +
      '<input class="s-input" name="text" required maxlength="120" placeholder="오늘 메모 입력..." style="flex:1 1 auto">' +
      '<button type="submit" class="btn primary">추가</button></form></div>' +
      '<div style="margin-top:28px" class="zone"><div class="zone-head"><h2>할 일</h2><span class="zone-meta">~' + M.fmt.md(M.addDays(D.today, 2)) + '</span></div>' +
      '<ul class="s-list">' + taskHtml + '</ul></div>' +
      '</section></div>'
  }

  /* --------------------------------------------------------------------------
     화면 2: 캘린더 (#calendar)
     -------------------------------------------------------------------------- */
  function renderCalendar() {
    var cal = M.calendar(2026, 12)
    var dows = ['SUN 일', 'MON 월', 'TUE 화', 'WED 수', 'THU 목', 'FRI 금', 'SAT 토']
    var selected = null
    var monthBkCount = 0

    var cells = dows.map(function (d) { return '<div class="cal-dow">' + d + '</div>' }).join('')
    cal.weeks.forEach(function (w) {
      w.forEach(function (day) {
        if (day.inMonth) monthBkCount += day.bookings.filter(function (b) { return b.booking.status !== 'cancelled' }).length
        if (day.date === state.calDate) selected = day
        var cls = 'cal-cell' + (!day.inMonth ? ' out' : '') + (day.isToday ? ' today' : '') + (day.date === state.calDate ? ' selected' : '')
        var runs = day.runs.map(function (r) { return '<div class="cal-run ' + r.status + '">' + esc(r.name) + '</div>' }).join('')
        var bks = day.bookings.slice(0, 3).map(function (v) {
          return '<div class="cal-bk ' + v.booking.status + '"><strong>' + esc(v.dog.name) + '</strong> ' + esc(v.owner.name) + '</div>'
        }).join('')
        var notes = day.notes.length ? '<div class="cal-note-tag">' + esc(day.notes[0].text) + '</div>' : ''
        cells += '<button type="button" class="' + cls + '" data-cal-date="' + day.date + '">' +
          '<div class="cal-head-row"><span class="cal-num">' + day.day + '</span></div>' +
          runs + bks + notes + '</button>'
      })
    })

    if (!selected) {
      selected = { date: state.calDate, bookings: M.bookingsOn(state.calDate), notes: D.dayNotes.filter(function (n) { return n.date === state.calDate }), runs: D.productionRuns.filter(function (r) { return r.startDate <= state.calDate && r.endDate >= state.calDate }) }
    }

    var selBks = selected.bookings.length ? selected.bookings.map(function (v) {
      var bk = v.booking
      var stCls = bk.status === 'completed' ? 'done' : bk.status === 'cancelled' ? 'ok' : 'planned'
      var stTxt = bk.status === 'completed' ? '완료' : bk.status === 'cancelled' ? '취소' : '예정'
      return '<li><div class="s-list-main"><div class="s-list-title num">' + bk.time + ' · ' + esc(v.dog.name) + ' <span class="muted">(' + esc(v.owner.name) + ')</span></div>' +
        '<div class="s-list-sub">' + esc(v.menus[0].recipe.name) + ' ' + M.fmt.scale(v.menus[0].scale) + ' · ' + esc(bk.staff) + (bk.note ? ' · ' + esc(bk.note) : '') + (isOwner() ? ' · ' + M.fmt.won(bk.price) : '') + '</div></div>' +
        '<span class="sig-tag ' + stCls + '">' + stTxt + '</span></li>'
    }).join('') : '<li class="muted">등록된 수업이 없습니다.</li>'

    var selNotes = selected.notes.length ? selected.notes.map(function (n) {
      return '<li><div class="s-list-main">' + esc(n.text) + '</div><span class="muted" style="font-size:12px">' + esc(n.actor) + '</span></li>'
    }).join('') : '<li class="muted">등록된 날짜 메모가 없습니다.</li>'

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">02 / MONTHLY CALENDAR</span><h1 class="hero-title num">2026.12</h1>' +
      '<p class="hero-sub">월간 수업 ' + monthBkCount + '건 · 생산 기간 2건 · 날짜를 선택해 상세와 메모를 확인합니다.</p></div>' +
      '<div class="hero-actions-wrap"><button type="button" class="btn primary" data-cal-date="' + D.today + '">오늘 (' + M.fmt.md(D.today) + ')</button></div>' +
      '</div>' +
      '<div class="grid-12">' +
      '<div class="span-8"><div class="cal-grid" role="grid" aria-label="2026년 12월 캘린더">' + cells + '</div></div>' +
      '<section class="zone span-4">' +
      '<div class="zone-head"><h2 class="num">' + M.fmt.date(state.calDate) + '</h2><span class="zone-meta">' + selected.bookings.length + '건</span></div>' +
      selected.runs.map(function (r) {
        return '<div class="alert-strip" style="margin-bottom:14px;' + (r.status === 'completed' ? 'background:#000000' : '') + '"><span>' + esc(r.name) + ' (' + M.fmt.md(r.startDate) + '–' + M.fmt.md(r.endDate) + ')</span></div>'
      }).join('') +
      '<ul class="s-list">' + selBks + '</ul>' +
      '<div style="margin-top:24px"><div class="zone-head"><h2>날짜 메모</h2><span class="zone-meta">' + selected.notes.length + '</span></div>' +
      '<ul class="s-list">' + selNotes + '</ul>' +
      '<form data-add-note="' + state.calDate + '" style="display:flex;gap:8px;margin-top:12px">' +
      '<input class="s-input" name="text" required maxlength="120" placeholder="' + M.fmt.md(state.calDate) + ' 메모 추가..." style="flex:1 1 auto">' +
      '<button type="submit" class="btn primary">저장</button></form></div>' +
      '</section></div>'
  }

  /* --------------------------------------------------------------------------
     화면 3: 재고 (#stock) — 정렬 가능한 열 + 인라인 가로 막대 차트 + 큰 글자 필터
     -------------------------------------------------------------------------- */
  function renderStock() {
    var st = M.stockRows(state.stockFrom, state.stockTo)
    var rows = st.rows.filter(function (r) {
      if (state.stockCat !== 'all' && r.ingredient.category !== state.stockCat) return false
      if (state.stockOnlyAlert && r.status === 'ok') return false
      return true
    })

    rows = sortList(rows, state.stockSort.col, state.stockSort.dir, function (r, col) {
      if (col === 'name') return r.ingredient.name
      if (col === 'category') return M.categoryLabel[r.ingredient.category]
      if (col === 'stock') return r.ingredient.stock
      if (col === 'incoming') return r.ingredient.incoming
      if (col === 'required') return r.required
      if (col === 'safety') return r.ingredient.safety
      if (col === 'ratio') return r.ratio
      return statusRank[r.status]
    })

    var p2 = M.addDays(D.today, 2), p5 = M.addDays(D.today, 5), p7 = M.addDays(D.today, 7)

    var tbody = rows.length ? rows.map(function (r) {
      var i = r.ingredient
      var editing = state.stockEditId === i.id
      var rowHtml = '<tr>' +
        '<td><strong>' + esc(i.name) + '</strong><div class="m-meta">' + M.categoryLabel[i.category] + ' · ' + esc(i.storage) + '</div></td>' +
        '<td class="hide-m muted">' + M.categoryLabel[i.category] + '</td>' +
        '<td class="num"><strong>' + M.fmt.g(i.stock) + '</strong><div class="m-only m-meta">필요 ' + M.fmt.g(r.required) + '</div></td>' +
        '<td class="num hide-m">' + (i.incoming ? M.fmt.g(i.incoming) : '—') + '</td>' +
        '<td class="num hide-m">' + (r.required ? M.fmt.g(r.required) : '—') + '</td>' +
        '<td class="num hide-m muted">' + M.fmt.g(i.safety) + '</td>' +
        '<td class="bar-cell full-m">' + renderStockBar(r) + '</td>' +
        '<td class="num"><span class="sig-tag ' + r.status + '">' + r.statusLabel + '</span></td>' +
        '<td class="num"><button type="button" class="btn sm' + (editing ? ' primary' : '') + '" data-edit-stock="' + i.id + '">' + (editing ? '닫기' : '수정') + '</button></td>' +
        '</tr>'
      if (editing) {
        rowHtml += '<tr class="edit-drawer-row"><td colspan="9">' +
          '<form class="drawer-form" data-save-stock="' + i.id + '">' +
          '<div class="field"><label for="stStock">보유 재고 (g)</label><input id="stStock" name="stock" type="number" min="0" step="1" required value="' + i.stock + '" class="s-input num-in"></div>' +
          '<div class="field"><label for="stInc">입고 예정 (g)</label><input id="stInc" name="incoming" type="number" min="0" step="1" required value="' + i.incoming + '" class="s-input num-in"></div>' +
          '<div class="field"><label for="stSafe">안전재고 (g)</label><input id="stSafe" name="safety" type="number" min="0" step="1" required value="' + i.safety + '" class="s-input num-in"></div>' +
          '<button type="submit" class="btn primary">재고 반영</button>' +
          '<button type="button" class="btn" data-edit-stock="' + i.id + '">취소</button>' +
          '</form></td></tr>'
      }
      return rowHtml
    }).join('') : '<tr><td colspan="9"><div class="empty-box">조건에 맞는 재료가 없습니다.</div></td></tr>'

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">04 / INVENTORY MATRIX · ' + M.fmt.md(state.stockFrom) + '–' + M.fmt.md(state.stockTo) + '</span><h1 class="hero-title">재고</h1>' +
      '<p class="hero-sub">각 행의 가로 막대는 [보유 재고 / (기간 필요량 + 안전재고)] 비율입니다. 열 머리를 눌러 정렬하세요.</p></div>' +
      '<div class="hero-actions-wrap"><a class="btn primary" href="#shopping">장보기 목록 →</a></div>' +
      '</div>' +
      '<div class="kpi-band">' +
      '<div class="kpi-cell signal"><span class="kpi-label">부족 (주황 채움)</span><span class="kpi-val orange" data-count-to="' + st.counts.short + '" data-count-suffix="종">' + st.counts.short + '종</span><span class="kpi-note">보유 &lt; 기간 필요량</span></div>' +
      '<div class="kpi-cell signal"><span class="kpi-label">부족 예상 (주황 빗금)</span><span class="kpi-val" data-count-to="' + st.counts.risk + '" data-count-suffix="종">' + st.counts.risk + '종</span><span class="kpi-note">보유+입고 &lt; 필요+안전</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">여유</span><span class="kpi-val" data-count-to="' + st.counts.ok + '" data-count-suffix="종">' + st.counts.ok + '종</span><span class="kpi-note">전체 ' + D.ingredients.length + '종 기준</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">조회 기간</span><span class="kpi-val sm-val">' + M.fmt.md(state.stockFrom) + '–' + M.fmt.md(state.stockTo) + '</span><span class="kpi-note">예정 수업 + 생산 합산</span></div>' +
      '</div>' +
      '<div class="big-toggles" role="group" aria-label="분류 필터">' +
      '<button type="button" class="big-toggle" data-stock-cat="all" aria-pressed="' + (state.stockCat === 'all') + '">전체</button>' +
      M.categories.map(function (c) {
        return '<button type="button" class="big-toggle" data-stock-cat="' + c.id + '" aria-pressed="' + (state.stockCat === c.id) + '">' + esc(c.label) + '</button>'
      }).join('') +
      '<button type="button" class="big-toggle signal" data-stock-alert="1" aria-pressed="' + state.stockOnlyAlert + '">부족·예상만 (' + (st.counts.short + st.counts.risk) + ')</button>' +
      '</div>' +
      '<div class="control-strip">' +
      '<div class="seg-group" role="group" aria-label="기간 빠른 선택">' +
      '<button type="button" data-stock-range="2" aria-pressed="' + (state.stockFrom === D.today && state.stockTo === p2) + '">+2일</button>' +
      '<button type="button" data-stock-range="5" aria-pressed="' + (state.stockFrom === D.today && state.stockTo === p5) + '">+5일(기본)</button>' +
      '<button type="button" data-stock-range="7" aria-pressed="' + (state.stockFrom === D.today && state.stockTo === p7) + '">+7일</button>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
      '<input class="s-input" type="date" aria-label="재고 시작일" data-stock-date="from" value="' + state.stockFrom + '" style="width:146px">' +
      '<strong>–</strong>' +
      '<input class="s-input" type="date" aria-label="재고 종료일" data-stock-date="to" value="' + state.stockTo + '" style="width:146px">' +
      '</div></div>' +
      '<table class="swiss-table fold-m" aria-label="재고 현황 표">' +
      '<thead><tr>' +
      sortHead('stock', 'name', '재료', state.stockSort) +
      sortHead('stock', 'category', '분류', state.stockSort, 'hide-m') +
      sortHead('stock', 'stock', '보유', state.stockSort, 'num') +
      sortHead('stock', 'incoming', '입고 예정', state.stockSort, 'num hide-m') +
      sortHead('stock', 'required', '필요량', state.stockSort, 'num hide-m') +
      sortHead('stock', 'safety', '안전재고', state.stockSort, 'num hide-m') +
      sortHead('stock', 'ratio', '재고 / 필요+안전', state.stockSort) +
      sortHead('stock', 'status', '상태', state.stockSort, 'num') +
      '<th class="num">수정</th>' +
      '</tr></thead>' +
      '<tbody>' + tbody + '</tbody>' +
      '</table>'
  }

  /* --------------------------------------------------------------------------
     화면 4: 장보기 (#shopping)
     -------------------------------------------------------------------------- */
  function renderShopping() {
    var sh = M.shopping(state.shopFrom, state.shopTo)
    var checkedCnt = 0, checkedAmt = 0, totalPacks = 0
    sh.rows.forEach(function (r) {
      totalPacks += r.packs
      if (state.checkedShop[r.ingredient.id]) { checkedCnt++; checkedAmt += r.amount }
    })
    var p2 = M.addDays(D.today, 2), p5 = M.addDays(D.today, 5), p7 = M.addDays(D.today, 7)

    var suppliersHtml = sh.bySupplier.length ? sh.bySupplier.map(function (sup, sIdx) {
      var sorted = sortList(sup.rows, state.shopSort.col, state.shopSort.dir, function (r, col) {
        if (col === 'name') return r.ingredient.name
        if (col === 'need') return r.need
        if (col === 'packs') return r.packs
        if (col === 'amount') return r.amount
        return statusRank[r.status]
      })
      var rowsHtml = sorted.map(function (r) {
        var i = r.ingredient
        var chk = !!state.checkedShop[i.id]
        return '<tr class="' + (chk ? 'is-checked' : '') + '">' +
          '<td class="no-strike"><button type="button" class="sq-check" data-toggle-shop="' + i.id + '">' +
          '<span class="sq-box' + (chk ? ' checked' : '') + '">' + (chk ? iconCheck : '') + '</span>' +
          '<span><strong>' + esc(i.name) + '</strong><span class="m-only m-meta">' + M.fmt.g(i.packGrams) + ' × ' + r.packs + '팩</span></span>' +
          '</button></td>' +
          '<td class="hide-m"><span class="sig-tag ' + r.status + '">' + r.statusLabel + '</span></td>' +
          '<td class="num hide-m">' + M.fmt.g(r.need) + '</td>' +
          '<td class="num hide-m"><strong>' + r.packs + '팩</strong> <span class="muted">(' + M.fmt.g(r.grams) + ')</span></td>' +
          '<td class="num no-strike"><strong>' + (isOwner() ? M.fmt.won(r.amount) : r.packs + '팩') + '</strong><div class="m-only"><span class="sig-tag ' + r.status + '">' + r.statusLabel + '</span></div></td>' +
          '</tr>'
      }).join('')
      return '<section class="zone span-12">' +
        '<div class="zone-head"><h2><span class="orange num">0' + (sIdx + 1) + '</span> ' + esc(sup.supplier) + '</h2>' +
        '<span class="zone-meta num">' + sup.rows.length + '종' + (isOwner() ? ' · ' + M.fmt.won(sup.amount) : '') + '</span></div>' +
        '<table class="swiss-table fold-m"><thead><tr>' +
        sortHead('shop', 'name', '재료 (체크)', state.shopSort) +
        sortHead('shop', 'status', '상태', state.shopSort, 'hide-m') +
        sortHead('shop', 'need', '부족량', state.shopSort, 'num hide-m') +
        sortHead('shop', 'packs', '포장 × 수량', state.shopSort, 'num hide-m') +
        (isOwner() ? sortHead('shop', 'amount', '예상 금액', state.shopSort, 'num') : '<th class="num">수량</th>') +
        '</tr></thead><tbody>' + rowsHtml + '</tbody>' +
        '<tfoot><tr><td>소계</td><td class="hide-m"></td><td class="hide-m"></td><td class="hide-m"></td><td class="num">' + (isOwner() ? M.fmt.won(sup.amount) : sup.rows.reduce(function (s, x) { return s + x.packs }, 0) + '팩') + '</td></tr></tfoot>' +
        '</table></section>'
    }).join('') : '<div class="span-12"><div class="empty-box">선택 기간에 구매할 부족 재료가 없습니다.</div></div>'

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">04 / SHOPPING LIST · ' + M.fmt.md(state.shopFrom) + '–' + M.fmt.md(state.shopTo) + '</span><h1 class="hero-title">장보기</h1>' +
      '<p class="hero-sub">구매처별 필요 포장 수량을 확인하고 담기 준비를 체크합니다(실제 결제 없음).</p></div>' +
      '<div class="hero-actions-wrap"><button type="button" class="btn signal" data-copy-shop="1">체크 목록 정리</button><a class="btn" href="#stock">재고 확인</a></div>' +
      '</div>' +
      '<div class="kpi-band">' +
      '<div class="kpi-cell signal"><span class="kpi-label">구매 필요 품목</span><span class="kpi-val orange" data-count-to="' + sh.rows.length + '" data-count-suffix="종">' + sh.rows.length + '종</span><span class="kpi-note">' + sh.bySupplier.length + '개 구매처 · 총 ' + totalPacks + '팩</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">장바구니 체크</span><span class="kpi-val">' + checkedCnt + '/' + sh.rows.length + '</span><span class="kpi-note">' + (isOwner() ? '체크분 ' + M.fmt.won(checkedAmt) : '담기 체크 진행') + '</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">' + (isOwner() ? '예상 구매 합계' : '총 포장 팩') + '</span><span class="kpi-val sm-val">' + (isOwner() ? M.fmt.won(sh.amount) : totalPacks + '팩') + '</span><span class="kpi-note">실제 결제 미진행</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">조회 기간</span><span class="kpi-val sm-val">' + M.fmt.md(state.shopFrom) + '–' + M.fmt.md(state.shopTo) + '</span><span class="kpi-note">기본 오늘~+2일</span></div>' +
      '</div>' +
      '<div class="control-strip">' +
      '<div class="seg-group" role="group" aria-label="장보기 기간">' +
      '<button type="button" data-shop-range="2" aria-pressed="' + (state.shopFrom === D.today && state.shopTo === p2) + '">오늘~+2일(기본)</button>' +
      '<button type="button" data-shop-range="5" aria-pressed="' + (state.shopFrom === D.today && state.shopTo === p5) + '">오늘~+5일</button>' +
      '<button type="button" data-shop-range="7" aria-pressed="' + (state.shopFrom === D.today && state.shopTo === p7) + '">오늘~+7일</button>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
      '<input class="s-input" type="date" aria-label="장보기 시작일" data-shop-date="from" value="' + state.shopFrom + '" style="width:146px">' +
      '<strong>–</strong>' +
      '<input class="s-input" type="date" aria-label="장보기 종료일" data-shop-date="to" value="' + state.shopTo + '" style="width:146px">' +
      '</div></div>' +
      '<div class="grid-12">' + suppliersHtml + '</div>'
  }

  /* --------------------------------------------------------------------------
     화면 5: 생산 (#production) — 목표 수량 입력 -> 즉시 배수/재료/원가 재계산
     -------------------------------------------------------------------------- */
  function renderProduction() {
    var pv = M.runPreview('run12')
    var totalTarget = pv.items.reduce(function (s, x) { return s + x.targetQuantity }, 0)
    var totalExpected = pv.items.reduce(function (s, x) { return s + x.expectedQuantity }, 0)

    var itemRows = pv.items.map(function (it, idx) {
      var sugBtns = it.suggestions.map(function (sg) {
        return '<button type="button" class="btn sm" data-set-target="' + idx + ':' + sg.quantity + '">' + M.fmt.scale(sg.scale) + ' (' + sg.quantity + '개)</button>'
      }).join(' ')
      return '<tr>' +
        '<td><strong>' + esc(it.product.name) + '</strong><div class="m-meta">' + esc(it.recipe.name) + ' · 1배 ' + it.unitsPerBatch + '개</div></td>' +
        '<td class="num"><div style="display:inline-flex;align-items:center;gap:6px"><input class="s-input num-in" type="number" min="1" step="1" aria-label="' + esc(it.product.name) + ' 목표 수량" data-prod-target="' + idx + '" value="' + it.targetQuantity + '" style="width:92px"><span>개</span></div></td>' +
        '<td class="num hide-m"><strong>' + M.fmt.scale(it.scale) + '</strong><div class="m-meta">정확 ' + M.fmt.scale(it.exactScale) + '</div></td>' +
        '<td class="num hide-m"><strong>' + it.expectedQuantity + '개</strong> <span class="muted">(+' + it.surplus + ')</span></td>' +
        '<td class="hide-m">' + sugBtns + '</td>' +
        (isOwner() ? '<td class="num hide-m">' + M.fmt.won(it.cost) + '</td><td class="num hide-m"><strong>' + M.fmt.won(it.amount) + '</strong></td>' : '') +
        '</tr>'
    }).join('')

    var sortedNeeds = sortList(pv.needs, state.prodSort.col, state.prodSort.dir, function (n, col) {
      if (col === 'name') return n.ingredient.name
      if (col === 'category') return M.categoryLabel[n.category]
      if (col === 'required') return n.required
      if (col === 'stock') return n.stock + n.incoming
      if (col === 'cost') return n.cost
      return n.shortage
    })

    var maxReq = Math.max(1, sortedNeeds.reduce(function (m, n) { return Math.max(m, n.required + n.reservedBefore) }, 0))
    var needRows = sortedNeeds.map(function (n) {
      var avail = n.stock + n.incoming
      var totalNeed = n.required + n.reservedBefore
      var pct = totalNeed > 0 ? Math.min(100, Math.round((avail / totalNeed) * 100)) : 100
      return '<tr>' +
        '<td><strong>' + esc(n.ingredient.name) + '</strong><div class="m-meta">' + M.categoryLabel[n.category] + '</div></td>' +
        '<td class="hide-m muted">' + M.categoryLabel[n.category] + '</td>' +
        '<td class="num">' + M.fmt.g(n.required) + (n.reservedBefore ? '<div class="m-meta">사전 ' + M.fmt.g(n.reservedBefore) + '</div>' : '') + '</td>' +
        '<td class="num hide-m">' + M.fmt.g(avail) + '</td>' +
        '<td class="bar-cell full-m">' + renderSimpleBar(avail, Math.max(avail, totalNeed, 1), n.shortage > 0, '보유+입고 ' + M.fmt.g(avail), '필요 ' + M.fmt.g(totalNeed) + ' (' + pct + '%)') + '</td>' +
        '<td class="num">' + (n.shortage > 0 ? '<span class="sig-tag short">-' + M.fmt.g(n.shortage) + '</span>' : '<span class="sig-tag ok">충분</span>') + '</td>' +
        (isOwner() ? '<td class="num hide-m">' + M.fmt.won(n.cost) + '</td>' : '') +
        '</tr>'
    }).join('')

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">05 / PRODUCTION RUN · D-' + pv.dDay + '</span><h1 class="hero-title">' + esc(pv.run.name) + '</h1>' +
      '<p class="hero-sub num">' + M.fmt.date(pv.run.startDate) + ' – ' + M.fmt.date(pv.run.endDate) + ' (' + pv.days + '일간) · ' + esc(pv.run.note) + '</p></div>' +
      '<div class="hero-actions-wrap"><a class="btn signal" href="#shopping">부족 재료 장보기 →</a></div>' +
      '</div>' +
      '<div class="kpi-band">' +
      '<div class="kpi-cell"><span class="kpi-label">목표 → 예상 수량</span><span class="kpi-val sm-val" data-count-to="' + totalExpected + '" data-count-suffix="개">' + totalExpected + '개</span><span class="kpi-note">목표 ' + totalTarget + '개 · 여유 +' + (totalExpected - totalTarget) + '개</span></div>' +
      '<div class="kpi-cell' + (pv.shortCount ? ' signal' : '') + '"><span class="kpi-label">부족 재료</span><span class="kpi-val' + (pv.shortCount ? ' orange' : '') + '" data-count-to="' + pv.shortCount + '" data-count-suffix="종">' + pv.shortCount + '종</span><span class="kpi-note">사용 재료 총 ' + pv.needs.length + '종</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">' + (isOwner() ? '재료 원가' : '생산 기간') + '</span><span class="kpi-val sm-val">' + (isOwner() ? M.fmt.won(pv.cost) : pv.days + '일') + '</span><span class="kpi-note">' + (isOwner() ? '배수 올림 기준' : 'D-' + pv.dDay) + '</span></div>' +
      '<div class="kpi-cell"><span class="kpi-label">' + (isOwner() ? '예상 매출' : '품목 수') + '</span><span class="kpi-val sm-val">' + (isOwner() ? M.fmt.won(pv.amount) : pv.items.length + '종') + '</span><span class="kpi-note">' + (isOwner() ? '이익률 ' + M.fmt.pct((pv.amount - pv.cost) / pv.amount) : '목표 수량 즉시 재계산') + '</span></div>' +
      '</div>' +
      '<div class="grid-12">' +
      '<section class="zone span-12"><div class="zone-head"><h2>제품 목표 수량 · 배수 산출</h2><span class="zone-meta">수량을 바꾸면 배수·재료·금액이 즉시 재계산됩니다</span></div>' +
      '<table class="swiss-table fold-m"><thead><tr><th>제품</th><th class="num">목표 수량</th><th class="num hide-m">배수</th><th class="num hide-m">예상 (여유)</th><th class="hide-m">권장 배수</th>' +
      (isOwner() ? '<th class="num hide-m">원가</th><th class="num hide-m">예상 매출</th>' : '') + '</tr></thead>' +
      '<tbody>' + itemRows + '</tbody></table></section>' +
      '<section class="zone span-12"><div class="zone-head"><h2>분류별 필요 재료 · 부족 막대</h2><span class="zone-meta">생산 전 예약 포함</span></div>' +
      '<table class="swiss-table fold-m"><thead><tr>' +
      sortHead('prod', 'name', '재료', state.prodSort) +
      sortHead('prod', 'category', '분류', state.prodSort, 'hide-m') +
      sortHead('prod', 'required', '생산 필요', state.prodSort, 'num') +
      sortHead('prod', 'stock', '보유+입고', state.prodSort, 'num hide-m') +
      '<th>충족 현황</th>' +
      sortHead('prod', 'shortage', '부족', state.prodSort, 'num') +
      (isOwner() ? sortHead('prod', 'cost', '원가', state.prodSort, 'num hide-m') : '') +
      '</tr></thead><tbody>' + needRows + '</tbody>' +
      '<tfoot><tr><td>총 ' + pv.needs.length + '종</td><td class="hide-m"></td><td class="hide-m"></td><td class="hide-m"></td><td class="hide-m"></td><td class="num">' + (pv.shortCount ? '부족 ' + pv.shortCount + '종' : '충분') + '</td>' +
      (isOwner() ? '<td class="num hide-m">' + M.fmt.won(pv.cost) + '</td>' : '') + '</tr></tfoot></table></section>' +
      '</div>'
  }

  /* --------------------------------------------------------------------------
     화면 6: 레시피 (#recipes)
     -------------------------------------------------------------------------- */
  function renderRecipes() {
    var detail = M.recipeDetail(state.recipeId)
    var r = detail.recipe
    var used = {}
    r.parts.forEach(function (p) { used[p.ingredientId] = true })

    var listHtml = D.recipes.map(function (rec, idx) {
      var d = M.recipeDetail(rec.id)
      var act = rec.id === state.recipeId
      return '<button type="button" class="rcp-item' + (act ? ' active' : '') + '" data-select-recipe="' + rec.id + '">' +
        '<span class="rcp-no">0' + (idx + 1) + '</span>' +
        '<div><strong>' + esc(rec.name) + '</strong><div class="muted" style="font-size:12px">v' + rec.version + ' · 재료 ' + rec.parts.length + '종</div></div>' +
        '<div class="num" style="text-align:right"><strong>' + M.fmt.g(rec.yield) + '</strong>' + (isOwner() ? '<div class="muted" style="font-size:12px">' + M.fmt.won(d.cost) + '</div>' : '') + '</div>' +
        '</button>'
    }).join('')

    var flatRows = []
    detail.groups.forEach(function (g) {
      g.rows.forEach(function (row) {
        flatRows.push({ category: g.category, ingredient: row.ingredient, grams: row.grams, cost: row.cost, pct: row.grams / detail.total })
      })
    })
    flatRows = sortList(flatRows, state.recipeSort.col, state.recipeSort.dir, function (row, col) {
      if (col === 'name') return row.ingredient.name
      if (col === 'category') return row.category.label
      if (col === 'cost') return row.cost
      return row.grams
    })

    var rowsHtml = flatRows.map(function (row) {
      return '<tr>' +
        '<td><strong>' + esc(row.ingredient.name) + '</strong><div class="m-only m-meta">' + esc(row.category.label) + '</div></td>' +
        '<td class="hide-m muted">' + esc(row.category.label) + '</td>' +
        '<td class="num"><strong>' + M.fmt.g(row.grams) + '</strong></td>' +
        '<td class="bar-cell full-m">' + renderSimpleBar(row.grams, detail.total, false, M.fmt.pct(row.pct), M.fmt.g(row.grams) + ' / ' + M.fmt.g(detail.total)) + '</td>' +
        (isOwner() ? '<td class="num hide-m">' + M.fmt.won(row.cost) + '</td>' : '') +
        '</tr>'
    }).join('')

    var candidates = D.ingredients.filter(function (i) { return i.category === state.addPartCat && !used[i.id] })

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">05 / RECIPE SPECIFICATION</span><h1 class="hero-title">레시피</h1>' +
      '<p class="hero-sub">목록에서 레시피를 선택하면 분류별 배합 비율 막대와 원가를 확인하고 새 재료를 추가할 수 있습니다.</p></div>' +
      '</div>' +
      '<div class="grid-12">' +
      '<section class="zone span-4"><div class="zone-head"><h2>목록</h2><span class="zone-meta num">' + D.recipes.length + '종</span></div>' + listHtml + '</section>' +
      '<section class="zone span-8">' +
      '<div class="zone-head"><h2>' + esc(r.name) + ' <span class="orange num">v' + r.version + '</span></h2>' +
      '<span class="zone-meta">' + (detail.usedBy.length ? '사용 제품: ' + detail.usedBy.map(function (p) { return esc(p.name) }).join(', ') : '수업 전용') + '</span></div>' +
      '<div class="kpi-band" style="margin-bottom:20px">' +
      '<div class="kpi-cell" style="grid-column:span 4"><span class="kpi-label">투입 중량</span><span class="kpi-val sm-val">' + M.fmt.g(detail.total) + '</span><span class="kpi-note">재료 ' + r.parts.length + '종</span></div>' +
      '<div class="kpi-cell" style="grid-column:span 4"><span class="kpi-label">1배 완성 중량</span><span class="kpi-val sm-val">' + M.fmt.g(r.yield) + '</span><span class="kpi-note">수율 ' + M.fmt.pct(r.yield / detail.total) + '</span></div>' +
      '<div class="kpi-cell' + (isOwner() ? ' signal' : '') + '" style="grid-column:span 4"><span class="kpi-label">' + (isOwner() ? '1배 원가' : '사용 제품') + '</span><span class="kpi-val sm-val' + (isOwner() ? ' orange' : '') + '">' + (isOwner() ? M.fmt.won(detail.cost) : detail.usedBy.length + '종') + '</span><span class="kpi-note">' + (isOwner() ? '100g당 ' + M.fmt.won(detail.cost / (r.yield / 100)) : '1배 기준') + '</span></div>' +
      '</div>' +
      '<p style="padding:12px 14px;background:var(--tint);border-left:4px solid var(--ink);margin-bottom:18px;font-size:13.5px">' + esc(r.method) + '</p>' +
      '<table class="swiss-table fold-m"><thead><tr>' +
      sortHead('recipe', 'name', '재료', state.recipeSort) +
      sortHead('recipe', 'category', '분류', state.recipeSort, 'hide-m') +
      sortHead('recipe', 'grams', '중량', state.recipeSort, 'num') +
      '<th>배합 비율</th>' +
      (isOwner() ? sortHead('recipe', 'cost', '원가', state.recipeSort, 'num hide-m') : '') +
      '</tr></thead><tbody>' + rowsHtml + '</tbody>' +
      '<tfoot><tr><td>합계</td><td class="hide-m"></td><td class="num">' + M.fmt.g(detail.total) + '</td><td class="hide-m">100%</td>' + (isOwner() ? '<td class="num hide-m">' + M.fmt.won(detail.cost) + '</td>' : '') + '</tr></tfoot></table>' +
      '<form class="add-part-grid" data-add-recipe-part="' + r.id + '">' +
      '<div class="field"><label for="c5Cat">01 분류 먼저 선택</label>' +
      '<select id="c5Cat" class="s-select" data-add-part-cat="1">' +
      M.categories.map(function (c) { return '<option value="' + c.id + '"' + (c.id === state.addPartCat ? ' selected' : '') + '>' + esc(c.label) + '</option>' }).join('') +
      '</select></div>' +
      '<div class="field"><label for="c5Ing">02 재료 선택</label>' +
      '<select id="c5Ing" name="ingredientId" class="s-select"' + (candidates.length ? '' : ' disabled') + '>' +
      (candidates.length ? candidates.map(function (i) { return '<option value="' + i.id + '">' + esc(i.name) + ' (' + esc(i.storage) + ')</option>' }).join('') : '<option value="">추가 가능한 재료 없음</option>') +
      '</select></div>' +
      '<div class="field"><label for="c5G">중량 (g)</label><input id="c5G" name="grams" type="number" min="1" step="1" required value="50" class="s-input num-in"></div>' +
      '<button type="submit" class="btn primary"' + (candidates.length ? '' : ' disabled') + '>재료 추가</button>' +
      '</form></section></div>'
  }

  /* --------------------------------------------------------------------------
     화면 7: 수업 진행 (#consult) — 12단 3구역 (4 / 5 / 3)
     -------------------------------------------------------------------------- */
  function renderConsult() {
    var cv = M.consultView()
    var bk = D.bookings.filter(function (b) { return b.id === state.consultBookingId })[0] || cv.view.booking
    var view = M.bookingsOn(bk.date).filter(function (v) { return v.booking.id === bk.id })[0] || cv.view
    var dog = view.dog, owner = view.owner
    var recDetail = M.recipeDetail(bk.menus[0].recipeId)
    var scale = bk.menus[0].scale
    var age = Math.floor((new Date(D.today) - new Date(dog.birthDate)) / (365.25 * 864e5))
    var done = bk.status === 'completed'

    var qHtml = cv.queue.map(function (q, idx) {
      var act = q.booking.id === bk.id
      return '<button type="button" class="q-pill' + (act ? ' active' : '') + '" data-open-consult="' + q.booking.id + '">' +
        '<span class="q-no">0' + (idx + 1) + '</span><span class="num">' + q.booking.time + '</span><span>' + esc(q.dog.name) + '</span>' +
        '<span class="sig-tag ' + (q.booking.status === 'completed' ? 'done' : 'planned') + '">' + (q.booking.status === 'completed' ? '완료' : '예정') + '</span></button>'
    }).join('')

    var histHtml = cv.history.map(function (h) {
      return '<li><div class="s-list-main"><div class="s-list-sub num" style="font-weight:700">' + M.fmt.date(h.date) + '</div><div style="margin-top:3px">' + esc(h.text) + '</div></div></li>'
    }).join('')

    var recHtml = cv.recordings.map(function (rec) {
      return '<li><div class="s-list-main"><div class="s-list-title num">' + rec.createdAt.slice(0, 10) + ' ' + rec.createdAt.slice(11, 16) + '</div>' +
        '<div class="s-list-sub num">' + M.fmt.duration(rec.durationSeconds) + ' · ' + (rec.bytes / 1e6).toFixed(1) + 'MB</div></div>' +
        '<span class="sig-tag done">저장됨</span></li>'
    }).join('')

    var partsHtml = ''
    recDetail.groups.forEach(function (g) {
      g.rows.forEach(function (row) {
        partsHtml += '<tr><td><strong>' + esc(row.ingredient.name) + '</strong><div class="m-meta">' + esc(g.category.label) + '</div></td>' +
          '<td class="num"><strong>' + M.fmt.g(Math.round(row.grams * scale)) + '</strong></td></tr>'
      })
    })

    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">02 / LIVE CONSULTATION · ' + bk.date + ' ' + bk.time + '</span>' +
      '<h1 class="hero-title">' + esc(dog.name) + ' <span class="muted" style="font-weight:400;font-size:28px">' + esc(owner.name) + '</span></h1>' +
      '<p class="hero-sub">' + esc(recDetail.recipe.name) + ' ' + M.fmt.scale(scale) + ' · 담당 ' + esc(bk.staff) + (isOwner() ? ' · ' + M.fmt.won(bk.price) : '') + '</p></div>' +
      '<div class="hero-actions-wrap"><button type="button" class="btn ' + (done ? '' : 'signal') + '" data-toggle-complete="' + bk.id + '">' + (done ? '수업 완료됨 (되돌리기)' : '수업 완료 처리') + '</button></div>' +
      '</div>' +
      '<div class="consult-queue" aria-label="오늘 수업 순서">' + qHtml + '</div>' +
      '<div class="grid-12">' +
      '<section class="zone span-4">' +
      '<div class="zone-head"><h2>강아지 프로필</h2><span class="zone-meta">' + esc(dog.breed) + '</span></div>' +
      '<div class="kpi-band" style="margin-bottom:16px">' +
      '<div class="kpi-cell" style="grid-column:span 6"><span class="kpi-label">현재 체중</span><span class="kpi-val sm-val">' + dog.weight + 'kg</span><span class="kpi-note">목표 ' + dog.targetWeight + 'kg</span></div>' +
      '<div class="kpi-cell" style="grid-column:span 6"><span class="kpi-label">나이 · 성별</span><span class="kpi-val sm-val">' + age + '살</span><span class="kpi-note">' + (dog.sex === 'female' ? '여아' : '남아') + '</span></div>' +
      '</div>' +
      '<ul class="s-list">' +
      '<li><span class="muted">알레르기</span><strong>' + (dog.allergies.length ? '<span class="orange">' + esc(dog.allergies.join(', ')) + '</span>' : '없음') + '</strong></li>' +
      '<li><span class="muted">선호 재료</span><strong>' + esc(dog.preferred.join(', ') || '없음') + '</strong></li>' +
      '<li><span class="muted">특이사항</span><span>' + esc(dog.note || '없음') + (dog.medicalNote ? ' · <strong class="orange">' + esc(dog.medicalNote) + '</strong>' : '') + '</span></li>' +
      '<li><span class="muted">연락처</span><span class="num">' + esc(owner.contact) + '</span></li>' +
      '</ul>' +
      '<div style="margin-top:24px"><div class="zone-head"><h2>이전 기록</h2><span class="zone-meta">' + cv.history.length + '건</span></div>' +
      '<ul class="s-list">' + histHtml + '</ul></div>' +
      '</section>' +
      '<section class="zone span-5">' +
      '<div class="zone-head"><h2>상담 메모</h2><span class="zone-meta">실시간 입력</span></div>' +
      '<form data-save-consult="1">' +
      '<textarea class="s-textarea" name="draft" rows="9" aria-label="상담 메모">' + esc(D.consult.draft) + '</textarea>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px;flex-wrap:wrap">' +
      '<span class="muted" style="font-size:12px">세션 메모리에 즉시 반영됩니다.</span>' +
      '<button type="submit" class="btn primary">메모 저장</button></div></form>' +
      '<div class="rec-box' + (state.recording ? ' live' : '') + '">' +
      '<div class="rec-clock num"><span class="rec-sq"></span><span id="c5RecClock">' + (state.recording ? M.fmt.duration(state.recSeconds) : '0분 00초') + '</span></div>' +
      '<button type="button" class="btn ' + (state.recording ? 'signal' : 'primary') + '" data-toggle-rec="1">' + iconMic + (state.recording ? '녹음 중지 · 저장' : '녹음 켜기') + '</button>' +
      '</div>' +
      '<div class="zone-head" style="margin-top:20px"><h2>녹음 목록</h2><span class="zone-meta num">' + cv.recordings.length + '건</span></div>' +
      '<ul class="s-list">' + recHtml + '</ul>' +
      '</section>' +
      '<section class="zone span-3">' +
      '<div class="zone-head"><h2>계량표</h2><span class="zone-meta">' + M.fmt.scale(scale) + '</span></div>' +
      '<p style="font-weight:800;margin-bottom:8px">' + esc(recDetail.recipe.name) + ' <span class="orange">v' + recDetail.recipe.version + '</span></p>' +
      '<table class="swiss-table"><thead><tr><th>재료</th><th class="num">중량</th></tr></thead><tbody>' + partsHtml + '</tbody>' +
      '<tfoot><tr><td>합계</td><td class="num">' + M.fmt.g(Math.round(recDetail.total * scale)) + '</td></tr></tfoot></table>' +
      '<p class="muted" style="font-size:12.5px;margin-top:12px">' + esc(recDetail.recipe.method) + '</p>' +
      '</section></div>'
  }

  /* --------------------------------------------------------------------------
     화면 8: 구성 요소 견본 (#system)
     -------------------------------------------------------------------------- */
  function renderSystem() {
    var tokens = [
      { name: '배경 --bg', hex: '#FFFFFF', note: '순백 지면' },
      { name: '검정 --ink', hex: '#000000', note: '글자·4px 괘선·주 버튼' },
      { name: '회색 --muted', hex: '#6B6B6B', note: '보조 라벨·비활성' },
      { name: '선 --rule', hex: '#E5E5E5', note: '표 행선·막대 트랙' },
      { name: '신호 주황 --orange', hex: '#FF4F00', note: '유일한 유채색(부족·수업 진행)' }
    ]
    return '' +
      '<div class="hero-header">' +
      '<div class="hero-title-wrap"><span class="hero-kicker">00 / SWISS GRID DESIGN SYSTEM</span><h1 class="hero-title">구성 요소</h1>' +
      '<p class="hero-sub">흑백 + 신호 주황 #FF4F00, 4px 검정 괘선, 2px 테두리 입력, 정렬 가능한 표와 인라인 가로 막대 견본입니다.</p></div>' +
      '<div class="hero-actions-wrap"><button type="button" class="btn signal" data-demo-toast="1">토스트 표시</button></div>' +
      '</div>' +
      '<div class="grid-12">' +
      '<section class="zone span-12"><div class="zone-head"><h2>01 색 토큰</h2><span class="zone-meta">흑백 + 주황 1색</span></div>' +
      '<div class="swatch-row">' + tokens.map(function (t) {
        return '<div class="swatch-card"><div class="swatch-box" style="background:' + t.hex + '"></div><strong>' + t.name + '</strong><div class="muted num" style="font-size:12px">' + t.hex + ' · ' + t.note + '</div></div>'
      }).join('') + '</div></section>' +
      '<section class="zone span-6"><div class="zone-head"><h2>02 글자 단계</h2><span class="zone-meta">Pretendard 700–800</span></div>' +
      '<ul class="s-list">' +
      '<li><span style="font-size:44px;font-weight:800;letter-spacing:-0.035em;line-height:1">제목 52px</span><span class="muted num">H1 · 800</span></li>' +
      '<li><span style="font-size:34px;font-weight:800;letter-spacing:-0.03em" class="num">841,600원</span><span class="muted num">KPI · tabular</span></li>' +
      '<li><span style="font-size:24px;font-weight:800">구역 제목 24px</span><span class="muted num">H2 · 800</span></li>' +
      '<li><span style="font-size:14px">본문 14px · 크기와 굵기, 4px 검정 괘선만으로 위계를 만듭니다.</span><span class="muted num">Body · 14px</span></li>' +
      '</ul></section>' +
      '<section class="zone span-6"><div class="zone-head"><h2>03 버튼 · 상태 표시</h2><span class="zone-meta">모서리 0</span></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:18px">' +
      '<button type="button" class="btn primary">주 버튼</button>' +
      '<button type="button" class="btn">보조 버튼</button>' +
      '<button type="button" class="btn signal">신호 / 위험</button>' +
      '<button type="button" class="btn" disabled>비활성</button>' +
      '</div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
      '<span class="sig-tag short">부족</span>' +
      '<span class="sig-tag risk">부족 예상</span>' +
      '<span class="sig-tag ok">여유</span>' +
      '<span class="sig-tag done">완료</span>' +
      '<span class="sig-tag planned">예정</span>' +
      '</div></section>' +
      '<section class="zone span-6"><div class="zone-head"><h2>04 입력 (2px 검정 테두리)</h2></div>' +
      '<div class="grid-12" style="row-gap:14px">' +
      '<div class="field span-6"><label for="sTxt">텍스트</label><input id="sTxt" class="s-input" value="오리 고구마 머핀"></div>' +
      '<div class="field span-6"><label for="sNum">숫자 (g)</label><input id="sNum" class="s-input num-in" type="number" value="960"></div>' +
      '<div class="field span-6"><label for="sDate">날짜</label><input id="sDate" class="s-input" type="date" value="' + D.today + '"></div>' +
      '<div class="field span-6"><label for="sSel">선택</label><select id="sSel" class="s-select"><option>육류·생선</option><option>채소·과일</option></select></div>' +
      '<div class="field span-12"><label for="sErr">오류 상태</label><input id="sErr" class="s-input is-error" value="-100"><span class="field-err">0 이상의 정수를 입력해 주세요.</span></div>' +
      '</div></section>' +
      '<section class="zone span-6"><div class="zone-head"><h2>05 인라인 막대 · 빈 화면</h2></div>' +
      '<table class="swiss-table" style="margin-bottom:18px"><thead><tr><th>재료</th><th>재고 / 기준</th><th class="num">상태</th></tr></thead><tbody>' +
      '<tr><td><strong>닭가슴살</strong></td><td class="bar-cell">' + renderStockBar(M.stockRows(D.today, M.addDays(D.today, 5)).rows[0]) + '</td><td class="num"><span class="sig-tag short">부족</span></td></tr>' +
      '<tr><td><strong>오리안심</strong></td><td class="bar-cell">' + renderStockBar(M.stockRows(D.today, M.addDays(D.today, 5)).rows[2]) + '</td><td class="num"><span class="sig-tag risk">부족 예상</span></td></tr>' +
      '</tbody></table>' +
      '<div class="empty-box">조건에 맞는 데이터가 없습니다.</div>' +
      '</section></div>'
  }

  function renderOutOfScope(route) {
    var label = route
    M.nav.forEach(function (g) { g.items.forEach(function (it) { if (it.id === route) label = it.label }) })
    return '' +
      '<div class="hero-header"><div class="hero-title-wrap"><span class="hero-kicker">OUT OF CONCEPT SCOPE</span><h1 class="hero-title">' + esc(label) + '</h1>' +
      '<p class="hero-sub">시안 비교 단계에서는 핵심 7개 화면과 구성 요소 견본을 제공합니다.</p></div></div>' +
      '<div class="empty-box">' +
      '<p style="color:#000000;font-size:16px;margin-bottom:10px">이 화면은 시안 범위 밖 화면입니다.</p>' +
      '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:16px">' +
      '<a class="btn primary" href="#home">01 오늘</a><a class="btn" href="#calendar">02 캘린더</a>' +
      '<a class="btn" href="#stock">04 재고</a><a class="btn" href="#shopping">04 장보기</a>' +
      '<a class="btn" href="#production">05 생산</a><a class="btn" href="#recipes">05 레시피</a>' +
      '<a class="btn signal" href="#consult">수업 진행</a><a class="btn" href="#system">00 구성 요소</a>' +
      '</div></div>'
  }

  function render() {
    state.route = parseRoute()
    if (!isOwner()) {
      var blocked = false
      M.nav.forEach(function (g) { g.items.forEach(function (it) { if (it.id === state.route && it.ownerOnly) blocked = true }) })
      if (blocked) { location.hash = '#home'; return }
    }
    state.mobileGroup = groupOfRoute(state.route)
    renderChrome()

    var app = document.getElementById('app')
    var html = ''
    if (state.route === 'home') html = renderHome()
    else if (state.route === 'calendar') html = renderCalendar()
    else if (state.route === 'stock') html = renderStock()
    else if (state.route === 'shopping') html = renderShopping()
    else if (state.route === 'production') html = renderProduction()
    else if (state.route === 'recipes') html = renderRecipes()
    else if (state.route === 'consult') html = renderConsult()
    else if (state.route === 'system') html = renderSystem()
    else html = renderOutOfScope(state.route)

    app.innerHTML = html
    runCountAnimations()
  }

  /* --------------------------------------------------------------------------
     이벤트 바인딩
     -------------------------------------------------------------------------- */
  document.querySelector('.role-switch').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-role]')
    if (!b) return
    state.role = b.dataset.role
    toast(D.people[state.role].label + ' (' + D.people[state.role].name + ') 모드로 전환했습니다.')
    render()
  })

  document.getElementById('mobileGroups').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-mob-group]')
    if (!b) return
    state.mobileGroup = b.dataset.mobGroup
    renderChrome()
  })

  document.getElementById('app').addEventListener('click', function (e) {
    var t = e.target.closest('[data-sort-table],[data-complete-booking],[data-open-consult],[data-read-noti],[data-toggle-task],[data-cal-date],[data-stock-cat],[data-stock-alert],[data-stock-range],[data-edit-stock],[data-shop-range],[data-toggle-shop],[data-copy-shop],[data-set-target],[data-select-recipe],[data-toggle-complete],[data-toggle-rec],[data-demo-toast]')
    if (!t) return

    if (t.dataset.sortTable) {
      var key = t.dataset.sortTable + 'Sort'
      var cur = state[key], col = t.dataset.sortCol
      state[key] = cur.col === col ? { col: col, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { col: col, dir: 'asc' }
      render()
    } else if (t.dataset.completeBooking) {
      var bk = D.bookings.filter(function (b) { return b.id === t.dataset.completeBooking })[0]
      if (bk) { bk.status = 'completed'; state.animateKpi = true; toast('미완료 수업을 완료 처리했습니다.'); render() }
    } else if (t.dataset.openConsult) {
      state.consultBookingId = t.dataset.openConsult
      if (state.route !== 'consult') location.hash = '#consult'
      else render()
    } else if (t.dataset.readNoti) {
      var n = D.notifications.filter(function (x) { return x.id === t.dataset.readNoti })[0]
      if (n) n.read = true
      toast('알림을 확인했습니다.')
      if (t.dataset.go) location.hash = '#' + t.dataset.go
      else render()
    } else if (t.dataset.toggleTask) {
      var tk = D.tasks.filter(function (x) { return x.id === t.dataset.toggleTask })[0]
      if (tk) { tk.done = !tk.done; toast(tk.done ? '할 일을 완료했습니다.' : '할 일을 다시 열었습니다.'); render() }
    } else if (t.dataset.calDate) {
      state.calDate = t.dataset.calDate
      render()
    } else if (t.dataset.stockCat) {
      state.stockCat = t.dataset.stockCat
      render()
    } else if (t.dataset.stockAlert) {
      state.stockOnlyAlert = !state.stockOnlyAlert
      render()
    } else if (t.dataset.stockRange) {
      state.stockFrom = D.today
      state.stockTo = M.addDays(D.today, Number(t.dataset.stockRange))
      state.animateKpi = true
      render()
    } else if (t.dataset.editStock) {
      state.stockEditId = state.stockEditId === t.dataset.editStock ? null : t.dataset.editStock
      render()
    } else if (t.dataset.shopRange) {
      state.shopFrom = D.today
      state.shopTo = M.addDays(D.today, Number(t.dataset.shopRange))
      state.animateKpi = true
      render()
    } else if (t.dataset.toggleShop) {
      state.checkedShop[t.dataset.toggleShop] = !state.checkedShop[t.dataset.toggleShop]
      render()
    } else if (t.dataset.copyShop) {
      var sh = M.shopping(state.shopFrom, state.shopTo)
      var cnt = sh.rows.filter(function (r) { return state.checkedShop[r.ingredient.id] }).length
      toast(cnt > 0 ? '체크한 ' + cnt + '종 장바구니 목록을 정리했습니다(결제 없음).' : '전체 ' + sh.rows.length + '종 장보기 목록을 정리했습니다.')
    } else if (t.dataset.setTarget) {
      var sp = t.dataset.setTarget.split(':')
      var run = D.productionRuns.filter(function (r) { return r.id === 'run12' })[0]
      if (run && run.items[+sp[0]]) {
        run.items[+sp[0]].targetQuantity = +sp[1]
        state.animateKpi = true
        toast('권장 수량(' + sp[1] + '개)으로 재계산했습니다.')
        render()
      }
    } else if (t.dataset.selectRecipe) {
      state.recipeId = t.dataset.selectRecipe
      render()
    } else if (t.dataset.toggleComplete) {
      var cbk = D.bookings.filter(function (b) { return b.id === t.dataset.toggleComplete })[0]
      if (cbk) {
        cbk.status = cbk.status === 'completed' ? 'planned' : 'completed'
        toast(cbk.status === 'completed' ? '수업을 완료 처리했습니다.' : '수업을 예정으로 되돌렸습니다.')
        render()
      }
    } else if (t.dataset.toggleRec) {
      if (!state.recording) {
        state.recording = true
        state.recSeconds = 0
        state.recTimer = setInterval(function () {
          state.recSeconds += 1
          var ck = document.getElementById('c5RecClock')
          if (ck) ck.textContent = M.fmt.duration(state.recSeconds)
        }, 1000)
        toast('상담 녹음을 시작했습니다.')
        render()
      } else {
        clearInterval(state.recTimer)
        state.recTimer = null
        state.recording = false
        var dur = Math.max(1, state.recSeconds)
        D.consult.recordings.unshift({
          id: 'rec' + (D.consult.recordings.length + 1),
          createdAt: D.today + 'T13:36:00+09:00',
          durationSeconds: dur,
          bytes: dur * 8000
        })
        toast('녹음(' + M.fmt.duration(dur) + ')을 저장했습니다.')
        render()
      }
    } else if (t.dataset.demoToast) {
      toast('격자(Swiss Grid) 시안의 알림 메시지입니다.')
    }
  })

  document.getElementById('app').addEventListener('change', function (e) {
    var el = e.target
    if (el.dataset.stockDate === 'from' && el.value) {
      state.stockFrom = el.value
      if (state.stockTo < state.stockFrom) state.stockTo = state.stockFrom
      state.animateKpi = true
      render()
    } else if (el.dataset.stockDate === 'to' && el.value) {
      state.stockTo = el.value
      if (state.stockFrom > state.stockTo) state.stockFrom = state.stockTo
      state.animateKpi = true
      render()
    } else if (el.dataset.shopDate === 'from' && el.value) {
      state.shopFrom = el.value
      if (state.shopTo < state.shopFrom) state.shopTo = state.shopFrom
      state.animateKpi = true
      render()
    } else if (el.dataset.shopDate === 'to' && el.value) {
      state.shopTo = el.value
      if (state.shopFrom > state.shopTo) state.shopFrom = state.shopTo
      state.animateKpi = true
      render()
    } else if (el.dataset.prodTarget != null) {
      var val = Math.round(Number(el.value))
      var run = D.productionRuns.filter(function (r) { return r.id === 'run12' })[0]
      if (run && run.items[+el.dataset.prodTarget] && Number.isFinite(val) && val >= 1) {
        run.items[+el.dataset.prodTarget].targetQuantity = val
        state.animateKpi = true
        toast('목표 수량을 ' + val + '개로 재계산했습니다.')
        render()
      }
    } else if (el.dataset.addPartCat) {
      state.addPartCat = el.value
      render()
    }
  })

  document.getElementById('app').addEventListener('submit', function (e) {
    var f = e.target
    if (f.dataset.addNote) {
      e.preventDefault()
      var txt = String(new FormData(f).get('text') || '').trim()
      if (!txt) return
      D.dayNotes.push({ id: 'n' + (D.dayNotes.length + 1), date: f.dataset.addNote, text: txt, actor: D.people[state.role].name })
      toast(M.fmt.md(f.dataset.addNote) + ' 메모를 저장했습니다.')
      render()
    } else if (f.dataset.saveStock) {
      e.preventDefault()
      var fd = new FormData(f)
      var ing = M.ingredient(f.dataset.saveStock)
      var stock = Number(fd.get('stock')), incoming = Number(fd.get('incoming')), safety = Number(fd.get('safety'))
      if (!ing || stock < 0 || incoming < 0 || safety < 0) {
        toast('0 이상의 숫자를 입력해 주세요.')
        return
      }
      ing.stock = Math.round(stock)
      ing.incoming = Math.round(incoming)
      ing.safety = Math.round(safety)
      state.stockEditId = null
      state.animateKpi = true
      toast(ing.name + ' 재고를 ' + M.fmt.g(ing.stock) + '으로 반영했습니다.')
      render()
    } else if (f.dataset.addRecipePart) {
      e.preventDefault()
      var fd2 = new FormData(f)
      var ingId = String(fd2.get('ingredientId') || ''), grams = Number(fd2.get('grams'))
      if (!ingId || !Number.isFinite(grams) || grams < 1) {
        toast('재료와 중량(1g 이상)을 확인해 주세요.')
        return
      }
      var rec = M.recipe(f.dataset.addRecipePart)
      if (rec) {
        rec.parts.push({ ingredientId: ingId, grams: Math.round(grams) })
        toast(M.ingredient(ingId).name + ' ' + M.fmt.g(Math.round(grams)) + '을 추가했습니다.')
        render()
      }
    } else if (f.dataset.saveConsult) {
      e.preventDefault()
      D.consult.draft = String(new FormData(f).get('draft') || '')
      toast('상담 메모를 저장했습니다.')
    }
  })

  window.addEventListener('hashchange', function () {
    state.stockEditId = null
    render()
  })

  render()
})()
