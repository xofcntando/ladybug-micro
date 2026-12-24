/**
 * Message parsing helpers (pure, no Baileys dependency) — Android + LID safe.
 *
 * Android clients and Baileys v7 deliver messages in several wrappers and with
 * LID (@lid) addresses. These helpers unwrap every common container, pull text
 * out of every message type, and resolve a sender to a phone-number JID where
 * possible so owner/admin/sudo checks keep working.
 */

const SYSTEM_JID_PARTS = ['@broadcast', 'status.broadcast', '@newsletter'];

function isSystemJid(jid) {
  if (!jid || typeof jid !== 'string') return true;
  return SYSTEM_JID_PARTS.some((part) => jid.includes(part));
}

/** Unwrap ephemeral / view-once / document-with-caption / deviceSent / edited containers. */
function unwrapMessage(message) {
  let current = message;
  for (let i = 0; i < 8 && current && typeof current === 'object'; i += 1) {
    const next = (current.ephemeralMessage && current.ephemeralMessage.message)
      || (current.viewOnceMessage && current.viewOnceMessage.message)
      || (current.viewOnceMessageV2 && current.viewOnceMessageV2.message)
      || (current.viewOnceMessageV2Extension && current.viewOnceMessageV2Extension.message)
      || (current.documentWithCaptionMessage && current.documentWithCaptionMessage.message)
      || (current.deviceSentMessage && current.deviceSentMessage.message)
      || (current.editedMessage && current.editedMessage.message)
      || (current.ephemeralMessageV2 && current.ephemeralMessageV2.message);
    if (!next) break;
    current = next;
  }
  return current || null;
}

function contextOf(content) {
  if (!content || typeof content !== 'object') return null;
  for (const value of Object.values(content)) {
    if (value && typeof value === 'object' && value.contextInfo) return value.contextInfo;
  }
  return content.contextInfo || null;
}

function interactiveText(node) {
  if (!node || typeof node !== 'object') return '';
  const params = node.nativeFlowResponseMessage?.paramsJson
    || node.native_flow_response_message?.paramsJson;
  if (params) {
    try {
      const parsed = typeof params === 'string' ? JSON.parse(params) : params;
      return String(parsed?.id || parsed?.selectedId || parsed?.title || parsed?.display_text || '');
    } catch (_) { /* ignore */ }
  }
  return '';
}

/** Text body of an unwrapped message across every WhatsApp content type. */
function extractBody(content) {
  if (!content || typeof content !== 'object') return '';
  let body = '';
  if (typeof content.conversation === 'string') body = content.conversation;
  else if (content.extendedTextMessage) body = content.extendedTextMessage.text || '';
  else if (content.imageMessage) body = content.imageMessage.caption || '';
  else if (content.videoMessage) body = content.videoMessage.caption || '';
  else if (content.documentMessage) body = content.documentMessage.caption || '';
  else if (content.buttonsResponseMessage) {
    body = content.buttonsResponseMessage.selectedButtonId
      || content.buttonsResponseMessage.selectedDisplayText
      || '';
  } else if (content.templateButtonReplyMessage) {
    body = content.templateButtonReplyMessage.selectedId
      || content.templateButtonReplyMessage.selectedDisplayText
      || '';
  } else if (content.listResponseMessage) {
    body = content.listResponseMessage.title
      || content.listResponseMessage.singleSelectReply?.selectedRowId
      || content.listResponseMessage.description
      || '';
  } else if (content.interactiveResponseMessage) {
    body = interactiveText(content.interactiveResponseMessage);
  }
  return String(body || '').trim();
}

/** Normalise Baileys timestamps (number, Long, string) to milliseconds. */
function timestampMs(ts) {
  if (ts == null) return 0;
  let n = ts;
  if (typeof ts === 'object' && typeof ts.toNumber === 'function') {
    try { n = ts.toNumber(); } catch (_) { n = Number(ts); }
  }
  n = Number(n);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n < 1e12 ? n * 1000 : n;
}

