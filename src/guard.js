/**
 * Ladybug Micro guard (v1.5): account-safety helpers that sit in front of any send function.
 * Pure functions plus a small stateful Guard class, no I/O, safe to unit test.
 *
 *   spin(text, seed)      "{Hi|Hello|Hey} there" -> one variant. Same seed = same pick, so retries match.
 *   circadian(date)       0.6..1.3 multiplier on pacing: slower at night, brisker mid-morning.
 *   new Guard(opts)       .before(chatId)  -> ms to wait before sending (0 = go) or throws when the daily cap is hit
 *                         .ok() / .fail()  -> feed send results; a burst of failures opens a circuit (delays, never drops)
 *                         .stats()
 */
const SPIN = /\{([^{}|]+(?:\|[^{}|]+)+)\}/g;

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function spin(text, seed) {
  let n = 0;
  return String(text).replace(SPIN, (_, group) => {
    const opts = group.split('|');
    const pick = seed === undefined ? Math.floor(Math.random() * opts.length) : hash(`${seed}:${n}`) % opts.length;
    n++;
    return opts[pick];
  });
}

function circadian(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h < 5.5) return 1.3;        // deep night: slow, sleepy
  if (h < 8) return 1.1;
  if (h < 12) return 0.8;         // mid-morning: brisk
  if (h < 14) return 1.0;
  if (h < 18) return 0.9;
  if (h < 22) return 1.0;
  return 1.2;
}

class Guard {
  constructor(o = {}) {
    this.dailyCap = o.dailyCap || 0;                // 0 = no cap
    this.failLimit = o.failLimit || 6;              // failures inside the window that open the circuit
    this.failWindowMs = o.failWindowMs || 120000;
    this.cooldownMs = o.cooldownMs || 60000;
    this.minGapMs = o.minGapMs || 0;                // minimum gap between sends to the same chat
    this.now = o.now || Date.now;
    this.fails = []; this.openUntil = 0; this.last = new Map(); this.day = ''; this.sent = 0; this.opened = 0;
  }
  _day() { const d = new Date(this.now()).toISOString().slice(0, 10); if (d !== this.day) { this.day = d; this.sent = 0; } }
  before(chatId) {
    this._day();
    if (this.dailyCap && this.sent >= this.dailyCap) {
      const e = new Error(`daily send cap of ${this.dailyCap} reached`); e.code = 'DAILY_CAP'; throw e;
    }
    const t = this.now();
    let wait = Math.max(0, this.openUntil - t);
    const prev = this.last.get(chatId);
    if (prev && this.minGapMs) wait = Math.max(wait, prev + this.minGapMs - t);
    this.sent++;
    this.last.set(chatId, t + wait);
    if (this.last.size > 5000) this.last.delete(this.last.keys().next().value);
    return wait;
  }
  ok() { this.fails.length = 0; }
  fail() {
    const t = this.now();
    this.fails = this.fails.filter((x) => t - x < this.failWindowMs);
    this.fails.push(t);
    if (this.fails.length >= this.failLimit && t >= this.openUntil) { this.openUntil = t + this.cooldownMs; this.opened++; this.fails.length = 0; }
  }
  stats() { this._day(); return { sentToday: this.sent, dailyCap: this.dailyCap, circuitOpen: this.now() < this.openUntil, circuitOpened: this.opened }; }
}

module.exports = { spin, circadian, Guard, hash };
