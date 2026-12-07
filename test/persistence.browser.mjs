/** Restart only the isolated daemon, retaining the same real browser sessions. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { credentials, unlock } from './browser-fixture.mjs';
import { nativeLogin } from './native-fixture.mjs';
assert.equal(new URL(credentials.daemon_url).origin,'http://127.0.0.1:18080');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const panel=await b.newPage();await panel.goto(credentials.dashboard_url);await unlock(panel);
 const api=async path=>panel.evaluate(async({credentials,path})=>{if(!window.__acceptanceReader){const{BrowserClient}=await import('/client.js');const c=new BrowserClient();await c.unlock(credentials.dashboard_username,credentials.dashboard_password);window.__acceptanceReader=c;}const c=window.__acceptanceReader;return c.remote(c.connections().active_id,path);},{credentials,path});
 const resources=(await api('resources')).data;const image=resources.find(r=>r.original_name==='indexed.jpg');assert.ok(image);
 const sourceIds=(await api('sources')).data.map(s=>s.id).sort();
 const native=await b.newPage({reducedMotion:'reduce'});await native.goto(credentials.daemon_url+'/login');await nativeLogin(native,credentials.daemon_admin_email,credentials.daemon_admin_password);await native.waitForURL('**/dashboard');await native.goto(credentials.daemon_url+'/media/'+image.id);await native.locator('img[src$="/preview"]').evaluate(i=>i.decode());
 execFileSync('docker',['restart','visionsy-split-test-daemon-1'],{stdio:'pipe',timeout:120000});
 for(let i=0;i<180;i++){if(execFileSync('docker',['inspect','visionsy-split-test-daemon-1','--format','{{.State.Health.Status}}'],{encoding:'utf8'}).trim()==='healthy')break;if(i===179)throw new Error('Restart health deadline exceeded');await new Promise(r=>setTimeout(r,500));}
 assert.deepEqual((await api('sources')).data.map(s=>s.id).sort(),sourceIds);
 const restored=(await api('resources')).data.find(r=>r.id===image.id);assert.equal(restored.title,image.title);assert.equal(restored.checksum_sha256,image.checksum_sha256);
 await panel.locator('a.nav-link[href="#overview"]').click();await panel.getByRole('heading',{name:'工作空间总览',exact:true}).waitFor();
 await native.reload();assert.equal(new URL(native.url()).pathname,'/media/'+image.id);await native.locator('img[src$="/preview"]').evaluate(i=>i.decode());
 console.log('PASS actual daemon restart preserves same-browser native login, unlocked Dashboard connection, source/media identities, metadata and preview');
 const before=(await api('overview')).runtime.processes.find(p=>p.name==='worker').pid;
 await panel.locator('a.nav-link[href="#tasks"]').click();await panel.getByRole('button',{name:'重启队列进程',exact:true}).click();await panel.locator('#edit-form button[type=submit]').click();await panel.locator('#dialog').waitFor({state:'hidden'});
 let after=before;for(let i=0;i<60;i++){after=(await api('overview')).runtime.processes.find(p=>p.name==='worker').pid;if(after!==before)break;await panel.waitForTimeout(500);}assert.notEqual(after,before);
 console.log('PASS Dashboard worker-restart action actually replaces the isolated queue process');
}finally{await b.close();}
