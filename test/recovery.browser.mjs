/** Snapshot/verify UI evidence for an explicitly isolated restore rehearsal. */
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, chmod, copyFile } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { credentials, unlock } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
const out=process.env.VISIONSY_RECOVERY_DIR;assert.ok(out&&isAbsolute(out),'Explicit private recovery evidence directory required');
assert.ok(['localhost','127.0.0.1'].includes(new URL(credentials.daemon_url).hostname));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await b.newPage({acceptDownloads:true});await p.goto(credentials.dashboard_url);await unlock(p);
 const api=async path=>p.evaluate(async({path})=>{if(!window.__acceptanceReader){const {BrowserClient}=await import('/client.js');const c=new BrowserClient();window.__acceptanceReader=c;}const c=window.__acceptanceReader;return c.remote(c.connections().active_id,path);},{path});
 const counts=async()=>{const [u,g,s,r]=await Promise.all(['users','groups','sources','resources'].map(api));return{users:u.total,groups:g.data.length,sources:s.data.length,resources:r.total};};
 const hash=x=>createHash('sha256').update(x).digest('hex');
 async function nativePage(){const page=await b.newPage({acceptDownloads:true,reducedMotion:'reduce'});await page.goto(credentials.daemon_url+'/login');await nativeLogin(page,credentials.daemon_admin_email,credentials.daemon_admin_password);await page.waitForURL('**/dashboard');return page;}
 async function verifyMedia(page,items){for(const item of items){await page.goto(credentials.daemon_url+'/media/'+item.id);await page.locator('img[src$="/preview"]').evaluate(i=>i.decode());const label=(item.type==='video'||/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(item.name||''))?'下载无水印原文件':'下载无水印原图';const event=page.waitForEvent('download');await page.getByRole('link',{name:label,exact:true}).click();const download=await event;assert.equal(await download.failure(),null);assert.equal(hash(await readFile(await download.path())),item.hash);}}
 if(process.env.RECOVERY_MODE==='snapshot'){
  assert.equal(new URL(credentials.daemon_url).origin,'http://127.0.0.1:18080');
  if(process.env.VISIONSY_RECOVERY_FIXTURES==='1'){
   const raw=process.env.VISIONSY_RAW_FIXTURE,video=process.env.VISIONSY_VIDEO_FIXTURE;assert.ok(raw&&isAbsolute(raw)&&video&&isAbsolute(video),'Explicit public RAW and synthetic video required');
   const host=join(homedir(),'docker-compose/visionsy-test/media/recovery-fixtures');await mkdir(host,{recursive:true});await copyFile(raw,join(host,'recovery.dng'));await copyFile(video,join(host,'recovery.mp4'));
   const sourcePath='/data/visionsy/managed/recovery-fixtures';let source=(await api('sources')).data.find(s=>s.root_path===sourcePath);
   await p.locator('a.nav-link[href="#sources"]').click();
   if(!source){await p.getByRole('button',{name:'添加目录',exact:true}).click();await p.locator('#edit-form [name=name]').fill('恢复媒体夹具');await p.locator('#edit-form [name=root_path]').fill(sourcePath);await p.locator('#edit-form button[type=submit]').click();await p.locator('#dialog').waitFor({state:'hidden'});source=(await api('sources')).data.find(s=>s.root_path===sourcePath);}
   await p.locator(`[data-action=scan][data-id="${source.id}"]`).click();let items;
   for(let i=0;i<120;i++){const gallery=(await api('galleries?source_id='+source.id)).data.find(g=>g.relative_path==='');if(gallery){const rows=(await api('resources?gallery_id='+gallery.id)).data;if(rows.length===2&&rows.every(r=>r.derivative_status==='ready')){items=rows.map(r=>({id:r.id,type:r.type,name:r.original_name,hash:r.checksum_sha256}));break;}}await p.waitForTimeout(500);}
   assert.ok(items,'RAW/video fixture scan and real derivatives must finish');for(const item of items)assert.equal(item.hash,hash(await readFile(join(host,item.name))));
   const parent=(await api('sources')).data.find(s=>s.root_path==='/data/visionsy/managed');
   if(parent){await p.waitForTimeout(1100);await p.locator(`[data-action=scan][data-id="${parent.id}"]`).click();let settled=false;for(let i=0;i<120;i++){const current=(await api('sources')).data.find(s=>s.id===parent.id);if(current.last_scan_finished_at!==parent.last_scan_finished_at&&current.last_scan_status==='completed'){settled=true;break;}await p.waitForTimeout(500);}assert.ok(settled,'Parent source scan must settle before snapshot counts');}
   const native=await nativePage();await verifyMedia(native,items);await mkdir(out,{recursive:true,mode:0o700});await writeFile(join(out,'extra-media.json'),JSON.stringify(items));
   console.log('PASS recovery fixture source registered/scanned through Dashboard; actual RAW/video previews and original browser downloads verified before backup');
  }
  await mkdir(out,{recursive:true,mode:0o700});const expected=await counts();await writeFile(join(out,'counts.json'),JSON.stringify(expected));
  await p.locator('a.nav-link[href="#backups"]').click();const created=p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/backups'));await p.getByRole('button',{name:'创建数据库备份',exact:true}).click();const id=(await (await created).json()).data.id;
  const button=p.locator(`[data-action=download-backup][data-id="${id}"]`);await button.waitFor({timeout:90000});const event=p.waitForEvent('download');await button.click();const download=await event;assert.equal(await download.failure(),null);const file=join(out,'database.sql.gz');await download.saveAs(file);await chmod(file,0o600);assert.match(gunzipSync(await readFile(file)).toString(),/CREATE TABLE/);
  console.log('PASS Dashboard creates asynchronous SQL backup and browser saves a valid gzip dump; counts captured privately');
 }else{
  assert.deepEqual(await counts(),JSON.parse(await readFile(join(out,'counts.json'),'utf8')));const mail=await api('mail');assert.equal(mail.data.host,'visionsy-mailpit');
  const backups=(await api('backups')).data;assert.ok(backups.every(x=>!['pending','running'].includes(x.status)),'Offline restore reconciliation must resolve in-flight backup states');
  await p.locator('a.nav-link[href="#backups"]').click();const saved=backups.find(x=>x.status==='completed');assert.ok(saved);const backupEvent=p.waitForEvent('download');await p.locator(`[data-action=download-backup][data-id="${saved.id}"]`).click();const backupDownload=await backupEvent;assert.equal(await backupDownload.failure(),null);assert.match(gunzipSync(await readFile(await backupDownload.path())).toString(),/CREATE TABLE/);
  console.log('PASS restored backup state is settled and original SQL archive downloads through Dashboard');
  const sources=(await api('sources')).data;const s=sources.find(s=>s.root_path==='/data/visionsy/managed/acceptance-scan');assert.ok(s);const gallery=(await api('galleries?source_id='+s.id)).data.find(g=>g.relative_path==='');const image=(await api('resources?gallery_id='+gallery.id)).data.find(r=>r.original_name==='indexed.jpg');assert.ok(image);
  const native=await b.newPage({acceptDownloads:true,reducedMotion:'reduce'});await native.goto(credentials.daemon_url+'/login');await nativeLogin(native,credentials.daemon_admin_email,credentials.daemon_admin_password);await native.waitForURL('**/dashboard');await native.goto(credentials.daemon_url+'/media/'+image.id);await native.locator('img[src$="/preview"]').evaluate(i=>i.decode());const event=native.waitForEvent('download');await native.getByRole('link',{name:'下载无水印原图',exact:true}).click();const download=await event;assert.equal(await download.failure(),null);const hash=x=>createHash('sha256').update(x).digest('hex');assert.equal(hash(await readFile(await download.path())),hash(await readFile(join(out,'media/acceptance-scan/indexed.jpg'))));
  console.log('PASS restored counts, API key, encrypted mail settings (original APP_KEY), native login, preview and byte-verified original download');
  if(process.env.VISIONSY_RECOVERY_FIXTURES==='1'){const items=JSON.parse(await readFile(join(out,'extra-media.json'),'utf8'));for(const item of items)assert.equal(item.hash,hash(await readFile(join(out,'media/recovery-fixtures',item.name))));await verifyMedia(native,items);console.log('PASS restored RAW and video keep media identities, real previews and byte-identical original browser downloads');}
 }
}finally{await b.close();}
