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

## 재고 고도화 (계약 v3)

기존 인증, 권한, `revision`과 `requestId` 규칙을 유지한다. 중량은 g, 계산은 C# decimal, 날짜는 한국 날짜 `yyyy-MM-dd`다.

### 손질 손실률과 조리 수율

| 경로와 필드 | 의미 |
|---|---|
| POST /api/ingredients · `ingredient.loss` | 손질 손실률은 0~0.9다. 기본값은 0이며 20%는 0.2로 전송한다. |
| POST /api/recipes · `recipe.yield` | 조리 수율은 0.1~2다. 기본값은 1이며 레시피 버전별로 저장한다. |
| GET /api/state · `recipeWeights` | `recipeCosts`와 같은 `레시피ID@버전` 키로 1배 완성 예상 중량을 제공한다. 레시피 순중량 합에 수율을 곱한다. 수율은 소요량과 차감량에 영향을 주지 않는다. |
| GET /api/state · `plan.sheets[]`, 예약·생산의 `completion` | `parts`와 `byMenu`는 기존 순중량이다. `rawParts`는 재료별 원재료 필요량 Part[], `rawByMenu`는 메뉴 순서별 원재료 필요량 Part[][]다. Part는 `{ingredientId, grams}`다. |

레시피의 `parts[].grams`는 손질 후 순중량이다. 배수와 생산 수량을 곱하고 같은 재료를 계량표 안에서 합산한 뒤 `순중량 / (1 - loss)`로 원재료량을 구한다. 손실률이 0이면 기존 값을 그대로 쓴다. 그 외에는 재고 가감 시 정밀도를 유지하도록 소수점 이하 최대 18자리로 반올림한다. 메뉴별 값은 메뉴 단위로 계산하며 차감 기준은 `rawParts`다. 예를 들어 순중량 400g에 손실률 0.2이면 500g이 필요하다.

`plan.needs`, `reserved`, `lowStock`, `earlier`, `stockouts`, 원가와 장보기는 원재료 기준이다. 예약·생산 계획은 레시피 버전을 고정하고 현재 손실률로 소요량만 계산한다. 완료 시 계량표와 원가를 확정한다. 이후 손실률이나 단가를 바꿔도 완료 기록은 유지한다.

### LOT과 재고 변경

`GET /api/state`의 `workshop.lots`는 `StockLot[]`이다. 각 항목은 `{id, ingredientId, remaining, receivedAt, expiresAt, lotNote}`이며 서버가 ID와 입고일 `receivedAt`을 정한다. `remaining`은 현재 잔량이며 소진된 LOT도 이력 확인을 위해 남긴다. 소비기한 `expiresAt`은 없으면 null이다. 재료별로 `stock = 해당 LOT의 remaining 합 + unassigned`를 유지한다. `unassigned`는 서버가 관리하는 미지정 잔량이다. `incoming`은 보유량에 포함하지 않는다.

최상위 `expiring`은 잔량이 양수이고 소비기한이 한국 오늘에서 7일 뒤까지인 LOT을 과거 기한까지 포함해 날짜순으로 반환한다. 조회 기간 `from`, `to`와 무관하다. 기한 경과만으로 자동 폐기하거나 차감을 차단하지 않는다.

`POST /api/stock`은 공통 변경 속성과 `ingredientId`, `kind`, `grams`를 받는다. 선택 문자열 `reason`(사유 100자), `note`(메모 1,000자), `lotNote`(LOT 메모 1,000자)는 생략하면 빈 문자열이다.

| kind | 입력과 처리 |
|---|---|
| receive | 입고량으로 새 LOT 하나를 만든다. 선택 필드 `expiresAt`(날짜 또는 null)과 `lotNote`는 입고 전용이다. 입고예정량은 입고량만큼 0까지 줄인다. |
| discard | 폐기량을 차감한다. 선택 필드 `lotId`를 지정하면 해당 LOT에서만 차감한다. 다른 재료, 없는 LOT 또는 잔량 부족은 400이다. |
| count | `grams`는 실사 후 총량이다. 감소분은 차감 순서를 따르고 증가분은 실사일에 소비기한 없는 새 LOT으로 기록한다. 차이가 0이어도 이력을 남긴다. 사유 예시는 손질 오차, 입고 누락, 폐기 누락, 기타다. `reason`이 `기타`이면 `note`가 필요하다. 기존 요청은 사유를 생략할 수 있다. |
| incoming | `grams`로 입고예정 총량을 설정한다. 실제 보유량과 LOT은 유지한다. |

예약·생산 `/complete`, LOT 미지정 폐기, 실사 감소는 소비기한이 빠른 LOT부터 차감한다. 기한이 같으면 입고일 순, 입고일까지 같으면 등록 순이다. 기한 없는 LOT은 기한이 있는 LOT 다음에 사용하고 미지정 잔량은 마지막에 사용한다. 완료 상태, 총량, LOT과 이력을 기존 한 트랜잭션에 저장한다. 재고가 부족하면 전체를 거절하고 동일 요청 재전송은 다시 차감하지 않는다.

### 이동 이력과 이전 데이터

`GET /api/stock/history?ingredientId=chicken&limit=100`은 owner, staff, admin이 조회한다. 재료 ID를 생략하면 전체 재료를 조회한다. 필터 후 최근 요청부터 같은 요청 안에서는 처리 순으로 `StockMovement[]`를 반환한다. `limit`은 1~500이며 기본 100이다. 이력은 전용 경로에서 조회하며 state의 `workshop.stockMovements`는 빈 배열이다.

- 각 행은 `{at, ingredientId, lotId, delta, kind, reason, note, actor, bookingId, batchId, purchaseId}`다. `at`은 한국 시각 `yyyy-MM-ddTHH:mm:ss+09:00`이고 `actor`는 로그인한 작업자 이름이다. 해당 없는 ID는 null이다.
- `receive`, `consume`(제조 완료), `count`, `discard`의 `delta`는 보유량 증감 g이다. 여러 LOT과 미지정 잔량을 사용하면 각각 한 행이 생긴다. 미지정 잔량은 `lotId`가 null이다. 완료 시 `bookingId` 또는 `batchId`를 남긴다.
- `incoming`의 `delta`는 입고예정량 증감 g이다. 직접 변경, 모의 구매 승인(`purchaseId` 포함), 입고에 따른 예정량 감소를 각각 기록한다. 재료 등록 시 양수인 초기 보유량과 예정량은 각각 `count`, `incoming`으로 기록한다.
- 이전 DB는 별도 변환 없이 손실률 0, 수율 1, LOT과 이동 이력은 빈 배열, 기존 보유량 전부를 미지정 잔량으로 읽는다. 이전 완료 건의 원재료량은 저장된 순중량과 같다. 기존 메뉴별 기록이 없으면 `rawByMenu`도 null이다. 재료·레시피 수정 시 새 비율 필드를 생략하면 직전 값을 유지한다.
- LOT과 누적 이력은 공방 스냅샷에 함께 저장하므로 변경이 쌓이면 DB 용량이 증가한다. `dotnet test -c Release --nologo`로 가상 데이터의 전체 테스트를 실행한다. 두 테스트 프로젝트의 `InventoryTests`에서 이전 DB 읽기, 총량 대조, 중복 완료와 이력 조회를 검증한다.

## 업무와 알림 (계약 v4)

### 업무 목록과 변경

`GET /api/state`의 `workshop.tasks`는 `WorkTask[]`다. 이전 스냅샷에 필드가 없으면 빈 배열로 읽는다. 대표와 관리자는 모든 업무를 보고 직원은 담당이 `staff` 또는 미지정인 업무만 본다. 담당 단위는 체험 역할이다.

| WorkTask 필드 | 형식과 의미 |
|---|---|
| `id`, `title`, `detail` | 서버 발급 ID, 필수 제목(최대 100자), 상세(최대 2,000자, 기본 빈 문자열) |
| `assignee`, `dueDate` | 담당은 `owner`, `staff`, null(미지정) 중 하나다. 기한은 한국 날짜 `yyyy-MM-dd` 또는 null이다. 둘 다 기본 null이다. |
| `status`, `createdBy`, `completedBy`, `completedAt` | 상태는 `open`, `done`, `cancelled`다. 생성자와 완료자는 작업자 이름이다. 완료 시각은 `yyyy-MM-ddTHH:mm:ss+09:00`이다. 완료 상태 외에는 완료자와 완료 시각이 null이다. |
| `bookingId`, `batchId`, `purchaseId`, `lotId` | 관련 예약, 생산, 구매, LOT의 ID다. 해당 없으면 null이다. LOT은 자동 업무에서만 설정한다. |
| `source`, `ruleKey`, `targetId` | 출처는 `manual` 또는 `auto`다. 수동 업무의 규칙 키와 대상 ID는 null이다. |

모든 POST는 v1의 `revision`, `requestId`, `X-Mungs-Role`, 재전송과 감사 로그 규칙을 따른다. 성공 시 `{revision}`을 받고 state를 다시 조회한다. 잘못된 입력이나 상태 전환은 400, 권한 부족은 403, 버전·역할 충돌은 409다.

