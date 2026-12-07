/** Public native pages and the real login game at desktop, mobile and short heights. */
import assert from 'node:assert/strict';
import {credentials} from './browser-fixture.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const p=await b.newPage({reducedMotion:'reduce'});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 for(const [width,height]of [[1440,900],[390,844],[844,390]]){
  await p.setViewportSize({width,height});
  for(const path of ['/','/register','/forgot-password','/media','/media/galleries','/login']){const r=await p.goto(credentials.daemon_url+path);assert.equal(r.status(),200);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${path}: horizontal overflow at ${width}x${height}`);}
  const trigger=p.getByRole('checkbox',{name:'点击进行人机验证'});await trigger.click();await p.locator('.clawcap').waitFor();
  const dialog=p.getByRole('dialog',{name:'人机验证',exact:true});const box=await dialog.boundingBox();assert.ok(box.y>=7&&box.y+box.height<=height-7,`CAPTCHA dialog outside ${width}x${height} viewport`);
  await dialog.getByRole('button',{name:'Grab',exact:true}).scrollIntoViewIfNeeded();assert.ok(await dialog.getByRole('button',{name:'Grab',exact:true}).isVisible());await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});assert.ok(await trigger.evaluate(e=>e===document.activeElement));
  console.log(`PASS native public pages and CAPTCHA opening/scroll/Escape/focus at ${width}x${height}`);
 }assert.deepEqual(errors,[]);
}finally{await b.close();}
