// NowOn feed watchdog.
//
// GitHub's scheduler is best effort: it delays scheduled runs at high load and
// drops some outright, which is how the two-hourly refresh stopped firing for
// fourteen hours without a single red run to show for it. This worker scrapes
// nothing. It reads the published feed, and when that feed has gone stale it asks
// GitHub to run the refresh workflow now.
//
// Deploy (see server/README.md):
//   npx wrangler deploy --config server/wrangler.watchdog.toml
//   npx wrangler secret put GITHUB_TOKEN --config server/wrangler.watchdog.toml
//
// Secret: GITHUB_TOKEN    fine-grained PAT on this repo, Actions: read and write.
// Vars:   GITHUB_REPO     "houdax-eng/egypt-tv-guide"
//         GITHUB_WORKFLOW "refresh.yml"
//         FEED_URL        the published feed
//         MAX_AGE_HOURS   how stale the feed may get before we step in (3)
//         MIN_GAP_MINUTES do not dispatch again within this many minutes (60)

const DEFAULT_FEED = 'https://houdax-eng.github.io/egypt-tv-guide/data/schedule.json';

export default {
    async scheduled(event, env, ctx) {
        ctx.waitUntil(watch(env));
    },
};

async function watch(env) {
    const feedUrl = env.FEED_URL || DEFAULT_FEED;
    const repo = env.GITHUB_REPO || 'houdax-eng/egypt-tv-guide';
    const workflow = env.GITHUB_WORKFLOW || 'refresh.yml';
    const maxAgeH = Number(env.MAX_AGE_HOURS ?? 3);
    const minGapMin = Number(env.MIN_GAP_MINUTES ?? 60);

    if (!env.GITHUB_TOKEN) {
        console.log('nowon_watch', 'no GITHUB_TOKEN set, doing nothing');
        return;
    }

    let generatedAt = null;
    try {
        const res = await fetch(feedUrl, { cf: { cacheTtl: 0 } });
        if (res.ok) generatedAt = (await res.json()).generatedAt || null;
        console.log('nowon_watch', 'feed', res.status, generatedAt || '(no generatedAt)');
    } catch (err) {
        console.log('nowon_watch', 'feed unreachable', String(err));
    }

    // An unreadable feed is itself a reason to dispatch.
    const ageH = generatedAt ? (Date.now() - Date.parse(generatedAt)) / 3600000 : Infinity;
    if (Number.isFinite(ageH) && ageH < maxAgeH) {
        console.log('nowon_watch', 'fresh', ageH.toFixed(1) + 'h, nothing to do');
        return;
    }

    // If a run is queued, running, or only just started, this tick has nothing to add.
    try {
        const runs = await gh(env, `/repos/${repo}/actions/workflows/${workflow}/runs?per_page=1`);
        if (runs.ok) {
            const run = ((await runs.json()).workflow_runs || [])[0];
            if (run) {
                const startedMin = (Date.now() - Date.parse(run.created_at)) / 60000;
                if (run.status === 'queued' || run.status === 'in_progress' || startedMin < minGapMin) {
                    console.log('nowon_watch', 'recent run', run.run_number, run.status,
                        Math.round(startedMin) + 'm ago, waiting for it');
                    return;
                }
            }
        }
    } catch (err) {
        console.log('nowon_watch', 'run lookup failed', String(err));
    }

    try {
        const res = await gh(env, `/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
            method: 'POST',
            body: JSON.stringify({ ref: 'main' }),
        });
        console.log('nowon_watch', 'dispatch', res.status,
            res.status === 204 ? 'accepted' : (await res.text()).slice(0, 200));
    } catch (err) {
        console.log('nowon_watch', 'dispatch failed', String(err));
    }
}

function gh(env, path, init = {}) {
    return fetch('https://api.github.com' + path, {
        ...init,
        headers: {
            Authorization: 'Bearer ' + env.GITHUB_TOKEN,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'nowon-feed-watchdog',
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
    });
}
