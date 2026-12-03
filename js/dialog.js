// SPDX-License-Identifier: GPL-3.0-or-later
// Dialogue intégré à la page (confirmation, saisie d'un nom), à la place des boîtes natives
// confirm() / prompt() : même style que le reste, traduisible, et sans bloquer la page.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  const I = Soup.i18n;

  let pending = null;      // résolution du dialogue ouvert
  let returnFocus = null;  // élément qui avait le focus avant l'ouverture

  const isOpen = () => !$("dialog").hidden;

  // input = null : confirmation (renvoie true / false) ; sinon saisie (renvoie le texte, ou null si annulé)
  function open({ message, input = null, okKey = "dialog.ok", danger = false }) {
    if (pending) close(null);
    return new Promise((resolve) => {
      pending = { resolve, withInput: input != null };
      returnFocus = document.activeElement;
      $("dialog-msg").textContent = message;
      const field = $("dialog-input");
      field.hidden = input == null;
      if (input != null) field.value = input;
      I.set("dialog-ok", okKey);
      $("dialog-ok").classList.toggle("danger", danger);
      $("dialog").hidden = false;
      if (input != null) { field.focus(); field.select(); } else $("dialog-ok").focus();
    });
  }

  function close(ok) {
    if (!pending) return;
    const { resolve, withInput } = pending;
    pending = null;
    $("dialog").hidden = true;
    returnFocus?.focus?.();
    resolve(withInput ? (ok ? $("dialog-input").value : null) : !!ok);
  }

  function init() {
    $("dialog-ok").onclick = () => close(true);
    $("dialog-cancel").onclick = () => close(false);
    $("dialog").addEventListener("mousedown", (e) => { if (e.target === $("dialog")) close(false); });   // clic sur le fond
    // Capturé sur window : le dialogue passe avant les raccourcis de la page (Échap, Ctrl+Entrée, Ctrl+S)
    window.addEventListener("keydown", (e) => {
      if (!isOpen()) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(false); }
      else if (e.key === "Enter" && !e.shiftKey && !(e.target.tagName === "BUTTON" && e.target !== $("dialog-ok"))) { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key === "Tab") {
        // Le focus reste dans le dialogue
        const items = [$("dialog-input"), $("dialog-cancel"), $("dialog-ok")].filter((el) => !el.hidden);
        const k = items.indexOf(document.activeElement);
        e.preventDefault(); e.stopPropagation();
        items[(k + (e.shiftKey ? items.length - 1 : 1)) % items.length].focus();
      }
      else if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.key.toLowerCase() === "s")) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  }

  const confirm = (message, opts = {}) => open({ message, ...opts });
  const prompt = (message, value, opts = {}) => open({ message, input: value ?? "", ...opts });

  Soup.dialog = { init, confirm, prompt, isOpen };
})(window.Soup);
