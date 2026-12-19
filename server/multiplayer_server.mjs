#!/usr/bin/env node
/**
 * Unified DBZ Sparking Horizon v17.0 Online Multiplayer WebSocket Server +
 * AAA Playtest Static & Telemetry Server (Port 4173, Zero External Dependencies).
 *
 * Implements:
 *  - 100% of `dev_playtest_server.mjs` (`Cache-Control: no-store`, static workspace serving,
 *    `GET /__telemetry/status`, `POST /__telemetry/json|png|webm` -> `.agents/qa_captures/`).
 *  - `GET /api/rooms`: live online lobby listing (`pvp_1v1`, `pvp_3v3`, `coop_raid` + `raidBossId`).
 *  - Native RFC 6455 WebSocket upgrade on `/ws`:
 *      QUICK_MATCH, CREATE_ROOM (Z-XXXX), JOIN_ROOM, SELECT_FIGHTER, SELECT_ZONE,
 *      SELECT_MODE, SELECT_RAID_BOSS, INPUT_TICK (60 Hz), CHECKSUM_SYNC (30-tick FNV-1a),
 *      STATE_SNAPSHOT, PING/PONG, REMATCH_READY / REMATCH_REQUEST -> REMATCH_START,
 *      RTC_OFFER / RTC_ANSWER / RTC_ICE, and PEER_LEFT (PvP & Co-Op Raid AI Bot Backfill).
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export const VALID_ZONES = new Set([
  'wasteland',
  'namek',
  'tournament',
  'time_chamber',
  'cell_games',
  'west_city',
]);

export const VALID_FIGHTERS = new Set([
  'goku',
  'vegeta',
  'piccolo',
  'frieza',
  'trunks',
  'gohan',
  'cell',
]);

export const VALID_MODES = new Set(['pvp_1v1', 'pvp_3v3', 'coop_raid']);

export const VALID_RAID_BOSSES = new Set([
  'emperor_frieza_raid',
  'saiyan_prince_raid',
  'ascended_gohan_raid',
  'super_perfect_cell_raid',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.webm': 'video/webm',
};

function sanitizeFilename(raw, fallback) {
  const base = path.basename(String(raw || fallback)).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base || fallback;
}

function readBody(req, maxBytes = 40 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------------------
// Minimal Zero-Dependency RFC 6455 WebSocket Frame Encoder / Decoder
// ---------------------------------------------------------------------------
function encodeWsFrame(text, opcode = 0x1) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer) {
  const messages = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let pos = offset + 2;

    if (payloadLen === 126) {
      if (pos + 2 > buffer.length) break;
      payloadLen = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (payloadLen === 127) {
      if (pos + 8 > buffer.length) break;
      payloadLen = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }

    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + payloadLen > buffer.length) break;

    let maskKey = null;
    if (masked) {
      maskKey = buffer.subarray(pos, pos + 4);
      pos += 4;
    }
    const payload = Buffer.from(buffer.subarray(pos, pos + payloadLen));
    if (masked && maskKey) {
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= maskKey[i & 3];
      }
    }
    offset = pos + payloadLen;
    messages.push({ opcode, text: payload.toString('utf8') });
  }
  return { messages, remaining: buffer.subarray(offset) };
}

function defaultZoneForRaidBoss(raidBossId) {
  if (raidBossId === 'super_perfect_cell_raid') return 'cell_games';
  if (raidBossId === 'emperor_frieza_raid') return 'namek';
  if (raidBossId === 'ascended_gohan_raid') return 'time_chamber';
  return 'wasteland';
}

function sanitizeZoneId(raw, fallback = 'wasteland') {
  return VALID_ZONES.has(raw) ? raw : fallback;
}

function sanitizeFighterId(raw, fallback = 'goku') {
  return VALID_FIGHTERS.has(raw) ? raw : fallback;
}

function sanitizeMode(rawMode, teamSize = 1, raidBossId = null, rawTeam = null) {
  if (VALID_MODES.has(rawMode)) return rawMode;
  if (raidBossId && VALID_RAID_BOSSES.has(raidBossId)) return 'coop_raid';
  if (teamSize === 3 || (Array.isArray(rawTeam) && rawTeam.length >= 3)) return 'pvp_3v3';
  return 'pvp_1v1';
}

function sanitizeRaidBossId(rawBoss, mode = 'pvp_1v1') {
  if (VALID_RAID_BOSSES.has(rawBoss)) return rawBoss;
  return mode === 'coop_raid' ? 'super_perfect_cell_raid' : null;
}

function normalizeRoomCode(raw) {
  let code = String(raw || '').trim().toUpperCase();
  if (/^\d{4}$/.test(code)) code = `Z-${code}`;
  return code;
}

function sanitizeTeam(rawTeam, fallbackFighter = 'goku', targetSize = 1) {
  const lead = sanitizeFighterId(fallbackFighter, 'goku');
  const clean = [];
  if (Array.isArray(rawTeam)) {
    for (const item of rawTeam) {
      const fid = typeof item === 'string' ? item : item?.fighterId;
      if (VALID_FIGHTERS.has(fid) && !clean.includes(fid)) clean.push(fid);
      if (clean.length >= 3) break;
    }
  }
  if (!clean.length) clean.push(lead);
  const desired = targetSize === 3 ? 3 : 1;
  if (desired === 3 && clean.length < 3) {
    for (const fid of VALID_FIGHTERS) {
      if (!clean.includes(fid)) clean.push(fid);
      if (clean.length >= 3) break;
    }
  }
  return clean.slice(0, desired);
}

export function createMultiplayerAndPlaytestServer({ port = 4173, host = '127.0.0.1', workspace = process.cwd() } = {}) {
  const resolvedWs = path.resolve(workspace);
  const qaDir = path.join(resolvedWs, '.agents', 'qa_captures');
  fs.mkdirSync(qaDir, { recursive: true });

  const rooms = new Map();
  const peers = new Set();

  function generateRoomCode() {
    const num = Math.floor(1000 + Math.random() * 9000);
    return `Z-${num}`;
  }

  function sendJson(peer, obj) {
    if (!peer || peer.closed || peer.socket.destroyed) return;
    try {
      peer.socket.write(encodeWsFrame(JSON.stringify(obj), 0x1));
    } catch (_) {}
  }

  function serializeRoomInfo(r) {
    return {
      code: r.code,
      mode: r.mode || 'pvp_1v1',
      raidBossId: r.raidBossId || null,
      zoneId: r.zoneId,
      teamSize: r.teamSize || 1,
      hostFighterId: r.players[0]?.fighterId || 'goku',
      players: r.players.length,
      maxPlayers: 2,
      open: r.players.length < 2,
    };
  }

  function buildMatchPayload(type, room) {
    const p0 = room.players[0];
    const p1 = room.players[1];
    return {
      type,
      roomCode: room.code,
      mode: room.mode,
      raidBossId: room.raidBossId,
      bossSlot: room.mode === 'coop_raid' ? 2 : -1,
      zoneId: room.zoneId,
      ringOutEnabled: room.ringOutEnabled,
      teamSize: room.teamSize,
      seed: room.seed,
      fighters: [p0?.fighterId || 'goku', p1?.fighterId || 'vegeta'],
      teams: [
        p0?.team || [p0?.fighterId || 'goku'],
        p1?.team || [p1?.fighterId || 'vegeta'],
      ],
    };
  }

  function cleanupPeer(peer) {
    if (peer.closed) return;
    peer.closed = true;
    peers.delete(peer);
    if (peer.roomCode && rooms.has(peer.roomCode)) {
      const room = rooms.get(peer.roomCode);
      room.players = room.players.filter((p) => p !== peer);
      room.rematchReady?.delete(peer.id);
      room.lobbyReady?.delete(peer.id);
      for (const other of room.players) {
        sendJson(other, {
          type: 'PEER_LEFT',
          roomCode: room.code,
          mode: room.mode,
          raidBossId: room.raidBossId,
          departedSlot: peer.slot,
          backfillRole: room.mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival',
          reason: 'disconnect',
        });
      }
      if (room.players.length === 0) rooms.delete(room.code);
    }
  }

  function handleWsMessage(peer, msg) {
    const t = msg?.type;
    if (t === 'PING') {
      sendJson(peer, { type: 'PONG', clientTime: msg.clientTime, serverTime: Date.now() });
      return;
    }

    if (t === 'CREATE_ROOM') {
      cleanupRoomMembership(peer);
      let code = generateRoomCode();
      while (rooms.has(code)) code = generateRoomCode();
      const lead = sanitizeFighterId(msg.fighterId, 'goku');
      const mode = sanitizeMode(msg.mode, msg.teamSize, msg.raidBossId, msg.team);
      const raidBossId = sanitizeRaidBossId(msg.raidBossId, mode);
      const requestedSize = mode === 'pvp_3v3' ? 3 : 1;
      const team = sanitizeTeam(msg.team, lead, requestedSize);
      const defaultZone = mode === 'coop_raid' ? defaultZoneForRaidBoss(raidBossId) : 'wasteland';
      const room = {
        code,
        mode,
        raidBossId,
        zoneId: sanitizeZoneId(msg.zoneId, defaultZone),
        ringOutEnabled: Boolean(msg.ringOutEnabled),
        teamSize: requestedSize,
        seed: Math.floor(1000 + Math.random() * 900000),
        players: [peer],
        rematchReady: new Set(),
        lobbyReady: new Set(),
        createdAt: Date.now(),
      };
      peer.roomCode = code;
      peer.slot = 0;
      peer.fighterId = team[0];
      peer.team = team;
      rooms.set(code, room);
      sendJson(peer, {
        type: 'ROOM_CREATED',
        roomCode: code,
        slot: 0,
        mode: room.mode,
        raidBossId: room.raidBossId,
        bossSlot: room.mode === 'coop_raid' ? 2 : -1,
        zoneId: room.zoneId,
        ringOutEnabled: room.ringOutEnabled,
        teamSize: room.teamSize,
        seed: room.seed,
        fighterId: peer.fighterId,
        team: peer.team,
      });
      return;
    }

    if (t === 'QUICK_MATCH') {
      cleanupRoomMembership(peer);
      const hasExplicitFormat = Boolean(msg.mode || msg.teamSize || msg.raidBossId || (Array.isArray(msg.team) && msg.team.length >= 3));
      const desiredMode = sanitizeMode(msg.mode, msg.teamSize, msg.raidBossId, msg.team);
      const desiredBoss = msg.raidBossId && VALID_RAID_BOSSES.has(msg.raidBossId) ? msg.raidBossId : null;

      let openRoom = null;
      if (desiredMode === 'coop_raid' && desiredBoss) {
        for (const r of rooms.values()) {
          if (r.players.length === 1 && r.mode === 'coop_raid' && r.raidBossId === desiredBoss) {
            openRoom = r;
            break;
          }
        }
      }
      if (!openRoom) {
        for (const r of rooms.values()) {
          if (r.players.length === 1 && r.mode === desiredMode) {
            openRoom = r;
            break;
          }
        }
      }
      if (!openRoom && !hasExplicitFormat) {
        for (const r of rooms.values()) {
          if (r.players.length === 1) {
            openRoom = r;
            break;
          }
        }
      }

      if (openRoom) {
        joinRoomInternal(peer, openRoom, msg.fighterId || 'vegeta', msg.team);
      } else {
        handleWsMessage(peer, {
          type: 'CREATE_ROOM',
          mode: desiredMode,
          raidBossId: desiredBoss,
          zoneId: msg.zoneId || (desiredMode === 'coop_raid' ? defaultZoneForRaidBoss(desiredBoss || 'super_perfect_cell_raid') : 'wasteland'),
          fighterId: msg.fighterId || 'goku',
          team: msg.team,
          teamSize: desiredMode === 'pvp_3v3' ? 3 : 1,
        });
      }
      return;
    }

    if (t === 'JOIN_ROOM') {
      cleanupRoomMembership(peer);
      const code = normalizeRoomCode(msg.roomCode);
      const room = rooms.get(code);
      if (!room) {
        sendJson(peer, { type: 'ERROR', message: `Room ${code} not found.` });
        return;
      }
      if (room.players.length >= 2) {
        sendJson(peer, { type: 'ERROR', message: `Room ${code} is full.` });
        return;
      }
      joinRoomInternal(peer, room, msg.fighterId || 'vegeta', msg.team);
      return;
    }

    const room = peer.roomCode ? rooms.get(peer.roomCode) : null;
    if (!room) return;

    if (t === 'CANCEL_ROOM') {
      const code = room.code;
      const departedSlot = peer.slot;
      const others = room.players.filter((p) => p !== peer);
      room.players = others;
      room.rematchReady?.delete(peer.id);
      room.lobbyReady?.delete(peer.id);
      peer.roomCode = null;
      for (const other of others) {
        sendJson(other, { type: 'ROOM_CANCELED', roomCode: code, fromSlot: departedSlot });
        sendJson(other, {
          type: 'PEER_LEFT',
          roomCode: code,
          mode: room.mode,
          raidBossId: room.raidBossId,
          departedSlot,
          backfillRole: room.mode === 'coop_raid' ? 'coop_ally' : 'pvp_rival',
          reason: 'canceled',
        });
      }
      if (room.players.length === 0) rooms.delete(code);
      sendJson(peer, { type: 'ROOM_CANCELED', roomCode: code, fromSlot: departedSlot });
      return;
    }

    if (t === 'LOBBY_READY' || t === 'PLAYER_READY') {
      if (!room.lobbyReady) room.lobbyReady = new Set();
      const isReady = msg.ready !== false;
      if (isReady) room.lobbyReady.add(peer.id);
      else room.lobbyReady.delete(peer.id);
      const readySlots = room.players.filter((p) => room.lobbyReady.has(p.id)).map((p) => p.slot);
      for (const p of room.players) {
        sendJson(p, {
          type: 'LOBBY_READY',
          roomCode: room.code,
          fromSlot: peer.slot,
          ready: isReady,
          readySlots,
          readyCount: readySlots.length,
        });
      }
      return;
    }

    if (t === 'SELECT_FIGHTER') {
      peer.fighterId = sanitizeFighterId(msg.fighterId, peer.fighterId);
      peer.team = sanitizeTeam(msg.team || [peer.fighterId], peer.fighterId, room.teamSize);
      for (const p of room.players) {
        sendJson(p, { type: 'FIGHTER_UPDATED', slot: peer.slot, fighterId: peer.fighterId, team: peer.team });
      }
      return;
    }

    if (t === 'SELECT_ZONE') {
      room.zoneId = sanitizeZoneId(msg.zoneId, room.zoneId);
      for (const p of room.players) {
        sendJson(p, { type: 'ZONE_UPDATED', zoneId: room.zoneId });
      }
      return;
    }

    if (t === 'SELECT_MODE' || t === 'SELECT_RAID_BOSS') {
      if (msg.mode) {
        room.mode = sanitizeMode(msg.mode, room.teamSize, msg.raidBossId || room.raidBossId);
        room.teamSize = room.mode === 'pvp_3v3' ? 3 : 1;
      }
      if (msg.raidBossId !== undefined || room.mode === 'coop_raid') {
        room.raidBossId = sanitizeRaidBossId(msg.raidBossId ?? room.raidBossId, room.mode);
      }
      for (const p of room.players) {
        sendJson(p, {
          type: 'MODE_UPDATED',
          mode: room.mode,
          raidBossId: room.raidBossId,
          teamSize: room.teamSize,
          bossSlot: room.mode === 'coop_raid' ? 2 : -1,
        });
      }
      return;
    }

    if (t === 'REMATCH_REQUEST' || t === 'REMATCH_READY') {
      room.rematchReady.add(peer.id);
      const readySlots = room.players.filter((p) => room.rematchReady.has(p.id)).map((p) => p.slot);
      if (room.players.length >= 2 && room.rematchReady.size >= 2) {
        room.rematchReady.clear();
        room.seed = Math.floor(1000 + Math.random() * 900000);
        const rematchStart = buildMatchPayload('REMATCH_START', room);
        sendJson(room.players[0], { ...rematchStart, yourSlot: 0 });
        sendJson(room.players[1], { ...rematchStart, yourSlot: 1 });
      } else {
        for (const p of room.players) {
          sendJson(p, {
            type: 'REMATCH_READY',
            roomCode: room.code,
            fromSlot: peer.slot,
            readySlots,
            readyCount: readySlots.length,
          });
          if (p !== peer) {
            sendJson(p, { type: 'REMATCH_REQUESTED', roomCode: room.code, fromSlot: peer.slot });
          }
        }
      }
      return;
    }

    if (
      t === 'INPUT_TICK' ||
      t === 'INPUT_BUNDLE' ||
      t === 'CHECKSUM_SYNC' ||
      t === 'STATE_SNAPSHOT' ||
      t === 'COOP_SYNC' ||
      t === 'REMATCH' ||
      t === 'RTC_OFFER' ||
      t === 'RTC_ANSWER' ||
      t === 'RTC_ICE'
    ) {
      // Relay immediately to opponent/ally peer with <2ms latency (includes WebRTC SDP/ICE & 30-tick checksums)
      for (const other of room.players) {
        if (other !== peer) {
          sendJson(other, { ...msg, fromSlot: peer.slot });
        }
      }
    }
  }

  function cleanupRoomMembership(peer) {
    if (peer.roomCode && rooms.has(peer.roomCode)) {
      const r = rooms.get(peer.roomCode);
      r.players = r.players.filter((p) => p !== peer);
      r.rematchReady?.delete(peer.id);
      r.lobbyReady?.delete(peer.id);
      if (r.players.length === 0) rooms.delete(r.code);
      peer.roomCode = null;
    }
  }

  function joinRoomInternal(peer, room, fighterId, team = null) {
    peer.roomCode = room.code;
    peer.slot = 1;
    const lead = sanitizeFighterId(fighterId, 'vegeta');
    peer.team = sanitizeTeam(team, lead, room.teamSize);
    peer.fighterId = peer.team[0];
    room.players.push(peer);
    const matchStart = buildMatchPayload('MATCH_READY', room);
    sendJson(room.players[0], { ...matchStart, yourSlot: 0 });
    sendJson(room.players[1], { ...matchStart, yourSlot: 1 });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${host}:${port}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Filename');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (pathname === '/api/rooms' && req.method === 'GET') {
        const list = Array.from(rooms.values()).map(serializeRoomInfo);
        const queryCode = normalizeRoomCode(urlObj.searchParams.get('code') || '');
        const found = queryCode && rooms.has(queryCode) ? serializeRoomInfo(rooms.get(queryCode)) : null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, rooms: list, onlinePeers: peers.size, ...(queryCode ? { room: found } : {}) }));
        return;
      }

      if (pathname === '/__telemetry/status' && req.method === 'GET') {
        const files = fs.existsSync(qaDir) ? fs.readdirSync(qaDir) : [];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, workspace: resolvedWs, capturedFiles: files }));
        return;
      }

      if (pathname === '/__telemetry/json' && req.method === 'POST') {
        const body = await readBody(req);
        const parsed = JSON.parse(body.toString('utf8'));
        const fname = sanitizeFilename(parsed.__filename || req.headers['x-filename'], 'telemetry.json');
        const payload = parsed.__payload !== undefined ? parsed.__payload : parsed;
        const dest = path.join(qaDir, fname.endsWith('.json') ? fname : `${fname}.json`);
        fs.writeFileSync(dest, JSON.stringify(payload, null, 2) + '\n');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, saved: dest }));
        return;
      }

      if (pathname === '/__telemetry/png' && req.method === 'POST') {
        const body = await readBody(req);
        const parsed = JSON.parse(body.toString('utf8'));
        const fname = sanitizeFilename(parsed.filename || req.headers['x-filename'], 'capture.png');
        const b64 = String(parsed.dataUrl || '').replace(/^data:image\/\w+;base64,/, '');
        const buf = Buffer.from(b64, 'base64');
        const dest = path.join(qaDir, fname.endsWith('.png') ? fname : `${fname}.png`);
        fs.writeFileSync(dest, buf);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, saved: dest, bytes: buf.length }));
        return;
      }

      if (pathname === '/__telemetry/webm' && req.method === 'POST') {
        const buf = await readBody(req);
        const fname = sanitizeFilename(req.headers['x-filename'], 'live_gameplay_clip.webm');
        const dest = path.join(qaDir, fname.endsWith('.webm') ? fname : `${fname}.webm`);
        fs.writeFileSync(dest, buf);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, saved: dest, bytes: buf.length }));
        return;
      }

      // Static workspace file serving
      let relPath = pathname === '/' ? '/index.html' : pathname;
      const targetPath = path.resolve(resolvedWs, '.' + relPath);
      if (!targetPath.startsWith(resolvedWs)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let finalPath = targetPath;
      if (fs.existsSync(finalPath) && fs.statSync(finalPath).isDirectory()) {
        finalPath = path.join(finalPath, 'index.html');
      }
      if (!fs.existsSync(finalPath) || !fs.statSync(finalPath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end(`Not Found: ${pathname}`);
        return;
      }
      const ext = path.extname(finalPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(finalPath).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }));
    }
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const peer = {
      id: crypto.randomUUID(),
      socket,
      roomCode: null,
      slot: 0,
      fighterId: 'goku',
      closed: false,
      rxBuf: Buffer.alloc(0),
    };
    peers.add(peer);
    sendJson(peer, { type: 'CONNECTED', peerId: peer.id });

    socket.on('data', (chunk) => {
      peer.rxBuf = Buffer.concat([peer.rxBuf, chunk]);
      const { messages, remaining } = decodeWsFrames(peer.rxBuf);
      peer.rxBuf = remaining;
      for (const frame of messages) {
        if (frame.opcode === 0x8) {
          cleanupPeer(peer);
          socket.end();
          return;
        }
        if (frame.opcode === 0x9) {
          socket.write(encodeWsFrame(frame.text, 0xa));
          continue;
        }
        if (frame.opcode === 0x1) {
          try {
            const parsed = JSON.parse(frame.text);
            handleWsMessage(peer, parsed);
          } catch (_) {}
        }
      }
    });

    socket.on('close', () => cleanupPeer(peer));
    socket.on('error', () => cleanupPeer(peer));
  });

  return server;
}

export function parseCli(argv = process.argv, env = process.env) {
  const defaultPort = Number(env?.PORT) || 4173;
  const defaultHost = String(env?.HOST || '').trim() || '127.0.0.1';
  const opts = { port: defaultPort, host: defaultHost, workspace: process.cwd() };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' && argv[i + 1]) opts.port = Number(argv[++i]) || defaultPort;
    else if (a.startsWith('--port=')) opts.port = Number(a.split('=')[1]) || defaultPort;
    else if (a === '--host' && argv[i + 1]) opts.host = argv[++i];
    else if (a.startsWith('--host=')) opts.host = a.split('=')[1] || defaultHost;
    else if (a === '--lan') opts.host = '0.0.0.0';
    else if (a === '--workspace' && argv[i + 1]) opts.workspace = path.resolve(argv[++i]);
  }
  return opts;
}

const entryArg = process.argv[1] || '';
if (entryArg && (import.meta.url === `file://${entryArg.replace(/\\/g, '/')}` || entryArg.endsWith('multiplayer_server.mjs'))) {
  const opts = parseCli(process.argv, process.env);
  const srv = createMultiplayerAndPlaytestServer(opts);
  srv.listen(opts.port, opts.host, () => {
    const displayHost = opts.host === '0.0.0.0' ? '0.0.0.0 (LAN enabled)' : opts.host;
    console.log(`[DBZ Sparking Horizon Server] HTTP + WebSocket /ws + Telemetry live at http://${opts.host === '0.0.0.0' ? 'localhost' : opts.host}:${opts.port} (bind=${displayHost}, workspace=${opts.workspace})`);
  });
}
