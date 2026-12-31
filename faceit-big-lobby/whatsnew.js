// Patch Notes: Nach einem Update wächst der Logo-Button einmalig zu einem Feld mit den Neuerungen auf, "OK" macht ihn wieder klein.
// Version und Punkte stehen in news.js, die Texte in texts.js. Das Hintergrund-Skript legt nach dem Update "news" im Speicher ab,
// "OK" oder die Seite "What's new" im Plugin-Menü löscht es wieder (gilt für alle Tabs).
let newsPending = false, newsTimer = 0;

function fillNews(box) {
  const add = (tag, text, cls = "") => { const el = document.createElement(tag); el.textContent = text; el.className = cls; return el; };
  const parts = [add("b", say("newsTitle")), add("small", "v" + NEWS.version + " · \u2068" + sayDate(NEWS.date, "long") + "\u2069"), ...NEWS.items.map((key) => add("i", say(key))), add("span", "OK", "ok")];
  const text = parts.map((el) => el.textContent).join("\n");
  if (box.dataset.text === text) return;      // steht schon da
  box.dataset.text = text;
  box.replaceChildren(...parts);
}

// Im Matchroom bleibt der Button klein, damit er dort nichts verdeckt
function updateNews() {
  const open = newsPending && !/\/room\//.test(location.pathname);
  if (open === newsOpen) return;
  newsOpen = open;
  renderStatus();
}

function setNewsPending(on) {
  newsPending = on;
  clearInterval(newsTimer);
  if (on) newsTimer = setInterval(updateNews, 500);      // die Seite wechselt ohne Neuladen
  updateNews();
}

function closeNews() {
  setNewsPending(false);
  chrome.storage.local.remove("news").catch(() => {});
}

chrome.storage.local.get("news").then(({ news }) => setNewsPending(news === NEWS.version));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.news) setNewsPending(changes.news.newValue === NEWS.version);
});
