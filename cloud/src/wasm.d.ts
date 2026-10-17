// WebAssembly files imported as compiled modules (wrangler's default rule for **/*.wasm; the test build keeps them
// external and Miniflare loads them the same way).
declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
