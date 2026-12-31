// Schreibt den eigenen Text zur gespielten Map in den Team-Chat, sobald feststeht, welche Map drankommt.
// Die Texte stehen im Menü am Symbol unter "Map Positions". Ist die Zeile der Map leer oder der Schalter dort aus, passiert nichts.
// Pro Match höchstens einmal, auch nach dem Neuladen oder mit mehreren Tabs. Nutzt die Helfer aus matchdata.js und content.js.

const MAP_WAIT_STATES = ["SCHEDULED", "CHECK_IN", "CAPTAIN_PICK", "SUBSTITUTION", "VOTING"];
const MAP_SEND_STATES = ["VOTING", "CONFIGURING", "READY"];    // danach läuft das Match schon
const MAP_EDIT_PAUSE = 3000;               // so lange nach dem letzten Tippen im Menü nichts senden, der Text könnte halb fertig sein

let mapTexts = {};                         // "dust2" -> Text
let mapTextsOn = false;                    // Schalter im Menü, wird unten geladen
let mapRoom = null, mapDone = false, mapMember = false, mapTries = 0, mapPause = 0, mapEdited = 0;
let mapVoting = null, mapBusy = false, mapScan = 0, mapTimer = 0;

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

const hasMapTexts = () => mapTextsOn && Object.values(mapTexts).some((text) => (text || "").trim());

// Alle Namen, unter denen Faceit eine Map führt
const mapNames = (info) => [info.class_name, info.game_map_id, info.guid, info.name].filter(Boolean);

const pickedMap = (match) => {
  const map = (match.voting || {}).map || {};
  const picked = (map.pick || [])[0];
  return picked ? mapNames({ guid: picked, ...(map.entities || []).find((e) => e.guid === picked) }) : null;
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
    return mapNames({ ...map.properties, ...map });
  } catch (e) { return null; }               // dann eben über die Match-Daten
}

// "de_dust2" -> "dust2", auch für Varianten wie "de_ancient_night"
function mapKey(names) {
  const short = names.map((name) => String(name).toLowerCase().replace(/^[a-z]+_/, "").replace(/\s+/g, ""));
  return Object.keys(mapTexts).find((key) => short.some((name) => name === key || name.startsWith(key + "_"))) || short[0];
}

