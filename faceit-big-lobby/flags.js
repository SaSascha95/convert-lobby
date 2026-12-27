// Matchroom: zeigt zwischen Spielerbild und Namen die Flagge des Landes, das der Spieler bei Faceit eingestellt hat.
// Das Land kommt aus Faceits Profildaten, die Bilder liegen im Ordner "flags" (country-flag-icons, MIT-Lizenz).
// Abschaltbar im Menü am Symbol unter "Overlay". Das Aussehen steht in flags.css.
// Nutzt die Helfer aus content.js, copyip.js und avgkills.js.

const FLAG_CLASS = "convert-lobby-flag";

let flagsOn = false, flagRoom = null, flagPlayers = new Map(), flagTries = 0, flagPause = 0, flagBusy = false;
let flagScan = 0, flagTimer = 0;
const countries = new Map();               // Spieler-ID -> Ländercode wie "de", leer wenn keins eingestellt ist

async function readCountry(playerId) {
  const res = await fetch("/api/users/v1/users/" + playerId, { credentials: "include" });
  if (!res.ok) throw new Error("Profil, Antwort " + res.status);
  const code = String(((await res.json()).payload || {}).country || "").toLowerCase();
  return /^[a-z]{2}$/.test(code) ? code : "";
}

function showFlags() {
  findPlayerRows().forEach(({ box, nick }) => {
    const card = box.closest('[class*="StyledListContentPlayer"]');
    const holder = card && card.parentElement;
    if (!holder) return;
    let flag = holder.querySelector(":scope > ." + FLAG_CLASS);
    const id = flagPlayers.get(nick);
    const code = countries.get(id);
    if (!code) { if (flag) flag.remove(); return; }
    if (flag && flag.dataset.country === code) return;
    if (flag) flag.remove();
    flag = document.createElement("img");
    flag.className = FLAG_CLASS;
    flag.alt = "";
    flag.dataset.country = code;
    flag.onerror = () => {                 // für dieses Land gibt es kein Bild
      log("Flaggen: kein Bild für", code);
      countries.set(id, "");
      flag.remove();
    };
    flag.src = chrome.runtime.getURL("flags/" + code + ".svg");
    if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
    holder.append(flag);
  });
}

async function checkFlags() {
  flagScan = Date.now();
  const room = flagsOn && roomId();
  if (room !== flagRoom) {
    flagRoom = room;
    flagPlayers = new Map();
    flagTries = flagPause = 0;
  }
  if (!room) return;
  showFlags();
  // Auch neu lesen, wenn ein unbekannter Name auftaucht (Spieler wurde ersetzt)
  const isMissing = ({ nick }) => !countries.has(flagPlayers.get(nick));
  if (flagBusy || flagTries >= 5 || Date.now() < flagPause || !findPlayerRows().some(isMissing)) return;
  flagBusy = true;
  flagTries++;
  flagPause = Date.now() + 5000;
  try {
    const players = await readRoster(room);
    if (room !== flagRoom) return;
    flagPlayers = players;
    showFlags();
    const missing = [...players.values()].filter((id) => !countries.has(id));
    await Promise.all(missing.map(async (id) => {
      try { countries.set(id, await readCountry(id)); }
      catch (e) { log("Flaggen: Land nicht lesbar:", e.message); return; }
      if (room === flagRoom) showFlags();
    }));
  } catch (e) {
    log("Flaggen: Spieler nicht lesbar:", e.message);
  } finally {
    flagBusy = false;
    setTimeout(checkFlags, room === flagRoom ? 5100 : 0);
  }
}

const flagObserver = new MutationObserver(() => {
  if (flagTimer || (!roomId() && !flagRoom)) return;
  flagTimer = setTimeout(() => { flagTimer = 0; checkFlags(); }, Math.max(0, 500 - (Date.now() - flagScan)));
});

function setFlagsOn(on) {
  flagsOn = on;
  flagObserver.disconnect();
  if (on) flagObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  else document.querySelectorAll("." + FLAG_CLASS).forEach((flag) => flag.remove());
  checkFlags();
}

chrome.storage.local.get({ countryFlags: true }).then((saved) => setFlagsOn(saved.countryFlags !== false));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.countryFlags) setFlagsOn(changes.countryFlags.newValue !== false);
});
