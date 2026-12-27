// Faceit Big Lobby – Best-Effort-Version.
// Faceit hat keine offizielle API für Partys. Das Script bedient die Seite wie ein Nutzer
// und findet Elemente über ihren sichtbaren Text. Wenn Faceit Texte/Layout ändert,
// passe die Werte im CONFIG-Block an.

const CONFIG = {
  LEVEL: 10,
  TEXT_CREATE: uiText(/^\s*create\s*$/i, "is", "create"),          // Button "Create" auf der Club-Seite
  TEXT_CONFIRM: uiText(/^\s*(create|confirm|save|start)( party| lobby)?\s*$/i, "is", "create", "createParty", "confirm", "save"), // Bestätigen im Dialog
  TEXT_PUBLISH: /publish/i,                // Schalter "Publish in Party Finder"
  TEXT_INVITE: uiText(/^\s*invite\s*$/i, "is", "invite"),          // Einladen-Button
  TEXT_INTENTS: /intents?/i,       // Reiter "Intents" im Create-Dialog
  TEXT_SAVE: /^\s*save\s*$/i,
  TEXT_OPEN_PARTY: uiText(/open party|^\s*chat\s*$/i, "is", "openParty", "chat"), // Chatfenster / Open Party
  TEXT_INVITE_TO_PARTY: uiText(/invite to party/i, "has", "inviteToParty"),
  TEXT_SKILL: uiText(/^\s*skill level\s*$/i, "is", "skillLevel"),   // Überschrift im Create-Dialog
  MY_NICKNAME: ""                          // Optional: dein Faceit-Nickname, wird nie eingeladen
};

// Gewählter Club des Nutzers, "" = noch keiner gewählt
const getClubId = () => {
  const saved = localStorage.getItem("bigLobbyClubId");
  if (saved) return saved;
  const old = (localStorage.getItem("bigLobbyClubUrl") || "").match(/\/club\/([\w-]+)/); // alter Link-Eintrag
  return old ? old[1] : "";
};
const getClubUrl = () => "https://www.faceit.com/" + (urlLang() || "en") + "/club/" + getClubId() + "/parties";

// Clubs aus der linken Seitenleiste ("Clubs"-Bereich) lesen und merken
const loadClubs = () => {
  try {
    if (localStorage.getItem("bigLobbyClubsVer") !== "2") {   // alte Liste enthielt Clubs von der ganzen Seite -> verwerfen
      localStorage.removeItem("bigLobbyClubs");
      localStorage.setItem("bigLobbyClubsVer", "2");
    }
    return JSON.parse(localStorage.getItem("bigLobbyClubs")) || [];
  } catch (e) { return []; }
};

const TEXT_CLUBS = uiText(/^\s*Clubs\s*$/, "is", "clubs");
const TEXT_DISCOVER = uiText(/discover/i, "has", "discover");
// Nur der Bereich "Clubs" in der linken Seitenleiste (Überschrift "Clubs" ... bis "Discover") zählt
function clubsSection() {
  const head = [...document.querySelectorAll("div, span, p, h1, h2, h3, h4, a, button")].find((el) =>
    visible(el) && el.children.length <= 2 && TEXT_CLUBS.test(el.textContent) && sideOffset(el) < 320);
  if (!head) return null;
  let c = head;
  for (let i = 0; i < 8 && c; i++, c = c.parentElement) {
    if (c.querySelector('a[href*="/club/"]') && TEXT_DISCOVER.test(c.innerText || c.textContent)) return c;
  }
  return null;
}
// Eindeutige Club-Links (mit UUID) im DOM
// ---- Clubs über Faceits eigene Schnittstelle lesen (im Hintergrund, ohne Fenster zu öffnen) ----
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Bekannte Nutzer (Nickname in Kleinbuchstaben -> Nutzer-ID). Wird nur verwendet, wenn der Nickname zur Seite passt.
let lastApiFetch = 0;

