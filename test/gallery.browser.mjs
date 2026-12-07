/** Actual gallery form, visibility, validation and safe empty-record deletion. */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {rmdir,stat} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {homedir} from 'node:os';
import {credentials,unlock} from './browser-fixture.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
assert.equal(new URL(credentials.daemon_url).origin,'http://127.0.0.1:18080');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const suffix=Date.now(),folder='acceptance-extra-'+suffix,name='图库验收'+suffix;
const hostPath=join(dirname(process.env.VISIONSY_IMAGE_FIXTURE||join(homedir(),'docker-compose/visionsy-test/media/acceptance-scan/indexed.jpg')),folder);
let p,source,gallery;const errors=[];
async function api(path,method='GET',data){return p.evaluate(async({credentials,path,method,data})=>{if(!window.__acceptanceReader){const{BrowserClient}=await import('/client.js');const c=new BrowserClient();await c.unlock(credentials.dashboard_username,credentials.dashboard_password);window.__acceptanceReader=c;}const c=window.__acceptanceReader;return c.remote(c.connections().active_id,path,method,data);},{credentials,path,method,data});}
async function save(){await p.locator('#edit-form button[type=submit]').click();await p.locator('#dialog').waitFor({state:'hidden'});}
try{
 p=await b.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(credentials.dashboard_url);await unlock(p);
 source=(await api('sources')).data.find(s=>s.root_path==='/data/visionsy/managed/acceptance-scan');assert.ok(source);
 const root=(await api('galleries?source_id='+source.id)).data.find(g=>g.relative_path==='');const image=(await api('resources?gallery_id='+root.id)).data.find(r=>r.original_name==='indexed.jpg');assert.ok(image);
 await p.locator('a.nav-link[href="#galleries"]').click();await p.getByRole('button',{name:'创建图库',exact:true}).click();const f=p.locator('#edit-form');await f.locator('[name=storage_source_id]').selectOption(String(source.id));await f.locator('[name=folder_name]').fill(folder);await f.locator('[name=name]').fill(name);await save();
 gallery=(await api('galleries?source_id='+source.id)).data.find(g=>g.relative_path===folder);assert.ok(gallery);assert.ok((await stat(hostPath)).isDirectory());
 const guest=await b.newPage();await guest.goto(credentials.daemon_url+'/media/galleries');await guest.getByRole('heading',{name,exact:true}).waitFor();
 await p.locator(`[data-action=edit][data-id="${gallery.id}"]`).click();await p.locator('#edit-form [name=cover_media_resource_id]').fill(String(image.id));const invalid=p.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/galleries/'+gallery.id));await p.locator('#edit-form button[type=submit]').click();assert.equal((await invalid).status(),422);assert.ok(await p.locator('#dialog').isVisible());assert.ok((await p.locator('#form-message').innerText()).trim().length>0);
 await p.locator('#edit-form [name=cover_media_resource_id]').fill('');await p.locator('#edit-form [name=name]').fill(name+'已修改');await p.locator('#edit-form [name=is_visible]').uncheck();await save();await guest.reload();assert.equal(await guest.getByRole('heading',{name:name+'已修改',exact:true}).count(),0);
 await p.locator(`[data-action=edit][data-id="${gallery.id}"]`).click();await p.locator('#edit-form [name=is_visible]').check();await save();await guest.goto(credentials.daemon_url+'/media/galleries/'+gallery.id);await guest.getByRole('heading',{name:name+'已修改',exact:true}).waitFor();
 await p.locator(`[data-action=delete][data-id="${gallery.id}"]`).click();await p.locator('#edit-form button[type=submit]').click();await p.locator('#dialog').waitFor({state:'hidden'});assert.ok(!(await api('galleries?source_id='+source.id)).data.some(g=>g.id===gallery.id));assert.ok((await stat(hostPath)).isDirectory());
 console.log('PASS Dashboard gallery creation, wrong-cover feedback/recovery, metadata save, guest gallery-list hide/restore, and empty-record deletion preserving disk directory');assert.deepEqual(errors,[]);
}finally{
 if(existsSync(hostPath))await rmdir(hostPath);
 if(p&&source)for(const g of (await api('galleries?source_id='+source.id)).data)if(g.relative_path===folder)await api('galleries/'+g.id,'DELETE',{});
 await b.close();
}
