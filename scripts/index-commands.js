#!/usr/bin/env node
/**
 * Build public/commands.json from a Ladybug bot folder so Micro Search indexes every command.
 *   node scripts/index-commands.js /path/to/bots/ladybug
 */
const fs = require('fs');
const path = require('path');
const botDir = path.resolve(process.argv[2] || '../Ladybug-Cloud-Platform/bots/ladybug');
const root = path.join(botDir, 'commands');
if (!fs.existsSync(root)) { console.error('commands folder not found: ' + root); process.exit(1); }
const out = [];
for (const cat of fs.readdirSync(root).sort()) {
  const dir = path.join(root, cat);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    const m = src.match(/module\.exports\s*=\s*\{[\s\S]{0,500}?\bname\s*:\s*['"]([^'"]+)['"]/) || src.match(/\bname\s*:\s*['"]([^'"]+)['"]/);
    if (!m) continue;
    const grab = (key) => { const mm = src.match(new RegExp('\\b' + key + '\\s*:\\s*([\'"`])((?:\\\\.|(?!\\1).)*)\\1', 's')); return mm ? mm[2].trim() : ''; };
    const am = src.match(/\baliases\s*:\s*\[([^\]]*)\]/s);
    out.push({
      name: m[1],
      aliases: am ? [...am[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]) : [],
      category: cat,
      description: grab('description').slice(0, 220),
      usage: grab('usage').slice(0, 200),
    });
  }
}
const seen = new Map();
for (const c of out) if (!seen.has(c.name)) seen.set(c.name, c);
const list = [...seen.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
const dest = path.join(__dirname, '..', 'public', 'commands.json');
fs.writeFileSync(dest, JSON.stringify(list, null, 1));
console.log(list.length + ' commands indexed -> ' + dest);
