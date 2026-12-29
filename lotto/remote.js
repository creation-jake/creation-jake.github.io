// 공개판에서만 쓴다: 핸드폰 브라우저가 동행복권에서 직접 읽는다.
// 사용자 헤더를 붙이면 브라우저가 사전 요청(OPTIONS)을 보내는데 사이트가 그것을 거절한다.
// 그래서 헤더 없는 단순 GET만 쓴다. 받은 값은 normalizeDraw에서 모두 검사한다.
import { normalizeDraw } from './sync-core.js';

const BASE = 'https://www.dhlottery.co.kr';
const LIST = '/lt645/selectPstLt645InfoNew.do';

async function getJson(path, params) {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(15000) : undefined;
  const res = await fetch(url, { credentials: 'omit', signal });
  if (!res.ok) throw new Error(`동행복권 응답이 ${res.status}예요.`);
  return res.json();
}

const toDraws = (j) => (j?.data?.list || []).map(normalizeDraw);

// 그 회차 언저리 10개. 없는 회차를 물으면 빈 배열.
export const fetchAround = async (no) => toDraws(await getJson(LIST, { srchDir: 'center', srchLtEpsd: no }));
// cursor회보다 앞의 10개
export const fetchOlder = async (cursor) => toDraws(await getJson(LIST, { srchDir: 'older', srchCursorLtEpsd: cursor }));
// cursor회보다 뒤의 10개(더 없으면 빈 배열)
export const fetchNewer = async (cursor) => toDraws(await getJson(LIST, { srchDir: 'latest', srchCursorLtEpsd: cursor }));

// 공식 '번호별 통계'(본번호만): 길이 46 배열, [n] = from~to회에서 n번이 나온 횟수
export async function fetchOfficialCounts(from, to) {
  const j = await getJson('/lt645/selectLt645NoStats.do', { srchStrLtEpsd: from, srchEndLtEpsd: to, srchBnsYn: 'N' });
  const rows = j?.data?.result || [];
  if (rows.length !== 45) throw new Error('동행복권 통계의 모양이 달라졌어요.');
  const counts = new Array(46).fill(0);
  const seen = new Set();
  for (const r of rows) {
    const n = Number(r.wnNo);
    const c = Number(r.cnt);
    if (!Number.isInteger(n) || n < 1 || n > 45 || !Number.isInteger(c) || c < 0) throw new Error('동행복권 통계의 값이 이상해요.');
    // 45줄에 같은 번호가 두 번 있으면 다른 번호 하나가 빠진 것이다
    if (seen.has(n)) throw new Error('동행복권 통계에 같은 번호가 두 번 있어요.');
    seen.add(n);
    counts[n] = c;
  }
  return counts;
}

// 사이트에 부담을 주지 않게 요청 사이를 조금 띄운다
export const pause = () => new Promise((r) => setTimeout(r, 80));
// 더 오래된 회차를 채울 때(급하지 않은 일)는 더 넉넉히 띄운다
export const slowPause = () => new Promise((r) => setTimeout(r, 400));
