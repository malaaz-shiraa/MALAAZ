// Enumeration guard for short (version 3) tracking codes. A per-IP rate
// limit alone does not protect a ~20-bit code against many addresses, so
// failed short-code lookups are also capped GLOBALLY: once the budget is
// spent in the window, short-code lookups pause for everyone until the
// cooldown ends (long codes are unaffected). Each client also has a small
// budget of its own. In-memory, per API process.
//
// With the defaults an attacker gets at most ~30 wrong guesses per 10
// minutes in total, ~4,300 per day: with 1,000 active short codes that is
// about 4 expected hits a day — which is why short codes are a demo
// setting and the production recommendation is a longer code.
export function createTrackingLookupGuard({
  globalFailures = 30,
  clientFailures = 5,
  windowMs = 10 * 60_000,
  cooldownMs = 10 * 60_000,
  now = () => Date.now(),
} = {}) {
  let failures = [];
  let blockedUntil = 0;
  const perClient = new Map();

  const prune = (time) => {
    failures = failures.filter((at) => at > time - windowMs);
    for (const [client, list] of perClient) {
      const kept = list.filter((at) => at > time - windowMs);
      if (kept.length) perClient.set(client, kept);
      else perClient.delete(client);
    }
  };

  return {
    // Returns seconds to wait, or 0 when a short-code lookup may proceed.
    check(client) {
      const time = now();
      prune(time);
      if (time < blockedUntil) return Math.ceil((blockedUntil - time) / 1000);
      if ((perClient.get(client)?.length ?? 0) >= clientFailures)
        return Math.ceil(windowMs / 1000);
      return 0;
    },
    recordFailure(client) {
      const time = now();
      failures.push(time);
      perClient.set(client, [...(perClient.get(client) ?? []), time]);
      if (failures.length >= globalFailures) blockedUntil = time + cooldownMs;
    },
  };
}
