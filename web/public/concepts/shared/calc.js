/* 시안 공통 계산 도우미. data.js 다음에 불러온다. 모든 시안이 같은 숫자를 보여주도록 화면은 이 함수만 쓴다.
   실제 앱 계약(docs/API_SPEC.md v11)의 규칙을 단순화해 따른다:
   부족 = 재고 < 필요량, 부족 예상 = 재고 + 입고 예정 < 필요량 + 안전재고.
   이 파일은 Claude 소유. 시안 작업자는 수정하지 말고 읽기만 한다. */
(function () {
  'use strict'
  var D = window.MUNGS_DATA
  function index(list) { var m = {}; list.forEach(function (x) { m[x.id] = x }); return m }
  var ING = index(D.ingredients), REC = index(D.recipes), DOG = index(D.dogs), OWN = index(D.owners), PRO = index(D.products)

  var categories = [
    { id: 'meat', label: '육류·생선' }, { id: 'vegetable', label: '채소·과일' }, { id: 'grain', label: '곡물' }, { id: 'other', label: '기타' }
  ]
  var categoryLabel = {}; categories.forEach(function (c) { categoryLabel[c.id] = c.label })

  // 전체 메뉴 구조(정보 구조). 시안마다 표현 방식은 달라도 이 묶음과 이름은 공통으로 쓴다.
  // ready: 시안에서 실제 화면을 그리는 메뉴. 나머지는 "시안 범위 밖" 빈 화면으로 이동만 된다.
  var nav = [
    { id: 'today', label: '오늘', items: [{ id: 'home', label: '오늘', ready: true }, { id: 'notifications', label: '알림', badge: 2 }] },
    { id: 'class', label: '수업', items: [{ id: 'calendar', label: '캘린더', ready: true }, { id: 'bookings', label: '예약 관리' }, { id: 'prep', label: '수업 준비' }, { id: 'consult', label: '수업 진행', ready: true, primary: true }] },
    { id: 'customer', label: '고객', items: [{ id: 'dogs', label: '고객·강아지' }, { id: 'nutrition', label: '영양 분석' }] },
    { id: 'material', label: '재료', items: [{ id: 'stock', label: '재고', ready: true }, { id: 'shopping', label: '장보기', ready: true }, { id: 'catalog', label: '구매처·가격', ownerOnly: true }] },
    { id: 'make', label: '생산', items: [{ id: 'production', label: '생산', ready: true }, { id: 'recipes', label: '레시피', ready: true }] },
    { id: 'office', label: '운영', items: [{ id: 'tasks', label: '업무' }, { id: 'settlement', label: '정산', ownerOnly: true }, { id: 'reports', label: '월간 리포트', ownerOnly: true }, { id: 'audit', label: '변경 이력', ownerOnly: true }, { id: 'install', label: '설정·앱 설치' }] }
  ]

  var WD = ['일', '월', '화', '수', '목', '금', '토']
  function parse(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])) }
  function iso(d) { return d.toISOString().slice(0, 10) }
  function addDays(s, n) { var d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
  function weekday(s) { return WD[parse(s).getUTCDay()] }
  function comma(n) { return Math.round(n).toLocaleString('ko-KR') }
  var fmt = {
    won: function (n) { return comma(n) + '원' },
    g: function (n) { return comma(n) + 'g' },
    kg: function (n) { return (Math.round(n / 100) / 10).toLocaleString('ko-KR') + 'kg' },
    md: function (s) { var p = s.split('-'); return +p[1] + '.' + +p[2] },
    date: function (s) { return fmt.md(s) + ' (' + weekday(s) + ')' },
    long: function (s) { var p = s.split('-'); return p[0] + '년 ' + +p[1] + '월 ' + +p[2] + '일 ' + weekday(s) + '요일' },
    scale: function (x) { return (Math.round(x * 100) / 100) + '배' },
    pct: function (x) { return Math.round(x * 1000) / 10 + '%' },
    duration: function (sec) { var m = Math.floor(sec / 60), s = sec % 60; return m + '분 ' + (s < 10 ? '0' : '') + s + '초' }
  }

  function unitCost(ingredientId) { var i = ING[ingredientId]; return i.packPrice / i.packGrams }
  function recipeCost(recipeId, scale) {
    return Math.round(REC[recipeId].parts.reduce(function (s, p) { return s + p.grams * (scale || 1) * unitCost(p.ingredientId) }, 0))
  }
  function recipeDetail(recipeId) {
    var r = REC[recipeId]
    var rows = r.parts.map(function (p) { var i = ING[p.ingredientId]; return { ingredient: i, grams: p.grams, cost: Math.round(p.grams * unitCost(i.id)) } })
    return {
      recipe: r, total: rows.reduce(function (s, x) { return s + x.grams }, 0), cost: recipeCost(recipeId, 1),
      groups: categories.map(function (c) { return { category: c, rows: rows.filter(function (x) { return x.ingredient.category === c.id }) } }).filter(function (g) { return g.rows.length }),
      usedBy: D.products.filter(function (p) { return p.recipeId === recipeId })
    }
  }

  function bookingView(bk) {
    var dog = DOG[bk.dogId], owner = OWN[dog.ownerId]
    return { booking: bk, dog: dog, owner: owner, menus: bk.menus.map(function (m) { return { recipe: REC[m.recipeId], scale: m.scale } }) }
  }
  function bookingsOn(date) { return D.bookings.filter(function (x) { return x.date === date }).sort(function (a, c) { return a.time < c.time ? -1 : 1 }).map(bookingView) }

  // 생산 기간 미리보기: 목표 수량 → 배수(올림), 예상 수량, 남는 수량, 재료와 원가.
  function runItems(run) {
    return run.items.map(function (it) {
      var p = PRO[it.productId], exact = it.targetQuantity / p.unitsPerBatch, scale = Math.ceil(exact)
      var lower = Math.floor(exact)
      var suggestions = [{ scale: scale, quantity: scale * p.unitsPerBatch }]
      if (lower > 0 && lower !== scale) suggestions.push({ scale: lower, quantity: lower * p.unitsPerBatch })
      return {
        product: p, recipe: REC[p.recipeId], unitsPerBatch: p.unitsPerBatch, targetQuantity: it.targetQuantity,
        exactScale: Math.round(exact * 100) / 100, scale: scale, expectedQuantity: Math.floor(scale * p.unitsPerBatch),
        surplus: Math.floor(scale * p.unitsPerBatch) - it.targetQuantity, suggestions: suggestions,
        cost: recipeCost(p.recipeId, scale), amount: Math.floor(scale * p.unitsPerBatch) * p.price,
        producedQuantity: run.producedQuantity ? run.producedQuantity[p.id] : null
      }
    })
  }
  function addParts(map, recipeId, scale) { REC[recipeId].parts.forEach(function (p) { map[p.ingredientId] = (map[p.ingredientId] || 0) + p.grams * scale }) }
  function classDemand(from, to) {
    var m = {}
    D.bookings.forEach(function (bk) { if (bk.status === 'planned' && bk.date >= from && bk.date <= to) bk.menus.forEach(function (x) { addParts(m, x.recipeId, x.scale) }) })
    return m
  }
  function runPreview(runId) {
    var run = D.productionRuns.filter(function (r) { return r.id === runId })[0]
    var items = runItems(run), req = {}
    items.forEach(function (it) { addParts(req, it.recipe.id, it.scale) })
    var before = classDemand(D.today, addDays(run.startDate, -1))
    var needs = Object.keys(req).map(function (id) {
      var i = ING[id], reservedBefore = before[id] || 0
      return { ingredient: i, category: i.category, required: req[id], stock: i.stock, incoming: i.incoming, reservedBefore: reservedBefore,
        shortage: Math.max(0, req[id] + reservedBefore - i.stock - i.incoming), cost: Math.round(req[id] * unitCost(id)) }
    }).sort(function (a, c) { return c.shortage - a.shortage || c.required - a.required })
    return {
      run: run, items: items, needs: needs,
      groups: categories.map(function (c) { return { category: c, rows: needs.filter(function (n) { return n.category === c.id }) } }).filter(function (g) { return g.rows.length }),
      cost: items.reduce(function (s, x) { return s + x.cost }, 0), amount: items.reduce(function (s, x) { return s + x.amount }, 0),
      shortCount: needs.filter(function (n) { return n.shortage > 0 }).length,
      days: Math.round((parse(run.endDate) - parse(run.startDate)) / 864e5) + 1,
      dDay: Math.round((parse(run.startDate) - parse(D.today)) / 864e5)
    }
  }

  // 기간 재고 상태: 예정 수업 + 기간과 겹치는 예정 생산의 소요량.
  function demand(from, to) {
    var m = classDemand(from, to)
    D.productionRuns.forEach(function (run) {
      if (run.status === 'planned' && run.startDate <= to && run.endDate >= from) runItems(run).forEach(function (it) { addParts(m, it.recipe.id, it.scale) })
    })
    return m
  }
  var statusLabel = { short: '부족', risk: '부족 예상', ok: '여유' }
  function stockRows(from, to) {
    var req = demand(from, to)
    var rows = D.ingredients.map(function (i) {
      var r = Math.round(req[i.id] || 0)
      var status = i.stock < r ? 'short' : (i.stock + i.incoming < r + i.safety ? 'risk' : 'ok')
      return { ingredient: i, required: r, after: i.stock + i.incoming - r, status: status, statusLabel: statusLabel[status], ratio: r ? Math.min(1, i.stock / (r + i.safety)) : 1 }
    })
    return {
      from: from, to: to, rows: rows,
      groups: categories.map(function (c) { return { category: c, rows: rows.filter(function (x) { return x.ingredient.category === c.id }) } }),
      counts: { short: rows.filter(function (x) { return x.status === 'short' }).length, risk: rows.filter(function (x) { return x.status === 'risk' }).length, ok: rows.filter(function (x) { return x.status === 'ok' }).length }
    }
  }
  // 장보기: 필요량 + 안전재고 - 재고 - 입고 예정 만큼 포장 단위로 올림.
  function shopping(from, to) {
    var rows = stockRows(from, to).rows.filter(function (x) { return x.status !== 'ok' }).map(function (x) {
      var i = x.ingredient, need = Math.max(0, x.required + i.safety - i.stock - i.incoming), packs = Math.ceil(need / i.packGrams)
      return { ingredient: i, status: x.status, statusLabel: x.statusLabel, required: x.required, need: need, packs: packs, grams: packs * i.packGrams, amount: packs * i.packPrice }
    }).filter(function (x) { return x.packs > 0 })
    var suppliers = {}
    rows.forEach(function (x) { (suppliers[x.ingredient.supplier] = suppliers[x.ingredient.supplier] || []).push(x) })
    return { from: from, to: to, rows: rows, bySupplier: Object.keys(suppliers).map(function (k) { return { supplier: k, rows: suppliers[k], amount: suppliers[k].reduce(function (s, x) { return s + x.amount }, 0) } }), amount: rows.reduce(function (s, x) { return s + x.amount }, 0) }
  }

  // 월 캘린더: 일요일 시작 6주. 각 날짜에 예약(강아지·보호자), 메모, 생산 기간.
  function calendar(year, month) {
    var first = parse(year + '-' + (month < 10 ? '0' : '') + month + '-01'), start = iso(new Date(first - first.getUTCDay() * 864e5))
    var weeks = []
    for (var w = 0; w < 6; w++) {
      var days = []
      for (var d = 0; d < 7; d++) {
        var date = addDays(start, w * 7 + d)
        days.push({
          date: date, day: +date.slice(8), weekday: WD[d], inMonth: +date.slice(5, 7) === month, isToday: date === D.today,
          bookings: bookingsOn(date), notes: D.dayNotes.filter(function (n) { return n.date === date }),
          runs: D.productionRuns.filter(function (r) { return r.startDate <= date && r.endDate >= date })
        })
      }
      weeks.push(days)
    }
    return { year: year, month: month, weeks: weeks }
  }

  function todaySummary() {
    var t = D.today, stock = stockRows(t, addDays(t, 5)), next = D.productionRuns.filter(function (r) { return r.status === 'planned' && r.startDate >= t })[0]
    return {
      date: t, bookings: bookingsOn(t), notes: D.dayNotes.filter(function (n) { return n.date === t }),
      tasks: D.tasks.filter(function (x) { return x.due <= addDays(t, 2) }),
      unread: D.notifications.filter(function (n) { return !n.read }), stock: stock,
      attention: stock.rows.filter(function (x) { return x.status !== 'ok' }).sort(function (a, c) { return (a.status === 'short' ? 0 : 1) - (c.status === 'short' ? 0 : 1) }),
      nextRun: next ? runPreview(next.id) : null,
      pastOpen: D.bookings.filter(function (x) { return x.status === 'planned' && x.date < t }).map(bookingView),
      tomorrow: bookingsOn(addDays(t, 1))
    }
  }

  function consultView() {
    var bk = D.bookings.filter(function (x) { return x.id === D.consult.bookingId })[0], v = bookingView(bk)
    var age = (parse(D.today) - parse(v.dog.birthDate)) / (365.25 * 864e5)
    return { view: v, ageYears: Math.floor(age), history: D.consult.history, recordings: D.consult.recordings, draft: D.consult.draft,
      recipe: recipeDetail(bk.menus[0].recipeId), queue: bookingsOn(D.today) }
  }

  window.MUNGS = {
    data: D, nav: nav, categories: categories, categoryLabel: categoryLabel, statusLabel: statusLabel, fmt: fmt,
    addDays: addDays, weekday: weekday, ingredient: function (id) { return ING[id] }, recipe: function (id) { return REC[id] },
    dog: function (id) { return DOG[id] }, owner: function (id) { return OWN[id] }, product: function (id) { return PRO[id] },
    recipeCost: recipeCost, recipeDetail: recipeDetail, bookingsOn: bookingsOn, runPreview: runPreview,
    stockRows: stockRows, shopping: shopping, calendar: calendar, todaySummary: todaySummary, consultView: consultView
  }
})()
