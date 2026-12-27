// Matchroom: eigene Notizen zu anderen Spielern. Sie stehen unter der Karte des Spielers und erscheinen wieder,
// sobald er im nächsten Matchroom dabei ist. Abschaltbar im Menü am Symbol unter "Overlay".
// Gespeichert wird nur in diesem Browser (chrome.storage.local), pro Spieler unter "note:" + Spieler-ID.
// Die ID bleibt gleich, auch wenn der Spieler seinen Namen ändert. Sicherung als Datei: backup.js.
// Den Aufbau { text, nick, time } und den Schlüssel nicht ändern: Nach einem Update müssen alte Notizen lesbar bleiben.
// Nutzt die Helfer aus content.js, copyip.js und avgkills.js.

const NOTE_CLASS = "convert-lobby-note";
const NOTE_KEY = "note:";
const NOTE_TIME = 400;                     // Dauer von Ausfahren und Rahmenwechsel in ms, wie in playernotes.css
const NOTE_INSET = 16;                     // so viel schmaler ist das Fenster auf jeder Seite
const NOTE_LENGTH = 250;                   // ältere Notizen können länger und mehrzeilig sein, sie bleiben unverändert
const NOTE_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.8 2.7l2.5 2.5L5.5 13l-3 .5.5-3z"/></svg>';

let notesOn = false, noteRoom = null, notePlayers = new Map(), noteTries = 0, notePause = 0, noteBusy = false;
let noteScan = 0, noteTimer = 0;
let notes = new Map();                     // Spieler-ID -> { text, nick, time }
let noteEditor = null;                     // offenes Fenster: { id, finish }

const isMe = (id) => id === localStorage.getItem("bigLobbyUserGuid");

function showNotes() {
  findPlayerRows().forEach(({ box, nick }) => {
    const card = box.closest('[class*="StyledListContentPlayer"]');
    const holder = card && card.parentElement;
    if (!holder) return;
    let line = holder.querySelector(":scope > ." + NOTE_CLASS);
    const id = notePlayers.get(nick);
    if (!id || isMe(id)) { if (line) line.remove(); return; }
    if (!line) {
      line = document.createElement("button");
      line.type = "button";
      line.innerHTML = NOTE_ICON + "<span></span>";
      line.onclick = (e) => {
        e.stopPropagation();
        openNoteEditor(line, line.dataset.player, line.dataset.nick);
      };
      if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
      holder.append(line);
    }
    const note = notes.get(id);
    const text = note ? note.text.replace(/\s+/g, " ") : "Add note";
    const label = line.querySelector("span");
    line.dataset.player = id;
    line.dataset.nick = nick;
    const look = NOTE_CLASS + (note ? " has-note" : "");
    if (line.className !== look) line.className = look;
    const title = note ? note.text : "";
    if (line.title !== title) line.title = title;
    if (label.textContent !== text) label.textContent = text;
  });
}

async function saveNote(id, nick, text) {
  if (text) await chrome.storage.local.set({ [NOTE_KEY + id]: { text, nick, time: Date.now() } });
  else await chrome.storage.local.remove(NOTE_KEY + id);
}

