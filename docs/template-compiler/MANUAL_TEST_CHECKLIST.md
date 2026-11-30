# 템플릿 컴파일러 검증표

| ID | 입력과 확인 방법 | 합격 기준 |
| --- | --- | --- |
| M-1 | compile과 transformDocument에 `<p>1 < 2 and 3 < 4</p>`와 요소·보간·프래그먼트를 섞은 본문을 넣는다. | 원래의 본문 문자열과 자식 순서가 유지된다. |
| M-2 | 기본 내보내기, 태그처럼 보이는 정규식, 한글 변수의 나눗셈 뒤의 요소, 백틱 보간, 제네릭 함수와 닫는 태그 모양 문자열을 변환한다. | 실제 요소만 변환되며 나머지 소스는 바이트 단위로 동일하다. |
| M-3 | 캐시값과 l-if의 혼합식, 줄 주석으로 끝나는 보간식과 속성, h를 항목명으로 쓰는 루프를 실행한다. | 캐시값, 숫자, 각 항목이 예상 순서로 렌더링된다. |
| M-4 | 중첩 템플릿에 optimize:false를 사용하고, 중첩 고아 분기·중복 조건·값 있는 l-else·잘못된 속성을 컴파일한다. | 공백이 보존되고 잘못된 입력마다 위치가 있는 오류를 받는다. |
| M-5 | 여러 줄 .ltsx에서 닫는 태그 오류의 파일 위치를 확인한다. 빌드 맵으로 템플릿 다음 JS 토큰의 원본 위치를 조회한다. | 경고 위치와 역매핑 위치가 원본과 일치한다. |

## 검증 결과

커밋 `21b4e2e`에서 전체 검증표를 통과했다. M-1과 M-2는 공개 컴파일 API와 문서 변환으로 확인했다. M-3과 M-4는 실제 SSR 결과, 컴파일 오류 유무와 원본 좌표를 검사했다. M-5는 플러그인 경고가 원본 3행 16열을 가리키는지, 프로덕션 빌드 맵이 `afterMarkup`의 원본 줄과 열 및 원문 전체를 복원하는지 확인했다.

재실행 대상은 파서의 `src/tests/regressions.test.ts`와 플러그인의 `src/tests/plugin.test.ts`다. 각 패키지에서 `pnpm test`를 실행한다. 사용 버전과 통과 건수는 [단계별 기록](IMPLEMENT.md)에 있다.

## 후속 검증

- M-6 — for-of 안의 정규식은 변환 전후 바이트와 반복 횟수가 일치한다. total! / 2와 spread 뒤의 실제 요소가 실행된다.
- M-7 — hours.map(h => …)와 일반 이름 대조군은 같은 HTML을 낸다. 중복 이름 오류가 원본의 두 번째 위치를 가리킨다.
- M-8 — 표의 기존 버튼에 클릭 1회가 전달되고 명시한 tbody가 유지된다. SVG 그래디언트와 foreignObject의 HTML 버튼은 올바른 이름·네임스페이스를 가지며 갱신 후에도 동작한다.
- M-9 — Chromium에서 textarea와 select 값, pre와 textarea의 첫 LF를 직접 렌더·SSR 첫 화면·hydration 뒤에 비교한다.

### 후속 검증 결과

| ID | 확인 결과 |
| --- | --- |
| M-6 | Vite 8.3.6 프로덕션 번들에서 태그 모양 정규식을 포함한 루프가 0번 실행됐다. TypeScript 단언 뒤 나눗셈은 4였고 spread 뒤 반복 요소까지 순서대로 렌더링됐다. |
| M-7 | 두 컴파일 진입점에서 화살표·함수식·구조 분해 콜백을 실행했다. 사용자 지정 한글 팩토리도 검증했다. 여러 줄 속성 및 반복 바인딩의 오류 위치가 두 번째 이름과 일치했다. |
| M-8 | 기본 및 concurrent 코어에서 실제 Chromium 151로 검사했다. 직접 행과 명시적 tbody의 버튼 모두 hydration 뒤 클릭 1회를 받았다. SVG 안의 linearGradient 대소문자, foreignObject 안 HTML 버튼의 네임스페이스와 클릭을 확인했다. 행 추가·삭제와 SVG 자식 갱신은 두 코어의 저장소 테스트로 검증했다. |
| M-9 | 두 코어의 Chromium 검사에서 textarea 값, 선택값 b, pre와 textarea의 첫 LF가 직접 렌더링·SSR 첫 화면·hydration 뒤에 일치했다. jsdom에서는 특수문자와 여러 option이 같은 값을 가진 경우도 확인했다. |

