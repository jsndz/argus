const crypto = require('crypto');

const ADMIN_PATH_PATTERNS = [
  /^\/admin(?:\/|$)/,
  /^\/upload(?:\/|$)/,
  /^\/start-stream$/,
  /^\/stop$/,
  /^\/api\/streams\/start$/,
  /^\/api\/streams\/stop-all$/,
  /^\/api\/streams\/[^/]+\/stop$/,
  /^\/api\/network\/select$/,
  /^\/api\/mediamtx\/restart$/
];

const VIEWER_GATED_PATTERNS = [
  /^\/watch(?:\/|$)/,
  /^\/hls(?:\/|$)/,
  /^\/api\/media\/[^/]+\/(?:stream|download)$/
];

function isLoopbackAddress(remoteAddress = '') {
  return (
    remoteAddress === '127.0.0.1' ||
    remoteAddress === '::1' ||
    remoteAddress === '::ffff:127.0.0.1'
  );
}

function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Create Express middleware enforcing optional Read-Only Viewer Mode
 * (blocking remote access to host/admin mutations) and optional Viewer PIN.
 */
function createSecurityMiddleware({
  readOnlyViewers = process.env.ARGUS_READONLY_VIEWERS === '1',
  viewerPin = process.env.ARGUS_VIEWER_PIN || ''
} = {}) {
  return (req, res, next) => {
    const reqPath = req.path || '/';
    const isLocal = isLoopbackAddress(req.ip || req.socket?.remoteAddress || '');

    if (readOnlyViewers && !isLocal) {
      const isAdminRoute =
        ADMIN_PATH_PATTERNS.some((re) => re.test(reqPath)) ||
        (req.method === 'DELETE' && /^\/api\/media\//.test(reqPath));
      if (isAdminRoute) {
        return res.status(403).json({ error: 'Host-only control: disabled for remote viewers.' });
      }
    }

    if (viewerPin && !isLocal) {
      const isViewerGated = VIEWER_GATED_PATTERNS.some((re) => re.test(reqPath));
      if (isViewerGated) {
        const cookies = parseCookies(req.headers.cookie);
        const supplied =
          (typeof req.query?.pin === 'string' && req.query.pin) ||
          req.headers['x-argus-pin'] ||
          cookies.argus_pin ||
          '';

        if (!timingSafeEqualStr(supplied, viewerPin)) {
          return res.status(401).json({ error: 'Viewer PIN required. Pass ?pin=<PIN> or x-argus-pin header.' });
        }

        if (req.query?.pin && !cookies.argus_pin) {
          res.setHeader('Set-Cookie', `argus_pin=${encodeURIComponent(viewerPin)}; Path=/; SameSite=Lax`);
        }
      }
    }

    next();
  };
}

module.exports = {
  createSecurityMiddleware,
  isLoopbackAddress
};
