# 다음 세션 인수인계

작업 기준일은 2026년 12월 18일입니다. Windows 작업 폴더는 `C:\Users\PC\Desktop\AI\MungsManager`입니다. 현재 목적은 대표와 직원이 가상 공방으로 스마트폰 흐름을 검토하는 것입니다.

1. [작업 지침](../AGENTS.md), [실행법](../README.md), [남은 작업](TASKS.md), [API 계약](API_SPEC.md), [검증 내역](TEST_REPORT.md)을 먼저 확인합니다.
2. 5188 포트의 [앱](http://127.0.0.1:5188/)과 Orca의 멍솥 서버 탭을 확인합니다. 이미 실행 중이면 다시 시작하지 않습니다. 서버 코드가 바뀌면 해당 서버만 종료하고 Start.cmd로 빌드·실행합니다.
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

최초 로컬 소스 커밋은 `958aa10`입니다. Git에서 main과 깨끗한 작업 트리를 확인했고 Orca 프로젝트의 기본 참조도 main으로 설정했습니다. 이 세션의 Orca CLI는 해당 저장소를 Git으로 표시하지만 작업 트리의 branch와 head가 비어 있고 ref 검색 결과가 없습니다. 독립 워크트리를 만들기 전에 Orca의 Git 인식 여부를 확인하세요. 현재는 명령 프롬프트에서 `call dev.cmd` 후 `git status -sb`와 `git log -1`을 쓰면 됩니다. 아직 원격 저장소가 없습니다.

데이터 모델은 스냅샷 단위입니다. 저장된 데이터와 호환되는 기본값을 새 필드에 제공하고 과거 DB로 읽기 테스트를 합니다. 호환성 문제를 기존 DB를 지우는 방식으로 해결하지 않습니다.

가상 주문은 월 목표를 대체하지 않습니다. 구매 승인은 모의 동작이고 20만 원은 시제품용 가정입니다. 휴대폰용 QR을 문서나 스크린샷에 저장하지 않습니다. 실제 고객용 배포를 요청받으면 체험 계정, HTTP, 정적 PIN, 작업자 식별, 백업 보호와 복원 테스트를 먼저 다시 검토합니다.
