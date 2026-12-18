# MungsManager 배포 준비 초안 (v10)

현재 대상은 **단일 PC의 가상 공방**이다. 아래 명령과 프록시 설정은 승인 후 격리된 환경에서 검증할 예시다. 실제 계정·고객 자료·도메인·외부 서비스는 사용하지 않는다. 로그인 화면은 DB 장애(503)에도 응답 본문의 실행 모드를 사용한다. 서버가 응답하지 않으면 연결을 확인한 뒤 재시도한다.

## 실행 모드와 설정

기존 `Start.cmd`는 환경과 PostgreSQL 연결 문자열을 지정하지 않은 상태에서 그대로 사용한다. 인수 없이 DLL을 실행하고 `ASPNETCORE_ENVIRONMENT`, `DOTNET_ENVIRONMENT`, `ConnectionStrings__Postgres`가 모두 비어 있으면 서버는 Trial로 시작한다. 그 밖에는 호스트 환경 설정을 따르며 두 환경 변수 중 하나라도 Production이면 Production을 우선한다. 운영 준비 시 환경을 명시하고 `/api/health`의 `mode`가 `production`인지 확인한다. Production 이외의 환경은 체험 로그인 정책을 쓴다.

| 환경 변수 | 동작과 기본값 |
|---|---|
| `ASPNETCORE_ENVIRONMENT`, `DOTNET_ENVIRONMENT` | 운영은 `ASPNETCORE_ENVIRONMENT=Production`을 명시한다. 서로 다른 설정을 혼용하지 않는다. |
| `MUNGS_OWNER_PIN`, `MUNGS_STAFF_PIN`, `MUNGS_ADMIN_PIN` | Production에서 모두 필수다. 역할별로 서로 다른 ASCII 숫자 6~32자리 문자열이다. 누락·중복·체험용 4자리 등은 DB 초기화 전에 시작을 거부한다. |
| `ConnectionStrings__Postgres` | 공백이면 SQLite다. 설정하면 Npgsql을 사용하며 실패 시 SQLite로 재시도하지 않는다. 이관 명령은 환경 변수에서만 읽는다. |
| `MUNGS_DATA_DIR` | 기본값은 콘텐츠 루트의 `data`다. SQLite의 `mungs.db`, 로컬 백업, 두 공급자 공통의 `automation.json` 경로다. 운영 준비 시 전용 절대 경로를 쓴다. |
| `ASPNETCORE_URLS`, `ASPNETCORE_WEBROOT` | 예시는 `http://127.0.0.1:5292`와 빌드된 `web/dist`의 절대 경로다. 운영 준비에서는 서버가 루프백에만 바인딩하도록 한다. |
| `MUNGS_PHONE_IPS` | 체험용 사설 IPv4 주소를 쉼표로 구분한다. 기본값은 빈 목록이다. 프록시 예시에서는 비워 두고 HTTP QR 경로를 차단한다. |
| `MUNGS_COMMERCE_MODE`, `MUNGS_CALENDAR_MODE` | 각각 기본값은 `mock`이다. 다른 모드는 시작을 거부한다. |
| `MUNGS_AI_MODE` | 향후 교체를 위해 적어 둔 이름이다. 현재 서버는 이 값을 읽지 않으며 규칙 기반 정리만 사용한다. |
| `Purchases__Limit` | 모의 구매 승인 건별 한도는 기본 200,000원이다. |
| `Automation__TasksEnabled`, `Automation__BackupEnabled` | 둘 다 기본 true다. 자동 백업은 SQLite에서만 실행한다. |
| `Automation__BriefingTime`, `Automation__PrepTime`, `Automation__BackupTime`, `Automation__PollSeconds` | 한국 시각 07:00, 18:00, 22:00, 점검 주기 15초(1~300초)다. |
| `Integrations__Enabled`, `Integrations__Capacity`, `Integrations__RefillPerSecond`, `Integrations__OverlapSeconds`, `Integrations__PageSize` | 모의 동기화 기본값은 순서대로 true, 60, 2, 300, 50이다. |
| `MUNGS_TEST_POSTGRES` | 로컬 전용 테스트 DB 연결 문자열이다. 서버의 실제 저장소 선택에는 쓰지 않는다. |

