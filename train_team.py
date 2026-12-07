"""Training der Stufe „Unmöglich“: alle KIs spielen als Team gegen einen Zielspieler (im Spiel: dich).

    .venv/bin/python train_team.py --hours 4            # startet von checkpoints/best.pt (Schwer)
    .venv/bin/python train_team.py --resume --hours 4   # weitermachen

Belohnung je Runde für jede Team-KI: (Punkte des Kapitäns − Punkte des Ziels) / 100.
Kapitän = die KI, die vor der Runde die meisten Punkte hat. Die KI nimmt also −10 für den Kapitän in Kauf,
wenn das Ziel dafür −50 bekommt. Am Ende +win_bonus, wenn eine KI vor dem Ziel liegt, sonst −win_bonus.
Die KIs sehen keine fremden Karten (gleiche Beobachtung wie Schwer) – nur zusätzlich, wer Ziel und Kapitän ist.
Das Ziel spielt die eingefrorene Schwer-KI (manchmal die Faustregel), damit das Team gegen starke Gegner lernt.
Verlauf: runs/team_log.csv, Checkpoints: checkpoints_team/
"""
from __future__ import annotations

import argparse
import csv
import multiprocessing as mp
import random
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch

from train import ppo_update
from wizard_ki.bots import HeuristicBot
from wizard_ki.encode import MAXS, decode_action, legal_mask, obs_size, observe
from wizard_ki.engine import Game
from wizard_ki.model import PolicyNet

ROOT = Path(__file__).parent
PLAYER_COUNTS = (3, 4, 5, 6)
PLAYER_WEIGHTS = (0.15, 0.4, 0.25, 0.2)
TEAM_EXTRA = 2 * MAXS + 2


def team_obs_size() -> int:
    return obs_size() + TEAM_EXTRA


def captain_of(g, target: int) -> int:
    c = -1
    for q in range(g.n):
        if q != target and (c < 0 or g.scores[q] > g.scores[c]):
            c = q
    return c


def observe_team(g, target: int, p=None) -> np.ndarray:
    """Beobachtung von Schwer + wer das Ziel ist + wer Kapitän ist (gleich in web/js/nn.js: observeTeam)."""
    p = g.to_act if p is None else p
    base = observe(g, p)
    x = np.zeros(TEAM_EXTRA, dtype=np.float32)
    cap = captain_of(g, target)
    x[(target - p) % g.n] = 1
    x[MAXS + (cap - p) % g.n] = 1
    x[2 * MAXS] = (g.scores[cap] - g.scores[target]) / 300
    x[2 * MAXS + 1] = 1 if cap == p else 0
    return np.concatenate([base, x])


def _net(state, hidden, obs_dim):
    net = PolicyNet(obs_dim=obs_dim, hidden=hidden)
    net.load_state_dict(state)
    net.eval()
    return net


