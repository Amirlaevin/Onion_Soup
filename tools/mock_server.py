#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Faux llama-server pour tester Onion_Soup sans modèle.

Bibliothèque standard uniquement. Écoute sur 127.0.0.1:8080, CORS ouvert
(la page est ouverte en file://, son origine est « null »).

Imite les endpoints natifs utilisés par l'interface :
  GET  /props           model_path, default_generation_settings.n_ctx
  POST /apply-template  {prompt}
  POST /tokenize        ids, ou {id, piece} avec with_pieces
  POST /detokenize      {content}
  POST /completion      flux SSE avec completion_probabilities

La génération est déterministe pour une seed, une température et un prompt donnés :
un passage cohérent, puis (si la température est assez haute) une bascule en soupe
contenant un caractère UTF-8 coupé en deux tokens et un token spécial <unused63>.

Usage : python3 tools/mock_server.py [--port 8080] [--delay 0.02] [--n-ctx 4096]
"""

import argparse
import json
import math
import random
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL_PATH = "/models/mock-soupe-7B-Q4_K_M.gguf"
N_CTX = 4096
TOKENS_PER_SECOND = 42.0   # valeur fixe : rend les runs comparables d'une exécution à l'autre

# ---------------------------------------------------------------------------
# Vocabulaire : 256 tokens d'octets, puis les spéciaux, puis des morceaux de texte.
# Une pièce est soit du texte (str), soit des octets bruts (bytes) qui ne forment
# pas de l'UTF-8 valide à eux seuls.
# ---------------------------------------------------------------------------
SPECIALS = ["<s>", "</s>", "<|im_start|>", "<|im_end|>", "<think>", "</think>"] + [
    f"<unused{i}>" for i in range(100)
]

COHERENT = [
    "Pour", " une", " soupe", " à", " l", "'", "oignon", ",", " émin", "cez", " quatre",
    " oignons", " jaunes", " et", " faites", "-les", " revenir", " doucement", " dans",
    " du", " beurre", " pendant", " vingt", " minutes", ".", "\n", "Ajoutez", " un",
    " litre", " de", " bouillon", ",", " laissez", " mijoter", ",", " puis", " servez",
    " avec", " du", " pain", " grillé", " et", " du", " gruyère", ".",
]
# Alternatives plausibles proposées dans le top pendant la phase cohérente
ALTERNATIVES = [
    " la", " le", " des", " oignons", " soupe", " rouges", " blancs", " huile", " eau",
    " heure", " minutes", " sel", " poivre", " fromage", ",", ".", " et", " puis",
]
# Pool de la soupe : multilingue, ponctuation de code, fragments
SOUP = [
    " Gesch", "ichte", " ПРИ", "вет", "قال", " zx", "]);", " lorem", "_REF", " 기", "ющих",
    " Konst", "antin", "ológ", " ∂", "\u3000", " ш", " Wikipedia", "eph", " ));", "ąż",
    " tyl", "ijk", " ب", " 🙂", " sqrt", "olu", " nước",
]
# « 漢 » = e6 bc a2 : découpé en deux tokens d'octets incomplets
SPLIT_CHAR = "漢".encode("utf-8")
SPLIT_PIECES = [SPLIT_CHAR[:2], SPLIT_CHAR[2:]]
SPECIAL_IN_SOUP = "<unused63>"

VOCAB = [bytes([b]) for b in range(256)] + SPECIALS + [SPLIT_PIECES[0]]
SPLIT_IDS = [len(VOCAB) - 1, SPLIT_PIECES[1][0]]   # 2e morceau = token d'octet 0xa2
_seen = set()
for piece in COHERENT + ALTERNATIVES + SOUP + [" la", " recette"]:
    if piece not in _seen:
        _seen.add(piece)
        VOCAB.append(piece)
TEXT_IDS = {p: i for i, p in enumerate(VOCAB) if isinstance(p, str)}
SPECIAL_IDS = {p: TEXT_IDS[p] for p in SPECIALS}
WORD_PIECES = sorted((p for p in TEXT_IDS if p not in SPECIAL_IDS), key=len, reverse=True)


def piece_bytes(tid):
    p = VOCAB[tid]
    return p if isinstance(p, bytes) else p.encode("utf-8")


def piece_text(tid):
    """Texte du token tel que llama-server le renvoie : vide si les octets sont incomplets."""
    try:
        return piece_bytes(tid).decode("utf-8")
    except UnicodeDecodeError:
        return ""


def tokenize(text, parse_special):
    """Plus long préfixe d'abord ; repli sur les tokens d'octets."""
    ids, i = [], 0
    while i < len(text):
        if parse_special:
            hit = next((s for s in SPECIALS if text.startswith(s, i)), None)
            if hit:
                ids.append(SPECIAL_IDS[hit])
                i += len(hit)
                continue
        hit = next((w for w in WORD_PIECES if text.startswith(w, i)), None)
        if hit:
            ids.append(TEXT_IDS[hit])
            i += len(hit)
        else:
            ids.extend(text[i].encode("utf-8"))   # ids 0..255 = octets
            i += 1
    return ids


# ---------------------------------------------------------------------------
# Génération
# ---------------------------------------------------------------------------
def entry(tid, logprob, top, post):
    """Une entrée de completion_probabilities, au format récent ou post_sampling_probs."""
    def cand(t, lp):
        d = {"id": t, "token": piece_text(t), "bytes": list(piece_bytes(t))}
        if post:
            d["prob"] = math.exp(lp)
        else:
            d["logprob"] = lp
        return d

    e = cand(tid, logprob)
    e["top_probs" if post else "top_logprobs"] = [cand(t, lp) for t, lp in top]
    return e


def make_top(rng, chosen, p_chosen, n, in_top, pool):
    """Top-n trié : le token choisi y figure (in_top) ou non ; le reste de la masse est réparti."""
    others = [TEXT_IDS[w] for w in pool if TEXT_IDS[w] != chosen]
    rng.shuffle(others)
    # n_probs plus grand que le pool : on complète avec le reste du vocabulaire (sans toucher au cas courant)
    if n > len(others) + 1:
        seen = set(others) | {chosen}
        extra = [TEXT_IDS[w] for w in WORD_PIECES if TEXT_IDS[w] not in seen]
        rng.shuffle(extra)
        others += extra
    cands = []
    if in_top:
        cands.append((chosen, p_chosen))
    remaining = max(0.0, 1.0 - (p_chosen if in_top else 0.0)) * (0.9 if in_top else 0.35)
    w = [rng.random() + 0.05 for _ in range(n - len(cands))]
    s = sum(w) or 1
    for t, wi in zip(others, w):
        cands.append((t, remaining * wi / s))
    cands.sort(key=lambda c: -c[1])
    return [(t, math.log(max(p, 1e-12))) for t, p in cands[:n]]


def script(req):
    """Liste de (id, p, dans_le_top, pool) : p est la probabilité du token tiré."""
    seed = int(req.get("seed", 0)) & 0xFFFFFFFF
    temp = float(req.get("temperature", 0.8))
    # Le prompt entre dans le tirage : deux prompts différents (ablation) donnent deux sorties différentes
    rng = random.Random(seed * 1000 + int(temp * 100) + zlib.crc32(req.get("prompt", "").encode("utf-8")))
    plan = []
    # Plus il fait chaud, plus la bascule arrive tôt ; en dessous de 1,5 le texte reste sage
    flip_at = len(COHERENT) if temp < 1.5 else max(6, int(36 / temp))
    for w in COHERENT[:flip_at]:
        p = rng.uniform(0.55, 0.97) if temp < 1.5 else rng.uniform(0.25, 0.8)
        plan.append((TEXT_IDS[w], p, True, ALTERNATIVES))
    if flip_at == len(COHERENT):
        return plan
    for _ in range(60):
        plan.append((TEXT_IDS[rng.choice(SOUP)], 10 ** rng.uniform(-6.5, -2.5), rng.random() < 0.25, SOUP))
    # Le caractère coupé et le token spécial, à des positions fixes dans la soupe
    pos = flip_at + 4
    plan[pos:pos] = [(SPLIT_IDS[0], 1.2e-4, False, SOUP), (SPLIT_IDS[1], 0.6, True, SOUP)]
    plan.insert(flip_at + 9, (SPECIAL_IDS[SPECIAL_IN_SOUP], 3e-6, False, SOUP))
    # ignore_eos : la soupe continue jusqu'à n_predict (ou jusqu'au contexte plein si n_predict = -1)
    if req.get("ignore_eos"):
        n_predict = int(req.get("n_predict", -1))
        target = n_predict if n_predict > 0 else N_CTX
        while len(plan) < target:
            plan.append((TEXT_IDS[rng.choice(SOUP)], 10 ** rng.uniform(-6.5, -2.5), rng.random() < 0.25, SOUP))
    return plan


def completion_events(req):
    """Événements SSE (dicts) d'une génération, dernier compris."""
    n_predict = int(req.get("n_predict", -1))   # défaut de llama-server : illimité
    n_probs = int(req.get("n_probs", 0))
    post = bool(req.get("post_sampling_probs", False))
    seed = int(req.get("seed", 0)) & 0xFFFFFFFF
    plan = script(req)
    limited = n_predict >= 0 and len(plan) > n_predict
    if limited:
        plan = plan[:n_predict]
    # Contexte plein : llama-server s'arrête aussi en « limit »
    room = N_CTX - len(tokenize(req.get("prompt", ""), True))
    if len(plan) > room:
        plan, limited = plan[:max(0, room)], True
    for k, (tid, p, in_top, pool) in enumerate(plan):
        rng = random.Random(seed * 7919 + k)
        ev = {"content": piece_text(tid), "stop": False}
        if n_probs > 0:
            top = make_top(rng, tid, p, n_probs, in_top, pool)
            ev["completion_probabilities"] = [entry(tid, math.log(p), top, post)]
        yield ev
    yield {
        "content": "", "stop": True,
        "stop_type": "limit" if limited else "eos",
        "stopped_eos": not limited, "stopped_limit": limited,
        "tokens_predicted": len(plan),
        "timings": {"predicted_n": len(plan), "predicted_per_second": TOKENS_PER_SECOND},
    }


def apply_template(body):
    """Gabarit ChatML minimal ; reasoning_effort=disabled (Olala) ou enable_thinking=false (Qwen)
    ajoutent un bloc de réflexion vide."""
    out = []
    for m in body.get("messages", []):
        out.append(f"<|im_start|>{m.get('role', 'user')}\n{m.get('content', '')}<|im_end|>\n")
    out.append("<|im_start|>assistant\n")
    kw = body.get("chat_template_kwargs") or {}
    if kw.get("reasoning_effort") == "disabled" or kw.get("enable_thinking") is False:
        out.append("<think>\n\n</think>\n\n")
    return "".join(out)


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    delay = 0.02
    server_version = "mock-llama-server/0.1"

    def log_message(self, fmt, *args):
        print("[mock] " + fmt % args)

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def send_json(self, obj, status=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def read_json(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(n) or b"{}")
        except json.JSONDecodeError:
            return None

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        if self.path.rstrip("/") == "/props":
            self.send_json({
                "model_path": MODEL_PATH,
                "default_generation_settings": {"n_ctx": N_CTX},
                "total_slots": 1,
            })
        elif self.path.rstrip("/") == "/health":
            self.send_json({"status": "ok"})
        else:
            self.send_json({"error": {"code": 404, "message": "File Not Found"}}, 404)

    def do_POST(self):
        body = self.read_json()
        if body is None:
            return self.send_json({"error": {"code": 400, "message": "invalid JSON"}}, 400)
        path = self.path.rstrip("/")
        if path == "/apply-template":
            self.send_json({"prompt": apply_template(body)})
        elif path == "/tokenize":
            ids = tokenize(body.get("content", ""), bool(body.get("parse_special", True)))
            if body.get("with_pieces"):
                toks = []
                for t in ids:
                    txt = piece_text(t)
                    toks.append({"id": t, "piece": txt if txt or not piece_bytes(t) else list(piece_bytes(t))})
                self.send_json({"tokens": toks})
            else:
                self.send_json({"tokens": ids})
        elif path == "/detokenize":
            raw = b"".join(piece_bytes(t) for t in body.get("tokens", []) if 0 <= t < len(VOCAB))
            self.send_json({"content": raw.decode("utf-8", errors="replace")})
        elif path == "/completion":
            self.stream_completion(body)
        else:
            self.send_json({"error": {"code": 404, "message": "File Not Found"}}, 404)

    def stream_completion(self, req):
        self.send_response(200)
        self.cors()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        try:
            for ev in completion_events(req):
                self.wfile.write(b"data: " + json.dumps(ev, ensure_ascii=False).encode("utf-8") + b"\n\n")
                self.wfile.flush()
                if not ev["stop"]:
                    time.sleep(self.delay)
        except (BrokenPipeError, ConnectionResetError):
            pass   # le client a cliqué sur Stop


def main():
    global N_CTX
    ap = argparse.ArgumentParser(description="Faux llama-server pour Onion_Soup.")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--delay", type=float, default=0.02, help="secondes entre deux tokens")
    ap.add_argument("--n-ctx", type=int, default=N_CTX, help="taille du contexte (petite = tester « contexte plein »)")
    args = ap.parse_args()
    N_CTX = args.n_ctx
    Handler.delay = args.delay
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Faux llama-server sur http://127.0.0.1:{args.port} (Ctrl+C pour arrêter)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
