# Weekly client-group activity report

Set `ACTIVITY_REPORT_CHAT_ID` to the main company chat's `oc_...` ID in the bot service environment (e.g. Railway Variables). The bot must be a member of this chat. If the variable is missing, inactivity reporting is disabled and a warning is logged; other bot functions continue.

The report runs every Monday at 09:00 Bangkok time. It includes 3PL and Veggie Solution groups that have had no recorded human activity for at least seven days. Groups with missing timestamps are listed separately for review, and `/untrack` groups are excluded. `/track` still resets a group's activity timer. Sending a report does not reset any activity timestamps.

The process must be running at the scheduled time; run a single scheduler instance to avoid duplicate digests. The old reminder implementation wrote its own sends into `lastActivity`, so those pre-existing timestamps cannot be distinguished from human activity until new human messages arrive or seven days pass.

Run the offline tests with `node --test test/activityReport.test.js`.

# Refresh a Client Voice card

The Base workflow should continue to POST to `/voice-webhook` with its existing nested `body` object containing `clientName`, `solution` and the Voice Data `recordId` (`recordID` is accepted too). The ID must be the actual Voice Data record, not the ID of a linked Tasks or Story record. The existing delay and group-creation logic remain in place.

Create a plain Text column named exactly `Group Chat ID` in the Voice Data table. Lao Gong writes the new group's `oc_...` ID directly to that record using the Base Update Record API; no additional Base webhook automation or Redis mapping is needed. Only this column is updated. Lao Gong's tenant app needs Base edit permission and access to the table. If the write fails, the initial card still sends and the bot owner receives both IDs for manual repair. Before creating a group, the bot fetches its Voice record and skips creation if a Group Chat ID is already present (this does not make simultaneous webhook requests atomic).

The group-only `/voiceinfo` command searches Voice Data for an exact and unique Group Chat ID match. For pre-existing groups, an administrator can fill the column manually; do not assign the same chat ID to multiple records. No association is guessed from names. Disbanding a group leaves the recorded ID intact for historical tracking; clear it manually if intentionally creating a replacement group. Ensure any Base update-triggered automations do not retrigger group creation just because this column changes.

Both the initial pinned card and the group-only `/voiceinfo` command fetch the current record from Base. The command posts a new card (it does not replace or pin the old card). Missing, duplicate or changed associations and read errors produce a message without showing unrelated record data.

Existing `STORY_BASE_APP_TOKEN` and `VOICE_TABLE_ID` must identify the Voice Data table, and Lao Gong must have permission to read and edit it. The card uses Client and Cogistics Solution in its header, and renders only populated contact fields (ชื่อผู้ติดต่อ, อีเมลผู้ติดต่อ, เบอร์ผู้ติดต่อ) plus the three fields for the selected solution:

- Veggie: สินค้าที่กำลังตามหา, ปัญหาฝั่งลูกค้า, อธิบาย Solution.
- 3PL: (3PL) ความต้องการของลูกค้า, (3PL) สินค้ากับขนาดสินค้า, (3PL) จุดหมายปลายทางของสินค้า.

If no enquiry answers are available yet, the card prompts employees to refresh using `/voiceinfo`. Empty fields, date, historical extra information, the other solution's answers, and the raw LINE user ID are not displayed. The LINE ID remains in Base. Verify the exact field names in the actual Base before deploying. Send the card only to internal groups authorized to see client contact details.

Run the offline mocked Voice tests and existing activity tests with Node 22+ (module mocking enabled):

```sh
node --experimental-test-module-mocks --test test/voiceInfo.test.js test/activityReport.test.js
```

These tests do not contact real Lark or Redis. Test in a non-production group and Base before merging, including a partial form, completing it after the initial card is sent, and calling `/voiceinfo`. The existing webhook authentication and concurrent group-creation idempotency are outside this change.
