import { sendDirectMessage, sendGroupMessage, sendGroupMention, createGroupChat, getGroupInfo, renameGroupChat, pinMessage, listClientChats, disbandGroupChat, getGroupMembers, sendAuthCard, sendVoiceCard, sendSupplyRequestCard, supplyRequestSubmittedCard } from './lark/messenger.js';
import { copyTemplate, createNoteFile } from './lark/drive.js';
import { getUserTokens, setLastActivity, deleteLastActivity, untrackGroup, trackGroup, deleteUntracked, claimSupplyRequest } from './tokenStore.js';
import { getClientStory, formatStoryMessage, createSupplyRequestRecord, sendSupplyWorkflowWebhook, getVoiceRecord, getVoiceGroupChatId, updateVoiceGroupChatId, findVoiceRecordIdByChatId } from './lark/base.js';
import { createTask } from './lark/tasks.js';
import { getCompanyInfo, formatCompanyInfo } from './lark/dbd.js';

const TPL_TRIGGER_KEYWORD = '/3PL';
const VEGGIE_TRIGGER_KEYWORD = '/Veggie';
const HELP_KEYWORD = '/help';
const CSN_TRIGGER_KEYWORD = '/CSN';
const SNSHEET_TRIGGER_KEYWORD = '/SNsheet';
const GREETINGS_TRIGGER_KEYWORD = ['hello', 'hi', 'hey', 'หวัดดี', 'สวัสดี', 'สวัสดีครับ', 'สวัสดีค่ะ', 'Ni hao', '你好', '您好'];
const VOICEFORM_TRIGGER_KEYWORD = '/voiceform';
const VOICEINFO_TRIGGER_KEYWORD = '/voiceinfo';
const RENAME_TRIGGER_KEYWORD = '/rename';
const STORY_TRIGGER_KEYWORD = '/story';
const LISTGC_TRIGGER_KEYWORD = '/listgc';
const DISBAND_TRIGGER_KEYWORD = '/disband';
const QTASK_TRIGGER_KEYWORD = '/qtask';
const CINFO_TRIGGER_KEYWORD = '/cinfo';
const NOTEFILE_TRIGGER_KEYWORD = '/notefile';
const UNTRACK_TRIGGER_KEYWORD = '/untrack';
const TRACK_TRIGGER_KEYWORD = '/track';
const MAIN_SUPPLY_REQUEST_KEYWORD = '/supplyrequest';

const DEFAULT_VEGGIES_MEMBER_IDS = process.env.DEFAULT_VEGGIES_MEMBER_IDS
  ? process.env.DEFAULT_VEGGIES_MEMBER_IDS.split(',').map(id => id.trim())
  : [];

const DEFAULT_3PL_MEMBER_IDS = process.env.DEFAULT_3PL_MEMBER_IDS
  ? process.env.DEFAULT_3PL_MEMBER_IDS.split(',').map(id => id.trim())
  : [];

const CEO_USER_ID = process.env.CEO_USER_ID;
const BOT_OWNER_ID = process.env.BOT_OWNER_ID;

const SUPPLY_ASSIGNEE = '<at user_id="1g2bbee5">Name</at>';