const TEXT_STATUS = uiText(/^(online|offline|away|playing)/i, "starts", "online", "offline");
// Eigener Nickname: Profil-Link bzw. Name unten links in der Seitenleiste
function myNickname() {
  const links = [...document.querySelectorAll('a[href*="/players/"]')]
    .filter((a) => visible(a) && sideOffset(a) < 260)
    .sort((x, y) => y.getBoundingClientRect().top - x.getBoundingClientRect().top);
  const m = links[0] && (links[0].getAttribute("href") || "").match(/\/players\/([^/?#]+)/);
  if (m) return decodeURIComponent(m[1]);
  // Fallback: Block unten links mit "Name" und darunter "Online"/"Offline"
  const box = [...document.querySelectorAll("div, a, button")].filter((el) => {
    const r = el.getBoundingClientRect();
    return visible(el) && sideOffset(el) < 260 && r.top > window.innerHeight - 160 && r.height < 90 &&
      /^[^\n]{2,32}\n/.test((el.innerText || "").trim()) &&
      TEXT_STATUS.test((el.innerText || "").trim().split("\n").slice(1).join("\n").trim());
  }).sort((x, y) => x.getBoundingClientRect().height - y.getBoundingClientRect().height)[0];
  return box ? box.innerText.trim().split("\n")[0].trim() : null;
}

async function getMyGuid() {
  const nick = myNickname();
  const cached = localStorage.getItem("bigLobbyUserGuid"), cachedNick = localStorage.getItem("bigLobbyUserNick");
  if (cached && GUID_RE.test(cached) && (!nick || cachedNick === nick)) return { nick: cachedNick, guid: cached };
  if (!nick) return null;
  for (const url of ["/api/users/v1/nicknames/" + encodeURIComponent(nick),
                     "https://api.faceit.com/users/v1/nicknames/" + encodeURIComponent(nick)]) {
    try {
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) continue;
      const j = await r.json();
      const g = (j.payload && (j.payload.guid || j.payload.id || j.payload.user_id)) || j.guid || j.id;
      if (GUID_RE.test(g || "")) {
        localStorage.setItem("bigLobbyUserGuid", g); localStorage.setItem("bigLobbyUserNick", nick);
        return { nick, guid: g };
      }
    } catch (e) { /* nächste Adresse versuchen */ }
  }
  return null;
}

// Liest alle Club-Mitgliedschaften des Nutzers und speichert sie. true = Erfolg.
async function refreshClubsFromApi() {
  try {
    let me = null;
    for (let i = 0; i < 20 && !me; i++) { me = await getMyGuid(); if (!me) await sleep(1000); }
    if (!me) { log("Club-API: eigene Nutzer-ID nicht gefunden."); return false; }
    const items = [];
    for (let off = 0; off < 300; off += 50) {
      const url = "/api/hubs/v2/user/" + me.guid + "/membership?limit=50" + (off ? "&offset=" + off : "") + "&clubs=true&withPinned=true";
      const r = await fetch(url, { credentials: "include" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const arr = (j.payload && j.payload.items) || [];
      items.push(...arr);
      if (arr.length < 50) break;
    }
    const seen = new Set(), list = [];
    for (const it of items) {
      const c = it && it.competition;
      if (!c || !GUID_RE.test(c.guid || "") || seen.has(c.guid)) continue;
      seen.add(c.guid);
      list.push({ id: c.guid, name: String(c.name || c.guid).slice(0, 60) });
    }
    if (!list.length) { log("Club-API: keine Clubs in der Antwort."); return false; }
    localStorage.setItem("bigLobbyClubsVer", "2");
    localStorage.setItem("bigLobbyClubs", JSON.stringify(list));
    localStorage.setItem("bigLobbyClubsSource", "api");
    lastApiFetch = Date.now();
    log("Clubs über die API gelesen (" + list.length + "):", list.map((c) => c.name).join(" | "));
    return true;
  } catch (e) {
    log("Club-API fehlgeschlagen:", e.message);
    return false;
  }
}

function readClubLink(a) {
  const m = (a.getAttribute("href") || "").match(/\/club\/([0-9a-f]{8}-[0-9a-f-]{27})/i);
  if (!m) return null;
  const name = ((a.innerText || a.textContent || "").split("\n").map((x) => x.trim()).filter(Boolean)[0] || "")
    .replace(/\s+\d+$/, "").trim();
  if (!name || /^(discover|clubs?|parties)$/i.test(name) || TEXT_CLUBS.test(name) || phrases("discover").includes(normText(name))) return null;
  return { id: m[1], name: name.slice(0, 40) };
}
// Alle Club-Links unterhalb von root: Map id -> { name, el }
function linksIn(root) {
  const out = new Map();
  root.querySelectorAll('a[href*="/club/"]').forEach((a) => {
    const c = readClubLink(a);
    if (c && !out.has(c.id)) out.set(c.id, { name: c.name, el: a });
  });
  return out;
}
// Clubs im Bereich "Clubs" der linken Seitenleiste: Map id -> name
function clubLinks() {
  const out = new Map();
  const scope = clubsSection();
  if (scope) linksIn(scope).forEach((v, id) => out.set(id, v.name));
  return out;
}
// Liest die Clubs aus der Seitenleiste (plus extra, z. B. aus dem "N more"-Fenster) und speichert sie dauerhaft.
// Ist "N more" noch zu, werden bereits gespeicherte Clubs behalten; sonst ersetzt die gelesene Liste die gespeicherte.
function scanClubs(extra = []) {
  if (localStorage.getItem("bigLobbyClubsSource") === "api") return loadClubs();   // Liste kommt aus der API
  const found = new Map();
  clubLinks().forEach((name, id) => found.set(id, name));
  extra.forEach((c) => { if (!found.has(c.id)) found.set(c.id, c.name); });
  if (!found.size) return loadClubs();
  const fresh = [...found].map(([id, name]) => ({ id, name }));
  let list = fresh;
  if (findMore()) {
    const old = loadClubs().filter((c) => !found.has(c.id));
    list = [...fresh, ...old];
  }
  localStorage.setItem("bigLobbyClubs", JSON.stringify(list));
  return list;
}
let clubsExpanded = false;
const findMore = () =>
  [...document.querySelectorAll("button[aria-haspopup]")].find(
    (b) => visible(b) && /^\+?\d+\s*\+?\s*(more|mehr|ещё|еще)$/i.test((b.textContent || "").trim())) ||
  [...document.querySelectorAll("div, span, a, button, li")].find(
    (el) => visible(el) && /^\+?\d+\s*\+?\s*(more|mehr|ещё|еще)$/i.test((el.textContent || "").trim()) && el.children.length <= 2);
// Sichtbares Dialog-Fenster der Seite (ohne das Plugin-Menü)
const getDialog = () => [...document.querySelectorAll('[role="dialog"]')].find(
  (d) => visible(d) && !d.closest("#big-lobby-host"));

// Escape-Taste (echt, über den Debugger)
function trustedKey(key) {
  return new Promise((resolve) => {
    try { chrome.runtime.sendMessage({ type: "key", key }, () => { void chrome.runtime.lastError; resolve(); }); }
    catch (e) { resolve(); }
  });
}

// Schließt das Club-Fenster (oder die aufgeklappte Liste) wieder, ohne dass der Nutzer es merkt
async function closeClubsPopup(newEls, baseline, toggleEl, trusted, trigger) {
  const isClosed = () => newEls.every((el) => !el.isConnected || !visible(el)) && clubLinks().size <= baseline &&
    !getDialog() && (!trigger || trigger.getAttribute("aria-expanded") !== "true");
  if (isClosed()) return true;
  const isInteractive = (el) => {
    for (let e = el, i = 0; e && i < 8; e = e.parentElement, i++) {
      if (e.matches && e.matches("a, button, input, select, textarea, [role=button], [role=link], [tabindex]")) return true;
      if (getComputedStyle(e).cursor === "pointer") return true;
    }
    return false;
  };
  // 1) Klick ins Leere, außerhalb des Fensters
  let box = newEls[0];
  for (let i = 0; box && box.parentElement && i < 10 && box.getBoundingClientRect().width < 200; i++) box = box.parentElement;
  const br = box ? box.getBoundingClientRect() : { left: 0, right: 0, top: 120, bottom: 120 };
  const pts = [[br.right + 30, br.top + 20], [br.right + 30, br.bottom + 30], [br.left - 30, br.top + 20],
    [br.left + 20, br.bottom + 40], [window.innerWidth - 12, window.innerHeight / 2]];
  for (const [x, y] of pts) {
    if (x < 2 || y < 2 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
    const t = pageElementAt(x, y);
    if (!t || isInteractive(t) || (box && box.contains(t))) continue;
    realClick(t);
    if (await waitFor(isClosed, 500, 50)) { log("Club-Fenster geschlossen (Klick ins Leere)"); return true; }
    if (trusted) { await trustedClickXY(x, y); if (await waitFor(isClosed, 600, 50)) { log("Club-Fenster geschlossen (echter Klick ins Leere)"); return true; } }
    break;
  }
  // 2) Escape
  [document.activeElement, document, document.body].forEach((t) => t && t.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })));
  if (await waitFor(isClosed, 400, 50)) { log("Club-Fenster geschlossen (Escape)"); return true; }
  if (trusted) { await trustedKey("Escape"); if (await waitFor(isClosed, 600, 50)) { log("Club-Fenster geschlossen (echtes Escape)"); return true; } }
  // 3) Auslöser noch einmal anklicken
  if (toggleEl && toggleEl.isConnected) {
    realClick(toggleEl);
    if (await waitFor(isClosed, 600, 50)) { log("Club-Fenster geschlossen (Eintrag erneut angeklickt)"); return true; }
    if (trusted) { await trustedClick(toggleEl); if (await waitFor(isClosed, 700, 50)) { log("Club-Fenster geschlossen (echter Klick auf Eintrag)"); return true; } }
  }
  log("Club-Fenster konnte nicht geschlossen werden.");
  return false;
}

// Klickt auf "N more" (egal welche Zahl). Faceit öffnet dort ein Fenster/eine Liste mit allen Clubs:
// die Clubs darin werden gelesen und gespeichert, dann wird alles wieder geschlossen.
// Nur nötig, wenn noch nicht alle Clubs gespeichert sind. Wartet bis zu `tries` Sekunden auf die Seitenleiste.
let expandBusy = false, expandAttempts = 0;
async function expandClubs(tries = 1) {
  if (expandBusy || expandAttempts >= 1) return false;   // nie zweimal öffnen
  expandBusy = true;
  try { return await expandClubsInner(tries); } finally { expandBusy = false; }
}
async function expandClubsInner(tries = 1) {
  for (let i = 0; i < tries; i++) {
    const more = findMore();
    if (more) {
      const n = Number(((more.textContent || "").match(/\d+/) || [0])[0]);
      const baseline = clubLinks().size;
      if (loadClubs().length >= baseline + n) { log("Alle", baseline + n, "Clubs sind schon gespeichert."); clubsExpanded = true; return false; }

      // Nur im sichtbaren Tab klicken (nie in einem Hintergrund-Tab)
      if (document.visibilityState !== "visible") await waitFor(() => document.visibilityState === "visible", 120000, 500);
      if (expandAttempts >= 1) return false;
      expandAttempts++;                                  // ab hier zählt es als der eine Versuch
      const hrefBefore = location.href;
      const beforeAll = new Set(linksIn(document).keys());
      const newOnes = () => [...linksIn(document)].filter(([id]) => !beforeAll.has(id));
      const worked = () => clubLinks().size > baseline || newOnes().length > 0 || location.href !== hrefBefore ||
        !!getDialog() || more.getAttribute("aria-expanded") === "true";
      // Alles beobachten, was durch den Klick neu auf der Seite erscheint (für die Fehlersuche)
      const added = [];
      const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((nd) => {
        if (nd.nodeType === 1 && !(nd.id === "big-lobby-host")) added.push(nd);
      })));
      mo.observe(document.body, { childList: true, subtree: true });

      let ok = false, trusted = false, toggleEl = null;
      realClick(more);                               // 1) ein normaler Klick auf den Button
      toggleEl = more;
      ok = !!(await waitFor(worked, 1800, 50));
      if (!ok) {                                     // 2) nur wenn nichts aufging: ein echter Mausklick
        const el = findMore();
        if (el && !worked()) { trusted = true; toggleEl = el; await trustedClick(el); ok = !!(await waitFor(worked, 1800, 50)); }
      }
      await sleep(200);
      mo.disconnect();

      if (location.href !== hrefBefore) {            // Klick hat eine andere Seite geöffnet -> zurück
        log("Klick auf", (more.textContent || "").trim(), "hat die Seite gewechselt:", location.pathname, "- gehe zurück");
        history.back(); await sleep(800); clubsExpanded = true; if (trusted) detachDebugger(); return false;
      }
      await sleep(300);
      const dlg = getDialog();
      const popup = dlg ? [...linksIn(dlg)] : newOnes();     // Clubs im Dialog (alle), sonst alles was neu auf der Seite ist
      const extra = popup.map(([id, v]) => ({ id, name: v.name }));
      if (dlg && !popup.length) log("Dialog ohne Club-Links (bitte an Claude schicken):", dlg.outerHTML.slice(0, 1800));
      log(ok ? "Club-Fenster geöffnet:" : "Club-Fenster nicht erkannt:", (more.textContent || "").trim(),
        "-> Clubs im Fenster:", popup.map(([, v]) => v.name).join(" | ") || "nichts",
        "| in der Seitenleiste:", clubLinks().size);
      if (!popup.length && clubLinks().size <= baseline) {
        const summary = added.filter((e) => visible(e) && (e.innerText || "").trim())
          .slice(0, 4).map((e) => (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120));
        log("Neu erschienen nach dem Klick (bitte an Claude schicken):", JSON.stringify(summary),
          "| HTML:", added.filter((e) => visible(e)).slice(0, 2).map((e) => e.outerHTML.slice(0, 500)).join(" ## "));
      }
      scanClubs(extra);                              // Clubs lesen und speichern
      clubsExpanded = true;
      await closeClubsPopup(dlg ? [dlg] : popup.map(([, v]) => v.el), baseline, toggleEl, trusted, more.tagName === "BUTTON" ? more : null);
      if (trusted) detachDebugger();
      return ok;
    }
    if (clubsExpanded) return false;
    await sleep(1000);
  }
  return false;
}

const VERSION = (() => { try { return chrome.runtime.getManifest().version; } catch (e) { return "0"; } })();
const versionNumber = (v) => String(v || "0").split(".").reduce((n, x) => n * 1000 + (Number(x) || 0), 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[Big Lobby]", ...a);

async function waitFor(fn, timeout = 8000, step = 80) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
}

function visible(el) {
  return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
}

function findByText(regex, selector = "button, [role=button], a") {
  return [...document.querySelectorAll(selector)].find(
    (el) => visible(el) && regex.test((el.textContent || "").trim())
  );
}

function setNativeValue(input, value) {
  const proto = Object.getPrototypeOf(input);
  Object.getOwnPropertyDescriptor(proto, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

// ---- Schritt 1: Party-Mitglieder einsammeln (auf der aktuellen Seite) ----
function getPartyMembers() {
  const names = new Set();
  document.querySelectorAll('a[href*="/players/"]').forEach((a) => {
    if (!visible(a)) return;
    const m = a.getAttribute("href").match(/\/players\/([^/?#]+)/);
    if (m) names.add(decodeURIComponent(m[1]));
  });
  if (CONFIG.MY_NICKNAME) names.delete(CONFIG.MY_NICKNAME);
  return [...names];
}

// Tiefstes sichtbares Element, dessen Text passt (vermeidet, dass ein großer Container geklickt wird)
function findDeep(regex, selector = "button, [role=button], [role=tab], a, li, div, span", pick = "first", maxLen = 1000) {
  const all = [...document.querySelectorAll(selector)].filter(
    (el) => visible(el) && (el.textContent || "").trim().length <= maxLen && regex.test((el.textContent || "").trim())
  );
  const deepest = all.filter((el) => ![...el.children].some((c) => all.includes(c)));
  return pick === "last" ? deepest[deepest.length - 1] : deepest[0];
}

// Der Plugin-Button ist verschiebbar und kann über Faceit-Elementen liegen: für die Klicks des Plugins durchlässig machen
let passThrough = 0;
function setPassThrough(on) {
  passThrough += on ? 1 : -1;
  const host = document.getElementById("big-lobby-host");
  if (host) host.style.pointerEvents = passThrough > 0 ? "none" : "";
}
// Faceit-Element an dieser Stelle, auch wenn der Plugin-Button darüber liegt
function pageElementAt(x, y) {
  setPassThrough(true);
  try { return document.elementFromPoint(x, y); } finally { setPassThrough(false); }
}

function realClick(el) {
  const r = el.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, view: window, button: 0,
    clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  const P = (t, buttons) => new PointerEvent(t, { ...o, buttons, pointerId: 1, pointerType: "mouse", isPrimary: true });
  const M = (t, buttons) => new MouseEvent(t, { ...o, buttons });
  el.dispatchEvent(P("pointerover", 0)); el.dispatchEvent(M("mouseover", 0));
  el.dispatchEvent(P("pointerdown", 1)); el.dispatchEvent(M("mousedown", 1));
  if (el.focus) el.focus({ preventScroll: true });
  el.dispatchEvent(P("pointerup", 0)); el.dispatchEvent(M("mouseup", 0)); el.dispatchEvent(M("click", 0));
}

// Echter Mausklick über das Hintergrund-Skript (Chrome-Debugger); Fallback: künstlicher Klick
function trustedClick(el) {
  setPassThrough(true);
  return new Promise((resolve) => {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
    try {
      chrome.runtime.sendMessage({ type: "click", x, y }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          log("Echter Klick fehlgeschlagen:", (chrome.runtime.lastError && chrome.runtime.lastError.message) || (res && res.error));
          realClick(el);
        }
        resolve();
      });
    } catch (e) { realClick(el); resolve(); }
  }).finally(() => setPassThrough(false));
}
// Echtes Mausrad über der Position (x, y) drehen (positiv = nach unten scrollen)
function wheelAt(x, y, deltaY) {
  setPassThrough(true);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "wheel", x, y, deltaY }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  }).finally(() => setPassThrough(false));
}
// Echter Mausklick an einer Bildschirmposition (z. B. ins Leere neben die Seitenleiste)
function trustedClickXY(x, y) {
  setPassThrough(true);
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "click", x: Math.round(x), y: Math.round(y) }, () => { void chrome.runtime.lastError; resolve(); });
    } catch (e) { resolve(); }
  }).finally(() => setPassThrough(false));
}
const detachDebugger = () => { try { chrome.runtime.sendMessage({ type: "detach" }, () => void chrome.runtime.lastError); } catch (e) {} };

