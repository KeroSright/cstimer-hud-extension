// Nguồn tên bài dự phòng: Spotify Web API (tuỳ chọn, khi nghe trên điện thoại/thiết bị khác).
// Đăng nhập kiểu PKCE (không cần client secret). Token chỉ nằm trong file này.
"use strict";

const AUTH_KEY = "spAuth";
const SCOPES = "user-read-currently-playing user-read-playback-state";
const AUTH_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const NOW_URL = "https://api.spotify.com/v1/me/player/currently-playing?additional_types=track,episode";

let backoffUntil = 0;
let refreshing = null;

// ---------- PKCE ----------
function b64url(buf) {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(len) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const arr = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(arr, (b) => chars[b % chars.length]).join("");
}

async function challengeOf(verifier) {
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

// ---------- tokens ----------
async function getClientId() {
  const { settings } = await chrome.storage.local.get("settings");
  return ((settings && settings.clientId) || "").trim();
}

async function postToken(params) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString()
  });
  let json = {};
  try { json = await res.json(); } catch (_) {}
  if (!res.ok) {
    throw new Error(`${json.error || "token_error"}: ${json.error_description || res.status}`);
  }
  return json;
}

async function saveTokens(tok, old) {
  const auth = {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || (old && old.refresh_token) || "",
    expires_at: Date.now() + Math.max(30, (tok.expires_in || 3600) - 30) * 1000
  };
  await chrome.storage.local.set({ [AUTH_KEY]: auth, spConnected: true });
  return auth;
}

async function dropAuth() {
  await chrome.storage.local.remove(AUTH_KEY);
  await chrome.storage.local.set({ spConnected: false });
}

async function refreshToken(auth) {
  const clientId = await getClientId();
  if (!clientId) return null;
  try {
    const tok = await postToken({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: auth.refresh_token
    });
    return (await saveTokens(tok, auth)).access_token;
  } catch (e) {
    if (String(e.message).includes("invalid_grant")) { // bị thu hồi quyền: phải kết nối lại
      await dropAuth();
      return null;
    }
    throw e;
  }
}

async function getAccessToken(force) {
  const got = await chrome.storage.local.get(AUTH_KEY);
  const auth = got[AUTH_KEY];
  if (!auth || !auth.refresh_token) return null;
  if (!force && auth.access_token && Date.now() < auth.expires_at) return auth.access_token;
  if (!refreshing) refreshing = refreshToken(auth).finally(() => { refreshing = null; });
  return refreshing;
}

async function connect() {
  const clientId = await getClientId();
  if (!clientId) throw new Error("Chưa nhập Client ID");
  const redirect = chrome.identity.getRedirectURL();
  const verifier = randomString(64);
  const state = randomString(16);
  const url = AUTH_URL + "?" + new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirect,
    scope: SCOPES,
    code_challenge_method: "S256",
    code_challenge: await challengeOf(verifier),
    state
  }).toString();

  const result = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  const u = new URL(result);
  if (u.searchParams.get("error")) throw new Error(u.searchParams.get("error"));
  if (u.searchParams.get("state") !== state) throw new Error("state không khớp");
  const code = u.searchParams.get("code");
  if (!code) throw new Error("Spotify không trả về code");

  const tok = await postToken({
    client_id: clientId,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirect,
    code_verifier: verifier
  });
  await saveTokens(tok, null);
}

// ---------- đang phát ----------
function parseNow(d) {
  if (!d) return { state: "idle" };
  const item = d.item;
  if (d.currently_playing_type === "ad" || !item) {
    return { state: "ok", playing: !!d.is_playing, title: "Advertisement", artist: "", album: "" };
  }
  const artist = (item.artists && item.artists.map((a) => a.name).join(", ")) ||
    (item.show && item.show.name) || "";
  return {
    state: "ok",
    playing: !!d.is_playing,
    title: item.name || "",
    artist,
    album: (item.album && item.album.name) || ""
  };
}

async function nowPlaying() {
  if (Date.now() < backoffUntil) return { state: "backoff" };
  try {
    let token = await getAccessToken(false);
    if (!token) return { state: "noauth" };
    let res = await fetch(NOW_URL, { headers: { Authorization: "Bearer " + token } });
    if (res.status === 401) {
      token = await getAccessToken(true);
      if (!token) return { state: "noauth" };
      res = await fetch(NOW_URL, { headers: { Authorization: "Bearer " + token } });
    }
    if (res.status === 204) return { state: "idle" }; // không có thiết bị nào đang phát
    if (res.status === 429) {
      backoffUntil = Date.now() + (Number(res.headers.get("Retry-After")) || 5) * 1000;
      return { state: "backoff" };
    }
    if (!res.ok) return { state: "error", error: "HTTP " + res.status };
    return parseNow(await res.json());
  } catch (e) {
    return { state: "error", error: String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "SP_POLL") {
    nowPlaying().then(sendResponse);
    return true;
  }
  if (msg.type === "SP_CONNECT") {
    connect()
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  }
  if (msg.type === "SP_DISCONNECT") {
    dropAuth().then(() => sendResponse({ ok: true }));
    return true;
  }
});

// ---------- Bridge: beat_bridge.py qua ws://127.0.0.1 -> các tab csTimer ----------
const ports = new Set();
let ws = null;
let wsPort = 0;
let retryTimer = 0;
let bridgeState = null; // off | connecting | on

function broadcast(msg) {
  for (const p of ports) {
    try { p.postMessage(msg); } catch (_) { ports.delete(p); }
  }
}

function setBridgeState(s) {
  if (s === bridgeState) return;
  bridgeState = s;
  if (s !== "on") broadcast({ type: "OFF" });
  chrome.storage.local.set({ rhythmInfo: { bridge: s } });
}

function closeSocket() {
  clearTimeout(retryTimer);
  const old = ws;
  ws = null;
  if (old) old.close();
}

function openSocket(port) {
  closeSocket();
  wsPort = port;
  setBridgeState("connecting");
  const sock = new WebSocket(`ws://127.0.0.1:${port}`);
  ws = sock;
  sock.onopen = () => { if (ws === sock) setBridgeState("on"); };
  sock.onmessage = (e) => {
    if (ws !== sock) return;
    let d;
    try { d = JSON.parse(e.data); } catch (_) { return; }
    if (d.type === "now") broadcast({ type: "NOW", now: d.now });
    else if (Array.isArray(d.bars)) broadcast({ type: "LV", bass: d.bass, bars: d.bars });
  };
  sock.onclose = () => {
    if (ws !== sock) return; // đã chủ động đóng
    ws = null;
    setBridgeState("connecting");
    retryTimer = setTimeout(syncBridge, 2000);
  };
}

// Chỉ kết nối khi có ít nhất một tab csTimer đang mở.
async function syncBridge() {
  const { settings } = await chrome.storage.local.get("settings");
  const port = Math.max(1024, Math.min(65535, Number(settings && settings.bridgePort) || 8765));
  if (!ports.size) { closeSocket(); setBridgeState("off"); return; }
  if (!ws || wsPort !== port) openSocket(port);
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "cst-rhythm") return;
  ports.add(port);
  port.onMessage.addListener((m) => { // cũng là nhịp tim giữ service worker thức
    if (m && m.cmd && ws && ws.readyState === 1) ws.send(JSON.stringify({ cmd: m.cmd }));
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    ports.delete(port);
    syncBridge();
  });
  syncBridge();
});

chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && ch.settings) syncBridge();
});

// Cho phép test tách hàm thuần ra khỏi service worker.
if (typeof globalThis !== "undefined") globalThis.__spTest = { challengeOf, parseNow, b64url };
