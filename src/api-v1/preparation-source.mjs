import {closeSync, lstatSync, openSync, realpathSync} from 'node:fs';
import {isAbsolute, join, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {OpportunityRevisionStore} from '../opportunity-revision.mjs';
import {createPreparationLedger} from './preparation.mjs';
import {configuredPlanningSearch} from '../planning-search.mjs';

const APPLICATION_ID = 0x43525048;

export const PREPARATION_DIR_ENV = 'CAREERON_V1_PREPARATION_DIR';
export const PREPARATION_WORKSPACE_ENV = 'CAREERON_V1_PREPARATION_WORKSPACE';

export function openPreparationSource(env, {clock = Date.now, preparationWork, decisionEvents} = {}) {
  const directory = env[PREPARATION_DIR_ENV]?.trim();
  const workspace = env[PREPARATION_WORKSPACE_ENV]?.trim();
  if (!directory && !workspace) return null;
  if (!directory || !isAbsolute(directory) || !workspace || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/u.test(workspace)) {
    throw new Error('preparation requires an absolute directory and workspace');
  }

  const path = resolve(directory);
  const real = realpathSync(path);
  if ((process.platform === 'win32' ? real.toLowerCase() !== path.toLowerCase() : real !== path)
      || !lstatSync(path).isDirectory() || lstatSync(path).isSymbolicLink()) {
    throw new Error('preparation directory must be a real directory');
  }
  const file = join(path, 'preparation.sqlite');
  for (const candidate of [file, file + '-journal', file + '-wal', file + '-shm']) {
    let entry;
    try { entry = lstatSync(candidate); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      continue;
    }
    if (!entry.isFile() || entry.nlink !== 1) throw new Error('linked preparation database rejected');
  }

  let created = false;
  try {
    closeSync(openSync(file, 'wx', 0o600));
    created = true;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const probe = new DatabaseSync(file, {readOnly: true});
    try {
      if (probe.prepare('PRAGMA application_id').get().application_id !== APPLICATION_ID) {
        throw new Error('not a preparation database');
      }
    } finally {
      probe.close();
    }
  }

  const db = new DatabaseSync(file);
  try {
    if (created) db.exec('PRAGMA application_id = ' + APPLICATION_ID);
    const ledger = createPreparationLedger(db, {workspace, clock, preparationWork, decisionEvents,componentSearch:configuredPlanningSearch(env)});
    const revisions = new OpportunityRevisionStore(db, workspace, {clock});
    return {
      ledger,
      opportunities: {get: (id, {revision} = {}) => revisions.get(id, revision ?? undefined),list: options => revisions.list(options)},
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
