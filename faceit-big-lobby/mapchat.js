// Schreibt den eigenen Text zur gespielten Map in den Team-Chat, sobald feststeht, welche Map drankommt.
// Die Texte stehen im Menü am Symbol unter "Map Positions". Ist die Zeile der Map leer, passiert nichts.
// Pro Match höchstens einmal, auch nach dem Neuladen oder mit mehreren Tabs. Nutzt die Helfer aus content.js, copyip.js und avgkills.js.

const MAP_WAIT_STATES = ["SCHEDULED", "CHECK_IN", "CAPTAIN_PICK", "SUBSTITUTION", "VOTING"];
const MAP_SEND_STATES = ["VOTING", "CONFIGURING", "READY"];    // danach läuft das Match schon
const MAP_EDIT_PAUSE = 3000;               // so lange nach dem letzten Tippen im Menü nichts senden, der Text könnte halb fertig sein

let mapTexts = {};                         // "dust2" -> Text
let mapRoom = null, mapDone = false, mapMember = false, mapTries = 0, mapPause = 0, mapEdited = 0;
let seenMap = null, mapBusy = false, mapScan = 0, mapTimer = 0;

let mapUser = null;                        // eigene Spieler-ID, ändert sich nicht

// Wartet auch dann pünktlich, wenn der Tab im Hintergrund ist: der Wecker läuft im Hintergrund-Skript
const steadyWait = (ms) => Promise.race([
  chrome.runtime.sendMessage({ type: "wait", ms }).then((r) => r && r.ok ? null : sleep(ms), () => sleep(ms)),
  sleep(ms)
]);
async function waitUntil(fn, timeout, step = 50) {
  const end = Date.now() + timeout;
  let value;
  while (!(value = fn()) && Date.now() < end) await steadyWait(step);
  return value || null;
}

const hasMapTexts = () => Object.values(mapTexts).some((text) => (text || "").trim());

const pickedMap = (match) => {
  const map = (match.voting || {}).map || {};
  const picked = (map.pick || [])[0];
  return picked ? ((map.entities || []).find((e) => e.guid === picked) || {}).class_name || picked : null;
};

// Während der Mapwahl: der laufende Stand der Abstimmung. Die Match-Daten nennen die Map erst etwas später.
async function votedMap(id) {
  try {
    const vote = await readJson("/api/democracy/v1/match/" + id);
    const maps = ((vote.tickets || []).find((t) => t.entity_type === "map") || {}).entities || [];
    const left = maps.filter((e) => e.status !== "drop");
    // Gewählt, oder als einzige von mehreren nicht gestrichen
    const map = maps.find((e) => e.status === "pick") || (maps.length > 1 && left.length === 1 ? left[0] : null);
    if (!map) return null;
    const info = { ...map.properties, ...map };
    return info.class_name || info.guid || null;
  } catch (e) { return null; }               // dann eben über die Match-Daten
}

// "de_dust2" -> "dust2", auch für Varianten wie "de_ancient_night"
function mapKey(map) {
  const name = String(map).toLowerCase().replace(/^[a-z]+_/, "");
  return Object.keys(mapTexts).find((key) => name === key || name.startsWith(key + "_")) || name;
}

async function readJson(url) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error("Antwort " + res.status);
  return (await res.json()).payload || {};
}

// Nur der Team-Chat hat diesen Knopf zum Einklappen. Daran erkennt man ihn in jeder Sprache, der Chat für alle wird nie angefasst.
const teamChatToggle = () => document.querySelector('[class*="ChatSection__TeamCollapseButton"]');
function teamChatInput() {
  const toggle = teamChatToggle();
  const box = toggle && toggle.closest('[class*="ChatSection__Container"]');
  const input = box && [...box.querySelectorAll('textarea[enterkeyhint="send"]')].pop();
  return input && !input.disabled && !input.readOnly ? input : null;    // gesperrt, solange der Chat noch verbindet
}

async function openTeamChat() {
  if (!teamChatToggle()) {
    const open = document.querySelector('[class*="MainHeader__ChatButtonContainer"]');    // Chat ist zugeklappt, z. B. im schmalen Fenster
    if (open) open.click();
    await waitUntil(teamChatToggle, 5000);
  }
  const toggle = teamChatToggle();
  if (toggle && toggle.getAttribute("aria-expanded") === "false") toggle.click();
  return waitUntil(teamChatInput, 10000);
}

const SENT_STORE = "mapTextSent";          // IDs der letzten Matches, in denen der Text schon geschrieben wurde
const readSent = async () => (await chrome.storage.local.get({ [SENT_STORE]: [] }))[SENT_STORE];
async function markSent(id, sent) {
  const others = (await readSent()).filter((x) => x !== id);
  await chrome.storage.local.set({ [SENT_STORE]: (sent ? [...others, id] : others).slice(-30) });
}