export async function handleEvent(body) {
  try {
    const eventType = body?.header?.event_type;
    if (eventType !== 'im.message.receive_v1') {
      console.log('Ignoring event type:', eventType);
      return;
    }

    const event = body?.event;
    if (!event?.message) return;
    if (event.sender.sender_type === 'app') return;

    const messageContent = JSON.parse(event.message.content);
    const text = messageContent.text?.trim();
    const senderUserId = event.sender.sender_id.user_id;

    console.log('Chat type:', event.message.chat_type);
    console.log('Text:', text);

    // track last activity for client group chats
    if (event.message.chat_type === 'group') {
      const chatName = ''; 
      await setLastActivity(event.message.chat_id);
      
      // in group chats, only process messages that start with /
      if (!text || !text?.startsWith('/')) {
        return;
      }
    }

    console.log('Message received:', text);
    console.log('From user:', senderUserId);

    // /help
    if (text === HELP_KEYWORD) {
      const helpMessage = [
        '🤖 **Available Commands**',
        '',
        '🚛 **/3PL [ClientName]**',
        'Creates a 3PL group chat.',
        'Example: `/3PL Cogistics`',
        '',
        '🥦 **/Veggie [ClientName]**',
        'Creates a Veggie Solution group chat and Supply Knowledge Sheet.',
        'Example: `/Veggie Cogistics`',
        '',
        '📊 **/listgc**',
        'Lists all active Veggie Solution and 3PL client group chats.',
        '',
        '📌 */qtask [task info]* (DM only)',
        'Creates a quick task assigned to you due tomorrow.',
        'Example: `/qtask Call Tai about systems`',
        '',
        '📋 **/SNsheet** (in group chat)',
        'Creates a Supply Knowledge Sheet using the group name as client name.',
        '',
        '📋 **/notefile** (in group chat)',
        'Creates a Note File using the group name as client name.',
        '',
        '📋 **/voiceinfo** (in a Client Voice group)',
        'Resends the latest Voice card from Lark Base.',
        '',
        '📝 **/CSN** (in group chat)',
        'Tags CEO to create a CSN sheet for the client.',
        '',
        '📊 **/story [ClientName]** or **/story** (in group chat)',
        'Pulls tasks and story from the database for a client.',
        'Example: `/story Cogistics` or just `/story` in a client group',
        '',
        '✏️ **/rename [ClientName]** (in group chat)',
        'Renames the group chat while preserving the suffix (3PL or Veggie Solution).',
        'Example: `/rename Cogistics`',
        '',
        '🏢 */cinfo [juristic ID]* (in group chat)',
        'Pulls company info from DBD registry.',
        'Example: `/cinfo 0107555000023`',
        '',
        '🔕 */untrack* (in group chat)',
        'Disables inactivity reminders for this group without disbanding it.',
        '',
        '🔔 */track* (in group chat)',
        'Re-enables inactivity reminders for this group and resets the timer.',
        '',
        '🗑️ */disband* (in group chat)',
        'Disbands the current group chat and removes it from tracking.',
        '',
        '❓ **/help**',
        'Shows this list of commands.',
      ].join('\n');

      await sendDirectMessage(senderUserId, helpMessage);
      return;
    }

    // /3PL
    if (text?.startsWith(TPL_TRIGGER_KEYWORD)) {
      const clientName = text.replace(TPL_TRIGGER_KEYWORD, '').trim();

      if (!clientName) {
        await sendDirectMessage(senderUserId, '⚠️ Please include a client name — e.g. /3PL Cogistics');
        return;
      }

      const members = [...new Set([...DEFAULT_3PL_MEMBER_IDS, senderUserId, CEO_USER_ID])];

      // run in parallel
      const [fileLink, chatId] = await Promise.all([
        createNoteFile(clientName),
        createGroupChat(`${clientName} - 3PL`, members),
      ]);

      await sendGroupMessage(chatId, `👋 Group created for *${clientName}*, service: 3PL. `);
      const messageId = await sendGroupMessage(chatId, `📋 Note File created for *${clientName}*:\n${fileLink}`);
      await pinMessage(messageId);
      await sendDirectMessage(senderUserId, `✅ Done! 3PL group created for *${clientName}*.`);
      return;
    }

    // /Veggie
    if (text?.startsWith(VEGGIE_TRIGGER_KEYWORD)) {
      const clientName = text.replace(VEGGIE_TRIGGER_KEYWORD, '').trim();

      if (!clientName) {
        await sendDirectMessage(senderUserId, '⚠️ Please include a client name — e.g. /Veggie Cogistics');
        return;
      }

      const members = [...new Set([...DEFAULT_VEGGIES_MEMBER_IDS, senderUserId, CEO_USER_ID])];

      // run in parallel
      const [fileLink, chatId] = await Promise.all([
        createNoteFile(clientName),
        createGroupChat(`${clientName} - Veggie Solution`, members),
      ]);

      await sendGroupMessage(chatId, `👋 Group created for *${clientName}*, service: Veggie Solution. `);
      const messageId = await sendGroupMessage(chatId, `📋 Note File created for *${clientName}*:\n${fileLink}`);
      await pinMessage(messageId);
      await sendGroupMessage(chatId, `To create a supply knowledge sheet, type /SNsheet`);
      await sendDirectMessage(senderUserId, `✅ Done! Veggie Solution group created for *${clientName}*.`);
      return;
    }

    // /listgc — list all active client group chats (DM only)
    if (text === LISTGC_TRIGGER_KEYWORD && event.message.chat_type === 'p2p') {
      const { veggiChats, tplChats } = await listClientChats();

      const lines = ['📊 *Active Client Group Chats*', ''];

      lines.push(`🥦 *Veggie Solution (${veggiChats.length})*`);
      if (veggiChats.length === 0) {
        lines.push('None');
      } else {
        veggiChats.forEach(chat => lines.push(`• ${chat.name}`));
      }

      lines.push('');
      lines.push(`🚛 *3PL (${tplChats.length})*`);
      if (tplChats.length === 0) {
        lines.push('None');
      } else {
        tplChats.forEach(chat => lines.push(`• ${chat.name}`));
      }

      lines.push('');
      lines.push(`*Total: ${veggiChats.length + tplChats.length} active groups*`);

      await sendDirectMessage(senderUserId, lines.join('\n'));
      return;
    }

    // /qtask [task info] — create a quick task (DM only)
    if (text?.startsWith(QTASK_TRIGGER_KEYWORD) && event.message.chat_type === 'p2p') {
      const taskInfo = text.replace(QTASK_TRIGGER_KEYWORD, '').trim();

      if (!taskInfo) {
        await sendDirectMessage(senderUserId, '⚠️ Please include task info — e.g. /qtask Call SeaTech about pricing');
        return;
      }

      const userTokens = await getUserTokens(senderUserId);
      if (!userTokens) {
        await sendAuthCard(senderUserId);
        return;
      }

      const task = await createTask(taskInfo, senderUserId);
  
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const dueDateStr = tomorrow.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

      await sendDirectMessage(senderUserId, `✅ Task created!\n📌 *${taskInfo}*\n📅 Due: ${dueDateStr}`);
      return;
    }

    // /CSN — tag CEO to make CSN sheet (only works in group chats)
    if (event.message.chat_type === 'group' && text?.includes(CSN_TRIGGER_KEYWORD)) {
      const chatId = event.message.chat_id;
      await sendGroupMention(chatId, CEO_USER_ID, `Please create a CSN sheet for this client krub 🙏`);
      return;
    }

    // /SNsheet — create Supply Knowledge Sheet from group name (group chat only)
    if (event.message.chat_type === 'group' && text?.includes(SNSHEET_TRIGGER_KEYWORD)) {
      const chatId = event.message.chat_id;

      // get group name and extract client name
      const groupInfo = await getGroupInfo(chatId);
      const groupName = groupInfo.name;
      const clientName = groupName.split(' - ')[0].trim();

      console.log('Group name:', groupName);
      console.log('Extracted client name:', clientName);

      const fileLink = await copyTemplate(clientName);
      const messageId = await sendGroupMessage(event.message.chat_id, `📋 Supply Knowledge Sheet created for *${clientName}*:\n${fileLink}`);
      await pinMessage(messageId);

      return;
    }

    // /notefile — create Notes File from group name (group chat only)
    if (event.message.chat_type === 'group' && text?.includes(NOTEFILE_TRIGGER_KEYWORD)) {
      const chatId = event.message.chat_id;

      // get group name and extract client name
      const groupInfo = await getGroupInfo(chatId);
      const groupName = groupInfo.name;
      const clientName = groupName.split(' - ')[0].trim();

      console.log('Group name:', groupName);
      console.log('Extracted client name:', clientName);

      const fileLink = await createNoteFile(clientName);
      const messageId = await sendGroupMessage(event.message.chat_id, `📋 Note File created for *${clientName}*:\n${fileLink}`);
      await pinMessage(messageId);

      return;
    }

    // /rename [new name] — renames the clientName of the group chat (group chat only)
    if (event.message.chat_type === 'group' && text?.startsWith(RENAME_TRIGGER_KEYWORD)) {
      const newClientName = text.replace(RENAME_TRIGGER_KEYWORD, '').trim();

      if (!newClientName) {
        await sendGroupMessage(event.message.chat_id, '⚠️ Please include a new client name — e.g. /rename Cogistics');
        return;
      }

      // get current group name to extract suffix
      const groupInfo = await getGroupInfo(event.message.chat_id);
      const currentName = groupInfo.name;

      // extract suffix e.g. " - 3PL" or " - Veggie Solution"
      const suffixMatch = currentName.match(/ - (.+)$/);
      const suffix = suffixMatch ? ` - ${suffixMatch[1]}` : '';

      const newName = `${newClientName}${suffix}`;

      await renameGroupChat(event.message.chat_id, newName);
      await sendGroupMessage(event.message.chat_id, `✅ Group renamed to *${newName}*`);
      return;
    }

    // /story [clientName] or /story alone in group chat
    if (text?.startsWith(STORY_TRIGGER_KEYWORD)) {
      let clientName = text.replace(STORY_TRIGGER_KEYWORD, '').trim();

      // if no client name, use group chat name
      if (!clientName && event.message.chat_type === 'group') {
        const groupInfo = await getGroupInfo(event.message.chat_id);
        clientName = groupInfo.name.split(' - ')[0].trim();
        console.log('Using group name as client:', clientName);
      }

      if (!clientName) {
        await sendDirectMessage(senderUserId, '⚠️ Please include a client name — e.g. /story SeaTech');
        return;
      }

      console.log('Fetching story for:', clientName);

      const { taskRecords, storyRecords } = await getClientStory(clientName);
      const message = formatStoryMessage(clientName, taskRecords, storyRecords);

      if (event.message.chat_type === 'p2p') {
        await sendDirectMessage(senderUserId, message);
      } else {
        await sendGroupMessage(event.message.chat_id, message);
      }
      return;
    }

    // /disband — disband group chat (group only)
    if (event.message.chat_type === 'group' && text === DISBAND_TRIGGER_KEYWORD) {
      const chatId = event.message.chat_id;
      const groupInfo = await getGroupInfo(chatId);
      const groupName = groupInfo.name;
      const groupMembers = await getGroupMembers(chatId);

      await Promise.all(
        groupMembers.map(member =>
          sendDirectMessage(
          member.member_id,
          `Disbanded Group Chat: ${groupName}`
          )
        )
      );

      await sendGroupMessage(chatId, '👋 Disbanding this group. Goodbye!');
      await disbandGroupChat(chatId);
      await deleteLastActivity(chatId);
      await deleteUntracked(chatId);
      return;
    }

    // Greeting keywords in Bot's DM - triggers a response and sends the /help list
    if (GREETINGS_TRIGGER_KEYWORD.includes(text?.toLowerCase())) {
      const greetingReturnMessage = `👋 Hello, <at user_id="${senderUserId}"></at>. Type /help to see what I can do [Delighted]`;
      await sendDirectMessage(senderUserId, greetingReturnMessage);
      return;
    }

    // /voiceinfo — resend current Voice Data in the originating group only.
    if (text === VOICEINFO_TRIGGER_KEYWORD) {
      if (event.message.chat_type !== 'group') {
        await sendDirectMessage(senderUserId, 'Please use /voiceinfo in a Client Voice group.');
        return;
      }

      const chatId = event.message.chat_id;
      try {
        const recordId = await findVoiceRecordIdByChatId(chatId);
        if (!recordId) {
          await sendGroupMessage(chatId, 'No Client Voice record is linked to this group.');
          return;
        }

        await sendVoiceCard(chatId, recordId, { requireLinkedChat: true });
      } catch (error) {
        console.error('Voice info error:', error.message);
        await sendGroupMessage(chatId, 'Unable to retrieve the Voice record. Please try again later.');
      }
      return;
    }

    // /voiceform - sends user the client voice form link
    if (text === VOICEFORM_TRIGGER_KEYWORD) {
      await sendDirectMessage(senderUserId, `แบบสอบถามความต้องการเบื้องต้น Cogistics: [https://form.cogistics.co.th/form](https://form.cogistics.co.th/form)`);
      return;
    }

    // /cinfo [company juristic ID] - fetches company info from DBD API (group only)
    if (event.message.chat_type === 'group' && text?.startsWith(CINFO_TRIGGER_KEYWORD)) {
      const juristicId = text.replace(CINFO_TRIGGER_KEYWORD, '').trim();

      if (!juristicId) {
        await sendDirectMessage(senderUserId, '⚠️ Please include a company juristic ID — e.g. /cinfo 0105554000013');
        return;
      }

      const info = await getCompanyInfo(juristicId);
      const message = formatCompanyInfo(info);
      
      await sendGroupMessage(event.message.chat_id, message);
      return;
    }

    // /untrack — stop inactivity reminders for this group
    if (event.message.chat_type === 'group' && text === UNTRACK_TRIGGER_KEYWORD) {
      const chatId = event.message.chat_id;
      await untrackGroup(chatId);
      await sendGroupMessage(chatId, '🔕 Inactivity reminders have been disabled for this group. Type */track* to re-enable.');
      return;
    }

    // /track — resume inactivity reminders for this group
    if (event.message.chat_type === 'group' && text === TRACK_TRIGGER_KEYWORD) {
      const chatId = event.message.chat_id;
      await trackGroup(chatId);
      await setLastActivity(chatId); // reset timer from now
      await sendGroupMessage(chatId, '🔔 Inactivity reminders have been re-enabled for this group. Timer reset from now.');
      return;
    }

    // /supplyrequest — send supply request form as card message in group chat
    if (event.message.chat_type === 'group' && text === MAIN_SUPPLY_REQUEST_KEYWORD) {
      const chatId = event.message.chat_id;
      if (senderUserId !== CEO_USER_ID && senderUserId !== BOT_OWNER_ID) {
        const denied = '🚫 Only the CEO can create a supply base enquiry.';
        if (event.message.chat_type === 'p2p') await sendDirectMessage(senderUserId, denied);
        else await sendGroupMessage(chatId, denied);
        return;
      }

      await sendSupplyRequestCard(chatId, SUPPLY_ASSIGNEE);
      return;
    }

    // unrecognized command
    await sendDirectMessage(senderUserId, `❓ Unknown command. Type */help* to see available commands.`);

  } catch (error) {
    console.error('Bot error:', error.message);
    console.error('Stack:', error.stack);

    // notify bot owner if owner token is missing
    if (error.message.includes('Bot owner token not found')) {
      await sendAuthCard(BOT_OWNER_ID);
      return;
    }

    // other auth errors — send card to whoever triggered it
    if (error.message.includes('token') || error.message.includes('Unauthorized')) {
      await sendAuthCard(senderUserId);
      return;
    }
  }
}