| 경로 | 요청과 처리 |
|---|---|
| POST /api/tasks | 공통 속성과 `task: {id, title, detail, assignee, dueDate, bookingId, batchId, purchaseId}`를 전송한다. ID 생략 또는 빈 문자열이면 모든 역할이 수동 업무를 생성할 수 있다. 초기 상태는 `open`이다. 기존 ID이면 열린 수동 업무의 입력 필드 전체를 교체한다. 선택 필드 생략 시 기본값을 적용하므로 유지할 값도 보낸다. 관련 ID는 존재해야 한다. 생성자·완료 정보·상태·출처·규칙은 서버가 정한다. 직원은 자신이 만든 직원 담당 또는 미지정 업무만 수정한다. 대표에게 배정하면 직원 목록에서 빠진다. |
| POST /api/tasks/{id}/complete | 공통 속성만 보낸다. 열린 업무를 완료하고 세션 작업자와 한국 시각을 기록한다. 직원은 직원 담당 또는 미지정 업무만 완료한다. |
| POST /api/tasks/{id}/cancel | 대표·관리자가 열린 업무를 취소한다. 삭제하지 않고 이력과 자동 생성 키를 유지한다. |
| POST /api/tasks/{id}/reopen | 대표·관리자는 완료 또는 취소한 업무를 다시 열 수 있다. 직원은 직원 담당 또는 미지정 업무 중 직원이 완료한 건만 다시 연다. 완료자와 완료 시각을 비운다. |

### 자동 업무

기존 자동 업무 워커가 시작 시와 주기마다 한국 날짜와 공방 버전을 확인한다. `Automation:TasksEnabled`의 기본값은 true다. 긴급 정지 중에는 생성하지 않고 재개 후 다시 확인한다. 한 주기에 추가할 업무를 한 버전으로 저장하며 감사 기록의 작업자는 `시스템`, 경로는 `tasks/auto`다. 사용자 변경과 충돌하면 다음 주기에 최신 상태로 재검사한다. 추가할 업무가 없으면 버전을 올리지 않는다.

| ruleKey | targetId와 생성 조건 | 제목 · 담당 · 기한 |
|---|---|---|
| `prep` | 내일 날짜. 내일 `planned` 수업이나 생산이 한 건 이상이면 날짜별 한 건 | 내일 준비 확인 · staff · 오늘 |
| `purchase` | 구매 ID. `ApprovalRequired` 요청마다 `purchaseId`도 설정 | 구매 승인 확인 · owner · 생성일 |
| `expiry` | LOT ID. 잔량이 있고 소비기한이 오늘부터 3일 뒤까지이거나 이미 지난 LOT마다 `lotId`도 설정 | 사용 또는 폐기 확인 · staff · 소비기한 |

같은 `ruleKey`와 `targetId`는 완료·취소·재시작 후에도 재생성하지 않는다. 자동 업무도 사람이 완료 또는 취소한다. 연결된 예약·구매·재고를 변경해도 업무 상태는 유지한다. 업무를 완료해도 제조 완료, 구매 승인, 폐기는 별도로 처리해야 한다.

### 계산형 알림

`GET /api/state`의 최상위 `alerts`는 `{kind, severity, title, content, relatedId, screen}[]`다. 조회 기간과 무관하게 한국 오늘과 현재 상태로 계산한다. DB 저장이나 외부 발송은 하지 않는다. 제목과 내용에 서버가 가격·구매 금액을 넣지 않는다. 직원에게 공유하는 업무 제목과 상세는 입력한 문구대로 노출된다.

| kind | 조건과 severity | relatedId | screen |
|---|---|---|---|
| `task` | 조회 가능한 `open` 업무 중 오늘 마감은 `warn`, 기한 경과는 `danger` | 업무 ID | `tasks` |
| `stockout` | `stockouts.safetyDate`가 오늘부터 3일 뒤까지이거나 이미 지났으면 `warn`, 같은 범위에 재고 부족일도 있으면 `danger` | 재료 ID | `stock` |
| `expiry` | v3 `expiring`의 오늘부터 7일 뒤까지는 `warn`, 경과는 `danger` | LOT ID | `stock` |
| `purchase` | 대표·관리자만 승인 대기 요청마다 `info` | 구매 ID | `shopping` |
| `consultation` | 오늘 수업 중 취소하지 않은 예약에 상담 노트가 없거나 공백이면 `info` | 예약 ID | `consult` |

`dotnet test -c Release --nologo`로 검증한다. 기존 요청·백업 테스트에서는 고정된 버전을 재현하기 위해 자동 업무 생성만 끈다. `TaskAutomationTests`는 생성을 켜고 임시 SQLite DB에서 정지·재개, 재시작, 한국 자정 전환과 중복 방지를 검증한다.

## 월별 생산·완제품·매출 (계약 v5)

v4의 `consultation` 알림 조건을 변경한다. 한국 날짜 오늘이고 상태가 `planned`인 예약 중 상담 노트가 없거나 공백인 예약만 표시한다.

### 판매 제품과 월 생산 목표

변경 요청은 공통 `revision`, `requestId`, 역할 헤더와 재전송 규칙을 따른다. 날짜는 한국 날짜 `yyyy-MM-dd`, 월은 `yyyy-MM`, 금액은 원, 수량은 정수 개수다. 두 월간 조회 모두 `month`가 필수다. 잘못된 날짜·월·수량은 400이다.

| 경로 | 권한과 처리 |
|---|---|
| GET /api/state | `workshop`에 `products`, `productionTargets`, `finishedLots`, `shipments` 배열과 가상 주문 발생 월 `mockOrderMonth`를 제공한다. 직원 응답은 제품 판매가와 출고 단가도 0이다. |
| POST /api/products | 대표·관리자가 `product: {id, name, price, menus, active}`를 저장한다. 새 ID는 빈 문자열로 보낸다. 이름은 앞뒤 공백을 제거하고 1~100자이며 중복할 수 없다. 생산·가상 주문에 사용한 제품명은 바꿀 수 없다. 판매가는 0~10억 원의 정수다. `menus`는 1개 구성인 `{recipeId, version, scale}[]`다. `active`의 기본값은 true다. |
| POST /api/production/targets | 대표·관리자가 `target: {productId, month, quantity}`를 저장한다. 같은 제품과 월에는 한 건만 두며 다시 저장하면 수량을 교체한다. 0 이상을 허용하고 미설정 월의 목표는 0이다. |
| POST /api/batches | 기존 `batch`에 선택 필드 `productId`를 추가한다. 지정 시 제품명과 구성 메뉴를 서버에서 복사하므로 `name`, `menus`는 생략할 수 있다. 메뉴를 보내면 고정된 구성과 일치해야 한다. 같은 제품의 기존 계획은 제품 수정 후에도 원래 구성과 버전을 유지한다. 비활성 제품은 신규 계획에 쓸 수 없다. |

기존처럼 `productId` 없이 저장할 때는 `name`과 `menus`가 필요하다. 이름이 앞뒤 공백 제거 후 대소문자까지 정확히 같으면 제품에 연결하고 기존 생산 메뉴는 보존한다. 일치하는 제품이 없으면 제품 ID는 null이며 이름으로 집계한다. 나중에 같은 이름의 제품을 등록하면 해당 생산과 완제품 LOT을 연결한다. 기본 가상 제품은 단호박 한입볼 소포장(`ball-pack`, 3,500원)과 오리 화식 1팩(`duck-pack`, 9,900원)이다.

### 생산 완료와 모의 출고

- `POST /api/batches/{id}/complete`는 선택 필드 `expiresAt`을 받는다. 생략하거나 null이면 기한 미지정이다. 지정하면 생산일 이후 또는 당일이어야 한다. 기존 완료 처리와 동일한 트랜잭션에 계량표, 원재료 차감, 이동 이력, 완제품 LOT 한 건을 저장한다. 예약·생산 계획, 월 목표, 주문은 완제품을 늘리지 않는다.
- `FinishedLot`은 `{id, productId, productName, producedAt, quantity, remaining, expiresAt, batchId}`다. 생산일은 생산 일정의 `batch.date`다. 최초 수량과 남은 수량을 별도로 보관한다.
- `GET /api/mock/store`는 기존 주문 변경 내역에서 주문 ID별 최신 버전만 채택한다. 실제 연동 없이 모의 출고한 주문을 배송완료로 표시한다. 조회는 재고를 바꾸지 않는다. 기존 화면의 `products[].available`은 0 미만일 때 0으로 표시하며 `missing`은 미출고 수량에서 재고와 생산 예정 수량을 뺀 양수 부족분이다.
- `POST /api/mock/orders/{id}/ship`은 세 역할 모두 공통 변경 속성만 보낸다. 주문접수 상태인 최신 주문의 제품·수량을 서버가 정한다. 생산일이 오늘까지인 같은 제품 LOT을 생산일 순, 같은 날은 LOT 등록 순으로 사용한다. 소비기한은 기록용이며 차감 순서에 영향을 주지 않는다. 부분 출고는 지원하지 않는다. 재고 부족, 알 수 없는 주문, 취소·기출고 주문은 400이며 변경이 없다. 동일 요청을 재전송하면 기존 성공 버전을 반환한다.
- `Shipment`는 `{orderId, productId, shippedAt, unitPrice, lines: [{lotId, quantity}]}`다. 출고한 한국 날짜, 출고 당시 판매가와 실제 LOT별 수량을 고정한다. 출고는 원재료를 다시 차감하지 않는다. 외부 발송과 결제는 수행하지 않는다.

### 월별 수량

`GET /api/production/monthly?month=2026-12`는 모든 역할에 `{month, products: [{productId, name, target, planned, completed, ordered, cancelled, shipped, open, stock, available, legacyShipped}]}`를 반환한다.

