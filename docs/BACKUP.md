# SQLite 백업과 복구

단일 PC의 가상 데이터 전용이다. PostgreSQL을 선택하면 자동 백업이 비활성화되며 로그에 경고가 남는다. PostgreSQL용 복구 도구는 아직 없다.

## 자동 실행

서버가 켜져 있으면 매일 한국 시각 22시 이후 첫 점검 때 `server/data/backups/yyyy-MM-dd/`에 한 번 저장한다. 같은 날 재시작하면 기존 백업의 무결성을 확인하고 그대로 둔다. 서버가 자정까지 꺼져 있으면 지난 날짜의 백업이 생기지 않는다. 관리자가 자동 업무를 긴급 정지하면 예약 백업도 멈춘다. 같은 날 정지를 해제하면 다시 실행할 수 있다.

| 환경 변수 | 기본값 | 의미 |
| --- | --- | --- |
| `MUNGS_DATA_DIR` | 서버 기준 `data` | DB와 작업 기록 및 backups 폴더의 상위 경로 |
| `Automation__BackupTime` | `22:00` | 한국 시각 24시간제 |
| `Automation__BackupEnabled` | `true` | 자동 백업 실행 여부 |
| `Automation__PollSeconds` | `15` | 자동 업무와 공통 점검 주기, 1~300초 |

한 날짜에 한 프로세스에서 최대 3회까지 시도한다. 실패 원인은 서버 로그에서 확인한다. 손상된 기존 백업은 덮어쓰지 않는다. 같은 PC에 저장하므로 디스크 자체 고장에는 대비하지 못한다. 별도 암호화나 오래된 백업의 자동 삭제는 제공하지 않는다.

## 직접 백업하기

프로젝트 루트에서 PowerShell로 실행한다. 이미 Release 빌드가 있으면 빌드 단계는 생략할 수 있다. 원본 폴더는 기본 설정 예시다. 수동 백업은 자동 업무 정지 중에도 가능하며 그 상태를 그대로 보존한다.

```powershell
.\.tools\dotnet\dotnet.exe build server -c Release
$app = '.\server\bin\Release\net10.0\Mungs.dll'
$name = Get-Date -Format 'yyyyMMdd-HHmmss'
$copy = ".\server\data\backups\manual-$name"
.\.tools\dotnet\dotnet.exe $app --backup .\server\data $copy
if ($LASTEXITCODE) { throw '백업 실패' }
```

백업에는 다음 파일이 함께 들어간다.

- `mungs.db`는 SQLite 온라인 백업 API로 복제한 DB다. 이전 변경 내역과 요청 중복 방지 기록이 포함된다.
- `automation.json`은 예약 작업의 진행 상태와 긴급 정지 기록이다. 첫 실행 전 기록이 없으면 빈 상태를 저장한다.
- `manifest.json`은 최신 공방 버전과 두 파일의 SHA-256 해시를 담는다.

작업 기록을 먼저 읽은 후 DB를 복제한다. 두 파일은 별개의 시점에 읽어 작업 요약이 약간 늦을 수 있다. 원본 데이터가 변경되면 다음 자동 점검에서 요약을 갱신한다. 해시는 파일의 우발적 손상을 찾는 용도다. 본인이 관리하는 백업만 복구한다.

## 새 경로에 복구하기

위의 `$copy`를 사용하거나 날짜별 백업 폴더 경로로 지정한다. 대상에는 **아직 존재하지 않는 새 폴더 이름**을 사용한다. 빈 폴더도 미리 만들 필요가 없다. 기존 DB와 백업은 그대로 둔다.

```powershell
$app = '.\server\bin\Release\net10.0\Mungs.dll'
$target = Join-Path $PWD ('server\data\recovered-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
.\.tools\dotnet\dotnet.exe $app --restore $copy $target
if ($LASTEXITCODE) { throw '복구 실패' }
```

새 사본에서 SQLite 무결성, 최신 공방 데이터, 자동화 기록과 해시를 확인한 뒤에만 대상 이름으로 확정한다. 검증 실패 또는 비정상 종료로 남은 `.partial-*` 폴더는 복구에 사용하지 않는다.

기존 서버를 종료한 다음 아래 명령으로 복구한 공방을 PC에서만 연다. 예약, 재고, 변경 이력과 자동화 정지 상태를 확인한다.

```powershell
$env:MUNGS_DATA_DIR = $target
.\Start.cmd --local
```

기본 설정으로 돌아가려면 이 서버를 종료한 뒤 새 PowerShell 창에서 평소대로 실행한다. 복구한 공방을 계속 사용하려면 실행할 때마다 동일한 `MUNGS_DATA_DIR`을 지정한다.

## 테스트

```powershell
.\.tools\dotnet\dotnet.exe test tests/ApiTests -c Release --filter FullyQualifiedName~BackupTests
```

테스트는 독립적인 임시 경로에서 온라인 복구, 중복 요청 재전송, 긴급 정지와 재개, 재시작, 파일 변조 및 덮어쓰기 거부를 확인한다.
