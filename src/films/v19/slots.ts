import { filmInput, slots } from "../input";
import type { Brand } from "../../brand/BrandMark";
import { V19_DEFAULT_BRAND, V19_DEFAULT_SLOTS } from "./defaults";

/** On-screen copy for this render. */
export const S = slots("v19", V19_DEFAULT_SLOTS);

/** The customer's brand for this render; the original film shows the Company OS logo. */
export const BRAND: Brand = { ...V19_DEFAULT_BRAND, ...((filmInput("v19") as { brand?: Partial<Brand> }).brand ?? {}) };
