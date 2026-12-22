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
export function makeRandInt(nextUint32) {
  return (n) => {
    const limit = Math.floor(4294967296 / n) * n;
    for (;;) {
      const v = nextUint32();
      if (v < limit) return v % n;
    }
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

// 풀 10개로 서로 다른 게임 count개를 만든다. 각 게임은 오름차순 번호 6개.
// 방식 A: 풀 안에서 6개.  방식 B: 풀에서 4개 + 풀을 뺀 나머지 35개에서 2개.
export function makeGames(poolNumbers, mode, count, randInt) {
  if (mode !== 'A' && mode !== 'B') throw new Error(`모르는 방식이에요: ${mode}`);
  const pool = [...poolNumbers];
  const rest = NUMBERS.filter((n) => !pool.includes(n));
  const games = [];
  const seen = new Set();
  let tries = 0;
  while (games.length < count) {
    if (++tries > count * 200) throw new Error('서로 다른 조합을 만들지 못했어요');
    const picked = mode === 'A' ? sample(pool, 6, randInt) : [...sample(pool, 4, randInt), ...sample(rest, 2, randInt)];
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

// 저장해 둔 게임 10개가 지금 풀과 방식에 맞는지: 게임마다 1~45의 서로 다른 번호 6개가 오름차순이고,
// 같은 게임이 없고, 방식 A는 6개 모두, 방식 B는 정확히 4개가 풀 번호여야 한다.
export function gamesValid(games, poolNumbers, mode) {
  if (!Array.isArray(games) || games.length !== 10) return false;
  const seen = new Set();
  for (const g of games) {
    if (!Array.isArray(g) || g.length !== 6) return false;
    for (let i = 0; i < 6; i++) {
      if (!Number.isInteger(g[i]) || g[i] < 1 || g[i] > MAX_NUMBER) return false;
      if (i > 0 && g[i - 1] >= g[i]) return false;
    }
    const inPool = g.filter((n) => poolNumbers.includes(n)).length;
    if (inPool !== (mode === 'A' ? 6 : 4)) return false;
    const key = g.join('-');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}
