/**
 * A small GitHub REST client: reads only, with a deadline, retries and a request count. An error with `later` set may
 * be gone at another time.
 */
const API = process.env.GITHUB_API_URL ?? 'https://api.github.com';
/** The longest that a request waits because GitHub asks it to. After that, the next collection can try. */
const PATIENCE = 60_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function numberHeader(headers, name) {
  const value = headers.get(name);
  return value && Number.isFinite(Number(value)) ? Number(value) : null;
}

function retryAfter(headers, now) {
  const seconds = numberHeader(headers, 'retry-after');
  if (seconds !== null) return Math.max(0, seconds * 1000);
  const date = Date.parse(headers.get('retry-after'));
  return Number.isFinite(date) ? Math.max(0, date - now) : null;
}

export function github({ token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN, fetch = globalThis.fetch, wait = sleep, retries = 3, now = Date.now } = {}) {
  let budget;
  function setRepositoryBudget(repositories, deadline) {
    budget = { repositories, deadline, firstRequest: client.requests };
  }
  function checkBudget(waitMs = 0) {
    if (!budget) return;
    const at = now(), timedOut = at + waitMs >= budget.deadline;
    const spent = client.requests - budget.firstRequest;
    const rate = client.rateLimit;
    const remaining = rate && (rate.resetAt === null || rate.resetAt > at) ? rate.remaining : Infinity;
    if (timedOut || (spent + 1) * budget.repositories > spent + remaining) {
      const kind = timedOut ? 'time' : 'request';
      throw Object.assign(new Error(`Reached the repository's collection ${kind} budget`), { later: true, budgetReached: true });
    }
  }

  /** @param {(response: Response) => Promise<any>} read gets the body, which can break off like any other part of the answer */
  async function request(route, read) {
    let last, delay = 0;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt) {
        const backoff = Math.max(delay, 1000 * 2 ** attempt);
        checkBudget(backoff);
        await wait(backoff);
      }
      if (client.retryAt > now()) {
        throw Object.assign(new Error(`GitHub rate limited until ${new Date(client.retryAt).toISOString()} for ${route}`), {
          later: true, rateLimited: true, retryAt: client.retryAt
        });
      }
      if (client.retryAt && client.rateLimit?.remaining === 0) client.rateLimit = null;
      checkBudget();
      delay = 0;
      client.requests++;
      const rate = client.rateLimit;
      if (rate && (rate.resetAt === null || rate.resetAt > now())) client.rateLimit = { ...rate, remaining: Math.max(0, rate.remaining - 1) };
      let response;
      try {
        response = await fetch(`${API}${route}`, {
          signal: AbortSignal.timeout(budget ? Math.max(1, Math.min(30_000, budget.deadline - now())) : 30_000),
          headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'cici', ...(token && { authorization: `Bearer ${token}` }) }
        });
        const remaining = numberHeader(response.headers, 'x-ratelimit-remaining');
        const reset = numberHeader(response.headers, 'x-ratelimit-reset');
        const resetAt = reset === null ? null : reset * 1000;
        if (remaining !== null) client.rateLimit = { limit: numberHeader(response.headers, 'x-ratelimit-limit'), remaining, resetAt };
        if (remaining === 0) client.retryAt = Math.max(client.retryAt, resetAt >= now() ? resetAt + 1 : now() + PATIENCE);
        if (response.ok) return await read(response);
      } catch (error) {
        last = Object.assign(new Error(`${error.message} for ${route}`), { later: true });
        continue;
      }
      const { status } = response;
      const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
      const asked = retryAfter(response.headers, now());
      const forbidden = status === 403 && !exhausted && asked === null ? await response.json().catch(() => null) : null;
      const rateLimited = status === 429 || (status === 403 && (exhausted || asked !== null || /rate limit|abuse detection/i.test(forbidden?.message ?? '')));
      if (rateLimited) {
        delay = asked ?? (exhausted ? Math.max(0, client.retryAt - now()) : PATIENCE);
        client.retryAt = Math.max(client.retryAt, now() + delay);
      }
      last = Object.assign(new Error(`${status} for ${route}`), {
        status, later: rateLimited || status >= 500, ...(rateLimited && { rateLimited: true, retryAt: client.retryAt })
      });
      if (exhausted || delay >= PATIENCE || (!rateLimited && status < 500)) break;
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
  const client = { requests: 0, rateLimit: null, retryAt: 0, setRepositoryBudget, get, bytes, all };
  return client;
}
