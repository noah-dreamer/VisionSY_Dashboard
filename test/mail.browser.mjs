/** Real browser + SMTP acceptance. Run only with the isolated local Daemon and Mailpit. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { credentials, unlock } from './browser-fixture.mjs';
import { solveCaptcha } from './native-fixture.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const daemon = new URL(credentials.daemon_url);
assert.ok(['127.0.0.1', 'localhost'].includes(daemon.hostname), 'Local isolated daemon required');
const mailbox = new URL(process.env.MAILPIT_URL || 'http://127.0.0.1:18025');
assert.ok(['127.0.0.1', 'localhost'].includes(mailbox.hostname), 'Local SMTP inbox required');
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: process.env.HEADED !== '1', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const suffix = Date.now(), email = `accept-mail-${suffix}@example.test`, password = 'Local-' + randomUUID();
const delivered = new Set(), errors = [], posts = [];
let admin;
const probeContainer=process.env.VISIONSY_PROBE_CONTAINER;
if(probeContainer)assert.equal(probeContainer,'visionsy-lan-probe-test-probe-1','Only the owned isolated probe may be stopped');
const probe=(action)=>{if(probeContainer)execFileSync('docker',[action,probeContainer],{stdio:'pipe',timeout:30000});};
async function waitForLocalProbe(){
 for(let i=0;i<50;i++){try{const r=await fetch('http://127.0.0.1:18099/');if(r.status===204)return;}catch{}await new Promise(r=>setTimeout(r,100));}
 throw new Error('The configured local test probe did not become ready');
}
const api = async (path, method = 'GET', data) => admin.evaluate(async ({credentials,path,method,data}) => {
 const { BrowserClient } = await import('/client.js'); const c = new BrowserClient();
 await c.unlock(credentials.dashboard_username,credentials.dashboard_password);
 return c.remote(c.connections().active_id,path,method,data);
}, {credentials,path,method,data});
async function receive(recipient, subject, exclude = new Set()) {
 for (let i=0;i<40;i++) {
  const box = await (await fetch(new URL('/api/v1/messages',mailbox))).json();
  const row = box.messages.find(m=>m.To.some(t=>t.Address===recipient) && m.Subject.includes(subject) && !exclude.has(m.ID));
  if(row) { delivered.add(row.ID); return (await fetch(new URL('/api/v1/message/'+row.ID,mailbox))).json(); }
  await new Promise(r=>setTimeout(r,250));
 } throw new Error('Expected SMTP message did not reach the local inbox');
}
async function saveMail({port=1025,enabled=true}={}) {
 await admin.locator('a.nav-link[href="#mail"]').click();await admin.locator('#mail-form').waitFor();
 const f=admin.locator('#mail-form');
 for(const [name,value] of Object.entries({host:process.env.MAILPIT_SMTP_HOST||'visionsy-mailpit',port:String(port),username:'',password:'',from_address:'visionsy@example.test',from_name:'VisionSY Acceptance'})) await f.locator(`[name=${name}]`).fill(value);
 await f.locator('[name=security]').selectOption('none');await f.locator('[name=enabled]').setChecked(enabled);await f.locator('[name=clear_password]').check();
 const saved=admin.waitForResponse(r=>r.request().method()==='PUT' && r.url().endsWith('/mail'));
 await f.getByRole('button',{name:'保存发信设置'}).click();assert.equal((await saved).status(),200);await admin.waitForTimeout(400);
}
async function register(page) {
 await page.goto(credentials.daemon_url+'/register');
 for(const [name,value] of Object.entries({display_name:'邮件验收'+suffix,email,password,password_confirmation:password})) await page.locator(`[name=${name}]`).fill(value);
 await page.getByRole('button',{name:'创建账号',exact:true}).click();await page.waitForLoadState('networkidle');
}
try {
 probe('stop');
 admin = await browser.newPage();await admin.goto(credentials.dashboard_url+'/#mail');await unlock(admin);await admin.locator('a.nav-link[href="#mail"]').click();await admin.locator('#mail-form').waitFor();
 const page=await browser.newPage();const activationEvents=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{const path=new URL(r.url()).pathname;if(r.request().method()==='POST')posts.push({path,status:r.status()});if(path==='/proof'||path==='/dashboard/recheck-activation')activationEvents.push({path,status:r.status()});});
 page.on('requestfailed',r=>{const path=new URL(r.url()).pathname;if(path==='/proof')activationEvents.push({path,failure:r.failure()?.errorText});});
 await saveMail({enabled:false});await register(page);
 assert.equal(new URL(page.url()).pathname,'/register');await page.getByText('网站尚未开通邮件发送，请联系管理员后再试。',{exact:true}).waitFor();
 assert.equal((await api('users?q='+email)).data.length,0);assert.equal(await page.locator('[name=password]').inputValue(),'');
 console.log('PASS native registration: disabled mail is explained, no stranded account, password not retained');
 await saveMail({port:1});await register(page);
 await page.getByText('暂时无法发送验证邮件，请稍后重试或联系管理员。',{exact:true}).waitFor();
 assert.equal((await api('users?q='+email)).data.length,0);
 await admin.locator('#mail-test-form [name=recipient]').fill(email);await admin.locator('#mail-test-form button').click();
 await admin.locator('#mail-test-result.error').filter({hasText:'发送失败'}).waitFor();
 console.log('PASS native registration and Dashboard test: real SMTP connection failure is actionable and retryable');
 await saveMail();await admin.locator('#mail-test-form [name=recipient]').fill('test-'+email);await admin.locator('#mail-test-form button').click();
 await admin.locator('#mail-test-result').filter({hasText:'已接受'}).waitFor();await receive('test-'+email,'邮件服务测试');
 await register(page);assert.equal(new URL(page.url()).pathname,'/email/verify');
 const first=await receive(email,'验证码');const code=(first.Text+' '+first.HTML).match(/\b\d{6}\b/)?.[0];assert.ok(code,'Code must come from SMTP inbox');
 await page.getByRole('button',{name:'验证并继续',exact:true}).isDisabled().then(v=>assert.ok(v));
 const resend=page.locator('form[action$="verification-notification"] button');assert.ok(await resend.isDisabled());await page.reload();assert.ok(await resend.isDisabled());
 console.log('PASS SMTP recovery: same registration succeeds, actual code received; cooldown survives browser refresh');
 await saveMail({port:1});
 console.log('WAIT real resend cooldown (no database or clock changes)');
 await resend.waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('form[action$="verification-notification"] button').disabled,{},{timeout:75000});
 await resend.click();await page.getByText('暂时无法发送验证邮件，请稍后重试或联系管理员。',{exact:true}).waitFor();assert.equal(await resend.isDisabled(),false);
 await page.locator('[name=code]').fill(code);await page.getByRole('button',{name:'验证并继续',exact:true}).click();await page.waitForURL('**/dashboard');
 assert.ok((await api('users?q='+email)).data[0].status!=='pending_email_verification');
 await page.locator('#recheck-btn').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('#recheck-btn').disabled,{}, {timeout:5000});
 console.log('PASS failed resend preserves the previously delivered code; browser verification changes business state and network check finishes');
 if(probeContainer){
  assert.equal((await api('users?q='+email)).data[0].status,'pending_activation');
  await page.getByText(/未能连接内网检测服务/).waitFor();probe('start');await waitForLocalProbe();
  await page.locator('#recheck-btn').click();
  try{await page.getByText('账号已激活',{exact:true}).waitFor({timeout:15000});}
  catch{console.log(JSON.stringify({activationDiagnostic:{events:activationEvents,pageErrors:errors,path:new URL(page.url()).pathname,text:(await page.locator('body').innerText()).split('\n').filter(s=>/内网|激活|检测/.test(s)),state:await page.evaluate(()=>({challengeLength:document.querySelector('meta[name="intranet-challenge"]')?.content.length,proofLength:document.querySelector('#recheck-proof')?.value.length}))}}));throw new Error('Real local probe activation did not finish');}
  const activated=(await api('users?q='+email)).data[0];assert.equal(activated.status,'active');assert.ok(activated.activated_at);
  console.log('PASS offline probe keeps account pending; actual probe restart → browser signed proof → backend activation without IP/CIDR');
 }
 await saveMail();
 const reset=await browser.newPage();await reset.goto(credentials.daemon_url+'/forgot-password');await reset.locator('[name=email]').fill(email);await reset.getByRole('button',{name:'发送重置链接',exact:true}).click();
 await reset.getByText('如果该邮箱已注册，重置链接已发送，请查收。',{exact:true}).waitFor();
 const message=await receive(email,'Reset');const raw=message.Text.match(/https?:\/\/[^\s<>]*reset-password[^\s<>]*/)?.[0];assert.ok(raw,'Reset link must come from SMTP message');const link=new URL(raw);assert.equal(link.origin,daemon.origin);
 await reset.goto(link.href);const newPassword='Reset-'+randomUUID();const longPassword='汉'.repeat(30);await reset.locator('[name=password]').fill(longPassword);await reset.locator('[name=password_confirmation]').fill(longPassword);await reset.getByRole('button',{name:'重置密码',exact:true}).click();await reset.getByText('密码的 UTF-8 长度不能超过 72 字节。',{exact:true}).waitFor();assert.equal(await reset.locator('[name=password]').inputValue(),'');
 await reset.locator('[name=password]').fill(newPassword);await reset.locator('[name=password_confirmation]').fill(newPassword);await reset.getByRole('button',{name:'重置密码',exact:true}).click();await reset.waitForURL('**/login');
 await reset.locator('[name=email]').fill(email);await reset.locator('[name=password]').fill(newPassword);await solveCaptcha(reset);await reset.getByRole('button',{name:'登录',exact:true}).click();await reset.waitForURL('**/dashboard');
 console.log('PASS password recovery: real SMTP reset link → browser form → login using new password');
 assert.deepEqual(errors,[]);assert.ok(posts.some(p=>p.path==='/email/verify-code'));console.log('PASS real UI requests and zero page errors');
} finally {
 probe('start');
 if(admin) {
  for(const user of (await api('users?q='+email).catch(()=>({data:[]}))).data) if(user.email===email) await api('users/'+user.id,'DELETE',{});
  await saveMail().catch(()=>{});
 }
 for(const id of delivered) await fetch(new URL('/api/v1/messages',mailbox),{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({IDs:[id]})}).catch(()=>{});
 await browser.close();
}
