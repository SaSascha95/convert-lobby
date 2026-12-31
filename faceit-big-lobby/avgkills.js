// Matchroom: zeigt rechts neben jedem Spielernamen untereinander die durchschnittlichen Kills und den Schaden pro Runde (ADR)
// der letzten 30 Matches (CS2, 5v5). Beides kommt aus derselben Antwort von Faceit.
// Einzeln abschaltbar im Menü am Symbol unter "Overlay > Player".
// Hängt dafür ein eigenes Element neben den Namen, das Aussehen steht in avgkills.css.
// Verteilt auch den Platz in der Spielerkarte zwischen Name, Matches (totalmatches.js) und diesen Werten.
// Nutzt die Helfer aus matchdata.js und content.js.

const KILL_MATCHES = 30;              // mehr gibt Faceit pro Abfrage nicht her
const STATS_CLASS = "convert-lobby-stats";
// Farben der Zahlen: unter dem ersten Wert rot, dann ab hier orange, gelb, grün
const STATS_LEVELS = {
  kills: [12, 15, 18],
  adr: [65, 75, 85]
};

const slowKills = new Map();              // Spieler-ID -> { kills, adr }, nur wenn der schnelle Weg nicht klappt

const statsOn = () => switches.avgKills || switches.avgDamage;
let killBusy = false, killFails = 0, killPause = 0, killRoom = null;
let statsWaitUntil = 0;                    // vorher keine Statistik abfragen, sonst lehnt Faceit ab

// Durchschnitt der letzten Matches: { kills, adr }, leer ohne Statistik, null wenn die Antwort nicht taugt
function averageKills(last) {
  if (!last.length) return {};
  if (!last.some((m) => m.i6 !== undefined)) return null;
  const total = (field) => last.reduce((sum, m) => sum + (Number(m[field]) || 0), 0);
  const roundsPlayed = total("i12"), damage = total("i20");
  if (!damage || !roundsPlayed) return null;
  return { kills: (total("i6") / last.length).toFixed(1), adr: (damage / roundsPlayed).toFixed(1) };
}
const averages = new WeakMap();            // schon ausgerechnet
function playerStats(id) {
  const last = playerValue("last", id);
  if (!last) return slowKills.get(id) || null;
  if (!averages.has(last)) averages.set(last, averageKills(last));
  return averages.get(last) || slowKills.get(id) || null;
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

const statsLevel = (value, [orange, yellow, green]) =>
  value >= green ? "green" : value >= yellow ? "yellow" : value >= orange ? "orange" : "red";

function showKills(rows) {
  rows.forEach(({ box, nick }) => {
    const { kills, adr } = playerStats(playerId(nick)) || {};
    const parts = [];
    if (switches.avgKills && kills) parts.push([kills, say("avgKillsShort"), STATS_LEVELS.kills]);
    if (switches.avgDamage && adr) parts.push([adr, "ADR", STATS_LEVELS.adr]);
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
      const item = document.createElement("span"), number = document.createElement("b"), dot = document.createElement("i");
      number.dataset.level = statsLevel(Number(value), limits);
      number.textContent = value;
      item.append(number, " " + label);
      dot.textContent = " · ";             // nur in schmalen Karten sichtbar, dort steht alles in einer Zeile
      return i ? [dot, item] : [item];
    }));
  });
  layoutRows();
}

// Links Name und darunter Matches, rechts daneben Avg. Kills und darunter ADR. Die Werte fangen bei allen Spielern eines Teams
// an derselben Stelle an. Den Platz gibt die engste Karte vor: Ein Ranglistenplatz braucht mehr als Level 10, Unranked am wenigsten.
const NAME_MIN = 76;                       // so breit ist etwa "7358 Matches". Bei weniger Platz stehen die Werte in einer Zeile unter dem Namen
function layoutRows() {
  const rows = findPlayerRows().map(({ box }) => ({
    box,
    team: Math.round(box.getBoundingClientRect().left),    // Karten eines Teams stehen untereinander
    values: Math.ceil(Math.max(0, ...[...box.querySelectorAll("." + STATS_CLASS + " span")].map((item) => item.getBoundingClientRect().width))),
    flag: parseFloat(getComputedStyle(box).paddingLeft) || 0,    // Platz für die Flagge, fehlt ohne Land
    width: Math.floor(box.clientWidth)
  }));
  const values = Math.max(0, ...rows.map((row) => row.values));
  rows.forEach(({ box, team, values: own, flag }) => {
    const mates = rows.filter((row) => Math.abs(row.team - team) < 5);
    const flagSpace = Math.max(...mates.map((row) => row.flag));
    const space = Math.min(...mates.map((row) => row.width)) - flagSpace - 6 - values;
    const mode = !own ? "" : space < NAME_MIN ? "narrow" : "wide";
    if ((box.dataset.lobbyRow || "") !== mode) {
      if (mode) box.dataset.lobbyRow = mode; else delete box.dataset.lobbyRow;
    }
    const name = (space > 100 ? space - 6 : space) + flagSpace - flag;    // wenn Platz ist, etwas Abstand zur Elo
    const column = mode === "wide" ? name + "px" : "";
    if (box.style.getPropertyValue("--convert-lobby-name") !== column) box.style.setProperty("--convert-lobby-name", column);
  });
}
addEventListener("resize", () => { if (isCs2Room()) layoutRows(); });

function checkKills() {
  if (!isCs2Room()) return;
  showKills(findPlayerRows());             // sind beide aus, verschwinden die Werte
  if (statsOn()) loadSlowKills();
}

// Wen der schnelle Weg nicht liefert, der kommt nacheinander über den langsamen
async function loadSlowKills() {
  const now = room.id;
  if (now !== killRoom) { killRoom = now; killFails = killPause = 0; }
  if (killBusy || killFails >= 3 || Date.now() < killPause) return;
  const missing = [...room.ids.values()].filter((id) => !playerStats(id) && (playerFailed("last", id) || playerValue("last", id)));
  if (!missing.length) return;
  const stopped = () => !statsOn() || room.id !== now;
  killBusy = true;
  try {
    for (const id of missing) {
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
      slowKills.set(id, stats);
      showSoon();
    }
  } catch (e) {
    killFails++;
    killPause = Date.now() + 30000;
    setTimeout(checkKills, 30100);
  } finally {
    killBusy = false;
    if (stopped()) setTimeout(checkKills, 0);    // inzwischen ein anderer Matchroom offen
  }
}

watchRoom(checkKills);
