// Nimmt ein gefundenes Match automatisch an, wenn "Auto-accept match" im Menü am Symbol eingeschaltet ist.
// Nutzt die Helfer aus i18n.js und content.js.

const ACCEPT_TEXT = uiText(/^\s*accept\s*$/i, "is", "accept");
const ACCEPT_MATCH_TEXT = uiText(/^\s*accept match\s*$/i, "is", "acceptMatch");
// Texte im Match-Fenster. Faceit hat zwei Fassungen: "Confirm your match for the …" und "Time left to accept"
const MATCH_WINDOW_TEXT = uiText(/^\s*(match ready|confirm your match|time left to accept)\s*$/i, "is", "matchReady", "confirmMatch", "timeToAccept");
const withoutTime = (el) => (el.textContent || "").replace(/\d+:\d+\s*$/, "").trim();
const isDisabled = (b) => b.disabled || b.getAttribute("aria-disabled") === "true";

// "Accept" steht auch bei Freundschafts- und Party-Einladungen. Deshalb zählt nur der Button,
// der direkt zu einem Text aus dem Match-Fenster oder zu "Accept match" (Suchleiste) gehört.
function findMatchAccept() {
  const buttons = [...document.querySelectorAll("button, [role=button]")].filter(visible);
  const accepts = buttons.filter((b) => ACCEPT_TEXT.test(b.textContent));
  if (accepts.length) {
    const markers = [...document.querySelectorAll("span, strong, b, p, div, h1, h2, h3, h4, h5, h6")].filter((el) =>
      !el.firstElementChild && visible(el) && (MATCH_WINDOW_TEXT.test(el.textContent) || ACCEPT_MATCH_TEXT.test(el.textContent)));
    for (const marker of markers) {
      for (let box = marker.parentElement; box && box !== document.body; box = box.parentElement) {
        // Symbol-Buttons wie das X zählen nicht. Ein Button ganz ohne Beschriftung lädt gerade.
        const inBox = buttons.filter((b) => box.contains(b) && (b.textContent.trim() || !(b.title || b.getAttribute("aria-label"))));
        if (!inBox.length && box.getAttribute("role") !== "dialog") continue;
        const hit = inBox.find((b) => accepts.includes(b) && !isDisabled(b));
        if (hit) return hit;
        break;
      }
    }
  }
  return buttons.find((b) => ACCEPT_MATCH_TEXT.test(withoutTime(b)) && !isDisabled(b));
}

const ACCEPT_DELAY = 5;    // Sekunden vom Fund bis zum Annehmen
let autoAccept = false, lastScan = 0, scanTimer = 0, lastSeen = 0, lastTry = 0, tries = 0;
let countdown = null;      // Zeitgeber, solange die Wartezeit läuft
let ownStatus = null;      // Text, den diese Datei auf den Plugin-Button geschrieben hat

// Zeigt den Stand auf dem Plugin-Button, aber nie über einer Meldung vom Lobby-Erstellen
function showAcceptStatus(text) {
  if (statusText && statusText !== ownStatus) { ownStatus = null; return; }
  if (text === statusText) return;
  ownStatus = text;
  setStatus(text);
}

function stopCountdown() {
  if (countdown) countdown.forEach(clearTimeout);
  countdown = null;
  showAcceptStatus(null);
}

function startCountdown() {
  const show = (left) => showAcceptStatus("Match found, accepting in " + left + " s");
  log("Match gefunden, nehme in", ACCEPT_DELAY, "Sekunden an.");
  show(ACCEPT_DELAY);
  // Alle Zeitgeber sofort stellen: hintereinander gestellte bremst Chrome im Hintergrund stark aus
  countdown = Array.from({ length: ACCEPT_DELAY }, (_, i) => setTimeout(() => {
    if (!findMatchAccept()) { log("Match-Fenster ist weg, Wartezeit beendet."); stopCountdown(); return; }
    lastSeen = Date.now();
    const left = ACCEPT_DELAY - 1 - i;
    if (left) show(left);
    else { countdown = null; tryAccept(); }
  }, (i + 1) * 1000));
}

async function tryAccept() {
  const button = findMatchAccept();
  if (!button || tries >= 6) return;
  lastTry = Date.now();
  tries++;
  log("Nehme Match an. Versuch", tries);
  showAcceptStatus("Accepting match…");
  setTimeout(() => { if (!countdown) showAcceptStatus(null); checkMatch(); }, 1600);   // Status aufräumen, bei Bedarf neuer Versuch
  if (tries % 2) button.click();
  else if (document.hidden || (statusText && statusText !== ownStatus)) realClick(button);
  else { await trustedClick(button); detachDebugger(); }    // echter Mausklick, falls der einfache nicht reicht
}

function checkMatch() {
  lastScan = Date.now();
  if (!autoAccept || countdown || !findMatchAccept()) return;
  const isNew = Date.now() - lastSeen > 5000;               // länger nichts zu sehen: neues Match
  lastSeen = Date.now();
  if (isNew) { tries = 0; startCountdown(); }
  else if (!tries) startCountdown();
  else if (Date.now() - lastTry >= 1500) tryAccept();       // Faceit Zeit zum Reagieren geben
}

// Beobachter statt Intervall: Chrome bremst Intervalle in Tabs im Hintergrund auf bis zu eine Minute
const matchObserver = new MutationObserver(() => {
  if (scanTimer) return;
  const wait = 250 - (Date.now() - lastScan);
  if (wait <= 0) checkMatch();
  else scanTimer = setTimeout(() => { scanTimer = 0; checkMatch(); }, wait);
});

function setAutoAccept(on) {
  autoAccept = on;
  matchObserver.disconnect();
  if (!on) { stopCountdown(); return; }
  matchObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ["class", "style", "hidden", "open"] });
  checkMatch();
}

chrome.storage.local.get({ autoAccept: false }).then((saved) => setAutoAccept(saved.autoAccept));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.autoAccept) setAutoAccept(!!changes.autoAccept.newValue);
});
