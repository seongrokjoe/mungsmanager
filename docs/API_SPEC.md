# 공통 계약 v1
server/Models.cs의 record를 camelCase JSON으로 사용. string ID, 날짜 YYYY-MM-DD, 시간 HH:mm KST, g, 원. status는 planned / completed / cancelled. avoid는 재료 ID 배열. batches의 menus.scale은 제품 1개 기준, quantity배 반영. recipes는 모든 버전 포함. 신규 예약은 최신 버전, 기존 예약은 선택한 버전 고정.
- GET /api/session → {role,name} 또는 401. POST /api/login {role,pin} → {role,name}. role = owner / staff / admin. 데모용 PIN 각각 1111 / 2222 / 3333. POST /api/logout {}. 쿠키 인증.
- GET /api/state?from=YYYY-MM-DD&to=YYYY-MM-DD → {revision,today,role,workshop,plan,reserved,lowStock,recipeCosts,earlier,purchaseLimit}. 생략 시 한국 날짜 오늘, to 생략 시 from과 동일. workshop은 전체 데이터. plan은 선택 기간 planned만 집계. reserved는 모든 planned 재료 합산 Part[]. lowStock은 전체 예정 기준 부족 재료 ID 배열. plan.sheets는 해당 기간 완료 건도 포함해 상세 확인 가능. byMenu는 선택한 메뉴 순서대로 총중량을 반환. plan.needs는 각 재료별 선택 기간 계획과 보유/안전/입고예정 고려 부족분. 주의사항 warnings는 재료 이름.
- earlier는 앞선 미완료 일정이 없으면 null, 있으면 {from,count,shortages}로 처음 미완료일과 건수, 해당 날짜부터 조회 종료일까지 일괄 합산한 부족분 Part[]를 제공. recipeCosts는 레시피 ID@버전별 현재 단가 기준 1배 원가. 직원 응답의 가격, 재료비, 구매액과 한도는 0.
- 공방 데이터 변경 요청은 POST JSON {revision,requestId,...} 최상위 속성 포함. requestId는 요청당 고유 문자열. 브라우저는 X-Mungs-Role에 화면의 체험 역할을 보내 세션과 일치하는지 검증. 성공 → {revision}, 이후 state 재조회. 오류 → {message} 400/401/403/409. 오래된 revision은 409.
- /api/bookings {booking} 신규 id 빈값, 수정 기존 id, status planned. /api/bookings/{id}/cancel 및 /complete. /api/batches {batch}, /api/batches/{id}/cancel 및 /complete 동일.
- /api/dogs {dog} /api/recipes {recipe} /api/ingredients {ingredient} 신규 id 빈값, 수정 기존 id. 레시피는 owner/admin만 저장, version 서버 증가. 재료 수정 시 보유량 불변.
- /api/stock {ingredientId,kind,grams,note} kind = receive(입고), count(실사), discard(폐기), incoming(입고예정량 설정). 입고 시 예정분부터 감소.
- /api/audit GET owner/admin → [{at,actor,action,revision}] 최근 순.

## 구매, 주문과 비서

| 메서드와 경로 | 요청과 결과 |
|---|---|
| POST /api/purchases | 공통 변경 속성과 from, to를 전송한다. 서버가 장보기 품목, 구매처, 가격과 포장 수를 계산한다. 대기 중인 재료가 겹치면 거절한다. |
| POST /api/purchases/{id}/approve | 대표 또는 관리자 전용. 주문 정보와 한도를 다시 검증하고 입고 예정과 요청 상태를 함께 저장한다. |
| POST /api/purchases/{id}/cancel | 대표 또는 관리자 전용. 대기 중인 요청만 취소한다. |
| GET /api/mock/store | orders와 products. 가상 주문을 최신 버전으로 정리하고 이번 달 제품명별 실적과 비교한다. |
| GET /api/mock/calendar | events. 수업과 생산을 날짜·시간순으로 돌려준다. 외부 동기화는 하지 않는다. |
| POST /api/assistant | text가 들어 있는 JSON을 전송한다. revision, text, preview를 돌려준다. 조회 전용이며, 확인된 preview는 별도 /api/stock에 해당 버전으로 전송한다. |
| GET /api/automation | paused, heartbeat, jobs를 조회한다. 요약 작업별 key, title, status, at, summary, revision, attempts를 제공한다. |
| POST /api/automation | 관리자 전용. paused 불리언으로 자동 업무를 중지·재개한다. 동일 설정 요청에는 다시 상태를 변경하지 않는다. |

## 상담과 수업 진행 (계약 v2, 2026-12-18)

수업 진행 화면은 수업 직전 대표가 고객과 상담하면서 사용한다. 재료량 미리보기는 화면에서 즉시 계산한다. 확정 계량표는 계속 서버 decimal 계산을 기준으로 한다.

