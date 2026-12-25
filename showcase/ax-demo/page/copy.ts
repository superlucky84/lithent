import type { Bug } from '../bugs.ts';
import type { Line } from '../handoff/lines.ts';
import type { Setup } from '../variants.ts';

export const repo = 'https://github.com/superlucky84/lithent';
const source = (path: string) => `${repo}/blob/main/showcase/ax-demo/${path}`;

const code = (text: string) => `<code>${text}</code>`;
const px = (value: number) => value.toLocaleString('en-US');

type Words<Kind extends Line['kind']> = (
  line: Extract<Line, { kind: Kind }>
) => string;

type Copy = {
  file: string;
  other: { file: string; lang: string; label: string };
  title: string;
  lede: string;
  sendAlt: string;
  handedOver: string;
  said: string;
  arrives: string;
  arrivesFromCustomer: string;
  seconds: (ms: number) => string;
  says: { [Kind in Line['kind']]: Words<Kind> };
  /** Read out in front of a marked line. */
  cause: string;
  whole: string;
  bugs: Record<
    Bug['id'],
    {
      title: string;
      report?: string;
      alt: string;
      screen: string;
      settles: string;
    }
  >;
  replayTitle: string;
  replayNote: string;
  before: string;
  after: string;
  limitsTitle: string;
  limits: (total: { runs: number; fixed: number; repeats: number }) => string[];
  callsCaption: string;
  bug: string;
  setups: Record<Setup, string>;
  setupsNote: string;
  tryTitle: string;
  tryNote: string;
  trySteps: string[];
  ownApp: string;
  footer: string;
};

const results = (text: string) =>
  `<a href="${repo}/tree/main/showcase/ax-demo/results">${text}</a>`;
const measuring = (text: string) =>
  `<a href="${repo}/blob/main/docs/ax-demo/DESIGN.md">${text}</a>`;
const inApp = (text: string) =>
  `<a href="${repo}/tree/main/packages/router#handing-a-bug-to-an-ai-agent-lithentrouteraxtape">${text}</a>`;
const recorder = (text: string) =>
  `<a href="${repo}/tree/main/packages/router#recording-production-bugs-lithentrouterrecorder">${text}</a>`;
const axtape =
  '<a href="https://www.npmjs.com/package/@axtape/core">axtape</a>';

