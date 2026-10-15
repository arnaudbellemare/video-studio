# slop/acc GPU worker

Runs your studio's heavy jobs on your own machine with a GPU. It only ever calls out to **your** studio over
HTTPS: it opens no port, follows no redirects, takes inputs only from your studio's own address (checked by
sha256), and holds no studio or provider keys — just its own worker token, in a file only you can read.

## Install it yourself

From a checkout of this repository (the studio never serves this program; nothing is piped into a shell):

```
pipx install "./python/gpu_worker[whisper]"
```

Pick the jobs you want with extras:

| Extra     | Job              | Library (licence)                                              |
|-----------|------------------|----------------------------------------------------------------|
| `whisper` | song word timings | openai-whisper (code and weights MIT)                          |
| `align`   | lyrics alignment  | stable-ts 2.19.1, pinned: its repository is archived (MIT)     |
| `depth`   | depth maps        | Depth Anything V2 **Small** (Apache-2.0); never Base or Large (non-commercial) |
| `all`     | all three         |                                                                |

Vocal separation (stems) is not offered: no model's weights are cleared for commercial use yet.

## Pair and run

1. In your studio (with `STUDIO_GPU=on`), create a pairing code: `POST /v1/gpu/pair-codes`. It works once, for 10 minutes.
2. `slopacc-gpu-worker pair --studio https://your-studio.example --code <code>`
3. `slopacc-gpu-worker run` (or `run --once`). `status` shows which jobs this machine can run.

`rotate` swaps the token for a new one; revoking the worker in the studio (`DELETE /v1/gpu/workers/<id>`) locks it
out at once; `forget` deletes the pairing here. When no worker is live, or one is too slow, the studio does the
job on its CPU instead.
