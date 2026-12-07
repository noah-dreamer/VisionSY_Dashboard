/** Synthetic readable-empty mount replacement; not proof of a real SMB reconnect. */
import assert from 'node:assert/strict';
import { mkdir, rename, rmdir, stat } from 'node:fs/promises';
import { credentials, unlock } from './browser-fixture.mjs';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
assert.ok(['localhost','127.0.0.1'].includes(new URL(credentials.daemon_url).hostname));
const host=process.env.VISIONSY_OUTAGE_FIXTURE;
assert.ok(host?.endsWith('/media/acceptance-scan'),'Explicit synthetic fixture path required');
const offline=host+'-online', sourcePath='/data/visionsy/managed/acceptance-scan', name='隔离挂载验收';
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
let swapped=false,page,source,gallery;
async function api(path){return page.evaluate(async({credentials,path})=>{const {BrowserClient}=await import('/client.js');const c=new BrowserClient();await c.unlock(credentials.dashboard_username,credentials.dashboard_password);return c.remote(c.connections().active_id,path);},{credentials,path});}
async function scan(){await page.locator('a.nav-link[href="#galleries"]').click();await page.locator('#search-form [name=q]').fill(name);await page.locator('#search-form button').click();await page.locator('tr').filter({hasText:name}).locator('[data-action=scan]').click();}
async function waitScan(previous){
 for(let i=0;i<90;i++) {const g=(await api('galleries?source_id='+source.id)).data.find(g=>g.id===gallery.id);if(g.last_scanned_at!==previous && ['completed','failed'].includes(g.scan_status))return g;await page.waitForTimeout(500);}throw new Error('Gallery background scan did not finish');
}
try{
 page=await browser.newPage();await page.goto(credentials.dashboard_url);await unlock(page);await page.locator('a.nav-link[href="#sources"]').click();
 source=(await api('sources')).data.find(s=>s.root_path===sourcePath);
 if(!source){await page.getByRole('button',{name:'添加目录',exact:true}).click();const f=page.locator('#edit-form');await f.locator('[name=name]').fill(name);await f.locator('[name=root_path]').fill(sourcePath);await f.locator('button[type=submit]').click();await page.locator('#dialog').waitFor({state:'hidden'});source=(await api('sources')).data.find(s=>s.root_path===sourcePath);}
 assert.ok(source);await page.locator('tr').filter({hasText:name}).locator('[data-action=scan]').click();
 for(let i=0;i<60;i++){gallery=(await api('galleries?source_id='+source.id)).data.find(g=>g.relative_path==='');if(gallery?.last_scanned_at)break;await page.waitForTimeout(500);}
 assert.ok(gallery?.last_scanned_at);
 const before=(await api('resources?gallery_id='+gallery.id)).data;assert.equal(before.length,1);assert.equal(before[0].index_status,'active');const id=before[0].id;
 console.log('PASS Dashboard source registration → queued source scan → existing fixture indexed');
 await page.waitForTimeout(1100);await rename(host,offline);await mkdir(host);swapped=true;assert.ok((await stat(host)).isDirectory());
 const previous=gallery.last_scanned_at;await scan();gallery=await waitScan(previous);const after=(await api('resources?gallery_id='+gallery.id)).data;
 if(process.env.EXPECT_BASELINE_DEFECT==='1'){assert.equal(after[0].index_status,'missing');console.log('REPRODUCED defect: readable empty replacement marks previously indexed media missing');}
 else {assert.equal(gallery.scan_status,'failed');assert.equal(after[0].index_status,'active');assert.equal(gallery.media_count,1);console.log('PASS readable empty replacement fails scan without changing indexed media or count');}
 await rmdir(host);await rename(offline,host);swapped=false;await page.waitForTimeout(1100);await scan();gallery=await waitScan(gallery.last_scanned_at);const restored=(await api('resources?gallery_id='+gallery.id)).data;assert.equal(restored.length,1);assert.equal(restored[0].id,id);assert.equal(restored[0].index_status,'active');console.log('PASS restore fixture → browser scan → same media identity, no duplicates');
}finally{if(swapped){await rmdir(host);await rename(offline,host);}await browser.close();}