| 필드 | 집계 기준 |
|---|---|
| `target`, `planned`, `completed` | 월 목표, 해당 월 생산일의 예정 수량 합, 완료 수량 합이다. 취소한 생산은 제외한다. 원재료 소요량에는 예정 생산만 반영한다. 목표와 주문을 생산 수량에 더하지 않는다. |
| `ordered`, `cancelled` | 주문 발생 월의 총 주문 수량(취소 포함)과 취소 수량이다. 날짜가 없는 가상 주문은 최초 공방 생성 월에 한 번만 집계한다. 예를 들어 M-004는 변경 전 4개와 변경 후 6개 중 최신 6개만 반영한다. |
| `shipped`, `legacyShipped` | 해당 월 출고 수량이다. 예시 데이터에서 이미 배송완료였던 M-001의 3개는 최초 월 출고에 한 번 포함하며 그 부분을 `legacyShipped`로 구분한다. 새 LOT에서 다시 빼지 않는다. |
| `open`, `stock`, `available` | 조회 월말까지 들어온 주문 중 취소·출고되지 않은 이월 포함 수량, 월말 완제품 잔량, 판매 가능 수량이다. 과거 월말 재고는 해당 월까지 생산한 LOT의 현재 잔량에 이후 출고분을 복원한다. `available = stock - open`이며 음수는 부족분이다. |

### 월간 원가와 매출

`GET /api/reports/monthly?month=2026-12`는 대표·관리자만 조회한다. 직원은 403이다. 응답은 `{month, classMaterialCost, productionMaterialCost, classRevenue, products, revenue, shippedMaterialCost, grossProfit, margin}`이다.

- `classMaterialCost`와 `productionMaterialCost`는 예약일과 생산일이 해당 월인 완료 계량표의 원가 합이다. 수업 매출 단가는 미정이므로 `classRevenue`는 0이다.
- `products[]`는 `{productId, name, shipped, revenue, materialCost, grossProfit, margin}`이다. 해당 월의 모의 출고 기록을 기준으로 판매가 × 출고 수량을 합산한다. 재료비는 각 LOT의 완료 생산 원가 × 해당 월 출고 수량 ÷ 생산 수량을 합산한다. 단위 원가는 중간에 반올림하지 않는다. 제품별 총이익은 제품 매출에서 해당 출고분 재료비를 뺀 값이다.
- 전체 `revenue`는 매출 합, `shippedMaterialCost`는 제품별 출고분 재료비 합이다. `grossProfit = revenue - shippedMaterialCost - classMaterialCost`다. 생산비 합을 다시 빼지 않는다. `margin`은 총이익 ÷ 매출 × 100을 소수 둘째 자리까지 반올림한 퍼센트이며 매출이 0이면 0이다.
- M-001은 출고 단가와 생산 원가 기록이 없어 금액 보고서의 출고 수량과 금액에서 제외한다. 인건비·포장비·배송비·수수료는 미반영이다.

이전 DB는 최초 저장 시각의 한국 월을 주문 월로 사용한다. 완료 계량표가 있는 기존 생산은 전량 미출고로 가정해 생산 ID별 LOT 한 건으로 복원한다. 기존 LOT과 원재료 재고는 유지한다. 복구된 값은 다음 변경 때 함께 저장한다. `dotnet test -c Release --nologo`로 두 테스트 프로젝트의 `ProductionTests`를 포함한 전체 테스트를 실행한다.

## 외부 연동 어댑터와 모의 동기화 (계약 v6)

네이버 커머스와 구글 캘린더를 모의 구현으로만 시험한다. 외부 HTTP 호출, 실계정 인증, 실제 발주·발송은 수행하지 않는다. `MUNGS_COMMERCE_MODE`와 `MUNGS_CALENDAR_MODE`는 생략하면 `mock`이다. 실제 어댑터와 자격 증명이 없는 이 버전은 `live`를 포함해 다른 값을 설정하면 해당 설정 이름을 표시하고 시작을 중단한다.

### 주문과 송장

`GET /api/state`의 `workshop.commerceOrders`는 `{id, product, quantity, status, changedAt, carrier, trackingNumber}[]`다. `product`는 판매 제품명, `changedAt`은 변경 시각(+09:00)이며 송장 등록 전 택배사와 송장번호는 null이다. 기존 가상 주문에 최신 변경을 반영한다. `GET /api/mock/store`는 종전 화면용으로 결제완료를 주문접수, 취소를 주문취소로 표시한다.

수동 변경은 owner, staff, admin이 공통 `revision`, `requestId`, 역할 헤더로 요청한다. 성공 시 `{revision}`은 내부 저장이 끝났음을 나타낸다. Mock 전달은 다음 자동 업무 주기에 진행한다.

| 경로 | 요청과 처리 |
|---|---|
| POST /api/commerce/orders/{id}/confirm | 공통 속성만 전송한다. 결제완료 주문을 발주확인으로 변경한다. |
| POST /api/commerce/orders/{id}/invoice | 공통 속성 외에 `carrier`와 `trackingNumber` 문자열이 필요하다. 각각 앞뒤 공백 제거 후 1~50자다. 발주확인 상태에서만 출고로 변경하며 v5 완제품 LOT을 생산일 순으로 차감한다. |

- 기본 전이는 결제완료 → 발주확인 → 출고 → 배송중 → 배송완료다. 결제완료 중 수량 변경이 가능하다. 결제완료 또는 발주확인에서 취소할 수 있다. 배송완료에서 반품요청 → 반품완료 또는 교환요청 → 교환완료로 진행한다.
- 주문 상태, 출고 기록, 완제품 차감과 전달 대기 명령을 한 스냅샷으로 저장한다. 재고 부족이나 허용하지 않는 전이는 400이며 변경을 저장하지 않는다. 동일 요청 재전송은 기존 버전을 반환한다. 기존 `/api/mock/orders/{id}/ship` 출고 및 v5 기출고 건은 배송완료로 간주하고 다시 차감하지 않는다. 기존 월간 집계에 주문별 최신 수량과 취소를 반영하며 가상 주문 월은 v5 기준을 유지한다.
- 반품완료 시 `ruleKey=return`, `targetId=주문 ID`인 대표 담당 확인 업무를 한 건 만든다. 대표가 검토하며 재입고·교환 출고·환불·매출 취소는 자동 처리하지 않는다. 확인 업무를 완료해도 재고는 바뀌지 않는다.

### 캘린더

`workshop.calendarLinks`는 `{externalId, event}[]`다. `event`는 기존 모의 달력의 `{kind, id, date, time, title, status}`다. `kind`는 `booking` 또는 `batch`이며 내부 키는 종류와 ID의 조합이다. 생산 시각은 빈 문자열이다.

- 최초 등록 후에는 동일 외부 ID로 수정한다. 취소 시 같은 이벤트의 상태를 `cancelled`로 변경한다. 내용이 같으면 다시 전송하지 않는다.
- 외부 변경은 외부 ID와 변경 시각별로 대표 담당 확인 업무(`ruleKey=calendar`)를 만든다. 연결된 예약·생산 ID가 있으면 업무에 포함한다. 예약·생산·재고는 그대로 유지한다. 자체 전송 결과를 외부 변경으로 재수신하지 않는다.

### 동기화 상태와 재시도

`GET /api/integrations`는 대표·관리자 전용이며 직원은 403이다. 응답은 `{commerce, calendar, pending}`이다. `pending`은 저장 후 아직 전달 확인을 받지 못한 커머스 명령 수다. 각 연동은 `{mode, lastSyncAt, cursor, lastError, failures, retryAt, rateLimit}`을 제공한다.

- `lastSyncAt`은 마지막 전체 조회 성공 시각, `cursor`는 반영한 외부 변경의 최대 시각이다. 아직 없으면 null이다. 첫 조회는 전체를 읽고 이후에는 저장한 커서에서 `Integrations:OverlapSeconds`(기본 300초)를 뺀 시각부터 포함해 재조회한다. 주문 ID별로 마지막 반영 시각 이하인 변경은 무시한다. 겹침 범위보다 더 늦게 들어온 변경은 누락될 수 있다.
- 커머스는 `Integrations:PageSize`(기본 50) 단위로 읽는다. 모든 페이지를 수신한 뒤 주문과 커서를 함께 저장한다. 호출 한도 소진 시 다음 주기에 같은 페이지부터 이어 읽고, 실패·재시작 시 마지막 저장 커서에서 다시 읽는다. 전달 대기 명령은 응답 유실이나 저장 경합 후에도 같은 명령 ID로 재시도한다.
- `rateLimit`은 토큰 버킷의 `{capacity, refillPerSecond, remaining, throttled}`다. 채널별로 `Integrations:Capacity`(기본 60개), `Integrations:RefillPerSecond`(기본 초당 2개)를 사용하고 호출당 1개를 쓴다. 연속 실패 횟수 `failures`에 따라 1초, 2초, 4초 순으로 최대 300초까지 기다린 뒤 `retryAt` 이후 첫 주기에 재시도한다. 성공하면 `lastError`와 `retryAt`은 null로 돌아간다. 오류에는 외부 응답 원문을 노출하지 않는다.
- `Integrations:Enabled`는 기본 true다. 기존 자동 업무 주기(`Automation:PollSeconds`)에 실행하고 긴급 정지 중에는 두 연동 모두 멈춘다. 수동 요청은 내부에 저장되며 재개 후 전달한다. 실제 변경이 있을 때만 시스템이 `integrations/commerce` 또는 `integrations/calendar` 경로로 버전을 올린다.
- 커서, 주문 변경, 전달 대기와 일정 매핑은 공방 스냅샷에 저장한다. 이전 DB에서 새 목록은 빈 배열, 커서는 null이다. 처리 전 Mock 입력과 읽던 페이지, 마지막 성공·오류·대기 시각, 호출 예산은 프로세스 메모리에만 있다. 재시작하면 저장된 주문·일정 정보로 Mock 상태를 복원한다.

### 모의 시나리오 검증

