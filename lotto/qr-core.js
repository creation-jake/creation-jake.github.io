// QR 당첨 확인의 계산: 용지 QR 글 해석과 등수 판정. 화면은 qr-view.js에 있다.
import { drawDate } from './lotto-core.js';

// 칸 앞 글자가 뜻하는 것
export const KIND_NAME = Object.freeze({ q: '자동', m: '수동', s: '반자동' });
// 금액이 정해져 있는 등수. 1~3등은 회차마다 달라서 적지 않는다.
export const FIXED_PRIZE = Object.freeze({ 4: '5만 원', 5: '5천 원' });

// 알려진 모양과 다른 점의 이름과, 화면의 주의 글 괄호 안에 늘어놓을 짧은 이름(QR에서 읽은 글자·번호는 담지 않는다)
export const ODD_NOTE = Object.freeze({
  letter: '처음 보는 게임 종류 표시',
  zero: '빈 칸의 표시',
  order: '번호가 적힌 차례',
});
const ODD_ORDER = ['letter', 'zero', 'order'];

const SLOT_NAMES = ['A', 'B', 'C', 'D', 'E'];
// 용지 QR에 쓰인 주소들(지금: m.dhlottery.co.kr, 예전: qr.dhlottery.co.kr, qr.645lotto.net, qr.nlotto.co.kr).
// 이 주소로 로또 용지인지 알아볼 뿐이고, 주소를 열지는 않는다.
const HOSTS = ['dhlottery.co.kr', '645lotto.net', 'nlotto.co.kr'];

const fail = (reason) => ({ ok: false, reason });

// 로또 6/45 용지의 QR 글을 읽는다(공식 문서는 없고 공개 자료로 대조한 모양):
//   http://m.dhlottery.co.kr/?v= + 회차 4자리 + (글자 1 + 번호 2자리 × 6) × 5칸까지 + 발권번호
//   글자: q 자동, m 수동, s 반자동, n 빈 칸(번호 자리가 모두 0)
// 회차와 게임만 꺼낸다. 발권번호는 읽지 않고, QR 원문도 결과에 담지 않는다.
// 칸 수(1~5)와 발권번호 자릿수는 따지지 않는다: 칸은 글자로 시작해 경계가 분명하고 발권번호는 쓰지 않는 값이다.
//   (공개 자료로는 "다섯 칸 + 발권번호 열 자리"였는데, 2026-12-29에 실제 용지가 이 모양과 어딘가 달랐다. 어디인지는 모른다.)
//   → { ok: true, drawNo, games: [{ slot: 'A'~'E', kind: 'q' | 'm' | 's' | '', numbers: [오름차순 6개] }], unusual, odd }
//      odd: 알려진 모양과 다른 점의 이름들(ODD_NOTE의 열쇠). 'letter' 처음 보는 종류 글자 · 'zero' 번호가 모두 0인데 빈 칸 글자가 아님
//        · 'order' 번호가 작은 수부터 적혀 있지 않음(알려진 용지는 작은 수부터다. 자리가 밀려 읽혔을 때의 낌새이기도 하다)
//      unusual: odd가 하나라도 있다. 화면은 결과를 그대로 보여 주면서, 읽은 번호를 용지와 꼭 견줘 보라고 알린다.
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
  const odd = new Set();

  const games = [];
  for (const [i, part] of slots.entries()) {
    const letter = part[0];
    const digits = part.slice(1);
    if (/^0+$/.test(digits)) {
      if (letter !== 'n') odd.add('zero'); // 빈 칸인데 빈 칸 표시가 아니다
      continue;
    }
    if (letter === 'n') return fail('broken'); // 빈 칸 표시인데 번호가 있다
    const numbers = digits.match(/\d{2}/g).map(Number);
    if (numbers.some((n) => n < 1 || n > 45) || new Set(numbers).size !== 6) return fail('broken');
    if (!(letter in KIND_NAME)) odd.add('letter');
    if (numbers.some((n, k) => k > 0 && n < numbers[k - 1])) odd.add('order');
    games.push({ slot: SLOT_NAMES[i], kind: letter in KIND_NAME ? letter : '', numbers: numbers.sort((a, b) => a - b) });
  }
  if (!games.length) return fail('broken');
  const list = ODD_ORDER.filter((name) => odd.has(name));
  return { ok: true, drawNo, games, unusual: list.length > 0, odd: list };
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
// 공개판이 판정에 바로 쓰는 받아 둔 기록: 가장 새 limit회(기본 52회)만.
// 공개판이 받아 둔 기록 가운데 '한 회차씩' 공식 통계와 대조한 것은 처음 받을 때의 가장 새 52회와 그 뒤에 붙인 새 회차뿐이다
// (sync-core.js의 verifyHistory·syncNewer). 그보다 앞선 회차는 10회·50회씩 묶어서만 대조해서, 같은 묶음 안에서 회차끼리
// 번호가 뒤바뀐 것은 잡지 못한다. 그래서 판정에는 쓰지 않고, 그런 회차의 용지는 읽을 때 그 회차만 따로 받아 한 회차씩 대조한다.
// (1년이 지난 회차는 당첨금 지급 기한도 지났다.)
export const JUDGE_RECENT = 52;
export function judgeRecords(official, limit = JUDGE_RECENT) {
  return official.length > limit ? official.slice(-limit) : official;
}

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

