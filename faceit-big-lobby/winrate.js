// Matchroom: fährt man mit der Maus über eine Map, zeigt ein kleines Fenster daneben die Win-Rate auf dieser Map,
// für jeden Spieler und für beide Teams zusammen. In der Liste steht der Teamwert auch direkt am Map-Namen:
// davor der Wert des linken Teams, dahinter der des rechten. Es zählen die letzten 30 Matches (CS2, 5v5) jedes Spielers.
// Fenster und Teamwerte sind einzeln abschaltbar im Menü am Symbol unter "Overlay > Map". Das Aussehen steht in winrate.css.
// Nutzt die Helfer aus matchdata.js und avgkills.js.

const WINRATE_CLASS = "convert-lobby-winrate";
const TEAM_RATE_CLASS = "convert-lobby-map-rate";
const RATE_HINT_CLASS = "convert-lobby-rate-hint";
const WINRATE_LEVELS = [40, 50, 60];       // unter 40 % rot, dann orange, gelb, ab 60 % grün
// Server stehen in denselben Kästen wie Maps, darum müssen die Namen bekannt sein
const WINRATE_MAPS = ["dust2", "mirage", "nuke", "ancient", "inferno", "anubis", "cache", "overpass", "vertigo", "train"];

let winRoom = null, winMatch = null, winTeams = [];
const winPlays = new WeakMap();           // Antwort von Faceit -> [{ map, won }]
let winCard = null, winBox = null;

// "de_dust2" und "Dust 2" -> "dust2", "de_ancient_night" -> "ancient"
function winMapKey(name) {
  const short = String(name || "").toLowerCase().replace(/^(de|cs)_/, "").replace(/\s+/g, "");
  return WINRATE_MAPS.find((key) => short === key || short.startsWith(key + "_"));
}

function mapOfCard(card) {
  const name = card.querySelector('[class*="styles__Name-"]');
  return name && winMapKey(name.textContent.trim());
}

// Der Kasten einer Map unter der Maus: in der Mapwahl und auch später, wenn die Map feststeht
function findMapCard(target) {
  const card = target && target.closest && target.closest('[name="info"] [data-testid="matchPreference"], [name="info"] [class*="styles__Background-"]');
  return card && mapOfCard(card) ? card : null;
}

function winElement(tag, kind, text) {
  const el = document.createElement(tag);
  if (kind) el.dataset.part = kind;
  if (text !== undefined) el.textContent = text;
  return el;
}

// Teams in der Reihenfolge der Seite: zuerst das linke
function winTeamsInOrder() {
  const rows = findPlayerRows();
  const left = (team) => {
    const row = rows.find(({ nick }) => team.players.some((p) => p.nick === nick));
    return row ? row.box.getBoundingClientRect().left : null;
  };
  const [a, b] = winTeams.map(left);
  return winTeams.length === 2 && a !== null && b !== null && a > b ? [winTeams[1], winTeams[0]] : winTeams;
}

// Faceits Feldnummern: i1 = Map, i10 = gewonnen (1) oder verloren (0)
function playsOnMap(player, key) {
  const last = playerValue("last", player.id);
  if (!last) return [];
  if (!winPlays.has(last)) winPlays.set(last, last.map((m) => ({ map: winMapKey(m.i1), won: String(m.i10) === "1" })));
  return winPlays.get(last).filter((m) => m.map === key);
}
const winFailed = (player) => playerFailed("last", player.id);
const isWaiting = (player) => playerValue("last", player.id) === undefined && !winFailed(player);
const winRate = (plays) => plays.length ? Math.round((plays.filter((p) => p.won).length / plays.length) * 100) : null;

// Schreibt die Teamwerte vor und hinter jeden Map-Namen, sobald ein Team vollständig geladen ist
function showTeamRates() {
  const teams = winTeamsInOrder();
  document.querySelectorAll('[name="info"] [class*="styles__Name-"]').forEach((name) => {
    const key = winMapKey(name.textContent.trim());
    ["left", "right"].forEach((side, i) => {
      const team = teams.length === 2 && teams[i];
      let value = name.parentElement.querySelector(":scope > ." + TEAM_RATE_CLASS + '[data-side="' + side + '"]');
      if (!switches.winRateList || !key || !team || team.players.some(isWaiting)) { if (value) value.remove(); return; }
      const rate = winRate(team.players.flatMap((p) => playsOnMap(p, key)));
      const text = rate === null ? "–" : rate + "%";
      const level = rate === null ? "none" : statsLevel(rate, WINRATE_LEVELS);
      if (value && value.textContent === text && value.dataset.level === level) return;
      if (!value) {
        value = document.createElement("b");
        value.className = TEAM_RATE_CLASS;
        value.dataset.side = side;
        if (i) name.after(value); else name.before(value);
      }
      value.dataset.level = level;
      value.textContent = text;
    });
  });
  showRateHint();
}

