import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.STORY_BASE_APP_TOKEN = 'test-base';
process.env.VOICE_TABLE_ID = 'test-table';
process.env.BOT_OWNER_ID = 'owner';
process.env.CEO_USER_ID = 'ceo';
process.env.VOICE_DATE_FIELD = 'Date';
process.env.LARK_FOOD_NEEDS_FIELD = '(3PL) ความต้องการของลูกค้า';

const noop = async () => {};
// Mock external dependencies only; exercise the actual Base, messenger, and bot code.
mock.module('../src/tokenStore.js', { namedExports: {
  getUserTokens: noop, setLastActivity: noop, deleteLastActivity: noop,
  untrackGroup: noop, trackGroup: noop, deleteUntracked: noop, claimSupplyRequest: noop,
} });
mock.module('../src/lark/auth.js', { namedExports: {
  getTenantAccessToken: async () => 'test-token', refreshUserToken: noop,
} });
mock.module('../src/lark/drive.js', { namedExports: { copyTemplate: noop, createNoteFile: noop } });
mock.module('../src/lark/tasks.js', { namedExports: { createTask: noop } });
mock.module('../src/lark/dbd.js', { namedExports: { getCompanyInfo: noop, formatCompanyInfo: noop } });

const { handleNewVoice, handleEvent } = await import('../src/bot.js');
const { sendVoiceCard } = await import('../src/lark/messenger.js');
const { getVoiceRecord, findVoiceRecordIdByChatId } = await import('../src/lark/base.js');

const records = new Map();
const messages = [], reads = [], pins = [], chats = [], writes = [], searches = [];
let failNextWrite = false;
let failNextRead = false;
const ok = data => new Response(JSON.stringify({ code: 0, data }));
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  if (url.pathname.endsWith('/records/search')) {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(url.searchParams.get('page_size'), '2');
    const body = JSON.parse(options.body);
    const chatId = body.filter.conditions[0].value[0];
    assert.deepEqual(body, {
      field_names: ['Group Chat ID'],
      filter: { conjunction: 'and', conditions: [
        { field_name: 'Group Chat ID', operator: 'is', value: [chatId] },
      ] },
    });
    searches.push(chatId);
    const matches = Array.from(records)
      .filter(([, fields]) => fields['Group Chat ID'] === chatId)
      .map(([record_id, fields]) => ({
        record_id, fields: { 'Group Chat ID': [{ text: fields['Group Chat ID'] }] },
      }));
    return ok({ items: matches.slice(0, 2), total: matches.length, has_more: matches.length > 2 });
  }
  if (url.pathname.includes('/records/')) {
    const id = url.pathname.split('/').at(-1);
    if (options.method === 'PUT') {
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      const body = JSON.parse(options.body);
      assert.deepEqual(Object.keys(body.fields), ['Group Chat ID']);
      writes.push({ id, ...body.fields });
      if (failNextWrite) {
        failNextWrite = false;
        return new Response(JSON.stringify({ code: 1, msg: 'Field not found' }), { status: 400 });
      }
      Object.assign(records.get(id), body.fields);
      return ok({ record: { record_id: id, fields: records.get(id) } });
    }
    reads.push(id);
    if (failNextRead) {
      failNextRead = false;
      return new Response(JSON.stringify({ code: 1, msg: 'Record not found' }), { status: 404 });
    }
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    return records.has(id)
      ? ok({ record: { record_id: id, fields: records.get(id) } })
      : new Response(JSON.stringify({ code: 1, msg: 'Record not found' }), { status: 404 });
  }
  if (url.pathname.endsWith('/chats') && options.method === 'POST') {
    const chatId = 'oc_test' + (chats.length + 1);
    chats.push({ chatId, ...JSON.parse(options.body) });
    return ok({ chat_id: chatId });
  }
  if (url.pathname.endsWith('/messages')) {
    const body = JSON.parse(options.body);
    messages.push({ ...body, content: JSON.parse(body.content) });
    return ok({ message_id: 'om_test' + messages.length });
  }
  if (url.pathname.endsWith('/pins')) {
    pins.push(JSON.parse(options.body).message_id);
    return ok({});
  }
  throw new Error('Unexpected external call: ' + url);
};
const cardMessages = () => messages.filter(m => m.msg_type === 'interactive');
const event = (chatId, text = '/voiceinfo', chatType = 'group') => ({
  header: { event_type: 'im.message.receive_v1' },
  event: {
    sender: { sender_type: 'user', sender_id: { user_id: 'employee' } },
    message: { chat_type: chatType, chat_id: chatId, content: JSON.stringify({ text }) },
  },
});
const baseFields = solution => ({
  Client: [{ text: 'Test client' }],
  Date: Date.parse('2026-12-22T00:00:00+07:00'),
  'Cogistics Solution': solution,
});

