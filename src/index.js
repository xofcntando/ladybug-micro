/** Package entry: everything from humanize.js plus the one-call chip and autopilot. */
const h = require('./humanize');
const chip = require('./chip');
const autopilot = require('./autopilot');
const plus = require('./plus');
const premiumMark = require('./premiummark');
const webhooks = require('./webhooks');
const automations = require('./automations');
const mcp = require('./mcp');
const safeSend = require('./safeSend');
const messageParse = require('./messageParse');
const menu = require('./menu');
module.exports = Object.assign(h, { chip, autopilot, plus, premiumMark, webhooks, automations, mcp, safeSend, messageParse, menu, adapters: require('./adapters') });
