// SPDX-License-Identifier: GPL-3.0-or-later
// Seul point d'accès à localStorage. Rien n'y est écrit sans consentement (case « Mémoriser
// dans ce navigateur ») : sans lui, seule la suppression reste possible.
"use strict";

(function (Soup) {
  const KEYS = {
    consent: "banc-soupe-persist-v1",   // seule trace du choix lui-même
    history: "banc-soupe-history-v1",   // clé de la v0.2 : ne pas la renommer
    kwargs: "banc-soupe-kwargs-v1",     // dernière valeur valide de chat_template_kwargs
    lang: "banc-soupe-lang-v1",         // langue de l'interface
    notes: "banc-soupe-notes-v1",       // notes du carnet
  };

  const get = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

  const enabled = () => get(KEYS.consent) === "1";

  // Renvoie false si l'écriture échoue (quota) ou n'est pas consentie
  function write(key, value) {
    if (!enabled()) return false;
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }

  function setEnabled(on) {
    try {
      if (on) localStorage.setItem(KEYS.consent, "1"); else localStorage.removeItem(KEYS.consent);
    } catch { /* stockage indisponible : la case retombera décochée au rechargement */ }
  }

  // Données laissées par une session précédente (ou par la v0.2, qui stockait sans demander)
  const hasData = () => [KEYS.history, KEYS.kwargs, KEYS.lang, KEYS.notes].some((k) => get(k) != null);

  function storedNotes() {
    try { const d = JSON.parse(get(KEYS.notes) || "null"); return d && Array.isArray(d.notes) ? d : { notes: [] }; } catch { return { notes: [] }; }
  }

  function storedRuns() {
    try { const h = JSON.parse(get(KEYS.history) || "[]"); return Array.isArray(h) ? h : []; } catch { return []; }
  }

  function erase() {
    try { for (const k of [KEYS.history, KEYS.kwargs, KEYS.lang, KEYS.notes]) localStorage.removeItem(k); } catch { /* rien */ }
  }

  Soup.storage = { KEYS, get, enabled, write, setEnabled, hasData, storedRuns, storedNotes, erase };
})(window.Soup);
