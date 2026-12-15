# Fold

[![Fold checks](https://github.com/sunujun/fold-workspace/actions/workflows/checks.yml/badge.svg)](https://github.com/sunujun/fold-workspace/actions/workflows/checks.yml)

팀의 작업을 보드·목록·타임라인에서 관리하고 회의 노트를 함께 편집하는 웹 앱입니다. **협업 체험**을 열면 한 브라우저에서 두 멤버의 화면을 동시에 조작할 수 있습니다.

Next.js App Router · React · TypeScript · TanStack Query · Zustand · SSE · Yjs · SQLite

![Orbit 앱 리뉴얼 프로젝트의 작업 보드](docs/screenshots/board.jpg)

[타임라인](docs/screenshots/timeline.jpg) · [공동 문서](docs/screenshots/notes.jpg) · [모바일 보드](docs/screenshots/mobile.jpg) · [다크 모드](docs/screenshots/collaboration.jpg)

## 1분 데모

![두 멤버가 작업 상세와 목록에서 번갈아 상태를 바꾸는 모습](docs/screenshots/sync.gif)

1. 아래 방법으로 로컬 서버를 실행하고 [협업 체험](http://127.0.0.1:4317/demo)을 엽니다. 한지우의 화면에서 **검토 중**을 누르면 김서윤의 목록에도 새 상태가 나타납니다.
2. 김서윤의 목록에서 같은 작업을 **완료**로 변경합니다. 화면 아래에서 전달 방향과 소요 시간을 확인합니다.
3. **공동 문서** 탭에서 양쪽에 문장을 입력해 보세요. **처음부터**를 누르면 새 체험 공간이 열립니다. 기본 보드의 작업과 문서는 그대로 유지됩니다.

두 화면은 각자 별도의 캐시와 이벤트 연결을 갖습니다. 하단의 시간은 상태 변경을 시작한 시점부터 상대 화면의 React 컴포넌트가 서버에서 받은 변경을 반영한 직후까지 측정한 값입니다. GIF는 한 컴퓨터에서 캡처한 장면을 읽기 편한 간격으로 재생합니다. 이 수치는 실행 환경에 따라 달라집니다.

[두 화면의 동기화 코드](src/app/demo/Demo.tsx) · [체험 데이터 분리](src/server/rooms.ts) · [브라우저 검증 시나리오](e2e/demo.spec.ts)

## 로컬 실행

Node.js 24와 npm을 권장합니다. Node.js 22에서는 22.13 이상을 사용하세요. 별도 API 키나 외부 데이터베이스 설정은 필요하지 않습니다.

```sh
git clone https://github.com/sunujun/fold-workspace.git
cd fold-workspace
npm ci
npm run dev
```

[http://127.0.0.1:4317](http://127.0.0.1:4317)에서 시작합니다. 첫 실행 때 예제 프로젝트와 가상의 팀원 데이터를 만듭니다. 개발 서버를 종료한 뒤에는 `npm run build`와 `npm start`로 같은 포트에서 운영용 빌드를 실행할 수 있습니다. Node.js 버전에 따라 내장 SQLite의 실험적 기능 경고가 표시될 수 있습니다.

서로 다른 창에서도 동작합니다. 기본 보드의 **공유 → 김서윤님으로 새 창에서 열기**를 선택한 뒤 한쪽에서 카드를 다른 열로 옮기거나 **실행 취소**를 눌러 보세요. [정하늘의 읽기 전용 화면](http://127.0.0.1:4317/?p=orbit&as=u5)에서는 같은 작업을 편집할 수 없습니다.

| 키              | 동작                                      |
| --------------- | ----------------------------------------- |
| ⌘ 또는 Ctrl + K | 작업명, 담당자, 작업 번호, 댓글 통합 검색 |
| C               | 새 작업 만들기                            |
| 1 · 2 · 3 · 4   | 보드, 목록, 타임라인, 문서 전환           |
| Alt + ← 또는 →  | 선택한 카드를 이전 열 또는 다음 열로 이동 |
| ?               | 단축키 안내                               |

## 두 사람이 동시에 수정하면 어떻게 될까

### 카드 이동과 취소

드래그를 놓는 순간 TanStack Query 캐시에 새 위치를 적용합니다. 서버는 SQLite 트랜잭션 안에서 멤버 권한과 카드 버전을 확인합니다. 요청이 거절되면 클라이언트는 직전 위치로 되돌린 뒤 서버의 최신 보드를 다시 읽습니다. 실행 취소에도 버전을 적용해 중간에 다른 사람이 바꾼 카드를 덮어쓰지 않도록 했습니다.

작업 편집기는 수정한 필드를 기준으로 충돌을 판별합니다. 삭제 확인창을 연 뒤 상대방이 내용을 수정한 경우에는 삭제를 중단하고 새 내용을 확인하도록 안내합니다.

[보드 변경 규칙](src/lib/reducer.ts) · [동기화와 복원](src/lib/sync.ts) · [작업 편집기](src/components/TaskEditor.tsx)

### 실시간 업데이트와 연결 복구

서버는 SSE로 접속 멤버와 보드 버전 번호를 보냅니다. 클라이언트는 더 최신 버전이 있을 때 보드를 다시 읽습니다. 스트림이 완전히 닫히면 재접속 간격을 단계적으로 늘리고, 복구 후에는 놓친 변경 사항을 확인합니다. 보드 전체를 한 번에 읽는 구조이므로 워크스페이스가 커지면 프로젝트 단위 조회와 변경분 전송이 필요합니다.

[실시간 이벤트](src/server/events.ts) · [보드 저장소](src/server/store.ts)

### 문서 동시 편집

같은 문장에서 여러 사람이 동시에 타이핑할 수 있어 CodeMirror 편집기에 Yjs를 연결했습니다. 서버는 전달받은 변경분을 최신 문서 상태에 병합하고 저장합니다. 요청 도중 입력한 내용은 다음 전송까지 별도로 유지합니다. 저장 확인 전의 편집 내용은 같은 탭의 세션 저장소에도 보관합니다. 오프라인에서 탭을 닫으면 미전송 내용의 복구를 보장할 수 없습니다.

[문서 편집기](src/components/NotesView.tsx) · [Yjs 저장과 변경분 전송](src/server/notes.ts)

### 긴 목록과 작은 화면

칸반은 한 열에 카드가 40개를 넘을 때, 목록과 타임라인은 작업이 80개를 넘을 때 보이는 영역 주변의 행만 렌더링합니다. [목록 테스트](tests/views.test.tsx)는 1,500개 작업을 전달했을 때 DOM에 생성된 행이 100개 미만인지 확인합니다. 무거운 문서 편집기와 작업 상세는 해당 화면을 열 때 불러옵니다. 휴대폰에서는 열을 좌우로 넘기거나 작업 상세에서 상태를 바꿀 수 있습니다.

## 검증

[성능 측정과 재현한 버그](docs/debugging.md)에서 수정 전후 지표, 실험 조건, 원자료와 회귀 테스트를 확인할 수 있습니다.

로컬에서 Vitest 137개와 운영용 빌드의 Chromium 브라우저 시나리오 18개를 통과했습니다. 브라우저 테스트용 임시 서버는 macOS·Linux·WSL의 셸을 사용합니다. Linux에서 시스템 라이브러리 설치가 필요하면 아래 설치 명령에 `--with-deps`를 추가하세요.

```sh
npm run check
npx playwright install chromium --only-shell
npx playwright test
```

`npm run check`는 TypeScript 검사, Vitest 테스트, Next.js 운영용 빌드를 순서대로 실행합니다. [Playwright 시나리오](e2e/fold.spec.ts)는 전용 포트 4319와 임시 데이터베이스를 사용합니다. 두 창의 카드 이동과 실행 취소, 동시 입력, 저장 거절 후 복원, 실시간 재연결, 읽기 전용 권한, 390px 화면을 검증합니다. [GitHub Actions 설정](.github/workflows/checks.yml)에도 이 검증 절차를 포함했습니다.

## 실행 범위

- 현재 버전은 개인 컴퓨터에서 실행하는 데모입니다. 멤버 전환은 URL의 데모 ID를 사용합니다. 실제 인증이 없으므로 민감한 정보를 입력하거나 이 상태로 외부에 서비스를 개방하지 마세요.
- 작업과 문서는 기본적으로 `.data/board.sqlite`와 `.data/notes.sqlite`에 저장합니다. `FOLD_DATA_DIR`로 저장 경로를 변경할 수 있습니다.
- 협업 체험은 방마다 별도의 메모리 SQLite를 사용합니다. 서버를 재시작하거나 모든 연결이 종료된 채 2시간이 지나면 체험 내용이 사라질 수 있습니다. 한 프로세스는 최대 64개 방을 유지합니다.
- 실시간 구독은 단일 Node.js 프로세스 안에서 공유됩니다. 여러 서버에서 운영하려면 인증된 세션, 영속 저장소, 인스턴스 간 이벤트 전달 방식이 필요합니다.

## 이미지와 글꼴

초기 화면은 Pretendard를 기반으로 만든 [Fold UI](src/app/fonts/fold-ui.woff2)를 사용합니다. 바뀐 정적 문구에 맞춰 글꼴을 다시 만들 때만 Python과 `fonttools[woff]`를 설치하고 `python3 scripts/subset-font.py`를 실행합니다. 사용자 데이터는 글꼴 생성에 사용하지 않습니다.

표지 풍경은 [생성 스크립트](scripts/landscape.mjs)로 그렸고 카드 일러스트는 SVG로 제작했습니다. 예시 프로필 사진은 Unsplash의 [사진 1](https://images.unsplash.com/photo-1500648767791-00dcc994a43e), [사진 2](https://images.unsplash.com/photo-1494790108377-be9c29b29330), [사진 3](https://images.unsplash.com/photo-1517841905240-472988babdf9), [사진 4](https://images.unsplash.com/photo-1506794778202-cad84cf45f1d), [사진 5](https://images.unsplash.com/photo-1534528741775-53994a69daeb)를 사용했습니다. 이름과 직무는 예시로 지었습니다. 글꼴 라이선스는 [Pretendard](public/licenses/Pretendard.txt)와 [Inter](public/licenses/Inter.txt)에서 확인할 수 있습니다.
