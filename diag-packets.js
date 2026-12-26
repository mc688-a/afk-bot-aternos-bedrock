'use strict';

// Lightweight UDP packet logger used in CI to see whether NetherNet packets
// actually leave/arrive on the host. Enabled only when BOT_PACKET_LOG or CI is set.
if (process.env.BOT_PACKET_LOG || process.env.CI) {
  const dgram = require('dgram');

  function desc (buf) {
    if (!buf || !buf.length) return 'empty';
    const type = buf.length >= 2 ? buf.readUInt16BE(0).toString(16).padStart(4, '0') : '';
    const tx = buf.length >= 20 ? buf.subarray(8, 20).toString('hex') : buf.subarray(0, 12).toString('hex');
    return `len=${buf.length} type=0x${type} tx=${tx}`;
  }

  let logged = 0;
  const hexOf = (buf) => (logged++ < 12 && buf ? ` hex=${buf.toString('hex')}` : '');

  const origCreateSocket = dgram.createSocket;
  dgram.createSocket = function (...args) {
    const sock = origCreateSocket.apply(this, args);
    const origSend = sock.send.bind(sock);
    sock.send = function (msg, ...rest) {
      const origRest = rest.slice();
      const cb = typeof rest[rest.length - 1] === 'function' ? rest[rest.length - 1] : null;
      const a = cb ? rest.slice(0, -1) : rest;
      let address = '';
      let port = '';
      if (a.length >= 2 && typeof a[a.length - 1] === 'string') {
        address = a[a.length - 1];
        port = a[a.length - 2];
      } else if (a.length >= 1) {
        port = a[0];
      }
      console.log(`[PKT] ${new Date().toISOString()} OUT ${desc(msg)} to=${address}:${port}${hexOf(msg)}`);
      return origSend(msg, ...origRest);
    };
    sock.on('message', (msg, rinfo) => {
      console.log(`[PKT] ${new Date().toISOString()} IN  ${desc(msg)} from=${rinfo && rinfo.address}:${rinfo && rinfo.port}${hexOf(msg)}`);
    });
    return sock;
  };
}
