# Image codecs (WebAssembly)

Copied from jSquash (https://github.com/jamsinclair/jsquash, Apache-2.0), at the versions pinned in package.json:
`@jsquash/jpeg` 1.6.0 (`codec/dec/mozjpeg_dec.wasm`, `codec/enc/mozjpeg_enc.wasm`), `@jsquash/png` 3.1.1
(`codec/pkg/squoosh_png_bg.wasm`), `@jsquash/webp` 1.5.0 (`codec/dec/webp_dec.wasm`). They are kept here (not read
from node_modules) because a Worker imports WebAssembly as modules bundled at deploy time; `tests/image-looks.test.ts`
fails if they drift from the installed packages. To update: bump the packages, copy the four files again.
