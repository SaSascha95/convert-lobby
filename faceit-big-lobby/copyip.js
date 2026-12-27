// Kopiert den Verbindungsbefehl des Match-Servers ("connect IP:Port"), sobald der Server bereit ist.
// Läuft ganz im Hintergrund über die Match-Daten, ohne auf der Seite etwas anzuklicken.
// Nur wenn "Auto-copy server IP" im Menü am Symbol eingeschaltet ist. Nutzt die Helfer aus i18n.js und content.js.

const CONNECT_TEXT = uiText(/^\s*connect to server\s*$/i, "is", "connectServer");
const roomId = () => (location.pathname.match(/\/room\/([\w-]+)/) || [])[1] || null;
// "Mit Server verbinden" zeigt Faceit nur Spielern dieses Matches und erst, wenn der Server steht
const findConnectButton = () => [...document.querySelectorAll("button, [role=button]")].find((b) => visible(b) && CONNECT_TEXT.test(b.textContent));

let autoCopyIp = false, copyBusy = false, copyDoneFor = null, copyTries = 0, copyTriesFor = null;
let copyScan = 0, copyTimer = 0, copyPause = 0;

// Dieselben Match-Daten, die auch die Faceit-Seite lädt. Die Server-Adresse steht nur für Mitspieler darin.
async function readServerCommand(id) {
  try {
    const res = await fetch("/api/match/v2/match/" + id, { credentials: "include" });
    const data = await res.json();
    const server = ((data.payload || {}).clientCustom || {}).server || {};
    // Der Text landet in der CS2-Konsole: nur eine echte Adresse durchlassen
    if (/^[\w.-]+$/.test(server.ip || "") && /^\d{1,5}$/.test(String(server.port || ""))) return "connect " + server.ip + ":" + server.port;
    // Nur Feldnamen, keine Werte: reicht, um zu sehen, wo Faceit die Adresse ablegt
    const names = (o) => o && typeof o === "object" ? Object.keys(o).join(", ") || "leer" : "fehlt";
    const match = data.payload;
    log("Server-IP: nicht in den Match-Daten. Antwort", res.status, "| Status:", (match || {}).status,
      "| payload:", names(match), "| clientCustom:", names((match || {}).clientCustom), "| server:", names(((match || {}).clientCustom || {}).server));
  } catch (e) { log("Server-IP: Match-Daten nicht lesbar:", e.message); }
  return null;
}

// Geht auch, wenn der Tab im Hintergrund ist (navigator.clipboard braucht dagegen den Fokus)
function copyToClipboard(text) {
  let filled = false;
  const fill = (e) => { e.clipboardData.setData("text/plain", text); e.preventDefault(); e.stopImmediatePropagation(); filled = true; };
  window.addEventListener("copy", fill, true);
  try { return document.execCommand("copy") && filled; }
  catch (e) { return false; }
  finally { window.removeEventListener("copy", fill, true); }
}

function showCopied() {
  if (statusText) return;                  // nie über einer anderen Meldung
  const text = "Server IP copied";
  setStatus(text, "", true);
  setTimeout(() => { if (statusText === text) setStatus(null); }, 5000);
}

async function checkServer() {
  copyScan = Date.now();
  const id = autoCopyIp && !copyBusy && roomId();
  if (!id || id === copyDoneFor) return;
  if (id !== copyTriesFor) { copyTriesFor = id; copyTries = 0; copyPause = 0; }
  if (copyTries >= 6 || Date.now() < copyPause || !findConnectButton()) return;
  copyBusy = true;
  copyPause = Date.now() + 10000;          // klappt es nicht, erst nach 10 Sekunden neu versuchen (der Countdown der Seite löst ständig Prüfungen aus)
  try {
    const command = await readServerCommand(id);
    if (!command || !copyToClipboard(command)) {
      if (command) log("Server-IP: gelesen, aber Chrome hat das Kopieren nicht erlaubt.");
      copyTries++;
      setTimeout(checkServer, 10100);
      return;
    }
    copyDoneFor = id;                      // einmal pro Match, nach dem Neuladen der Seite wieder
    log("Server-IP kopiert.");
    showCopied();
  } finally { copyBusy = false; }
}

// Beobachter statt Intervall, weil Chrome Intervalle in Tabs im Hintergrund stark bremst
const serverObserver = new MutationObserver(() => {
  if (copyTimer || !roomId() || roomId() === copyDoneFor) return;
  const wait = 500 - (Date.now() - copyScan);
  if (wait <= 0) checkServer();
  else copyTimer = setTimeout(() => { copyTimer = 0; checkServer(); }, wait);
});

function setAutoCopyIp(on) {
  autoCopyIp = on;
  serverObserver.disconnect();
  if (!on) return;
  serverObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  checkServer();
}

chrome.storage.local.get({ autoCopyIp: false }).then((saved) => setAutoCopyIp(saved.autoCopyIp));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.autoCopyIp) setAutoCopyIp(!!changes.autoCopyIp.newValue);
});
