// Founder-authorized public GitHub reads only. No token, user profile, body, log or write API.
const HOUR = 3600_000, FRESH = 30_000, STALE = 10 * 60_000;
const sha = /^[a-f0-9]{40}$/u;
const login = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\[bot\])?$/u;
const repoPath = '([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9_.-]{1,100})';
const urlPattern = new RegExp('^https://github\\.com/' + repoPath + '/(pull|actions/runs)/([1-9][0-9]{0,14})$', 'u');
const fail = () => { throw new Error('public GitHub response unavailable'); };

export class GitHubWait extends Error {
  constructor(retryAt) { super('public GitHub read deferred'); this.retryAt = retryAt; }
}

export function publicGitHubTarget(url) {
  const match = typeof url === 'string' && urlPattern.exec(url);
  if (!match || ['.', '..'].includes(match[2])) return null;
  return {repo: match[1] + '/' + match[2], kind: match[3] === 'pull' ? 'pr' : 'ci', number: Number(match[4]), url};
}

async function jsonLimited(response) {
  if (!/^(?:application\/json|application\/vnd\.github\+json)(?:;|$)/iu.test(response.headers.get('content-type') ?? '')) fail();
  if (Number(response.headers.get('content-length')) > 1024 * 1024) fail();
  const reader = response.body?.getReader();
  if (!reader) fail();
  const parts = []; let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024 * 1024) fail();
      parts.push(value);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } finally { await reader.cancel().catch(() => {}); }
}

function aggregate(status, checks) {
  const states = status.states;
  const runs = checks.runs;
  if (!status.complete || !checks.complete) return 'unknown';
  if (states.some(state => ['failure','error'].includes(state))
      || runs.some(run => ['failure','timed_out','cancelled','action_required','startup_failure','stale'].includes(run.conclusion))) return 'failure';
  if (states.includes('pending') || runs.some(run => run.status !== 'completed')) return 'pending';
  if (!states.length && !runs.length) return 'unknown';
  if (runs.some(run => ['neutral','skipped'].includes(run.conclusion))) return 'neutral';
  if (states.every(state => state === 'success') && runs.every(run => run.conclusion === 'success')) return 'success';
  return 'unknown';
}

