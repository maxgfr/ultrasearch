// The opt-in on-disk fetch cache — public surface.
//
// The implementation now lives in the vendored webindex engine
// (github.com/maxgfr/webindex). The cache directory is namespaced by brand, so
// the three skills sharing this engine never serve each other's pages.

import { cachedFetchAndExtract } from "./engine.js";
import { urlSecrets, withoutSecrets } from "./redact.js";

export { cachePath } from "./engine.js";

/**
 * The read every command goes through. A link that carries a credential is read
 * live and never stored: the cache is a file on disk that names the link and
 * holds a page only its bearer may see. Nor does the credential come back in
 * the text of a page that prints its own address.
 */
async function readPage(...[url, opts, enabled, ttlMs]: Parameters<typeof cachedFetchAndExtract>): ReturnType<typeof cachedFetchAndExtract> {
  const secrets = urlSecrets(url);
  if (!secrets.length) return cachedFetchAndExtract(url, opts, enabled, ttlMs);
  const res = await cachedFetchAndExtract(url, opts, false);
  return {
    ...res,
    ...(res.text ? { text: withoutSecrets(res.text, secrets) } : {}),
    ...(res.title ? { title: withoutSecrets(res.title, secrets) } : {}),
  };
}

export { readPage as cachedFetchAndExtract };
