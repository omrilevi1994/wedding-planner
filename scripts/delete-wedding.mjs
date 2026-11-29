// Delete Wedflow weddings that still hold OLD file refs, plus their uploads-bucket objects.
// Children (guests/expenses/.../activity_logs) and wedding_members cascade via FK on delete.
// base44 files are NOT touched (external, read-only). The backfilled new wedding is protected.
//
//   DRY (default): node scripts/delete-wedding.mjs
//   REAL:          DRY=0 node scripts/delete-wedding.mjs
import { readFileSync } from 'node:fs';
import ws from 'ws';
globalThis.WebSocket = globalThis.WebSocket || ws;
import { createClient } from '@supabase/supabase-js';
function loadEnv(p){try{for(const l of readFileSync(p,'utf8').split('\n')){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!(m[1] in process.env))process.env[m[1]]=m[2].replace(/^["']|["']$/g,'');}}catch{}}
loadEnv('.env.cloud');
const c = createClient(process.env.CLOUD_SUPABASE_URL, process.env.CLOUD_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const DRY = process.env.DRY !== '0';
const BUCKET = 'uploads';
const MARKER = '/storage/v1/object/public/uploads/';
const PROTECT = ['8e21b663-92f4-4ee3-94a4-76c90f41d2fc']; // new backfilled דניאל — never delete
const TARGETS = (process.env.WEDDINGS || '6a42af4842862bad32f4e495,023843ee-1cc6-4e89-af85-d90726a82c0a').split(',').map(s=>s.trim());

for (const p of PROTECT) if (TARGETS.includes(p)) { console.error('REFUSING: target includes protected wedding', p); process.exit(1); }
console.log(`DRY=${DRY}  targets: ${TARGETS.join(', ')}`);

for (const wid of TARGETS) {
  const w = await c.from('weddings').select('id,couple_names').eq('id', wid).maybeSingle();
  if (!w.data) { console.log(`\nskip ${wid}: not found`); continue; }
  console.log(`\n== ${wid}  "${w.data.couple_names}" ==`);

  const objs = new Set();
  const listed = await c.storage.from(BUCKET).list(wid, { limit: 1000 });
  for (const o of (listed.data || [])) if (o.id) objs.add(`${wid}/${o.name}`);
  for (const [t, col] of [['expenses','receipt_url'],['vendors','contract_file_url'],['checklist_items','image_url']]) {
    const rows = (await c.from(t).select(col).eq('wedding_id', wid)).data || [];
    for (const r of rows) {
      const v = r[col]; if (!v) continue;
      if (v.includes(MARKER)) objs.add(decodeURIComponent(v.split(MARKER)[1].split('?')[0]));
      else if (/^[0-9a-f-]{8,}\//i.test(v) && !v.includes('http')) objs.add(v);
      // base44 URLs: external — intentionally skipped
    }
  }
  const objList = [...objs];
  const cnt = {};
  for (const t of ['tables','guests','expenses','payments','gifts','vendors','checklist_groups','checklist_items','wedding_settings','activity_logs','wedding_members'])
    cnt[t] = (await c.from(t).select('id', { count: 'exact', head: true }).eq('wedding_id', wid)).count;
  console.log(`  uploads objects to remove: ${objList.length}`, objList.length ? objList : '');
  console.log(`  child rows:`, cnt);

  if (DRY) { console.log('  [DRY] would remove storage objects + delete wedding row (cascade)'); continue; }

  if (objList.length) {
    const rm = await c.storage.from(BUCKET).remove(objList);
    if (rm.error) { console.error('  storage remove error:', rm.error.message); process.exit(1); }
    console.log(`  removed ${objList.length} storage objects`);
  }
  const del = await c.from('weddings').delete().eq('id', wid);
  if (del.error) { console.error('  delete error:', del.error.message); process.exit(1); }
  console.log('  DELETED wedding row (children + members cascaded)');
}
console.log(`\n${DRY ? '[DRY RUN complete — no changes]' : 'done.'}`);
