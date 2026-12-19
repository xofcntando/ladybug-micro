/** Package entry: everything from humanize.js plus the one-call chip and autopilot. */
const h = require('./humanize');
const chip = require('./chip');
const autopilot = require('./autopilot');
module.exports = Object.assign(h, { chip, autopilot, adapters: require('./adapters') });