// Immer frisch von Faceit: die Match-Daten darf der Browser sonst 60 Sekunden lang aus seinem Zwischenspeicher nehmen
async function readJson(url) {
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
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

// Ist der Chat zugeklappt, öffnet ihn das Plugin außerhalb des Bildschirms. Man sieht davon nichts.
// Rückgabe: Funktion, die alles wieder so zuklappt, wie es war.
async function openTeamChat() {
  const undo = [];
  let panel = null;
  if (!teamChatToggle()) {
    const open = document.querySelector('[class*="MainHeader__ChatButtonContainer"]');
    if (open) {
      const hider = new MutationObserver((changes) => {    // greift, bevor der Browser das Fenster zeichnet
        for (const node of changes.flatMap((c) => [...c.addedNodes])) {
          if (panel || node.nodeType !== 1 || !node.isConnected) continue;
          if (!node.matches('[class*="ChatSection__Container"]') && !node.querySelector('[class*="ChatSection__Container"]')) continue;
          panel = node;                    // nur das neu eingefügte Fenster, nie etwas, das vorher schon da war
          panel.style.setProperty("position", "fixed", "important");
          panel.style.setProperty("left", "-10000px", "important");
        }
      });
      hider.observe(document.documentElement, { childList: true, subtree: true });
      open.click();
      await waitUntil(teamChatToggle, 5000);
      hider.disconnect();
      undo.push(() => {
        // Der Knopf zum Schließen sitzt im oberen Chat, also in dem ohne den Team-Chat-Knopf
        const room = [...document.querySelectorAll('[class*="ChatSection__Container"]')].find((s) => !s.querySelector('[class*="ChatSection__TeamCollapseButton"]'));
        const close = room && room.querySelector('[class*="ChatSection__Collapse"]');
        if (close) close.click();
      });
    }
  }
  const toggle = teamChatToggle();
  if (toggle && toggle.getAttribute("aria-expanded") === "false") {
    toggle.click();
    undo.unshift(() => { const now = teamChatToggle(); if (now && now.getAttribute("aria-expanded") === "true") now.click(); });
  }
  await waitUntil(teamChatInput, 10000);
  return () => {
    const input = teamChatInput();
    if (!input || (!input.value.trim() && document.activeElement !== input)) undo.forEach((step) => step());    // nicht zuklappen, wenn der Spieler dort gerade schreibt
    if (panel) for (const name of ["position", "left"]) panel.style.removeProperty(name);    // nie unsichtbar zurücklassen
  };
}

const SENT_STORE = "mapTextSent";          // IDs der letzten Matches, in denen der Text schon geschrieben wurde
const readSent = async () => (await chrome.storage.local.get({ [SENT_STORE]: [] }))[SENT_STORE];
async function markSent(id, sent) {
  const others = (await readSent()).filter((x) => x !== id);
  await chrome.storage.local.set({ [SENT_STORE]: (sent ? [...others, id] : others).slice(-30) });
}

// true = geschrieben, false = hat nicht geklappt, null = gerade nicht möglich
async function sendToTeamChat(id, text) {
  const restore = await openTeamChat();
  try { return await typeIntoTeamChat(id, text); }
  finally { restore(); }
}

async function typeIntoTeamChat(id, text) {
  const input = teamChatInput();
  if (!input) return false;
  if (input.value.trim()) return null;     // der Spieler tippt gerade selbst
  if (roomId() !== id || !hasMapTexts()) return null;    // inzwischen ausgeschaltet
  await markSent(id, true);                // vor dem Absenden merken: lieber einmal zu wenig als doppelt
  if (input.value.trim() || !input.isConnected || roomId() !== id) { await markSent(id, false); return null; }
  // Eintragen und Absenden ohne Pause: der Browser zeichnet dazwischen nicht, der Text blitzt also nicht im Feld auf
  const pressEnter = () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  setNativeValue(input, text + " ");       // Leerzeichen am Ende schließt Faceits Vorschlagsliste für Emojis und Namen, Faceit schneidet es ab
  const written = input.value.trim();
  for (let i = 0; i < 5; i++) await null;  // Faceits Seite übernimmt den Text
  pressEnter();
  await steadyWait(50);
  // Beim Absenden leert Faceit das Feld sofort. Steht der Text noch da, kam Enter zu früh.
  if (input.value.trim() === written) pressEnter();
  const left = await waitUntil(() => !input.value.trim(), 3000);
  if (left) await steadyWait(6000);  // lehnt Faceit ab, steht der Text nach ein paar Sekunden wieder im Feld
  if (input.value.trim() !== written) return true;
  setNativeValue(input, "");
  await markSent(id, false);
  return false;
}

function showMapTextSent() {
  if (!working()) notice(say("mapTextSent"), "", 5000);    // nie stören, solange das Plugin arbeitet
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
    const vote = mapVoting === id ? votedMap(id) : null;    // während der Mapwahl beides gleichzeitig abfragen
    const match = await readJson("/api/match/v2/match/" + id);
    if (match.state === "VOTING") mapVoting = id;
    if (!MAP_WAIT_STATES.includes(match.state) && !MAP_SEND_STATES.includes(match.state)) return finish();
    if (!mapMember) {
      const me = mapUser = mapUser || (await readJson("/api/users/v1/sessions/me")).id;
      const players = Object.values(match.teams || {}).flatMap((t) => [...(t.roster || []), ...(t.substitutes || []), ...(t.coaches || [])]);
      if (players.length && !players.some((p) => p.id === me)) return finish();    // nur Zuschauer
      mapMember = true;
    }
    const map = pickedMap(match) || (match.state === "VOTING" ? await (vote || votedMap(id)) : null);
    if (!map || !MAP_SEND_STATES.includes(match.state)) return again(match.state === "SCHEDULED" ? 30000 : match.state === "VOTING" ? 300 : 1000);
    const key = mapKey(map);
    const text = (mapTexts[key] || "").trim();
    if (!text) return finish();
    // Sperre über alle Faceit-Tabs, damit nicht zwei gleichzeitig schreiben
    const sent = await navigator.locks.request("convert-lobby-map-text", { ifAvailable: true }, async (lock) => {
      if (!lock) return null;
      if ((await readSent()).includes(id)) return "already";
      return sendToTeamChat(id, text);
    });
    if (sent === "already") return finish();
    if (sent) { finish(); showMapTextSent(); return; }
    if (sent === false && ++mapTries >= 10) return finish();
    again(sent === false ? 3000 : 1000);
  } catch (e) {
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

chrome.storage.local.get({ mapTexts: {}, mapTextsOn: true }).then((saved) => { mapTextsOn = saved.mapTextsOn !== false; setMapTexts(saved.mapTexts); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !(changes.mapTexts || changes.mapTextsOn)) return;
  if (changes.mapTexts) mapEdited = Date.now();
  if (changes.mapTextsOn) mapTextsOn = changes.mapTextsOn.newValue !== false;
  setMapTexts(changes.mapTexts ? changes.mapTexts.newValue : mapTexts);
});