`ICommerceClient`는 변경 페이지, 상세, 발주 확인, 송장 등록, 반품·교환 상태를 제공한다. `ICalendarClient`는 이벤트 등록·수정·취소와 외부 변경 조회를 제공한다. 테스트에서 `MockCommerceClient.Publish(CommerceOrder)`와 `MockCalendarClient.Publish(CalendarChange)`를 사용해 시간차, 중복, 취소, 반품·교환, 외부 일정 수정을 재현한다. `dotnet test -c Release --nologo`로 전체를 검증한다. 기존 버전 고정 테스트의 연동 주기는 끄고, 연동 테스트는 직접 주기를 실행하거나 워커를 켜서 정지·재개를 확인한다.

## 구매 고도화 (계약 v7)

변경 요청은 v1의 `revision`, `requestId`, 역할 헤더와 재전송 규칙을 따른다. 성공하면 `{revision}`을 받고 state를 다시 조회한다. 카탈로그 저장, 단가 이력, 영수증 미리보기와 확인은 대표·관리자 전용이다. 직원은 403을 받는다. 상품 URL은 문자열로만 저장하며 외부 접속, 사진 분석, 발주와 결제는 수행하지 않는다.

### 구매처 상품과 단가

| 경로 | 요청과 응답 |
|---|---|
| GET /api/state | `workshop.catalog`는 재료별 기본 상품과 대체 상품 목록이다. `workshop.receipts`는 확인한 영수증을 최근 순으로 제공한다. 직원에게는 두 배열이 비어 있다. `workshop.priceHistory`는 모든 역할에 빈 배열이며 전용 경로에서 조회한다. |
| POST /api/catalog | 공통 속성과 `product` 전체를 보낸다. 최상위 `source`는 기본 `manual`, 가상 가격 변경은 `mock`이다. `receipt`는 영수증 확인 때 서버만 설정한다. |
| GET /api/catalog/history?ingredientId=beef | 재료 ID는 필수다. 최근 변경부터 `{at, ingredientId, productId, supplier, name, oldPrice, newPrice, oldPackGrams, newPackGrams, oldUnitPrice, newUnitPrice, source}[]`를 반환한다. `at`은 한국 시각(+09:00)이다. 원/g은 변경 전후 각각의 포장 가격을 해당 시점의 포장 g으로 나눈 값이다. |

- 상품 필수 필드는 `{id, ingredientId, supplier, name, packGrams, packPrice}`다. 신규 ID는 빈 문자열로 보내며 기존 상품의 재료는 바꿀 수 없다. 구매처와 상품명은 앞뒤 공백 제거 후 1~100자다. 기본 상품은 구매처 미지정도 허용한다. 포장 중량은 1~100,000,000g이며 소수 셋째 자리까지 허용한다. 가격·배송비·무료배송 기준은 0~10억 원의 정수다.
- 선택 필드는 `url`(최대 2,048자, 기본 빈 문자열), `leadDays`(배송 일수, 0 이상, 기본 0), `priority`(1 이상, 기본 1), `shippingFee`와 `freeShippingThreshold`(기본 0), `soldOut`(기본 false), `active`(기본 true)다. 수정 시 생략하면 기본값을 적용한다. 삭제 대신 비활성화한다. `isDefault`는 서버가 계산한다.
- 이전 DB는 읽을 때 재료마다 ID가 `default-재료ID`인 기본 상품을 하나 만든다. 상품명은 재료명, 포장과 구매처는 기존 값이며 배송비는 없다. 버전을 올리지 않고 다음 변경에 함께 저장한다. 신규 재료도 기본 상품이 생긴다. 기본 상품과 `/api/ingredients`의 `packGrams`, `packPrice`, `supplier`는 양방향으로 동기화한다. 대체 상품 가격은 재료 원가에 반영하지 않는다. 최초 생성 이후 포장 가격 또는 중량이 바뀔 때만 이력이 생긴다.

### 장보기와 승인

`GET /api/state?from=...&to=...`의 `plan.needs`에서 `shortage`는 v3 기준 부족 g, `packs`는 선택한 상품의 포장 수, `amount`는 해당 상품 소계다. `plan.amount`는 **배송비 포함** 구매처별 결제액의 합이다. 화면에서는 추천 구매처와 중량을 `plan.purchaseLines`에서 읽는다. 재료의 기본 상품과 다를 수 있다.

| plan 필드 | 내용 |
|---|---|
| `purchaseLines` | `{ingredientId, productId, supplier, name, packGrams, packPrice, packs, subtotal, leadDays, priority, shippingFee, freeShippingThreshold, reason}[]`. 상품별 배송 조건과 선택 사유를 담는다. `supplier`로 묶어 주문 목록을 표시한다. |
| `supplierTotals` | `{supplier, subtotal, shippingFee, freeShippingThreshold, remaining, amount, reason}[]`. 상품 소계, 실제 배송비, 무료배송 기준과 부족액, 결제액, 안내 문장이다. |
| `unavailable` | `{ingredientId, reason}[]`. 활성 상품 없음, 전부 품절, 포장 수 범위 초과 등으로 살 수 없는 재료다. 부족 g은 유지하고 포장 수와 소계는 0이다. 이때 총액은 구매 가능한 부분만 포함한다. |

1. 부족 재료마다 활성·미품절 상품 중 필요한 포장 수가 정수 범위 안인 후보를 찾는다. 한 재료는 한 상품으로만 사며 `ceil(부족 g / 포장 g)`팩을 산다. 우선순위 숫자, 배송 일수가 작은 순, 기본 상품 우선, ID 순으로 시작한다.
2. 같은 구매처명끼리 상품 소계를 합산한다. 배송비와 무료배송 기준은 각각 묶음에서 가장 큰 값을 적용한다. 유료 배송 상품 중 기준 0이 하나라도 있으면 그 묶음은 무료배송이 없다. 양수 기준 이상이면 무료, 미달이면 배송비를 한 번 더한다. 무료배송 조건이 없거나 이미 무료이면 부족액은 0이다.
3. 재료 등록 순으로 각 후보를 대입해 전체 결제액이 내려갈 때만 교체한다. 이어 구매처명 순으로 같은 곳에서 살 수 있는 두 재료 이상을 한꺼번에 옮겨 본다. 이때 각 재료는 해당 구매처에서 상품 소계가 가장 낮은 후보를 쓰고 동률이면 위 순서를 따른다. 총액이 내려간 묶음만 채택하고 개별 교체를 한 번 더 검사한다. 같은 총액이면 현재 선택을 유지하며 모든 조합의 최저가는 보장하지 않는다.
4. 기존 `POST /api/purchases`는 서버가 같은 계획을 계산해 `lines`, `supplierTotals`, `amount`를 고정한다. 구매 불가 품목이 있거나 대기 중인 재료와 겹치면 400이다. 승인 시 선택 상품·수량·가격·배송 조건과 총액을 재계산하고 배송비 포함 한도를 검사한다. 이전 대기 건은 기본 상품이 그대로 선택되고 기존 필드와 총액이 같아야 한다. 승인 시 입고 예정만 늘린다.
5. 직원도 요청할 수 있다. 직원의 계획과 구매 기록에서 소계·가격·배송비·무료배송 기준·총액은 0이며 금액이 담긴 `supplierTotals`는 빈 배열이다. 승인과 취소는 대표·관리자만 한다.

### 구조화된 영수증과 주문 내역

`IReceiptReader`의 가상 구현은 JSON으로 한 구매처의 품목 1~200줄을 받는다. 아래는 `POST /api/receipts/preview` 예시다. 읽기 전용으로 공통 변경 속성은 필요 없다.

```json
{
  "receipt": {
    "supplier": "Mungs 축산",
    "date": "2026-12-18",
    "items": [{"name": "소고기 안심", "quantity": 2, "amount": 45000}]
  }
}
```

- 구매일은 한국 날짜, 품목명은 최대 200자, 수량은 양의 정수 팩, 금액은 해당 줄의 전체 금액(0 이상 정수 원, 팩당 최대 10억 원)이다. 각 줄의 `expiresAt`은 선택 날짜 또는 null이다. 팩당 가격은 금액을 수량으로 나눠 원 단위로 반올림한다. 0.5원은 올린다.
- 응답은 `{revision, previewId, receiptId, supplier, date, lines, alreadyConfirmed}`다. 각 줄은 `{item, match, productId, ingredientId, productName, grams, packPrice, lotId}`다. 같은 구매처의 활성 상품에서 품절 여부와 무관하게 품목명과 상품명을 대소문자 구분 없이 비교한다. 정확 일치(`exact`)가 없을 때만 양방향 포함(`contains`)을 검사한다. 후보가 없거나 여러 개면 `unmatched` 또는 `ambiguous`이고 연결 ID는 null이다.
- `POST /api/receipts/confirm`은 미리보기의 `revision`, `previewId`, 새 `requestId`, 같은 `receipt`를 보낸다. 줄별 소비기한은 이때 선택해도 된다. 입력과 매칭을 다시 확인한다. 미매칭이나 모호한 줄은 수정 후 다시 미리 본다. 어느 한 줄이라도 처리할 수 없으면 전체가 실패한다.
- 성공 시 품목 순으로 LOT 한 개씩을 확인일에 입고하고 예정량을 0까지 줄인다. 가격 이력과 재고 이동, 영수증 `{id, supplier, date, lines, confirmedAt, actor}`를 한 스냅샷에 저장한다. 같은 상품이 여러 줄이면 마지막 가격이 현재 가격이다. 확인된 줄에는 생성된 `lotId`가 있다.
- 동일 요청 재전송은 기존 성공 버전을 반환한다. 오래된 버전은 409다. 새 요청 번호로 이미 확인한 영수증을 다시 등록하면 400이다. 구매처·구매일·품목명·수량·금액으로 식별하고 행 순서와 소비기한은 무시한다. 같은 날 내용까지 완전히 같은 별개 영수증은 구분할 수 없다.
- `dotnet test -c Release --nologo`로 전체를 검증한다. `PurchasePlanningTests`, `CatalogTests.cs`, `ReceiptTests.cs`에서 가상 DB 호환, 무료배송 경계와 묶음, 대체 추천, 승인 재검증, 이력·권한, 매칭·입고 실패와 재시작 후 중복 확인을 재현한다.

