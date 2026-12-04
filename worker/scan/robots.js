// robots.txt parsing and matching, following Google's documented behavior
// (developers.google.com/search/docs/crawling-indexing/robots/robots_txt):
// - only the first 500 KiB is read
// - a crawler obeys the group for its own product token if one exists (all groups with that
//   token are merged), otherwise the * group; the two are never combined
// - the longest matching rule wins; on a tie the least restrictive (allow) wins
// - * matches any run of characters and $ anchors the end of the path

export const ROBOTS_MAX_BYTES = 500 * 1024;

export function parseRobots(text) {
  const groups = []; // { agents: [], rules: [{ allow, path }] }
  let recognized = 0; // lines with a directive we understand (used to detect malformed files)
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text).slice(0, ROBOTS_MAX_BYTES).split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (['user-agent', 'allow', 'disallow', 'sitemap', 'crawl-delay', 'host', 'clean-param'].includes(key)) recognized++;
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase().split('/')[0].trim());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap') { if (value) sitemaps.push(value); continue; }
    if (!current) continue;
    if (key === 'allow' || key === 'disallow') {
      if (!value) continue; // "Disallow:" with no path allows everything
      current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  return { groups, sitemaps, recognized };
}

// Keep only the groups that matter for the crawlers we report on, so a scan's saved state stays small.
export function compactRobots(parsed, tokens) {
  const wanted = new Set(['*', ...tokens.map((t) => t.toLowerCase())]);
  return {
    groups: parsed.groups
      .filter((g) => g.agents.some((a) => wanted.has(a)))
      .map((g) => ({ agents: g.agents.filter((a) => wanted.has(a)), rules: g.rules.slice(0, 400) })),
    sitemaps: parsed.sitemaps.slice(0, 10),
  };
}

export function rulesFor(robots, token) {
  const t = token.toLowerCase();
  const own = robots.groups.filter((g) => g.agents.includes(t));
  const picked = own.length ? own : robots.groups.filter((g) => g.agents.includes('*'));
  return { rules: picked.flatMap((g) => g.rules), specific: own.length > 0, hasGroup: picked.length > 0 };
}

function patternToRegex(pattern) {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

const normalizePath = (p) => {
  try { return decodeURI(p); } catch { return p; }
};

// Returns { allowed, rule } for a path (with query string) under a crawler's rules.
export function isAllowed(robots, token, pathWithQuery) {
  if (!robots) return { allowed: true, rule: null };
  const { rules } = rulesFor(robots, token);
  const path = normalizePath(pathWithQuery || '/');
  let best = null;
  for (const rule of rules) {
    const rulePath = normalizePath(rule.path);
    if (!patternToRegex(rulePath).test(path)) continue;
    const len = rulePath.length;
    if (!best || len > best.len || (len === best.len && rule.allow && !best.rule.allow)) best = { len, rule };
  }
  return { allowed: best ? best.rule.allow : true, rule: best ? `${best.rule.allow ? 'Allow' : 'Disallow'}: ${best.rule.path}` : null };
}