// true = geschrieben, false = hat nicht geklappt, null = gerade nicht möglich
async function sendToTeamChat(id, text) {
  const input = await openTeamChat();
  if (!input) { log("Map-Text: Team-Chat nicht gefunden oder gesperrt. Team-Chat da:", !!teamChatToggle()); return false; }
  if (input.value.trim()) return null;     // der Spieler tippt gerade selbst
  if (roomId() !== id) return null;
  setNativeValue(input, text + " ");       // Leerzeichen am Ende schließt Faceits Vorschlagsliste für Emojis und Namen, Faceit schneidet es ab
  await steadyWait(50);
  const written = input.value.trim();
  if (!written || !input.isConnected || roomId() !== id) return null;
  await markSent(id, true);                // vor dem Absenden merken: lieber einmal zu wenig als doppelt
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  log("Map-Text abgeschickt |", new Date().toLocaleTimeString());
  const left = await waitUntil(() => !input.value.trim(), 3000);
  if (left) await steadyWait(6000);  // lehnt Faceit ab, steht der Text nach ein paar Sekunden wieder im Feld
  if (input.value.trim() !== written) return true;
  setNativeValue(input, "");
  await markSent(id, false);
  log("Map-Text: Faceit hat die Nachricht nicht angenommen.");
  return false;
}

function showMapTextSent() {
  if (statusText) return;                  // nie über einer anderen Meldung
  const text = "Map text sent to team chat";
  setStatus(text, "", true);
  setTimeout(() => { if (statusText === text) setStatus(null); }, 5000);
}

async function checkMapText() {
  mapScan = Date.now();
  const id = isCs2Room() && hasMapTexts() && roomId();
  if (!id) return;
  if (id !== mapRoom) { mapRoom = id; mapDone = mapMember = false; mapTries = mapPause = 0; }
  if (mapBusy || mapDone || Date.now() < mapPause) return;
  mapBusy = true;
  const finish = () => { if (mapRoom === id) mapDone = true; };
  const again = (ms) => { mapPause = Date.now() + ms; steadyWait(ms + 20).then(checkMapText); };
  try {
    const wait = mapEdited + MAP_EDIT_PAUSE - Date.now();
    if (wait > 0) return again(wait);
    if ((await readSent()).includes(id)) return finish();
    const match = await readJson("/api/match/v2/match/" + id);
    if (!MAP_WAIT_STATES.includes(match.state) && !MAP_SEND_STATES.includes(match.state)) return finish();
    if (!mapMember) {
      const me = mapUser = mapUser || (await readJson("/api/users/v1/sessions/me")).id;
      const players = Object.values(match.teams || {}).flatMap((t) => [...(t.roster || []), ...(t.substitutes || []), ...(t.coaches || [])]);
      if (players.length && !players.some((p) => p.id === me)) return finish();    // nur Zuschauer
      mapMember = true;
    }
    const map = pickedMap(match) || (match.state === "VOTING" ? await votedMap(id) : null);
    if (!map || !MAP_SEND_STATES.includes(match.state)) return again(match.state === "SCHEDULED" ? 30000 : match.state === "VOTING" ? 500 : 1000);
    const key = mapKey(map);
    if (seenMap !== id) { seenMap = id; log("Map-Text: Map steht fest:", key, "| Stand:", match.state, "|", new Date().toLocaleTimeString()); }
    const text = (mapTexts[key] || "").trim();
    if (!text) { log("Map-Text: für", key, "ist nichts eingetragen."); return finish(); }
    // Sperre über alle Faceit-Tabs, damit nicht zwei gleichzeitig schreiben
    const sent = await navigator.locks.request("convert-lobby-map-text", { ifAvailable: true }, async (lock) => {
      if (!lock) return null;
      if ((await readSent()).includes(id)) return "already";
      return sendToTeamChat(id, text);
    });
    if (sent === "already") return finish();
    if (sent) { log("Map-Text für", key, "ist im Team-Chat."); finish(); showMapTextSent(); return; }
    if (sent === false && ++mapTries >= 10) return finish();
    again(sent === false ? 3000 : 1000);
  } catch (e) {
    log("Map-Text: Match-Daten nicht lesbar:", e.message);
    if (++mapTries >= 10) return finish();
    again(Math.min(1000 * 2 ** mapTries, 15000));
  } finally {
    mapBusy = false;
    if (roomId() !== id) setTimeout(checkMapText, 0);    // inzwischen ein anderer Matchroom offen
  }
}

// Beobachter zusätzlich zu den Zeitgebern, weil Chrome Zeitgeber in Tabs im Hintergrund stark bremst
const mapObserver = new MutationObserver(() => {
  if (mapTimer || !isCs2Room() || (mapDone && roomId() === mapRoom)) return;
  mapTimer = setTimeout(() => { mapTimer = 0; checkMapText(); }, Math.max(0, 500 - (Date.now() - mapScan)));
});

function setMapTexts(texts) {
  mapTexts = texts || {};
  mapDone = false;                         // geänderte Texte gelten auch noch für das offene Match
  mapObserver.disconnect();
  if (!hasMapTexts()) return;
  mapObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  checkMapText();
}

chrome.storage.local.get({ mapTexts: {} }).then((saved) => setMapTexts(saved.mapTexts));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.mapTexts) return;
  mapEdited = Date.now();
  setMapTexts(changes.mapTexts.newValue);
});
