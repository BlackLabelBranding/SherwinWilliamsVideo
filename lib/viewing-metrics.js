// Analytics is isolated from authentication, stream discovery and playback.
const { randomUUID } = require('crypto');
const { PutObjectCommand, GetObjectCommand, ListObjectsV2Command } = require('@aws-sdk/client-s3');
const { createS3Client } = require('./s3-archive');
const { signToken, verifyToken } = require('./session');

function chicagoDay(value = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}
function prefix() {
  return `${(process.env.S3_PREFIX || '').replace(/\/+$/, '')}${process.env.S3_PREFIX ? '/' : ''}_analytics/viewing-v1/`;
}
function storage() {
  const client = createS3Client();
  if (!client) throw new Error('Attendance storage is unavailable. Video playback is unaffected.');
  return {
    send: (command) => client.send(command, { abortSignal: AbortSignal.timeout(5000) }),
    bucket: process.env.S3_BUCKET
  };
}
async function saveSnapshot(session, seconds, ended, playing) {
  const now = Date.now();
  const watch = Math.max(0, Math.min(Math.floor(Number(seconds) || 0), Math.floor((now - session.started) / 1000)));
  const row = {
    sessionId: session.id, user_id: session.user.id, user: session.user,
    content_type: session.contentType, content_id: session.contentId,
    content_title: session.title, broadcast_started_at: session.broadcastStarted || '',
    started_at: new Date(session.started).toISOString(),
    last_heartbeat_at: new Date(now).toISOString(),
    ended_at: ended ? new Date(now).toISOString() : null,
    watch_seconds: watch, playing: !ended && Boolean(playing)
  };
  const { send, bucket } = storage();
  // Immutable snapshots prevent late heartbeats from overwriting an end event.
  const key = `${prefix()}${chicagoDay(session.started)}/${session.id}/${String(watch).padStart(10, '0')}-${ended ? '1' : '0'}-${now}.json`;
  await send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: JSON.stringify(row), ContentType: 'application/json', CacheControl: 'no-store' }));
  return row;
}
async function startSession(user, body) {
  if (!['live', 'media'].includes(body.contentType) || typeof body.contentId !== 'string' || !body.contentId || body.contentId.length > 2048) {
    throw new Error('Invalid viewing content.');
  }
  const session = {
    purpose: 'viewing', id: randomUUID(), started: Date.now(),
    user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role },
    contentType: body.contentType, contentId: body.contentId,
    title: String(body.contentTitle || body.contentId).slice(0, 300),
    broadcastStarted: Number.isFinite(Date.parse(body.broadcastStarted)) ? new Date(body.broadcastStarted).toISOString() : '',
    exp: Date.now() + 24 * 60 * 60 * 1000
  };
  await saveSnapshot(session, 0, false, true);
  return { ok: true, sessionId: signToken(session) };
}
async function updateSession(user, body) {
  const session = verifyToken(body.sessionId);
  if (!session || session.purpose !== 'viewing' || session.user.id !== user.id) {
    throw Object.assign(new Error('Invalid viewing session.'), { status: 403 });
  }
  await saveSnapshot(session, body.watchSeconds, body.action === 'end', body.playing);
  return { ok: true };
}
function summarize(rows, now = Date.now()) {
  const drivers = rows.filter((row) => row.user?.role === 'driver');
  const active = drivers.filter((row) => !row.ended_at && row.playing && now - Date.parse(row.last_heartbeat_at) < 45000);
  return {
    current_viewers: new Set(active.map((row) => row.user_id)).size,
    unique_viewers: new Set(drivers.map((row) => row.user_id)).size,
    session_count: drivers.length,
    total_watch_seconds: drivers.reduce((total, row) => total + row.watch_seconds, 0),
    active, sessions: drivers
  };
}
async function report(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new Error('Choose a report date.');
  const { send, bucket } = storage();
  const sessions = [];
  for await (const page of listPages(send, bucket, `${prefix()}${day}/`, '/')) {
    sessions.push(...(page.CommonPrefixes || []).map((entry) => entry.Prefix));
  }
  const rows = [];
  for (let i = 0; i < sessions.length; i += 20) {
    const batch = await Promise.all(sessions.slice(i, i + 20).map(async (sessionPrefix) => {
      // S3 returns keys in order. The greatest key has the most playback time,
      // with ended snapshots taking precedence over heartbeats at equal time.
      let key;
      for await (const page of listPages(send, bucket, sessionPrefix)) {
        key = page.Contents?.at(-1)?.Key ?? key;
      }
      if (!key) return null;
      const result = await send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return JSON.parse(await result.Body.transformToString());
    }));
    rows.push(...batch.filter(Boolean));
  }
  return { ok: true, date: day, ...summarize(rows.sort((a, b) => a.started_at.localeCompare(b.started_at))) };
}

async function* listPages(send, bucket, path, delimiter) {
  let token;
  do {
    const page = await send(new ListObjectsV2Command({
      Bucket: bucket, Prefix: path, Delimiter: delimiter, ContinuationToken: token
    }));
    yield page;
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
}
module.exports = { startSession, updateSession, report, chicagoDay, summarize };