## 고객·강아지 프로필 (계약 v8)

### 보호자와 과거 데이터

- `GET /api/state`의 `workshop.owners`는 `{id, name, contact, note}[]`다. 이전 스냅샷을 읽을 때 `dog.owner`의 앞뒤 공백을 제거하고 이름이 정확히 같은 보호자는 하나로 묶어 `dog.ownerId`에 연결한다. 첫 강아지의 ID로 보호자 ID를 정하므로 저장 전에도 재조회 결과가 같다. 조회만으로 버전은 오르지 않으며 다음 변경 시 함께 저장한다. 동명이인은 구분할 수 없다.
- `POST /api/owners`는 대표·관리자가 v1 공통 변경 속성과 `owner: {id, name, contact, note}`를 보낸다. 새 ID는 빈 문자열, 수정은 기존 ID다. 이름은 필수로 최대 100자이며 중복을 거절한다. 이름 변경 시 연결된 모든 강아지의 표시명 `owner`를 갱신한다. 연락처는 최대 100자이며 null이나 빈 문자열로 지운다. 메모는 최대 2,000자다. 두 항목을 생략하면 수정 시 기존 값을 유지한다.
- 직원의 `contact`는 숫자가 5자리 이상이면 `****` 뒤에 끝 네 자리만 표시하고 그 외에는 `****`로 가린다. 미등록은 null이다. 감사 조회에는 동작명 `owners`만 기록하고 재전송 비교용 Payload에는 요청 번호와 보호자 필드의 SHA-256 해시만 둔다. **공방 스냅샷과 백업에는 연락처 원문이 남는다.** 메모는 직원에게도 보이므로 연락처를 적지 않는다. 가상 데이터만 사용한다.

### 강아지 저장과 계량표

모든 역할이 기존 `POST /api/dogs`의 `dog`에 다음 선택 필드를 추가할 수 있다. v1 필드는 계속 보낸다. 아래에서 보호자 연결 외의 항목은 수정 시 생략하면 유지한다.

| 필드 | 값과 처리 |
|---|---|
| `ownerId` | 기존 보호자 ID를 선택하면 그 이름을 사용한다. ID 생략·null·빈 문자열이거나 기존 ID를 그대로 두고 `owner` 이름만 수정하면 이름으로 찾아 연결하고 없으면 생성한다. 해당 강아지의 연결만 바뀐다. |
| `birthDate`, `sex`, `neutered` | 한국 오늘까지의 YYYY-MM-DD, male / female / unknown, 중성화 여부 boolean. 각각 기본 null이다. |
| `targetWeight`, `activity` | 목표 체중 0.1~150kg(소수 셋째 자리까지), 활동량 low / normal / high. 각각 기본 null이다. |
| `allergies`, `preferred` | 등록된 재료 ID 배열이며 기본값은 빈 배열이다. 중복을 제거한다. `avoid`는 피해야 할 재료 전체이고 `allergies`는 그중 알레르기가 사유인 재료다. 저장할 때 두 목록의 합집합을 `avoid`로 쓴다. 주의 자체를 해제하려면 양쪽에서 제거한다. 선호는 경고를 해제하지 않는다. |
| `dietNote`, `medicalNote`, `feedingNote` | 식이 제한, 질환·병력, 급여량 메모. 각 최대 2,000자이며 기본값은 빈 문자열이다. |

- 기존 강아지의 `weight`가 바뀔 때마다 한국 저장일과 작업자로 v2 `WeightLog`를 한 건 추가한다. `source`는 `profile`이다. 신규 등록·같은 값·동일 요청 재전송은 추가하지 않는다. 상담 이력은 유지한다.
- 예약 저장 응답은 v1의 `{revision}`이다. 다시 조회한 `plan.sheets[].warnings`에는 일반 주의 재료명 또는 `알레르기 · 단호박`처럼 알레르기로 구분한 이름을 재료당 한 번만 표시한다. 질환·병력 메모가 있으면 `질환 메모 확인 필요`를 한 번 추가한다. 질환 적합성을 판정하지 않으며 배수·원가·소요량·재고 계산은 그대로다. 완료 계량표는 완료 당시 경고를 유지한다.

### 강아지별 이력

`GET /api/dogs/{id}/history`는 로그인한 모든 역할에 다음 네 배열을 반환한다. 미등록 강아지는 400이다. 조회 기간 제한은 없다.

| 배열 | 항목과 정렬 |
|---|---|
| `classes` | `{bookingId, date, time, status, completed, menus: [{recipeId, version, name, scale}]}` 예정·완료 수업을 날짜와 시간 내림차순으로 나열한다. 취소는 제외하고 예약에 고정된 버전의 이름을 쓴다. |
| `consultations` | `{bookingId, date, summary, summarySource, updatedAt}` 위 수업 순서로 상담이 있는 건만 제공한다. 정리 전 요약은 빈 문자열이다. |
| `weightLogs` | 해당 강아지의 v2 체중 이력을 날짜 내림차순으로 제공한다. 같은 날은 나중에 추가한 기록이 먼저다. |
| `recipeFrequency` | `{recipeId, name, count}` 완료 수업만 레시피 ID별로 버전을 합쳐 수업당 한 번 센다. 가장 최근 수업의 메뉴명을 쓰고 횟수 내림차순, 동률이면 ID 오름차순으로 정렬한다. |

`dotnet test -c Release --nologo`로 검증한다. `tests/ApiTests/ProfileTests.cs`에서 임시 SQLite 구버전 변환, 역할별 마스킹과 감사·재전송 기록, 한국 자정, 상담·체중 이력, 버전별 수업과 빈도, 경고와 계산 결과를 확인한다.

## 영양 분석 (계약 v9)

### 재료별 영양 정보

대표·관리자는 v1 `POST /api/ingredients` 요청의 `ingredient.nutrition`에 `{source, basis, per100g}`를 보낸다. 수정 시 이 필드를 생략하면 기존 값을 유지하고 null을 보내면 지운다. 이전 DB에서 필드가 없는 재료는 미등록(null)으로 유지한다. 새 공방에만 재료 8종의 **가상 예시**를 넣는다. 실제 영양 DB를 사용하지 않는다.

- `source`는 앞뒤 공백을 뺀 1~200자 출처다. `basis`는 생재료 `raw` 또는 조리된 재료 `cooked`다. 레시피에 넣을 때의 상태를 기록하며 두 상태 사이의 성분 변환은 하지 않는다.
- `per100g`에는 아래 9개 값을 모두 입력한다. 숫자는 0 이상이어야 한다. 일부 성분이 없으면 임의로 0을 채우지 말고 재료의 영양 정보를 미등록으로 둔다.

| 성분 필드 | 단위와 저장 조건 |
|---|---|
| `energyKcal` | 100g당 0~900kcal |
| `moistureG`, `proteinG`, `fatG`, `nfeG`, `fiberG`, `ashG` | 수분, 조단백, 조지방, 가용무질소물(NFE), 조섬유, 회분 순으로 g 단위이며 합계는 100g 이하다. |
| `calciumMg`, `phosphorusMg` | 칼슘과 인은 mg 단위이며 합계는 `ashG × 1000` 이하다. 회분과 별도로 중량에 더하지 않는다. |

### 분석 조회

직원을 포함한 모든 로그인 역할이 조회할 수 있다. 저장은 직원에게 403을 반환한다. 존재하지 않는 ID·버전, 필수값 누락과 잘못된 수치는 400이다. 두 경로 모두 체중으로 급여량이나 배수를 추천하지 않으며 RER을 제공하지 않는다.

| 경로 | 기준 |
|---|---|
| `GET /api/recipes/{id}/nutrition?version=1&scale=1.5&feed=50` | 지정한 버전이 필수다. 배수 `scale`의 기본값은 1이다. |
| `GET /api/bookings/{id}/nutrition?feed=50` | 예약에 고정한 메뉴별 버전과 배수를 사용한다. 같은 재료는 합치고 각 메뉴의 완성 중량을 합산한다. |

두 경로에서 `feed`는 선택한 완성품 중량(g)이다. 배수와 급여량은 0.001~100,000,000 범위에서 소수 셋째 자리까지 허용한다. 조회는 예약·재고·버전을 변경하지 않는다.

