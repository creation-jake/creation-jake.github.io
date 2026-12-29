// 화면 그리기와 버튼 처리. 계산은 모두 lotto-core.js에 있다.
import {
  analyze,
  reviewRecent,
  makeGames,
  makeRandInt,
  checkDraws,
  checkEntry,
  addManual,
  drawDate,
  expectedLatestNo,
  returnAction,
  colorBand,
  gamesText,
  cleanManual,
  analyzePattern,
  reviewPattern,
  makePatternGames,
  analyzeRatePattern,
  makeRateGames,
  ratePoolWays,
  historyShort,
  patternShort,
  makeSpreadGames,
  makeStatGames,
  statSources,
  gamesToRedraw,
  bandOf,
  BANDS,
  MIX_GAMES,
  SPREAD_GAMES,
  PATTERN_GAMES,
  PATTERN_WINDOW,
  PATTERN_SPANS,
  PATTERN_CHECK,
  patternGap,
  patternNotice,
  patternMoved,
  bandChance,
  RATE_GAMES,
  RATE_WINDOW,
  RATE_NEED,
  RATE_CHECK,
} from './lotto-core.js';
import { createQrView } from './qr-view.js';
import { judgeRecords } from './qr-core.js';

const GAMES_KEY = 'lotto.games.v1'; // 마지막으로 뽑은 게임
const MANUAL_KEY = 'lotto.manual.v1'; // 직접 넣은 회차
const HISTORY_KEY = 'lotto.history.v1'; // 공개판: 동행복권에서 받아 이 기기에 둔 기록
const SHOWN_KEY = 'lotto.pattern.v1'; // 공개판: 마지막으로 낸 패턴 예상 { next, predicted, len }(기록을 더 받아 달라졌는지 견준다)
// 기록을 어디서 읽나. 기본은 함께 올린 draws.json, 공개판(index.html의 meta가 remote)은 동행복권에서 직접.
const REMOTE = document.querySelector('meta[name="lotto:source"]')?.content === 'remote';
const VIEWS = ['draw', 'stats', 'review', 'qr'];
const SLOTS = ['A', 'B', 'C', 'D', 'E'];
const WINDOW_SHORT = ['전체', '100회', '30회', '10회'];
// 뽑아 두는 게임 묶음 다섯 가지
const MODE_NAME = { m: '고른 번호 1~2개 + 무작위', t: '통계 조합', w: 'AI 추천 조합', p: '패턴 분석', r: '출현율 패턴 분석' };

const $ = (id) => document.getElementById(id);
const hot = window.claude?.hot;

// 저장이 안 되는 환경도 있어서, 실패해도 화면은 그대로 쓸 수 있게 한다.
const store = {
  get(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 이번 방문 동안만 유지된다
    }
  },
};

const randInt = makeRandInt(() => crypto.getRandomValues(new Uint32Array(1))[0]);

const state = {
  official: [], // 공식 기록(공개판에서는 최근 회차만)
  base: null, // 공개판: official보다 앞선 회차들의 번호별 횟수 { upTo, counts }
  pending: null, // 공개판: 사이트에는 올라왔지만 공식 통계 확인이 안 끝난 회차
  syncNote: '', // 공개판: 상태 줄에 덧붙일 말
  manual: [], // 직접 넣은 회차 [{ no, numbers }]
  draws: [], // 공식 기록 + 직접 넣은 회차
  analysis: null,
  review: [],
  pattern: null, // 번호대 패턴 분석(최근 10회부터 500회까지 넓혀 보며 다음 회차의 번호대별 개수 예상)
  deep: 'loading', // 공개판: 패턴 분석에 쓸 더 오래된 기록 받기. 'loading' 받는 중이거나 곧 받음, 'stopped' 이번에는 다 못 받음, 'done' 더 받을 것이 없음
  deepNote: false, // 공개판: 이번에 연 동안 더 오래된 기록을 받아 패턴 예상이 달라졌다(패턴 게임을 새로 뽑았다)
  patternReview: null, // 지난 회차들에 같은 방법을 써 본 결과
  rate: null, // 출현율 패턴 분석(당첨 번호가 직전 100회에 몇 % 나온 번호였는지로 다음 회차를 예상). 기록이 모자라면 null(rateShort 참고)
  games: null, // { basis, m, t, w, p, r, at }
  draft: ['', '', '', '', '', ''], // 직접 넣기 칸에 치던 값
  draftFor: null, // draft가 몇 회 번호인지(직접 넣기 칸이 가리키는 회차). 아직 모르면 null
  formError: '',
  fresh: '', // 방금 다시 뽑은 묶음('m', 't', 'w', 'p', 'r'을 이어 쓴 글자): 그릴 때 한 번만 움직임을 준다
  blocked: false, // 보여 줄 기록이 아직 없음(받는 중이거나 읽지 못함): 추첨 화면의 안내만 보여 준다
};

