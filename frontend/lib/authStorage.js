/**
 * Where the login lives on the phone. No React or Expo imports, so `npm test` can run it
 * against a phone keystore that fails. Never log a token here, only error messages.
 */

/**
 * Small key/value store in one JSON file.
 * getItem never throws. setItem and removeItem return false if the change did not reach disk.
 */
export function createFileStorage(fs, path) {
  const tmpPath = `${path}.tmp`;
  let queue = Promise.resolve();

  const readAll = async () => {
    const info = await fs.getInfoAsync(path);
    if (!info.exists) return {};
    const content = await fs.readAsStringAsync(path);
    try {
      return JSON.parse(content) || {};
    } catch (e) {
      // Half-written file (app killed mid-save). Start clean: throwing here would make
      // every later save fail too, i.e. an OTP on every app start.
      console.warn('[Storage] Login file was damaged, starting a new one');
      return {};
    }
  };

  // Write a full copy, then swap it in, so a kill mid-write cannot damage the real file.
  const writeAll = async (data) => {
    await fs.writeAsStringAsync(tmpPath, JSON.stringify(data));
    await fs.moveAsync({ from: tmpPath, to: path });
  };

  // One change at a time: two parallel read-change-write rounds would lose one of them.
  const change = (label, fn) => {
    const run = queue.then(async () => {
      try {
        const data = await readAll();
        if (fn(data) !== false) await writeAll(data);
        return true;
      } catch (e) {
        console.warn(`[Storage] ${label} error:`, e.message);
        return false;
      }
    });
    queue = run;
    return run;
  };

  return {
    getItem: async (key) => {
      await queue;
      try {
        return (await readAll())[key] || null;
      } catch (e) {
        console.warn('[Storage] getItem error:', e.message);
        return null;
      }
    },
    setItem: (key, value) => change('setItem', (data) => { data[key] = value; }),
    removeItem: (key) => change('removeItem', (data) => {
      if (!(key in data)) return false; // nothing to write
      delete data[key];
      return true;
    }),
  };
}

/** Claims of a JWT, without checking the signature (that is the server's job). */
export function decodeToken(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part)) || {};
  } catch (e) {
    return {};
  }
}

/**
 * The login token: in the phone's keystore, or in file storage when the keystore is
 * missing or failing. Reads always look in BOTH, because a token saved in the file while
 * the keystore was failing is still there when the keystore answers "nothing" later.
 */
export function createTokenStore(secureStore, fileStorage, key) {
  const readSecure = async () => {
    try {
      return (await secureStore?.getItemAsync?.(key)) || null;
    } catch (e) {
      return null;
    }
  };
  const removeSecure = async () => {
    if (!secureStore?.deleteItemAsync) return;
    try {
      await secureStore.deleteItemAsync(key);
    } catch (e) {
      // Could not delete: blank it instead (an empty value reads as "no token").
      try { await secureStore.setItemAsync(key, ''); } catch (err) { /* keystore unusable */ }
    }
  };

  return {
    get: async () => {
      const secure = await readSecure();
      const file = await fileStorage.getItem(key);
      if (!secure || !file) return secure || file;
      // Two copies means a clean-up failed once: the later login is the right one.
      return (decodeToken(file).iat || 0) > (decodeToken(secure).iat || 0) ? file : secure;
    },
    /** true once the token is really on the phone. On false, any earlier token is untouched. */
    set: async (token) => {
      try {
        if (secureStore?.setItemAsync) {
          await secureStore.setItemAsync(key, token);
          if ((await secureStore.getItemAsync(key)) === token) {
            await fileStorage.removeItem(key);
            return true;
          }
        }
      } catch (e) {
        console.warn('[Auth] Keystore save failed, using file storage');
      }
      if (!(await fileStorage.setItem(key, token))) return false;
      await removeSecure();
      return true;
    },
    clear: async () => {
      await removeSecure();
      await fileStorage.removeItem(key);
    },
  };
}