async function clickText(regex, label, opts = {}) {
  const el = await waitFor(() => findDeep(regex, opts.selector, opts.pick, opts.maxLen), opts.timeout || 6000);
  if (!el) { log("Nicht gefunden:", label); return false; }
  realClick(el);
  log("Geklickt:", label);
  await sleep(opts.after || 800);
  return true;
}

// Wartet auf das "What's your vibe"-Fenster und klickt oben rechts auf das X
async function closeDialog() {
  const heading = await waitFor(() => findDeep(uiText(/what.?s your vibe/i, "has", "vibe"), "h1, h2, h3, h4, div, span, p", "first", 60), 25000);
  if (!heading) { log("Vibe-Fenster nicht erschienen – mache ohne Schließen weiter."); return; }
  log("Vibe-Fenster erkannt");
  // Container des Fensters: nach oben gehen, bis Buttons enthalten sind
  let box = heading;
  for (let i = 0; i < 8 && box.parentElement; i++) {
    box = box.parentElement;
    if (box.querySelectorAll("button, [role=button]").length >= 2) break;
  }
  const buttons = [...box.querySelectorAll("button, [role=button]")].filter(visible);
  // X = Button ohne Text, der am weitesten oben rechts sitzt
  const iconOnly = buttons.filter((b) => !(b.textContent || "").trim());
  const topRight = (list) => list.sort((x, y) => {
    const a = x.getBoundingClientRect(), c = y.getBoundingClientRect();
    return (a.top - c.top) || (c.right - a.right);
  })[0];
  const x = topRight(iconOnly.length ? iconOnly : buttons.filter((b) => uiText(/close|schlie/i, "has", "close").test(b.getAttribute("aria-label") || "")));
  if (x) {
    realClick(x);
    log("Vibe-Fenster mit X geschlossen");
  } else {
    const ignore = buttons.find((b) => uiText(/^\s*ignore\s*$/i, "is", "ignore").test(b.textContent || ""));
    if (ignore) { realClick(ignore); log("Vibe-Fenster mit IGNORE geschlossen"); }
    else {
      [document.activeElement, document, document.body].forEach((t) =>
        t && t.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true })));
      log("Vibe-Fenster mit Escape geschlossen");
    }
  }
  await sleep(1000);
}

// Ist der Party-Chat / das Invite-Panel schon offen?
const chatOpen = () => findSearchInput() || findDeep(CONFIG.TEXT_INVITE, undefined, "first", 20);

// Öffnet den Party-Chat: probiert nacheinander passende Icon-Buttons und prüft jedes Mal, ob der Chat aufgeht
async function openPartyChat() {
  if (chatOpen()) { log("Party-Chat ist schon offen"); return true; }

  const voice = await waitFor(() => findDeep(uiText(/^\s*voice\s*$/i, "is", "voice"), "div, span, p, button", "first", 20), 20000);
  if (!voice) { log("Party-Widget ('Voice') nicht gefunden."); return false; }
  const vr = voice.getBoundingClientRect();

  let box = voice;
  for (let i = 0; i < 10 && box.parentElement; i++) {
    box = box.parentElement;
    const r = box.getBoundingClientRect();
    if (r.top < vr.top - 20 && box.querySelectorAll("button, [role=button], a").length >= 3) break;
  }

  const BAD = uiText(/leave|disband|kick|mute|call|voice|mic|headphone|deafen|settings/i, "has", "bad", "voice");
  const label = (el) => (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "");
  const isBtn = (el) => visible(el) && !BAD.test(label(el));

  const CHAT = uiText(/chat|message|party/i, "has", "chat", "message", "party");
  // 1) Buttons, die nach Chat/Message/Party benannt sind (überall auf der Seite)
  const named = [...document.querySelectorAll("button, [role=button], a")]
    .filter((el) => isBtn(el) && CHAT.test(label(el)));
  // 2) Icon-Buttons oberhalb der Voice-Zeile (Mikro/Kopfhörer/Telefon liegen darin und sind ausgeschlossen)
  const icons = [...box.querySelectorAll("button, [role=button], a")]
    .filter((el) => isBtn(el) && !(el.textContent || "").trim() && el.getBoundingClientRect().bottom <= vr.top + 5)
    .sort((x, y) => {
      const a = x.getBoundingClientRect(), c = y.getBoundingClientRect();
      return (a.top - c.top) || (c.right - a.right);
    });
  const queue = [...new Set([...named, ...icons])].slice(0, 6);
  log("Kandidaten zum Öffnen des Party-Chats:", queue.length);

  for (const el of queue) {
    realClick(el);
    log("Versuche:", label(el).trim() || el.outerHTML.slice(0, 80));
    if (await waitFor(chatOpen, 2000)) { log("Party-Chat geöffnet"); return true; }
  }
  // 3) Zuletzt das Widget selbst anklicken
  realClick(box);
  if (await waitFor(chatOpen, 2000)) { log("Party-Chat geöffnet (Widget)"); return true; }
  log("Party-Chat konnte nicht geöffnet werden.");
  return false;
}

// Kasten mit den 5 Spielerkarten der Match-Seite. Rechts daneben kann als sechste Karte Werbung stehen.
function partyCardBox() {
  return [...document.querySelectorAll("div")].find((d) => {
    if (d.children.length < 5 || d.children.length > 6 || !visible(d)) return false;
    return [...d.children].every((c) => {
      const r = c.getBoundingClientRect();
      return r.width >= 120 && r.width <= 450 && r.height >= 180;
    });
  });
}
// Namen auf den Spielerkarten (leere Karten haben nur ein Plus)
function readPartyCards() {
  const box = partyCardBox();
  if (!box) return [];
  const names = [];
  for (const card of [...box.children].slice(0, 5)) {
    const lines = (card.innerText || "").split("\n").map((l) => l.trim()).filter(Boolean);
    const name = lines.find((l) => l.length <= 32 && !/^[\d.,+\s]+$/.test(l));
    if (name) names.push(name);
  }
  return names;
}

// Liest die Spielerzeilen links im offenen Party-Panel (Zeilen mit Avatar, außer den "Invite"-Slots)
function readPartyPanelNames() {
  const inv = [...document.querySelectorAll("div, span, button")].filter(
    (el) => visible(el) && (el.textContent || "").trim().length <= 20 && CONFIG.TEXT_INVITE.test((el.textContent || "").trim()));
  const slot = inv.find((el) => ![...el.children].some((c) => inv.includes(c)));
  if (!slot) return [];
  let row = slot;
  for (let i = 0; i < 6 && row.parentElement; i++) {
    if (row.parentElement.children.length >= 3) break;
    row = row.parentElement;
  }
  const list = row.parentElement;
  if (!list) return [];
  const names = [];
  for (const r of list.children) {
    const t = (r.innerText || r.textContent || "").trim();
    if (!t || CONFIG.TEXT_INVITE.test(t) || !r.querySelector("img")) continue;
    names.push(t.split("\n")[0].trim());
  }
  return names;
}

// Wer ist gerade wirklich in der Party? null = auf dieser Seite nicht zu erkennen
function currentParty() {
  const me = (myNickname() || "").toLowerCase();
  const names = isMatchmaking() && partyCardBox() ? readPartyCards() : readPartyPanelNames();
  // Der eigene Name muss dabei sein, sonst ist es nicht die eigene Party oder sie lädt noch
  return me && names.some((n) => n.toLowerCase() === me) ? names : null;
}

// --- Hilfen für die Level-Dropdowns ---
// Eigener Text eines Elements (ohne Kind-Elemente) – die Zahl steht oft neben einem Icon im selben Element
const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
const numOf = (el) => {
  const own = ownText(el);
  if (/^\d+$/.test(own)) return Number(own);
  const r = el.getBoundingClientRect();
  const t = (el.innerText || "").trim();
  if (el.children.length <= 3 && r.height <= 60 && /^\d+$/.test(t)) return Number(t);
  return NaN;
};
const leafNums = (root) => [...root.querySelectorAll("div, span, p, li, button")].filter(
  (el) => visible(el) && Number.isFinite(numOf(el)));
const getControl = (el) => {
  let c = el;
  for (let i = 0; i < 5 && c.parentElement; i++) {
    if (c.getBoundingClientRect().width >= 150) break;
    c = c.parentElement;
  }
  return c;
};
const controlValue = (c) => {
  const inp = c.querySelector("input");
  if (inp && /^\d+$/.test((inp.value || "").trim())) return Number(inp.value.trim());
  const n = leafNums(c)[0];
  if (n) return numOf(n);
  const m = (c.innerText || "").match(/\d+/);
  return m ? Number(m[0]) : NaN;
};
const pressKey = (el, key, keyCode) => ["keydown", "keyup"].forEach((t) =>
  el.dispatchEvent(new KeyboardEvent(t, { key, code: key, keyCode, which: keyCode, bubbles: true, cancelable: true })));

const scrollParent = (el) => {
  let p = el.parentElement;
  while (p && p !== document.body) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight + 4) return p;
    p = p.parentElement;
  }
  return null;
};

