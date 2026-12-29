// 로또 6/45 통계와 번호 조합 계산. 화면(DOM)과 무관한 순수 계산만 둔다.
// 회차 한 건: [회차, 'YYYY-MM-DD', n1..n6(오름차순), 보너스]

export const MAX_NUMBER = 45;
const NUMBERS = Array.from({ length: MAX_NUMBER }, (_, i) => i + 1);

// fromNo~toNo회의 본번호 출현 횟수. 돌려주는 배열의 [n]이 n번의 횟수(보너스는 세지 않음).
export function countNumbers(draws, fromNo, toNo) {
  const counts = new Array(MAX_NUMBER + 1).fill(0);
  for (const d of draws) {
    if (d[0] < fromNo || d[0] > toNo) continue;
    for (let k = 2; k <= 7; k++) counts[d[k]]++;
  }
  return counts;
}

// upToNo회까지 각 번호가 본번호로 마지막에 나온 회차(한 번도 없으면 0)
export function lastSeen(draws, upToNo) {
  const last = new Array(MAX_NUMBER + 1).fill(0);
  for (const d of draws) {
    if (d[0] > upToNo) continue;
    for (let k = 2; k <= 7; k++) if (d[0] > last[d[k]]) last[d[k]] = d[0];
  }
  return last;
}

// upToNo회에서 끝나는 최근 size회 구간의 통계.
// 상위: 많이 나온 순 → 더 최근에 나온 번호 → 작은 번호
// 하위: 적게 나온 순 → 더 오래 안 나온 번호(구간 밖 기록까지 봄) → 작은 번호
// base = { upTo, counts, lastSeen? }를 주면 draws에는 upTo회 뒤의 회차만 있어도 된다.
// 1회부터 세는 구간에는 base.counts(1~upTo회의 번호별 횟수)를 더하고,
// base.lastSeen(1~upTo회에서 번호별로 마지막에 나온 회차)이 있으면 동점 처리에 쓴다.
export function windowStats(draws, upToNo, size, base = null) {
  const from = Number.isFinite(size) ? Math.max(1, upToNo - size + 1) : 1;
  const counts = countNumbers(draws, from, upToNo);
  if (base) {
    if (from === 1) for (let n = 1; n <= MAX_NUMBER; n++) counts[n] += base.counts[n];
    else if (from <= base.upTo) throw new Error(`받은 기록이 부족해요(${from}회부터 필요한데 ${base.upTo + 1}회부터 있어요).`);
  }
  const len = upToNo - from + 1;
  const last = lastSeen(draws, upToNo);
  // 받은 회차에 한 번도 없는 번호는 바탕 정보에 적어 둔 마지막 출현 회차를 쓴다
  if (base && base.lastSeen) for (let n = 1; n <= MAX_NUMBER; n++) if (last[n] === 0) last[n] = base.lastSeen[n] || 0;
  const hotOrder = [...NUMBERS].sort((a, b) => counts[b] - counts[a] || last[b] - last[a] || a - b);
  const coldOrder = [...NUMBERS].sort((a, b) => counts[a] - counts[b] || last[a] - last[b] || a - b);
  const take = (order, k) => order.slice(0, k).map((n) => ({ n, count: counts[n], rate: len > 0 ? counts[n] / len : 0 }));
  return { from, to: upToNo, len, counts, hot: take(hotOrder, 5), cold: take(coldOrder, 10) };
}

// 통계를 내는 구간 4개. 뒤로 갈수록 최근 구간이다(이 순서를 동점 처리에 쓴다).
export const WINDOWS = [
  { key: 'all', label: '전체', size: Infinity },
  { key: 'w100', label: '최근 100회', size: 100 },
  { key: 'w30', label: '최근 30회', size: 30 },
  { key: 'w10', label: '최근 10회', size: 10 },
];

// 어느 쪽이 더 최근 구간 목록에 들었나. a가 앞서면 음수.
// (10회 → 30회 → 100회 → 전체 순으로 든 쪽이 앞선다)
function recencyCompare(aIn, bIn) {
  for (let i = aIn.length - 1; i >= 0; i--) {
    if (aIn[i] !== bIn[i]) return aIn[i] ? -1 : 1;
  }
  return 0;
}

// 한 번호가 핫·콜드 후보에 둘 다 들었을 때 어느 쪽에 둘지:
// 겹친 횟수가 큰 쪽 → 더 최근 구간에 든 쪽 → 그래도 같으면 핫
export function resolveSide(hotCount, coldCount, hotIn, coldIn) {
  if (hotCount !== coldCount) return hotCount > coldCount ? 'hot' : 'cold';
  return recencyCompare(hotIn, coldIn) <= 0 ? 'hot' : 'cold';
}

function membership(lists) {
  const inLists = Array.from({ length: MAX_NUMBER + 1 }, () => lists.map(() => false));
  const count = new Array(MAX_NUMBER + 1).fill(0);
  lists.forEach((list, i) => {
    for (const n of list) {
      if (inLists[n][i]) continue;
      inLists[n][i] = true;
      count[n]++;
    }
  });
  return { inLists, count };
}

// 구간별 상위 목록 4개·하위 목록 4개에서 '겹친 횟수'가 많은 번호를 5개씩 고른다.
// hotLists·coldLists는 WINDOWS 순서([전체, 100회, 30회, 10회])의 번호 배열, allCounts는 전체 출현 횟수.
// 동점: 더 최근 구간에 든 번호 → 전체 출현 횟수(핫은 많은 순, 콜드는 적은 순) → 작은 번호
export function pickPool({ hotLists, coldLists, allCounts }) {
  const hot = membership(hotLists);
  const cold = membership(coldLists);
  const hotRank = [...NUMBERS].sort(
    (a, b) =>
      hot.count[b] - hot.count[a] ||
      recencyCompare(hot.inLists[a], hot.inLists[b]) ||
      allCounts[b] - allCounts[a] ||
      a - b,
  );
  const coldRank = [...NUMBERS].sort(
    (a, b) =>
      cold.count[b] - cold.count[a] ||
      recencyCompare(cold.inLists[a], cold.inLists[b]) ||
      allCounts[a] - allCounts[b] ||
      a - b,
  );

  // 양쪽에 다 든 번호는 한쪽에서 빼고, 빈자리는 그쪽 다음 후보로 채운다. 겹침이 없어질 때까지 되풀이.
  const banHot = new Set();
  const banCold = new Set();
  const firstFive = (rank, ban) => rank.filter((n) => !ban.has(n)).slice(0, 5);
  let hotPick = firstFive(hotRank, banHot);
  let coldPick = firstFive(coldRank, banCold);
  for (;;) {
    const both = hotPick.filter((n) => coldPick.includes(n));
    if (both.length === 0) break;
    for (const n of both) {
      const side = resolveSide(hot.count[n], cold.count[n], hot.inLists[n], cold.inLists[n]);
      (side === 'hot' ? banCold : banHot).add(n);
    }
    hotPick = firstFive(hotRank, banHot);
    coldPick = firstFive(coldRank, banCold);
  }

  const describe = (side) => (n) => ({
    n,
    overlap: side.count[n],
    windows: side.inLists[n].flatMap((isIn, i) => (isIn ? [i] : [])),
  });
  return { hot: hotPick.map(describe(hot)), cold: coldPick.map(describe(cold)) };
}

// upToNo회까지의 기록으로 구간 4개 통계와 풀 10개(핫 5 + 콜드 5)를 만든다.
// upToNo를 안 주면 마지막 회차까지. base는 windowStats 설명 참고.
export function analyze(draws, upToNo, base = null) {
  const upTo = upToNo ?? (draws.length ? draws[draws.length - 1][0] : 0);
  const windows = WINDOWS.map((w) => ({ key: w.key, label: w.label, size: w.size, ...windowStats(draws, upTo, w.size, base) }));
  const pool = pickPool({
    hotLists: windows.map((w) => w.hot.map((x) => x.n)),
    coldLists: windows.map((w) => w.cold.map((x) => x.n)),
    allCounts: windows[0].counts,
  });
  return { upTo, windows, pool };
}