// Sagt dazu, worauf sich die Zahlen beziehen: hinter der Überschrift "Map". Während der Mapwahl gibt es
// diese Überschrift nicht, dann steht der Hinweis über der Liste.
function showRateHint() {
  const value = document.querySelector('[name="info"] .' + TEAM_RATE_CLASS);
  const card = value && value.closest('[data-testid="matchPreference"], [class*="styles__Background-"]');
  const heading = card && card.previousElementSibling;
  const title = heading && heading.matches('[class*="TitleWithStats__Container"]') && heading.querySelector('[class*="Title-sc"]');
  const list = !title && card && card.closest('[class*="Veto__ScrollY"]');    // davor, damit der Hinweis nicht mitscrollt
  const place = title || (list && list.parentElement);
  document.querySelectorAll("." + RATE_HINT_CLASS).forEach((hint) => { if (hint.parentElement !== place) hint.remove(); });
  if (!place) return;
  const rate = say("winRate") + ": " + say("last30"), text = title ? "(" + rate + ")" : rate;
  const old = place.querySelector(":scope > ." + RATE_HINT_CLASS);
  if (old) { if (old.textContent !== text) old.textContent = text; return; }
  const hint = document.createElement(title ? "span" : "div");
  hint.className = RATE_HINT_CLASS;
  hint.textContent = text;
  if (title) title.append(hint); else list.before(hint);
}

// Eine Zeile: Name, Win-Rate, Anzahl der Matches auf der Map
function winRow(kind, name, plays, waiting) {
  const row = winElement("div", kind);
  const rate = winRate(plays);
  const value = winElement("b", "rate", waiting ? "…" : rate === null ? "–" : rate + "%");
  if (!waiting && rate !== null) value.dataset.level = statsLevel(rate, WINRATE_LEVELS);
  row.append(winElement("span", "name", name), value, winElement("span", "count", waiting ? "" : plays.length + " " + say("matches", { n: plays.length })));
  return row;
}

function drawWinRates() {
  if (!winCard) return;
  const key = mapOfCard(winCard);
  if (!winCard.isConnected || !key) { hideWinRates(); return; }
  if (!winBox) {
    winBox = document.createElement("div");
    winBox.className = WINRATE_CLASS;
    document.body.append(winBox);
  }
  winBox.dir = uiDir();
  const head = winElement("div", "head");
  head.append(winElement("span", "map", winCard.querySelector('[class*="styles__Name-"]').textContent.trim()), winElement("span", "info", say("winRate") + " · " + say("last30")));
  const parts = [head];
  winTeamsInOrder().forEach((team) => {
    const played = team.players.map((p) => playsOnMap(p, key));
    const waits = team.players.map(isWaiting);
    parts.push(winRow("team", team.name || say("team"), played.flat(), waits.some(Boolean)));
    team.players.forEach((p, i) => {
      const row = winRow("player", p.nick, played[i], waits[i]);
      if (winFailed(p)) row.lastChild.textContent = "";    // unbekannt ist nicht dasselbe wie 0 Matches
      parts.push(row);
    });
  });
  if (!winTeams.length) parts.push(winElement("div", "wait", say(room.tries >= 5 ? "notAvailable" : "loading")));
  const html = parts.map((part) => part.outerHTML).join("");
  if (winBox.innerHTML !== html) winBox.replaceChildren(...parts);
  placeWinRates();
}

// Neben der Map, damit die anderen Maps und die Knöpfe zum Bannen frei bleiben
function placeWinRates() {
  const card = winCard.getBoundingClientRect(), gap = 8;
  const width = winBox.offsetWidth, height = winBox.offsetHeight;
  const fitsRight = card.right + gap + width <= innerWidth - gap;
  const left = fitsRight ? card.right + gap : Math.max(gap, card.left - gap - width);
  const top = Math.max(gap, Math.min(card.top + card.height / 2 - height / 2, innerHeight - height - gap));
  winBox.style.left = Math.round(left) + "px";
  winBox.style.top = Math.round(top) + "px";
}

function hideWinRates() {
  winCard = null;
  if (winBox) winBox.remove();
  winBox = null;
}

function checkWinRates() {
  const now = isCs2Room() && roomId();
  if (now !== winRoom) { winRoom = now; hideWinRates(); }
  if (!now) return;
  if (room.match !== winMatch) {
    winMatch = room.match;
    winTeams = winMatch ? winMatch.teams.map((t) => ({ name: t.name || "", players: t.roster.map((p) => ({ id: p.id, nick: p.nickname })) })) : [];
  }
  showTeamRates();
  if (winCard && !switches.winRateHover) hideWinRates();
  if (winCard) drawWinRates();             // schließt das Fenster, wenn die Map weg ist
}

document.addEventListener("mouseover", (event) => {
  if (!winCard && (!switches.winRateHover || !isCs2Room())) return;
  // Nach dem Verlassen stehen die alten Maps noch kurz da: Dort darf sich kein Fenster mehr öffnen
  const card = switches.winRateHover && isCs2Room() ? findMapCard(event.target) : null;
  if (card === winCard) return;
  if (!card) { hideWinRates(); return; }
  checkWinRates();
  winCard = card;
  drawWinRates();
}, true);
document.documentElement.addEventListener("mouseleave", hideWinRates);
addEventListener("scroll", () => { if (winCard) hideWinRates(); }, true);

watchRoom(checkWinRates);
