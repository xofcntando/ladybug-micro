/**
 * Adapters - one pacing core, many WhatsApp clients.
 *
 *   const { wrap } = require('ladybug-micro/src/adapters');
 *   client = wrap(client);          // auto-detects Baileys or whatsapp-web.js
 *   client = wrap(client, 'generic', { sendText, setTyping, markRead });
 *
 * Every adapter returns an object that behaves like the original and also
 * exposes `.micro.onIncoming(msg)` so you can start the typing indicator the
 * moment a command begins.
 */
const h = require('./humanize');

function detect(c) {
  if (c && typeof c.sendPresenceUpdate === 'function' && typeof c.sendMessage === 'function') return 'baileys';
  if (c && typeof c.getChatById === 'function' && typeof c.sendMessage === 'function') return 'wwebjs';
  return 'generic';
}

/** Baileys and forks (WhiskeySockets, itsukichan, etc.). */
function baileys(sock) {
  const w = h.humanizeSocket(sock);
  w.micro = { onIncoming: (msg, info) => h.onIncoming(sock, msg, info) };
  return w;
}

/** whatsapp-web.js: sendMessage(chatId, content, opts), chat.sendStateTyping(). */
function wwebjs(client) {
  const shim = {
    sendPresenceUpdate: async (type, jid) => {
      const chat = await client.getChatById(jid);
      if (type === 'composing') return chat.sendStateTyping();
      if (type === 'recording') return chat.sendStateRecording();
      return chat.clearState();
    },
    readMessages: async (keys) => {
      for (const k of keys) { const chat = await client.getChatById(k.remoteJid); await chat.sendSeen(); }
    },
    sendMessage: (jid, content, opts) => {
      const body = typeof content === 'string' ? content : content.text ?? content.caption ?? '';
      return client.sendMessage(jid, body, opts);
    },
  };
  const paced = h.humanizeSocket(shim);
  const proxy = Object.create(client);
  proxy.sendMessage = (jid, content, opts) =>
    paced.sendMessage(jid, typeof content === 'string' ? { text: content } : content, opts);
  proxy.micro = {
    // wwebjs message -> Baileys-style key
    onIncoming: (m, info) => h.onIncoming(shim, { key: { remoteJid: m.from, fromMe: m.fromMe, id: m.id?._serialized || m.id?.id, participant: m.author } }, { sender: m.author || m.from, ...info }),
  };
  return proxy;
}

/** Any other client: you give three tiny functions. */
function generic({ sendText, setTyping, markRead }) {
  const shim = {
    sendMessage: (jid, c, o) => sendText(jid, c.text ?? c.caption ?? '', o),
    sendPresenceUpdate: async (t, jid) => setTyping && setTyping(jid, t),
    readMessages: async (keys) => markRead && markRead(keys),
  };
  const paced = h.humanizeSocket(shim);
  return {
    send: (jid, text, opts) => paced.sendMessage(jid, { text }, opts),
    micro: { onIncoming: (msg, info) => h.onIncoming(shim, msg, info) },
  };
}

function wrap(client, kind, opts) {
  kind = kind || detect(client);
  if (kind === 'baileys') return baileys(client);
  if (kind === 'wwebjs') return wwebjs(client);
  return generic(opts || client);
}

module.exports = { wrap, detect, baileys, wwebjs, generic };
