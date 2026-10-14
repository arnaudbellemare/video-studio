#!/usr/bin/env python3
"""Sentence-level narration segments with local Kokoro-ONNX (Apache-2.0 weights)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro


def fail(message: str) -> None:
    raise SystemExit(message)


FRAME = 600 / 24000  # one Kokoro duration unit: a 600-sample hop at 24 kHz
MAX_TOKENS = 500


def timed_sentence(engine: Kokoro, sentence: str, voice: str, speed: float, lang: str):
    """Synthesize one sentence with the durations export; return audio, rate and
    the start (seconds, in the returned audio) of every whitespace-separated
    script word. Leading and trailing silence is trimmed like Kokoro.create()."""
    tok = engine.tokenizer
    phonemes = tok.phonemize(sentence, lang)
    tokens = tok.tokenize(phonemes)
    if not tokens or len(tokens) > MAX_TOKENS:
        samples, rate = engine.create(sentence, voice=voice, speed=speed, lang=lang)
        return samples, rate, None
    style = np.asarray(engine.voices[voice][len(tokens)], dtype=np.float32).reshape(1, 256)
    audio, durations = engine.sess.run(None, {
        "input_ids": np.array([[0, *tokens, 0]], dtype=np.int64),
        "style": style,
        "speed": np.array([speed], dtype=np.float32),
    })
    audio = np.asarray(audio, dtype=np.float32).ravel()
    durations = np.asarray(durations, dtype=np.float64).ravel()

    # Phoneme-word starts: walk the tokens (one per vocabulary character) and
    # mark the token after each space. durations[0] is the leading pad.
    vocab = tok.vocab
    chars = [c for c in phonemes if c in vocab]
    t = durations[0]
    phoneme_word_starts = [t]
    for i, c in enumerate(chars):
        t += durations[i + 1]
        if c == " ":
            phoneme_word_starts.append(t)
    phoneme_word_starts = [x * FRAME for x in phoneme_word_starts]

    # Script words -> phoneme words: phonemize each word alone to learn how many
    # phoneme words it becomes ("$4,200" is several). If the counts disagree,
    # spread the script words over the phoneme words proportionally.
    words = sentence.split()
    counts = [max(1, len(tok.phonemize(w, lang).split())) for w in words]
    if sum(counts) == len(phoneme_word_starts):
        starts, k = [], 0
        for n in counts:
            starts.append(phoneme_word_starts[k])
            k += n
    else:
        m = len(phoneme_word_starts)
        starts = [phoneme_word_starts[min(m - 1, round(i * m / len(words)))] for i in range(len(words))]

    # Trim: keep 50 ms before the first phoneme and 120 ms after the last spoken
    # one (a closing mark's duration is silence; the pipeline adds its own pauses).
    spoken = [i for i, c in enumerate(chars) if c.strip() and c not in ".,!?;:—…\"'()"]
    last = spoken[-1] if spoken else len(chars) - 1
    head = max(0.0, durations[0] * FRAME - 0.05)
    tail = min(len(audio) / 24000, durations[: last + 2].sum() * FRAME + 0.12)
    # The last phoneme's predicted duration can run past the sound; end 100 ms
    # after the audio last rises above -40 dB of its peak.
    loud = np.nonzero(np.abs(audio) > max(1e-4, np.abs(audio).max() * 0.01))[0]
    if loud.size:
        tail = min(tail, loud[-1] / 24000 + 0.1)
    audio = audio[int(head * 24000) : int(tail * 24000)]
    return audio, 24000, [max(0.0, x - head) for x in starts]


def main() -> None:
    if len(sys.argv) != 4:
        fail("Usage: generate-company-os-explainer-kokoro.py INPUT.json OUTPUT.json SEGMENT_DIR")

    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    output_dir = Path(sys.argv[3])
    payload = json.loads(input_path.read_text(encoding="utf-8"))
    model_path = Path(os.environ.get("KOKORO_ONNX_MODEL", ""))
    voices_path = Path(os.environ.get("KOKORO_ONNX_VOICES", ""))
    if not model_path.is_file() or not voices_path.is_file():
        fail(
            "Kokoro model files are missing. Set KOKORO_ONNX_MODEL and "
            "KOKORO_ONNX_VOICES to the official Kokoro-ONNX model and voice files."
        )

    # A Kokoro export with a `durations` output (onnx-community/Kokoro-82M-v1.0-ONNX-timestamped)
    # also yields when each script word starts; see timed_sentence().
    timed_model = Path(os.environ.get("KOKORO_TIMESTAMPED_MODEL", ""))
    timed = timed_model.is_file()
    if timed:
        model_path = timed_model
    voice = os.environ.get("KOKORO_VOICE", "am_liam")
    speed = float(os.environ.get("KOKORO_SPEED", "1.0"))
    # Kokoro voice ids start with a language letter: a = American, b = British English.
    lang = {"a": "en-us", "b": "en-gb"}.get(voice[:1], "en-us")
    engine = Kokoro(str(model_path), str(voices_path))
    sample_rate = None
    scenes = []
    output_dir.mkdir(parents=True, exist_ok=True)

    for scene_index, scene in enumerate(payload["scenes"]):
        parts: list[np.ndarray] = []
        sentence_timings = []
        cursor = 0
        scene_rate = None
        for sentence_index, sentence in enumerate(scene["sentences"]):
            word_starts = None
            if timed:
                samples, rate, word_starts = timed_sentence(engine, sentence, voice, speed, lang)
            else:
                samples, rate = engine.create(sentence, voice=voice, speed=speed, lang=lang)
            samples = np.asarray(samples, dtype=np.float32).reshape(-1)
            if samples.size == 0 or rate <= 0:
                fail(f"Kokoro produced an empty segment for {scene['id']} sentence {sentence_index + 1}.")
            if scene_rate is not None and scene_rate != rate:
                fail("Kokoro returned inconsistent sample rates inside one scene.")
            scene_rate = rate
            sample_rate = rate

            start = cursor / rate
            parts.append(samples)
            cursor += samples.size
            end = cursor / rate
            timing = {"start": start, "end": end}
            if word_starts is not None:
                timing["words"] = [start + w for w in word_starts]
            sentence_timings.append(timing)

            if sentence_index + 1 < len(scene["sentences"]):
                # A scene may set "pauses": seconds of silence after each sentence.
                pauses = scene.get("pauses") or []
                seconds = pauses[sentence_index] if sentence_index < len(pauses) else 0.28
                pause = np.zeros(round(rate * seconds), dtype=np.float32)
                parts.append(pause)
                cursor += pause.size

        audio = np.concatenate(parts) if parts else np.array([], dtype=np.float32)
        scene_path = output_dir / f"scene-{scene_index:02d}.wav"
        sf.write(scene_path, audio, scene_rate, subtype="PCM_16")
        scenes.append(
            {
                "id": scene["id"],
                "audioPath": str(scene_path),
                "sampleRate": scene_rate,
                "narrationSeconds": len(audio) / scene_rate,
                "sentenceTimings": sentence_timings,
            }
        )
        print(f"{scene['id']}: {len(audio) / scene_rate:.2f}s · {voice} · {scene_path}", file=sys.stderr)

    result = {
        "voice": voice,
        "speed": speed,
        "sampleRate": sample_rate,
        "model": model_path.name,
        "scenes": scenes,
    }
    output_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
