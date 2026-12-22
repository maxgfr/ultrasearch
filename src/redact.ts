// What a URL must not carry out of this tool: the credential in its query.
//
// A page is often handed over by the link a person was given: a signed download,
// `?access_token=…`, a session id. The read needs the link as it came; the
// dossier, the reports and everything printed are shared, so they get the link
// without the secret. The parameter is REMOVED, not masked, and every other byte
// of the URL stays as it was: an ordinary link still opens, and the citation
// still names the page it was read from.

import type { RawSource, Source } from "./types.js";

/** Always a secret, whatever the value looks like. Compared without case, `-`, `_` or `.`. */
const SECRET_NAMES = new Set([
  "pwd",
  "pass",
  "passwd",
  "passphrase",
  "secret",
  "jwt",
  "bearer",
  "authorization",
  "sig",
  "hmac",
  "otp",
  "phpsessid",
  "privatekey",
  "secretkey",
  "subscriptionkey",
  "ocpapimsubscriptionkey",
  "awsaccesskeyid",
  "googleaccessid",
  "keypairid",
  "xamzcredential",
  "xgoogcredential",
]);
const SECRET_ENDINGS = /(?:token|secret|password|apikey|accesskey|signature|sessionid|sessid)$/;
// Where the next page of a listing starts: no credential, and the link needs it.
const PAGING_TOKEN = /(?:page|continuation|cursor|sync|resume|resumption|next|xsec)token$/;
/** A secret only when the value looks like one: `?key=AIza…` is, `?key=chapter-2` is not. */
const MAYBE_NAMES = new Set(["key", "code", "auth", "session", "sid", "ticket", "policy", "credential", "credentials"]);
const EMAIL_NAMES = new Set(["email", "mail", "useremail", "emailaddress", "login", "user", "username"]);

/** What a manual prints where the reader's own key goes. */
const PLACEHOLDER =
  /^(?:<.*>|\{.*\}|\[.*\]|\$\{?\w+\}?|%\w+%|x{3,}|\*{3,}|\.{3,}|…|(?:your|my|insert|enter|replace)[-_a-z]*|demo(?:[-_]?key)?|example|redacted)$/i;

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
};

/** Long, mixed and unbroken, or of a known make: what a generated key looks like and a word or a slug does not. */
function looksGenerated(value: string): boolean {
  if (/^0x[0-9a-f]+$/i.test(value)) return false; // a public chain address
  if (value.length >= 16 && /^(?:eyJ|AIza|sk-|pk-|gh[pousr]_|github_pat_|xox[abprs]-|AKIA|ASIA|ya29\.)/.test(value)) return true;
  if (/\/|\.[a-z]{2,4}$/i.test(value)) return false; // the path of a stored file
  const run = value.split(/[^A-Za-z0-9]+/).reduce((longest, part) => (part.length > longest.length ? part : longest), "");
  return run.length >= 20 && /\d/.test(run) && /[A-Za-z]/.test(run);
}

function isSecret(rawName: string, rawValue: string): boolean {
  const value = decode(rawValue).trim();
  if (!value || PLACEHOLDER.test(value)) return false;
  const name = decode(rawName)
    .toLowerCase()
    .replace(/[-_.\s[\]]/g, "");
  if (EMAIL_NAMES.has(name)) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (MAYBE_NAMES.has(name)) return looksGenerated(value);
  if (SECRET_NAMES.has(name)) return true;
  if (!SECRET_ENDINGS.test(name) || PAGING_TOKEN.test(name)) return false;
  // `?token=ETH`, `?token=0x…`, `?token=2`: a coin or a counter, not a credential.
  return name !== "token" || !/^(?:[A-Za-z]{1,12}|\d{1,6}|0x[0-9a-f]+)$/i.test(value);
}

/** `a=1&token=…&b=2` without its secrets, which are pushed on `found`. */
function cleanPairs(pairs: string, found: string[]): string {
  const kept: string[] = [];
  for (const part of pairs.split("&")) {
    const at = part.indexOf("=");
    if (at < 1) {
      kept.push(part);
      continue;
    }
    const [name, value] = [part.slice(0, at), part.slice(at + 1)];
    if (isSecret(name, value)) {
      found.push(value);
      continue;
    }
    // A redirect carries the whole address of its target, token included.
    const inner = decode(value);
    const cleaned = /^https?:\/\//i.test(inner) ? clean(inner, found) : inner;
    kept.push(cleaned === inner ? part : `${name}=${encodeURIComponent(cleaned)}`);
  }
  return kept.join("&");
}

