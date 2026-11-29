// READ-ONLY: determine which 0015 migration(s) are live on Wedflow prod.
import { readFileSync } from 'node:fs';
import ws from 'ws';
globalThis.WebSocket = globalThis.WebSocket || ws;
import { createClient } from '@supabase/supabase-js';
function loadEnv(p){try{for(const l of readFileSync(p,'utf8').split('\n')){const m=l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);if(m&&!(m[1] in process.env))process.env[m[1]]=m[2].replace(/^["']|["']$/g,'');}}catch{}}
loadEnv('.env.cloud');
const c = createClient(process.env.CLOUD_SUPABASE_URL, process.env.CLOUD_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const leads = await c.from('leads').select('id').limit(1);
console.log(`leads table (0015_leads):            ${leads.error ? 'MISSING — ' + leads.error.message.slice(0,60) : 'PRESENT'}`);

const tours = await c.from('profiles').select('tours_seen').limit(1);
console.log(`profiles.tours_seen (0015_tours):    ${tours.error ? 'MISSING — ' + tours.error.message.slice(0,60) : 'PRESENT'}`);

// also confirm my security objects are NOT yet present
const trig = await c.from('profiles').select('is_platform_admin').limit(1); // baseline col from 0006
console.log(`profiles.is_platform_admin (0006):   ${trig.error ? 'MISSING' : 'PRESENT'}`);
