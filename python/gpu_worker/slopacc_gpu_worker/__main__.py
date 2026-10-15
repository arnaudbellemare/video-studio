"""slopacc-gpu-worker: pair | run | status | forget."""
from __future__ import annotations

import argparse
import platform
import sys

from . import __version__, config
from .client import Studio, StudioError
from .tasks import available
from .worker import run_forever, run_once


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="slopacc-gpu-worker", description="Run your studio's heavy jobs on this machine.")
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="command", required=True)
    pair = sub.add_parser("pair", help="pair with your studio using the one-time code it shows you")
    pair.add_argument("--studio", required=True, help="your studio's address, e.g. https://studio.example.com")
    pair.add_argument("--code", required=True, help="the pairing code from your studio (single use, 10 minutes)")
    pair.add_argument("--name", default=platform.node() or "gpu worker")
    run = sub.add_parser("run", help="take jobs until stopped")
    run.add_argument("--once", action="store_true", help="take at most one job, then stop")
    sub.add_parser("status", help="show the pairing and the jobs this machine can run")
    sub.add_parser("rotate", help="get a new token from the studio (the old one stops working)")
    sub.add_parser("forget", help="delete this machine's pairing")
    args = parser.parse_args(argv)

    if args.command == "pair":
        try:
            studio = Studio(args.studio)
            paired = studio.hello(args.code.strip(), args.name)
        except (ValueError, StudioError) as err:
            print(f"could not pair: {err}", file=sys.stderr)
            return 1
        path = config.save({"studio": studio.base, "worker_id": paired["workerId"], "token": paired["token"]})
        print(f"paired as {paired['workerId']}; saved to {path} (readable only by you)")
        return 0
    if args.command == "forget":
        print("pairing deleted" if config.forget() else "nothing to delete")
        return 0
    saved = config.load()
    if args.command == "status":
        print(f"studio: {saved['studio'] if saved else 'not paired'}")
        print(f"jobs this machine can run: {', '.join(sorted(available())) or 'none (install an extra: whisper, align or depth)'}")
        return 0
    if not saved:
        print("not paired: run `slopacc-gpu-worker pair --studio … --code …` first", file=sys.stderr)
        return 1
    studio = Studio(saved["studio"], saved["token"])
    if args.command == "rotate":
        saved["token"] = studio.rotate()
        config.save(saved)
        print("new token saved")
        return 0
    handlers = available()
    if not handlers:
        print("no job library is installed here: install an extra (whisper, align or depth)", file=sys.stderr)
        return 1
    if args.once:
        result = run_once(studio, handlers)
        print("no job" if result is None else ("job done" if result else "job failed"))
        return 0 if result is not False else 1
    print(f"taking {', '.join(sorted(handlers))} jobs from {studio.base}; Ctrl-C to stop")
    try:
        run_forever(studio, handlers)
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