// Kleines Fenster an der Notiz. Enter oder ein Klick daneben speichert, Escape verwirft.
async function openNoteEditor(anchor, id, nick) {
  if (noteEditor) {
    const same = noteEditor.id === id;
    if (!await noteEditor.finish(true) || same) return;
  }
  const old = notes.get(id);
  const host = document.createElement("div");
  host.id = "convert-lobby-note-editor";
  Object.assign(host.style, { position: "fixed", zIndex: 2147483646 });
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      /* Schneidet nur an der Seite zur Karte ab, dort fährt das Fenster heraus. Der Schatten bleibt sichtbar. */
      .slot { clip-path: inset(0 -40px -60px -40px); }
      .slot.up { clip-path: inset(-60px -40px 0 -40px); }
      .box { padding: 8px 12px 12px 13px; background: #121212; border: 1px solid #a8a8a8; border-radius: 0 0 6px 6px;
        box-shadow: 0 10px 30px rgba(0,0,0,.7); color: #fff; font: 14px Inter, "Segoe UI", Arial, sans-serif; }
      .up .box { border-radius: 6px 6px 0 0; }
      .was { font-size: 12px; color: #a3a3a3; }
      .row { display: flex; align-items: flex-end; gap: 12px; }
      input { flex: 1; min-width: 0; padding: 5px 0; background: none; border: 0; border-bottom: 1px solid #3d3d3d;
        border-radius: 0; color: #fff; font: inherit; line-height: 20px; outline: none; transition: border-color .16s ease; }
      input:focus { border-color: #a3a3a3; }
      input::placeholder { color: #8a8a8a; }
      .error { margin: 10px 0 0; font-size: 12px; color: #ff8a8a; }
      button { flex: none; padding: 6px 14px; border: 0; border-radius: 4px; background: #303030; color: #fff; font: inherit; font-weight: 600; cursor: pointer; transition: background .16s ease; }
      button:hover { background: #3f3f3f; }
      button:focus-visible { outline: 2px solid #a3a3a3; outline-offset: 2px; }
      .delete { padding: 7px 0; background: none; color: #a3a3a3; }
      .delete svg { display: block; width: 16px; height: 16px; }
      .delete:hover { background: none; color: #fff; }
      [hidden] { display: none; }
    </style>
    <div class="slot"><div class="box" role="dialog" aria-label="Player note">
      <div class="was" hidden></div>
      <div class="row"><input type="text" maxlength="${NOTE_LENGTH}" placeholder="Only you can see this note" aria-label="Note" autocomplete="off"><button type="button" class="delete" title="Delete note" aria-label="Delete note" hidden><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.8 7v3.5M9.2 7v3.5"/></svg></button><button type="button" class="save">Save</button></div>
      <p class="error" role="alert" hidden>Not saved. Copy your text, reload the page and try again.</p>
    </div></div>`;
  const $ = (sel) => root.querySelector(sel);
  const input = $("input");
  $(".box").setAttribute("aria-label", "Note for " + nick);
  $(".box").style.fontFamily = getComputedStyle(anchor).fontFamily;    // Schrift der Seite
  if (old) {
    input.value = old.text.replace(/\s+/g, " ");    // eine Zeile
    $(".delete").hidden = false;
    if (old.nick && old.nick !== nick) { $(".was").textContent = "Formerly " + old.nick; $(".was").hidden = false; }
  }

  const before = input.value.trim();

  const place = () => {
    if (!anchor.isConnected) return;       // Faceit hat die Liste neu gebaut: Fenster bleibt, wo es ist
    // Direkt an der Karte, auf beiden Seiten etwas schmaler als ihr graues Feld. Liegt über den nächsten Karten, verschiebt sie also nicht.
    const at = anchor.getBoundingClientRect();
    host.style.width = at.width - 2 * NOTE_INSET + "px";
    host.style.left = at.left + NOTE_INSET + "px";
    const height = host.offsetHeight, up = at.bottom + height > innerHeight && at.top >= height;    // unten kein Platz
    $(".slot").classList.toggle("up", up);
    host.style.top = (up ? at.top - height + 1 : at.bottom - 1) + "px";
  };
  // Fährt aus der Karte heraus und beim Schließen wieder hinein. Der Rahmen wird dabei im selben Tempo hell oder dunkel wie der am Notizfeld.
  const slide = (open) => {
    const closed = { transform: "translateY(" + ($(".slot").classList.contains("up") ? "100%" : "-100%") + ")", borderColor: "#3d3d3d" };
    const opened = { transform: "none", borderColor: "#a8a8a8" };
    const time = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : NOTE_TIME;
    return $(".box").animate(open ? [closed, opened] : [opened, closed], { duration: time, easing: "ease-in-out", fill: "both" });
  };
  const outside = (e) => { if (!e.composedPath().includes(host) && !anchor.contains(e.target)) finish(true); };
  // Liefert false, wenn das Speichern nicht geklappt hat. Dann bleibt das Fenster mit dem Text offen.
  const finish = async (save, text = input.value.trim()) => {
    if (save && text !== before) {            // unverändert: die gespeicherte Notiz bleibt genau, wie sie ist
      try { await saveNote(id, nick, text); }
      catch (e) {                          // zum Beispiel, wenn die Erweiterung gerade neu geladen wurde
        log("Notiz nicht gespeichert:", e.message);
        $(".error").hidden = false;
        place();
        return false;
      }
    }
    if (host.inert) return true;           // schließt schon
    if (noteEditor && noteEditor.finish === finish) noteEditor = null;
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    host.inert = true;
    host.removeAttribute("id");
    anchor.removeAttribute("aria-expanded");
    const remove = () => host.remove();
    slide(false).finished.then(remove, remove);
    return true;
  };
  // Tastendrücke gehören nur dem Fenster, nicht den Kurzbefehlen der Seite
  ["keydown", "keyup", "keypress"].forEach((type) => host.addEventListener(type, (e) => e.stopPropagation()));
  root.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape") finish(false);
    else if (e.key === "Enter" && e.target === input) { e.preventDefault(); finish(true); }
  });
  $(".save").onclick = () => finish(true);
  $(".delete").onclick = () => finish(true, "");
  document.addEventListener("pointerdown", outside, true);
  window.addEventListener("scroll", place, true);
  window.addEventListener("resize", place);
  noteEditor = { id, finish };
  anchor.setAttribute("aria-expanded", "true");    // Feld bleibt hervorgehoben, solange das Fenster offen ist
  document.body.append(host);
  place();
  slide(true);
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
}

async function checkNotes() {
  noteScan = Date.now();
  const room = notesOn && roomId();
  if (room !== noteRoom) {
    noteRoom = room;
    notePlayers = new Map();
    noteTries = notePause = 0;
    if (noteEditor) noteEditor.finish(true);
  }
  if (!room) return;
  showNotes();
  // Auch neu lesen, wenn ein unbekannter Name auftaucht (Spieler wurde ersetzt)
  if (noteBusy || noteTries >= 5 || Date.now() < notePause || !findPlayerRows().some((r) => !notePlayers.has(r.nick))) return;
  noteBusy = true;
  noteTries++;
  notePause = Date.now() + 15000;
  try {
    const players = await readRoster(room);
    if (room === noteRoom) { notePlayers = players; showNotes(); }
  } catch (e) {
    log("Notizen: Spieler nicht lesbar:", e.message);
  } finally {
    noteBusy = false;
    setTimeout(checkNotes, room === noteRoom ? 15100 : 0);
  }
}

const noteObserver = new MutationObserver(() => {
  if (noteTimer || (!roomId() && !noteRoom)) return;
  noteTimer = setTimeout(() => { noteTimer = 0; checkNotes(); }, Math.max(0, 500 - (Date.now() - noteScan)));
});

function setNotesOn(on) {
  notesOn = on;
  noteObserver.disconnect();
  if (on) noteObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  else document.querySelectorAll("." + NOTE_CLASS).forEach((line) => line.remove());
  checkNotes();
}

chrome.storage.local.get(null).then((saved) => {
  notes = new Map(Object.entries(saved).filter(([key]) => key.startsWith(NOTE_KEY)).map(([key, note]) => [key.slice(NOTE_KEY.length), note]));
  setNotesOn(saved.playerNotes !== false);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const changed = Object.keys(changes).filter((key) => key.startsWith(NOTE_KEY));
  changed.forEach((key) => {
    const id = key.slice(NOTE_KEY.length), note = changes[key].newValue;
    if (note) notes.set(id, note); else notes.delete(id);
  });
  if (changes.playerNotes) setNotesOn(changes.playerNotes.newValue !== false);
  else if (changed.length && notesOn) showNotes();
});
