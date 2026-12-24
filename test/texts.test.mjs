import assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './compiled.mjs';

const { cutSnippet, genericGroupText, isVoiceSender, openedGroupText, parseSubject, voiceInfo, voiceUrl } = await load('content/voice/texts.js');

const TEXT_FROM = '15550100.15550123.abcdefgh@txt.voice.google.com';
const NOREPLY = 'voice-noreply@google.com';
const FOOTER = " YOUR ACCOUNT · HELP CENTER · HELP FORUM. This email was sent to you because you indicated that you'd like to receive email notifications.";
const REPLY_FOOTER = `. To respond to this text message, reply to this email or visit Google Voice.${FOOTER}`;

test('1:1 text from a contact: contact from the sender name, text from the snippet', () => {
  assert.deepEqual(
    voiceInfo({
      fromEmail: TEXT_FROM,
      fromName: 'Pat Example (SMS)',
      subject: 'New text message from Pat Example (555) 010-0123',
      snippet: ` - Google Voice. Running late, see you at 6${REPLY_FOOTER}`,
    }),
    { kind: 'text', contact: 'Pat Example', text: 'Running late, see you at 6' }
  );
});

test('1:1 text from a number with no contact: the number is the contact', () => {
  assert.deepEqual(
    voiceInfo({
      fromEmail: TEXT_FROM,
      fromName: '(555) 010-0145',
      subject: 'New text message from (555) 010-0145',
      snippet: `Google Voice. Your table is ready${REPLY_FOOTER}`,
    }),
    { kind: 'text', contact: '(555) 010-0145', text: 'Your table is ready' }
  );
});

test('1:1 text with a raw-address sender name falls back to the subject, phone dropped', () => {
  const info = voiceInfo({
    fromEmail: TEXT_FROM,
    fromName: 'Google Voice',
    subject: 'New text message from Pat Example (555) 010-0123',
    snippet: `Google Voice. hi${REPLY_FOOTER}`,
  });
  assert.equal(info.contact, 'Pat Example');
});

test('short code text: from the noreply address, the code is the contact', () => {
  assert.deepEqual(
    voiceInfo({
      fromEmail: NOREPLY,
      fromName: 'Google Voice',
      subject: 'New text message from 55501',
      snippet: `Google Voice. Your code is 000000${REPLY_FOOTER}`,
    }),
    { kind: 'text', contact: '55501', text: 'Your code is 000000' }
  );
});

test('group text: a fixed line with the sender, the generic notice is never shown', () => {
  assert.deepEqual(
    voiceInfo({
      fromEmail: NOREPLY,
      fromName: 'Google Voice',
      subject: 'New group message from Sam Sample.',
      snippet: `Google Voice. You have received a new group message on your Google Voice number. To view this conversation and respond, launch Google Voice${FOOTER}`,
    }),
    { kind: 'group', contact: 'Sam Sample', text: 'Group message from Sam Sample' }
  );
});

test('group text: a found message becomes the row text, the contact stays, and the lookup gets the contact', () => {
  const asked = [];
  const base = { fromEmail: NOREPLY, fromName: 'Google Voice', subject: 'New group message from Sam Sample.', snippet: ` - Google Voice. You have received a new group message${FOOTER}` };
  assert.deepEqual(voiceInfo({ ...base, groupText: contact => (asked.push(contact), 'Dinner at 7?') }), { kind: 'group', contact: 'Sam Sample', text: 'Dinner at 7?' });
  assert.deepEqual(asked, ['Sam Sample']);
  assert.equal(voiceInfo({ ...base, groupText: () => null }).text, 'Group message from Sam Sample');
  assert.equal(voiceInfo({ ...base, groupText: () => '' }).text, 'Group message from Sam Sample');
  assert.equal(voiceInfo(base).text, 'Group message from Sam Sample');
});

test('group text lookup is only for group rows: a 1:1 text never asks', () => {
  let asked = 0;
  const info = voiceInfo({ fromEmail: TEXT_FROM, fromName: 'Pat Example (SMS)', subject: 'New text message from Pat Example (555) 010-0123', snippet: ` - Google Voice. Hi${REPLY_FOOTER}`, groupText: () => (asked++, 'x') });
  assert.equal(info.text, 'Hi');
  assert.equal(asked, 0);
});

test('group text whose snippet lacks the Voice prefix is still a group', () => {
  const info = voiceInfo({
    fromEmail: NOREPLY,
    subject: 'New group message from Sam Sample.',
    snippet: 'You have received a new group message on your Google Voice number.',
  });
  assert.equal(info.kind, 'group');
});

