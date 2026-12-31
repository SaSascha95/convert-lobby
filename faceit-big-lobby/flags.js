// Matchroom: zeigt zwischen Spielerbild und Namen die Flagge des Landes, das der Spieler bei Faceit eingestellt hat.
// Das Land kommt aus Faceits Profildaten, die Bilder liegen im Ordner "flags" (country-flag-icons, MIT-Lizenz).
// Abschaltbar im Menü am Symbol unter "Overlay > Player". Das Aussehen steht in flags.css.
// Nutzt die Helfer aus matchdata.js.

const FLAG_CLASS = "convert-lobby-flag";

const noFlag = new Set();                 // Länder, für die es kein Bild gibt

function showFlags() {
  findPlayerRows().forEach(({ box, nick }) => {
    const card = box.closest('[class*="StyledListContentPlayer"]');
    const holder = card && card.parentElement;
    if (!holder) return;
    let flag = holder.querySelector(":scope > ." + FLAG_CLASS);
    const code = switches.playerFlags && playerValue("country", playerId(nick));
    if (!code || noFlag.has(code)) { if (flag) flag.remove(); return; }
    if (flag && flag.dataset.country === code) return;
    if (flag) flag.remove();
    flag = document.createElement("img");
    flag.className = FLAG_CLASS;
    flag.alt = "";
    flag.dataset.country = code;
    flag.onerror = () => { noFlag.add(code); flag.remove(); };
    flag.src = chrome.runtime.getURL("flags/" + code + ".svg");
    if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
    holder.append(flag);
  });
}

watchRoom(() => { if (roomId()) showFlags(); });
