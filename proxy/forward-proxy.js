// Local forwarding proxy for the Pocket Scout Gradle build.
// Listens on 127.0.0.1 (unauthenticated) and forwards to the authenticated
// egress proxy. Credentials come ONLY from process env vars (EGRESS_*),
// never from a file. Supports CONNECT (HTTPS) and absolute-form HTTP.
//
// Env: LOCAL_PROXY_PORT (default 18080), EGRESS_HOST, EGRESS_PORT,
//      EGRESS_USER, EGRESS_PASS
const net = require('net');

const LOCAL_PORT = parseInt(process.env.LOCAL_PROXY_PORT || '18080', 10);
const EGRESS_HOST = process.env.EGRESS_HOST;
const EGRESS_PORT = parseInt(process.env.EGRESS_PORT || '3128', 10);
const EGRESS_USER = process.env.EGRESS_USER || '';
const EGRESS_PASS = process.env.EGRESS_PASS || '';

if (!EGRESS_HOST) {
  console.error('EGRESS_HOST is required');
  process.exit(1);
}

const auth = 'Basic ' + Buffer.from(EGRESS_USER + ':' + EGRESS_PASS).toString('base64');
const DEBUG = process.env.PROXY_DEBUG === '1';
const log = (...a) => { if (DEBUG) console.error('[proxy]', new Date().toISOString(), ...a); };

const server = net.createServer((clientSock) => {
  let headBuf = Buffer.alloc(0);
  let upstream = null;
  let established = false;
  let isConnect = false;

  const destroyBoth = () => {
    try { clientSock.destroy(); } catch (e) {}
    try { if (upstream) upstream.destroy(); } catch (e) {}
  };

  clientSock.on('error', (e) => { log('CLIENT error:', e.code || e.message); destroyBoth(); });
  clientSock.on('close', () => { log('CLIENT closed'); });

  clientSock.on('data', (chunk) => {
    if (upstream) return; // piping already set up; data flows via pipes
    headBuf = Buffer.concat([headBuf, chunk]);
    const endIdx = headBuf.indexOf('\r\n\r\n');
    if (endIdx === -1) return; // wait for complete headers

    const headText = headBuf.slice(0, endIdx).toString('latin1');
    const lines = headText.split('\r\n');
    const firstLine = lines[0];
    const m = firstLine.match(/^(CONNECT|[A-Z]+)\s+(\S+)\s+HTTP\/\d/);
    if (!m) { clientSock.destroy(); return; }
    const method = m[1];
    log('REQ', method, m[2], 'from', clientSock.remoteAddress + ':' + clientSock.remotePort);
    const target = m[2];
    isConnect = method === 'CONNECT';
    const rest = headBuf.slice(endIdx + 4); // bytes after headers (e.g. request body start)

    let host;
    let port;
    if (isConnect) {
      const parts = target.split(':');
      host = parts[0];
      port = parseInt(parts[1] || '443', 10);
    } else {
      let u;
      try {
        u = new URL(target);
      } catch (e) {
        clientSock.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        return;
      }
      host = u.hostname;
      port = parseInt(u.port || '80', 10);
    }

    upstream = net.connect(EGRESS_PORT, EGRESS_HOST, () => {
      log('UPSTREAM connected to egress for', host + ':' + port);
      if (isConnect) {
        upstream.write(
          'CONNECT ' + host + ':' + port + ' HTTP/1.1\r\n' +
          'Host: ' + host + ':' + port + '\r\n' +
          'User-Agent: curl/8.0\r\n' +
          'Proxy-Connection: Keep-Alive\r\n' +
          'Proxy-Authorization: ' + auth + '\r\n\r\n'
        );
      } else {
        // Forward the original request (absolute-form), injecting auth.
        const hdrLines = lines.slice(1).filter((h) => !/^proxy-authorization:/i.test(h));
        upstream.write(
          firstLine + '\r\n' +
          hdrLines.join('\r\n') + '\r\n' +
          'Proxy-Authorization: ' + auth + '\r\n\r\n'
        );
        if (rest.length) upstream.write(rest);
        // Pipe request body and response.
        clientSock.pipe(upstream);
        upstream.pipe(clientSock);
      }
    });

    let upBuf = Buffer.alloc(0);
    upstream.on('data', (d) => {
      if (isConnect && !established) {
        upBuf = Buffer.concat([upBuf, d]);
        const i = upBuf.indexOf('\r\n\r\n');
        if (i === -1) return;
        const respHead = upBuf.slice(0, i).toString('latin1');
        log('UPSTREAM resp:', respHead.split('\r\n')[0], 'for', host + ':' + port);
        log('UPSTREAM respHead bytes:', JSON.stringify(respHead));
        log('UPSTREAM tail len:', upBuf.length - (i + 4));
        if (!/^HTTP\/\d\.\d 200/.test(respHead)) {
          clientSock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
          upstream.destroy();
          return;
        }
        established = true;
        clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        const tail = upBuf.slice(i + 4);
        if (tail.length) clientSock.write(tail);
        upstream.pipe(clientSock);
        clientSock.pipe(upstream);
      }
      // For non-CONNECT, upstream.pipe(clientSock) already forwards data.
    });
    upstream.on('error', (e) => { log('UPSTREAM error:', e.code || e.message, 'for', host + ':' + port); destroyBoth(); });
    upstream.on('close', () => { try { clientSock.end(); } catch (e) {} });
  });
});

server.on('connection', (s) => {
  log('TCP accepted from', s.remoteAddress + ':' + s.remotePort);
});

server.on('error', (e) => {
  console.error('forward proxy error:', e.message);
  process.exit(1);
});

server.listen(LOCAL_PORT, '127.0.0.1', () => {
  console.log('forward proxy listening on 127.0.0.1:' + LOCAL_PORT);
});
