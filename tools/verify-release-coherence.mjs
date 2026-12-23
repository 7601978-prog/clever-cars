import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Workers may briefly expose a new release marker while an edge still serves
// one of the previous HTML/JS files. Wait for the actual built bytes before
// running browser acceptance; a coherent but broken game still fails smoke.
const [base, directory = 'public'] = process.argv.slice(2);
const root = resolve(directory);
const expected = process.env.RELEASE_COMMIT || process.env.GITHUB_SHA;
if (!base || !/^[a-f0-9]{40}$/.test(expected || '')) throw Error('Missing exact release identity');
const sha = data => createHash('sha256').update(data).digest('hex');
const marker = JSON.parse(await readFile(resolve(root, 'funtech-release.json'),'utf8'));
if (marker.commit !== expected) throw Error('Local manifest is not the expected revision');
const names = ['index.html','funtech-release.json','funtech.json','sw.js',...marker.files.filter(file=>/\.(?:js|css)$/.test(file))];
const files = await Promise.all([...new Set(names)].map(async name=>({name,digest:sha(await readFile(resolve(root,name)))})));
const profiles = [
  {query:'',agent:'funtech-ci'},
  {query:'?lang=ru&device=tv',agent:'Mozilla/5.0 (Linux; LG Browser/5.00 NetCast) AppleWebKit/537.41 Safari/537.41'},
];
let consecutive=0;
for (let attempt=0;attempt<15;attempt++) {
  const failures=(await Promise.all(profiles.flatMap(({query,agent})=>files.map(async ({name,digest})=>{
    try {
      const path=name==='index.html'?'/'+query:'/'+name;
      const response=await fetch(new URL(path,base),{headers:{'cache-control':'no-cache','user-agent':agent},signal:AbortSignal.timeout(12000)});
      return response.ok&&sha(Buffer.from(await response.arrayBuffer()))===digest?null:name+' '+response.status;
    }catch{return name+' unavailable';}
  })))).filter(Boolean);
  if (!failures.length) {
    consecutive++;
    if (consecutive===2) {console.log(`Verified coherent ${expected.slice(0,12)}: ${files.length} assets × ${profiles.length} profiles twice`);process.exit(0);}
  } else {consecutive=0;console.log('Waiting for coherent deployed assets:',[...new Set(failures)].join(', '));}
  await new Promise(r=>setTimeout(r,3000));
}
throw Error('Exact deployed bytes did not converge');
