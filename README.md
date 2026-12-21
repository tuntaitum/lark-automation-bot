# Weekly client-group activity report

Set `ACTIVITY_REPORT_CHAT_ID` to the main company chat's `oc_...` ID in the bot service environment (e.g. Railway Variables). The bot must be a member of this chat. If the variable is missing, inactivity reporting is disabled and a warning is logged; other bot functions continue.

The report runs every Monday at 09:00 Bangkok time. It includes 3PL and Veggie Solution groups that have had no recorded human activity for at least seven days. Groups with missing timestamps are listed separately for review, and `/untrack` groups are excluded. `/track` still resets a group's activity timer. Sending a report does not reset any activity timestamps.

The process must be running at the scheduled time; run a single scheduler instance to avoid duplicate digests. The old reminder implementation wrote its own sends into `lastActivity`, so those pre-existing timestamps cannot be distinguished from human activity until new human messages arrive or seven days pass.

Run the offline tests with `node --test test/activityReport.test.js`.
