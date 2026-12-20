/** The direct Dashboard must render its connection page without a backend or session lookup. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const publicRoot=new URL('../public/',import.meta.url);
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon'};
// Serve only the public static assets; no dashboard backend or API routes exist.
const server=createServer(async (request,response)=>{
  try{
    const pathname=decodeURIComponent(new URL(request.url,'http://dashboard.test').pathname);
    const relative=pathname==='/'?'index.html':pathname.replace(/^\/+/,'');
    const file=new URL(relative,publicRoot);
    if(!file.href.startsWith(publicRoot.href))throw new Error('Outside public root');
    const body=await readFile(file);
    response.writeHead(200,{'Content-Type':contentTypes[extname(relative)]||'application/octet-stream'});
    response.end(body);
  }catch{response.writeHead(404);response.end('Not found');}
});
server.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
const hero=await fetch(base+'/campus.webp');
assert.equal(hero.status,200,'Static test server must serve the campus hero');
assert.equal(hero.headers.get('content-type'),'image/webp','Static test server must map .webp to image/webp');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});const requests=[];
 page.on('request',request=>requests.push(new URL(request.url())));
 await page.goto(base,{waitUntil:'domcontentloaded'});
 await page.locator('#connect-form').waitFor();
 assert.equal(await page.locator('#auth-form').count(),0,'Direct Dashboard must not render a login form');
 assert.equal(await page.locator('input[name=username]').count(),0);
 assert.equal(await page.locator('input[name=password]').count(),0);
 assert.equal(await page.locator('#startup-shell').count(),0);
 const urlInput=page.locator('#connect-form input[name=url]'),tokenInput=page.locator('#connect-form input[name=token]'),probe=page.locator('#test-connection');
 assert.ok(await urlInput.isVisible()&&await urlInput.isEnabled());assert.ok(await tokenInput.isVisible()&&await tokenInput.isEnabled());assert.ok(await probe.isVisible()&&await probe.isEnabled());
 for(const width of [390,320]){
  await page.setViewportSize({width,height:844});await page.locator('#connect-form').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`No horizontal overflow at ${width}px`);
  const box=await page.locator('#connect-form').boundingBox();
  assert.ok(box&&box.x>=0&&box.x+box.width<=width+1,`Connect form must fit a ${width}px viewport`);
 }
 assert.equal(requests.some(url=>url.pathname==='/api/session'),false,'Direct Dashboard must not look up a dashboard session');
 assert.equal(requests.some(url=>url.pathname.startsWith('/api/')),false,'Direct Dashboard must not call a backend API');
 const desktop=await browser.newPage({viewport:{width:1440,height:900}});const desktopRequests=[];
 desktop.on('request',request=>desktopRequests.push(new URL(request.url())));
 try{
  await desktop.goto(base,{waitUntil:'domcontentloaded'});
  await desktop.locator('#connect-form').waitFor();
  assert.equal(await desktop.locator('#auth-form').count(),0,'Desktop direct Dashboard must not render a login form');
  assert.equal(await desktop.locator('#startup-shell').count(),0);
  const desktopUrl=desktop.locator('#connect-form input[name=url]'),desktopToken=desktop.locator('#connect-form input[name=token]'),desktopSubmit=desktop.locator('#connect-form [type=submit]');
  assert.ok(await desktopUrl.isVisible()&&await desktopUrl.isEnabled(),'Desktop service URL field must be usable');
  assert.ok(await desktopToken.isVisible()&&await desktopToken.isEnabled(),'Desktop management key field must be usable');
  assert.ok(await desktopSubmit.isVisible()&&await desktopSubmit.isEnabled(),'Desktop connect submit must be usable');
  assert.ok(await desktop.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow on the desktop connect page');
  const desktopBox=await desktop.locator('#connect-form').boundingBox();
  assert.ok(desktopBox&&desktopBox.x>=0&&desktopBox.x+desktopBox.width<=1441,'Connect form must fit a desktop viewport');
  assert.equal(desktopRequests.some(url=>url.pathname.startsWith('/api/')),false,'Desktop direct Dashboard must not call a backend API');
 }finally{await desktop.close();}
 await page.setViewportSize({width:320,height:568});
 await page.locator('#connect-form').waitFor();
 const submitButton=page.locator('#connect-form [type=submit]');
 await submitButton.waitFor();
 const scrollable=await page.evaluate(()=>{
  for(let node=document.querySelector('#connect-form [type=submit]');node;node=node.parentElement){
   const overflow=getComputedStyle(node).overflowY;
   if(/(auto|scroll)/.test(overflow)&&node.scrollHeight>node.clientHeight+1)return true;
  }
  return document.documentElement.scrollHeight>innerHeight;
 });
 assert.ok(scrollable,'Narrow direct page must provide a vertical scroll container');
 await submitButton.scrollIntoViewIfNeeded();
 const submitBox=await submitButton.boundingBox();
 assert.ok(submitBox&&submitBox.y>=-1&&submitBox.y+submitBox.height<=569,`Connect submit must be reachable by scrolling at 320px (got ${submitBox?`${submitBox.y}+${submitBox.height}`:'no box'})`);
 assert.ok(await submitButton.isVisible()&&await submitButton.isEnabled(),'Connect submit must be visible and enabled after scrolling');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow at 320px after scrolling');
 console.log('PASS: desktop direct page renders and the narrow-screen connect submit is reachable by scrolling');
 console.log('PASS: backend-free direct Dashboard renders the narrow-screen connect form without login or /api/session');
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