test('voicemail with a transcript: the transcript is the text', () => {
  assert.deepEqual(
    voiceInfo({
      fromEmail: NOREPLY,
      fromName: 'Google Voice',
      subject: 'New voicemail from (555) 010-0167',
      snippet: `Google Voice. Hi it's the dentist calling to confirm Tuesday. play message ·${FOOTER}`,
    }),
    { kind: 'voicemail', contact: '(555) 010-0167', text: "Hi it's the dentist calling to confirm Tuesday" }
  );
});

test('voicemail with no transcript: a fixed line', () => {
  const info = voiceInfo({ fromEmail: NOREPLY, subject: 'New voicemail from Pat Example', snippet: `Google Voice. play message ·${FOOTER}` });
  assert.deepEqual(info, { kind: 'voicemail', contact: 'Pat Example', text: 'Voicemail' });
});

test("missed call: a fixed line, the greeting with the owner's name is never shown", () => {
  assert.deepEqual(
    voiceInfo({
      fromEmail: NOREPLY,
      subject: 'New missed call from Pat Example.',
      snippet: `Google Voice. Hello Alex Owner,. You missed a call from Pat Example (555) 010-0123. call back ·${FOOTER}`,
    }),
    { kind: 'missed-call', contact: 'Pat Example', text: 'Missed call' }
  );
});

test('MMS: "MMS Received." and an empty text are picture messages', () => {
  const subject = 'New text message from Pat Example (555) 010-0123';
  assert.deepEqual(voiceInfo({ fromEmail: TEXT_FROM, fromName: 'Pat Example (SMS)', subject, snippet: `Google Voice. MMS Received.${REPLY_FOOTER}` }), {
    kind: 'picture',
    contact: 'Pat Example',
    text: 'Picture message',
  });
  assert.equal(voiceInfo({ fromEmail: TEXT_FROM, fromName: 'Pat Example (SMS)', subject, snippet: `Google Voice. .${REPLY_FOOTER}` }).kind, 'picture');
});

test('MMS with text and a picture shows the text', () => {
  const info = voiceInfo({
    fromEmail: TEXT_FROM,
    fromName: 'Pat Example (SMS)',
    subject: 'New text message from Pat Example',
    snippet: `Google Voice. look at this${REPLY_FOOTER}`,
  });
  assert.deepEqual(info, { kind: 'text', contact: 'Pat Example', text: 'look at this' });
});

test('not Voice: another google.com sender, a lookalike domain, no sender', () => {
  const subject = 'New text message from Pat Example';
  const snippet = 'Google Voice. hi';
  assert.equal(voiceInfo({ fromEmail: 'no-reply@accounts.google.com', subject, snippet }), null);
  assert.equal(voiceInfo({ fromEmail: 'someone@txt.voice.google.com.example.net', subject, snippet }), null);
  assert.equal(voiceInfo({ fromEmail: null, subject, snippet }), null);
  assert.equal(isVoiceSender('VOICE-NOREPLY@GOOGLE.COM'), true);
});

test('the sender alone is not enough: a txt.voice address with a subject that is not a Voice one is left alone', () => {
  assert.equal(voiceInfo({ fromEmail: TEXT_FROM, fromName: 'Pat Example (SMS)', subject: 'Lunch?', snippet: 'Google Voice. hi' }), null);
});

test('the subject alone is not enough: a Voice-looking subject from another sender is left alone', () => {
  assert.equal(voiceInfo({ fromEmail: 'pat@example.com', subject: 'New text message from Pat Example', snippet: 'Google Voice. hi' }), null);
});

test('noreply mail with an unknown subject (an account notice) is left alone', () => {
  assert.equal(voiceInfo({ fromEmail: NOREPLY, subject: 'Your Google Voice number is expiring', snippet: 'Google Voice. ...' }), null);
});

test('subject parsing: each kind, trailing period dropped, unknown shape is null', () => {
  assert.deepEqual(parseSubject('New text message from (555) 010-0145'), { kind: 'text', contact: '(555) 010-0145' });
  assert.deepEqual(parseSubject('New group message from Sam Sample.'), { kind: 'group', contact: 'Sam Sample' });
  assert.deepEqual(parseSubject('  New voicemail from Pat Example  '), { kind: 'voicemail', contact: 'Pat Example' });
  assert.deepEqual(parseSubject('New missed call from (555) 010-0123.'), { kind: 'missed-call', contact: '(555) 010-0123' });
  assert.equal(parseSubject('Re: New text message from Pat'), null);
  assert.equal(parseSubject('Lunch?'), null);
});