// Dropdown mit echten Mausklicks bedienen: öffnen, bei Bedarf in der Liste scrollen, Zahl anklicken
async function pickDropdown(control, value) {
  const cr = control.getBoundingClientRect();
  const collect = () => {
    const seen = new Set();
    return leafNums(document.body).filter((el) => {
      if (control.contains(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.left < cr.left - 10 || r.right > cr.right + 10) return false;
      if (!(r.top >= cr.bottom - 4 || r.bottom <= cr.top + 4)) return false;
      if (Math.abs(r.top - cr.top) > 900) return false;
      // nur wirklich sichtbare Einträge (nicht vom Hintergrund oder abgeschnitten)
      const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
      if (!pt || !(el.contains(pt) || pt.contains(el))) return false;
      const k = Math.round(r.top);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top);
  };

  let opts = collect();
  if (opts.length < 2) {            // Liste noch zu: Dropdown anklicken
    await trustedClick(control);
    await sleep(600);
    opts = collect();
  }
  log("Dropdown, sichtbare Optionen:", opts.map((o) => numOf(o)).join(","), "| Ziel:", value);
  if (opts.length < 2) { log("Keine Optionsliste gefunden."); return false; }

  let target = opts.find((o) => numOf(o) === value);
  if (!target) {
    // Gewünschte Zahl ist nicht sichtbar (z. B. Level 9/10): in der Liste scrollen wie ein Nutzer – mit dem Mausrad
    const visibleNums = opts.map((o) => numOf(o));
    const dir = value > Math.max(...visibleNums) ? 1 : -1;
    for (let i = 0; i < 8 && !target && opts.length; i++) {
      const top = opts[0].getBoundingClientRect().top;
      const bottom = opts[opts.length - 1].getBoundingClientRect().bottom;
      const sc = scrollParent(opts[0]);
      if (sc) sc.scrollTop += dir * 200;
      await wheelAt(Math.round(cr.left + cr.width / 2), Math.round((top + bottom) / 2), dir * 240);
      await sleep(400);
      opts = collect();
      log("Nach dem Scrollen sichtbar:", opts.map((o) => numOf(o)).join(","));
      target = opts.find((o) => numOf(o) === value);
    }
  }
  if (!target) { log("Wert nicht in der Liste:", value); return false; }
  // Nur die Zeile der Zahl anklicken – nicht einen großen Container (dessen Mitte wäre immer Level 5)
  let clickEl = target.closest('[role="option"], li');
  if (!clickEl || clickEl.getBoundingClientRect().height > 70) clickEl = target;
  log("Klicke Level", value, "bei y =", Math.round(clickEl.getBoundingClientRect().top + clickEl.getBoundingClientRect().height / 2));
  await trustedClick(clickEl);
  await sleep(600);
  return true;
}

// Skill level von / bis (zwei Dropdowns unter der Überschrift "Skill level")
async function setSkillLevel(from, to) {
  const getCtrls = () => {
    // Sicherster Weg: die beiden Felder heißen minSkillLevel und maxSkillLevel
    const ia = document.querySelector('input[name="minSkillLevel"]');
    const ib = document.querySelector('input[name="maxSkillLevel"]');
    if (ia && ib) {
      const wrapperOf = (inp, other) => {
        let c = inp;
        while (c.parentElement && !c.parentElement.contains(other) &&
               c.parentElement.getBoundingClientRect().width <= 340) c = c.parentElement;
        return c;
      };
      return [wrapperOf(ia, ib), wrapperOf(ib, ia)];
    }
    const lab = findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40);
    if (!lab) return [];
    const lr = lab.getBoundingClientRect();
    // Felder = Kästen von ca. 150-340 px Breite direkt unter der Überschrift
    const all = [...document.querySelectorAll("div, label, button")].filter((el) => {
      if (!visible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 150 && r.width <= 340 && r.height >= 32 && r.height <= 70 &&
        r.top >= lr.bottom - 5 && r.top <= lr.bottom + 70 && r.left >= lr.left - 20;
    });
    const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    outer.sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
    return outer.length >= 2 ? [outer[0], outer[1]] : [];
  };
  const modes = [1, 2, 3];
  for (const mode of modes) {
    let [A, B] = getCtrls();
    if (!A || !B) {
      log("Skill-level-Dropdowns nicht gefunden.");
      const l = findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40);
      const root = l && l.parentElement && l.parentElement.parentElement;
      if (root) log("Struktur (bitte an Claude schicken):", root.outerHTML.slice(0, 1800));
      return;
    }
    if (controlValue(B) !== to) await pickDropdown(B, to);
    [A, B] = getCtrls();
    if (A && controlValue(A) !== from) await pickDropdown(A, from);
    [A, B] = getCtrls();
    const va = A ? controlValue(A) : NaN, vb = B ? controlValue(B) : NaN;
    log("Skill level jetzt:", va, "bis", vb, "(Ziel:", from, "bis", to + ")");
    if (va === from && vb === to) return;
  }
  log("Skill level konnte nicht sicher gesetzt werden – bitte im Dialog prüfen.");
}

// Schalter im Dialog (Verification / Voice / Publish) an- oder ausschalten
async function setToggle(labelRe, want, name) {
  const lab = findDeep(labelRe, "div, span, label, p", "first", 40);
  if (!lab) { log("Schalter nicht gefunden:", name); return; }
  let box = lab, sw = null;
  const sizeOK = (el) => { const r = el.getBoundingClientRect(); return r.width >= 30 && r.width <= 80 && r.height >= 18 && r.height <= 42; };
  for (let i = 0; i < 6 && box.parentElement && !sw; i++) {
    box = box.parentElement;
    sw = box.querySelector('[role="switch"], input[type="checkbox"], [aria-checked]') ||
      [...box.querySelectorAll("div, span, button, label")].find((el) => visible(el) && sizeOK(el) && !el.contains(lab));
  }
  if (!sw) { log("Schalter-Element nicht gefunden:", name); return; }
  let on;
  if (sw.checked !== undefined && sw.type === "checkbox") on = sw.checked;
  else if (sw.hasAttribute("aria-checked")) on = sw.getAttribute("aria-checked") === "true";
  else if (sw.hasAttribute("data-state")) on = sw.getAttribute("data-state") === "checked";
  else {
    const m = (getComputedStyle(sw).backgroundColor || "").match(/\d+/g) || [];
    on = Number(m[0]) > 200 && Number(m[2]) < 120; // orange = an
  }
  log("Schalter", name, on ? "an" : "aus", "-> soll", want ? "an" : "aus");
  if (on !== want) { realClick(sw); await sleep(300); }
}

// ---- Schritt 2: Lobby erstellen ----
// "Create" in irgendeiner Faceit-Sprache, falls die Sprache der Seite falsch erkannt wurde
const CREATE_WORDS = new Set(Object.values(FACEIT_TEXTS).flatMap((t) => t.create).map(normText));
const CREATE_ANY = { test: (v) => CREATE_WORDS.has(normText(v)) };
async function createLobby() {
  setStatus("Creating lobby…");
  // Die Level-Felder des Dialogs heißen in jeder Sprache gleich. Nur nutzen, wenn sie nicht schon vorher auf der Seite sind.
  const levelField = () => !!document.querySelector('input[name="minSkillLevel"]');
  const createBtn = await waitFor(() => findByText(CONFIG.TEXT_CREATE) || findByText(CREATE_ANY), 20000);
  if (!createBtn) {
    log("Create-Button nicht gefunden. Sprache:", pageLangs().join(", "), "| Buttons:", [...document.querySelectorAll("button, [role=button], a")]
      .filter(visible).map((b) => (b.textContent || "").trim()).filter((t) => t && t.length <= 30).slice(0, 60).join(" | "));
    throw new Error('"Create" button not found');
  }
  const fieldBefore = levelField();
  createBtn.click();
  await sleep(500);

  // Einstellungen aus dem Hover-Menü im Create-Dialog setzen
  const cfg = loadSettings();
  const dialogReady = await waitFor(() => (!fieldBefore && levelField()) || findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40), 8000);
  if (!dialogReady) log("Create-Dialog ('Skill level') nicht gefunden.");
  const useField = !fieldBefore && levelField();
  const skillText = () => !!findDeep(CONFIG.TEXT_SKILL, "div, span, label, p", "first", 40);
  const useText = !useField || skillText();
  await sleep(700); // Dialog fertig aufbauen lassen
  await setSkillLevel(cfg.from, cfg.to);
  await setToggle(uiText(/^\s*verification required/i, "starts", "verification"), cfg.verify, "Verification required");
  await setToggle(uiText(/^\s*voice required/i, "starts", "voiceRequired"), cfg.voice, "Voice required");
  await setToggle(uiText(/^\s*publish in party finder/i, "starts", "publish"), cfg.publish, "Publish in Party Finder");
  await sleep(600);

  // Create im Dialog (das letzte "Create" im DOM ist das im Dialog) -> Intents -> Save
  for (let attempt = 1; attempt <= 3; attempt++) {
    await clickText(CONFIG.TEXT_CONFIRM, "Create (Dialog), Versuch " + attempt,
      { selector: "button, [role=button]", pick: "last", after: 100 });
    const closed = await waitFor(() => (useField && !levelField()) || (useText && !skillText()), 6000);
    if (closed) break;
    log("Dialog ist noch offen – versuche erneut.");
  }
  // Das Folgefenster (Vibe) wird sofort geschlossen – die Lobby ist dann offen
  await closeDialog();

  // Party-Chat öffnen
  setStatus("Opening party…");
  const opened = await openPartyChat();
  if (!opened) await clickText(CONFIG.TEXT_OPEN_PARTY, "Open Party / Chat", { after: 1500 });
}

// ---- Schritt 3: Mitglieder einladen ----
const TEXT_SEARCH = uiText(/search friends/i, "has", "searchFriends");
const findSearchInput = () =>
  [...document.querySelectorAll("input")].find((i) => visible(i) && TEXT_SEARCH.test(i.placeholder));

async function inviteMembers(names) {
  for (const name of names) {
    log("Lade ein:", name);
    setStatus("Inviting " + name + (names.length > 1 ? " (" + (names.indexOf(name) + 1) + "/" + names.length + ")" : "") + "…");

    // Invite-Panel ("Search friends") öffnen, falls es nicht schon offen ist
    let input = findSearchInput();
    if (!input) {
      const slot = await waitFor(() => findDeep(CONFIG.TEXT_INVITE, undefined, "first", 20), 5000);
      if (!slot) { log("Kein freier Invite-Slot gefunden"); return; }
      realClick(slot.closest("button, [role=button]") || slot);
      input = await waitFor(findSearchInput, 6000);
    }
    if (!input) { log("Suchfeld 'Search friends' nicht gefunden für", name); continue; }

    // Namen suchen (Feld erst leeren, dann tippen) – es bleibt nur der Spieler übrig
    input.focus();
    setNativeValue(input, "");
    await sleep(200);
    setNativeValue(input, name);
    await sleep(1500);

    const exact = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$", "i");
    const ir = input.getBoundingClientRect();
    // Treffer = Name unterhalb des Suchfelds im rechten Invite-Panel (nicht die Spielerliste links)
    const findHit = () => {
      const all = [...document.querySelectorAll("div, span, p, a")].filter((el) => {
        if (!visible(el) || !exact.test((el.textContent || "").trim())) return false;
        const r = el.getBoundingClientRect();
        return r.top >= ir.bottom - 5 && r.left >= ir.left - 20;
      });
      return all.find((el) => ![...el.children].some((c) => all.includes(c)));
    };
    const hit = await waitFor(findHit, 4000);
    if (!hit) { log("Kein Treffer für", name); continue; }

    // Plus-/Invite-Button in der Trefferzeile (nicht höher gehen als das Suchfeld-Panel)
    let rowBtn = null;
    let row = hit;
    for (let i = 0; i < 6 && row.parentElement && !rowBtn; i++) {
      row = row.parentElement;
      if (row.contains(input)) break;
      const btns = [...row.querySelectorAll("button, [role=button]")].filter(visible);
      rowBtn = btns.find((b) => CONFIG.TEXT_INVITE.test(b.textContent || "") || uiText(/invite/i, "has", "invite", "inviteToParty").test(b.getAttribute("aria-label")))
        || btns.filter((b) => !(b.textContent || "").trim() || /^\s*\+\s*$/.test(b.textContent))
              .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)[0];
    }
    if (rowBtn) {
      realClick(rowBtn);
      log("Eingeladen (Plus in Zeile):", name);
    } else {
      // Fallback: Profil öffnen -> "Invite to Party"
      realClick(hit.closest("a, button, [role=button], li") || hit);
      await sleep(1500);
      const ok = await clickText(CONFIG.TEXT_INVITE_TO_PARTY, "Invite to Party für " + name,
        { selector: "button, [role=button], a, li, div, span", maxLen: 40, after: 1200 });
      if (!ok) log("Invite to Party nicht gefunden für", name);
    }
    await sleep(1200);
  }
}

