'use strict';

// Startup network diagnostics: checks whether outbound UDP works at all from
// this host (allows judging whether a NetherNet failure is caused by a blocked
// UDP path or by the remote side).
const dgram = require('dgram');
const crypto = require('crypto');
const zlib = require('zlib');

function stunAttr (type, value) {
  const head = Buffer.alloc(4);
  head.writeUInt16BE(type, 0);
  head.writeUInt16BE(value.length, 2);
  const pad = (4 - (value.length % 4)) % 4;
  return Buffer.concat([head, value, Buffer.alloc(pad)]);
}

function stunFingerprint (type, tx, body) {
  const fake = Buffer.alloc(20);
  fake.writeUInt16BE(type, 0);
  fake.writeUInt16BE(body.length + 8, 2);
  fake.writeUInt32BE(0x2112a442, 4);
  tx.copy(fake, 8);
  const crc = zlib.crc32(Buffer.concat([fake, body])) >>> 0;
  const fp = Buffer.alloc(8);
  fp.writeUInt16BE(0x8028, 0);
  fp.writeUInt16BE(4, 2);
  fp.writeUInt32BE((crc ^ 0x5354554e) >>> 0, 4);
  return Buffer.concat([body, fp]);
}

function dnsQuery (name) {
  const labels = name.split('.').map(l => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)]));
  const q = Buffer.concat([...labels, Buffer.from([0, 0, 1, 0, 1])]);
  const head = Buffer.alloc(12);
  head.writeUInt16BE(0x1234, 0);
  head.writeUInt16BE(0x0100, 2);
  head.writeUInt16BE(1, 4);
  return Buffer.concat([head, q]);
}

function probeUdp (host, port, payload, timeoutMs = 1500) {
  return new Promise(resolve => {
    const sock = dgram.createSocket('udp4');
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      try { sock.close(); } catch {}
      resolve(result);
    };
    sock.once('error', e => finish(`error:${e.code || e.message}`));
    sock.once('message', (msg) => finish(`reply:${msg.length}B`));
    sock.send(payload, port, host, (err) => { if (err) finish(`send:${err.message}`); });
    setTimeout(() => finish('timeout'), timeoutMs);
  });
}

function makeDiagStunRequest () {
  const tx = crypto.randomBytes(12);
  const attrs = Buffer.concat([
    stunAttr(0x0006, Buffer.from('diagSrv:diagCli')),
    stunAttr(0x802a, crypto.randomBytes(8)),
    stunAttr(0x0024, Buffer.from([0x6e, 0x1f, 0xff, 0xff])),
    stunAttr(0x0025, Buffer.alloc(0))
  ]);
  const head = Buffer.alloc(20);
  head.writeUInt16BE(0x0001, 0);
  head.writeUInt16BE(attrs.length + 8, 2);
  head.writeUInt32BE(0x2112a442, 4);
  tx.copy(head, 8);
  const body = stunFingerprint(0x0001, tx, attrs);
  head.writeUInt16BE(body.length, 2);
  return Buffer.concat([head, body]);
}

async function run () {
  const google = await probeUdp('8.8.8.8', 53, dnsQuery('example.com'), 2000);
  const cloudflare = await probeUdp('1.1.1.1', 53, dnsQuery('example.com'), 2000);
  const stunTx = crypto.randomBytes(12);
  const stunReq = Buffer.alloc(20);
  stunReq.writeUInt16BE(0x0001, 0);
  stunReq.writeUInt32BE(0x2112a442, 4);
  stunTx.copy(stunReq, 8);
  const stunBody = stunFingerprint(0x0001, stunTx, Buffer.alloc(0));
  stunReq.writeUInt16BE(stunBody.length, 2);
  const googleStun = await probeUdp('stun.l.google.com', 19302, Buffer.concat([stunReq, stunBody]), 2500);
  const aternosProbe = await probeUdp('185.107.192.147', 19132, makeDiagStunRequest(), 1500);
  console.log(`[Diag] UDP dns 8.8.8.8:53 -> ${google}; 1.1.1.1:53 -> ${cloudflare}; STUN stun.l.google.com:19302 -> ${googleStun}; Aternos 185.107.192.147:19132 -> ${aternosProbe}`);
}

module.exports = { run };
