// node scripts/screens-capture/scrub.test.mjs
// Runs the scrubber on a synthetic dump full of probe strings (names that start with a month, phone numbers,
// non-Latin text, a search value, UI-word prefixes, a meeting title with a time, entities, quote tricks) and
// fails if any survive. Also checks the committed fixtures: none of the probes (nor the words the review
// found) are in them, and scrubbing a fixture again gives it back byte for byte. No dependencies.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
await import('./scrub-core.js');
const { scrubDump } = globalThis;

// everything here is invented; none of it must come out of the scrubber
const PROBES = [
  'Marketing Q3', 'Monica Park', 'Jun Li', 'Monthly sync with Acme', 'Acme Corp logo', 'Read the Acme contract',
  'Inbox zero with Acme', 'Delete the Acme draft', 'Important Acme renewal', '(555) 123-4567', '+1 (555) 987-6543',
  '555-0142', '山田太郎', 'Привет Акме', 'from:boss@acme.com', '1:1 Eric/Jane 3:00 PM', 'Standup 9:30 AM Acme',
  'Mon 12/7/2026 Acme offsite', 'acme-secret-token', 'AcmeInternalId', 'boss@acme.com', 'Zebra Quokka', '&#20013;&#25991;', '中文',
];
const probeText = (p) => p.replace(/&#20013;&#25991;/, '中文');
const survivors = (html, label) => {
  const bad = PROBES.filter((p) => html.includes(p) || html.includes(probeText(p)));
  assert.deepEqual(bad, [], `${label}: probes survived the scrub`);
};
const slots = PROBES.map((p) => `<div>${p}</div>`).join('');
const attrs = PROBES.map((p, i) => `<div title="${p}" aria-label="${p}" alt="${p}" data-tooltip="${p}" placeholder="${p}" value="${p}" data-label-name="${p}" data-foo="${p}" id="${p.replace(/\W/g, '')}" href="https://acme.example/?q=${p}" src="https://acme.example/a.png?t=${i}"></div>`).join('');
const single = `<div title='Zebra Quokka' aria-label=Quokka data-x='Zebra'>Zebra Quokka</div><a title="a>b Zebra Quokka">Quokka</a>`;

const GMAIL = [
  `<header role="banner"><input value="from:boss@acme.com" placeholder="Search mail" aria-label="Search mail"><div aria-label="Acme Corp logo"></div>`,
  `<a href="https://accounts.google.com/SignOutOptions?x=1" aria-label="Google Account: Real Person (real@acme.com)">RP</a></header>`,
  `<div class="wT"><div class="nU"><a aria-label="Inbox 12 unread">Inbox 12</a></div><div class="nU"><a aria-label="Marketing Q3" data-tooltip="Marketing Q3">Marketing Q3</a></div></div>`,
  `<div class="AO">`,
  ...PROBES.map((p, i) => `<table><tr class="zA zE"><td class="xW"><span title="Tue, Dec 8, 2026, 3:12 PM" aria-label="Tue, Dec 8, 2026, 3:12 PM"><span class="bq3">${p}</span></span></td><td class="yX"><span class="yW"><span email="real${i}@acme.com" name="${p}">${p}</span></span></td><td class="xY"><div class="y6"><span class="bog">${p}</span><span class="y2">${p}</span></div><span title="${p}" aria-label="${p}">${p}</span><div class="ar"><div class="at" title="${p}">${p}</div></div></td></tr></table>`),
  `</div>`,
  slots, attrs, single,
].join('');
const OUTLOOK = [
  `<nav><div>Acme Corp</div><div>Inbox</div><div>Monthly sync with Acme</div></nav>`,
  ...PROBES.map((p, i) => `<div class="l8vF9 bundle-email bundle-last-email show-preview" title="${p}" aria-label="${p}"><span class="fui-Avatar__initials">${p}</span><span class="ESO13">${p}</span><span class="apfbR">${p}</span><span class="En7p5">${p}</span><span class="hwyHQ" title="${p}">${p}</span><span class="other" title="${p}">${p}</span><div class="thread-snippet">${p}</div><button class="thread-collapse-toggle">${p}</button></div>`),
  slots, attrs, single,
].join('');

const dumps = { gmail: GMAIL, outlook: OUTLOOK };
for (const [kind, html] of Object.entries(dumps)) {
  const fx = scrubDump({ kind, htmlClass: '', bodyClass: '', html, css: '' });
  survivors(fx.html, `${kind} probe dump`);
  assert.ok(!/(href|src|data-foo)=/.test(fx.html), `${kind}: href/src/unknown data-* attributes must be dropped`);
  assert.ok(!/value="[^"]/.test(fx.html), `${kind}: value must be blank`);
  assert.ok(/Inbox/.test(fx.html), `${kind}: UI words must survive`);
  if (kind === 'outlook') assert.ok(!/bundle-email|bundle-last-email|show-preview|thread-snippet|thread-collapse-toggle/.test(fx.html), 'outlook: extension DOM must be undone');
  if (kind === 'gmail') assert.ok(fx.html.includes('Google Account: Sam Example (sam@example.com)'), 'gmail: account label kept (fake)');
  // dates are generated: the probe's real date must not come out
  assert.ok(!fx.html.includes('Tue, Dec 8, 2026, 3:12'), `${kind}: real timestamps must be replaced`);
  const again = scrubDump({ ...fx });
  assert.ok(again.html === fx.html, `${kind}: scrubbing scrubbed output must be byte-identical`);
}

