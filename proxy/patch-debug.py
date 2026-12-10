import re
p = '/home/hatch/workspace/pocket-scout/proxy/forward-proxy.js'
s = open(p).read()
if 'PROXY_DEBUG' in s:
    print("already patched")
    raise SystemExit(0)
s = s.replace(
  "const auth = 'Basic ' + Buffer.from(EGRESS_USER + ':' + EGRESS_PASS).toString('base64');",
  "const auth = 'Basic ' + Buffer.from(EGRESS_USER + ':' + EGRESS_PASS).toString('base64');\nconst DEBUG = process.env.PROXY_DEBUG === '1';\nconst log = (...a) => { if (DEBUG) console.error('[proxy]', new Date().toISOString(), ...a); };"
)
s = s.replace(
  "    const method = m[1];",
  "    const method = m[1];\n    log('REQ', method, target, 'from', clientSock.remoteAddress + ':' + clientSock.remotePort);"
)
s = s.replace(
  "    upstream = net.connect(EGRESS_PORT, EGRESS_HOST, () => {",
  "    upstream = net.connect(EGRESS_PORT, EGRESS_HOST, () => {\n      log('UPSTREAM connected to egress for', host + ':' + port);"
)
s = s.replace(
  "        const respHead = upBuf.slice(0, i).toString('latin1');",
  "        const respHead = upBuf.slice(0, i).toString('latin1');\n        log('UPSTREAM resp:', respHead.split('\\r\\n')[0], 'for', host + ':' + port);"
)
s = s.replace(
  "    upstream.on('error', destroyBoth);",
  "    upstream.on('error', (e) => { log('UPSTREAM error:', e.code || e.message, 'for', host + ':' + port); destroyBoth(); });"
)
s = s.replace(
  "  clientSock.on('error', destroyBoth);",
  "  clientSock.on('error', (e) => { log('CLIENT error:', e.code || e.message); destroyBoth(); });\n  clientSock.on('close', () => { log('CLIENT closed'); });"
)
open(p, 'w').write(s)
print("patched")