test('initial 3PL card fetches current Base data, refresh reads same record again without creating or pinning a group', async () => {
  records.set('recFood', {
    ...baseFields('Food Pipeline Solutions'),
    '(3PL) สินค้ากับขนาดสินค้า': 'Frozen fruit',
  });
  await handleNewVoice({ recordId: 'recFood', clientName: 'Test client', solution: 'Food Pipeline Solutions', tplProduct: 'OLD SNAPSHOT' });
  const chatId = chats.at(-1).chatId;
  assert.equal(records.get('recFood')['Group Chat ID'], chatId);
  assert.deepEqual(writes.at(-1), { id: 'recFood', 'Group Chat ID': chatId });
  assert.equal(records.get('recFood')['(3PL) สินค้ากับขนาดสินค้า'], 'Frozen fruit');
  assert.equal(reads.at(-1), 'recFood');
  let card = JSON.stringify(cardMessages().at(-1).content);
  assert.match(card, /Frozen fruit/);
  assert.doesNotMatch(card, /OLD SNAPSHOT/);
  assert.match(card, /Requirements:\*\* -/);
  assert.match(card, /record=recFood/);
  const chatCount = chats.length, pinCount = pins.length, readCount = reads.length;

  records.get('recFood')['(3PL) ความต้องการของลูกค้า'] = 'Frozen storage';
  records.get('recFood')['(3PL) จุดหมายปลายทางของสินค้า'] = 'Modern Trade: Makro; Factories: ABC';
  await handleEvent(event(chatId));
  card = JSON.stringify(cardMessages().at(-1).content);
  assert.equal(cardMessages().at(-1).receive_id, chatId);
  assert.match(card, /Frozen storage/);
  assert.match(card, /Modern Trade: Makro; Factories: ABC/);
  assert.equal(reads.length, readCount + 1);
  assert.equal(searches.at(-1), chatId);
  assert.equal(chats.length, chatCount);
  assert.equal(pins.length, pinCount);
});

test('Veggie uses live product, pain points, help and legacy extra info', async () => {
  records.set('recVeg', {
    ...baseFields('Vegetable Industry Solutions'),
    'สินค้าที่กำลังตามหา': [{ text: 'Mango' }],
    'ปัญหาฝั่งลูกค้า': ['NPD', 'Quality'],
    'อธิบาย Solution': 'Find supplier',
    'ข้อมูลเพิ่มเติม': 'Historical note',
  });
  await handleNewVoice({ recordID: 'recVeg', clientName: 'Test client', solution: 'Vegetable Industry Solutions' });
  const chatId = chats.at(-1).chatId;
  assert.equal(records.get('recVeg')['Group Chat ID'], chatId);
  const card = JSON.stringify(cardMessages().at(-1).content);
  for (const value of ['Mango', 'NPD, Quality', 'Find supplier', 'Historical note', '22 Dec 2026', 'record=recVeg']) assert.ok(card.includes(value), value);
  assert.equal(cardMessages().at(-1).content.header.template, 'green');
});

test('missing association and direct message do not read or disclose any Voice data', async () => {
  const readCount = reads.length, cardCount = cardMessages().length;
  await handleEvent(event('oc_unlinked'));
  assert.match(messages.at(-1).content.text, /No Client Voice record/);
  await handleEvent(event('oc_dm', '/voiceinfo', 'p2p'));
  assert.match(messages.at(-1).content.text, /in a Client Voice group/);
  assert.equal(reads.length, readCount);
  assert.equal(cardMessages().length, cardCount);
});

