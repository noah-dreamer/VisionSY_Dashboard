/** The direct Dashboard must render its connection page without a backend or session lookup. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const { chromium }=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const publicRoot=new URL('../public/',import.meta.url);
const contentTypes={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.ico':'image/x-icon'};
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
 console.log('PASS: backend-free direct Dashboard renders the narrow-screen connect form without login or /api/session');
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
