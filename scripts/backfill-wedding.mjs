// Re-import ONE base44 wedding into a fresh Wedflow wedding, files included, under the
// new security model (private uploads/<weddingId>/ + stored paths, not URLs).
//
// base44 is READ-ONLY (GET only). Nothing is deleted here — deletion of the old Wedflow
// wedding is a separate, gated script.
//
//   DRY RUN (default): reads base44, plans the id-remap + file moves, writes NOTHING.
//     node scripts/backfill-wedding.mjs
//   REAL RUN: inserts rows + uploads files into Wedflow prod.
//     DRY=0 node scripts/backfill-wedding.mjs
//
// Env: BASE44_API_URL/BASE44_API_KEY from .env; CLOUD_SUPABASE_URL/CLOUD_SERVICE_ROLE_KEY
// from .env.cloud. Owner is looked up on Wedflow by OWNER_EMAIL.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import ws from 'ws';
globalThis.WebSocket = globalThis.WebSocket || ws;
import { createClient } from '@supabase/supabase-js';

function loadEnv(path) {
  try {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
}
loadEnv('.env'); loadEnv('.env.cloud');

const DRY = process.env.DRY !== '0';
const TARGET = process.env.TARGET_WEDDING_ID || '6a42af4842862bad32f4e495'; // דניאל ועומרי
const OWNER_EMAIL = process.env.OWNER_EMAIL || 'omri@merklebase.io';
const BASE = process.env.BASE44_API_URL, B44KEY = process.env.BASE44_API_KEY;
const CLOUD_URL = process.env.CLOUD_SUPABASE_URL, CLOUD_KEY = process.env.CLOUD_SERVICE_ROLE_KEY;
if (!BASE || !B44KEY) { console.error('missing BASE44_* env'); process.exit(1); }
if (!CLOUD_URL || !CLOUD_KEY) { console.error('missing CLOUD_* env (.env.cloud)'); process.exit(1); }

const cloud = createClient(CLOUD_URL, CLOUD_KEY, { auth: { persistSession: false } });
const BUCKET = 'uploads';

// entity -> table, dependency order
const ORDER = [
  ['Wedding','weddings'],['Table','tables'],['Guest','guests'],['Expense','expenses'],
  ['Payment','payments'],['Gift','gifts'],['Vendor','vendors'],['ChecklistGroup','checklist_groups'],
  ['ChecklistItem','checklist_items'],['WeddingSetting','wedding_settings'],['ActivityLog','activity_logs'],
];
const COLS = {
  weddings: ['id','couple_names','wedding_date','venue','event_manager_name','reception_time','ceremony_time','budget_target','expected_guests','currency','cost_calc_mode','status','notes','created_date','updated_date','created_by','created_by_id','is_sample'],
  tables: ['id','wedding_id','name','capacity','iplan_number','shape','location_x','location_y','created_date','updated_date','created_by','created_by_id','is_sample'],
  guests: ['id','wedding_id','first_name','last_name','phone','side','relationship','status','total_people','confirmed_people','gift_amount','gift_received','notes','table_id','created_date','updated_date','created_by','created_by_id','is_sample'],
  expenses: ['id','wedding_id','vendor','category','amount','status','paid_by_party','payment_method','paid_date','due_date','has_deposit','deposit_amount','deposit_due_date','deposit_paid_date','deposit_status','probability','notes','receipt_url','created_date','updated_date','created_by','created_by_id','is_sample'],
  payments: ['id','wedding_id','expense_id','expense_vendor','amount','due_date','status','paid_date','paid_by','probability','notes','created_date','updated_date','created_by','created_by_id','is_sample'],
  gifts: ['id','wedding_id','guest_id','description','event','amount','notes','created_date','updated_date','created_by','created_by_id','is_sample'],
  vendors: ['id','wedding_id','name','contact_person','phone','email','category','estimated_cost','total_cost','contract_details','contract_file_url','notes','created_date','updated_date','created_by','created_by_id','is_sample'],
  checklist_groups: ['id','wedding_id','title','order','created_date','updated_date','created_by','created_by_id','is_sample'],
  checklist_items: ['id','wedding_id','title','group','completed','notes','order','image_url','created_date','updated_date','created_by','created_by_id','is_sample'],
  wedding_settings: ['id','wedding_id','wedding_date','venue','event_manager_name','reception_time','ceremony_time','budget_target','expected_guests','currency','cost_calc_mode','created_date','updated_date','created_by','created_by_id','is_sample'],
  activity_logs: ['id','wedding_id','user_email','user_name','action_type','entity_type','entity_id','entity_name','description','details','created_date','updated_date','created_by','created_by_id','is_sample'],
};
const FILE_FIELD = { expenses: 'receipt_url', vendors: 'contract_file_url', checklist_items: 'image_url' };
// self-id + FK columns to remap onto fresh ids
const REMAP_FK = { guests: { table_id: 'tables' }, payments: { expense_id: 'expenses' }, gifts: { guest_id: 'guests' }, checklist_items: { group: 'checklist_groups' } };

const clean = (v) => (v === '' ? null : v);
const pick = (row, cols) => Object.fromEntries(cols.filter(c => c in row).map(c => [c, clean(row[c])]));

async function b44(entity) {
  const all = []; let skip = 0; const limit = 100;
  while (true) {
    const res = await fetch(`${BASE}/entities/${entity}?limit=${limit}&skip=${skip}`, { headers: { api_key: B44KEY } });
    if (!res.ok) throw new Error(`${entity} ${res.status}`);
    const batch = await res.json(); all.push(...batch);
    if (batch.length < limit) break; skip += limit;
  }
  return all;
}

console.log(`\n== backfill ${TARGET} -> new Wedflow wedding ==  DRY=${DRY}`);

// 1. read the OLD Wedflow wedding's owner + members (base44 has no membership structure,
//    so we copy roles/sides/quotas from the existing Wedflow wedding).
const { data: oldWed, error: owErr } = await cloud.from('weddings').select('id,owner_id,couple_names').eq('id', TARGET).maybeSingle();
if (owErr) { console.error('old wedding lookup error:', owErr.message); process.exit(1); }
if (!oldWed) { console.error(`!! no existing Wedflow wedding ${TARGET} to copy members/owner from`); process.exit(1); }
const { data: oldMembers, error: mErr0 } = await cloud.from('wedding_members').select('user_id,role,wedding_sides,max_guests').eq('wedding_id', TARGET);
if (mErr0) { console.error('members lookup error:', mErr0.message); process.exit(1); }
console.log(`old wedding "${oldWed.couple_names}"  owner=${oldWed.owner_id}  members=${oldMembers.length}`);

// 2. pull target rows from base44 and build fresh-id maps
const newWeddingId = randomUUID();
const idMap = {}; // table -> { oldId: newId }
const pulled = {}; // table -> rows (raw)
for (const [entity, table] of ORDER) {
  const rows = (await b44(entity)).filter(r => table === 'weddings' ? r.id === TARGET : r.wedding_id === TARGET);
  pulled[table] = rows;
  idMap[table] = {};
  for (const r of rows) idMap[table][r.id] = table === 'weddings' ? newWeddingId : randomUUID();
}

// 3. transform rows: fresh ids, rewired FKs, wedding_id -> newWeddingId, files -> paths
const filePlan = []; // { table, newId, field, url, filename }
const out = {};
for (const [, table] of ORDER) {
  out[table] = pulled[table].map(raw => {
    const row = pick(raw, COLS[table]);
    row.id = idMap[table][raw.id];
    if (table !== 'weddings') row.wedding_id = newWeddingId;
    for (const [col, parent] of Object.entries(REMAP_FK[table] || {})) {
      if (row[col] != null) row[col] = idMap[parent][row[col]] ?? null; // dangling -> null
    }
    const ff = FILE_FIELD[table];
    if (ff && row[ff]) {
      const url = row[ff];
      const filename = decodeURIComponent(url.split('?')[0].split('/').pop());
      const path = `${newWeddingId}/${randomUUID()}-${filename}`;
      filePlan.push({ table, newId: row.id, field: ff, url, filename, path });
      row[ff] = path; // store PATH, not URL
    }
    return row;
  });
  if (table === 'weddings') out.weddings[0] && (out.weddings[0].owner_id = oldWed.owner_id);
}

console.log('\nrow counts to insert:');
for (const [, table] of ORDER) console.log(`  ${table}: ${out[table].length}`);
console.log(`files to move: ${filePlan.length}`);
console.log(`memberships to copy: ${oldMembers.length} (${oldMembers.map(m => m.role).join(', ')})`);

// 4. verify first file is downloadable from base44 (read-only HEAD/GET)
if (filePlan.length) {
  const t = filePlan[0];
  const res = await fetch(t.url, { headers: { api_key: B44KEY } });
  console.log(`\nfile-download check: ${res.status} ${res.headers.get('content-type')||''} <- ${t.filename}`);
}

if (DRY) {
  console.log('\n[DRY RUN] no writes performed. New wedding_id would be:', newWeddingId);
  console.log('sample file targets:');
  for (const f of filePlan.slice(0, 5)) console.log(`  ${f.table}.${f.field} -> ${f.path}`);
  process.exit(0);
}

// 5. REAL: upload files then insert rows
console.log('\n[REAL RUN] uploading files...');
for (const f of filePlan) {
  const res = await fetch(f.url, { headers: { api_key: B44KEY } });
  if (!res.ok) { console.error(`  file ${f.filename} download ${res.status} — skipping`); continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  const ct = res.headers.get('content-type') || 'application/octet-stream';
  const up = await cloud.storage.from(BUCKET).upload(f.path, buf, { contentType: ct, upsert: true });
  if (up.error) { console.error(`  upload ${f.path}:`, up.error.message); process.exit(1); }
  console.log(`  uploaded ${f.path}`);
}

console.log('\ninserting rows...');
for (const [, table] of ORDER) {
  const rows = out[table]; if (!rows.length) { console.log(`  ${table}: 0`); continue; }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await cloud.from(table).upsert(rows.slice(i, i + 500));
    if (error) { console.error(`  ${table} error:`, error.message); process.exit(1); }
  }
  console.log(`  ${table}: ${rows.length}`);
}

// 6. re-create membership structure (owner + collaborators) on the new wedding
const memberRows = oldMembers.map(m => ({
  id: randomUUID(), wedding_id: newWeddingId, user_id: m.user_id, role: m.role,
  wedding_sides: m.wedding_sides ?? [], max_guests: m.max_guests ?? null,
}));
if (memberRows.length) {
  const { error: mErr } = await cloud.from('wedding_members').upsert(memberRows);
  if (mErr) { console.error('membership error:', mErr.message); process.exit(1); }
}
console.log(`\nDONE. new wedding_id=${newWeddingId}, ${memberRows.length} memberships copied.`);
console.log('Verify in the app, THEN run the delete script for the old wedding.');