test('missing record ID prevents group creation; deleted record does not send stale card', async () => {
  const count = chats.length, cardCount = cardMessages().length;
  await handleNewVoice({ clientName: 'Missing id', solution: 'Food Pipeline Solutions' });
  assert.equal(chats.length, count);
  records.set('recDeleted', { ...baseFields('Food Pipeline Solutions'), 'Group Chat ID': 'oc_deleted' });
  failNextRead = true;
  await handleEvent(event('oc_deleted'));
  assert.match(messages.at(-1).content.text, /Unable to retrieve/);
  assert.equal(cardMessages().length, cardCount);
  await assert.rejects(getVoiceRecord('bad/id'), /Invalid Voice record ID/);
});

test('unknown solution cannot be mislabeled as a 3PL card', async () => {
  records.set('recBad', baseFields('Unknown'));
  const cardCount = cardMessages().length;
  await assert.rejects(sendVoiceCard('oc_test', 'recBad'), /unknown Cogistics Solution/);
  assert.equal(cardMessages().length, cardCount);
});

test('existing groups can be linked manually in Base and refresh without creating a group', async () => {
  records.set('recOld', {
    ...baseFields('Vegetable Industry Solutions'),
    'Group Chat ID': 'oc_existing',
    'สินค้าที่กำลังตามหา': 'Peas',
  });
  const count = chats.length;
  await handleEvent(event('oc_existing'));
  assert.equal(cardMessages().at(-1).receive_id, 'oc_existing');
  assert.match(JSON.stringify(cardMessages().at(-1).content), /Peas/);
  assert.equal(chats.length, count);
});

test('ambiguous Group Chat IDs fail closed and cannot disclose either voice', async () => {
  records.set('recDuplicate1', { ...baseFields('Food Pipeline Solutions'), 'Group Chat ID': 'oc_duplicate' });
  records.set('recDuplicate2', { ...baseFields('Food Pipeline Solutions'), 'Group Chat ID': 'oc_duplicate' });
  const count = cardMessages().length, readsBefore = reads.length;
  await handleEvent(event('oc_duplicate'));
  assert.match(messages.at(-1).content.text, /Unable to retrieve/);
  assert.equal(cardMessages().length, count);
  assert.equal(reads.length, readsBefore);
  await assert.rejects(findVoiceRecordIdByChatId('oc_duplicate'), /Multiple Voice records/);
});

test('a repeated webhook with a saved group ID does not create another chat', async () => {
  const count = chats.length, writeCount = writes.length;
  await handleNewVoice({ recordId: 'recFood', clientName: 'Test client', solution: 'Food Pipeline Solutions' });
  assert.equal(chats.length, count);
  assert.equal(writes.length, writeCount);
});

test('a failed chat-ID write warns the owner but still sends the initial Voice card', async () => {
  records.set('recLinkFail', { ...baseFields('Food Pipeline Solutions') });
  failNextWrite = true;
  await handleNewVoice({ recordId: 'recLinkFail', clientName: 'Test client', solution: 'Food Pipeline Solutions' });
  const chatId = chats.at(-1).chatId;
  assert.equal(records.get('recLinkFail')['Group Chat ID'], undefined);
  assert.equal(cardMessages().at(-1).receive_id, chatId);
  assert.ok(messages.some(m => m.receive_id === 'owner' && m.content.text?.includes('recLinkFail') && m.content.text?.includes(chatId)));
  await handleEvent(event(chatId));
  assert.match(messages.at(-1).content.text, /No Client Voice record/);
});

test('if the association changes between search and card fetch, the card is not sent', async () => {
  records.set('recMoved', { ...baseFields('Food Pipeline Solutions'), 'Group Chat ID': 'oc_new' });
  const count = cardMessages().length;
  await assert.rejects(sendVoiceCard('oc_old', 'recMoved', { requireLinkedChat: true }), /no longer linked/);
  assert.equal(cardMessages().length, count);
});
