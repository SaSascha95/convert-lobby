// Sprache des Plugins: say("saved") liefert den Text in der gewählten Sprache, translate(root) füllt ganze Seiten aus.
// Die Auswahl steht im Menü am Symbol unter "Settings" und liegt unter "language" in chrome.storage.local.
// "auto" nimmt die Sprache der Faceit-Seite. Die Menüs außerhalb von Faceit lesen sie aus "faceitLang", sonst gilt die Sprache des Browsers.
// Gehört zu texts.js. Mit dem Erkennen von Faceits Texten (i18n.js) hat die Auswahl nichts zu tun.

const LANGUAGES = {
  "en": "English", "ar": "العربية", "cs": "Čeština", "de": "Deutsch", "es": "Español", "fi": "Suomi", "fr": "Français", "hr": "Hrvatski",
  "hu": "Magyar", "id": "Bahasa Indonesia", "ja": "日本語", "ko": "한국어", "mk": "Македонски", "ms": "Bahasa Melayu", "pl": "Polski",
  "pt": "Português", "pt-br": "Português (Brasil)", "ro": "Română", "ru": "Русский", "sv": "Svenska", "th": "ไทย", "tl": "Filipino", "tr": "Türkçe",
  "uk": "Українська", "vi": "Tiếng Việt", "zh": "中文"
};
// Für Datum und Mehrzahl: überall unser Kalender und unsere Ziffern
const LOCALES = { "en": "en-GB", "ar": "ar-u-ca-gregory-nu-latn", "th": "th-u-ca-gregory", "tl": "fil", "pt": "pt-PT", "pt-br": "pt-BR", "zh": "zh-CN" };
const ON_FACEIT = /(^|\.)faceit\.com$/.test(location.hostname);

let langChoice = "auto", faceitLang = null, langShown = null;
const langListeners = [];

// "de-AT" -> "de", "fil" -> "tl", unbekannt -> null
function knownLang(tag) {
  const full = String(tag || "").toLowerCase().replace("_", "-"), short = full.split("-")[0];
  return TEXTS[full] ? full : short === "fil" ? "tl" : TEXTS[short] ? short : null;
}
const pageLang = () => knownLang((location.pathname.match(/^\/([a-z]{2,3}(?:-[a-z]{2})?)(?=\/|$)/i) || [])[1]) || knownLang(document.documentElement.lang);
const NOT_ON_FACEIT = ["ro"];              // Diese Sprachen bietet Faceit nicht an. Wer sie im Browser hat, nutzt Faceit meist auf Englisch.
function autoLang() {
  const page = ON_FACEIT ? pageLang() : faceitLang;
  const browser = (navigator.languages || []).map(knownLang).find(Boolean) || "en";
  return !page || (page === "en" && NOT_ON_FACEIT.includes(browser)) ? browser : page;
}
const uiLang = () => TEXTS[langChoice] ? langChoice : autoLang();
const uiLocale = () => LOCALES[uiLang()] || uiLang();
const uiDir = () => uiLang() === "ar" ? "rtl" : "ltr";

// values füllt die Platzhalter. Hängt der Text von der Anzahl ab, entscheidet values.n
function say(key, values = {}) {
  let text = TEXTS[uiLang()][key], locale = uiLocale();
  if (text === undefined) { text = TEXTS.en[key]; locale = "en"; }
  if (typeof text === "object") text = text[new Intl.PluralRules(locale).select(values.n)] || text.other;
  return text.replace(/\{(\w+)\}/g, (all, name) => name in values ? values[name] : all);
}
const sayDate = (time, month) => new Date(time).toLocaleDateString(uiLocale(), { day: "numeric", month, year: "numeric" });

// data-say = Text, data-say-label = Beschriftung für Vorleseprogramme
function translate(root) {
  root.querySelectorAll("[data-say]").forEach((el) => {
    const text = say(el.dataset.say);
    if (el.textContent !== text) el.textContent = text;
  });
  root.querySelectorAll("[data-say-label]").forEach((el) => el.setAttribute("aria-label", say(el.dataset.sayLabel)));
}

// Ruft fn bei jedem Wechsel der Sprache auf, das erste Mal, sobald die Auswahl geladen ist
function onLanguage(fn) {
  langListeners.push(fn);
  if (langShown) fn();
}
function checkLanguage() {
  if (langShown === uiLang()) return;
  langShown = uiLang();
  langListeners.forEach((fn) => fn());
}
const languageLoaded = chrome.storage.local.get({ language: "auto", faceitLang: null }).catch(() => ({ language: "auto" })).then((saved) => {
  langChoice = saved.language;
  faceitLang = knownLang(saved.faceitLang);
  checkLanguage();
  if (!ON_FACEIT) return;
  // Faceit kann die Sprache wechseln, ohne neu zu laden. Merken, damit das Menü am Symbol dieselbe nimmt.
  let seen = null;
  const follow = () => {
    checkLanguage();
    const now = pageLang();
    if (!now || now === seen || document.hidden) return;
    seen = now;
    try { chrome.storage.local.set({ faceitLang: now }).catch(() => {}); } catch (e) { /* Erweiterung wurde neu geladen */ }
  };
  follow();
  setInterval(follow, 2000);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !(changes.language || changes.faceitLang)) return;
  if (changes.language) langChoice = changes.language.newValue || "auto";
  if (changes.faceitLang) faceitLang = knownLang(changes.faceitLang.newValue);
  checkLanguage();
});
