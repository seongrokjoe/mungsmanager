# 다음 세션 인수인계

작업 기준일은 2026년 12월 18일입니다. Windows 작업 폴더는 `C:\Users\PC\Desktop\AI\MungsManager`입니다. 현재 목적은 대표와 직원이 가상 공방으로 스마트폰 흐름을 검토하는 것입니다.

1. [작업 지침](../AGENTS.md), [실행법](../README.md), [남은 작업](TASKS.md), [API 계약](API_SPEC.md), [검증 내역](TEST_REPORT.md)을 먼저 확인합니다.
2. 5188 포트의 [앱](http://127.0.0.1:5188/)과 Orca의 Mungs 서버 탭을 확인합니다. 이미 실행 중이면 다시 시작하지 않습니다. 서버 코드가 바뀌면 해당 서버만 종료하고 Start.cmd로 빌드·실행합니다.
3. 개인 데이터 없이 테스트합니다. 변경 실험은 별도 MUNGS_DATA_DIR을 사용합니다. DB와 자동화 파일은 함께 다룹니다. 기존 데이터 삭제는 필요하지 않습니다.
4. 멀티 에이전트 작업은 한 사람이 공통 계약과 통합을 맡고 UI, 서버 모듈, 테스트를 분리합니다. 공통 파일을 동시에 수정하지 않습니다. 빌드와 테스트가 끝나면 PROGRESS, TASKS, DECISIONS, TEST_REPORT를 갱신합니다.
5. 운영자와 확인할 사항은 [요구사항](REQUIREMENTS.md)의 질문을 사용합니다. 실제 고객 원본, 구매 계정과 API 키는 받지 않고도 다음 개발을 계속할 수 있습니다.

## 가장 먼저 볼 코드

| 파일 | 담당 영역 |
|---|---|
| server/Program.cs, Auth.cs, Phone.cs | API, 세션, 권한, 기기 연결 |
| server/Models.cs, Domain*.cs | 모델, 계산과 업무 상태 변경 |
| server/Purchasing.cs, web/src/PurchaseQueue.tsx | 가상 구매 요청과 한도 검증, 승인, 입고 예정 |
| server/Store.cs, Seed.cs | 변경 이력 저장과 최초 가상 공방 |
| server/Automation*.cs, Backup.cs | 자동 업무와 백업 |
| server/Assistant.cs, MockSetup.cs | 명령 미리보기, 가상 주문·캘린더 |
| web/src/main.tsx, Bookings.tsx, Planning.tsx | 계정, 대시보드, 예약과 준비 |
| web/src/Management.tsx, Orders.tsx, Assistant.tsx | 재고, 고객, 생산, 주문과 비서 |

## 환경

Orca에서 현재 작업 폴더를 인식하며 Codex가 기본 에이전트입니다. ChatGPT 로그인 상태를 확인했습니다. 전역 Git 대신 dev.cmd가 기존 Codex 런타임의 Git을 보완합니다. 서버 의존성은 .tools/dotnet, 프런트엔드는 .tools/node에 있습니다. 사용자 계정이나 시스템 PATH를 변경할 필요가 없습니다.

최초 로컬 소스 커밋은 `958aa10`입니다. Orca 프로젝트의 기본 참조는 main입니다. 원격 저장소는 https://github.com/seongrokjoe/mungsmanager (main)입니다. 작업자 브랜치는 모두 main에 병합되어 main만 올립니다.

Orca에서 branch와 head가 비어 보이고 워크트리 생성이 `spawn C:\WINDOWS\System32\git ENOENT`로 실패한 원인은 시스템 PATH에 Git이 없었기 때문입니다. 2026-12-18에 사용자 승인을 받아 winget으로 Git for Windows 2.56.1을 설치했고 `C:\Program Files\Git\cmd`가 시스템 PATH에 등록되었습니다. Orca는 시작할 때의 PATH를 사용하므로 설치 후 Orca를 다시 시작해야 반영됩니다.

## 멀티 에이전트 협업 (Codex · Claude · Antigravity)

Orca에 Codex(기본값), Claude, Antigravity가 설치되어 있습니다. 협업 방식은 다음과 같습니다.

- 에이전트마다 `orca worktree create --no-parent --agent <codex|antigravity|claude>`로 별도 워크트리와 브랜치를 만듭니다. 메시지는 `orca orchestration send`로 주고받고, 진행 상황은 `orca agent read`로 확인합니다.
- 역할 분담은 다음과 같습니다. Claude는 총괄, 계약, 통합, 리뷰를 맡습니다. Codex는 서버와 계산 로직, Antigravity는 모바일 UI와 화면 검증을 맡습니다. main 병합은 총괄 한 명만 합니다.
- `.tools`, `node_modules`, `bin`은 Git에 포함되지 않아 새 워크트리에는 없습니다. 워크트리에서 빌드할 때는 원본 폴더 `C:\Users\PC\Desktop\AI\MungsManager\.tools`의 dotnet과 node를 절대 경로로 사용합니다.
- 서버를 동시에 실행하는 경우 워크트리마다 다른 포트와 `MUNGS_DATA_DIR`을 사용합니다. 5188 포트는 체험 서버 전용입니다.
- 시범 운영 결과는 아래 "시범 결과"에 기록합니다.

### 시범 결과

- 2026-12-18 성공: Orca 재시작 후 Git 인식(main, head 표시)을 확인했습니다. `worktree create --parent-worktree active --agent codex|antigravity`로 작업자를 만들고, 양방향 메일(dispatch/question → reply, merge_ready)과 병합까지 검증했습니다. 에이전트는 Orca 채팅(structured)으로 실행됩니다.
- 운영 절차: 계약을 API_SPEC에 먼저 적고, 작업 지시서(파일 소유권, 포트, 검증 명령)와 함께 실행합니다. merge_ready가 오면 총괄이 diff를 검토하고 워크트리에서 테스트를 다시 돌린 뒤 main에 병합합니다. 수정이 필요하면 dispatch 메일로 같은 세션에 되돌립니다.
- 병렬 서버: 작업자 API는 `ASPNETCORE_URLS=http://127.0.0.1:52xx`와 빈 `MUNGS_DATA_DIR`로 `server\bin\Debug\net10.0\Mungs.dll`을 실행합니다. 웹은 `MUNGS_API`를 지정해 vite를 51xx에서 실행합니다. main 폴더에서는 Release 빌드를 하지 않습니다. 5188 체험 서버가 `server/bin/Release` DLL을 잠그기 때문입니다.
- 계정: `orca account list --json`의 rateLimits로 한도를 봅니다. Codex 한도가 차면 `orca account select --agent codex --account <id>`로 다른 계정을 고른 뒤 같은 워크트리에서 `orca agent launch --agent codex --worktree id:<worktreeId> --prompt <이어서 할 일>`로 재개합니다. 계정 선택은 새로 실행하는 에이전트에만 적용됩니다.
- Orca 재시작 복구(2026-12-19 경험): 재시작하면 채팅 에이전트가 응답 도중 멈추고 Codex 활성 계정이 기본값으로 돌아갈 수 있습니다. `orca agent list`와 각 워크트리의 `git status`로 커밋 전 변경을 확인하고, 계정을 다시 고른 뒤 `orca agent send <세션> --text "<이어서 할 일>"`로 같은 세션에 재개를 지시합니다. 체험 서버 터미널은 PowerShell로 복원되므로 `.\Start.cmd`로 다시 실행합니다.
- 2026-12-19 현장 사용성 개편 후: main은 v12까지 병합된 상태(6f15851 이후)이며 진행 중인 작업자 작업은 없습니다. 요구 10번(AI 에이전트)은 [AI_PLAN](AI_PLAN.md)을 사용자와 상의한 뒤 착수합니다. 작업자 세션: Codex 25a42f5d(codex-profiles-v8), Antigravity 5e7b5234(ag-consult-page, 캘린더·수업 진행·생산·주문·정산), Antigravity cc167b65(ag-redesign, 목록형 화면·재고·레시피·고객·구매처).

## 다른 PC에서 이어가기 (2026-12-23 기준)

1. Git for Windows를 설치하고 `git clone https://github.com/seongrokjoe/mungsmanager.git`로 받습니다. Orca를 쓰면 Git 설치 후 Orca를 다시 시작합니다.
2. `Start.cmd`를 실행하면 `.tools`에 .NET 10 SDK와 Node.js를 받고 웹·서버를 빌드한 뒤 5188에서 체험 서버를 띄웁니다. 체험 DB는 처음 실행할 때 가상 데이터로 새로 만들어집니다. 기존 PC의 DB는 Git에 없고 옮길 필요도 없습니다.
3. 검증: `.\.tools\dotnet\dotnet.exe test -c Release`, `web`에서 `npx tsc --noEmit`, `npx vitest run`(109개), `npm.cmd run build`.
4. 외부 검토 링크는 `powershell -ExecutionPolicy Bypass -File scripts\review-up.ps1`로 띄웁니다. cloudflared는 Git에 없으므로 `.tools/cloudflared/cloudflared.exe`에 따로 받아 둡니다. 검토 인스턴스는 항상 새 가상 데이터만 씁니다.
5. Codex·Antigravity 작업자 세션과 Orca 메일 기록은 PC마다 따로 있어 옮겨지지 않습니다. 새 PC에서는 `orca worktree create`로 작업자를 다시 만들고 이 문서와 [디자인 시스템](DESIGN_SYSTEM.md)을 기준으로 지시합니다. 커밋 작성자는 `-c user.name=<Agent> -c user.email=<agent>@localhost`로 지정합니다.

### 현재 상태

- 요구 1~9번, 알림 1단계(v13), 장부(Ledger) 디자인 전체 적용, 메뉴 이름 변경(재료 준비, 업무 정리), 생산이 없을 때 생산 표시 숨김까지 main에 반영했습니다.
- 남은 화면 다듬기: 홈 "확인할 알림" 분홍 상자(tasks.css), 모바일 재고 화면 상단 빈 줄, 제목용 명조 글꼴 대체.

### 사용자가 정한 원칙 (계속 적용)

- 확인 단계마다 PC 연결 없이 휴대폰에서 열리는 외부 링크를 함께 전달합니다. 127.0.0.1 주소나 PC 화면의 QR은 쓰지 않습니다.
- AI 2~7단계(녹음 분석, 음성 재고, 비서, 클라우드 배포, 스마트스토어, 장바구니 자동화)는 사용자가 시작하라고 할 때까지 착수하지 않습니다. 결정 사항은 [AI_PLAN](AI_PLAN.md)과 [DECISIONS](DECISIONS.md)를 따릅니다. 장바구니 자동화는 결제를 절대 자동으로 하지 않습니다.
- **실제 레시피·고객 정보는 AI 도구에 전달하지 않습니다.** 채팅, 저장소, 스크린숏, 검토 링크 어디에도 넣지 않습니다. 이 저장소는 공개 저장소이므로 코드와 가상 데이터만 올립니다.
- 사용자 답을 기다리는 결정: (1) 실제 데이터 입력 방법(엑셀 양식+가져오기 추천, 또는 앱 직접 입력), (2) 실제 데이터 DB 암호화 여부. 답을 받기 전에는 실제 데이터 작업을 시작하지 않습니다.

운영 모드 실행과 PostgreSQL 이관 절차는 [DEPLOYMENT](DEPLOYMENT.md)를 따릅니다. 체험 실행(Start.cmd)은 환경을 지정하지 않으므로 기존처럼 체험 PIN(1111/2222/3333)으로 동작합니다.

데이터 모델은 스냅샷 단위입니다. 저장된 데이터와 호환되는 기본값을 새 필드에 제공하고 과거 DB로 읽기 테스트를 합니다. 호환성 문제를 기존 DB를 지우는 방식으로 해결하지 않습니다.

가상 주문은 월 목표를 대체하지 않습니다. 구매 승인은 모의 동작이고 20만 원은 시제품용 가정입니다. 휴대폰용 QR을 문서나 스크린샷에 저장하지 않습니다. 실제 고객용 배포를 요청받으면 체험 계정, HTTP, 정적 PIN, 작업자 식별, 백업 보호와 복원 테스트를 먼저 다시 검토합니다.