// 화면을 켜 둔 채 추첨 시각(토요일 밤 9시)을 넘겼는지 알아보려고 적어 둔다(onReturn)
let drawnFor = 0; // 추첨 화면을 마지막으로 그렸을 때, 결과가 나왔어야 했던 마지막 회차
let startedAt = 0; // 기록을 마지막으로 읽거나 확인하기 시작한 시각(밀리초)
let startCount = 0; // 기록 읽기·확인을 시작한 횟수: 겹쳤을 때 마지막 것만 화면에 반영한다
let shownPattern = null; // 공개판: 이번 방문에서 마지막으로 낸 패턴 예상(저장소를 못 쓰는 브라우저에서도 이번 방문 동안에는 견줄 수 있게)
let computedFrom = 0; // 화면을 마지막으로 계산했을 때의 공식 기록 회차 수(더 오래된 회차를 받은 뒤 다시 계산할지 가린다)
let shownNotice = ''; // 패턴 칸에 마지막으로 그린 안내(받는 중·멈춤·달라짐). 상태가 바뀌었을 때 그 칸을 새로 그릴지 가린다

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ball = (n, extra = '') => `<span class="ball r${colorBand(n)}${extra ? ' ' + extra : ''}">${n}</span>`;
const fmtDate = (ymd) => {
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}월 ${d}일`;
};
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const lastNo = () => state.draws[state.draws.length - 1][0];
const poolNumbers = () => [...state.analysis.pool.hot, ...state.analysis.pool.cold].map((x) => x.n);
// 통계 조합에 쓰는 번호 목록 다섯 개: 구간 넷(많이 나온 5개 + 적게 나온 10개)과 넷을 모두 모은 것. [{ key, label, numbers }]
const statLists = () => statSources(state.analysis.windows);
// 공개판: 받아 둔 공식 기록이 출현율 패턴에 모자란가(예전 판이 저장해 둔 110회). 더 받을 때까지 그 분석은 미룬다.
// 아티팩트판은 기록을 1회부터 갖고 있어 늘 false다.
const rateShort = () => historyShort(state.official.length, state.base?.upTo ?? 0);
// 공개판: 받아 둔 공식 기록이 패턴 분석(최근 500회까지)에 모자란가. 모자라면 더 오래된 회차를 조금씩 받는다(deepen).
const deepShort = () => REMOTE && patternShort(state.official.length, state.base?.upTo ?? 0);

// QR 당첨 확인 화면(qr-view.js). 판정에는 공식 기록만 쓴다(직접 넣은 회차는 쓰지 않는다).
// 공개판은 받아 둔 기록 가운데 가장 새 52회(한 회차씩 공식 통계와 대조한 회차)만 바로 쓴다: 그보다 오래된 회차는
// 묶음으로만 대조해 둔 것이라, 그런 회차의 용지는 아래 fetchDraw로 그 회차만 따로 받아 대조한다.
// 공개판은 받아 둔 기록에 없는 회차를 동행복권에서 그때 받아 본다(회차 목록과 번호별 통계가 같은 번호를 가리킬 때만 쓴다).
// 아티팩트판은 Claude 앱 안이라 카메라가 막혀 있어 사진으로만 읽는다(live).
const qrView = createQrView({
  root: $('view-qr'),
  ball,
  official: () => (REMOTE ? judgeRecords(state.official) : state.official),
  fetchDraw: REMOTE
    ? async (no) => {
        const [remote, sync] = await Promise.all([import('./remote.js'), import('./sync-core.js')]);
        return sync.fetchVerifiedDraw(no, remote);
      }
    : null,
  live: REMOTE,
});

// ── 자료 읽기와 계산 ───────────────────────────────
async function loadOfficial() {
  const res = await fetch('draws.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`당첨번호 파일을 받지 못했어요(${res.status}).`);
  const draws = await res.json();
  const problems = checkDraws(draws);
  if (problems.length) throw new Error(`당첨번호 기록에 문제가 있어요. ${problems[0]}`);
  return draws;
}

// which: 다시 뽑을 묶음을 이어 쓴 글자('m' 고른 번호 1~2개 + 무작위, 't' 통계 조합, 'w' AI 추천 조합, 'p' 패턴 분석, 'r' 출현율 패턴 분석).
// 비어 있는 묶음은 늘 새로 뽑는다. 저장해 둔 게임이 지금 마지막 회차 기준이면 나머지는 그대로 두고, 아니면 모두 새로 뽑는다.
// (구성을 바꾸기 전에 저장한 방식 1·2 게임과 '고른 번호로만' 게임은 여기서 버려진다.)
function drawGames(which, markFresh = true) {
  const pool = poolNumbers();
  const current = state.games && typeof state.games === 'object' && state.games.basis === lastNo();
  const old = current ? state.games : {};
  const g = { basis: lastNo(), m: old.m ?? null, t: old.t ?? null, w: old.w ?? null, p: old.p ?? null, r: old.r ?? null };
  if (which.includes('m') || !g.m) g.m = makeGames(pool, 'mix', MIX_GAMES, randInt);
  if (which.includes('t') || !g.t) g.t = makeStatGames(statLists().map((x) => x.numbers), randInt);
  if (which.includes('w') || !g.w) g.w = makeSpreadGames(randInt);
  if (which.includes('p') || !g.p) g.p = makePatternGames(state.pattern.predicted, PATTERN_GAMES, randInt);
  // 출현율 패턴은 기록이 모자라면 분석이 없다. 그때는 게임도 없다.
  // (분석이 없는 동안 다른 묶음을 다시 뽑지 않으면 예전 r이 저장값에 남을 수 있다. 분석이 돌아오면 gamesToRedraw가 다시 맞춰 본다.)
  if (!state.rate) g.r = null;
  else if (which.includes('r') || !g.r) g.r = makeRateGames(state.rate.groups, state.rate.predicted, pool, RATE_GAMES, randInt);
  g.at = new Date().toISOString();
  state.games = g;
  store.set(GAMES_KEY, g);
  state.fresh = markFresh ? which : '';
}

function recompute() {
  const lastOfficial = state.official[state.official.length - 1][0];
  const wanted = cleanManual(state.manual, lastOfficial);
  const merged = addManual(state.official, wanted);
  state.draws = merged.draws;
  computedFrom = state.official.length;
  state.manual = wanted.filter((e) => merged.manual.includes(e.no));
  store.set(MANUAL_KEY, state.manual);
  state.analysis = analyze(state.draws, undefined, state.base);
  state.review = reviewRecent(state.draws, 10, state.base);
  state.pattern = analyzePattern(state.draws);
  state.patternReview = reviewPattern(state.draws);
  if (REMOTE && state.pattern) {
    // 같은 회차의 예상이 기록을 더 받아서 달라졌으면(패턴 게임도 새로 뽑힌다) 그 까닭을 패턴 칸에 적는다.
    // 지난번에 낸 예상을 적어 두고 견주므로, 받는 도중에 앱을 닫았다 다시 열어도 알 수 있다.
    if (patternMoved(shownPattern ?? store.get(SHOWN_KEY), state.pattern)) state.deepNote = true;
    shownPattern = { next: state.pattern.nextNo, predicted: state.pattern.predicted.join('·'), len: state.pattern.len };
    store.set(SHOWN_KEY, shownPattern);
  }
  // 받아 둔 기록이 모자란 동안에는 출현율 패턴을 미룬다: 몇 회만 보고 낸 예상을 보여 줬다가 곧 바꾸지 않게
  state.rate = rateShort() ? null : analyzeRatePattern(state.draws);
  // 직접 넣기 칸에 치던 값은 그 칸이 가리키던 회차(마지막 회차의 다음)의 번호다. 가리키는 회차가 달라지면 비운다.
  const target = lastNo() + 1;
  if (state.draftFor !== null && state.draftFor !== target) {
    state.draft = ['', '', '', '', '', ''];
    state.formError = '';
  }
  state.draftFor = target;
  // 저장해 둔 게임 가운데 지금 기록과 맞지 않는 것만 다시 뽑는다
  const redo = gamesToRedraw(state.games, lastNo(), poolNumbers(), state.pattern.predicted, statLists().map((x) => x.numbers), state.rate);
  if (redo) drawGames(redo, false);
}

// ── 추첨 화면 ───────────────────────────────
function lateReason(nextNo) {
  if (!REMOTE) return '새 회차는 보통 월요일 오전에 자동으로 들어와요.';
  if (state.pending === nextNo) return '동행복권 통계에 반영되기를 기다리고 있어요. 조금 뒤 다시 열면 자동으로 들어와요.';
  return '동행복권에 아직 안 올라왔거나 받지 못했어요. 조금 뒤 다시 열면 자동으로 들어와요.';
}

function noticeHtml(nextNo) {
  const fields = state.draft
    .map(
      (v, i) =>
        `<input id="m${i + 1}" name="m${i + 1}" inputmode="numeric" autocomplete="off" maxlength="2" aria-label="${i + 1}번째 번호" value="${escapeHtml(v)}">`,
    )
    .join('');
  return `
    <section class="card notice" aria-labelledby="notice-h">
      <div class="card-head">
        <h2 id="notice-h">${nextNo}회 결과가 아직 안 들어왔어요</h2>
        <p class="hint">${lateReason(nextNo)} 지금 반영하려면 ${nextNo}회 당첨번호 6개를 넣어 주세요. 보너스 번호는 넣지 않아요.</p>
      </div>
      <form class="entry" id="manual-form" novalidate>
        <div class="entry-fields">${fields}</div>
        <p class="error" id="manual-error" role="alert">${escapeHtml(state.formError)}</p>
        <button class="btn" type="submit">${nextNo}회 번호 넣기</button>
      </form>
    </section>`;
}

function manualHtml() {
  const lastManual = state.manual[state.manual.length - 1].no;
  const rows = state.manual
    .map(
      (e) => `
        <li>
          <span>${e.no}회 · ${e.numbers.join(', ')}</span>
          ${e.no === lastManual ? `<button class="btn" type="button" data-act="manual-remove" aria-label="${e.no}회 지우기">지우기</button>` : ''}
        </li>`,
    )
    .join('');
  return `
    <section class="card" aria-labelledby="manual-h">
      <div class="card-head">
        <h2 id="manual-h">직접 넣은 회차</h2>
        <p class="hint">공식 기록이 들어오면 직접 넣은 번호는 자동으로 빠져요.</p>
      </div>
      <ul class="manual-list">${rows}</ul>
    </section>`;
}

function poolHtml() {
  const { pool } = state.analysis;
  const row = (list) => `<ul class="balls">${list.map((x) => `<li>${ball(x.n)}<small>목록 ${x.overlap}개</small></li>`).join('')}</ul>`;
  return `
    <section class="card" aria-labelledby="pool-h">
      <div class="card-head">
        <h2 id="pool-h">이번에 고른 번호 10개</h2>
        <p class="hint">구간 4개(전체, 최근 100회·30회·10회)의 상위 5개 목록과 하위 10개 목록에 가장 많이 겹친 번호예요. 공 아래 글은 목록 4개 가운데 몇 개에 들었는지예요.</p>
      </div>
      <div class="group">
        <h3><span class="tag hot">상위</span>많이 나온 쪽에서 겹친 5개</h3>
        ${row(pool.hot)}
      </div>
      <div class="group">
        <h3><span class="tag cold">하위</span>적게 나온 쪽에서 겹친 5개</h3>
        ${row(pool.cold)}
      </div>
    </section>`;
}

// 게임 한 줄의 내용(A~E 글자와 공 6개). inside(고른 10개나 통계 번호 목록)를 주면 그 안에 없는 번호를 테두리만 있는 공으로 그린다.
const gameCells = (g, i, inside = null) =>
  `<span class="slot">${SLOTS[i % 5]}</span><span class="row">${g.map((n) => ball(n, inside && !inside.includes(n) ? 'out' : '')).join('')}</span>`;
const gameRow = (g, i, inside = null) => `<li>${gameCells(g, i, inside)}</li>`;

const actionsHtml = (kind) => `
      <div class="actions">
        <button class="btn" type="button" data-act="redraw" data-kind="${kind}" aria-label="${MODE_NAME[kind]} 번호 다시 뽑기">번호 다시 뽑기</button>
        <button class="btn" type="button" data-act="copy" data-kind="${kind}" aria-label="${MODE_NAME[kind]} 번호 복사">번호 복사</button>
      </div>
      <p class="msg" id="msg-${kind}" aria-live="polite"></p>`;

// 고른 번호 10개에서 1~2개만 넣고 나머지는 다른 35개에서 뽑은 5게임
function mixHtml() {
  const games = state.games.m;
  const pool = poolNumbers();
  const fresh = state.fresh.includes('m') ? ' fresh' : '';
  return `
    <section class="card" aria-labelledby="gm-h">
      <div class="card-head">
        <h2 id="gm-h">${MODE_NAME.m}<span class="range">${games.length}게임</span></h2>
        <p class="hint">고른 10개에서는 1~2개만 넣고, 나머지는 다른 번호 35개에서 무작위로 뽑아요. 테두리만 있는 공이 다른 35개에서 뽑은 번호예요.</p>
      </div>
      <ol class="games${fresh}">
        ${games.map((g, i) => gameRow(g, i, pool)).join('')}
      </ol>${actionsHtml('m')}
    </section>`;
}

// 통계 조합: 구간 4개마다 한 게임 + 네 구간의 번호를 모두 모은 한 게임. 게임 위에 어느 구간인지 적는다(계산은 makeStatGames).
function statHtml() {
  const games = state.games.t;
  const lists = statLists();
  const fresh = state.fresh.includes('t') ? ' fresh' : '';
  return `
    <section class="card" aria-labelledby="gt-h">
      <div class="card-head">
        <h2 id="gt-h">${MODE_NAME.t}<span class="range">${games.length}게임</span></h2>
        <p class="hint">구간마다 한 게임씩, 그 구간에서 많이 나온 5개와 적게 나온 10개(통계 화면의 15개) 가운데 4개, 그 밖의 번호에서 2개를 무작위로 뽑아요. 마지막 게임은 네 구간의 번호를 모두 모아 같은 방법으로 뽑아요. 테두리만 있는 공이 그 밖에서 뽑은 번호예요. 많이·적게 나온 번호를 넣어도 당첨 확률은 그대로예요.</p>
      </div>
      <ol class="games stat${fresh}">
        ${games
          .map((g, i) => `<li class="from"><span class="src">${lists[i].label}</span> ${gameCells(g, i, lists[i].numbers)}</li>`)
          .join('')}
      </ol>${actionsHtml('t')}
    </section>`;
}

// AI 추천 조합: 과거 출현 횟수를 쓰지 않고, 번호 45개를 10게임에 고르게 퍼뜨린다(계산은 makeSpreadGames).
function spreadHtml() {
  const games = state.games.w;
  const fresh = state.fresh.includes('w') ? ' fresh' : '';
  const sheet = (start) => `
    <div class="sheet">
      <h3>용지 ${start / 5 + 1}</h3>
      <ol class="games${fresh}">
        ${games
          .slice(start, start + 5)
          .map((g, i) => gameRow(g, i))
          .join('')}
      </ol>
    </div>`;
  return `
    <section class="card" aria-labelledby="gw-h">
      <div class="card-head">
        <h2 id="gw-h">${MODE_NAME.w}<span class="range">${SPREAD_GAMES}게임</span></h2>
        <p class="hint">번호 45개를 모두 쓰고, 어느 두 게임도 번호가 2개 이상 겹치지 않게 뽑았어요. 1등 확률은 그대로지만, 10게임 중 한 게임이라도 5등 이상이 될 가능성은 아무렇게나 뽑은 10게임(약 21%)보다 조금 높은 약 23%예요.</p>
      </div>
      <div class="sheets">${sheet(0)}${sheet(5)}</div>${actionsHtml('w')}
      <details>
        <summary>어떻게 정한 조합인가요?</summary>
        <div class="explain">
          <p>AI가 당첨 번호를 맞히는 것은 아니에요. AI 세 가지에 물어 의견이 모인 '뽑는 규칙'이고, 번호는 그 규칙대로 이 기기에서 무작위로 뽑아요.</p>
          <p>과거에 많이 나온 번호나 적게 나온 번호는 다음 추첨과 관계가 없어서 이 조합에는 쓰지 않았어요. 10게임을 한 묶음으로 보고 번호가 되도록 겹치지 않게 퍼뜨렸어요.</p>
          <p>번호 45개를 모두 써요. 30개는 한 번, 15개는 두 번 나오고, 어느 두 게임도 번호가 1개까지만 겹쳐요. 그래서 당첨 번호 6개는 언제나 이 10게임 어딘가에 들어 있어요(한 게임에 3개 이상 모여야 당첨이에요).</p>
          <p>이렇게 하면 한 게임이라도 5등 이상이 될 가능성이 약 21%에서 약 23%로 조금 올라요. 여러 게임이 한꺼번에 맞는 일이 그만큼 줄어든 것이라, 1등 확률(10게임에 814,506분의 1)과 평균적으로 당첨되는 게임 수는 그대로예요.</p>
          <p>1~31번으로만 된 게임은 넣지 않았어요. 1,255회까지 당첨 번호가 모두 31 이하였던 110번의 추첨에서는 당첨된 게임 수가 확률로 계산한 수보다 4~8% 많았어요. 날짜로 번호를 고르는 사람이 많아서로 보여요. 1~3등은 당첨금을 나눠 갖기 때문에, 이런 조합을 피하면 같이 당첨되는 사람이 조금 적을 수 있어요. 4·5등 당첨금은 정해져 있어요.</p>
          <p>'번호 다시 뽑기'를 누르면 같은 규칙으로 새로 뽑아요.</p>
        </div>
      </details>
    </section>`;
}

// ── 두 분석 칸(번호대 패턴, 출현율 패턴)이 함께 쓰는 글 ───────────────────────────────
// 표의 '과거 기록' 칸: 지난 회차와 같은 개수였던 경우가 몇 번이고, 그다음 회차가 예상과 같았던 것이 몇 번인지
const recordText = (band) =>
  band.cases === 0 ? '같은 경우 없음' : `${band.cases}회 중 ${band.hits}회${band.cases < 5 ? '<small>자료 적음</small>' : ''}`;
// 펼쳐 보는 설명의 칸별 집계. 고른 개수는 굵게, 기록에 한 번도 없었어도(0회) 적는다.
const tallyItems = (bands) =>
  bands
    .map((band) => {
      const seen = band.tally
        .map((count, k) => (k === band.predicted ? `<b>${k}개 ${count}회</b>` : count ? `${k}개 ${count}회` : ''))
        .filter(Boolean)
        .join(' · ');
      const text = band.cases ? seen : `같은 경우 없음 · <b>${band.predicted}개</b>로 예상`;
      return `<li><span class="band">${band.label} · ${band.previous}개 나온 뒤</span><span>${text}</span></li>`;
    })
    .join('');
// 아주 드문 구성이 0.0%로 보이지 않게 한다
const oddsText = (odds) => (odds * 100 < 0.05 ? '0.1%보다 낮아요' : `${pct(odds)}예요`);
// 받아 둔 기록이 1년(52회)보다 짧으면 본 만큼만 적는다
const spanText = (p) => (p.len >= PATTERN_WINDOW ? '최근 1년' : `최근 ${p.len}회`);
const rangeText = (p) => (p.from === p.to ? `${p.to}회` : `${p.from}~${p.to}회`);
const lateHtml = (p) => `<p class="hint late">${p.nextNo}회는 이미 추첨이 끝났어요. 당첨번호가 들어오면 그다음 회차 예상으로 바뀌어요.</p>`;

// ── 패턴 분석결과에 쓰는 글 ───────────────────────────────
// 최근 10회의 개수를 옛 회차부터 한 줄로 적는다. 맨 오른쪽(가장 새 회차, to회)은 굵게. 10개면 다섯 개씩 띄운다.
// 화면 읽기 프로그램에는 어느 회차부터 어느 회차까지인지와 개수 하나하나가 읽히게 이름을 붙인다.
const flowHtml = (recent, to) => {
  const said = recent.map((count) => `${count}개`).join(', ');
  const label = recent.length > 1 ? `${to - recent.length + 1}회부터 ${to}회까지 차례로 ${said}` : `${to}회 ${said}`;
  return `<span class="flow${recent.length === 10 ? ' halves' : ''}" role="img" aria-label="${label}">${recent
    .map((count, i) => (i === recent.length - 1 ? `<b>${count}</b>` : `<span>${count}</span>`))
    .join('')}</span>`;
};
// 패턴 칸 위에 적을 안내(받는 중·멈춤·예상이 달라짐)를 지금 상태로 고른다
const noticeNow = () => patternNotice({ remote: REMOTE, full: state.pattern.full, deep: state.deep, changed: state.deepNote });
const noticeKey = (notice) => `${notice.wait}${notice.changed ? '+' : ''}`;
// 한 구간의 집계: 나온 개수만 0개부터 적는다. pick(이번에 고른 개수)은 굵게 적고, 한 번도 안 나왔어도(0회) 적는다.
const stepHtml = (step, pick = -1) => {
  const seen = step.tally
    .map((count, k) => (k === pick ? `<b>${k}개 ${count}회</b>` : count ? `${k}개 ${count}회` : ''))
    .filter(Boolean)
    .join(' · ');
  return `<span class="step"><span class="span">${step.span}회</span>${seen} <small>차이 ${step.lead}회(기준 ${step.gap}회)</small></span>`;
};
// 펼쳐 보는 설명: 번호대마다 거친 구간들(짧은 것부터). 정한 구간에만 고른 개수를 굵게 적는다.
const pathItems = (p) =>
  p.bands
    .map((band) => {
      const verdict = band.clear ? `최근 ${band.span}회에서 정함` : `${band.span}회까지 봐도 차이가 작음`;
      const steps = band.steps.map((step, i) => stepHtml(step, i === band.steps.length - 1 ? band.predicted : -1)).join('');
      return `<li><span class="band">${band.label} · ${verdict}</span>${steps}</li>`;
    })
    .join('');

// 패턴 분석결과: 번호대마다 최근 10회부터 500회까지 넓혀 보며 다음 회차의 개수를 예상하고, 그 개수대로 5게임을 뽑는다.
// late: 예상한 회차의 추첨은 끝났는데 그 결과가 아직 기록에 없을 때
function patternHtml(late) {
  const p = state.pattern;
  const review = state.patternReview;
  const fresh = state.fresh.includes('p') ? ' fresh' : '';
  const shown = p.bands[0].recent.length; // 보통 10. 기록이 10회도 안 되면 그만큼만
  const rows = p.bands
    .map(
      (band) => `
        <tr>
          <th scope="row">${band.label}</th>
          <td>${flowHtml(band.recent, p.to)}</td>
          <td class="pick">${band.predicted}개${band.adjusted ? '<small>합 맞춤</small>' : ''}</td>
          <td class="seen">${band.span}회 중 ${band.hits}회${band.clear ? '' : '<small>차이 작음</small>'}</td>
        </tr>`,
    )
    .join('');
  // 번호대(공 색 구간)별로 묶어 세로선으로 나눈다. 한 묶음은 같은 색 공이다.
  const grouped = (g) =>
    BANDS.map((_, b) => g.filter((n) => bandOf(n) === b))
      .filter((numbers) => numbers.length)
      .map((numbers) => `<span class="grp">${numbers.map((n) => ball(n)).join('')}</span>`)
      .join('');
  // 볼 수 있었던 가장 넓은 구간과, 기록이 모자라 아직 못 본 구간(기록이 500회보다 짧을 때 안내에 쓴다)
  const widest = PATTERN_SPANS.filter((span) => span <= p.len).pop() ?? p.len;
  const missing = PATTERN_SPANS.filter((span) => span > p.len).join('·');
  // 칸 위의 안내: 기록을 더 받아 예상이 달라졌는지(번호를 새로 뽑았다), 아직 못 본 구간이 왜 있는지
  const notice = noticeNow();
  shownNotice = noticeKey(notice);
  const waitText = {
    '': '',
    loading: `${missing}회를 보려면 기록이 더 필요해서(지금 ${p.len}회) 받는 중이에요. 30초쯤 걸려요. 더 받은 기록으로 예상이 달라지면 아래 번호도 새로 뽑아요.`,
    stopped: `${missing}회를 보려면 기록이 더 필요한데(지금 ${p.len}회) 이번에는 다 받지 못했어요. 다음에 열 때 이어서 받아요.`,
    short: `기록이 ${p.len}회뿐이라 ${widest}회까지만 봤어요.`,
  }[notice.wait];
  const leadText = notice.changed
    ? '기록을 더 받아 더 넓은 구간까지 살펴보니 예상이 달라져서 번호를 새로 뽑았어요.'
    : notice.wait === 'loading' || notice.wait === 'stopped'
      ? `지금은 최근 ${widest}회까지만 봤어요.`
      : '';
  const noticeText = [leadText, waitText].filter(Boolean).join(' ');
  const noticeNote = noticeText ? `<p class="hint more" role="status">${noticeText}</p>` : '';
  // 표를 읽는 법(칸마다 한 줄). 맞춘 칸과 차이가 작은 칸이 있을 때만 그 설명을 붙인다.
  const sample = p.bands[0];
  const reading = [
    shown > 1
      ? `<li><b>최근 ${shown}회</b> ${p.to - shown + 1}~${p.to}회에 회차마다 나온 개수예요. 굵은 숫자가 ${p.to}회예요.</li>`
      : `<li><b>최근 1회</b> ${p.to}회에 나온 개수예요.</li>`,
    `<li><b>살펴본 기록</b> 예상한 개수가 그 구간에서 나온 횟수예요. ${sample.label}번은 최근 ${sample.span}회 가운데 ${sample.predicted}개가 나온 회차가 ${sample.hits}회였어요.</li>`,
  ];
  const adjusted = p.bands.filter((band) => band.adjusted);
  if (adjusted.length) {
    reading.push(
      `<li><b>합 맞춤</b> 가장 잦았던 개수는 번호대 순서대로 ${p.bands.map((band) => band.top).join('·')}개라서, 그대로 더하면 ${p.topSum}개예요. 번호는 6개라서 ${adjusted.map((band) => `${band.label}번을 ${band.predicted}개로`).join(', ')} 맞췄어요.</li>`,
    );
  }
  if (p.bands.some((band) => !band.clear)) {
    reading.push(`<li><b>차이 작음</b> ${widest}회까지 넓혀 봐도 가장 잦은 개수와 둘째로 잦은 개수의 차이가 작았어요.</li>`);
  }
  const checked = review.n
    ? `<p>지난 ${review.n}회(${review.from}~${review.to}회)마다 그 직전 기록만으로 같은 방법을 써 보니, 번호대 다섯 칸이 모두 맞은 회차는 ${review.exact}번이고 한 회차에 평균 ${review.average.toFixed(1)}칸이 맞았어요.</p>`
    : '';
  const c = PATTERN_CHECK;
  const gaps = PATTERN_SPANS.map((span) => `${span}회에서는 ${patternGap(span)}회`).join(', ');
  const lateNote = late ? lateHtml(p) : '';
  const oddsIs = oddsText(p.odds);
  return `
    <section class="card pattern" aria-labelledby="gp-h">
      <div class="pattern-head">
        <h2 id="gp-h">패턴 분석결과<span class="range">${PATTERN_GAMES}게임</span></h2>
      </div>
      <p class="hint">번호대마다 최근 ${PATTERN_SPANS[0]}회에 몇 개씩 나왔는지 보고, 가장 잦은 개수가 뚜렷하지 않으면 ${PATTERN_SPANS.slice(1).join('·')}회로 넓혀 ${p.nextNo}회를 예상했어요. 재미로 보는 예상이고, 패턴을 분석해도 당첨 확률이 높아지지는 않아요.</p>
      ${noticeNote}
      ${lateNote}
      <table class="bands flowed">
        <thead>
          <tr><th scope="col">번호대</th><th scope="col">최근 ${shown}회</th><th scope="col">${p.nextNo}회 예상</th><th scope="col">살펴본 기록</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <ul class="reading">${reading.join('')}</ul>
      <div class="sheet">
        <div class="card-head">
          <h3>예상한 개수대로 뽑은 ${PATTERN_GAMES}게임</h3>
          <p class="hint">번호대는 공 색과 같아요. 세로선은 번호대가 바뀌는 자리예요.</p>
        </div>
        <ol class="games banded${fresh}">
          ${state.games.p.map((g, i) => `<li><span class="slot">${SLOTS[i]}</span><span class="row">${grouped(g)}</span></li>`).join('')}
        </ol>
      </div>
      <div class="actions">
        <button class="btn" type="button" data-act="redraw" data-kind="p" aria-label="패턴 분석 번호 다시 뽑기">번호 다시 뽑기</button>
        <button class="btn" type="button" data-act="copy" data-kind="p" aria-label="패턴 분석 번호 복사">번호 복사</button>
      </div>
      <p class="msg" id="msg-p" aria-live="polite"></p>
      <details>
        <summary>어떻게 분석했고, 얼마나 맞았나요?</summary>
        <div class="explain">
          <p>번호대마다 최근 ${PATTERN_SPANS[0]}회에 0개, 1개, 2개…가 나온 회차 수를 세요. 가장 잦은 개수가 둘째로 잦은 개수보다 뚜렷이 많으면 그 구간에서 멈추고, 아니면 ${PATTERN_SPANS.slice(1).join('회, ')}회로 넓혀요. 끝까지 뚜렷하지 않으면 가장 넓은 구간의 집계를 써요.</p>
          <p>'뚜렷하다'는 이 추첨기가 정한 기준이에요. 차이가 ${gaps} 이상일 때예요. 통계로 검증한 기준은 아니에요.</p>
          <p>번호는 6개라서 다섯 번호대의 합이 6개여야 해요. 정한 구간의 집계에 추첨 방식상 나올 확률을 2회분만큼 섞어 번호대별 가능성을 내고, 합이 6개인 구성 가운데 가능성이 가장 큰 것을 골라요. 그래서 가장 잦은 개수의 합이 6개가 아니면 몇몇 번호대의 개수가 달라져요(합 맞춤). 번호대 안에서는 번호를 고르게 무작위로 뽑아요.</p>
          <p>많은 회차를 볼수록 추첨 방식상 원래 흔한 개수가 가장 잦게 나오는 편이에요. 번호가 고르게 뽑히면 공이 10개인 번호대는 1개(${pct(bandChance(0, 1))})가, 공이 5개인 41~45번은 0개(${pct(bandChance(4, 0))})가 가장 흔해요. 그래서 넓은 구간에서 정해진 칸은 특별한 흐름이라기보다 원래 흔한 개수인 때가 많아요.</p>
          ${checked}
          <p>${c.from}~${c.to}회 ${c.n.toLocaleString('ko-KR')}회에 같은 방법을 써 보면(회차마다 그 직전 기록만 썼어요) 다섯 칸이 모두 맞은 회차는 ${c.exact}번(${pct(c.exact / c.n)})이고, 한 회차에 평균 ${(c.matched / c.n).toFixed(1)}칸이 맞았어요. 번호가 고르게 뽑힐 때 가장 흔한 구성 하나가 그대로 나올 확률이 ${pct(p.bestOdds)}예요. 이 방법으로 더 잘 맞힌다는 근거는 찾지 못했어요. 번호 6개가 아니라 번호대별 개수만 견준 결과예요.</p>
          <p>번호가 고르게 뽑힌다고 보면 이번 예상(${p.predicted.join('·')})이 그대로 나올 확률은 ${oddsIs}. 가장 흔한 구성도 ${pct(p.bestOdds)}라서, 다섯 칸이 모두 맞는 일은 드물어요.</p>
          <p><b>번호대별로 넓혀 본 집계</b> 굵은 글씨가 이번에 예상한 개수예요.</p>
          <ul class="tallies paths">${pathItems(p)}</ul>
        </div>
      </details>
    </section>`;
}

// 출현율 패턴 분석결과: 당첨 번호가 '직전 100회에 몇 % 나온 번호'였는지의 흐름으로 다음 회차의 출현율 구간별 개수를 예상하고,
// 그 개수대로 5게임을 뽑는다(계산은 analyzeRatePattern·makeRateGames). late는 patternHtml과 같다.
function rateHtml(late) {
  const p = state.rate;
  const c = RATE_CHECK;
  const pool = poolNumbers();
  const fresh = state.fresh.includes('r') ? ' fresh' : '';
  const span = spanText(p);
  // 고른 10개를 게임마다 1~2개 넣을 수 있는 구성인지(거의 늘 그렇다). 아니면 고른 번호는 따지지 않는다.
  const usePool = ratePoolWays(p.groups, p.predicted, pool) >= RATE_GAMES;
  const cell = (n, rate, extra = '') => `<span class="cell">${ball(n, extra)}<small>${rate}%</small></span>`;
  const rows = p.bands
    .map(
      (band) => `
        <tr>
          <th scope="row">${band.label}<small>번호 ${band.size}개</small></th>
          <td>${band.previous}개</td>
          <td class="pick">${band.predicted}개</td>
          <td>${recordText(band)}</td>
        </tr>`,
    )
    .join('');
  // 표의 '과거 기록'을 읽는 법은 같았던 경우가 가장 많은 구간을 예로 든다
  const eg = p.bands.reduce((most, band) => (band.cases > most.cases ? band : most), p.bands[0]);
  const reading = eg.cases
    ? `과거 기록 읽는 법: ${span} 동안 출현율 ${eg.label} 번호가 ${p.to}회처럼 ${eg.previous}개 나온 회차는 그 전에 ${eg.cases}번 있었어요. 그 바로 다음 회차에 이번 예상과 같은 ${eg.predicted}개가 나온 것은 ${eg.hits}번이에요.`
    : `견줄 회차가 아직 없어서, 지금 구간마다 든 번호 수만으로 가장 흔한 개수를 골랐어요.`;
  const games = state.games.r
    .map(
      (g, i) =>
        `<li><span class="slot">${SLOTS[i]}</span><span class="row">${g.map((n) => cell(n, p.counts[n], usePool && !pool.includes(n) ? 'out' : '')).join('')}</span></li>`,
    )
    .join('');
  const gamesHint = usePool
    ? '공 아래 숫자는 그 번호의 출현율이에요. 색이 찬 공은 첫 화면에서 고른 10개에 든 번호이고, 게임마다 1~2개가 들어가게 뽑았어요.'
    : `공 아래 숫자는 그 번호의 출현율이에요. 이번 구성으로는 고른 10개를 게임마다 1~2개씩 넣어 서로 다른 ${RATE_GAMES}게임을 만들 수 없어서, 고른 번호는 따지지 않았어요.`;
  const same = p.predicted.join() === p.common.join();
  const versus = same
    ? `이번 예상(${p.predicted.join('·')})은 지금 구간마다 든 번호 수만 놓고 봐도 가장 흔한 구성이에요. 그래도 그대로 나올 확률은 ${oddsText(p.odds)}.`
    : `번호가 고르게 뽑힌다고 보면 이번 예상(${p.predicted.join('·')})이 그대로 나올 확률은 ${oddsText(p.odds)}. 지금 구간마다 든 번호 수만 놓고 본 가장 흔한 구성(${p.common.join('·')})도 ${pct(p.bestOdds)}라서, 다섯 구간이 모두 맞는 일은 드물어요.`;
  const picking = usePool
    ? '구간별 개수가 예상과 같고 고른 번호가 1~2개 든 모든 조합 가운데서'
    : '구간별 개수가 예상과 같은 모든 조합 가운데서';
  const share = (x) => `${((x / c.n) * 100).toFixed(1)}%`;
  const groupItems = p.bands
    .map(
      (band, b) =>
        `<li><span class="band">${band.label} · ${band.size}개</span><span>${p.groups[b].length ? p.groups[b].join(', ') : '지금은 없어요'}</span></li>`,
    )
    .join('');
  return `
    <section class="card pattern" aria-labelledby="gr-h">
      <div class="pattern-head">
        <h2 id="gr-h">출현율 패턴 분석결과<span class="range">${RATE_GAMES}게임</span></h2>
      </div>
      <p class="hint">출현율은 그 번호가 직전 ${RATE_WINDOW}회에 나온 비율이에요. ${span}(${rangeText(p)}) 동안 당첨 번호가 어떤 출현율의 번호였는지를 세어 ${p.nextNo}회를 예상했어요. 재미로 보는 예상이에요. 출현율은 다음 회차에 나올 확률이 아니고, 높든 낮든 당첨 확률은 그대로예요.</p>
      ${late ? lateHtml(p) : ''}
      <div class="group">
        <h3>${p.to}회 당첨 번호의 추첨 전 출현율</h3>
        <ul class="balls win">${p.latest.map((x) => `<li>${ball(x.n)}<small>${x.rate}%</small></li>`).join('')}</ul>
      </div>
      <table class="bands">
        <thead>
          <tr><th scope="col">출현율</th><th scope="col">${p.to}회</th><th scope="col">${p.nextNo}회 예상</th><th scope="col">과거 기록</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="hint">출현율 아래 작은 글은 지금 그 구간에 든 번호 수예요. ${reading}</p>
      <div class="sheet">
        <div class="card-head">
          <h3>예상한 개수대로 뽑은 ${RATE_GAMES}게임</h3>
          <p class="hint">${gamesHint}</p>
        </div>
        <ol class="games rated${fresh}">
          ${games}
        </ol>
      </div>${actionsHtml('r')}
      <p class="hint">${c.from}~${c.to}회 ${c.n.toLocaleString('ko-KR')}회에 같은 방법을 써 보니, 회차마다 번호 수만으로 가장 흔한 구성을 고른 것보다 덜 맞았어요(다섯 구간이 모두 맞은 회차 ${c.exact}번 대 ${c.commonExact}번).</p>
      <details>
        <summary>어떻게 분석했고, 얼마나 맞았나요?</summary>
        <div class="explain">
          <p>번호마다 추첨 직전 ${RATE_WINDOW}회에 몇 번 나왔는지를 세요. ${RATE_WINDOW}회 중 14번 나왔으면 14%예요. 모든 번호가 똑같이 나왔다면 13.3%씩이에요. 지금은 번호가 이렇게 나뉘어 있어요.</p>
          <ul class="tallies">${groupItems}</ul>
          <p>구간마다 ${span} 동안 ${p.to}회와 같은 개수가 나온 바로 다음 회차에 몇 개가 나왔는지 셌어요. 굵은 글씨가 이번에 고른 개수예요.</p>
          <ul class="tallies">${tallyItems(p.bands)}</ul>
          <p>구간에 든 번호 수는 회차마다 달라요. 번호가 많은 구간에서는 원래 더 많이 나오기 때문에, 먼저 지금 번호 수로 따져 잘 나오는 구성을 잡고, 지난 기록에서 그 기대보다 더 자주 나온 개수 쪽으로 옮겨요. 견줄 기록이 적을수록 덜 옮겨요. 다섯 구간의 합은 6개로 맞춰요.</p>
          <p>${versus}</p>
          <p>${c.from}~${c.to}회 ${c.n.toLocaleString('ko-KR')}회에 같은 방법을 써 봤어요(회차마다 그 직전 기록만 썼어요). 다섯 구간이 모두 맞은 회차는 ${c.exact}번(${share(c.exact)})이고, 한 회차에 다섯 구간 중 평균 ${(c.matched / c.n).toFixed(1)}개가 맞았어요. 번호 수만으로 가장 흔한 구성을 골랐다면 ${c.commonExact}번(${share(c.commonExact)}), 평균 ${(c.commonMatched / c.n).toFixed(1)}개예요. 이 검증에서는 번호 수만으로 고른 쪽이 더 많이 맞았어요. 번호 6개가 아니라 구간별 개수만 견준 결과예요.</p>
          <p>${RATE_WINDOW + 1}~${c.to}회에서 번호 하나가 그 회차에 당첨된 비율은 출현율 구간에 따라 ${Math.min(...c.shares).toFixed(1)}~${Math.max(...c.shares).toFixed(1)}%로 큰 차이가 없었어요(${p.bands.map((band, b) => `${band.label} ${c.shares[b].toFixed(1)}%`).join(', ')}). 많이 나온 번호든 적게 나온 번호든 다음 회차에 나올 가능성은 같아요.</p>
          <p>${picking} 무작위로 ${RATE_GAMES}게임을 뽑아요. '번호 다시 뽑기'를 누르면 같은 조건으로 새로 뽑아요.</p>
        </div>
      </details>
    </section>`;
}

// 공개판에서 받아 둔 기록이 모자란 동안 출현율 패턴 자리에 두는 안내(더 받으면 분석으로 바뀐다)
function rateWaitHtml() {
  return `
    <section class="card pattern" aria-labelledby="gr-h">
      <div class="pattern-head">
        <h2 id="gr-h">출현율 패턴 분석결과<span class="range">${RATE_GAMES}게임</span></h2>
      </div>
      <p class="hint">이 분석에는 최근 ${RATE_NEED}회 기록이 필요해요. 이 기기에 받아 둔 기록은 ${state.official.length}회라서, 동행복권에서 더 받으면 여기에 나와요. 인터넷에 연결돼 있으면 자동으로 받아 와요. 잠시 뒤에도 그대로면 앱을 다시 열어 주세요.</p>
    </section>`;
}

function renderDraw() {
  const latest = lastNo();
  drawnFor = expectedLatestNo(Date.now());
  const stale = drawnFor > latest;
  $('view-draw').innerHTML = [
    stale ? noticeHtml(latest + 1) : '',
    state.manual.length ? manualHtml() : '',
    poolHtml(),
    '<button class="btn primary" type="button" data-act="redraw" data-kind="mtwpr">모두 다시 뽑기</button>',
    '<p class="msg" id="msg-all" aria-live="polite"></p>',
    mixHtml(),
    statHtml(),
    spreadHtml(),
    patternHtml(stale),
    state.rate ? rateHtml(stale) : rateShort() ? rateWaitHtml() : '',
    '<p class="foot">재미로 보는 번호예요. 어떤 6개 조합이든 1등 확률은 8,145,060분의 1로 같아요.</p>',
    '<p class="foot">당첨번호 출처: 동행복권</p>',
  ].join('');
  state.fresh = '';
}

// ── 통계 화면 ───────────────────────────────
function renderStats() {
  const a = state.analysis;
  // 전체 구간은 소수 첫째 자리까지, 회차 수가 적은 구간은 정수로(지나치게 정밀해 보이지 않게)
  const rateText = (x, w) => (Number.isFinite(w.size) ? `${Math.round(x.rate * 100)}%` : pct(x.rate));
  const capRow = (w, list, cls) =>
    `<ul class="balls${cls ? ' ' + cls : ''}">${list
      .map((x) => `<li>${ball(x.n)}<small class="rate">${rateText(x, w)}</small><small>${x.count}회</small></li>`)
      .join('')}</ul>`;
  const windows = a.windows
    .map(
      (w) => `
        <section class="card" aria-labelledby="w-${w.key}">
          <h2 id="w-${w.key}">${w.label}<span class="range">${w.from}~${w.to}회</span></h2>
          <div class="group"><h3>많이 나온 5개</h3>${capRow(w, w.hot, '')}</div>
          <div class="group"><h3>적게 나온 10개</h3>${capRow(w, w.cold, 'ten')}</div>
        </section>`,
    )
    .join('');
  const wins = (x) => {
    const names = x.windows.map((i) => WINDOW_SHORT[i]).join(', ');
    const cells = WINDOW_SHORT.map((name, i) => `<span aria-hidden="true"${x.windows.includes(i) ? ' class="on"' : ''}>${name}</span>`).join('');
    return `<span class="wins" role="group" aria-label="든 목록: ${names || '없음'}">${cells}</span>`;
  };
  const overlapList = (list) =>
    `<ul class="overlap">${list.map((x) => `<li>${ball(x.n)}${wins(x)}<span class="count">목록 ${x.overlap}개</span></li>`).join('')}</ul>`;
  $('view-stats').innerHTML = `
    <p class="lead">1~${a.upTo}회의 당첨번호 6개만 셌어요(보너스 번호 제외). 공 아래 윗줄은 그 구간에서 나온 비율, 아랫줄은 나온 횟수예요. 고르게 나온다면 번호마다 13.3%예요(한 회에 45개 중 6개).</p>
    ${windows}
    <section class="card" aria-labelledby="ov-h">
      <div class="card-head">
        <h2 id="ov-h">겹친 횟수로 고른 10개</h2>
        <p class="hint">상위 5개 목록 4개, 하위 10개 목록 4개에 각각 몇 개나 들었는지 세어 많은 순으로 5개씩 골랐어요. 진하게 보이는 칸이 그 번호가 든 구간이에요. 상위와 하위는 따로 고르기 때문에, 여기 뽑힌 번호가 위의 구간별 목록에서는 반대쪽에 들어 있을 수도 있어요. 최종 5개에 양쪽 다 뽑힌 번호만 한쪽으로 정리해요.</p>
      </div>
      <div class="group"><h3><span class="tag hot">상위</span>많이 나온 쪽</h3>${overlapList(a.pool.hot)}</div>
      <div class="group"><h3><span class="tag cold">하위</span>적게 나온 쪽</h3>${overlapList(a.pool.cold)}</div>
      <details>
        <summary>횟수가 같거나 양쪽에 뽑혔을 때 고르는 순서</summary>
        <ol>
          <li>한 구간 안에서 나온 횟수가 같으면, 상위는 더 최근에 나온 번호를, 하위는 더 오래 안 나온 번호를 먼저 골라요. 그래도 같으면 작은 번호가 먼저예요.</li>
          <li>겹친 횟수가 같으면 더 최근 구간(10회, 30회, 100회, 전체 순) 목록에 든 번호가 먼저예요. 그래도 같으면 전체 출현 횟수(상위는 많은 쪽, 하위는 적은 쪽), 그다음 작은 번호 순이에요.</li>
          <li>한 번호가 상위와 하위 양쪽에 들면 겹친 횟수가 큰 쪽에 두고, 같으면 더 최근 구간에 든 쪽에 둬요. 빈자리는 다음 번호로 채워요.</li>
        </ol>
      </details>
    </section>`;
}

// ── 지난 10회 화면 ───────────────────────────────
function renderReview() {
  const r = state.review;
  if (r.length === 0) {
    $('view-review').innerHTML = '<p class="lead">지난 회차를 되돌아볼 만큼 기록이 아직 없어요.</p>';
    return;
  }
  const avg = r.reduce((sum, x) => sum + x.hits, 0) / r.length;
  const sideTag = (side) => (side ? `<span class="tag ${side}">${side === 'hot' ? '상위' : '하위'}</span>` : '');
  const cards = r
    .map((item) => {
      const cells = item.perNumber.map((p) => `<li>${ball(p.n)}<small>${pct(p.rateAll)}</small>${sideTag(p.side)}</li>`).join('');
      const bonus = item.bonus ? `<li class="bonus">${ball(item.bonus, 'sm')}<small>보너스</small></li>` : '';
      const rows = item.perNumber
        .map(
          (p) => `
            <tr>
              <td>${p.n}번${sideTag(p.side)}</td>
              <td>${pct(p.rateAll)}<small>${p.countAll}/${item.prior}</small></td>
              <td>${p.rankAll}위</td>
              ${p.windows.map((w) => `<td>${w.count}</td>`).join('')}
            </tr>`,
        )
        .join('');
      return `
        <section class="card" aria-labelledby="r-${item.no}">
          <h2 id="r-${item.no}">${item.no}회<span class="range">${item.date.replaceAll('-', '.')}</span></h2>
          <ul class="balls six">${cells}${bonus}</ul>
          <p class="hits">추첨 전에 고른 10개 중 <b>${item.hits}개</b>가 나왔어요${item.hits ? ` (상위 ${item.hotHits}, 하위 ${item.coldHits})` : ''}.</p>
          <details>
            <summary>번호별 자세히 보기</summary>
            <div class="scroll-x">
              <table>
                <thead>
                  <tr><th scope="col">번호</th><th scope="col">전체</th><th scope="col">순위</th><th scope="col">100회</th><th scope="col">30회</th><th scope="col">10회</th></tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
            <p class="hint">전체는 ${item.prior}회까지 나온 비율과 횟수, 순위는 45개 번호 중 많이 나온 순(공동 순위), 100회·30회·10회는 직전 그 구간에서 나온 횟수예요.</p>
          </details>
        </section>`;
    })
    .join('');
  $('view-review').innerHTML = `
    <section class="card facts" aria-labelledby="facts-h">
      <h2 id="facts-h">추첨 전 확률</h2>
      <ul>
        <li>번호 하나가 한 회차에 뽑힐 확률은 13.33%예요(45개 중 6개). 어느 번호든 같아요.</li>
        <li>6개 조합이 그대로 나올 확률은 8,145,060분의 1이에요. 어느 회차, 어느 조합이든 같아요.</li>
        <li>공 아래 %는 그 회차 직전까지 그 번호가 실제로 나온 비율이에요. 그 회차와 그 뒤 기록은 쓰지 않았어요.</li>
      </ul>
      <p class="hint">최근 ${r.length}회에서는 추첨 전에 고른 10개 중 평균 ${avg.toFixed(1)}개가 나왔어요. 아무 번호나 10개 골랐을 때 기댓값은 1.33개예요. 10회는 우연에 크게 좌우되는 짧은 기록이에요.</p>
    </section>
    ${cards}`;
}

function renderStatus() {
  const last = state.draws[state.draws.length - 1];
  const next = Math.max(last[0], expectedLatestNo(Date.now())) + 1;
  const manual = state.manual.length ? ', 직접 넣은 회차 포함' : '';
  // 덩어리(span)마다 줄이 끊기지 않게 한다: 좁은 화면에서 '1월'과 '2일' 사이가 갈리지 않게
  const parts = [`${last[0]}회(${fmtDate(last[1])})까지 반영${manual}`, `다음 추첨 ${next}회 ${fmtDate(drawDate(next))}(토)`];
  if (state.syncNote) parts.push(state.syncNote);
  $('status').innerHTML = parts.map((part) => `<span>${escapeHtml(part)}</span>`).join(' · ');
}

function renderAll() {
  renderStatus();
  renderDraw();
  renderStats();
  renderReview();
  qrView.update(); // 결과를 기다리던 용지가 있으면 새 기록으로 다시 견준다
}

// ── 버튼과 입력 ───────────────────────────────
function refocus(selector) {
  document.querySelector(selector)?.focus({ preventScroll: true });
}

async function copyGames(kind) {
  const msg = $(`msg-${kind}`);
  try {
    await navigator.clipboard.writeText(gamesText(MODE_NAME[kind], state.games.basis, state.games[kind]));
    msg.textContent = `${MODE_NAME[kind]} ${state.games[kind].length}게임을 복사했어요.`;
  } catch {
    msg.textContent = '복사하지 못했어요. 번호를 길게 눌러 직접 복사해 주세요.';
  }
}

// 다시 계산해 그린다. 못 하면(난수 고장 등) 옛 화면이 남아 엉뚱한 회차에 번호를 넣게 되므로,
// 다시 불러오는 안내로 바꾸고 false를 준다. 아직 돌고 있는 받기·확인이 그 안내를 덮어쓰지 못하게 한다.
function refresh() {
  try {
    recompute();
    renderAll();
    return true;
  } catch (err) {
    startCount += 1;
    showFailure('화면을 새로 그리지 못했어요', `다시 불러와 주세요. (${err.message})`);
    refocus('[data-act="retry"]');
    return false;
  }
}

function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const { act, kind } = btn.dataset;
  if (act === 'redraw') {
    try {
      drawGames(kind);
    } catch (err) {
      const msg = $(kind.length === 1 ? `msg-${kind}` : 'msg-all'); // 누른 단추 바로 아래에 알린다
      if (msg) msg.textContent = `${err.message}. 다시 눌러 주세요.`;
      return;
    }
    renderStatus();
    renderDraw();
    refocus(`[data-act="redraw"][data-kind="${kind}"]`);
  } else if (act === 'copy') {
    copyGames(kind);
  } else if (act === 'manual-remove') {
    state.manual = state.manual.slice(0, -1);
    state.draft = ['', '', '', '', '', ''];
    state.formError = '';
    if (!refresh()) return;
    if (!document.querySelector('[data-act="manual-remove"], #m1')) $('main').focus({ preventScroll: true });
    else refocus('[data-act="manual-remove"], #m1');
  } else if (act === 'retry') {
    btn.disabled = true;
    btn.textContent = '불러오고 있어요';
    start({ games: state.games, manual: state.manual, draft: state.draft });
  }
}

function onInput(e) {
  const m = /^m([1-6])$/.exec(e.target.id || '');
  if (m) state.draft[Number(m[1]) - 1] = e.target.value;
}

function onSubmit(e) {
  if (e.target.id !== 'manual-form') return;
  e.preventDefault();
  state.draft = [1, 2, 3, 4, 5, 6].map((i) => $(`m${i}`).value);
  const checked = checkEntry(state.draft);
  if (!checked.ok) {
    state.formError = checked.reason;
    $('manual-error').textContent = checked.reason;
    return;
  }
  state.manual = [...state.manual, { no: lastNo() + 1, numbers: checked.numbers }];
  state.draft = ['', '', '', '', '', ''];
  state.formError = '';
  if (!refresh()) return;
  refocus('#m1, [data-act="manual-remove"]');
}

let shownView = ''; // 지금 보이는 화면
function route() {
  const name = location.hash.replace('#', '');
  // 보여 줄 기록이 아직 없을 때는 안내가 있는 추첨 화면만 보여 준다
  const view = state.blocked || !VIEWS.includes(name) ? 'draw' : name;
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  if (view !== 'qr') qrView.stop(); // QR 화면을 떠나면 카메라를 끈다
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  // 화면이 바뀔 때만 맨 위로 올린다: 같은 화면에서 기록만 새로 받았을 때는 보던 자리를 지킨다
  if (view !== shownView) $('main').scrollTop = 0;
  shownView = view;
}

// ── 시작 ───────────────────────────────
function showFailure(title, detail) {
  state.blocked = true;
  route();
  $('status').textContent = title;
  $('view-draw').innerHTML = `
    <section class="card" aria-labelledby="fail-h">
      <div class="card-head">
        <h2 id="fail-h">${escapeHtml(title)}</h2>
        <p class="hint">${escapeHtml(detail)}</p>
      </div>
      <button class="btn" type="button" data-act="retry">다시 불러오기</button>
    </section>`;
}

function showLoading(got, want) {
  state.blocked = true;
  route();
  const percent = Math.min(100, Math.round((got / want) * 100));
  $('status').textContent = '동행복권에서 당첨번호를 받고 있어요.';
  $('view-draw').innerHTML = `
    <section class="card" aria-labelledby="load-h">
      <div class="card-head">
        <h2 id="load-h">당첨번호를 받고 있어요</h2>
        <p class="hint">${
          percent < 100
            ? `이 기기에서 처음 열 때만 몇 초 걸려요. 최근 ${want}회와 번호별 통계를 동행복권에서 받아 이 기기에 저장해요.`
            : '받은 번호와 통계를 정리하고 있어요.'
        }</p>
      </div>
      <progress max="100" value="${percent}" aria-label="받은 정도">${percent}%</progress>
    </section>`;
}

function showAll() {
  state.blocked = false;
  if (refresh()) route();
}

// 저장해 둔 기록이 쓸 만한지(모양이 맞고, 최근 100회 구간을 계산할 만큼 있는지)
function usableHistory(h) {
  if (!h || typeof h !== 'object' || !h.base || !Array.isArray(h.draws)) return false;
  const { upTo, counts } = h.base;
  if (!Number.isInteger(upTo) || upTo < 0) return false;
  if (!Array.isArray(counts) || counts.length !== 46 || counts.some((c) => !Number.isInteger(c) || c < 0)) return false;
  const { lastSeen } = h.base;
  if (lastSeen !== undefined && (!Array.isArray(lastSeen) || lastSeen.length !== 46 || lastSeen.some((c) => !Number.isInteger(c) || c < 0))) return false;
  if (checkDraws(h.draws, upTo + 1).length) return false;
  return h.draws.length >= 100 || upTo === 0;
}

function useHistory(history) {
  state.base = history.base;
  state.official = history.draws;
  store.set(HISTORY_KEY, { base: history.base, draws: history.draws, savedAt: new Date().toISOString() });
}

// 나왔어야 할 회차의 결과 시각(추첨일 밤 9시)에서 이틀 넘게 지났나
const overdue = (no) => Date.now() - Date.parse(`${drawDate(no)}T12:00:00Z`) > 2 * 86400000;

// 공개판: 동행복권에서 직접 받는다. 저장해 둔 기록이 있으면 먼저 보여 주고 새 회차만 확인한다.
// quiet: 화면을 다시 볼 때의 확인(recheck). 이미 보여 주고 있는 기록으로 새 회차만 확인하고,
// 달라진 것이 없으면 화면을 건드리지 않는다(치던 번호·커서·스크롤이 그대로 남게).
async function startRemote(mine, quiet = false) {
  const saved = quiet ? { base: state.base, draws: state.official } : store.get(HISTORY_KEY);
  const hasSaved = quiet || usableHistory(saved);
  state.deep = 'loading';
  if (hasSaved && !quiet) {
    state.base = saved.base;
    state.official = saved.draws;
    showAll();
  }
  try {
    const [remote, sync] = await Promise.all([import('./remote.js'), import('./sync-core.js')]);
    if (mine !== startCount) return;
    const site = {
      fetchAround: remote.fetchAround,
      fetchOlder: remote.fetchOlder,
      fetchNewer: remote.fetchNewer,
      fetchOfficialCounts: remote.fetchOfficialCounts,
      pause: remote.pause,
    };
    // 처음 받기(받아 둔 기록이 없을 때). 실패하면 오류를 던진다.
    const loadFresh = async () => {
      const { history, pending } = await sync.loadRecent({
        nowMs: Date.now(),
        ...site,
        onProgress: (got, want) => {
          if (mine === startCount) showLoading(got, want);
        },
      });
      if (mine !== startCount) return;
      adopt(history, pending);
    };
    // 받아 둔 기록이 있을 때 통째로 다시 받기. 새로 받은 것이 지금 것보다 오래된 회차에서 끝나면 쓰지 않고 오류를 던진다
    // (loadMore: 받아 둔 회차와 그 뒤에 직접 넣은 회차를 잃지 않게). stay: 보던 자리를 지킨다.
    const reload = async (stay) => {
      const more = await sync.loadMore({ history: { base: state.base, draws: state.official }, nowMs: Date.now(), ...site });
      if (mine !== startCount) return;
      adopt(more.history, more.pending, stay);
    };

    // 패턴 분석이 500회까지 볼 수 있게 더 오래된 회차를 채운다(새 회차 확인이 끝난 뒤에, 천천히)
    const older = { fetchOlder: remote.fetchOlder, fetchOfficialCounts: remote.fetchOfficialCounts, pause: remote.slowPause };
    if (!hasSaved) {
      showLoading(0, sync.KEEP);
      await loadFresh();
      await deepen(mine, sync, older);
      return;
    }
    const out = await sync.syncNewer({ history: { base: saved.base, draws: saved.draws }, nowMs: Date.now(), ...site });
    if (mine !== startCount) return;
    if (out.result === 'UPDATED') {
      adopt(out.history, out.pending);
    } else if (out.result === 'RELOAD' || (out.result === 'PENDING' && out.reason && overdue(out.expected))) {
      // 너무 오래 안 열었거나 며칠째 공식 통계와 안 맞으면, 통째로 다시 받아 본다
      await reload(false);
    } else if (out.result === 'PENDING') {
      // 이 값은 '결과가 아직 안 들어왔어요' 칸의 안내 글에만 쓰인다. 그 글이 달라지고 그 칸이 보일 때만
      // 새로 그린다(번호를 치고 있었다면 그 칸에 그대로 있게).
      const pending = out.reason ? out.expected : null;
      if (pending !== state.pending) {
        state.pending = pending;
        if (expectedLatestNo(Date.now()) > lastNo()) keepPlace(renderDraw);
      }
    }
    if (mine !== startCount) return;
    if (state.syncNote) {
      // 지난번에 확인하지 못했다고 적어 둔 말을 지운다
      state.syncNote = '';
      renderStatus();
    }
    // 예전 판이 받아 둔 기록(110회)은 출현율 패턴에 모자란다. 새 회차 확인과는 따로, 한 번 더 받아 채운다.
    // 못 받으면 지금 기록을 그대로 쓰고(위에서 받은 새 회차 포함) 다음에 열거나 다시 볼 때 또 받아 본다.
    if (sync.needsMore({ base: state.base, draws: state.official })) {
      try {
        await reload(true);
      } catch {
        // 그동안 출현율 패턴 자리에는 기록을 더 받아야 한다는 안내가 나온다
      }
    }
    await deepen(mine, sync, older);
  } catch (err) {
    if (mine !== startCount) return;
    if (!hasSaved) throw err; // 보여 줄 기록이 없으면 안내 화면으로
    // 저장해 둔 기록은 계속 보여 주고, 확인하지 못했다는 것만 알린다
    state.syncNote = '새 회차는 확인하지 못했어요';
    renderStatus();
    settleDeep(true); // 더 오래된 회차도 이번에는 받지 못한다
  }
}

// 공개판: 더 오래된 회차를 50회씩 천천히 받아, 받아 둔 기록을 패턴 분석에 필요한 깊이(560회)까지 채운다.
// 한 묶음을 받을 때마다 저장하므로 중간에 끊겨도 다음에 이어서 받는다. 못 받아도 지금 기록을 그대로 쓴다.
// 화면은 다 받은 뒤(또는 멈춘 뒤)에 한 번만 새로 계산한다: 받는 동안 예상과 번호가 여러 번 바뀌지 않게.
async function deepen(mine, sync, older) {
  if (mine !== startCount) return;
  const history = { base: state.base, draws: state.official };
  // 예전 판이 받아 둔 짧은 기록(110회)은 통째로 다시 받아야 한다(위의 reload). 그 전에는 앞에 붙이지 않는다.
  if (sync.needsMore(history)) {
    settleDeep(true);
    return;
  }
  // 다시 볼 때의 확인(quiet)에서 이어 받기 시작하면, 패턴 칸에 남아 있던 '다 받지 못했다'는 안내를 '받는 중'으로 고친다
  if (sync.needsDeep(history)) showDeepNotice();
  // 한 묶음을 받을 때마다 저장한다. 그사이 다른 확인이 시작되면(alive가 거짓) 더 묻지 않고 그만둔다.
  const out = await sync.loadDeep({ history, alive: () => mine === startCount, onChunk: useHistory, ...older });
  // 그만둔 경우에는 새로 시작한 확인이 이어 받고 화면도 그쪽이 맞춘다. 여기서 상태를 건드리면 그쪽 안내를 덮어쓴다.
  if (out.stale || mine !== startCount) return;
  settleDeep(out.stopped);
}

// 더 오래된 회차 받기를 마쳤거나(stopped 거짓) 다 받지 못하고 멈췄을 때 화면을 맞춘다.
// 그사이 받아 둔 기록이 길어졌으면 한 번 새로 계산한다(보던 자리는 지킨다). 예상이 달라졌으면 패턴 게임도 새로 뽑히고,
// 그 까닭이 패턴 칸에 적힌다(recompute의 patternMoved): 기록을 다 받았든(500회) 받다가 멈췄든(예: 300회) 마찬가지다.
function settleDeep(stopped) {
  state.deep = stopped ? 'stopped' : 'done';
  if (state.blocked || !state.pattern) return;
  if (state.official.length !== computedFrom) {
    keepPlace(refresh);
    if (state.blocked) return; // 새로 그리지 못해 안내 화면으로 바뀌었다
  }
  showDeepNotice();
}

// 패턴 칸 위의 안내(받는 중·멈춤·예상이 달라짐)가 지금 상태와 다르면 추첨 화면을 새로 그린다(보던 자리는 지킨다)
function showDeepNotice() {
  if (state.blocked || !state.pattern) return;
  if (noticeKey(noticeNow()) !== shownNotice) keepPlace(renderDraw);
}

// 새로 받은 공식 기록을 쓴다. 직접 넣기 칸에 치던 값은, 그 칸이 가리키는 회차(직접 넣은 것까지 합친
// 마지막 회차의 다음)가 바뀌었을 때만 비워진다(recompute).
// stay: 보던 자리를 지킨다(옛 회차만 더 받았을 때). 맨 위로 올리지 않고, 치던 칸과 펼쳐 둔 설명을 그대로 둔다.
function adopt(history, pending, stay = false) {
  useHistory(history);
  state.pending = pending;
  state.blocked = false;
  state.deepNote = false; // 새로 받은 기록으로 처음부터 다시 낸다: 앞서 적어 둔 '예상이 달라졌다'는 안내는 지운다
  if (stay) keepPlace(refresh);
  else if (refresh()) route();
}

// 화면을 새로 그려도(render) 번호를 치던 칸과 커서, 펼쳐 둔 설명이 그대로 있게 한다.
// render가 false를 주면(새로 그리지 못해 안내 화면으로 바뀜) 되돌릴 것이 없다.
function keepPlace(render) {
  const active = document.activeElement;
  const typing = /^m[1-6]$/.test(active?.id || '') ? { id: active.id, at: active.selectionStart } : null;
  // 펼쳐 둔 설명은 그것이 든 칸의 제목(aria-labelledby)으로 기억한다(칸마다 하나씩이다)
  const opened = [...document.querySelectorAll('details[open]')].map((d) => d.closest('section')?.getAttribute('aria-labelledby')).filter(Boolean);
  if (render() === false) return;
  for (const key of opened) {
    const details = document.querySelector(`section[aria-labelledby="${key}"] details`);
    if (details) details.open = true;
  }
  const field = typing && $(typing.id);
  if (!field) return;
  field.focus({ preventScroll: true });
  if (typing.at !== null) field.setSelectionRange(typing.at, typing.at);
}

// 공개판: 화면은 그대로 두고 새 회차가 올라왔는지만 다시 확인한다(화면을 다시 볼 때).
function recheck() {
  const mine = ++startCount;
  startedAt = Date.now();
  startRemote(mine, true).catch(() => {});
}

async function start(saved = {}) {
  const mine = ++startCount; // 다시 읽기를 여러 번 눌렀을 때 마지막 시도만 화면에 반영한다
  startedAt = Date.now();
  state.games = saved.games ?? store.get(GAMES_KEY);
  state.manual = Array.isArray(saved.manual) ? saved.manual : (store.get(MANUAL_KEY) ?? []);
  if (Array.isArray(saved.draft) && saved.draft.length === 6) state.draft = saved.draft.map((v) => String(v ?? ''));
  if (Number.isInteger(saved.draftFor)) state.draftFor = saved.draftFor;
  state.syncNote = '';
  try {
    if (REMOTE) {
      await startRemote(mine);
      return;
    }
    const official = await loadOfficial();
    if (mine !== startCount) return;
    state.base = null;
    state.official = official;
    showAll();
  } catch (err) {
    if (mine !== startCount) return;
    if (REMOTE) {
      showFailure(
        '동행복권에서 당첨번호를 받지 못했어요',
        `인터넷 연결을 확인한 뒤 다시 불러와 주세요. 동행복권 사이트가 점검 중이면 조금 뒤에 돼요. (${err.message})`,
      );
    } else {
      showFailure('당첨번호 기록을 읽지 못했어요', `인터넷 연결을 확인한 뒤 다시 불러와 주세요. (${err.message})`);
    }
  }
}

$('main').addEventListener('click', onClick);
$('main').addEventListener('input', onInput);
// 화면을 켜 둔 채 추첨 시각을 넘겼다가 다시 볼 때(앱으로 돌아오거나 탭을 바꿀 때):
// 그 사이 추첨 시각을 넘겼으면 안내와 상태 줄을 새로 그리고, 공개판은 새 회차가 올라왔는지 다시 확인한다.
function onReturn() {
  if (document.hidden || state.blocked || !state.draws.length) return;
  qrView.update(); // 읽어 둔 용지가 '추첨 전'이었는데 그 사이 추첨 시각이 지났을 수 있다
  const now = Date.now();
  const due = expectedLatestNo(now);
  const action = returnAction({
    remote: REMOTE,
    due,
    drawnFor,
    latestOfficial: state.official[state.official.length - 1][0],
    sinceStartMs: now - startedAt,
    short: rateShort() || deepShort(), // 더 오래된 회차를 다 못 채웠을 때도 이어서 받아 본다
  });
  if (!action) return;
  if (due !== drawnFor) {
    renderStatus();
    renderDraw();
  }
  if (action === 'sync') recheck();
}

$('main').addEventListener('submit', onSubmit);
window.addEventListener('hashchange', route);
window.addEventListener('hashchange', onReturn);
document.addEventListener('visibilitychange', onReturn);
window.addEventListener('pageshow', onReturn);
route();

// 공개판: 인터넷이 끊겨도 앱이 열리게 한다(sw.js는 늘 새 파일을 먼저 받고, 못 받을 때만 저장본을 쓴다).
if (REMOTE && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// 새 버전이 게시돼 화면이 다시 열릴 때, 뽑아 둔 번호와 치던 값을 돌려놓는다.
hot?.snapshot?.(() => ({ games: state.games, manual: state.manual, draft: state.draft, draftFor: state.draftFor }));
if (hot?.ready) hot.ready((data) => start(data ?? {}));
else start(hot?.data ?? {});
