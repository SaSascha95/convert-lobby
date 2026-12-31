// Matchroom: zeigt unter dem Spielernamen die Gesamtzahl der Matches des Spielers, zum Beispiel "7358 Matches".
// Die Zahl ist Faceits eigener Gesamtwert für CS2, darin sind die alten CS:GO-Matches schon enthalten.
// Abschaltbar im Menü am Symbol unter "Overlay > Player". Das Aussehen steht in totalmatches.css.
// Nutzt die Helfer aus matchdata.js und avgkills.js.

const TOTAL_CLASS = "convert-lobby-total";
// Farben der Zahl wie bei Avg. Kills und ADR: unter dem ersten Wert rot, dann ab hier orange, gelb, grün
const TOTAL_LEVELS = [500, 1500, 3000];

function showTotals() {
  findPlayerRows().forEach(({ box, nick }) => {
    let line = box.querySelector(":scope > ." + TOTAL_CLASS);
    const count = switches.totalMatches && playerValue("total", playerId(nick));
    if (!count) { if (line) line.remove(); return; }
    if (!line) {
      line = document.createElement("div");
      line.className = TOTAL_CLASS;
      const values = box.querySelector(":scope > ." + STATS_CLASS);
      if (values) values.before(line); else box.append(line);
    }
    const label = say("matches", { n: Number(count) }), text = count + " " + label.charAt(0).toLocaleUpperCase(uiLang()) + label.slice(1);
    if (line.textContent !== text) {
      const number = document.createElement("b"), word = document.createElement("span");
      number.dataset.level = statsLevel(Number(count), TOTAL_LEVELS);
      number.textContent = count;
      word.textContent = text.slice(count.length);
      line.replaceChildren(number, word);
    }
  });
  layoutRows();
}

watchRoom(() => { if (isCs2Room()) showTotals(); });