// 32비트 난수(0 ~ 2^32-1)를 주는 함수를 받아, 0 이상 n 미만 정수를 고르게 주는 함수를 만든다.
// 2^32가 n으로 나누어떨어지지 않으면 끝 구간 값이 앞쪽 수를 더 자주 내므로 그 값은 버린다.
// 버리는 값은 2^32개 가운데 n개가 안 돼서, 난수가 정상이면 다시 뽑는 일이 거의 없다.
// 그런데도 계속 버려지면 난수가 고장 난 것이므로 끝없이 돌지 않고 오류를 낸다.
const RAND_TRIES = 100;
export function makeRandInt(nextUint32) {
  return (n) => {
    const limit = Math.floor(4294967296 / n) * n;
    for (let tries = 0; tries < RAND_TRIES; tries++) {
      const v = nextUint32();
      if (v < limit) return v % n;
    }
    throw new Error('무작위 수를 만들지 못했어요');
  };
}

// items에서 겹치지 않게 k개를 무작위로 고른다(원본은 그대로 둔다).
export function sample(items, k, randInt) {
  const a = [...items];
  for (let i = 0; i < k; i++) {
    const j = i + randInt(a.length - i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

// 고른 번호 10개(풀)로 서로 다른 게임 count개를 만든다. 각 게임은 오름차순 번호 6개.
// 'mix': 고른 10개에서 1개나 2개(게임마다 반반으로 정한다) + 나머지 35개에서 나머지.
// 'pool': 고른 10개 안에서만 6개. 2026-12-26부터 화면에서는 쓰지 않는다('통계 조합'으로 바뀜).
export const MIX_GAMES = 5; // 화면에 보이는 'mix' 게임 수
const MIX_MIN = 1;
const MIX_MAX = 2;
export function makeGames(poolNumbers, mode, count, randInt) {
  if (mode !== 'pool' && mode !== 'mix') throw new Error(`모르는 방식이에요: ${mode}`);
  const pool = [...poolNumbers];
  const rest = NUMBERS.filter((n) => !pool.includes(n));
  const games = [];
  const seen = new Set();
  let tries = 0;
  while (games.length < count) {
    if (++tries > count * 200) throw new Error('서로 다른 조합을 만들지 못했어요');
    let picked;
    if (mode === 'pool') picked = sample(pool, 6, randInt);
    else {
      const fromPool = MIX_MIN + randInt(MIX_MAX - MIX_MIN + 1);
      picked = [...sample(pool, fromPool, randInt), ...sample(rest, 6 - fromPool, randInt)];
    }
    picked.sort((a, b) => a - b);
    const key = picked.join('-');
    if (seen.has(key)) continue;
    seen.add(key);
    games.push(picked);
  }
  return games;
}

// 최근 k회를 되돌아본다(최신 회차부터). 각 회차는 '그 회차 직전까지의 기록'만으로 계산한다.
// 번호별: 전체 출현 횟수·비율·공동 순위, 최근 100·30·10회 횟수, 그때 풀(핫/콜드)에 들었는지.
export function reviewRecent(draws, k = 10, base = null) {
  const out = [];
  for (let i = draws.length - 1; i >= 0 && out.length < k; i--) {
    const d = draws[i];
    const no = d[0];
    const prior = no - 1;
    if (prior < 1) break;
    if (base && prior - 100 < base.upTo) break; // 직전 100회 구간을 계산할 기록이 없다
    const numbers = d.slice(2, 8);
    const before = analyze(draws, prior, base);
    const all = before.windows[0];
    const pool = { hot: before.pool.hot.map((x) => x.n), cold: before.pool.cold.map((x) => x.n) };
    const perNumber = numbers.map((n) => ({
      n,
      countAll: all.counts[n],
      rateAll: all.counts[n] / prior,
      rankAll: 1 + NUMBERS.filter((m) => all.counts[m] > all.counts[n]).length,
      windows: before.windows.slice(1).map((w) => ({ key: w.key, label: w.label, count: w.counts[n], size: w.len })),
      side: pool.hot.includes(n) ? 'hot' : pool.cold.includes(n) ? 'cold' : null,
    }));
    const hotHits = perNumber.filter((p) => p.side === 'hot').length;
    const coldHits = perNumber.filter((p) => p.side === 'cold').length;
    out.push({ no, date: d[1], numbers, bonus: d[8], prior, perNumber, pool, hits: hotHits + coldHits, hotHits, coldHits });
  }
  return out;
}

const WEEK_MS = 7 * 86400000;
const FIRST_DRAW_UTC = Date.UTC(2002, 11, 7); // 1회 추첨일 2002-12-07
const FIRST_RESULT_UTC = Date.UTC(2002, 11, 7, 12, 0, 0); // 그날 밤 9시(한국 시각): 결과가 나왔다고 보는 때

// no회 추첨일 'YYYY-MM-DD' (매주 토요일)
export function drawDate(no) {
  return new Date(FIRST_DRAW_UTC + (no - 1) * WEEK_MS).toISOString().slice(0, 10);
}

// 지금 시각(밀리초) 기준으로 결과가 나왔어야 하는 마지막 회차
export function expectedLatestNo(nowMs) {
  if (nowMs < FIRST_RESULT_UTC) return 0;
  return Math.floor((nowMs - FIRST_RESULT_UTC) / WEEK_MS) + 1;
}

// 화면을 켜 둔 채 추첨 시각을 넘겼다가 다시 볼 때 할 일을 정한다.
//   'sync'   공개판: 나왔어야 할 회차(due)가 공식 기록(latestOfficial)에 아직 없으면 새 회차를 다시 받아 본다
//            (그린 때와 나왔어야 할 회차가 달라졌으면 안내도 새로 그린다).
//            받아 둔 기록이 모자랄 때(short, 예전 판이 저장한 110회)도 다시 받아 본다: 지난번에 인터넷이 없어 못 채웠을 수 있다.
//            결과가 늦게 올라올 수 있어 볼 때마다 받아 보되, 마지막으로 받기 시작한 지(sinceStartMs) 10분은 지나야 한다
//            (기기 시계가 뒤로 가서 음수가 되면 오래 지난 것으로 본다).
//   'render' 화면을 그린 때(drawnFor)보다 나왔어야 할 회차가 달라졌으면 안내와 상태 줄만 새로 그린다.
//   ''       그대로 둔다.
// 아티팩트판(remote가 false)은 새 기록이 새 판으로 게시될 때 들어오므로 다시 받지 않는다.
export const RECHECK_MS = 10 * 60000;
export function returnAction({ remote, due, drawnFor, latestOfficial, sinceStartMs, short = false }) {
  const waited = sinceStartMs < 0 || sinceStartMs >= RECHECK_MS;
  if (remote && waited && (due > latestOfficial || short)) return 'sync';
  return due !== drawnFor ? 'render' : '';
}

// 직접 넣은 번호 6개 검사. 통과하면 오름차순으로 돌려준다.
export function checkEntry(values) {
  const filled = (values || []).map((v) => String(v ?? '').trim()).filter((v) => v !== '');
  if (filled.length !== 6) return { ok: false, reason: '번호 6개를 모두 넣어 주세요.' };
  if (filled.some((v) => !/^\d+$/.test(v))) return { ok: false, reason: '숫자만 넣어 주세요.' };
  const numbers = filled.map(Number);
  if (numbers.some((n) => n < 1 || n > 45)) return { ok: false, reason: '번호는 1부터 45까지예요.' };
  if (new Set(numbers).size !== 6) return { ok: false, reason: '겹치는 번호가 있어요.' };
  return { ok: true, numbers: numbers.sort((a, b) => a - b) };
}

// 공식 기록 뒤에 직접 넣은 회차를 붙인다. 바로 다음 회차부터 끊기지 않고 이어지는 것만 붙이고,
// 공식 기록에 이미 있는 회차는 버린다(공식 기록이 우선). 보너스는 모르므로 0.
export function addManual(draws, entries) {
  const merged = [...draws];
  const manual = [];
  const sorted = [...(entries || [])].sort((a, b) => a.no - b.no);
  for (const e of sorted) {
    const next = merged.length ? merged[merged.length - 1][0] + 1 : 1;
    if (e.no !== next) continue;
    const checked = checkEntry(e.numbers);
    if (!checked.ok) continue;
    merged.push([e.no, drawDate(e.no), ...checked.numbers, 0]);
    manual.push(e.no);
  }
  return { draws: merged, manual };
}

// 기록 전체 검사. 문제를 설명하는 문장 목록을 준다(빈 배열이면 정상).
// firstNo: 첫 줄이 몇 회여야 하는지(전체 기록이면 1, 최근 회차만 있으면 그 첫 회차).
export function checkDraws(draws, firstNo = 1) {
  if (!Array.isArray(draws) || draws.length === 0) return ['당첨번호 기록이 비어 있거나 모양이 달라요.'];
  const problems = [];
  draws.forEach((d, i) => {
    if (!Array.isArray(d) || d.length !== 9) {
      problems.push(`${i + 1}번째 줄: 칸 수가 9가 아니에요.`);
      return;
    }
    const [no, date] = d;
    const nums = d.slice(2, 8);
    const bonus = d[8];
    if (no !== i + firstNo) problems.push(`${i + 1}번째 줄: 회차가 ${no}예요(${i + firstNo}회여야 해요. 빠지거나 겹친 회차).`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) problems.push(`${no}회: 날짜 모양이 달라요(${date}).`);
    if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > MAX_NUMBER)) problems.push(`${no}회: 번호가 1~45를 벗어났어요.`);
    for (let k = 1; k < 6; k++) {
      if (!(nums[k - 1] < nums[k])) {
        problems.push(`${no}회: 번호가 겹치거나 오름차순이 아니에요.`);
        break;
      }
    }
    if (!Number.isInteger(bonus) || bonus < 0 || bonus > MAX_NUMBER) problems.push(`${no}회: 보너스 번호가 이상해요.`);
    else if (bonus !== 0 && nums.includes(bonus)) problems.push(`${no}회: 보너스가 당첨번호와 겹쳐요.`);
  });
  return problems;
}

// 공 색을 정하는 번호대: 1~10 → 1, 11~20 → 2, 21~30 → 3, 31~40 → 4, 41~45 → 5
export function colorBand(n) {
  return Math.min(5, Math.ceil(n / 10));
}

// 복사해서 붙여 넣을 글. 용지 한 장에 5게임(A~E)씩.
export function gamesText(title, basisNo, games) {
  const slots = ['A', 'B', 'C', 'D', 'E'];
  const lines = [`로또 번호 · ${title} (${basisNo}회까지 기록 기준)`];
  games.forEach((g, i) => {
    if (i % 5 === 0) lines.push(`용지 ${i / 5 + 1}`);
    lines.push(`${slots[i % 5]} ${g.map((n) => String(n).padStart(2, '0')).join(' ')}`);
  });
  return lines.join('\n');
}

// 저장해 둔 '직접 넣은 회차'를 되살릴 때 쓴다. 모양이 맞고 번호가 올바른 것만, 회차마다 하나씩,
// 번호는 정수 오름차순으로 바꿔 돌려준다(공식 기록에 이미 있는 회차는 버린다).
export function cleanManual(entries, lastOfficial) {
  if (!Array.isArray(entries)) return [];
  const byNo = new Map();
  for (const e of entries) {
    if (!e || typeof e !== 'object' || !Number.isInteger(e.no) || e.no <= lastOfficial || byNo.has(e.no)) continue;
    const checked = checkEntry(Array.isArray(e.numbers) ? e.numbers : []);
    if (checked.ok) byNo.set(e.no, { no: e.no, numbers: checked.numbers });
  }
  return [...byNo.values()].sort((a, b) => a.no - b.no);
}

// 저장해 둔 게임 count개가 지금 고른 10개와 방식에 맞는지: 게임마다 1~45의 서로 다른 번호 6개가 오름차순이고,
// 같은 게임이 없고, 'pool'은 6개 모두, 'mix'는 1개나 2개가 고른 번호여야 한다.
export function gamesValid(games, poolNumbers, mode, count) {
  if (mode !== 'pool' && mode !== 'mix') return false;
  if (!Array.isArray(games) || games.length !== count) return false;
  const seen = new Set();
  for (const g of games) {
    if (!Array.isArray(g) || g.length !== 6) return false;
    for (let i = 0; i < 6; i++) {
      if (!Number.isInteger(g[i]) || g[i] < 1 || g[i] > MAX_NUMBER) return false;
      if (i > 0 && g[i - 1] >= g[i]) return false;
    }
    const inPool = g.filter((n) => poolNumbers.includes(n)).length;
    if (mode === 'pool' ? inPool !== 6 : inPool < MIX_MIN || inPool > MIX_MAX) return false;
    const key = g.join('-');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// ── 번호대 패턴 분석 ───────────────────────────────
// 번호대마다 최근 10회에 0개·1개·2개…가 나온 회차 수를 세어, 가장 잦은 개수가 둘째보다 뚜렷이 많은지 본다.
// 뚜렷하지 않으면 50회, 100회, 300회, 500회로 넓힌다. 그렇게 정한 집계로 다음 회차의 번호대별 개수를 예상한다.
// (2026-12-29까지는 '직전 회차와 같은 개수가 나온 다음 회차'만 최근 52회에서 셌다. 직전 한 회차에 매이지 않게 바꿨다.)
// 번호대는 공 색을 정하는 구간과 같다(1~10 노랑, 11~20 파랑, 21~30 빨강, 31~40 회색, 41~45 초록).
export const BANDS = [
  { label: '1~10', from: 1, to: 10 },
  { label: '11~20', from: 11, to: 20 },
  { label: '21~30', from: 21, to: 30 },
  { label: '31~40', from: 31, to: 40 },
  { label: '41~45', from: 41, to: 45 },
].map((b) => ({ ...b, size: b.to - b.from + 1 }));
export const PATTERN_WINDOW = 52; // 최근 1년: 되짚어 보는 회차 수(출현율 패턴은 이만큼의 회차로 분석한다)
export const PATTERN_GAMES = 5;
export const PATTERN_SPANS = [10, 50, 100, 300, 500]; // 살펴보는 회차 수(짧은 것부터)
const DEEPEST = PATTERN_SPANS[PATTERN_SPANS.length - 1];
// '차이가 뚜렷하다'고 보는 기준: 가장 잦은 개수가 둘째로 잦은 개수보다 이만큼 이상 많을 때.
// 이 추첨기가 정한 값이고 통계 검정이 아니다. 회차 수가 늘면 기준도 는다(10회 5, 50회 11, 100회 15, 300회 26, 500회 34).
export function patternGap(span) {
  return Math.ceil(1.5 * Math.sqrt(span));
}
// 공개판(최근 회차만 받아 두는 판)이 패턴 분석용으로 받아 두는 회차 수: 가장 넓은 구간 500회 + 되짚어 보는 52회 + 여유
export const PATTERN_DEEP = 560;
// 받아 둔 공식 기록(officialCount회분)이 그보다 짧고, 더 오래된 회차가 남아 있는가(baseUpTo: 받아 둔 첫 회차의 바로 앞 회차).
// 1회부터 다 갖고 있으면(baseUpTo 0) 더 받을 것이 없다.
export function patternShort(officialCount, baseUpTo) {
  return baseUpTo > 0 && officialCount < PATTERN_DEEP;
}
// 공개판 패턴 칸 위에 적을 안내를 고른다(글은 app.js가 쓴다).
//   remote  기록을 조금씩 받아 두는 공개판인가(아티팩트판은 기록을 통째로 싣는다)
//   full    최근 500회까지 다 볼 수 있었나(analyzePattern의 full)
//   deep    더 오래된 기록 받기의 상태: 'loading' 받는 중 · 'stopped' 이번에는 다 받지 못함 · 'done' 더 받을 것이 없음
//   changed 이번에 연 동안 기록을 더 받아서 예상이 달라졌나(패턴 게임을 새로 뽑았다)
// → { changed, wait }
//   changed 예상이 달라져 번호를 새로 뽑았다고 알린다. 기록을 다 받았는지와는 따로 본다(300회까지만 받고 멈춰도 달라질 수 있다).
//   wait    '' 다 봤음 · 'loading' 더 받는 중 · 'stopped' 다음에 이어 받음 · 'short' 받을 기록이 더 없는데 500회보다 짧음
export function patternNotice({ remote, full, deep, changed }) {
  const wait = full ? '' : !remote || deep === 'done' ? 'short' : deep === 'stopped' ? 'stopped' : 'loading';
  return { changed: Boolean(remote && changed), wait };
}
// 공개판: 같은 회차의 예상이 '기록을 더 받아서' 달라졌는가. 그러면 패턴 게임도 새로 뽑히므로 그 까닭을 화면에 적는다.
//   shown 지난번에 낸 예상을 적어 둔 것 { next: 예상한 회차, predicted: '1·2·1·1·1', len: 그때 살펴볼 수 있던 회차 수 }
//   p     지금의 분석(analyzePattern)
// 다른 회차의 예상이었거나(새 회차가 들어옴), 살펴볼 수 있는 기록이 길어지지 않았으면 거짓이다.
// 앱을 닫았다 다시 열어도 알 수 있게 적어 둔 값과 견준다(받는 도중에 앱을 닫으면 다음에 열 때 달라져 있다).
export function patternMoved(shown, p) {
  if (!shown || typeof shown !== 'object') return false;
  // 적어 둔 값이 망가져 있으면(회차 수가 정수가 아님 등) 견주지 않는다: 잘못 알리느니 알리지 않는다
  if (typeof shown.predicted !== 'string' || !Number.isInteger(shown.len) || shown.len < 1) return false;
  return shown.next === p.nextNo && p.len > shown.len && shown.predicted !== p.predicted.join('·');
}
// 501~1256회 756번에 같은 방법을 미리 써 본 결과(화면에 적는다). 다섯 칸이 모두 맞은 회차 수와 맞은 칸의 합.
// test/core-pattern.test.mjs가 기록으로 다시 계산해 대조한다.
export const PATTERN_CHECK = { from: 501, to: 1256, n: 756, exact: 10, matched: 1380 };
const PICKS = 6; // 한 회차의 본번호 개수
const PRIOR_WEIGHT = 2; // 집계에 추첨 방식상의 확률을 섞는 무게(회차 2번어치). 한 번도 안 나온 개수의 가능성이 0이 되지 않게 한다
const SCORE_TIE = 1e-10; // 점수 차가 이보다 작으면 같은 점수로 본다

// n번이 몇 번째 번호대인지(0~4). 공 색 구간(colorBand)을 그대로 쓴다.
export function bandOf(n) {
  return colorBand(n) - 1;
}

// 번호들을 번호대별 개수 다섯 칸으로 센다: [1, 10, 20, 30, 40, 45] → [2, 1, 1, 1, 1]
export function patternCounts(numbers) {
  const counts = BANDS.map(() => 0);
  for (const n of numbers) counts[bandOf(n)]++;
  return counts;
}

function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

const ALL_WAYS = choose(MAX_NUMBER, PICKS); // 8,145,060
// 한 구성(번호대별 개수)으로 만들 수 있는 6개 조합의 수
const waysOf = (comp) => comp.reduce((p, k, b) => p * choose(BANDS[b].size, k), 1);
// 추첨 방식만으로 따진(번호가 고르게 뽑힐 때), 번호대 b에서 k개가 나올 확률
export function bandChance(b, k) {
  return (choose(BANDS[b].size, k) * choose(MAX_NUMBER - BANDS[b].size, PICKS - k)) / ALL_WAYS;
}
const chance = bandChance;

// 다섯 칸의 합이 6인 구성 전부(사전순, 210가지)
const ALL_COMPOSITIONS = (() => {
  const out = [];
  const walk = (prefix, left) => {
    if (prefix.length === BANDS.length - 1) {
      out.push([...prefix, left]);
      return;
    }
    for (let k = 0; k <= left; k++) walk([...prefix, k], left - k);
  };
  walk([], PICKS);
  return out;
})();
// 번호대 구성 후보. 서로 다른 5게임을 만들 수 없는 구성은 뺀다
// (지금은 41~45에서 6개뿐이다. 그 번호대는 공이 5개라 만들 수 없다).
const COMPOSITIONS = ALL_COMPOSITIONS.map((comp) => ({ comp, ways: waysOf(comp) })).filter((x) => x.ways >= PATTERN_GAMES);
const BEST_WAYS = Math.max(...COMPOSITIONS.map((x) => x.ways));

// 번호대별 가능성 표 P[b][k](번호대 b에서 k개가 나올 가능성)로 구성 하나를 고른다: 번호대별 가능성을 곱한 값이 가장 큰 구성.
// 이 값은 고르는 데만 쓰는 점수이고 확률이 아니다(번호대별 개수는 서로 독립이 아니다).
// 동점: 추첨 방식상 더 흔한 구성 → 사전순으로 앞선 구성(앞 번호대 개수가 적은 쪽).
export function bestComposition(P) {
  let best = null;
  let bestScore = -Infinity;
  for (const cand of COMPOSITIONS) {
    let score = 0;
    for (let b = 0; b < BANDS.length; b++) score += Math.log(P[b][cand.comp[b]]);
    const tie = Math.abs(score - bestScore) <= SCORE_TIE;
    if (best === null || score > bestScore + SCORE_TIE || (tie && cand.ways > best.ways)) {
      best = cand;
      bestScore = score;
    }
  }
  return [...best.comp];
}

// upToNo회까지의 기록으로 다음 회차의 번호대별 개수를 예상한다(upToNo를 안 주면 마지막 회차까지).
// draws는 회차 순서여야 하고, upToNo회에서 거꾸로 회차가 이어진 데까지만 쓴다(가장 넓은 구간인 500회까지).
// 공개판처럼 최근 회차만 있어도 된다: 기록이 짧으면 볼 수 있는 구간까지만 본다(full이 false). 기록이 없으면 null.
// 번호대마다(bands):
//   recent   최근 10회의 개수(옛 회차부터)
//   steps    거친 구간들(짧은 것부터, 멈춘 구간까지): { span 회차 수, tally[k] k개가 나온 회차 수, top 가장 잦은 개수,
//            second 둘째, lead 둘의 차이, gap 뚜렷하다고 보는 기준, clear 뚜렷한가 }
//            가장 잦은 개수가 여럿이면 추첨 방식상 더 흔한 개수를 앞에 둔다.
//   span·clear·top·second·lead·gap·tally   정한 구간(steps의 마지막)의 값. 끝까지 뚜렷하지 않으면 가장 넓은 구간의 값(clear가 false).
//   predicted 예상 개수, adjusted 합을 6으로 맞추느라 가장 잦은 개수와 달라졌나, hits 예상한 개수가 정한 구간에 나온 횟수
// 예상(predicted): 번호대별 가능성 = (정한 구간의 집계 + 추첨 방식상의 확률 2회분) ÷ (회차 수 + 2).
// 다섯 칸의 합이 6이 되는 구성 가운데 그 가능성의 곱이 가장 큰 것을 고른다. topSum은 가장 잦은 개수의 합이다.
export function analyzePattern(draws, upToNo) {
  const upTo = upToNo ?? (draws.length ? draws[draws.length - 1][0] : 0);
  let at = draws.length - 1;
  while (at >= 0 && draws[at][0] > upTo) at--;
  if (at < 0 || draws[at][0] !== upTo) return null;
  // comps[0]이 upTo회, comps[1]이 그 앞 회차 …
  const comps = [];
  for (let i = at; i >= 0 && comps.length < DEEPEST && draws[i][0] === upTo - comps.length; i--) comps.push(patternCounts(draws[i].slice(2, 8)));
  const len = comps.length;
  const spans = PATTERN_SPANS.filter((span) => span <= len);
  if (spans.length === 0) spans.push(len); // 10회도 안 되는 기록: 있는 만큼만
  const P = [];
  const bands = BANDS.map((band, b) => {
    const tally = new Array(PICKS + 1).fill(0);
    const steps = [];
    let counted = 0;
    for (const span of spans) {
      for (; counted < span; counted++) tally[comps[counted][b]]++;
      const [top, second] = tally.map((_, k) => k).sort((x, y) => tally[y] - tally[x] || chance(b, y) - chance(b, x) || x - y);
      const lead = tally[top] - tally[second];
      const gap = patternGap(span);
      steps.push({ span, tally: [...tally], top, second, lead, gap, clear: lead >= gap });
      if (lead >= gap) break;
    }
    const used = steps[steps.length - 1];
    P.push(used.tally.map((count, k) => (count + PRIOR_WEIGHT * chance(b, k)) / (used.span + PRIOR_WEIGHT)));
    return {
      ...band,
      recent: comps.slice(0, 10).map((c) => c[b]).reverse(),
      steps,
      span: used.span,
      clear: used.clear,
      top: used.top,
      second: used.second,
      lead: used.lead,
      gap: used.gap,
      tally: used.tally,
      predicted: 0,
      adjusted: false,
      hits: 0,
    };
  });
  const predicted = bestComposition(P);
  bands.forEach((band, b) => {
    band.predicted = predicted[b];
    band.adjusted = predicted[b] !== band.top;
    band.hits = band.tally[predicted[b]];
  });
  return {
    to: upTo,
    nextNo: upTo + 1,
    len, // 쓴 기록의 회차 수(이어진 회차, 최대 500)
    full: len >= DEEPEST, // 가장 넓은 구간까지 볼 수 있었나
    predicted,
    topSum: bands.reduce((sum, band) => sum + band.top, 0),
    bands,
    odds: waysOf(predicted) / ALL_WAYS, // 이 구성이 추첨 방식상 나올 확률
    bestOdds: BEST_WAYS / ALL_WAYS, // 가장 흔한 구성의 확률
  };
}

// 번호대별 개수가 올바른지: 다섯 칸, 0 이상 정수, 번호대 크기 이하, 합 6
function compositionOk(comp) {
  return (
    Array.isArray(comp) &&
    comp.length === BANDS.length &&
    comp.every((k, b) => Number.isInteger(k) && k >= 0 && k <= BANDS[b].size) &&
    comp.reduce((sum, k) => sum + k, 0) === PICKS
  );
}

const BAND_NUMBERS = BANDS.map((band) => NUMBERS.filter((n) => n >= band.from && n <= band.to));

// 예상한 번호대별 개수를 그대로 따르는 서로 다른 게임 count개. 번호대 안에서는 고르게 무작위로 뽑는다.
// 각 게임은 오름차순 번호 6개.
export function makePatternGames(predicted, count, randInt) {
  if (!compositionOk(predicted)) throw new Error('번호대별 개수가 올바르지 않아요');
  const games = [];
  const seen = new Set();
  let tries = 0;
  while (games.length < count) {
    if (++tries > count * 200) throw new Error('서로 다른 조합을 만들지 못했어요');
    const picked = BAND_NUMBERS.flatMap((numbers, b) => sample(numbers, predicted[b], randInt));
    picked.sort((a, b) => a - b);
    const key = picked.join('-');
    if (seen.has(key)) continue;
    seen.add(key);
    games.push(picked);
  }
  return games;
}

// 저장해 둔 패턴 게임이 지금 예상과 맞는지: count게임이고, 게임마다 1~45의 서로 다른 번호 6개가 오름차순이며,
// 번호대별 개수가 예상과 같고, 같은 게임이 없어야 한다.
export function patternGamesValid(games, predicted, count = PATTERN_GAMES) {
  if (!compositionOk(predicted) || !Array.isArray(games) || games.length !== count) return false;
  const seen = new Set();
  for (const g of games) {
    if (!Array.isArray(g) || g.length !== PICKS) return false;
    for (let i = 0; i < PICKS; i++) {
      if (!Number.isInteger(g[i]) || g[i] < 1 || g[i] > MAX_NUMBER) return false;
      if (i > 0 && g[i - 1] >= g[i]) return false;
    }
    if (patternCounts(g).some((k, b) => k !== predicted[b])) return false;
    const key = g.join('-');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// ── 출현율 패턴 분석 ───────────────────────────────
// 번호마다 '추첨 직전 100회에 나온 횟수'를 출현율로 본다(100회로 세므로 횟수가 곧 %다).
// 회차마다 당첨 번호 6개가 어떤 출현율 구간의 번호였는지를 세어, 다음 회차의 구간별 개수를 예상한다.
// 번호대와 달리 구간에 든 번호 수가 회차마다 달라진다. 그래서 번호 수로 따진 가능성을 바탕에 두고,
// 기록에서 그보다 자주 나온 개수 쪽으로 옮긴다.
export const RATE_WINDOW = 100; // 출현율을 세는 회차 수
export const RATE_GAMES = 5;
export const RATE_NEED = PATTERN_WINDOW + RATE_WINDOW; // 최근 1년(52회)을 다 보려면 있어야 하는 회차 수
export const RATE_BANDS = [
  { label: '8% 이하', min: 0, max: 8 },
  { label: '9~11%', min: 9, max: 11 },
  { label: '12~14%', min: 12, max: 14 },
  { label: '15~17%', min: 15, max: 17 },
  { label: '18% 이상', min: 18, max: RATE_WINDOW },
];
// 같은 방법을 지난 기록에 써 본 결과(화면에 적는 문장의 숫자. test/core-rate.test.mjs가 기록으로 다시 계산해 맞춰 본다).
// from~to회 n번: 회차마다 그 직전 기록만으로 예상했을 때 다섯 칸이 모두 맞은 회차 exact번, 맞은 칸의 합 matched칸.
// common*: 늘 '지금 번호 수로 가장 흔한 구성'을 골랐을 때. shares: 출현율 구간별로 번호 하나가 그 회차에 당첨된 비율(%).
export const RATE_CHECK = { from: 153, to: 1256, n: 1104, exact: 48, matched: 2343, commonExact: 63, commonMatched: 2450, shares: [13.3, 13.0, 13.6, 13.3, 13.3] };

// 공개판은 최근 회차만 받아 둔다(officialCount회분, 그 앞 baseUpTo회는 번호별 횟수만).
// 받아 둔 것이 최근 1년 + 직전 100회보다 적으면 기록이 모자란 것이다: 더 받을 때까지 출현율 패턴을 미룬다.
// 1회부터 다 갖고 있으면(baseUpTo 0) 더 받을 것이 없다.
export function historyShort(officialCount, baseUpTo) {
  return baseUpTo > 0 && officialCount < RATE_NEED;
}

// 직전 100회에 나온 횟수가 몇 번째 출현율 구간인지(0~4)
export function rateBandOf(count) {
  return RATE_BANDS.findIndex((band) => count <= band.max);
}

// byNo(회차 → 기록)에서 beforeNo회 직전 100회의 번호별 횟수. 한 회차라도 없으면 null.
function countsBefore(byNo, beforeNo) {
  const counts = new Array(MAX_NUMBER + 1).fill(0);
  for (let no = beforeNo - RATE_WINDOW; no < beforeNo; no++) {
    const d = byNo.get(no);
    if (!d) return null;
    for (let k = 2; k <= 7; k++) counts[d[k]]++;
  }
  return counts;
}

// beforeNo회 추첨 직전 100회(beforeNo-100 ~ beforeNo-1회)에 번호마다 몇 번 나왔는지. 돌려주는 배열의 [n]이 n번의 횟수.
// 그 100회 가운데 한 회차라도 없으면 null.
export function rateCounts(draws, beforeNo) {
  return countsBefore(new Map(draws.map((d) => [d[0], d])), beforeNo);
}

// 번호들이 출현율 구간마다 몇 개인지. counts는 rateCounts가 준 번호별 횟수.
export function rateComposition(numbers, counts) {
  const comp = RATE_BANDS.map(() => 0);
  for (const n of numbers) comp[rateBandOf(counts[n])]++;
  return comp;
}

// 번호가 size개인 구간에서 k개가 나올, 추첨 방식만으로 따진 확률
const hyper = (size, k) => (choose(size, k) * choose(MAX_NUMBER - size, PICKS - k)) / ALL_WAYS;
// 구간별 번호 수가 sizes일 때 한 구성으로 만들 수 있는 6개 조합의 수
const rateWays = (comp, sizes) => comp.reduce((p, k, b) => p * choose(sizes[b], k), 1);

// 구간별 번호 수(sizes)와 구간별 보정값 lift[b][k]로 구성 하나를 고른다.
// 점수 = 그 구성으로 만들 수 있는 조합의 수 × 구간마다 lift[b][개수]. lift가 없거나 모두 1이면 추첨 방식상 가장 흔한 구성이다.
// 번호 수보다 많이 뽑는 구성과 서로 다른 5게임을 만들 수 없는 구성은 고르지 않는다.
// 동점: 조합의 수가 많은 구성 → 사전순으로 앞선 구성(앞 구간 개수가 적은 쪽).
export function bestRateComposition(sizes, lift = null) {
  let best = null;
  let bestScore = -Infinity;
  let bestWays = 0;
  for (const comp of ALL_COMPOSITIONS) {
    const ways = rateWays(comp, sizes);
    if (ways < RATE_GAMES) continue;
    let score = Math.log(ways);
    if (lift) for (let b = 0; b < comp.length; b++) score += Math.log(lift[b][comp[b]]);
    const tie = Math.abs(score - bestScore) <= SCORE_TIE;
    if (best === null || score > bestScore + SCORE_TIE || (tie && ways > bestWays)) {
      best = comp;
      bestScore = score;
      bestWays = ways;
    }
  }
  return [...best];
}

// upToNo회까지의 기록으로 다음 회차의 출현율 구간별 개수를 예상한다(upToNo를 안 주면 마지막 회차까지).
// 최근 size회 가운데 추첨 직전 100회가 다 있는 회차들에서, 구간마다 '그 구간이 upToNo회와 같은 개수였던 회차'의
// 바로 다음 회차에 몇 개가 나왔는지 세고(tally), 그때그때의 번호 수로 따진 기대 횟수(expected)와 견준다.
// 기대보다 자주 나온 개수는 올리고 덜 나온 개수는 내려서(같았던 경우가 적으면 조금만), 지금 번호 수로 가장 그럴듯한 구성을 고른다.
// draws에는 최근 회차만 있어도 된다(공개판). size회 + 그 직전 100회 = 152회가 있으면 전체 기록으로 계산한 것과 같다.
// upToNo회와 그 직전 100회가 모두 있어야 한다. 없으면 null.
export function analyzeRatePattern(draws, upToNo, size = PATTERN_WINDOW) {
  const upTo = upToNo ?? (draws.length ? draws[draws.length - 1][0] : 0);
  const byNo = new Map(draws.map((d) => [d[0], d]));
  const counts = countsBefore(byNo, upTo + 1);
  const lastCounts = countsBefore(byNo, upTo);
  if (!counts || !lastCounts) return null;
  const sizesOf = (c) => rateComposition(NUMBERS, c);
  const win = [];
  for (let no = upTo - size + 1; no <= upTo; no++) {
    const d = byNo.get(no);
    const before = d && (no === upTo ? lastCounts : countsBefore(byNo, no));
    if (before) win.push({ no, comp: rateComposition(d.slice(2, 8), before), sizes: sizesOf(before) });
  }
  const previous = win[win.length - 1].comp;
  const sizes = sizesOf(counts);
  const lift = [];
  const bands = RATE_BANDS.map((band, b) => {
    const tally = new Array(PICKS + 1).fill(0);
    const expected = new Array(PICKS + 1).fill(0);
    let cases = 0;
    for (let t = 0; t + 1 < win.length; t++) {
      if (win[t + 1].no !== win[t].no + 1 || win[t].comp[b] !== previous[b]) continue;
      tally[win[t + 1].comp[b]]++;
      for (let k = 0; k <= PICKS; k++) expected[k] += hyper(win[t + 1].sizes[b], k);
      cases++;
    }
    lift.push(tally.map((count, k) => (count + PRIOR_WEIGHT) / (expected[k] + PRIOR_WEIGHT)));
    return { ...band, size: sizes[b], previous: previous[b], predicted: 0, cases, hits: 0, tally, expected };
  });
  const predicted = bestRateComposition(sizes, lift);
  const common = bestRateComposition(sizes);
  bands.forEach((band, b) => {
    band.predicted = predicted[b];
    band.hits = band.tally[predicted[b]];
  });
  const last = byNo.get(upTo);
  return {
    from: win[0].no,
    to: upTo,
    len: win.length,
    nextNo: upTo + 1,
    counts, // 다음 회차 기준 번호별 출현율(직전 100회 횟수)
    groups: RATE_BANDS.map((_, b) => NUMBERS.filter((n) => rateBandOf(counts[n]) === b)), // 구간별 지금 번호
    latest: last.slice(2, 8).map((n) => ({ n, rate: lastCounts[n] })), // upToNo회 당첨 번호와 그 추첨 직전 출현율
    previous,
    predicted,
    common, // 지금 번호 수만으로 가장 흔한 구성
    bands,
    odds: rateWays(predicted, sizes) / ALL_WAYS, // 예상한 구성이 추첨 방식상 나올 확률
    bestOdds: rateWays(common, sizes) / ALL_WAYS, // 가장 흔한 구성의 확률
  };
}

// 구간별 번호(groups)와 구간별 개수(comp)가 올바른지: 다섯 칸, 0 이상 정수, 구간의 번호 수 이하, 합 6
function rateCompositionOk(groups, comp) {
  return (
    Array.isArray(groups) &&
    groups.length === RATE_BANDS.length &&
    groups.every((numbers) => Array.isArray(numbers)) &&
    Array.isArray(comp) &&
    comp.length === RATE_BANDS.length &&
    comp.every((k, b) => Number.isInteger(k) && k >= 0 && k <= groups[b].length) &&
    comp.reduce((sum, k) => sum + k, 0) === PICKS
  );
}

// 구간마다 고른 번호(첫 화면의 10개)를 몇 개 쓸지 나누는 방법들. 게임 하나에 고른 번호가 1~2개가 되는 것만.
// splits: [{ take: 구간별로 쓰는 고른 번호 수, ways: 그렇게 만들 수 있는 조합의 수 }]
function poolSplits(groups, predicted, poolNumbers) {
  const inPool = groups.map((numbers) => numbers.filter((n) => poolNumbers.includes(n)));
  const outPool = groups.map((numbers) => numbers.filter((n) => !poolNumbers.includes(n)));
  const splits = [];
  const walk = (b, take, used, ways) => {
    if (ways === 0) return;
    if (b === groups.length) {
      if (used >= MIX_MIN) splits.push({ take, ways });
      return;
    }
    for (let i = 0; i <= Math.min(predicted[b], MIX_MAX - used); i++) {
      walk(b + 1, [...take, i], used + i, ways * choose(inPool[b].length, i) * choose(outPool[b].length, predicted[b] - i));
    }
  };
  walk(0, [], 0, 1);
  return { inPool, outPool, splits, total: splits.reduce((sum, x) => sum + x.ways, 0) };
}

// 구간별 개수(predicted)를 따르면서 고른 번호가 1~2개 든 조합의 수
export function ratePoolWays(groups, predicted, poolNumbers) {
  if (!rateCompositionOk(groups, predicted) || !Array.isArray(poolNumbers)) return 0;
  return poolSplits(groups, predicted, poolNumbers).total;
}

// 구간별 번호(groups)에서 예상 개수(predicted)만큼 뽑은 서로 다른 게임 count개. 각 게임은 오름차순 번호 6개.
// 첫 화면에서 고른 번호(poolNumbers)가 게임마다 1개나 2개 들어가게 하고, 그 조건에 맞는 조합은 모두 같은 가능성으로 뽑는다.
// 조건에 맞는 조합이 count개가 안 되면 고른 번호는 따지지 않는다(구간별 개수가 먼저다).
export function makeRateGames(groups, predicted, poolNumbers, count, randInt) {
  if (!Number.isInteger(count) || count < 1) throw new Error('게임 수가 올바르지 않아요');
  if (!rateCompositionOk(groups, predicted)) throw new Error('구간별 개수가 올바르지 않아요');
  const possible = rateWays(predicted, groups.map((numbers) => numbers.length));
  if (possible < count) throw new Error('서로 다른 조합을 만들지 못했어요');
  const pool = poolSplits(groups, predicted, Array.isArray(poolNumbers) ? poolNumbers : []);
  const usePool = pool.total >= count;
  const games = [];
  const seen = new Set();
  let tries = 0;
  while (games.length < count) {
    if (++tries > count * 200) throw new Error('서로 다른 조합을 만들지 못했어요');
    let picked;
    if (usePool) {
      // 나누는 방법을 조합의 수에 비례해 하나 고른 뒤, 구간마다 고른 번호와 나머지 번호에서 따로 뽑는다
      let at = randInt(pool.total);
      let split = pool.splits[pool.splits.length - 1];
      for (const x of pool.splits) {
        if (at < x.ways) {
          split = x;
          break;
        }
        at -= x.ways;
      }
      picked = groups.flatMap((_, b) => [
        ...sample(pool.inPool[b], split.take[b], randInt),
        ...sample(pool.outPool[b], predicted[b] - split.take[b], randInt),
      ]);
    } else {
      picked = groups.flatMap((numbers, b) => sample(numbers, predicted[b], randInt));
    }
    picked.sort((a, b) => a - b);
    const key = picked.join('-');
    if (seen.has(key)) continue;
    seen.add(key);
    games.push(picked);
  }
  return games;
}

// 저장해 둔 출현율 게임이 지금 구간·예상·고른 번호와 맞는지: count게임이고, 게임마다 1~45의 서로 다른 번호 6개가 오름차순이며,
// 구간별 개수가 예상과 같고, 같은 게임이 없어야 한다. 고른 번호를 따질 수 있을 때(조건에 맞는 조합이 count개 이상)는
// 게임마다 고른 번호가 1개나 2개여야 한다.
export function rateGamesValid(games, groups, predicted, poolNumbers, count = RATE_GAMES) {
  if (!rateCompositionOk(groups, predicted) || !Array.isArray(games) || games.length !== count) return false;
  const pool = Array.isArray(poolNumbers) ? poolNumbers : [];
  const usePool = poolSplits(groups, predicted, pool).total >= count;
  const bandOfNumber = new Map();
  groups.forEach((numbers, b) => numbers.forEach((n) => bandOfNumber.set(n, b)));
  const seen = new Set();
  for (const g of games) {
    if (!Array.isArray(g) || g.length !== PICKS) return false;
    const comp = groups.map(() => 0);
    for (let i = 0; i < PICKS; i++) {
      if (!Number.isInteger(g[i]) || g[i] < 1 || g[i] > MAX_NUMBER || !bandOfNumber.has(g[i])) return false;
      if (i > 0 && g[i - 1] >= g[i]) return false;
      comp[bandOfNumber.get(g[i])]++;
    }
    if (comp.some((k, b) => k !== predicted[b])) return false;
    if (usePool) {
      const inPool = g.filter((n) => pool.includes(n)).length;
      if (inPool < MIX_MIN || inPool > MIX_MAX) return false;
    }
    const key = g.join('-');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// ── 통계 조합 5게임 ───────────────────────────────
// 구간 4개(전체, 최근 100·30·10회)마다 한 게임, 그리고 네 구간의 통계 번호를 모두 모은 것으로 한 게임.
// 게임마다 '그 목록의 번호'(구간의 많이 나온 5개 + 적게 나온 10개)에서 4개, 나머지 2개는 목록 밖의 번호에서 무작위로 뽑는다.
export const STAT_FROM = 4; // 한 게임에 넣는 통계 번호 수

// analyze()가 준 구간 통계로 목록 다섯 개를 만든다: 구간 넷 + 넷을 모두 모은 것. 번호는 겹치지 않게 오름차순.
export function statSources(windows) {
  const sorted = (numbers) => [...new Set(numbers)].sort((a, b) => a - b);
  const sources = windows.map((w) => ({ key: w.key, label: w.label, numbers: sorted([...w.hot, ...w.cold].map((x) => x.n)) }));
  return [...sources, { key: 'any', label: '네 구간 모두', numbers: sorted(sources.flatMap((x) => x.numbers)) }];
}

// 목록에서 몇 개를 쓸지: 4개. 목록 밖의 번호가 2개가 안 되면 모자란 만큼 더 쓰고, 목록이 4개가 안 되면 있는 만큼만 쓴다
// (지금까지의 기록에서는 네 구간을 모두 모아도 밖의 번호가 6개 이상이었다).
function statCount(list) {
  return Math.min(list.length, Math.max(STAT_FROM, PICKS - (MAX_NUMBER - list.length)));
}

// lists(번호 목록들)마다 한 게임씩, 서로 다른 게임을 만든다. 각 게임은 오름차순 번호 6개.
export function makeStatGames(lists, randInt) {
  const games = [];
  const seen = new Set();
  for (const list of lists) {
    const rest = NUMBERS.filter((n) => !list.includes(n));
    const fromList = statCount(list);
    for (let tries = 0; ; tries++) {
      if (tries >= 200) throw new Error('서로 다른 조합을 만들지 못했어요');
      const picked = [...sample(list, fromList, randInt), ...sample(rest, PICKS - fromList, randInt)].sort((a, b) => a - b);
      const key = picked.join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      games.push(picked);
      break;
    }
  }
  return games;
}

// 저장해 둔 통계 조합이 지금 목록들에 맞는지: 목록마다 한 게임이고, 게임마다 1~45의 서로 다른 번호 6개가 오름차순이며,
// 제 목록의 번호가 정해진 개수(보통 4개)만큼 들어 있고, 같은 게임이 없어야 한다.
export function statGamesValid(games, lists) {
  if (!Array.isArray(games) || !Array.isArray(lists) || games.length !== lists.length) return false;
  const seen = new Set();
  for (let i = 0; i < games.length; i++) {
    const g = games[i];
    if (!Array.isArray(g) || g.length !== PICKS || !Array.isArray(lists[i])) return false;
    for (let k = 0; k < PICKS; k++) {
      if (!Number.isInteger(g[k]) || g[k] < 1 || g[k] > MAX_NUMBER) return false;
      if (k > 0 && g[k - 1] >= g[k]) return false;
    }
    if (g.filter((n) => lists[i].includes(n)).length !== statCount(lists[i])) return false;
    const key = g.join('-');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

// ── 고르게 퍼뜨린 10게임(화면의 'AI 추천 조합') ───────────────────────────────
// 과거 출현 횟수는 쓰지 않는다. 번호 45개를 모두 쓰고(30개는 한 번, 15개는 두 번), 어느 두 게임도
// 번호가 2개 이상 겹치지 않게 한다. 게임마다 서로 다른 세 게임과 번호를 하나씩 나눠 쓴다.
// 이렇게 하면 10게임 가운데 한 게임이라도 3개 이상 맞을 가능성이 무작위 10게임(21.4%)보다 높은 23.0%가 된다
// (여러 게임이 함께 맞는 일이 줄어든 만큼이라, 1등 확률과 평균 당첨금은 그대로다).
// 1~31번으로만 된 게임은 만들지 않는다: 당첨 번호가 모두 31 이하였던 회차에는 당첨 게임 수가 계산값보다 많았다.
export const SPREAD_GAMES = 10;
export const SPREAD_HIGH_FROM = 32; // 게임마다 이 번호 이상이 1개는 있어야 한다
const SPREAD_SHARED = 3; // 게임마다 다른 게임과 나눠 쓰는 번호 수
const SPREAD_TRIES = 2000; // 한 번에 조건이 맞을 가능성이 8%쯤이라, 정상 난수로는 이만큼 실패할 일이 없다
const SPREAD_INDEXES = Array.from({ length: SPREAD_GAMES }, (_, i) => i);

// 한 번 만들어 본다. 조건에 안 맞으면 null.
// 세 번의 짝짓기로 만들 수 있는 모양만 나온다(규칙에 맞는 모든 모양을 똑같은 가능성으로 뽑는 것은 아니다).
// 위 확률은 모양에 거의 좌우되지 않는다: 세 게임이 서로 번호를 나눠 쓰는 묶음 하나마다 64/8,145,060씩만 달라진다.
// 또 '32 이상 1개 이상' 조건에 안 맞으면 버리기 때문에, 32 이상인 번호가 두 번 쓰는 번호가 될 가능성이 조금 더 높다
// (한 번호로 두 게임의 조건을 채우기 때문). 당첨 확률과는 관계없다.
function trySpread(randInt) {
  // 게임 10개를 둘씩 짝짓기를 세 번 한다. 같은 짝이 두 번 나오면 그 두 게임이 번호 2개를 나눠 쓰게 되므로 버린다.
  const pairs = [];
  const seen = new Set();
  for (let round = 0; round < SPREAD_SHARED; round++) {
    const order = sample(SPREAD_INDEXES, SPREAD_GAMES, randInt);
    for (let i = 0; i < SPREAD_GAMES; i += 2) {
      const a = Math.min(order[i], order[i + 1]);
      const b = Math.max(order[i], order[i + 1]);
      const key = a * SPREAD_GAMES + b;
      if (seen.has(key)) return null;
      seen.add(key);
      pairs.push([a, b]);
    }
  }
  // 번호 45개를 섞어, 앞의 15개는 짝마다 하나씩(두 게임이 함께 쓴다), 나머지 30개는 게임마다 3개씩 준다.
  const numbers = sample(NUMBERS, MAX_NUMBER, randInt);
  const games = SPREAD_INDEXES.map(() => []);
  pairs.forEach(([a, b], i) => {
    games[a].push(numbers[i]);
    games[b].push(numbers[i]);
  });
  let next = pairs.length;
  for (const g of games) {
    while (g.length < PICKS) g.push(numbers[next++]);
    g.sort((x, y) => x - y);
  }
  return games.every((g) => g[PICKS - 1] >= SPREAD_HIGH_FROM) ? games : null;
}

export function makeSpreadGames(randInt) {
  for (let tries = 0; tries < SPREAD_TRIES; tries++) {
    const games = trySpread(randInt);
    if (games) return games;
  }
  throw new Error('서로 다른 조합을 만들지 못했어요');
}

// 저장해 둔 10게임이 위 규칙에 맞는지.
export function spreadGamesValid(games) {
  if (!Array.isArray(games) || games.length !== SPREAD_GAMES) return false;
  const used = new Array(MAX_NUMBER + 1).fill(0);
  for (const g of games) {
    if (!Array.isArray(g) || g.length !== PICKS) return false;
    for (let i = 0; i < PICKS; i++) {
      if (!Number.isInteger(g[i]) || g[i] < 1 || g[i] > MAX_NUMBER) return false;
      if (i > 0 && g[i - 1] >= g[i]) return false;
      used[g[i]]++;
    }
    if (g[PICKS - 1] < SPREAD_HIGH_FROM) return false;
  }
  // 모든 번호를 한 번이나 두 번 쓴다(60칸이므로 30개는 한 번, 15개는 두 번이 된다)
  for (let n = 1; n <= MAX_NUMBER; n++) if (used[n] !== 1 && used[n] !== 2) return false;
  for (let i = 0; i < SPREAD_GAMES; i++) {
    if (games[i].filter((n) => used[n] === 2).length !== SPREAD_SHARED) return false;
    for (let j = i + 1; j < SPREAD_GAMES; j++) {
      if (games[i].filter((n) => games[j].includes(n)).length > 1) return false;
    }
  }
  return true;
}

// 저장해 둔 게임(saved) 가운데 지금 기록에 맞지 않아 다시 뽑을 묶음을 이어 쓴 글자로 준다('' 없음).
// m: 고른 번호 1~2개 + 무작위 5게임, t: 통계 조합 5게임, w: 고르게 퍼뜨린 10게임, p: 패턴 5게임, r: 출현율 패턴 5게임.
// basis: 지금 마지막 회차, poolNumbers: 지금 고른 번호 10개, predicted: 지금 예상한 번호대별 개수,
// statLists: 지금 통계 조합의 번호 목록 다섯 개(statSources의 numbers),
// rate: 지금 출현율 분석({ groups, predicted }, analyzeRatePattern의 결과). 기록이 모자라 분석이 없으면(null) r은 뽑지 않는다.
// 기준 회차가 다르면 모두 다시 뽑고, 같으면 묶음마다 따로 본다(구성을 바꾸기 전의 저장값은 남아 있는 묶음만 살리고,
// 직접 넣은 회차가 공식 기록으로 바뀌어 회차 번호는 같은데 예상만 달라진 경우에는 패턴 게임만 다시 뽑는다).
// 저장해 둔 게임이 지금 10개·지금 목록·지금 예상으로도 만들 수 있는 게임이면 맞는 것으로 본다. 그래서 회차는 같고
// 고른 10개만 달라졌을 때, 바뀐 번호가 하나도 안 든 게임들은 그대로 둔다(화면의 10개와 어긋나지 않는다).
export function gamesToRedraw(saved, basis, poolNumbers, predicted, statLists, rate = null) {
  const g = saved && typeof saved === 'object' && saved.basis === basis ? saved : null;
  if (!g) return rate ? 'mtwpr' : 'mtwp';
  return (
    (gamesValid(g.m, poolNumbers, 'mix', MIX_GAMES) ? '' : 'm') +
    (statGamesValid(g.t, statLists) ? '' : 't') +
    (spreadGamesValid(g.w) ? '' : 'w') +
    (patternGamesValid(g.p, predicted) ? '' : 'p') +
    (!rate || rateGamesValid(g.r, rate.groups, rate.predicted, poolNumbers) ? '' : 'r')
  );
}

// 최근 k회에 같은 방법을 미리 썼다면 번호대별 개수가 얼마나 맞았는지 되돌아본다(최신 회차부터).
// 회차마다 그 직전까지의 기록만으로 예상한다. 직전 500회(가장 넓은 구간)가 다 있지 않은 회차부터는 세지 않는다.
// exact: 다섯 칸이 모두 맞은 회차 수, matched: 맞은 칸의 합, average: 한 회차에 맞은 칸 수의 평균.
export function reviewPattern(draws, k = PATTERN_WINDOW) {
  const items = [];
  for (let i = draws.length - 1; i >= 0 && items.length < k; i--) {
    const d = draws[i];
    const before = analyzePattern(draws, d[0] - 1);
    if (!before || !before.full) break;
    const actual = patternCounts(d.slice(2, 8));
    const matched = actual.filter((c, b) => c === before.predicted[b]).length;
    items.push({ no: d[0], predicted: before.predicted, actual, matched });
  }
  const n = items.length;
  const matched = items.reduce((sum, x) => sum + x.matched, 0);
  return {
    n,
    from: n ? items[n - 1].no : 0,
    to: n ? items[0].no : 0,
    exact: items.filter((x) => x.matched === BANDS.length).length,
    matched,
    average: n ? matched / n : 0,
    items,
  };
}
