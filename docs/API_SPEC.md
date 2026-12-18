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
