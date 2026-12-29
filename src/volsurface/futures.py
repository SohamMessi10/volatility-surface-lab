"""Synchronized futures closes, optional NQ top-of-book messages, and a teaching tape."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

STEP = timedelta(minutes=5)
ET = ZoneInfo("America/New_York")


@dataclass(frozen=True)
class Bar:
    time: datetime
    es: float
    nq: float
    zn: float
    bid_size: float | None = None
    ask_size: float | None = None
    ofi: float | None = None

    @property
    def queue(self) -> float | None:
        if self.bid_size is None or self.ask_size is None:
            return None
        return (self.bid_size - self.ask_size) / (self.bid_size + self.ask_size)