// ── 카메라로 읽기 ───────────────────────────────
// 로또 용지의 QR은 작고 촘촘하다(약 16mm에 45모듈쯤, 모듈 하나가 0.35mm쯤). 초점이 맞는 거리(한 뼘 안팎)에서 비추면
// 영상 속 모듈 하나가 3~5픽셀뿐이라, 영상을 줄여 읽거나 거칠게 줄이면 읽히지 않는다.
export const SCAN_SIDE = 840; // 해독기에 넘기는 그림의 한 변(픽셀)
const ZOOM = 2; // 기기가 되면 이만큼 당긴다(주 카메라의 화소를 그대로 쓰는 배율쯤)
const ZOOM_MIN = 1.5; // 이만큼도 못 당기는 카메라는 당기지 않는다
const SHARP_LONG = 2560; // 긴 변이 이보다 작은 영상은, 카메라가 되면 더 큰 영상을 바란다
const SHARP_SHORT = 1440;
const SHARP_MAX = [3840, 2160]; // 바라는 가장 큰 영상(4K)

const whole = (n) => Number.isInteger(n) && n >= 1;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// 카메라 영상(w × h 픽셀)에서 번갈아 읽어 볼 자리들: { x, y, side, out }
//   x, y, side: 영상에서 자를 가운데 정사각형. out: 해독기에 넘길 한 변(부드럽게 맞춘다. out > side면 키워서, out < side면 줄여서)
//   scale: 미리보기를 키워 보여 주는 배율(previewScale). 화면에 보이는 자리(가운데, 짧은 변 ÷ scale)만 읽는다:
//     보이지 않는 곳에 놓인 다른 용지를 읽어 그 용지의 결과를 보여 주면 안 된다.
//   1) 보이는 자리의 가운데를 줄이지 않고 그대로(SCAN_SIDE까지)
//   2) 그 가운데 절반을 2배로 키워서: 작게 찍힌 QR
//   3) 보이는 자리가 넉넉히 더 크면(SCAN_SIDE의 1.25배 이상) 보이는 자리 전체(SCAN_SIDE의 2배까지)를 줄여서: 크게 찍혔거나 네모 밖에 비춘 QR
export function scanPasses(w, h, scale = 1) {
  if (!whole(w) || !whole(h)) return [];
  const seen = Math.max(1, Math.round(Math.min(w, h) / (scale >= 1 ? scale : 1)));
  const at = (side, out) => ({ x: Math.round((w - side) / 2), y: Math.round((h - side) / 2), side, out });
  const fine = Math.min(seen, SCAN_SIDE);
  const passes = [at(fine, fine)];
  const half = Math.floor(fine / 2);
  if (half >= 100) passes.push(at(half, half * 2));
  if (seen >= SCAN_SIDE * 1.25) passes.push(at(Math.min(seen, SCAN_SIDE * 2), SCAN_SIDE));
  return passes;
}

