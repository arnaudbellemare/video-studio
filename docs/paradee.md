# Paradee narration

Set the template input to `"voice": {"voice": "paradee", "speed": 1}`. The shared template schema exposes this choice to HTTP, MCP and the editor. The narration pipeline uses the local CPU model, writes 24 kHz sentence audio and preserves scene pauses, measured sentence spans, timeline assembly and final loudness normalization. Word starts use the existing estimation/alignment path; Paradee does not return word durations.

Install the shared isolated runtime from Voice Commander:

```sh
cd /Users/cno/Documents/Voicecommander
python3.12 scripts/local_speech/install_paradee.py --runtime-env .voicecommander/runtime.env
```

The default interpreter is ~/.cache/paradee/venv/bin/python. Set PARADEE_PYTHON to use another installed runtime. PARADEE_MODEL and PARADEE_CONFIG optionally select local artifacts. Existing Kokoro choices keep their own interpreter and models. Paradee is English-only, with the upstream af_heart voice; https://github.com/sahilmahendrakar/paradee (Apache-2.0).
