import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { brand, configure, ensureComposeMaterialized, stackControl } from "../src/engine.js";

describe("shared Docker stack location", () => {
  it("resolves the same bind source across brands with distinct page caches", () => {
    const root = mkdtempSync(join(tmpdir(), "shared-stack-"));
    const original = { ...brand() };
    try {
      vi.stubEnv("ULTRA_STACK_CACHE_DIR", join(root, "shared"));
      const mounts: string[] = [];
      for (const name of ["first", "second"]) {
        configure({ name, envPrefix: name.toUpperCase(), cli: name });
        vi.stubEnv(name.toUpperCase() + "_CACHE_DIR", join(root, name));
        const file = ensureComposeMaterialized();
        // The SearXNG settings are bound from a path relative to the compose
        // file, so the shared compose directory is what decides where they live.
        // The mount is read-only: the container never writes its settings back.
        const bind = /^\s*-\s*(\.\/[^:\s]+):\/etc\/searxng(?::(\w+))?\s*$/m.exec(readFileSync(file, "utf8"));
        expect(bind).not.toBeNull();
        expect(bind![2]).toBe("ro");
        mounts.push(resolve(dirname(file), bind![1]!));
        expect(process.env[name.toUpperCase() + "_CACHE_DIR"]).toBe(join(root, name));
      }
      expect(mounts[0]).toBe(mounts[1]);
      expect(mounts[0]).toBe(join(root, "shared/compose/docker/searxng"));
    } finally {
      configure(original);
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("restores the per-tool cache even when the Docker runner throws", () => {
    const root = mkdtempSync(join(tmpdir(), "shared-stack-"));
    const key = brand().envPrefix + "_CACHE_DIR";
    try {
      vi.stubEnv(key, join(root, "pages"));
      vi.stubEnv("ULTRA_STACK_CACHE_DIR", join(root, "shared"));
      expect(() =>
        stackControl("searxng", "up", {
          has: () => true,
          run: (_cmd, args) => {
            // Let the daemon probe (`docker info`) through; fail on the compose call.
            if (args[0] === "info") return { ok: true, stdout: "27.0.0", stderr: "" };
            expect(args).toContain(join(root, "shared/compose/docker-compose.yml"));
            throw new Error("runner failed");
          },
        }),
      ).toThrow("runner failed");
      expect(process.env[key]).toBe(join(root, "pages"));
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