function localPart(jid) {
  return String(jid || '').split(':')[0].split('@')[0];
}
const isPnJid = (jid) => typeof jid === 'string' && jid.endsWith('@s.whatsapp.net');
const isLidJid = (jid) => typeof jid === 'string' && (jid.endsWith('@lid') || jid.endsWith('@hosted.lid'));

// In-memory LID <-> PN cache, filled as messages arrive and from signalRepository.
const lidToPn = new Map();
const pnToLid = new Map();

function rememberMapping(a, b) {
  if (!a || !b) return;
  const aLid = isLidJid(a);
  const bLid = isLidJid(b);
  const aPn = isPnJid(a);
  const bPn = isPnJid(b);
  if (aLid && bPn) { lidToPn.set(localPart(a), b); pnToLid.set(localPart(b), a); }
  if (bLid && aPn) { lidToPn.set(localPart(b), a); pnToLid.set(localPart(a), b); }
  if (lidToPn.size > 5000) lidToPn.delete(lidToPn.keys().next().value);
  if (pnToLid.size > 5000) pnToLid.delete(pnToLid.keys().next().value);
}

function pnFromCache(lid) {
  if (!isLidJid(lid)) return null;
  return lidToPn.get(localPart(lid)) || null;
}
function lidFromCache(pn) {
  if (!isPnJid(pn)) return null;
  return pnToLid.get(localPart(pn)) || null;
}

/** Ask Baileys' signalRepository (or an injected resolver) for the PN behind a LID. */
async function lookupPn(sock, jid, resolver) {
  if (!isLidJid(jid)) return null;
  const cached = pnFromCache(jid);
  if (cached) return cached;
  try {
    if (typeof resolver === 'function') {
      const found = await resolver(jid);
      if (found) return isPnJid(found) ? found : `${localPart(found)}@s.whatsapp.net`;
    }
  } catch (_) { /* ignore */ }
  try {
    const map = sock?.signalRepository?.lidMapping;
    if (map && typeof map.getPNForLID === 'function') {
      const found = await map.getPNForLID(jid);
      if (found) return isPnJid(found) ? found : `${localPart(found)}@s.whatsapp.net`;
    }
  } catch (_) { /* ignore */ }
  return null;
}

/**
 * Resolve the sender of a message to a phone-number JID when possible.
 * Checks participantAlt / remoteJidAlt / senderPn first, then LID mappings.
 * Always returns a JID string; falls back to participant || remoteJid.
 */
async function resolveSenderJid(sock, msg, resolver) {
  const key = msg?.key || {};
  const content = unwrapMessage(msg?.message);
  const ctx = contextOf(content);
  const candidates = [
    key.participant,
    key.participantAlt,
    msg?.senderPn,
    key.remoteJidAlt,
    ctx?.participant,
    key.remoteJid,
  ].filter((v) => typeof v === 'string' && v.includes('@'));

  // Learn mappings from any LID/PN pair on the key.
  rememberMapping(key.participant, key.participantAlt);
  rememberMapping(key.remoteJid, key.remoteJidAlt);
  rememberMapping(key.participant, key.remoteJidAlt);
  rememberMapping(key.remoteJid, key.participantAlt);

  for (const c of candidates) {
    if (isPnJid(c)) return c;
  }
  for (const c of candidates) {
    if (!isLidJid(c)) continue;
    const pn = await lookupPn(sock, c, resolver);
    if (pn) {
      rememberMapping(c, pn);
      return pn;
    }
  }
  return key.participant || key.remoteJid || '';
}

/** Should this chat JID be ignored as a system/broadcast/newsletter address? */
function shouldIgnoreJid(jid) {
  return isSystemJid(jid);
}

module.exports = {
  isSystemJid,
  shouldIgnoreJid,
  unwrapMessage,
  extractBody,
  contextOf,
  interactiveText,
  timestampMs,
  localPart,
  isPnJid,
  isLidJid,
  rememberMapping,
  pnFromCache,
  lidFromCache,
  lookupPn,
  resolveSenderJid,
  _resetMappings: () => { lidToPn.clear(); pnToLid.clear(); },
};
