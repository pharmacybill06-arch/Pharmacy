/** `npm test`: the login must survive a phone keystore that fails, and logout must remove it everywhere. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFileStorage, createTokenStore } from '../lib/authStorage.js';

const KEY = 'setu_auth_token';
const PATH = '/data/auth_data.json';

/** In-memory stand-in for expo-file-system. */
function fakeFs(files = {}) {
  return {
    files,
    full: false,
    async getInfoAsync(p) { return { exists: p in files }; },
    async readAsStringAsync(p) { return files[p]; },
    async writeAsStringAsync(p, text) {
      if (this.full) throw new Error('No space left on device');
      files[p] = text;
    },
    async moveAsync({ from, to }) { files[to] = files[from]; delete files[from]; },
  };
}

/** Stand-in for expo-secure-store. `fail` holds the operations that throw. */
function fakeSecure(fail = []) {
  const data = {};
  const op = (name, fn) => async (...a) => {
    if (secure.fail.includes(name)) throw new Error('Keystore failure');
    return fn(...a);
  };
  const secure = {
    data,
    fail,
    getItemAsync: op('get', (k) => data[k] ?? null),
    setItemAsync: op('set', (k, v) => { data[k] = v; }),
    deleteItemAsync: op('delete', (k) => { delete data[k]; }),
  };
  return secure;
}

const jwt = (iat, sub = 'shop1') => {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${enc({ alg: 'HS256' })}.${enc({ sub, iat })}.sig`;
};
const OLD = jwt(1000);
const NEW = jwt(2000);

/** What one app start sees: new store objects over the same phone storage. */
const open = (secure, fs) => createTokenStore(secure, createFileStorage(fs, PATH), KEY);
const inFile = (fs) => JSON.parse(fs.files[PATH] || '{}')[KEY];

test('normal phone: token is in the keystore only and survives 5 app starts', async () => {
  const fs = fakeFs(); const secure = fakeSecure();
  assert.equal(await open(secure, fs).set(OLD), true);
  assert.equal(inFile(fs), undefined);
  for (let i = 0; i < 5; i++) assert.equal(await open(secure, fs).get(), OLD);
});

test('THE BUG: keystore save fails, later it reads as empty -> token still found in the file', async () => {
  const fs = fakeFs(); const secure = fakeSecure(['set']);
  assert.equal(await open(secure, fs).set(OLD), true);
  secure.fail = [];
  assert.equal(await secure.getItemAsync(KEY), null);
  assert.equal(await open(secure, fs).get(), OLD);
});

test('keystore read throws, or the module is missing -> file is used', async () => {
  const fs = fakeFs(); const secure = fakeSecure(['set', 'get']);
  await open(secure, fs).set(OLD);
  assert.equal(await open(secure, fs).get(), OLD);
  assert.equal(await open(null, fs).get(), OLD);
});

test('keystore says saved but reads back nothing -> token goes to the file', async () => {
  const fs = fakeFs(); const secure = fakeSecure();
  secure.setItemAsync = async () => {};
  assert.equal(await open(secure, fs).set(OLD), true);
  assert.equal(await open(secure, fs).get(), OLD);
});

test('renewal: the new token wins wherever it was saved', async () => {
  // keystore worked at login, fails at renewal, and even the clean-up fails
  let fs = fakeFs(); let secure = fakeSecure();
  await open(secure, fs).set(OLD);
  secure.fail = ['set', 'delete'];
  assert.equal(await open(secure, fs).set(NEW), true);
  secure.fail = [];
  assert.equal(await open(secure, fs).get(), NEW);
  // keystore failed at login, works at renewal
  fs = fakeFs(); secure = fakeSecure(['set']);
  await open(secure, fs).set(OLD);
  secure.fail = [];
  await open(secure, fs).set(NEW);
  assert.equal(await open(secure, fs).get(), NEW);
  assert.equal(inFile(fs), undefined, 'old copy removed');
});

test('renewed token cannot be saved anywhere -> false, old login stays', async () => {
  const fs = fakeFs(); const secure = fakeSecure();
  await open(secure, fs).set(OLD);
  secure.fail = ['set'];
  fs.full = true;
  assert.equal(await open(secure, fs).set(NEW), false);
  assert.equal(await open(secure, fs).get(), OLD);
});

test('logout removes the token from both places, other data in the file stays', async () => {
  const fs = fakeFs({ [PATH]: JSON.stringify({ [KEY]: OLD, other: 'x' }) }); const secure = fakeSecure();
  secure.data[KEY] = NEW;
  await open(secure, fs).clear();
  assert.equal(await open(secure, fs).get(), null);
  assert.equal(secure.data[KEY], undefined);
  assert.deepEqual(JSON.parse(fs.files[PATH]), { other: 'x' });
});

test('logout when the keystore cannot delete -> still no token on the next start', async () => {
  const fs = fakeFs(); const secure = fakeSecure();
  await open(secure, fs).set(OLD);
  secure.fail = ['delete'];
  await open(secure, fs).clear();
  assert.equal(await open(secure, fs).get(), null);
});

test('damaged login file does not block later logins from being saved', async () => {
  const fs = fakeFs({ [PATH]: '{"pharmacy_bill_auth":"{\\"id' });
  const storage = createFileStorage(fs, PATH);
  assert.equal(await storage.getItem('pharmacy_bill_auth'), null);
  assert.equal(await storage.setItem('pharmacy_bill_auth', '{"id":"shop1"}'), true);
  assert.equal(await createFileStorage(fs, PATH).getItem('pharmacy_bill_auth'), '{"id":"shop1"}');
});

test('app killed in the middle of a save -> the earlier file is intact', async () => {
  const fs = fakeFs();
  const storage = createFileStorage(fs, PATH);
  await storage.setItem('a', '1');
  fs.writeAsStringAsync = async (p, text) => { fs.files[p] = text.slice(0, 3); throw new Error('killed'); };
  assert.equal(await storage.setItem('b', '2'), false);
  assert.equal(await createFileStorage(fs, PATH).getItem('a'), '1');
});

test('parallel saves do not overwrite each other', async () => {
  const fs = fakeFs();
  const storage = createFileStorage(fs, PATH);
  await Promise.all([storage.setItem('a', '1'), storage.setItem('b', '2'), storage.removeItem('a')]);
  assert.equal(await storage.getItem('a'), null);
  assert.equal(await storage.getItem('b'), '2');
});

test('a token never appears in the logs', async () => {
  const lines = [];
  const { warn, log, error } = console;
  console.warn = console.log = console.error = (...a) => lines.push(a.join(' '));
  try {
    const fs = fakeFs(); const secure = fakeSecure(['set', 'get', 'delete']);
    await open(secure, fs).set(OLD);
    fs.full = true;
    await open(secure, fs).set(NEW);
    await open(secure, fs).clear();
  } finally { Object.assign(console, { warn, log, error }); }
  assert.ok(lines.length > 0);
  assert.ok(!lines.join('\n').includes('eyJ'));
});
