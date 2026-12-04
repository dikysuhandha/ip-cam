const $ = (selector) => document.querySelector(selector);

const els = {
  cameraVideo: $('#cameraVideo'), outputCanvas: $('#outputCanvas'), stage: $('#stage'),
  cameraCard: $('#cameraCard'), welcomeLayer: $('#welcomeLayer'), errorLayer: $('#errorLayer'),
  errorTitle: $('#errorTitle'), errorMessage: $('#errorMessage'), start: $('#startCameraButton'),
  demo: $('#demoButton'), retry: $('#retryButton'), stop: $('#stopButton'), snapshot: $('#snapshotButton'),
  hud: $('#hud'), fps: $('#fpsLabel'), hands: $('#handsLabel'), active: $('#activeLabel'), tags: $('#gestureTags'),
  maskPreview: $('#maskPreview'), maskCanvas: $('#maskCanvas'), bottomNote: $('#stageBottomNote'),
  footerStatus: $('#footerStatus'), trackerStatus: $('#trackerStatus'), connection: $('#connectionLabel'),
  liveDot: $('#liveDot'), resolution: $('#resolutionLabel'), skeleton: $('#skeletonToggle'),
  labels: $('#labelsToggle'), mirror: $('#mirrorToggle')
};
const ctx = els.outputCanvas.getContext('2d', { alpha: false });
const maskCtx = els.maskCanvas.getContext('2d');

const state = {
  running: false, demo: false, stream: null, landmarker: null, segmenter: null, visionModule: null, visionFileset: null,
  segmentLoading: null, segmentationMask: null, lastSegmentAt: 0, mode: 'auto', effect: 'none',
  hands: [], gestures: [], showSkeleton: true, showLabels: true, mirrored: true,
  raf: 0, detectAt: 0, lastVideoTime: -1, lastTimestamp: 0, lastFrameAt: 0, fps: 0,
  particlePool: [], fireworks: [], lasers: [], lastLoveAt: 0, lastFireworkAt: 0,
  effectUntil: 0, lastGestureAt: 0, lastGestureKey: '', demoStartedAt: 0, demoHandPose: [],
  lastHudAt: 0, error: null
};

const MODES = {
  none: 'NONE', rain: 'STORY RAIN', love: 'LOVE HEARTS', fireworks: 'FIREWORKS', laser: 'LASER SHOW'
};
const HAND_CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4], [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12], [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],[0,17]
];
const FINGER_TIPS = [8, 12, 16, 20];
const FINGER_PIPS = [6, 10, 14, 18];

function setMode(mode, manual = false) {
  state.mode = manual ? mode : state.mode;
  if (manual) {
    state.effect = mode === 'auto' ? 'none' : mode;
    state.effectUntil = 0;
    state.lastGestureKey = '';
    document.querySelectorAll('.mode-button').forEach((button) => {
      button.classList.toggle('selected', button.dataset.mode === mode);
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    });
    updateHudLabels();
    if (mode === 'laser') requestSegmenter();
  }
  els.cameraCard.dataset.mode = state.effect;
}

function updateHudLabels() {
  const label = state.mode === 'auto' ? (state.effect === 'none' ? 'AUTO · WAITING FOR GESTURE' : `AUTO · ${MODES[state.effect]}`) : MODES[state.effect] || 'NONE';
  els.active.textContent = `ACTIVE: ${label}`;
}

function setRunningUI(active, demo = false) {
  state.running = active;
  state.demo = demo;
  els.welcomeLayer.hidden = active;
  els.errorLayer.hidden = true;
  els.hud.hidden = !active;
  els.maskPreview.hidden = !active;
  els.bottomNote.hidden = !active;
  els.stop.disabled = !active;
  els.snapshot.disabled = !active;
  els.liveDot.classList.toggle('active', active);
  els.connection.textContent = active ? (demo ? 'DEMO ACTIVE' : 'CAMERA LIVE') : 'CAMERA OFF';
  els.cameraCard.dataset.running = String(active);
  els.footerStatus.textContent = active ? (demo ? 'Mode demo sedang berjalan' : 'Kamera aktif · silakan bergerak') : 'Siap untuk memulai';
  els.trackerStatus.textContent = active ? (demo ? 'SIMULATED TRACKER' : 'LOADING TRACKER…') : 'TRACKER STANDBY';
  els.resolution.textContent = active ? (demo ? 'DEMO 1280 × 720' : 'CAMERA CONNECTED') : 'WAITING FOR CAMERA';
  if (!active) {
    els.fps.textContent = 'FPS --';
    els.hands.textContent = 'HANDS 0';
    els.tags.replaceChildren();
  }
}

