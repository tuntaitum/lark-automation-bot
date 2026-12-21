import test from 'node:test';
import assert from 'node:assert/strict';
import { nextReportTime, sendWeeklyActivityReport } from '../src/activityReport.js';

const now = Date.parse('2026-12-21T02:00:00Z');
const day = 86400000;
const c = (id, name) => ({ chat_id: id, name });

test('next run is Monday 09:00 in Bangkok regardless of startup day', () => {
  for (const [input, expected] of [
    ['2026-12-20T17:00:00Z', '2026-12-21T02:00:00.000Z'],
    ['2026-12-21T01:59:00Z', '2026-12-21T02:00:00.000Z'],
    ['2026-12-21T02:01:00Z', '2026-12-28T02:00:00.000Z'],
    ['2026-12-25T09:00:00Z', '2026-12-28T02:00:00.000Z'],
  ]) {
    assert.equal(nextReportTime(new Date(input)).toISOString(), expected);
  }
});

test('one digest includes stale and unknown groups, but not active or opted-out groups', async () => {
  const sent = [];
  const activities = {
    a: { lastActivity: now - 7 * day, untracked: false },
    b: { lastActivity: now - 13 * day, untracked: false },
    c: { lastActivity: now - 6 * day, untracked: false },
    d: { lastActivity: now - 20 * day, untracked: true },
    e: { lastActivity: null, untracked: false },
  };
  const result = await sendWeeklyActivityReport({
    now,
    reportChatId: 'main',
    listClientChats: async () => ({
      veggiChats: [c('a', 'Seven days'), c('c', 'Recent'), c('e', 'Unknown')],
      tplChats: [c('b', 'Thirteen days'), c('d', 'Opted out'), c('a', 'Seven days'), c('main', 'Main')],
    }),
    getGroupActivity: async id => activities[id],
    sendGroupMessage: async (...args) => sent.push(args),
  });
  assert.deepEqual(result, { trackedCount: 4, inactiveCount: 2, unknownCount: 1 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'main');
  const message = sent[0][1];
  assert.match(message, /Thirteen days — 13 days/);
  assert.match(message, /Seven days — 7 days/);
  assert.ok(message.indexOf('Thirteen days —') < message.indexOf('Seven days —'));
  assert.match(message, /• Unknown/);
  assert.doesNotMatch(message, /Recent|Opted out|@all/);
});

test('all-clear week still sends exactly one report', async () => {
  const sent = [];
  await sendWeeklyActivityReport({
    now, reportChatId: 'main',
    listClientChats: async () => ({ veggiChats: [], tplChats: [c('a', 'Recent')] }),
    getGroupActivity: async () => ({ lastActivity: now - day, untracked: false }),
    sendGroupMessage: async (...args) => sent.push(args),
  });
  assert.equal(sent.length, 1);
  assert.match(sent[0][1], /All tracked client groups have recent activity/);
});

test('failed Redis lookup does not send a misleading digest', async () => {
  let sends = 0;
  await assert.rejects(sendWeeklyActivityReport({
    now, reportChatId: 'main',
    listClientChats: async () => ({ veggiChats: [c('a', 'Client')], tplChats: [] }),
    getGroupActivity: async () => { throw new Error('Redis down'); },
    sendGroupMessage: async () => { sends++; },
  }), /Redis down/);
  assert.equal(sends, 0);
});

test('hundreds of inactive groups are retained in a single message', async () => {
  const sent = [];
  const chats = Array.from({ length: 500 }, (_, i) => c(String(i), `Client ${i} - 3PL`));
  await sendWeeklyActivityReport({
    now, reportChatId: 'main',
    listClientChats: async () => ({ veggiChats: [], tplChats: chats }),
    getGroupActivity: async () => ({ lastActivity: now - 8 * day, untracked: false }),
    sendGroupMessage: async (...args) => sent.push(args),
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1].split('\n').filter(line => line.startsWith('• ')).length, 500);
});
