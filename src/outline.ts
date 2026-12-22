// The report outline in the language of the report. English is the source and
// the fallback; a language is one file of src/locales, keyed by the English line.
import fr from "./locales/fr.json" with { type: "json" };
import type { Manifest } from "./types.js";

const OUTLINES: Record<string, Record<string, string>> = { fr };

// Words no neighbour shares: "de", "la" and "que" are Spanish too, elisions ("l'", "d'") are Italian.
// Two of these settle it; an elision is not one, nor is "des", which German has.
const FRENCH = /(?<!\p{L})(?:les|une|est|sont|quel(?:le)?s?|combien|comment|pourquoi|quand|pour|dans|avec|qui|où|aux|cette|vous|votre|nos|mes)(?!\p{L})/giu;
const ENGLISH = /(?<!\p{L})(?:the|is|are|was|does|do|did|what|which|how|why|when|where|who|of|for|in|and|or|to|with|from|should|can)(?!\p{L})/giu;

/**
 * The language to outline a report in: the question's, since that is the
 * user's. `--lang` only says where to search, so it decides when the question
 * is too short to tell ("Traou-Meur").
 */
export function outlineLanguage(manifest: Partial<Pick<Manifest, "question" | "lang">>): string {
  const q = manifest.question ?? "";
  const distinct = (re: RegExp): number => new Set(q.toLowerCase().match(re)).size;
  const french = distinct(FRENCH);
  const english = distinct(ENGLISH);
  if (french > Math.max(english, 1)) return "fr";
  if (english) return "en";
  return (manifest.lang ?? "en").slice(0, 2).toLowerCase();
}

/** `template` with its headings in `lang`; the notes to the writer under them stay in English. */
export function localizedOutline(template: string, lang: string): string {
  const table = OUTLINES[lang];
  return table
    ? template
        .split("\n")
        .map((line) => table[line] ?? line)
        .join("\n")
    : template;
}
