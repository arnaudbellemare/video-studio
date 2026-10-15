"""The worker loop: ask the studio for a job it can do, fetch its inputs, run it, hand the outputs back."""
from __future__ import annotations

import os
import shutil
import time
from typing import Callable, Dict, Optional

from .client import Studio, StudioError
from .tasks import Inputs, Outputs, scratch_dir

Handlers = Dict[str, Callable[[Inputs, dict], Outputs]]


def run_job(studio: Studio, job: dict, handlers: Handlers) -> bool:
    """Runs one claimed job; tells the studio it is done or failed. Returns whether it succeeded."""
    work = scratch_dir()
    try:
        handler = handlers.get(job["task"])
        if handler is None:
            raise RuntimeError(f"this worker cannot run {job['task']}")
        inputs: Inputs = {}
        for item in job.get("inputs", []):
            name = os.path.basename(item["name"])
            path = os.path.join(work, name)
            with open(path, "wb") as f:
                f.write(studio.download(item["url"], item["sha256"]))
            inputs[name] = path
        outputs = handler(inputs, job.get("params") or {})
        for name in job.get("outputs", []):
            if name not in outputs:
                raise RuntimeError(f"the job made no {name}")
            studio.put_output(job["id"], name, outputs[name])
        studio.done(job["id"], True)
        return True
    except Exception as err:  # the studio falls back to its CPU path; the reason goes with the failure
        try:
            studio.done(job["id"], False, f"{type(err).__name__}: {err}")
        except StudioError:
            pass
        return False
    finally:
        shutil.rmtree(work, ignore_errors=True)


def run_once(studio: Studio, handlers: Handlers, wait: int = 20) -> Optional[bool]:
    """Asks for one job among those this worker can do; None when there was none."""
    if not handlers:
        return None
    job = studio.next(sorted(handlers), wait=wait)
    return None if job is None else run_job(studio, job, handlers)


def run_forever(studio: Studio, handlers: Handlers, log: Callable[[str], None] = print) -> None:
    backoff = 1
    while True:
        try:
            result = run_once(studio, handlers)
            if result is not None:
                log("job done" if result else "job failed (the studio will use its CPU instead)")
            backoff = 1
        except StudioError as err:
            if err.status == 401:
                log("the studio no longer accepts this worker (revoked or rotated): pair it again")
                return
            log(f"studio error: {err}; retrying in {backoff} s")
            time.sleep(backoff)
            backoff = min(60, backoff * 2)
        except OSError as err:
            log(f"cannot reach the studio: {err}; retrying in {backoff} s")
            time.sleep(backoff)
            backoff = min(60, backoff * 2)