| 공통 응답 | 계산 근거 |
|---|---|
| `menus` | `{recipeId, version, name, scale, yield, inputGrams, cookedGrams}[]` 메뉴별 투입 순중량은 레시피 순중량 합 × 배수, 완성 예상 중량은 투입 순중량 × 조리 수율이다. |
| `ingredients` | `{ingredientId, name, rawGrams, inputGrams, nutrition}[]` 출처·기준 상태와 현재 등록된 재료 100g당 값을 함께 제공한다. |
| `rawGrams`, `rawTotal` | 손질 전 원재료 소요량 합과 성분 합계다. v3에 따라 재료별 순중량을 `1 − loss`로 나눈다. 완료 예약은 완료 계량표의 원재료량을 사용한다. 영양 정보는 완료 후에도 현재 값을 사용한다. |
| `inputGrams`, `total` | 손질 후 실제 투입 순중량 합과 성분 합계다. 두 합계 모두 재료별 100g당 성분 × 해당 중량 ÷ 100을 더한다. 손질 폐기분은 완성품 계산에서 제외한다. |
| `cookedGrams`, `per100g` | 메뉴별 완성 예상 중량 합과 완성품 100g당 성분이다. 수분 외에는 `total × 100 ÷ cookedGrams`로 계산한다. 조리 중 중량 변화는 수분 변화로 가정하여 완성 수분량을 완성 중량에서 건물 중량을 뺀 값으로 추정한다. 음수가 되면 환산 수분은 null이고 수율 확인 안내를 넣는다. |
| `feedGrams`, `perFeed` | 요청한 g과 해당 분량의 성분이다. 반올림 전 완성품 성분 합계 × 급여량 ÷ 완성 중량으로 계산한다. 생략하면 둘 다 null이다. |
| `proteinDmPercent`, `fatDmPercent` | 건물(DM) 중량은 투입 순중량에서 투입 수분량을 뺀 값이다. 조단백·조지방을 각각 건물 중량으로 나누고 100을 곱한다. 건물 중량이 0이면 null이다. |
| `calciumPhosphorusRatio` | 칼슘 mg ÷ 인 mg이다. 1.5는 1.5 대 1을 뜻하며 인이 0이면 null이다. |
| `coveragePercent`, `missingIngredients` | 전체 투입 순중량 중 영양 정보가 등록된 중량의 백분율과 누락 목록 `{ingredientId, name, inputGrams, weightPercent}[]`이다. 각 누락률도 전체 투입 순중량 기준이다. |
| `limitations` | 화면에 함께 표시할 문자열 배열이다. 항상 `조리 중 영양 손실 미반영`, `권장 식단 판정 아님`을 포함한다. 가상 예시를 사용하면 `가상 예시 값 포함`을 추가한다. |

정보가 일부 누락되면 등록된 재료만 합산하고 환산 분모에는 전체 완성 중량을 쓴다. 합계와 환산값이 과소 추정됨을 알리고 건물 기준 비율·칼슘과 인의 비율·환산 수분은 null로 둔다. 전부 누락되면 `rawTotal`, `total`, `per100g`, `perFeed` 모두 null이다.

C# decimal로 계산한다. 중량과 원본 성분값은 기존 정밀도(v3 원재료량 최대 소수 18자리)를 유지한다. 계산한 성분은 소수 셋째 자리, 비율과 백분율은 둘째 자리까지 마지막에 반올림한다. 중간값은 0에서 먼 쪽으로 처리한다. 일부만 등록된 커버리지는 0.01~99.99%로 표시해 전부 누락·전부 등록과 구별한다.

`dotnet test -c Release --nologo`로 검증한다. `tests/DomainTests/NutritionTests.cs`와 `tests/ApiTests/NutritionTests.cs`에서 임시 SQLite 호환, 권한과 입력 검증, 예약 버전 고정, 손질·수율, 급여량, 건물 기준과 칼슘·인 비율, 누락과 반올림을 재현한다.

## 운영 점검과 DB 이관 (계약 v10)

### 점검과 로그인

`GET /api/health`는 로그인 없이 호출한다. 기존 루프백·허용 사설 주소 검사 범위에서 기기 연결 쿠키도 요구하지 않는다. 응답 필드는 아래 네 개뿐이다. DB 쿼리 성공은 200, 실패는 503이다. 경로·연결 문자열·오류 상세·계정 정보는 응답하지 않는다.

| 필드 | 값 |
|---|---|
| `connected` | DB에 연결하고 `SELECT 1`을 실행할 수 있으면 true다. |
| `provider` | `SQLite` 또는 `PostgreSQL` |
| `version` | DB 엔진 버전 문자열이다. 연결 실패 시 null이다. |
| `mode` | `trial` 또는 `production` |

- 기존 체험 실행은 `trial`이며 v1 체험 계정을 유지한다. `ASPNETCORE_ENVIRONMENT=Production` 또는 `DOTNET_ENVIRONMENT=Production`에서는 `MUNGS_OWNER_PIN`, `MUNGS_STAFF_PIN`, `MUNGS_ADMIN_PIN`이 모두 필요하다. 서로 다른 6~32자리 ASCII 숫자 문자열이어야 하며 위반 시 DB 초기화 전에 시작을 거부한다.
- `POST /api/login`은 `{role, pin}`만 받는다. `role`은 owner / staff / admin, `pin`은 선행 0을 보존하는 문자열이다. 운영 화면은 사용자가 입력한 PIN을 전송한다. 서버가 역할별 PIN을 검사하고 성공 시 `{role, name}`과 세션 쿠키를 반환한다. 운영과 체험은 인증 스킴과 쿠키 이름을 분리한다. 운영 쿠키에는 Secure를 적용한다.
- 잘못된 계정·PIN은 401이다. 운영에서 같은 접속 IP가 최근 1분 안에 5회 실패하면 다섯 번째 실패부터 1분간 모든 역할의 추가 로그인을 429로 거부한다. 성공하면 해당 IP 실패 기록을 지운다. 서버 프로세스 재시작 시 초기화된다. 기존 IP별 분당 15회 요청 제한도 두 모드에 공통 적용한다. 단일 루프백 프록시를 거치는 경우 IP 제한을 공유한다.

### 공급자와 이관

- `ConnectionStrings__Postgres`가 비어 있으면 SQLite, 설정되면 Npgsql이다. 웹 시작 시 EF Core `EnsureCreated`를 사용한다. PostgreSQL DB 자체는 미리 준비한다. 새 테이블이 비어 있으면 최초 시드 리비전을 만든다. 기존 테이블을 변경하는 자동 마이그레이션은 없다.
- 두 공급자 모두 `WorkshopRevisions`의 직접 지정 정수 기본 키 `Revision`, nullable 고유 인덱스 `RequestId`, UTC 시각 `At`, `Actor`, `Action`, 원문 문자열 `Snapshot`과 재전송 비교용 `Payload`를 사용한다. 변경과 감사 정보는 같은 행에 저장한다. 서로 다른 동시 변경 중 한 건만 반영하며 충돌은 409다. 같은 요청 ID·기준 버전·작업자·동작·내용의 재전송은 기존 성공 버전을 반환한다. 감사 조회는 요청 ID가 있는 최신 100건이다.
- SQLite는 파일 기반 단일 쓰기와 기본 키·고유 키 오류 1555/2067을 사용한다. PostgreSQL은 동시 쓰기와 고유성 오류 23505를 사용한다. SQLite의 시각은 텍스트, PostgreSQL은 `timestamp with time zone`으로 마이크로초 정밀도까지 저장한다. 요청 ID는 앱에서 공백만 있는 값, 128자 초과와 널 문자를 거부한다. SQLite의 문자열 길이 제약과 PostgreSQL의 varchar(128) 차이를 보완한다.
- 웹 시작 전에 `dotnet Mungs.dll --migrate-to-postgres <원본 SQLite 파일>`을 실행한다. 원본은 읽기 전용 트랜잭션으로 열며, 대상의 현재 전용 스키마에 다른 테이블이나 기존 리비전이 있으면 거부한다. 테이블이 없으면 동일 EF 모델로 생성한다. 모든 리비전과 요청 이력을 재직렬화 없이 복사하고 원본·대상의 리비전 수, 전체 감사 수, 최신 리비전 번호, 최신 스냅샷 UTF-8 SHA-256을 출력·대조한 뒤 일치할 때만 대상 트랜잭션을 커밋한다. 실패 시 종료 코드는 1이다.
- PostgreSQL에서는 SQLite 자동 백업을 건너뛰고 경고를 기록한다. `automation.json`은 별도 파일이며 DB 이관 및 덤프에 포함되지 않는다. [배포 준비 초안](DEPLOYMENT.md)에 설정·백업·되돌리기와 검증 절차를 정리했다. `dotnet test -c Release --nologo`는 기본적으로 SQLite 이관과 공급자별 스키마 생성 SQL을 검증한다. 실제 PostgreSQL 통합 테스트는 `MUNGS_TEST_POSTGRES`가 있을 때만 로컬 테스트 DB에서 실행한다.

## 현장 사용성 개편 (계약 v11, 2026-12-19)

사용자 요구 1~9번을 반영한다. 외부 AI, 음성 인식, 알림과 실제 스토어 인증은 이번 범위에서 제외한다. 공통 변경 규칙(`revision`, `requestId`, 역할 헤더, 재전송)과 decimal·한국 날짜·g·원 단위를 유지한다. 이전 DB는 아래 기본값으로 읽고 다음 변경 때 함께 저장한다.

### 날짜 메모

- `workshop.dayNotes`는 `{id, date, text, actor, updatedAt}[]`다. 예약과 무관한 날짜별 중요 내용이다. `updatedAt`은 +09:00 시각이다.
- `POST /api/daynotes`는 세 역할 모두 `note: {id, date, text}`를 저장한다. 새 ID는 빈 문자열이다. `text`는 앞뒤 공백 제거 후 1~200자이며 같은 날짜에 최대 20건이다.
- `POST /api/daynotes/{id}/delete`는 공통 속성만 보낸다. 없는 ID는 400이다.
- 캘린더 칸에는 그 날의 취소되지 않은 예약(시각, 강아지, 보호자), 생산 기간, 날짜 메모를 표시한다. 별도 조회 API는 없다. `workshop` 전체 목록을 사용한다.

### 재료 분류