역할별 PIN, DB 접속 정보와 인증서 개인 키는 저장소·스크립트·명령행 인수·로그에 넣지 않는다. 승인 후 서비스 계정만 읽는 비밀 저장소에서 프로세스에 주입한다. 운영 로그인 실패 제한은 한 프로세스의 메모리에 유지한다. 재시작하면 초기화된다. PIN을 바꾼 뒤에는 재시작하고 기존 쿠키가 12시간까지 남을 수 있음을 고려한다. 체험과 운영은 별도 쿠키 이름과 인증 스킴을 쓴다. 역할별 공유 PIN만으로는 개인별 작업자를 식별할 수 없다. 실제 운영 전 개인 계정, 세션 폐기 절차, 데이터 보호 키 보관·교체 정책을 별도로 검토한다.

## PostgreSQL 준비와 이관

1. 승인 후 UTF-8 전용 DB와 비어 있는 전용 스키마를 준비한다. 연결 문자열에 Host와 Database를 명시하고 Search Path가 해당 스키마 하나만 가리키는지 확인한다. 이관 계정은 스키마 사용·테이블과 인덱스 생성·잠금·조회·삽입 권한이 필요하다. 이관 후에는 앱 계정에 스키마 사용과 필요한 조회·삽입 권한만 부여한다. 다른 앱의 테이블이나 추가 트리거가 있는 스키마를 사용하지 않는다.
2. 대상에서 웹 서버를 먼저 시작하지 않는다. 일반 시작은 EF Core `EnsureCreated` 후 빈 테이블에 체험 시드를 넣는다. 이관은 대상 DB를 새로 만들지 않으며 테이블이 없을 때 같은 모델로 생성한다. 대상에 다른 테이블이나 한 건 이상의 리비전이 있으면 거부한다.
3. 원본 변경을 멈추고 자동화를 긴급 정지한 뒤 서버를 종료한다. `ConnectionStrings__Postgres`가 없는 원본 전용 셸에서 [SQLite 백업 절차](BACKUP.md)로 새 백업을 만들고 새 경로 복구 검증까지 마친다. 원본을 보존한다. 아래 변수에는 승인된 절대 경로를 사용한다.

```powershell
dotnet $app --backup $sourceDirectory $newBackup
if ($LASTEXITCODE) { throw '백업 실패' }
dotnet $app --restore $newBackup $newVerifiedCopy
if ($LASTEXITCODE) { throw '복구 검증 실패' }
```

4. 대상 연결 문자열을 주입한 별도 셸에서 검증한 복사본으로 실행한다. `$app`은 빌드한 `Mungs.dll`의 절대 경로다. 명령은 웹 호스트와 자동 작업을 시작하지 않는다.

```powershell
dotnet $app --migrate-to-postgres (Join-Path $newVerifiedCopy 'mungs.db')
if ($LASTEXITCODE) { throw '이관 실패, 전환 중단' }
```

5. 원본과 대상의 전체 리비전 수, 감사 수, 최신 리비전 번호, 최신 스냅샷의 UTF-8 SHA-256이 같고 커밋 완료가 출력됐는지 확인한다. 하나라도 다르면 쓰기 트랜잭션을 롤백한다. 전체 스냅샷과 요청 기록을 옮기므로 DB와 트랜잭션 로그 여유 공간을 확인한다. 연결 단절 등으로 커밋 결과가 모호하면 대상부터 확인하고 기존 데이터를 지우지 않는다.
6. `automation.json`은 DB 이관에 포함되지 않는다. 서버가 정지한 상태에서 같은 검증 복사본의 파일을 새 전용 `MUNGS_DATA_DIR`에 복사한다. 기존 파일을 덮어쓰지 않는다. 작업 기록은 단일 작성자용이므로 두 공급자에서 동시에 자동화를 실행하지 않는다.
7. 운영 환경·비밀·웹 루트·루프백 주소를 설정하고 서버 한 개만 시작한다. 아래 점검을 마친 뒤 쓰기와 자동화를 재개한다.

### 되돌리기

