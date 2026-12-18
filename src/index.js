/** Package entry: everything from humanize.js plus the one-call chip. */
const h = require('./humanize');
const chip = require('./chip');
module.exports = Object.assign(h, { chip, adapters: require('./adapters') });
