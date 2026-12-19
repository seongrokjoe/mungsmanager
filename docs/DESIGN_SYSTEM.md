# 장부(Ledger) 디자인 시스템 — 실제 앱 적용 계약 (2026-12-19)

대표가 시안 C1 장부를 골랐다. 기준 시안: `web/public/concepts/c1/` (style.css 맨 위 토큰, app.js 화면 구성). 기능, 로직, 데이터, API, 라우팅 동작은 바꾸지 않는다. 바뀌는 것은 화면 구조(마크업·클래스)와 스타일뿐이다.

## 대표 결정 (2026-12-19)

1. 시안 1번 장부를 전체 화면에 적용한다.
2. 메뉴는 묶음·하위 메뉴 없이 현재 앱 메뉴를 한 단계로 둔다(`navigation` 순서·이름 유지). 수업 진행은 별도 강조 진입점.
3. 휴대폰 하단 막대는 **두 칸만**: `홈`과 `메뉴`. 메뉴를 누르면 전체 메뉴(역할별로 보이는 모든 메뉴 + 수업 진행 + 계정·로그아웃)가 한 화면에 다 보인다.
4. 캘린더는 휴대폰에서도 **월 달력 칸 안에 강아지 이름과 보호자 이름이 보이게** 한다(점이나 건수로 대신하지 않는다). 보통 하루 1건이므로 칸 안 두 줄(강아지 / 보호자)이 기본. 날짜 메모가 있으면 칸 안에 표시한다.

## 토큰 (web/src/styles.css `:root`, 담당 Antigravity B)

기존 변수 이름(`--paper`, `--ink`, `--muted`, `--line`, `--pine`, `--mint`, `--peach`, `--clay`, `--surface`, `--warn`, `--radius-*` 등)은 다른 모듈이 쓰고 있으므로 **이름은 유지하고 값을 장부 값으로 바꾼다.** 새 토큰을 추가한다.

| 역할 | 새 토큰 | 값 | 기존 이름 매핑 |
|---|---|---|---|
| 종이(바탕) | `--paper` | #F4F1EA | `--paper`, `--surface`는 #F8F6F0 정도의 옅은 종이 |
| 짙은 종이 | `--paper-deep` | #EAE5D9 | `--surface-subtle`, `--surface-hover` |
| 먹(본문) | `--ink` | #1F1D1A | `--ink` |
| 먹 보조 | `--ink-secondary` | #3E3A33 | `--ink-secondary` |
| 먹 흐림 | `--ink-muted` | #5C564D | `--muted`, `--muted-faint` |
| 괘선 | `--rule` | #CFC8B8 | `--line`, `--line-strong`은 #B9B09D |
| 옅은 괘선 | `--rule-light` | #E2DCD0 | |
| 주홍(강조·부족·위험, 한 가지) | `--vermilion` | #B3261E | `--clay`, `--danger-*`, `--focus-ring` |
| 녹청(완료·주 버튼 대안) | `--verdigris` | #2F5D50 | `--pine`, `--mint`(옅은 #E4EEEB) |
| 호박(부족 예상) | `--amber` | #8C5A12 | `--warn`, `--peach`(옅은 #F4EBDD) |
| 형광펜(저장 직후) | `--highlight` | #F6E694 | |
| 그림자 | — | 없음 | `--shadow`, `--shadow-lg`는 `none` 또는 모달만 아주 옅게 |
| 모서리 | `--radius` | 0 | `--radius-sm/md/lg` 모두 0~2px |

- 글꼴: 제목 `--font-serif: 'Noto Serif KR','AppleMyungjo','Batang','Gungsuh',Georgia,serif`(굵게), 본문 Pretendard 15px(휴대폰 15px), 숫자 `tabular-nums` 오른쪽 정렬.
- 글자 단계: 11.5 / 13 / 15 / 18 / 22 / 34(화면 제목, 휴대폰 26).
- 간격: 4·8·12·16·24·36. 표 행 높이 36px(휴대폰 2줄 행).
- 피할 것: 카드 상자, 그림자, 8px 넘는 라운드, 그라데이션, 장식 배지. 구역은 가로 괘선과 화면 제목 아래 이중선으로 나눈다.

## 구성 요소 (styles.css·list.css·ui.tsx, 담당 Antigravity B)

- 버튼: 모서리 0, 1px 먹 테두리. 주 버튼만 먹 채움(흰 글자). 위험은 주홍 테두리·글자. 글자 버튼은 밑줄. 높이 PC 36px, 휴대폰 44px 이상.
- 입력: 밑줄형(아래 1px 괘선, 포커스 시 2px 먹), 오류는 주홍 밑줄 + 아래 문구. 숫자 g·원 입력은 오른쪽 정렬, 단위 표시.
- 표: 세로선 없음, 머리는 11.5px 자간 넓게 + 아래 1px 먹선, 행 구분 옅은 괘선, 합계 행 위 이중선. 휴대폰은 2줄 행(이름 / 숫자들).
- 상태: 색 점 + 글자(부족=주홍, 부족 예상=호박, 여유·완료=녹청). 배지 상자 쓰지 않는다.
- 모달·시트: 종이 바탕, 위 이중선, 모서리 0. 휴대폰은 아래에서 올라오는 전체 폭 시트.
- 토스트: 먹 바탕 흰 글자 한 줄, 모서리 0.
- 저장 직후 바뀐 행은 형광펜 배경이 0.8초 동안 사라지는 표시(prefers-reduced-motion이면 없음).
- 기존 `.card`, `.pill`, `.btn`, `.icon-btn`, `.stack`, `.row`, `.between` 클래스는 이름을 유지하고 장부 모양으로 바꾼다(다른 화면이 한꺼번에 따라오게).