// If Base cannot store the chat ID, keep the initial Voice flow working and
// give the owner the exact IDs needed to repair the association manually.
async function linkVoiceGroup(recordId, chatId) {
  try {
    await updateVoiceGroupChatId(recordId, chatId);
  } catch (error) {
    console.error('Voice group link failed:', recordId, chatId, error.message);
    await sendDirectMessage(
      BOT_OWNER_ID,
      `⚠️ Could not save Group Chat ID for Voice record ${recordId}. Please set Group Chat ID to ${chatId} in Base before using /voiceinfo.`
    ).catch(error => console.error('Voice link warning failed:', error.message));
  }
}

export async function handleNewVoice(body) {
  try {

    //Define Variables
    const clientName = body?.clientName;
    const solution = body?.solution;
    const recordId = body?.recordId ?? body?.recordID;
    if (typeof recordId !== 'string' || !/^rec[A-Za-z0-9]+$/.test(recordId)) {
      throw new Error('Voice webhook is missing a valid recordId');
    }

    // A repeated workflow run must not overwrite a previously linked group.
    const existingRecord = await getVoiceRecord(recordId);
    if (getVoiceGroupChatId(existingRecord)) {
      console.log('Voice already has a Group Chat ID; skipping group creation:', recordId);
      return;
    }

    if (solution === "Vegetable Industry Solutions")  {
      const members = [...new Set([...DEFAULT_VEGGIES_MEMBER_IDS, BOT_OWNER_ID, CEO_USER_ID])];
      const chatId = await createGroupChat(`${clientName} - Veggie Solution`, members);
      await linkVoiceGroup(recordId, chatId);

      await sendGroupMessage(chatId, `👋 Group created for *${clientName}*, service: Veggie Solution. \nTo create a supply knowledge sheet, type /SNsheet`);
      await sendDirectMessage(BOT_OWNER_ID, `✅ Done! Veggie Solution group created for *${clientName}*.`);
      const voiceCard = await sendVoiceCard(chatId, recordId);
      // const noteFileLink = await createNoteFile(clientName);
      // const noteFilemessage = await sendGroupMessage(chatId, `📋 Note File created for *${clientName}*:\n${noteFileLink}`);
      await pinMessage(voiceCard);
      // await pinMessage(noteFilemessage);
      return;
    } else {
      const members = [...new Set([...DEFAULT_3PL_MEMBER_IDS, BOT_OWNER_ID, CEO_USER_ID])];
      const chatId = await createGroupChat(`${clientName} - 3PL`, members);
      await linkVoiceGroup(recordId, chatId);
      
      await sendGroupMessage(chatId, `👋 Group created for *${clientName}*, service: 3PL.`);
      await sendDirectMessage(BOT_OWNER_ID, `✅ Done! 3PL group created for *${clientName}*.`);
      const voiceCard = await sendVoiceCard(chatId, recordId);
      // const noteFileLink = await createNoteFile(clientName);
      // const noteFilemessage = await sendGroupMessage(chatId, `📋 Note File created for *${clientName}*:\n${noteFileLink}`);
      await pinMessage(voiceCard);
      // await pinMessage(noteFilemessage);
      return;
    }

  } catch (error) {
    console.error('Bot error:', error.message);
    console.error('Stack:', error.stack);

    // notify bot owner if owner token is missing
    if (error.message.includes('Bot owner token not found')) {
      await sendAuthCard(BOT_OWNER_ID);
      return;
    }
  }
}

