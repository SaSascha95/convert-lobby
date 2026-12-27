// Matchroom: zeigt unter jedem Spielernamen die durchschnittlichen Kills und den Schaden pro Runde (ADR)
// der letzten 20 Matches (CS2, 5v5). Beides kommt aus derselben Antwort von Faceit.
// Einzeln abschaltbar im Menü am Symbol unter "Overlay". Ist beides aus, fragt es nichts bei Faceit ab.
// Hängt dafür eine eigene Zeile unter den Namen, das Aussehen steht in avgkills.css.
// Nutzt die Helfer aus content.js und copyip.js.

const KILL_MATCHES = 20;
const STATS_CLASS = "convert-lobby-stats";
// Farben der Zahlen: unter dem ersten Wert rot, dann ab hier orange, gelb, grün
const STATS_LEVELS = {
  kills: [12, 15, 18],
  adr: [65, 75, 85]
};
const KILL_CACHE_TIME = 60 * 60 * 1000;

// Spieler-ID -> { kills, adr, time }; kills und adr fehlen, wenn es keine Werte gibt. Bleibt beim Neuladen des Tabs erhalten.
const KILL_STORE = "convertLobbyStats";
let killCache = new Map();
try { killCache = new Map(JSON.parse(sessionStorage.getItem(KILL_STORE) || "[]")); } catch (e) { /* neu anfangen */ }
function rememberKills(id, stats) {
  killCache.delete(id);
  killCache.set(id, { ...stats, time: Date.now() });
  try { sessionStorage.setItem(KILL_STORE, JSON.stringify([...killCache].slice(-100))); } catch (e) { /* nur im Speicher */ }
}

const shown = { avgKills: false, avgDamage: false };    // Schalter im Menü, werden unten geladen
const statsOn = () => shown.avgKills || shown.avgDamage;
let killRoom = null, killPlayers = new Map(), rosterTries = 0, rosterPause = 0;
let killBusy = false, killFails = 0, killPause = 0, killScan = 0, killTimer = 0;
let statsWaitUntil = 0;                    // vorher keine Statistik abfragen, sonst lehnt Faceit ab

const isCs2Room = () => /\/cs2\/room\//i.test(location.pathname);

// Name -> Spieler-ID für beide Teams
async function readRoster(id) {
  const res = await fetch("/api/match/v2/match/" + id, { credentials: "include" });
  if (!res.ok) throw new Error("Match-Daten, Antwort " + res.status);
  const teams = ((await res.json()).payload || {}).teams || {};
  return new Map(Object.values(teams).flatMap((t) => t.roster || []).map((p) => [p.nickname, p.id]));
}

// Schneller Weg: Faceits Match-Statistik erlaubt 40 Abfragen in 10 Sekunden, also alle zehn Spieler auf einmal.
// Faceit beantwortet sie nur mit size=30. Ergebnis wie readKills, null wenn es nicht klappt (dann übernimmt der langsame Weg).
async function readKillsFast(playerId) {
  try {
    const res = await fetch("/api/stats/v1/stats/time/users/" + playerId + "/games/cs2?page=0&size=30&game_mode=5v5", { credentials: "include" });
    if (!res.ok) return null;
    const matches = await res.json();
    if (!Array.isArray(matches)) return null;
    const last = matches.slice(0, KILL_MATCHES);       // neueste zuerst
    if (!last.length) return {};
    // Faceits Feldnummern: i6 = Kills, i20 = Schaden, i12 = gespielte Runden
    if (!last.some((m) => m.i6 !== undefined)) return null;
    const total = (field) => last.reduce((sum, m) => sum + (Number(m[field]) || 0), 0);
    const roundsPlayed = total("i12"), damage = total("i20");
    if (!damage || !roundsPlayed) return null;
    return { kills: (total("i6") / last.length).toFixed(1), adr: (damage / roundsPlayed).toFixed(1) };
  } catch (e) { return null; }
}

// Langsamer Weg: Faceit erlaubt hier nur wenige Abfragen pro Zeitfenster (etwa 6 in 20 Sekunden) und nennt den Rest in den Headern.
// Eine Abfrage bleibt immer für die Seite selbst übrig.
function noteStatsLimit(res) {
  const left = parseInt(res.headers.get("ratelimit-remaining"), 10);
  const reset = parseInt(res.headers.get("ratelimit-reset") || res.headers.get("retry-after"), 10);
  if (res.status === 429 || left <= 1) statsWaitUntil = Date.now() + (Math.min(reset > 0 ? reset : 30, 120) + 1) * 1000;
}

// Dieselbe Abfrage wie auf der Profilseite. Faceit beantwortet sie nur mit limit=30, limit=20 lehnt es ab.
// Ergebnis: { kills, adr }, leer ohne Statistik, null wenn Faceit gerade bremst.
async function readKills(playerId) {
  const res = await fetch("/api/statistics/v1/cs2/players/" + playerId + "/match-rounds?limit=30", { credentials: "include" });
  noteStatsLimit(res);
  if (res.status === 429) return null;
  if (res.status === 404) return {};       // noch keine Statistik
  if (!res.ok) throw new Error("Statistik, Antwort " + res.status);
  // Faceit schreibt die Feldnamen mal als matchRounds/gameMode, mal als match_rounds/game_mode
  const stats = ((await res.json()).payload || {}).cs2 || {};
  const rounds = stats.matchRounds || stats.match_rounds || [];
  if (!stats.matchRounds && !stats.match_rounds) log("Durchschnittswerte: keine Match-Liste in der Statistik. Felder:", Object.keys(stats).join(", ") || "leer");
  // Neueste zuerst. Felder mit dem Wert 0 lässt Faceit weg.
  const last = rounds.filter((r) => (r.gameMode || r.game_mode) === "5v5").slice(0, KILL_MATCHES);
  if (!last.length) return {};
  const total = (value) => last.reduce((sum, r) => sum + (value(r) || 0), 0);
  const roundsPlayed = total((r) => r.roundsPlayed || r.rounds_played);
  return {
    kills: (total((r) => r.kills) / last.length).toFixed(1),
    adr: roundsPlayed ? (total((r) => r.damage) / roundsPlayed).toFixed(1) : undefined
  };
}

