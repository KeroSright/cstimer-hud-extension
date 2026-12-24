(function () {
const $ = (id) => document.getElementById(id);
const btnHud = $("toggle-hud");
const btnStroke = $("toggle-stroke");
const btnReset = $("reset-pace");
const statusEl = $("hudStatus");

function sendToActiveTab(message, cb) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.id) return cb && cb(null);
    chrome.tabs.sendMessage(tab.id, message, (resp) => {
      if (chrome.runtime.lastError) return cb && cb(null);
      cb && cb(resp);
    });
  });
}

function setConnected(ok) {
  [btnHud, btnStroke, btnReset].forEach((b) => (b.disabled = !ok));
  if (!ok) statusEl.textContent = "Open a cstimer.net tab to use these controls.";
}

function render(resp) {
  if (!resp) return setConnected(false);
  setConnected(true);
  if (typeof resp.visible === "boolean") btnHud.textContent = `HUD Panel: ${resp.visible ? "ON" : "OFF"}`;
  if (typeof resp.strokeEnabled === "boolean") btnStroke.textContent = `Timer Stroke: ${resp.strokeEnabled ? "ON" : "OFF"}`;
}

btnHud.addEventListener("click", () => sendToActiveTab({ type: "TOGGLE_HUD" }, render));
btnStroke.addEventListener("click", () => sendToActiveTab({ type: "TOGGLE_STROKE" }, render));
btnReset.addEventListener("click", () => {
  sendToActiveTab({ type: "RESET_PACE" }, (resp) => {
    render(resp);
    if (resp && resp.ok) {
      statusEl.textContent = "Pace reset.";
      setTimeout(() => (statusEl.textContent = ""), 1500);
    }
  });
});

sendToActiveTab({ type: "GET_STATE" }, render);
})();
