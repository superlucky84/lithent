# DESIGN — 0.4.0 리소스 라우트·문서 헤더·타입 안전한 href (#169·#170)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 공통 아키텍처 기준은 [docs/router/DESIGN.md](../../DESIGN.md)에 있다.

## 결정 및 상세 설계 (DC-42 ~ DC-46, 기존 §18.13 ~ §18.16)

### 18.13 리소스와 문서 헤더 (#169, RQ-34, DC-42)

- [x] DC-42 (M-20) 일반 요청에서 leaf loader나 대상 action이 반환한 비리다이렉트 Response는 본문을 읽기 전에 반환한다. UI 없는 leaf는 먼저 실행해 다운로드에 부모 페이지 loader가 끼어들지 않게 한다. 일반 값과 data()는 기존 문서 경로를 유지한다. UI가 있는 leaf에서 Response를 페이지 데이터로 쓰려면 data()를 사용한다. throw는 오류 경계, redirect는 basename 처리, ?_data=는 기존 JSON 프로토콜을 유지한다.
- [x] headers({ loaderHeaders, actionHeaders, parentHeaders, errorHeaders })는 HeadersInit을 반환한다. 요청별로 최상위부터 렌더할 경계까지 계산한다. 미지정 시 하위 필드가 상위의 같은 이름을 덮고 같은 라우트는 loader → action → 오류 순으로 적용한다. Set-Cookie는 개별 보존한다. 명시적 함수는 부모 헤더 상속을 선택한다. middleware가 마지막으로 수정한다. 한 경계로 여러 오류가 모이면 기존 collect와 같이 경로 순서상 첫 오류의 헤더를 사용한다. 응답 본문을 HTML로 바꿀 때 원문의 Content-Type, Content-Length, Content-Encoding은 자동 상속하지 않는다.
- [x] serverLoaders 사용 시 headers 및 전용 의존성도 AST에서 제거한다. reloadDocument는 실제 href/action과 사용자 이벤트를 유지하고 SPA 개입과 미리 읽기를 생략한다. 코어 및 서버 전송 어댑터는 변경하지 않는다.

### 18.14 경로 레지스트리와 href (#170, RQ-35, DC-43)

- [x] DC-43 (M-21) Vite와 CLI의 공통 typegen 순회에서 전체 패턴을 모아 출력 루트 +register.d.ts로 모듈을 보강한다. 경로 없는 레이아웃과 index는 부모 경로를 공유하며 공유 파일의 서로 다른 패턴은 각각 기록한다. 런타임 레지스트리를 만들지 않는다.
- [x] href는 독립 함수다. 등록된 경로와 기존 Params 규칙을 사용하고 미등록 환경에서는 문자열과 매개변수 사전을 받는다. :name은 한 세그먼트, *는 슬래시로 나눈 각 세그먼트를 인코딩하고 누락된 필수 값은 오류로 알린다. 없는 :name?은 생략하며 정적 선택 세그먼트는 포함한다. 브라우저가 경로를 바꾸는 매개변수의 . 및 .. 세그먼트는 거부한다. basename은 기존 라우터가 적용한다.

### 18.15 #169·170 리뷰 보완 (RQ-36, DC-44·45)

다음 결정은 DC-42·43의 예외 경로를 구체화한다.

- [x] DC-44 (M-22, C-1~6·W-2) 서버 전용 분할 시 대상 이름을 정적으로 알 수 없는 라우트의 `export *`는 빌드 오류로 안내한다. 명시적 재수출은 지원한다.
- [x] 실행된 상위 loader 오류는 leaf Response보다 우선한다. 리소스 단락은 문서 GET/HEAD의 leaf 또는 직접 반환한 action Response에 한한다. POST 후 loader는 데이터로 해석해 action 상태·쿠키를 유지한다. 사용하지 않는 리소스 스트림은 취소한다.
- [x] 렌더 경계 아래에서 완료된 action 쿠키도 전달한다. middleware가 next 이후 실패하면 이전 성공 헤더를 폐기하고 완료된 action 쿠키와 오류 헤더만 보존해 경계 응답을 다시 구성한다. fetch Response의 읽기 전용 헤더는 middleware에 전달할 때 본문 스트림을 공유하는 응답으로 바꾼다. 미매칭 404와 lazy 실패에도 사용 가능한 상위 headers 함수를 적용한다.
- [x] DC-45 (M-23, W-1·3) URL 디코딩 시 리터럴 %2F와 인코딩된 슬래시를 구별한다. splat의 연속·끝 슬래시를 보존하고 루트에서 //로 시작하는 외부 주소를 만들지 않는다. reloadDocument 폼은 HTML이 전송할 수 있는 GET·POST만 허용하고 다른 메서드는 타입 및 실행 시 거부한다. SPA 폼에는 기존 메서드를 유지한다.

### 18.16 PR #192 리뷰 반영 (RQ-37)

- [x] DC-46 (M-24) 정상 재검증과 오류 경계의 loader 리다이렉트가 동일한 쿠키 전달 로직을 사용한다. middleware가 next() 응답을 리다이렉트로 대체하거나 SSG가 리소스를 건너뛰면 사용하지 않는 본문을 취소한다. 원 응답을 그대로 반환하면 취소하지 않는다.
- [x] 클라이언트 분할 시 이름 없는 export *는 계속 거부한다. 명시적 namespace와 문자열 이름은 공개 이름으로 판정해 서버 전용 export만 제거한다.