function findPlayerRows() {
  return [...document.querySelectorAll('[class*="ListContentPlayer__Body"] [class*="NamesContainer"]')]
    .map((box) => ({ box, nick: ((box.querySelector('[class*="Nickname__Name"]') || {}).textContent || "").trim() }))
    .filter((row) => row.nick);
}

const statsLevel = (value, [orange, yellow, green]) =>
  value >= green ? "green" : value >= yellow ? "yellow" : value >= orange ? "orange" : "red";

function showKills(rows) {
  rows.forEach(({ box, nick }) => {
    const { kills, adr } = killCache.get(killPlayers.get(nick)) || {};
    const parts = [];
    if (shown.avgKills && kills) parts.push([kills, "Avg. Kills", STATS_LEVELS.kills]);
    if (shown.avgDamage && adr) parts.push([adr, "ADR", STATS_LEVELS.adr]);
    const text = parts.map(([value, label]) => value + " " + label).join(" · ");
    let line = box.querySelector("." + STATS_CLASS);
    if ((line ? line.textContent : "") === text) return;
    if (!text) { line.remove(); return; }
    if (!line) {
      line = document.createElement("div");
      line.className = STATS_CLASS;
      box.append(line);
    }
    line.replaceChildren(...parts.flatMap(([value, label, limits], i) => {
      const number = document.createElement("b");
      number.dataset.level = statsLevel(Number(value), limits);
      number.textContent = value;
      return [i ? " · " : "", number, " " + label];
    }));
  });
}

async function checkKills() {
  killScan = Date.now();
  const room = statsOn() && isCs2Room() && roomId();
  if (!room) return;
  const stopped = () => !statsOn() || roomId() !== room;
  if (room !== killRoom) { killRoom = room; killPlayers = new Map(); rosterTries = rosterPause = killFails = killPause = 0; }
  const rows = findPlayerRows();
  showKills(rows);
  if (killBusy || !rows.length || killFails >= 3 || Date.now() < killPause) return;
  killBusy = true;
  try {
    // Auch neu lesen, wenn ein unbekannter Name auftaucht (Spieler wurde ersetzt)
    if (rows.some((r) => !killPlayers.has(r.nick)) && rosterTries < 10 && Date.now() >= rosterPause) {
      rosterTries++;
      rosterPause = Date.now() + 3000;
      const players = await readRoster(room);
      if (stopped()) return;
      killPlayers = players;
      showKills(findPlayerRows());         // schon bekannte Werte sofort zeigen
    }
    const isKnown = (id) => killCache.has(id) && Date.now() - killCache.get(id).time < KILL_CACHE_TIME;
    const missing = [...new Set(rows.map((r) => killPlayers.get(r.nick)).filter(Boolean))].filter((id) => !isKnown(id));
    await Promise.all(missing.map(async (id) => {
      const stats = await readKillsFast(id);
      if (!stats) return;
      rememberKills(id, stats);
      if (!stopped()) showKills(findPlayerRows());
    }));
    if (stopped()) return;
    // Wer jetzt noch fehlt, kommt nacheinander über den langsamen Weg
    for (const id of missing.filter((x) => !isKnown(x))) {
      let stats = null;
      for (let attempt = 0; stats === null && attempt < 5; attempt++) {
        while (Date.now() < statsWaitUntil) {
          await sleep(1000);
          if (stopped()) return;
        }
        stats = await readKills(id);
        if (stopped()) return;
      }
      if (stats === null) throw new Error("Faceit bremst die Statistik-Abfragen");
      rememberKills(id, stats);
      showKills(findPlayerRows());
    }
  } catch (e) {
    killFails++;
    killPause = Date.now() + 30000;
    log("Durchschnittswerte nicht lesbar:", e.message);
    setTimeout(checkKills, 30100);
  } finally {
    killBusy = false;
    if (stopped()) setTimeout(checkKills, 0);    // inzwischen ein anderer Matchroom offen
  }
}

const killObserver = new MutationObserver(() => {
  if (killTimer || !isCs2Room()) return;
  killTimer = setTimeout(() => { killTimer = 0; checkKills(); }, Math.max(0, 500 - (Date.now() - killScan)));
});

function applySwitches() {
  killObserver.disconnect();
  if (!statsOn()) { document.querySelectorAll("." + STATS_CLASS).forEach((line) => line.remove()); return; }
  killObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  checkKills();
}

chrome.storage.local.get({ avgKills: true, avgDamage: true }).then((saved) => { Object.assign(shown, saved); applySwitches(); });
chrome.storage.onChanged.addListener((changes, area) => {
  const keys = area === "local" ? Object.keys(shown).filter((key) => changes[key]) : [];
  keys.forEach((key) => { shown[key] = changes[key].newValue !== false; });
  if (keys.length) applySwitches();
});
