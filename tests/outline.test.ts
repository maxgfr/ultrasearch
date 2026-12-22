import { describe, expect, it } from "vitest";
import fr from "../src/locales/fr.json" with { type: "json" };
import { reportAppendixMask } from "../src/claims.js";
import { renderDossierMarkdown } from "../src/dossier.js";
import { listModes } from "../src/modes/registry.js";
import { outlineLanguage } from "../src/outline.js";
import { EXTRA_TEMPLATES, hasOpenQuestions, templateFor } from "../src/templates.js";
import type { Manifest } from "../src/types.js";

const VAT = "Quels sont les seuils de TVA pour un micro-entrepreneur en 2026 ?";

describe("the report outline", () => {
  it("is in the language of the question, English by default", () => {
    expect(templateFor({ mode: "topic", question: VAT, lang: "en" })).toContain("## Fonctionnement et notions clés");
    expect(templateFor({ mode: "topic", question: "What is rate limiting?", lang: "fr" })).toContain("## What it is");
    expect(templateFor({ mode: "topic", question: "Traou-Meur", lang: "fr" })).toContain("## De quoi il s'agit");
    expect(templateFor({ mode: "topic", question: "Wie hoch ist die KfW-Förderung des Bundes?", lang: "de" })).toContain("## What it is");
    expect(templateFor({ mode: "topic" })).toContain("## What it is");
  });

  it("does not take another Romance or Germanic language for French", () => {
    for (const [question, lang] of [
      ["¿Cuál es el precio de la vivienda que se vende en la ciudad?", "es"],
      ["Qual è l'età d'oro della pittura e la sua fine?", "it"],
      ["¿Cuánto nos cuesta al mes la luz?", "es"],
      ["¿Cuánto les pagan al mes a los enfermeros?", "es"],
      ["Quanto custa por mes a internet para nos?", "pt"],
      ["Was kostet die Reparatur des Daches und wer zahlt?", "de"],
    ] as const)
      expect(outlineLanguage({ question, lang }), question).not.toBe("fr");
  });

  it("has a French line for every heading of every template", () => {
    const templates = [...listModes().map((m) => m.template), ...Object.values(EXTRA_TEMPLATES).map((t) => t.template)];
    const headings = templates.flatMap((t) => t.split("\n").filter((l) => l.startsWith("#")));
    expect(headings.length).toBeGreaterThan(50);
    expect(headings.filter((h) => !(h in fr))).toEqual([]);
    for (const [en, line] of Object.entries(fr)) expect(/^#*/.exec(line)![0], en).toBe(/^#*/.exec(en)![0]);
  });

  it("keeps the French names `check` looks for", () => {
    expect(hasOpenQuestions(fr["## Open questions"])).toBe(true);
    expect(hasOpenQuestions(fr["## Gaps & open questions"])).toBe(true);
    expect(reportAppendixMask([fr["## References (see refs.bib)"], "- refs.bib"])).toEqual([true, true]);
    const manifest = {
      mode: "topic",
      depth: "standard",
      lang: "en",
      question: VAT,
      backendsUsed: [],
      extras: [],
      notes: [],
      tiers: [],
      timings: {},
    } as unknown as Manifest;
    expect(renderDossierMarkdown([], manifest, templateFor(manifest))).toContain("Questions ouvertes / contradictions");
  });
});
