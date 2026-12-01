"""PPO-Training für Wizard (Selbstspiel + Liga + Faustregel-Gegner), nach dem Vorbild von Kuhhandel KI.

    .venv/bin/python train.py --hours 8          # neues Training
    .venv/bin/python train.py --resume --hours 8 # weitermachen

Belohnung: die echten Rundenpunkte / 100 (z. B. +0,4 für „2 angesagt, 2 gemacht“, −0,2 für 2 daneben)
plus `--win-bonus` für den Sieg am Ende der Partie. Der Value-Kopf schätzt die noch kommenden Punkte.
Gegner: aktuelle Version (Selbstspiel), ältere Versionen (Liga), Faustregel-Bots (Leicht)
und der Simulations-Gegner (Mittel, `--p-mc` der Partien, mit `--mc-budget` der Rechenzeit).
Verlauf: runs/log.csv, Checkpoints: checkpoints/ (latest.pt, best.pt, snap_*.pt)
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
import torch.nn.functional as F

from wizard_ki.bots import HeuristicBot
from wizard_ki.mcbot import MCBot
from wizard_ki.encode import decode_action, legal_mask, obs_size, observe
from wizard_ki.engine import Game
from wizard_ki.model import PolicyNet

ROOT = Path(__file__).parent
PLAYER_COUNTS = (3, 4, 5, 6)
PLAYER_WEIGHTS = (0.25, 0.35, 0.25, 0.15)


def _net(state, hidden):
    net = PolicyNet(hidden=hidden)
    net.load_state_dict(state)
    net.eval()
    return net


def rollout_worker(args):
    (state, league_states, hidden, games, seed, gamma, lam, mode, p_league, p_heur, win_bonus, opp_state,
     p_mc, mc_budget) = args
    torch.set_num_threads(1)
    rng = random.Random(seed)
    torch.manual_seed(seed)
    cur = _net(state, hidden)
    league = [_net(s, hidden) for s in league_states]
    opp = _net(opp_state, hidden) if opp_state is not None else None
    heur = HeuristicBot(seed=seed)
    mc = MCBot(seed=seed, budget=mc_budget)

    def new_game():
        n = rng.choices(PLAYER_COUNTS, PLAYER_WEIGHTS)[0]
        if mode == "eval":          # 1× KI gegen Faustregel-Bots
            seats = ["heur"] * n
        elif mode == "evalvs":      # 1× KI gegen eine andere Version
            seats = ["opp"] * n
        elif mode == "evalmc":      # 1× KI gegen Simulations-Gegner
            seats = ["mc"] * n
        else:
            seats = []
            for _ in range(n):
                r = rng.random()
                if r < p_heur:
                    seats.append("heur")
                elif r < p_heur + p_league and league:
                    seats.append(("league", rng.randrange(len(league))))
                else:
                    seats.append("cur")
            if rng.random() < p_mc:  # Partie mit 1–2 Simulations-Gegnern
                for q in rng.sample(range(n), 1 if rng.random() < 0.7 else 2):
                    seats[q] = "mc"
        if "cur" not in seats:
            seats[rng.randrange(n)] = "cur"
        g = Game(n, seed=rng.randrange(1 << 30), pm1=(mode == "train" and rng.random() < 0.15))
        return {"g": g, "seats": seats, "traj": defaultdict(list)}

    out = {k: [] for k in ("obs", "mask", "act", "logp", "adv", "ret")}
    stats = {"games": 0, "wins": 0.0, "seats": 0, "steps": 0, "points": 0.0, "diff": 0.0, "hit": 0, "rounds": 0,
             "by_n": defaultdict(lambda: [0.0, 0])}

    def give_round_rewards(slot):
        g = slot["g"]
        if g.round_deltas is None:
            return
        bids, won, _ = g.history[-1]
        for p, s in enumerate(slot["seats"]):
            if s == "cur":
                tr = slot["traj"][p]
                if tr:
                    tr[-1][5] += g.round_deltas[p] / 100.0
                stats["hit"] += int(bids[p] == won[p])
                stats["rounds"] += 1

    def finish(slot):
        g = slot["g"]
        win = g.winners()
        stats["games"] += 1
        for p, s in enumerate(slot["seats"]):
            if s != "cur":
                continue
            wr = 1.0 / len(win) if p in win else 0.0
            stats["wins"] += wr
            stats["seats"] += 1
            stats["points"] += g.scores[p]
            stats["diff"] += g.scores[p] - max(g.scores[q] for q in range(g.n) if q != p)
            stats["by_n"][g.n][0] += wr
            stats["by_n"][g.n][1] += 1
            tr = slot["traj"][p]
            if mode != "train" or not tr:
                continue
            vals = np.array([t[4] for t in tr] + [0.0], dtype=np.float32)
            T = len(tr)
            adv = np.zeros(T, dtype=np.float32)
            last = 0.0
            for t in reversed(range(T)):
                rew = tr[t][5] + (win_bonus * wr if t == T - 1 else 0.0)
                delta = rew + gamma * vals[t + 1] - vals[t]
                last = delta + gamma * lam * last
                adv[t] = last
            ret = adv + vals[:T]
            for t in range(T):
                out["obs"].append(tr[t][0]); out["mask"].append(tr[t][1])
                out["act"].append(tr[t][2]); out["logp"].append(tr[t][3])
            out["adv"].append(adv); out["ret"].append(ret)

    BATCH = min(games, 48)
    active = [new_game() for _ in range(BATCH)]
    started = BATCH
    greedy = mode != "train"
    with torch.no_grad():
        while active:
            groups = defaultdict(list)
            for i, slot in enumerate(active):
                groups[slot["seats"][slot["g"].to_act]].append(i)
            for key, idxs in groups.items():
                if key in ("heur", "mc"):
                    bot = heur if key == "heur" else mc
                    for i in idxs:
                        g = active[i]["g"]
                        g.step(bot.act(g))
                        give_round_rewards(active[i])
                    continue
                net = cur if key == "cur" else opp if key == "opp" else league[key[1]]
                obs = np.stack([observe(active[i]["g"]) for i in idxs])
                mask = np.stack([legal_mask(active[i]["g"]) for i in idxs])
                logits, v = net(torch.from_numpy(obs), torch.from_numpy(mask))
                if greedy and key == "cur":
                    a = logits.argmax(-1)
                    logp = torch.zeros(len(idxs))
                else:
                    dist = torch.distributions.Categorical(logits=logits)
                    a = dist.sample()
                    logp = dist.log_prob(a)
                for j, i in enumerate(idxs):
                    slot = active[i]
                    g = slot["g"]
                    p = g.to_act
                    ai = int(a[j])
                    if key == "cur":
                        slot["traj"][p].append([obs[j], mask[j], ai, float(logp[j]), float(v[j]), 0.0])
                        stats["steps"] += 1
                    g.step(decode_action(g, ai))
                    give_round_rewards(slot)
            nxt = []
            for slot in active:
                if slot["g"].phase == "over":
                    finish(slot)
                    if started < games:
                        nxt.append(new_game())
                        started += 1
                else:
                    nxt.append(slot)
            active = nxt

    res = None
    if out["obs"]:
        res = {"obs": np.stack(out["obs"]), "mask": np.stack(out["mask"]),
               "act": np.array(out["act"], dtype=np.int64), "logp": np.array(out["logp"], dtype=np.float32),
               "adv": np.concatenate(out["adv"]), "ret": np.concatenate(out["ret"])}
    stats["by_n"] = dict(stats["by_n"])
    return res, stats


def ppo_update(net, opt, data, args):
    N = len(data["act"])
    t = {k: torch.from_numpy(v) for k, v in data.items()}
    adv = (t["adv"] - t["adv"].mean()) / (t["adv"].std() + 1e-8)
    info, nb = defaultdict(float), 0
    for _ in range(args.epochs):
        perm = torch.randperm(N)
        for s in range(0, N, args.minibatch):
            b = perm[s:s + args.minibatch]
            logits, v = net(t["obs"][b], t["mask"][b])
            dist = torch.distributions.Categorical(logits=logits)
            logp = dist.log_prob(t["act"][b])
            ratio = torch.exp(logp - t["logp"][b])
            a = adv[b]
            pg = -torch.min(ratio * a, ratio.clamp(1 - args.clip, 1 + args.clip) * a).mean()
            vl = F.mse_loss(v, t["ret"][b])
            p = torch.softmax(logits, -1)
            ent = -(p * torch.log_softmax(logits, -1)).masked_fill(~t["mask"][b], 0).sum(-1).mean()
            loss = pg + args.vf_coef * vl - args.ent_coef * ent
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 0.5)
            opt.step()
            with torch.no_grad():
                info["kl"] += (t["logp"][b] - logp).mean().item()
            info["pg"] += pg.item(); info["vl"] += vl.item(); info["ent"] += ent.item()
            nb += 1
    return {k: v / nb for k, v in info.items()}


def evaluate(pool, net, args, games, opponent=None, mode=None):
    state = {k: v.clone() for k, v in net.state_dict().items()}
    per = max(1, games // args.workers)
    mode = mode or ("evalvs" if opponent is not None else "eval")
    jobs = [(state, [], args.hidden, per, random.randrange(1 << 30), 1.0, 0.95, mode, 0, 0, 0.0, opponent,
             0.0, args.mc_eval_budget) for _ in range(args.workers)]
    tot = defaultdict(float)
    by_n = defaultdict(lambda: [0.0, 0])
    for _, st in pool.map(rollout_worker, jobs):
        for k in ("wins", "seats", "points", "diff", "hit", "rounds"):
            tot[k] += st[k]
        for n, (w, s) in st["by_n"].items():
            by_n[n][0] += w; by_n[n][1] += s
    s = max(1, tot["seats"])
    return {"win": tot["wins"] / s, "points": tot["points"] / s, "diff": tot["diff"] / s,
            "hit": tot["hit"] / max(1, tot["rounds"]), "by_n": {n: w / c for n, (w, c) in sorted(by_n.items())}}


def save(net, opt, it, league, path, extra=None):
    torch.save({"model": net.state_dict(), "opt": opt.state_dict(), "iter": it, "obs_dim": obs_size(),
                "hidden": net.v.in_features, "league": league, **(extra or {})}, path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--iters", type=int, default=100000)
    ap.add_argument("--hours", type=float, default=0)
    ap.add_argument("--games", type=int, default=336, help="Partien pro Iteration")
    ap.add_argument("--workers", type=int, default=max(1, (mp.cpu_count() or 4) - 1))
    ap.add_argument("--hidden", type=int, default=512)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--minibatch", type=int, default=4096)
    ap.add_argument("--clip", type=float, default=0.2)
    ap.add_argument("--vf-coef", type=float, default=0.5)
    ap.add_argument("--ent-coef", type=float, default=0.01)
    ap.add_argument("--gamma", type=float, default=1.0)
    ap.add_argument("--lam", type=float, default=0.95)
    ap.add_argument("--win-bonus", type=float, default=2.0)
    ap.add_argument("--snapshot-every", type=int, default=10)
    ap.add_argument("--league-size", type=int, default=12)
    ap.add_argument("--eval-every", type=int, default=10)
    ap.add_argument("--eval-games", type=int, default=420)
    ap.add_argument("--p-mc", type=float, default=0.2, help="Anteil Trainingspartien mit Simulations-Gegner")
    ap.add_argument("--mc-budget", type=float, default=0.25, help="Rechenzeit des Simulations-Gegners im Training")
    ap.add_argument("--mc-eval-every", type=int, default=50)
    ap.add_argument("--mc-eval-games", type=int, default=112)
    ap.add_argument("--mc-eval-budget", type=float, default=0.5)
    ap.add_argument("--resume", action="store_true")
    args = ap.parse_args()

    ck_dir = ROOT / "checkpoints"
    ck_dir.mkdir(exist_ok=True)
    (ROOT / "runs").mkdir(exist_ok=True)
    torch.set_num_threads(max(1, (mp.cpu_count() or 4) // 2))
    net = PolicyNet(hidden=args.hidden)
    opt = torch.optim.Adam(net.parameters(), lr=args.lr, eps=1e-5)
    start_it, league, best, elapsed0, games0 = 0, [], -1e9, 0.0, 0
    best_mc_mode = False
    if args.resume and (ck_dir / "latest.pt").exists():
        ck = torch.load(ck_dir / "latest.pt", weights_only=False)
        net.load_state_dict(ck["model"]); opt.load_state_dict(ck["opt"])
        start_it, league = ck["iter"], ck.get("league", [])
        best, elapsed0, games0 = ck.get("best", -1e9), ck.get("elapsed_min", 0.0), ck.get("games_total", 0)
        best_mc_mode = ck.get("best_mc") == "mc_win"  # ältere Stände zählten anders -> neu messen
        print(f"Fortsetzen ab Iteration {start_it}, Liga: {len(league)} Versionen")

    header = ["iter", "time_min", "games_total", "steps", "train_win", "eval_win", "eval_points", "eval_diff",
              "eval_hit", "eval_by_n", "vs_old_win", "vs_old_iter", "mc_win", "mc_points", "mc_diff", "mc_hit", "pg", "vl", "ent", "kl", "sps"]
    log_path = ROOT / "runs" / "log.csv"
    old_rows = []
    if args.resume and log_path.exists():
        with open(log_path, newline="") as f:
            old_rows = [r for r in csv.DictReader(f) if int(r["iter"]) <= start_it]
    logf = open(log_path, "w", newline="")
    log = csv.DictWriter(logf, fieldnames=header, extrasaction="ignore", restval="")
    log.writeheader()
    for r in old_rows:
        log.writerow(r)
    logf.flush()
    snaps = sorted(int(p.stem.split("_")[1]) for p in ck_dir.glob("snap_*.pt"))

    pool = mp.get_context("spawn").Pool(args.workers)
    t0 = time.time()
    try:
        for it in range(start_it + 1, start_it + args.iters + 1):
            if args.hours and time.time() - t0 > args.hours * 3600:
                print("Zeitlimit erreicht.")
                break
            ti = time.time()
            p_heur = max(0.15, 0.6 - it * 0.003)        # anfangs viele Faustregel-Gegner, später mehr Liga
            p_league = min(0.35, 0.03 * len(league))
            state = {k: v.clone() for k, v in net.state_dict().items()}
            per = max(1, args.games // args.workers)
            jobs = [(state, league, args.hidden, per, random.randrange(1 << 30), args.gamma, args.lam,
                     "train", p_league, p_heur, args.win_bonus, None, args.p_mc, args.mc_budget) for _ in range(args.workers)]
            results = pool.map(rollout_worker, jobs)
            data = [r for r, _ in results if r is not None]
            batch = {k: np.concatenate([d[k] for d in data]) for k in data[0]}
            net.train()
            info = ppo_update(net, opt, batch, args)
            net.eval()
            steps = len(batch["act"])
            games_total = games0 + sum(s["games"] for _, s in results)
            games0 = games_total
            row = {}
            if it % args.eval_every == 0:
                ev = evaluate(pool, net, args, args.eval_games)
                row.update({"eval_win": f"{ev['win']:.3f}", "eval_points": f"{ev['points']:.0f}",
                            "eval_diff": f"{ev['diff']:.0f}", "eval_hit": f"{ev['hit']:.3f}",
                            "eval_by_n": " ".join(f"{n}:{v:.2f}" for n, v in ev["by_n"].items())})
                old = [s for s in snaps if s <= it - 50]
                if old:
                    ck_old = torch.load(ck_dir / f"snap_{old[-1]:05d}.pt", weights_only=False)
                    evo = evaluate(pool, net, args, args.eval_games, opponent=ck_old["model"])
                    row["vs_old_win"] = f"{evo['win']:.3f}"; row["vs_old_iter"] = old[-1]
                if not args.p_mc:  # ohne Simulations-Gegner: bester Abstand gegen die Faustregel
                    score = ev["diff"]
                    if score > best:
                        best = score
                        save(net, opt, it, league, ck_dir / "best.pt", {"best": best})
            if args.p_mc and it % args.mc_eval_every == 0:
                em = evaluate(pool, net, args, args.mc_eval_games, mode="evalmc")
                row.update({"mc_win": f"{em['win']:.3f}", "mc_points": f"{em['points']:.0f}",
                            "mc_diff": f"{em['diff']:.0f}", "mc_hit": f"{em['hit']:.3f}"})
                if not best_mc_mode:
                    best, best_mc_mode = -1e9, True  # ab jetzt zählt die Siegquote gegen den Simulations-Gegner
                score = em["win"] + em["diff"] / 1e5  # Siegquote, bei Gleichstand der Punkteabstand
                if score > best:
                    best = score
                    save(net, opt, it, league, ck_dir / "best.pt", {"best": best, "best_mc": "mc_win"})
            if it % args.snapshot_every == 0:
                league.append({k: v.clone() for k, v in net.state_dict().items()})
                league = league[-args.league_size:]
                torch.save({"model": net.state_dict(), "hidden": net.v.in_features, "iter": it}, ck_dir / f"snap_{it:05d}.pt")
                snaps.append(it)
            mins = elapsed0 + (time.time() - t0) / 60
            save(net, opt, it, league, ck_dir / "latest.pt", {"elapsed_min": mins, "games_total": games_total, "best": best,
                                                     "best_mc": "mc_win" if best_mc_mode else False})
            wins = sum(s["wins"] for _, s in results); seats = sum(s["seats"] for _, s in results)
            row.update({"iter": it, "time_min": f"{mins:.1f}", "games_total": games_total, "steps": steps,
                        "train_win": f"{wins / max(1, seats):.3f}", "pg": f"{info['pg']:.4f}", "vl": f"{info['vl']:.4f}",
                        "ent": f"{info['ent']:.3f}", "kl": f"{info['kl']:.4f}", "sps": f"{steps / (time.time() - ti):.0f}"})
            log.writerow(row); logf.flush()
            msg = f"it {it:5d} | {mins:6.1f} min | steps {steps:6d} | ent {info['ent']:.2f} vl {info['vl']:.3f}"
            if "eval_win" in row:
                msg += (f" | vs Faustregel: Siege {row['eval_win']}, Ø Punkte {row['eval_points']}, "
                        f"Abstand {row['eval_diff']}, Treffer {row['eval_hit']}")
            if "mc_win" in row:
                msg += f" | vs Mittel: Siege {row['mc_win']}, Abstand {row['mc_diff']}"
            print(msg, flush=True)
    finally:
        pool.close(); pool.join(); logf.close()


if __name__ == "__main__":
    main()
