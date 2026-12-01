"""Einfache Gegner fürs Training (Port der Faustregeln aus web/js/ai.js)."""
from __future__ import annotations

import random

from .engine import is_n, is_z, legal_from, suit_of, value_of, winner_idx


def strength(c, trump):
    if is_z(c):
        return 100
    if is_n(c):
        return -1
    return (40 if suit_of(c) == trump else 0) + value_of(c)


def estimate_tricks(hand, trump, n, rnd):
    t = 0.0
    crowd = (n - 3) * 0.06 + min(rnd, 15) * 0.004
    trumps = sum(1 for c in hand if c < 52 and suit_of(c) == trump)
    for c in hand:
        if is_z(c):
            t += 0.95
            continue
        if is_n(c):
            continue
        v = value_of(c)
        if suit_of(c) == trump:
            t += 0.85 if v >= 12 else (0.6 - crowd) if v >= 9 else (0.35 - crowd) if v >= 5 else 0.18
        else:
            t += (0.7 - crowd * 2) if v == 13 else (0.42 - crowd * 2) if v == 12 else (0.2 - crowd) if v == 11 else 0
    if trumps >= 3:
        t += (trumps - 2) * 0.2
    if rnd == 1 and n >= 5:
        t *= 0.8
    return max(0.0, t)


def heuristic_card(hand, trick_cards, trump, bid, won, zfrei=False):
    legal = legal_from(hand, trick_cards, zfrei)
    if len(legal) == 1:
        return legal[0]
    want = won < bid
    by = sorted(legal, key=lambda c: strength(c, trump))
    if not trick_cards:
        if want:
            return by[-1]
        low = [c for c in by if not is_z(c) and (is_n(c) or suit_of(c) != trump)]
        return (low or by)[0]
    wins, loses = [], []
    for c in by:
        cards = trick_cards + [c]
        (wins if winner_idx(cards, trump) == len(cards) - 1 else loses).append(c)
    if want:
        if wins:
            non_z = [c for c in wins if not is_z(c)]
            return non_z[0] if non_z else wins[0]
        return loses[0]
    if loses:
        return loses[-1]
    return wins[-1]


def choose_trump(hand, rng):
    score = [0.0] * 4
    for c in hand:
        if c < 52:
            score[suit_of(c)] += 2 + value_of(c) / 4
    best = max(range(4), key=lambda s: score[s])
    return best if score[best] > 0 else rng.randrange(4)


class HeuristicBot:
    """Faustregel-Gegner. noise > 0 macht ihn unberechenbarer (wie „Leicht“)."""

    def __init__(self, seed=None, noise=0.0):
        self.rng = random.Random(seed)
        self.noise = noise

    def act(self, g):
        p = g.to_act
        if g.phase == "trump":
            return ("trump", choose_trump(g.hands[p], self.rng))
        if g.phase == "bid":
            est = estimate_tricks(g.hands[p], g.trump, g.n, g.round)
            if self.noise and self.rng.random() < self.noise:
                est += self.rng.choice((-1, 1))
            b = max(0, min(g.round, round(est)))
            legal = g.legal_bids()
            if b not in legal:
                b = min(legal, key=lambda x: abs(x - b))
            return ("bid", b)
        hand = g.hands[p]
        trick = [c for _, c in g.trick]
        if self.noise and self.rng.random() < self.noise:
            return ("play", self.rng.choice(legal_from(hand, trick, g.zfrei)))
        return ("play", heuristic_card(hand, trick, g.trump, g.bids[p], g.won[p], g.zfrei))
