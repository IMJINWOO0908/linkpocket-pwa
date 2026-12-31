# LinkPocket (iPad PWA · 완전 무료 배포판)

Mac·Xcode·Apple Developer Program·탈옥·개발자 모드·인증서·광고 없이, **iPad Safari 홈 화면에 추가해 독립 앱처럼 실행할 수 있는 LinkPocket 무료 PWA 웹앱**입니다.

기존 `LinkPocket-iOS-3.5-native.zip`의 `index.html` 디자인(청록 `#08685e` / 민트 `#e3f5ee`), 원본 `logo.png` 및 `icon.png`, 그리고 미디어 분석 로직을 그대로 재사용해 웹앱 + Cloudflare Pages Functions 구조로 포팅했습니다.

---

## 주요 기능

- **실제 공개 게시물·릴스 링크 처리**: `/p/`, `/reel/`, `/reels/`, `/tv/` (예시 데이터·연습 모드 없음)
- **자동 미리보기 & 고해상도 썸네일**: 서버 프록시(`/api/thumb`) 경유로 CORS 오류 없이 표시
- **개별 선택 / 전체 선택·해제** 및 선택 개수 배지
- **Web Share API 기반 사진 앱 저장**: iPad Safari 공유 시트 → `이미지 저장` / `비디오 저장` (전체 선택 일괄 공유 + 카드별 항목 공유)
- **낱장 개별 다운로드 (ZIP 묶음 없음)**: 여러 항목을 ZIP으로 묶지 않고 하나씩 개별 파일로 다운로드(0.5초 간격) + 카드마다 개별 저장 링크(`/api/download?url=…&name=…&v=…`)와 항목별 공유 버튼 + 실시간 진행률 표시
- **iPad 가로·세로·Split View 대응**: 반응형 2~4열 그리드, Retina 최적화, `viewport-fit=cover` Safe Area 적용
- **PWA 완전 지원**: `manifest.webmanifest`, `sw.js`(앱 셸 캐시 + 업데이트 알림), `apple-touch-icon`, `standalone` 실행
- **광고 없음 · 기록 저장 없음**: 사용자 링크·IP·다운로드 기록을 서버 DB나 로그에 저장하지 않습니다.

---

## 무료 배포 환경 & 공식 한도 (2026-12-31 확인)

- **호스팅**: [Cloudflare Pages](https://pages.cloudflare.com/) + Pages Functions (무료 플랜)
- **신용카드 등록**: Cloudflare Pages 공식 페이지 안내 기준 무료 시작 시 신용카드 불필요 (단, 유료 플랜·R2 등 유료 애드온 활성화 금지)
- **정적 파일 요청**: 무료·무제한 (파일당 최대 25 MiB, 프로젝트당 최대 20,000개)
- **빌드 한도**: 월 500회 (동시 1회)
- **Functions 요청(Workers Free 공유)**: 일 100,000회 (UTC 00:00 초기화), CPU 10 ms/요청
- **참고**: 본 프로젝트는 **빌드 단계 없는 순수 HTML/CSS/JS + Pages Functions**이므로 `npm install` 없이 GitHub 연결만으로 바로 배포됩니다.

---

## 보안·프라이버시 원칙

- `/api/fetch`: `www.instagram.com`, `instagram.com` HTTPS(443)만 허용
- `/api/thumb`, `/api/download`: `*.cdninstagram.com`, `*.fbcdn.net` HTTPS(443)만 허용
- 리다이렉트 시 매 단계마다 허용 도메인 재검증 (최대 5회)
- 모든 `/api/*` 응답에 `Cache-Control: no-store` 적용, 개인정보·기록 저장 없음
- Instagram의 로그인 제한/차단을 우회하지 않으며, 차단 시 오류를 숨기지 않고 그대로 표시합니다.

---

## 무료 배포 방법 (초보자 기준 · 0원)

1. 브라우저에서 **https://dash.cloudflare.com/** 에 접속해 무료 계정으로 로그인합니다. (유료 플랜·결제수단 입력 화면이 나오면 건너뛰거나 무료만 선택)
2. 왼쪽 메뉴에서 **Workers & Pages** → 오른쪽 위 **Create** 버튼 → **Pages** 탭 → **Connect to Git** 클릭
3. **GitHub**를 연결하고 `IMJINWOO0908/linkpocket-pwa` 저장소를 선택한 뒤 **Begin setup** 클릭
4. 설정 화면에서 아래처럼 입력합니다:
   - **Production branch**: `main`
   - **Framework preset**: `None`
   - **Build command**: *(비워 두기)*
   - **Build output directory**: `public`
5. **Save and Deploy** 클릭 → 약 30초 뒤 `https://linkpocket-pwa.pages.dev` 같은 **무료 HTTPS 주소**가 생성됩니다.

### 향후 업데이트 방법

- 코드를 수정해 GitHub `main` 브랜치에 `git push`하면 Cloudflare Pages가 자동으로 다시 배포합니다.
- 정적 파일(CSS/JS/HTML)을 크게 바꿀 때는 `public/sw.js`의 `CACHE_VERSION`(예: `v1.0.0` → `v1.0.1`)도 함께 올려 주세요. iPad 사용자 화면에 **"새 버전이 준비되었습니다 · 새로고침"** 안내가 뜹니다.

---

## iPad 홈 화면에 추가하는 방법

1. iPad에서 **Safari**를 열고 배포된 `https://….pages.dev` 주소에 접속합니다.
2. 오른쪽 위(또는 주소창 옆) **공유 버튼(□↑)**을 누릅니다.
3. **홈 화면에 추가**를 누릅니다.
4. 이름이 **LinkPocket**인지 확인하고 **추가**를 누릅니다.
5. 홈 화면 아이콘을 눌러 단독 앱처럼 실행합니다.

---

## 저작권 및 기술적 한계 안내

- 공개적으로 접근 가능하고 정당한 사용 권한이 있는 게시물·릴스만 대상으로 합니다.
- 비공개 계정, 로그인 필요 게시물, 스토리는 지원하지 않습니다.
- Cloudflare 무료 서버의 공용 IP는 Instagram 정책/부하에 따라 간헐적으로 로그인 화면이나 `429` 요청 제한을 받을 수 있습니다. 이 경우 앱이 오류를 그대로 안내합니다.
- iPadOS Safari는 웹 페이지가 사진 앱(갤러리)에 조용히 직접 저장하는 것을 허용하지 않습니다. 사진첩에 넣으려면 **사진 앱 저장**(공유 시트의 `이미지/비디오 저장`)을 사용하고, 개별 파일은 카드 아래 **저장** 링크로 낱장 다운로드(파일 앱 > 다운로드)합니다.

---

## 프로젝트 구조

```text
linkpocket-pwa/
├─ public/
│  ├─ index.html
│  ├─ styles.css
│  ├─ app.js
│  ├─ sw.js
│  ├─ manifest.webmanifest
│  ├─ _headers
│  ├─ logo.png
│  └─ icons/
│     ├─ apple-touch-icon.png (180×180)
│     ├─ icon-192.png (192×192)
│     ├─ icon-512.png (512×512)
│     ├─ icon-maskable-512.png (512×512)
│     └─ favicon-32.png (32×32)
├─ functions/
│  ├─ _lib/ig.js
│  └─ api/
│     ├─ fetch.js
│     ├─ thumb.js
│     └─ download.js
├─ wrangler.toml
└─ README.md
```