test('snippet cut: prefix and dash stripped, each footer cut, Gmail\'s "..." kept, no prefix is null', () => {
  assert.equal(cutSnippet(` - Google Voice. ok${REPLY_FOOTER}`), 'ok');
  assert.equal(cutSnippet(`Google Voice. ok${FOOTER}`), 'ok');
  assert.equal(cutSnippet('Google Voice. a very long message that Gmail cut short...'), 'a very long message that Gmail cut short...');
  assert.equal(cutSnippet('Google Voice. play message is a phrase in a text', 'text'), 'play message is a phrase in a text');
  assert.equal(cutSnippet(`Google Voice. transcript here. play message ·${FOOTER}`, 'voicemail'), 'transcript here');
  assert.equal(cutSnippet('Forwarded message from Google Voice'), null);
  assert.equal(cutSnippet(''), null);
});

test('snippet cut inside the reply footer: the stub goes, from "To respond" on, and only at the very end', () => {
  const stubs = ['To respond', 'To respond to', 'To respond to this te', 'To respond to this text messag'];
  stubs.forEach(stub => assert.equal(cutSnippet(`Google Voice. see you at six. ${stub}`), 'see you at six', stub));
  assert.equal(cutSnippet('Google Voice. To respond'), '');
  assert.equal(cutSnippet('Google Voice. see you at six To respond to this text message'), 'see you at six');
  ['I need to', 'Go To', 'Get back to', 'To', 'To respon', 'Pro to respond'].forEach(text => {
    assert.equal(cutSnippet(`Google Voice. ${text}`), text, text);
  });
  assert.equal(cutSnippet('Google Voice. please To respond'), 'please');
});

test('Open in Voice URL: page by kind, account from the Gmail path, no account in the path falls back to 0', () => {
  assert.equal(voiceUrl('text', '/mail/u/1/'), 'https://voice.google.com/u/1/messages');
  assert.equal(voiceUrl('group', '/mail/u/0/'), 'https://voice.google.com/u/0/messages');
  assert.equal(voiceUrl('picture', '/mail/u/2/'), 'https://voice.google.com/u/2/messages');
  assert.equal(voiceUrl('voicemail', '/mail/u/0/'), 'https://voice.google.com/u/0/voicemail');
  assert.equal(voiceUrl('missed-call', '/mail/u/0/'), 'https://voice.google.com/u/0/calls');
  assert.equal(voiceUrl('text', '/mail/'), 'https://voice.google.com/u/0/messages');
  assert.equal(voiceUrl('text', '/mail/u/../x'), 'https://voice.google.com/u/0/messages');
});

test('opened group email: the found text, asked with the contact from the subject and the header minute', () => {
  const asked = [];
  const lookup = (contact, minute) => (asked.push([contact, minute]), 'Dinner at 7?');
  const base = { fromEmail: NOREPLY, subject: 'New group message from Sam Sample.', minute: 29_700_000, lookup };
  assert.equal(openedGroupText(base), 'Dinner at 7?');
  assert.deepEqual(asked, [['Sam Sample', 29_700_000]]);
});

test('opened group email: no match, an empty answer or no header time leaves the generic body', () => {
  const base = { fromEmail: NOREPLY, subject: 'New group message from Sam Sample.', minute: 29_700_000 };
  assert.equal(openedGroupText({ ...base, lookup: () => null }), null);
  assert.equal(openedGroupText({ ...base, lookup: () => '' }), null);
  assert.equal(openedGroupText({ ...base, lookup: () => 'Dinner at 7?', minute: null }), null);
  assert.equal(genericGroupText('Sam Sample'), 'Group message from Sam Sample');
});

test('opened email that is not a group message never asks', () => {
  let asked = 0;
  const lookup = () => (asked++, 'Dinner at 7?');
  const base = { minute: 29_700_000, lookup };
  assert.equal(openedGroupText({ ...base, fromEmail: NOREPLY, subject: 'New voicemail from Sam Sample' }), null);
  assert.equal(openedGroupText({ ...base, fromEmail: TEXT_FROM, subject: 'New text message from Sam Sample (555) 010-0123' }), null);
  assert.equal(openedGroupText({ ...base, fromEmail: 'someone@example.com', subject: 'New group message from Sam Sample.' }), null);
  assert.equal(asked, 0);
});
