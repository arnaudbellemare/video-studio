"""The jobs this worker can run, each with the library it needs. A job whose library is not installed is not
offered to the studio. Only models whose code and weights allow commercial use are used:

- whisper_words: openai-whisper (MIT), word timings of what is sung.
- align_lyrics: stable-ts (MIT, Whisper's MIT weights), the given lyrics aligned to the song.
- depth: Depth Anything V2 Small (Apache-2.0); never the Base or Large weights (non-commercial).
- stems: not offered. No vocal-separation model's weights are cleared for commercial use yet.
"""
from __future__ import annotations

import importlib.util
import io
import json
import os
import tempfile
from typing import Callable, Dict

Inputs = Dict[str, str]  # input name -> local file path
Outputs = Dict[str, bytes]  # output name -> bytes

WHISPER_MODEL = os.environ.get("SLOPACC_WHISPER_MODEL", "small")
DEPTH_MODEL = "depth-anything/Depth-Anything-V2-Small-hf"


def _has(module: str) -> bool:
    return importlib.util.find_spec(module) is not None


def _words_json(words: list) -> bytes:
    clean = [{"word": str(w["word"]).strip(), "start": round(float(w["start"]), 3), "end": round(float(w["end"]), 3)} for w in words if str(w["word"]).strip()]
    return json.dumps(clean).encode()


def whisper_words(inputs: Inputs, params: dict) -> Outputs:
    import whisper  # type: ignore

    model = whisper.load_model(WHISPER_MODEL)
    result = model.transcribe(inputs["song.wav"], word_timestamps=True, language=params.get("language") or None)
    words = [w for seg in result.get("segments", []) for w in seg.get("words", [])]
    return {"words.json": _words_json(words)}


def align_lyrics(inputs: Inputs, params: dict) -> Outputs:
    import stable_whisper  # type: ignore

    text = str(params.get("lyrics", "")).strip()
    if not text:
        raise ValueError("align_lyrics needs the lyrics")
    model = stable_whisper.load_model(WHISPER_MODEL)
    result = model.align(inputs["song.wav"], text, language=params.get("language") or "en")
    words = [{"word": w.word, "start": w.start, "end": w.end} for w in result.all_words()]
    return {"words.json": _words_json(words)}


def depth(inputs: Inputs, params: dict) -> Outputs:
    from PIL import Image  # type: ignore
    from transformers import pipeline  # type: ignore

    estimator = pipeline("depth-estimation", model=DEPTH_MODEL)
    picture = Image.open(inputs["picture.png"]).convert("RGB")
    out = io.BytesIO()
    estimator(picture)["depth"].save(out, format="PNG")
    return {"depth.png": out.getvalue()}


HANDLERS: Dict[str, Callable[[Inputs, dict], Outputs]] = {"whisper_words": whisper_words, "align_lyrics": align_lyrics, "depth": depth}
NEEDS = {"whisper_words": ["whisper"], "align_lyrics": ["stable_whisper"], "depth": ["transformers", "torch", "PIL"]}


def available() -> Dict[str, Callable[[Inputs, dict], Outputs]]:
    """The jobs whose libraries are installed here."""
    return {task: fn for task, fn in HANDLERS.items() if all(_has(m) for m in NEEDS[task])}


def scratch_dir() -> str:
    return tempfile.mkdtemp(prefix="slopacc-gpu-")
