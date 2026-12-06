// X-7: commands this extension calls. scripts/check-command-catalog.mjs compares this list with the
// W-3 catalog (bindings.browserExtension), so the catalog stays the single source of entrances.
import {INGEST_PATH} from './client.js';

export const EXTENSION_COMMANDS = Object.freeze([
  Object.freeze({command: 'candidate.ingest', name: 'submit_candidate', method: 'POST', path: INGEST_PATH, scope: 'candidate:ingest'}),
]);
