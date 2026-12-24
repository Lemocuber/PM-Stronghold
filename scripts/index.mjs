// Precompute the release's standard content endpoints for local, offline reads.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { versions, shim, vanilla } from '../server/content.mjs';
import { contentIndexOf } from '../server/upstream/server/plugins/identity.js';
import { KITTED_CHARS } from '../server/upstream/server/sim/content/kits/index.js';
const put=(name,bytes)=>{
  const path=join(process.argv[2],name);
  mkdirSync(dirname(path),{recursive:true});
  writeFileSync(path,bytes);
};
put('data.js',shim);
put('cs/'+vanilla.cs.slice(0,16)+'/index.json',JSON.stringify(contentIndexOf(vanilla)));
for (const v of versions.nonDefault) {
  const id=versions.csOf(v).slice(0,16);
  for (const path of ['index.json','bounds/official.json']) put('cs/'+id+'/'+path,versions.file(id,path).body);
}
put('offline.json',JSON.stringify({versions:versions.welcome(),content:{vanilla:vanilla.cs},diyKitted:KITTED_CHARS}));
console.log('Packaged local content for',versions.ids.length,'revisions. Default',versions.defaultId);
