/* C1. 장부 (Ledger) — MungsManager 정적 디자인 시안 */
(function () {
  'use strict'
  var M = window.MUNGS
  var D = M.data

  // 현재 앱(web/src/main.tsx navigation)과 동일한 1단계 메뉴(19개) — 서브 메뉴 없음
  // 수업 진행(#consult)은 마스트헤드 우측 주홍 진입점으로 별도 유지
  var FLAT_NAV = [
    { id: 'home', label: '홈', ready: true },
    { id: 'calendar', label: '캘린더', ready: true },
    { id: 'bookings', label: '예약 관리', ready: false },
    { id: 'prep', label: '수업 준비', ready: false },
    { id: 'shopping', label: '장보기', ready: true },
    { id: 'stock', label: '재고 관리', ready: true },
    { id: 'tasks', label: '업무', ready: false },
    { id: 'recipes', label: '레시피 관리', ready: true },
    { id: 'dogs', label: '고객·강아지', ready: false },
    { id: 'production', label: '생산 관리', ready: true },
    { id: 'orders', label: '주문 관리', ready: false },
    { id: 'reports', label: '월간 리포트', ready: false, ownerOnly: true },
    { id: 'assistant', label: '업무 비서', ready: false },
    { id: 'audit', label: '변경 이력', ready: false, ownerOnly: true },
    { id: 'install', label: '홈 화면에 추가하기', ready: false },
    { id: 'catalog', label: '구매처·가격', ready: false, ownerOnly: true },
    { id: 'nutrition', label: '영양 분석', ready: false },
    { id: 'settlement', label: '정산', ready: false, ownerOnly: true },
    { id: 'notifications', label: '알림', ready: false }
  ]
  var MOBILE_TABS = [
    { id: 'home', label: '홈' },
    { id: 'calendar', label: '캘린더' },
    { id: 'prep', label: '수업 준비' },
    { id: 'shopping', label: '장보기' },
    { id: 'more', label: '더보기' }
  ]

  var state = {
    role: 'owner', // 'owner' | 'staff'
    route: 'home',
    // 재고 화면
    stockFrom: D.today,
    stockTo: M.addDays(D.today, 5),
    stockCat: 'all',
    stockOnlyAlert: false,
    // 장보기 화면
    shopFrom: D.today,
    shopTo: M.addDays(D.today, 2),
    checkedShop: {},
    // 캘린더 화면
    calYear: Number(D.today.slice(0, 4)),
    calMonth: Number(D.today.slice(5, 7)),
    calDate: D.today,
    calMobileMode: 'a', // 'a' (달력+그날 목록) | 'b' (주 단위 일정 목록)
    pendingScrollToday: false,
    // 레시피 화면
    recipeId: D.recipes[0].id,
    addPartCat: 'meat',
    // 수업 진행 화면
    consultBookingId: D.consult.bookingId,
    recording: false,
    recSeconds: 0,
    recTimer: null,
    // 인라인 셀 편집 상태
    editingKey: null,
    flashedKey: null,
    // 견본 화면 오류 데모
    sysErr: true
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function isOwner() { return state.role === 'owner' }
  function money(n) { return isOwner() ? M.fmt.won(n) : '—' }

  function toast(msg) {
    var box = document.getElementById('toastRegion')
    var el = document.createElement('div')
    el.className = 'toast'
    el.textContent = msg
    box.appendChild(el)
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el)
    }, 2600)
  }

  function flashRow(key) {
    state.flashedKey = key
    setTimeout(function () {
      if (state.flashedKey === key) state.flashedKey = null
    }, 1600)
  }

  function parseRoute() {
    var raw = (location.hash || '#home').replace(/^#/, '').trim()
    return raw || 'home'
  }

  function visibleFlatNav() {
    return FLAT_NAV.filter(function (it) { return isOwner() || !it.ownerOnly })
  }

  var iconPencil = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2.5l2 2L5 13H3v-2l8.5-8.5z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'
  var iconCheck = '<svg viewBox="0 0 14 14" width="11" height="11" aria-hidden="true"><path d="M2.5 7.5L5.5 10.5L11.5 3.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
  var iconMic = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="5.5" y="2" width="5" height="8" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M5.5 14.5h5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'

  /* --------------------------------------------------------------------------
     마스트헤드, PC 좌측 1단계 색인, 모바일 하단 5칸 막대 렌더링
     -------------------------------------------------------------------------- */
  function renderChrome() {
    var person = D.people[state.role]
    document.getElementById('mastheadDate').textContent = M.fmt.long(D.today)
    document.getElementById('mastheadRole').textContent = person.label + ' · ' + person.name
    document.getElementById('consultEntry').classList.toggle('active', state.route === 'consult')
    document.getElementById('systemLink').classList.toggle('active', state.route === 'system')

    document.querySelectorAll('.role-switch button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.role === state.role ? 'true' : 'false')
    })

    var items = visibleFlatNav()
    var unreadCount = D.notifications.filter(function (n) { return !n.read }).length

    var idxEl = document.getElementById('ledgerIndex')
    idxEl.innerHTML = items.map(function (it) {
      var act = it.id === state.route
      var badge = it.id === 'notifications' && unreadCount > 0 ? '<span class="index-badge">' + unreadCount + '</span>' : ''
      return '<a class="index-link' + (act ? ' active' : '') + (!it.ready ? ' is-out' : '') + '" href="#' + it.id + '"' + (act ? ' aria-current="page"' : '') + '><span>' + esc(it.label) + '</span>' + badge + '</a>'
    }).join('')

    var primaryTabs = { home: true, calendar: true, prep: true, shopping: true }
    var tabEl = document.getElementById('mobileTabbar')
    tabEl.innerHTML = MOBILE_TABS.map(function (tb) {
      var act = tb.id === 'more'
        ? (state.route === 'more' || (!primaryTabs[state.route] && state.route !== 'consult'))
        : (state.route === tb.id)
      return '<a class="mobile-tab' + (act ? ' active' : '') + '" href="#' + tb.id + '"' + (act ? ' aria-current="page"' : '') + '>' + esc(tb.label) + '</a>'
    }).join('')
  }

  /* --------------------------------------------------------------------------
     인라인 셀 편집 공통 헬퍼
     -------------------------------------------------------------------------- */
  function renderEditableNum(key, val, unit, ariaLabel) {
    if (state.editingKey === key) {
      return '<input class="inline-edit-input" type="number" inputmode="numeric" min="0" step="1" data-edit-key="' + esc(key) + '" aria-label="' + esc(ariaLabel) + '" value="' + val + '">'
    }
    return '<button type="button" class="editable-cell" data-start-edit="' + esc(key) + '" aria-label="' + esc(ariaLabel) + ' 수정">' + esc(M.fmt[unit](val)) + iconPencil + '</button>'
  }

  function renderEditableInt(key, val, suffix, ariaLabel) {
    if (state.editingKey === key) {
      return '<input class="inline-edit-input" type="number" inputmode="numeric" min="1" step="1" data-edit-key="' + esc(key) + '" aria-label="' + esc(ariaLabel) + '" value="' + val + '">'
    }
    return '<button type="button" class="editable-cell" data-start-edit="' + esc(key) + '" aria-label="' + esc(ariaLabel) + ' 수정">' + val.toLocaleString('ko-KR') + suffix + iconPencil + '</button>'
  }

  /* --------------------------------------------------------------------------
     화면 1: 오늘 (#home)
     -------------------------------------------------------------------------- */
  function renderHome() {
    var s = M.todaySummary()
    var doneToday = s.bookings.filter(function (x) { return x.booking.status === 'completed' }).length
    var openTasks = s.tasks.filter(function (t) { return !t.done }).length

    var pastHtml = s.pastOpen.map(function (v) {
      return '<div class="callout vermilion"><div class="callout-row">' +
        '<div><strong>어제 미완료 수업 확인 필요</strong> · ' + M.fmt.date(v.booking.date) + ' ' + v.booking.time + ' ' +
        esc(v.dog.name) + ' (' + esc(v.owner.name) + ') — ' + esc(v.menus[0].recipe.name) + '</div>' +
        '<button type="button" class="btn danger sm" data-complete-booking="' + v.booking.id + '">완료 처리</button>' +
        '</div></div>'
    }).join('')

    var bookingsHtml = s.bookings.map(function (v) {
      var bk = v.booking
      var stCls = bk.status === 'completed' ? 'done' : 'planned'
      var stLabel = bk.status === 'completed' ? '완료' : '예정'
      var flash = state.flashedKey === 'bk:' + bk.id ? ' flash-saved' : ''
      return '<li class="' + flash + '">' +
        '<div class="entry-main">' +
        '<div class="entry-title"><span class="num">' + bk.time + '</span> · ' + esc(v.dog.name) + ' <span class="muted">(' + esc(v.owner.name) + ')</span></div>' +
        '<div class="entry-meta">' + esc(v.menus.map(function (m) { return m.recipe.name + ' ' + M.fmt.scale(m.scale) }).join(', ')) +
        ' · 담당 ' + esc(bk.staff) + (bk.note ? ' · ' + esc(bk.note) : '') + (isOwner() ? ' · ' + M.fmt.won(bk.price) : '') + '</div>' +
        '</div>' +
        '<div class="entry-right">' +
        '<span class="status-mark ' + stCls + '">' + stLabel + '</span>' +
        '<button type="button" class="text-link" data-open-consult="' + bk.id + '">진행</button>' +
        '</div></li>'
    }).join('')

    var notesHtml = s.notes.length ? s.notes.map(function (n) {
      var flash = state.flashedKey === 'note:' + n.id ? ' flash-saved' : ''
      return '<li class="' + flash + '"><div class="entry-main">' + esc(n.text) + '</div><div class="entry-right muted" style="font-size:12.5px">' + esc(n.actor) + '</div></li>'
    }).join('') : '<li class="muted">오늘 기록된 메모가 없습니다.</li>'

    var unreadHtml = s.unread.length ? s.unread.map(function (n) {
      return '<li><div class="entry-main"><div class="entry-title vermilion">' + esc(n.title) + '</div><div class="entry-meta">' + esc(n.body) + '</div></div>' +
        '<div class="entry-right"><button type="button" class="btn sm" data-read-noti="' + n.id + '" data-go="' + n.screen + '">확인</button></div></li>'
    }).join('') : '<li class="muted">읽지 않은 알림이 없습니다.</li>'

    var stockAttnHtml = s.attention.slice(0, 8).map(function (r) {
      return '<tr class="' + (r.status === 'short' ? 'is-short' : '') + '">' +
        '<td>' + esc(r.ingredient.name) + '<div class="m-only m-sub">' + M.categoryLabel[r.ingredient.category] + ' · 필요 ' + M.fmt.g(r.required) + '</div></td>' +
        '<td class="hide-m muted">' + M.categoryLabel[r.ingredient.category] + '</td>' +
        '<td class="num">' + M.fmt.g(r.ingredient.stock) + '<div class="m-only m-sub"><span class="status-mark ' + r.status + '">' + r.statusLabel + '</span></div></td>' +
        '<td class="num hide-m">' + M.fmt.g(r.required) + '</td>' +
        '<td class="hide-m"><span class="status-mark ' + r.status + '">' + r.statusLabel + '</span></td>' +
        '</tr>'
    }).join('')

    var tasksHtml = s.tasks.map(function (t) {
      var flash = state.flashedKey === 'task:' + t.id ? ' flash-saved' : ''
      return '<li class="' + flash + '"><button type="button" class="check-btn entry-main" data-toggle-task="' + t.id + '">' +
        '<span class="check-box' + (t.done ? ' checked' : '') + '">' + (t.done ? iconCheck : '') + '</span>' +
        '<span class="check-title' + (t.done ? ' done' : '') + '">' + esc(t.title) + '</span>' +
        '</button><span class="entry-right muted num" style="font-size:12.5px">' + esc(t.assignee) + ' · ' + M.fmt.md(t.due) + '</span></li>'
    }).join('')

    var nextRun = s.nextRun
    var nextRunHtml = nextRun ? (
      '<div class="section-block">' +
      '<div class="section-head"><h2>다음 생산 · D-' + nextRun.dDay + '</h2><a class="text-link" href="#production">생산 장부</a></div>' +
      '<p><strong>' + esc(nextRun.run.name) + '</strong> (' + M.fmt.md(nextRun.run.startDate) + '–' + M.fmt.md(nextRun.run.endDate) + ', ' + nextRun.days + '일간)</p>' +
      '<p class="muted" style="font-size:13.5px;margin-top:4px">' +
      nextRun.items.map(function (it) { return esc(it.product.name) + ' ' + it.targetQuantity + '개 (' + M.fmt.scale(it.scale) + ')' }).join(' · ') + '</p>' +
      '<p style="font-size:13.5px;margin-top:6px">' +
      (nextRun.shortCount > 0 ? '<span class="vermilion">부족 재료 ' + nextRun.shortCount + '종</span>' : '<span class="verdigris">재료 여유</span>') +
      (isOwner() ? ' · 재료 원가 ' + M.fmt.won(nextRun.cost) + ' · 예상 매출 ' + M.fmt.won(nextRun.amount) : '') +
      '</p></div>'
    ) : ''

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">TODAY LEDGER · ' + D.today + '</span><h1>오늘의 공방 장부</h1>' +
      '<p class="headline-sub">' + M.fmt.long(D.today) + ' 기준 · 예정 수업과 5일간 재료 소요 현황</p></div>' +
      '<div class="headline-actions"><a class="btn primary" href="#consult">수업 진행 열기</a><a class="btn" href="#shopping">장보기 확인</a></div>' +
      '</div>' +
      pastHtml +
      '<div class="figure-strip">' +
      '<div class="figure-cell"><span class="figure-label">오늘 수업</span><span class="figure-value">' + s.bookings.length + '건</span><span class="figure-note">완료 ' + doneToday + ' · 예정 ' + (s.bookings.length - doneToday) + '</span></div>' +
      '<div class="figure-cell"><span class="figure-label">기간 재고 주의</span><span class="figure-value vermilion">' + s.stock.counts.short + ' / ' + s.stock.counts.risk + '</span><span class="figure-note">부족 ' + s.stock.counts.short + ' · 부족 예상 ' + s.stock.counts.risk + ' (+5일)</span></div>' +
      '<div class="figure-cell"><span class="figure-label">다음 생산</span><span class="figure-value">' + (nextRun ? 'D-' + nextRun.dDay : '없음') + '</span><span class="figure-note">' + (nextRun ? esc(nextRun.run.name) : '예정 없음') + '</span></div>' +
      '<div class="figure-cell"><span class="figure-label">읽지 않은 알림</span><span class="figure-value' + (s.unread.length ? ' vermilion' : '') + '">' + s.unread.length + '건</span><span class="figure-note">남은 할 일 ' + openTasks + '건</span></div>' +
      '</div>' +
      '<div class="broadsheet-2">' +
      '<div class="col-left">' +
      '<div class="section-block"><div class="section-head"><h2>오늘 수업 일정</h2><a class="text-link" href="#calendar">12월 캘린더</a></div>' +
      '<ul class="entry-list">' + bookingsHtml + '</ul></div>' +
      '<div class="section-block"><div class="section-head"><h2>기간 재고 부족 · 예상</h2><a class="text-link" href="#stock">전체 재고 (' + D.ingredients.length + '종)</a></div>' +
      '<table class="ledger-table fold-mobile"><thead><tr><th>재료</th><th class="hide-m">분류</th><th class="num">보유</th><th class="num hide-m">5일 필요</th><th class="hide-m">상태</th></tr></thead>' +
      '<tbody>' + (stockAttnHtml || '<tr><td colspan="5" class="muted">부족하거나 부족 예상인 재료가 없습니다.</td></tr>') + '</tbody></table></div>' +
      '<div class="section-block"><div class="section-head"><h2>오늘 메모</h2><span class="section-meta">' + M.fmt.date(D.today) + '</span></div>' +
      '<ul class="entry-list">' + notesHtml + '</ul>' +
      '<form class="callout-row" data-add-note="' + D.today + '" style="margin-top:10px">' +
      '<input class="u-input" name="text" required maxlength="120" placeholder="오늘 공방 메모를 적고 Enter..." style="flex:1 1 200px">' +
      '<button type="submit" class="btn sm">기록</button></form></div>' +
      '</div>' +
      '<div class="col-right">' +
      '<div class="section-block"><div class="section-head"><h2>읽지 않은 알림</h2><span class="section-meta">' + s.unread.length + '건</span></div>' +
      '<ul class="entry-list">' + unreadHtml + '</ul></div>' +
      nextRunHtml +
      '<div class="section-block"><div class="section-head"><h2>가까운 할 일</h2><span class="section-meta">~' + M.fmt.md(M.addDays(D.today, 2)) + '</span></div>' +
      '<ul class="entry-list">' + tasksHtml + '</ul></div>' +
      '</div></div>'
  }

  /* --------------------------------------------------------------------------
     화면 2: 캘린더 (#calendar) — PC 월 격자(줄바꿈) + 모바일 안 A / 안 B 비교
     -------------------------------------------------------------------------- */
  function renderBookingRowFull(v) {
    var bk = v.booking
    var st = bk.status === 'completed' ? '완료' : bk.status === 'cancelled' ? '취소' : '예정'
    var stCls = bk.status === 'completed' ? 'done' : bk.status === 'cancelled' ? 'ok' : 'planned'
    var menuText = v.menus.map(function (m) { return m.recipe.name + ' ' + M.fmt.scale(m.scale) }).join(', ')
    return '<li>' +
      '<div class="cal-agenda-head">' +
      '<div class="cal-agenda-name"><strong class="num">' + bk.time + '</strong> · <strong>' + esc(v.dog.name) + '</strong>(' + esc(v.owner.name) + ')</div>' +
      '<span class="status-mark ' + stCls + '">' + st + '</span>' +
      '</div>' +
      '<div class="cal-agenda-meta">' +
      '<span>' + esc(menuText) + ' · 담당 ' + esc(bk.staff) + (bk.note ? ' · ' + esc(bk.note) : '') + (isOwner() ? ' · ' + M.fmt.won(bk.price) : '') + '</span>' +
      (bk.status !== 'cancelled' ? '<button type="button" class="text-link" data-open-consult="' + bk.id + '">수업 진행</button>' : '') +
      '</div></li>'
  }

  function renderCalendar() {
    var cal = M.calendar(state.calYear, state.calMonth)
    var dows = ['일', '월', '화', '수', '목', '금', '토']
    var selectedCell = null
    var ymLabel = state.calYear + '년 ' + state.calMonth + '월'
    var ymCode = state.calYear + '.' + (state.calMonth < 10 ? '0' : '') + state.calMonth

    var visibleWeeks = cal.weeks.filter(function (week) {
      return week.some(function (d) { return d.inMonth })
    })

    // 1) PC 월간 장부 격자 (이름 줄바꿈 허용, 말줄임 금지)
    var pcCellsHtml = dows.map(function (d) { return '<div class="cal-dow">' + d + '</div>' }).join('')
    visibleWeeks.forEach(function (week) {
      week.forEach(function (day) {
        if (day.date === state.calDate) selectedCell = day
        var cls = 'cal-cell' + (!day.inMonth ? ' out' : '') + (day.isToday ? ' today' : '') + (day.date === state.calDate ? ' selected' : '')
        var runs = day.runs.map(function (r) {
          return '<div class="cal-run-bar ' + r.status + '">' + esc(r.name) + '</div>'
        }).join('')
        var bks = day.bookings.map(function (v) {
          return '<div class="cal-bk-item ' + v.booking.status + '"><span class="cal-bk-time">' + v.booking.time + '</span><b>' + esc(v.dog.name) + '</b>(' + esc(v.owner.name) + ')</div>'
        }).join('')
        var note = day.notes.length ? '<div class="cal-note-line">메모 · ' + esc(day.notes[0].text) + (day.notes.length > 1 ? ' 외 ' + (day.notes.length - 1) : '') + '</div>' : ''
        pcCellsHtml += '<button type="button" class="' + cls + '" data-cal-date="' + day.date + '">' +
          '<div class="cal-day-head"><span class="cal-day-num">' + day.day + '</span>' +
          (day.notes.length ? '<span class="cal-note-dot">※' + day.notes.length + '</span>' : '') + '</div>' +
          runs + bks + note + '</button>'
      })
    })

    if (!selectedCell) {
      selectedCell = {
        date: state.calDate,
        bookings: M.bookingsOn(state.calDate),
        notes: D.dayNotes.filter(function (n) { return n.date === state.calDate }),
        runs: D.productionRuns.filter(function (r) { return r.startDate <= state.calDate && r.endDate >= state.calDate })
      }
    }

    var selRuns = selectedCell.runs.map(function (r) {
      return '<div class="callout' + (r.status === 'planned' ? ' vermilion' : ' verdigris') + '"><strong>생산 기간 · ' + esc(r.name) + '</strong> (' + M.fmt.md(r.startDate) + '–' + M.fmt.md(r.endDate) + ') · ' + (r.status === 'completed' ? '완료' : '예정') + (r.note ? ' — ' + esc(r.note) : '') + '</div>'
    }).join('')

    var selBks = selectedCell.bookings.length
      ? selectedCell.bookings.map(renderBookingRowFull).join('')
      : '<li class="muted">이 날짜에 등록된 수업이 없습니다.</li>'

    var selNotes = selectedCell.notes.length ? selectedCell.notes.map(function (n) {
      var flash = state.flashedKey === 'note:' + n.id ? ' flash-saved' : ''
      return '<li class="' + flash + '"><div class="entry-main">' + esc(n.text) + '</div><div class="entry-right muted" style="font-size:12.5px">' + esc(n.actor) + '</div></li>'
    }).join('') : '<li class="muted">기록된 날짜 메모가 없습니다.</li>'

    // 2) 모바일 안 A: 축약 월 달력(예약 수·메모 점·생산 기간 띠만) + 선택한 날짜 전체 이름 목록
    var miniCellsHtml = dows.map(function (d) { return '<div class="cal-mini-dow">' + d + '</div>' }).join('')
    visibleWeeks.forEach(function (week) {
      week.forEach(function (day) {
        var cls = 'cal-mini-cell' + (!day.inMonth ? ' out' : '') + (day.isToday ? ' today' : '') + (day.date === state.calDate ? ' selected' : '')
        var runStrip = day.runs.length ? '<span class="cal-mini-run ' + day.runs[0].status + '" aria-label="생산 기간"></span>' : '<span style="height:3px"></span>'
        var countText = day.bookings.length > 0
          ? '<span class="cal-mini-count">' + day.bookings.length + '건</span>'
          : '<span class="cal-mini-count empty">0건</span>'
        miniCellsHtml += '<button type="button" class="' + cls + '" data-cal-date="' + day.date + '" aria-label="' + day.date + ' 예약 ' + day.bookings.length + '건' + (day.notes.length ? ' 메모 있음' : '') + (day.runs.length ? ' 생산 기간' : '') + '">' +
          '<span class="cal-mini-top"><span class="cal-mini-num">' + day.day + '</span>' + (day.notes.length ? '<span class="cal-mini-dot" aria-hidden="true"></span>' : '') + '</span>' +
          countText + runStrip + '</button>'
      })
    })

    var mobilePlanAHtml = '' +
      '<div class="cal-mini-grid" role="grid" aria-label="' + ymLabel + ' 축약 달력">' + miniCellsHtml + '</div>' +
      '<div class="cal-mini-legend">' +
      '<span class="cal-legend-item"><strong>N건</strong> 예약 수</span>' +
      '<span class="cal-legend-item"><span class="cal-mini-dot"></span> 날짜 메모</span>' +
      '<span class="cal-legend-item"><span class="cal-legend-bar"></span> 생산 기간</span>' +
      '</div>' +
      '<div class="section-block" style="margin-top:16px">' +
      '<div class="section-head"><h2>' + M.fmt.date(state.calDate) + (state.calDate === D.today ? ' <span class="vermilion" style="font-family:var(--font-sans);font-size:13px">오늘</span>' : '') + '</h2><span class="section-meta">수업 ' + selectedCell.bookings.length + '건</span></div>' +
      selRuns +
      '<ul class="cal-agenda-list">' + selBks + '</ul>' +
      '</div>' +
      '<div class="section-block">' +
      '<div class="section-head"><h2>날짜 메모</h2><span class="section-meta">' + selectedCell.notes.length + '건</span></div>' +
      '<ul class="entry-list">' + selNotes + '</ul>' +
      '<form class="callout-row" data-add-note="' + state.calDate + '" style="margin-top:12px">' +
      '<input class="u-input" name="text" required maxlength="120" placeholder="' + M.fmt.md(state.calDate) + ' 메모 추가..." style="flex:1 1 180px">' +
      '<button type="submit" class="btn primary sm">메모 저장</button></form>' +
      '</div>'

    // 3) 모바일 안 B: 주 단위 일정 목록 (전체 이름, 빈 날 얇게 1줄, 오늘 자동 스크롤)
    var weeksHtml = ''
    var weekIdx = 0
    cal.weeks.forEach(function (week) {
      var inDays = week.filter(function (d) { return d.inMonth })
      if (!inDays.length) return
      weekIdx += 1
      var hasToday = inDays.some(function (d) { return d.isToday })
      var weekBks = inDays.reduce(function (s, d) { return s + d.bookings.length }, 0)
      var daysHtml = inDays.map(function (day) {
        var hasContent = day.bookings.length > 0 || day.notes.length > 0 || day.runs.length > 0
        if (!hasContent) {
          return '<div class="agenda-day is-empty' + (day.isToday ? ' is-today' : '') + '" id="agenda-day-' + day.date + '">' +
            '<span class="num">' + M.fmt.md(day.date) + ' (' + day.weekday + ')' + (day.isToday ? ' · 오늘' : '') + '</span>' +
            '<span>일정 없음</span></div>'
        }
        var dayRuns = day.runs.map(function (r) {
          return '<div class="agenda-run ' + r.status + '"><strong>생산 · ' + esc(r.name) + '</strong> (' + M.fmt.md(r.startDate) + '–' + M.fmt.md(r.endDate) + ' · ' + (r.status === 'completed' ? '완료' : '예정') + ')</div>'
        }).join('')
        var dayBks = day.bookings.map(function (v) {
          var bk = v.booking
          var st = bk.status === 'completed' ? '완료' : bk.status === 'cancelled' ? '취소' : '예정'
          var stCls = bk.status === 'completed' ? 'done' : bk.status === 'cancelled' ? 'ok' : 'planned'
          var menuText = v.menus.map(function (m) { return m.recipe.name + ' ' + M.fmt.scale(m.scale) }).join(', ')
          return '<div class="agenda-bk">' +
            '<div class="cal-agenda-head">' +
            '<div class="cal-agenda-name"><strong class="num">' + bk.time + '</strong> · <strong>' + esc(v.dog.name) + '</strong>(' + esc(v.owner.name) + ')</div>' +
            '<span class="status-mark ' + stCls + '">' + st + '</span>' +
            '</div>' +
            '<div class="cal-agenda-meta">' +
            '<span>' + esc(menuText) + ' · 담당 ' + esc(bk.staff) + (bk.note ? ' · ' + esc(bk.note) : '') + (isOwner() ? ' · ' + M.fmt.won(bk.price) : '') + '</span>' +
            (bk.status !== 'cancelled' ? '<button type="button" class="text-link" data-open-consult="' + bk.id + '">진행</button>' : '') +
            '</div></div>'
        }).join('')
        var dayNotes = day.notes.map(function (n) {
          return '<div class="agenda-note">메모 · ' + esc(n.text) + ' <span class="muted">(' + esc(n.actor) + ')</span></div>'
        }).join('')
        var sumParts = []
        if (day.bookings.length) sumParts.push('수업 ' + day.bookings.length + '건')
        if (day.runs.length) sumParts.push('생산')
        if (day.notes.length) sumParts.push('메모 ' + day.notes.length)
        return '<div class="agenda-day' + (day.isToday ? ' is-today' : '') + '" id="agenda-day-' + day.date + '">' +
          '<div class="agenda-day-head">' +
          '<div class="agenda-day-date">' + M.fmt.md(day.date) + ' ' + day.weekday + (day.isToday ? '<span class="agenda-today-tag">오늘</span>' : '') + '</div>' +
          '<span class="agenda-day-summary">' + sumParts.join(' · ') + '</span>' +
          '</div>' +
          dayRuns + dayBks + dayNotes +
          '</div>'
      }).join('')

      weeksHtml += '<section class="agenda-week">' +
        '<div class="agenda-week-head">' +
        '<span>' + weekIdx + '주차' + (hasToday ? ' <span class="vermilion" style="font-family:var(--font-sans);font-size:12px">· 이번 주</span>' : '') + '</span>' +
        '<span class="agenda-week-range">' + M.fmt.md(inDays[0].date) + '–' + M.fmt.md(inDays[inDays.length - 1].date) + ' · 수업 ' + weekBks + '건</span>' +
        '</div>' + daysHtml + '</section>'
    })

    var mobilePlanBHtml = weeksHtml +
      '<div class="section-block">' +
      '<div class="section-head"><h2>' + M.fmt.md(state.calDate) + ' 메모 기록</h2></div>' +
      '<form class="callout-row" data-add-note="' + state.calDate + '">' +
      '<input class="u-input" name="text" required maxlength="120" placeholder="' + M.fmt.md(state.calDate) + ' 메모 추가..." style="flex:1 1 180px">' +
      '<button type="submit" class="btn primary sm">메모 저장</button></form></div>'

    var monthNavHtml = '' +
      '<div class="cal-month-nav">' +
      '<div class="cal-month-group">' +
      '<button type="button" class="btn sm" data-cal-shift="-1" aria-label="이전 달">← 이전</button>' +
      '<span class="cal-month-title">' + ymLabel + '</span>' +
      '<button type="button" class="btn sm" data-cal-shift="1" aria-label="다음 달">다음 →</button>' +
      '</div>' +
      '<button type="button" class="btn sm" data-cal-today="1">오늘 (' + M.fmt.md(D.today) + ')</button>' +
      '</div>'

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">MONTHLY SCHEDULE · ' + ymCode + '</span><h1>' + ymLabel + ' 일정 장부</h1>' +
      '<p class="headline-sub">강아지·보호자 전체 이름, 생산 기간, 날짜 메모를 한눈에 확인하고 기록합니다.</p></div>' +
      '<div class="headline-actions">' + monthNavHtml + '</div>' +
      '</div>' +
      // PC 전용 월 격자 + 하단 상세
      '<div class="cal-pc-wrap">' +
      '<div class="cal-grid" role="grid" aria-label="' + ymLabel + ' 캘린더">' + pcCellsHtml + '</div>' +
      '<div class="broadsheet-2" style="margin-top:28px">' +
      '<div class="col-left"><div class="section-block">' +
      '<div class="section-head"><h2>' + M.fmt.long(state.calDate) + '</h2><span class="section-meta">수업 ' + selectedCell.bookings.length + '건</span></div>' +
      selRuns + '<ul class="cal-agenda-list">' + selBks + '</ul></div></div>' +
      '<div class="col-right"><div class="section-block">' +
      '<div class="section-head"><h2>날짜 메모</h2><span class="section-meta">' + selectedCell.notes.length + '건</span></div>' +
      '<ul class="entry-list">' + selNotes + '</ul>' +
      '<form class="callout-row" data-add-note="' + state.calDate + '" style="margin-top:12px">' +
      '<input class="u-input" name="text" required maxlength="120" placeholder="' + M.fmt.md(state.calDate) + ' 메모 추가..." style="flex:1 1 200px">' +
      '<button type="submit" class="btn primary sm">메모 저장</button></form></div></div></div>' +
      '</div>' +
      // 모바일 전용 안 A / 안 B 비교 영역
      '<div class="cal-mobile-wrap">' +
      '<div class="cal-mode-bar" role="group" aria-label="모바일 캘린더 보기 방식 비교">' +
      '<button type="button" class="cal-mode-btn" data-cal-mode="a" aria-pressed="' + (state.calMobileMode === 'a') + '">안 A · 달력 + 그날 목록</button>' +
      '<button type="button" class="cal-mode-btn" data-cal-mode="b" aria-pressed="' + (state.calMobileMode === 'b') + '">안 B · 주 단위 일정</button>' +
      '</div>' +
      (state.calMobileMode === 'a' ? mobilePlanAHtml : mobilePlanBHtml) +
      '</div>'
  }

  /* --------------------------------------------------------------------------
     화면 3: 재고 (#stock) — 인라인 셀 편집(Enter 저장 / Esc 취소) + 형광펜
     -------------------------------------------------------------------------- */
  function renderStock() {
    var st = M.stockRows(state.stockFrom, state.stockTo)
    var groups = st.groups.map(function (g) {
      var rows = g.rows.filter(function (r) {
        if (state.stockCat !== 'all' && r.ingredient.category !== state.stockCat) return false
        if (state.stockOnlyAlert && r.status === 'ok') return false
        return true
      })
      return { category: g.category, rows: rows }
    }).filter(function (g) { return g.rows.length > 0 })

    var totalStock = 0, totalReq = 0
    var tbody = ''
    groups.forEach(function (g) {
      tbody += '<tr class="group-row"><td colspan="7">' + esc(g.category.label) + ' <span class="muted" style="font-family:var(--font-sans);font-weight:500">(' + g.rows.length + '종)</span></td></tr>'
      g.rows.forEach(function (r) {
        var i = r.ingredient
        totalStock += i.stock
        totalReq += r.required
        var rowKey = 'stock:' + i.id
        var cls = (r.status === 'short' ? 'is-short' : '') + (state.flashedKey === rowKey ? ' flash-saved' : '')
        tbody += '<tr class="' + cls + '">' +
          '<td><strong>' + esc(i.name) + '</strong>' +
          '<div class="m-only m-sub">' + esc(i.storage) + ' · 필요 ' + M.fmt.g(r.required) + ' · 안전 ' + M.fmt.g(i.safety) + (i.incoming ? ' · 입고 ' + M.fmt.g(i.incoming) : '') + '</div></td>' +
          '<td class="hide-m muted">' + esc(i.storage) + '</td>' +
          '<td class="num">' + renderEditableNum('ing-stock:' + i.id, i.stock, 'g', i.name + ' 보유 재고') +
          '<div class="m-only m-sub"><span class="status-mark ' + r.status + '">' + r.statusLabel + '</span></div></td>' +
          '<td class="num hide-m">' + renderEditableNum('ing-inc:' + i.id, i.incoming, 'g', i.name + ' 입고 예정') + '</td>' +
          '<td class="num hide-m">' + (r.required ? M.fmt.g(r.required) : '—') + '</td>' +
          '<td class="num hide-m muted">' + M.fmt.g(i.safety) + '</td>' +
          '<td class="hide-m"><span class="status-mark ' + r.status + '">' + r.statusLabel + '</span></td>' +
          '</tr>'
      })
    })
    if (!tbody) {
      tbody = '<tr><td colspan="7" class="empty-ledger">조건에 맞는 재료가 없습니다.</td></tr>'
    }

    var p2 = M.addDays(D.today, 2), p5 = M.addDays(D.today, 5), p7 = M.addDays(D.today, 7)

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">INVENTORY LEDGER · ' + M.fmt.md(state.stockFrom) + '–' + M.fmt.md(state.stockTo) + '</span><h1>재료 재고 장부</h1>' +
      '<p class="headline-sub">보유량·입고 예정 숫자를 누르면 표 안에서 바로 고칠 수 있습니다(Enter 저장 · Esc 취소).</p></div>' +
      '<div class="headline-actions"><a class="btn" href="#shopping">장보기 목록</a></div>' +
      '</div>' +
      '<div class="figure-strip">' +
      '<div class="figure-cell"><span class="figure-label">부족 (보유 &lt; 필요)</span><span class="figure-value vermilion">' + st.counts.short + '종</span><span class="figure-note">즉시 확인 필요</span></div>' +
      '<div class="figure-cell"><span class="figure-label">부족 예상</span><span class="figure-value amber">' + st.counts.risk + '종</span><span class="figure-note">안전재고 포함 부족</span></div>' +
      '<div class="figure-cell"><span class="figure-label">여유</span><span class="figure-value verdigris">' + st.counts.ok + '종</span><span class="figure-note">전체 ' + D.ingredients.length + '종 중</span></div>' +
      '<div class="figure-cell"><span class="figure-label">조회 기간</span><span class="figure-value" style="font-size:21px">' + M.fmt.md(state.stockFrom) + '–' + M.fmt.md(state.stockTo) + '</span><span class="figure-note">예정 수업·생산 합산</span></div>' +
      '</div>' +
      '<div class="toolbar">' +
      '<div class="filter-tabs" role="group" aria-label="분류 필터">' +
      '<button type="button" class="filter-tab" data-stock-cat="all" aria-pressed="' + (state.stockCat === 'all') + '">전체</button>' +
      M.categories.map(function (c) {
        return '<button type="button" class="filter-tab" data-stock-cat="' + c.id + '" aria-pressed="' + (state.stockCat === c.id) + '">' + esc(c.label) + '</button>'
      }).join('') +
      '<button type="button" class="filter-tab accent" data-stock-alert="toggle" aria-pressed="' + state.stockOnlyAlert + '">부족·예상만 (' + (st.counts.short + st.counts.risk) + ')</button>' +
      '</div>' +
      '<div class="period-bar">' +
      '<div class="period-presets">' +
      '<button type="button" class="filter-tab" data-stock-range="2" aria-pressed="' + (state.stockFrom === D.today && state.stockTo === p2) + '">+2일</button>' +
      '<button type="button" class="filter-tab" data-stock-range="5" aria-pressed="' + (state.stockFrom === D.today && state.stockTo === p5) + '">+5일(기본)</button>' +
      '<button type="button" class="filter-tab" data-stock-range="7" aria-pressed="' + (state.stockFrom === D.today && state.stockTo === p7) + '">+7일</button>' +
      '</div>' +
      '<div class="period-date-inputs">' +
      '<input class="u-input" type="date" aria-label="시작일" data-stock-date="from" value="' + state.stockFrom + '">' +
      '<span>–</span>' +
      '<input class="u-input" type="date" aria-label="종료일" data-stock-date="to" value="' + state.stockTo + '">' +
      '</div></div></div>' +
      '<table class="ledger-table fold-mobile" aria-label="분류별 재고 표">' +
      '<thead><tr><th>재료명</th><th class="hide-m">보관</th><th class="num">보유량 (편집)</th><th class="num hide-m">입고 예정 (편집)</th><th class="num hide-m">기간 필요량</th><th class="num hide-m">안전재고</th><th class="hide-m">상태</th></tr></thead>' +
      '<tbody>' + tbody + '</tbody>' +
      '<tfoot><tr><td>표시 합계</td><td class="hide-m"></td><td class="num">' + M.fmt.g(totalStock) + '</td><td class="hide-m"></td><td class="num hide-m">' + M.fmt.g(totalReq) + '</td><td class="hide-m"></td><td class="hide-m"></td></tr></tfoot>' +
      '</table>'
  }

  /* --------------------------------------------------------------------------
     화면 4: 장보기 (#shopping)
     -------------------------------------------------------------------------- */
  function renderShopping() {
    var sh = M.shopping(state.shopFrom, state.shopTo)
    var checkedCount = 0, checkedAmount = 0
    sh.rows.forEach(function (r) {
      if (state.checkedShop[r.ingredient.id]) {
        checkedCount++
        checkedAmount += r.amount
      }
    })
    var p2 = M.addDays(D.today, 2), p5 = M.addDays(D.today, 5), p7 = M.addDays(D.today, 7)

    var suppliersHtml = sh.bySupplier.length ? sh.bySupplier.map(function (sup) {
      var rowsHtml = sup.rows.map(function (r) {
        var i = r.ingredient
        var chk = !!state.checkedShop[i.id]
        var flash = state.flashedKey === 'shop:' + i.id ? ' flash-saved' : ''
        return '<tr class="' + (chk ? 'is-checked' : (r.status === 'short' ? 'is-short' : '')) + flash + '">' +
          '<td class="no-strike"><button type="button" class="check-btn" data-toggle-shop="' + i.id + '">' +
          '<span class="check-box' + (chk ? ' checked' : '') + '">' + (chk ? iconCheck : '') + '</span>' +
          '<span><strong>' + esc(i.name) + '</strong><span class="m-only m-sub">' + M.categoryLabel[i.category] + ' · ' + M.fmt.g(i.packGrams) + ' × ' + r.packs + '팩</span></span>' +
          '</button></td>' +
          '<td class="hide-m muted">' + M.categoryLabel[i.category] + '</td>' +
          '<td class="hide-m"><span class="status-mark ' + r.status + '">' + r.statusLabel + '</span></td>' +
          '<td class="num hide-m">' + M.fmt.g(r.need) + '</td>' +
          '<td class="num hide-m">' + M.fmt.g(i.packGrams) + ' × ' + r.packs + '팩 (' + M.fmt.g(r.grams) + ')</td>' +
          '<td class="num no-strike"><strong>' + (isOwner() ? M.fmt.won(r.amount) : r.packs + '팩') + '</strong>' +
          '<div class="m-only m-sub"><span class="status-mark ' + r.status + '">' + r.statusLabel + '</span></div></td>' +
          '</tr>'
      }).join('')
      return '<div class="section-block">' +
        '<div class="section-head"><h2>' + esc(sup.supplier) + '</h2><span class="section-meta">' + sup.rows.length + '종' + (isOwner() ? ' · 소계 ' + M.fmt.won(sup.amount) : '') + '</span></div>' +
        '<table class="ledger-table fold-mobile"><thead><tr><th>재료 (담기 체크)</th><th class="hide-m">분류</th><th class="hide-m">상태</th><th class="num hide-m">부족량</th><th class="num hide-m">포장 × 수량</th><th class="num">' + (isOwner() ? '금액' : '수량') + '</th></tr></thead>' +
        '<tbody>' + rowsHtml + '</tbody>' +
        '<tfoot><tr><td>' + esc(sup.supplier) + ' 소계</td><td class="hide-m"></td><td class="hide-m"></td><td class="hide-m"></td><td class="hide-m"></td><td class="num">' + (isOwner() ? M.fmt.won(sup.amount) : sup.rows.reduce(function (s, x) { return s + x.packs }, 0) + '팩') + '</td></tr></tfoot>' +
        '</table></div>'
    }).join('') : '<div class="empty-ledger">선택 기간(' + M.fmt.md(state.shopFrom) + '–' + M.fmt.md(state.shopTo) + ')에 추가로 구매할 재료가 없습니다.</div>'

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">SHOPPING LEDGER · ' + M.fmt.md(state.shopFrom) + '–' + M.fmt.md(state.shopTo) + '</span><h1>장보기 전표</h1>' +
      '<p class="headline-sub">구매처별로 묶인 부족 재료를 확인하고 장바구니 담기 전 체크합니다(실제 결제 없음).</p></div>' +
      '<div class="headline-actions">' +
      '<button type="button" class="btn primary" data-copy-shop="1">체크 목록 정리</button>' +
      '<a class="btn" href="#stock">재고에서 입고</a>' +
      '</div></div>' +
      '<div class="figure-strip">' +
      '<div class="figure-cell"><span class="figure-label">구매 필요 품목</span><span class="figure-value">' + sh.rows.length + '종</span><span class="figure-note">' + sh.bySupplier.length + '개 구매처</span></div>' +
      '<div class="figure-cell"><span class="figure-label">담기 체크</span><span class="figure-value verdigris">' + checkedCount + ' / ' + sh.rows.length + '</span><span class="figure-note">' + (isOwner() ? '체크분 ' + M.fmt.won(checkedAmount) : '준비 체크 완료') + '</span></div>' +
      '<div class="figure-cell"><span class="figure-label">' + (isOwner() ? '예상 구매 합계' : '총 포장 수량') + '</span><span class="figure-value">' + (isOwner() ? M.fmt.won(sh.amount) : sh.rows.reduce(function (s, x) { return s + x.packs }, 0) + '팩') + '</span><span class="figure-note">실제 결제 미진행</span></div>' +
      '<div class="figure-cell"><span class="figure-label">조회 기간</span><span class="figure-value" style="font-size:21px">' + M.fmt.md(state.shopFrom) + '–' + M.fmt.md(state.shopTo) + '</span><span class="figure-note">기본 오늘~+2일</span></div>' +
      '</div>' +
      '<div class="toolbar">' +
      '<div class="period-presets">' +
      '<button type="button" class="filter-tab" data-shop-range="2" aria-pressed="' + (state.shopFrom === D.today && state.shopTo === p2) + '">오늘~+2일(기본)</button>' +
      '<button type="button" class="filter-tab" data-shop-range="5" aria-pressed="' + (state.shopFrom === D.today && state.shopTo === p5) + '">오늘~+5일</button>' +
      '<button type="button" class="filter-tab" data-shop-range="7" aria-pressed="' + (state.shopFrom === D.today && state.shopTo === p7) + '">오늘~+7일</button>' +
      '</div>' +
      '<div class="period-date-inputs">' +
      '<input class="u-input" type="date" aria-label="장보기 시작일" data-shop-date="from" value="' + state.shopFrom + '">' +
      '<span>–</span>' +
      '<input class="u-input" type="date" aria-label="장보기 종료일" data-shop-date="to" value="' + state.shopTo + '">' +
      '</div></div>' +
      suppliersHtml
  }

  /* --------------------------------------------------------------------------
     화면 5: 생산 (#production) — runPreview('run12') 목표 수량 변경 시 즉시 재계산
     -------------------------------------------------------------------------- */
  function renderProduction() {
    var pv = M.runPreview('run12')
    var totalTarget = pv.items.reduce(function (s, x) { return s + x.targetQuantity }, 0)
    var totalExpected = pv.items.reduce(function (s, x) { return s + x.expectedQuantity }, 0)

    var itemRows = pv.items.map(function (it, idx) {
      var rk = 'run-item:' + it.product.id
      var flash = state.flashedKey === rk ? ' flash-saved' : ''
      return '<tr class="' + flash + '">' +
        '<td><strong>' + esc(it.product.name) + '</strong><div class="m-sub">' + esc(it.recipe.name) + ' · 1배 ' + it.unitsPerBatch + '개</div></td>' +
        '<td class="num">' + renderEditableInt('run-target:' + idx, it.targetQuantity, '개', it.product.name + ' 목표 수량') +
        '<div class="m-only m-sub">' + M.fmt.scale(it.scale) + ' · 예상 ' + it.expectedQuantity + '개</div></td>' +
        '<td class="num hide-m">' + M.fmt.scale(it.exactScale) + ' → <strong>' + M.fmt.scale(it.scale) + '</strong></td>' +
        '<td class="num hide-m"><strong>' + it.expectedQuantity + '개</strong> <span class="muted">(+' + it.surplus + ')</span></td>' +
        (isOwner() ? '<td class="num hide-m">' + M.fmt.won(it.cost) + '</td><td class="num hide-m"><strong>' + M.fmt.won(it.amount) + '</strong></td>' : '') +
        '</tr>'
    }).join('')

    var needRows = ''
    pv.groups.forEach(function (g) {
      needRows += '<tr class="group-row"><td colspan="' + (isOwner() ? 6 : 5) + '">' + esc(g.category.label) + ' (' + g.rows.length + '종)</td></tr>'
      g.rows.forEach(function (n) {
        needRows += '<tr class="' + (n.shortage > 0 ? 'is-short' : '') + '">' +
          '<td><strong>' + esc(n.ingredient.name) + '</strong><div class="m-only m-sub">필요 ' + M.fmt.g(n.required) + ' · 보유+입고 ' + M.fmt.g(n.stock + n.incoming) + '</div></td>' +
          '<td class="num hide-m">' + M.fmt.g(n.required) + '</td>' +
          '<td class="num hide-m muted">' + (n.reservedBefore ? M.fmt.g(n.reservedBefore) : '—') + '</td>' +
          '<td class="num hide-m">' + M.fmt.g(n.stock + n.incoming) + '</td>' +
          '<td class="num">' + (n.shortage > 0 ? '<strong class="vermilion">' + M.fmt.g(n.shortage) + ' 부족</strong>' : '<span class="verdigris">충분</span>') + '</td>' +
          (isOwner() ? '<td class="num hide-m">' + M.fmt.won(n.cost) + '</td>' : '') +
          '</tr>'
      })
    })

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">PRODUCTION PLAN · D-' + pv.dDay + '</span><h1>' + esc(pv.run.name) + '</h1>' +
      '<p class="headline-sub">' + M.fmt.date(pv.run.startDate) + ' – ' + M.fmt.date(pv.run.endDate) + ' (' + pv.days + '일간) · ' + esc(pv.run.note || '생산 계획') + '</p></div>' +
      '<div class="headline-actions"><a class="btn" href="#shopping">부족 재료 장보기</a></div>' +
      '</div>' +
      '<div class="figure-strip">' +
      '<div class="figure-cell"><span class="figure-label">목표 / 예상 수량</span><span class="figure-value">' + totalTarget + ' → ' + totalExpected + '</span><span class="figure-note">남는 수량 +' + (totalExpected - totalTarget) + '개</span></div>' +
      '<div class="figure-cell"><span class="figure-label">부족 재료</span><span class="figure-value' + (pv.shortCount ? ' vermilion' : ' verdigris') + '">' + pv.shortCount + '종</span><span class="figure-note">총 ' + pv.needs.length + '종 사용</span></div>' +
      '<div class="figure-cell"><span class="figure-label">' + (isOwner() ? '예상 재료 원가' : '생산 기간') + '</span><span class="figure-value">' + (isOwner() ? M.fmt.won(pv.cost) : pv.days + '일간') + '</span><span class="figure-note">' + (isOwner() ? '배수 올림 기준' : 'D-' + pv.dDay + ' 시작') + '</span></div>' +
      '<div class="figure-cell"><span class="figure-label">' + (isOwner() ? '예상 매출' : '품목 수') + '</span><span class="figure-value">' + (isOwner() ? M.fmt.won(pv.amount) : pv.items.length + '종') + '</span><span class="figure-note">' + (isOwner() ? '총이익률 ' + M.fmt.pct((pv.amount - pv.cost) / pv.amount) : '목표 수량 클릭 수정') + '</span></div>' +
      '</div>' +
      '<div class="section-block">' +
      '<div class="section-head"><h2>제품별 목표 수량 · 배수 계산</h2><span class="section-meta">목표 수량을 눌러 바로 변경 (Enter 적용)</span></div>' +
      '<table class="ledger-table fold-mobile">' +
      '<thead><tr><th>제품 · 레시피</th><th class="num">목표 수량 (편집)</th><th class="num hide-m">정확 → 적용 배수</th><th class="num hide-m">예상 (여유)</th>' +
      (isOwner() ? '<th class="num hide-m">재료 원가</th><th class="num hide-m">예상 매출</th>' : '') + '</tr></thead>' +
      '<tbody>' + itemRows + '</tbody>' +
      '<tfoot><tr><td>합계</td><td class="num">' + totalTarget + '개</td><td class="hide-m"></td><td class="num hide-m">' + totalExpected + '개</td>' +
      (isOwner() ? '<td class="num hide-m">' + M.fmt.won(pv.cost) + '</td><td class="num hide-m">' + M.fmt.won(pv.amount) + '</td>' : '') + '</tr></tfoot>' +
      '</table></div>' +
      '<div class="section-block">' +
      '<div class="section-head"><h2>분류별 필요 재료 · 부족 점검</h2><span class="section-meta">생산 전 예약 소요량 포함</span></div>' +
      '<table class="ledger-table fold-mobile">' +
      '<thead><tr><th>재료</th><th class="num hide-m">생산 필요량</th><th class="num hide-m">사전 예약</th><th class="num hide-m">보유+입고</th><th class="num">부족 여부</th>' +
      (isOwner() ? '<th class="num hide-m">원가</th>' : '') + '</tr></thead>' +
      '<tbody>' + needRows + '</tbody>' +
      '<tfoot><tr><td>총 ' + pv.needs.length + '종</td><td class="hide-m"></td><td class="hide-m"></td><td class="hide-m"></td><td class="num">' + (pv.shortCount ? '부족 ' + pv.shortCount + '종' : '부족 없음') + '</td>' +
      (isOwner() ? '<td class="num hide-m">' + M.fmt.won(pv.cost) + '</td>' : '') + '</tr></tfoot>' +
      '</table></div>'
  }

  /* --------------------------------------------------------------------------
     화면 6: 레시피 (#recipes) — 목록 -> 상세 + 분류 먼저 고르는 재료 추가
     -------------------------------------------------------------------------- */
  function renderRecipes() {
    var detail = M.recipeDetail(state.recipeId)
    var r = detail.recipe
    var usedIds = {}
    r.parts.forEach(function (p) { usedIds[p.ingredientId] = true })

    var listHtml = D.recipes.map(function (rec) {
      var d = M.recipeDetail(rec.id)
      var act = rec.id === state.recipeId
      return '<li><button type="button" class="recipe-index-btn' + (act ? ' active' : '') + '" data-select-recipe="' + rec.id + '">' +
        '<div><div class="entry-title">' + esc(rec.name) + ' <span class="muted" style="font-weight:400">v' + rec.version + '</span></div>' +
        '<div class="entry-meta">재료 ' + rec.parts.length + '종 · 완성 ' + M.fmt.g(rec.yield) + '</div></div>' +
        '<div class="num" style="text-align:right"><strong>' + M.fmt.g(d.total) + '</strong>' +
        (isOwner() ? '<div class="entry-meta">' + M.fmt.won(d.cost) + '</div>' : '') + '</div></button></li>'
    }).join('')

    var partRows = ''
    detail.groups.forEach(function (g) {
      partRows += '<tr class="group-row"><td colspan="' + (isOwner() ? 4 : 3) + '">' + esc(g.category.label) + ' (' + g.rows.length + '종)</td></tr>'
      g.rows.forEach(function (row) {
        var i = row.ingredient
        var rk = 'part:' + r.id + ':' + i.id
        var flash = state.flashedKey === rk ? ' flash-saved' : ''
        partRows += '<tr class="' + flash + '">' +
          '<td><strong>' + esc(i.name) + '</strong><div class="m-only m-sub">비율 ' + M.fmt.pct(row.grams / detail.total) + (isOwner() ? ' · ' + M.fmt.won(row.cost) : '') + '</div></td>' +
          '<td class="num">' + renderEditableInt('rec-part:' + r.id + ':' + i.id, row.grams, 'g', i.name + ' 중량') + '</td>' +
          '<td class="num hide-m muted">' + M.fmt.pct(row.grams / detail.total) + '</td>' +
          (isOwner() ? '<td class="num hide-m">' + M.fmt.won(row.cost) + '</td>' : '') +
          '</tr>'
      })
    })

    var candidates = D.ingredients.filter(function (i) {
      return i.category === state.addPartCat && !usedIds[i.id]
    })

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">RECIPE LEDGER · ' + D.recipes.length + ' RECIPES</span><h1>레시피 배합 장부</h1>' +
      '<p class="headline-sub">분류별 재료 중량(g)을 셀 안에서 바로 고치거나, 분류를 먼저 골라 새 재료를 추가할 수 있습니다.</p></div>' +
      '</div>' +
      '<div class="broadsheet-2">' +
      '<div class="col-left" style="flex:0 0 auto">' +
      '<div class="section-head"><h2>레시피 목차</h2><span class="section-meta">' + D.recipes.length + '종</span></div>' +
      '<ul>' + listHtml + '</ul>' +
      '</div>' +
      '<div class="col-right">' +
      '<div class="section-head"><h2>' + esc(r.name) + ' <span class="muted" style="font-size:15px">v' + r.version + '</span></h2>' +
      '<span class="section-meta num">투입 ' + M.fmt.g(detail.total) + ' → 완성 ' + M.fmt.g(r.yield) + (isOwner() ? ' · 1배 원가 ' + M.fmt.won(detail.cost) : '') + '</span></div>' +
      (detail.usedBy.length ? '<p class="muted" style="font-size:13px;margin-bottom:8px">연결 판매 제품: <strong>' + detail.usedBy.map(function (p) { return esc(p.name) + ' (1배 ' + p.unitsPerBatch + '개)' }).join(', ') + '</strong></p>' : '') +
      '<p class="recipe-method">' + esc(r.method) + '</p>' +
      '<table class="ledger-table fold-mobile">' +
      '<thead><tr><th>재료명</th><th class="num">1배 중량 (편집)</th><th class="num hide-m">배합 비율</th>' + (isOwner() ? '<th class="num hide-m">재료비</th>' : '') + '</tr></thead>' +
      '<tbody>' + partRows + '</tbody>' +
      '<tfoot><tr><td>합계 (' + r.parts.length + '종)</td><td class="num">' + M.fmt.g(detail.total) + '</td><td class="num hide-m">100%</td>' + (isOwner() ? '<td class="num hide-m">' + M.fmt.won(detail.cost) + '</td>' : '') + '</tr></tfoot>' +
      '</table>' +
      '<form class="add-part-form" data-add-recipe-part="' + r.id + '">' +
      '<div class="field"><label for="addCatSel">1. 분류 선택</label>' +
      '<select id="addCatSel" class="u-select" data-add-part-cat="1">' +
      M.categories.map(function (c) { return '<option value="' + c.id + '"' + (c.id === state.addPartCat ? ' selected' : '') + '>' + esc(c.label) + '</option>' }).join('') +
      '</select></div>' +
      '<div class="field"><label for="addIngSel">2. 재료 선택</label>' +
      '<select id="addIngSel" name="ingredientId" class="u-select"' + (candidates.length ? '' : ' disabled') + '>' +
      (candidates.length ? candidates.map(function (i) { return '<option value="' + i.id + '">' + esc(i.name) + ' (' + esc(i.storage) + ')</option>' }).join('') : '<option value="">이 분류의 미등록 재료가 없습니다</option>') +
      '</select></div>' +
      '<div class="field"><label for="addGrams">중량 (g)</label><input id="addGrams" name="grams" type="number" min="1" step="1" required value="50" class="u-input num-input"></div>' +
      '<button type="submit" class="btn primary"' + (candidates.length ? '' : ' disabled') + '>추가</button>' +
      '</form></div></div>'
  }

  /* --------------------------------------------------------------------------
     화면 7: 수업 진행 (#consult) — PC 3단 넓은 상담 데스크
     -------------------------------------------------------------------------- */
  function renderConsult() {
    var cv = M.consultView()
    var activeBk = D.bookings.filter(function (b) { return b.id === state.consultBookingId })[0] || cv.view.booking
    var activeView = M.bookingsOn(activeBk.date).filter(function (v) { return v.booking.id === activeBk.id })[0] || cv.view
    var dog = activeView.dog, owner = activeView.owner
    var recDetail = M.recipeDetail(activeBk.menus[0].recipeId)
    var scale = activeBk.menus[0].scale
    var age = Math.floor((new Date(D.today) - new Date(dog.birthDate)) / (365.25 * 864e5))
    var done = activeBk.status === 'completed'

    var queueHtml = cv.queue.map(function (q) {
      var act = q.booking.id === activeBk.id
      return '<button type="button" class="queue-btn' + (act ? ' active' : '') + '" data-open-consult="' + q.booking.id + '">' +
        '<span class="num">' + q.booking.time + '</span> <strong>' + esc(q.dog.name) + '</strong>' +
        '<span class="status-mark ' + (q.booking.status === 'completed' ? 'done' : 'planned') + '">' + (q.booking.status === 'completed' ? '완료' : '예정') + '</span></button>'
    }).join('')

    var historyHtml = cv.history.map(function (h) {
      return '<li><div class="entry-main"><div class="entry-meta num">' + M.fmt.date(h.date) + '</div><div style="margin-top:2px;font-size:14px">' + esc(h.text) + '</div></div></li>'
    }).join('')

    var recListHtml = cv.recordings.map(function (rec) {
      var mb = (rec.bytes / 1000000).toFixed(1) + 'MB'
      var flash = state.flashedKey === 'rec:' + rec.id ? ' flash-saved' : ''
      return '<li class="' + flash + '"><div class="entry-main"><div class="entry-title num">' + rec.createdAt.slice(0, 10) + ' ' + rec.createdAt.slice(11, 16) + '</div>' +
        '<div class="entry-meta num">' + M.fmt.duration(rec.durationSeconds) + ' · ' + mb + '</div></div>' +
        '<div class="entry-right"><span class="status-mark done">저장됨</span></div></li>'
    }).join('')

    var partsHtml = ''
    recDetail.groups.forEach(function (g) {
      partsHtml += '<tr class="group-row"><td colspan="2">' + esc(g.category.label) + '</td></tr>'
      g.rows.forEach(function (row) {
        partsHtml += '<tr><td>' + esc(row.ingredient.name) + '</td><td class="num"><strong>' + M.fmt.g(Math.round(row.grams * scale)) + '</strong></td></tr>'
      })
    })

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">CLASS CONSULTATION · ' + activeBk.date + ' ' + activeBk.time + '</span>' +
      '<h1>' + esc(dog.name) + ' <span class="muted" style="font-size:22px;font-weight:400">' + esc(owner.name) + ' 보호자님</span></h1>' +
      '<p class="headline-sub">' + esc(recDetail.recipe.name) + ' ' + M.fmt.scale(scale) + ' · 담당 ' + esc(activeBk.staff) + (isOwner() ? ' · 수업료 ' + M.fmt.won(activeBk.price) : '') + '</p></div>' +
      '<div class="headline-actions">' +
      '<button type="button" class="btn ' + (done ? 'done' : 'primary') + '" data-toggle-complete="' + activeBk.id + '">' + (done ? '수업 완료됨 (되돌리기)' : '수업 완료 처리') + '</button>' +
      '</div></div>' +
      '<div class="queue-strip" aria-label="오늘 수업 순서"><span class="muted" style="font-size:12px;letter-spacing:0.06em">오늘 순서</span>' + queueHtml + '</div>' +
      '<div class="broadsheet-3">' +
      '<div class="col-a">' +
      '<div class="section-block"><div class="section-head"><h2>강아지 프로필</h2><span class="section-meta">' + esc(dog.breed) + '</span></div>' +
      '<table class="kv-table">' +
      '<tr><th>나이·성별</th><td>' + age + '살 · ' + (dog.sex === 'female' ? '여아' : '남아') + '</td></tr>' +
      '<tr><th>체중</th><td class="num"><strong>' + dog.weight + 'kg</strong> (목표 ' + dog.targetWeight + 'kg)</td></tr>' +
      '<tr><th>알레르기</th><td>' + (dog.allergies.length ? '<strong class="vermilion">' + esc(dog.allergies.join(', ')) + '</strong>' : '<span class="muted">없음</span>') + '</td></tr>' +
      '<tr><th>선호</th><td>' + (dog.preferred.length ? esc(dog.preferred.join(', ')) : '<span class="muted">없음</span>') + '</td></tr>' +
      '<tr><th>특이사항</th><td>' + esc(dog.note || '없음') + (dog.medicalNote ? '<div class="vermilion" style="margin-top:2px">질환 메모: ' + esc(dog.medicalNote) + '</div>' : '') + '</td></tr>' +
      '<tr><th>연락처</th><td class="num">' + esc(owner.contact) + '</td></tr>' +
      '</table></div>' +
      '<div class="section-block"><div class="section-head"><h2>이전 상담 기록</h2><span class="section-meta">' + cv.history.length + '건</span></div>' +
      '<ul class="entry-list">' + historyHtml + '</ul></div>' +
      '</div>' +
      '<div class="col-b">' +
      '<div class="section-block"><div class="section-head"><h2>상담 메모</h2><span class="section-meta">줄노트 입력</span></div>' +
      '<form data-save-consult="1">' +
      '<textarea class="u-textarea" name="draft" rows="9" aria-label="상담 메모">' + esc(D.consult.draft) + '</textarea>' +
      '<div class="callout-row" style="margin-top:12px"><span class="muted" style="font-size:12.5px">메모는 현재 세션 메모리에 저장됩니다.</span>' +
      '<button type="submit" class="btn primary">메모 저장</button></div>' +
      '</form></div>' +
      '<div class="rec-bar">' +
      '<div class="rec-timer"><span class="rec-dot' + (state.recording ? ' live' : '') + '"></span><span>' + (state.recording ? '녹음 중 · ' + M.fmt.duration(state.recSeconds) : '상담 녹음 대기') + '</span></div>' +
      '<button type="button" class="btn ' + (state.recording ? 'danger' : 'primary') + '" data-toggle-rec="1">' + iconMic + (state.recording ? '녹음 중지 · 저장' : '녹음 시작') + '</button>' +
      '</div>' +
      '<div class="section-block"><div class="section-head"><h2>녹음 목록</h2><span class="section-meta">' + cv.recordings.length + '건</span></div>' +
      '<ul class="entry-list">' + recListHtml + '</ul></div>' +
      '</div>' +
      '<div class="col-c">' +
      '<div class="section-block"><div class="section-head"><h2>레시피 계량표</h2><span class="section-meta">' + M.fmt.scale(scale) + '</span></div>' +
      '<p><strong>' + esc(recDetail.recipe.name) + '</strong> <span class="muted">v' + recDetail.recipe.version + '</span></p>' +
      '<table class="ledger-table" style="margin-top:8px"><thead><tr><th>재료</th><th class="num">중량</th></tr></thead>' +
      '<tbody>' + partsHtml + '</tbody>' +
      '<tfoot><tr><td>투입 합계</td><td class="num">' + M.fmt.g(Math.round(recDetail.total * scale)) + '</td></tr></tfoot></table>' +
      '<p class="recipe-method">' + esc(recDetail.recipe.method) + '</p>' +
      '</div></div></div>'
  }

  /* --------------------------------------------------------------------------
     화면 8: 구성 요소 견본 (#system)
     -------------------------------------------------------------------------- */
  function renderSystem() {
    var swatches = [
      { name: '종이 --paper', hex: '#F4F1EA', note: '전체 지면 바탕' },
      { name: '먹 --ink', hex: '#1F1D1A', note: '본문·제목·주 버튼' },
      { name: '괘선 --rule', hex: '#CFC8B8', note: '가로 괘선·구분선' },
      { name: '주홍 --vermilion', hex: '#B3261E', note: '부족·강조·수업 진행' },
      { name: '녹청 --verdigris', hex: '#2F5D50', note: '완료·확인 상태' },
      { name: '형광 --highlight', hex: '#F6E694', note: '인라인 저장 시 순간 강조' }
    ]
    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">DESIGN SYSTEM SPECIMEN · C1 LEDGER</span><h1>장부 구성 요소 견본</h1>' +
      '<p class="headline-sub">색 토큰, 명조·고딕 글자 단계, 모서리 0 버튼, 밑줄형 입력, 이중선 장부 표와 상태 표시입니다.</p></div>' +
      '<div class="headline-actions"><button type="button" class="btn primary" data-demo-toast="1">토스트 알림 보기</button></div>' +
      '</div>' +
      '<div class="section-block"><div class="section-head"><h2>1. 색 토큰</h2><span class="section-meta">단색 종이 바탕 + 주홍 1색 강조</span></div>' +
      '<div class="swatch-grid">' + swatches.map(function (s) {
        return '<div class="swatch-item"><span class="swatch-chip" style="background:' + s.hex + '"></span>' +
          '<div><strong>' + s.name + '</strong><div class="entry-meta num">' + s.hex + ' · ' + s.note + '</div></div></div>'
      }).join('') + '</div></div>' +
      '<div class="broadsheet-2">' +
      '<div class="col-left">' +
      '<div class="section-block"><div class="section-head"><h2>2. 글자 크기 단계</h2><span class="section-meta">명조 제목 + Pretendard 본문</span></div>' +
      '<ul class="entry-list">' +
      '<li><span class="serif" style="font-size:34px;font-weight:700;line-height:1.15">지면 머리기사 34px</span><span class="muted num">H1 · Serif 700</span></li>' +
      '<li><span class="serif" style="font-size:22px;font-weight:700">구역 소제목 22px</span><span class="muted num">H2 · Serif 700</span></li>' +
      '<li><span style="font-size:15px">공방 장부 본문 15px · 가독성 우선 행간 1.58</span><span class="muted num">Body · 15px</span></li>' +
      '<li><span class="num" style="font-size:15px;font-weight:600">12,800g · 98,500원 · 2026.12.19</span><span class="muted num">tabular-nums</span></li>' +
      '<li><span style="font-size:11.5px;letter-spacing:0.08em;color:var(--ink-muted)">TABLE HEADER · 라벨 11.5px</span><span class="muted num">Label · +0.08em</span></li>' +
      '</ul></div>' +
      '<div class="section-block"><div class="section-head"><h2>3. 버튼 · 상태 표시</h2><span class="section-meta">모서리 0, 1px 먹선</span></div>' +
      '<div class="callout-row" style="justify-content:flex-start;margin-bottom:16px">' +
      '<button type="button" class="btn primary">주 버튼</button>' +
      '<button type="button" class="btn">보조 버튼</button>' +
      '<button type="button" class="btn danger">위험 버튼</button>' +
      '<button type="button" class="btn" disabled>비활성</button>' +
      '</div>' +
      '<div class="callout-row" style="justify-content:flex-start;gap:20px">' +
      '<span class="status-mark short">부족</span>' +
      '<span class="status-mark risk">부족 예상</span>' +
      '<span class="status-mark ok">여유</span>' +
      '<span class="status-mark done">완료</span>' +
      '<span class="status-mark planned">예정</span>' +
      '</div></div></div>' +
      '<div class="col-right">' +
      '<div class="section-block"><div class="section-head"><h2>4. 밑줄형 입력</h2><span class="section-meta">상자 테두리 없음</span></div>' +
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px">' +
      '<div class="field"><label for="sysText">텍스트 입력</label><input id="sysText" class="u-input" value="오리 고구마 머핀"></div>' +
      '<div class="field"><label for="sysNum">숫자 (g)</label><input id="sysNum" class="u-input num-input" type="number" value="450"></div>' +
      '<div class="field"><label for="sysDate">날짜</label><input id="sysDate" class="u-input" type="date" value="' + D.today + '"></div>' +
      '<div class="field"><label for="sysSel">분류 선택</label><select id="sysSel" class="u-select"><option>육류·생선</option><option>채소·과일</option><option>곡물</option></select></div>' +
      '<div class="field" style="grid-column:1/-1"><label for="sysErr">오류 상태 입력</label><input id="sysErr" class="u-input is-error" value="-50">' +
      '<span class="field-err">중량은 0 이상의 숫자로 입력해 주세요.</span></div>' +
      '</div></div>' +
      '<div class="section-block"><div class="section-head"><h2>5. 빈 화면 견본</h2></div>' +
      '<div class="empty-ledger">해당 기간에 기록된 장부 내역이 없습니다.</div></div>' +
      '</div></div>' +
      '<div class="section-block" style="margin-top:24px"><div class="section-head"><h2>6. 가로 괘선 · 이중선 합계 표</h2><span class="section-meta">세로선 없음</span></div>' +
      '<table class="ledger-table"><thead><tr><th>항목</th><th class="num">수량</th><th class="num">중량</th><th>상태</th></tr></thead>' +
      '<tbody><tr class="is-short"><td>연어</td><td class="num">1팩</td><td class="num">450g</td><td><span class="status-mark short">부족</span></td></tr>' +
      '<tr><td>닭가슴살</td><td class="num">2팩</td><td class="num">2,800g</td><td><span class="status-mark ok">여유</span></td></tr></tbody>' +
      '<tfoot><tr><td>합계</td><td class="num">3팩</td><td class="num">3,250g</td><td></td></tr></tfoot></table></div>'
  }

  /* --------------------------------------------------------------------------
     모바일 더보기 (#more) — 전체 1단계 메뉴 장부 색인
     -------------------------------------------------------------------------- */
  function renderMore() {
    var items = visibleFlatNav()
    var unreadCount = D.notifications.filter(function (n) { return !n.read }).length
    var rowsHtml = '<a class="more-index-link is-primary" href="#consult"><span>수업 진행</span><span class="more-index-meta vermilion">바로 열기 →</span></a>' +
      items.map(function (it) {
        var meta = ''
        if (it.id === 'notifications' && unreadCount > 0) meta += '<span class="index-badge">' + unreadCount + '</span>'
        meta += '<span>' + (it.ready ? '→' : '범위 밖 →') + '</span>'
        return '<a class="more-index-link' + (!it.ready ? ' is-out' : '') + '" href="#' + it.id + '"><span>' + esc(it.label) + '</span><span class="more-index-meta">' + meta + '</span></a>'
      }).join('') +
      '<a class="more-index-link" href="#system"><span>구성 요소 견본</span><span class="more-index-meta">디자인 토큰 →</span></a>'

    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">LEDGER INDEX · ALL MENUS</span><h1>전체 메뉴 색인</h1>' +
      '<p class="headline-sub">' + esc(D.people[state.role].label) + ' (' + esc(D.people[state.role].name) + ') 기준 · 한 단계로 모든 화면에 바로 이동합니다.</p></div>' +
      '</div>' +
      '<nav class="more-index-list" aria-label="전체 메뉴 색인">' + rowsHtml + '</nav>'
  }

  /* --------------------------------------------------------------------------
     시안 범위 밖 화면 안내
     -------------------------------------------------------------------------- */
  function renderOutOfScope(route) {
    var label = route
    FLAT_NAV.forEach(function (it) { if (it.id === route) label = it.label })
    return '' +
      '<div class="headline">' +
      '<div><span class="headline-kicker">OUT OF CONCEPT SCOPE</span><h1>' + esc(label) + '</h1>' +
      '<p class="headline-sub">시안 비교 단계에서는 핵심 7개 화면과 구성 요소 견본만 제공합니다.</p></div>' +
      '</div>' +
      '<div class="empty-ledger">' +
      '<p style="font-size:17px;color:var(--ink);margin-bottom:10px">이 화면은 시안 범위 밖 화면입니다.</p>' +
      '<p style="font-family:var(--font-sans);font-size:14px;margin-bottom:20px">아래 필수 시안 화면으로 이동해 장부(Ledger) 디자인을 비교해 보세요.</p>' +
      '<div class="callout-row" style="justify-content:center">' +
      '<a class="btn primary" href="#home">홈</a><a class="btn" href="#calendar">캘린더</a>' +
      '<a class="btn" href="#stock">재고 관리</a><a class="btn" href="#shopping">장보기</a>' +
      '<a class="btn" href="#production">생산 관리</a><a class="btn" href="#recipes">레시피 관리</a>' +
      '<a class="btn danger" href="#consult">수업 진행</a><a class="btn" href="#system">구성 요소</a>' +
      '</div></div>'
  }

  /* --------------------------------------------------------------------------
     메인 렌더링 & 인라인 편집 커밋
     -------------------------------------------------------------------------- */
  function render() {
    state.route = parseRoute()
    if (!isOwner()) {
      // 직원이 ownerOnly 라우트에 머물러 있으면 홈으로
      var blocked = FLAT_NAV.some(function (it) { return it.id === state.route && it.ownerOnly })
      if (blocked) {
        location.hash = '#home'
        return
      }
    }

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
    else if (state.route === 'more') html = renderMore()
    else if (state.route === 'system') html = renderSystem()
    else html = renderOutOfScope(state.route)

    app.innerHTML = html

    if (state.editingKey) {
      var inp = app.querySelector('input[data-edit-key]')
      if (inp) { inp.focus(); inp.select() }
    }
    if (state.route === 'calendar' && state.calMobileMode === 'b' && state.pendingScrollToday) {
      state.pendingScrollToday = false
      requestAnimationFrame(function () {
        var todayRow = document.getElementById('agenda-day-' + D.today)
        if (!todayRow) return
        var strip = document.querySelector('.concept-strip')
        var offset = (strip ? strip.getBoundingClientRect().height : 40) + 14
        var rect = todayRow.getBoundingClientRect()
        var targetY = Math.max(0, Math.round(rect.top + window.scrollY - offset))
        window.scrollTo(0, targetY)
      })
    }
  }

  function commitInlineEdit(key, rawValue) {
    var num = Number(rawValue)
    if (!Number.isFinite(num) || num < 0) {
      toast('0 이상의 올바른 숫자를 입력해 주세요.')
      return
    }
    var parts = key.split(':')
    if (parts[0] === 'ing-stock') {
      var ing = M.ingredient(parts[1])
      if (ing) {
        ing.stock = Math.round(num)
        flashRow('stock:' + ing.id)
        toast(ing.name + ' 보유 재고를 ' + M.fmt.g(ing.stock) + '으로 수정했습니다.')
      }
    } else if (parts[0] === 'ing-inc') {
      var ing2 = M.ingredient(parts[1])
      if (ing2) {
        ing2.incoming = Math.round(num)
        flashRow('stock:' + ing2.id)
        toast(ing2.name + ' 입고 예정을 ' + M.fmt.g(ing2.incoming) + '으로 수정했습니다.')
      }
    } else if (parts[0] === 'run-target') {
      if (num < 1) { toast('목표 수량은 1개 이상이어야 합니다.'); return }
      var run = D.productionRuns.filter(function (r) { return r.id === 'run12' })[0]
      var idx = Number(parts[1])
      if (run && run.items[idx]) {
        run.items[idx].targetQuantity = Math.round(num)
        flashRow('run-item:' + run.items[idx].productId)
        toast('목표 수량을 ' + Math.round(num) + '개로 재계산했습니다.')
      }
    } else if (parts[0] === 'rec-part') {
      if (num < 1) { toast('중량은 1g 이상이어야 합니다.'); return }
      var rec = M.recipe(parts[1])
      var target = rec && rec.parts.filter(function (p) { return p.ingredientId === parts[2] })[0]
      if (target) {
        target.grams = Math.round(num)
        flashRow('part:' + rec.id + ':' + parts[2])
        toast(M.ingredient(parts[2]).name + ' 중량을 ' + M.fmt.g(target.grams) + '으로 수정했습니다.')
      }
    }
    state.editingKey = null
    render()
  }

  /* --------------------------------------------------------------------------
     전역 이벤트 위임
     -------------------------------------------------------------------------- */
  document.querySelector('.role-switch').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-role]')
    if (!btn) return
    state.role = btn.dataset.role
    toast(D.people[state.role].label + ' (' + D.people[state.role].name + ') 모드로 전환했습니다.')
    render()
  })

  document.getElementById('app').addEventListener('click', function (e) {
    var t = e.target.closest('[data-start-edit],[data-complete-booking],[data-open-consult],[data-read-noti],[data-toggle-task],[data-cal-date],[data-cal-mode],[data-cal-shift],[data-cal-today],[data-stock-cat],[data-stock-alert],[data-stock-range],[data-shop-range],[data-toggle-shop],[data-copy-shop],[data-select-recipe],[data-toggle-complete],[data-toggle-rec],[data-demo-toast]')
    if (!t) return

    if (t.dataset.startEdit) {
      state.editingKey = t.dataset.startEdit
      render()
    } else if (t.dataset.completeBooking) {
      var bk = D.bookings.filter(function (b) { return b.id === t.dataset.completeBooking })[0]
      if (bk) {
        bk.status = 'completed'
        flashRow('bk:' + bk.id)
        toast('미완료 수업을 완료 처리했습니다.')
        render()
      }
    } else if (t.dataset.openConsult) {
      state.consultBookingId = t.dataset.openConsult
      if (state.route !== 'consult') location.hash = '#consult'
      else render()
    } else if (t.dataset.readNoti) {
      var noti = D.notifications.filter(function (n) { return n.id === t.dataset.readNoti })[0]
      if (noti) noti.read = true
      toast('알림을 확인 처리했습니다.')
      if (t.dataset.go) location.hash = '#' + t.dataset.go
      else render()
    } else if (t.dataset.toggleTask) {
      var task = D.tasks.filter(function (x) { return x.id === t.dataset.toggleTask })[0]
      if (task) {
        task.done = !task.done
        flashRow('task:' + task.id)
        toast(task.done ? '할 일을 완료했습니다.' : '할 일을 다시 열었습니다.')
        render()
      }
    } else if (t.dataset.calDate) {
      state.calDate = t.dataset.calDate
      state.calYear = Number(state.calDate.slice(0, 4))
      state.calMonth = Number(state.calDate.slice(5, 7))
      render()
    } else if (t.dataset.calMode) {
      state.calMobileMode = t.dataset.calMode
      if (state.calMobileMode === 'b') state.pendingScrollToday = true
      render()
    } else if (t.dataset.calShift) {
      var delta = Number(t.dataset.calShift)
      var m = state.calMonth + delta
      if (m < 1) { state.calYear -= 1; state.calMonth = 12 }
      else if (m > 12) { state.calYear += 1; state.calMonth = 1 }
      else { state.calMonth = m }
      state.calDate = state.calYear + '-' + (state.calMonth < 10 ? '0' : '') + state.calMonth + '-01'
      render()
    } else if (t.dataset.calToday) {
      state.calDate = D.today
      state.calYear = Number(D.today.slice(0, 4))
      state.calMonth = Number(D.today.slice(5, 7))
      if (state.calMobileMode === 'b') state.pendingScrollToday = true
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
      render()
    } else if (t.dataset.shopRange) {
      state.shopFrom = D.today
      state.shopTo = M.addDays(D.today, Number(t.dataset.shopRange))
      render()
    } else if (t.dataset.toggleShop) {
      var id = t.dataset.toggleShop
      state.checkedShop[id] = !state.checkedShop[id]
      flashRow('shop:' + id)
      render()
    } else if (t.dataset.copyShop) {
      var sh = M.shopping(state.shopFrom, state.shopTo)
      var cnt = sh.rows.filter(function (r) { return state.checkedShop[r.ingredient.id] }).length
      toast(cnt > 0 ? '체크한 ' + cnt + '종 장바구니 목록을 정리했습니다(결제 없음).' : '전체 ' + sh.rows.length + '종 장보기 목록을 복사할 준비가 되었습니다.')
    } else if (t.dataset.selectRecipe) {
      state.recipeId = t.dataset.selectRecipe
      state.editingKey = null
      render()
    } else if (t.dataset.toggleComplete) {
      var targetBk = D.bookings.filter(function (b) { return b.id === t.dataset.toggleComplete })[0]
      if (targetBk) {
        targetBk.status = targetBk.status === 'completed' ? 'planned' : 'completed'
        toast(targetBk.status === 'completed' ? '수업을 완료 처리했습니다.' : '수업 상태를 예정으로 되돌렸습니다.')
        render()
      }
    } else if (t.dataset.toggleRec) {
      if (!state.recording) {
        state.recording = true
        state.recSeconds = 0
        state.recTimer = setInterval(function () {
          state.recSeconds += 1
          if (state.route === 'consult') {
            var span = document.querySelector('.rec-timer span:last-child')
            if (span) span.textContent = '녹음 중 · ' + M.fmt.duration(state.recSeconds)
          }
        }, 1000)
        toast('상담 녹음을 시작했습니다.')
        render()
      } else {
        clearInterval(state.recTimer)
        state.recTimer = null
        state.recording = false
        var newId = 'rec' + (D.consult.recordings.length + 1)
        var dur = Math.max(1, state.recSeconds)
        D.consult.recordings.unshift({
          id: newId,
          createdAt: D.today + 'T13:35:00+09:00',
          durationSeconds: dur,
          bytes: dur * 8000
        })
        flashRow('rec:' + newId)
        toast('녹음(' + M.fmt.duration(dur) + ')을 목록에 저장했습니다.')
        render()
      }
    } else if (t.dataset.demoToast) {
      toast('장부 시안의 알림 메시지입니다.')
    }
  })

  document.getElementById('app').addEventListener('keydown', function (e) {
    var inp = e.target.closest('input[data-edit-key]')
    if (!inp) return
    if (e.key === 'Enter') {
      e.preventDefault()
      commitInlineEdit(inp.dataset.editKey, inp.value)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      state.editingKey = null
      render()
    }
  })

  document.getElementById('app').addEventListener('focusout', function (e) {
    var inp = e.target.closest('input[data-edit-key]')
    if (!inp) return
    // 포커스가 빠져나가면 자동 취소하지 않고 값 유지 후 편집 종료
    state.editingKey = null
    render()
  })

  document.getElementById('app').addEventListener('change', function (e) {
    var el = e.target
    if (el.dataset.stockDate === 'from' && el.value) {
      state.stockFrom = el.value
      if (state.stockTo < state.stockFrom) state.stockTo = state.stockFrom
      render()
    } else if (el.dataset.stockDate === 'to' && el.value) {
      state.stockTo = el.value
      if (state.stockFrom > state.stockTo) state.stockFrom = state.stockTo
      render()
    } else if (el.dataset.shopDate === 'from' && el.value) {
      state.shopFrom = el.value
      if (state.shopTo < state.shopFrom) state.shopTo = state.shopFrom
      render()
    } else if (el.dataset.shopDate === 'to' && el.value) {
      state.shopTo = el.value
      if (state.shopFrom > state.shopTo) state.shopFrom = state.shopTo
      render()
    } else if (el.dataset.addPartCat) {
      state.addPartCat = el.value
      render()
    }
  })

  document.getElementById('app').addEventListener('submit', function (e) {
    var form = e.target
    if (form.dataset.addNote) {
      e.preventDefault()
      var text = (new FormData(form).get('text') || '').toString().trim()
      if (!text) return
      var nid = 'n' + (D.dayNotes.length + 1)
      D.dayNotes.push({ id: nid, date: form.dataset.addNote, text: text, actor: D.people[state.role].name })
      flashRow('note:' + nid)
      toast(M.fmt.md(form.dataset.addNote) + ' 메모를 기록했습니다.')
      render()
    } else if (form.dataset.addRecipePart) {
      e.preventDefault()
      var fd = new FormData(form)
      var ingId = String(fd.get('ingredientId') || '')
      var grams = Number(fd.get('grams'))
      if (!ingId || !Number.isFinite(grams) || grams < 1) {
        toast('추가할 재료와 중량(1g 이상)을 확인해 주세요.')
        return
      }
      var rec = M.recipe(form.dataset.addRecipePart)
      if (rec) {
        rec.parts.push({ ingredientId: ingId, grams: Math.round(grams) })
        flashRow('part:' + rec.id + ':' + ingId)
        toast(M.ingredient(ingId).name + ' ' + M.fmt.g(Math.round(grams)) + '을 레시피에 추가했습니다.')
        render()
      }
    } else if (form.dataset.saveConsult) {
      e.preventDefault()
      D.consult.draft = String(new FormData(form).get('draft') || '')
      toast('상담 메모를 저장했습니다.')
    }
  })

  window.addEventListener('hashchange', function () {
    state.editingKey = null
    if (parseRoute() === 'calendar' && state.calMobileMode === 'b') state.pendingScrollToday = true
    render()
  })

  render()
})()
