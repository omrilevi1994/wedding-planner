// READ-ONLY verification of the backfilled wedding.
import { readFileSync } from 'node:fs';
import ws from 'ws';
globalThis.WebSocket = globalThis.WebSocket || ws;
import { createClient } from '@supabase/supabase-js';
function loadEnv(p){try{for(const l of readFileSync(p,'utf8').split('\n')){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!(m[1] in process.env))process.env[m[1]]=m[2].replace(/^["']|["']$/g,'');}}catch{}}
loadEnv('.env.cloud');
const c = createClient(process.env.CLOUD_SUPABASE_URL, process.env.CLOUD_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const NEW = '8e21b663-92f4-4ee3-94a4-76c90f41d2fc';

const w = await c.from('weddings').select('id,couple_names,owner_id').eq('id', NEW).single();
console.log('wedding:', w.data?.couple_names, '| owner', w.data?.owner_id);
const g = await c.from('guests').select('id', { count: 'exact', head: true }).eq('wedding_id', NEW);
console.log('guests:', g.count);
const m = await c.from('wedding_members').select('role').eq('wedding_id', NEW);
console.log('members:', (m.data||[]).map(x=>x.role).join(', '));

const ex = await c.from('expenses').select('receipt_url').eq('wedding_id', NEW).not('receipt_url','is',null).limit(3);
console.log('sample receipt_url values (should be PATHS, not URLs):');
for (const r of ex.data||[]) console.log('  ', r.receipt_url);

const p = ex.data?.[0]?.receipt_url;
if (p) {
  const s = await c.storage.from('uploads').createSignedUrl(p, 60);
  if (s.error) console.log('signed URL ERROR:', s.error.message);
  else { const r = await fetch(s.data.signedUrl); console.log(`signed URL fetch (want 200): ${r.status} ${r.headers.get('content-type')}`); }
  const pub = `${process.env.CLOUD_SUPABASE_URL}/storage/v1/object/public/uploads/${p}`;
  const r2 = await fetch(pub);
  console.log(`public fetch of same path (want NOT 200): ${r2.status}`);
}
