# Third-party notices

## Claudia (MIT)

Parts of this project port ideas and methods from the Claudia toolkit (`claudia-bot/`), rewritten in this
project's stack: the QA gate rules and the flash (photosensitivity) counter in `pipeline/qa/` (method after
`slop/render/flash.py`). Files that carry a port name Claudia in their header comment.

```
MIT License

Copyright (c) 2026 anabology

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of
the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```


## Free voices on slopacc.com (loaded in the browser at run time, not bundled)

- **kokoro-js 1.2.1**, Apache-2.0, https://github.com/hexgrad/kokoro (kokoro.js)
- **Kokoro-82M v1.0 (ONNX)** model weights, Apache-2.0, https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX
- **@huggingface/transformers** (Transformers.js), Apache-2.0, https://github.com/huggingface/transformers.js
- **phonemizer.js**, Apache-2.0, https://github.com/xenova/phonemizer.js, which includes **eSpeak NG**, GPL-3.0-or-later.
  eSpeak NG's source: https://github.com/espeak-ng/espeak-ng. It runs unmodified in the visitor's browser, loaded from
  jsDelivr; slopacc does not modify or bundle it.

## GLEECH (MIT)

The pixel sort and the CRT screen warp in `cloud/web/looks-core.ts` (the studio's "Looks") are adapted from GLEECH,
https://github.com/Pixhell42/GLEECH (`packages/effects/src/pixel-sort.ts` and `crt.ts`), rewritten as small
standalone functions. Its full MIT notice is kept at the top of that file.

MIT License

Copyright (c) 2026 Pixhell42 and GLEECH contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## jSquash (Apache-2.0)

The Worker decodes and encodes pictures for the MCP tool apply_look with jSquash's WebAssembly codecs
(https://github.com/jamsinclair/jsquash): `@jsquash/jpeg` 1.6.0, `@jsquash/png` 3.1.1 and `@jsquash/webp` 1.5.0,
npm dependencies, with their four `.wasm` files copied to `cloud/src/wasm/` (see its README). Licensed under the
Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0); copyright Google Inc. and the jSquash
contributors. The codecs themselves wrap MozJPEG, libwebp and the Rust png crate, under their own licenses as
distributed in those packages.

## agent-plugins video-gen (MIT)

The agent skill in `.agents/skills/video-gen/` is adapted from the `video-gen` skill in
https://github.com/gofixpoint/agent-plugins (commit fc2d7c4). `isometric/iso.py`, `parts.py`, `anim.py` and
`examples/agents_across_clouds.py` are copied unchanged except two docstring lines in `anim.py`; `SKILL.md`, `GUIDE.md` and
`render.sh` are edited for this repo; `capture.ts` is ours. Its full MIT notice (Copyright (c) 2026 Fixpoint, Inc.)
is kept in `.agents/skills/video-gen/LICENSE`.