// style, class, attribute-value and stylesheet probes (round 3): none of the invented words may come out
{
  const W = ['Zorb', 'Acme', 'Quokka'];
  const clean = (out, label) => assert.deepEqual(W.filter((w) => out.includes(w)), [], `${label}: a probe word survived`);
  const html = [
    `<div class="zA zE AcmeFooter acme-logo Quokka" role="Zorb" type="Zorb" width="Zorb" height="Acme" gh="Zorbword" selector="Zorb" data-icon-name="ZorbIcon" dir="Zorb" target="Zorb" fill="Zorb" d="Zorb Acme" translate="Zorb" aria-haspopup="Zorb" aria-live="Zorb" data-app-section="Zorb">`,
    `<span style='background:url("data:image/svg+xml;utf8,<svg><text>a)Zorb Acme</text></svg>");color:red'></span>`,
    `<span style="background-image:image-set('Zorb.png' 1x);--x:'Zorb Acme';--y:Zorb Quokka;--z:var(--ok);font-family:Zorb Sans;font:12px/14px Acme Sans;content:'Acme';color:rgb(1,2,3);width:100%"></span>`,
    `<span style="background:url(Zorb.png) no-repeat;display:none;--keep:12px"></span>`,
    `<span style="font-family:Acme Display, sans-serif;font-size:12px">x</span><span style="font-family:Roboto, 'Segoe UI', sans-serif">y</span></div>`,
  ].join('');
  const css = [
    `.a{content:"Zorb Acme";color:red}`, `.b{src:local("Zorb");width:1px}`, `.AcmeFooter{color:red}`, `.zA .acme-logo,.zA .yW{color:blue}`,
    `.c{font-family:"Zorb Sans";margin:0}`, `@font-face{font-family:Zorb;src:url(Zorb.woff)}`, `.d{--q:"Zorb";--r:Quokka Acme;margin:1px}`,
    `[data-x="Zorb"]{color:red}`, `.e{background:url("a)Zorb")}`, `@media (min-width:1px){.zA{color:green}.Quokka{color:red}}`, `.f::after{content:"Zorb"}`,
  ].join('\n');
  for (const kind of ['gmail', 'outlook']) {
    const fx = scrubDump({ kind, htmlClass: 'dark AcmeHeader', bodyClass: 'zA Zorb-body', html, css });
    clean(JSON.stringify(fx), `${kind} style/class/css probes`);
    assert.ok(/class="zA zE"/.test(fx.html), `${kind}: app-shaped class tokens stay and word-like ones go`);
    assert.ok(/color:red/.test(fx.html) && /--keep:12px/.test(fx.html) && /display:none/.test(fx.html), `${kind}: layout and colour in a style stay`);
    assert.ok(!/url\(/.test(fx.html + fx.css) && !/[{;"]content:/.test(fx.html + fx.css), `${kind}: no url() or content`);
    assert.ok(/\.zA \.yW\{color:blue\}/.test(fx.css) && /@media \(min-width:1px\)\{\.zA\{color:green\}\}/.test(fx.css), `${kind}: rules with app-shaped selectors stay, the others go`);
    assert.equal(fx.htmlClass, 'dark', `${kind}: htmlClass keeps only app-shaped tokens`);
    assert.ok(fx.html.includes('font-family:Roboto,&quot;Segoe UI&quot;,sans-serif') && !/Acme Display/.test(fx.html), `${kind}: only the apps' font names stay`);
    assert.equal(scrubDump({ ...fx }).css, fx.css, `${kind}: scrubbing the scrubbed css gives it back`);
    assert.equal(scrubDump({ ...fx }).html, fx.html, `${kind}: scrubbing the scrubbed html gives it back`);
  }
  // an email attribute outside a row (header, nav, hovercard) must not crash the scrub
  assert.doesNotThrow(() => scrubDump({ kind: 'gmail', htmlClass: '', bodyClass: '', html: `<header><a email="x@acme.com" data-hovercard-id="x@acme.com">Acme</a></header>`, css: '' }), 'gmail: email outside a row');
  // labels: each chip's title is its own fake label, the same as its text, and they differ (the extension bundles rows by that title)
  const chips = ['Work', 'Taxes', 'Acme Team'].map((l, i) => `<table><tr class="zA zE"><td class="xY"><div class="yi"><div class="ar as"><div class="at" title="${l}"><div class="av">${l}</div></div></div></div></td></tr></table>`).join('');
  const lab = scrubDump({ kind: 'gmail', htmlClass: '', bodyClass: '', html: chips, css: '' }).html;
  const titles = [...lab.matchAll(/title="([^"]*)"><div class="av">([^<]*)</g)];
  assert.equal(titles.length, 3, 'three chips');
  assert.ok(titles.every(([, t, x]) => t === x && /^Label [A-P]$/.test(t)), 'chip title equals chip text and is a fake label');
  assert.equal(new Set(titles.map((t) => t[1])).size, 3, 'distinct real labels get distinct fake ones');
  // the same real label in two rows gets the same fake label (rows that shared a label must still bundle)
  const rowOf = (l) => `<table><tr class="zA zE"><td class="xY"><div class="yi"><div class="ar as"><div class="at" title="${l}"><div class="av">${l}</div></div></div></div></td></tr></table>`;
  const same = scrubDump({ kind: 'gmail', htmlClass: '', bodyClass: '', html: ['Work', 'Taxes', 'Work'].map(rowOf).join(''), css: '' }).html;
  const got = [...same.matchAll(/title="([^"]*)"><div class="av">([^<]*)</g)];
  assert.ok(got.every(([, t, x]) => t === x), 'title equals text');
  assert.equal(got[0][1], got[2][1], 'same real label, same fake label');
  assert.notEqual(got[0][1], got[1][1], 'different real labels, different fake labels');
}

// committed fixtures: clean, and idempotent
const dir = join(here, '..', 'screens', 'fixtures');
for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
  const raw = readFileSync(join(dir, f), 'utf8');
  const fx = JSON.parse(raw);
  survivors(raw, `fixture ${f}`);
  assert.ok(!/Zorb|Acme/.test(raw), `${f}: no probe words`);
  assert.ok(!/url\(\s*[^)\s]|[{;"]content:|image-set|@font-face/.test(fx.html + fx.css), `${f}: no url() target, content or font-face`);
  assert.ok(![...fx.html.matchAll(/class="([^"]*)"/g)].some((m) => m[1].split(/\s+/).some((c) => c && /^[a-z]{4,}$/.test(c) && (c.match(/[aeiou]/g) || []).length / c.length >= 0.5 && !/^(dark|notranslate)$/.test(c))), `${f}: no word-like class names`);
  assert.ok(!/shank|everfi|@(?!example\.com)[\w.-]+\.\w/i.test(fx.html + fx.css), `${f}: no real names or addresses`);
  const again = scrubDump(fx);
  const out = JSON.stringify(again, null, 1) + '\n';
  const at = [...out].findIndex((ch, i) => ch !== raw[i]);
  assert.ok(out === raw, `${f}: re-scrubbing the fixture must give it back byte for byte (first difference at ${at}: ${JSON.stringify(raw.slice(at - 40, at + 40))} vs ${JSON.stringify(out.slice(at - 40, at + 40))})`);
}
console.log('scrub.test: ok');