// Normalises "2026/08/01", "2026-08-01" or "2026-08-01 +0700" to "2026-08-01"
function parseDueDate(raw) {
  if (!raw) return '';
  const d = String(raw).replace(/\//g, '-').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

async function processSupplyRequest(values) {
  let step = 'creating Base record';
  try {
    const recordId = await createSupplyRequestRecord(values);

    step = 'sending workflow webhook';
    await sendSupplyWorkflowWebhook({ ...values, recordId });
  } catch (error) {
    console.error(`Supply request failed while ${step}:`, error.message);
    // The card already shows "submitted", so make sure the data isn't lost
    await sendDirectMessage(
      BOT_OWNER_ID,
      `⚠️ Supply request failed while ${step}: ${error.message}\n\n${JSON.stringify(values, null, 2)}`
    ).catch(() => {});
  }
}

// Must return the callback response body within ~3 seconds
export async function handleCardAction(event) {
  const value = event?.action?.value;
  if (value?.action !== 'supply_request') return {};

  console.log('Card action operator:', JSON.stringify(event.operator));

  // 1. Only the CEO may submit
  if (event.operator?.user_id !== CEO_USER_ID && event.operator?.user_id !== BOT_OWNER_ID) {
    return { toast: { type: 'error', content: 'Only the CEO can submit this form.' } };
  }

  // 2. Only one submission per card
  const messageId = event.context?.open_message_id;
  const claimed = await claimSupplyRequest(messageId);
  if (!claimed) {
    return { toast: { type: 'warning', content: 'This enquiry has already been submitted.' } };
  }

  // 3. Collect values
  const form = event.action.form_value || {};
  console.log('Supply request form_value:', JSON.stringify(form));

  const values = {
    product: form.product?.trim() || '',
    itemCode: form.item_code?.trim() || '',
    request: form.request?.trim() || '',
    assignedTo: SUPPLY_ASSIGNEE,
    dueDate: parseDueDate(form.due_date),
  };

  // 4. Save in the background so we answer inside the 3-second window
  processSupplyRequest(values);

  // 5. Replace the card with the read-only version
  return {
    toast: { type: 'success', content: 'Submitted' },
    card: { type: 'raw', data: supplyRequestSubmittedCard(values) },
  };
}