// Widget "đang phát" trên csTimer: nằm dưới dòng scramble, căn giữa theo số timer,
// luôn tránh các panel cố định ở bên phải (dashboard). Không chặn chuột/phím.
(function () {
  "use strict";
  if (window.__csTimerNowPlaying) return;
  window.__csTimerNowPlaying = true;

  const DEFAULTS = { enabled: true, showBars: true, opacity: 0.72, offsetY: 0, reservedRight: 360 };
  const BRIDGE_STALE_MS = 3000;
  const API_STALE_MS = 12000;
  const POLL_MS = 3000;
  const MAX_W = 420;
  const MIN_W = 200;

  let settings = { ...DEFAULTS };
  let bridgeNow = null;
  let bridgeTs = 0;
  let apiNow = null;
  let apiTs = 0;
  let connected = false;
  let shown = false;
  let hideTimer = null;
  let layoutQueued = false;

  const CSS = `
    *{box-sizing:border-box}
    .card{
      /* kính mờ, cùng kiểu với bảng HUD: lớp sáng gradient + nền tối mỏng + làm nhoè phía sau */
      background:
        linear-gradient(145deg,rgba(255,255,255,.13) 0%,rgba(255,255,255,.04) 45%,rgba(255,255,255,.07) 100%),
        color-mix(in srgb,var(--hud-bg,#0B0D10) calc(var(--op,.72) * 50%),transparent);
      -webkit-backdrop-filter:blur(var(--hud-blur,22px)) saturate(170%) brightness(.9);backdrop-filter:blur(var(--hud-blur,22px)) saturate(170%) brightness(.9);
      border:1px solid rgba(255,255,255,.22);border-radius:var(--hud-radius,16px);padding:10px 12px 9px;color:var(--hud-text,#F3F6FA);
      font:13px/1.3 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif;font-family:var(--hud-font,"Segoe UI",system-ui,sans-serif);
      box-shadow:0 12px 36px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.28),inset 0 -1px 0 rgba(255,255,255,.05);
      text-shadow:0 1px 3px var(--hud-shadow,rgba(0,0,0,.7));
      opacity:0;transform:translateY(-4px);transition:opacity .22s ease,transform .22s ease}
    .card.on{opacity:1;transform:none}
    .row{display:flex;align-items:flex-start;gap:10px}
    .note{flex:none;width:22px;height:22px;margin-top:1px;color:var(--hud-text,#F3F6FA)}
    .ctl{display:none;flex:none;gap:4px;pointer-events:auto}
    .ctl button{width:28px;height:28px;padding:0;display:flex;align-items:center;justify-content:center;cursor:pointer;
      border-radius:50%;border:1px solid color-mix(in srgb,var(--hud-text,#fff) 22%,transparent);
      background:color-mix(in srgb,var(--hud-text,#fff) 9%,transparent);color:var(--hud-text,#fff)}
    .ctl button:hover{background:color-mix(in srgb,var(--hud-text,#fff) 24%,transparent)}
    .ctl svg{width:14px;height:14px;fill:currentColor}
    .card.paused .note{opacity:.6}
    .note{transform:scale(calc(1 + var(--bass,0) * .18))}
    .txt{min-width:0;flex:1}
    .title{font-size:14px;font-weight:600;line-height:1.3;color:var(--hud-text,#F3F6FA);overflow-wrap:anywhere;
      display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
    .artist{margin-top:2px;font-size:12px;color:color-mix(in srgb,var(--hud-text,#F3F6FA) 82%,transparent);overflow-wrap:anywhere;
      display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    canvas{display:block;width:100%;height:28px;margin-top:8px;filter:drop-shadow(0 1px 2px var(--hud-shadow,rgba(0,0,0,.65)))}
  `;

  const host = document.createElement("div");
  host.id = "cst-np-host";
  host.style.cssText =
    "position:fixed;left:0;top:0;width:0;z-index:2147483000;pointer-events:none;display:none;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>${CSS}</style>
    <div class="card" id="card">
      <div class="row">
        <svg class="note" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
          <ellipse cx="7" cy="18.2" rx="3.3" ry="2.5" transform="rotate(-20 7 18.2)"/>
          <ellipse cx="17" cy="16.2" rx="3.3" ry="2.5" transform="rotate(-20 17 16.2)"/>
          <rect x="8.9" y="6.4" width="1.7" height="11.8"/>
          <rect x="18.9" y="4.4" width="1.7" height="11.8"/>
          <path d="M8.9 6.4 L20.6 4 V7.6 L8.9 10 Z"/>
        </svg>
        <div class="txt"><div class="title" id="title"></div><div class="artist" id="artist"></div></div>
        <div class="ctl" id="ctl">
          <button type="button" tabindex="-1" data-cmd="prev" title="Bài trước"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg></button>
          <button type="button" tabindex="-1" data-cmd="toggle" title="Phát / tạm dừng"><svg viewBox="0 0 24 24"><path id="pp" d=""/></svg></button>
          <button type="button" tabindex="-1" data-cmd="next" title="Bài sau"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5l11 7-11 7z"/></svg></button>
        </div>
      </div>
      <canvas id="bars"></canvas>
    </div>`;
  const card = root.getElementById("card");
  const titleEl = root.getElementById("title");
  const artistEl = root.getElementById("artist");
  const canvas = root.getElementById("bars");
  const ctl = root.getElementById("ctl");
  const pp = root.getElementById("pp");
  let rhythmPort = null;
  // Không để cú bấm lọt xuống csTimer, và không giữ focus (Space vẫn là start timer)
  for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "click"]) {
    ctl.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "mousedown") e.preventDefault();
      if (type !== "click") return;
      const btn = e.target.closest("button");
      if (!btn || !rhythmPort) return;
      try { rhythmPort.postMessage({ cmd: btn.dataset.cmd }); } catch (_) {}
    });
  }

  // ---------------------------------------------------------------------------
  // Thanh nhịp: chỉ vẽ theo âm thanh thật từ beat_bridge.py. Không có dữ liệu thì xẹp rồi ẩn.
  // ---------------------------------------------------------------------------
  const bars = (function () {
    const BAR_W = 4, GAP = 5, SEG_H = 3, SEG_GAP = 2, H = 28;
    const S = Math.floor((H + SEG_GAP) / (SEG_H + SEG_GAP));
    const ctx = canvas.getContext("2d");
    let n = 0, lv = [], pk = [], vel = [];
    let raf = 0, last = 0, playing = false, cssW = 0, dpr = 1;
    // 32 dải 0..1 từ bridge. Quá 0,7s không có dữ liệu coi như mất kết nối.
    let realL = null, realTs = 0;
    const realFresh = () => !!(realL && performance.now() - realTs < 700);

    function resize() {
      const w = Math.floor(canvas.getBoundingClientRect().width);
      if (w <= 0) return;
      cssW = w;
      dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(H * dpr);
      n = Math.max(8, Math.floor((cssW + GAP) / (BAR_W + GAP)));
      lv = Array.from({ length: n }, (_, i) => (lv[i] !== undefined ? lv[i] : 0.06));
      pk = Array.from({ length: n }, (_, i) => (pk[i] !== undefined ? pk[i] : 0.06));
      vel = Array.from({ length: n }, (_, i) => vel[i] || 0);
      paint();
    }

    function paint() {
      if (!cssW) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const bw = Math.max(1, Math.round(BAR_W * dpr));
      const pitch = bw + Math.max(1, Math.round(GAP * dpr));
      const count = Math.min(n, Math.floor((canvas.width + pitch - bw) / pitch));
      const x0 = Math.floor((canvas.width - (count * pitch - (pitch - bw))) / 2);
      const px = (v) => Math.round(v * dpr);
      for (let i = 0; i < count; i++) {
        const x = x0 + i * pitch;
        // một khối liền từ đáy lên, không chia đốt, không có chấm đỉnh bay rời
        const h = Math.max(px(3), Math.min(canvas.height, px(lv[i] * H)));
        ctx.fillStyle = document.documentElement.style.getPropertyValue("--hud-text") || "#fff";
        ctx.fillRect(x, canvas.height - h, bw, h);
      }
    }

    function step(dt) {
      const live = playing && realFresh();
      for (let i = 0; i < n; i++) {
        let target = 0.05;
        if (live) {
          const pos = (n > 1 ? i / (n - 1) : 0) * (realL.length - 1);
          const i0 = Math.floor(pos);
          const i1 = Math.min(realL.length - 1, i0 + 1);
          const v = realL[i0] * (1 - (pos - i0)) + realL[i1] * (pos - i0);
          target = Math.min(1, Math.max(0.05, v));
        }
        const k = Math.min(1, dt * (target > lv[i] ? 30 : 9));
        lv[i] += (target - lv[i]) * k;
        if (lv[i] >= pk[i]) { pk[i] = lv[i]; vel[i] = 0; }
        else { vel[i] += dt * 1.4; pk[i] = Math.max(lv[i], pk[i] - vel[i] * dt); }
      }
    }

    function settled() {
      for (let i = 0; i < n; i++) if (lv[i] > 0.1 || pk[i] > 0.1) return false;
      return true;
    }

    function frame(ts) {
      raf = requestAnimationFrame(frame);
      if (ts - last < 38) return; // ~25 khung hình/giây là đủ, nhẹ cho csTimer
      const dt = Math.min(0.1, (ts - last) / 1000 || 0.04);
      last = ts;
      step(dt);
      paint();
      if (!(playing && realFresh()) && settled()) {
        cancelAnimationFrame(raf); raf = 0;
        updateVisibility();
      }
    }

    // Ẩn canvas khi tắt trong cài đặt, hoặc mất bridge và cột đã xẹp xong.
    function updateVisibility() {
      const on = settings.showBars && (realFresh() || !!raf);
      canvas.style.display = on ? "block" : "none";
    }

    return {
      resize,
      updateVisibility,
      stop() { if (raf) cancelAnimationFrame(raf); raf = 0; },
      feed(l) {
        if (!shown) return;
        realL = l;
        realTs = performance.now();
        updateVisibility();
        if (playing && !raf && l.some((v) => v > 0)) { last = 0; raf = requestAnimationFrame(frame); }
      },
      setPlaying(p) {
        playing = p;
        if (!raf && !settled()) { last = 0; raf = requestAnimationFrame(frame); } // xẹp xuống
        else if (!raf) paint();
      },
      get running() { return !!raf; }
    };
  })();

  new ResizeObserver(() => bars.resize()).observe(canvas); // kéo/đổi kích thước là vẽ lại nét

  // ---------------------------------------------------------------------------
  // Vị trí: dưới dòng scramble, căn giữa theo số timer, không bao giờ đè panel bên phải
  // ---------------------------------------------------------------------------
  function findRightBound(top, bandH, vw) {
    let minLeft = Infinity;
    const consider = (el) => {
      if (el === host || !(el instanceof HTMLElement)) return;
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "absolute") return;
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40 || r.width > vw * 0.5) return;
      if (r.left < vw * 0.4) return;                    // chỉ quan tâm vật ở nửa phải
      if (r.bottom < top || r.top > top + bandH) return; // không nằm trong dải của widget
      minLeft = Math.min(minLeft, r.left);
    };
    for (const el of document.body.children) {
      consider(el);
      for (const c of el.children) consider(c);
    }
    return Number.isFinite(minLeft) ? minLeft - 12 : vw - settings.reservedRight;
  }

  function layout() {
    layoutQueued = false;
    if (!shown) return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const lcd = document.getElementById("lcd");
    const scr = document.getElementById("scrambleDiv");
    const lr = lcd ? lcd.getBoundingClientRect() : null;
    const cx = lr && lr.width > 0 ? lr.left + lr.width / 2 : vw / 2;
    const top = Math.max(0, (scr ? scr.getBoundingClientRect().bottom : 64) + 8 + settings.offsetY);

    let leftEdge = 0;
    const lb = document.getElementById("leftbar");
    if (lb) {
      const r = lb.getBoundingClientRect();
      if (r.width > 0 && r.right < vw / 2) leftEdge = r.right;
    }
    const rightEdge = findRightBound(top, 170, vw);

    const w = Math.round(Math.max(
      MIN_W,
      Math.min(MAX_W, rightEdge - leftEdge - 16, 2 * (cx - leftEdge - 8), 2 * (rightEdge - cx - 8))
    ));
    let left = cx - w / 2;
    left = Math.min(left, rightEdge - w);
    left = Math.max(left, leftEdge + 8);

    host.style.left = Math.round(left) + "px";
    host.style.top = Math.round(top) + "px";
    host.style.width = w + "px";
  }

  function scheduleLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    requestAnimationFrame(layout);
  }

  // ---------------------------------------------------------------------------
  // Trạng thái và hiển thị
  // ---------------------------------------------------------------------------
  function currentState() {
    const now = Date.now();
    if (bridgeNow && now - bridgeTs < BRIDGE_STALE_MS) return bridgeNow; // nhanh nhất, ưu tiên
    if (apiNow && apiNow.state === "ok" && apiNow.title && now - apiTs < API_STALE_MS) return apiNow;
    return null;
  }

  function show() {
    clearTimeout(hideTimer);
    if (!shown) {
      shown = true;
      host.style.display = "";
      layout();
      bars.resize();
      requestAnimationFrame(() => card.classList.add("on"));
    }
  }

  function hide() {
    if (!shown) return;
    shown = false;
    card.classList.remove("on");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (shown) return;
      host.style.display = "none";
      bars.stop();
    }, 260);
  }

  function render() {
    if (!host.isConnected && document.body) document.body.appendChild(host);
    const s = settings.enabled ? currentState() : null;
    if (!s) { hide(); return; }
    show();

    if (titleEl.textContent !== s.title) titleEl.textContent = s.title;
    const artist = s.artist || "";
    if (artistEl.textContent !== artist) artistEl.textContent = artist;
    artistEl.style.display = artist ? "" : "none";

    card.classList.toggle("paused", !s.playing);
    // nút điều khiển chỉ hiện khi nhạc đến từ bridge (Spotify API không điều khiển được ở đây)
    ctl.style.display = s === bridgeNow ? "flex" : "none";
    pp.setAttribute("d", s.playing ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M7 4l13 8-13 8z");
    bars.setPlaying(!!s.playing);
    bars.updateVisibility();
    if (!s.playing) card.style.setProperty("--bass", "0");
    scheduleLayout();
  }

  function sanitize(raw) {
    const s = Object.assign({}, DEFAULTS, raw || {});
    const num = (v, d, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    return {
      enabled: !!s.enabled,
      showBars: !!s.showBars,
      opacity: num(s.opacity, DEFAULTS.opacity, 0.2, 1),
      offsetY: num(s.offsetY, 0, -60, 200),
      reservedRight: num(s.reservedRight, DEFAULTS.reservedRight, 0, 900)
    };
  }

  function applySettings() {
    card.style.setProperty("--op", String(settings.opacity));
    bars.updateVisibility();
    scheduleLayout();
  }

  // ---------------------------------------------------------------------------
  // Nguồn dữ liệu
  // ---------------------------------------------------------------------------
  let polling = false;
  async function pollApi() {
    if (polling || !connected || !settings.enabled || document.hidden) return;
    polling = true;
    try {
      const r = await chrome.runtime.sendMessage({ type: "SP_POLL" });
      if (r && (r.state === "ok" || r.state === "idle")) { apiNow = r; apiTs = Date.now(); }
    } catch (_) {}
    polling = false;
    render();
  }

  try {
    chrome.storage.local.get(["settings", "spConnected"], (r) => {
      settings = sanitize(r.settings);
      connected = !!r.spConnected;
      applySettings();
      render();
      pollApi();
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local") return;
      if (ch.settings) { settings = sanitize(ch.settings.newValue); applySettings(); }
      if (ch.spConnected) {
        connected = !!ch.spConnected.newValue;
        if (!connected) apiNow = null;
        else pollApi();
      }
      render();
    });
  } catch (_) {}

  // Nhận mức nhịp thật từ background (bridge). Mất kết nối thì tự nối lại.
  let hbTimer = 0;
  function connectRhythm() {
    if (!chrome.runtime || !chrome.runtime.id) return;
    let port;
    try { port = chrome.runtime.connect({ name: "cst-rhythm" }); } catch (_) { setTimeout(connectRhythm, 2000); return; }
    rhythmPort = port;
    port.onMessage.addListener((m) => {
      if (!m) return;
      if (m.type === "LV" && Array.isArray(m.bars)) {
        bars.feed(m.bars);
        card.style.setProperty("--bass", String(card.classList.contains("paused") ? 0 : m.bass || 0));
      } else if (m.type === "NOW") {
        bridgeNow = m.now;
        bridgeTs = Date.now();
        render();
      } else if (m.type === "OFF") {
        bridgeNow = null;
        card.style.setProperty("--bass", "0");
        render();
      }
    });
    clearInterval(hbTimer);
    hbTimer = setInterval(() => { try { port.postMessage({ hb: 1 }); } catch (_) {} }, 15000);
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      clearInterval(hbTimer);
      setTimeout(connectRhythm, 800);
    });
  }
  connectRhythm();

  setInterval(pollApi, POLL_MS);
  setInterval(() => { render(); if (shown) layout(); }, 1000); // hết hạn dữ liệu cũ + theo kịp thay đổi bố cục

  window.addEventListener("resize", scheduleLayout);
  window.addEventListener("cst-timer-moved", scheduleLayout);
  const ro = new ResizeObserver(scheduleLayout);
  for (const id of ["lcd", "scrambleDiv", "leftbar"]) {
    const el = document.getElementById(id);
    if (el) ro.observe(el);
  }
  new MutationObserver(scheduleLayout).observe(document.body, { childList: true });
})();
