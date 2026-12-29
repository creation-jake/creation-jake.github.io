// 동행복권에서 받은 당첨번호를 다루는 계산. 네트워크는 바깥에서 넘겨받아, 가짜 사이트로 시험할 수 있다.
// 공개판(핸드폰이 직접 받는 방식)은 기록 전체 대신 history = { base, draws }만 갖는다.
//   draws : 최근 회차들(base.upTo + 1회부터 끊기지 않고 이어짐)
//   base  : { upTo, counts } = 1~upTo회의 번호별 출현 횟수(공식 '번호별 통계'에서 받음)
import { checkDraws, countNumbers, drawDate, expectedLatestNo, historyShort, patternShort, PATTERN_DEEP, PATTERN_WINDOW } from './lotto-core.js';

// 받아 두는 회차 수. 출현율 패턴(최근 52회 + 그 직전 100회 = 152회)과 지난 10회 되돌아보기(110회)에 필요한 만큼에 여유를 둔다.
export const KEEP = 160;
// 패턴 분석이 최근 500회까지 넓혀 볼 수 있게 받아 두는 깊이: 500회 + 되짚어 보는 52회 + 여유.
// 처음에는 KEEP회만 받아 화면을 띄우고, 그 뒤에 loadOlder로 조금씩 더 받아 채운다.
export const DEEP = PATTERN_DEEP;
const MAX_KEPT = DEEP + KEEP; // 이보다 많이 쌓이면 오래된 회차를 바탕 횟수에 합친다
const OLDER_CHUNK = 50; // loadOlder가 한 번에 받는 회차 수(회차 목록 5쪽)
const WINDOW_SIZES = [100, 30, 10];
const zeros = () => new Array(46).fill(0);
const lastNoOf = (draws) => draws[draws.length - 1][0];

// 사이트 응답 한 건 → [회차, 'YYYY-MM-DD', n1..n6(오름차순), 보너스]. 이상하면 오류.
export function normalizeDraw(item) {
  const no = Number(item.ltEpsd);
  if (!Number.isInteger(no) || no < 1) throw new Error(`회차가 이상해요: ${item.ltEpsd}`);
  const ymd = String(item.ltRflYmd ?? '');
  if (!/^\d{8}$/.test(ymd)) throw new Error(`${no}회 날짜가 이상해요: ${ymd}`);
  const nums = [item.tm1WnNo, item.tm2WnNo, item.tm3WnNo, item.tm4WnNo, item.tm5WnNo, item.tm6WnNo].map(Number);
  const bonus = Number(item.bnsWnNo);
  const all = [...nums, bonus];
  if (all.some((n) => !Number.isInteger(n) || n < 1 || n > 45)) throw new Error(`${no}회 번호가 1~45 범위를 벗어났어요: ${all}`);
  if (new Set(all).size !== 7) throw new Error(`${no}회 번호가 겹쳐요: ${all}`);
  const date = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
  const time = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) throw new Error(`${no}회 날짜가 달력에 없어요: ${ymd}`);
  nums.sort((a, b) => a - b);
  return [no, date, ...nums, bonus];
}

// 그 회차 하나만 물은 공식 통계(번호별 횟수)가 이 회차의 번호 6개와 같은가
export function singleDrawMatches(draw, officialCounts) {
  let total = 0;
  for (let n = 1; n <= 45; n++) total += officialCounts[n] || 0;
  return total === 6 && draw.slice(2, 8).every((n) => officialCounts[n] === 1);
}

// 등수를 가리는 데 쓸 수 있는 기록인가: 서로 다른 당첨번호 6개와 그 밖의 보너스 번호 하나(모두 1~45),
// 추첨일이 그 회차의 토요일에서 엿새 넘게 어긋나지 않음(받아 둔 기록을 검사할 때와 같은 기준)
function usableDraw(draw) {
  const seven = draw.slice(2, 9);
  return seven.length === 7 && new Set(seven).size === 7 && seven.every((n) => Number.isInteger(n) && n >= 1 && n <= 45) && daysOffSchedule(draw) <= 6;
}

