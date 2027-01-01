import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

// The three copies of the branding rules (server, mobile, web) must give the same answer.
const server = createRequire(import.meta.url)('../../backend/src/config/branding.js');
const load = (p) => import(`data:text/javascript,${encodeURIComponent(readFileSync(new URL(p, import.meta.url), 'utf8'))}`);
const mobile = await load('../constants/brandThemes.js');
const web = await load('../../my-react-app/src/constants/brandThemes.js');

const NAMES = ['Shree Tek Chand Pharma', 'Gupta', 'Medical Store', 'M/s. Sharma & Sons Chemists', "Rao's Medicals", 'A.K. Medicos',
  'श्री राम मेडिकल', '24x7 Pharmacy', 'Shri Balaji Health-Care (Regd.) Pharmacy', 'Jain – Medical Hall', '', '  '];

for (const [name, app] of [['mobile', mobile], ['web', web]]) {
  test(`${name}: same initials as the server`, () => {
    for (const n of NAMES) assert.equal(app.makeInitials(n), server.makeInitials(n), n);
    for (const n of ['stc', ' s.t-c d', 'श्री', '']) assert.equal(app.cleanInitials(n), server.cleanInitials(n), n);
  });
  test(`${name}: same colours as the server`, () => {
    assert.deepEqual(Object.keys(app.THEMES), Object.keys(server.THEMES));
    for (const [k, t] of Object.entries(server.THEMES)) for (const c of Object.keys(t)) assert.equal(app.THEMES[k][c], t[c], `${k} ${c}`);
  });
}

test('white text is readable on every colour', () => {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const [k, t] of Object.entries(server.THEMES)) assert.ok(1.05 / (lum(t.primary) + 0.05) >= 4.5, k);
});
