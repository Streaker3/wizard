"""Simulations-Gegner (Port von „Mittel“, früher „Schwer“, aus web/js/ai.js) fürs Training.

Ansage und jede Karte per Monte-Carlo: unbekannte Karten werden passend zum Wissen ausgelost
(Fehlfarben beachtet), die Runde wird mit der Faustregel zu Ende gespielt, gewählt wird die Option
mit dem besten Ø Rundenergebnis. `budget` < 1 spart Simulationen (schneller, etwas schwächer).
"""
from __future__ import annotations

import random

from .bots import choose_trump, estimate_tricks, heuristic_card
from .engine import is_n, is_z, legal_from, round_score, suit_of, winner_idx


class MCBot:
    def __init__(self, seed=None, budget=1.0):
        self.rng = random.Random(seed)
        self.budget = budget

    # ------------------------------------------------------------ Simulation
    def determinize(self, g, me):
        seen = set(g.played)
        if g.trump_card is not None:
            seen.add(g.trump_card)
        seen.update(g.hands[me])
        pool = [c for c in range(60) if c not in seen]
        self.rng.shuffle(pool)
        hands = [None] * g.n
        hands[me] = list(g.hands[me])
        order = [p for p in range(g.n) if p != me]
        order.sort(key=lambda p: -sum(g.voids[p]))
        for p in order:
            need = len(g.hands[p])
            v = g.voids[p]
            h, rest = [], []
            for c in pool:
                if len(h) < need and not (c < 52 and v[c // 13]):
                    h.append(c)
                else:
                    rest.append(c)
            while len(h) < need and rest:
                h.append(rest.pop(0))
            pool = rest
            hands[p] = h
        return hands

    def guess_bids(self, g, hands):
        return [g.bids[p] if g.bids[p] is not None else round(estimate_tricks(h, g.trump, g.n, g.round))
                for p, h in enumerate(hands)]

    def rollout(self, g, hands, bids, me, first_card, start_trick, leader):
        n, trump, zf = g.n, g.trump, g.zfrei
        won = list(g.won)
        trick = [c for _, c in start_trick]
        if start_trick:
            p = (start_trick[-1][0] + 1) % n
        else:
            p = leader
        lead = start_trick[0][0] if start_trick else p
        forced = first_card
        while True:
            if len(trick) == n:
                w = (lead + winner_idx(trick, trump)) % n
                won[w] += 1
                trick = []
                lead = p = w
                if not hands[w]:
                    break
            h = hands[p]
            if not h:
                break
            if forced is not None and p == me:
                c, forced = forced, None
            else:
                c = heuristic_card(h, trick, trump, bids[p], won[p], zf)
            h.remove(c)
            trick.append(c)
            p = (p + 1) % n
        return won

    def sim_bid(self, g, me, samples):
        allowed = g.legal_bids()
        tot = {b: 0.0 for b in allowed}
        leader = (g.dealer + 1) % g.n
        for _ in range(samples):
            hands = self.determinize(g, me)
            base = self.guess_bids(g, hands)
            for b in allowed:
                bids = list(base)
                bids[me] = b
                won = self.rollout(g, [list(h) for h in hands], bids, me, None, [], leader)
                tot[b] += round_score(b, won[me])
        best = allowed[0]
        for b in allowed:
            if tot[b] > tot[best] + 1e-9:
                best = b
        return best

    def sim_card(self, g, me, samples):
        hand = g.hands[me]
        trick_cards = [c for _, c in g.trick]
        legal = legal_from(hand, trick_cards, g.zfrei)
        if len(legal) == 1:
            return legal[0]
        reps, keys = [], set()
        for c in legal:
            k = "Z" if is_z(c) else "N" if is_n(c) else c
            if k not in keys:
                keys.add(k)
                reps.append(c)
        tot = {c: 0.0 for c in reps}
        for _ in range(samples):
            hands = self.determinize(g, me)
            bids = self.guess_bids(g, hands)
            for c in reps:
                won = self.rollout(g, [list(h) for h in hands], bids, me, c, g.trick, me)
                tot[c] += round_score(bids[me], won[me])
        best = reps[0]
        for c in reps:
            if tot[c] > tot[best] + 1e-9:
                best = c
        return best

    # ------------------------------------------------------------ Zug
    def act(self, g):
        p = g.to_act
        if g.phase == "trump":
            return ("trump", choose_trump(g.hands[p], self.rng))
        if g.phase == "bid":
            samples = max(12, min(90, round(1600 / (g.round + 1))))
            samples = max(4, round(samples * self.budget))
            return ("bid", self.sim_bid(g, p, samples))
        hand = g.hands[p]
        legal_n = len(legal_from(hand, [c for _, c in g.trick], g.zfrei))
        samples = max(8, min(80, round(2400 / (legal_n * (len(hand) * g.n + 4)))))
        samples = max(3, round(samples * self.budget))
        return ("play", self.sim_card(g, p, samples))