/** The facts come from the tapes. */
export const copy = (facts: { left: number; moved: number; late: number }) => {
  const inEnglish = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
  const inKorean = (ms: number) => `${(ms / 1000).toFixed(2)}초`;

  const en: Copy = {
    seconds: inEnglish,
    file: 'index.html',
    other: { file: 'index.ko.html', lang: 'ko', label: '한국어' },
    title: 'Hand over the bug, not a description of it',
    lede: `You found a bug. Before an AI can fix it, somebody has to explain it: what was pressed, in which order, and what the app was doing. With ${axtape} and the Lithent adapter, the app does that. Press <strong>Send to Agent</strong> when you see the bug, and your AI has it.`,
    sendAlt: 'The buttons of axtape: Pick, a note, Send to Agent',
    handedOver:
      'A small tea shop has four bugs. This is what really arrived for each of them. The marked lines point at the cause.',
    said: 'What a customer says',
    arrives: 'What the AI gets from one press',
    arrivesFromCustomer:
      'What the AI gets from the customer’s “Report a problem”',
    says: {
      click: ({ on, isNamed }) =>
        isNamed ? `pressed ${on}` : `pressed, and it landed on ${code(on)}`,
      input: ({ into, length }) =>
        `typed ${length} characters into ${into} <small>the text itself stays out</small>`,
      answer: ({ path, status, sentAt }) =>
        `${code(path)} answered ${status} <small>sent at ${inEnglish(sentAt)}</small>`,
      scroll: ({ to, height }) =>
        `the page is at ${px(to)} px <small>of ${px(height)} px</small>`,
      navigation: ({ to }) => `went to ${code(to)}`,
      blocked: ({ destination }) =>
        `a blocker is holding the navigation to ${code(destination)}`,
      covered: ({ target, by }) => `${target} lies under ${code(by)}`,
      drawn: ({ component, reason }) =>
        `Lithent drew ${code(component)} <small>${reason}</small>`,
      calledOff: ({ sentAt }) =>
        `the router called off the request sent at ${inEnglish(sentAt)}`,
    },
    cause: 'Cause',
    whole: 'The whole tape',
    bugs: {
      blocker: {
        title: 'A link that does nothing',
        alt: 'The account page with a changed name',
        screen: 'Nothing on the screen looks wrong.',
        settles:
          'The link works. A <code>useBlocker</code> stopped it to protect the unsaved name, and the question it should ask never showed up.',
      },
      overlay: {
        title: 'A button that cannot be pressed',
        alt: 'The cart, with the button “Place order” at the bottom',
        screen: 'The button is there, and nothing seems to cover it.',
        settles:
          'The press never reached the button. It landed on the area for messages, which is transparent and stays there when the message has gone.',
      },
      scroll: {
        title: 'A list that loses your place',
        alt: 'The list of teas, scrolled down',
        screen: 'A picture cannot say that this is the wrong place.',
        settles: `Going back returned the page to ${px(facts.left)} px, but the offer of the week was not above the list yet, so the list stood too high. When the offer came in, the browser kept it there: ${facts.moved} px away from where the customer was.`,
      },
      race: {
        title: 'The wrong products, sometimes, in production',
        alt: 'The shelf “Cups & pots”, with teas in it',
        screen: '“Cups & pots”, with 24 teas.',
        settles: `The teas were asked for first and came last, ${inEnglish(facts.late)} after the cups. The router had called that request off, and the shop used the answer all the same.`,
      },
    },
    replayTitle: 'And it can be played again',
    replayNote:
      'A race like this is hard to make happen on purpose. The tape holds the order of the answers, so one command makes it happen every time, and says when it is gone.',
    before: 'Before the fix',
    after: 'After the fix',
    limitsTitle: 'When you do not need it',
    limits: ({ runs, fixed, repeats }) => [
      `We also gave the four bugs to two Claude models, ${repeats} times each, with three sets of tools. <strong>${fixed} of ${runs} runs fixed the bug, with or without axtape.</strong> The shop is small enough to read from end to end, and each report already said how to make the bug happen. Writing that report is what a tape does for you, so this comparison does not show what it saves you.`,
      'Only the race came with a tape, from the customer. The AI had less work there, because it could play the race again instead of having to provoke it. For the other three it had the tools of axtape, but no tape: it had to meet the bug itself. We saw no clear gain there, and for the list that loses your place perhaps a loss.',
      `So if you can describe a small bug in one sentence, describe it. The repository has ${results('all runs')} and ${measuring('how they were made')} (in Korean).`,
    ],
    callsCaption: 'Tool calls until the AI was done, median of 5 runs',
    bug: 'Bug',
    setups: {
      screenshots: 'Screenshots only',
      axtape: 'axtape',
      lithent: 'axtape + Lithent',
    },
    setupsNote:
      'In all three, the AI could read and change the source, and use the shop in a browser by looking at it, pressing, scrolling and typing. We left out the browser tools that read the page as text, run code in it, or show its console and requests.',
    tryTitle: 'Try it',
    tryNote:
      'Copy the shop out of the repository, connect your agent, and start the shop. This is for Claude Code; <code>connect</code> also takes <code>cursor</code> and <code>codex --project</code>.',
    trySteps: [
      'Open <code>http://127.0.0.1:5173</code> in a window at least 1,280 px wide. On a narrower one, the buttons of axtape cover the tabs of the shop.',
      'Tell your agent: “Wait for my tape with axtape, then find and fix the bug I send you.”',
      'On the account page, change the name and press “Shop”. Nothing happens. Press <strong>Send to Agent</strong>.',
    ],
    ownApp: `For <strong>Send to Agent</strong>, your own app needs ${inApp('three commands and one component')}. For bugs in production, like the last one here, it needs ${recorder('a recorder')} as well.`,
    footer: `Part of <a href="${repo}">lithent</a>. The pictures and tapes on this page come from <a href="${source('handoff/record.ts')}">a script</a> that uses the shop as a customer does.`,
  };

  const ko: Copy = {
    seconds: inKorean,
    file: 'index.ko.html',
    other: { file: 'index.html', lang: 'en', label: 'English' },
    title: '버그를 설명하지 말고 그대로 넘기세요',
    lede: `버그를 만났을 때 AI에게 맡기려면 먼저 누군가 설명해야 합니다. 무엇을 어떤 순서로 눌렀고, 그때 앱이 무엇을 하고 있었는지요. ${axtape}와 Lithent 어댑터를 붙이면 앱이 그 일을 대신합니다. 버그가 보일 때 <strong>Send to Agent</strong>만 누르면 AI에게 그대로 전달됩니다.`,
    sendAlt: 'axtape의 버튼: Pick, 메모, Send to Agent',
    handedOver:
      '작은 찻집 앱에 버그가 네 개 있습니다. 아래는 버그마다 실제로 넘어간 내용이고, 색칠한 줄이 원인을 가리킵니다.',
    said: '고객이 하는 말',
    arrives: '한 번 눌러 AI가 받는 것',
    arrivesFromCustomer: '고객이 “Report a problem”을 눌러 AI가 받는 것',
    says: {
      click: ({ on, isNamed }) =>
        isNamed ? `${on} 누름` : `눌렀는데 ${code(on)}에 떨어짐`,
      input: ({ into, length }) =>
        `${into}에 ${length}글자 입력 <small>쓴 글은 담지 않음</small>`,
      answer: ({ path, status, sentAt }) =>
        `${code(path)} 응답 ${status} <small>${inKorean(sentAt)}에 보낸 요청</small>`,
      scroll: ({ to, height }) =>
        `페이지 위치 ${px(to)}px <small>전체 ${px(height)}px</small>`,
      navigation: ({ to }) => `주소 ${code(to)}로 이동`,
      blocked: ({ destination }) =>
        `블로커가 주소 ${code(destination)}로 가는 이동을 붙잡고 있음`,
      covered: ({ target, by }) => `${target} 위를 ${code(by)}가 덮고 있음`,
      drawn: ({ component, reason }) =>
        `Lithent가 ${code(component)}를 그림 <small>${reason}</small>`,
      calledOff: ({ sentAt }) =>
        `${inKorean(sentAt)}에 보낸 요청을 라우터가 취소함`,
    },
    cause: '원인',
    whole: '테이프 전체',
    bugs: {
      blocker: {
        title: '눌러도 아무 일이 없는 링크',
        alt: '이름을 바꾼 계정 화면',
        report:
          '계정 화면에서 이름을 바꾸고 아래의 “Shop”을 눌렀어요. 아무 일도 일어나지 않고 화면에 갇혔어요.',
        screen: '화면에는 이상한 점이 없습니다.',
        settles:
          '링크는 멀쩡합니다. 저장하지 않은 이름을 지키려고 <code>useBlocker</code>가 이동을 막았는데, 떠나도 되는지 묻는 창이 뜨지 않았습니다.',
      },
      overlay: {
        title: '눌리지 않는 버튼',
        alt: '아래에 “Place order” 버튼이 있는 장바구니',
        report:
          '결제를 할 수 없어요. 장바구니에 차를 담고 “Place order”를 누르는데, 몇 번을 눌러도 아무 일도 일어나지 않아요.',
        screen: '버튼은 잘 보이고, 가린 것도 없어 보입니다.',
        settles:
          '클릭이 버튼에 닿지 않았습니다. 알림이 사라진 뒤에도 남아 있는 투명한 알림 영역에 떨어졌습니다.',
      },
      scroll: {
        title: '보던 자리를 잃는 목록',
        alt: '아래로 내려간 차 목록',
        report:
          '상품 목록을 내려가다 하나를 열고, 브라우저의 뒤로 가기로 돌아와요. 목록이 아까 그 자리가 아니에요. 전부 밀려 있어서 보던 곳을 다시 찾아야 해요.',
        screen: '사진으로는 이 자리가 틀렸다는 것을 알 수 없습니다.',
        settles: `돌아올 때 위치는 ${px(facts.left)}px로 돌아왔지만, 목록 위의 이번 주 행사 배너가 아직 없어 목록이 그만큼 올라가 있었습니다. 뒤늦게 배너가 그려져도 브라우저는 그 자리를 지켜서, 보던 곳과 ${facts.moved}px 어긋난 채로 남습니다.`,
      },
      race: {
        title: '운영에서 가끔 나오는 엉뚱한 상품',
        alt: '차가 나온 “Cups & pots” 화면',
        report:
          '가끔 엉뚱한 상품이 나와요. “Tea”를 누르고 바로 “Cups & pots”를 눌렀는데, “Cups & pots” 아래에 차 목록이 나왔어요. 그 직후에 “Report a problem”을 눌렀어요.',
        screen: '“Cups & pots”인데 차 24개가 나옵니다.',
        settles: `먼저 부른 차 목록이 찻잔 목록보다 ${inKorean(facts.late)} 늦게, 마지막에 도착했습니다. 라우터가 이미 취소한 요청인데 앱이 그 응답을 그대로 썼습니다.`,
      },
    },
    replayTitle: '그대로 다시 일으킬 수도 있습니다',
    replayNote:
      '이런 경쟁 상태는 일부러 일으키기 어렵습니다. 테이프에는 응답이 온 순서가 있어서, 명령 하나로 매번 똑같이 일어나고 고쳐졌는지도 알려 줍니다.',
    before: '고치기 전',
    after: '고친 뒤',
    limitsTitle: '필요 없는 경우',
    limits: ({ runs, fixed, repeats }) => [
      `같은 버그 네 개를 Claude 모델 두 가지에 도구 구성 세 가지로 ${repeats}번씩 맡겨 보았습니다. <strong>axtape가 있든 없든 ${runs}번 중 ${fixed}번 고쳤습니다.</strong> 앱은 소스를 처음부터 끝까지 읽을 수 있을 만큼 작고, 신고에는 재현 방법이 이미 적혀 있었습니다. 테이프가 대신해 주는 일이 바로 그 설명이라, 이 비교로는 사람이 얼마나 덜 애쓰는지 알 수 없습니다.`,
      '고객의 테이프를 함께 준 것은 경쟁 상태뿐입니다. 여기서는 어렵게 일으키는 대신 재생하면 되어 AI의 일이 줄었습니다. 나머지 셋에는 테이프 없이 axtape의 도구만 주어, AI가 버그를 직접 만나야 했습니다. 거기서는 뚜렷한 이득이 없었고, 자리를 잃는 목록에서는 오히려 손해일 수도 있습니다.',
      `그러니 한 문장으로 설명할 수 있는 작은 버그라면 그냥 설명하세요. ${results('모든 실행의 기록')}과 ${measuring('잰 방법')}은 저장소에 있습니다.`,
    ],
    callsCaption: 'AI가 끝낼 때까지 도구를 부른 횟수(5번의 중앙값)',
    bug: '버그',
    setups: {
      screenshots: '스크린샷만',
      axtape: 'axtape',
      lithent: 'axtape + Lithent',
    },
    setupsNote:
      '세 구성 모두 소스를 읽고 고칠 수 있었고, 브라우저에서는 화면을 보며 누르고 스크롤하고 입력했습니다. 페이지를 글로 읽거나, 페이지에서 코드를 돌리거나, 콘솔과 요청을 보여 주는 브라우저 도구는 모두 뺐습니다.',
    tryTitle: '직접 해 보기',
    tryNote:
      '저장소에서 앱만 복사해 에이전트를 연결하고 앱을 켭니다. Claude Code를 쓰는 예이고, <code>connect</code>에는 <code>cursor</code>와 <code>codex --project</code>도 쓸 수 있습니다.',
    trySteps: [
      '폭이 1,280px 이상인 창에서 <code>http://127.0.0.1:5173</code>을 엽니다. 더 좁으면 axtape의 버튼이 앱의 아래쪽 메뉴를 가립니다.',
      '에이전트에게 “axtape로 내 테이프를 기다렸다가, 내가 보내는 버그를 찾아 고쳐 줘”라고 말합니다.',
      '계정 화면에서 이름을 바꾸고 “Shop”을 누릅니다. 아무 일도 일어나지 않으면 <strong>Send to Agent</strong>를 누릅니다.',
    ],
    ownApp: `<strong>Send to Agent</strong>는 내 앱에 ${inApp('명령 세 개와 컴포넌트 하나')}로 붙입니다. 이 페이지의 마지막 버그처럼 운영에서 나는 버그에는 ${recorder('녹화기')}도 붙여야 합니다.`,
    footer: `<a href="${repo}">lithent</a>의 일부입니다. 이 페이지의 화면과 테이프는 고객처럼 앱을 쓰는 <a href="${source('handoff/record.ts')}">스크립트</a>가 남긴 것입니다.`,
  };

  return { en, ko };
};