단일 select에 일치하는 option이 하나도 없으면 HTML 파서는 첫 옵션을 표시한다. 예를 들어 옵션이 a 하나이고 지정값이 missing이면 SSR 첫 화면은 a이고 hydration 뒤에는 빈 값이다. 첫 화면에도 빈 선택을 표시하려면 빈 값의 option을 두고 select의 초기값도 빈 문자열로 맞춘다.

l-for의 반복 본문은 동기 map 콜백으로 실행된다. 비동기 데이터는 먼저 await한 뒤 배열을 전달한다. 바깥 함수의 await와 yield를 사용하는 일반 보간식은 회귀 검사에 포함된다.

## da18399에서 추가로 재현한 사례

아래 항목은 후속 조사에서 관측한 결과다. JS 사례는 현재 파서 소스의 `compile`과 `transformDocument`로 확인했다. 문서 변환 결과는 Vite 8.3.6의 Oxc로 TypeScript를 제거한 뒤 실행했다. 브라우저 사례는 템플릿을 컴파일하고 동일한 컴포넌트를 직접 렌더링한 경우와 SSR 문자열을 HTML로 파싱해 hydration한 경우를 비교했다. Chromium 151.0.7922.173에서 기본 및 concurrent 코어의 관측값이 같았다.

| 사례 | 재현 입력 또는 절차 | 관측값 및 대조군 |
| --- | --- | --- |
| 빈 보간식의 첫 갱신 | `<p>{value}</p>`에서 `value`를 빈 문자열로 시작한다. hydration 뒤 `ready`를 대입하고 컴포넌트를 갱신한다. | 직접 렌더링하면 `ready`가 보이고, hydration을 거치면 빈 채로 남는다. 보간식 다음에 버튼을 둬도 재현된다. 초기값이 공백 한 칸이면 양쪽 다 갱신된다. |
| 클래스 선언 뒤 정규식 | 아래의 순수 JS를 원문과 문서 변환 결과로 각각 실행한다. | 원문은 0, 변환본은 1이다. 클래스 뒤에 세미콜론을 추가하면 양쪽 다 0이다. 렌더 함수 호출 코드가 정규식 문자 클래스 안에 들어간다. |
| 콜백의 지역 이름과 렌더 함수 충돌 | `[0].map(() => { try { throw 7 } catch (h) { return <b>{h}</b> } })`를 문서 또는 보간식에 넣는다. | 오류 진단 없이 생성된 코드가 숫자 7을 함수처럼 호출한다. 변수명을 n으로 바꾸면 7을 렌더링한다. 문서에서 즉시 호출한 `((h) => <b>{h}</b>)(7)` 및 삼항식으로 선택한 map 콜백도 실패한다. 즉시 호출식을 템플릿 보간 안으로 옮기면 성공한다. |
| 생략된 colgroup 뒤의 이벤트 | `<table><col/><tbody><tr><td><button onClick={click}>ok</button></td></tr></tbody></table>`을 hydration한다. | 브라우저가 colgroup을 삽입한다. 이벤트를 붙이면서 예외가 발생한다. 직접 렌더링하거나 colgroup을 명시하면 클릭이 1회 전달된다. |
| 옵션 값의 텍스트 대체 | `<select value="B"><option>A</option><option innerHTML="B"/></select>`의 선택값을 읽는다. | 직접 렌더링은 B, SSR 첫 화면은 A, hydration 뒤는 B다. 두 번째 옵션의 본문을 일반 텍스트 B로 쓰면 세 경로 모두 B다. |
| 생성 코드의 문법 오류 누락 | `<i l-for={default in [1]}/>` 또는 `<span>{/* label */}</span>`을 단독 컴파일하고 생성된 코드를 JS로 파싱한다. | 두 입력 모두 컴파일 오류 배열이 비어 있고 생성 코드는 SyntaxError를 낸다. 첫 입력은 예약어를 화살표 함수 매개변수로 쓰고, 둘째 입력은 괄호 안에 주석만 남긴다. |
| pre의 CR 왕복 | `<pre>{value}</pre>`에 U+000D와 A를 차례로 담은 문자열을 넘기고 textContent의 코드 포인트를 비교한다. | 직접 렌더링과 hydration 뒤에는 CR, SSR HTML 파싱 직후에는 LF다. LF로 시작하면 세 경로 모두 일치한다. |

