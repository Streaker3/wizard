"""Beobachtung (was Spieler p weiß) und Aktionsraum für die KI.

WICHTIG: web/js/nn.js baut exakt dieselbe Beobachtung – Änderungen immer an beiden Stellen
machen und `node tests/parity_check.js` laufen lassen.

Aktionen (85): 0–3 Trumpffarbe, 4–24 Ansage 0–20, 25–84 Karte 0–59.
"""
from __future__ import annotations

import numpy as np

from .engine import ZAUBERER, is_n, is_z, lead_suit, suit_of, value_of, winner_idx

N_ACTIONS = 85
A_TRUMP, A_BID, A_CARD = 0, 4, 25
MAXS = 6


def obs_size() -> int:
    return 60 + 60 + 6 + 8 * MAXS + 7 + MAXS + 2 + 14 * MAXS + 15 + 2


def observe(g, p=None) -> np.ndarray:
    p = g.to_act if p is None else p
    n = g.n
    o = np.zeros(obs_size(), dtype=np.float32)
    i = 0
    # 1) eigene Hand
    for c in g.hands[p]:
        o[i + c] = 1
    i += 60
    # 2) aus dem Spiel: gespielte Karten + aufgedeckte Trumpfkarte
    for c in g.played:
        o[i + c] = 1
    if g.trump_card is not None:
        o[i + g.trump_card] = 1
    i += 60
    # 3) Trumpf
    if g.phase == "trump":
        o[i + 5] = 1
    elif g.trump is None:
        o[i + 4] = 1
    else:
        o[i + g.trump] = 1
    i += 6
    # 4) aktueller Stich je relativem Sitz
    for q, c in g.trick:
        r = (q - p) % n
        b = i + 8 * r
        o[b] = 1
        o[b + 1 + suit_of(c)] = 1
        o[b + 7] = value_of(c) / 13
    i += 8 * MAXS
    # 5) zu bedienende Farbe: [leer, nur Narren, frei (Zauberer), Farbe 0–3]
    cards = [c for _, c in g.trick]
    if not cards:
        o[i] = 1
    else:
        ls = lead_suit(cards)
        free = g.zfrei and any(is_z(c) for c in cards)
        if ls is None:
            o[i + 1] = 1
        elif ls == ZAUBERER or free:
            o[i + 2] = 1
        else:
            o[i + 3 + ls] = 1
    i += 7
    # 6) wer führt gerade den Stich
    if cards:
        w = g.trick[winner_idx(cards, g.trump)][0]
        o[i + (w - p) % n] = 1
    i += MAXS
    # 7) Position im Stich
    o[i] = len(cards) / MAXS
    o[i + 1] = (n - len(cards) - 1) / MAXS if g.phase == "play" else 0
    i += 2
    # 8) je Spieler (relativ, ich = 0)
    played_now = {q for q, _ in g.trick}
    best_other = max([g.scores[q] for q in range(n) if q != p], default=0)
    for r in range(MAXS):
        b = i + 14 * r
        if r < n:
            q = (p + r) % n
            bid = g.bids[q]
            o[b] = 1
            if bid is not None:
                o[b + 1] = 1
                o[b + 2] = bid / 20
                o[b + 4] = (bid - g.won[q]) / 10
            o[b + 3] = g.won[q] / 20
            o[b + 5] = (g.scores[q] - g.scores[p]) / 300 if r else g.scores[p] / 300
            for s in range(4):
                o[b + 6 + s] = 1 if g.voids[q][s] else 0
            o[b + 10] = 1 if g.dealer == q else 0
            o[b + 11] = 1 if g.to_act == q else 0
            o[b + 12] = len(g.hands[q]) / 20
            o[b + 13] = 1 if q in played_now else 0
    i += 14 * MAXS
    # 9) allgemein
    known = [b for b in g.bids if b is not None]
    o[i] = g.round / 20
    o[i + 1] = g.rounds / 20
    o[i + 2 + (n - 3)] = 1
    o[i + 6 + ("trump", "bid", "play").index(g.phase)] = 1 if g.phase in ("trump", "bid", "play") else 0
    o[i + 9] = g.trick_no / 20
    o[i + 10] = (g.round - g.trick_no + 1) / 20 if g.phase == "play" else g.round / 20
    o[i + 11] = sum(known) / 20
    o[i + 12] = (sum(known) - g.round) / 10
    o[i + 13] = 1 if g.pm1 else 0
    o[i + 14] = 1 if g.zfrei else 0
    i += 15
    # 10) Abstand zu den anderen
    o[i] = (g.scores[p] - best_other) / 300
    o[i + 1] = (g.scores[p] - sum(g.scores) / n) / 300
    i += 2
    assert i == obs_size()
    return o


def legal_mask(g) -> np.ndarray:
    m = np.zeros(N_ACTIONS, dtype=bool)
    if g.phase == "trump":
        m[A_TRUMP:A_TRUMP + 4] = True
    elif g.phase == "bid":
        for b in g.legal_bids():
            m[A_BID + b] = True
    elif g.phase == "play":
        for c in g.legal_cards():
            m[A_CARD + c] = True
    return m


def decode_action(g, a: int):
    if a < A_BID:
        return ("trump", a)
    if a < A_CARD:
        return ("bid", a - A_BID)
    return ("play", a - A_CARD)