- `Ingredient.category`는 `meat`(육류·생선), `vegetable`(채소·과일), `grain`(곡물), `other`(기타) 중 하나다. 화면 표시 이름과 순서는 `web/src/categories.ts`를 따른다.
- `POST /api/ingredients`에서 생략하면 기존 값, 신규면 `other`다. 다른 값은 400이다.
- 분류가 없는 이전 데이터는 이름으로 추정한다. 닭·소·돼지·오리·양고기·연어·생선·고기·육·간·염통 → `meat`, 쌀·현미·귀리·보리·퀴노아·밥·오트 → `grain`, 그 외 알려진 채소·과일 이름 → `vegetable`, 나머지는 `other`다. 시드에도 명시한다.

### 기간별 장보기와 재고 예측

- 서버 변경은 없다. 기존 `GET /api/state?from&to`의 `plan.needs`를 사용한다.
- 기본 기간은 장보기 오늘~+2일, 재고 관리 오늘~+5일이다. 메뉴로 들어올 때 기본값으로 바꾸고 화면 안에서는 사용자가 바꾼 기간을 유지한다.
- 재고 상태는 재료별로 다음 순서로 판정한다. 화면 공통 함수로 계산하고 단위 테스트를 둔다.
  - 부족: `stock < required`. 지금 보유량만으로 기간 소요량이 모자란다.
  - 부족 예상: `stock + incoming < required + safety`
  - 여유: 그 외

### 판매 제품과 생산 기간

- `SalesProduct`에 `recipeId`(string|null)와 `unitsPerBatch`(1배당 생산 개수, 1~100000 정수|null)를 추가한다.
  - `POST /api/products`의 새 형식은 `product: {id, name, price, recipeId, unitsPerBatch, active}`다. 레시피는 최신 버전을 쓴다. `menus`를 보내지 않으면 기존 `menus`를 보존한다.
  - 이전 제품의 메뉴가 하나이면 `recipeId`를 그 레시피로 정한다. `unitsPerBatch`는 `max(1, floor(1/scale))`로 정한다. 메뉴가 여러 개면 null로 두고 화면에서 다시 지정하게 한다.
- `workshop.productionRuns`는 생산 기간 목록이다. `ProductionRun = {id, name, startDate, endDate, status, items, note, completion, completedAt}`.
  - `status`는 planned, completed, cancelled다. `completion`은 완료 계량표(Sheet)이고 직원에게는 원가 0이다.
  - `items[]`는 `{productId, recipeId, version, unitsPerBatch, targetQuantity, scale, expectedQuantity, producedQuantity}`다.
  - `expectedQuantity = floor(scale × unitsPerBatch)`이며 서버가 계산한다. `producedQuantity`는 완료 전 null이다.
- `POST /api/production/runs`는 세 역할이 `run: {id, name, startDate, endDate, note, items: [{productId, targetQuantity, scale}]}`를 저장한다. 검증 규칙은 다음과 같다.
  - `startDate ≤ endDate`, 기간은 최대 14일이다.
  - 항목은 1~10개이며 제품이 중복될 수 없다. 레시피와 1배당 개수가 지정된 활성 제품만 쓸 수 있다.
  - `targetQuantity`는 1~100000 정수, `scale`은 0.001~10000이다.
  - `name`은 1~60자이며 생략하면 `M월 생산`이다.
  - 신규 항목은 제품의 현재 레시피 최신 버전과 1배당 개수를 고정한다. 예정 상태에서 같은 제품을 다시 저장하면 고정값을 유지한다.
- `POST /api/production/runs/{id}/cancel`은 예정 상태에서만 가능하다.
- `POST /api/production/runs/{id}/complete`는 선택 필드 `items: [{productId, producedQuantity}]`를 받으며 생략하면 예상 개수를 쓴다.
  - 한 트랜잭션에서 원재료를 한 번만 차감하고, 이동 이력과 제품별 완제품 기록(`FinishedLot`, 생산일은 `endDate`)을 남긴다.
  - 완료한 기간은 다시 완료할 수 없다.
- 소요량: 예정 생산 기간이 조회 범위와 겹치면(`startDate ≤ to` 그리고 `endDate ≥ from`) `plan.sheets`(sheet id = run id)와 `needs.production`에 포함한다. `reserved`에도 포함한다. `earlier`는 `endDate < from`인 예정 기간을 앞선 일정으로 센다. 기존 `batches`도 그대로 계산한다.
- `GET /api/production/preview?runId=&startDate=&items=제품ID:목표:배수,...`는 세 역할이 조회한다.
  - `runId`가 있으면 저장된 고정값을 쓰고, `items`가 있으면 저장 전 미리보기다.
  - 응답 필드:
    - `items[]`는 `{productId, recipeId, version, unitsPerBatch, targetQuantity, scale, expectedQuantity, surplus, exactScale, suggestions:[{scale, quantity}]}`다.
    - `sheet`는 `{parts, rawParts, cost}`다.
    - `needs[]`는 `{ingredientId, category, required, stock, incoming, reservedBefore, shortage}`다.
    - `cost`와 `amount`가 있다.
  - `exactScale = target ÷ unitsPerBatch`다. `suggestions`는 0.5배 단위 내림·올림과 정수 배 올림 중 서로 다른 값이며 0보다 크다.
  - `reservedBefore`는 오늘부터 `startDate` 전날까지 예정된 수업·생산 소요량이다. `shortage = max(0, required + reservedBefore + safety − stock − incoming)`이다. `amount`는 부족분 기준 구매 예상액이다.
  - 직원에게는 `cost`와 `amount`가 0이다.
- `GET /api/production/monthly`와 월간 리포트는 생산 기간을 `startDate`의 월로 집계한다. 생산 기간과 기존 생산 일정을 함께 계산한다.
- 새 DB 시드는 기존 batch 예시 대신 다음 주 3일간의 생산 기간 1건을 만든다. 기존 DB의 batches는 유지한다.

### 상담 녹음

녹음 파일은 DB 스냅샷에 넣지 않는다. `{MUNGS_DATA_DIR}/recordings/{bookingId}/{recordingId}.{ext}`와 같은 폴더의 메타 JSON에 저장한다. 데이터 폴더는 Git에서 제외된다. 백업 대상이 아니므로 한계로 기록한다.

| 경로 | 처리 |
|---|---|
| POST /api/recordings | 세 역할이 JSON `{bookingId, contentType}`을 보낸다. 형식은 `audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav` 계열만 허용한다. 응답은 `{id}`다. 취소된 예약은 400이다. |
| POST /api/recordings/{id}/chunk?seq=N | 본문은 오디오 바이트이고 Content-Type은 시작 시 형식이다. 한 조각은 최대 10MB, 녹음 하나는 최대 500MB다. `seq`는 0부터 순서대로 받는다. 이미 받은 `seq`는 바이트 길이가 같으면 성공으로 응답하고 다시 붙이지 않는다. 건너뛴 순서는 409다. |
| POST /api/recordings/{id}/finish | JSON `{durationSeconds}`를 보낸다. 상태를 `done`으로 바꾼다. |
| POST /api/recordings/upload?bookingId= | 녹음 앱으로 만든 파일을 한 번에 올린다. 최대 500MB다. |
| GET /api/recordings?bookingId= | `{id, bookingId, contentType, bytes, durationSeconds, status, actor, createdAt, updatedAt}[]`를 최신 순으로 반환한다. |
| GET /api/recordings/{id}/file | 범위 요청을 지원하는 재생·다운로드다. |
| POST /api/recordings/{id}/delete | 대표·관리자만 JSON 공통 속성으로 삭제한다. |

오디오 본문 경로에만 JSON 형식 검사를 면제하고 요청 크기 한도를 따로 둔다. Origin 검사와 인증은 유지한다. 녹음 API는 `revision`을 올리지 않는다. 마이크는 HTTPS 또는 localhost에서만 열린다. 그 밖의 주소에서는 화면에서 파일 올리기를 안내한다.

### 스마트스토어 주문 조회 전용

- `Commerce:ReadOnly`(기본 true)이면 `/api/commerce/orders/{id}/confirm`, `/invoice`, `/api/mock/orders/{id}/ship`은 400 "주문 처리는 스마트스토어에서 진행해 주세요."를 반환한다. 테스트는 설정으로 끌 수 있다.
- `CommerceOrder`에 선택 필드 `orderedAt`, `ordererName`, `ordererPhone`, `shippingRegion`, `amount`를 추가한다. 가상 주문에는 가상 값만 넣는다.
  - 전화번호는 저장할 때부터 `010-****-1234` 형태다. 지역은 시·구까지만 쓴다.
  - 직원 응답은 이름을 가운데 가림(`김*지`)으로 보내고 전화번호는 null이다. 금액은 0이다.
- 화면은 `workshop.commerceOrders`로 단계별 개수, 목록, 상세를 보여 준다. 처리 버튼은 없다. 스토어·캘린더 연동 화면은 메뉴에서 숨긴다. 실제 네이버 커머스API 연결은 사용자의 애플리케이션 등록과 승인 후 진행한다.

### 숨김

LOT·소비기한 메뉴, 완제품 LOT 목록, 생산 완료 시 소비기한 입력, `expiry` 알림은 화면에서 숨긴다. 서버 데이터와 API는 유지한다.

## 보호자 분리·병합과 수익·정산 (계약 v12, 2026-12-19)

### 보호자 분리·병합

대표·관리자만 쓴다. 감사 이력에는 v8과 같이 연락처 원문 대신 해시를 남긴다.

| 경로 | 처리 |
|---|---|
| POST /api/owners/{id}/split | `{dogIds, owner: {name, contact, note}}`. 지정한 강아지를 새 보호자로 옮긴다. `dogIds`는 1개 이상이고 모두 해당 보호자의 강아지여야 한다. 원래 보호자에게 1마리 이상 남아야 한다(모두 옮기려면 보호자 수정). 새 보호자 검증은 v8 저장 규칙과 같다. |
| POST /api/owners/{id}/merge | `{targetId}`. 원래 보호자의 모든 강아지를 대상 보호자로 옮기고 원래 보호자를 삭제한다. 자기 자신과는 병합할 수 없다. |