// 기기의 해독기(BarcodeDetector)가 찾은 것들에서 글만 꺼낸다. 그림(w × h) 한가운데에 가까운 것부터 → 글의 배열
// 용지를 여러 장 펴 놓고 한 장을 비출 때 가운데에 맞춘 용지를 먼저 보게 한다. 자리를 알려 주지 않은 것은 뒤에 둔다(준 순서대로).
export function centerFirst(found, w, h) {
  if (!Array.isArray(found)) return [];
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const away = (one) => {
    const box = one.boundingBox;
    if (box && [box.x, box.y, box.width, box.height].every((v) => num(v) !== null)) return Math.hypot(box.x + box.width / 2 - w / 2, box.y + box.height / 2 - h / 2);
    const points = Array.isArray(one.cornerPoints) ? one.cornerPoints.filter((p) => num(p?.x) !== null && num(p?.y) !== null) : [];
    if (points.length) return Math.hypot(mean(points.map((p) => p.x)) - w / 2, mean(points.map((p) => p.y)) - h / 2);
    return Infinity;
  };
  return found
    .filter((one) => typeof one?.rawValue === 'string' && one.rawValue)
    .map((one, order) => ({ text: one.rawValue, far: away(one), order }))
    .sort((a, b) => (a.far === b.far ? a.order - b.order : a.far - b.far))
    .map((one) => one.text);
}

// 카메라가 알려 준 기능(track.getCapabilities())에서 고른다 → { zoom: 바랄 배율(안 당기면 0), focus: 초점을 계속 맞추게 할 수 있는가 }
// 당김은 기기에 맡긴다(주 카메라의 화소를 잘라 쓰는 것). 2배까지 안 되면 되는 데까지, 1.5배도 안 되면 당기지 않는다.
export function cameraTuning(caps) {
  const focus = Array.isArray(caps?.focusMode) && caps.focusMode.includes('continuous');
  const max = num(caps?.zoom?.max);
  const zoom = max !== null && max >= ZOOM_MIN ? Math.max(Math.min(ZOOM, max), num(caps.zoom.min) ?? 1) : 0;
  return { zoom, focus };
}

// 당김이 실제로 먹었는가: 카메라가 알려 주는 지금 값(track.getSettings())으로 본다 → 그 배율, 안 먹었으면 0
export function effectiveZoom(settings) {
  const zoom = num(settings?.zoom);
  return zoom !== null && zoom >= ZOOM_MIN ? zoom : 0;
}

// 더 큰 영상을 바랄 만한가: 지금 영상(w × h)이 작고 카메라가 더 큰 영상을 낼 수 있을 때만 { width, height }(가로로 긴 쪽 기준), 아니면 null
export function sharperSize(caps, w, h) {
  if (Math.max(w, h) >= SHARP_LONG) return null;
  const a = num(caps?.width?.max);
  const b = num(caps?.height?.max);
  if (a === null || b === null) return null;
  const long = Math.max(a, b);
  const short = Math.min(a, b);
  if (long < SHARP_LONG || short < SHARP_SHORT) return null;
  return { width: Math.min(SHARP_MAX[0], long), height: Math.min(SHARP_MAX[1], short) };
}

