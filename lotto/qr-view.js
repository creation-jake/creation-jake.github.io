// QR 당첨 확인 화면: 용지의 QR을 카메라나 사진으로 읽어, 그 회차 당첨번호와 견준 등수를 보여 준다.
// 계산은 qr-core.js에 있고, QR 해독은 qr-scanner(MIT 라이선스, qr-scanner.LICENSE.txt)에 맡긴다.
// 카메라는 여기서 직접 켜고 끈다: 누를 때만 켜고, 읽었거나 이 화면을 떠나면 바로 끈다.
// QR에서 읽은 글은 회차와 번호만 꺼내고 버린다: 저장하지 않고, 어디로도 보내지 않고, QR 안의 주소를 열지 않는다.
// 읽은 용지는 화면을 닫거나 다음 용지를 읽기 시작할 때까지만 기억한다.
import { parseTicket, judgeTicket, ticketStatus, rankName, scanRegion, photoParts, KIND_NAME, FIXED_PRIZE } from './qr-core.js';

const SCAN_GAP_MS = 160; // 카메라 화면을 읽는 간격
const IDLE_OFF_MS = 90000; // 카메라를 켠 뒤 이만큼 지나도록 못 읽으면 끈다
const MAX_ERRORS = 8; // 해독기가 연달아 이만큼 고장 나면 카메라를 끈다
const SWAP_WAIT_MS = 5000; // 내장 해독기를 워커로 바꾸는 일은 이만큼만 기다린다
// 뒤쪽 카메라를, 작은 QR도 읽히게 되도록 큰 화면으로
const CAMERA = { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } };
const AIM = '용지의 QR을 네모 안에 맞춰 주세요.';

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
  let engine = null; // 해독기: 브라우저에 있으면 그것(BarcodeDetector), 없으면 qr-scanner의 워커
  let loading = null; // 해독기를 받는 일
  let swapping = null; // 내장 해독기를 워커로 바꾸는 일
  let era = 0; // 해독기를 버릴 때마다 올린다: 버리기 전에 만들기 시작한 워커가 늦게 와도 쓰지 않게
  let line = Promise.resolve(); // 해독은 한 번에 하나씩 한다: 같은 캔버스(work)를 둘이 함께 쓰지 않게 줄을 세운다
  let stream = null;
  let run = 0; // 카메라를 켜고 끌 때마다 올린다: 늦게 끝난 일이 새 상태를 덮어쓰지 않게
  let photoRun = 0; // 사진 읽기를 시작할 때마다(그리고 카메라를 켤 때) 올린다
  let asked = 0; // 판정을 새로 정할 때마다 올린다: 늦게 온 답이 새 판정을 덮지 않게
  let reading = 0; // 읽고 있는 사진 수
  let decoding = 0; // 해독기에 넘겼거나 줄을 서 있는 그림 수
  let idle = 0;
  const fetched = new Map(); // 이번에 받아 본 회차(같은 용지를 다시 읽을 때 또 받지 않게)
  const work = document.createElement('canvas'); // 해독기에 넘길 그림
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

  // ── QR 해독기 ───────────────────────────────
  // 해독기를 받아 둔다. 카메라와 사진이 거의 같이 불러도 한 번만 받는다(워커를 둘 만들지 않게). 못 받으면 다음에 다시 받는다.
  function loadScanner() {
    loading ??= (async () => {
      scanner = (await import('./qr-scanner.min.js')).default;
      engine = await scanner.createQrEngine();
    })().catch((err) => {
      loading = null;
      throw err;
    });
    return loading;
  }

  // 내장 해독기 대신 qr-scanner의 워커를 쓰게 바꾼다(한 번에 하나만). 못 바꿔도 읽기는 된다: 다음 해독 때 다시 바꿔 본다.
  // 워커를 받는 일이 끝나지 않아도 해독 줄이 멈춰 서지 않게 정한 시간만 기다린다.
  // 기다리다 그만둔 뒤나 해독기를 버린 뒤에 온 워커는 쓰지 않고 닫는다.
  function useWorker() {
    swapping ??= new Promise((resolve) => {
      const mine = era;
      let waiting = true;
      const done = () => {
        if (!waiting) return false;
        waiting = false;
        swapping = null;
        resolve();
        return true;
      };
      setTimeout(done, SWAP_WAIT_MS);
      scanner.createQrEngine().then(
        (made) => {
          if (done() && mine === era) engine = made;
          else if (made instanceof Worker) made.terminate();
        },
        () => done(),
      );
    });
    return swapping;
  }

  // 해독기가 계속 고장 나면 버린다: 다음에 읽을 때 새로 받는다(고장 난 워커를 붙들고 있지 않게)
  function dropEngine() {
    era += 1;
    if (engine instanceof Worker) engine.terminate();
    engine = null;
    loading = null;
  }

  // 쓰지 않을 때는 해독용 캔버스가 그림을 붙들고 있지 않게 줄여 둔다
  function rest() {
    if (decoding || reading || ui.camera !== 'off') return;
    work.width = 1;
    work.height = 1;
  }

  async function decodeNow(source, region) {
    try {
      const found = await scanner.scanImage(source, { scanRegion: region, qrEngine: engine, canvas: work, returnDetailedScanResult: true });
      return found.data;
    } catch (err) {
      // "QR이 없다"는 답은 해독기마다 모양이 다르다: 워커는 NO_QR_CODE_FOUND 글 그대로 던지고,
      // 브라우저 내장 해독기(BarcodeDetector) 길은 그 앞에 'Scanner error: '를 붙여 던진다. 둘 다 고장이 아니다.
      if (String(err?.message ?? err).endsWith(scanner.NO_QR_CODE_FOUND)) return null;
      throw err;
    } finally {
      // 내장 해독기가 고장 나면 qr-scanner가 그것을 끄고(_disableBarcodeDetector) 이번 한 번은 임시 워커로 읽는다.
      // 다음부터는 우리 워커 하나를 계속 쓴다. 이 표시는 qr-scanner 1.4.2의 안쪽 이름이라, 판을 올릴 때 다시 확인한다.
      if (scanner._disableBarcodeDetector && engine && !(engine instanceof Worker)) await useWorker();
      decoding -= 1;
      rest();
    }
  }

  // 그림(카메라 화면이나 캔버스)에서 QR 글을 읽는다. QR이 없으면 null을 주고, 해독기가 고장 나면 오류를 던진다.
  // 앞선 해독이 끝난 뒤에 시작한다.
  function decode(source, region) {
    decoding += 1;
    const turn = line.then(() => decodeNow(source, region));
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

  function stopCamera() {
    run += 1;
    clearTimeout(idle);
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    const video = $('qr-video');
    if (video) {
      video.pause();
      video.srcObject = null;
      $('qr-scan').hidden = true;
    }
    if (ui.camera !== 'off') {
      ui.camera = 'off';
      paintCamera();
    }
    rest();
  }

  // 켜 둔 카메라를 끄고 맞춰 달라는 안내도 지운다: 단추로 끌 때, 이 화면을 떠나거나 화면이 가려질 때, 사진을 고르러 갈 때
  function leave() {
    if (ui.camera === 'off') return;
    stopCamera();
    say('');
  }

  // 되는 기기에서만: 초점을 계속 맞추고, 작은 QR이 크게 보이게 2배로 당긴다. 안 돼도 그대로 읽는다.
  // 한 번에 보낸다: 따로 보내면 뒤에 보낸 것이 앞의 것과 처음에 바란 화면 크기를 지운다.
  function tune(track) {
    try {
      const caps = track?.getCapabilities?.() ?? {};
      const advanced = [];
      if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) advanced.push({ focusMode: 'continuous' });
      if (caps.zoom && caps.zoom.max >= 2) advanced.push({ zoom: Math.max(caps.zoom.min ?? 1, 2) });
      if (advanced.length) track.applyConstraints({ ...CAMERA.video, advanced }).catch(() => {}); // 이 카메라에서는 안 되는 설정
    } catch {
      // 카메라 설정을 알려 주지 않는 기기: 그대로 읽는다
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
    ui.camera = 'starting';
    paintCamera();
    say('카메라를 켜고 있어요.');
    const failed = (text) => {
      if (mine !== run) return;
      stopCamera();
      say(text);
    };
    const ready = loadScanner();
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
    try {
      await ready;
    } catch {
      failed('QR 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.');
      return;
    }
    if (mine !== run) return;
    ui.camera = 'on';
    say(AIM);
    tune(got.getVideoTracks()[0]);
    scanLoop(mine, video);
  }

  async function scanLoop(mine, video) {
    let errors = 0;
    let lastReason = '';
    while (mine === run) {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        let text = null;
        try {
          text = await decode(video, scanRegion(video.videoWidth, video.videoHeight));
          errors = 0;
        } catch {
          errors += 1;
        }
        if (mine !== run) return;
        if (errors >= MAX_ERRORS) {
          stopCamera();
          dropEngine();
          say('이 브라우저에서는 카메라 화면의 QR을 읽지 못했어요. 사진에서 읽기를 써 주세요.');
          return;
        }
        if (text !== null) {
          const ticket = parseTicket(text);
          if (ticket.ok) {
            stopCamera();
            accept(ticket);
            return;
          }
          if (ticket.reason !== lastReason) {
            lastReason = ticket.reason;
            say(refusal(ticket.reason, '로또 6/45 용지의 QR을 비춰 주세요.'));
          }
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
    try {
      await loadScanner();
    } catch {
      return { problem: 'QR 읽기 도구를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 다시 해 주세요.' };
    }
    if (!current()) return {}; // 그 사이 다른 읽기가 시작됐다: 사진을 열 것도 없다
    let picture;
    try {
      picture = await openPicture(file);
    } catch {
      return { problem: '사진을 열지 못했어요. 다른 사진으로 해 주세요.' };
    }
    // 사진을 알맞은 크기로 그려 해독기에 넘기는 곳. 읽을 때마다 새로 만든다: 겹쳐 시작된 읽기가 서로의 그림을 건드리지 않게.
    const sheet = document.createElement('canvas');
    let trouble = false;
    try {
      const pen = sheet.getContext('2d', { alpha: false });
      for (const part of photoParts(picture.naturalWidth || picture.width, picture.naturalHeight || picture.height)) {
        if (!current()) break;
        sheet.width = part.outW;
        sheet.height = part.outH;
        pen.fillStyle = '#fff'; // 비치는 그림은 흰 바탕 위에
        pen.fillRect(0, 0, part.outW, part.outH);
        pen.drawImage(picture, part.x, part.y, part.w, part.h, 0, 0, part.outW, part.outH);
        try {
          const text = await decode(sheet);
          if (text !== null) return { text };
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
    if (!trouble) return { problem: '사진에서 QR을 찾지 못했어요. QR이 또렷하고 크게 나오게 다시 찍어 주세요.' };
    if (current()) dropEngine();
    return { problem: '이 브라우저에서는 사진의 QR을 읽지 못했어요. 한 번 더 해 보고, 그래도 안 되면 다른 브라우저로 열어 주세요.' };
  }

  async function readPhoto(file) {
    stopCamera();
    const mine = ++photoRun;
    const current = () => mine === photoRun;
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
