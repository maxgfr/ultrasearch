import { describe, expect, it } from "vitest";
import { BOOL_FLAGS, COMMANDS, HELP, VALUE_FLAGS } from "../src/cli.js";
import { COMMAND_FLAGS, helpFor } from "../src/command-help.js";
import { helpCoversFlag } from "../scripts/drift-rules.mjs";

describe("ultrasearch <command> --help", () => {
  it("describes every command, with its usage and each of its flags", () => {
    expect(Object.keys(COMMAND_FLAGS).sort()).toEqual([...COMMANDS].sort());
    for (const c of COMMANDS) {
      const text = helpFor(HELP, c);
      expect(text, c).toMatch(/^Usage:\n {2}ultrasearch /);
      expect(text, c).toMatch(/\nWhat it does:\n/);
      for (const f of COMMAND_FLAGS[c]!) expect(helpCoversFlag(text, f), `${c} --${f}`).toBe(true);
    }
  });

  it("leaves no flag of the CLI out, and lists each flag its usage line shows", () => {
    const listed = new Set(Object.values(COMMAND_FLAGS).flat());
    // `question` is the long form of --q, on the same line.
    expect([...VALUE_FLAGS, ...BOOL_FLAGS].filter((f) => !listed.has(f) && f !== "question")).toEqual([]);
    for (const c of COMMANDS) {
      const usage = helpFor(HELP, c).split("\nWhat it does:")[0]!;
      for (const [, f] of usage.matchAll(/--([a-z-]+)/g)) expect(COMMAND_FLAGS[c], `${c} --${f}`).toContain(f);
    }
  });

  it("is a fraction of the full help, which it falls back to without a command", () => {
    expect(helpFor(HELP, "check").length).toBeLessThan(HELP.length / 5);
    expect(helpFor(HELP, "check")).not.toContain("--web-results");
    expect(helpFor(HELP, undefined)).toBe(HELP);
  });
});
