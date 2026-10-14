"""Paradee narration using Video Studio's SceneAudio interchange format."""
from __future__ import annotations
import json
import math
import os
import sys
from pathlib import Path
import numpy as np
import soundfile as sf
from paradee import Paradee, SAMPLE_RATE


def main():
    if len(sys.argv) != 4:
        raise ValueError('Usage: paradee_scenes.py INPUT.json OUTPUT.json SEGMENT_DIR')
    payload = json.loads(Path(sys.argv[1]).read_text())
    speed = float(os.environ.get('PARADEE_SPEED', '1'))
    if not math.isfinite(speed) or not 0.5 <= speed <= 2:
        raise ValueError('Speed must be between 0.5 and 2')
    engine = Paradee(model_path=os.environ.get('PARADEE_MODEL'), config_path=os.environ.get('PARADEE_CONFIG'))
    output = Path(sys.argv[3])
    output.mkdir(parents=True, exist_ok=True)
    scenes = []
    for index, scene in enumerate(payload['scenes']):
        parts, timings, cursor = [], [], 0
        for sentence_index, sentence in enumerate(scene['sentences']):
            audio = np.asarray(engine(sentence, speed=speed), dtype=np.float32).reshape(-1)
            if not audio.size or not np.isfinite(audio).all():
                raise ValueError(f"Empty or invalid audio for {scene['id']}")
            start = cursor / SAMPLE_RATE
            parts.append(audio)
            cursor += audio.size
            timings.append({'start': start, 'end': cursor / SAMPLE_RATE})
            if sentence_index + 1 < len(scene['sentences']):
                pauses = scene.get('pauses') or []
                seconds = pauses[sentence_index] if sentence_index < len(pauses) else 0.28
                if not math.isfinite(seconds) or seconds < 0 or seconds > 60:
                    raise ValueError('Pause must be between 0 and 60 seconds')
                pause = np.zeros(round(seconds * SAMPLE_RATE), dtype=np.float32)
                parts.append(pause)
                cursor += pause.size
        if not parts:
            raise ValueError('Each scene needs narration')
        audio = np.concatenate(parts)
        target = output / f'scene-{index:02d}.wav'
        sf.write(target, audio, SAMPLE_RATE, subtype='PCM_16')
        scenes.append({'id': scene['id'], 'audioPath': str(target), 'sampleRate': SAMPLE_RATE,
                       'narrationSeconds': len(audio) / SAMPLE_RATE, 'sentenceTimings': timings})
    Path(sys.argv[2]).write_text(json.dumps({'voice': 'paradee', 'speed': speed,
        'sampleRate': SAMPLE_RATE, 'model': 'Paradee-8M-v1.0 (af_heart)', 'scenes': scenes}, indent=2) + '\n')


if __name__ == '__main__':
    main()
