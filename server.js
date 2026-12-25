// Entry point: start the HTTP server and send each request to its handler.
// The handlers live in server/routes/, one file per feature (see README.md).
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const https = require('https');
const { config, PORT } = require('./server/config');
const { sendJson } = require('./server/http');
const { getSession } = require('./server/session');
const { getPerms, permFor } = require('./server/permissions');
const { serveConfigJs, serveStatic } = require('./server/static');
const { handleLogin, handleLogout, handleMe } = require('./server/routes/auth');
const { handlePermissions } = require('./server/routes/permissions');
const { handleUiSettings } = require('./server/routes/ui-settings');
const { handleOqcExcel, handleOqcPdf, handleRecordExport } = require('./server/routes/excel');
const { handleUsers, handleUserName } = require('./server/routes/users');
const { handleSpec } = require('./server/routes/spec');
const { handleOqcRecords, handleOqcSpec, handleOqcLabel } = require('./server/routes/oqc');
const { handleSampling, handleSamplingLookup } = require('./server/routes/sampling');

const CA_FILE = '/MCA-QC-Certificate.crt';

async function handle(req, res) {
  const urlPath = req.url.split('?')[0];

  if (urlPath === '/config.js') return serveConfigJs(res);
  // The company certificate (make-cert.bat): installed once on each device so the https address never warns (cert.html)
  if (urlPath === CA_FILE) {
    try {
      const ca = fs.readFileSync(path.join(__dirname, 'certs', 'qc-ca.crt'));
      res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': `attachment; filename="${CA_FILE.slice(1)}"`, 'Cache-Control': 'no-store' });
      return res.end(ca);
    } catch { res.writeHead(404); return res.end('Not found'); }
  }

  // API
  if (urlPath === '/api/login' && req.method === 'POST') return handleLogin(req, res);
  if (urlPath === '/api/logout' && req.method === 'POST') return handleLogout(req, res);
  if (urlPath === '/api/me') return handleMe(req, res);
  // Every API call below needs a permission (see permFor); checked here once for all routes
  const need = permFor(urlPath, req.method);
  if (need) {
    const s = getSession(req);
    if (!s) return sendJson(res, 401, { error: 'Not logged in' });
    let perms;
    try { perms = await getPerms(s); } catch (err) { console.error('Permissions error:', err.message); return sendJson(res, 500, { error: 'Database error' }); }
    if (![].concat(need).some(k => perms.includes(k))) return sendJson(res, 403, { error: 'You do not have permission to do this' });
  }
  if (urlPath === '/api/permissions') return handlePermissions(req, res, getSession(req));
  if (urlPath === '/api/ui-settings') return handleUiSettings(req, res, getSession(req));
  const xm = urlPath.match(/^\/api\/excel\/(oqc|spec)$/);
  if (xm) return handleOqcExcel(req, res, getSession(req), xm[1]);
  if (urlPath === '/api/pdf/oqc') return handleOqcPdf(req, res, getSession(req));
  const um = urlPath.match(/^\/api\/users(?:\/([^/]+))?$/);
  if (um) return handleUsers(req, res, getSession(req), um[1] || '');
  if (urlPath === '/api/user/name') return handleUserName(req, res, getSession(req));
  const spm = urlPath.match(/^\/api\/spec(?:\/(\d+))?$/);
  if (spm) return handleSpec(req, res, getSession(req), spm[1] ? Number(spm[1]) : 0);
  const rxm = urlPath.match(/^\/api\/oqc\/records\/(\d+)\/(excel|pdf)$/);
  if (rxm) return handleRecordExport(req, res, getSession(req), Number(rxm[1]), rxm[2]);
  const orm = urlPath.match(/^\/api\/oqc\/records(?:\/(\d+))?$/);
  if (orm) return handleOqcRecords(req, res, getSession(req), orm[1] ? Number(orm[1]) : 0);
  if (urlPath === '/api/oqc/spec') return handleOqcSpec(req, res, getSession(req));
  if (urlPath === '/api/oqc/label') return handleOqcLabel(req, res, getSession(req));
  if (urlPath === '/api/sampling/lookup') return handleSamplingLookup(req, res, getSession(req));
  const sm = urlPath.match(/^\/api\/sampling(?:\/(\d+))?$/);
  if (sm) return handleSampling(req, res, getSession(req), sm[1] ? Number(sm[1]) : 0);

  // Pages and files from public/
  serveStatic(req, res, urlPath, getSession(req));
}

const bindHost = config.bindHost || config.host;
let tls = null;
try { tls = { key: fs.readFileSync(path.join(__dirname, 'certs', 'qc.key')), cert: fs.readFileSync(path.join(__dirname, 'certs', 'qc.crt')) }; }
catch (err) { if (config.httpsPort || config.httpsMain) console.error(`https is off, run make-cert.bat (${err.message})`); }

if (config.httpsMain && tls) {
  // The main port speaks both: https serves the app, and a plain http request is sent to the same address on https.
  // Browsers allow the live camera (Scan barcode reads the label by itself) only on https.
  const secure = https.createServer(tls, handle);
  const toHttps = http.createServer((req, res) => {
    const urlPath = req.url.split('?')[0];
    // these work on plain http: the certificate page and file, so a device that does not trust it yet sees no warning
    if (urlPath === '/cert.html' || urlPath === CA_FILE || urlPath === '/favicon.ico') return handle(req, res);
    // a page: cert.html moves on to https at once when the device trusts the certificate, else shows how to install it
    if (req.method === 'GET' && /text\/html/.test(req.headers.accept || '')) {
      res.writeHead(302, { Location: '/cert.html?next=' + encodeURIComponent(req.url) });
      return res.end();
    }
    const host = (req.headers.host || `${config.host}:${PORT}`).replace(/:\d+$/, '');
    res.writeHead(req.method === 'GET' || req.method === 'HEAD' ? 302 : 307, { Location: `https://${host}:${PORT}${req.url}` });
    res.end();
  });
  net.createServer(sock => {
    sock.on('error', () => {});
    // the first byte of a TLS handshake is 22
    sock.once('data', buf => {
      sock.pause();
      sock.unshift(buf);
      (buf[0] === 22 ? secure : toHttps).emit('connection', sock);
      process.nextTick(() => sock.resume());
    });
  }).listen(PORT, bindHost, () => console.log(`[${config.name}] listening on ${bindHost}:${PORT} -> https://${config.host}:${PORT} (http is sent there)`));
} else {
  http.createServer(handle).listen(PORT, bindHost, () => console.log(`[${config.name}] listening on ${bindHost}:${PORT} -> http://${config.host}:${PORT}`));
}

// The same app on a second, https-only port (the main port may already be https, see httpsMain).
// Without a certificate, or when the port is taken, the main address keeps working on its own.
if (config.httpsPort && tls) {
  https.createServer(tls, handle)
    .on('error', err => console.error(`https on port ${config.httpsPort} failed: ${err.message}`))
    .listen(config.httpsPort, bindHost, () => console.log(`[${config.name}] https -> https://${config.host}:${config.httpsPort}`));
}
