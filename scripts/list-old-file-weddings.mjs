// READ-ONLY: list weddings whose file columns still hold OLD refs (base44 URL or uploads public URL, i.e. not the new path model).
import { readFileSync } from 'node:fs';
import ws from 'ws';
globalThis.WebSocket = globalThis.WebSocket || ws;
import { createClient } from '@supabase/supabase-js';
function loadEnv(p){try{for(const l of readFileSync(p,'utf8').split('\n')){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!(m[1] in process.env))process.env[m[1]]=m[2].replace(/^["']|["']$/g,'');}}catch{}}
loadEnv('.env.cloud');
const c = createClient(process.env.CLOUD_SUPABASE_URL, process.env.CLOUD_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const isOld = (v) => v && (v.includes('base44') || v.includes('/storage/v1/object/public/uploads/'));
const isPath = (v) => v && /^[0-9a-f-]{8,}\//i.test(v) && !v.includes('http');

const weds = (await c.from('weddings').select('id,couple_names')).data || [];
const info = {};
for (const w of weds) info[w.id] = { name: w.couple_names, old: 0, path: 0 };

for (const [t, col] of [['expenses','receipt_url'],['vendors','contract_file_url'],['checklist_items','image_url']]) {
  const rows = (await c.from(t).select(`wedding_id,${col}`)).data || [];
  for (const r of rows) {
    const v = r[col]; if (!v || !info[r.wedding_id]) continue;
    if (isOld(v)) info[r.wedding_id].old++;
    else if (isPath(v)) info[r.wedding_id].path++;
  }
}
console.log('wedding_id                             | name            | OLD files | path files');
for (const [id, i] of Object.entries(info)) {
  console.log(`${id} | ${(i.name||'').padEnd(15)} | ${String(i.old).padStart(9)} | ${i.path}`);
}
console.log('\nWeddings WITH OLD files (deletion candidates):');
for (const [id, i] of Object.entries(info)) if (i.old > 0) console.log(`  ${id}  "${i.name}"  (${i.old} old files, ${i.path} path files)`);