// 받아 둔 기록에 없는 한 회차를 받아 온다(QR 당첨 확인에서 쓴다).
// 회차 목록에서 받은 번호가 그 회차만 물은 공식 통계와 같을 때만 돌려준다: 받아 둔 기록을 대조할 때와 같은 기준이다.
// 통계로 대조하는 것은 당첨번호 6개다. 보너스 번호는 대조할 통계가 없어, 모양(1~45, 당첨번호와 겹치지 않음)만 본다.
//   → 기록 [회차, 날짜, 번호 6개, 보너스] · 없는 회차이거나 쓸 수 없는 기록이거나 통계와 다르면(통계 반영이 늦을 때 포함) null · 못 받으면 오류
export async function fetchVerifiedDraw(no, { fetchAround, fetchOfficialCounts, pause = async () => {} }) {
  const draw = (await fetchAround(no)).find((d) => d[0] === no) ?? null;
  if (!draw || !usableDraw(draw)) return null;
  await pause();
  return singleDrawMatches(draw, await fetchOfficialCounts(no, no)) ? draw : null;
}

// 추첨일이 토요일 주기(1회 2002-12-07부터 7일 간격)에서 며칠 어긋났나
export function daysOffSchedule(draw) {
  const expected = Date.parse(`${drawDate(draw[0])}T00:00:00Z`);
  const actual = Date.parse(`${draw[1]}T00:00:00Z`);
  return Math.round(Math.abs(actual - expected) / 86400000);
}

function sameCounts(a, b) {
  for (let n = 1; n <= 45; n++) if (a[n] !== b[n]) return false;
  return true;
}

// '받은 번호가 공식 통계와 다르다'는 오류. 통신이 끊긴 것 같은 다른 오류와 구분하려고 표시를 단다.
function mismatch(message) {
  const err = new Error(message);
  err.mismatch = true;
  return err;
}

