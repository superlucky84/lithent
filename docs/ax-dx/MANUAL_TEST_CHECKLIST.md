# 실수를 바로 알려 주는 개발 도구 (#188) — 직접 확인할 것

- [x] **M-1 서버 전용 파일의 오류 화면** (DC-2)
  1. `agent-app`의 `src/routes/tasks.$id.tsx`에서 화면 코드가 `getTask`를 부르게 하고 개발 서버로 연다.
  2. 오류 화면과 터미널에 `src/routes/tasks.$id.tsx  (/tasks/:id)`에서 `src/data/tasks.server.ts`까지의 길이 보이고, 고칠 파일이 `tasks.$id.tsx`로 나와야 한다.
  3. 화면 코드를 `loaderData`로 고쳐 저장한다. 오류 화면이 사라지고 "Mark as done"이 동작해야 한다.
  4. 개발 서버를 켠 채 `src/routes/notes.server.ts`를 만든다. 라우트 파일에 쓸 수 없는 이름이라는 오류 화면이 떠야 하고, 지우면 사라져야 한다.
  - 2026-12-25: Chromium을 스크립트로 움직여 확인했다. 다른 파일을 거친 경우와 `server.warmup`을 켠 경우도 같다.
- [x] **M-2 발행한 버전으로 새 앱** (DC-2, DC-7)
  1. 발행 뒤 `agent-app`을 저장소 밖에 만들고 `@lithent/router` 0.8.0, `@lithent/lithent-vite` 0.6.2를 설치한다.
  2. 빌드에 lithent의 경고가 없어야 하고, 위의 실수를 넣으면 빌드가 실패해야 한다.
  - 2026-12-25: 확인했다(Vite 8.4.6). 화면이 서버 파일을 가져온 앱과 `src/routes/notes.server.ts`를 넣은 앱은 빌드가 실패했다. 맞는 앱의 브라우저 파일에는 서버 데이터가 없다. 0.7.2로 내려도 템플릿은 그대로 빌드된다.
- [x] **M-3 오류가 콘솔에 보이는지** (DC-3, DC-8)
  1. `agent-app`의 `src/routes/tasks.$id.tsx`에서 `loader`, `action`, 화면 컴포넌트에 `TypeError`를 하나씩 넣고 개발 서버로 연다.
  2. 오류 페이지로 가고, 콘솔에 `[lithent/router]`로 시작하는 글이 한 번씩 나와야 한다. 서버에서 난 오류는 터미널에 스택이 있고, 줄 번호가 실제 파일과 맞아야 한다.
  3. 같은 앱을 운영 빌드로 연다. 오류 페이지의 HTML에는 "Unexpected Server Error"만 있고, 서버 로그에 원래 오류가 있어야 한다.
  4. `loader`에서 `throw data('This task is archived.', { status: 410 })`를 던진다. 운영에서도 그 글이 오류 페이지에 보이고, 서버 로그는 비어 있어야 한다.
  - 2026-12-25: 이 저장소에서 만든 패키지를 저장소 밖의 `agent-app`에 설치하고 Chromium을 스크립트로 움직여 확인했다. `middleware`, `clientLoader`, `action`이 없는 라우트로 보낸 폼, 렌더 함수에서 부른 `useFetcher`·`useBlocker`, 두 번째 `RouterProvider`, 서버와 다르게 그린 글자·속성·요소도 콘솔에 나온다. 고친 것이 없는 앱은 콘솔이 비어 있다. `onError`를 준 앱은 로그 대신 그 함수만 불린다.
- [x] **M-4 발행한 0.9.0으로 오류 확인** (DC-3, DC-8)
  1. 저장소 밖의 `agent-app`에 npm의 `@lithent/router` 0.9.0, `lithent` 1.31.0을 설치하고, M-3의 실수를 하나씩 넣는다.
  2. 개발 서버에서는 콘솔에 원인이 나오고, 운영 빌드에서는 M-3의 3번과 4번이 맞아야 한다. 고친 것이 없는 앱은 조용해야 한다.
  - 2026-12-25: 확인했다(Vite 8.4.6, Chromium). `middleware`가 돌려준 403의 글은 링크, 폼, 주소로 열 때 모두 보인다. 서버가 그린 405에는 라우터의 글이 없다.
- [ ] **M-5 앱 구조** (DC-4, DC-5)
  1. 템플릿 네 개와 `showcase/ax-demo/app`을 저장소 밖에 만들고 이 저장소의 패키지를 설치한다.
  2. 각 앱에서 `npx lithent-router routes`가 앱의 모든 화면을 보여야 한다. 화면 하나의 주소를 주면 레이아웃부터 화면까지의 파일이, 공용 파일을 주면 그 파일을 쓰는 화면이 나와야 한다. 파일을 직접 열어 맞는지 본다.
  3. 라우트 배열에 함수 호출을 넣으면 그 줄을 말하고 멈춰야 한다.
  4. `agentMcp`를 켠 개발 서버에서 `lithent_get_routes`가 같은 답을 줘야 한다. 라우터가 없는 앱의 도구 목록에는 없어야 한다.