function showError(title, message) {
  els.errorTitle.textContent = title;
  els.errorMessage.textContent = message;
  els.errorLayer.hidden = false;
  els.welcomeLayer.hidden = true;
  els.footerStatus.textContent = 'Kamera belum berjalan';
  els.connection.textContent = 'CAMERA ERROR';
  els.liveDot.classList.remove('active');
}

async function loadHandTracker() {
  if (state.landmarker) return state.landmarker;
  els.trackerStatus.textContent = 'LOADING AI MODEL…';
  const visionModule = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs');
  const vision = await visionModule.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm');
  state.visionModule = visionModule;
  state.visionFileset = vision;
  const modelUrl = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  let task;
  try {
    task = await visionModule.HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
      runningMode: 'VIDEO', numHands: 4,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5
    });
  } catch (gpuError) {
    console.warn('GPU delegate unavailable; retrying with CPU.', gpuError);
    task = await visionModule.HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
      runningMode: 'VIDEO', numHands: 4,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5
    });
  }
  state.landmarker = task;
  return task;
}


async function requestSegmenter() {
  if (state.demo || !state.running || state.segmenter || state.segmentLoading || !state.visionModule || !state.visionFileset) return;
  state.segmentLoading = (async () => {
    const modelUrl = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
    try {
      state.segmenter = await state.visionModule.ImageSegmenter.createFromOptions(state.visionFileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
        runningMode: 'VIDEO', outputCategoryMask: true, outputConfidenceMasks: false
      });
    } catch (gpuError) {
      console.warn('GPU segmentation unavailable; retrying with CPU.', gpuError);
      state.segmenter = await state.visionModule.ImageSegmenter.createFromOptions(state.visionFileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
        runningMode: 'VIDEO', outputCategoryMask: true, outputConfidenceMasks: false
      });
    }
    els.trackerStatus.textContent = 'HAND + BODY TRACKER READY';
  })();
  try {
    await state.segmentLoading;
  } catch (error) {
    console.warn('Optional body outline model could not be loaded:', error);
    showToast('Outline tubuh tidak dapat dimuat. Efek laser tetap berjalan tanpa outline.');
  } finally {
    state.segmentLoading = null;
  }
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    showError('Browser tidak mendukung kamera', 'Gunakan Chrome/Edge terbaru dan jalankan website lewat localhost atau HTTPS.');
    return;
  }
  els.start.disabled = true;
  els.retry.disabled = true;
  els.footerStatus.textContent = 'Meminta izin kamera…';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
    });
    state.stream = stream;
    els.cameraVideo.srcObject = stream;
    await els.cameraVideo.play();
    resizeCanvas(els.cameraVideo.videoWidth || 1280, els.cameraVideo.videoHeight || 720);
    setRunningUI(true, false);
    try {
      await loadHandTracker();
      els.trackerStatus.textContent = 'HAND TRACKER READY';
      if (state.mode === 'laser') requestSegmenter();
    } catch (modelError) {
      console.error('Hand tracker could not be loaded:', modelError);
      els.trackerStatus.textContent = 'TRACKER OFFLINE';
      els.footerStatus.textContent = 'Kamera aktif · model AI gagal dimuat';
      showToast('Kamera aktif, tetapi model gestur tidak dapat dimuat. Periksa koneksi internet.');
    }
    state.lastVideoTime = -1;
    state.lastFrameAt = performance.now();
    startRenderLoop();
  } catch (error) {
    console.error(error);
    if (state.stream) { state.stream.getTracks().forEach((track) => track.stop()); state.stream = null; }
    const messages = {
      NotAllowedError: 'Izin kamera ditolak. Klik ikon kamera di address bar browser, izinkan akses, lalu coba lagi.',
      NotFoundError: 'Tidak ada kamera yang terdeteksi pada perangkat ini.',
      NotReadableError: 'Kamera sedang digunakan aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.',
      OverconstrainedError: 'Kamera tidak mendukung pengaturan video yang diminta. Coba perangkat kamera lain.'
    };
    showError('Tidak dapat membuka kamera', messages[error.name] || `Terjadi kendala: ${error.message || 'unknown error'}.`);
  } finally {
    els.start.disabled = false;
    els.retry.disabled = false;
  }
}

function resizeCanvas(width, height) {
  const maxWidth = 1440;
  const scale = Math.min(1, maxWidth / width);
  els.outputCanvas.width = Math.max(320, Math.round(width * scale));
  els.outputCanvas.height = Math.max(240, Math.round(height * scale));
}

