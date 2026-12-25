/** A small GitHub REST client: reads only, with a deadline, retries and a request count. */
const API = process.env.GITHUB_API_URL ?? 'https://api.github.com';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function github({ token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN, fetch = globalThis.fetch, wait = sleep, retries = 3 } = {}) {
  const client = { requests: 0, get, bytes, all };

  async function request(route, accept) {
    let last;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt) await wait(1000 * 2 ** attempt);
      client.requests++;
      let response;
      try {
        response = await fetch(`${API}${route}`, {
          signal: AbortSignal.timeout(30_000),
          headers: { accept, 'x-github-api-version': '2022-11-28', 'user-agent': 'cici', ...(token && { authorization: `Bearer ${token}` }) }
        });
      } catch (error) {
        last = new Error(`${error.message} for ${route}`);
        continue;
      }
      if (response.ok) return response;
      last = Object.assign(new Error(`${response.status} for ${route}`), { status: response.status });
      // An exhausted allowance lasts up to an hour, so retrying now only spends time.
      const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
      if (exhausted || (response.status < 500 && ![403, 429].includes(response.status))) break;
    }
    throw last;
  }
  async function get(route) {
    return (await request(route, 'application/vnd.github+json')).json();
  }
  async function bytes(route, limit) {
    const response = await request(route, 'application/vnd.github+json');
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > limit) throw new Error(`${route} is ${body.length} bytes, over the ${limit} limit`);
    return body;
  }
  /** Every item of a paged list, up to `max`. */
  async function all(route, key, max = 2000) {
    const items = [];
    for (let page = 1; items.length < max; page++) {
      const batch = (await get(`${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${page}`))[key] ?? [];
      items.push(...batch);
      if (batch.length < 100) break;
    }
    return items.slice(0, max);
  }
  return client;
}
