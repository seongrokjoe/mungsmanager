/* MungsManager 디자인 시안 공통 가상 데이터 (모든 시안이 같은 데이터를 쓴다).
   실제 고객 정보가 아니다. 날짜는 한국 시간, 중량은 g, 통화는 원.
   이 파일은 Claude 소유. 시안 작업자는 수정하지 말고 읽기만 한다. */
(function () {
  'use strict'
  var today = '2026-12-19'

  var ingredients = [
    // 육류·생선
    { id: 'i01', name: '닭가슴살', category: 'meat', stock: 2800, safety: 1000, incoming: 2000, packGrams: 1000, packPrice: 9800, supplier: '하림 직영몰', storage: '냉장' },
    { id: 'i02', name: '닭안심', category: 'meat', stock: 1200, safety: 500, incoming: 0, packGrams: 1000, packPrice: 11200, supplier: '하림 직영몰', storage: '냉장' },
    { id: 'i03', name: '오리안심', category: 'meat', stock: 1600, safety: 500, incoming: 0, packGrams: 500, packPrice: 9900, supplier: '다향오리', storage: '냉동' },
    { id: 'i04', name: '소고기 우둔', category: 'meat', stock: 900, safety: 400, incoming: 1000, packGrams: 500, packPrice: 16500, supplier: '쿠팡 로켓프레시', storage: '냉동' },
    { id: 'i05', name: '돼지 안심', category: 'meat', stock: 1500, safety: 300, incoming: 0, packGrams: 1000, packPrice: 12900, supplier: '쿠팡 로켓프레시', storage: '냉동' },
    { id: 'i06', name: '연어', category: 'meat', stock: 450, safety: 400, incoming: 0, packGrams: 500, packPrice: 18900, supplier: '네이버 수산시장', storage: '냉동' },
    { id: 'i07', name: '대구살', category: 'meat', stock: 800, safety: 300, incoming: 0, packGrams: 500, packPrice: 13500, supplier: '네이버 수산시장', storage: '냉동' },
    { id: 'i08', name: '황태채', category: 'meat', stock: 380, safety: 100, incoming: 0, packGrams: 200, packPrice: 8900, supplier: '쿠팡', storage: '실온' },
    // 채소·과일
    { id: 'i09', name: '단호박', category: 'vegetable', stock: 3200, safety: 600, incoming: 0, packGrams: 2000, packPrice: 7900, supplier: '쿠팡 로켓프레시', storage: '실온' },
    { id: 'i10', name: '고구마', category: 'vegetable', stock: 1300, safety: 500, incoming: 0, packGrams: 3000, packPrice: 12900, supplier: '네이버 해남농가', storage: '실온' },
    { id: 'i11', name: '당근', category: 'vegetable', stock: 1600, safety: 400, incoming: 0, packGrams: 1000, packPrice: 3200, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i12', name: '브로콜리', category: 'vegetable', stock: 1000, safety: 300, incoming: 500, packGrams: 500, packPrice: 3900, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i13', name: '양배추', category: 'vegetable', stock: 1800, safety: 300, incoming: 0, packGrams: 1500, packPrice: 3500, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i14', name: '애호박', category: 'vegetable', stock: 600, safety: 200, incoming: 0, packGrams: 300, packPrice: 1900, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i15', name: '시금치', category: 'vegetable', stock: 300, safety: 200, incoming: 0, packGrams: 300, packPrice: 2900, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i16', name: '블루베리', category: 'vegetable', stock: 600, safety: 100, incoming: 0, packGrams: 500, packPrice: 9900, supplier: '네이버 농부마켓', storage: '냉동' },
    { id: 'i17', name: '사과', category: 'vegetable', stock: 900, safety: 200, incoming: 0, packGrams: 1500, packPrice: 11900, supplier: '네이버 농부마켓', storage: '냉장' },
    { id: 'i18', name: '무', category: 'vegetable', stock: 1100, safety: 200, incoming: 0, packGrams: 1500, packPrice: 2500, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i19', name: '표고버섯', category: 'vegetable', stock: 260, safety: 100, incoming: 0, packGrams: 200, packPrice: 4900, supplier: '네이버 농부마켓', storage: '냉장' },
    { id: 'i20', name: '비트', category: 'vegetable', stock: 400, safety: 100, incoming: 0, packGrams: 1000, packPrice: 5900, supplier: '네이버 농부마켓', storage: '냉장' },
    { id: 'i21', name: '감자', category: 'vegetable', stock: 1500, safety: 300, incoming: 0, packGrams: 2000, packPrice: 6900, supplier: '쿠팡 로켓프레시', storage: '실온' },
    // 곡물
    { id: 'i22', name: '현미', category: 'grain', stock: 2600, safety: 500, incoming: 0, packGrams: 4000, packPrice: 15900, supplier: '쿠팡', storage: '실온' },
    { id: 'i23', name: '귀리가루', category: 'grain', stock: 800, safety: 300, incoming: 0, packGrams: 1000, packPrice: 8900, supplier: '쿠팡', storage: '실온' },
    { id: 'i24', name: '퀴노아', category: 'grain', stock: 700, safety: 200, incoming: 0, packGrams: 500, packPrice: 7500, supplier: '쿠팡', storage: '실온' },
    { id: 'i25', name: '보리', category: 'grain', stock: 1200, safety: 300, incoming: 0, packGrams: 2000, packPrice: 9900, supplier: '네이버 농부마켓', storage: '실온' },
    { id: 'i26', name: '백미', category: 'grain', stock: 3000, safety: 500, incoming: 0, packGrams: 4000, packPrice: 13900, supplier: '쿠팡', storage: '실온' },
    // 기타
    { id: 'i27', name: '달걀', category: 'other', stock: 1300, safety: 300, incoming: 0, packGrams: 600, packPrice: 7900, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i28', name: '플레인요거트', category: 'other', stock: 600, safety: 200, incoming: 0, packGrams: 450, packPrice: 4800, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i29', name: '코코넛오일', category: 'other', stock: 600, safety: 100, incoming: 0, packGrams: 500, packPrice: 14900, supplier: '쿠팡', storage: '실온' },
    { id: 'i30', name: '연어오일', category: 'other', stock: 150, safety: 50, incoming: 0, packGrams: 250, packPrice: 19800, supplier: '네이버 펫마켓', storage: '냉장' },
    { id: 'i31', name: '두부', category: 'other', stock: 900, safety: 300, incoming: 0, packGrams: 300, packPrice: 1900, supplier: '쿠팡 로켓프레시', storage: '냉장' },
    { id: 'i32', name: '해바라기씨 가루', category: 'other', stock: 220, safety: 80, incoming: 0, packGrams: 300, packPrice: 6900, supplier: '쿠팡', storage: '실온' }
  ]

  var recipes = [
    { id: 'r1', version: 3, name: '닭가슴살 단호박 화식', yield: 1180, method: '닭가슴살은 85℃에서 12분 수비드 후 큐브. 단호박·당근·브로콜리는 찐 뒤 다지고 현미밥과 섞는다. 식힌 뒤 블루베리·코코넛오일을 넣는다.',
      parts: [['i01', 450], ['i09', 220], ['i22', 150], ['i11', 90], ['i12', 80], ['i27', 60], ['i15', 50], ['i16', 40], ['i08', 20], ['i29', 15]] },
    { id: 'r2', version: 2, name: '오리 고구마 머핀', yield: 960, method: '오리안심을 곱게 다져 익힌 고구마·사과와 섞고 귀리가루·달걀·요거트로 반죽. 170℃ 22분, 24구 틀 기준.',
      parts: [['i03', 300], ['i10', 260], ['i23', 140], ['i27', 120], ['i17', 80], ['i28', 60], ['i29', 20]] },
    { id: 'r3', version: 1, name: '연어 퀴노아 볼', yield: 1000, method: '연어는 스팀 8분 후 가시 제거. 퀴노아는 2배 물로 15분. 애호박·양배추·표고는 데쳐 다진다. 두부는 물기를 짜서 섞는다.',
      parts: [['i06', 380], ['i24', 160], ['i31', 150], ['i14', 120], ['i13', 100], ['i19', 50], ['i20', 40], ['i30', 10]] },
    { id: 'r4', version: 1, name: '소고기 보리 스튜', yield: 920, method: '우둔은 핏물 제거 후 큐브. 보리는 30분 불려 무·감자·당근과 함께 약불 40분. 시금치는 마지막에 넣는다.',
      parts: [['i04', 420], ['i25', 150], ['i18', 120], ['i21', 120], ['i11', 80], ['i15', 40]] }
  ].map(function (r) { return { id: r.id, version: r.version, name: r.name, yield: r.yield, method: r.method, parts: r.parts.map(function (p) { return { ingredientId: p[0], grams: p[1] } }) } })

  var owners = [
    { id: 'o1', name: '박지은', contact: '010-****-2841' },
    { id: 'o2', name: '이수현', contact: '010-****-7720' },
    { id: 'o3', name: '최민호', contact: '010-****-1932' },
    { id: 'o4', name: '정다은', contact: '010-****-5508' },
    { id: 'o5', name: '한지훈', contact: '010-****-0417' },
    { id: 'o6', name: '오세린', contact: '010-****-3365' },
    { id: 'o7', name: '김도윤', contact: '010-****-8126' }
  ]

  var dogs = [
    { id: 'd1', ownerId: 'o1', name: '콩이', breed: '말티즈', sex: 'female', birthDate: '2019-04-02', weight: 3.2, targetWeight: 3.0, activity: 'low', allergies: ['닭고기'], avoid: ['닭고기'], preferred: ['오리', '고구마'], note: '이가 약해 작게 다져야 함', medicalNote: '슬개골 탈구 1기' },
    { id: 'd2', ownerId: 'o2', name: '보리', breed: '웰시코기', sex: 'male', birthDate: '2021-08-15', weight: 12.4, targetWeight: 11.5, activity: 'high', allergies: [], avoid: [], preferred: ['소고기'], note: '체중 감량 중, 간식량 조절', medicalNote: '' },
    { id: 'd3', ownerId: 'o3', name: '두부', breed: '비숑', sex: 'male', birthDate: '2020-01-20', weight: 5.8, targetWeight: 5.8, activity: 'normal', allergies: ['소고기'], avoid: ['소고기'], preferred: ['연어'], note: '피부 가려움, 오메가3 보충', medicalNote: '아토피 관리' },
    { id: 'd4', ownerId: 'o4', name: '호두', breed: '토이푸들', sex: 'male', birthDate: '2022-03-11', weight: 4.1, targetWeight: 4.0, activity: 'normal', allergies: [], avoid: [], preferred: ['닭고기'], note: '밤이와 함께 수업', medicalNote: '' },
    { id: 'd5', ownerId: 'o4', name: '밤이', breed: '토이푸들', sex: 'female', birthDate: '2022-03-11', weight: 3.6, targetWeight: 3.6, activity: 'normal', allergies: [], avoid: [], preferred: [], note: '편식 심함', medicalNote: '' },
    { id: 'd6', ownerId: 'o5', name: '라떼', breed: '골든리트리버', sex: 'female', birthDate: '2018-11-30', weight: 28.5, targetWeight: 27.0, activity: 'normal', allergies: [], avoid: ['양파'], preferred: ['연어', '단호박'], note: '노령견, 관절 영양 관심', medicalNote: '고관절 이형성' },
    { id: 'd7', ownerId: 'o6', name: '모카', breed: '시바', sex: 'male', birthDate: '2020-06-05', weight: 9.2, targetWeight: 9.0, activity: 'high', allergies: ['밀'], avoid: ['밀'], preferred: ['오리'], note: '', medicalNote: '' },
    { id: 'd8', ownerId: 'o7', name: '초코', breed: '닥스훈트', sex: 'male', birthDate: '2023-02-14', weight: 6.3, targetWeight: 6.0, activity: 'high', allergies: [], avoid: [], preferred: ['돼지고기'], note: '첫 수업 12월', medicalNote: '' }
  ]

  // 수업 예약. status: planned | completed | cancelled. price 원.
  function b(id, date, time, dogId, staff, recipeId, scale, status, price, note) {
    var r = recipes.filter(function (x) { return x.id === recipeId })[0]
    return { id: id, date: date, time: time, dogId: dogId, staff: staff, menus: [{ recipeId: recipeId, version: r.version, scale: scale }], status: status, price: price, note: note || '' }
  }
  var bookings = [
    b('b01', '2026-12-02', '10:00', 'd2', '윤서', 'r4', 1, 'completed', 55000),
    b('b02', '2026-12-03', '14:00', 'd6', '윤서', 'r3', 1.5, 'completed', 65000),
    b('b03', '2026-12-05', '11:00', 'd4', '민지', 'r1', 1, 'completed', 55000, '밤이와 함께'),
    b('b04', '2026-12-05', '11:00', 'd5', '민지', 'r1', 0.5, 'completed', 30000),
    b('b05', '2026-12-08', '13:30', 'd1', '윤서', 'r2', 1, 'completed', 55000),
    b('b06', '2026-12-10', '10:00', 'd7', '윤서', 'r2', 1, 'cancelled', 55000, '보호자 일정 변경'),
    b('b07', '2026-12-12', '15:00', 'd3', '민지', 'r3', 1, 'completed', 55000),
    b('b08', '2026-12-15', '10:00', 'd8', '윤서', 'r1', 1, 'completed', 55000, '첫 수업'),
    b('b09', '2026-12-17', '14:00', 'd6', '윤서', 'r3', 1.5, 'completed', 65000),
    b('b10', '2026-12-18', '11:00', 'd2', '민지', 'r4', 1, 'planned', 55000, '22시 미완료 알림 대상'),
    b('b11', '2026-12-19', '10:00', 'd1', '윤서', 'r2', 1, 'completed', 55000),
    b('b12', '2026-12-19', '13:30', 'd2', '윤서', 'r4', 1, 'planned', 55000, '감량 식단 상담 포함'),
    b('b13', '2026-12-19', '16:00', 'd7', '민지', 'r2', 1, 'planned', 55000),
    b('b14', '2026-12-20', '11:00', 'd3', '윤서', 'r3', 1, 'planned', 55000),
    b('b15', '2026-12-21', '10:00', 'd4', '민지', 'r1', 1, 'planned', 55000),
    b('b16', '2026-12-21', '10:00', 'd5', '민지', 'r1', 0.5, 'planned', 30000),
    b('b17', '2026-12-23', '14:00', 'd8', '윤서', 'r1', 1, 'planned', 55000),
    b('b18', '2026-12-24', '11:00', 'd6', '윤서', 'r3', 1.5, 'planned', 65000, '크리스마스 특식'),
    b('b19', '2026-12-26', '13:30', 'd1', '민지', 'r2', 1, 'planned', 55000),
    b('b20', '2026-12-28', '10:00', 'd2', '윤서', 'r4', 1, 'planned', 55000),
    b('b21', '2026-12-30', '15:00', 'd3', '윤서', 'r3', 1, 'planned', 55000),
    b('b22', '2026-12-31', '11:00', 'd7', '민지', 'r2', 1, 'planned', 55000)
  ]

  var dayNotes = [
    { id: 'n1', date: '2026-12-19', text: '오후 3시 고구마 택배 도착 예정', actor: '윤서' },
    { id: 'n2', date: '2026-12-22', text: '생산 1일차 · 오븐 2대 모두 사용', actor: '윤서' },
    { id: 'n3', date: '2026-12-25', text: '휴무', actor: '윤서' },
    { id: 'n4', date: '2026-12-11', text: '냉동고 성에 제거', actor: '민지' }
  ]

  var products = [
    { id: 'p1', name: '오리 고구마 머핀', price: 3500, recipeId: 'r2', unitsPerBatch: 24, active: true },
    { id: 'p2', name: '닭가슴살 화식 볼', price: 7900, recipeId: 'r1', unitsPerBatch: 8, active: true }
  ]

  // 생산 기간 (월 3~4일). targetQuantity → 배수 계산은 calc.js
  var productionRuns = [
    { id: 'run11', name: '12월 1차 생산', startDate: '2026-12-07', endDate: '2026-12-09', status: 'completed', note: '',
      items: [{ productId: 'p1', targetQuantity: 72 }, { productId: 'p2', targetQuantity: 40 }], producedQuantity: { p1: 72, p2: 40 } },
    { id: 'run12', name: '12월 2차 생산', startDate: '2026-12-22', endDate: '2026-12-24', status: 'planned', note: '크리스마스 주문 대비 머핀 증량',
      items: [{ productId: 'p1', targetQuantity: 96 }, { productId: 'p2', targetQuantity: 60 }] }
  ]

  var tasks = [
    { id: 't1', title: '닭가슴살 입고 확인 (2kg)', due: '2026-12-19', assignee: '민지', done: false },
    { id: 't2', title: '보리 감량 식단표 출력', due: '2026-12-19', assignee: '윤서', done: true },
    { id: 't3', title: '2차 생산 전 오븐 온도 점검', due: '2026-12-21', assignee: '윤서', done: false },
    { id: 't4', title: '머핀 포장 스티커 300장 주문', due: '2026-12-20', assignee: '민지', done: false },
    { id: 't5', title: '12월 정산 자료 정리', due: '2026-12-31', assignee: '윤서', done: false }
  ]

  var notifications = [
    { id: 'm1', kind: 'stockForecast', title: '재고 부족 예상', body: '12.19~12.24 기간에 부족 3건, 부족 예상 4건이 있어요.', screen: 'stock', createdAt: '2026-12-19T08:00:00+09:00', read: false },
    { id: 'm2', kind: 'productionPrep', title: '생산 준비 점검 (D-3)', body: '12월 2차 생산(12.22~12.24) 재료와 포장재를 확인해 주세요.', screen: 'production', relatedId: 'run12', createdAt: '2026-12-19T08:00:00+09:00', read: false },
    { id: 'm3', kind: 'classCheck', title: '수업 완료 확인', body: '12.18 보리 수업이 아직 완료 처리되지 않았어요.', screen: 'calendar', relatedId: 'b10', createdAt: '2026-12-18T22:00:00+09:00', read: true }
  ]

  // 수업 진행 화면 예시: 오늘 13:30 보리 수업의 이전 기록과 녹음.
  var consult = {
    bookingId: 'b12',
    history: [
      { date: '2026-12-02', text: '소고기 보리 스튜 1배. 기호도 좋음. 체중 12.8kg → 목표 11.5kg. 간식은 하루 30g 이내로 안내.' },
      { date: '2026-11-14', text: '첫 상담. 활동량 높음, 산책 하루 2회. 사료 + 화식 토핑 병행 희망.' }
    ],
    recordings: [{ id: 'rec1', createdAt: '2026-12-02T10:04:00+09:00', durationSeconds: 1842, bytes: 14200000 }],
    draft: '체중 12.4kg (-0.4kg). 스튜 급여 후 변 상태 양호. 이번 주 간식 감량 유지.'
  }

  var people = { owner: { name: '윤서', role: 'owner', label: '대표' }, staff: { name: '민지', role: 'staff', label: '직원' } }

  window.MUNGS_DATA = {
    today: today, ingredients: ingredients, recipes: recipes, owners: owners, dogs: dogs, bookings: bookings,
    dayNotes: dayNotes, products: products, productionRuns: productionRuns, tasks: tasks,
    notifications: notifications, consult: consult, people: people
  }
})()
