export type VoiceKind = 'text' | 'picture' | 'group' | 'voicemail' | 'missed-call';

export interface VoiceInfo {
  kind: VoiceKind;
  contact: string;
  text: string;
}

const TEXT_DOMAIN = '@txt.voice.google.com';
const NOREPLY = 'voice-noreply@google.com';

const SUBJECTS: [RegExp, VoiceKind][] = [
  [/^New text message from (.+)$/, 'text'],
  [/^New group message from (.+)$/, 'group'],
  [/^New voicemail from (.+)$/, 'voicemail'],
  [/^New missed call from (.+)$/, 'missed-call'],
];

const SNIPPET_PREFIX = /^Google Voice\.\s*/;
// Gmail joins blocks with ". ", so a footer match takes that period too
const FOOTERS = [/\.?\s*To respond to this text message/, /\.?\s*YOUR ACCOUNT ·/, /\.?\s*YOUR ACCOUNT$/];
const REPLY_PHRASE = 'To respond to this text message';
const REPLY_PHRASE_MIN = 'To respond'.length;
const VOICEMAIL_FOOTERS = [/\.?\s*play message\b/];
const PICTURE = /^(MMS Received)?\.?$/;
const PHONE_AFTER_NAME = /^(.*\S)\s+\(\d{3}\) \d{3}-\d{4}$/;

const isTextSender = (email: string | null | undefined) => (email ?? '').toLowerCase().endsWith(TEXT_DOMAIN);

export const isVoiceSender = (email: string | null | undefined) => isTextSender(email) || (email ?? '').toLowerCase() === NOREPLY;

export const parseSubject = (subject: string): { kind: VoiceKind; contact: string } | null => {
  const trimmed = subject.trim();
  for (const [pattern, kind] of SUBJECTS) {
    const match = trimmed.match(pattern);
    if (match) {
      return { kind, contact: match[1].replace(/\.$/, '').trim() };
    }
  }
  return null;
};

// Gmail can cut the snippet inside the footer; a short stub like "To" is more likely the text itself
const dropPartialFooter = (text: string) => {
  for (let length = REPLY_PHRASE.length; length >= REPLY_PHRASE_MIN; length--) {
    const stub = REPLY_PHRASE.slice(0, length);
    const before = text.slice(0, text.length - stub.length);
    if (text.endsWith(stub) && /(^|[.\s])$/.test(before)) {
      return before.replace(/[.\s]+$/, '');
    }
  }
  return text;
};

export const cutSnippet = (snippet: string, kind: VoiceKind = 'text'): string | null => {
  const body = snippet.replace(/^[\s\-–]+/, '');
  if (!SNIPPET_PREFIX.test(body)) {
    return null;
  }
  let text = body.replace(SNIPPET_PREFIX, '');
  const footers = kind === 'voicemail' ? [...VOICEMAIL_FOOTERS, ...FOOTERS] : FOOTERS;
  footers.forEach(footer => {
    const at = text.search(footer);
    if (at >= 0) {
      text = text.slice(0, at);
    }
  });
  return dropPartialFooter(text).trim();
};

const contactFromName = (name: string | null | undefined) => {
  const cleaned = (name ?? '').replace(/\s*\(SMS\)$/, '').trim();
  return cleaned && cleaned !== 'Google Voice' ? cleaned : '';
};

const contactFromSubjectText = (contact: string) => contact.match(PHONE_AFTER_NAME)?.[1] ?? contact;

const rowText = (kind: VoiceKind, contact: string, cut: string | null) => {
  switch (kind) {
    case 'group':
      return contact ? `Group message from ${contact}` : 'Group message';
    case 'missed-call':
      return 'Missed call';
    case 'voicemail':
      return cut || 'Voicemail';
    case 'picture':
      return 'Picture message';
    default:
      return cut ?? '';
  }
};

export const voiceInfo = ({
  fromEmail,
  fromName,
  subject,
  snippet,
}: {
  fromEmail?: string | null;
  fromName?: string | null;
  subject: string;
  snippet: string;
}): VoiceInfo | null => {
  if (!isVoiceSender(fromEmail)) {
    return null;
  }
  const parsed = parseSubject(subject);
  if (!parsed) {
    return null;
  }
  let { kind } = parsed;
  const contact = (isTextSender(fromEmail) && contactFromName(fromName)) || contactFromSubjectText(parsed.contact);
  const cut = cutSnippet(snippet, kind);
  if (kind === 'text' && cut !== null && PICTURE.test(cut)) {
    kind = 'picture';
  }
  return { kind, contact, text: rowText(kind, contact, cut) };
};

export const voiceUrl = (kind: VoiceKind, pathname: string) => {
  let page = 'messages';
  if (kind === 'voicemail') {
    page = 'voicemail';
  } else if (kind === 'missed-call') {
    page = 'calls';
  }
  const account = pathname.match(/^\/mail\/u\/(\d+)\//)?.[1] ?? '0';
  return `https://voice.google.com/u/${account}/${page}`;
};