// Liegt das Element an seiner Mitte wirklich vorne (nicht hinter einem anderen Fenster)?
function onTop(el) {
  const r = el.getBoundingClientRect();
  const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
  return !!pt && el.contains(pt);
}
// Schließt das Fenster "Invite / Search friends" über das X in seiner Kopfzeile.
// Solange es offen ist, liegt es über der ganzen Seite und die Spieler links sind nicht anklickbar.
async function closeInvitePanel() {
  if (!findSearchInput()) return true;
  const findX = () => {
    const input = findSearchInput();
    if (!input) return null;
    const ir = input.getBoundingClientRect();
    // Fenster = nächster Kasten um das Suchfeld, in dem auch die Überschrift "Invite" darüber steht
    const isHead = (el) => visible(el) && CONFIG.TEXT_INVITE.test((el.textContent || "").trim()) && el.getBoundingClientRect().bottom <= ir.top + 5;
    let panel = input.parentElement;
    while (panel && panel !== document.body && ![...panel.querySelectorAll("*")].some(isHead)) panel = panel.parentElement;
    if (!panel || panel === document.body) return null;
    // X = Symbol über dem Suchfeld. Das X im Suchfeld leert nur den Text. "Leave" liegt genau hinter dem Fenster: nie anklicken.
    return [...new Set([...panel.querySelectorAll("button, [role=button], svg")].map((el) => el.closest("button, [role=button]") || el))]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return visible(el) && panel.contains(el) && uiText(/^(close|schließen)?$/i, "is", "close").test((el.textContent || "").trim()) &&
          r.bottom <= ir.top + 5 && r.left >= ir.left + ir.width / 2 && onTop(el);
      }).sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right)[0];
  };
  const closed = (ms) => waitFor(() => !findSearchInput(), ms, 50);
  let ok = false, x = await waitFor(findX, 2000, 100);
  if (x) { realClick(x); ok = await closed(1500); }
  if (!ok && (x = findX())) { await trustedClick(x); ok = await closed(1500); }
  if (!ok) { await trustedKey("Escape"); ok = await closed(1500); }
  detachDebugger();
  log(ok ? "Invite-Fenster geschlossen." : "Invite-Fenster konnte nicht geschlossen werden (X gefunden: " + (x ? "ja" : "nein") + ").");
  return !!ok;
}

// ---- Ablauf über Seitenwechsel hinweg ----
const PENDING = uiText(/\b(pending|invited|invite sent|waiting)\b/i, "has", "pending");
// Offene Einladung: Das Profilbild ist abgedunkelt und in seiner Mitte liegt ein Ring mit X (bricht die Einladung ab).
// Sobald der Spieler angenommen hat, ist das Bild normal zu sehen. Der Name sieht in beiden Fällen gleich aus.
function isPendingRow(row, name) {
  // Sicherster Beleg für den Beitritt: "<Name> joined the party" im Party-Chat
  const joinedTexts = phrases("joined").map((p) => p.replace("{member}", "").trim());
  const joined = [...document.querySelectorAll("div, span, p")].some((el) => {
    const t = (el.textContent || "").trim().toLowerCase();
    return t.length < name.length + 40 && t.startsWith(name.toLowerCase()) && joinedTexts.some((j) => normText(t.slice(name.length)).startsWith(j));
  });
  if (joined) return false;
  // Faceits eigener Knopf zum Abbrechen einer offenen Einladung
  if (row.querySelector('[data-testid^="cancel-party-invite-"]')) return true;
  const rest = (row.innerText || "").split("\n").filter((l) => l.trim().toLowerCase() !== name.toLowerCase()).join("\n");
  if (PENDING.test(rest)) return true;
  const rr = row.getBoundingClientRect();
  const img = [...row.querySelectorAll("img")].find((el) => visible(el) && el.getBoundingClientRect().width >= 20);
  const ir = img && img.getBoundingClientRect();
  const cx = ir ? ir.left + ir.width / 2 : rr.left + 24, cy = ir ? ir.top + ir.height / 2 : rr.top + rr.height / 2;
  const icon = [...row.querySelectorAll("svg, button, [role=button], [role=progressbar]")].some((el) => {
    const r = el.getBoundingClientRect();
    return visible(el) && !el.querySelector("img") && r.width >= 8 && r.width <= 44 &&
      Math.abs(r.left + r.width / 2 - cx) <= 6 && Math.abs(r.top + r.height / 2 - cy) <= 6;
  });
  if (icon) return true;
  let opacity = 1;
  for (let el = img; el && row.contains(el); el = el.parentElement) {
    const cs = getComputedStyle(el), dark = (cs.filter || "").match(/(?:brightness|opacity)\(([\d.]+)\)/);
    opacity *= Number(cs.opacity) * (dark ? Math.min(1, Number(dark[1])) : 1);
  }
  return opacity < 0.75;
}
// Zeile eines beigetretenen Spielers (null, wenn er fehlt oder die Einladung noch offen ist)
function findPartyRow(name, evenIfCovered = false) {
  const row = findAnyRow(name, evenIfCovered);
  return row && !isPendingRow(row, name) ? row : null;
}
// Zeile eines Spielers im Party-Panel links, auch wenn seine Einladung noch offen ist
function findAnyRow(name, evenIfCovered = false) {
  const re = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*$", "i");
  const hits = [...document.querySelectorAll("div, span, p, a")].filter((el) => {
    if (!visible(el) || !re.test((el.textContent || "").trim())) return false;
    const r = el.getBoundingClientRect();
    if (r.left >= 320) return false;
    if (evenIfCovered) return true;
    // nur, was wirklich vorne liegt (nicht die Seitenleiste hinter dem Party-Fenster)
    const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
    return !!pt && (el.contains(pt) || pt.contains(el));
  });
  const leaf = hits.find((el) => ![...el.children].some((c) => hits.includes(c)));
  if (!leaf) return null;
  let row = leaf;
  for (let i = 0; i < 6 && row.parentElement; i++) {
    const r = row.getBoundingClientRect();
    if (r.height >= 40 && r.width >= 150) break;
    row = row.parentElement;
  }
  return row;
}

// Status auf dem Plugin-Button: Ladekreis und was das Plugin gerade macht (null = fertig, wieder "Convert Lobby")
let statusText = null, statusHint = "", statusDone = false;   // statusDone: nur eine Meldung, ohne Ladekreis
function setStatus(text, hint = "", done = false) {
  if (text !== statusText) log("Status:", text || "fertig");
  statusText = text; statusHint = hint; statusDone = done;
  renderStatus();
}
function renderStatus() {
  const host = document.getElementById("big-lobby-host");
  const btn = host && host.shadowRoot && host.shadowRoot.getElementById("go");
  if (!btn) return;
  if (statusText) {
    const box = btn.querySelector(".status");
    const label = box.querySelector(".label"), hint = box.querySelector(".hint");
    // Neue Meldung: die alte weich ausblenden. Zählt nur eine Zahl herunter, still austauschen.
    const shape = (t) => t.replace(/\d+/g, "#");
    if (btn.classList.contains("busy") && shape(label.textContent) !== shape(statusText)) {
      box.querySelectorAll(".old").forEach((el) => el.remove());
      const txt = box.querySelector(".txt"), old = txt.cloneNode(true);
      old.className = "txt old";
      old.style.left = txt.offsetLeft + "px";
      old.style.width = txt.offsetWidth + "px";
      box.append(old);
      setTimeout(() => old.remove(), 250);
      txt.classList.remove("fresh");
      void txt.offsetWidth;            // Einblenden neu starten
      txt.classList.add("fresh");
    }
    label.textContent = statusText;    // am Ende stehen lassen, damit die Meldung beim Ausblenden lesbar bleibt
    hint.textContent = statusHint;
    btn.classList.toggle("done", statusDone);
  }
  btn.classList.toggle("busy", !!statusText);
  btn.title = statusText || "";
  btn.setAttribute("aria-label", statusText || "Convert Lobby");
  fitButton(btn);
}
// Breite des Buttons an die gerade sichtbare Ansicht anpassen (Logo, Name oder Status), der Übergang kommt aus dem CSS
function fitButton(btn) {
  const view = btn.querySelector(btn.classList.contains("busy") ? ".status" : btn.classList.contains("open") ? ".name" : ".mark");
  if (view.offsetWidth) btn.style.width = view.offsetWidth + 2 + "px";   // 2 = Rahmen links und rechts
}

// Wartet, bis der gewählte Spieler in der neuen Lobby ist (auf die anderen muss nicht gewartet werden).
// Ein Klick auf den Plugin-Button bricht das Warten ab. Rückgabe: true = Spieler ist da.
const JOIN_TIMEOUT = 10 * 60 * 1000;
let joinWait = null;
async function waitForJoined(name) {
  const wait = joinWait = { stop: false };
  const end = Date.now() + JOIN_TIMEOUT;
  let status = "", reopened = false;
  log("Warte auf Beitritt von:", name);
  try {
    while (true) {
      if (findPartyRow(name)) { log(name, "ist in der neuen Lobby."); return true; }
      const any = findAnyRow(name, true);
      const now = !any ? "nicht in der Liste" : isPendingRow(any, name) ? "Einladung offen" : "beigetreten";
      if (now !== status) { status = now; log("Status von", name + ":", now, any ? "| HTML: " + any.outerHTML.slice(0, 900) : ""); }
      // Party-Fenster zugeklappt, der Spieler steht aber auf den Karten: einmal wieder öffnen
      if (!any && !reopened && readPartyCards().some((n) => n.toLowerCase() === name.toLowerCase())) {
        reopened = true;
        await openPartyChat();
        continue;
      }
      // Spieler ist da, aber das Invite-Fenster liegt noch davor: schließen und sofort neu prüfen
      if (findSearchInput() && findPartyRow(name, true) && (await closeInvitePanel())) continue;
      if (wait.stop) { log("Warten abgebrochen."); return false; }
      if (Date.now() >= end) { log("Wartezeit abgelaufen."); return false; }
      setStatus("Waiting for " + name + " to accept", "Click to stop");
      await sleep(1000);
    }
  } finally { joinWait = null; }
}

