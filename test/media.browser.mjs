/** UI acceptance with synthetic fixtures and actual downloads. No production data. */
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { credentials, unlock } from './browser-fixture.mjs';
import { nativeLogin, setTags } from './native-fixture.mjs';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
assert.equal(new URL(credentials.daemon_url).origin,'http://127.0.0.1:18080');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const suffix=Date.now(),email=`media-accept-${suffix}@example.test`,password='Local-'+randomUUID(),groupName='验收限额'+suffix;
const imageFixture=process.env.VISIONSY_IMAGE_FIXTURE||join(homedir(),'docker-compose/visionsy-test/media/acceptance-scan/indexed.jpg');
const videoInput=process.env.VISIONSY_VIDEO_FIXTURE||'/tmp/visionsy-acceptance-video.mp4';
let admin,normalId,groupId,videoId,avatarPath,videoTempDir;const errors=[];
async function api(path,method='GET',data){return admin.evaluate(async({credentials,path,method,data})=>{if(!window.__acceptanceReader){const {BrowserClient}=await import('/client.js');const c=new BrowserClient();await c.unlock(credentials.dashboard_username,credentials.dashboard_password);window.__acceptanceReader=c;}const c=window.__acceptanceReader;return c.remote(c.connections().active_id,path,method,data);},{credentials,path,method,data});}
async function nav(name){await admin.locator(`a.nav-link[href="#${name}"]`).click();await admin.waitForTimeout(250);}
async function save(){await admin.locator('#edit-form button[type=submit]').click();await admin.locator('#dialog').waitFor({state:'hidden'});}
async function download(page,label){const promise=page.waitForEvent('download');await page.getByRole('link',{name:label,exact:true}).click();const d=await promise;assert.equal(await d.failure(),null);return readFile(await d.path());}
async function ready(id,galleryId){for(let i=0;i<90;i++){const r=(await api('resources?gallery_id='+galleryId)).data.find(r=>String(r.id)===String(id));if(r?.derivative_status==='ready')return r;await new Promise(r=>setTimeout(r,500));}throw new Error('Actual derivative worker did not finish');}
try{
 admin=await browser.newPage();admin.on('pageerror',e=>errors.push(e.message));await admin.goto(credentials.dashboard_url);await unlock(admin);
 const source=(await api('sources')).data.find(s=>s.root_path==='/data/visionsy/managed/acceptance-scan');assert.ok(source,'Run storage-outage.browser.mjs fixture setup first');
 const gallery=(await api('galleries?source_id='+source.id)).data.find(g=>g.relative_path==='');assert.ok(gallery);
 // Keep the original input for historical-record verification, but upload a private copy
 // with a unique comment so this run never collides with the recovery drill's original.
 const videoSource=await readFile(videoInput);const videoSourceHash=createHash('sha256').update(videoSource).digest('hex');
 const acceptanceDir=dirname(imageFixture);
 videoTempDir=await mkdtemp(join(tmpdir(),'visionsy-media-'));
 const videoFixture=join(videoTempDir,basename(videoInput));
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-i',videoInput,'-c','copy','-metadata','comment=visionsy-acceptance-'+suffix+'-'+randomUUID(),'-f','mp4',videoFixture],{stdio:'pipe'});
 const videoCopy=await readFile(videoFixture);
 // Only retry records that match the historical input bytes and clearly live in the acceptance directory.
 const oldVideos=(await api('resources?q=visionsy-acceptance-video')).data.filter(r=>r.original_ext==='mp4'&&String(r.gallery_id)===String(gallery.id)&&r.checksum_sha256===videoSourceHash&&existsSync(join(acceptanceDir,basename(r.relative_path))));
 if(oldVideos.length){
  await nav('resources');await admin.locator('[name=q]').fill('visionsy-acceptance-video');await admin.locator('#search-form [type=submit]').click();
  for(const row of oldVideos){if(row.derivative_status!=='ready')await admin.locator(`[data-action=retry][data-id="${row.id}"]`).click();const fixed=await ready(row.id,row.gallery_id);assert.equal(fixed.taken_at,null);assert.ok(fixed.has_preview);}
  console.log('PASS matching acceptance video records recover through Dashboard retry; unset camera dates stay null');
 }
 const image=(await api('resources?gallery_id='+gallery.id)).data.find(r=>r.original_name==='indexed.jpg');assert.ok(image);await ready(image.id,gallery.id);
 await nav('galleries');await admin.locator('#search-form [name=q]').fill(gallery.name);await admin.locator('#search-form [type=submit]').click();await admin.locator(`[data-action=browse][data-id="${gallery.id}"]`).click();await admin.getByRole('heading',{name:'媒体素材',exact:true}).waitFor();
 const card=admin.locator('.media-card').filter({has:admin.locator(`[data-action=edit][data-id="${image.id}"]`)});await card.locator('img').waitFor();await card.locator('img').evaluate(img=>img.decode());
 await card.locator('[data-action=edit]').click();await admin.locator('#edit-form [name=title]').fill('媒体验收图片');await setTags(admin.locator('#edit-form'),['验收','synthetic']);await save();
 console.log('PASS Dashboard signed thumbnail renders; metadata form saves and search filters work');
 const native=await browser.newPage({acceptDownloads:true,reducedMotion:'reduce'});native.on('pageerror',e=>errors.push(e.message));await native.goto(credentials.daemon_url+'/login');await nativeLogin(native,credentials.daemon_admin_email,credentials.daemon_admin_password);await native.waitForURL('**/dashboard');
 await native.goto(credentials.daemon_url+'/media/'+image.id);await native.locator('img[src$="/preview"]').evaluate(img=>img.decode());
 const original=await download(native,'下载无水印原图');const fixture=await readFile(imageFixture);assert.equal(createHash('sha256').update(original).digest('hex'),createHash('sha256').update(fixture).digest('hex'));
 console.log('PASS native CAPTCHA login → real image preview → browser original download with matching SHA-256');
 if(oldVideos.length){await native.goto(credentials.daemon_url+'/media/'+oldVideos[0].id);await native.locator('img[src$="/preview"]').evaluate(img=>img.decode());assert.deepEqual(await download(native,'下载无水印原图'),videoSource);console.log('PASS recovered video has a real preview and intact browser download; matching acceptance records left intact');}
 await native.goto(credentials.daemon_url+'/media/upload');await native.locator('[name=storage_source_id]').selectOption(String(source.id));await native.locator('[name=gallery_id]').selectOption(String(gallery.id));await native.locator('[name=file]').setInputFiles(videoFixture);await native.locator('[name=title]').fill('媒体验收视频'+suffix);await native.getByRole('button',{name:'上传到图库',exact:true}).click();await native.waitForURL(/\/media\/\d+$/);videoId=Number(new URL(native.url()).pathname.split('/').pop());
 // Poll the actual worker state, then load the user-facing preview.
 for(let i=0;i<90;i++){const row=(await api('resources?gallery_id='+gallery.id)).data.find(r=>r.id===videoId);if(row?.derivative_status==='ready')break;if(i===89)throw new Error('Video cover generation did not finish');await native.waitForTimeout(500);}
 await native.reload();await native.locator('img[src$="/preview"]').evaluate(img=>img.decode());const video=await download(native,'下载无水印原图');assert.deepEqual(video,videoCopy);
 console.log('PASS native video upload → actual background cover generation → cover preview → original byte-for-byte download');
 await native.goto(credentials.daemon_url+'/media/upload');await native.locator('[name=storage_source_id]').selectOption(String(source.id));await native.locator('[name=gallery_id]').selectOption(String(gallery.id));await native.locator('[name=file]').setInputFiles(videoFixture);await native.locator('[name=title]').fill('重复上传');await native.getByRole('button',{name:'上传到图库',exact:true}).click();await native.getByText(/相同内容的素材已存在/).waitFor();assert.ok(await native.getByRole('button',{name:'上传到图库',exact:true}).isEnabled());
 console.log('PASS duplicate upload explains rejection and restores a usable upload form');
 await nav('groups');await admin.getByRole('button',{name:'创建用户组',exact:true}).click();await admin.locator('#edit-form [name=name]').fill(groupName);await admin.locator('#edit-form [name=download_limit_per_day]').fill('1');for(const flag of ['can_browse','can_preview','can_download_watermarked'])await admin.locator('#edit-form [name='+flag+']').check();await save();groupId=(await api('groups')).data.find(g=>g.name===groupName).id;
 await nav('users');await admin.getByRole('button',{name:'创建用户',exact:true}).click();for(const [name,value]of Object.entries({display_name:'媒体验收'+suffix,email,password}))await admin.locator('#edit-form [name='+name+']').fill(value);await admin.locator('#edit-form [name=user_group_id]').selectOption(String(groupId));await save();normalId=(await api('users?q='+email)).data[0].id;
 const normal=await browser.newPage({acceptDownloads:true,reducedMotion:'reduce'});normal.on('pageerror',e=>errors.push(e.message));await normal.goto(credentials.daemon_url+'/login');await nativeLogin(normal,email,password);await normal.waitForURL('**/dashboard');await normal.goto(credentials.daemon_url+'/media/'+image.id);await normal.locator('img[src$="/preview"]').evaluate(img=>img.decode());assert.equal(await normal.getByRole('link',{name:'下载无水印原图',exact:true}).count(),0);const jpeg=await download(normal,'下载带水印压缩图');assert.equal(jpeg.subarray(0,2).toString('hex'),'ffd8');assert.notDeepEqual(jpeg,fixture);
 const limited=normal.waitForResponse(r=>r.url().includes('/download/watermarked'));await normal.getByRole('link',{name:'下载带水印压缩图',exact:true}).click();const limitResponse=await limited;
 if(limitResponse.status()!==429){const u=(await api('users?q='+email)).data[0];const audit=(await api('audit?actor='+email)).data;console.log(JSON.stringify({quotaDiagnostic:{status:limitResponse.status(),cacheControl:limitResponse.headers()['cache-control'],userGroup:u.user_group_id,groupLimit:u.user_group?.download_limit_per_day,downloadAudits:audit.filter(x=>x.action.startsWith('media.download')).length}}));}
 assert.equal(limitResponse.status(),429);await normal.getByText(/已达到用户组/).waitFor();
 console.log('PASS group permissions: normal user previews and downloads watermarked JPEG, original hidden, second download rejected at daily quota');
 await nav('users');await admin.locator('[name=q]').fill(email);await admin.locator('#search-form [type=submit]').click();await admin.locator(`[data-action=edit][data-id="${normalId}"]`).click();await admin.locator('#edit-form [name=status]').selectOption('disabled');await save();const denied=await normal.goto(credentials.daemon_url+'/media/'+image.id);assert.equal(denied.status(),403);const previewDenied=await normal.goto(credentials.daemon_url+'/media/'+image.id+'/preview');assert.equal(previewDenied.status(),403);
 const blocked=await browser.newPage({reducedMotion:'reduce'});blocked.on('pageerror',e=>errors.push(e.message));await blocked.goto(credentials.daemon_url+'/login');await nativeLogin(blocked,email,password);await blocked.getByText('该账号已被禁用，如有疑问请联系管理员。',{exact:true}).waitFor();
 await admin.locator(`[data-action=edit][data-id="${normalId}"]`).click();await admin.locator('#edit-form [name=status]').selectOption('active');await save();await nativeLogin(blocked,email,password);await blocked.waitForURL('**/dashboard');
 await normal.goto(credentials.daemon_url+'/media/'+image.id);await normal.locator('img[src$="/preview"]').evaluate(img=>img.decode());
 console.log('PASS account disable immediately blocks existing media/preview session and new login; admin restoration allows login');
 await normal.goto(credentials.daemon_url+'/settings');await normal.locator('[name=display_name]').fill('已更名'+suffix);await normal.getByRole('button',{name:'保存名称',exact:true}).click();await normal.getByText('账户名称已更新。',{exact:true}).waitFor();assert.equal((await api('users?q='+email)).data[0].display_name,'已更名'+suffix);
 await normal.locator('[name=avatar]').setInputFiles(imageFixture);await normal.getByRole('button',{name:'保存头像',exact:true}).click();await normal.getByText('头像已更新。',{exact:true}).waitFor();await normal.locator('img[src*="/storage/avatars/"]').first().evaluate(img=>img.decode());avatarPath=(await api('users?q='+email)).data[0].avatar_path;
 const newPassword='Settings-'+randomUUID();await normal.goto(credentials.daemon_url+'/settings/password');
 for(const [name,value]of Object.entries({current_password:'wrong-'+password,password:newPassword,password_confirmation:newPassword}))await normal.locator('[name='+name+']').fill(value);await normal.getByRole('button',{name:'更新密码',exact:true}).click();await normal.getByText('当前密码不正确。',{exact:true}).waitFor();assert.equal(await normal.locator('[name=password]').inputValue(),'');
 for(const [name,value]of Object.entries({current_password:password,password:'汉'.repeat(30),password_confirmation:'汉'.repeat(30)}))await normal.locator('[name='+name+']').fill(value);await normal.getByRole('button',{name:'更新密码',exact:true}).click();await normal.getByText('密码的 UTF-8 长度不能超过 72 字节。',{exact:true}).waitFor();assert.equal(await normal.locator('[name=password]').inputValue(),'');
 for(const [name,value]of Object.entries({current_password:password,password:newPassword,password_confirmation:newPassword}))await normal.locator('[name='+name+']').fill(value);await normal.getByRole('button',{name:'更新密码',exact:true}).click();await normal.getByText('密码已更新。',{exact:true}).waitFor();
 const changed=await browser.newPage({reducedMotion:'reduce'});await changed.goto(credentials.daemon_url+'/login');await nativeLogin(changed,email,newPassword);await changed.waitForURL('**/dashboard');
 console.log('PASS personal name update, real avatar upload/render, wrong-current-password feedback and new-password login');
 const guest=await browser.newPage();await guest.goto(credentials.daemon_url+'/media/'+image.id);await guest.locator('img[src$="/thumb"]').evaluate(img=>img.decode());assert.ok(await guest.getByRole('link',{name:'登录后下载',exact:true}).isVisible());
 for(const [width,height]of [[1440,900],[390,844]]){await native.setViewportSize({width,height});for(const path of ['/dashboard','/settings','/settings/password','/media','/media/galleries','/media/'+image.id,'/media/upload']){const response=await native.goto(credentials.daemon_url+path);assert.equal(response.status(),200);assert.ok(await native.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' viewport overflow');}}
 console.log('PASS guest thumbnail boundary and seven native pages at desktop/mobile widths');assert.deepEqual(errors,[]);
}finally{
 try{
  if(admin){if(normalId)await api('users/'+normalId,'DELETE',{});if(groupId)await api('groups/'+groupId,'DELETE',{});if(videoId)await api('resources/'+videoId,'DELETE',{});}
  if(avatarPath){assert.equal(new URL(credentials.daemon_url).origin,'http://127.0.0.1:18080');assert.match(avatarPath,/^avatars\/[A-Za-z0-9]+\.(jpe?g|png|webp)$/);execFileSync('docker',['exec','visionsy-split-test-daemon-1','rm','--','/app/storage/app/public/'+avatarPath],{stdio:'pipe'});}
 }finally{
  if(videoTempDir)await rm(videoTempDir,{recursive:true,force:true});
  await browser.close();
 }
}
