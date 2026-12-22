// What a network canary that found nothing means, decided from what the run
// itself recorded (`manifest.unanswered`, src/backends/registry.ts):
//
//   drift    the upstream answered, twice, and this repo read nothing from it,
//            or answered in another shape, or with "gone" (404, 410): somebody
//            here has to look
//   silent   it refused, throttled or never answered: nothing was learned
//
// Reporting both as a table cell under a green tick is how four backends stayed
// dead for six weekly runs. So drift is red at once, silence is red once it has
// lasted, and both are printed every time.

/** Consecutive silent runs before a source is a finding. The schedule is weekly. */
export const PATIENCE = 3;

const OTHER_SHAPE = /not return JSON|not its JSON|other than its JSON|markup changed|\b(?:status|HTTP) (?:404|410)\b/i;

/** The verdict on one case: `manifest` is the run's own, undefined when `gather` left none. */
export function judge(sourceCount, manifest) {
  if (sourceCount > 0) return { verdict: "ok" };
  if (!manifest) return { verdict: "drift", why: "gather crashed before writing a manifest" };
  const unanswered = manifest.unanswered ?? [];
  const reshaped = unanswered.find((u) => OTHER_SHAPE.test(u.why));
  if (reshaped) return { verdict: "drift", why: reshaped.why };
  if (unanswered.length) return { verdict: "silent", why: unanswered.map((u) => u.why).join(" ") };
  return { verdict: "drift", why: "it answered, and no result was read from it" };
}

/**
 * Fold this run's `[{ id, verdict, why, mayBlock }]` into the previous state.
 *
 * `mayBlock` marks an upstream that turns away a datacenter address by policy
 * (scraped engines, shared public keys). Its silence from CI is the normal case
 * and never turns the run red; its drift still does.
 */
export function fold(previous, results) {
  const before = previous?.missed ?? {};
  const missed = {};
  const findings = [];
  for (const { id, verdict, why, mayBlock } of results) {
    missed[id] = verdict === "silent" ? (before[id] ?? 0) + 1 : 0;
    if (verdict === "drift") findings.push(`${id}: ${why}`);
    else if (missed[id] >= PATIENCE && !mayBlock) findings.push(`${id}: no answer for ${missed[id]} runs in a row — ${why}`);
  }
  return { missed, findings, red: findings.length > 0 };
}