모델은 server/Models.cs에 추가한다. Workshop의 새 목록은 과거 DB와 호환되도록 기본값을 빈 목록 `[]`으로 둔다.

- `Consultation(string Id, string BookingId, string Notes, decimal? Weight, string Summary, string SummarySource, string Actor, string UpdatedAt, decimal? PreviousWeight = null)`: 예약 1건에 상담 1건이 대응한다. PreviousWeight는 이 상담에서 처음 체중이 바뀔 때의 상담 전 Dog.Weight이며, 다시 저장해도 처음 값을 유지한다. Summary는 정리 전에는 빈 문자열이다. SummarySource는 `""`, `"rule"`, `"ai"` 중 하나다. UpdatedAt은 한국 시각 `yyyy-MM-ddTHH:mm:ss+09:00` 형식이다.
- `WeightLog(string DogId, string Date, decimal Kg, string Source, string Actor)`: 체중 변화 이력이다. Source는 `"consultation"` 또는 `"profile"`이다.
- `Workshop.Consultations` 목록과 `Workshop.WeightLogs` 목록을 추가한다. 둘 다 기본값은 `[]`이다.

| 메서드와 경로 | 요청과 결과 |
|---|---|
| GET /api/state | 기존 응답에 `stockouts: [{ingredientId, safetyDate, stockoutDate}]`를 추가한다. 값은 Domain.Stockouts 결과다. workshop에는 consultations와 weightLogs가 포함된다. |
| POST /api/consultations | 공통 변경 속성과 `consultation: {bookingId, notes, weight}`를 전송한다. 같은 bookingId의 상담이 있으면 수정하고 없으면 새로 만든다. 취소된 예약에는 거절(400)한다. 서버가 Id, Actor, UpdatedAt을 설정한다. notes는 최대 20,000자다. weight는 null이거나 0.1~150kg이다. weight가 현재 Dog.Weight와 다르면 Dog.Weight를 바꾸고, 예약 날짜로 WeightLog(Source="consultation")를 추가한다. 상담에서 나온 체중 이력은 예약당 최대 1건이다. 다시 저장하면 기존 로그를 교체하고, 상담 전 체중으로 되돌리면 로그를 제거한다. 노트를 고쳐도 기존 Summary는 유지한다. |
| POST /api/consultations/{bookingId}/summarize | 공통 변경 속성만 전송한다. 상담 노트, 체중 변화, 예약 메뉴와 배수, 강아지 주의 재료를 바탕으로 정리문을 만들어 Summary에 저장한다. 외부 AI 호출이 승인·설정되기 전에는 규칙 기반 정리(SummarySource="rule")를 사용한다. 규칙 기반 정리는 체중 변화, 메뉴와 배수, 주의 재료 충돌, 노트 줄 목록을 한국어 글머리표로 정리한다. 노트가 비어 있으면 400을 반환한다. |
| POST /api/bookings | 배수 변경은 기존 계약을 그대로 사용한다. 메뉴의 version은 예약 시 고정된 값을 보낸다. |

권한은 owner, staff, admin 모두 허용한다. 상담 노트의 내용은 감사 로그(action)에 남기지 않고 "상담 노트 저장"처럼 동작만 기록한다.

화면의 체중 기반 배수 제안은 다음 식을 사용한다. 대사체중 비율에 따라 `제안 배수 = 예약 배수 × (새 체중 / 화면을 열 때의 Dog.Weight)^0.75`로 계산하고 0.05 단위로 반올림한다. 이 규칙은 시제품용 가정이며, 운영자가 확인하기 전까지 제안으로만 표시한다. 적용 여부는 대표가 직접 선택한다.

## 휴대폰 연결

PC 루프백에서 /phone을 열면 /phone/qr/{index}가 발급하는 PNG를 표시한다. 주소의 fragment에 있는 임의 코드를 브라우저가 읽고 즉시 주소에서 제거한다. POST /connect에 value를 전달하면 서버가 1회권을 소비하고 HttpOnly 기기 쿠키를 발급한다. 코드는 10분, 기기 세션은 최대 12시간이며 서버 재시작 시 무효다. 기기 연결 후에도 별도 체험 로그인이 필요하다. OTP, PIN, QR 사진, 쿠키를 로그와 저장소에 남기지 않는다.

## 변경 예시

아래는 가상 데이터를 처음 만들었을 때 예약을 추가하는 JSON 예시다. 실전에는 최신 revision과 새로운 requestId를 넣는다.

```json
{
  "revision": 1,
  "requestId": "demo-20261218-001",
  "booking": {
    "id": "", "date": "2026-12-18", "time": "11:00",
    "dogId": "bomi", "staff": "대표", "note": "", "status": "planned",
    "menus": [
      { "recipeId": "chicken-bowl", "version": 1, "scale": 0.5 },
      { "recipeId": "beef-bowl", "version": 1, "scale": 1 }
    ]
  }
}
```
