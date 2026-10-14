# studio-fframes

video-studio's second render engine: films drawn as SVG frames with GPU shader layers,
by [fframes](https://github.com/dmtrKovalenko/fframes) (MIT) on Skia. The studio runs it
from `pipeline/fframes.ts`; see "Two render engines" in the repository README.

```bash
bash ../../scripts/build-fframes.sh
studio-fframes --props props.json --media DIR render -o video.mp4
studio-fframes --props props.json --media DIR --json frame 120,600 -o stills/
studio-fframes --props props.json --media DIR inspect      # missing fonts, clipped text, bad SVG
```

- `src/film.rs`: the props schema and the film (intro, cards, outro over a shader).
- `src/shaders/`: the SkSL shader library. `common.sksl` (uniforms, noise, grain, vignette) is prepended to each.
- `media/`: Inter 24pt Regular and Bold (SIL OFL 1.1, from the Inter project via the fframes examples), compiled into the binary.

fframes is pinned to `=1.2.1-rc.10`. The Shader API arrived in the 1.2.1 release
candidates, so re-check `Shader`, `ShaderUniforms` and the CLI before bumping.