/** All outbound paths are generated here, not taken from redirects, Link headers or API response URLs. */
export function createPublicGitHubReader({fetchImpl = fetch, clock = Date.now} = {}) {
  const cache = new Map(), pending = new Map();
  let windowStart = clock(), sent = 0, blockedUntil = 0, rateStrikes = 0;
  const cachePut = (key, value) => {
    if (!cache.has(key) && cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(key, value);
  };
  const purgeRepo = repo => { for (const key of cache.keys()) if (key === '/repos/' + repo.toLowerCase() || key.startsWith('/repos/' + repo.toLowerCase() + '/')) cache.delete(key); };
  const retry = response => {
    const now = clock(), raw = response.headers.get('retry-after');
    const after = raw && /^\d+$/u.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw ?? '');
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
    return Math.max(now + 60_000 * 2 ** Math.min(rateStrikes++,5), Number.isFinite(after) ? after : 0,
      response.headers.get('x-ratelimit-remaining') === '0' && Number.isFinite(reset) ? reset : 0);
  };
  function withinDeadline(promise, deadline) {
    const remaining = deadline - clock();
    if (remaining <= 0) return Promise.reject(new GitHubWait(clock()+30_000));
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(new GitHubWait(clock()+30_000)),remaining);
      promise.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});
    });
  }
  async function get(repo, suffix, project, options) {
    const path = '/repos/' + repo.toLowerCase() + suffix;
    const prior = cache.get(path), now = clock();
    if (prior && now - prior.at < FRESH) return {...prior, cacheStatus:'fresh-cache'};
    const staleOrWait = until => {
      if (prior && now - prior.at <= STALE) return {...prior, cacheStatus:'stale-cache', retryAt:until};
      throw new GitHubWait(until);
    };
    if (now - windowStart >= HOUR) { windowStart = now; sent = 0; }
    if (now < blockedUntil) return staleOrWait(blockedUntil);
    if (sent >= 60) return staleOrWait(windowStart + HOUR);
    if (options.requests.left <= 0 || now >= options.deadline) return staleOrWait(now + 30_000);
    if (pending.has(path)) return withinDeadline(pending.get(path),options.deadline);
    const operation = (async () => {
      sent++; options.requests.left--;
      const response = await fetchImpl('https://api.github.com' + path, {
        method:'GET', redirect:'error', credentials:'omit',
        headers:{Accept:'application/vnd.github+json','User-Agent':'CareerOn-F14-PublicRead', 'X-GitHub-Api-Version':'2022-11-28'},
        signal:AbortSignal.timeout(Math.max(1, Math.min(1500, options.deadline - clock()))),
      });
      if (response.redirected) fail();
      if (response.status === 403 || response.status === 429) {
        blockedUntil = Math.max(blockedUntil, retry(response));
        await response.body?.cancel().catch(() => {});
        return staleOrWait(blockedUntil);
      }
      if (response.headers.get('x-ratelimit-remaining') === '0') blockedUntil = Math.max(blockedUntil, retry(response));
      if (response.status === 404) {
        if (suffix === '') purgeRepo(repo); else cache.delete(path);
        await response.body?.cancel().catch(() => {}); fail();
      }
      if (response.status !== 200) { await response.body?.cancel().catch(() => {}); fail(); }
      if (response.headers.get('x-ratelimit-remaining') !== '0') rateStrikes = 0;
      const value = project(await jsonLimited(response));
      const result = {value, at:clock(), retryAt:null};
      cachePut(path, result);
      return {...result, cacheStatus:'live'};
    })();
    pending.set(path, operation);
    try { return await operation; } finally { pending.delete(path); }
  }
  async function publicRepo(repo, options) {
    return get(repo, '', value => {
      if (value?.private !== false || value.visibility !== 'public' || value.full_name?.toLowerCase() !== repo.toLowerCase()) {
        purgeRepo(repo); fail();
      }
      return {public:true};
    }, options);
  }
  async function ci(repo, headSha, options) {
    const status = await get(repo, '/commits/' + headSha + '/status?per_page=100', value => {
      if (value?.sha !== headSha || !Array.isArray(value.statuses) || !Number.isSafeInteger(value.total_count) || value.total_count < 0
          || value.statuses.length > 100 || value.statuses.some(item => !['success','failure','error','pending'].includes(item.state))) fail();
      return {states:value.statuses.map(item => item.state), complete:value.total_count === value.statuses.length};
    }, options);
    const checks = await get(repo, '/commits/' + headSha + '/check-runs?per_page=100', value => {
      const statuses = ['queued','in_progress','completed','waiting','requested','pending'];
      const conclusions = ['success','failure','neutral','cancelled','timed_out','action_required','skipped','stale','startup_failure',null];
      if (!Array.isArray(value?.check_runs) || value.check_runs.length > 100 || !Number.isSafeInteger(value.total_count) || value.total_count < 0
          || value.check_runs.some(run => run.head_sha !== headSha || !statuses.includes(run.status) || !conclusions.includes(run.conclusion))) fail();
      return {runs:value.check_runs.map(run => ({status:run.status, conclusion:run.conclusion})), complete:value.total_count === value.check_runs.length};
    }, options);
    return {state:aggregate(status.value, checks.value), complete:status.value.complete && checks.value.complete,
      asOf:new Date(Math.min(status.at, checks.at)).toISOString(),
      cacheStatus:[status, checks].some(result => result.cacheStatus === 'stale-cache') ? 'stale-cache' : 'verified',
      retryAt:Math.max(status.retryAt ?? 0, checks.retryAt ?? 0) || null};
  }
  return {
    stats:() => ({requests:sent, blockedUntil}),
    async read(url, {deadline = clock() + 2300, requests = {left:12}} = {}) {
      const target = publicGitHubTarget(url);
      if (!target) fail();
      const options = {deadline, requests};
      const repoResult = await publicRepo(target.repo, options);
      if (target.kind === 'pr') {
        const pull = await get(target.repo, '/pulls/' + target.number, value => {
          if (value?.number !== target.number || !['open','closed'].includes(value.state) || !sha.test(value.head?.sha ?? '')
              || !login.test(value.user?.login ?? '') || value.base?.repo?.private !== false
              || value.base.repo.full_name?.toLowerCase() !== target.repo.toLowerCase()
              || publicGitHubTarget(value.html_url)?.url.toLowerCase() !== target.url.toLowerCase()
              || typeof value.merged !== 'boolean' || (value.merged && value.state !== 'closed')) fail();
          return {headSha:value.head.sha, state:value.merged ? 'merged' : value.state, authorRef:'gh:' + value.user.login};
        }, options);
        let checks;
        try { checks = await ci(target.repo, pull.value.headSha, options); }
        catch (error) {
          checks = error instanceof GitHubWait
            ? {state:'waiting',complete:false,retryAt:error.retryAt,asOf:null,cacheStatus:'waiting'}
            : {state:'unknown',complete:false,retryAt:null,asOf:null,cacheStatus:'unavailable'};
        }
        return {...pull.value, ci:checks, asOf:new Date(Math.min(repoResult.at, pull.at)).toISOString(),
          cacheStatus:[repoResult,pull].some(result => result.cacheStatus === 'stale-cache') ? 'stale-cache' : pull.cacheStatus,
          retryAt:Math.max(repoResult.retryAt ?? 0, pull.retryAt ?? 0, checks.retryAt ?? 0) || null};
      }
      const run = await get(target.repo, '/actions/runs/' + target.number, value => {
        if (value?.id !== target.number || !sha.test(value.head_sha ?? '') || value.repository?.private !== false
            || value.repository.full_name?.toLowerCase() !== target.repo.toLowerCase()
            || publicGitHubTarget(value.html_url)?.url.toLowerCase() !== target.url.toLowerCase()
            || !['queued','in_progress','completed','waiting','requested','pending'].includes(value.status)
            || !['success','failure','neutral','cancelled','timed_out','action_required','skipped','stale','startup_failure',null].includes(value.conclusion)) fail();
        return {headSha:value.head_sha,status:value.status,conclusion:value.conclusion};
      }, options);
      return {...run.value, asOf:new Date(Math.min(repoResult.at,run.at)).toISOString(),
        cacheStatus:[repoResult,run].some(result => result.cacheStatus === 'stale-cache') ? 'stale-cache' : run.cacheStatus,
        retryAt:Math.max(repoResult.retryAt ?? 0,run.retryAt ?? 0) || null};
    },
  };
}

// One public IP quota guard/cache shared by all configured server instances in this process.
const productionReader = createPublicGitHubReader();
export function configuredPublicGitHub(env) {
  return env.CAREERON_V1_DEVLOG_GITHUB_PUBLIC === 'true' ? productionReader : null;
}