// 미리보기를 얼마나 키워 보여 줄지(1~2배). zoom: 기기가 실제로 당긴 배율(없으면 0).
// QR을 화면의 네모에 맞추려고 폰을 너무 가까이 대면 초점이 안 맞는다. 화소가 넉넉한 만큼 크게 보여 주면 조금 떨어져서도 QR이 네모에 찬다.
// 화소가 넉넉한 정도 = 당긴 배율 × (짧은 변 ÷ 1080). 보이는 크기는 그 1.5배까지(모두 합쳐 1~2배), 기기가 당긴 만큼은 뺀다.
export function previewScale(w, h, zoom) {
  const short = Math.min(w, h);
  if (!(short > 0)) return 1;
  const pulled = Math.max(zoom || 0, 1);
  const shown = Math.min(2, Math.max(1, (1.5 * pulled * short) / 1080));
  return Math.round(Math.max(1, shown / pulled) * 100) / 100;
}

// 그림(RGBA 바이트)의 밝기 범위 → { low, high }(0~255, 초록 값으로 잰다). 그림이 없으면 null
export function frameLevels(rgba) {
  if (!rgba || !(rgba.length >= 4)) return null;
  let low = 255;
  let high = 0;
  for (let i = 1; i < rgba.length; i += 4) {
    if (rgba[i] < low) low = rgba[i];
    if (rgba[i] > high) high = rgba[i];
  }
  return { low, high };
}

