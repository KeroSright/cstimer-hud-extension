(function () {
  "use strict";

  const DEFAULTS = {
    enabled: true, showBars: true, opacity: 0.72, offsetY: 0, reservedRight: 360, clientId: "",
    bridgePort: 8765
  };
  const $ = (id) => document.getElementById(id);
  let settings = { ...DEFAULTS };
  let rhythmInfo = { bridge: "off" };

  function setMsg(text, isErr) {
    $("msg").textContent = text || "";
    $("msg").classList.toggle("err", !!isErr);
  }
  function render() {
    $("enabled").checked = settings.enabled;
    $("showBars").checked = settings.showBars;
    $("opacity").value = String(settings.opacity);
    $("opacityVal").textContent = Math.round(settings.opacity * 100) + "%";
    $("offsetY").value = String(settings.offsetY);
    $("offsetYVal").textContent = settings.offsetY + "px";
    $("reservedRight").value = String(settings.reservedRight);
    $("reservedRightVal").textContent = settings.reservedRight + "px";
    if (document.activeElement !== $("bridgePort")) $("bridgePort").value = String(settings.bridgePort);
    if (document.activeElement !== $("clientId")) $("clientId").value = settings.clientId || "";
  }

  function renderStatus(connected) {
    $("status").textContent = rhythmInfo.bridge === "on" ? "Đang lấy nhạc từ bridge."
      : connected ? "Spotify API: đã kết nối."
      : "Chưa thấy Spotify. Chạy start_bridge.bat rồi mở csTimer.";
  }

  function renderRhythm() {
    $("rhythmStatus").textContent = rhythmInfo.bridge === "on" ? "Đã kết nối bridge."
      : rhythmInfo.bridge === "connecting" ? "Đang chờ bridge..."
      : "Chưa kết nối (mở một tab csTimer).";
  }

  function save() {
    render();
    renderRhythm();
    try { chrome.storage.local.set({ settings }); } catch (_) {}
  }

  function bind(id, key, parse) {
    $(id).addEventListener("input", () => { settings[key] = parse($(id)); save(); });
  }
  bind("enabled", "enabled", (e) => e.checked);
  bind("showBars", "showBars", (e) => e.checked);
  bind("opacity", "opacity", (e) => Number(e.value));
  bind("offsetY", "offsetY", (e) => Number(e.value));
  bind("reservedRight", "reservedRight", (e) => Number(e.value));
  bind("clientId", "clientId", (e) => e.value.trim());
  $("bridgePort").addEventListener("change", () => {
    settings.bridgePort = Math.max(1024, Math.min(65535, Number($("bridgePort").value) || 8765));
    save();
  });

  // ---- Spotify API ----
  $("redirect").value = chrome.identity.getRedirectURL();
  $("copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("redirect").value); setMsg("Đã sao chép Redirect URI."); }
    catch (_) { $("redirect").select(); setMsg("Bấm Ctrl+C để sao chép."); }
  });

  $("connect").addEventListener("click", async () => {
    if (!settings.clientId) { setMsg("Hãy dán Client ID trước.", true); return; }
    await chrome.storage.local.set({ settings }); // lưu Client ID trước khi mở cửa sổ đăng nhập
    setMsg("Đang mở cửa sổ đăng nhập Spotify...");
    try {
      const r = await chrome.runtime.sendMessage({ type: "SP_CONNECT" });
      if (r && r.ok) setMsg("Đã kết nối.");
      else setMsg((r && r.error) || "Không kết nối được.", true);
    } catch (_) {
      setMsg("Cửa sổ đăng nhập đã mở. Xong thì mở lại popup để xem trạng thái.");
    }
  });

  $("disconnect").addEventListener("click", async () => {
    await chrome.runtime.sendMessage({ type: "SP_DISCONNECT" });
    setMsg("Đã ngắt kết nối.");
  });

  function refresh() {
    chrome.storage.local.get(["settings", "spConnected", "rhythmInfo"], (r) => {
      settings = { ...DEFAULTS, ...(r.settings || {}) };
      rhythmInfo = r.rhythmInfo || rhythmInfo;
      render();
      renderStatus(!!r.spConnected);
      renderRhythm();
    });
  }
  refresh();

  function refreshLive() {
    chrome.storage.local.get(["spConnected", "rhythmInfo"], (r) => {
      rhythmInfo = r.rhythmInfo || rhythmInfo;
      renderStatus(!!r.spConnected);
      renderRhythm();
    });
  }
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && (ch.spConnected || ch.rhythmInfo)) refreshLive();
  });
  setInterval(refreshLive, 2000);
})();
