"""Policy-/Value-Netz (gleicher Aufbau wie beim Kuhhandel: 3 Schichten MLP)."""
from __future__ import annotations

import torch
from torch import nn

from .encode import N_ACTIONS, obs_size

NEG = -1e9


class PolicyNet(nn.Module):
    def __init__(self, obs_dim: int | None = None, hidden: int = 512):
        super().__init__()
        obs_dim = obs_dim or obs_size()
        self.body = nn.Sequential(
            nn.Linear(obs_dim, hidden), nn.ReLU(),
            nn.Linear(hidden, hidden), nn.ReLU(),
            nn.Linear(hidden, hidden), nn.ReLU(),
        )
        self.pi = nn.Linear(hidden, N_ACTIONS)
        self.v = nn.Linear(hidden, 1)  # erwartete restliche Punkte (in 100ern)

    def forward(self, obs, mask):
        h = self.body(obs)
        logits = self.pi(h).masked_fill(~mask, NEG)
        return logits, self.v(h).squeeze(-1)
