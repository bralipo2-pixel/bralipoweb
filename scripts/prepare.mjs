import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
fs.mkdirSync('public/admin',{recursive:true});
fs.copyFileSync('node_modules/decap-cms/dist/decap-cms.js','public/admin/decap-cms.js');
const result=spawnSync(process.execPath,['scripts/optimize-images.mjs'],{stdio:'inherit'});
if(result.error)throw result.error;
if(result.status!==0)process.exit(result.status||1);
