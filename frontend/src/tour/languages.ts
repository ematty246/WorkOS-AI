import type { Lang, LanguagePack } from "./tourTypes";
import en from "./languages/en.json";

/** Supported narration languages and the Edge TTS voices used to pre-generate them. */
export const LANGUAGES: { code: Lang; native: string; english: string; voice: string }[] = [
  { code: "en", native: "English", english: "English", voice: "en-IN-NeerjaNeural" },
  { code: "ta", native: "தமிழ்", english: "Tamil", voice: "ta-IN-PallaviNeural" },
  { code: "hi", native: "हिन्दी", english: "Hindi", voice: "hi-IN-SwaraNeural" },
  { code: "te", native: "తెలుగు", english: "Telugu", voice: "te-IN-ShrutiNeural" },
  { code: "ml", native: "മലയാളം", english: "Malayalam", voice: "ml-IN-SobhanaNeural" },
  { code: "kn", native: "ಕನ್ನಡ", english: "Kannada", voice: "kn-IN-SapnaNeural" },
];

export const SPEEDS = [0.8, 1, 1.15, 1.3];

/** English is bundled as the fallback; other languages load on demand. */
const loaders = import.meta.glob<LanguagePack>("./languages/*.json", { import: "default" });
const cache: Partial<Record<Lang, LanguagePack>> = { en: en as LanguagePack };

export async function loadLanguage(lang: Lang): Promise<LanguagePack> {
  const hit = cache[lang];
  if (hit) return hit;
  const load = loaders[`./languages/${lang}.json`];
  if (!load) return cache.en!;
  const pack = await load();
  cache[lang] = pack;
  return pack;
}

export function englishPack(): LanguagePack {
  return cache.en!;
}

/** Translate a UI string with English and then the key itself as fallbacks. */
export function ui(pack: LanguagePack | null, key: string, vars?: Record<string, string | number>) {
  let text = pack?.ui[key] ?? cache.en!.ui[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll("{" + k + "}", String(v));
  return text;
}

export function narration(pack: LanguagePack | null, key: string) {
  return pack?.steps[key] ?? cache.en!.steps[key] ?? { title: key, narration: "" };
}