동명이인 허용: 보호자 저장·분리에서 같은 이름의 다른 보호자가 있으면, 이번 보호자에 연락처가 있고 같은 이름의 모든 보호자 연락처와 달라야 저장한다(숫자만 비교). 아니면 400 "같은 이름의 보호자가 있어요. 구분할 연락처를 입력해 주세요."를 반환한다. 이름만으로 보호자를 찾는 이전 강아지 저장 경로는 같은 이름 중 먼저 등록된 보호자를 쓴다. 옮긴 강아지의 `owner` 표시 이름은 새 보호자 이름으로 바뀐다. 예약·상담·체중 기록은 강아지 ID로 연결돼 그대로 유지된다.

### 수업료

- `Booking.price`(원 정수, 0~1천만, null 허용)를 추가한다. 이전 예약은 null이다.
- `Workshop.defaultClassPrice`(기본 0)를 `POST /api/settings` `{defaultClassPrice}`로 대표·관리자가 저장한다.
- 예약 저장 시 `price`를 생략하면 기존 값을 유지하고, 신규면 기본 수업료를 쓴다.
- 직원 응답에서는 `price`와 `defaultClassPrice`가 0이다. 직원이 예약을 수정할 때 보낸 `price`는 무시하고 기존 값을 유지한다.

### 기간 정산

`GET /api/reports/settlement?from&to`는 대표·관리자만 조회한다(최대 366일). 응답 구조는 다음과 같다.

```
{from, to,
 classes: {count, priced, revenue, materialCost, profit},
 products: [{productId, name, orders, quantity, revenue, unitMaterialCost, materialCost, profit, margin}],
 store: {orders, revenue, cancelledAmount, returnedAmount},
 purchases: {receipts, receiptTotal},
 revenue, materialCost, grossProfit, margin, limitations}
```

- 수업: 기간 안의 완료 예약이다. `priced`는 가격이 있는 건수, `revenue`는 가격 합이다. 재료비는 완료 계량표 원가다.
- 제품: 스토어 주문의 `orderedAt`(없으면 `changedAt`)이 기간 안인 주문이다. 취소·반품완료는 매출에서 빼고 각각 `cancelledAmount`, `returnedAmount`로 집계한다. 금액은 `amount`, 없으면 판매가 × 수량이다.
- `unitMaterialCost`는 해당 제품의 완료 생산 기간 원가를 실제 생산 개수로 나눈 가중 평균이다. 주문 시점 이전 최근 완료분을 쓰며, 없으면 null로 두고 `limitations`에 적는다.
- `purchases`는 기간 안에 확정한 영수증 실지출이다. 영수증 미리보기·확정에 선택 필드 `shippingFee`(원 정수, 0~1천만, 기본 0)를 추가하고 품목 합계와 더한다. 기존 영수증은 품목 합계만 집계하고, 구매 계획의 예상 배송비는 넣지 않는다. 현금 흐름 참고용이며 이익 계산에는 넣지 않는다.
- `grossProfit = revenue − materialCost`다. `margin`은 소수 둘째 자리 퍼센트이고 매출이 0이면 0이다.
- 인건비, 포장비, 수수료, 배송비 수입은 미반영이며 `limitations`에 항상 적는다.

## 알림과 휴대폰 HTTPS 접속 (계약 v13, 2026-12-19)

요구 10번 중 AI 없이 동작하는 알림을 먼저 만든다. 앱 안 알림함과 웹 푸시를 함께 쓴다. 휴대폰 웹 푸시는 HTTPS에서만 동작하므로 Tailscale HTTPS(사용자 기기만 접속 가능한 사설망)로 접속하는 경로를 함께 지원한다. 외부 공개(Funnel 등)는 하지 않는다.

### 알림 규칙

알림은 공방 스냅샷이 아니라 데이터 폴더의 별도 파일에 저장하며 `revision`을 올리지 않는다. 기존 자동 업무 주기에서 한국 시각을 검사한다. 긴급 정지 중에는 생성·발송하지 않는다. 같은 규칙·날짜·대상은 한 번만 만든다. 서버가 예정 시각에 꺼져 있었으면 시작 후 당일 마감 전까지 한 번 보낸다(수업 확인은 23:59, 아침 알림은 12:00 마감).

| 규칙(kind) | 기본 시각 | 조건과 내용 | 기본 수신 |
|---|---|---|---|
| `classCheck` | 22:00 | 오늘 예약 중 `planned`가 남아 있으면 "오늘 수업 완료 확인 · 미완료 N건"을 보낸다. 본문에는 시각·강아지 이름을 최대 5건 넣는다. 수업이 없거나 모두 완료·취소면 보내지 않는다. 화면은 `bookings`다. | owner |
| `stockForecast` | 08:00 | 오늘부터 `days`일 뒤까지(기본 5) v11 기준으로 부족·부족 예상 재료가 있으면 "재고 부족 예상 · 부족 N종, 부족 예상 M종"을 보낸다. 재료 이름은 최대 5개다. 화면은 `stock`이다. 예약·생산·재고 변경 뒤 같은 날 새로 부족해진 재료가 생기면 10분 묶음으로 "재고 부족 추가 · 재료명" 알림을 보낸다. | owner, staff |
| `productionPrep` | 08:00 | 예정 생산 기간 시작이 `daysBefore`일 뒤(기본 3)이면 v11 preview 기준 부족 재료를 알린다. 부족이 없으면 "생산 준비 확인 · 재료 충분"을 보낸다. 화면은 `production`, 관련 ID는 생산 기간 ID다. | owner |

- 알림은 `{id, kind, title, body, screen, relatedId, createdAt, read}`이며 역할별로 읽음 여부를 기록한다. 60일이 지나면 정리한다.
- 직원에게 보내는 본문에는 금액을 넣지 않는다.

### API

| 경로 | 처리 |
|---|---|
| GET /api/notifications?limit=50 | 현재 역할이 받은 알림을 최신 순으로 `{items, unread}` 형태로 반환한다. |
| POST /api/notifications/read | `{ids}` 또는 `{all: true}`를 받아 현재 역할 기준으로 읽음 처리한다. JSON 형식과 Origin 검사를 따르고 `revision`은 필요 없다. |
| GET /api/notifications/settings, POST 같은 경로 | 대표·관리자 전용이며 직원은 403이다. 형식은 `{classCheck: {enabled, time, roles}, stockForecast: {enabled, time, days, roles}, productionPrep: {enabled, time, daysBefore, roles}}`다. `time`은 HH:mm, `days`는 1~14, `daysBefore`는 1~14, `roles`는 owner/staff/admin 중 1개 이상이다. |
| GET /api/push/key | VAPID 공개 키 `{publicKey}`를 반환한다. 키 쌍은 첫 실행 때 데이터 폴더에 만들고 커밋하지 않는다. |
| POST /api/push/subscribe | `{subscription: {endpoint, keys: {p256dh, auth}}, device}`를 받아 현재 역할로 등록한다. `endpoint`는 https URL만 허용하며, 같은 endpoint를 다시 보내면 갱신한다. `device`는 1~40자다. |
| POST /api/push/unsubscribe | `{endpoint}`를 받아 등록을 해제한다. |
| POST /api/push/test | 현재 역할의 등록 기기로 시험 알림을 보낸다. 결과는 `{sent, failed}`다. |

- 푸시 내용은 `{id, title, body, screen, relatedId}`다. RFC 8291(aes128gcm)로 암호화하고 VAPID로 서명하며 TTL은 12시간이다.
- 푸시 서비스가 404나 410을 반환하면 그 구독을 지운다.
- VAPID `sub`는 `MUNGS_PUSH_SUBJECT`를 쓰고, 없으면 `mailto:mungs@localhost`를 쓴다. 사용자 개인 이메일은 쓰지 않는다.
- 발송은 `IPushSender`로 감싼다. 테스트는 모의 발송기를 쓴다. 실제 발송은 브라우저 푸시 서비스(FCM, Apple 등)로의 HTTPS 호출뿐이다.

### Tailscale HTTPS 접속

- `MUNGS_TAILNET_HOST`(예: `desktop-xxx.tailxxxx.ts.net`)를 설정하면, 원격 주소가 루프백이고 Host가 이 값과 같은 요청을 `tailscale serve`가 전달한 사설망 요청으로 본다.
  - 이 요청은 QR 기기 연결 없이 허용하되 로그인 PIN은 그대로 요구한다. `/phone`은 계속 PC에서만 열린다.
  - 이 요청의 Origin 검사는 `https://{host}`를 같은 출처로 인정한다.
  - Funnel(외부 공개)은 쓰지 않는다.
- `scripts/serve.mjs`는 `tailscale status --json`의 Self.DNSName을 `MUNGS_TAILNET_HOST`로 넘긴다. `tailscale serve` 설정이 있으면 시작 안내에 휴대폰 HTTPS 주소를 출력한다.
- 화면 쪽 작업은 다음과 같다.
  - 헤더 알림 종과 읽지 않은 개수, 알림함, 규칙 설정을 둔다.
  - '이 기기에서 알림 받기'로 권한 요청과 구독을 하고, 시험 알림을 보낼 수 있게 한다.
  - 서비스 워커는 push와 notificationclick을 처리하고, 클릭하면 `/?screen=` 주소를 연다.
  - 아이폰은 iOS 16.4 이상에서 홈 화면에 추가한 앱으로만 받을 수 있다는 안내를 둔다.
