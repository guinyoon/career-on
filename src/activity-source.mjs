import {closeSync, lstatSync, openSync, realpathSync} from 'node:fs';
import {isAbsolute, join, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createActivityLedger} from './activity-ledger.mjs';

export const ACTIVITY_DIR_ENV = 'CAREERON_V1_ACTIVITY_DIR';
const APPLICATION_ID = 0x43524143;
const SOURCE_VERSION = 1;

export function openActivitySource(env, {clock = Date.now} = {}) {
  let db = null;
  try {
    const directory = env[ACTIVITY_DIR_ENV]?.trim();
    if (!directory || !isAbsolute(directory)) return null;
    const path = resolve(directory);
    const real = realpathSync(path);
    const samePath = process.platform === 'win32' ? real.toLowerCase() === path.toLowerCase() : real === path;
    const entry = lstatSync(path);
    if (!samePath || !entry.isDirectory() || entry.isSymbolicLink()) return null;
    const file = join(path, 'activity.sqlite');
    for (const candidate of [file, file + '-journal', file + '-wal', file + '-shm']) {
      let stat;
      try { stat = lstatSync(candidate); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        continue;
      }
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) return null;
    }
    let created = false;
    try {
      closeSync(openSync(file, 'wx', 0o600));
      created = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const probe = new DatabaseSync(file, {readOnly: true});
      try {
        if (probe.prepare('PRAGMA application_id').get().application_id !== APPLICATION_ID
            || probe.prepare('PRAGMA user_version').get().user_version !== SOURCE_VERSION) return null;
      } finally { probe.close(); }
    }
    db = new DatabaseSync(file);
    const ledger = createActivityLedger(db, {clock});
    if (created) db.exec('PRAGMA application_id = '+APPLICATION_ID+'; PRAGMA user_version = '+SOURCE_VERSION);
    let closed = false;
    return {ledger, close() {
      if (closed) return;
      closed = true;
      db.close();
    }};
  } catch {
    if (db) {
      try { db.close(); } catch { /* Configuration failures keep activity unavailable. */ }
    }
    return null;
  }
}