// Eintrag "Make leader" / "Make party leader", auch in anderen Sprachen
const MENU_ITEM = "button, [role=menuitem], [role=button], li, a";
const LEADER_WORD = uiText(/leader(?!board)|captain|anführer|gruppenleiter|partyleiter|kapitän|kapitan|kapitán|capit[aá]n|capitão|capitano|capitaine|chef d[eu]|l[ií]der|лидер|лідер|капитан|капітан|ledare|gruppeleder|johtaja|队长|隊長|リーダー|파티장|리더|قائد/i, "is", "leader");
const LEADER_EN = /(make|promote|transfer|give|set|pass|hand).{0,30}(leader(?!board)|captain)/i;
const CONFIRM = uiText(/^(confirm|yes|ok|transfer|promote|bestätigen|ja|confirmer|oui|confirmar|s[ií]|sim|conferma|potwierdź|tak|подтвердить|да|підтвердити|так|onayla|evet|potvrdit|ano|bekräfta|bekræft|vahvista|确认|確認|はい|확인|تأكيد)$/i, "is", "confirm");
// Gehört das Element zu einem Fenster, in dem der Name dieses Spielers steht? (row = seine Zeile im Party-Panel)
function aboutPlayer(el, name, row) {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.contains(row)) return false;      // schon die ganze Seite, kein eigenes Fenster
    if ((box.textContent || "").toLowerCase().includes(name.toLowerCase())) return true;
  }
  return false;
}
// Wartet, bis ein Element nicht mehr animiert wird und an seiner Mitte wirklich anklickbar ist
async function settled(el, timeout = 3000) {
  const end = Date.now() + timeout;
  let last = "", same = 0;
  while (Date.now() < end) {
    const r = el.getBoundingClientRect();
    const pos = [r.left, r.top, r.width, r.height].map(Math.round).join();
    const pt = pageElementAt(r.left + r.width / 2, r.top + r.height / 2);
    same = pos === last && pt && el.contains(pt) ? same + 1 : 0;
    if (same >= 2) return true;
    last = pos;
    await sleep(100);
  }
  return false;
}
function leaderItems() {
  const ok = (el, re) => {
    const t = (el.textContent || "").trim() || el.getAttribute("aria-label") || "";
    return visible(el) && t.length <= 50 && re.test(t);
  };
  const found = [...document.querySelectorAll(MENU_ITEM)].filter((el) => ok(el, LEADER_WORD));
  // Einträge ohne Button-/Menü-Kennzeichnung nur mit eindeutigem englischem Text
  const all = found.length ? found : [...document.querySelectorAll("div, span")].filter((el) => ok(el, LEADER_EN));
  return all.filter((el) => ![...el.querySelectorAll("*")].some((c) => all.includes(c)));
}

// Macht den gewählten Spieler zum Party-Leader. Wird erst aufgerufen, wenn er in der neuen Lobby ist.
async function makeLeader(name) {
  log("Party-Leader soll werden:", name);
  setStatus("Making " + name + " party leader…");
  // 1) Zeile des Spielers im Party-Panel finden, das Panel bei Bedarf wieder öffnen
  let row = await waitFor(() => findPartyRow(name), 3000, 200);
  if (!row) { await openPartyChat(); row = await waitFor(() => findPartyRow(name), 5000, 200); }
  if (!row) { log("Zeile von", name, "im Party-Panel nicht gefunden – Leader nicht gewechselt."); return false; }

  // 2) Spieler anklicken und im neu erschienenen Menü den Leader-Eintrag suchen
  const added = [];
  const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) added.push(n); })));
  mo.observe(document.body, { childList: true, subtree: true });
  const before = new Set(leaderItems());        // was schon vorher da war, gehört nicht zum Menü dieses Spielers
  const findItem = () => row && leaderItems().find((el) => row.contains(el) || (!before.has(el) && aboutPlayer(el, name, row)));
  const BUTTONS = "button, [role=button]";
  let item = findItem();
  // Nur die Zeile selbst anklicken, nie das Profilbild: dort sitzt bei offenen Einladungen das X zum Abbrechen
  for (let i = 0; i < 2 && !item; i++) {
    row = findPartyRow(name);
    if (!row) break;
    await trustedClick(row);
    item = await waitFor(findItem, 2500, 80);
  }
  mo.disconnect();
  if (!item) {
    const summary = added.filter((e) => visible(e) && (e.innerText || "").trim()).slice(0, 4)
      .map((e) => (e.innerText || "").trim().replace(/\s+/g, " ").slice(0, 120));
    log("Kein Leader-Eintrag gefunden (bitte an Claude schicken):", JSON.stringify(summary),
      "| HTML:", added.filter(visible).slice(0, 2).map((e) => e.outerHTML.slice(0, 500)).join(" ## "));
    detachDebugger();
    return false;
  }
  log("Klicke:", (item.textContent || item.getAttribute("aria-label") || "").trim());
  const itemEl = item.closest(MENU_ITEM) || item;
  // Direkt darunter steht "Remove from party": nur klicken, wenn der Eintrag ruhig steht und wirklich getroffen wird
  if (!(await settled(itemEl))) { log("Leader-Eintrag ist verdeckt oder bewegt sich – nicht geklickt."); detachDebugger(); return false; }
  await trustedClick(itemEl);

  // 3) Fenster "Make <Spieler> the new party leader" mit Confirm bestätigen
  const findConfirm = () => [...document.querySelectorAll(BUTTONS)].find((el) =>
    visible(el) && !el.disabled && CONFIRM.test((el.textContent || "").trim()) && aboutPlayer(el, name, row));
  let ok = false;
  if (!(await waitFor(findConfirm, 8000, 100))) log("Bestätigungsfenster ist nicht erschienen.");
  else {
    for (let i = 1; i <= 3 && !ok; i++) {
      const btn = findConfirm();
      if (btn && (await settled(btn))) {
        log("Klicke Confirm, Versuch", i);
        await trustedClick(btn);
      }
      ok = !!(await waitFor(() => !findConfirm(), 3000, 100));
    }
    log(ok ? "Bestätigt." : "Bestätigungsfenster ist noch offen.");
  }
  detachDebugger();
  return ok;
}

// Status ausblenden und kurz warten, damit er vor der Abschlussmeldung wirklich verschwindet
const finished = async () => { setStatus(null); await sleep(100); };

// Schließt das kleine Spielerfenster (Name, Profil, Nachricht), das nach dem Leader-Wechsel offen bleibt
async function closePlayerPopup(name) {
  const isMessage = uiText(/^\s*message\s*$/i, "is", "message");
  const findX = () => {
    const row = findAnyRow(name, true);
    const icons = new Set([...document.querySelectorAll("button, [role=button], svg")].map((el) => el.closest("button, [role=button]") || el));
    return [...icons].find((el) => {
      const r = el.getBoundingClientRect();
      if (!visible(el) || r.width > 48 || r.height > 48 || (el.textContent || "").trim() || !onTop(el) || (row && row.contains(el))) return false;
      // Fenster = nächster Kasten mit dem Namen des Spielers und dem Eintrag "Message"; das X sitzt oben rechts darin
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
        const b = box.getBoundingClientRect();
        if (b.width > 450 || (row && box.contains(row))) return false;
        if (b.width < 180 || !(box.textContent || "").toLowerCase().includes(name.toLowerCase())) continue;
        if (![...box.querySelectorAll("*")].some((e) => isMessage.test((e.textContent || "").trim()))) continue;
        return b.right - r.right <= 60 && r.top - b.top <= 60;
      }
      return false;
    });
  };
  let x = await waitFor(findX, 2000, 100);
  if (!x) { log("Kein offenes Spielerfenster gefunden."); return true; }
  const closed = () => waitFor(() => !findX(), 1500, 50);
  realClick(x);
  let ok = await closed();
  if (!ok && (x = findX())) { await trustedClick(x); ok = await closed(); }
  if (!ok) { await trustedKey("Escape"); ok = await closed(); }
  detachDebugger();
  log(ok ? "Spielerfenster geschlossen." : "Spielerfenster konnte nicht geschlossen werden.");
  return !!ok;
}

async function run() {
  try { log("Version", chrome.runtime.getManifest().version); } catch (e) { /* nur zur Info */ }
  watchButton();
  const state = JSON.parse(sessionStorage.getItem("bigLobbyStateV2") || "null");

  const onClub = !!getClubId() && location.pathname.includes("/club/" + getClubId());
  if (state && onClub) {
    setStatus("Opening club…");
    if (!location.pathname.includes("/parties")) { location.href = getClubUrl(); return; } // z. B. nach Weiterleitung
    sessionStorage.removeItem("bigLobbyStateV2");
    log("Sprache der Seite:", pageLangs().join(", "));
    forceLtr();
    try {
      await sleep(600); // kurz warten, createLobby() wartet selbst auf den Create-Button
      let members = state.members;
      log("Starte mit Mitgliedern:", members);
      await createLobby();
      detachDebugger();
      await sleep(1200);
      const me = (readPartyPanelNames()[0] || CONFIG.MY_NICKNAME || "").toLowerCase();
      members = members.filter((n) => n.toLowerCase() !== me);
      log("Einzuladen:", members);
      if (!members.length) {
        await finished();
        alert("Lobby created, but nobody to invite (you were the only one in the party).");
        return;
      }
      const leader = state.leader || "";   // nur gesetzt, wenn der Spieler beim Start in der Party war
      await inviteMembers(members);
      await closeInvitePanel();
      let msg = "Convert Lobby done. Invited: " + members.join(", ");
      if (leader && leader.toLowerCase() !== me) {
        if (!(await waitForJoined(leader))) msg += "\nParty leader not changed: " + leader + " has not joined.";
        else {
          const ok = await makeLeader(leader);
          await closePlayerPopup(leader);
          msg += ok ? "\nParty leader: " + leader : "\nCould not set party leader (" + leader + ") – details in the console (F12).";
        }
      }
      await finished();
      alert(msg);
    } catch (e) {
      detachDebugger();
      await finished();
      console.error(e);
      alert("Convert Lobby " + VERSION + ": " + e.message + " (details in the console, F12)");
    }
    return;
  }
}

// ---- Einstellungen (Hover-Menü) ----
function loadSettings() {
  const d = { from: 10, to: 10, verify: true, voice: false, publish: false, leader: "" };
  try { return { ...d, ...JSON.parse(localStorage.getItem("bigLobbySettings")) }; } catch (e) { return d; }
}
function saveSettings(x) { localStorage.setItem("bigLobbySettings", JSON.stringify(x)); }

// Arabisch: Faceit spiegelt die Seite. Während des Ablaufs links-nach-rechts anzeigen, damit alle Positionen stimmen
const forceLtr = () => { if (document.documentElement.dir === "rtl") document.documentElement.dir = "ltr"; };