// 일을 한꺼번에 limit개씩만 돌린다(사이트에 부담을 주지 않으면서 너무 느리지 않게).
// 하나가 실패하면 새 일은 시작하지 않고, 하던 일이 끝나기를 기다린 뒤에 오류를 던진다.
// 통신 오류가 섞여 있으면 그것을 먼저 알린다(요청이 실패한 상황에서는 '번호가 다르다'는 판단을 믿을 수 없다).
async function runLimited(tasks, limit) {
  let next = 0;
  const errors = [];
  const worker = async () => {
    while (next < tasks.length && errors.length === 0) {
      try {
        await tasks[next++]();
      } catch (err) {
        errors.push(err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  if (errors.length) throw errors.find((e) => !e.mismatch) || errors[0];
}

// history가 공식 통계와 맞는지 확인한다. 하나라도 다르면 오류(err.mismatch = true).
//  - 받은 회차가 이어지는지, 번호·날짜가 올바른지
//  - 전체(1~마지막 회차) = 바탕 횟수 + 받은 회차 (바탕과 받은 회차의 경계가 밀린 것도 여기서 잡힌다)
//  - 최근 100·30·10회
//  - 마지막 singles회는 한 회차씩(회차끼리 번호가 뒤바뀌면 합계로는 안 잡힌다). 기본은 패턴 분석이 회차별로 보는 최근 52회.
//  - blocks가 참이면 그보다 앞선 회차는 10회씩 묶어서(다른 묶음끼리 뒤바뀐 것을 잡는다)
export async function verifyHistory(history, { fetchOfficialCounts, pause = async () => {} }, { singles = PATTERN_WINDOW, blocks = true } = {}) {
  const { base, draws } = history;
  const first = base.upTo + 1;
  const problems = checkDraws(draws, first);
  if (problems.length) throw mismatch(`받은 기록 검사 실패: ${problems[0]}`);
  for (const d of draws) {
    const off = daysOffSchedule(d);
    if (off > 6) throw mismatch(`${d[0]}회 추첨일 ${d[1]}이 예정일 ${drawDate(d[0])}과 ${off}일이나 달라요.`);
  }
  const last = lastNoOf(draws);
  const check = (from, to, mine, what) => async () => {
    await pause();
    if (!sameCounts(await fetchOfficialCounts(from, to), mine)) throw mismatch(`공식 통계와 달라요(${what}).`);
  };

  const tasks = [];
  const mineAll = countNumbers(draws, first, last);
  for (let n = 1; n <= 45; n++) mineAll[n] += base.counts[n];
  tasks.push(check(1, last, mineAll, `전체, 1~${last}회`));
  for (const size of WINDOW_SIZES) {
    const from = last - size + 1;
    if (from < first) continue; // 받은 회차로는 이 구간을 다 덮지 못한다
    tasks.push(check(from, last, countNumbers(draws, from, last), `최근 ${size}회, ${from}~${last}회`));
  }
  const singleFrom = Math.max(0, draws.length - singles);
  for (const d of draws.slice(singleFrom)) {
    tasks.push(async () => {
      await pause();
      if (!singleDrawMatches(d, await fetchOfficialCounts(d[0], d[0]))) throw mismatch(`${d[0]}회 번호가 공식 통계와 달라요.`);
    });
  }
  if (blocks) {
    for (let i = 0; i < singleFrom; i += 10) {
      const part = draws.slice(i, Math.min(i + 10, singleFrom));
      const from = part[0][0];
      const to = part[part.length - 1][0];
      tasks.push(check(from, to, countNumbers(part, from, to), `${from}~${to}회`));
    }
  }
  await runLimited(tasks, 3);
}

// 되돌아보기에 쓰는 가장 오래된 기준 회차(마지막 회차 - 10)까지, 받은 회차 안에 1~45번이 모두 한 번은 나왔는가.
// 그래야 '마지막 출현 회차'를 전체 기록으로 계산한 것과 똑같이 알 수 있다. (새 회차 하나를 뺄 수도 있어 11회 앞까지 본다)
function coversAllNumbers(draws) {
  const seen = new Set();
  for (const d of draws.slice(0, Math.max(0, draws.length - 11))) for (let k = 2; k <= 7; k++) seen.add(d[k]);
  return seen.size === 45;
}

// 받아 둔 회차가 출현율 패턴에 모자란가(예전 판은 110회만 받아 두었다). 모자라면 loadMore로 한 번 새로 받는다.
// 1회부터 다 갖고 있으면 더 받을 것이 없다.
export function needsMore(history) {
  return historyShort(history.draws.length, history.base.upTo);
}

// 처음 받기: 최근 keep회 남짓 + 그 앞 구간의 바탕 횟수.
// 돌려주는 값: { history, pending }  pending은 '사이트에는 올라왔지만 공식 통계에 아직 안 들어간 회차'(없으면 null)
export async function loadRecent({
  nowMs,
  fetchAround,
  fetchOlder,
  fetchNewer,
  fetchOfficialCounts,
  pause = async () => {},
  keep = KEEP,
  onProgress = () => {},
}) {
  const expected = expectedLatestNo(nowMs);
  let page = await fetchAround(expected);
  if (page.length === 0 && expected > 1) {
    await pause();
    page = await fetchAround(expected - 1); // 나왔어야 할 회차가 아직 안 올라온 때
  }
  if (page.length === 0) throw new Error('동행복권에서 당첨번호를 받지 못했어요.');

  const byNo = new Map(page.map((d) => [d[0], d]));
  const minNo = () => Math.min(...byNo.keys());
  const maxNo = () => Math.max(...byNo.keys());
  const sorted = () => [...byNo.values()].sort((a, b) => a[0] - b[0]);
  onProgress(byNo.size, keep);

  // 더 새 회차가 있으면 끝까지
  for (let i = 0; i < 12; i++) {
    await pause();
    const before = maxNo();
    const newer = await fetchNewer(before);
    for (const d of newer) byNo.set(d[0], d);
    if (maxNo() <= before) break;
    onProgress(byNo.size, keep);
  }
  // 앞쪽으로: keep회보다 하나 더(가장 새 회차를 빼게 되더라도 keep회가 남게),
  // 그리고 받은 범위 안에 모든 번호가 한 번은 나올 때까지(보통은 keep회면 충분하다. 최대 40쪽 더).
  // 400회 넘게 한 번도 안 나온 번호가 있을 때만 40쪽으로 모자라는데, 그런 일은 사실상 없다.
  let extra = 0;
  while (minNo() > 1 && (byNo.size < keep + 1 || (!coversAllNumbers(sorted()) && extra++ < 40))) {
    await pause();
    const before = minNo();
    const older = await fetchOlder(before);
    for (const d of older) byNo.set(d[0], d);
    onProgress(byNo.size, keep);
    if (minNo() >= before) break;
  }

  const draws = sorted();
  if (draws.length < keep && draws[0][0] > 1) throw new Error(`당첨번호를 충분히 받지 못했어요(${draws.length}회분).`);

  const upTo = draws[0][0] - 1;
  await pause();
  const base = { upTo, counts: upTo >= 1 ? await fetchOfficialCounts(1, upTo) : zeros(), lastSeen: zeros() };
  const history = { base, draws };
  const site = { fetchOfficialCounts, pause };
  try {
    await verifyHistory(history, site);
    return { history, pending: null };
  } catch (err) {
    // 방금 추첨한 회차가 공식 통계에 아직 안 들어갔을 수 있다. 그 회차만 빼고 다시 확인한다.
    if (!err.mismatch || draws.length < 2) throw err;
    const without = { base, draws: draws.slice(0, -1) };
    try {
      await verifyHistory(without, site);
    } catch (again) {
      throw again.mismatch ? err : again;
    }
    return { history: without, pending: lastNoOf(draws) };
  }
}

// 받아 둔 기록(history)이 모자랄 때 처음 받기를 한 번 더 해서 채운다. 돌려주는 값은 loadRecent와 같다.
// 새로 받은 것이 지금 것보다 오래된 회차에서 끝나면 쓰지 않고 오류를 낸다: 사이트가 잠깐 옛 목록이나 옛 통계를 줄 때
// 받아 둔 회차(와 그 뒤에 직접 넣은 회차)를 잃지 않게.
export async function loadMore({ history, ...site }) {
  const fresh = await loadRecent(site);
  if (lastNoOf(fresh.history.draws) < lastNoOf(history.draws)) throw new Error('새로 받은 기록이 지금 것보다 오래됐어요.');
  return fresh;
}

// 이미 받은 기록 뒤에 새 회차를 붙인다.
//   { result: 'NOCHANGE' }                         이미 최신
//   { result: 'PENDING', expected, reason? }       새 회차가 아직 없거나 공식 통계와 아직 안 맞음(기록은 그대로 둔다)
//   { result: 'UPDATED', history, added, pending } 새 기록. pending은 통계 반영을 기다리느라 뺀 가장 새 회차(없으면 null)
//   { result: 'RELOAD' }                           너무 많이 밀림 → loadRecent로 처음부터 다시
// 통신이 끊긴 것 같은 오류는 그대로 던진다.
export async function syncNewer({ history, nowMs, fetchNewer, fetchOfficialCounts, pause = async () => {} }) {
  const last = lastNoOf(history.draws);
  const expected = expectedLatestNo(nowMs);
  if (last >= expected) return { result: 'NOCHANGE' };

  const added = [];
  let cursor = last;
  for (;;) {
    if (added.length) await pause();
    const page = (await fetchNewer(cursor)).filter((d) => d[0] > cursor).sort((a, b) => a[0] - b[0]);
    if (page.length === 0) break;
    added.push(...page);
    cursor = page[page.length - 1][0];
    if (added.length > 60) return { result: 'RELOAD' };
  }
  if (added.length === 0) return { result: 'PENDING', expected };

  const site = { fetchOfficialCounts, pause };
  const tryWith = async (extra) => {
    const merged = { base: history.base, draws: [...history.draws, ...extra] };
    // 새로 붙이는 회차는 모두 한 회차씩 대조한다(앞서 받은 회차는 받을 때 이미 대조했다)
    await verifyHistory(merged, site, { singles: extra.length, blocks: false });
    return merged;
  };
  try {
    const merged = await tryWith(added);
    return { result: 'UPDATED', history: compact(merged), added: added.map((d) => d[0]), pending: null };
  } catch (err) {
    if (!err.mismatch) throw err;
    // 가장 새 회차만 통계 반영이 늦은 경우: 그 회차만 빼고 넣는다
    if (added.length > 1) {
      try {
        const merged = await tryWith(added.slice(0, -1));
        return { result: 'UPDATED', history: compact(merged), added: added.slice(0, -1).map((d) => d[0]), pending: lastNoOf(added) };
      } catch (again) {
        if (!again.mismatch) throw again;
      }
    }
    return { result: 'PENDING', expected: last + 1, reason: err.message };
  }
}

// 받아 둔 회차가 패턴 분석(최근 500회까지)에 모자라고, 더 오래된 회차가 남아 있는가. 그러면 loadOlder로 조금씩 더 받는다.
export function needsDeep(history) {
  return patternShort(history.draws.length, history.base.upTo);
}

// 받아 둔 기록 앞에 더 오래된 회차를 chunk회(기본 50회) 붙인다. 넘겨받은 history는 건드리지 않고 새 기록을 돌려준다.
// 사이트에 부담을 주지 않게 한 번에 조금만 받는다: 회차 목록 5쪽 + 그 구간의 공식 통계 1번, 모두 하나씩 차례로.
// 여러 번 부르면 이어서 받는다(부를 때마다 저장해 두면 중간에 끊겨도 다음에 이어 받을 수 있다).
//  - 받은 회차가 빠짐없이 이어지고 번호·날짜가 올바른지, 그 구간의 번호별 횟수가 공식 통계와 같은지 확인한다.
//    다르면 붙이지 않고 오류(err.mismatch = true). 통신이 끊긴 것 같은 오류는 그대로 던진다.
//  - 바탕 횟수는 붙인 회차만큼 뺀다(바탕 횟수는 처음 받을 때 공식 통계에서 받은 값이다).
//  - 더 받을 것이 없으면(1회까지 다 있음) 묻지 않고 history를 그대로 돌려준다.
export async function loadOlder({ history, fetchOlder, fetchOfficialCounts, pause = async () => {}, chunk = OLDER_CHUNK }) {
  const { base, draws } = history;
  const first = draws[0][0];
  if (base.upTo !== first - 1) throw mismatch('바탕 정보가 받은 회차와 이어지지 않아요.');
  if (first <= 1) return history;
  const from = Math.max(1, first - chunk);
  const byNo = new Map();
  let cursor = first;
  // 한 쪽이 10회다. 쪽마다 회차가 덜 와도 끝없이 묻지 않게 쪽 수를 정해 둔다.
  for (let page = 0; cursor > from && page < Math.ceil(chunk / 10) + 2; page++) {
    await pause();
    const older = (await fetchOlder(cursor)).filter((d) => d[0] < cursor);
    if (older.length === 0) break;
    for (const d of older) byNo.set(d[0], d);
    cursor = Math.min(...older.map((d) => d[0]));
  }
  if (cursor > from) throw new Error(`더 오래된 회차를 받지 못했어요(${cursor - 1}회에서 멈춤).`);
  const added = [...byNo.values()].filter((d) => d[0] >= from).sort((a, b) => a[0] - b[0]);
  const problems = checkDraws(added, from);
  if (problems.length) throw mismatch(`받은 기록 검사 실패: ${problems[0]}`);
  if (added.length !== first - from) throw mismatch(`받은 기록 검사 실패: ${from}~${first - 1}회 가운데 빠진 회차가 있어요.`);
  for (const d of added) {
    const off = daysOffSchedule(d);
    if (off > 6) throw mismatch(`${d[0]}회 추첨일 ${d[1]}이 예정일 ${drawDate(d[0])}과 ${off}일이나 달라요.`);
  }
  const mine = countNumbers(added, from, first - 1);
  await pause();
  if (!sameCounts(await fetchOfficialCounts(from, first - 1), mine)) throw mismatch(`공식 통계와 달라요(${from}~${first - 1}회).`);
  const upTo = from - 1;
  const counts = base.counts.map((c, n) => c - mine[n]);
  if (counts.some((c) => c < 0) || (upTo === 0 && counts.some((c) => c !== 0))) throw mismatch('바탕 횟수가 받은 회차와 맞지 않아요.');
  // 붙인 회차 안에 든 '마지막 출현 회차'는 이제 받은 회차에서 알 수 있다
  const lastSeen = (base.lastSeen ?? zeros()).map((no) => (no > upTo ? 0 : no));
  return { base: { upTo, counts, lastSeen }, draws: [...added, ...draws] };
}

// 더 오래된 회차를 패턴 분석에 필요한 깊이(DEEP)까지 chunk회씩 이어 받는다(loadOlder를 되풀이한다).
//   alive()          이 일을 계속해도 되는가. 거짓이 되면(그사이 다른 확인이 시작됨) 다음 요청을 보내지 않고 끝낸다.
//   onChunk(history) 한 묶음을 다 받을 때마다 그때까지의 기록을 넘긴다(저장은 부르는 쪽에서: 중간에 끊겨도 이어 받게).
// 돌려주는 값: { history, stale, stopped }  history는 마지막으로 넘긴 기록(하나도 못 받았으면 넘겨받은 그대로)
//   stale   alive()가 거짓이 되어 그만뒀다. 받던 묶음은 버렸다. 부른 쪽은 화면과 상태를 건드리지 말아야 한다
//           (새로 시작한 확인이 맡는다). 그만두게 된 뒤에 난 오류도 여기에 든다.
//   stopped 통신이 끊기거나 공식 통계와 달라서, 또는 더 받아지지 않아서 다 채우지 못했다. 다음에 다시 부르면 이어 받는다.
export async function loadDeep({ history, alive = () => true, onChunk = () => {}, fetchOlder, fetchOfficialCounts, pause = async () => {}, chunk = OLDER_CHUNK }) {
  // 요청을 보내기 바로 앞에서 한 번 더 본다(쉬는 사이에 그만두게 됐을 수 있다)
  const whileAlive =
    (ask) =>
    async (...args) => {
      if (!alive()) throw new Error('다른 확인이 시작됐어요.');
      return ask(...args);
    };
  const site = { fetchOlder: whileAlive(fetchOlder), fetchOfficialCounts: whileAlive(fetchOfficialCounts), pause, chunk };
  let now = history;
  try {
    while (needsDeep(now)) {
      const next = await loadOlder({ history: now, ...site });
      if (!alive()) return { history: now, stale: true, stopped: false };
      // 더 받아지지 않으면(저장된 기록이 망가졌을 때) 끝없이 돌지 않게 멈춘다
      if (next.draws.length <= now.draws.length) return { history: now, stale: false, stopped: true };
      now = next;
      onChunk(now);
    }
  } catch {
    return alive() ? { history: now, stale: false, stopped: true } : { history: now, stale: true, stopped: false };
  }
  return { history: now, stale: false, stopped: false };
}

// 받은 회차가 너무 많이 쌓이면 오래된 것을 바탕 정보에 합쳐 keep회만 남긴다(계산 결과는 같다).
// 합친 회차의 번호별 횟수와 마지막 출현 회차를 바탕 정보에 적어 둔다.
// 기본은 패턴 분석이 500회를 다 볼 수 있는 깊이(DEEP)를 남긴다.
export function compact(history, keep = DEEP, max = MAX_KEPT) {
  const { base, draws } = history;
  if (draws.length <= max) return history;
  const cut = draws.length - keep;
  const counts = [...base.counts];
  const lastSeen = base.lastSeen ? [...base.lastSeen] : zeros();
  for (const d of draws.slice(0, cut)) {
    for (let k = 2; k <= 7; k++) {
      counts[d[k]]++;
      lastSeen[d[k]] = d[0];
    }
  }
  return { base: { upTo: draws[cut - 1][0], counts, lastSeen }, draws: draws.slice(cut) };
}
