"""Where the worker keeps its pairing: one small file only you can read (mode 600)."""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Optional


def config_path() -> Path:
    base = os.environ.get("SLOPACC_GPU_WORKER_HOME") or os.path.join(os.path.expanduser("~"), ".config", "slopacc-gpu-worker")
    return Path(base) / "config.json"


def load() -> Optional[dict]:
    path = config_path()
    if not path.exists():
        return None
    return json.loads(path.read_text("utf-8"))


def save(data: dict) -> Path:
    path = config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    tmp = path.with_suffix(".tmp")
    # Created private from the start, then moved into place.
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.replace(tmp, path)
    os.chmod(path, 0o600)
    return path


def forget() -> bool:
    path = config_path()
    if path.exists():
        path.unlink()
        return True
    return False
