/**
 * Node smoke tests for the pure vault modules (zip, pack, diff).
 * Run: node vault/test.mjs
 */

import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const { makeZip, readZip } = await import('./zip.js');
const { packVault, unpackVault, diffManifests, diffWorlds, diffChats } = await import('./diff.js');
const { jsonBytes, toBytes, sha256Hex, slug, safeName, formatBytes } = await import('./util.js');

let failures = 0;
function check(name, condition, extra) {
    if (condition) {
        console.log('ok   ' + name);
    } else {
        failures++;
        console.log('FAIL ' + name + (extra ? ' :: ' + extra : ''));
    }
}

// ---- zip round trip -------------------------------------------------------
const files = [
    { path: 'manifest.json', bytes: jsonBytes({ format: 'stvault', version: 1 }) },
    { path: 'worlds/Test.json', bytes: jsonBytes({ entries: { 0: { content: 'привет'.repeat(200) } } }) },
    { path: 'characters/Luna.png', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]) },
];

const zip = await makeZip(files);
const back = await readZip(zip);
check('zip: entry count', back.size === files.length, back.size + ' vs ' + files.length);
check('zip: text round trip', new TextDecoder().decode(back.get('worlds/Test.json')) === new TextDecoder().decode(files[1].bytes));
check('zip: binary round trip', Array.from(back.get('characters/Luna.png')).join(',') === '137,80,78,71,1,2,3,4');
check('zip: compression works', zip.length < files.reduce((sum, file) => sum + file.bytes.length, 0) * 0.6, zip.length + ' bytes');

// ---- vault pack / unpack --------------------------------------------------
const manifest = {
    format: 'stvault',
    version: 1,
    createdAt: '2026-11-26T12:00:00.000Z',
    scope: { worlds: true, characters: true },
    counts: { worlds: 1, characters: 1 },
    files: [
        { path: 'worlds/Test.json', kind: 'world', key: 'Test', name: 'Test', bytes: files[1].bytes.length, sha256: 'a' },
        { path: 'characters/Luna.png', kind: 'character', key: 'Luna.png', name: 'Luna', bytes: 8, sha256: 'b' },
    ],
};

const archive = await packVault(manifest, files.slice(1));
const unpacked = await unpackVault(archive);
check('vault: manifest survives', unpacked.manifest.createdAt === manifest.createdAt);
check('vault: payload files survive', unpacked.files.size === 2);

// ---- manifest diff --------------------------------------------------------
const after = JSON.parse(JSON.stringify(manifest));
after.files[0].sha256 = 'c';
after.files.push({ path: 'worlds/New.json', kind: 'world', key: 'New', name: 'New', bytes: 10, sha256: 'd' });

const diff = diffManifests(manifest, after);
check('diff: added world', diff.sections.worlds.added.length === 1);
check('diff: changed world', diff.sections.worlds.changed.length === 1);
check('diff: no phantom persona changes', diff.sections.personas.total === 0);

// ---- world entry diff -----------------------------------------------------
const beforeWorld = { entries: {
    0: { uid: 0, comment: 'Дракон', content: 'старый', enabled: true },
    1: { uid: 1, comment: 'Снято', content: 'x', enabled: true },
} };
const afterWorld = { entries: {
    0: { uid: 0, comment: 'Дракон', content: 'новый', enabled: true },
    2: { uid: 2, comment: 'Новое', content: 'y', enabled: true },
} };
const worldDiff = diffWorlds(beforeWorld, afterWorld);
check('world diff: one changed', worldDiff.changed.length === 1 && worldDiff.changed[0].after.content === 'новый');
check('world diff: one added', worldDiff.added.length === 1 && worldDiff.added[0].label === 'Новое');
check('world diff: one removed', worldDiff.removed.length === 1 && worldDiff.removed[0].label === 'Снято');

// ---- chat diff ------------------------------------------------------------
check('chat diff: growth', diffChats([1, 2], [1, 2, 3]).delta === 1);
check('chat diff: rewrite detected', diffChats([{ mes: 'a' }], [{ mes: 'b' }]).edited === true);

// ---- strings / names ------------------------------------------------------
check('slug: cyrillic transliteration', slug('Дракон Огня') === 'drakon-ognya', slug('Дракон Огня'));
check('slug: fallback', slug('***') === 'untitled');
check('safeName: keeps spaces', safeName('Мой лор 2') === 'Мой лор 2', safeName('Мой лор 2'));
check('safeName: strips separators', safeName('a/b:c') === 'a_b_c');
check('formatBytes', formatBytes(2048) === '2.0 KB');

const hashA = await sha256Hex(toBytes('same'));
const hashB = await sha256Hex(toBytes('same'));
const hashC = await sha256Hex(toBytes('different'));
check('sha256 stable', hashA === hashB && hashA !== hashC && hashA.length === 64);

// ---- TG pinned index ------------------------------------------------------
const { buildIndexText, parseIndexText } = await import('./telegram.js');
const versions = [
    { date: 'yesterday 23:45', size: '8.2 MB', name: 'tavern-one.zip', fileId: 'AgACAgIAAxkBAAI' },
    { date: 'yesterday 21:10', size: '8.1 MB', name: 'tavern-two.zip', fileId: 'BQACAgIAAxkBAAJ' },
];
const parsedVersions = parseIndexText(buildIndexText(versions));
check('tg index: round trip', JSON.stringify(parsedVersions) === JSON.stringify(versions), JSON.stringify(parsedVersions));
check('tg index: caps at 20',
    parseIndexText(buildIndexText(Array.from({ length: 25 }, (_, i) => Object.assign({}, versions[0], { name: 'v' + i + '.zip' })))).length === 20);
check('tg index: ignores a foreign pinned message', parseIndexText('backup channel notes').length === 0);

console.log(failures === 0 ? 'all checks passed' : failures + ' check(s) failed');
process.exit(failures === 0 ? 0 : 1);