function stopCamera() {
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  if (state.stream) state.stream.getTracks().forEach((track) => track.stop());
  state.stream = null;
  els.cameraVideo.pause();
  els.cameraVideo.srcObject = null;
  state.hands = [];
  state.gestures = [];
  state.segmentationMask = null;
  state.lastSegmentAt = 0;
  state.particlePool.length = 0;
  state.fireworks.length = 0;
  state.lasers.length = 0;
  setRunningUI(false, false);
  state.effect = 'none';
  setMode('auto', true);
  ctx.clearRect(0, 0, els.outputCanvas.width, els.outputCanvas.height);
  ctx.fillStyle = '#101324';
  ctx.fillRect(0, 0, els.outputCanvas.width, els.outputCanvas.height);
}

function startDemo() {
  stopMediaOnly();
  resizeCanvas(1280, 720);
  setRunningUI(true, true);
  els.trackerStatus.textContent = 'SIMULATED TRACKER';
  state.demoStartedAt = performance.now();
  state.mode = 'auto';
  state.effect = 'love';
  setMode('auto', true);
  state.effect = 'love';
  updateHudLabels();
  document.querySelectorAll('.mode-button').forEach((button) => {
    button.classList.toggle('selected', button.dataset.mode === 'auto');
  });
  state.lastFrameAt = performance.now();
  startRenderLoop();
}

function stopMediaOnly() {
  cancelAnimationFrame(state.raf);
  state.raf = 0;
  if (state.stream) state.stream.getTracks().forEach((track) => track.stop());
  state.stream = null;
  els.cameraVideo.srcObject = null;
}

function startRenderLoop() {
  cancelAnimationFrame(state.raf);
  const loop = (now) => {
    if (!state.running) return;
    const width = els.outputCanvas.width;
    const height = els.outputCanvas.height;
    const dt = Math.min(.05, Math.max(.001, (now - (state.lastFrameAt || now)) / 1000));
    state.lastFrameAt = now;
    state.fps = state.fps ? state.fps * .88 + (1 / dt) * .12 : 1 / dt;

    if (state.demo) {
      drawDemoBase(ctx, width, height, now);
      state.hands = makeDemoHands(now, width, height);
      state.gestures = demoGestures(now);
      updateAutoEffect(now, state.gestures, true);
    } else {
      drawCameraBase(ctx, width, height);
      if (state.landmarker && els.cameraVideo.readyState >= 2 && now - state.detectAt > 55 && els.cameraVideo.currentTime !== state.lastVideoTime) {
        state.detectAt = now;
        state.lastVideoTime = els.cameraVideo.currentTime;
        try {
          const result = state.landmarker.detectForVideo(els.cameraVideo, now);
          state.hands = (result.landmarks || []).map((landmarks, index) => ({
            landmarks,
            handedness: result.handedness?.[index]?.[0]?.categoryName || 'Hand',
            gesture: classifyGesture(landmarks)
          }));
          state.gestures = state.hands.map((hand) => hand.gesture).filter((gesture) => gesture !== 'unknown');
          updateAutoEffect(now, state.gestures, false);
        } catch (detectionError) {
          console.warn('A hand tracking frame was skipped:', detectionError);
        }
      }
      if (state.effect === 'laser' && state.segmenter && els.cameraVideo.readyState >= 2 && now - state.lastSegmentAt > 105) {
        state.lastSegmentAt = now;
        try {
          const segmentResult = state.segmenter.segmentForVideo(els.cameraVideo, now);
          const mask = segmentResult.categoryMask;
          if (mask) cacheSegmentationMask(mask);
        } catch (segmentError) {
          console.warn('Body outline frame was skipped:', segmentError);
        }
      }
    }

    drawModeEffects(ctx, width, height, now, dt);
    if (state.showSkeleton) state.hands.forEach((hand) => drawHandSkeleton(ctx, hand.landmarks, width, height));
    if (state.showLabels) drawGestureLabels(ctx, width, height);
    drawMaskPreview(now);
    updateHud(now);
    state.raf = requestAnimationFrame(loop);
  };
  state.raf = requestAnimationFrame(loop);
}