// ---- Ablauf beim Klick ----
async function startBigLobby(leader = "") {
  forceLtr();
  setStatus("Reading party…");
  let members = readPartyCards();
  if (!members.length) members = getPartyMembers();
  if (!members.length) {
    await openPartyChat();
    await sleep(500);
    members = readPartyPanelNames();
  }
  if (!members.length) {
    const saved = localStorage.getItem("bigLobbyNames") || "";
    const input = prompt("No party members found. Enter names (comma separated):", saved);
    if (input === null) { setStatus(null); return; }
    members = input.split(",").map((n) => n.trim()).filter(Boolean);
  }
  log("Gefundene Party-Mitglieder:", members);
  localStorage.setItem("bigLobbyNames", members.join(", "));
  sessionStorage.setItem("bigLobbyStateV2", JSON.stringify({ members, leader: members.some((n) => n.toLowerCase() === leader.toLowerCase()) ? leader : "" }));

  setStatus("Opening club…");
  // Gewählten Club in der Seitenleiste anklicken (dafür bei Bedarf "N more" aufklappen)
  const clubLink = () => (clubsSection() || document).querySelector('a[href*="/club/' + getClubId() + '"]');
  const cl = clubLink();
  if (cl && visible(cl) && !location.pathname.includes("/club/" + getClubId())) {
    realClick(cl);
    log("Club in der Seitenleiste angeklickt:", (cl.innerText || "").split("\n")[0].trim());
    await sleep(900);
  } else log("Club-Eintrag in der Seitenleiste nicht sichtbar – gehe direkt zur Club-Seite.");
  if (location.pathname.includes("/club/" + getClubId()) && location.pathname.includes("/parties")) run();
  else location.href = getClubUrl();
}

// ---- Button im Elobrothers-Stil (dunkel, weiß, Limette), nur auf /matchmaking ----
const isMatchmaking = () => /\/matchmaking(\/|$)/.test(location.pathname);

