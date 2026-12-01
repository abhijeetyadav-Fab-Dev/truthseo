import dns from 'dns/promises';
import net from 'net';

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip === '127.0.0.1' || ip.startsWith('127.')) return true;
  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('169.254.')) return true; // AWS/GCP cloud metadata protection
  if (ip.startsWith('0.')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (ip.toLowerCase().startsWith('fc') || ip.toLowerCase().startsWith('fd') || ip.toLowerCase().startsWith('fe80')) return true;
  return false;
}

/**
 * Validates target URLs against SSRF, unsupported schemes, and unauthorized local scanning.
 * Explicitly allows the built-in `/demo-target` testbed on port 4000 so users can inspect live 502/404/SEO fixes safely.
 */
export async function validateSafeTargetUrl(rawUrl, allowPrivatePermission = false) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format. Include http:// or https:// (e.g., https://example.com).');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Only HTTP and HTTPS websites are permitted.`);
  }

  const host = parsed.hostname.toLowerCase();

  // Built-in safe sandbox demo target exception (any loopback port — auto-seed on non-default PORT must work too)
  const isBuiltInDemo =
    (host === '127.0.0.1' || host === 'localhost') &&
    parsed.pathname.startsWith('/demo-target');

  if (isBuiltInDemo) {
    return { valid: true, parsed, isBuiltInDemo: true };
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host) && !allowPrivatePermission) {
      throw new Error('SSRF Protection: Scanning private, loopback, or cloud-metadata IP addresses is blocked.');
    }
    return { valid: true, parsed, isBuiltInDemo: false };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    for (const rec of records) {
      if (isPrivateIp(rec.address) && !allowPrivatePermission) {
        throw new Error(`SSRF Protection: Host "${host}" resolves to internal/private address (${rec.address}). Explicit private-network permission required.`);
      }
    }
  } catch (err) {
    if (err.message.startsWith('SSRF Protection')) throw err;
    // Allow DNS failure to pass through to crawler so crawler records an honest DNS_FAILURE Truth Card!
    return { valid: true, parsed, dnsError: err.code || err.message, isBuiltInDemo: false };
  }

  return { valid: true, parsed, isBuiltInDemo: false };
}

export function parseRobotsTxt(robotsText, userAgent = 'TruthSEOBot') {
  const rules = { disallow: [], allow: [], crawlDelay: 0, sitemaps: [] };
  if (!robotsText) return rules;

  const lines = robotsText.split(/\r?\n/);
  let currentAgents = [];
  let seenNonAgentDirectiveInGroup = false;

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();

    if (key === 'sitemap' && val) {
      rules.sitemaps.push(val);
      continue;
    }

    if (key === 'user-agent') {
      if (seenNonAgentDirectiveInGroup) {
        currentAgents = [];
        seenNonAgentDirectiveInGroup = false;
      }
      currentAgents.push(val.toLowerCase());
      continue;
    }

    seenNonAgentDirectiveInGroup = true;
    const applies = currentAgents.some((ua) => ua === '*' || userAgent.toLowerCase().includes(ua));
    if (!applies) continue;

    if (key === 'disallow' && val) {
      rules.disallow.push(val);
    } else if (key === 'allow' && val) {
      rules.allow.push(val);
    } else if (key === 'crawl-delay') {
      const parsedDelay = parseFloat(val);
      if (!Number.isNaN(parsedDelay) && parsedDelay >= 0) {
        rules.crawlDelay = Math.min(parsedDelay, 5);
      }
    }
  }
  return rules;
}

function matchRobotsPattern(pathnameWithSearch, rawPattern) {
  if (!rawPattern) return false;
  if (rawPattern === '/') return true;
  // Convert Google/RFC 9309 robots wildcard (*) and end-anchor ($) into a safe RegExp
  const hasEndAnchor = rawPattern.endsWith('$');
  const core = hasEndAnchor ? rawPattern.slice(0, -1) : rawPattern;
  const escaped = core.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  const re = new RegExp(`^${escaped}${hasEndAnchor ? '$' : ''}`);
  return re.test(pathnameWithSearch);
}

export function isAllowedByRobots(pathname, rules) {
  if (!rules) return true;
  let matchedAllowLen = -1;
  let matchedDisallowLen = -1;

  for (const a of rules.allow) {
    if (matchRobotsPattern(pathname, a) && a.length > matchedAllowLen) {
      matchedAllowLen = a.length;
    }
  }
  for (const d of rules.disallow) {
    if (matchRobotsPattern(pathname, d) && d.length > matchedDisallowLen) {
      matchedDisallowLen = d.length;
    }
  }

  if (matchedDisallowLen === -1) return true;
  return matchedAllowLen >= matchedDisallowLen;
}