## 화면 틀 (main.tsx·shell.css, 담당 Antigravity A)

- PC(>= 900px): 맨 위 마스트헤드(왼쪽 `Mungs Manager` 명조 로고, 가운데 오늘 날짜 전체 표기·역할, 오른쪽 알림·새로고침·계정·**수업 진행** 주홍 링크). 아래 왼쪽 186px 장부 색인 메뉴(아이콘 없음, 가로 괘선, 현재 위치 굵게 + 왼쪽 주홍 막대, 알림 개수는 주홍 숫자). 본문 최대 1260px.
- 화면 제목: 명조 34px + 아래 이중선. "예약 등록" 같은 화면 주 동작은 제목 오른쪽.
- 휴대폰(< 900px): 위는 한 줄 머리(화면 제목 명조, 오른쪽 알림·수업 진행). 하단 고정 막대 2칸 `홈 | 메뉴`(높이 56px + safe-area). 메뉴는 전체 화면 장부 색인(역할별 메뉴 전부, 수업 진행, 내 계정·휴대폰 연결·로그아웃). 기존 `more` 페이지를 이 전체 메뉴로 바꾼다.
- 아이콘: 메뉴에는 쓰지 않는다. 동작 버튼(알림, 새로고침, 닫기 등)에만 lucide를 작게(16~18px) 쓴다.

## 캘린더 (Bookings.tsx·calendar.css, 담당 Antigravity A)

- PC: 월 격자. 칸마다 날짜, 예약 줄 `시간 강아지(보호자)`(줄바꿈 허용, 말줄임 금지), 생산 기간은 칸 위 주홍 줄 + 이름, 날짜 메모 글자. 날짜를 누르면 아래에 그날 상세와 메모 입력.
- 휴대폰: **월 격자 유지**, 칸 안에 예약 1건이면 두 줄 `강아지` / `보호자`(작은 글자 11~12px, 줄바꿈 허용·말줄임 금지). 2건 이상이면 첫 건 + `외 N`. 메모가 있으면 칸 아래쪽에 메모 표시(한 줄, 칸 폭에서 줄바꿈 허용) — 공간이 부족하면 칸 높이를 늘린다(가로 넘침 금지). 생산 기간은 칸 위 주홍 줄. 날짜를 누르면 아래에 그날 전체 목록(시간·강아지(보호자)·메뉴·상태·수업 진행)과 메모 입력. 기본 선택은 오늘.
- 390px에서 7칸 = 칸당 약 52px. 칸 안 글자가 2~3글자로 잘리지 않도록 이름은 줄바꿈으로 전부 보이게 하고, 칸 높이는 내용에 맞춰 자란다.

## 파일 담당

| 작업자 | 파일 |
|---|---|
| Antigravity B | styles.css(토큰·기본), list.css, ui.tsx, Planning(수업 준비·장보기), PurchaseQueue, Management(재고·레시피·고객·변경 이력 등) + management.css·inventory.css, DogProfile + dogProfile.css, Tasks + tasks.css, AlertsPanel |
| Antigravity A | main.tsx, shell.css, Bookings(홈·캘린더·예약·예약 등록) + calendar.css, Consult + consult.css, Production + production.css, Orders + orders.css, Settlement + settlement.css, Notifications + notifications.css, public/sw.js 오프라인 안내 화면 색 |
| Codex | Catalog + catalog.css, Nutrition + nutrition.css, Reports + reports.css, Install, Assistant, Login + login.css, Integrations(숨김이지만 색만 맞춤) + integrations.css |
| Claude | 이 문서, 통합 확인, 병합, docs |

- 순서: Antigravity B가 **토큰·기본 구성 요소를 먼저** 커밋해 merge_ready(1차)로 보고한다. 총괄이 바로 병합하면 다른 작업자는 main을 병합해 이어 간다. 그 전에도 화면 구조 작업은 토큰 이름만 써서 시작할 수 있다.
- 다른 작업자 파일을 고쳐야 하면 직접 고치지 말고 총괄에게 question으로 요청한다.
- 색·크기 값을 화면 css에 직접 쓰지 말고 토큰을 쓴다.

## 완료 기준

1. `npx tsc --noEmit` 0 오류, `npx vitest run` 전부 통과, `npx vite build` 성공.
2. 1440×900, 1280×800, 390×844에서 담당 화면 전부: 가로 넘침 0, 콘솔 오류 0, 글자 잘림(말줄임으로 이름이 안 보이는 것) 0.
3. 대표·직원 계정 모두 확인(직원은 대표 전용 메뉴·금액 숨김이 기존 그대로).
4. 기존 기능 동작 회귀 없음(저장, 기간 변경, 수업 진행 녹음 버튼, 알림 등).
5. 확인용 서버는 5190 이상 포트, 5188 체험 서버는 건드리지 않는다. 스크린숏은 저장소 밖.