// 브라우저가 알려 주는 이름(navigator.userAgent)을 짧게: '아이폰 iOS 18.1 사파리 18', '안드로이드 14 카카오톡 안(크롬 130)'
const IN_APPS = [
  [/KAKAOTALK/i, '카카오톡 안'],
  [/NAVER\(inapp/i, '네이버 앱 안'],
  [/Instagram/i, '인스타그램 안'],
  [/FBAN|FBAV/, '페이스북 안'],
  [/\bLine\//, '라인 안'],
  [/DaumApps/i, '다음 앱 안'],
];
const BROWSERS = [
  [/SamsungBrowser\/(\d+)/, '삼성 인터넷'],
  [/(?:EdgA|EdgiOS|Edg)\/(\d+)/, '엣지'],
  [/Whale\/(\d+)/, '웨일'],
  [/(?:FxiOS|Firefox)\/(\d+)/, '파이어폭스'],
  [/(?:CriOS|Chrome)\/(\d+)/, '크롬'],
  [/Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari/, '사파리'],
];
export function deviceTag(ua) {
  if (typeof ua !== 'string' || !ua) return '알 수 없는 기기';
  const pick = (re) => (ua.match(re) || [])[1] || '';
  let os = 'PC';
  if (/iPhone|iPad|iPod/.test(ua)) os = `${/iPad/.test(ua) ? '아이패드' : '아이폰'} iOS ${pick(/OS (\d+_\d+)/).replace('_', '.')}`.trim();
  else if (/Android/.test(ua)) os = `안드로이드 ${pick(/Android (\d+(?:\.\d+)?)/)}`.trim();
  const engine = pick(/Chrome\/(\d+)/);
  const inApp = (IN_APPS.find(([re]) => re.test(ua)) || [])[1] || (/; wv\)/.test(ua) ? '앱 안' : '');
  if (inApp) return `${os} ${inApp}${engine ? `(크롬 ${engine})` : ''}`;
  const browser = BROWSERS.find(([re]) => re.test(ua));
  return browser ? `${os} ${browser[1]} ${ua.match(browser[0])[1]}` : os;
}

// 안 읽힐 때 알려 달라고 할 한 줄(카메라 상태). QR에서 읽은 내용은 담지 않는다.
//   frames: 지금까지 온 화면 수(셀 수 없는 브라우저는 null. 늘지 않으면 영상이 멈춘 것이다)
//   zoom: 실제로 당긴 배율(0이면 못 당김), zoomCan: 당길 수 있는 카메라인가, levels: 화면 밝기 범위({ low, high } 또는 null)
//   native: 기기의 해독 도구('on' 쓰는 중, 'held' 답이 없어 쉬게 함, 'none' 없음, 'dropped' 고장 나서 끔), worker: 앱이 가져온 해독 도구가 준비됐는가
//   ms: 문제 없이 한 번 읽는 데 걸린 평균 시간, trouble: 마지막 문제(없으면 ''), device: 기기·브라우저 이름
export function scanReport({ w, h, frames, zoom, zoomCan, levels, native, nativeTries, worker, workerTries, ms, trouble, device }) {
  const pull = zoom > 0 ? `당김 ${zoom}배` : zoomCan ? '당김 안 먹음' : '당김 없음';
  const byDevice =
    native === 'on'
      ? `기기 해독 ${nativeTries}번`
      : native === 'held'
        ? `기기 해독 멈춤(${nativeTries}번)`
        : native === 'dropped'
          ? `기기 해독 꺼짐(${nativeTries}번)`
          : '기기 해독 없음';
  return [
    w > 0 && h > 0 ? `영상 ${w}×${h}` : '영상 없음',
    Number.isInteger(frames) && frames >= 0 ? `화면 ${frames}장` : '',
    pull,
    levels ? `밝기 ${levels.low}~${levels.high}` : '',
    byDevice,
    worker ? `앱 해독 ${workerTries}번` : '앱 해독 없음',
    ms > 0 ? `한 번 ${Math.round(ms)}ms` : '',
    trouble ? `문제: ${trouble}` : '문제 없음',
    device || '',
  ]
    .filter(Boolean)
    .join(' · ');
}

// ── 사진으로 읽기 ───────────────────────────────
export const PHOTO_SIDE = 2000; // 사진은 긴 변을 이만큼으로 줄여 읽는다
const PART = 0.6; // 큰 사진에서 잘라 읽는 조각의 크기(사진에 대한 비율)
const PHOTO_TILE = 1600; // 사진 가운데를 줄이지 않고 읽는 조각의 한 변

// 사진(w × h 픽셀)에서 차례로 읽어 볼 조각들. { x, y, w, h }는 사진에서 자를 자리, outW × outH는 읽을 때의 크기.
//   1) 통째로(긴 변을 PHOTO_SIDE로 줄여서): 크게 찍힌 QR
//   2) 통째로 읽을 때 줄어드는 큰 사진이면, 가운데를 줄이지 않고(PHOTO_TILE까지)
//   3) 가운데를 2배로 키워서: 작게 찍힌 QR
//   4) 긴 변이 2,500픽셀을 넘는 큰 사진이면 네 귀퉁이에서 60%씩: 가운데가 아닌 곳의 작은 QR.
//      조각이 40%씩 겹치므로, 폭이 사진의 20% 이하인 QR은 어느 한 조각에 온전히 들어간다.
export function photoParts(w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) return [];
  const part = (x, y, pw, ph, scale = Math.min(1, PHOTO_SIDE / Math.max(pw, ph))) => ({ x, y, w: pw, h: ph, outW: Math.max(1, Math.round(pw * scale)), outH: Math.max(1, Math.round(ph * scale)) });
  const middle = (pw, ph, scale) => part(Math.round((w - pw) / 2), Math.round((h - ph) / 2), pw, ph, scale);
  const parts = [part(0, 0, w, h)];
  if (Math.max(w, h) > PHOTO_SIDE) parts.push(middle(Math.min(w, PHOTO_TILE), Math.min(h, PHOTO_TILE), 1));
  const half = Math.floor(Math.min(w, h, PHOTO_TILE) / 2);
  if (half >= 160) parts.push(middle(half, half, 2));
  if (Math.max(w, h) > PHOTO_SIDE * 1.25) {
    const pw = Math.round(w * PART);
    const ph = Math.round(h * PART);
    for (const y of [0, h - ph]) for (const x of [0, w - pw]) parts.push(part(x, y, pw, ph));
  }
  return parts;
}
