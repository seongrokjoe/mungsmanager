/* ==========================================================================
   C3. 주방 보드 (Kitchen Board) — Interactive Static Prototype
   Bright, wet-hands, standing-distance touch-first workshop board.
   Uses window.MUNGS (../shared/data.js + ../shared/calc.js) exclusively.
   ========================================================================== */
(function () {
  'use strict'

  var M = window.MUNGS
  var D = M.data
  var FMT = M.fmt

  var ICONS = {
    back: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M15 18l-6-6 6-6"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>',
    mic: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/></svg>',
    alert: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 3L2 20h20L12 3zM12 9v5M12 17h.01"/></svg>'
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function findNavMeta(pageId) {
    if (pageId === 'system') return { group: { id: 'office', label: '운영' }, item: { id: 'system', label: '구성 요소 견본', ready: true } }
    for (var i = 0; i < M.nav.length; i++) {
      var g = M.nav[i]
      for (var j = 0; j < g.items.length; j++) {
        if (g.items[j].id === pageId) return { group: g, item: g.items[j] }
      }
    }
    return { group: M.nav[0], item: M.nav[0].items[0] }
  }

  var state = {
    role: 'owner', // 'owner' | 'staff'
    page: 'home',
    groupId: 'today',
    clockTime: '13:20', // 가상 공방 기준 시각 (10:00 완료 뒤, 13:30 보리 수업 10분 전)
    mobileMoreOpen: false,

    // Calendar
    calendarDate: D.today,
    calNoteError: '',

    // Stock
    stockFrom: D.today,
    stockTo: M.addDays(D.today, 5),
    stockCat: 'all',
    stockDirectId: null,
    stockDirectError: '',

    // Shopping
    shopFrom: D.today,
    shopTo: M.addDays(D.today, 2),
    shopChecked: {},

    // Production 3-step (1: 재료 확인, 2: 계량, 3: 완료)
    prodRunId: 'run12',
    prodStep: 1,
    prodWeighed: {},
    prodActual: {},

    // Recipes
    recipeId: 'r1',
    recipeAddCat: 'meat',
    recipeAddIng: 'i01',
    recipeAddGrams: 100,
    recipeAddError: '',

    // Consult
    consultBookingId: D.consult.bookingId,
    consultDrafts: { b12: D.consult.draft },
    recording: false,
    recordingSec: 0,
    recordingTimer: null
  }

  function isOwner() {
    return state.role === 'owner'
  }

  function visibleItems(group) {
    return group.items.filter(function (it) { return isOwner() || !it.ownerOnly })
  }

  function showToast(msg, isError) {
    var root = document.getElementById('toast-root')
    if (!root) return
    var el = document.createElement('div')
    el.className = 'kb-toast' + (isError ? ' error' : '')
    el.textContent = msg
    root.appendChild(el)
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el) }, 2600)
  }

  function parseHash() {
    var h = (location.hash || '#home').replace(/^#/, '').trim()
    return h || 'home'
  }

  function navigate(pageId) {
    var meta = findNavMeta(pageId)
    if (meta.item.ownerOnly && !isOwner()) {
      showToast('직원 화면에서는 열 수 없는 메뉴예요.', true)
      pageId = 'home'
      meta = findNavMeta('home')
    }
    state.page = pageId
    if (pageId !== 'system') state.groupId = meta.group.id
    state.mobileMoreOpen = false
    if (location.hash !== '#' + pageId) {
      history.replaceState(null, '', '#' + pageId)
    }
    render()
  }

  function sigTag(kind, text) {
    var cls = kind === 'short' ? 'short' : kind === 'risk' ? 'risk' : kind === 'ok' ? 'ok' : 'neutral'
    return '<span class="kb-sig ' + cls + '">' + esc(text) + '</span>'
  }

  function bookingStatusText(s) {
    return s === 'completed' ? '완료' : s === 'cancelled' ? '취소' : '예정'
  }

  // =========================================================================
  // 1. HOME (#home) — 시간 순 타임라인 + "지금 13:20" 선
  // =========================================================================
  function renderHome() {
    var sum = M.todaySummary()
    var html = ''

    html += '<div class="kb-page-head">'
      + '<div><h1 class="kb-h1">오늘의 주방 보드</h1><div class="kb-sub">' + FMT.long(sum.date) + ' · 지금 할 일 순서대로</div></div>'
      + '<button type="button" class="kb-btn primary" data-action="go" data-page="consult">' + ICONS.mic + ' 다음 수업 진행 (13:30 보리)</button>'
      + '</div>'

    // Urgent Signal Strip (4 big high-contrast blocks, NOT small cards)
    html += '<div class="kb-urgent-strip">'
      + '<div class="kb-urgent-cell ' + (sum.stock.counts.short ? 'red' : 'green') + '">'
      + '<span class="kb-urgent-label">재고 부족 (+5일)</span>'
      + '<span class="kb-urgent-val">' + sum.stock.counts.short + '종 부족 · ' + sum.stock.counts.risk + '종 예상</span>'
      + '<button type="button" class="kb-btn sm" data-action="go" data-page="stock">재고 보드 열기</button>'
      + '</div>'
      + '<div class="kb-urgent-cell ' + (sum.pastOpen.length ? 'yellow' : 'green') + '">'
      + '<span class="kb-urgent-label">어제 미완료 수업</span>'
      + '<span class="kb-urgent-val">' + sum.pastOpen.length + '건 확인 필요</span>'
      + (sum.pastOpen.length ? '<button type="button" class="kb-btn sm primary" data-complete-bk="' + sum.pastOpen[0].booking.id + '">12.18 보리 바로 완료</button>' : '<span class="kb-row-meta">모두 완료됨</span>')
      + '</div>'
      + '<div class="kb-urgent-cell yellow">'
      + '<span class="kb-urgent-label">다음 생산 일정</span>'
      + '<span class="kb-urgent-val">' + (sum.nextRun ? 'D-' + sum.nextRun.dDay + ' · ' + esc(sum.nextRun.run.name) : '일정 없음') + '</span>'
      + '<button type="button" class="kb-btn sm" data-action="go" data-page="production">생산 준비 보기</button>'
      + '</div>'
      + '<div class="kb-urgent-cell">'
      + '<span class="kb-urgent-label">읽지 않은 알림</span>'
      + '<span class="kb-urgent-val">' + sum.unread.length + '건</span>'
      + '<span class="kb-row-meta">' + (sum.unread.length ? esc(sum.unread[0].title) : '새 알림 없음') + '</span>'
      + '</div>'
      + '</div>'

    // Timeline with explicit "지금 13:20" divider line
    html += '<section class="kb-lane" aria-label="오늘 시간 순 타임라인">'
      + '<div class="kb-lane-head ink"><span>오늘 수업 타임라인 (' + sum.bookings.length + '건)</span><span>눌러서 완료 · 길게 눌러 되돌리기</span></div>'

    var nowInserted = false
    sum.bookings.forEach(function (v) {
      var bk = v.booking
      if (!nowInserted && bk.time >= state.clockTime) {
        nowInserted = true
        html += '<div class="kb-now-line"><span>지금 ' + esc(state.clockTime) + '</span><span class="kb-now-rule" aria-hidden="true"></span><span>다음 수업 준비</span></div>'
      }
      var done = bk.status === 'completed'
      var menuStr = v.menus.map(function (m) { return m.recipe.name + ' ' + FMT.scale(m.scale) }).join(', ')
      html += '<div class="kb-row' + (done ? ' is-done' : '') + '">'
        + '<div class="kb-time-badge">' + esc(bk.time) + '</div>'
        + '<div class="kb-row-main">'
        + '<div class="kb-row-title">' + esc(v.dog.name) + ' <span class="kb-sub">(' + esc(v.dog.breed) + ' · 보호자 ' + esc(v.owner.name) + ')</span> ' + sigTag(done ? 'ok' : 'risk', bookingStatusText(bk.status)) + '</div>'
        + '<div class="kb-row-meta">' + esc(menuStr) + ' · 담당 ' + esc(bk.staff) + (bk.note ? ' · ' + esc(bk.note) : '') + '</div>'
        + '</div>'
        + '<div class="kb-row-right">'
        + '<button type="button" class="kb-btn sm" data-open-consult="' + bk.id + '">수업 진행</button>'
        + (done
          ? '<button type="button" class="kb-btn sm done" data-hold-undo-bk="' + bk.id + '" title="길게 눌러 되돌리기">' + ICONS.check + ' 완료됨 (길게 눌러 되돌림)</button>'
          : '<button type="button" class="kb-btn sm primary" data-complete-bk="' + bk.id + '">눌러서 완료</button>')
        + '</div></div>'
    })
    if (!nowInserted) {
      html += '<div class="kb-now-line"><span>지금 ' + esc(state.clockTime) + '</span><span class="kb-now-rule" aria-hidden="true"></span><span>오늘 예정 수업 끝</span></div>'
    }
    html += '</section>'

    // Today Notes + Unread Notifications
    html += '<section class="kb-lane" aria-label="오늘 메모와 알림">'
      + '<div class="kb-lane-head yellow"><span>오늘 메모 · 새 알림</span><button type="button" class="kb-btn sm" data-action="go" data-page="calendar">캘린더 메모</button></div>'
    sum.notes.forEach(function (n) {
      html += '<div class="kb-row"><div class="kb-row-main"><div class="kb-row-title">' + sigTag('neutral', '오늘 메모') + ' ' + esc(n.text) + '</div><div class="kb-row-meta">작성 ' + esc(n.actor) + '</div></div></div>'
    })
    sum.unread.forEach(function (nf) {
      html += '<div class="kb-row is-risk"><div class="kb-row-main"><div class="kb-row-title">' + sigTag('risk', '안 읽음') + ' ' + esc(nf.title) + '</div><div class="kb-row-meta">' + esc(nf.body) + '</div></div>'
        + '<div class="kb-row-right"><button type="button" class="kb-btn sm" data-notif-read="' + nf.id + '">확인 완료</button><button type="button" class="kb-btn sm primary" data-notif-go="' + nf.id + ':' + esc(nf.screen) + '">이동</button></div></div>'
    })
    html += '</section>'

    // Today Tasks (Tap to complete, hold to undo)
    html += '<section class="kb-lane" aria-label="오늘 할 일">'
      + '<div class="kb-lane-head soft"><span>오늘·임박 할 일 (' + sum.tasks.length + '건)</span><span>눌러서 완료 · 길게 눌러 되돌림</span></div>'
    sum.tasks.forEach(function (t) {
      html += '<div class="kb-row' + (t.done ? ' is-done' : '') + '">'
        + '<div class="kb-row-main"><div class="kb-row-title">' + (t.done ? '<s>' + esc(t.title) + '</s>' : esc(t.title)) + '</div><div class="kb-row-meta">담당 ' + esc(t.assignee) + ' · 기한 ' + FMT.date(t.due) + '</div></div>'
        + '<div class="kb-row-right">'
        + (t.done
          ? '<button type="button" class="kb-btn sm done" data-hold-undo-task="' + t.id + '">' + ICONS.check + ' 완료 (길게 눌러 되돌림)</button>'
          : '<button type="button" class="kb-btn sm primary" data-complete-task="' + t.id + '">눌러서 완료</button>')
        + '</div></div>'
    })
    html += '</section>'

    return html
  }

  // =========================================================================
  // 2. CALENDAR (#calendar)
  // =========================================================================
  function renderCalendar() {
    var cal = M.calendar(2026, 12)
    var allDays = []
    cal.weeks.forEach(function (w) { w.forEach(function (d) { allDays.push(d) }) })
    var sel = allDays.filter(function (d) { return d.date === state.calendarDate })[0] || allDays.filter(function (d) { return d.isToday })[0]

    var html = '<div class="kb-page-head">'
      + '<div><h1 class="kb-h1">2026년 12월 캘린더</h1><div class="kb-sub">날짜를 누르면 아래 보드에서 예약·생산·메모를 바로 확인해요</div></div>'
      + '<button type="button" class="kb-btn primary" data-cal-date="' + D.today + '">오늘 (' + FMT.md(D.today) + ')</button>'
      + '</div>'

    html += '<div class="kb-cal-grid">'
      + '<div class="kb-cal-wd">일</div><div class="kb-cal-wd">월</div><div class="kb-cal-wd">화</div><div class="kb-cal-wd">수</div><div class="kb-cal-wd">목</div><div class="kb-cal-wd">금</div><div class="kb-cal-wd">토</div>'

    allDays.forEach(function (d) {
      var cls = 'kb-cal-cell' + (d.inMonth ? '' : ' out') + (d.isToday ? ' today' : '') + (d.date === sel.date ? ' selected' : '')
      html += '<button type="button" class="' + cls + '" data-cal-date="' + d.date + '">'
        + '<span class="kb-cal-day">' + d.day + (d.isToday ? ' 오늘' : '') + '</span>'
      d.runs.forEach(function (r) {
        html += '<span class="kb-cal-tag run">생산 · ' + esc(r.name) + '</span>'
      })
      d.bookings.slice(0, 2).forEach(function (bv) {
        html += '<span class="kb-cal-tag ' + (bv.booking.status === 'completed' ? 'done' : '') + '">' + esc(bv.booking.time) + ' ' + esc(bv.dog.name) + '·' + esc(bv.owner.name) + '</span>'
      })
      if (d.bookings.length > 2) {
        html += '<span class="kb-cal-tag">+' + (d.bookings.length - 2) + '건</span>'
      }
      if (d.notes.length) {
        html += '<span class="kb-cal-tag note">메모: ' + esc(d.notes[0].text) + '</span>'
      }
      html += '</button>'
    })
    html += '</div>'

    // Selected Date Big Detail Lane
    html += '<section class="kb-lane" aria-label="선택한 날짜 상세">'
      + '<div class="kb-lane-head ink"><span>' + FMT.long(sel.date) + ' 상세</span><span>예약 ' + sel.bookings.length + '건 · 메모 ' + sel.notes.length + '건</span></div>'

    sel.runs.forEach(function (r) {
      html += '<div class="kb-row is-risk"><div class="kb-row-main"><div class="kb-row-title">' + sigTag('risk', '생산 기간') + ' ' + esc(r.name) + '</div><div class="kb-row-meta">' + FMT.md(r.startDate) + ' ~ ' + FMT.md(r.endDate) + (r.note ? ' · ' + esc(r.note) : '') + '</div></div>'
        + '<button type="button" class="kb-btn sm primary" data-action="go" data-page="production">생산 보드 열기</button></div>'
    })

    if (!sel.bookings.length) {
      html += '<div class="kb-row"><div class="kb-row-meta">이 날짜에는 예정된 수업이 없어요.</div></div>'
    } else {
      sel.bookings.forEach(function (bv) {
        var bk = bv.booking
        html += '<div class="kb-row' + (bk.status === 'completed' ? ' is-done' : '') + '">'
          + '<div class="kb-time-badge">' + esc(bk.time) + '</div>'
          + '<div class="kb-row-main"><div class="kb-row-title">' + esc(bv.dog.name) + ' (' + esc(bv.owner.name) + ') ' + sigTag(bk.status === 'completed' ? 'ok' : bk.status === 'cancelled' ? 'neutral' : 'risk', bookingStatusText(bk.status)) + '</div>'
          + '<div class="kb-row-meta">' + esc(bv.menus.map(function (m) { return m.recipe.name + ' ' + FMT.scale(m.scale) }).join(', ')) + ' · 담당 ' + esc(bk.staff) + (isOwner() ? ' · ' + FMT.won(bk.price) : '') + (bk.note ? ' · ' + esc(bk.note) : '') + '</div></div>'
          + '<button type="button" class="kb-btn sm" data-open-consult="' + bk.id + '">수업 진행</button>'
          + '</div>'
      })
    }

    // Notes + Add Form
    sel.notes.forEach(function (n) {
      html += '<div class="kb-row"><div class="kb-row-main"><div class="kb-row-title">' + sigTag('neutral', '날짜 메모') + ' ' + esc(n.text) + '</div><div class="kb-row-meta">작성 ' + esc(n.actor) + '</div></div>'
        + '<button type="button" class="kb-btn sm" data-del-daynote="' + n.id + '">삭제</button></div>'
    })

    html += '<form id="kb-daynote-form" class="kb-row" style="background:var(--surface)">'
      + '<div class="kb-field" style="flex:1 1 260px">'
      + '<label class="kb-label" for="kb-daynote-input">' + FMT.md(sel.date) + ' 새 메모 추가</label>'
      + '<input id="kb-daynote-input" class="kb-input' + (state.calNoteError ? ' is-error' : '') + '" type="text" placeholder="예: 고구마 택배 도착, 오븐 점검, 휴무">'
      + (state.calNoteError ? '<span class="kb-error-msg">' + esc(state.calNoteError) + '</span>' : '')
      + '</div>'
      + '<button type="submit" class="kb-btn primary">메모 저장</button>'
      + '</form></section>'

    return html
  }

  // =========================================================================
  // 3. STOCK (#stock) — 3 Vertical Status Lanes (부족 → 부족 예상 → 여유) + 100g Steppers
  // =========================================================================
  function renderStock() {
    var data = M.stockRows(state.stockFrom, state.stockTo)
    var daySpan = Math.round((new Date(state.stockTo) - new Date(state.stockFrom)) / 864e5)

    var filtered = data.rows.filter(function (r) {
      return state.stockCat === 'all' || r.ingredient.category === state.stockCat
    })

    var lanes = [
      { key: 'short', title: '1. 부족 — 즉시 발주·입고 필요', headCls: 'red', rowCls: 'is-short', rows: filtered.filter(function (r) { return r.status === 'short' }) },
      { key: 'risk', title: '2. 부족 예상 — 안전재고 미달 예정', headCls: 'yellow', rowCls: 'is-risk', rows: filtered.filter(function (r) { return r.status === 'risk' }) },
      { key: 'ok', title: '3. 여유 — 충분함', headCls: 'green', rowCls: '', rows: filtered.filter(function (r) { return r.status === 'ok' }) }
    ]

    var html = '<div class="kb-page-head">'
      + '<div><h1 class="kb-h1">재고 레인 보드</h1><div class="kb-sub">기간 ' + FMT.md(state.stockFrom) + ' ~ ' + FMT.md(state.stockTo) + ' · 부족 ' + data.counts.short + '종 · 부족 예상 ' + data.counts.risk + '종 · 여유 ' + data.counts.ok + '종</div></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      + '<button type="button" class="kb-btn sm' + (daySpan === 2 ? ' ink' : '') + '" data-stock-days="2">+2일</button>'
      + '<button type="button" class="kb-btn sm' + (daySpan === 5 ? ' ink' : '') + '" data-stock-days="5">+5일(기본)</button>'
      + '<button type="button" class="kb-btn sm' + (daySpan === 14 ? ' ink' : '') + '" data-stock-days="14">+14일</button>'
      + '</div></div>'

    // 4 Category Big Buttons
    html += '<div style="display:flex;gap:8px;flex-wrap:wrap" role="group" aria-label="재료 분류">'
      + '<button type="button" class="kb-btn sm' + (state.stockCat === 'all' ? ' primary' : '') + '" data-stock-cat="all">전체 (' + data.rows.length + ')</button>'
    M.categories.forEach(function (c) {
      var cnt = data.rows.filter(function (r) { return r.ingredient.category === c.id }).length
      html += '<button type="button" class="kb-btn sm' + (state.stockCat === c.id ? ' primary' : '') + '" data-stock-cat="' + c.id + '">' + esc(c.label) + ' (' + cnt + ')</button>'
    })
    html += '</div>'

    // 3 Vertical Lanes: Short -> Risk -> OK
    lanes.forEach(function (lane) {
      html += '<section class="kb-lane" aria-label="' + esc(lane.title) + '">'
        + '<div class="kb-lane-head ' + lane.headCls + '"><span>' + esc(lane.title) + '</span><span class="num">' + lane.rows.length + '종</span></div>'
      if (!lane.rows.length) {
        html += '<div class="kb-row"><div class="kb-row-meta">해당 상태의 재료가 없어요.</div></div>'
      } else {
        lane.rows.forEach(function (r) {
          var ing = r.ingredient
          var editing = state.stockDirectId === ing.id
          html += '<div class="kb-row ' + lane.rowCls + '">'
            + '<div class="kb-row-main">'
            + '<div class="kb-row-title">' + esc(ing.name) + ' ' + sigTag(r.status, r.statusLabel) + ' <span class="kb-sub">' + esc(M.categoryLabel[ing.category]) + ' · ' + esc(ing.storage) + '</span></div>'
            + '<div class="kb-row-meta num">필요량 ' + FMT.g(r.required) + ' · 안전재고 ' + FMT.g(ing.safety) + ' · 입고예정 ' + (ing.incoming ? '+' + FMT.g(ing.incoming) : '0g') + ' · 예상잔여 ' + FMT.g(r.after) + '</div>'
            + '</div>'
            + '<div class="kb-row-right">'
            + '<div class="kb-stepper" role="group" aria-label="' + esc(ing.name) + ' 재고 100g 조절">'
            + '<button type="button" class="kb-step-btn" data-stock-minus="' + ing.id + '" aria-label="' + esc(ing.name) + ' 100g 빼기">−100</button>'
            + '<span class="kb-step-val">' + FMT.g(ing.stock) + '</span>'
            + '<button type="button" class="kb-step-btn" data-stock-plus="' + ing.id + '" aria-label="' + esc(ing.name) + ' 100g 더하기">+100</button>'
            + '</div>'
            + '<button type="button" class="kb-btn sm" data-stock-direct="' + ing.id + '">' + (editing ? '닫기' : '직접 입력') + '</button>'
            + '</div></div>'
          if (editing) {
            html += '<form class="kb-row" style="background:var(--surface)" data-stock-direct-form="' + ing.id + '">'
              + '<div class="kb-field" style="flex:1 1 200px">'
              + '<label class="kb-label" for="kb-direct-g">' + esc(ing.name) + ' 정확한 재고 수량 (g)</label>'
              + '<input id="kb-direct-g" class="kb-input num' + (state.stockDirectError ? ' is-error' : '') + '" type="number" min="0" step="10" value="' + ing.stock + '">'
              + (state.stockDirectError ? '<span class="kb-error-msg">' + esc(state.stockDirectError) + '</span>' : '')
              + '</div>'
              + '<button type="submit" class="kb-btn primary">수량 반영</button>'
              + '</form>'
          }
        })
      }
      html += '</section>'
    })

    return html
  }

  // =========================================================================
  // 4. SHOPPING (#shopping)
  // =========================================================================
  function renderShopping() {
    var data = M.shopping(state.shopFrom, state.shopTo)
    var daySpan = Math.round((new Date(state.shopTo) - new Date(state.shopFrom)) / 864e5)
    var checkedRows = data.rows.filter(function (r) { return !!state.shopChecked[r.ingredient.id] })
    var checkedPacks = checkedRows.reduce(function (s, x) { return s + x.packs }, 0)
    var checkedAmount = checkedRows.reduce(function (s, x) { return s + x.amount }, 0)

    var html = '<div class="kb-page-head">'
      + '<div><h1 class="kb-h1">장보기 체크 보드</h1><div class="kb-sub">기간 ' + FMT.md(state.shopFrom) + ' ~ ' + FMT.md(state.shopTo) + ' · 실제 결제 없음 (장바구니 담기 준비)</div></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      + '<button type="button" class="kb-btn sm' + (daySpan === 2 ? ' ink' : '') + '" data-shop-days="2">+2일(기본)</button>'
      + '<button type="button" class="kb-btn sm' + (daySpan === 5 ? ' ink' : '') + '" data-shop-days="5">+5일</button>'
      + '<button type="button" class="kb-btn sm' + (daySpan === 14 ? ' ink' : '') + '" data-shop-days="14">+14일</button>'
      + '</div></div>'

    // Summary Bar
    html += '<div class="kb-urgent-strip">'
      + '<div class="kb-urgent-cell"><span class="kb-urgent-label">구매 필요 품목</span><span class="kb-urgent-val">' + data.rows.length + '종 (' + data.bySupplier.length + '개 구매처)</span></div>'
      + '<div class="kb-urgent-cell green"><span class="kb-urgent-label">장바구니 체크</span><span class="kb-urgent-val">' + checkedRows.length + '종 · ' + checkedPacks + '팩</span></div>'
      + (isOwner() ? '<div class="kb-urgent-cell yellow"><span class="kb-urgent-label">예상 총액 (체크 ' + FMT.won(checkedAmount) + ')</span><span class="kb-urgent-val">' + FMT.won(data.amount) + '</span></div>' : '')
      + '</div>'

    if (!data.rows.length) {
      html += '<div class="kb-empty"><h2 class="kb-h2">지금 살 재료가 없어요</h2><p class="kb-sub">선택한 기간의 모든 재료가 여유 상태입니다.</p></div>'
    } else {
      data.bySupplier.forEach(function (sup) {
        html += '<section class="kb-lane">'
          + '<div class="kb-lane-head ink"><span>' + esc(sup.supplier) + ' (' + sup.rows.length + '종)</span>' + (isOwner() ? '<span class="num">소계 ' + FMT.won(sup.amount) + '</span>' : '') + '</div>'
        sup.rows.forEach(function (r) {
          var id = r.ingredient.id
          var chk = !!state.shopChecked[id]
          html += '<div class="kb-row' + (chk ? ' is-done' : r.status === 'short' ? ' is-short' : ' is-risk') + '">'
            + '<div class="kb-row-main">'
            + '<div class="kb-row-title">' + esc(r.ingredient.name) + ' ' + sigTag(r.status, r.statusLabel) + '</div>'
            + '<div class="kb-row-meta num">필요 ' + FMT.g(r.need) + ' · 1팩 ' + FMT.g(r.ingredient.packGrams) + ' → <strong>' + r.packs + '팩 (' + FMT.g(r.grams) + ')</strong>' + (isOwner() ? ' · ' + FMT.won(r.amount) : '') + '</div>'
            + '</div>'
            + '<div class="kb-row-right">'
            + '<span class="kb-big-num">' + r.packs + '팩</span>'
            + '<button type="button" class="kb-btn ' + (chk ? 'done' : 'primary') + '" data-shop-toggle="' + id + '">' + (chk ? ICONS.check + ' 담기 준비됨' : '장바구니 체크') + '</button>'
            + '</div></div>'
        })
        html += '</section>'
      })
      html += '<div style="display:flex;justify-content:flex-end;gap:12px;flex-wrap:wrap">'
        + '<button type="button" class="kb-btn" data-action="shop-check-all">전체 체크 / 해제</button>'
        + '<button type="button" class="kb-btn primary" data-action="shop-confirm" ' + (!checkedRows.length ? 'disabled' : '') + '>체크한 ' + checkedRows.length + '품목 장바구니 준비 완료 (결제 없음)</button>'
        + '</div>'
    }

    return html
  }

  // =========================================================================
  // 5. PRODUCTION (#production) — 단계별 진행 (1. 재료 확인 → 2. 계량 → 3. 완료)
  // =========================================================================
  function renderProduction() {
    var pv = M.runPreview(state.prodRunId)
    var weighedCount = pv.needs.filter(function (n) { return !!state.prodWeighed[n.ingredient.id] }).length

    var html = '<div class="kb-page-head">'
      + '<div><h1 class="kb-h1">' + esc(pv.run.name) + '</h1><div class="kb-sub num">' + FMT.md(pv.run.startDate) + ' ~ ' + FMT.md(pv.run.endDate) + ' (' + pv.days + '일 · D-' + pv.dDay + ') · ' + esc(pv.run.note || '') + '</div></div>'
      + '<button type="button" class="kb-btn" data-action="prod-to-shop">부족분 장보기</button>'
      + '</div>'

    // 3-Step Progression Bar
    html += '<div class="kb-steps" role="tablist" aria-label="생산 진행 단계">'
      + '<button type="button" class="kb-step-tab' + (state.prodStep > 1 ? ' done' : '') + '" aria-current="' + (state.prodStep === 1 ? 'step' : 'false') + '" data-prod-step="1"><span>1단계 · 재료 확인</span><span style="font-size:14px;font-weight:700">부족 ' + pv.shortCount + '종</span></button>'
      + '<button type="button" class="kb-step-tab' + (state.prodStep > 2 ? ' done' : '') + '" aria-current="' + (state.prodStep === 2 ? 'step' : 'false') + '" data-prod-step="2"><span>2단계 · 계량</span><span style="font-size:14px;font-weight:700">' + weighedCount + ' / ' + pv.needs.length + '종 완료</span></button>'
      + '<button type="button" class="kb-step-tab" aria-current="' + (state.prodStep === 3 ? 'step' : 'false') + '" data-prod-step="3"><span>3단계 · 완료</span><span style="font-size:14px;font-weight:700">실제 생산 수량 기록</span></button>'
      + '</div>'

    // Always-visible Product Target Quantity Stepper Lane (instant recalculation)
    html += '<section class="kb-lane" aria-label="목표 수량과 배수">'
      + '<div class="kb-lane-head ink"><span>제품별 목표 수량 · 배수 자동 계산</span>'
      + (isOwner() ? '<span class="num">원가 ' + FMT.won(pv.cost) + ' · 예상 매출 ' + FMT.won(pv.amount) + '</span>' : '<span>제품 ' + pv.items.length + '종</span>')
      + '</div>'

    pv.items.forEach(function (it) {
      html += '<div class="kb-row">'
        + '<div class="kb-row-main">'
        + '<div class="kb-row-title">' + esc(it.product.name) + ' ' + sigTag('risk', FMT.scale(it.scale)) + '</div>'
        + '<div class="kb-row-meta num">1배 ' + it.unitsPerBatch + '개 · 정확 ' + it.exactScale + '배 → 예상 <strong>' + it.expectedQuantity + '개</strong> (남는 수량 ' + it.surplus + '개)' + (isOwner() ? ' · 원가 ' + FMT.won(it.cost) + ' · 매출 ' + FMT.won(it.amount) : '') + '</div>'
        + '</div>'
        + '<div class="kb-row-right">'
        + '<div class="kb-stepper" role="group" aria-label="' + esc(it.product.name) + ' 목표 수량 조절">'
        + '<button type="button" class="kb-step-btn" data-prod-delta="' + it.product.id + ':-4" aria-label="4개 빼기">−4</button>'
        + '<span class="kb-step-val">' + it.targetQuantity + '개</span>'
        + '<button type="button" class="kb-step-btn" data-prod-delta="' + it.product.id + ':4" aria-label="4개 더하기">+4</button>'
        + '</div></div></div>'
    })
    html += '</section>'

    // Step Content
    if (state.prodStep === 1) {
      html += '<section class="kb-lane"><div class="kb-lane-head ' + (pv.shortCount ? 'red' : 'green') + '"><span>1단계 · 분류별 재료 확인 (부족 ' + pv.shortCount + '종)</span><button type="button" class="kb-btn sm primary" data-prod-step="2">2단계 계량으로 →</button></div>'
      pv.groups.forEach(function (g) {
        html += '<div class="kb-row" style="min-height:44px;background:var(--surface);padding:8px 18px"><strong>' + esc(g.category.label) + ' (' + g.rows.length + '종)</strong></div>'
        g.rows.forEach(function (n) {
          html += '<div class="kb-row' + (n.shortage > 0 ? ' is-short' : '') + '">'
            + '<div class="kb-row-main"><div class="kb-row-title">' + esc(n.ingredient.name) + ' ' + (n.shortage > 0 ? sigTag('short', '부족 ' + FMT.g(n.shortage)) : sigTag('ok', '충분')) + '</div>'
            + '<div class="kb-row-meta num">보유 ' + FMT.g(n.stock) + ' · 입고예정 ' + FMT.g(n.incoming) + ' · 앞선 예약 ' + FMT.g(n.reservedBefore) + (isOwner() ? ' · 원가 ' + FMT.won(n.cost) : '') + '</div></div>'
            + '<span class="kb-big-num">' + FMT.g(n.required) + '</span>'
            + '</div>'
        })
      })
      html += '</section>'
    } else if (state.prodStep === 2) {
      html += '<section class="kb-lane"><div class="kb-lane-head yellow"><span>2단계 · 재료 계량 체크 (' + weighedCount + ' / ' + pv.needs.length + '종)</span><button type="button" class="kb-btn sm ink" data-prod-step="3">3단계 완료로 →</button></div>'
      pv.needs.forEach(function (n) {
        var done = !!state.prodWeighed[n.ingredient.id]
        html += '<div class="kb-row' + (done ? ' is-done' : '') + '">'
          + '<div class="kb-row-main"><div class="kb-row-title">' + esc(n.ingredient.name) + ' <span class="kb-sub">' + esc(M.categoryLabel[n.category]) + '</span></div>'
          + '<div class="kb-row-meta">저울에 계량한 뒤 오른쪽 큰 단추를 누르세요</div></div>'
          + '<div class="kb-row-right">'
          + '<span class="kb-big-num">' + FMT.g(n.required) + '</span>'
          + (done
            ? '<button type="button" class="kb-btn done" data-hold-undo-weigh="' + n.ingredient.id + '">' + ICONS.check + ' 계량 완료 (길게 눌러 되돌림)</button>'
            : '<button type="button" class="kb-btn primary" data-weigh-ok="' + n.ingredient.id + '">계량 완료</button>')
          + '</div></div>'
      })
      html += '</section>'
    } else {
      html += '<section class="kb-lane"><div class="kb-lane-head green"><span>3단계 · 실제 생산 수량 확인 및 완료</span><span>' + (pv.run.status === 'completed' ? '완료됨' : '진행 중') + '</span></div>'
      pv.items.forEach(function (it) {
        var actual = state.prodActual[it.product.id] != null ? state.prodActual[it.product.id] : it.expectedQuantity
        html += '<div class="kb-row"><div class="kb-row-main"><div class="kb-row-title">' + esc(it.product.name) + '</div><div class="kb-row-meta num">예상 생산 ' + it.expectedQuantity + '개 (' + FMT.scale(it.scale) + ')</div></div>'
          + '<div class="kb-stepper"><button type="button" class="kb-step-btn" data-actual-delta="' + it.product.id + ':-1">−1</button>'
          + '<span class="kb-step-val">' + actual + '개</span>'
          + '<button type="button" class="kb-step-btn" data-actual-delta="' + it.product.id + ':1">+1</button></div></div>'
      })
      html += '<div class="kb-row" style="justify-content:flex-end;background:var(--surface)">'
        + '<button type="button" class="kb-btn" data-prod-step="2">← 계량으로</button>'
        + '<button type="button" class="kb-btn done" data-action="prod-complete">' + ICONS.check + ' 생산 완료 처리</button>'
        + '</div></section>'
    }

    return html
  }

  // =========================================================================
  // 6. RECIPES (#recipes) — 2-Step Category -> Ingredient Big Touch Picker
  // =========================================================================
  function renderRecipes() {
    var det = M.recipeDetail(state.recipeId)
    var catIngs = D.ingredients.filter(function (i) { return i.category === state.recipeAddCat })
    if (!catIngs.some(function (i) { return i.id === state.recipeAddIng })) {
      state.recipeAddIng = catIngs.length ? catIngs[0].id : ''
    }

    var html = '<div class="kb-page-head">'
      + '<div><h1 class="kb-h1">레시피 · ' + esc(det.recipe.name) + '</h1><div class="kb-sub">v' + det.recipe.version + ' · 사용 제품: ' + (det.usedBy.length ? det.usedBy.map(function (p) { return p.name }).join(', ') : '수업 전용') + '</div></div>'
      + '</div>'

    // Big Recipe Selector Buttons
    html += '<div style="display:flex;gap:8px;flex-wrap:wrap">'
    D.recipes.forEach(function (r) {
      html += '<button type="button" class="kb-btn sm' + (r.id === state.recipeId ? ' ink' : '') + '" data-rec-sel="' + r.id + '">' + esc(r.name) + '</button>'
    })
    html += '</div>'

    // Key Metrics Strip
    html += '<div class="kb-urgent-strip">'
      + '<div class="kb-urgent-cell"><span class="kb-urgent-label">배합 총 중량 (1배)</span><span class="kb-urgent-val">' + FMT.g(det.total) + '</span></div>'
      + '<div class="kb-urgent-cell"><span class="kb-urgent-label">완성 중량</span><span class="kb-urgent-val">' + FMT.g(det.recipe.yield) + '</span></div>'
      + '<div class="kb-urgent-cell"><span class="kb-urgent-label">재료 수</span><span class="kb-urgent-val">' + det.recipe.parts.length + '종</span></div>'
      + (isOwner() ? '<div class="kb-urgent-cell yellow"><span class="kb-urgent-label">1배 재료 원가</span><span class="kb-urgent-val">' + FMT.won(det.cost) + '</span></div>' : '')
      + '</div>'

    // Grouped Ingredient Big Rows
    det.groups.forEach(function (g) {
      html += '<section class="kb-lane">'
        + '<div class="kb-lane-head soft"><span>' + esc(g.category.label) + '</span><span class="num">' + g.rows.length + '종</span></div>'
      g.rows.forEach(function (row) {
        html += '<div class="kb-row">'
          + '<div class="kb-row-main"><div class="kb-row-title">' + esc(row.ingredient.name) + '</div><div class="kb-row-meta">' + esc(row.ingredient.storage) + (isOwner() ? ' · ' + FMT.won(row.cost) : '') + '</div></div>'
          + '<div class="kb-row-right"><span class="kb-big-num">' + FMT.g(row.grams) + '</span>'
          + '<button type="button" class="kb-btn sm" data-rec-del="' + row.ingredient.id + '">제거</button></div>'
          + '</div>'
      })
      html += '</section>'
    })

    // Method
    html += '<section class="kb-lane"><div class="kb-lane-head ink"><span>조리 방법</span></div><div class="kb-row"><div style="font-size:18px;line-height:1.65;font-weight:600">' + esc(det.recipe.method) + '</div></div></section>'

    // 2-Step Add Ingredient (1: Category Big Buttons -> 2: Ingredient + Stepper)
    html += '<form id="kb-rec-add-form" class="kb-lane">'
      + '<div class="kb-lane-head yellow"><span>재료 추가 · 1단계 분류 선택 → 2단계 재료·중량</span></div>'
      + '<div class="kb-row" style="flex-direction:column;align-items:stretch;gap:14px">'
      + '<div class="kb-field"><span class="kb-label">1단계: 먼저 재료 분류를 누르세요</span>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
    M.categories.forEach(function (c) {
      html += '<button type="button" class="kb-btn sm' + (c.id === state.recipeAddCat ? ' ink' : '') + '" data-rec-cat="' + c.id + '">' + esc(c.label) + '</button>'
    })
    html += '</div></div>'
      + '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end">'
      + '<div class="kb-field" style="flex:1 1 220px"><label class="kb-label" for="kb-rec-ing">2단계: 재료 선택 (' + esc(M.categoryLabel[state.recipeAddCat]) + ')</label>'
      + '<select id="kb-rec-ing" class="kb-select">'
    catIngs.forEach(function (i) {
      html += '<option value="' + i.id + '"' + (i.id === state.recipeAddIng ? ' selected' : '') + '>' + esc(i.name) + ' (' + esc(i.storage) + ')</option>'
    })
    html += '</select></div>'
      + '<div class="kb-field"><span class="kb-label">중량 (g)</span>'
      + '<div class="kb-stepper">'
      + '<button type="button" class="kb-step-btn" data-rec-gdelta="-50">−50</button>'
      + '<span class="kb-step-val">' + FMT.g(state.recipeAddGrams) + '</span>'
      + '<button type="button" class="kb-step-btn" data-rec-gdelta="50">+50</button>'
      + '</div></div>'
      + '<button type="submit" class="kb-btn primary">레시피에 추가</button>'
      + '</div>'
      + (state.recipeAddError ? '<span class="kb-error-msg">' + esc(state.recipeAddError) + '</span>' : '')
      + '</div></form>'

    return html
  }

  // =========================================================================
  // 7. CONSULT (#consult) — Wide 3-Area Kitchen Board
  // =========================================================================
  function renderConsult() {
    var cv = M.consultView()
    var bk = D.bookings.filter(function (x) { return x.id === state.consultBookingId })[0] || cv.view.booking
    var bv = M.bookingsOn(bk.date).filter(function (x) { return x.booking.id === bk.id })[0] || cv.view
    var rec = M.recipeDetail(bk.menus[0].recipeId)
    var ageYears = Math.floor((new Date(D.today) - new Date(bv.dog.birthDate)) / (365.25 * 864e5))
    var draft = state.consultDrafts[bk.id] != null ? state.consultDrafts[bk.id] : (bk.id === D.consult.bookingId ? D.consult.draft : '')
    var isDefaultDog = bk.id === D.consult.bookingId
    var avoids = bv.dog.avoid.concat(bv.dog.allergies).filter(function (v, idx, a) { return a.indexOf(v) === idx })

    var html = '<div class="kb-lane">'
      + '<div class="kb-lane-head ' + (state.recording ? 'red' : 'ink') + '">'
      + '<span>수업 진행 · ' + esc(bv.dog.name) + ' (' + esc(bv.dog.breed) + ' · ' + esc(bv.owner.name) + ')</span>'
      + '<span class="num">' + (state.recording ? '녹음 중 ' + FMT.duration(state.recordingSec) : esc(bk.time) + ' · ' + bookingStatusText(bk.status)) + '</span>'
      + '</div>'
      + '<div class="kb-row">'
      + '<div class="kb-row-meta">녹음 전 보호자 동의를 받아 주세요 · 메모와 녹음은 브라우저 메모리에 보관됩니다</div>'
      + '<div class="kb-row-right">'
      + '<button type="button" class="kb-btn ' + (state.recording ? 'danger' : 'primary') + '" data-action="toggle-rec">' + ICONS.mic + ' ' + (state.recording ? '녹음 중지 · 저장' : '녹음 켜기') + '</button>'
      + '<button type="button" class="kb-btn" data-action="save-consult">메모 저장</button>'
      + '<button type="button" class="kb-btn done" data-action="complete-consult">' + ICONS.check + ' ' + (bk.status === 'completed' ? '완료됨 (되돌리기)' : '수업 완료') + '</button>'
      + '</div></div></div>'

    html += '<div class="kb-consult-grid">'

    // Area 1: Dog Profile & Previous History
    html += '<div style="display:flex;flex-direction:column;gap:14px">'
      + (avoids.length ? '<div class="kb-alert-banner">' + ICONS.alert + ' 주의·알레르기 재료: ' + esc(avoids.join(', ')) + '</div>' : '')
      + '<section class="kb-lane"><div class="kb-lane-head soft"><span>1. 강아지 프로필</span><span>' + ageYears + '세</span></div>'
      + '<div class="kb-row"><div class="kb-row-main"><div class="kb-row-title num">' + bv.dog.weight + 'kg → 목표 ' + bv.dog.targetWeight + 'kg</div>'
      + '<div class="kb-row-meta">보호자 ' + esc(bv.owner.name) + ' (' + esc(bv.owner.contact) + ')</div>'
      + '<div class="kb-row-meta">선호: ' + esc(bv.dog.preferred.length ? bv.dog.preferred.join(', ') : '없음') + '</div>'
      + (bv.dog.note ? '<div class="kb-row-meta">특이사항: ' + esc(bv.dog.note) + '</div>' : '')
      + (bv.dog.medicalNote ? '<div class="kb-row-meta" style="color:var(--red)">의료: ' + esc(bv.dog.medicalNote) + '</div>' : '')
      + '</div></div></section>'

      + '<section class="kb-lane"><div class="kb-lane-head soft"><span>이전 기록</span><span>' + (isDefaultDog ? cv.history.length : 0) + '건</span></div>'
    if (isDefaultDog) {
      cv.history.forEach(function (h) {
        html += '<div class="kb-row"><div class="kb-row-main"><div class="kb-row-meta num">' + FMT.date(h.date) + '</div><div>' + esc(h.text) + '</div></div></div>'
      })
    } else {
      html += '<div class="kb-row"><div class="kb-row-meta">이전 기록이 없어요.</div></div>'
    }
    html += '</section></div>'

    // Area 2: Huge Consult Memo + Recordings List
    html += '<div style="display:flex;flex-direction:column;gap:14px">'
      + '<section class="kb-lane"><div class="kb-lane-head yellow"><span>2. 상담 메모 (큰 입력란)</span></div>'
      + '<div style="padding:14px"><label class="sr-only" for="kb-consult-memo">상담 메모</label>'
      + '<textarea id="kb-consult-memo" class="kb-textarea" style="min-height:290px;font-size:19px" placeholder="체중 변화, 기호도, 주의할 점, 다음 수업 계획을 크게 기록하세요.">' + esc(draft) + '</textarea>'
      + '</div></section>'

      + '<section class="kb-lane"><div class="kb-lane-head soft"><span>녹음 목록</span><span class="num">' + cv.recordings.length + '건</span></div>'
    cv.recordings.forEach(function (r) {
      html += '<div class="kb-row"><div class="kb-row-main"><div class="kb-row-title num">' + esc(r.createdAt.slice(0, 16).replace('T', ' ')) + '</div><div class="kb-row-meta num">' + FMT.duration(r.durationSeconds) + ' · ' + (r.bytes / 1000000).toFixed(1) + 'MB</div></div></div>'
    })
    html += '</section></div>'

    // Area 3: Recipe & Today Queue
    html += '<div style="display:flex;flex-direction:column;gap:14px">'
      + '<section class="kb-lane"><div class="kb-lane-head soft"><span>3. 레시피 (' + FMT.scale(bk.menus[0].scale) + ')</span><span class="num">' + FMT.g(rec.total * bk.menus[0].scale) + '</span></div>'
      + '<div class="kb-row" style="background:var(--yellow-soft)"><strong>' + esc(rec.recipe.name) + '</strong>' + (isOwner() ? '<span class="num">원가 ' + FMT.won(rec.cost) + '</span>' : '') + '</div>'
    rec.groups.forEach(function (g) {
      g.rows.forEach(function (row) {
        html += '<div class="kb-row" style="min-height:52px;padding:10px 16px"><strong>' + esc(row.ingredient.name) + '</strong><span class="kb-big-num">' + FMT.g(row.grams * bk.menus[0].scale) + '</span></div>'
      })
    })
    html += '</section>'

      + '<section class="kb-lane"><div class="kb-lane-head ink"><span>오늘 순서 (' + cv.queue.length + '건)</span></div>'
    cv.queue.forEach(function (q) {
      var cur = q.booking.id === bk.id
      html += '<div class="kb-row' + (cur ? ' is-risk' : '') + '">'
        + '<div class="kb-row-main"><div class="kb-row-title num">' + esc(q.booking.time) + ' ' + esc(q.dog.name) + '</div><div class="kb-row-meta">' + esc(q.owner.name) + ' · ' + bookingStatusText(q.booking.status) + '</div></div>'
        + '<button type="button" class="kb-btn sm' + (cur ? ' ink' : '') + '" data-open-consult="' + q.booking.id + '">' + (cur ? '진행 중' : '열기') + '</button>'
        + '</div>'
    })
    html += '</section></div>'

    html += '</div>'
    return html
  }

  // =========================================================================
  // 8. SYSTEM SPECIMEN (#system)
  // =========================================================================
  function renderSystem() {
    var swatches = [
      ['--bg', '#FFFFFF', '바탕 흰색'],
      ['--ink', '#0E0E0E', '먹 테두리·글자'],
      ['--yellow', '#FFD400', '안전 노랑 (주 버튼·주의)'],
      ['--red', '#D7261E', '신호 빨강 (부족·위험)'],
      ['--green', '#0B6E4F', '진녹 (완료·여유)'],
      ['--surface', '#F5F5F0', '보조 구분 면']
    ]

    var html = '<div class="kb-page-head"><div><h1 class="kb-h1">C3 주방 보드 구성 요소 견본 (#system)</h1><div class="kb-sub">젖은 손 · 서서 보는 고대비 큰 화면 디자인 시스템</div></div></div>'

    html += '<section class="kb-lane"><div class="kb-lane-head ink"><span>1. 색 토큰</span></div><div style="padding:18px" class="kb-swatch-grid">'
    swatches.forEach(function (s) {
      html += '<div class="kb-swatch"><div class="kb-swatch-color" style="background:' + s[1] + '"></div><div class="kb-swatch-info"><div>' + s[0] + '</div><div class="num" style="color:var(--ink-muted)">' + s[1] + ' · ' + s[2] + '</div></div></div>'
    })
    html += '</div></section>'

    html += '<section class="kb-lane"><div class="kb-lane-head soft"><span>2. 글자 크기 단계</span></div><div class="kb-row" style="flex-direction:column;align-items:flex-start;gap:10px">'
      + '<div style="font-size:36px;font-weight:800">36px · 화면 큰 제목 (Pretendard 800)</div>'
      + '<div style="font-size:28px;font-weight:800">28px · 구역 제목 / 시계 <span class="num">13:20</span></div>'
      + '<div style="font-size:24px;font-weight:800" class="num">24px · 재고 계량 숫자 2,800g</div>'
      + '<div style="font-size:17px;font-weight:600">17px · 기본 본문 (서서 1m 거리에서 읽히는 크기)</div>'
      + '</div></section>'

    html += '<section class="kb-lane"><div class="kb-lane-head soft"><span>3. 버튼 (최소 56px · 테두리 2px · 모서리 2px)</span></div>'
      + '<div class="kb-row" style="justify-content:flex-start">'
      + '<button type="button" class="kb-btn primary">주 버튼 (안전 노랑)</button>'
      + '<button type="button" class="kb-btn">보조 버튼 (2px 먹선)</button>'
      + '<button type="button" class="kb-btn done">완료 버튼 (진녹)</button>'
      + '<button type="button" class="kb-btn danger">위험 버튼 (신호 빨강)</button>'
      + '<button type="button" class="kb-btn" disabled>비활성 버튼</button>'
      + '</div></section>'

    html += '<section class="kb-lane"><div class="kb-lane-head soft"><span>4. 입력 (텍스트 · −/+ 100g 스텝퍼 · 날짜 · 선택 · 오류)</span></div>'
      + '<div class="kb-row" style="align-items:flex-start">'
      + '<div class="kb-field" style="flex:1 1 180px"><label class="kb-label">텍스트</label><input class="kb-input" value="고구마 택배 3시"></div>'
      + '<div class="kb-field"><span class="kb-label">숫자 (100g 단위)</span><div class="kb-stepper"><button type="button" class="kb-step-btn">−100</button><span class="kb-step-val">1,200g</span><button type="button" class="kb-step-btn">+100</button></div></div>'
      + '<div class="kb-field" style="flex:1 1 180px"><label class="kb-label">날짜</label><input class="kb-input num" type="date" value="' + D.today + '"></div>'
      + '<div class="kb-field" style="flex:1 1 180px"><label class="kb-label">선택</label><select class="kb-select"><option>육류·생선</option><option>채소·과일</option></select></div>'
      + '<div class="kb-field" style="flex:1 1 180px"><label class="kb-label">오류 상태</label><input class="kb-input is-error" value="-100"><span class="kb-error-msg">0g 이상으로 입력해 주세요.</span></div>'
      + '</div></section>'

    html += '<section class="kb-lane"><div class="kb-lane-head soft"><span>5. 상태 표시 (색+글자 동시 표기) · 토스트</span></div>'
      + '<div class="kb-row" style="justify-content:flex-start">'
      + sigTag('short', '부족')
      + sigTag('risk', '부족 예상')
      + sigTag('ok', '여유 · 완료')
      + sigTag('neutral', '메모 · 일반')
      + '<button type="button" class="kb-btn sm primary" data-action="demo-toast">성공 토스트 띄우기</button>'
      + '<button type="button" class="kb-btn sm danger" data-action="demo-toast-err">오류 토스트 띄우기</button>'
      + '</div></section>'

    var sample = M.stockRows(D.today, M.addDays(D.today, 5)).rows.slice(0, 3)
    html += '<section class="kb-lane"><div class="kb-lane-head soft"><span>6. 큰 행 목록 (표 대신 68px 행)</span></div>'
    sample.forEach(function (r) {
      html += '<div class="kb-row ' + (r.status === 'short' ? 'is-short' : r.status === 'risk' ? 'is-risk' : '') + '">'
        + '<div class="kb-row-main"><div class="kb-row-title">' + esc(r.ingredient.name) + ' ' + sigTag(r.status, r.statusLabel) + '</div><div class="kb-row-meta num">필요량 ' + FMT.g(r.required) + (isOwner() ? ' · 포장가 ' + FMT.won(r.ingredient.packPrice) : '') + '</div></div>'
        + '<span class="kb-big-num">' + FMT.g(r.ingredient.stock) + '</span></div>'
    })
    html += '</section>'

    html += '<div class="kb-empty"><h2 class="kb-h2">표시할 항목이 없어요</h2><p class="kb-sub">빈 화면은 두꺼운 점선 테두리와 큰 안내 문구로 표시합니다.</p></div>'
    return html
  }

  function renderOutOfScope(pageId) {
    var meta = findNavMeta(pageId)
    return '<div class="kb-page-head"><h1 class="kb-h1">' + esc(meta.item.label) + '</h1></div>'
      + '<div class="kb-empty">'
      + '<h2 class="kb-h2">시안 범위 밖 화면이에요</h2>'
      + '<p class="kb-sub"><strong>' + esc(meta.group.label) + ' &gt; ' + esc(meta.item.label) + '</strong> 화면은 이번 5종 비교 시안 범위 밖입니다.</p>'
      + '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">'
      + '<button type="button" class="kb-btn primary" data-action="go" data-page="home">오늘로 돌아가기</button>'
      + '<button type="button" class="kb-btn" data-action="go" data-page="system">구성 요소 견본</button>'
      + '</div></div>'
  }

  // =========================================================================
  // Master Shell Render
  // =========================================================================
  function render() {
    var root = document.getElementById('app')
    root.setAttribute('data-role', state.role)

    var unreadCount = D.notifications.filter(function (n) { return !n.read }).length
    var activeGroup = M.nav.filter(function (g) { return g.id === state.groupId })[0] || M.nav[0]
    var subItems = visibleItems(activeGroup)

    var contentHtml = ''
    if (state.page === 'home') contentHtml = renderHome()
    else if (state.page === 'calendar') contentHtml = renderCalendar()
    else if (state.page === 'stock') contentHtml = renderStock()
    else if (state.page === 'shopping') contentHtml = renderShopping()
    else if (state.page === 'production') contentHtml = renderProduction()
    else if (state.page === 'recipes') contentHtml = renderRecipes()
    else if (state.page === 'consult') contentHtml = renderConsult()
    else if (state.page === 'system') contentHtml = renderSystem()
    else contentHtml = renderOutOfScope(state.page)

    var html = ''

    // Concept Strip
    html += '<div class="kb-concept-bar">'
      + '<div class="kb-concept-left">'
      + '<span class="kb-concept-code">C3</span>'
      + '<strong>주방 보드 Kitchen Board</strong>'
      + '<a class="kb-concept-link" href="../index.html">' + ICONS.back + ' 시안 비교</a>'
      + '<a class="kb-concept-link" href="#system" data-action="go" data-page="system">견본</a>'
      + '<button type="button" class="kb-concept-link kb-mobile-only" style="background:transparent;cursor:pointer" data-action="toggle-mobile-more">전체 메뉴</button>'
      + '</div>'
      + '<div class="kb-role-switch" role="group" aria-label="역할 전환">'
      + '<button type="button" class="kb-role-btn" data-role-set="owner" aria-pressed="' + (state.role === 'owner') + '">대표 ' + esc(D.people.owner.name) + '</button>'
      + '<button type="button" class="kb-role-btn" data-role-set="staff" aria-pressed="' + (state.role === 'staff') + '">직원 ' + esc(D.people.staff.name) + '</button>'
      + '</div></div>'

    // Top 64px Big Clock Status Bar
    html += '<header class="kb-status-bar">'
      + '<div class="kb-clock-group">'
      + '<span class="kb-clock" aria-label="현재 시각">' + esc(state.clockTime) + '</span>'
      + '<span class="kb-date-str">' + FMT.long(D.today) + '</span>'
      + '<span class="kb-role-pill">' + (isOwner() ? '대표 ' + esc(D.people.owner.name) : '직원 ' + esc(D.people.staff.name) + ' · 금액 숨김') + '</span>'
      + '</div>'
      + '<div class="kb-status-actions">'
      + '<button type="button" class="kb-btn ' + (state.page === 'consult' ? 'ink' : 'primary') + ' sm" data-action="go" data-page="consult">' + ICONS.mic + ' 수업 진행</button>'
      + '</div></header>'

    // Body: Left 140px Iconless Large Tabs + Main Board
    html += '<div class="kb-body">'
      + '<nav class="kb-side-tabs" aria-label="주방 보드 큰 묶음">'
    M.nav.forEach(function (g) {
      var active = state.groupId === g.id && state.page !== 'system'
      var badge = g.id === 'today' && unreadCount > 0 ? '<span class="kb-side-count">' + unreadCount + '</span>' : ''
      html += '<button type="button" class="kb-side-tab" aria-current="' + (active ? 'true' : 'false') + '" data-group-tab="' + g.id + '"><span>' + esc(g.label) + '</span>' + badge + '</button>'
    })
    html += '</nav>'

    html += '<main class="kb-main">'

    // Mobile full menu panel if toggled
    if (state.mobileMoreOpen) {
      html += '<section class="kb-lane"><div class="kb-lane-head ink"><span>전체 메뉴</span><button type="button" class="kb-btn sm primary" data-action="toggle-mobile-more">닫기</button></div>'
      M.nav.forEach(function (g) {
        var items = visibleItems(g)
        html += '<div class="kb-row" style="flex-direction:column;align-items:stretch;gap:8px"><strong>' + esc(g.label) + '</strong><div style="display:flex;gap:8px;flex-wrap:wrap">'
        items.forEach(function (it) {
          html += '<button type="button" class="kb-btn sm' + (state.page === it.id ? ' ink' : '') + '" data-action="go" data-page="' + it.id + '">' + esc(it.label) + '</button>'
        })
        html += '</div></div>'
      })
      html += '</section>'
    }

    // Sub-menu big segmented buttons (skip on #system)
    if (state.page !== 'system' && subItems.length > 1) {
      html += '<div class="kb-subnav" aria-label="' + esc(activeGroup.label) + ' 하위 메뉴">'
      subItems.forEach(function (it) {
        html += '<button type="button" class="kb-sub-btn' + (it.ready ? '' : ' is-dim') + '" aria-current="' + (state.page === it.id ? 'page' : 'false') + '" data-action="go" data-page="' + it.id + '">' + esc(it.label) + (it.id === 'notifications' && unreadCount ? ' (' + unreadCount + ')' : '') + '</button>'
      })
      html += '</div>'
    }

    html += contentHtml + '</main></div>'

    // Mobile Bottom 72px Thick 4-Tab Bar (오늘 · 수업 · 재료 · 생산)
    html += '<nav class="kb-mobile-bar" aria-label="모바일 큰 탭">'
      + '<button type="button" class="kb-m-tab" aria-current="' + (state.groupId === 'today' ? 'true' : 'false') + '" data-group-tab="today">오늘</button>'
      + '<button type="button" class="kb-m-tab" aria-current="' + (state.groupId === 'class' ? 'true' : 'false') + '" data-group-tab="class">수업</button>'
      + '<button type="button" class="kb-m-tab" aria-current="' + (state.groupId === 'material' ? 'true' : 'false') + '" data-group-tab="material">재료</button>'
      + '<button type="button" class="kb-m-tab" aria-current="' + (state.groupId === 'make' ? 'true' : 'false') + '" data-group-tab="make">생산</button>'
      + '</nav>'

    root.innerHTML = html
    bindEvents()
  }

  // =========================================================================
  // Hold-to-Undo helper (550ms press or keyboard Enter/Space with confirm)
  // =========================================================================
  function bindHoldToUndo(el, onUndo) {
    var timer = null
    var fired = false
    function start() {
      fired = false
      timer = setTimeout(function () {
        fired = true
        onUndo()
      }, 550)
    }
    function cancel() {
      if (timer) { clearTimeout(timer); timer = null }
    }
    el.addEventListener('pointerdown', start)
    el.addEventListener('pointerup', function () {
      cancel()
      if (!fired) showToast('되돌리려면 버튼을 길게(0.6초) 누르세요.')
    })
    el.addEventListener('pointerleave', cancel)
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onUndo() }
    })
  }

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
        showToast(r === 'owner' ? '대표 화면으로 바꿨어요.' : '직원 화면으로 바꿨어요. 금액과 대표 전용 메뉴를 숨겨요.')
        render()
      })
    })

    // Group tabs (Desktop left 140px & Mobile bottom 72px 4-tabs)
    root.querySelectorAll('[data-group-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var gid = btn.getAttribute('data-group-tab')
        state.groupId = gid
        var g = M.nav.filter(function (x) { return x.id === gid })[0]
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
        } else if (act === 'toggle-mobile-more') {
          state.mobileMoreOpen = !state.mobileMoreOpen
          render()
        } else if (act === 'shop-check-all') {
          var sd = M.shopping(state.shopFrom, state.shopTo)
          var all = sd.rows.every(function (r) { return !!state.shopChecked[r.ingredient.id] })
          sd.rows.forEach(function (r) { state.shopChecked[r.ingredient.id] = !all })
          render()
        } else if (act === 'shop-confirm') {
          showToast('체크한 품목을 장바구니 준비 상태로 저장했어요 (실제 결제 없음).')
        } else if (act === 'prod-to-shop') {
          var pv = M.runPreview(state.prodRunId)
          state.shopFrom = D.today
          state.shopTo = pv.run.endDate
          navigate('shopping')
        } else if (act === 'prod-complete') {
          var run = D.productionRuns.filter(function (r) { return r.id === state.prodRunId })[0]
          if (run) {
            run.status = 'completed'
            showToast(run.name + '을 완료 처리했어요!')
            render()
          }
        } else if (act === 'toggle-rec') {
          toggleRecording()
        } else if (act === 'save-consult') {
          var ta = document.getElementById('kb-consult-memo')
          if (ta) state.consultDrafts[state.consultBookingId] = ta.value
          showToast('상담 메모를 저장했어요.')
        } else if (act === 'complete-consult') {
          var cbk = D.bookings.filter(function (x) { return x.id === state.consultBookingId })[0]
          if (cbk) {
            cbk.status = cbk.status === 'completed' ? 'planned' : 'completed'
            showToast(cbk.status === 'completed' ? '수업을 완료 처리했어요.' : '수업을 예정 상태로 되돌렸어요.')
            render()
          }
        } else if (act === 'demo-toast') {
          showToast('재고 100g을 반영했어요.')
        } else if (act === 'demo-toast-err') {
          showToast('0g 이상으로 입력해 주세요.', true)
        }
      })
    })

    // Home booking complete & hold-to-undo
    root.querySelectorAll('[data-complete-bk]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var bk = D.bookings.filter(function (x) { return x.id === btn.getAttribute('data-complete-bk') })[0]
        if (bk) { bk.status = 'completed'; showToast('수업을 완료 처리했어요.'); render() }
      })
    })
    root.querySelectorAll('[data-hold-undo-bk]').forEach(function (btn) {
      bindHoldToUndo(btn, function () {
        var bk = D.bookings.filter(function (x) { return x.id === btn.getAttribute('data-hold-undo-bk') })[0]
        if (bk) { bk.status = 'planned'; showToast('수업을 예정 상태로 되돌렸어요.'); render() }
      })
    })
    root.querySelectorAll('[data-open-consult]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.consultBookingId = btn.getAttribute('data-open-consult')
        navigate('consult')
      })
    })
    root.querySelectorAll('[data-complete-task]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = D.tasks.filter(function (x) { return x.id === btn.getAttribute('data-complete-task') })[0]
        if (t) { t.done = true; showToast('할 일을 완료했어요.'); render() }
      })
    })
    root.querySelectorAll('[data-hold-undo-task]').forEach(function (btn) {
      bindHoldToUndo(btn, function () {
        var t = D.tasks.filter(function (x) { return x.id === btn.getAttribute('data-hold-undo-task') })[0]
        if (t) { t.done = false; showToast('할 일을 진행 중으로 되돌렸어요.'); render() }
      })
    })
    root.querySelectorAll('[data-notif-read]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nf = D.notifications.filter(function (x) { return x.id === btn.getAttribute('data-notif-read') })[0]
        if (nf) { nf.read = true; showToast('알림을 확인했어요.'); render() }
      })
    })
    root.querySelectorAll('[data-notif-go]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.getAttribute('data-notif-go').split(':')
        var nf = D.notifications.filter(function (x) { return x.id === p[0] })[0]
        if (nf) nf.read = true
        navigate(p[1] || 'home')
      })
    })

    // Calendar events
    root.querySelectorAll('[data-cal-date]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.calendarDate = btn.getAttribute('data-cal-date')
        state.calNoteError = ''
        render()
      })
    })
    root.querySelectorAll('[data-del-daynote]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = D.dayNotes.findIndex(function (x) { return x.id === btn.getAttribute('data-del-daynote') })
        if (idx >= 0) { D.dayNotes.splice(idx, 1); showToast('메모를 삭제했어요.'); render() }
      })
    })
    var dnForm = document.getElementById('kb-daynote-form')
    if (dnForm) {
      dnForm.addEventListener('submit', function (e) {
        e.preventDefault()
        var inp = document.getElementById('kb-daynote-input')
        var val = (inp.value || '').trim()
        if (!val) { state.calNoteError = '메모 내용을 입력해 주세요.'; render(); return }
        state.calNoteError = ''
        D.dayNotes.push({ id: 'n' + Date.now(), date: state.calendarDate, text: val, actor: isOwner() ? D.people.owner.name : D.people.staff.name })
        showToast(FMT.md(state.calendarDate) + ' 메모를 저장했어요.')
        render()
      })
    }

    // Stock events (-100g / +100g steppers, period, category, direct form)
    root.querySelectorAll('[data-stock-days]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.stockFrom = D.today
        state.stockTo = M.addDays(D.today, +btn.getAttribute('data-stock-days'))
        render()
      })
    })
    root.querySelectorAll('[data-stock-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.stockCat = btn.getAttribute('data-stock-cat'); render() })
    })
    root.querySelectorAll('[data-stock-minus]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ing = M.ingredient(btn.getAttribute('data-stock-minus'))
        if (ing) {
          ing.stock = Math.max(0, ing.stock - 100)
          showToast(ing.name + ' −100g → ' + FMT.g(ing.stock))
          render()
        }
      })
    })
    root.querySelectorAll('[data-stock-plus]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var ing = M.ingredient(btn.getAttribute('data-stock-plus'))
        if (ing) {
          ing.stock += 100
          showToast(ing.name + ' +100g → ' + FMT.g(ing.stock))
          render()
        }
      })
    })
    root.querySelectorAll('[data-stock-direct]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-stock-direct')
        state.stockDirectId = state.stockDirectId === id ? null : id
        state.stockDirectError = ''
        render()
      })
    })
    root.querySelectorAll('[data-stock-direct-form]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault()
        var ing = M.ingredient(form.getAttribute('data-stock-direct-form'))
        var val = Number(document.getElementById('kb-direct-g').value)
        if (!Number.isFinite(val) || val < 0 || Math.floor(val) !== val) {
          state.stockDirectError = '0g 이상 정수를 입력해 주세요.'
          render()
          return
        }
        state.stockDirectError = ''
        if (ing) {
          ing.stock = val
          state.stockDirectId = null
          showToast(ing.name + ' 재고를 ' + FMT.g(val) + '로 반영했어요.')
          render()
        }
      })
    })

    // Shopping events
    root.querySelectorAll('[data-shop-days]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.shopFrom = D.today
        state.shopTo = M.addDays(D.today, +btn.getAttribute('data-shop-days'))
        render()
      })
    })
    root.querySelectorAll('[data-shop-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-shop-toggle')
        state.shopChecked[id] = !state.shopChecked[id]
        render()
      })
    })

    // Production events
    root.querySelectorAll('[data-prod-step]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.prodStep = +btn.getAttribute('data-prod-step'); render() })
    })
    root.querySelectorAll('[data-prod-delta]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.getAttribute('data-prod-delta').split(':')
        var run = D.productionRuns.filter(function (r) { return r.id === state.prodRunId })[0]
        var it = run && run.items.filter(function (x) { return x.productId === p[0] })[0]
        if (it) {
          it.targetQuantity = Math.max(1, it.targetQuantity + Number(p[1]))
          showToast('목표 수량 ' + it.targetQuantity + '개로 재계산했어요.')
          render()
        }
      })
    })
    root.querySelectorAll('[data-weigh-ok]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-weigh-ok')
        state.prodWeighed[id] = true
        showToast(M.ingredient(id).name + ' 계량 완료!')
        render()
      })
    })
    root.querySelectorAll('[data-hold-undo-weigh]').forEach(function (btn) {
      bindHoldToUndo(btn, function () {
        var id = btn.getAttribute('data-hold-undo-weigh')
        state.prodWeighed[id] = false
        showToast(M.ingredient(id).name + ' 계량을 되돌렸어요.')
        render()
      })
    })
    root.querySelectorAll('[data-actual-delta]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = btn.getAttribute('data-actual-delta').split(':')
        var pv = M.runPreview(state.prodRunId)
        var it = pv.items.filter(function (x) { return x.product.id === p[0] })[0]
        var cur = state.prodActual[p[0]] != null ? state.prodActual[p[0]] : it.expectedQuantity
        state.prodActual[p[0]] = Math.max(0, cur + Number(p[1]))
        render()
      })
    })

    // Recipes events
    root.querySelectorAll('[data-rec-sel]').forEach(function (btn) {
      btn.addEventListener('click', function () { state.recipeId = btn.getAttribute('data-rec-sel'); render() })
    })
    root.querySelectorAll('[data-rec-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.recipeAddCat = btn.getAttribute('data-rec-cat')
        var first = D.ingredients.filter(function (i) { return i.category === state.recipeAddCat })[0]
        state.recipeAddIng = first ? first.id : ''
        render()
      })
    })
    var recIng = document.getElementById('kb-rec-ing')
    if (recIng) recIng.addEventListener('change', function () { state.recipeAddIng = recIng.value })
    root.querySelectorAll('[data-rec-gdelta]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.recipeAddGrams = Math.max(10, state.recipeAddGrams + Number(btn.getAttribute('data-rec-gdelta')))
        render()
      })
    })
    root.querySelectorAll('[data-rec-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var rec = M.recipe(state.recipeId)
        var id = btn.getAttribute('data-rec-del')
        if (rec.parts.length <= 1) { showToast('최소 1개 재료가 필요해요.', true); return }
        rec.parts = rec.parts.filter(function (p) { return p.ingredientId !== id })
        showToast(M.ingredient(id).name + ' 재료를 제거했어요.')
        render()
      })
    })
    var recForm = document.getElementById('kb-rec-add-form')
    if (recForm) {
      recForm.addEventListener('submit', function (e) {
        e.preventDefault()
        if (state.recipeAddGrams <= 0) { state.recipeAddError = '10g 이상 선택해 주세요.'; render(); return }
        state.recipeAddError = ''
        var rec = M.recipe(state.recipeId)
        var ex = rec.parts.filter(function (p) { return p.ingredientId === state.recipeAddIng })[0]
        if (ex) ex.grams += state.recipeAddGrams
        else rec.parts.push({ ingredientId: state.recipeAddIng, grams: state.recipeAddGrams })
        showToast(M.ingredient(state.recipeAddIng).name + ' ' + FMT.g(state.recipeAddGrams) + ' 추가했어요.')
        render()
      })
    }

    // Consult memo draft
    var ta = document.getElementById('kb-consult-memo')
    if (ta) ta.addEventListener('input', function () { state.consultDrafts[state.consultBookingId] = ta.value })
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
        createdAt: D.today + 'T13:25:00+09:00',
        durationSeconds: sec,
        bytes: sec * 7800
      })
      showToast('녹음(' + FMT.duration(sec) + ')을 저장했어요.')
      render()
    } else {
      state.recording = true
      state.recordingSec = 0
      showToast('녹음을 시작했어요. 보호자 동의를 확인해 주세요.')
      render()
      state.recordingTimer = setInterval(function () {
        state.recordingSec += 1
        var head = document.querySelector('.kb-lane-head.red .num')
        if (head) head.textContent = '녹음 중 ' + FMT.duration(state.recordingSec)
      }, 1000)
    }
  }

  window.addEventListener('hashchange', function () {
    var p = parseHash()
    if (p !== state.page) navigate(p)
  })

  navigate(parseHash())
})()