전환 후 쓰기가 없으면 대상 서버를 중지하고 대상 DB와 작업 기록을 보존한다. 앱의 PostgreSQL 연결 설정을 해제하고 원본 SQLite 폴더 또는 검증한 새 복구 폴더를 지정한다. 버전·감사·자동화 정지 상태를 확인한 뒤 한 서버에서만 재개한다. 대상에 새 변경이 있으면 양쪽 쓰기를 멈추고 별도 백업으로 차이를 대조한다. 역방향 자동 이관은 제공하지 않으므로 새 변경의 재반영 계획을 승인받기 전에는 이전 DB로 전환하지 않는다.

## HTTPS 리버스 프록시 예시

아래는 같은 PC에서만 접근하는 Nginx 설정 초안이다. 인증서와 키는 존재하는 것으로 가정한 경로다. 프록시나 공개 포트를 만들지 않는다. 앱은 Production에서 루프백 프록시가 보낸 `X-Forwarded-Proto`를 반영한다. POST의 Origin 검사에 쓰는 Host와 포트를 그대로 보낸다. 클라이언트 IP를 별도로 전달하지 않으므로 이 예시에서는 같은 프록시를 거친 접속이 하나의 로그인 제한을 공유한다.

```nginx
server {
    listen 127.0.0.1:8443 ssl;
    server_name localhost;
    ssl_certificate     /protected/localhost.crt;
    ssl_certificate_key /protected/localhost.key;
    if ($http_host != "localhost:8443") { return 403; }
    location ~* ^/(phone|connect) { return 403; }
    location / {
        proxy_pass http://127.0.0.1:5292;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For "";
    }
}
```

실제 호스트명과 원격 접속은 현재 `Phone.Setup`의 호스트·기기 허용 정책과 별도 검토가 필요하다. HTTP 주소에서 운영용 Secure 쿠키로 로그인 흐름을 검증할 수 없다.

## PostgreSQL 백업과 복구 연습

PostgreSQL 모드에서는 자동 백업 서비스가 경고를 남기고 종료한다. `--backup`과 `--restore`는 SQLite 전용이다. PostgreSQL 도구의 접속 정보는 승인된 로컬 서비스 설정에서 제공하고 암호를 명령행에 적지 않는다. 아래는 원본 쓰기를 중단한 상태에서 새 파일과 비어 있는 별도 복구 DB로 연습하는 예시다.

```powershell
if (Test-Path -LiteralPath $newDump) { throw '새 백업 경로 필요' }
pg_dump --format=custom --file=$newDump --dbname=$sourceDatabase
if ($LASTEXITCODE) { throw '덤프 실패' }
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname=$emptyRecoveryDatabase $newDump
if ($LASTEXITCODE) { throw '복구 실패' }
```

같은 시점의 `automation.json`도 별도로 보존한다. 복구 후 앱 권한과 스키마 경로를 재확인하고 리비전·감사 수와 최신 스냅샷을 대조한다. 백업에는 연락처와 변경 전후 정보가 남으므로 접근 권한과 암호화, 보존 기한, 별도 매체 보관 및 복구 연습 주기를 정한다.

## 전환 전 점검

- [ ] `dotnet test -c Release --nologo`로 기본 테스트와 SQLite 모의 이관을 통과했다.
- [ ] 승인된 로컬 PostgreSQL 테스트 DB가 있을 때만 `MUNGS_TEST_POSTGRES`를 주입하고 `dotnet test -c Release --nologo --filter FullyQualifiedName~LocalPostgresTransferAndConcurrency`를 실행했다. 임시 전용 스키마를 생성·정리할 권한이 필요하다. 변수가 없으면 건너뜀으로 표시되므로 실제 공급자 검증은 미완료다.
- [ ] 이관 전후 수치와 해시, 원본 보존, 복구 경로와 자동화 정지 상태를 확인했다.
- [ ] HTTPS에서 `GET /api/health`가 200과 `connected=true`, `provider=PostgreSQL`, DB 버전, `mode=production`을 반환한다.
- [ ] 운영 PIN 입력, 잘못된 PIN 반복 제한, 쿠키 보안, 직원 권한, 변경 충돌과 동일 요청 재전송을 가상 데이터로 검증했다.
- [ ] 외부 연동은 mock만 사용한다. DB 백업과 작업 기록 복구를 검증했고 사용자 승인 전에는 실제 배포하지 않는다.