def rollout_worker(args):
    state, base_state, hidden, games, seed, gamma, lam, mode, win_bonus, p_heur_target = args
    torch.set_num_threads(1)
    rng = random.Random(seed)
    torch.manual_seed(seed)
    cur = _net(state, hidden, team_obs_size())
    base = _net(base_state, hidden, obs_size())
    heur = HeuristicBot(seed=seed)
    train = mode == "train"

    def new_game():
        n = rng.choices(PLAYER_COUNTS, PLAYER_WEIGHTS)[0]
        target = rng.randrange(n)
        tkind = "heur" if train and rng.random() < p_heur_target else "base"
        seats = ["cur"] * n
        seats[target] = tkind
        g = Game(n, seed=rng.randrange(1 << 30), pm1=rng.random() < 0.35, zfrei=rng.random() < 0.35)
        return {"g": g, "seats": seats, "target": target, "traj": defaultdict(list), "cap": captain_of(g, target)}

    out = {k: [] for k in ("obs", "mask", "act", "logp", "adv", "ret")}
    stats = {"games": 0, "twins": 0.0, "thit": 0, "trounds": 0, "tpts": 0.0, "gap": 0.0, "cappts": 0.0}

    def round_end(slot):
        g = slot["g"]
        if g.round_deltas is None:
            return
        T, cap = slot["target"], slot["cap"]
        r = (g.round_deltas[cap] - g.round_deltas[T]) / 100.0
        for p, s in enumerate(slot["seats"]):
            if s == "cur" and slot["traj"][p]:
                slot["traj"][p][-1][5] += r
        bids, won, _ = g.history[-1]
        stats["thit"] += int(bids[T] == won[T]); stats["trounds"] += 1
        slot["cap"] = captain_of(g, T)  # Kapitän für die nächste Runde

    def finish(slot):
        g = slot["g"]
        T = slot["target"]
        best_ai = max(g.scores[q] for q in range(g.n) if q != T)
        tw = 1.0 if g.scores[T] > best_ai else 0.5 if g.scores[T] == best_ai else 0.0
        stats["games"] += 1; stats["twins"] += tw; stats["tpts"] += g.scores[T]
        stats["gap"] += best_ai - g.scores[T]; stats["cappts"] += best_ai
        if not train:
            return
        final = win_bonus * (1 - 2 * tw)  # Team gewinnt: +, Ziel gewinnt: −
        for p, s in enumerate(slot["seats"]):
            tr = slot["traj"][p]
            if s != "cur" or not tr:
                continue
            vals = np.array([t[4] for t in tr] + [0.0], dtype=np.float32)
            T_ = len(tr)
            adv = np.zeros(T_, dtype=np.float32)
            last = 0.0
            for t in reversed(range(T_)):
                rew = tr[t][5] + (final if t == T_ - 1 else 0.0)
                delta = rew + gamma * vals[t + 1] - vals[t]
                last = delta + gamma * lam * last
                adv[t] = last
            ret = adv + vals[:T_]
            for t in range(T_):
                out["obs"].append(tr[t][0]); out["mask"].append(tr[t][1])
                out["act"].append(tr[t][2]); out["logp"].append(tr[t][3])
            out["adv"].append(adv); out["ret"].append(ret)

    BATCH = min(games, 48)
    active = [new_game() for _ in range(BATCH)]
    started = BATCH
    with torch.no_grad():
        while active:
            groups = defaultdict(list)
            for i, slot in enumerate(active):
                groups[slot["seats"][slot["g"].to_act]].append(i)
            for key, idxs in groups.items():
                if key == "heur":
                    for i in idxs:
                        active[i]["g"].step(heur.act(active[i]["g"]))
                        round_end(active[i])
                    continue
                if key == "base":
                    obs = np.stack([observe(active[i]["g"]) for i in idxs])
                    mask = np.stack([legal_mask(active[i]["g"]) for i in idxs])
                    logits, _ = base(torch.from_numpy(obs), torch.from_numpy(mask))
                    a = logits.argmax(-1)  # wie im Browser: Schwer spielt die beste Aktion
                    for j, i in enumerate(idxs):
                        active[i]["g"].step(decode_action(active[i]["g"], int(a[j])))
                        round_end(active[i])
                    continue
                obs = np.stack([observe_team(active[i]["g"], active[i]["target"]) for i in idxs])
                mask = np.stack([legal_mask(active[i]["g"]) for i in idxs])
                logits, v = cur(torch.from_numpy(obs), torch.from_numpy(mask))
                if train:
                    dist = torch.distributions.Categorical(logits=logits)
                    a = dist.sample(); logp = dist.log_prob(a)
                else:
                    a = logits.argmax(-1); logp = torch.zeros(len(idxs))
                for j, i in enumerate(idxs):
                    slot = active[i]; g = slot["g"]; p = g.to_act; ai = int(a[j])
                    if train:
                        slot["traj"][p].append([obs[j], mask[j], ai, float(logp[j]), float(v[j]), 0.0])
                    g.step(decode_action(g, ai))
                    round_end(slot)
            nxt = []
            for slot in active:
                if slot["g"].phase == "over":
                    finish(slot)
                    if started < games:
                        nxt.append(new_game()); started += 1
                else:
                    nxt.append(slot)
            active = nxt
    res = None
    if out["obs"]:
        res = {"obs": np.stack(out["obs"]), "mask": np.stack(out["mask"]),
               "act": np.array(out["act"], dtype=np.int64), "logp": np.array(out["logp"], dtype=np.float32),
               "adv": np.concatenate(out["adv"]), "ret": np.concatenate(out["ret"])}
    return res, stats