function drawCameraBase(context, width, height) {
  context.save();
  context.fillStyle = '#15182a';
  context.fillRect(0, 0, width, height);
  if (els.cameraVideo.readyState >= 2) {
    if (state.mirrored) {
      context.translate(width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(els.cameraVideo, 0, 0, width, height);
  }
  context.restore();
}

function drawDemoBase(context, width, height, now) {
  const time = now / 1000;
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#b7a7a4');
  gradient.addColorStop(.45, '#8d8797');
  gradient.addColorStop(1, '#3d4055');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  const glow = context.createRadialGradient(width * .52, height * .25, 10, width * .52, height * .35, width * .75);
  glow.addColorStop(0, 'rgba(255,229,221,.65)');
  glow.addColorStop(1, 'rgba(255,229,221,0)');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
  drawDemoPerson(context, width * .30, height, .9, time, '#e6ded7');
  drawDemoPerson(context, width * .72, height, 1.06, time + .8, '#573d4b');
  context.fillStyle = 'rgba(16,18,29,.1)';
  context.fillRect(0, 0, width, height);
  context.fillStyle = 'rgba(20,18,32,.38)';
  context.fillRect(0, height * .91, width, height * .09);
}

function drawDemoPerson(context, centerX, height, scale, time, shirt) {
  const headY = height * (.35 + .008 * Math.sin(time * 1.5));
  const headR = height * .105 * scale;
  context.save();
  context.shadowColor = 'rgba(10,8,20,.22)';
  context.shadowBlur = 25;
  context.fillStyle = '#302b35';
  context.beginPath();
  context.ellipse(centerX, headY, headR * 1.02, headR * 1.25, .05, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#d29e8f';
  context.beginPath();
  context.ellipse(centerX, headY + headR * .08, headR * .82, headR, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = '#312b37';
  context.beginPath();
  context.ellipse(centerX, headY - headR * .55, headR * .9, headR * .55, -.12, Math.PI, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;
  context.fillStyle = shirt;
  context.beginPath();
  context.moveTo(centerX - headR * 1.25, height * .97);
  context.quadraticCurveTo(centerX - headR * 1.45, height * .62, centerX, height * .62);
  context.quadraticCurveTo(centerX + headR * 1.45, height * .62, centerX + headR * 1.25, height * .97);
  context.closePath(); context.fill();
  context.restore();
}

function makeDemoHands(now, width, height) {
  const t = (now - state.demoStartedAt) / 1000;
  const pose = Math.floor(t / 4) % 4;
  const hands = [];
  const centers = [width * .28, width * .70];
  centers.forEach((cx, personIndex) => {
    const cy = height * (.62 + .012 * Math.sin(t * 2 + personIndex));
    const points = Array.from({ length: 21 }, () => ({ x: cx / width, y: cy / height, z: 0 }));
    const fingerExtended = pose === 0 ? [true,true,true,true] : pose === 1 ? [false,false,false,false] : pose === 2 ? [true,true,false,false] : [true,false,false,true];
    points[0] = { x: cx / width, y: cy / height, z: 0 };
    const roots = [5,9,13,17];
    const offsets = [-.065,-.022,.022,.064];
    const lengths = [.18,.21,.195,.16];
    roots.forEach((root, f) => {
      const rootX = cx + offsets[f] * height;
      const rootY = cy - height * .025;
      const up = fingerExtended[f];
      const tipY = rootY - height * (up ? lengths[f] : .025);
      const bendY = up ? tipY + height * .065 : rootY + height * .045;
      const xs = [rootX, rootX + offsets[f] * height * .12, rootX + offsets[f] * height * .18, rootX + offsets[f] * height * .22];
      const ys = [rootY, up ? bendY : rootY + height * .025, up ? tipY + height * .025 : rootY + height * .09, tipY];
      for (let k = 0; k < 4; k++) points[root+k] = { x: xs[k] / width, y: ys[k] / height, z: 0 };
    });
    const thumbDirection = personIndex === 0 ? -1 : 1;
    const thumb = [
      [cx + thumbDirection * height * .035, cy - height * .025],
      [cx + thumbDirection * height * .075, cy - height * .055],
      [cx + thumbDirection * height * .105, cy - height * .075],
      [cx + thumbDirection * height * .115, cy - height * (pose === 2 ? .18 : .10)]
    ];
    [1,2,3,4].forEach((id, i) => points[id] = { x: thumb[i][0]/width, y: thumb[i][1]/height, z: 0 });
    const gesture = ['open palm','fist','peace','rock sign'][pose];
    hands.push({ landmarks: points, handedness: personIndex ? 'Right' : 'Left', gesture });
  });
  return hands;
}

function demoGestures(now) {
  const elapsed = Math.max(0, now - state.demoStartedAt);
  const phase = Math.floor(elapsed / 4000) % 4;
  return [['open palm'], ['pinch'], ['thumbs up'], ['rock sign']][phase] || ['open palm'];
}

function classifyGesture(points) {
  if (!points || points.length < 21) return 'unknown';
  const extended = FINGER_TIPS.map((tip, i) => points[tip].y < points[FINGER_PIPS[i]].y - .018);
  const thumbExtended = Math.hypot(points[4].x - points[2].x, points[4].y - points[2].y) > .055;
  const pinch = Math.hypot(points[4].x - points[8].x, points[4].y - points[8].y) < .075;
  const count = extended.filter(Boolean).length;
  if (pinch && count <= 2) return 'pinch';
  if (thumbExtended && points[4].y < points[3].y - .045 && count <= 1) return 'thumbs up';
  if (extended.every(Boolean)) return 'open palm';
  if (extended[0] && extended[1] && !extended[2] && !extended[3]) return 'peace';
  if (extended[0] && !extended[1] && !extended[2] && extended[3]) return 'rock sign';
  if (!extended.some(Boolean) && !thumbExtended) return 'fist';
  return 'unknown';
}

function updateAutoEffect(now, gestures, isDemo) {
  if (state.mode !== 'auto') return;
  let next = null;
  const normalized = (Array.isArray(gestures) ? gestures : []).map((gesture) => String(gesture).toLowerCase());
  if (normalized.includes('pinch') || (normalized.filter((gesture) => gesture === 'love pose').length >= 2)) next = 'love';
  else if (normalized.includes('thumbs up')) next = 'fireworks';
  else if (normalized.includes('rock sign')) next = 'laser';
  else if (normalized.includes('open palm')) next = 'rain';
  else if (normalized.includes('peace')) next = 'fireworks';

  if (next) {
    const key = `${next}:${normalized.slice().sort().join(',')}`;
    if (key !== state.lastGestureKey) {
      state.lastGestureKey = key;
      state.effect = next;
      state.lastGestureAt = now;
      state.effectUntil = now + (isDemo ? 4000 : 2600);
      if (next === 'fireworks') spawnFirework(els.outputCanvas.width * (.28 + Math.random() * .45), els.outputCanvas.height * .22);
      updateHudLabels();
      if (next === 'laser') requestSegmenter();
    } else {
      state.effectUntil = Math.max(state.effectUntil, now + (isDemo ? 4000 : 2600));
    }
  } else if (now > state.effectUntil && now - state.lastGestureAt > 300) {
    state.effect = 'none';
    state.lastGestureKey = '';
    updateHudLabels();
  }
}

function drawHandSkeleton(context, points, width, height) {
  const xy = (id) => ({ x: (state.mirrored ? 1 - points[id].x : points[id].x) * width, y: points[id].y * height });
  context.save();
  context.lineWidth = Math.max(1.4, width / 600);
  context.strokeStyle = 'rgba(103,255,139,.92)';
  context.shadowColor = 'rgba(68,255,126,.7)';
  context.shadowBlur = 5;
  HAND_CONNECTIONS.forEach(([a,b]) => {
    const p1 = xy(a), p2 = xy(b);
    context.beginPath(); context.moveTo(p1.x, p1.y); context.lineTo(p2.x, p2.y); context.stroke();
  });
  context.shadowBlur = 0;
  points.forEach((_, id) => {
    const p = xy(id);
    context.beginPath(); context.arc(p.x, p.y, id === 0 ? 3 : 2.1, 0, Math.PI * 2);
    context.fillStyle = id === 8 || id === 4 ? '#d9ffe2' : '#7eff9b'; context.fill();
  });
  context.restore();
}

function drawGestureLabels(context, width, height) {
  if (!state.hands.length) return;
  context.save();
  context.font = `600 ${Math.max(10, width / 95)}px DM Sans, sans-serif`;
  state.hands.forEach((hand) => {
    if (!hand.gesture || hand.gesture === 'unknown') return;
    const wrist = hand.landmarks[0];
    const x = (state.mirrored ? 1 - wrist.x : wrist.x) * width;
    const y = wrist.y * height - 16;
    const label = hand.gesture.toUpperCase();
    const textWidth = context.measureText(label).width;
    context.fillStyle = 'rgba(9,26,17,.66)';
    context.fillRect(x - 4, y - 12, textWidth + 8, 17);
    context.fillStyle = '#72ff92';
    context.fillText(label, x, y);
  });
  context.restore();
}

function drawModeEffects(context, width, height, now, dt) {
  const mode = state.effect;
  if (mode === 'rain') drawRain(context, width, height, now, dt);
  if (mode === 'love') drawLove(context, width, height, now, dt);
  if (mode === 'fireworks') drawFireworks(context, width, height, now, dt);
  if (mode === 'laser') { drawLaser(context, width, height, now, dt); drawBodyOutline(context, width, height); }
  if (state.mode === 'auto' && mode !== 'none') {
    context.save(); context.fillStyle = 'rgba(7,8,18,.08)'; context.fillRect(0,0,width,height); context.restore();
  }
}

function drawRain(context, width, height, now, dt) {
  context.save();
  context.fillStyle = 'rgba(22,35,54,.25)'; context.fillRect(0,0,width,height);
  if (state.particlePool.length < 150) {
    for (let i = 0; i < 3; i++) state.particlePool.push({ x: Math.random()*width, y: Math.random()*height, speed: 430+Math.random()*450, len: 12+Math.random()*20, alpha: .25+Math.random()*.5, mode: 'rain' });
  }
  context.lineWidth = Math.max(1, width/900);
  state.particlePool = state.particlePool.filter((p) => p.mode === 'rain');
  state.particlePool.forEach((p) => {
    p.y += p.speed * dt; p.x -= 45 * dt;
    if (p.y > height + 30) { p.y = -30; p.x = Math.random()*width; }
    context.strokeStyle = `rgba(218,230,255,${p.alpha})`;
    context.beginPath(); context.moveTo(p.x,p.y); context.lineTo(p.x-5,p.y+p.len); context.stroke();
  });
  context.restore();
}

function drawLove(context, width, height, now, dt) {
  context.save();
  if (now - state.lastLoveAt > 210) {
    state.lastLoveAt = now;
    if (state.hands.length) {
      state.hands.forEach((hand) => {
        const center = hand.landmarks[8];
        const x = (state.mirrored ? 1-center.x : center.x) * width;
        const y = center.y * height;
        for (let i = 0; i < 2; i++) addHeart(x+(Math.random()-.5)*65,y+(Math.random()-.5)*35,width);
      });
    } else {
      addHeart(width*(.2+Math.random()*.6),height*(.75+Math.random()*.15),width);
    }
  }
  state.particlePool = state.particlePool.filter((p) => p.mode === 'heart');
  state.particlePool.forEach((p) => {
    p.x += p.vx*dt; p.y -= p.speed*dt; p.rotation += p.spin*dt; p.life -= dt;
    const alpha = Math.max(0, Math.min(1, p.life/p.maxLife));
    drawGlossyHeart(context,p.x,p.y,p.size,p.rotation,alpha,p.hue);
  });
  state.particlePool = state.particlePool.filter((p) => p.life > 0);
  context.restore();
}
function addHeart(x,y,width) {
  const size = width*(.018+Math.random()*.025);
  state.particlePool.push({ mode:'heart', x,y, size, vx:(Math.random()-.5)*48, speed:65+Math.random()*100, rotation:(Math.random()-.5)*.4, spin:(Math.random()-.5)*1.2, life:3.2+Math.random()*1.6, maxLife:4.8, hue:Math.random()>.5?'#ff3f74':'#ff76b3' });
  if (state.particlePool.filter((p)=>p.mode==='heart').length > 65) {
    const index = state.particlePool.findIndex((p)=>p.mode==='heart'); if(index>=0) state.particlePool.splice(index,1);
  }
}
function drawGlossyHeart(context,x,y,size,rotation,alpha,hue) {
  context.save(); context.translate(x,y); context.rotate(rotation); context.globalAlpha=alpha;
  const s=size;
  context.beginPath(); context.moveTo(0,s*.34); context.bezierCurveTo(-s*1.15,-s*.35,-s*.65,-s*1.05,0,-s*.45); context.bezierCurveTo(s*.65,-s*1.05,s*1.15,-s*.35,0,s*.34); context.closePath();
  const g=context.createLinearGradient(-s,-s,s,s); g.addColorStop(0,'#ffb0d0'); g.addColorStop(.25,hue); g.addColorStop(.7,'#c90043'); g.addColorStop(1,'#72002d');
  context.fillStyle=g; context.shadowColor=hue; context.shadowBlur=s*.32; context.fill();
  context.shadowBlur=0; context.beginPath(); context.ellipse(-s*.28,-s*.43,s*.15,s*.075,-.5,0,Math.PI*2); context.fillStyle='rgba(255,255,255,.66)'; context.fill();
  context.restore();
}

function spawnFirework(x,y) {
  const colors=['#ffd77e','#ff79ae','#80e5ff','#d8a8ff','#a1f2d9'];
  const color=colors[Math.floor(Math.random()*colors.length)];
  const count=42+Math.floor(Math.random()*25);
  for(let i=0;i<count;i++){
    const angle=(Math.PI*2*i)/count, speed=65+Math.random()*150;
    state.fireworks.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:1.1+Math.random()*.65,maxLife:1.8,size:1+Math.random()*2,color});
  }
}
function drawFireworks(context,width,height,now,dt){
  if(now-state.lastFireworkAt>900){state.lastFireworkAt=now;spawnFirework(width*(.12+Math.random()*.76),height*(.12+Math.random()*.42));}
  context.save(); context.fillStyle='rgba(14,12,30,.13)'; context.fillRect(0,0,width,height);
  state.fireworks.forEach((p)=>{p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=45*dt;p.life-=dt;const a=Math.max(0,p.life/p.maxLife);context.globalAlpha=a;context.fillStyle=p.color;context.shadowColor=p.color;context.shadowBlur=12;context.beginPath();context.arc(p.x,p.y,p.size,0,Math.PI*2);context.fill();});
  context.globalAlpha=1;context.shadowBlur=0;state.fireworks=state.fireworks.filter((p)=>p.life>0);context.restore();
}

function drawLaser(context,width,height,now,dt){
  context.save();
  context.fillStyle='rgba(14,9,31,.18)';context.fillRect(0,0,width,height);
  const colors=['#65eaff','#ff64c7','#a98aff','#76f6d4','#ffe17c'];
  for(let i=0;i<8;i++){
    const phase=now*.00035+i*1.7;
    const x1=width*(.5+.65*Math.sin(phase));
    const y1=height*(.5+.65*Math.cos(phase*.83));
    const x2=width*(.5+.65*Math.sin(phase+1.7));
    const y2=height*(.5+.65*Math.cos(phase*.83+2.4));
    const color=colors[i%colors.length];
    context.strokeStyle=color;context.lineWidth=i%3===0?2.3:1.1;context.globalAlpha=.28+.25*(.5+.5*Math.sin(now*.002+i));context.shadowColor=color;context.shadowBlur=14;
    context.beginPath();context.moveTo(x1,y1);context.lineTo(x2,y2);context.stroke();
  }
  context.globalAlpha=1;context.shadowBlur=0;
  // Soft neon trace around each tracked hand keeps the gesture itself visually prominent.
  state.hands.forEach((hand)=>{
    const wrist=hand.landmarks[0], tip=hand.landmarks[8];
    const x=(state.mirrored?1-wrist.x:wrist.x)*width, y=wrist.y*height;
    const tx=(state.mirrored?1-tip.x:tip.x)*width, ty=tip.y*height;
    const grad=context.createLinearGradient(x,y,tx,ty);grad.addColorStop(0,'#ff66c7');grad.addColorStop(1,'#61ecff');
    context.strokeStyle=grad;context.lineWidth=Math.max(3,width/260);context.shadowColor='#ff65d2';context.shadowBlur=18;
    context.beginPath();context.moveTo(x,y);context.lineTo(tx,ty);context.stroke();
  });
  context.restore();
}


function cacheSegmentationMask(mask) {
  const data = mask.getAsUint8Array();
  const raw = document.createElement('canvas');
  raw.width = mask.width; raw.height = mask.height;
  const rawCtx = raw.getContext('2d');
  const image = rawCtx.createImageData(mask.width, mask.height);
  const length = Math.min(data.length, mask.width * mask.height);
  for (let i = 0; i < length; i++) {
    const index = i * 4;
    image.data[index] = 255; image.data[index + 1] = 255; image.data[index + 2] = 255;
    image.data[index + 3] = data[i] > 0 ? 255 : 0;
  }
  rawCtx.putImageData(image, 0, 0);
  state.segmentationMask = { width: mask.width, height: mask.height, canvas: raw };
}

function drawBodyOutline(context, width, height) {
  const mask = state.segmentationMask;
  if (!mask?.canvas) return;
  if (!state.outlineCanvases) {
    state.outlineCanvases = {
      source: document.createElement('canvas'),
      dilated: document.createElement('canvas'),
      tint: document.createElement('canvas')
    };
  }
  const canvases = state.outlineCanvases;
  for (const canvas of Object.values(canvases)) {
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  }
  const sourceCtx = canvases.source.getContext('2d');
  const dilatedCtx = canvases.dilated.getContext('2d');
  const tintCtx = canvases.tint.getContext('2d');
  sourceCtx.clearRect(0, 0, width, height);
  if (state.mirrored) { sourceCtx.save(); sourceCtx.translate(width, 0); sourceCtx.scale(-1, 1); sourceCtx.drawImage(mask.canvas, 0, 0, width, height); sourceCtx.restore(); }
  else sourceCtx.drawImage(mask.canvas, 0, 0, width, height);

  const radius = Math.max(2, Math.round(width / 360));
  dilatedCtx.clearRect(0, 0, width, height);
  dilatedCtx.globalCompositeOperation = 'source-over';
  for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
    dilatedCtx.drawImage(canvases.source, Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  dilatedCtx.globalCompositeOperation = 'destination-out';
  dilatedCtx.drawImage(canvases.source, 0, 0);
  dilatedCtx.globalCompositeOperation = 'source-over';

  tintCtx.clearRect(0, 0, width, height);
  tintCtx.fillStyle = '#ff65c7'; tintCtx.fillRect(0, 0, width, height);
  tintCtx.globalCompositeOperation = 'destination-in'; tintCtx.drawImage(canvases.dilated, 0, 0);
  tintCtx.globalCompositeOperation = 'source-over';

  context.save();
  context.globalCompositeOperation = 'screen';
  context.globalAlpha = .72;
  context.filter = `blur(${Math.max(7, width / 95)}px)`;
  context.drawImage(canvases.tint, 0, 0);
  context.filter = 'none';
  context.globalAlpha = .9;
  context.drawImage(canvases.tint, 0, 0);
  context.restore();
}

function drawMaskPreview(now){
  if(!state.running) return;
  const w=140,h=84;
  maskCtx.fillStyle='#05060b';maskCtx.fillRect(0,0,w,h);
  // A compact live tracking map, not a second camera recording.
  const people=Math.min(2,Math.max(1,Math.ceil(state.hands.length/2)));
  for(let i=0;i<people;i++){
    const cx=people===1?w/2:(i===0?w*.34:w*.70);
    const bob=Math.sin(now*.002+i)*1.5;
    maskCtx.fillStyle='#f5f5f8';
    maskCtx.beginPath();maskCtx.arc(cx,27+bob,9,0,Math.PI*2);maskCtx.fill();
    maskCtx.beginPath();maskCtx.moveTo(cx-20,80);maskCtx.quadraticCurveTo(cx-19,47+bob,cx,48+bob);maskCtx.quadraticCurveTo(cx+19,47+bob,cx+20,80);maskCtx.closePath();maskCtx.fill();
  }
  if(state.hands.length){
    maskCtx.strokeStyle='rgba(112,255,156,.9)';maskCtx.lineWidth=1;
    state.hands.forEach((hand)=>{const p=hand.landmarks[8];const x=(state.mirrored?1-p.x:p.x)*w,y=p.y*h;maskCtx.beginPath();maskCtx.arc(x,y,3,0,Math.PI*2);maskCtx.stroke();});
  }
}

function updateHud(now){
  if(now-state.lastHudAt<120)return;
  state.lastHudAt=now;
  els.fps.textContent=`FPS ${Math.round(state.fps)}`;
  els.hands.textContent=`HANDS ${state.hands.length}`;
  els.tags.replaceChildren();
  const unique=[...new Set(state.gestures)].filter((g)=>g&&g!=='unknown');
  unique.slice(0,4).forEach((gesture)=>{const tag=document.createElement('span');tag.className='gesture-tag';tag.textContent=`${gesture.toUpperCase()} `;els.tags.append(tag);});
  updateHudLabels();
}

function showToast(message){
  let toast=document.querySelector('.toast');
  if(!toast){toast=document.createElement('div');toast.className='toast';document.body.append(toast);}
  toast.textContent=message;toast.classList.add('visible');
  window.clearTimeout(showToast.timer);showToast.timer=window.setTimeout(()=>toast.classList.remove('visible'),4200);
}

function saveSnapshot(){
  try{
    const link=document.createElement('a');link.download=`love-cam-${new Date().toISOString().replace(/[:.]/g,'-')}.png`;link.href=els.outputCanvas.toDataURL('image/png');link.click();
  }catch(error){showToast('Foto tidak dapat disimpan. Coba browser lain atau periksa izin unduhan.');console.error(error);}
}

els.start.addEventListener('click', startCamera);
els.retry.addEventListener('click', startCamera);
els.demo.addEventListener('click', startDemo);
els.stop.addEventListener('click', stopCamera);
els.snapshot.addEventListener('click', saveSnapshot);
document.querySelectorAll('.mode-button').forEach((button)=>button.addEventListener('click',()=>setMode(button.dataset.mode,true)));
els.skeleton.addEventListener('change',()=>{state.showSkeleton=els.skeleton.checked;});
els.labels.addEventListener('change',()=>{state.showLabels=els.labels.checked;});
els.mirror.addEventListener('change',()=>{state.mirrored=els.mirror.checked;});
window.addEventListener('keydown',(event)=>{
  if(event.key==='Escape'&&state.running)stopCamera();
  const keyMap={'1':'rain','2':'love','3':'fireworks','4':'laser'};
  if(keyMap[event.key]&&!event.repeat)setMode(keyMap[event.key],true);
  if(event.key.toLowerCase()==='a'&&!event.repeat)setMode('auto',true);
});
window.addEventListener('pagehide',()=>{stopMediaOnly();if(state.landmarker){try{state.landmarker.close();}catch{}}if(state.segmenter){try{state.segmenter.close();}catch{}}});

// Exposed for the local automated smoke test; it does not affect normal use.
window.__LOVE_CAM_TEST__={classifyGesture, setMode, getState:()=>({running:state.running,demo:state.demo,mode:state.mode,effect:state.effect,hands:state.hands.length})};

// Initialize a stable blank canvas so the first frame never flashes white.
resizeCanvas(1280,720);
ctx.fillStyle='#101324';ctx.fillRect(0,0,els.outputCanvas.width,els.outputCanvas.height);
