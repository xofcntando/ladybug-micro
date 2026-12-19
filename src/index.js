/** Package entry: everything from humanize.js plus the one-call chip and autopilot. */
const h = require('./humanize');
const chip = require('./chip');
const autopilot = require('./autopilot');
const plus = require('./plus');
const premiumMark = require('./premiummark');
module.exports = Object.assign(h, { chip, autopilot, plus, premiumMark, adapters: require('./adapters') });