def init_from_schwer(hidden):
    ck = torch.load(ROOT / "checkpoints" / "best.pt", weights_only=False)
    base_state = ck["model"]
    net = PolicyNet(obs_dim=team_obs_size(), hidden=hidden)
    sd = {k: v.clone() for k, v in base_state.items()}
    w = sd["body.0.weight"]
    sd["body.0.weight"] = torch.cat([w, torch.zeros(w.shape[0], TEAM_EXTRA)], 1)  # neue Eingänge starten bei 0
    net.load_state_dict(sd)
    return net, base_state


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=float, default=4)
    ap.add_argument("--games", type=int, default=336)
    ap.add_argument("--workers", type=int, default=max(1, (mp.cpu_count() or 4) - 1))
    ap.add_argument("--hidden", type=int, default=512)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--minibatch", type=int, default=4096)
    ap.add_argument("--clip", type=float, default=0.2)
    ap.add_argument("--vf-coef", type=float, default=0.5)
    ap.add_argument("--ent-coef", type=float, default=0.005)
    ap.add_argument("--gamma", type=float, default=1.0)
    ap.add_argument("--lam", type=float, default=0.95)
    ap.add_argument("--win-bonus", type=float, default=1.0)
    ap.add_argument("--p-heur-target", type=float, default=0.15)
    ap.add_argument("--eval-every", type=int, default=10)
    ap.add_argument("--eval-games", type=int, default=700)
    ap.add_argument("--resume", action="store_true")
    args = ap.parse_args()

    ck_dir = ROOT / "checkpoints_team"; ck_dir.mkdir(exist_ok=True)
    torch.set_num_threads(max(1, (mp.cpu_count() or 4) // 2))
    net, base_state = init_from_schwer(args.hidden)
    opt = torch.optim.Adam(net.parameters(), lr=args.lr, eps=1e-5)
    start_it, best, elapsed0 = 0, 1e9, 0.0
    if args.resume and (ck_dir / "latest.pt").exists():
        ck = torch.load(ck_dir / "latest.pt", weights_only=False)
        net.load_state_dict(ck["model"]); opt.load_state_dict(ck["opt"])
        start_it, best, elapsed0 = ck["iter"], ck.get("best", 1e9), ck.get("elapsed_min", 0.0)
        print(f"Fortsetzen ab Iteration {start_it}")
    net.eval()
    log_path = ROOT / "runs" / "team_log.csv"
    new = not (args.resume and log_path.exists())
    logf = open(log_path, "w" if new else "a", newline="")
    header = ["iter", "time_min", "train_twin", "train_thit", "eval_twin", "eval_thit", "eval_tpts", "eval_gap", "pg", "vl", "ent", "kl"]
    log = csv.DictWriter(logf, fieldnames=header, restval="")
    if new:
        log.writeheader()

    pool = mp.get_context("spawn").Pool(args.workers)

    def run(state, mode, games):
        per = max(1, games // args.workers)
        jobs = [(state, base_state, args.hidden, per, random.randrange(1 << 30), args.gamma, args.lam, mode,
                 args.win_bonus, args.p_heur_target) for _ in range(args.workers)]
        res = pool.map(rollout_worker, jobs)
        st = defaultdict(float)
        for _, s in res:
            for k, v in s.items():
                st[k] += v
        return res, st

    def evaluate():
        _, st = run({k: v.clone() for k, v in net.state_dict().items()}, "eval", args.eval_games)
        g = max(1, st["games"])
        return {"twin": st["twins"] / g, "thit": st["thit"] / max(1, st["trounds"]), "tpts": st["tpts"] / g, "gap": st["gap"] / g}

    t0 = time.time()
    try:
        if start_it == 0:
            ev = evaluate()
            print(f"Start (= Schwer mit Zusatzeingängen): Ziel gewinnt {ev['twin']:.3f}, trifft {ev['thit']:.3f}, Abstand {ev['gap']:.0f}", flush=True)
            log.writerow({"iter": 0, "time_min": "0", "eval_twin": f"{ev['twin']:.3f}", "eval_thit": f"{ev['thit']:.3f}",
                          "eval_tpts": f"{ev['tpts']:.0f}", "eval_gap": f"{ev['gap']:.0f}"}); logf.flush()
        it = start_it
        while time.time() - t0 < args.hours * 3600:
            it += 1
            res, st = run({k: v.clone() for k, v in net.state_dict().items()}, "train", args.games)
            data = [r for r, _ in res if r is not None]
            batch = {k: np.concatenate([d[k] for d in data]) for k in data[0]}
            net.train(); info = ppo_update(net, opt, batch, args); net.eval()
            g = max(1, st["games"])
            row = {"iter": it, "time_min": f"{elapsed0 + (time.time() - t0) / 60:.1f}",
                   "train_twin": f"{st['twins'] / g:.3f}", "train_thit": f"{st['thit'] / max(1, st['trounds']):.3f}",
                   "pg": f"{info['pg']:.4f}", "vl": f"{info['vl']:.4f}", "ent": f"{info['ent']:.3f}", "kl": f"{info['kl']:.4f}"}
            msg = f"it {it:4d} | {row['time_min']} min | Training: Ziel gewinnt {row['train_twin']}, trifft {row['train_thit']}"
            if it % args.eval_every == 0:
                ev = evaluate()
                row.update({"eval_twin": f"{ev['twin']:.3f}", "eval_thit": f"{ev['thit']:.3f}",
                            "eval_tpts": f"{ev['tpts']:.0f}", "eval_gap": f"{ev['gap']:.0f}"})
                msg += f" | Test: Ziel gewinnt {ev['twin']:.3f}, trifft {ev['thit']:.3f}, Abstand {ev['gap']:.0f}"
                if ev["twin"] < best:
                    best = ev["twin"]
                    torch.save({"model": net.state_dict(), "iter": it, "hidden": args.hidden, "best": best,
                                "obs_dim": team_obs_size()}, ck_dir / "best.pt")
                    msg += " *"
            log.writerow(row); logf.flush()
            print(msg, flush=True)
            torch.save({"model": net.state_dict(), "opt": opt.state_dict(), "iter": it, "best": best,
                        "elapsed_min": elapsed0 + (time.time() - t0) / 60, "hidden": args.hidden}, ck_dir / "latest.pt")
    finally:
        pool.close(); pool.join(); logf.close()


if __name__ == "__main__":
    main()