function addButton() {
  const old = document.getElementById("big-lobby-host");
  if (old) {
    if (versionNumber(old.dataset.version) >= versionNumber(VERSION)) return;
    log("Eine ältere Version ist auch aktiv, Version", VERSION, "übernimmt.");
    old.remove();   // ältere Version der Erweiterung: ihren Button ersetzen
  }
  const host = document.createElement("div");
  host.id = "big-lobby-host";
  host.dataset.version = VERSION;
  Object.assign(host.style, { position: "fixed", zIndex: 2147483647 });
  const root = host.attachShadow({ mode: "open" });
  const opts = (sel) => Array.from({ length: 10 }, (_, i) =>
    '<option value="' + (i + 1) + '"' + (i + 1 === sel ? " selected" : "") + ">" + (i + 1) + "</option>").join("");
  const st = loadSettings();
  const LOGO = `<svg class="logo" viewBox="83.1 154.3 353.7 210.7" aria-hidden="true"><path fill="currentColor" d="M 83.1,154.7 H 218.5 L 313.9,316.9 H 364.2 C 374.5,316.9 382.9,309.0 382.9,298.5 C 382.9,288.0 374.7,279.9 364.2,279.9 H 312.5 L 287.7,238.0 H 357.2 C 367.0,238.0 374.7,230.2 374.7,220.4 C 374.7,210.7 367.0,203.0 357.2,203.0 H 267.6 L 239.0,154.3 H 385.9 C 411.0,154.3 431.2,174.4 431.2,195.6 V 220.0 C 431.2,239.1 421.8,252.0 406.5,258.4 C 427.2,264.5 436.8,281.3 436.8,301.7 V 326.3 C 436.8,350.0 415.7,365.0 385.5,365.0 H 285.2 L 189.6,203.3 H 83.1 Z M 83.1,238.0 H 189.5 L 214.0,279.9 H 83.1 Z M 83.1,316.9 H 235.8 L 264.2,365.0 H 83.1 Z"/></svg>`;
  root.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      .wrap { position: relative; font-family: Inter, "Segoe UI", Arial, sans-serif; color: #fff; }
      /* .pop reicht bis zum Button, damit das Menü auf dem Weg dorthin offen bleibt */
      .pop { position: absolute; right: 0; bottom: 100%; padding-bottom: 8px; visibility: hidden; opacity: 0; transform: translateY(6px);
        transition: opacity .16s ease, transform .16s ease, visibility 0s linear .16s; }
      .wrap:hover .pop { visibility: visible; opacity: 1; transform: none; transition: opacity .2s ease, transform .2s ease, visibility 0s; }
      .wrap.dragging .pop, .wrap.moved .pop { visibility: hidden; opacity: 0; transition: none; }
      .wrap.dragging .btn { cursor: grabbing; }
      .menu { width: 270px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #34425f transparent; padding: 14px;
        background: #0b1020; border: 1px solid #263149; border-radius: 10px;
        box-shadow: 0 10px 30px rgba(0,0,0,.55); }
      .title { display: flex; align-items: center; gap: 9px; font-family: "Bebas Neue", Oswald, Impact, "Arial Narrow", sans-serif;
        font-size: 22px; letter-spacing: .5px; text-transform: uppercase; color: #ffffff; margin: 0 0 2px; }
      .logo { height: 18px; width: auto; flex: none; }
      .sub { font-size: 12px; color: #a3adc2; margin: 0 0 12px; }
      .row { display: flex; align-items: center; justify-content: space-between; margin: 8px 0; font-size: 14px; }
      select { background: #141b2e; color: #fff; border: 1px solid #2f3b57; border-radius: 6px;
        padding: 6px 10px; font-size: 14px; min-width: 76px; }
      option:disabled { color: #56617c; }
      select:focus { outline: 1px solid #8ea2d0; }
      .sw { position: relative; width: 40px; height: 22px; display: inline-block; }
      .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
      .sw i { position: absolute; inset: 0; background: #2a3550; border-radius: 22px; cursor: pointer; transition: background .15s; }
      .sw i::after { content: ""; position: absolute; width: 16px; height: 16px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: transform .15s; }
      .sw input:checked + i { background: #5b78c7; }
      .sw input:checked + i::after { transform: translateX(18px); }
      .field { margin-top: 8px; }
      .field label { display: block; font-size: 12px; color: #a3adc2; margin-bottom: 4px; }
      .field input { width: 100%; background: #141b2e; color: #fff; border: 1px solid #2f3b57;
        border-radius: 6px; padding: 6px 8px; font-size: 12px; }
      .field input:focus { outline: 1px solid #8ea2d0; }
      .field .head { display: flex; justify-content: space-between; align-items: baseline; }
      .err { font-size: 11px; color: #ff8a8a; }
      .brand { margin-top: 5px; font-size: 11px; letter-spacing: .4px; color: #8b97b0; }
      /* Drei Ansichten liegen übereinander: .mark (Logo), .name ("Convert Lobby", beim Drüberfahren), .status (Plugin arbeitet) */
      .btn { position: relative; display: block; height: 46px; margin: 0; padding: 0; overflow: hidden; cursor: pointer;
        touch-action: none; user-select: none; background: #11182b; color: #ffffff; border: 1px solid #34425f; border-radius: 8px;
        transition: width .24s cubic-bezier(.2,0,0,1), background-color .2s ease, border-color .2s ease; }
      .btn:hover { background: #1b2742; border-color: #6a7fae; }
      .btn:focus-visible { outline: 2px solid #8ea2d0; outline-offset: 2px; }
      .btn.busy { cursor: default; }
      .view { position: absolute; top: 0; left: 50%; height: 100%; width: max-content; padding: 0 18px; display: flex; align-items: center;
        opacity: 0; transform: translateX(-50%); transition: opacity .14s ease; }
      .btn:not(.busy):not(.open) .mark, .btn.open:not(.busy) .name, .btn.busy .status { opacity: 1; transition: opacity .2s ease .06s; }
      .mark .logo { height: 24px; }
      .name { font-family: "Bebas Neue", Oswald, Impact, "Arial Narrow", sans-serif; font-size: 20px; letter-spacing: .6px; text-transform: uppercase; }
      .status { gap: 12px; max-width: min(358px, 100vw - 18px); font-family: Inter, "Segoe UI", Arial, sans-serif; font-size: 14px; font-weight: 600; text-align: left; }
      .txt { min-width: 0; }
      .txt.fresh { animation: fade .2s ease .06s backwards; }
      .txt.old { position: absolute; animation: fade .14s ease reverse forwards; }
      .label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .hint { display: block; font-size: 11px; font-weight: 400; color: #a3adc2; }
      .hint:empty { display: none; }
      .spin { flex: none; width: 20px; height: 20px; border-radius: 50%; border: 3px solid #34425f; border-top-color: #8ea2d0; }
      .btn.done .spin { display: none; }
      .btn.busy .spin { animation: turn .8s linear infinite; }
      @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { .btn, .view, .pop, .wrap:hover .pop { transition: none !important; } .txt.fresh, .txt.old { animation-duration: 1ms; animation-delay: 0s; } }
      @keyframes turn { to { transform: rotate(360deg); } }
    </style>
    <div class="wrap">
      <div class="pop"><div class="menu">
        <p class="title">${LOGO}Convert Lobby</p>
        <p class="sub">Settings · v${VERSION}</p>
        <div class="row"><span>Level from</span><select id="from">${opts(st.from)}</select></div>
        <div class="row"><span>Level to</span><select id="to">${opts(st.to)}</select></div>
        <div class="row"><span>Verification required</span><label class="sw"><input type="checkbox" id="verify" ${st.verify ? "checked" : ""}><i></i></label></div>
        <div class="row"><span>Voice required</span><label class="sw"><input type="checkbox" id="voice" ${st.voice ? "checked" : ""}><i></i></label></div>
        <div class="row"><span>Publish in Party Finder</span><label class="sw"><input type="checkbox" id="publish" ${st.publish ? "checked" : ""}><i></i></label></div>
        <div class="field"><div class="head"><label for="club">Clubs</label><span class="err" id="clubErr"></span></div>
          <select id="club" style="width:100%"></select></div>
        <div class="field"><div class="head"><label for="leader">Party leader</label></div>
          <select id="leader" style="width:100%"></select></div>
        <div class="brand" style="margin-top:8px">by Elobrother taiZen</div>
        
      </div></div>
      <button class="btn" id="go" aria-label="Convert Lobby"><span class="view mark">${LOGO}</span><span class="view name">Convert Lobby</span><span class="view status"><i class="spin"></i><span class="txt"><span class="label"></span><span class="hint"></span></span></span></button>
    </div>`;
  const fromEl = root.getElementById("from");
  const toEl = root.getElementById("to");
  // "Level from" darf nicht höher sein als "Level to": höhere Level ausgrauen
  const greyOut = () => [...fromEl.options].forEach((o) => { o.disabled = Number(o.value) > Number(toEl.value); });
  greyOut();
  const onChange = (changed) => {
    let from = Number(fromEl.value), to = Number(toEl.value);
    if (from > to) { if (changed === "from") to = from; else from = to; }
    fromEl.value = from; toEl.value = to;
    st.from = from; st.to = to;
    greyOut();
    saveSettings(st);
  };
  fromEl.onchange = () => onChange("from");
  toEl.onchange = () => onChange("to");
  ["verify", "voice", "publish"].forEach((k) => {
    root.getElementById(k).onchange = (e) => { st[k] = e.target.checked; saveSettings(st); };
  });
  const clubEl = root.getElementById("club");
  const clubErr = root.getElementById("clubErr");
  const fillClubs = () => {
    if (root.activeElement === clubEl) return;      // nicht stören, solange die Auswahl offen ist
    let list = scanClubs();
    const cur = getClubId();
    if (cur && !list.some((c) => c.id === cur)) list = [{ id: cur, name: "Selected club" }, ...list];
    clubEl.innerHTML = (cur ? "" : '<option value="" disabled selected>Choose a club</option>') + list.map((c) =>
      '<option value="' + c.id + '"' + (c.id === cur ? " selected" : "") + ">" + c.name.replace(/</g, "&lt;") + "</option>").join("");
    clubErr.textContent = list.length > 1 ? "" : "Clubs are read from the left sidebar.";
  };
  fillClubs();
  (async () => {
    const ok = await refreshClubsFromApi();
    fillClubs();
    if (!ok) { await expandClubs(30); fillClubs(); }     // Notlösung: Seitenleiste / "N more"-Fenster
  })();
  setInterval(() => {
    fillClubs();
  }, 3000);
  root.querySelector(".wrap").addEventListener("mouseenter", () => {
    fillClubs();
    if (Date.now() - lastApiFetch > 300000 && localStorage.getItem("bigLobbyClubsSource") === "api") refreshClubsFromApi().then(fillClubs);
  });
  clubEl.onchange = () => { localStorage.setItem("bigLobbyClubId", clubEl.value); clubErr.textContent = "Saved."; };
  // Party-Leader: Spieler der aktuellen Party (Karten) plus die zuletzt gemerkten Namen
  const leaderEl = root.getElementById("leader");
  let party = null, goneSince = 0, shown = "";      // party = zuletzt erkannte Party (nur bis zum Neuladen der Seite)
  const fillLeaders = () => {
    const now = currentParty();
    if (now) party = now;
    const cur = loadSettings().leader || "";
    const inParty = (n) => !!party && party.some((x) => x.toLowerCase() === n.toLowerCase());
    // Gewählter Spieler ist seit 10 Sekunden nicht mehr in der Party: Auswahl vergessen (nicht während das Plugin arbeitet)
    if (now && cur && !inParty(cur) && !statusText) {
      if (!goneSince) goneSince = Date.now();
      else if (Date.now() - goneSince > 10000) { st.leader = ""; saveSettings(st); goneSince = 0; log("Party-Leader-Auswahl zurückgesetzt:", cur, "ist nicht mehr in der Party."); }
    } else goneSince = 0;
    if (root.activeElement === leaderEl) return;     // nicht stören, solange die Auswahl offen ist
    const mine = myNickname() || "Me";
    const names = [...new Set(party || [])].filter((n) => n.toLowerCase() !== mine.toLowerCase());
    const key = JSON.stringify([mine, names, cur]);
    if (key === shown) return;
    shown = key;
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    leaderEl.innerHTML = '<option value="">' + esc(mine) + '</option>' +
      names.map((n) => '<option value="' + esc(n) + '"' + (n.toLowerCase() === cur.toLowerCase() ? " selected" : "") + ">" + esc(n) + "</option>").join("");
  };
  fillLeaders();
  setInterval(fillLeaders, 1500);
  const wrapEl = root.querySelector(".wrap");
  wrapEl.addEventListener("mouseenter", fillLeaders);
  leaderEl.onchange = () => { st.leader = leaderEl.value; saveSettings(st); leaderEl.blur(); };
  root.getElementById("go").onclick = () => {
    if (joinWait) { joinWait.stop = true; return; }   // läuft noch das Warten auf den neuen Leader: nur abbrechen
    if (statusText) return;                           // Plugin arbeitet schon: nicht doppelt starten
    if (!getClubId()) {                               // ohne Auswahl nichts starten, der Nutzer entscheidet selbst
      const text = "Choose a club first";
      setStatus(text, "", true);
      setTimeout(() => { if (statusText === text) setStatus(null); }, 4000);
      return;
    }
    leaderEl.blur(); fillLeaders();
    startBigLobby(leaderEl.value).catch((e) => { setStatus(null); console.error(e); alert("Convert Lobby " + VERSION + ": " + e.message + " (details in the console, F12)"); });
  };
  // Maus über Button oder Menü (oder Tastatur-Fokus): Name statt Logo zeigen
  const goEl = root.getElementById("go");
  const showName = () => { goEl.classList.toggle("open", wrapEl.matches(":hover") || goEl.matches(":focus-visible")); fitButton(goEl); };
  ["mouseenter", "mouseleave", "focusin", "focusout"].forEach((t) => wrapEl.addEventListener(t, showName));
  document.body.appendChild(host);
  makeMovable(host, wrapEl, goEl);
  renderStatus();
  const sizes = new ResizeObserver(() => fitButton(goEl));     // Text geändert oder Schrift nachgeladen
  root.querySelectorAll(".view").forEach((v) => sizes.observe(v));
}

// ---- Button mit gedrückter Maustaste verschieben ----
// Gemerkt wird der Abstand zum jeweils näheren Rand. So bleibt der Button am Rand, wenn sich die Fenstergröße ändert.
const EDGE = 8, MENU_GAP = 8, DRAG_START = 5;
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
function loadButtonPos() {
  const d = { x: "right", dx: 20, y: "bottom", dy: 20 };
  try {
    const p = JSON.parse(localStorage.getItem("bigLobbyButtonPos"));
    const ok = p && ["left", "right"].includes(p.x) && ["top", "bottom"].includes(p.y) && Number.isFinite(p.dx) && Number.isFinite(p.dy);
    return ok ? p : d;
  } catch (e) { return d; }
}
function makeMovable(host, wrap, btn) {
  const pop = wrap.querySelector(".pop"), menu = wrap.querySelector(".menu");
  let pos = loadButtonPos(), grab = null;
  const view = () => ({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight });
  const btnWidth = () => parseFloat(btn.style.width) || btn.offsetWidth;   // Zielbreite, auch während des Übergangs

  // Button setzen, immer ganz im sichtbaren Bereich
  const place = () => {
    const v = view();
    const dx = clamp(pos.dx, EDGE, Math.max(EDGE, v.w - btnWidth() - EDGE));
    const dy = clamp(pos.dy, EDGE, Math.max(EDGE, v.h - btn.offsetHeight - EDGE));
    Object.assign(host.style, { left: "auto", right: "auto", top: "auto", bottom: "auto", [pos.x]: dx + "px", [pos.y]: dy + "px" });
    placeMenu(v, dx, dy);
  };
  // Menü dorthin, wo Platz ist: über den Button, darunter, sonst daneben
  const placeMenu = (v, dx, dy) => {
    const h = btn.offsetHeight, w = btnWidth(), menuW = menu.offsetWidth;
    menu.style.maxHeight = "none";
    const need = menu.offsetHeight + MENU_GAP + EDGE;
    const top = pos.y === "top" ? dy : v.h - dy - h;
    const left = pos.x === "left" ? dx : v.w - dx - w;
    const above = top, below = v.h - top - h;
    const css = { left: "auto", right: "auto", top: "auto", bottom: "auto", padding: "0" };
    const beside = v.w - dx - w >= menuW + MENU_GAP + EDGE;
    if (above < need && below < need && beside) {
      const maxH = v.h - 2 * EDGE;
      menu.style.maxHeight = maxH + "px";
      const menuTop = clamp(top + h / 2 - menu.offsetHeight / 2, EDGE, Math.max(EDGE, v.h - EDGE - menu.offsetHeight));
      css.top = menuTop - top + "px";
      css[pos.x] = "100%";
      css[pos.x === "left" ? "paddingLeft" : "paddingRight"] = MENU_GAP + "px";
    } else {
      const up = above >= need || above >= below;
      menu.style.maxHeight = Math.max(80, (up ? above : below) - MENU_GAP - EDGE) + "px";
      css[up ? "bottom" : "top"] = "100%";
      css[up ? "paddingBottom" : "paddingTop"] = MENU_GAP + "px";
      css.left = clamp(pos.x === "left" ? left : left + w - menuW, EDGE, Math.max(EDGE, v.w - EDGE - menuW)) - left + "px";
      // Am rechten Rand rechts ausrichten, damit das Menü beim Breiterwerden des Buttons ruhig stehen bleibt
      if (pos.x === "right") { css.right = left + w - menuW >= EDGE ? "0" : left + w - EDGE - menuW + "px"; css.left = "auto"; }
    }
    Object.assign(pop.style, css);
  };

  btn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const r = btn.getBoundingClientRect();
    grab = { id: e.pointerId, x: e.clientX, y: e.clientY, fx: (e.clientX - r.left) / r.width, oy: e.clientY - r.top, moved: false };
    btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener("pointermove", (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    if (!grab.moved && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < DRAG_START) return;
    grab.moved = true;
    wrap.classList.add("dragging");
    const v = view(), w = btnWidth(), h = btn.offsetHeight;
    const left = clamp(e.clientX - grab.fx * w, EDGE, Math.max(EDGE, v.w - w - EDGE));
    const top = clamp(e.clientY - grab.oy, EDGE, Math.max(EDGE, v.h - h - EDGE));
    const isLeft = left + w / 2 < v.w / 2, isTop = top + h / 2 < v.h / 2;
    pos = { x: isLeft ? "left" : "right", dx: Math.round(isLeft ? left : v.w - left - w),
      y: isTop ? "top" : "bottom", dy: Math.round(isTop ? top : v.h - top - h) };
    place();
  });
  let skipClick = false;
  const drop = (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    const moved = grab.moved;
    grab = null;
    if (!moved) return;
    wrap.classList.remove("dragging");
    wrap.classList.add("moved");         // Menü erst wieder zeigen, wenn die Maus neu auf den Button kommt
    localStorage.setItem("bigLobbyButtonPos", JSON.stringify(pos));
    skipClick = true;                    // Loslassen nach dem Verschieben ist kein Klick
    setTimeout(() => { skipClick = false; }, 0);
  };
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => btn.addEventListener(t, drop));
  wrap.addEventListener("click", (e) => { if (skipClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  wrap.addEventListener("mouseleave", () => wrap.classList.remove("moved"));
  wrap.addEventListener("mouseenter", place);
  window.addEventListener("resize", place);
  new ResizeObserver(place).observe(btn);     // Button wird breiter oder schmaler (Name, Status)
  place();
}

// Button nur auf der Matchmaking-Seite zeigen (Seite wechselt ohne Neuladen, daher regelmäßig prüfen)
function watchButton() {
  const update = () => {
    const host = document.getElementById("big-lobby-host");
    if (document.body && (!host || versionNumber(host.dataset.version) < versionNumber(VERSION))) addButton();   // immer anzeigen, bei Bedarf neu einfügen
  };
  update();
  setInterval(update, 800);
}

run();
