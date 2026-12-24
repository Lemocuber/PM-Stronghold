// Use exactly the same bytes for server content identity and the embedded browser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, DATA_DIR, getData } from './upstream/server/data.js';
import { computeVanillaContent } from './upstream/server/plugins/identity.js';
import { createVersionSets } from './upstream/server/versions.js';
import { VERSIONS, LOBBY_DEFAULT_VERSION } from './upstream/shared/versions.js';

// Keep the browser shim byte-identical without starting the upstream HTTP or plugin service.
const source = readFileSync(join(ROOT,'server/http/static.js'),'utf8');
export const shim = source.match(/export const DATA_SHIM_JS = `([^`]+)`;/)?.[1];
if (!shim) throw Error('Missing browser data shim');
export const vanilla = computeVanillaContent({
  simDir: join(ROOT,'server/sim'), sharedDir: join(ROOT,'shared'), dataDir: DATA_DIR, shim
});
export const versions = createVersionSets({
  enabled: VERSIONS.map(v=>v.id), defaultId: LOBBY_DEFAULT_VERSION, vanilla, defaultData:getData(),
});
if (versions.ids.length !== VERSIONS.length || versions.defaultId !== LOBBY_DEFAULT_VERSION)
  throw Error('Incomplete set of packaged versions');
