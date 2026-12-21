const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

// Monday 09:00 Bangkok = Monday 02:00 UTC (Thailand has no DST).
export function nextReportTime(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(2, 0, 0, 0);
  next.setUTCDate(next.getUTCDate() + (8 - next.getUTCDay()) % 7);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 7);
  return next;
}

export async function sendWeeklyActivityReport({
  reportChatId, listClientChats, getGroupActivity, sendGroupMessage,
  now = Date.now(),
}) {
  if (!reportChatId) throw new Error('ACTIVITY_REPORT_CHAT_ID is required');

  const { veggiChats, tplChats } = await listClientChats();
  const uniqueChats = new Map(
    [...veggiChats, ...tplChats].map(chat => [chat.chat_id, chat])
  );
  const inactive = [];
  const unknown = [];
  let trackedCount = 0;

  for (const chat of uniqueChats.values()) {
    if (chat.chat_id === reportChatId) continue;
    const { lastActivity, untracked } = await getGroupActivity(chat.chat_id);
    if (untracked) continue;
    trackedCount++;
    // Missing history was treated as inactivity by the old check; show it
    // separately since we cannot establish how long the chat has been quiet.
    if (!Number.isFinite(lastActivity) || lastActivity <= 0) {
      unknown.push(chat);
    } else if (now - lastActivity >= WEEK_MS) {
      inactive.push({ ...chat, days: Math.floor((now - lastActivity) / DAY_MS) });
    }
  }

  inactive.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
  unknown.sort((a, b) => a.name.localeCompare(b.name));
  const name = chat => chat.name.replace(/[\r\n]+/g, ' ');
  const lines = [
    '📋 Weekly Client Group Activity Report',
    `Tracked groups: ${trackedCount}`,
    `Inactive for 7+ days: ${inactive.length}`,
    `No recorded activity: ${unknown.length}`,
    '',
  ];

  if (inactive.length) {
    lines.push('Inactive groups (longest inactivity first):');
    for (const chat of inactive) lines.push(`• ${name(chat)} — ${chat.days} days`);
    lines.push('');
  }
  if (unknown.length) {
    lines.push('Groups with no recorded activity (please review):');
    for (const chat of unknown) lines.push(`• ${name(chat)}`);
    lines.push('');
  }
  if (!inactive.length && !unknown.length) {
    lines.push('✅ All tracked client groups have recent activity.');
  } else {
    lines.push('Please review whether these clients need follow-up. Use /untrack or /disband in the relevant client group if appropriate.');
  }

  // Send once to the company chat; never write or reset activity timestamps.
  await sendGroupMessage(reportChatId, lines.join('\n'));
  return { trackedCount, inactiveCount: inactive.length, unknownCount: unknown.length };
}

export function scheduleWeeklyActivityReport(runReport) {
  const next = nextReportTime();
  console.log(`Weekly activity report scheduled for ${next.toISOString()} (Monday 9am Bangkok)`);
  setTimeout(async () => {
    try {
      const result = await runReport();
      console.log('Weekly activity report sent:', result);
    } catch (error) {
      console.error('Weekly activity report failed:', error.message);
    } finally {
      // Recalculate instead of drifting by the execution duration.
      scheduleWeeklyActivityReport(runReport);
    }
  }, Math.max(0, next - Date.now()));
}
