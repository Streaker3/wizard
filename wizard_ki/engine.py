"""Wizard – Regel-Engine in Python (gleiches Verhalten wie web/js/engine.js).

Karten: 0–51 = Farbe*13 + (Wert-1) (Farben: 0 Menschen/Blau, 1 Elfen/Grün, 2 Zwerge/Rot, 3 Riesen/Gelb),
52–55 Zauberer, 56–59 Narren.
"""
from __future__ import annotations

import random

ZAUBERER, NARR = 4, 5


def suit_of(c: int) -> int:
    return c // 13 if c < 52 else (ZAUBERER if c < 56 else NARR)


def value_of(c: int) -> int:
    return c % 13 + 1 if c < 52 else 0


def is_z(c: int) -> bool:
    return 52 <= c < 56


def is_n(c: int) -> bool:
    return c >= 56


def lead_suit(cards):
    """None = noch frei (leer oder nur Narren), ZAUBERER = Zauberer eröffnet (alles frei), sonst 0–3."""
    for c in cards:
        if is_n(c):
            continue
        return suit_of(c)
    return None


def legal_from(hand, trick_cards, zfrei=False):
    if zfrei and any(is_z(c) for c in trick_cards):
        return list(hand)
    ls = lead_suit(trick_cards)
    if ls is None or ls == ZAUBERER:
        return list(hand)
    if not any(suit_of(c) == ls for c in hand):
        return list(hand)
    return [c for c in hand if suit_of(c) == ls or c >= 52]


def winner_idx(cards, trump):
    for i, c in enumerate(cards):
        if is_z(c):
            return i
    best = -1
    if trump is not None:
        for i, c in enumerate(cards):
            if c < 52 and suit_of(c) == trump and (best < 0 or c > cards[best]):
                best = i
        if best >= 0:
            return best
    ls = lead_suit(cards)
    if ls is None:
        return 0
    for i, c in enumerate(cards):
        if c < 52 and suit_of(c) == ls and (best < 0 or c > cards[best]):
            best = i
    return best


def round_score(bid: int, tricks: int) -> int:
    return 20 + 10 * tricks if bid == tricks else -10 * abs(bid - tricks)


def sort_hand(h):
    def key(c):
        return (-1 if is_z(c) else 99 if is_n(c) else suit_of(c) * 20 + value_of(c), c)
    return sorted(h, key=key)


class Game:
    """Phasen: 'trump' (Geber wählt nach Zauberer), 'bid', 'play', 'over'. Stiche werden sofort eingesammelt."""

    def __init__(self, n: int, seed=None, pm1=False, zfrei=False, first_dealer=None):
        assert 3 <= n <= 6
        self.rng = random.Random(seed)
        self.n = n
        self.pm1, self.zfrei = pm1, zfrei
        self.rounds = 60 // n
        self.round = 0
        self.dealer = (first_dealer if first_dealer is not None else self.rng.randrange(n)) - 1
        self.scores = [0] * n
        self.history = []          # pro Runde: (bids, won, delta)
        self.round_deltas = None   # Punkte der gerade beendeten Runde (für Belohnungen)
        self.phase = "none"
        self.start_round()

    # ------------------------------------------------------------------ Ablauf
    def start_round(self):
        self.round += 1
        self.dealer = (self.dealer + 1) % self.n
        r = self.round
        deck = list(range(60))
        self.rng.shuffle(deck)
        self.hands = [sort_hand(deck[p * r:(p + 1) * r]) for p in range(self.n)]
        rest = deck[self.n * r:]
        self.deck_left = len(rest)
        self.trump_card = rest[0] if rest else None
        self.trump = None
        self.bids = [None] * self.n
        self.won = [0] * self.n
        self.trick = []            # Liste (spieler, karte)
        self.trick_no = 1
        self.played = []
        self.voids = [[False] * 4 for _ in range(self.n)]
        if self.trump_card is not None and is_z(self.trump_card):
            self.phase = "trump"
            self.to_act = self.dealer
            return
        if self.trump_card is not None and not is_n(self.trump_card):
            self.trump = suit_of(self.trump_card)
        self.phase = "bid"
        self.to_act = (self.dealer + 1) % self.n

    def forbidden_bid(self):
        if not self.pm1 or self.phase != "bid":
            return None
        made = [b for b in self.bids if b is not None]
        if len(made) != self.n - 1:
            return None
        f = self.round - sum(made)
        return f if f >= 0 else None

    def legal_bids(self):
        f = self.forbidden_bid()
        return [b for b in range(self.round + 1) if b != f]

    def legal_cards(self):
        return legal_from(self.hands[self.to_act], [c for _, c in self.trick], self.zfrei)

    def step(self, action):
        """action = ('trump', farbe) | ('bid', n) | ('play', karte)."""
        kind, x = action
        p = self.to_act
        self.round_deltas = None
        if kind == "trump":
            assert self.phase == "trump" and x in (0, 1, 2, 3)
            self.trump = x
            self.phase = "bid"
            self.to_act = (self.dealer + 1) % self.n
        elif kind == "bid":
            assert self.phase == "bid" and x in self.legal_bids(), (x, self.legal_bids())
            self.bids[p] = x
            if all(b is not None for b in self.bids):
                self.phase = "play"
                self.to_act = (self.dealer + 1) % self.n
            else:
                self.to_act = (p + 1) % self.n
        elif kind == "play":
            assert self.phase == "play" and x in self.legal_cards(), (x, self.legal_cards())
            before = [c for _, c in self.trick]
            ls = lead_suit(before)
            free = self.zfrei and any(is_z(c) for c in before)
            if not free and ls is not None and ls != ZAUBERER and x < 52 and suit_of(x) != ls:
                self.voids[p][ls] = True
            self.hands[p].remove(x)
            self.trick.append((p, x))
            self.played.append(x)
            if len(self.trick) == self.n:
                cards = [c for _, c in self.trick]
                w = self.trick[winner_idx(cards, self.trump)][0]
                self.won[w] += 1
                self.last_trick = (list(self.trick), w)
                self.trick = []
                if all(len(h) == 0 for h in self.hands):
                    self.finish_round()
                else:
                    self.trick_no += 1
                    self.to_act = w
            else:
                self.to_act = (p + 1) % self.n
        else:
            raise ValueError(kind)

    def finish_round(self):
        delta = [round_score(self.bids[p], self.won[p]) for p in range(self.n)]
        for p in range(self.n):
            self.scores[p] += delta[p]
        self.history.append((list(self.bids), list(self.won), delta))
        self.round_deltas = delta
        if self.round >= self.rounds:
            self.phase = "over"
            self.to_act = None
        else:
            self.start_round()

    def winners(self):
        top = max(self.scores)
        return [p for p in range(self.n) if self.scores[p] == top]
