// QR 당첨 확인 화면: 용지의 QR을 카메라나 사진으로 읽어, 그 회차 당첨번호와 견준 등수를 보여 준다.
// 계산은 qr-core.js에 있고, QR 해독은 브라우저에 해독기가 있으면 그것과 qr-scanner(MIT 라이선스, qr-scanner.LICENSE.txt)의 워커에 함께 맡긴다.
// 카메라는 여기서 직접 켜고 끈다: 누를 때만 켜고, 읽었거나 이 화면을 떠나면 바로 끈다.
// QR에서 읽은 글은 회차와 번호만 꺼내고 버린다: 저장하지 않고, 어디로도 보내지 않고, QR 안의 주소를 열지 않는다.
// 읽은 용지는 화면을 닫거나 다음 용지를 읽기 시작할 때까지만 기억한다.
import {
  parseTicket,
  judgeTicket,
  ticketStatus,
  rankName,
  scanPasses,
  centerFirst,
  photoParts,
  cameraTuning,
  effectiveZoom,
  sharperSize,
  previewScale,
  frameLevels,
  deviceTag,
  scanReport,
  KIND_NAME,
  FIXED_PRIZE,
} from './qr-core.js';

const SCAN_GAP_MS = 60; // 카메라 화면을 한 번 읽고 쉬는 시간
const IDLE_OFF_MS = 90000; // 카메라를 켠 뒤 이만큼 지나도록 못 읽으면 끈다
const MAX_ERRORS = 8; // 읽을 해독기가 없는 채로 연달아 이만큼 실패하면 카메라를 끈다
const TOOLS_WAIT_MS = 15000; // 해독 도구를 받는 일은 이만큼만 기다린다
const NATIVE_ASK_WAIT_MS = 1500; // 앱 해독기를 못 받았을 때, 기기의 해독기가 준비되는지 이만큼만 기다려 본다
const NATIVE_WAIT_MS = 2500; // 기기 해독기의 답은 이만큼만 기다린다(끝나지 않는 해독에 멈춰 서지 않게)
const WORKER_WAIT_MS = 4000; // 앱 해독기(워커)의 답은 이만큼만 기다린다
const NATIVE_MAX_ERRORS = 2; // 기기 해독기가 연달아 이만큼 실패하면(고장이든 답이 없든) 더 쓰지 않는다
const WORKER_MAX_ERRORS = 2; // 앱 해독기가 연달아 이만큼 고장 나면 버린다(답이 없을 때는 바로 버린다)
const WORKER_MAX_RENEWALS = 2; // 한 번 읽는 동안(카메라를 켠 한 번, 사진 한 장) 앱 해독기를 새로 만들어 보는 횟수
const RENEW_WAIT_MS = 3000; // 앱 해독기를 새로 만드는 일은 이만큼만 기다린다
const TUNE_WAIT_MS = 2000; // 카메라 설정을 바꾸는 일의 답은 이만큼만 기다린다(답이 끝내 오지 않는 카메라가 있다)
const SETTLE_MS = 200; // 바꾼 설정이 카메라가 알려 주는 값에 보이기까지 기다려 보는 시간
const CAMERA_ASK_GAP_MS = 1000; // 카메라 설정을 바꾼 뒤 이만큼은 지켜보고 다음 것을 바란다
const CAMERA_MAX_FIXES = 2; // 작아진 영상 되돌리기, 풀린 초점 다시 맞추기는 각각 이만큼만 해 본다
const SHRUNK = 0.6; // 영상의 화소 수가 가장 컸을 때의 이 비율 밑으로 줄면 작아진 것으로 본다
const SHARPER_AFTER_MS = 2500; // 못 당기는 카메라에서 이만큼 못 읽으면 더 큰 영상을 바란다
const TIP1_AFTER_MS = 6000; // 이만큼 못 읽으면 안내를 바꾼다
const TIP2_AFTER_MS = 15000;
const REPORT_EVERY_MS = 500; // 카메라 상태 줄을 고쳐 쓰는 간격
const REPORT_HOLD_MS = 30000; // 복사가 막혀 상태 줄을 골라 둔 뒤 이만큼은 고쳐 쓰지 않는다(고른 것이 풀리지 않게)
// 뒤쪽 카메라를, 작은 QR도 읽히게 되도록 큰 화면으로
const CAMERA = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } };
const SIZE = { width: CAMERA.video.width, height: CAMERA.video.height }; // 처음 바란 영상 크기
const AIM = 'QR을 네모 안에 맞춰 주세요. 흐리게 보이면 조금 멀리 떼 주세요.';
const TIP1 = '아직 못 읽었어요. QR이 또렷하게 보이게 조금 멀리 떼거나 밝은 곳에서 비춰 주세요.';
const TIP2 = '계속 안 읽히면 용지를 사진으로 찍어 사진에서 읽기로 골라 주세요.';
// 믿고 쓸 해독기가 없을 때(앱 해독기는 못 쓰고, 기기의 해독기는 아직 한 번도 읽어 낸 적이 없다)
const WEAK = '이 브라우저에서는 QR이 잘 안 읽힐 수 있어요. 계속 안 읽히면 사진에서 읽기를 쓰거나 다른 브라우저로 열어 주세요.';
const TIPS = [AIM, TIP1, TIP2, WEAK];

