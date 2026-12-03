// SPDX-License-Identifier: GPL-3.0-or-later
// Tous les appels au serveur llama (endpoints natifs, pas l'API OpenAI).
// Ce module ne touche pas au DOM, sauf pour lire l'URL du serveur.
"use strict";

(function (Soup) {
  const { $ } = Soup.util;
  // Longueur des extraits de corps de réponse cités dans les messages d'erreur
  const ERR_SNIPPET_TEMPLATE = 300;
  const ERR_SNIPPET_COMPLETION = 400;

  const baseUrl = () => $("srv").value.replace(/\/+$/, "");
  const postJSON = (path, body, signal) => fetch(baseUrl() + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

  async function props() {
    const r = await fetch(baseUrl() + "/props");
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  async function applyTemplate(body) {
    const r = await postJSON("/apply-template", body);
    if (!r.ok) throw new Error("HTTP " + r.status + " — " + (await r.text()).slice(0, ERR_SNIPPET_TEMPLATE));
    return r.json();
  }

  async function tokenize(body) {
    const r = await postJSON("/tokenize", body);
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  // Pas de contrôle de r.ok : comme en v0.2, une réponse d'erreur donne un contenu absent (affiché « ∅ »)
  async function detokenize(ids) {
    const r = await postJSON("/detokenize", { tokens: ids });
    return r.json();
  }

  // /completion en streaming SSE : appelle onEvent(objet JSON) pour chaque ligne « data: »,
  // puis onChunk() après chaque bloc reçu (pour limiter la fréquence de rafraîchissement).
  async function completionStream(req, signal, onEvent, onChunk) {
    const r = await postJSON("/completion", req, signal);
    if (!r.ok) throw new Error("HTTP " + r.status + " — " + (await r.text()).slice(0, ERR_SNIPPET_COMPLETION));
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
        onEvent(j);
      }
      onChunk();
    }
  }

  Soup.api = { props, applyTemplate, tokenize, detokenize, completionStream };
})(window.Soup);
