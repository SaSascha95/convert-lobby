// Menü am Symbol in der Chrome-Leiste. Jede Option liegt unter ihrer id in chrome.storage.local.
const DEFAULTS = { autoAccept: false, autoCopyIp: false, avgKills: true, avgDamage: true, playerNotes: true, countryFlags: true };
// Map Positions: ein Text pro Map. Der Schlüssel ist der Map-Name von Faceit ohne "de_".
const MAPS = { dust2: "Dust 2", mirage: "Mirage", nuke: "Nuke", ancient: "Ancient", inferno: "Inferno", anubis: "Anubis", cache: "Cache", overpass: "Overpass" };

const pages = [...document.querySelectorAll(".page")];
let hideTimer = 0;

function show(id) {
  pages.forEach((page) => { page.hidden = page.id !== id; });
  document.querySelectorAll(".saved").forEach((status) => { status.className = "saved"; status.textContent = ""; });
}

// Sofort bei jeder Änderung speichern, weil das Menü beim Klick daneben ohne Vorwarnung zugeht
async function save(input, data) {
  const status = input.closest(".page").querySelector(".saved");
  let ok = true;
  try { await chrome.storage.local.set(data); } catch { ok = false; }
  clearTimeout(hideTimer);
  status.textContent = ok ? "Saved" : "Not saved";
  status.className = ok ? "saved on" : "saved on error";
  if (ok) hideTimer = setTimeout(() => status.classList.remove("on"), 2000);
}

document.querySelectorAll(".cat").forEach((button) => {
  button.onclick = () => {
    show(button.dataset.page);
    document.querySelector(`#${button.dataset.page} h1`).focus();
  };
});
document.querySelectorAll(".back").forEach((button) => {
  button.onclick = () => {
    const id = button.closest(".page").id;
    show("home");
    document.querySelector(`[data-page="${id}"]`).focus();
  };
});

document.getElementById("version").textContent = chrome.runtime.getManifest().version;
chrome.storage.local.get({ ...DEFAULTS, mapTexts: {} }).then(({ mapTexts, ...saved }) => {
  Object.keys(DEFAULTS).forEach((key) => {
    const box = document.getElementById(key);
    box.checked = saved[key];
    box.onchange = () => save(box, { [key]: box.checked });
  });
  Object.entries(MAPS).forEach(([key, name]) => {
    const row = document.createElement("label"), title = document.createElement("span"), input = document.createElement("input");
    row.className = "map";
    title.textContent = name;
    input.type = "text";
    input.id = "map-" + key;
    input.maxLength = 300;
    input.autocomplete = "off";
    input.value = mapTexts[key] || "";
    input.oninput = () => { mapTexts[key] = input.value; save(input, { mapTexts }); };
    row.append(title, input);
    document.getElementById("maps").append(row);
  });
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("ready")));
});
