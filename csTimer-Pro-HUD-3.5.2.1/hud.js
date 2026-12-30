(() => {
  "use strict";

  const STORAGE_KEY = "cst_pro_hud_v2";
  const HIST_LIMIT = 100; // so solve gan nhat hien tren bieu do

  /* ------------------------------------------------------------------ *
   * Date helpers + state
   * ------------------------------------------------------------------ */
  function getDayKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function getWeekKey(d) {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const day = copy.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    copy.setDate(copy.getDate() + diff);
    return getDayKey(copy);
  }

  const DEFAULT_STATE = {
    visible: true,
    strokeEnabled: true,
    pos: { top: 78, right: 16 },
    size: { width: 320, height: 460 },
    design: {
      bg: "#0B0D10",
      alpha: 0.82,
      border: "#262C36",
      accent: "#E2E8F0",
      strokeWidth: 2.5,
      strokeColor: "#0B0D10",
      text: "#F3F6FA",
      blur: 22,
      radius: 16,
      videoOpacity: 1,
      font: "default",
      timerCustom: null, // cỡ + vị trí timer tự chỉnh
      siteFonts: {}, // font cho từng phần của csTimer, rỗng = giữ nguyên
      preset: "monochrome"
    },
    pace: {
      todayKey: getDayKey(new Date()),
      weekKey: getWeekKey(new Date()),
      todayBase: 0, // số solve đã có lúc bấm Reset
      weekBase: 0,
      todayTarget: null,
      weekTarget: null
    },
    chartSeries: { single: true, ao5: true, ao12: true }
  };

  let state = JSON.parse(JSON.stringify(DEFAULT_STATE));
  let lastScramble = "";
  let solverTimer = null;
  let resizeObserver = null;
  let refreshTimer = null;
  let runningTimer = null;

  function rollPacePeriods() {
    const now = new Date();
    const dayKey = getDayKey(now);
    const weekKey = getWeekKey(now);
    let changed = false;
    if (state.pace.todayKey !== dayKey) {
      state.pace.todayKey = dayKey;
      state.pace.todayBase = 0;
      changed = true;
    }
    if (state.pace.weekKey !== weekKey) {
      state.pace.weekKey = weekKey;
      state.pace.weekBase = 0;
      changed = true;
    }
    if (changed) saveState();
  }

  function loadState() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([STORAGE_KEY], (res) => {
          const saved = res && res[STORAGE_KEY];
          if (saved) {
            state = {
              ...DEFAULT_STATE,
              ...saved,
              pos: { ...DEFAULT_STATE.pos, ...(saved.pos || {}) },
              size: { ...DEFAULT_STATE.size, ...(saved.size || {}) },
              design: { ...DEFAULT_STATE.design, ...(saved.design || {}) },
              pace: { ...DEFAULT_STATE.pace, ...(saved.pace || {}) },
              chartSeries: { ...DEFAULT_STATE.chartSeries, ...(saved.chartSeries || {}) }
            };
          }
          rollPacePeriods();
          resolve();
        });
      } catch {
        rollPacePeriods();
        resolve();
      }
    });
  }

  function saveState() {
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: state });
    } catch {}
  }

  // ==== CUBE CORE START ================================================
  /* Facelet layout (Kociemba): U 0-8, R 9-17, F 18-26, D 27-35, L 36-44, B 45-53 */
  const FACES = ["U", "R", "F", "D", "L", "B"];

  function createSolvedCube() {
    const c = new Uint8Array(54);
    for (let f = 0; f < 6; f++) c.fill(f, f * 9, (f + 1) * 9);
    return c;
  }

  function rotateFaceCW(c, face) {
    const o = face * 9;
    const t = [c[o], c[o + 1], c[o + 2], c[o + 3], c[o + 4], c[o + 5], c[o + 6], c[o + 7], c[o + 8]];
    c[o + 0] = t[6]; c[o + 1] = t[3]; c[o + 2] = t[0];
    c[o + 3] = t[7]; c[o + 4] = t[4]; c[o + 5] = t[1];
    c[o + 6] = t[8]; c[o + 7] = t[5]; c[o + 8] = t[2];
  }

  // Moi belt: dest <- src (3 sticker). Quy uoc: xoay CW nhin tu mat do.
  const BELTS = {
    // U: F->L->B->R->F   (da sua: truoc day bi nguoc chieu)
    0: [[36, 37, 38, 18, 19, 20], [45, 46, 47, 36, 37, 38], [9, 10, 11, 45, 46, 47], [18, 19, 20, 9, 10, 11]],
    // R: F->U->B->D->F   (da sua: doan U->B va B->D truoc day bi dao thu tu)
    1: [[2, 5, 8, 20, 23, 26], [45, 48, 51, 8, 5, 2], [35, 32, 29, 45, 48, 51], [26, 23, 20, 35, 32, 29]],
    // F: U->R->D->L->U
    2: [[9, 12, 15, 6, 7, 8], [29, 28, 27, 9, 12, 15], [44, 41, 38, 29, 28, 27], [6, 7, 8, 44, 41, 38]],
    // D: F->R->B->L->F   (da sua: truoc day bi nguoc chieu)
    3: [[15, 16, 17, 24, 25, 26], [51, 52, 53, 15, 16, 17], [42, 43, 44, 51, 52, 53], [24, 25, 26, 42, 43, 44]],
    // L: U->F->D->B->U
    4: [[18, 21, 24, 0, 3, 6], [27, 30, 33, 18, 21, 24], [53, 50, 47, 27, 30, 33], [0, 3, 6, 53, 50, 47]],
    // B: U->L->D->R->U
    5: [[36, 39, 42, 2, 1, 0], [33, 34, 35, 36, 39, 42], [17, 14, 11, 33, 34, 35], [2, 1, 0, 17, 14, 11]]
  };

  function applyMoveCW(c, face) {
    rotateFaceCW(c, face);
    const belts = BELTS[face];
    // doc het gia tri nguon truoc khi ghi
    const vals = belts.map((b) => [c[b[3]], c[b[4]], c[b[5]]]);
    belts.forEach((b, k) => {
      c[b[0]] = vals[k][0];
      c[b[1]] = vals[k][1];
      c[b[2]] = vals[k][2];
    });
  }

  function applyMove(cube, moveStr) {
    const c = cube.slice();
    const face = FACES.indexOf(moveStr[0]);
    if (face < 0) return c;
    const times = moveStr.endsWith("2") ? 2 : moveStr.endsWith("'") ? 3 : 1;
    for (let i = 0; i < times; i++) applyMoveCW(c, face);
    return c;
  }

  function parse3x3Scramble(text) {
    const toks = String(text || "").trim().split(/\s+/).filter(Boolean);
    if (toks.length < 12) return null;
    for (const t of toks) if (!/^[URFDLB][2']?$/.test(t)) return null;
    if (!toks.some((t) => /^[DLB]/.test(t))) return null; // loai 2x2 / puzzle khac
    return toks;
  }

  function applyScrambleTokens(tokens) {
    let c = createSolvedCube();
    for (const t of tokens) c = applyMove(c, t);
    return c;
  }

  /* ---- Exact cross solver: BFS pruning table over 4 edge pieces ------ */
  // 12 edge slot = [stickerA, stickerB]; A cua 4 slot U/D la sticker tren mat U/D
  const EDGE_SLOTS = [
    [5, 10], [7, 19], [3, 37], [1, 46],     // 0-3  UR UF UL UB
    [32, 16], [28, 25], [30, 43], [34, 52], // 4-7  DR DF DL DB
    [23, 12], [21, 41], [50, 39], [48, 14]  // 8-11 FR FL BL BR
  ];
  const CROSS_HOME = { 0: [0, 1, 2, 3], 3: [4, 5, 6, 7] };

  const MOVE_LIST = [];
  for (let f = 0; f < 6; f++) {
    MOVE_LIST.push({ name: FACES[f], face: f, times: 1 });
    MOVE_LIST.push({ name: FACES[f] + "2", face: f, times: 2 });
    MOVE_LIST.push({ name: FACES[f] + "'", face: f, times: 3 });
  }

  let NEXT_P = null;   // NEXT_P[move][p] = p' (p = slot*2 + ori, 0..23)
  const CROSS_TABLES = {};

  function buildMoveTables() {
    if (NEXT_P) return;
    NEXT_P = MOVE_LIST.map((mv) => {
      const u = new Uint8Array(54);
      for (let i = 0; i < 54; i++) u[i] = i;
      for (let k = 0; k < mv.times; k++) applyMoveCW(u, mv.face);
      const out = new Uint8Array(24);
      EDGE_SLOTS.forEach(([a], s) => {
        for (let t = 0; t < 12; t++) {
          const k = u[EDGE_SLOTS[t][0]] === a ? 0 : u[EDGE_SLOTS[t][1]] === a ? 1 : -1;
          if (k < 0) continue;
          out[s * 2] = t * 2 + k;           // ori 0 -> flip = k
          out[s * 2 + 1] = t * 2 + (1 ^ k); // ori 1
          break;
        }
      });
      return out;
    });
  }

  const encodeCross = (p) => ((p[0] * 24 + p[1]) * 24 + p[2]) * 24 + p[3];

  function getCrossTable(face) {
    if (CROSS_TABLES[face]) return CROSS_TABLES[face];
    buildMoveTables();
    const dist = new Int8Array(24 * 24 * 24 * 24).fill(-1);
    const queue = new Int32Array(200000);
    const start = encodeCross(CROSS_HOME[face].map((s) => s * 2));
    let head = 0, tail = 0;
    dist[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      const code = queue[head++];
      const d = dist[code];
      const p0 = (code / 13824) | 0, p1 = ((code / 576) | 0) % 24, p2 = ((code / 24) | 0) % 24, p3 = code % 24;
      for (let m = 0; m < 18; m++) {
        const n = NEXT_P[m];
        const nc = ((n[p0] * 24 + n[p1]) * 24 + n[p2]) * 24 + n[p3];
        if (dist[nc] < 0) {
          dist[nc] = d + 1;
          queue[tail++] = nc;
        }
      }
    }
    CROSS_TABLES[face] = dist;
    return dist;
  }

  function locateCrossPieces(cube, face) {
    const out = [];
    for (const home of CROSS_HOME[face]) {
      const side = Math.floor(EDGE_SLOTS[home][1] / 9);
      let found = -1;
      for (let s = 0; s < 12 && found < 0; s++) {
        const [a, b] = EDGE_SLOTS[s];
        if (cube[a] === face && cube[b] === side) found = s * 2;
        else if (cube[b] === face && cube[a] === side) found = s * 2 + 1;
      }
      if (found < 0) return null;
      out.push(found);
    }
    return out;
  }

  // Tra ve solution toi uu (HTM) cho cross tren mat `face` (0=U, 3=D). Khong gioi han do sau.
  function solveCross(cube, face) {
    const table = getCrossTable(face);
    let p = locateCrossPieces(cube, face);
    if (!p) return null;
    let d = table[encodeCross(p)];
    if (d < 0) return null;
    if (d === 0) return { moves: 0, solution: "Solved" };
    const sol = [];
    while (d > 0) {
      let stepped = false;
      for (let m = 0; m < 18; m++) {
        const n = NEXT_P[m];
        const np = [n[p[0]], n[p[1]], n[p[2]], n[p[3]]];
        if (table[encodeCross(np)] === d - 1) {
          sol.push(MOVE_LIST[m].name);
          p = np;
          d--;
          stepped = true;
          break;
        }
      }
      if (!stepped) return null;
    }
    return { moves: sol.length, solution: sol.join(" ") };
  }
  // ==== CUBE CORE END ==================================================

  // Cross trang CFOP: lat cube z2 (vang tren, xanh la van o truoc) -> doi U<->D, R<->L
  const Z2_MAP = { U: "D", D: "U", R: "L", L: "R", F: "F", B: "B" };
  function flipZ2(solution) {
    if (!solution || solution === "Solved") return solution;
    return solution.split(" ").map((m) => Z2_MAP[m[0]] + m.slice(1)).join(" ");
  }

  function readScramble() {
    for (const sel of ["#scrambleTxt", ".scrambleTxt", "#scramble"]) {
      const el = document.querySelector(sel);
      const txt = el ? (el.textContent || "").trim() : "";
      if (txt) return txt;
    }
    return "";
  }

  /* ------------------------------------------------------------------ *
   * History: doc truc tiep tu storage cua csTimer (khong can mo #stattt)
   * ------------------------------------------------------------------ */
  const safeJSON = (s, fallback = null) => {
    try { return JSON.parse(s); } catch { return fallback; }
  };

  function parseSec(s) {
    if (!s) return null;
    const clean = String(s).replace(/[()+\s]/g, "");
    if (/dnf/i.test(clean)) return null;
    if (clean.includes(":")) {
      const [m, sec] = clean.split(":");
      const val = parseFloat(m) * 60 + parseFloat(sec);
      return Number.isFinite(val) ? val : null;
    }
    const val = parseFloat(clean);
    return Number.isFinite(val) ? val : null;
  }

  function wcaAvg(vals, size, end) {
    if (end + 1 < size) return null;
    const win = vals.slice(end + 1 - size, end + 1);
    const trim = Math.ceil(size * 0.05);
    const dnf = win.filter((v) => v == null || !Number.isFinite(v)).length;
    if (dnf > trim) return null;
    const sorted = win.map((v) => (v == null ? Infinity : v)).sort((a, b) => a - b);
    const kept = sorted.slice(trim, size - trim);
    if (kept.some((v) => !Number.isFinite(v))) return null;
    return Number((kept.reduce((a, v) => a + v, 0) / kept.length).toFixed(2));
  }

  function buildHistory(singles, key, source, domRows) {
    const n = singles.length;
    const start = Math.max(0, n - HIST_LIMIT);
    const rows = [];
    for (let i = start; i < n; i++) {
      const dom = domRows ? domRows[i] : null;
      rows.push({
        idx: dom ? dom.idx : i + 1,
        single: singles[i],
        ao5: (dom && dom.ao5 != null ? dom.ao5 : null) ?? wcaAvg(singles, 5, i),
        ao12: (dom && dom.ao12 != null ? dom.ao12 : null) ?? wcaAvg(singles, 12, i)
      });
    }
    return { key, total: domRows ? domRows[n - 1].idx : n, rows, source };
  }

  // --- Nguon 1: storage cua csTimer (localStorage hoac IndexedDB)
  // csTimer: kernel.setProp('session', sessionIdx) -> properties.session chinh la index cua session hien tai
  function getCurrentSessionKey() {
    const props = safeJSON(localStorage.getItem("properties"), null) || {};
    return String(Number(props.session) || 1);
  }

  // [[penalty, ms], scramble, comment, timestamp] ; penalty: -1 = DNF, 2000 = +2
  function normalizeSolvesFull(raw) {
    const arr = typeof raw === "string" ? safeJSON(raw, null) : raw;
    if (!Array.isArray(arr)) return null;
    const out = [];
    for (const e of arr) {
      const t = e && e[0];
      if (!Array.isArray(t)) continue;
      let ts = Number(e[3]);
      if (!Number.isFinite(ts) || ts <= 0) ts = 0;
      else if (ts < 1e12) ts *= 1000; // giay -> ms
      const pen = Number(t[0]);
      const ms = Number(t[1]);
      if (pen === -1) { out.push({ v: null, ts }); continue; }
      if (!Number.isFinite(ms) || ms <= 0) continue;
      out.push({ v: (ms + (pen > 0 ? pen : 0)) / 1000, ts });
    }
    return out;
  }

  // ---- IndexedDB cua csTimer (xem src/js/lib/storage.js) ----
  const csNum2str = (v) => { v = "" + v; return String.fromCharCode(47 + v.length) + v; };
  const csSessionId = (idx, t) => "session_" + csNum2str(idx) + (t === undefined ? "" : "_" + csNum2str(t));
  const CS_KEYRE = /^session_\d(\d+)_\d(\d+)$/;

  function openCsDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) { resolve(null); return; }
      let req;
      try { req = indexedDB.open("cstimer"); } catch { resolve(null); return; }
      req.onupgradeneeded = () => { try { req.transaction.abort(); } catch {} }; // khong tu tao DB moi
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  }

  // Doc toan bo solve cua 1 session (cac chunk 100 solve noi lai)
  async function readCsSessionIDB(idx) {
    const db = await openCsDB();
    if (!db) return null;
    if (!db.objectStoreNames.contains("sessions")) { db.close(); return null; }
    return new Promise((resolve) => {
      const out = [];
      let tx;
      try {
        tx = db.transaction(["sessions"], "readonly");
        const range = IDBKeyRange.bound(csSessionId(idx), csSessionId(idx + 1), false, true);
        tx.objectStore("sessions").openCursor(range).onsuccess = (e) => {
          const c = e.target.result;
          if (!c) return;
          if (Array.isArray(c.value)) Array.prototype.push.apply(out, c.value);
          c.continue();
        };
      } catch { db.close(); resolve(null); return; }
      tx.oncomplete = () => { db.close(); resolve(out); };
      tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
    });
  }

  // Dem solve theo ngay tren TOAN BO session (dung timestamp bat dau moi solve, tinh bang giay)
  async function readAllDayCountsIDB() {
    const db = await openCsDB();
    if (!db) return null;
    if (!db.objectStoreNames.contains("sessions")) { db.close(); return null; }
    return new Promise((resolve) => {
      const counts = new Map();
      let tx;
      try {
        tx = db.transaction(["sessions"], "readonly");
        tx.objectStore("sessions").openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (!c) return;
          if (CS_KEYRE.test(String(c.key)) && Array.isArray(c.value)) {
            for (const it of c.value) {
              let ts = Number(it && it[3]);
              if (!(ts > 0)) continue;
              if (ts < 1e12) ts *= 1000;
              const k = getDayKey(new Date(ts));
              counts.set(k, (counts.get(k) || 0) + 1);
            }
          }
          c.continue();
        };
      } catch { db.close(); resolve(null); return; }
      tx.oncomplete = () => { db.close(); resolve(counts); };
      tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
    });
  }

  async function readSessionFull() {
    const key = getCurrentSessionKey();
    let full = null;
    const raw = await readCsSessionIDB(Number(key));
    if (raw && raw.length) full = normalizeSolvesFull(raw);
    if (!full || !full.length) {
      try {
        const ls = localStorage.getItem("session" + key); // csTimer ban cu khong co IndexedDB
        if (ls) full = normalizeSolvesFull(ls);
      } catch {}
    }
    return full && full.length ? { key, full } : null;
  }

  async function readHistoryFromStorage() {
    const r = await readSessionFull();
    if (!r) return null;
    return buildHistory(r.full.map((x) => x.v), r.key, "storage", null);
  }

  // --- Nguon 1: bang lich su ben trai cua csTimer (idx | time | ao5 | ao12), tu dong tim theo cau truc
  let domTable = null;

  function parseHistRow(tr) {
    const cells = tr.cells;
    if (!cells || cells.length < 3) return null;
    const idxText = (cells[0].textContent || "").trim();
    if (!/^\d{1,6}$/.test(idxText)) return null;
    const raw = cells[1].textContent || "";
    const single = parseSec(raw);
    if (single === null && !/dnf/i.test(raw)) return null;
    if (single !== null && (single <= 0 || single > 36000)) return null;
    return {
      idx: Number(idxText),
      single,
      ao5: cells[2] ? parseSec(cells[2].textContent) : null,
      ao12: cells[3] ? parseSec(cells[3].textContent) : null
    };
  }

  function findHistTable() {
    if (domTable && domTable.isConnected) return domTable;
    domTable = null;
    for (const t of document.querySelectorAll("table")) {
      if (t.closest("#cst-pro-hud")) continue;
      const n = Math.min(t.rows.length, 6);
      let ok = 0;
      for (let i = 0; i < n; i++) if (parseHistRow(t.rows[i])) ok++;
      if (ok >= 1) { domTable = t; return t; }
    }
    return null;
  }

  function readHistoryFromDOM() {
    const t = findHistTable();
    if (!t) return null;
    const rows = t.rows;
    // xac dinh chieu: moi nhat o tren (giam dan) hay o duoi
    const seq = [];
    for (let i = 0; i < rows.length && seq.length < 2; i++) {
      const r = parseHistRow(rows[i]);
      if (r) seq.push(r.idx);
    }
    if (!seq.length) return null;
    const desc = seq.length < 2 || seq[0] > seq[1];

    const picked = [];
    if (desc) {
      for (let i = 0; i < rows.length && picked.length < HIST_LIMIT; i++) {
        const r = parseHistRow(rows[i]);
        if (r) picked.push(r);
      }
    } else {
      for (let i = rows.length - 1; i >= 0 && picked.length < HIST_LIMIT; i--) {
        const r = parseHistRow(rows[i]);
        if (r) picked.push(r);
      }
    }
    if (!picked.length) return null;
    picked.sort((x, y) => x.idx - y.idx);
    const singles = picked.map((r) => r.single);
    const out = picked.map((r, i) => ({
      idx: r.idx,
      single: r.single,
      ao5: r.ao5 ?? wcaAvg(singles, 5, i),
      ao12: r.ao12 ?? wcaAvg(singles, 12, i)
    }));
    return { key: "dom", total: picked[picked.length - 1].idx, rows: out, source: "dom" };
  }

  async function getHistory() {
    try {
      const h = await readHistoryFromStorage();
      if (h) return h;
    } catch {}
    return readHistoryFromDOM(); // csTimer chi render toi da 50 dong trong bang
  }

  let histState = { loaded: false, key: null, total: 0, rows: [], source: "none", sig: "" };
  let histBusy = false;

  async function refreshHistory() {
    if (histBusy) return;
    histBusy = true;
    try {
      const h = await getHistory();
      if (!h) {
        if (!histState.loaded) { histState.loaded = true; renderChart(); }
        return;
      }
      const last = h.rows[h.rows.length - 1];
      const sig = `${h.key}|${h.total}|${last && last.single}|${last && last.ao5}`;
      if (histState.loaded && sig === histState.sig) return;

      // Chi dem pace khi dung +1 solve trong cung 1 session (khong dem lich su cu)
      if (histState.loaded && histState.source !== "none" && h.key === histState.key && h.total === histState.total + 1) {
        onNewSolveForHeat(h.rows[h.rows.length - 1]);
      }
      histState = { loaded: true, key: h.key, total: h.total, rows: h.rows, source: h.source, sig };
      renderChart();
      renderPace();
      setTimeout(refreshHeatStats, 1500); // thêm/xoá solve: đếm lại (chờ csTimer ghi xong)
    } finally {
      histBusy = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Monthly heatmap + CSV import
   * ------------------------------------------------------------------ */
  const HEAT_OVERRIDE_KEY = "cst_heatmap_override"; // {YYYY-MM-DD: count} backfill tu CSV
  const HEAT_LIVE_KEY = "cst_heatmap_live";         // {YYYY-MM-DD: {c, a}} dem tu luc extension chay
  let heatOverride = {};
  let heatLive = {};
  let heatStats = new Map(); // tu storage csTimer: date -> {count, ao12}
  let heatMonth = getDayKey(new Date()).slice(0, 7);
  let heatNowMonth = heatMonth; // thang cua 'hom nay' o lan ve gan nhat
  let heatDirty = false;
  let heatOpen = false;
  let heatToastTimer = null;
  let heatStatsBusy = false;

  function loadHeatData() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([HEAT_OVERRIDE_KEY, HEAT_LIVE_KEY], (res) => {
          const o = res && res[HEAT_OVERRIDE_KEY];
          const l = res && res[HEAT_LIVE_KEY];
          if (o && typeof o === "object") heatOverride = o;
          if (l && typeof l === "object") heatLive = l;
          resolve();
        });
      } catch { resolve(); }
    });
  }

  // Nguong mau (chat): 0 xam | 1-19 trang | 20-49 xanh nhat | 50-99 xanh vua | 100+ xanh dam
  function levelOf(n) {
    if (!(n > 0)) return 0;
    if (n < 20) return 1;
    if (n < 50) return 2;
    if (n < 100) return 3;
    return 4;
  }

  function isValidDay(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (!m) return false;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
  }

  // Count hieu luc cua 1 ngay: live (csTimer storage / dem truc tiep) > 0 thi dung live, neu khong dung CSV override
  function dayInfo(key) {
    const st = heatStats.get(key);
    const lv = heatLive[key];
    const liveCount = Math.max((st && st.count) || 0, (lv && lv.c) || 0);
    let ao12 = (st && st.ao12) ?? (lv && lv.a) ?? null;
    if (ao12 == null && key === getDayKey(new Date()) && histState.rows.length) {
      ao12 = histState.rows[histState.rows.length - 1].ao12;
    }
    const count = liveCount > 0 ? liveCount : Number(heatOverride[key]) || 0;
    return { count, ao12, live: liveCount > 0 };
  }

  function parseHeatCsv(text) {
    const rows = [];
    let invalid = 0;
    let first = true;
    const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      const isFirst = first;
      first = false;
      const parts = t.split(/[,;\t]/).map((p) => p.trim().replace(/^["']|["']$/g, ""));
      if (parts.length < 2 || !isValidDay(parts[0]) || !/^\d+$/.test(parts[1])) {
        if (isFirst && /^[A-Za-z]/.test(parts[0])) continue; // dong header
        invalid++;
        continue;
      }
      const count = Number(parts[1]);
      if (!Number.isSafeInteger(count)) { invalid++; continue; }
      rows.push({ date: parts[0], count });
    }
    return { rows, invalid };
  }

  // Chi backfill ngay dang thieu/bang 0; khong ghi de ngay da co so (live hoac import truoc do)
  function mergeHeatImport(rows) {
    const best = new Map();
    for (const r of rows) best.set(r.date, Math.max(best.get(r.date) || 0, r.count));
    let added = 0, kept = 0, zero = 0;
    const addedDates = [];
    for (const [date, count] of best) {
      if (count === 0) { zero++; continue; }
      if (dayInfo(date).count > 0) { kept++; continue; }
      heatOverride[date] = count;
      addedDates.push(date);
      added++;
    }
    if (added) {
      try { chrome.storage.local.set({ [HEAT_OVERRIDE_KEY]: heatOverride }); } catch {}
    }
    return { added, kept, zero, addedDates };
  }

  function showHeatToast(text) {
    const el = document.getElementById("cst-heat-toast");
    if (!el) return;
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(heatToastTimer);
    heatToastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function setHeatOpen(open) {
    heatOpen = open;
    const pop = document.getElementById("cst-heat-box");
    const fire = document.getElementById("cst-fire-btn");
    if (pop) pop.classList.toggle("open", open);
    if (fire) fire.classList.toggle("open", open);
    if (open) {
      renderHeatmap();
      refreshHeatStats();
    } else {
      const tip = document.getElementById("cst-chart-tooltip");
      if (tip) tip.style.display = "none";
    }
  }

  function shiftHeatMonth(delta) {
    const [y, m] = heatMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    heatMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    renderHeatmap();
  }

  function renderHeatmap() {
    const grid = document.getElementById("cst-heat-grid");
    if (!grid || !heatOpen) return; // dang dong -> chi ve khi mo
    if (document.body.classList.contains("cst-timer-running")) {
      heatDirty = true; // ve lai sau khi timer dung
      return;
    }
    heatDirty = false;

    // Dang xem thang hien tai ma qua nua dem sang thang moi -> tu nhay theo
    const nowMonth = getDayKey(new Date()).slice(0, 7);
    if (nowMonth !== heatNowMonth) {
      if (heatMonth === heatNowMonth) heatMonth = nowMonth;
      heatNowMonth = nowMonth;
    }

    const [y, m] = heatMonth.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // tuan bat dau Thu 2
    const today = getDayKey(new Date());

    let html = "";
    for (let i = 0; i < lead; i++) html += '<span class="cst-heat-pad"></span>';
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${heatMonth}-${String(d).padStart(2, "0")}`;
      const lv = levelOf(dayInfo(key).count);
      html += `<i class="cst-heat-cell lv${lv}${key === today ? " today" : ""}" data-date="${key}">${d}</i>`;
    }
    grid.innerHTML = html;

    const label = document.getElementById("cst-heat-month");
    if (label) label.textContent = heatMonth;
    const next = document.getElementById("cst-heat-next");
    if (next) next.disabled = heatMonth >= today.slice(0, 7);
  }

  function bindHeatmap() {
    const grid = document.getElementById("cst-heat-grid");
    const tooltip = document.getElementById("cst-chart-tooltip");
    const fire = document.getElementById("cst-fire-btn");
    const pop = document.getElementById("cst-heat-box");
    fire.addEventListener("click", (e) => {
      e.stopPropagation();
      setHeatOpen(!heatOpen);
    });
    document.addEventListener("click", (e) => {
      if (heatOpen && !pop.contains(e.target) && !fire.contains(e.target)) setHeatOpen(false);
    });
    document.getElementById("cst-heat-prev").addEventListener("click", () => shiftHeatMonth(-1));
    document.getElementById("cst-heat-next").addEventListener("click", () => shiftHeatMonth(1));

    // Tooltip qua event delegation -> khong phu thuoc viec ve lai
    grid.addEventListener("mousemove", (e) => {
      const cell = e.target.closest && e.target.closest(".cst-heat-cell");
      if (!cell || !tooltip) { if (tooltip) tooltip.style.display = "none"; return; }
      const info = dayInfo(cell.dataset.date);
      tooltip.style.display = "block";
      tooltip.textContent =
        `${cell.dataset.date} · ${info.count} ${info.count === 1 ? "solve" : "solves"}` +
        (info.ao12 != null ? ` · ao12: ${fmt(info.ao12)}` : "");
      const tw = tooltip.offsetWidth || 160;
      tooltip.style.left = `${Math.max(8, Math.min(e.clientX + 12, window.innerWidth - tw - 8))}px`;
      tooltip.style.top = `${Math.max(8, e.clientY - 28)}px`;
    });
    grid.addEventListener("mouseleave", () => {
      if (tooltip) tooltip.style.display = "none";
    });

    const btn = document.getElementById("cst-heat-import");
    const file = document.getElementById("cst-heat-file");
    btn.addEventListener("click", () => file.click());
    file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      file.value = ""; // cho phep chon lai cung file
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { showHeatToast("CSV too large (max 2 MB)"); return; }
      f.text().then((text) => {
        const { rows, invalid } = parseHeatCsv(text);
        if (!rows.length) {
          showHeatToast(invalid ? `No valid rows (${invalid} invalid)` : "No data rows found");
          return;
        }
        const { added, kept, addedDates } = mergeHeatImport(rows);
        // Neu du lieu moi nam o thang khac, nhay toi thang gan nhat co du lieu moi
        const curMonth = getDayKey(new Date()).slice(0, 7);
        if (addedDates.length && !addedDates.some((d) => d.startsWith(heatMonth))) {
          const m = addedDates.map((d) => d.slice(0, 7)).filter((x) => x <= curMonth).sort().pop();
          if (m) heatMonth = m;
        }
        renderHeatmap();
        showHeatToast(
          `Imported ${added} day${added === 1 ? "" : "s"}` +
            (kept ? ` · ${kept} kept` : "") +
            (invalid ? ` · ${invalid} invalid` : "")
        );
      }).catch(() => showHeatToast("Could not read file"));
    });
  }

  // Dem truc tiep moi solve moi (cung dieu kien voi Pace) -> luu theo ngay
  function onNewSolveForHeat(lastRow) {
    const key = getDayKey(new Date());
    const prev = heatLive[key] || { c: 0, a: null };
    heatLive[key] = { c: prev.c + 1, a: (lastRow && lastRow.ao12) ?? prev.a ?? null };
    try { chrome.storage.local.set({ [HEAT_LIVE_KEY]: heatLive }); } catch {}
    renderHeatmap();
    renderPace();
  }

  // Dem solve theo ngay tu IndexedDB cua csTimer (moi session) + ao12 cuoi ngay (session hien tai)
  async function refreshHeatStats() {
    if (heatStatsBusy || document.body.classList.contains("cst-timer-running")) return;
    heatStatsBusy = true;
    try {
      const counts = await readAllDayCountsIDB();
      const r = await readSessionFull();
      const map = new Map();
      if (counts) for (const [k, n] of counts) map.set(k, { count: n, ao12: null });
      if (r) {
        const singles = r.full.map((x) => x.v);
        const last = new Map();
        const own = new Map();
        r.full.forEach((x, i) => {
          if (!x.ts) return;
          const k = getDayKey(new Date(x.ts));
          last.set(k, i);
          own.set(k, (own.get(k) || 0) + 1);
        });
        for (const [k, i] of last) {
          const e = map.get(k) || { count: own.get(k), ao12: null };
          e.ao12 = wcaAvg(singles, 12, i);
          map.set(k, e);
        }
      }
      if (map.size) {
        heatStats = map;
        renderHeatmap();
      }
      renderPace(); // gọi cả khi không có dữ liệu mới, để sang ngày/tuần mới là cập nhật
    } catch {}
    finally { heatStatsBusy = false; }
  }

  /* ------------------------------------------------------------------ *
   * Video nền: file được lưu trong IndexedDB riêng nên mở lại trang vẫn còn
   * ------------------------------------------------------------------ */
  const BG_MAX_BYTES = 300 * 1024 * 1024;
  let bgVideoUrl = null;

  function bgStore(mode, run) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("cst_hud_bg", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("files");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("files", mode);
        const req = run(tx.objectStore("files"));
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
      };
    });
  }

  function setBgStatus(text) {
    const el = document.getElementById("cst-video-status");
    if (el) el.textContent = text;
  }

  function showBgVideo(file) {
    let video = document.getElementById("cst-bg-video");
    if (bgVideoUrl) URL.revokeObjectURL(bgVideoUrl);
    bgVideoUrl = null;
    if (!file) {
      if (video) video.remove();
      setBgStatus("No video");
      return;
    }
    if (!video) {
      video = document.createElement("video");
      video.id = "cst-bg-video";
      video.muted = video.loop = video.autoplay = video.playsInline = true;
      video.addEventListener("error", () => setBgStatus("Can't play this file (use H.264 MP4)"));
      // ngay sau ảnh nền của csTimer: nằm trên ảnh, dưới số timer và các panel
      const img = document.getElementById("bgImage");
      if (img) img.after(video);
      else { video.style.zIndex = "-1"; document.body.prepend(video); }
    }
    video.style.opacity = String(state.design.videoOpacity);
    bgVideoUrl = URL.createObjectURL(file);
    video.src = bgVideoUrl;
    video.play().catch(() => {});
    setBgStatus(file.name || "Video on");
  }

  function bindBgVideo() {
    const input = document.getElementById("cst-video-file");
    document.getElementById("cst-video-import").addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      if (file.size > BG_MAX_BYTES) { setBgStatus("Too large (max 300 MB)"); return; }
      showBgVideo(file);
      try { await bgStore("readwrite", (s) => s.put(file, "video")); }
      catch { setBgStatus("Playing, but couldn't save it"); }
    });
    document.getElementById("cst-video-remove").addEventListener("click", async () => {
      showBgVideo(null);
      try { await bgStore("readwrite", (s) => s.delete("video")); } catch {}
    });
    bgStore("readonly", (s) => s.get("video")).then(showBgVideo).catch(() => {});
  }

  /* ------------------------------------------------------------------ *
   * HUD
   * ------------------------------------------------------------------ */
  function buildHUD() {
    if (document.getElementById("cst-pro-hud")) return;

    const hud = document.createElement("aside");
    hud.id = "cst-pro-hud";
    hud.innerHTML = `
      <div class="cst-hud-box cst-box-top">
        <div class="cst-hud-header" id="cst-drag-handle">
          <span class="cst-hud-title">Cross &amp; Pace</span>
          <div style="position:relative;display:flex;align-items:center;gap:6px;">
            <button type="button" class="cst-fire-btn" id="cst-fire-btn" title="Monthly heatmap" aria-label="Monthly heatmap">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>
      </button>
            <button type="button" class="cst-btn" id="cst-design-btn">Design</button>
            <div class="cst-design-drawer" id="cst-design-drawer">
              <div class="cst-design-row">
                <span>Preset</span>
                <div class="cst-preset-row">
                  <button type="button" class="cst-btn" data-preset="monochrome">Mono</button>
                  <button type="button" class="cst-btn" data-preset="snow">Snow</button>
                  <button type="button" class="cst-btn" data-preset="stealth">Stealth</button>
                  <button type="button" class="cst-btn" data-preset="ocean">Ocean</button>
                  <button type="button" class="cst-btn" data-preset="sakura">Sakura</button>
                  <button type="button" class="cst-btn" data-preset="matrix">Matrix</button>
                  <button type="button" class="cst-btn" data-preset="sunset">Sunset</button>
                  <button type="button" class="cst-btn" data-preset="grape">Grape</button>
                  <button type="button" class="cst-btn" data-preset="ice">Ice</button>
                </div>
              </div>
              <div class="cst-design-row"><span>Video</span>
                <span id="cst-video-status">No video</span>
              </div>
              <div class="cst-design-row">
                <button type="button" class="cst-btn" id="cst-video-import">Import MP4</button>
                <button type="button" class="cst-btn" id="cst-video-remove">Remove</button>
                <input type="file" id="cst-video-file" accept="video/mp4,video/webm" hidden>
              </div>
              <div class="cst-design-row"><span>Video alpha</span><input type="range" id="cst-video-alpha" min="0.1" max="1" step="0.05"></div>
              <div class="cst-design-row"><span>Font</span><div class="cst-preset-row" id="cst-font-row"></div></div>
              <div class="cst-design-row"><span>File font</span><span id="cst-font-status">Chưa có</span></div>
              <div class="cst-design-row">
                <button type="button" class="cst-btn" id="cst-font-import">Import font</button>
                <button type="button" class="cst-btn" id="cst-font-remove">Remove</button>
                <input type="file" id="cst-font-file" accept=".ttf,.otf,.woff,.woff2" hidden>
              </div>
              <label class="cst-design-row"><strong>Timer custom</strong><input type="checkbox" id="cst-timer-on"></label>
              <div id="cst-timer-panel" hidden>
                <div id="cst-timer-sliders"></div>
                <label class="cst-design-row"><span>Kéo theo ao5/ao12</span><input type="checkbox" id="cst-timer-follow"></label>
                <button type="button" class="cst-btn" id="cst-timer-reset">Đặt lại</button>
              </div>
              <div class="cst-design-row"><strong>Font csTimer</strong><span id="cst-site-font-status"></span></div>
              <div id="cst-site-font-rows"></div>
              <input type="file" id="cst-site-font-file" accept=".ttf,.otf,.woff,.woff2" hidden>
              <div class="cst-design-row"><span>Text</span><input type="color" id="cst-text-picker"></div>
              <div class="cst-design-row"><span>Accent</span><input type="color" id="cst-accent-picker"></div>
              <div class="cst-design-row"><span>Blur</span><input type="range" id="cst-blur-range" min="0" max="40" step="1"></div>
              <div class="cst-design-row"><span>Corner</span><input type="range" id="cst-radius-range" min="0" max="28" step="1"></div>
              <div class="cst-design-row"><span>Bg</span><input type="color" id="cst-bg-picker"></div>
              <div class="cst-design-row"><span>Alpha</span><input type="range" id="cst-alpha-range" min="0.35" max="0.98" step="0.01"></div>
              <div class="cst-design-row"><span>Border</span><input type="color" id="cst-border-picker"></div>
              <div class="cst-design-row"><span>Stroke</span><input type="range" id="cst-stroke-range" min="0" max="6" step="0.5"></div>
              <div class="cst-design-row"><span>Stroke Color</span><input type="color" id="cst-stroke-color"></div>
            </div>
          </div>
        </div>

        <div class="cst-cross-list">
          <div class="cst-cross-row">
            <div class="cst-cross-main">
              <span class="cst-cross-label" id="cst-white-label">White Cross: -- moves</span>
              <button type="button" class="cst-btn" data-sol="white">Hide</button>
            </div>
            <div class="cst-cross-hint">Hold: yellow top, green front (z2 after scramble) &rarr; white cross on BOTTOM</div>
            <div class="cst-cross-sol visible" id="cst-white-sol">--</div>
          </div>
          <div class="cst-cross-row">
            <div class="cst-cross-main">
              <span class="cst-cross-label" id="cst-yellow-label">Yellow Cross: -- moves</span>
              <button type="button" class="cst-btn" data-sol="yellow">Hide</button>
            </div>
            <div class="cst-cross-hint">Hold: white top, green front (as scrambled) &rarr; yellow cross on BOTTOM</div>
            <div class="cst-cross-sol visible" id="cst-yellow-sol">--</div>
          </div>
        </div>

        <div class="cst-divider"></div>

        <div>
          <div class="cst-pace-head">
            <span class="cst-hud-title">Session Pace</span>
            <button type="button" class="cst-btn" id="cst-set-target-btn">Set Target</button>
          </div>
          <div class="cst-pace-lines">
            <div class="cst-pace-item">
              <div class="cst-pace-text" id="cst-today-text">Today: 0</div>
              <div class="cst-pace-bar" id="cst-today-bar"><i></i></div>
            </div>
            <div class="cst-pace-item">
              <div class="cst-pace-text" id="cst-week-text">This Week: 0</div>
              <div class="cst-pace-bar" id="cst-week-bar"><i></i></div>
            </div>
          </div>
          <form class="cst-target-form" id="cst-target-form">
            <input type="number" min="1" placeholder="Today tgt" id="cst-today-target-input">
            <input type="number" min="1" placeholder="Week tgt" id="cst-week-target-input">
            <button type="submit" class="cst-btn">Save</button>
          </form>
        </div>
      </div>

      <div class="cst-hud-box cst-heat-pop" id="cst-heat-box">
        <div class="cst-heat-head">
          <span class="cst-hud-title">Heatmap</span>
          <div class="cst-heat-nav">
            <button type="button" class="cst-btn cst-heat-arrow" id="cst-heat-prev" title="Previous month">&lsaquo;</button>
            <span class="cst-heat-month" id="cst-heat-month">----</span>
            <button type="button" class="cst-btn cst-heat-arrow" id="cst-heat-next" title="Next month">&rsaquo;</button>
          </div>
        </div>
        <div class="cst-heat-dow"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
        <div class="cst-heat-grid" id="cst-heat-grid"></div>
        <div class="cst-heat-foot">
          <div class="cst-heat-legend">
            <i class="cst-heat-cell lv0"></i>0
            <i class="cst-heat-cell lv1"></i>1-19
            <i class="cst-heat-cell lv2"></i>20+
            <i class="cst-heat-cell lv3"></i>50+
            <i class="cst-heat-cell lv4"></i>100+
          </div>
          <button type="button" class="cst-btn" id="cst-heat-import">Import CSV</button>
          <input type="file" id="cst-heat-file" accept=".csv,text/csv" hidden>
        </div>
        <div class="cst-toast" id="cst-heat-toast"></div>
      </div>

      <div class="cst-hud-box cst-box-bottom">
        <div class="cst-hud-header">
          <span class="cst-hud-title" id="cst-perf-title">Performance</span>
          <div class="cst-chart-legend" id="cst-chart-legend">
            <span class="cst-legend-item" data-series="single"><i class="cst-legend-dot" style="background:var(--line-single)"></i>Single</span>
            <span class="cst-legend-item" data-series="ao5"><i class="cst-legend-dot" style="background:var(--line-ao5)"></i>ao5</span>
            <span class="cst-legend-item" data-series="ao12"><i class="cst-legend-dot" style="background:var(--line-ao12)"></i>ao12</span>
          </div>
        </div>
        <div class="cst-chart-wrap" id="cst-chart-wrap">
          <svg id="cst-chart-svg" viewBox="0 0 300 140" preserveAspectRatio="none"></svg>
        </div>
      </div>
    `;

    const handle = document.createElement("div");
    handle.className = "cst-resize-handle";
    handle.id = "cst-resize-handle";
    handle.title = "Drag to resize";

    const tooltip = document.createElement("div");
    tooltip.className = "cst-tooltip";
    tooltip.id = "cst-chart-tooltip";

    document.body.append(hud, handle, tooltip);

    // Go phim trong o input cua HUD khong duoc kich hoat timer cua csTimer
    ["keydown", "keyup", "keypress"].forEach((evt) => {
      hud.addEventListener(evt, (e) => {
        if (e.target && e.target.closest && e.target.closest("input[type=number]")) e.stopPropagation();
      });
    });

    // Nút bấm không được giữ focus, nếu không phím Space để start timer sẽ bấm lại nút đó
    hud.addEventListener("mousedown", (e) => {
      if (e.target.closest("button, .cst-legend-item")) e.preventDefault();
    });
    // Thanh trượt / ô màu: trả focus sau khi chỉnh xong
    hud.addEventListener("change", (e) => {
      if (e.target.matches("input[type=range], input[type=color]")) e.target.blur();
    });
    hud.addEventListener("pointerup", (e) => {
      if (e.target.matches("input[type=range]")) e.target.blur();
    });

    bindHUDInteractions(hud, handle, tooltip);
    bindHeatmap();
    bindBgVideo();
    applyStateToDOM();
    renderHeatmap();
  }

  function positionResizeHandle(hud, handle) {
    if (!state.visible) {
      handle.style.display = "none";
      return;
    }
    handle.style.display = "block";
    const rect = hud.getBoundingClientRect();
    handle.style.left = `${rect.right - 14}px`;
    handle.style.top = `${rect.bottom - 14}px`;
  }

  // Chỉ dùng font có sẵn trong Windows (đều gõ được tiếng Việt hoặc tự lùi về Segoe UI)
  const FONTS = {
    default: ["Mặc định", 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'],
    bahnschrift: ["Bahnschrift", 'Bahnschrift, "Segoe UI", sans-serif'],
    verdana: ["Verdana", 'Verdana, "Segoe UI", sans-serif'],
    trebuchet: ["Trebuchet", '"Trebuchet MS", "Segoe UI", sans-serif'],
    candara: ["Candara", 'Candara, "Segoe UI", sans-serif'],
    arial: ["Arial", 'Arial, "Segoe UI", sans-serif'],
    georgia: ["Georgia", 'Georgia, "Times New Roman", serif'],
    cambria: ["Cambria", 'Cambria, Georgia, serif'],
    consolas: ["Consolas", 'Consolas, "Courier New", monospace'],
    courier: ["Courier", '"Courier New", Consolas, monospace'],
    comic: ["Comic", '"Comic Sans MS", "Segoe UI", cursive'],
    segoeprint: ["Viết tay", '"Segoe Print", "Segoe UI", cursive']
  };

  // Font tự nạp từ file: lưu cùng chỗ với video nền, chỉ giữ 1 font (nạp cái mới sẽ thay cái cũ)
  const FONT_MAX_BYTES = 20 * 1024 * 1024;
  let customFace = null;
  let customData = null;

  function addFontButton(key) {
    const row = document.getElementById("cst-font-row");
    if (!row || row.querySelector(`[data-font="${key}"]`)) return;
    const [label, family] = FONTS[key];
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cst-btn";
    b.dataset.font = key;
    b.textContent = label;
    b.style.fontFamily = family; // mỗi nút hiện đúng font của nó
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      state.design.font = key;
      saveState();
      applyStateToDOM();
    });
    row.appendChild(b);
  }

  function setFontStatus(text) {
    const el = document.getElementById("cst-font-status");
    if (el) el.textContent = text;
  }

  async function useCustomFont(file) {
    const data = await file.arrayBuffer();
    const face = new FontFace("CstCustomFont", data);
    await face.load(); // file hỏng thì ném lỗi ở đây, font cũ vẫn giữ nguyên
    if (customFace) document.fonts.delete(customFace);
    document.fonts.add(face);
    customFace = face;
    customData = data;
    FONTS.custom = ["Font của bạn", '"CstCustomFont", "Segoe UI", sans-serif'];
    addFontButton("custom");
    setFontStatus(file.name || "Font của bạn");
  }

  function bindCustomFont() {
    const input = document.getElementById("cst-font-file");
    document.getElementById("cst-font-import").addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (!file) return;
      if (file.size > FONT_MAX_BYTES) { setFontStatus("File quá lớn (tối đa 20 MB)"); return; }
      try { await useCustomFont(file); }
      catch { setFontStatus("Không đọc được file font này"); return; }
      state.design.font = "custom";
      saveState();
      applyStateToDOM();
      try { await bgStore("readwrite", (s) => s.put(file, "font")); }
      catch { setFontStatus("Dùng được, nhưng không lưu lại được"); }
    });
    document.getElementById("cst-font-remove").addEventListener("click", async () => {
      if (customFace) document.fonts.delete(customFace);
      customFace = null;
      delete FONTS.custom;
      document.querySelector('#cst-font-row [data-font="custom"]')?.remove();
      setFontStatus("Chưa có");
      if (state.design.font === "custom") state.design.font = "default";
      saveState();
      applyStateToDOM();
      try { await bgStore("readwrite", (s) => s.delete("font")); } catch {}
    });
    bgStore("readonly", (s) => s.get("font"))
      .then(async (file) => { if (file) { await useCustomFont(file); applyStateToDOM(); } })
      .catch(() => setFontStatus("Không nạp lại được font"));
  }

  /* ---------------- Font cho chính csTimer ---------------- */
  // :not(...) để không đụng vào các icon (csTimer vẽ icon bằng font "iconfont")
  const NOT_ICON = ':not(.icon):not(.insplabel):not([style*="iconfont"])';
  const SITE_TARGETS = {
    timer: ["Timer", ["#lcd", "#lcd *", "#multiphase"]],
    avg: ["Ao5 / Ao12", ["#avgstr", `#avgstr *${NOT_ICON}`]],
    scramble: ["Scramble", ["#scrambleDiv", `#scrambleDiv *${NOT_ICON}`]],
    stats: ["Bảng thống kê", ["#stats", `#stats *${NOT_ICON}`]],
    menu: ["Menu, cửa sổ", [
      `#leftbar *${NOT_ICON}:not(#logo):not(#logo *)`,
      ".dialog", `.dialog *${NOT_ICON}`,
      ".mywindow:not(#stats):not(#scrambleDiv)", `.mywindow:not(#stats):not(#scrambleDiv) *${NOT_ICON}`
    ]]
  };
  const siteFiles = {}; // key -> { face, name }

  function siteFamily(key, value) {
    if (value === "file") return siteFiles[key] ? `"CstSite-${key}", sans-serif` : null;
    return value && FONTS[value] ? FONTS[value][1] : null;
  }

  /* Bảng thống kê hẹp: font rộng hơn font gốc (Arial) sẽ được thu nhỏ bằng size-adjust cho vừa bảng.
     Cách này chỉ thu nhỏ chữ, không phụ thuộc cỡ chữ đang đặt trong csTimer. */
  const LOCAL_NAMES = {
    default: "Segoe UI", bahnschrift: "Bahnschrift", verdana: "Verdana", trebuchet: "Trebuchet MS",
    candara: "Candara", arial: "Arial", georgia: "Georgia", cambria: "Cambria", consolas: "Consolas",
    courier: "Courier New", comic: "Comic Sans MS", segoeprint: "Segoe Print"
  };
  let statsFit = null; // { source, family, face }

  function fitScale(family) {
    const ctx = document.createElement("canvas").getContext("2d");
    const sample = "587 30.18 26.88 26.30 solve: 587/587 mean: 31.00 current best ao100";
    let scale = 1;
    for (const weight of ["normal", "bold"]) {
      ctx.font = `${weight} 100px Arial`;
      const base = ctx.measureText(sample).width;
      ctx.font = `${weight} 100px ${family}`;
      scale = Math.min(scale, base / ctx.measureText(sample).width);
    }
    return Math.max(0.4, scale);
  }

  // Trả về tên font đã thu nhỏ; null nghĩa là đang chuẩn bị (xong sẽ tự áp dụng lại)
  function statsFamily(value, family) {
    const source = value === "file" ? siteFiles.stats.data
      : value === "custom" ? customData
      : `local("${LOCAL_NAMES[value]}")`;
    if (statsFit && statsFit.source === source) return statsFit.family;

    const fit = { source, family: null, face: null };
    if (statsFit && statsFit.face) document.fonts.delete(statsFit.face);
    statsFit = fit;
    (async () => {
      try {
        const percent = (fitScale(family) * 100).toFixed(1);
        const face = new FontFace("CstStatsFit", source, { sizeAdjust: `${percent}%` });
        await face.load();
        if (statsFit !== fit) return; // đã đổi sang font khác trong lúc chờ
        document.fonts.add(face);
        fit.face = face;
        fit.family = '"CstStatsFit", sans-serif';
      } catch {
        fit.family = family; // máy không có font này: dùng như bình thường
      }
      if (statsFit === fit) applySiteFonts();
    })();
    return null;
  }

  function applySiteFonts() {
    let css = "";
    for (const [key, [, selectors]] of Object.entries(SITE_TARGETS)) {
      const value = (state.design.siteFonts || {})[key] || "";
      let family = siteFamily(key, value);
      if (family && key === "stats") family = statsFamily(value, family);
      if (family) css += `${selectors.join(",")}{font-family:${family} !important}\n`;

      const select = document.querySelector(`select[data-site="${key}"]`);
      if (!select) continue;
      const options = [["", "Gốc csTimer"], ...Object.entries(FONTS).map(([k, f]) => [k, f[0]])];
      if (siteFiles[key]) options.push(["file", `File: ${siteFiles[key].name}`]);
      const signature = options.map((o) => o.join("=")).join("|");
      if (select.dataset.signature !== signature) {
        select.dataset.signature = signature;
        select.replaceChildren(...options.map(([v, label]) => new Option(label, v)));
      }
      select.value = options.some((o) => o[0] === value) ? value : "";
    }
    let style = document.getElementById("cst-site-fonts");
    if (!style) {
      style = document.createElement("style");
      style.id = "cst-site-fonts";
      document.head.appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
  }

  function setSiteFont(key, value) {
    state.design.siteFonts = { ...state.design.siteFonts, [key]: value };
    saveState();
    applyStateToDOM();
  }

  async function useSiteFile(key, file) {
    const data = await file.arrayBuffer();
    const face = new FontFace(`CstSite-${key}`, data);
    await face.load();
    if (siteFiles[key]) document.fonts.delete(siteFiles[key].face);
    document.fonts.add(face);
    siteFiles[key] = { face, data, name: file.name || "font" };
  }

  function bindSiteFonts() {
    const box = document.getElementById("cst-site-font-rows");
    const input = document.getElementById("cst-site-font-file");
    let pending = null;

    for (const [key, [label]] of Object.entries(SITE_TARGETS)) {
      const row = document.createElement("div");
      row.className = "cst-design-row cst-site-row";
      const name = document.createElement("span");
      name.textContent = label;
      const select = document.createElement("select");
      select.dataset.site = key;
      select.addEventListener("change", () => {
        setSiteFont(key, select.value);
        select.blur(); // trả phím Space lại cho timer
      });
      const upload = document.createElement("button");
      upload.type = "button";
      upload.className = "cst-btn";
      upload.textContent = "Tải lên";
      upload.addEventListener("click", () => { pending = key; input.click(); });
      row.append(name, select, upload);
      box.appendChild(row);

      bgStore("readonly", (s) => s.get(`font-${key}`))
        .then(async (file) => { if (file) { await useSiteFile(key, file); applyStateToDOM(); } })
        .catch(() => setSiteStatus(`${label}: không nạp lại được font`));
    }

    input.addEventListener("change", async () => {
      const key = pending;
      const file = input.files && input.files[0];
      input.value = "";
      if (!file || !key) return;
      if (file.size > FONT_MAX_BYTES) { setSiteStatus("File quá lớn (tối đa 20 MB)"); return; }
      try { await useSiteFile(key, file); }
      catch { setSiteStatus("Không đọc được file font này"); return; }
      setSiteStatus("");
      setSiteFont(key, "file");
      try { await bgStore("readwrite", (s) => s.put(file, `font-${key}`)); }
      catch { setSiteStatus("Dùng được, nhưng không lưu lại được"); }
    });
  }

  function setSiteStatus(text) {
    const el = document.getElementById("cst-site-font-status");
    if (el) el.textContent = text;
  }

  /* ---------------- Timer custom: cỡ, vị trí, giãn chữ ---------------- */
  const TIMER_DEFAULT = { on: false, size: 100, x: 0, y: 0, spacing: 0, follow: true };
  // [khoá, nhãn, nhỏ nhất, lớn nhất, bước, đơn vị]
  const TIMER_SLIDERS = [
    ["size", "Kích cỡ", 30, 250, 5, "%"],
    ["x", "Trái / phải", -50, 50, 1, ""],
    ["y", "Lên / xuống", -50, 50, 1, ""],
    ["spacing", "Giãn chữ", -10, 40, 1, ""]
  ];
  const timerCustom = () => ({ ...TIMER_DEFAULT, ...(state.design.timerCustom || {}) });

  function setTimerCustom(patch) {
    state.design.timerCustom = { ...timerCustom(), ...patch };
    saveState();
    applyStateToDOM();
  }

  function applyTimerCustom() {
    const t = timerCustom();
    let css = "";
    if (t.on) {
      // dời cả khối #timer để vùng bấm của csTimer đi theo, không bị lệch
      css = `#timer{translate:${t.x}vw ${t.y}vh}
#lcd{font-size:${t.size / 100}em !important;letter-spacing:${t.spacing / 100}em !important}`;
      if (!t.follow) css += `\n#avgstr{translate:${-t.x}vw ${-t.y}vh}`;
    }
    let style = document.getElementById("cst-timer-custom");
    if (!style) {
      style = document.createElement("style");
      style.id = "cst-timer-custom";
      document.head.appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;

    const toggle = document.getElementById("cst-timer-on");
    if (!toggle) return;
    toggle.checked = t.on;
    document.getElementById("cst-timer-follow").checked = t.follow;
    document.getElementById("cst-timer-panel").hidden = !t.on;
    for (const [key, , , , , unit] of TIMER_SLIDERS) {
      const input = document.getElementById(`cst-timer-${key}`);
      input.value = t[key];
      input.nextElementSibling.textContent = t[key] + unit;
    }
    // widget nhạc căn theo số timer: báo cho nó tính lại vị trí
    window.dispatchEvent(new Event("cst-timer-moved"));
  }

  function bindTimerCustom() {
    const box = document.getElementById("cst-timer-sliders");
    for (const [key, label, min, max, step] of TIMER_SLIDERS) {
      const row = document.createElement("div");
      row.className = "cst-design-row cst-timer-row";
      const name = document.createElement("span");
      name.textContent = label;
      const input = document.createElement("input");
      input.type = "range";
      input.id = `cst-timer-${key}`;
      input.min = min;
      input.max = max;
      input.step = step;
      input.addEventListener("input", () => setTimerCustom({ [key]: Number(input.value) }));
      row.append(name, input, document.createElement("em"));
      box.appendChild(row);
    }
    for (const [id, key] of [["cst-timer-on", "on"], ["cst-timer-follow", "follow"]]) {
      const el = document.getElementById(id);
      el.addEventListener("change", () => {
        setTimerCustom({ [key]: el.checked });
        el.blur(); // trả phím Space lại cho timer
      });
    }
    document.getElementById("cst-timer-reset").addEventListener("click", () =>
      setTimerCustom({ ...TIMER_DEFAULT, on: true }));
  }

  function applyStateToDOM() {
    const hud = document.getElementById("cst-pro-hud");
    const handle = document.getElementById("cst-resize-handle");
    if (!hud || !handle) return;

    const root = document.documentElement.style;
    root.setProperty("--hud-bg", state.design.bg);
    root.setProperty("--hud-text", state.design.text);
    const fontKey = FONTS[state.design.font] ? state.design.font : "default";
    root.setProperty("--hud-font", FONTS[fontKey][1]);
    hud.querySelectorAll("[data-font]").forEach((b) => b.classList.toggle("active", b.dataset.font === fontKey));
    // chữ tối thì viền bóng sáng, chữ sáng thì bóng tối
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(state.design.text.slice(i, i + 2), 16));
    const darkText = 0.299 * r + 0.587 * g + 0.114 * b < 128;
    root.setProperty("--hud-shadow", darkText ? "rgba(255,255,255,.6)" : "rgba(0,0,0,.6)");
    root.setProperty("--hud-blur", `${state.design.blur}px`);
    root.setProperty("--hud-radius", `${state.design.radius}px`);
    root.setProperty("--hud-alpha", String(state.design.alpha));
    root.setProperty("--hud-border", state.design.border);
    root.setProperty("--hud-accent", state.design.accent);
    root.setProperty("--stroke-width", `${state.design.strokeWidth}px`);
    root.setProperty("--stroke-color", state.design.strokeColor);

    document.body.classList.toggle("cst-hud-stroke-on", state.strokeEnabled);
    hud.classList.toggle("hidden", !state.visible);

    hud.style.top = `${state.pos.top}px`;
    hud.style.right = `${state.pos.right}px`;
    hud.style.left = "auto";
    hud.style.width = `${state.size.width}px`;
    hud.style.height = `${state.size.height}px`;

    positionResizeHandle(hud, handle);

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v;
    };
    setVal("cst-bg-picker", state.design.bg);
    setVal("cst-video-alpha", state.design.videoOpacity);
    const bgVideo = document.getElementById("cst-bg-video");
    if (bgVideo) bgVideo.style.opacity = String(state.design.videoOpacity);
    setVal("cst-text-picker", state.design.text);
    setVal("cst-accent-picker", state.design.accent);
    setVal("cst-blur-range", state.design.blur);
    setVal("cst-radius-range", state.design.radius);
    setVal("cst-alpha-range", state.design.alpha);
    setVal("cst-border-picker", state.design.border);
    setVal("cst-stroke-range", state.design.strokeWidth);
    setVal("cst-stroke-color", state.design.strokeColor);

    applySiteFonts();
    applyTimerCustom();
    renderPace();
    renderLegend();
    renderChart();
  }

  // Cộng từ Thứ 2 tới hôm nay theo đúng số liệu của heatmap (lưu trong csTimer, không mất khi đóng trang)
  function paceCounts() {
    const now = new Date();
    let week = 0;
    for (let back = (now.getDay() + 6) % 7; back >= 0; back--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      week += dayInfo(getDayKey(d)).count;
    }
    let month = 0;
    for (let d = 1; d <= now.getDate(); d++) month += dayInfo(getDayKey(new Date(now.getFullYear(), now.getMonth(), d))).count;
    return { today: dayInfo(getDayKey(now)).count, week, month };
  }

  function renderPace() {
    rollPacePeriods();
    const todayText = document.getElementById("cst-today-text");
    const weekText = document.getElementById("cst-week-text");
    const todayBar = document.getElementById("cst-today-bar");
    const weekBar = document.getElementById("cst-week-bar");
    if (!todayText || !weekText || !todayBar || !weekBar) return;

    const { todayBase, weekBase, todayTarget, weekTarget } = state.pace;
    const counts = paceCounts();
    const todayCount = Math.max(0, counts.today - (todayBase || 0));
    const weekCount = Math.max(0, counts.week - (weekBase || 0));

    if (todayTarget && todayTarget > 0) {
      const pct = Math.min(100, Math.round((todayCount / todayTarget) * 100));
      todayText.innerHTML = `<span>Today: ${todayCount}/${todayTarget}</span><span>${pct}%</span>`;
      todayBar.classList.add("active");
      todayBar.querySelector("i").style.width = `${pct}%`;
    } else {
      todayText.innerHTML = `<span>Today: ${todayCount}</span>`;
      todayBar.classList.remove("active");
    }

    // tháng nằm cùng dòng với tuần để bảng không cao thêm
    const monthHtml = `<span>This Month: ${counts.month}</span>`;
    if (weekTarget && weekTarget > 0) {
      const pct = Math.min(100, Math.round((weekCount / weekTarget) * 100));
      weekText.innerHTML = `<span>This Week: ${weekCount}/${weekTarget} · ${pct}%</span>${monthHtml}`;
      weekBar.classList.add("active");
      weekBar.querySelector("i").style.width = `${pct}%`;
    } else {
      weekText.innerHTML = `<span>This Week: ${weekCount}</span>${monthHtml}`;
      weekBar.classList.remove("active");
    }
  }

  function renderLegend() {
    document.querySelectorAll("#cst-chart-legend .cst-legend-item").forEach((el) => {
      el.classList.toggle("off", !state.chartSeries[el.dataset.series]);
    });
  }

  const SVGNS = "http://www.w3.org/2000/svg";
  const fmt = (v) => (v == null ? "-" : Number(v).toFixed(2));

  function svgText(svg, x, y, text, anchor) {
    const t = document.createElementNS(SVGNS, "text");
    t.setAttribute("x", x);
    t.setAttribute("y", y);
    t.setAttribute("text-anchor", anchor || "start");
    t.style.fill = "var(--hud-muted)";
    t.setAttribute("font-size", "9");
    t.textContent = text;
    svg.appendChild(t);
  }

  function renderChart() {
    const svg = document.getElementById("cst-chart-svg");
    const wrap = document.getElementById("cst-chart-wrap");
    const tooltip = document.getElementById("cst-chart-tooltip");
    const title = document.getElementById("cst-perf-title");
    if (!svg || !wrap) return;

    const rect = wrap.getBoundingClientRect();
    const w = Math.max(220, Math.floor(rect.width || 290));
    const h = Math.max(100, Math.floor(rect.height || 130));
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.innerHTML = "";

    const data = histState.rows;
    if (title) title.textContent = data.length ? `Performance · last ${data.length}` : "Performance";

    if (data.length < 2) {
      svgText(svg, w / 2, h / 2, histState.loaded ? "Not enough solves yet" : "Loading history...", "middle");
      return;
    }

    const vals = [];
    for (const d of data) {
      if (state.chartSeries.single && d.single != null) vals.push(d.single);
      if (state.chartSeries.ao5 && d.ao5 != null) vals.push(d.ao5);
      if (state.chartSeries.ao12 && d.ao12 != null) vals.push(d.ao12);
    }
    if (!vals.length) return;

    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const padX = 10, padY = 14;
    const spanV = Math.max(0.2, maxV - minV);
    const xOf = (i) => padX + (i / (data.length - 1)) * (w - padX * 2);
    const yOf = (v) => h - padY - ((v - minV) / spanV) * (h - padY * 2);

    for (let g = 0; g <= 2; g++) {
      const gy = padY + (g / 2) * (h - padY * 2);
      const line = document.createElementNS(SVGNS, "line");
      line.setAttribute("x1", padX);
      line.setAttribute("x2", w - padX);
      line.setAttribute("y1", gy);
      line.setAttribute("y2", gy);
      line.style.stroke = "color-mix(in srgb, var(--hud-text) 9%, transparent)";
      line.setAttribute("stroke-width", "1");
      svg.appendChild(line);
    }
    svgText(svg, padX, padY - 3, maxV.toFixed(2), "start");
    svgText(svg, padX, h - 2, minV.toFixed(2), "start");

    const seriesCfg = [
      { key: "single", css: "var(--line-single)", width: 1.2 },
      { key: "ao5", css: "var(--line-ao5)", width: 1.8 },
      { key: "ao12", css: "var(--line-ao12)", width: 2.3 }
    ];

    for (const cfg of seriesCfg) {
      if (!state.chartSeries[cfg.key]) continue;
      const pts = [];
      data.forEach((d, i) => {
        const v = d[cfg.key];
        if (v != null) pts.push(`${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
      });
      if (pts.length > 1) {
        const poly = document.createElementNS(SVGNS, "polyline");
        poly.setAttribute("fill", "none");
        poly.setAttribute("stroke-width", String(cfg.width));
        poly.setAttribute("stroke-linejoin", "round");
        poly.style.stroke = cfg.css;
        poly.setAttribute("points", pts.join(" "));
        svg.appendChild(poly);
      }
    }

    const colW = (w - padX * 2) / data.length;
    data.forEach((d, i) => {
      const hit = document.createElementNS(SVGNS, "rect");
      hit.setAttribute("x", xOf(i) - colW / 2);
      hit.setAttribute("y", 0);
      hit.setAttribute("width", Math.max(4, colW));
      hit.setAttribute("height", h);
      hit.setAttribute("fill", "transparent");
      hit.style.cursor = "crosshair";

      hit.addEventListener("mousemove", (e) => {
        if (!tooltip) return;
        tooltip.style.display = "block";
        tooltip.textContent = `#${d.idx} · S: ${d.single == null ? "DNF" : fmt(d.single)} · ao5: ${fmt(d.ao5)} · ao12: ${fmt(d.ao12)}`;
        const tw = tooltip.offsetWidth || 160;
        tooltip.style.left = `${Math.max(8, Math.min(e.clientX + 12, window.innerWidth - tw - 8))}px`;
        tooltip.style.top = `${Math.max(8, e.clientY - 28)}px`;
      });
      hit.addEventListener("mouseleave", () => {
        if (tooltip) tooltip.style.display = "none";
      });
      svg.appendChild(hit);
    });
  }

  /* ------------------------------------------------------------------ *
   * Cross panel
   * ------------------------------------------------------------------ */
  function renderCross(which, res) {
    const name = which === "white" ? "White" : "Yellow";
    const label = document.getElementById(`cst-${which}-label`);
    const sol = document.getElementById(`cst-${which}-sol`);
    if (!label || !sol) return;
    if (!res) {
      label.innerHTML = `${name} Cross: <strong>n/a</strong>`;
      sol.textContent = "Only for 3x3 scrambles";
      return;
    }
    label.innerHTML = `${name} Cross: <strong>${res.moves} ${res.moves === 1 ? "move" : "moves"}</strong>`;
    sol.textContent = res.solution;
  }

  function updateCrossSolver(force = false) {
    const scramble = readScramble();
    if (!scramble || (!force && scramble === lastScramble)) return;
    lastScramble = scramble;

    clearTimeout(solverTimer);
    solverTimer = setTimeout(() => {
      const toks = parse3x3Scramble(scramble);
      if (!toks) {
        renderCross("white", null);
        renderCross("yellow", null);
        return;
      }
      const cube = applyScrambleTokens(toks);
      const white = solveCross(cube, 0);
      renderCross("white", white && { moves: white.moves, solution: flipZ2(white.solution) });
      renderCross("yellow", solveCross(cube, 3));
    }, 30);
  }

  /* ------------------------------------------------------------------ *
   * Interactions + messages
   * ------------------------------------------------------------------ */
  function bindHUDInteractions(hud, handle, tooltip) {
    hud.querySelectorAll("[data-sol]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const which = btn.dataset.sol;
        const target = document.getElementById(which === "white" ? "cst-white-sol" : "cst-yellow-sol");
        if (!target) return;
        const open = target.classList.toggle("visible");
        btn.textContent = open ? "Hide" : "Show";
      });
    });

    const setTargetBtn = document.getElementById("cst-set-target-btn");
    const targetForm = document.getElementById("cst-target-form");
    const tToday = document.getElementById("cst-today-target-input");
    const tWeek = document.getElementById("cst-week-target-input");

    setTargetBtn.addEventListener("click", () => {
      tToday.value = state.pace.todayTarget ?? "";
      tWeek.value = state.pace.weekTarget ?? "";
      targetForm.classList.toggle("open");
    });

    targetForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const vToday = parseInt(tToday.value, 10);
      const vWeek = parseInt(tWeek.value, 10);
      state.pace.todayTarget = Number.isFinite(vToday) && vToday > 0 ? vToday : null;
      state.pace.weekTarget = Number.isFinite(vWeek) && vWeek > 0 ? vWeek : null;
      saveState();
      renderPace();
      targetForm.classList.remove("open");
      document.activeElement?.blur();
    });

    const designBtn = document.getElementById("cst-design-btn");
    const drawer = document.getElementById("cst-design-drawer");
    designBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      drawer.classList.toggle("open");
    });
    document.addEventListener("click", (e) => {
      if (!drawer.contains(e.target) && e.target !== designBtn) {
        drawer.classList.remove("open");
      }
    });

    const presets = {
      monochrome: { bg: "#0B0D10", alpha: 0.82, border: "#262C36", accent: "#E2E8F0", text: "#F3F6FA", strokeColor: "#0B0D10" },
      snow: { bg: "#14181F", alpha: 0.72, border: "#475569", accent: "#F8FAFC", text: "#FFFFFF", strokeColor: "#090B0E" },
      stealth: { bg: "#050608", alpha: 0.92, border: "#1E242D", accent: "#CBD5E1", text: "#D7DEE8", strokeColor: "#000000" },
      ocean: { bg: "#06202E", alpha: 0.82, border: "#1D5B79", accent: "#38BDF8", text: "#E0F2FE", strokeColor: "#041620" },
      sakura: { bg: "#2A121F", alpha: 0.8, border: "#8A3B5E", accent: "#F9A8D4", text: "#FFE4F1", strokeColor: "#1C0B14" },
      matrix: { bg: "#020A05", alpha: 0.88, border: "#14532D", accent: "#4ADE80", text: "#BBF7D0", strokeColor: "#010502" },
      sunset: { bg: "#24120A", alpha: 0.82, border: "#9A4A1F", accent: "#FB923C", text: "#FFEDD5", strokeColor: "#180B05" },
      grape: { bg: "#17102B", alpha: 0.82, border: "#4C3A8C", accent: "#A78BFA", text: "#EDE9FE", strokeColor: "#0E0920" },
      ice: { bg: "#DCE8F4", alpha: 0.9, border: "#FFFFFF", accent: "#1D4ED8", text: "#0F172A", strokeColor: "#FFFFFF" }
    };

    drawer.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = presets[btn.dataset.preset];
        if (!p) return;
        Object.assign(state.design, p, { preset: btn.dataset.preset });
        saveState();
        applyStateToDOM();
      });
    });

    Object.keys(FONTS).forEach(addFontButton);
    bindCustomFont();
    bindSiteFonts();
    bindTimerCustom();

    const bindControl = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", () => {
        fn(el.value);
        saveState();
        applyStateToDOM();
      });
    };

    bindControl("cst-text-picker", (v) => (state.design.text = v));
    bindControl("cst-accent-picker", (v) => (state.design.accent = v));
    bindControl("cst-blur-range", (v) => (state.design.blur = parseFloat(v)));
    bindControl("cst-radius-range", (v) => (state.design.radius = parseFloat(v)));
    bindControl("cst-video-alpha", (v) => (state.design.videoOpacity = parseFloat(v)));
    bindControl("cst-bg-picker", (v) => (state.design.bg = v));
    bindControl("cst-alpha-range", (v) => (state.design.alpha = parseFloat(v)));
    bindControl("cst-border-picker", (v) => (state.design.border = v));
    bindControl("cst-stroke-range", (v) => (state.design.strokeWidth = parseFloat(v)));
    bindControl("cst-stroke-color", (v) => (state.design.strokeColor = v));

    document.querySelectorAll("#cst-chart-legend .cst-legend-item").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.series;
        state.chartSeries[k] = !state.chartSeries[k];
        saveState();
        renderLegend();
        renderChart();
      });
    });

    const dragHandle = document.getElementById("cst-drag-handle");
    let dragging = false, startX = 0, startY = 0, origTop = 0, origRight = 0;

    dragHandle.addEventListener("mousedown", (e) => {
      if (e.target.closest("button, input")) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origTop = state.pos.top;
      origRight = state.pos.right;
    });

    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      state.pos.top = Math.max(8, Math.min(window.innerHeight - 120, origTop + (e.clientY - startY)));
      state.pos.right = Math.max(8, Math.min(window.innerWidth - hud.offsetWidth - 8, origRight - (e.clientX - startX)));
      hud.style.top = `${state.pos.top}px`;
      hud.style.right = `${state.pos.right}px`;
      positionResizeHandle(hud, handle);
    });

    window.addEventListener("mouseup", () => {
      if (dragging) {
        dragging = false;
        saveState();
      }
    });

    let resizing = false, rStartX = 0, rStartY = 0, origW = 0, origH = 0;
    handle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      resizing = true;
      rStartX = e.clientX;
      rStartY = e.clientY;
      origW = state.size.width;
      origH = state.size.height;
    });

    window.addEventListener("mousemove", (e) => {
      if (!resizing) return;
      state.size.width = Math.max(260, Math.min(560, origW + (e.clientX - rStartX)));
      state.size.height = Math.max(280, Math.min(window.innerHeight * 0.85, origH + (e.clientY - rStartY)));
      hud.style.width = `${state.size.width}px`;
      hud.style.height = `${state.size.height}px`;
      positionResizeHandle(hud, handle);
      renderChart();
    });

    window.addEventListener("mouseup", () => {
      if (resizing) {
        resizing = false;
        saveState();
      }
    });

    resizeObserver = new ResizeObserver(() => {
      positionResizeHandle(hud, handle);
      renderChart();
    });
    resizeObserver.observe(hud);
    window.addEventListener("resize", () => {
      positionResizeHandle(hud, handle);
      renderChart();
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === "GET_STATE") {
        sendResponse({ visible: state.visible, strokeEnabled: state.strokeEnabled });
      } else if (msg?.type === "TOGGLE_HUD") {
        state.visible = !state.visible;
        saveState();
        applyStateToDOM();
        sendResponse({ visible: state.visible, strokeEnabled: state.strokeEnabled });
      } else if (msg?.type === "TOGGLE_STROKE") {
        state.strokeEnabled = !state.strokeEnabled;
        saveState();
        applyStateToDOM();
        sendResponse({ visible: state.visible, strokeEnabled: state.strokeEnabled });
      } else if (msg?.type === "RESET_PACE") {
        rollPacePeriods();
        const c = paceCounts();
        state.pace.todayBase = c.today;
        state.pace.weekBase = c.week;
        saveState();
        renderPace();
        sendResponse({ ok: true, visible: state.visible, strokeEnabled: state.strokeEnabled });
      }
    });

    void tooltip;
  }

  /* ------------------------------------------------------------------ *
   * Observers (throttled; bo qua mutation cua chinh HUD va khi timer dang chay)
   * ------------------------------------------------------------------ */
  function markTimerTick() {
    document.body.classList.add("cst-timer-running");
    clearTimeout(runningTimer);
    runningTimer = setTimeout(() => {
      document.body.classList.remove("cst-timer-running");
      if (heatDirty) renderHeatmap();
      scheduleRefresh();
    }, 450);
  }

  function scheduleRefresh() {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (document.body.classList.contains("cst-timer-running")) return;
      updateCrossSolver(false);
      refreshHistory();
    }, 250);
  }

  function startObservers() {
    const observer = new MutationObserver((records) => {
      let tick = false, other = false;
      for (const r of records) {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        if (!el || !el.closest) continue;
        if (el.closest("#cst-pro-hud, #cst-chart-tooltip, .cst-resize-handle")) continue;
        if (el.closest("#lcd, #timer")) tick = true;
        else other = true;
      }
      if (tick) markTimerTick();
      if (other) scheduleRefresh();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    // IndexedDB khong co su kien -> poll nhe
    setInterval(() => {
      if (!document.hidden) scheduleRefresh();
    }, 1500);
  }

  Promise.all([loadState(), loadHeatData()]).then(() => {
    buildHUD();
    updateCrossSolver(true);
    refreshHistory();
    refreshHeatStats();
    setInterval(() => {
      if (!document.hidden) refreshHeatStats();
    }, 60000);
    startObservers();
  });
})();
