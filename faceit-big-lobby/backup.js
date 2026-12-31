// Notizen als Datei speichern und wieder einlesen. Aufbau der Notizen: siehe playernotes.js.
// "version" in der Datei nur erhöhen, wenn sich ihr Aufbau ändert, und ältere Dateien weiter lesen können.
const NOTE_KEY = "note:";
const NOTE_LENGTH = 500;    // so lang durften Notizen früher sein
const FILE_TYPE = "convert-lobby-notes";
const FILE_VERSION = 1;
const PLAYER_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const $ = (id) => document.getElementById(id);

async function readNotes() {
  const saved = await chrome.storage.local.get(null);
  return Object.fromEntries(Object.entries(saved).filter(([key]) => key.startsWith(NOTE_KEY)).map(([key, note]) => [key.slice(NOTE_KEY.length), note]));
}
const writeNotes = (list) => chrome.storage.local.set(Object.fromEntries(list.map(([id, note]) => [NOTE_KEY + id, note])));

async function showCount() {
  const n = Object.keys(await readNotes()).length;
  $("count").textContent = n ? say("haveNotes", { n }) : say("noNotes");
  $("save").disabled = !n;
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const day = (time) => sayDate(time, "long");

// Die Datei ist eine Seite zum Lesen, Spieler für Spieler. Zum Einlesen stehen dieselben Notizen noch einmal als Daten darin.
function buildFile(notes) {
  const data = JSON.stringify({ type: FILE_TYPE, version: FILE_VERSION, notes }).replace(/</g, "\\u003c");
  const players = Object.values(notes).sort((a, b) => (a.nick || "").localeCompare(b.nick || "")).map((note) => {
    const name = escapeHtml(note.nick || say("unknownPlayer"));
    const link = "https://www.faceit.com/en/players/" + encodeURIComponent(note.nick || "");
    return `<article>
  <h2>${name}</h2>
  <p class="note">${escapeHtml(note.text)}</p>
  <p class="info">${escapeHtml(say("lastChanged", { date: day(note.time) }))}${note.nick ? ` · <a href="${escapeHtml(link)}">${escapeHtml(say("profile"))}</a>` : ""}</p>
</article>`;
  }).join("\n");
  return `<!doctype html>
<html lang="${uiLang()}" dir="${uiDir()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(say("fileTitle"))}</title>
<style>
  body { max-width: 680px; margin: 0 auto; padding: 40px 20px; background: #0b1020; color: #fff; font: 16px/1.5 Inter, "Segoe UI", Arial, sans-serif; }
  h1 { margin: 0; font-size: 26px; }
  h2 { margin: 0; font-size: 17px; }
  article { padding: 18px 0; border-top: 1px solid #1f2942; break-inside: avoid; }
  p { margin: 0; }
  .intro { margin: 4px 0 28px; color: #a3adc2; }
  .note { margin: 4px 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .info { font-size: 13px; color: #a3adc2; }
  a { color: #a9bcf5; }
  @media print { body { background: none; color: #000; } .intro, .info, a { color: #444; } }
</style>
</head>
<body>
<h1>${escapeHtml(say("fileTitle"))}</h1>
<p class="intro">${escapeHtml(say("noteCount", { n: Object.keys(notes).length }) + " · " + say("fileIntro", { date: day(Date.now()) }))}</p>
${players}
<script type="application/json" id="convert-lobby-data">${data}</script>
</body>
</html>
`;
}

$("save").onclick = async () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([buildFile(await readNotes())], { type: "text/html" }));
  link.download = "faceit-player-notes-" + new Date().toLocaleDateString("sv") + ".html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};

// Nur gültige Notizen übernehmen, die Datei kann von Hand verändert oder eine ganz andere sein
function parseFile(text) {
  // DOMParser führt nichts aus der Datei aus
  const block = new DOMParser().parseFromString(text, "text/html").getElementById("convert-lobby-data");
  const data = JSON.parse(block ? block.textContent : "");
  if (!data || data.type !== FILE_TYPE || !data.notes || typeof data.notes !== "object") throw new Error("andere Datei");
  if (data.version > FILE_VERSION) throw new Error("neuere Version");
  return Object.entries(data.notes)
    .filter(([id, note]) => PLAYER_ID.test(id) && note && typeof note.text === "string" && note.text.trim())
    .map(([id, note]) => [id, {
      text: note.text.trim().slice(0, NOTE_LENGTH),
      nick: typeof note.nick === "string" ? note.nick.slice(0, 60) : "",
      time: Number(note.time) || Date.now()
    }]);
}

function showResult(text) {
  $("result").textContent = text;
  $("result").hidden = false;
  showCount();
}

$("load").onclick = () => $("file").click();
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  $("conflict").hidden = $("result").hidden = true;
  try {
    let found;
    try { found = parseFile(await file.text()); }
    catch (e) {
      showResult(say(e.message === "neuere Version" ? "fileNewer" : "fileWrong"));
      return;
    }
    const current = await readNotes();
    const added = found.filter(([id]) => !current[id]);
    const different = found.filter(([id, note]) => current[id] && current[id].text !== note.text);
    await writeNotes(added);
    showResult(added.length ? say("notesAdded", { n: added.length }) : say("noNewNotes"));
    if (!different.length) return;
    // Vorhandene Notizen nie ungefragt überschreiben
    $("conflict").querySelector("p").textContent = say("conflict", { n: different.length });
    $("keep").onclick = () => { $("conflict").hidden = true; };
    $("replace").onclick = async () => {
      try {
        await writeNotes(different);
        $("conflict").hidden = true;
        showResult(say("notesReplaced", { n: different.length }));
      } catch (e) { showResult(say("notesFailed")); }
    };
    $("conflict").hidden = false;
  } catch (e) { showResult(say("notesFailed")); }
  finally { $("file").value = ""; }        // dieselbe Datei noch einmal wählen können
};

chrome.storage.onChanged.addListener(showCount);
onLanguage(() => {
  document.documentElement.lang = uiLang();
  document.documentElement.dir = uiDir();
  document.title = say("backupTitle") + " · Elobrother";
  translate(document);
  $("conflict").hidden = $("result").hidden = true;    // Meldungen in der alten Sprache
  showCount();
});
