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
  colorBand,
  gamesText,
  cleanManual,
  gamesValid,
} from './lotto-core.js';

const GAMES_KEY = 'lotto.games.v1'; // 마지막으로 뽑은 게임
const MANUAL_KEY = 'lotto.manual.v1'; // 직접 넣은 회차
const HISTORY_KEY = 'lotto.history.v1'; // 공개판: 동행복권에서 받아 이 기기에 둔 기록
// 기록을 어디서 읽나. 기본은 함께 올린 draws.json, 공개판(index.html의 meta가 remote)은 동행복권에서 직접.
const REMOTE = document.querySelector('meta[name="lotto:source"]')?.content === 'remote';
const VIEWS = ['draw', 'stats', 'review'];
const SLOTS = ['A', 'B', 'C', 'D', 'E'];
const WINDOW_SHORT = ['전체', '100회', '30회', '10회'];
const MODE_NAME = { a: '방식 1', b: '방식 2' };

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
  games: null, // { basis, a, b, at }
  draft: ['', '', '', '', '', ''], // 직접 넣기 칸에 치던 값
  formError: '',
  fresh: '', // 방금 다시 뽑은 방식('a', 'b', 'ab'): 그릴 때 한 번만 움직임을 준다
  blocked: false, // 보여 줄 기록이 아직 없음(받는 중이거나 읽지 못함): 추첨 화면의 안내만 보여 준다
};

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