const REASON = {
  empty: 'QR에 내용이 없어요.',
  'not-lotto': '로또 용지의 QR이 아니에요.',
  pension: '연금복권 용지예요. 여기서는 로또 6/45만 확인해요.',
  other: '로또 6/45 용지의 QR이 아니에요.',
  // 로또 용지인데 번호를 믿을 수 없을 때: 다른 QR을 찾아 달라고 하지 않는다
  broken: 'QR은 읽었는데, 이 앱이 아는 로또 6/45 용지와 번호 모양이 달라서 확인하지 못했어요. 판매점이나 동행복권에서 확인해 주세요.',
};
// 로또 용지로 읽지 못한 QR의 안내. tail: 무엇을 해 달라는 말(카메라와 사진이 다르다)
const refusal = (reason, tail) => (reason === 'broken' ? REASON.broken : `${REASON[reason]} ${tail}`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// 정한 시간 안에 끝나지 않으면 오류로 친다(끝나지 않는 일을 붙들고 멈춰 서지 않게)
function within(promise, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const dots = (ymd) => ymd.replaceAll('-', '.');
const plain = (html) => html.replace(/<[^>]+>/g, '');
const sameDraw = (a, b) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));
const monthDay = (ymd) => {
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}월 ${d}일`;
};

function cameraProblem(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return '카메라를 쓸 수 없어요. 브라우저에서 이 사이트의 카메라를 허용하거나, 사진에서 읽기를 써 주세요.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '이 기기에서 카메라를 찾지 못했어요. 사진에서 읽기를 써 주세요.';
  if (name === 'NotReadableError' || name === 'AbortError') return '카메라를 켜지 못했어요. 다른 앱이 카메라를 쓰고 있으면 닫고 다시 눌러 주세요.';
  return '카메라를 켜지 못했어요. 사진에서 읽기를 써 주세요.';
}

// 판정 한 줄. 화면에는 그대로 쓰고, 안내 줄에는 꾸밈(<b>)을 떼고 쓴다.
function verdictHtml(result, count) {
  if (count === 1) return result.won ? `<b>${rankName(result.best)}</b> 당첨이에요.` : '낙첨이에요.';
  if (result.won) return `${count}게임 가운데 <b>${result.won}게임</b>이 당첨이에요. 가장 높은 등수는 ${rankName(result.best)}이에요.`;
  return `${count}게임 모두 낙첨이에요.`;
}

// 아직 견주지 못한 까닭: [무슨 일인지, 어떻게 하면 되는지]. 결과 칸에는 둘 다, 위쪽 안내 줄에는 앞의 것만 쓴다.
function whyParts(no, why) {
  if (why === 'offline') return [`${no}회 당첨번호를 받지 못해서 아직 확인하지 못했어요.`, '인터넷 연결을 확인한 뒤 다시 확인해 주세요.'];
  if (why === 'not-yet') return [`${no}회 당첨번호를 아직 찾지 못했어요.`, '추첨 직후라면 조금 뒤에 다시 확인해 주세요.'];
  return [`이 화면의 기록에는 ${no}회 당첨번호가 아직 없어요.`, '기록은 매주 월요일에 갱신돼요. 그 뒤에 다시 읽어 주세요.'];
}

// 결과가 달라졌는지 견줄 때 쓰는 글: 게임마다의 등수까지 담는다(가장 높은 등수는 같고 한 게임만 바뀔 수도 있다)
const signature = (outcome) => (outcome.kind === 'result' ? JSON.stringify(outcome.result.games.map((g) => [g.slot, g.rank])) : outcome.kind);

// root: 이 화면이 들어갈 자리. ball(n, 덧붙일 클래스): 번호 공 하나의 HTML.
// official(): 지금 받아 둔 공식 기록(판정은 이것이 먼저다).
// fetchDraw(no): 받아 둔 기록에 없는 회차를 그때 받아 오는 함수(확인된 당첨번호가 없으면 null, 못 받으면 오류). 없으면 받아 보지 않는다.
// live: 카메라로 바로 비추기를 넣을지. false면 사진으로만 읽는다.
export function createQrView({ root, ball, official, fetchDraw = null, live = true }) {
  // sure: 알려진 모양과 다른 QR의 번호를 사용자가 용지와 같다고 확인했는가
  const ui = { ticket: null, outcome: null, sure: false, camera: 'off' };
  let scanner = null; // qr-scanner(처음 쓸 때 받는다)
  let worker = null; // 앱이 가져온 해독기(qr-scanner의 워커)
  let native = null; // 기기의 해독기(BarcodeDetector). 있는 브라우저에서만
  let nativeState = 'none'; // none 없음(또는 아직 모름) | on 쓰는 중 | dropped 고장 나서 끔
  let nativeAsk = null; // 기기의 해독기가 있는지 묻는 일
  let nativeProven = false; // 기기의 해독기가 이 화면에서 QR을 읽어 낸 적이 있는가(있으면 "없다"는 답도 믿는다)
  let nativeHeld = false; // 기기의 해독기에 맡긴 해독이 아직 안 끝났는가(끝날 때까지 더 맡기지 않는다)
  let nativeFails = 0; // 연달아 실패한 횟수(고장이든 답이 없든)
  let workerErrors = 0;
  let renewals = 0; // 이번 읽기(카메라를 켠 한 번, 사진 한 장)에서 앱 해독기를 새로 만들어 본 횟수
  let loading = null; // 해독 도구를 받는 일
  let era = 0; // 워커를 버릴 때마다 올린다: 버리기 전에 만들기 시작한 워커가 늦게 와도 쓰지 않게
  let line = Promise.resolve(); // 해독은 한 번에 하나씩 한다: 같은 캔버스(work, shot)를 둘이 함께 쓰지 않게 줄을 세운다
  let stream = null;
  let run = 0; // 카메라를 켜고 끌 때마다 올린다: 늦게 끝난 일이 새 상태를 덮어쓰지 않게
  let photoRun = 0; // 사진 읽기를 시작할 때마다(그리고 카메라를 켤 때) 올린다
  let asked = 0; // 판정을 새로 정할 때마다 올린다: 늦게 온 답이 새 판정을 덮지 않게
  let reading = 0; // 읽고 있는 사진 수
  let decoding = 0; // 해독기에 넘겼거나 줄을 서 있는 그림 수
  let idle = 0;
  let ticker = 0; // 켠 카메라를 지켜보는 시계
  let counting = null; // 화면 수를 세는 일: { video, id }
  let reportHeld = 0; // 이때까지는 카메라 상태 줄을 고쳐 쓰지 않는다
  const fetched = new Map(); // 이번에 받아 본 회차(같은 용지를 다시 읽을 때 또 받지 않게)
  // 카메라를 켠 한 번의 상태: 안 읽힐 때 알려 달라고 할 한 줄에 쓴다(QR에서 읽은 내용은 담지 않는다).
  // 켤 때마다 새로 만든다: 앞서 켰던 카메라나 사진 읽기의 늦은 일이 섞여 들지 않게.
  const blank = () => ({ started: false, w: 0, h: 0, frames: null, zoom: 0, zoomCan: false, levels: null, nativeTries: 0, workerTries: 0, passes: 0, spent: 0, trouble: '', weak: false });
  let stats = blank(); // 마지막으로 켠 카메라의 상태
  // 그림을 자주 읽어 내는 캔버스들이라 그에 맞게 만든다
  const pen = (canvas) => canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  const work = document.createElement('canvas'); // qr-scanner가 워커에 넘길 그림을 옮겨 그리는 곳
  pen(work);
  const shot = document.createElement('canvas'); // 카메라 화면에서 읽을 자리를 옮겨 그린 것
  const shotPen = pen(shot);
  const $ = (id) => root.querySelector(`#${id}`);
  const say = (text) => {
    $('qr-msg').textContent = text;
  };

  // 안내 줄(qr-msg)·카메라 화면·단추를 한 묶음(qr-area)으로 둔다: 카메라를 켤 때 이 묶음이 한 화면에 들어오게 맞춘다.
  root.innerHTML = `
    <section class="card" aria-labelledby="qr-h">
      <div class="card-head">
        <h2 id="qr-h">QR로 당첨 확인</h2>
        <p class="hint">로또 6/45 용지의 QR 코드를 읽어, 그 회차 당첨번호와 견준 등수를 알려 줘요. 한 번에 용지 한 장씩 읽어요.</p>
      </div>
      <div class="scan-area" id="qr-area">
        <p class="msg" id="qr-msg" role="status"></p>
        ${
          live
            ? `<div class="scan" id="qr-scan" hidden>
          <video id="qr-video" muted playsinline></video>
          <div class="scan-frame" aria-hidden="true"></div>
        </div>`
            : ''
        }
        <div class="actions">
          ${live ? '<button class="btn primary" type="button" id="qr-camera" data-act="qr-camera">카메라로 비추기</button>' : ''}
          <input class="visually-hidden" type="file" id="qr-file" accept="image/*">
          <label class="btn file${live ? '' : ' primary'}" for="qr-file">사진에서 읽기</label>
        </div>
      </div>
      <p class="hint">${
        live ? '' : '이 화면에서는 사진으로만 읽어요. 카메라로 바로 비추려면 핸드폰에서 공개 주소로 열어 주세요. '
      }사진과 QR에서 읽은 내용은 이 기기 안에서만 쓰고, 저장하거나 어디로 보내지 않아요.${
        fetchDraw ? ' 다만 받아 둔 기록에 없는 회차의 용지는 회차 번호만 동행복권에 보내 당첨번호를 받아 와요.' : ''
      }</p>
      ${
        live
          ? `<details id="qr-help">
        <summary>잘 안 읽힐 때</summary>
        <div class="explain">
          <ul class="tips">
            <li>QR이 화면의 네모 안에 들어오게 비춰 주세요. 흐리게 보이면 폰을 조금 멀리 떼면 또렷해져요.</li>
            <li>어두우면 잘 안 읽혀요. 밝은 곳에서, 용지를 평평하게 펴고 비춰 주세요.</li>
            <li>그래도 안 되면 용지를 사진으로 찍은 뒤, 사진에서 읽기로 그 사진을 골라 주세요.</li>
          </ul>
          <p class="hint">계속 안 되면 아래 한 줄을 알려 주세요. 카메라 상태만 적혀 있고, QR에서 읽은 내용은 들어 있지 않아요.</p>
          <p class="report" id="qr-report">아직 카메라를 켜지 않았어요.</p>
          <button class="btn" type="button" data-act="qr-copy">이 줄 복사</button>
          <p class="msg" id="qr-help-msg" role="status"></p>
        </div>
      </details>`
          : ''
      }
    </section>
    <div id="qr-out"></div>
    <section class="card" aria-labelledby="qr-lic-h">
      <details>
        <summary id="qr-lic-h">QR 읽기에 쓴 오픈소스와 상표</summary>
        <div class="explain">
          <p>QR 해독에는 QR Scanner 1.4.2(MIT 라이선스, Copyright © 2017 Nimiq, danimoh)를 고치지 않고 그대로 썼어요. 그 해독 엔진은 jsQR과 ZXing(둘 다 Apache License 2.0)을 바탕으로 해요.</p>
          <p>'QR 코드'는 덴소웨이브의 등록상표예요. <span lang="en">QR Code is registered trademark of DENSO WAVE INCORPORATED.</span></p>
          <button class="btn" type="button" data-act="qr-license" aria-expanded="false" aria-controls="qr-license">라이선스 전문 보기</button>
          <p class="msg" id="qr-lic-msg" role="status"></p>
          <pre class="license" id="qr-license" tabindex="0" hidden></pre>
        </div>
      </details>
    </section>`;

  // ── QR 해독 도구 ───────────────────────────────
  // 해독기는 둘을 함께 쓴다.
  //   기기의 해독기(BarcodeDetector): 있는 브라우저에서 먼저 써 본다. 빠르고 작은 QR도 잘 읽는다. 다만 폰에 따라 오류 없이 "없다"고만 답하거나
  //     준비가 끝나지 않는 것이 있어서, 이것만 믿지 않는다.
  //   앱이 가져온 해독기(qr-scanner의 워커): 늘 준비해 두고, 기기의 해독기가 못 찾으면 이것으로도 읽는다.
  // 기기의 해독기가 있는지 묻는다. 답이 끝내 오지 않는 기기가 있어서 읽기는 이것을 기다리지 않고, 준비되는 대로 쓴다.
  function askNative() {
    if (nativeAsk) return nativeAsk;
    const Detector = window.BarcodeDetector;
    nativeAsk = Detector?.getSupportedFormats
      ? Promise.resolve()
          .then(() => Detector.getSupportedFormats())
          .then((formats) => {
            if (nativeState !== 'none' || !formats.includes('qr_code')) return;
            native = new Detector({ formats: ['qr_code'] });
            nativeState = 'on';
          })
          .catch(() => {}) // 못 쓰는 기기: 앱 해독기로만 읽는다
      : Promise.resolve();
    return nativeAsk;
  }

  // 앱 해독기를 받아 만든다. 정한 시간을 넘겨 늦게 만들어져도 버리지 않고 둔다(다음에 읽을 때 바로 쓴다).
  async function prepare() {
    const mine = era;
    scanner ??= (await import('./qr-scanner.min.js')).default;
    const made = (await import('./qr-scanner-worker.min.js')).createWorker();
    // 받는 사이에 해독기를 버렸거나 이미 받아 둔 것이 있으면 쓰지 않는다
    if (mine !== era || worker) made.terminate();
    else worker = made;
  }

  // 해독 도구를 받아 둔다. 카메라와 사진이 거의 같이 불러도 한 번만 받는다(워커를 둘 만들지 않게).
  // 못 받거나 정한 시간 안에 안 끝나면 오류로 알리고, 다음에 다시 받는다.
  function loadTools() {
    askNative();
    if (worker) return Promise.resolve();
    loading ??= within(prepare(), TOOLS_WAIT_MS).catch((err) => {
      loading = null;
      throw err;
    });
    return loading;
  }

  // 읽을 준비가 되기를 기다린다 → 쓸 해독기가 하나라도 있는가.
  // 앱 해독기를 못 받아도(워커를 막아 둔 브라우저, 끊긴 인터넷) 기기의 해독기가 있으면 그것으로 읽는다.
  async function toolsReady(ready = loadTools()) {
    try {
      await ready;
      return true;
    } catch {
      // 아래에서 기기의 해독기를 본다
    }
    await within(askNative(), NATIVE_ASK_WAIT_MS).catch(() => {});
    return !!worker || !!native; // 그 사이 앱 해독기가 늦게라도 왔으면 그것으로 읽는다
  }

  // 고장 난 워커를 버린다(고장 난 것을 붙들고 있지 않게)
  function dropWorker() {
    era += 1;
    worker?.terminate();
    worker = null;
    loading = null;
    workerErrors = 0;
  }

  // 쓰지 않을 때는 해독용 캔버스가 그림을 붙들고 있지 않게 줄여 둔다
  function rest() {
    if (decoding || reading || ui.camera !== 'off') return;
    for (const canvas of [work, shot]) {
      canvas.width = 1;
      canvas.height = 1;
    }
  }

  // 해독기의 문제를 카메라 상태에 남긴다(무엇이, 어떻게)
  function note(tally, who, err) {
    if (!tally) return;
    const kind = err?.message === 'timeout' ? '시간 초과' : `오류${err?.name && err.name !== 'Error' ? `(${err.name})` : ''}`;
    tally.trouble = `${who} ${kind}`;
  }

  // 그림에서 QR 글들을 읽는다 → { texts: 읽은 글들(못 찾으면 빈 배열), weak: 믿을 만한 답을 못 받았는가 }.
  // 쓸 해독기가 없거나 써 본 것이 모두 고장이면 오류를 던진다.
  //   paint(): 읽을 그림을 그려 그 캔버스를 준다. 이 해독의 차례가 왔을 때 부른다(줄을 서 있는 동안에는 다른 읽기가 같은 캔버스를 쓴다).
  //   alive(): 이 읽기가 아직 쓸모 있는가(카메라를 껐거나 다른 사진을 골랐으면 아니다: 그때는 더 읽지 않는다)
  //   tally: 횟수와 문제를 적을 곳(카메라를 켠 한 번의 상태. 사진은 null)
  //   patient: 앱 해독기를 받는 중이면 올 때까지 기다렸다가 읽을지(사진은 조각마다 한 번씩만 읽으니 기다린다)
  async function readNow(paint, alive, tally, patient) {
    const nothing = { texts: [], weak: false };
    try {
      if (!alive()) return nothing;
      // 앱 해독기가 없으면 다시 받기 시작한다. 정한 횟수까지만: 끝없이 새로 만들지 않는다.
      if (!worker && !loading && renewals < WORKER_MAX_RENEWALS) {
        renewals += 1;
        loadTools().catch(() => {});
      }
      // 받는 중이면 잠깐 기다린다. 사진은 늘 기다리고(안 기다리면 그 조각을 건너뛴다), 카메라는 기기의 해독기도 쓸 수 없을 때만 기다린다.
      if (!worker && loading && (patient || !native || nativeHeld)) {
        await within(loading, RENEW_WAIT_MS).catch(() => {});
        if (!alive()) return nothing;
      }
      const canvas = paint();
      if (!canvas) return nothing;
      const began = performance.now();
      // 문제 없이 읽은 것만 걸린 시간에 넣는다(기다리다 만 시간까지 넣으면 한 번 읽는 시간이 부풀려진다)
      const timed = () => {
        if (!tally) return;
        tally.passes += 1;
        tally.spent += performance.now() - began;
      };
      let clean = true; // 고장이나 시간 초과 없이 끝났는가
      let trusted = false; // 믿을 만한 "QR이 없다"는 답을 받았는가
      let silent = false; // 기기의 해독기가, 읽어 낸 적도 없이 "없다"고만 했는가
      if (native && !nativeHeld) {
        if (tally) tally.nativeTries += 1;
        const using = native;
        let call = null;
        try {
          call = Promise.resolve(using.detect(canvas));
          const found = await within(call, NATIVE_WAIT_MS);
          nativeFails = 0;
          const texts = centerFirst(found, canvas.width, canvas.height);
          if (texts.length) {
            nativeProven = true;
            timed();
            return { texts, weak: false };
          }
          if (nativeProven) trusted = true;
          else silent = true;
        } catch (err) {
          clean = false;
          note(tally, '기기 해독', err);
          if (call && err?.message === 'timeout') {
            // 아직 끝나지 않은 해독이다: 끝날 때까지 이 해독기에 더 맡기지 않는다(답 없는 일을 쌓지 않게)
            nativeHeld = true;
            const release = () => {
              nativeHeld = false;
            };
            call.then(release, release);
          }
          nativeFails += 1;
          if (native === using && nativeFails >= NATIVE_MAX_ERRORS) {
            native = null;
            nativeState = 'dropped';
          }
        }
        if (!alive()) return nothing; // 기다리는 사이 이 읽기가 쓸모없어졌다: 캔버스에는 이미 다른 그림이 있을 수 있다
      }
      if (worker) {
        if (tally) tally.workerTries += 1;
        const using = worker;
        try {
          const found = await within(scanner.scanImage(canvas, { qrEngine: using, canvas: work, returnDetailedScanResult: true }), WORKER_WAIT_MS);
          workerErrors = 0;
          if (clean) timed();
          return { texts: [found.data], weak: false };
        } catch (err) {
          // "QR이 없다"는 답은 고장이 아니다
          if (String(err?.message ?? err).endsWith(scanner.NO_QR_CODE_FOUND)) {
            workerErrors = 0;
            trusted = true;
          } else {
            clean = false;
            note(tally, '앱 해독', err);
            workerErrors += 1;
            // 답이 없는 워커는 바로 버리고(같은 워커에 일을 쌓지 않게), 오류는 연달아 나면 버린다. 새로 만드는 것은 정한 횟수까지만.
            if ((err?.message === 'timeout' || workerErrors >= WORKER_MAX_ERRORS) && worker === using) {
              dropWorker();
              // 이 읽기가 이미 쓸모없어졌으면 새로 만들지 않는다(다음에 읽을 때 만든다)
              if (alive() && renewals < WORKER_MAX_RENEWALS) {
                renewals += 1;
                await within(loadTools(), RENEW_WAIT_MS).catch(() => {}); // 오래 걸리면 기다리지 않고, 다음 그림부터 다시 본다
              }
            }
          }
        }
      }
      if (trusted) {
        if (clean) timed();
        return nothing;
      }
      // 믿을 만한 답을 못 받았다. 기기의 해독기가 "없다"고는 했으면(멀쩡한 해독기일 수도 있다) 읽기는 이어 가되 그렇다고 알린다.
      if (silent) return { texts: [], weak: true };
      throw new Error('해독기 고장');
    } finally {
      decoding -= 1;
      rest();
    }
  }

  // 해독은 한 번에 하나씩 한다: 앞선 해독이 끝난 뒤에 시작한다.
  function read(paint, alive = () => true, tally = null, patient = false) {
    decoding += 1;
    const turn = line.then(() => readNow(paint, alive, tally, patient));
    line = turn.catch(() => {});
    return turn;
  }

  // ── 카메라 ───────────────────────────────
  function paintCamera() {
    const btn = $('qr-camera');
    if (!btn) return;
    const on = ui.camera !== 'off';
    btn.textContent = on ? '카메라 끄기' : '카메라로 비추기';
    btn.classList.toggle('primary', !on);
  }

  // 안 읽힐 때 알려 달라고 할 한 줄: 카메라 상태만 적는다(QR에서 읽은 내용은 넣지 않는다)
  function paintReport() {
    const where = $('qr-report');
    if (!where || Date.now() < reportHeld) return;
    where.textContent = stats.started
      ? scanReport({
          ...stats,
          native: nativeState === 'on' && nativeHeld ? 'held' : nativeState,
          worker: !!worker,
          ms: stats.passes ? stats.spent / stats.passes : 0,
          device: deviceTag(navigator.userAgent),
        })
      : '아직 카메라를 켜지 않았어요.';
  }

  // 미리보기를 알맞게 키운다(읽는 것은 영상의 화소 그대로다)
  function fit(video, tally) {
    const scale = previewScale(video.videoWidth, video.videoHeight, tally.zoom);
    video.style.transform = scale > 1 ? `scale(${scale})` : '';
  }

  function stopCamera() {
    run += 1;
    clearTimeout(idle);
    clearInterval(ticker);
    if (counting) {
      counting.video.cancelVideoFrameCallback?.(counting.id);
      counting = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    const video = $('qr-video');
    if (video) {
      video.pause();
      video.srcObject = null;
      video.style.transform = '';
      $('qr-scan').hidden = true;
    }
    if (ui.camera !== 'off') {
      ui.camera = 'off';
      paintCamera();
    }
    paintReport();
    rest();
  }

  // 켜 둔 카메라를 끄고 맞춰 달라는 안내도 지운다: 단추로 끌 때, 이 화면을 떠나거나 화면이 가려질 때, 사진을 고르러 갈 때
  function leave() {
    if (ui.camera === 'off') return;
    stopCamera();
    say('');
  }

  // 카메라가 알려 주는 지금 값(알려 주지 않으면 빈 것)
  function settingsOf(track) {
    try {
      return track.getSettings?.() ?? {};
    } catch {
      return {};
    }
  }

  // 켠 카메라를 지켜본다. 해독과 따로 돈다(해독이 오래 걸려도 안내와 상태 줄은 제때 바뀐다). 카메라를 끄면 멈춘다.
  //   처음 한 번: 되는 기기에서는 작은 QR이 크게 찍히게 2배쯤 당기고, 초점을 계속 맞추게 한다. 안 돼도 그대로 읽는다.
  //     당김은 따로 바란다: 화면 크기와 섞어 보내면 거절하는 브라우저가 있다. 그렇게 안 되면 화면 크기와 함께 한 번 더 바란다.
  //     됐다고 답하고 그대로인 카메라가 있어서, 카메라가 알려 주는 지금 값으로 확인한다(값이 늦게 보이는 카메라는 아래에서 다시 본다).
  //   그 뒤로 정한 간격마다: 못 읽는 동안의 안내, 바뀐 당김, 작아진 영상 되돌리기, 더 큰 영상 바라기, 풀린 초점, 상태 줄.
  //   설정은 한 번에 하나씩, 정한 시간만 기다려 바란다(답이 끝내 오지 않는 카메라가 있다). 꺼진 카메라에는 바라지 않는다.
  function watch(mine, video, track, tally) {
    const since = Date.now();
    const alive = () => mine === run && track.readyState !== 'ended';
    let want = { zoom: 0, focus: false };
    let caps = null; // 카메라가 알려 준 기능(처음 맞추기가 끝나면 들어온다)
    let busy = false; // 바란 것의 답을 기다리는 중인가
    let askedAt = 0; // 마지막으로 바란 때
    let best = video.videoWidth * video.videoHeight; // 가장 컸던 영상의 화소 수
    let sharper = false; // 더 큰 영상을 바랐는가(한 번만 바란다)
    let resized = 0; // 작아진 영상을 되돌려 달라고 한 횟수
    let refocused = 0; // 풀린 초점을 다시 맞추라고 한 횟수
    let stuck = 0; // 바란 것에 답이 없던 횟수

    // 카메라에 설정을 바란다 → 'ok' 받았다 | 'refused' 이렇게는 안 받는다 | 'stuck' 답이 없다 | 'gone' 카메라가 꺼졌다
    const ask = async (constraints) => {
      if (!alive()) return 'gone';
      if (busy) return 'stuck'; // 앞서 바란 것이 아직 안 끝났다: 겹쳐 바라지 않는다
      busy = true;
      let call;
      try {
        call = Promise.resolve(track.applyConstraints(constraints));
      } catch {
        call = Promise.reject(new Error('refused'));
      }
      // 기다리기를 그만둔 뒤에도, 카메라가 그 요청을 끝내야 다음 것을 바란다
      const free = () => {
        busy = false;
        askedAt = Date.now();
      };
      call.then(free, free);
      try {
        await within(call, TUNE_WAIT_MS);
        return alive() ? 'ok' : 'gone';
      } catch (err) {
        if (!alive()) return 'gone';
        if (err?.message !== 'timeout') return 'refused';
        stuck += 1;
        return 'stuck';
      }
    };
    // 실제로 당겨져 있는 배율을 다시 본다(바뀌었으면 미리보기도 맞춘다)
    const zoomed = () => {
      const zoom = effectiveZoom(settingsOf(track));
      if (zoom !== tally.zoom) {
        tally.zoom = zoom;
        fit(video, tally);
      }
      return zoom;
    };
    const focusShape = () => ({ advanced: [{ focusMode: 'continuous', ...(tally.zoom ? { zoom: tally.zoom } : {}) }] });

    (async () => {
      let got = {};
      try {
        got = track.getCapabilities?.() ?? {};
      } catch {
        // 기능을 알려 주지 않는 기기: 그대로 읽는다
      }
      want = cameraTuning(got);
      tally.zoomCan = want.zoom > 0;
      if (want.zoom && !zoomed()) {
        for (const shape of [{ advanced: [{ zoom: want.zoom }] }, { ...SIZE, advanced: [{ zoom: want.zoom }] }]) {
          const answer = await ask(shape);
          if (answer === 'gone') return;
          if (answer === 'stuck') break;
          if (answer === 'refused') continue; // 이렇게는 안 받는 카메라: 다른 모양으로 바라 본다
          if (!zoomed()) {
            await sleep(SETTLE_MS);
            if (!alive()) return;
          }
          if (zoomed()) break;
        }
      }
      if (want.focus && !stuck) {
        if ((await ask(focusShape())) === 'gone') return;
        zoomed();
      }
      caps = got;
    })();

    // 화면이 계속 오는지 센다(셀 수 있는 브라우저에서만): 영상이 멈춰 있으면 이 수가 늘지 않는다
    if (typeof video.requestVideoFrameCallback === 'function') {
      tally.frames = 0;
      const count = () => {
        if (mine !== run) return;
        tally.frames += 1;
        counting = { video, id: video.requestVideoFrameCallback(count) };
      };
      counting = { video, id: video.requestVideoFrameCallback(count) };
    }

    ticker = setInterval(() => {
      if (!alive()) return;
      const now = Date.now();
      const waited = now - since;
      // 못 읽은 채 시간이 지나면 무엇을 해 보라고 알려 준다(다른 안내가 떠 있으면 그대로 둔다)
      const tip = tally.weak ? (waited >= TIP1_AFTER_MS ? WEAK : AIM) : waited >= TIP2_AFTER_MS ? TIP2 : waited >= TIP1_AFTER_MS ? TIP1 : AIM;
      const shown = $('qr-msg').textContent;
      if (shown !== tip && TIPS.includes(shown)) say(tip);
      zoomed(); // 바꾼 당김이 조금 늦게 보이는 카메라가 있어서 다시 본다
      const area = video.videoWidth * video.videoHeight;
      best = Math.max(best, area);
      // 바란 것이 끝나기 전에는 다른 것을 바라지 않는다. 늦게라도 끝난 카메라에는 더 큰 영상까지만 바라 보고, 또 답이 없으면 그만둔다.
      if (caps && !busy && stuck < 2 && now - askedAt >= CAMERA_ASK_GAP_MS) {
        if (area > 0 && area < best * SHRUNK && resized < CAMERA_MAX_FIXES) {
          // 영상이 눈에 띄게 작아졌다(당기거나 더 큰 영상을 바란 뒤에 그러는 카메라가 있다): 처음 바란 크기로 되돌린다. 당김은 둔다.
          resized += 1;
          (async () => {
            if (tally.zoom && (await ask({ ...SIZE, advanced: [{ zoom: tally.zoom }] })) !== 'refused') return;
            await ask(SIZE);
          })();
        } else if (!sharper && !tally.zoom && waited >= SHARPER_AFTER_MS) {
          // 못 당기는 카메라에서 잠깐 못 읽었으면, 낼 수 있는 더 큰 영상을 바란다: 화소가 늘어 작은 QR도 읽힌다. 안 되면 그대로 읽는다.
          sharper = true;
          const size = sharperSize(caps, video.videoWidth, video.videoHeight);
          if (size) ask({ width: { ideal: size.width }, height: { ideal: size.height } });
        } else if (want.focus && !stuck && refocused < CAMERA_MAX_FIXES) {
          // 다른 설정을 바꾸는 사이 초점 설정이 풀렸으면 다시 바란다
          const mode = settingsOf(track).focusMode;
          if (typeof mode === 'string' && mode !== 'continuous') {
            refocused += 1;
            ask(focusShape());
          }
        }
      }
      if (track.muted && !tally.trouble) tally.trouble = '카메라가 영상을 안 줌';
      paintReport();
    }, REPORT_EVERY_MS);
  }

  // 카메라 화면에서 읽을 자리를 해독기에 넘길 크기로 옮겨 그린다(줄이거나 키울 때는 부드럽게)
  function draw(video, pass) {
    if (shot.width !== pass.out) shot.width = pass.out;
    if (shot.height !== pass.out) shot.height = pass.out;
    shotPen.imageSmoothingEnabled = pass.out !== pass.side;
    shotPen.imageSmoothingQuality = 'high';
    shotPen.drawImage(video, pass.x, pass.y, pass.side, pass.side, 0, 0, pass.out, pass.out);
  }

  // 화면의 밝기 범위를 잰다(가운데를 지나는 가로·세로 한 줄씩): 검은 화면만 오는지, 너무 어두운지 알아보는 데 쓴다
  function measure(tally) {
    try {
      const mid = Math.floor(shot.width / 2);
      const across = frameLevels(shotPen.getImageData(0, mid, shot.width, 1).data);
      const down = frameLevels(shotPen.getImageData(mid, 0, 1, shot.height).data);
      if (across && down) tally.levels = { low: Math.min(across.low, down.low), high: Math.max(across.high, down.high) };
    } catch {
      // 못 재도 읽기는 한다
    }
  }

  async function startCamera() {
    const mine = ++run;
    photoRun += 1; // 읽고 있던 사진이 있으면 그 결과는 버린다
    clearResult();
    if (!navigator.mediaDevices?.getUserMedia) {
      say('이 브라우저에서는 카메라를 쓸 수 없어요. 사진에서 읽기를 써 주세요.');
      return;
    }
    const tally = blank();
    tally.started = true;
    stats = tally;
    reportHeld = 0;
    renewals = 0;
    ui.camera = 'starting';
    paintCamera();
    say('카메라를 켜고 있어요.');
    const failed = (text) => {
      if (mine !== run) return;
      stopCamera();
      say(text);
    };
    const ready = loadTools();
    ready.catch(() => {}); // 아래에서 기다릴 때 다룬다
    let got;
    try {
      got = await navigator.mediaDevices.getUserMedia(CAMERA);
    } catch (err) {
      failed(cameraProblem(err));
      return;
    }
    if (mine !== run) {
      for (const track of got.getTracks()) track.stop();
      return;
    }
    // 여기서부터는 끄는 쪽(stopCamera)이 이 카메라를 끈다: 아래에서 기다리는 동안 꺼도 바로 꺼진다.
    stream = got;
    // 오래 못 읽으면 스스로 끈다. 켜지는 도중에 멈춰 버렸을 때도 카메라가 켜진 채 남지 않게, 받은 때부터 잰다.
    idle = setTimeout(() => failed('QR을 찾지 못해서 카메라를 껐어요. 다시 비추거나 사진에서 읽기를 써 주세요.'), IDLE_OFF_MS);
    // 카메라가 저절로 꺼질 때(다른 앱이 가져가거나 허용을 거둘 때): 켜진 척 남아 있지 않게 한다. 직접 끌 때는 이 일이 생기지 않는다.
    for (const track of got.getVideoTracks()) track.addEventListener('ended', () => failed('카메라가 꺼졌어요. 다시 눌러 주세요.'));
    const video = $('qr-video');
    video.muted = true;
    video.playsInline = true;
    $('qr-scan').hidden = false;
    video.srcObject = got;
    $('qr-area').scrollIntoView({ block: 'nearest' }); // 좁은 화면에서 안내·카메라 화면·끄기 단추가 한 화면에 들어오게
    try {
      await video.play();
    } catch {
      failed('카메라 화면을 띄우지 못했어요. 사진에서 읽기를 써 주세요.');
      return;
    }
    if (mine !== run) return;
    tally.w = video.videoWidth;
    tally.h = video.videoHeight;
    fit(video, tally);
    const usable = await toolsReady(ready);
    if (mine !== run) return;
    if (!usable) {
      failed('QR 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.');
      return;
    }
    if (!worker) tally.trouble = '앱 해독 도구를 못 받음'; // 기기의 해독기로만 읽는다
    ui.camera = 'on';
    say(AIM);
    watch(mine, video, got.getVideoTracks()[0], tally);
    scanLoop(mine, video, tally);
  }

  async function scanLoop(mine, video, tally) {
    const alive = () => mine === run;
    let errors = 0;
    let lastReason = '';
    let turn = 0;
    while (alive()) {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (video.readyState >= 2 && w > 0 && h > 0) {
        const at = turn;
        let got = { texts: [], weak: false };
        try {
          // 그리기는 이 해독의 차례가 왔을 때 한다: 앞서 켰던 카메라의 해독이 이 카메라의 그림을 읽지 않게.
          // 읽을 자리도 그때의 영상에 맞춰 잡는다: 차례를 기다리는 사이 영상 크기나 당김이 바뀌었을 수 있다(옛 크기로 잡으면 엉뚱한 곳을 읽는다).
          got = await read(
            () => {
              const nowW = video.videoWidth;
              const nowH = video.videoHeight;
              if (video.readyState < 2 || !nowW || !nowH) return null;
              if (nowW !== tally.w || nowH !== tally.h) {
                tally.w = nowW;
                tally.h = nowH;
                fit(video, tally);
              }
              // 화면에 보이는 자리 안에서, 읽을 자리를 번갈아 가며 읽는다
              const passes = scanPasses(nowW, nowH, previewScale(nowW, nowH, tally.zoom));
              if (!passes.length) return null;
              draw(video, passes[at % passes.length]);
              if (at % 8 === 0) measure(tally);
              return shot;
            },
            alive,
            tally,
          );
          errors = 0;
        } catch {
          errors += 1;
        }
        turn += 1;
        if (!alive()) return;
        tally.weak = got.weak;
        if (errors >= MAX_ERRORS) {
          stopCamera();
          dropWorker();
          say('이 브라우저에서는 카메라 화면의 QR을 읽지 못했어요. 사진에서 읽기를 써 주세요.');
          return;
        }
        const tickets = got.texts.map(parseTicket);
        const good = tickets.find((ticket) => ticket.ok);
        if (good) {
          stopCamera();
          accept(good);
          return;
        }
        if (tickets.length && tickets[0].reason !== lastReason) {
          lastReason = tickets[0].reason;
          say(refusal(lastReason, '로또 6/45 용지의 QR을 비춰 주세요.'));
        }
      }
      await sleep(SCAN_GAP_MS);
    }
  }

  // ── 사진 ───────────────────────────────
  async function openPicture(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(file);
      } catch {
        // 아래 방법으로 다시 열어 본다
      }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // 사진에서 QR 글을 찾는다 → { text } 또는 { problem: 안내 글 }. current(): 이 읽기가 아직 마지막 읽기인가.
  async function findInPhoto(file, current) {
    if (!(await toolsReady())) return { problem: 'QR 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 해 주세요.' };
    if (!current()) return {}; // 그 사이 다른 읽기가 시작됐다: 사진을 열 것도 없다
    let picture;
    try {
      picture = await openPicture(file);
    } catch {
      return { problem: '사진을 열지 못했어요. 다른 사진으로 해 주세요.' };
    }
    // 사진을 알맞은 크기로 그려 해독기에 넘기는 곳. 읽을 때마다 새로 만든다: 겹쳐 시작된 읽기가 서로의 그림을 건드리지 않게.
    const sheet = document.createElement('canvas');
    let trouble = false; // 해독기가 고장 났는가
    let weak = false; // 믿을 만한 답을 못 받은 조각이 있는가
    try {
      const sheetPen = pen(sheet);
      for (const part of photoParts(picture.naturalWidth || picture.width, picture.naturalHeight || picture.height)) {
        if (!current()) break;
        sheet.width = part.outW;
        sheet.height = part.outH;
        sheetPen.fillStyle = '#fff'; // 비치는 그림은 흰 바탕 위에
        sheetPen.fillRect(0, 0, part.outW, part.outH);
        sheetPen.imageSmoothingEnabled = true; // 줄이거나 키울 때는 부드럽게
        sheetPen.imageSmoothingQuality = 'high';
        sheetPen.drawImage(picture, part.x, part.y, part.w, part.h, 0, 0, part.outW, part.outH);
        try {
          const got = await read(() => sheet, current, null, true);
          // 로또 용지로 읽히는 것이 있으면 그것을, 없으면 처음 읽힌 것을 준다(무엇이 읽혔는지 알려 주게)
          if (got.texts.length) return { text: got.texts.find((text) => parseTicket(text).ok) ?? got.texts[0] };
          weak ||= got.weak;
        } catch {
          trouble = true;
        }
      }
    } catch {
      trouble = true;
    } finally {
      picture.close?.();
      sheet.width = 1; // 사진을 붙들고 있지 않게
      sheet.height = 1;
    }
    if (trouble) {
      if (current()) dropWorker();
      return { problem: '이 브라우저에서는 사진의 QR을 읽지 못했어요. 한 번 더 해 보고, 그래도 안 되면 다른 브라우저로 열어 주세요.' };
    }
    // 믿고 쓸 해독기 없이 읽었다(앱 해독기는 못 쓰고, 기기의 해독기는 읽어 낸 적이 없다): 사진 탓만은 아닐 수 있다
    if (weak) return { problem: '사진에서 QR을 찾지 못했어요. 이 브라우저에서는 QR이 잘 안 읽힐 수 있어서, 다시 해 봐도 안 되면 다른 브라우저로 열어 주세요.' };
    return { problem: '사진에서 QR을 찾지 못했어요. QR이 또렷하고 크게 나오게 다시 찍어 주세요.' };
  }

  async function readPhoto(file) {
    stopCamera();
    const mine = ++photoRun;
    const current = () => mine === photoRun;
    renewals = 0;
    clearResult();
    say('사진을 읽고 있어요.');
    reading += 1;
    let found;
    try {
      found = await findInPhoto(file, current);
    } finally {
      reading -= 1;
      rest();
    }
    if (!current()) return;
    if (found.problem) {
      say(found.problem);
      return;
    }
    const ticket = parseTicket(found.text);
    if (!ticket.ok) {
      say(refusal(ticket.reason, '로또 6/45 용지의 QR이 나온 사진으로 해 주세요.'));
      return;
    }
    accept(ticket);
  }

  // ── 판정과 결과 ───────────────────────────────
  // 새로 읽기 시작할 때 앞 용지의 결과를 지운다: 이번에 못 읽었을 때 앞 용지의 결과가 이번 용지의 것처럼 남지 않게.
  function clearResult() {
    asked += 1; // 받아 오던 답도 버린다
    ui.ticket = null;
    ui.outcome = null;
    ui.sure = false;
    $('qr-out').innerHTML = '';
  }

  function accept(ticket) {
    ui.ticket = ticket;
    ui.sure = !ticket.unusual;
    if (ui.sure) {
      judge();
      say(ui.outcome.kind === 'checking' ? 'QR을 읽었어요. 당첨번호를 받고 있어요.' : 'QR을 읽었어요.');
    } else {
      // 알려진 모양과 다른 QR은 칸의 경계가 어긋나 번호가 틀리게 읽혔을 수 있다.
      // 읽은 번호를 먼저 보여 주고, 용지와 같다고 확인받은 뒤에만 견준다(그 전에는 당첨·낙첨을 말하지 않는다).
      asked += 1;
      ui.outcome = { kind: 'confirm' };
      say('QR을 읽었어요. 읽은 번호가 용지와 같은지 먼저 견줘 주세요.');
    }
    paintResult(true);
  }

  // 지금 읽어 둔 용지를 무엇으로 견줄지 정한다. 받아 둔 공식 기록이 먼저고, 거기 없는 회차는(받아 올 수 있으면) 받아 본다.
  function judge() {
    const ticket = ui.ticket;
    const no = ticket.drawNo;
    const mine = ++asked;
    const made = (draw, wasFetched) => ({ kind: 'result', result: judgeTicket(ticket, draw), draw, fetched: wasFetched });
    const status = ticketStatus(no, official(), Date.now());
    if (status.state === 'drawn') ui.outcome = made(status.draw, false);
    else if (status.state === 'future') ui.outcome = { kind: 'future', date: status.date };
    else if (fetched.has(no)) ui.outcome = made(fetched.get(no), true);
    else if (!fetchDraw) ui.outcome = { kind: 'unknown', why: 'no-record' };
    else {
      ui.outcome = { kind: 'checking' };
      // 그 사이 다른 용지를 읽었거나, 공식 기록이 들어와 이미 견줬으면 이 답은 버린다(기억해 두지도 않는다)
      const fresh = () => mine === asked && ui.ticket === ticket;
      const settle = (outcome) => {
        const now = ticketStatus(no, official(), Date.now());
        ui.outcome = now.state === 'drawn' ? made(now.draw, false) : outcome;
        paintResult(false);
        announce();
      };
      Promise.resolve()
        .then(() => fetchDraw(no))
        .then((draw) => {
          if (!fresh()) return;
          if (!draw) {
            settle({ kind: 'unknown', why: 'not-yet' });
            return;
          }
          const outcome = made(draw, true); // 견줄 수 없는 기록이면 여기서 오류가 나고, 아래에서 못 받은 것으로 다룬다
          fetched.set(no, draw);
          settle(outcome);
        })
        .catch(() => {
          if (fresh()) settle({ kind: 'unknown', why: 'offline' });
        });
    }
  }

  // 결과가 뒤늦게 정해졌을 때(받아 온 뒤, 기록이 갱신된 뒤, 단추를 눌렀을 때): 안내 줄에도 적는다.
  // 결과 칸은 조용히 바뀌므로, 화면을 읽어 주는 프로그램은 이 줄로 알게 된다.
  // again: 이미 알린 결과가 달라졌을 때(같은 글을 다시 적으면 읽어 주지 않는 프로그램이 있다)
  function announce(again = false) {
    const { ticket, outcome } = ui;
    const no = ticket.drawNo;
    if (outcome.kind === 'result') say(`${no}회 확인 결과가 ${again ? '바뀌었어요' : '나왔어요'}. ${plain(verdictHtml(outcome.result, ticket.games.length))}`);
    else if (outcome.kind === 'checking') say('당첨번호를 받고 있어요.');
    else if (outcome.kind === 'unknown') say(whyParts(no, outcome.why)[0]);
    else if (outcome.kind === 'future') say(`${no}회는 아직 추첨 전이에요.`);
  }

  function rowHtml(game, result) {
    const balls = game.numbers
      .map((n) => {
        if (!result || game.hits.includes(n)) return ball(n);
        return ball(n, game.bonusHit && n === result.bonus ? 'bn' : 'out');
      })
      .join('');
    const kind = KIND_NAME[game.kind] ?? '';
    let line = kind;
    let heard = ''; // 공의 색으로만 보이는 것을 글로도: 어느 번호가 맞았는지
    if (result) {
      const hit = `${game.hits.length}개 맞음${game.bonusHit ? ' + 보너스' : ''}`;
      if (game.rank) {
        const words = [kind, hit, FIXED_PRIZE[game.rank]].filter(Boolean).join(' · ');
        line = `<span class="tag hot">${rankName(game.rank)}</span>${words}`;
      } else line = [kind, hit, '낙첨'].filter(Boolean).join(' · ');
      const matched = [...game.hits, ...(game.bonusHit ? [`보너스 번호 ${result.bonus}`] : [])];
      heard = `<span class="visually-hidden">${matched.length ? `맞은 번호 ${matched.join(', ')}` : '맞은 번호 없음'}</span>`;
    }
    return `<li class="from">${line ? `<span class="src">${line}</span>` : ''}<span class="slot">${game.slot}</span><div class="row">${balls}</div>${heard}</li>`;
  }

  function resultHtml() {
    const { ticket, outcome } = ui;
    if (!ticket || !outcome) return '';
    const no = ticket.drawNo;
    const result = outcome.kind === 'result' ? outcome.result : null;
    // 제목과 판정. 초점이 제목으로 갈 때 판정도 함께 읽히게 잇는다(aria-describedby).
    const head = (title, date, verdict) => `
        <div class="card-head">
          <h2 id="qr-res-h" tabindex="-1" aria-describedby="qr-verdict">${title}${date ? `<span class="range">${dots(date)} 추첨</span>` : ''}</h2>
          <p class="verdict" id="qr-verdict">${verdict}</p>
        </div>`;
    const mine = `
        <div class="group">
          <h3>내 번호</h3>
          <ol class="games stat checked">${(result ? result.games : ticket.games).map((g) => rowHtml(g, result)).join('')}</ol>
        </div>`;
    const card = (inner) => `<section class="card" aria-labelledby="qr-res-h">${inner}</section>`;

    if (outcome.kind === 'confirm') {
      return card(`${head(`${no}회 용지로 읽혔어요`, '', '알려진 로또 용지와 모양이 다른 QR이에요. 회차나 번호가 잘못 읽혔을 수 있어요.')}
        <p class="caution">아래 번호와 위의 회차가 용지에 찍힌 것과 같은지 견줘 주세요. 같을 때만 아래 단추를 눌러 결과를 보세요. 다르면 판매점이나 동행복권에서 확인해 주세요.</p>
        ${mine}
        <button class="btn primary" type="button" data-act="qr-confirm">용지와 같아요, 결과 보기</button>`);
    }
    // 번호를 확인받은 용지에는 그 사실을 남긴다
    const note = (text) => (ticket.unusual ? `<p class="caution">${text}</p>` : '');
    const checked = note('알려진 모양과 다른 QR이에요. 아래는 용지와 같다고 확인하신 번호예요.');
    if (result) {
      const withBonus = result.games.some((g) => g.bonusHit);
      return card(`${head(`${no}회 확인 결과`, result.date, verdictHtml(result, ticket.games.length))}${note('알려진 모양과 다른 QR이라, 용지와 같다고 확인하신 번호로 견줬어요.')}
        <div class="group">
          <h3>당첨번호</h3>
          <ul class="balls six">${result.numbers.map((n) => `<li>${ball(n)}</li>`).join('')}<li class="bonus">${ball(result.bonus, 'sm')}<small>보너스</small></li></ul>
        </div>
        ${mine}
        <p class="hint">색을 채운 공이 맞은 번호예요.${withBonus ? ' 겹테두리 공은 보너스 번호와 같은 번호예요.' : ''}</p>
        <p class="hint">번호만 견준 결과예요. 실제 당첨 여부와 당첨금은 판매점이나 동행복권에서 확인해 주세요.${
          outcome.fetched ? ' 받아 둔 기록에 없는 회차라, 동행복권에서 받은 당첨번호로 견줬어요.' : ''
        }</p>`);
    }
    if (outcome.kind === 'future') {
      return card(`${head(`${no}회 용지예요`, outcome.date, `아직 추첨 전이에요. ${monthDay(outcome.date)}(토) 추첨이 끝난 뒤 다시 읽어 주세요.`)}${checked}
        ${mine}`);
    }
    if (outcome.kind === 'checking') {
      return card(`${head(`${no}회 용지예요`, '', '받아 둔 기록에 없는 회차예요. 동행복권에서 당첨번호를 받고 있어요.')}${checked}
        ${mine}`);
    }
    return card(`${head(`${no}회 용지예요`, '', whyParts(no, outcome.why).join(' '))}${checked}
        ${outcome.why === 'no-record' ? '' : '<button class="btn" type="button" data-act="qr-recheck">다시 확인</button>'}
        ${mine}`);
  }

  // moveTo: 새로 읽은 용지면 결과로 초점과 화면을 옮긴다
  function paintResult(moveTo) {
    const hadFocus = $('qr-out').contains(document.activeElement);
    $('qr-out').innerHTML = resultHtml();
    const title = $('qr-res-h');
    if (!title) return;
    if (moveTo) {
      title.focus({ preventScroll: true });
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      title.closest('section').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    } else if (hadFocus) title.focus({ preventScroll: true }); // 누른 단추가 사라졌을 때 초점을 잃지 않게
  }

  async function toggleLicense(btn) {
    const pre = $('qr-license');
    const msg = $('qr-lic-msg');
    if (!pre.hidden) {
      pre.hidden = true;
      btn.textContent = '라이선스 전문 보기';
      btn.setAttribute('aria-expanded', 'false');
      return;
    }
    if (!pre.textContent) {
      msg.textContent = '불러오고 있어요.';
      try {
        const res = await fetch('qr-scanner.LICENSE.txt');
        if (!res.ok) throw new Error(String(res.status));
        pre.textContent = await res.text();
        msg.textContent = '';
      } catch {
        msg.textContent = '라이선스 글을 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.';
        return;
      }
    }
    pre.hidden = false;
    btn.textContent = '라이선스 전문 접기';
    btn.setAttribute('aria-expanded', 'true');
  }

  // 카메라 상태 줄을 복사한다. 복사를 막는 브라우저에서는 그 줄을 골라 둔다(길게 눌러 복사할 수 있게).
  async function copyReport() {
    const where = $('qr-report');
    const msg = $('qr-help-msg');
    try {
      await navigator.clipboard.writeText(where.textContent);
      msg.textContent = '복사했어요.';
    } catch {
      reportHeld = Date.now() + REPORT_HOLD_MS; // 길게 눌러 복사할 틈이 있게, 잠깐 이 줄을 고쳐 쓰지 않는다(고쳐 쓰면 고른 것이 풀린다)
      const range = document.createRange();
      range.selectNodeContents(where);
      const picked = window.getSelection();
      picked.removeAllRanges();
      picked.addRange(range);
      msg.textContent = '복사가 안 되는 브라우저예요. 위 줄을 길게 눌러 복사해 주세요.';
    }
  }

  root.addEventListener('click', (e) => {
    if (e.target.id === 'qr-file') {
      leave(); // 사진 고르는 창이 화면을 덮기 전에 카메라를 끈다
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const { act } = btn.dataset;
    if (act === 'qr-camera') {
      if (ui.camera === 'off') startCamera();
      else leave();
    } else if (act === 'qr-recheck' || act === 'qr-confirm') {
      if (!ui.ticket) return;
      if (act === 'qr-confirm') ui.sure = true; // 읽은 번호가 용지와 같다고 확인했다
      if (!ui.sure) return;
      judge();
      paintResult(false);
      announce();
    } else if (act === 'qr-license') toggleLicense(btn);
    else if (act === 'qr-copy') copyReport();
  });
  root.addEventListener('change', (e) => {
    if (e.target.id !== 'qr-file') return;
    const file = e.target.files?.[0];
    e.target.value = ''; // 같은 사진을 다시 골라도 읽게
    if (file) readPhoto(file);
  });
  // 화면이 가려지거나 닫히면 카메라를 끈다
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
  });
  window.addEventListener('pagehide', leave);

  return {
    // 이 화면을 떠날 때: 카메라를 끈다
    stop: leave,
    // 공식 기록이 바뀌었거나 화면을 다시 그릴 때: 읽어 둔 용지를 지금의 기록으로 다시 본다. 새로 받아 오지는 않는다.
    update() {
      const { ticket, outcome } = ui;
      if (!ticket || !outcome || !ui.sure) return; // 번호를 확인받는 동안에는 견주지 않는다
      const status = ticketStatus(ticket.drawNo, official(), Date.now());
      if (status.state === 'drawn') {
        // 이미 이 기록으로 견줬으면 그대로 둔다. 기록이 바로잡혔거나, 따로 받아 온 번호로 견줬거나, 기다리던 용지면 다시 견준다.
        if (outcome.kind === 'result' && !outcome.fetched && sameDraw(outcome.draw, status.draw)) return;
        const before = signature(outcome);
        asked += 1; // 받아 오던 답은 버린다
        ui.outcome = { kind: 'result', result: judgeTicket(ticket, status.draw), draw: status.draw, fetched: false };
        paintResult(false);
        if (signature(ui.outcome) !== before) announce(outcome.kind === 'result');
      } else if (outcome.kind === 'future' && status.state === 'missing') {
        // 추첨 전이라고 알려 둔 용지인데 그 사이 추첨 시각이 지났다: 다시 확인할 수 있게 바꾼다
        asked += 1;
        ui.outcome = { kind: 'unknown', why: fetchDraw ? 'not-yet' : 'no-record' };
        paintResult(false);
        announce();
      }
    },
  };
}