정규식 사례는 Lithent 마크업을 전혀 사용하지 않는 유효한 JavaScript다.

```js
let hits = 0;
class Card {}
/[<p/>]/.test('h') && hits++;
```

Vue 3.5.13도 서버 HTML에 빈 텍스트 노드가 없다는 점을 처리한다. 다음 형제 앞이나 부모의 끝에 빈 Text 노드를 생성하고 이를 가상 노드에 연결한다. [Vue hydration.ts의 형제 처리](https://github.com/vuejs/core/blob/v3.5.13/packages/runtime-core/src/hydration.ts#L172-L181) · [마지막 자식 처리](https://github.com/vuejs/core/blob/v3.5.13/packages/runtime-core/src/hydration.ts#L596-L599)

### 수정 합격 기준

- M-10 — 클래스 정규식의 원문·실행값을 보존하며 catch, 즉시 호출, 조건부 콜백에서 지역값 7을 렌더링한다.
- M-11 — default 등 예약어와 주석만 있는 식에서 유효하지 않은 JS 출력 없이 원본 좌표를 반환한다. 주석과 실제 식의 조합은 실행된다.
- M-12 — 빈 문자열에서 ready로 갱신되고, 암시적·명시적 colgroup 뒤 기존 버튼에 클릭이 한 번 전달된다.
- M-13 — innerHTML 옵션 B와 pre 안의 원본 줄바꿈이 직접 렌더, SSR 파싱 직후, hydration 뒤에 일치한다.
- M-14 — 패키지의 공개 SSR 진입점으로 ESM·CommonJS 출력을 실행하고, UMD 전역을 확인한다. hydration만 가져온 ESM 소비자 번들에서 서버 HTML 파서 코드가 빠지는지 검사한다.

### 후속 수정 검증 결과

| ID | 확인 결과 |
| --- | --- |
| M-10 | Vite 8.3.6 프로덕션 빌드에서 클래스 선언 직후 정규식의 카운트는 0이었다. 조건부 콜백의 두 분기 모두 7을 렌더링했고 catch의 지역값은 3이었다. 파서 테스트에서 즉시 호출, 구조 분해 catch, 유니코드 클래스 이름도 확인했다. |
| M-11 | 두 컴파일 진입점에서 예약 바인딩과 주석만 있는 식은 원본 줄·열에 오류를 냈다. 주석이 붙은 정상 식은 실행됐다. |
| M-12 | Chromium 151의 기본·concurrent 코어에서 빈 문자열을 ready로 바꾼 결과가 직접 렌더와 일치했다. 생략한 colgroup과 명시한 colgroup 모두 기존 버튼에 클릭이 1회 전달됐다. 저장소 테스트에서는 빈 Text의 반복 갱신과 기존 열·버튼의 객체 동일성도 확인했다. |
| M-13 | 두 코어에서 option의 일반 텍스트 및 마크업·엔티티를 담은 innerHTML, pre의 CR·CRLF·LF를 대조했다. 직접 렌더와 SSR 첫 화면, hydration 직후의 값이 같았다. |
| M-14 | 실제 배포 설정으로 빌드한 뒤 로컬 패키지 아카이브에서 ESM·CommonJS·UMD로 SSR 선택값과 CRLF를 확인했다. esbuild로 공개 진입점에서 hydration만 가져와 minify한 ESM은 코어를 외부화했을 때 gzip 1,250바이트였다. 메타파일에서 서버 HTML 파서가 출력에 기여한 바이트는 0이었다. |

M-14 재실행 시 `pnpm --filter lithent-ssr build` 후 루트 패키지를 pack한다. ESM을 개별 파일로 배포하면 `ssr/dist/lithentSsr.mjs`와 같은 경로에 `option-html.mjs`도 포함한다. 이 보조 파일은 gzip 약 50 kB다. CommonJS와 UMD는 각각 한 파일에 HTML 파서를 포함한다.
