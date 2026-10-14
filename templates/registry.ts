// Every sellable template, by id: each templates/<id>.ts that exports `template`.
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TemplateSpec } from "./types.ts";

const dir = path.dirname(fileURLToPath(import.meta.url));
const NOT_TEMPLATES = new Set(["types.ts", "common.ts", "registry.ts"]);
const specs: TemplateSpec<any>[] = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts") && !NOT_TEMPLATES.has(f)).sort()) {
  const mod = (await import(path.join(dir, file))) as { template?: TemplateSpec<any> };
  if (!mod.template) throw new Error(`templates/${file} must export \`template\``);
  if (mod.template.id !== file.replace(/\.ts$/, "")) throw new Error(`templates/${file} exports id "${mod.template.id}"; the file name must match`);
  specs.push(mod.template);
}

export const TEMPLATES: Record<string, TemplateSpec<any>> = Object.fromEntries(specs.map((spec) => [spec.id, spec]));
