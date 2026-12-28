// QR 당첨 확인의 계산: 용지 QR 글 해석과 등수 판정. 화면은 qr-view.js에 있다.
import { drawDate } from './lotto-core.js';

// 칸 앞 글자가 뜻하는 것
export const KIND_NAME = Object.freeze({ q: '자동', m: '수동', s: '반자동' });
// 금액이 정해져 있는 등수. 1~3등은 회차마다 달라서 적지 않는다.
export const FIXED_PRIZE = Object.freeze({ 4: '5만 원', 5: '5천 원' });

const SLOT_NAMES = ['A', 'B', 'C', 'D', 'E'];
const SERIAL_DIGITS = 10; // 알려진 용지의 발권번호 자릿수
// 용지 QR에 쓰인 주소들(지금: m.dhlottery.co.kr, 예전: qr.dhlottery.co.kr, qr.645lotto.net, qr.nlotto.co.kr).
// 이 주소로 로또 용지인지 알아볼 뿐이고, 주소를 열지는 않는다.
const HOSTS = ['dhlottery.co.kr', '645lotto.net', 'nlotto.co.kr'];

const fail = (reason) => ({ ok: false, reason });

// 로또 6/45 용지의 QR 글을 읽는다(공식 문서는 없고 공개 자료로 대조한 모양):
//   http://m.dhlottery.co.kr/?v= + 회차 4자리 + (글자 1 + 번호 2자리 × 6) × 5칸 + 발권번호
//   글자: q 자동, m 수동, s 반자동, n 빈 칸(번호 자리가 모두 0)
// 회차와 게임만 꺼낸다. 발권번호는 읽지 않고, QR 원문도 결과에 담지 않는다.
//   → { ok: true, drawNo, games: [{ slot: 'A'~'E', kind: 'q' | 'm' | 's' | '', numbers: [오름차순 6개] }], unusual }
//      unusual: 읽히기는 했지만 위의 알려진 모양(다섯 칸 + 발권번호 열 자리, 글자 q·m·s·n)과 다르다.
//      이런 글은 칸의 경계가 어긋났을 수 있으므로, 화면이 용지의 번호와 꼭 견줘 보라고 알린다.
//   → { ok: false, reason }
//      'empty' 글이 없음 · 'not-lotto' 복권 용지의 QR이 아님 · 'pension' 연금복권 · 'other' 로또 6/45가 아닌 복권
//      'broken' 로또 6/45 모양인데 번호가 올바르지 않음(틀린 번호로 판정하지 않게 읽지 않는다)
export function parseTicket(text) {
  if (typeof text !== 'string' || !text.trim()) return fail('empty');
  let url;
  try {
    url = new URL(text.trim());
  } catch {
    return fail('not-lotto');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail('not-lotto');
  const host = url.hostname.toLowerCase();
  if (!HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return fail('not-lotto');
  // 주소의 v(대문자 V도 받는다)가 하나만 있어야 한다
  const values = [...url.searchParams].filter(([key]) => key.toLowerCase() === 'v').map(([, v]) => v);
  if (!values.length) return fail('not-lotto');
  if (values.length > 1) return fail('broken');
  const value = values[0].trim().toLowerCase();
  if (value.startsWith('pd')) return fail('pension');
  if (!/^\d{4}[a-z]/.test(value)) return fail('other');

  const m = /^(\d{4})((?:[a-z]\d{12})+)(\d*)$/.exec(value);
  if (!m) return fail('broken');
  const drawNo = Number(m[1]);
  const slots = m[2].match(/[a-z]\d{12}/g);
  if (drawNo < 1 || slots.length > SLOT_NAMES.length) return fail('broken');
  let unusual = slots.length !== SLOT_NAMES.length || m[3].length !== SERIAL_DIGITS;

  const games = [];
  for (const [i, part] of slots.entries()) {
    const letter = part[0];
    const digits = part.slice(1);
    if (/^0+$/.test(digits)) {
      if (letter !== 'n') unusual = true; // 빈 칸인데 빈 칸 표시가 아니다
      continue;
    }
    if (letter === 'n') return fail('broken'); // 빈 칸 표시인데 번호가 있다
    const numbers = digits.match(/\d{2}/g).map(Number);
    if (numbers.some((n) => n < 1 || n > 45) || new Set(numbers).size !== 6) return fail('broken');
    if (!(letter in KIND_NAME)) unusual = true;
    games.push({ slot: SLOT_NAMES[i], kind: letter in KIND_NAME ? letter : '', numbers: numbers.sort((a, b) => a - b) });
  }
  if (!games.length) return fail('broken');
  return { ok: true, drawNo, games, unusual };
}

export const rankName = (rank) => (rank >= 1 && rank <= 5 ? `${rank}등` : '낙첨');

// 한 게임의 등수. draw: [회차, 날짜, 당첨번호 6개, 보너스]
//   6개 1등 · 5개 + 보너스 2등 · 5개 3등 · 4개 4등 · 3개 5등 · 그 아래 0(낙첨)
// hits: 당첨번호 6개와 겹친 번호. bonusHit: 2등일 때만 true(보너스 번호는 5개가 맞았을 때만 쓴다).
export function judgeGame(numbers, draw) {
  const winning = draw.slice(2, 8);
  const hits = numbers.filter((n) => winning.includes(n));
  let rank = 0;
  if (hits.length === 6) rank = 1;
  else if (hits.length === 5) rank = numbers.includes(draw[8]) ? 2 : 3;
  else if (hits.length === 4) rank = 4;
  else if (hits.length === 3) rank = 5;
  return { hits, bonusHit: rank === 2, rank };
}

// 용지 전체를 그 회차 당첨번호와 견준다.
//   → { drawNo, date, numbers, bonus, games: [{ slot, kind, numbers, hits, bonusHit, rank }], won(당첨 게임 수), best(가장 높은 등수, 없으면 0) }
export function judgeTicket(ticket, draw) {
  if (draw[0] !== ticket.drawNo) throw new Error('용지의 회차와 당첨번호의 회차가 달라요');
  const games = ticket.games.map((g) => ({ ...g, ...judgeGame(g.numbers, draw) }));
  const ranks = games.map((g) => g.rank).filter((rank) => rank > 0);
  return { drawNo: draw[0], date: draw[1], numbers: draw.slice(2, 8), bonus: draw[8], games, won: ranks.length, best: ranks.length ? Math.min(...ranks) : 0 };
}

// 회차가 이어진 기록(오름차순)에서 no회를 찾는다. 없으면 null.
export function findDraw(official, no) {
  if (!official.length) return null;
  const draw = official[no - official[0][0]];
  return draw && draw[0] === no ? draw : null;
}

// 용지의 회차를 무엇으로 판정할지 정한다.
//   'drawn'   받아 둔 공식 기록에 있다 → 그 기록(draw)으로 판정
//   'future'  아직 추첨 전이다 → 추첨일(date)을 알려 준다
//   'missing' 추첨은 시작됐는데 받아 둔 기록에 없다 → 더 받아 보거나, 확인할 수 없다고 알린다(낙첨이라고 하지 않는다)
// 추첨은 토요일 밤 8시 35분(한국 시각 = 11:35 UTC)에 시작한다. 그때부터는 결과가 아직 없어도 '추첨 전'이라고 하지 않는다.
// 보너스 번호가 없는 기록(0)으로는 2등과 3등을 가릴 수 없으므로 판정에 쓰지 않는다.
export function ticketStatus(drawNo, official, nowMs) {
  const draw = findDraw(official, drawNo);
  if (draw && draw[8] >= 1) return { state: 'drawn', draw };
  const date = drawDate(drawNo);
  if (nowMs < Date.parse(`${date}T11:35:00Z`)) return { state: 'future', date };
  return { state: 'missing' };
}

// ── 카메라 화면과 사진에서 읽을 자리 ───────────────────────────────
const SCAN_PART = 0.76; // 카메라 화면의 짧은 변 가운데 이만큼(화면에 그린 네모 틀보다 조금 넉넉하다)
const SCAN_MAX = 760; // 읽을 때 줄이는 크기(픽셀)
export const PHOTO_SIDE = 2000; // 사진은 긴 변을 이만큼으로 줄여 읽는다
const PART = 0.6; // 큰 사진에서 잘라 읽는 조각의 크기(사진에 대한 비율)

// 카메라 화면(w × h 픽셀)에서 QR을 읽는 자리: 가운데 정사각형. 760픽셀보다 크면 줄여 읽는다(늘리지는 않는다).
// QR 해독기(qr-scanner)의 scanRegion 모양 그대로다.
export function scanRegion(w, h) {
  const side = Math.max(1, Math.round(Math.min(w, h) * SCAN_PART));
  const size = Math.min(side, SCAN_MAX);
  return { x: Math.round((w - side) / 2), y: Math.round((h - side) / 2), width: side, height: side, downScaledWidth: size, downScaledHeight: size };
}

// 사진(w × h 픽셀)에서 차례로 읽어 볼 조각들. { x, y, w, h }는 사진에서 자를 자리, outW × outH는 읽을 때의 크기.
//   1) 통째로(긴 변을 PHOTO_SIDE로 줄여서)
//   2) 긴 변이 2,500픽셀을 넘는 큰 사진이면 네 귀퉁이에서 60%씩: 사진 속의 작은 QR이 더 크게 읽힌다.
//      조각이 40%씩 겹치므로, 폭이 사진의 20% 이하인 QR은 어느 한 조각에 온전히 들어간다.
export function photoParts(w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) return [];
  const part = (x, y, pw, ph) => {
    const scale = Math.min(1, PHOTO_SIDE / Math.max(pw, ph));
    return { x, y, w: pw, h: ph, outW: Math.max(1, Math.round(pw * scale)), outH: Math.max(1, Math.round(ph * scale)) };
  };
  const parts = [part(0, 0, w, h)];
  if (Math.max(w, h) > PHOTO_SIDE * 1.25) {
    const pw = Math.round(w * PART);
    const ph = Math.round(h * PART);
    for (const y of [0, h - ph]) for (const x of [0, w - pw]) parts.push(part(x, y, pw, ph));
  }
  return parts;
}
