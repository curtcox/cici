/**
 * A small GitHub REST client: reads only, with a deadline, retries and a request count. An error with `later` set may
 * be gone at another time.
 */
const API = process.env.GITHUB_API_URL ?? 'https://api.github.com';
/** The longest that a request waits because GitHub asks it to. After that, the next collection can try. */
const PATIENCE = 60_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function github({ token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN, fetch = globalThis.fetch, wait = sleep, retries = 3 } = {}) {
  /** @param {(response: Response) => Promise<any>} read gets the body, which can break off like any other part of the answer */
  async function request(route, read) {
    let last, asked = 0;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt) await wait(Math.max(asked, 1000 * 2 ** attempt));
      asked = 0;
      client.requests++;
      let response;
      try {
        response = await fetch(`${API}${route}`, {
          signal: AbortSignal.timeout(30_000),
          headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'cici', ...(token && { authorization: `Bearer ${token}` }) }
        });
        if (response.ok) return await read(response);
      } catch (error) {
        last = Object.assign(new Error(`${error.message} for ${route}`), { later: true });
        continue;
      }
      const { status } = response, exhausted = response.headers.get('x-ratelimit-remaining') === '0';
      // Too many requests at once is a 403 as well, and only this header tells it from one that will never be allowed.
      asked = 1000 * (Number(response.headers.get('retry-after')) || 0);
      last = Object.assign(new Error(`${status} for ${route}`), { status, later: exhausted || asked > 0 || status >= 500 || status === 429 });
      // An exhausted allowance lasts up to an hour, so retrying now only spends time.
      if (exhausted || asked > PATIENCE || (status < 500 && ![403, 429].includes(status))) break;
    }
    throw last;
  }
  const get = route => request(route, response => response.json());
  async function bytes(route, limit) {
    const body = await request(route, async response => Buffer.from(await response.arrayBuffer()));
    if (body.length > limit) throw new Error(`${route} is ${body.length} bytes, over the ${limit} limit`);
    return body;
  }
  /** Every item of a paged list, up to `max`. */
  async function all(route, key, max = 2000) {
    const items = [];
    for (let page = 1; items.length < max; page++) {
      const batch = await request(`${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${page}`, async response => {
        const body = await response.json();
        if (!Array.isArray(body?.[key])) throw new Error(`Expected a ${key} list`);
        return body[key];
      });
      items.push(...batch);
      if (batch.length < 100) break;
    }
    return items.slice(0, max);
  }
  const client = { requests: 0, get, bytes, all };
  return client;
}