function clean(url: string, found: string[]): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/is.exec(url);
  if (!m) return url;
  const [, scheme = "", authority = "", path = "", query = "", fragment = ""] = m;
  let host = authority;
  // `https://user:password@host/`: a name alone may be the address itself (ssh), a password never is.
  const userinfo = scheme ? /^([^@]*):([^@]*)@/.exec(authority) : null;
  if (userinfo) {
    if (userinfo[2]) found.push(userinfo[2]);
    host = authority.slice(userinfo[0].length);
  }
  const cleanPath = path.replace(/;(?:jsessionid|phpsessid)=([^;/]*)/gi, (_, id: string) => {
    if (id) found.push(id);
    return "";
  });
  const q = query && cleanPairs(query.slice(1), found);
  // `#access_token=…`, and the `#/page?access_token=…` of a single-page app.
  const route = fragment.slice(1, fragment.indexOf("?") + 1);
  const f = fragment.includes("=") ? `${route}${cleanPairs(fragment.slice(1 + route.length), found)}` : fragment.slice(1);
  const cleanQuery = query === "" || (q === "" && query !== "?") ? "" : `?${q}`;
  const cleanFragment = fragment === "" || (f === "" && fragment !== "#") ? "" : `#${f}`;
  return `${scheme}${host}${cleanPath}${cleanQuery}${cleanFragment}`;
}

/** The URL without the credentials it carries; the very same string when it carries none. */
export function redactUrl(url: string): string {
  return typeof url === "string" ? clean(url, []) : url;
}

/** The secret values a URL carries, as written and decoded: what must not come back in the text of its page. */
export function urlSecrets(url: string | undefined): string[] {
  if (typeof url !== "string") return [];
  const found: string[] = [];
  clean(url, found);
  return [...new Set(found.flatMap((v) => [v, decode(v)]))].filter((v) => v.length >= 6).sort((a, b) => b.length - a.length);
}

/** Every URL of a text, without its credentials. For what the tool itself writes: notes, errors, reports. */
export function redactText(text: string): string {
  return text.replace(/\bhttps?:\/\/[^\s"'<>`\\]+/gi, (match) => {
    // The bracket or full stop after a URL belongs to the sentence.
    const end = /[)\]}.,;:!?*]*$/.exec(match)![0];
    return redactUrl(match.slice(0, match.length - end.length)) + end;
  });
}

/** Drop these exact values from a text: a page that prints the link it was opened with. */
export function withoutSecrets(text: string, secrets: readonly string[]): string {
  return secrets.reduce((out, secret) => out.split(secret).join("[redacted]"), text);
}

/** `redactText` over every string of a JSON value, in a copy; the value itself when nothing changed. */
export function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redactText(value) as T;
  if (Array.isArray(value)) {
    const next = value.map((v) => redactDeep(v));
    return (next.some((v, i) => v !== value[i]) ? next : value) as T;
  }
  if (value && typeof value === "object") {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      next[k] = redactDeep(v);
      if (next[k] !== v) changed = true;
    }
    return (changed ? next : value) as T;
  }
  return value;
}

/** A page as it may be kept: its addresses without their credentials, and those values nowhere in its own words. */
export function redactRaw(rs: RawSource): RawSource {
  const addresses = [rs.url, ...Object.values(rs.meta ?? {}).flat()].filter((v): v is string => typeof v === "string" && /^https?:\/\//i.test(v));
  const secrets = [...new Set(addresses.flatMap(urlSecrets))];
  if (!secrets.length) return rs;
  return {
    ...rs,
    url: redactUrl(rs.url),
    title: withoutSecrets(redactText(rs.title), secrets),
    ...(rs.snippet === undefined ? {} : { snippet: withoutSecrets(rs.snippet, secrets) }),
    ...(rs.text === undefined ? {} : { text: withoutSecrets(rs.text, secrets) }),
    ...(rs.meta ? { meta: redactDeep(rs.meta) } : {}),
  };
}

/** The same for a source already on file, which an earlier version may have stored with its credential. */
export function redactSource(s: Source): Source {
  if (!s || typeof s !== "object") return s;
  const url = redactUrl(s.url);
  const meta = redactDeep(s.meta);
  if (url === s.url && meta === s.meta) return s;
  const secrets = urlSecrets(s.url);
  return {
    ...s,
    url,
    canonicalUrl: redactUrl(s.canonicalUrl),
    title: withoutSecrets(redactText(s.title ?? ""), secrets),
    snippet: withoutSecrets(s.snippet ?? "", secrets),
    ...(meta ? { meta } : {}),
  };
}

/** Run `fn` with everything it prints passed through `redactText`: a URL is echoed in many places, errors included. */
export async function withRedactedOutput<T>(fn: () => Promise<T>): Promise<T> {
  const streams = [process.stdout, process.stderr];
  const own = streams.map((s) => s.write);
  streams.forEach((s, i) => {
    const write = own[i]!;
    s.write = ((chunk: string | Uint8Array, ...rest: unknown[]) =>
      (write as (...a: unknown[]) => boolean).call(s, typeof chunk === "string" ? redactText(chunk) : chunk, ...rest)) as typeof s.write;
  });
  try {
    return await fn();
  } finally {
    streams.forEach((s, i) => {
      s.write = own[i]!;
    });
  }
}