// ── 자료 읽기와 계산 ───────────────────────────────
async function loadOfficial() {
  const res = await fetch('draws.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`당첨번호 파일을 받지 못했어요(${res.status}).`);
  const draws = await res.json();
  const problems = checkDraws(draws);
  if (problems.length) throw new Error(`당첨번호 기록에 문제가 있어요. ${problems[0]}`);
  return draws;
}

function gamesFit() {
  const g = state.games;
  if (!g || typeof g !== 'object' || g.basis !== lastNo()) return false;
  const pool = poolNumbers();
  return gamesValid(g.a, pool, 'A') && gamesValid(g.b, pool, 'B');
}

function drawGames(which, markFresh = true) {
  const pool = poolNumbers();
  const g = state.games && state.games.basis === lastNo() ? { ...state.games } : { basis: lastNo(), a: null, b: null };
  if (which.includes('a') || !g.a) g.a = makeGames(pool, 'A', 10, randInt);
  if (which.includes('b') || !g.b) g.b = makeGames(pool, 'B', 10, randInt);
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
  state.manual = wanted.filter((e) => merged.manual.includes(e.no));
  store.set(MANUAL_KEY, state.manual);
  state.analysis = analyze(state.draws, undefined, state.base);
  state.review = reviewRecent(state.draws, 10, state.base);
  if (!gamesFit()) drawGames('ab', false);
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

function gamesHtml(kind) {
  const isA = kind === 'a';
  const games = state.games[kind];
  const pool = poolNumbers();
  const fresh = state.fresh.includes(kind) ? ' fresh' : '';
  const sheet = (start) => `
    <div class="sheet">
      <h3>용지 ${start / 5 + 1}</h3>
      <ol class="games${fresh}">
        ${games
          .slice(start, start + 5)
          .map(
            (g, i) =>
              `<li><span class="slot">${SLOTS[i]}</span><span class="row">${g.map((n) => ball(n, !isA && !pool.includes(n) ? 'out' : '')).join('')}</span></li>`,
          )
          .join('')}
      </ol>
    </div>`;
  return `
    <section class="card" aria-labelledby="g${kind}-h">
      <div class="card-head">
        <h2 id="g${kind}-h">${MODE_NAME[kind]}<span class="range">10게임</span></h2>
        <p class="hint">${
          isA
            ? '고른 10개 안에서만 6개를 뽑아요.'
            : '고른 10개에서 4개, 나머지 35개 번호에서 2개를 뽑아요. 테두리만 있는 공이 나머지에서 뽑은 번호예요.'
        }</p>
      </div>
      <div class="sheets">${sheet(0)}${sheet(5)}</div>
      <div class="actions">
        <button class="btn" type="button" data-act="redraw" data-kind="${kind}">${MODE_NAME[kind]} 다시 뽑기</button>
        <button class="btn" type="button" data-act="copy" data-kind="${kind}">${MODE_NAME[kind]} 번호 복사</button>
      </div>
      <p class="msg" id="msg-${kind}" aria-live="polite"></p>
    </section>`;
}

function renderDraw() {
  const latest = lastNo();
  const stale = expectedLatestNo(Date.now()) > latest;
  $('view-draw').innerHTML = [
    stale ? noticeHtml(latest + 1) : '',
    state.manual.length ? manualHtml() : '',
    poolHtml(),
    '<button class="btn primary" type="button" data-act="redraw" data-kind="ab">두 방식 모두 다시 뽑기</button>',
    gamesHtml('a'),
    gamesHtml('b'),
    '<p class="foot">과거 출현 횟수로 고른 재미용 번호예요. 어떤 6개 조합이든 1등 확률은 8,145,060분의 1로 같아요.</p>',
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
  const note = state.syncNote ? ` · ${state.syncNote}` : '';
  $('status').textContent = `${last[0]}회(${fmtDate(last[1])})까지 반영${manual} · 다음 추첨 ${next}회 ${fmtDate(drawDate(next))}(토)${note}`;
}

function renderAll() {
  renderStatus();
  renderDraw();
  renderStats();
  renderReview();
}

// ── 버튼과 입력 ───────────────────────────────
function refocus(selector) {
  document.querySelector(selector)?.focus({ preventScroll: true });
}

async function copyGames(kind) {
  const msg = $(`msg-${kind}`);
  try {
    await navigator.clipboard.writeText(gamesText(MODE_NAME[kind], state.games.basis, state.games[kind]));
    msg.textContent = `${MODE_NAME[kind]} 10게임을 복사했어요.`;
  } catch {
    msg.textContent = '복사하지 못했어요. 번호를 길게 눌러 직접 복사해 주세요.';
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
      const msg = $(`msg-${kind === 'b' ? 'b' : 'a'}`);
      if (msg) msg.textContent = `${err.message} 다시 눌러 주세요.`;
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
    recompute();
    renderAll();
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
  recompute();
  renderAll();
  refocus('#m1, [data-act="manual-remove"]');
}

function route() {
  const name = location.hash.replace('#', '');
  // 보여 줄 기록이 아직 없을 때는 안내가 있는 추첨 화면만 보여 준다
  const view = state.blocked || !VIEWS.includes(name) ? 'draw' : name;
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.view === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('main').scrollTop = 0;
}

// ── 시작 ───────────────────────────────
let startCount = 0;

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
  recompute();
  renderAll();
  route();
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
async function startRemote(mine) {
  const saved = store.get(HISTORY_KEY);
  const hasSaved = usableHistory(saved);
  if (hasSaved) {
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
    // 처음부터 받는다. 실패하면 오류를 던진다.
    const loadFresh = async (showProgress) => {
      const { history, pending } = await sync.loadRecent({
        nowMs: Date.now(),
        ...site,
        onProgress: (got, want) => {
          if (showProgress && mine === startCount) showLoading(got, want);
        },
      });
      if (mine !== startCount) return;
      adopt(history, pending);
    };

    if (!hasSaved) {
      showLoading(0, sync.KEEP);
      await loadFresh(true);
      return;
    }
    const out = await sync.syncNewer({ history: { base: saved.base, draws: saved.draws }, nowMs: Date.now(), ...site });
    if (mine !== startCount) return;
    if (out.result === 'UPDATED') {
      adopt(out.history, out.pending);
    } else if (out.result === 'RELOAD' || (out.result === 'PENDING' && out.reason && overdue(out.expected))) {
      // 너무 오래 안 열었거나 며칠째 공식 통계와 안 맞으면, 처음부터 다시 받아 본다
      await loadFresh(false);
    } else if (out.result === 'PENDING') {
      state.pending = out.reason ? out.expected : null;
      renderDraw();
    }
  } catch (err) {
    if (mine !== startCount) return;
    if (!hasSaved) throw err; // 보여 줄 기록이 없으면 안내 화면으로
    // 저장해 둔 기록은 계속 보여 주고, 확인하지 못했다는 것만 알린다
    state.syncNote = '새 회차는 확인하지 못했어요';
    renderStatus();
  }
}

// 새로 받은 공식 기록을 쓴다. 직접 넣기 칸이 가리키는 회차(직접 넣은 것까지 합친 마지막 회차의 다음)가
// 바뀌었을 때만, 치던 값을 비운다(다른 회차의 번호가 되기 때문).
function adopt(history, pending) {
  const targetBefore = state.draws.length ? lastNo() + 1 : null;
  useHistory(history);
  state.pending = pending;
  state.blocked = false;
  recompute();
  if (targetBefore !== null && lastNo() + 1 !== targetBefore) {
    state.draft = ['', '', '', '', '', ''];
    state.formError = '';
  }
  renderAll();
  route();
}

async function start(saved = {}) {
  const mine = ++startCount; // 다시 읽기를 여러 번 눌렀을 때 마지막 시도만 화면에 반영한다
  state.games = saved.games ?? store.get(GAMES_KEY);
  state.manual = Array.isArray(saved.manual) ? saved.manual : (store.get(MANUAL_KEY) ?? []);
  if (Array.isArray(saved.draft) && saved.draft.length === 6) state.draft = saved.draft.map((v) => String(v ?? ''));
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
$('main').addEventListener('submit', onSubmit);
window.addEventListener('hashchange', route);
route();

// 공개판: 인터넷이 끊겨도 앱이 열리게 한다(sw.js는 늘 새 파일을 먼저 받고, 못 받을 때만 저장본을 쓴다).
if (REMOTE && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// 새 버전이 게시돼 화면이 다시 열릴 때, 뽑아 둔 번호와 치던 값을 돌려놓는다.
hot?.snapshot?.(() => ({ games: state.games, manual: state.manual, draft: state.draft }));
if (hot?.ready) hot.ready((data) => start(data ?? {}));
else start(hot?.data ?? {});
