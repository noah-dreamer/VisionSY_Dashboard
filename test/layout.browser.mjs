/** Read-only layout regression checks against the local split-test dashboard.
 * PLAYWRIGHT_MODULE can point to an external playwright-core installation.
 * Credentials are read from the ignored local test file and never logged.
 */
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const { credentials, unlock } = await import('./browser-fixture.mjs');
const output = process.env.VISIONSY_LAYOUT_SCREENSHOTS || join(tmpdir(), 'visionsy-sidebar-qa');
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [];
const pages = [['overview','工作空间总览'],['users','用户管理'],['groups','用户组与权限'],['sources','媒体目录'],['galleries','图库管理'],['resources','媒体素材'],['tasks','后台任务'],['audit','审计日志'],['backups','数据库备份'],['mail','邮件服务'],['connections','媒体服务连接'],['settings','控制台设置']];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 720 }, locale: 'zh-CN' });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(credentials.dashboard_url+'/#users');
  await unlock(page);
  await page.locator('a.nav-link[href="#users"]').click();
  await page.getByRole('heading', { name: '用户管理', exact: true }).waitFor();
  assert.equal(await page.locator('a.nav-link[href="#keys"]').count(),0,'Key-management menu must be removed');
  await page.goto(credentials.dashboard_url+'/#keys');
  await page.getByRole('heading',{name:'媒体服务连接',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'创建新密钥',exact:true}).count(),0);
  console.log('PASS: removed key-management menu and old URL redirects to connections');
  for (const [width,height] of [[1382,860],[1440,900],[1440,720],[1366,768],[1280,600],[1024,450],[844,390],[1024,300]]) {
    await page.setViewportSize({width,height});
    const desktopNavControls=await page.evaluate(()=>{
      const info=selector=>{const el=document.querySelector(selector),style=getComputedStyle(el);return {display:style.display,visibility:style.visibility,rect:el.getBoundingClientRect().toJSON()};};
      return {toggle:info('.topbar [data-action="toggle-mobile-nav"]'),close:info('.sidebar [data-action="close-mobile-nav"]')};
    });
    assert.equal(desktopNavControls.toggle.display,'none',`${width}x${height}: desktop mobile menu trigger must be hidden`);
    assert.equal(desktopNavControls.close.display,'none',`${width}x${height}: desktop mobile menu close button must be hidden`);
    assert.equal(await page.locator('.topbar [data-action="toggle-mobile-nav"]').isVisible(),false,`${width}x${height}: desktop mobile menu trigger visible`);
    assert.equal(await page.locator('.sidebar [data-action="close-mobile-nav"]').isVisible(),false,`${width}x${height}: desktop mobile menu close visible`);
    for (const [name,title] of pages) {
      await page.locator(`a.nav-link[href="#${name}"]`).click();
      await page.getByRole('heading',{name:title,exact:true}).waitFor();
      const geometry = await page.evaluate(() => {
        const sidebar=document.querySelector('.sidebar'),nav=sidebar.querySelector('nav'),foot=sidebar.querySelector('.sidebar-foot');
        const content=document.querySelector('.content'),topbar=document.querySelector('.topbar');
        const rect=element=>{const r=element.getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height};};
        return {viewport:innerHeight,sidebar:rect(sidebar),footer:rect(foot),nav:rect(nav),active:rect(nav.querySelector('.active')),main:rect(content),header:rect(topbar),
          footerVisible:getComputedStyle(foot).display!=='none',menuOverflow:nav.scrollHeight-nav.clientHeight,menuScroll:nav.scrollTop,menuFont:parseFloat(getComputedStyle(nav.querySelector('a')).fontSize),last:rect(nav.querySelector('a:last-child')),sidebarOverflow:sidebar.scrollHeight-sidebar.clientHeight,bodyOverflow:document.scrollingElement.scrollHeight-innerHeight,horizontalOverflow:document.documentElement.scrollWidth-innerWidth};
      });
      assert.ok(Math.abs(geometry.sidebar.height-height)<=1, `${width}x${height}/${name}: sidebar height`);
      if(geometry.footerVisible)assert.ok(geometry.footer.bottom<=height+1 && geometry.footer.top>=0, `${name}: footer outside sidebar`);
      if(geometry.footerVisible)assert.ok(geometry.nav.bottom<=geometry.footer.top+1, `${name}: menu overlaps footer`);
      assert.ok(geometry.menuOverflow<=1,`${width}x${height}/${name}: menu requires scrolling (${geometry.menuOverflow}px)`);
      assert.equal(geometry.menuScroll,0,`${name}: menu was scrolled to hide content`);
      assert.ok(geometry.menuFont>=11,`${name}: menu text shrank below 11px`);
      assert.ok(geometry.last.bottom<=geometry.nav.bottom+1,`${name}: bottom menu is clipped`);
      assert.ok(geometry.active.top>=geometry.nav.top-1 && geometry.active.bottom<=geometry.nav.bottom+1, `${name}: selected navigation item inaccessible`);
      assert.ok(geometry.sidebarOverflow<=1 && geometry.bodyOverflow<=1 && geometry.horizontalOverflow<=1, `${name}: viewport overflow`);
      assert.ok(geometry.main.top>=geometry.header.bottom-1 && geometry.main.bottom<=height+1, `${name}: main scroll area`);
      // Scrolling a long page must leave the entire sidebar in place.
      const independent = await page.evaluate(() => {
        const sidebar=document.querySelector('.sidebar'),content=document.querySelector('.content');
        const before=sidebar.getBoundingClientRect().top;content.scrollTop=content.scrollHeight;
        return {before,after:sidebar.getBoundingClientRect().top,navScroll:sidebar.querySelector('nav').scrollTop};
      });
      assert.equal(independent.before,independent.after,`${name}: page scroll moves the sidebar`);
      assert.equal(independent.navScroll,0,`${name}: page scroll changes the menu`);
      if(width===1440 && height===720 && ['users','overview'].includes(name)) {
        if(name==='users') {
          const filters=await page.locator('.toolbar > select').evaluateAll(elements=>elements.map(e=>({width:e.getBoundingClientRect().width,top:e.getBoundingClientRect().top})));
          assert.equal(filters.length,2);
          assert.ok(filters.every(f=>f.width<=230) && Math.abs(filters[0].top-filters[1].top)<1, 'User filters unnecessarily wrap to full rows');
        }
        await page.screenshot({path:join(output,`${name}-${width}x${height}.png`)});
      }
    }
    console.log(`PASS: ${width}x${height}, all ${pages.length} pages; complete unscrolled menu, readable text, bounded sidebar and independent content scroll`);
  }
  // Collapsing retains all navigation actions and survives page changes and reloads.
  await page.setViewportSize({width:1440,height:720});
  await page.getByRole('button',{name:'收起左侧菜单',exact:true}).click();
  assert.ok(await page.locator('.layout').evaluate(el=>el.classList.contains('sidebar-collapsed')));
  for(const [name,title] of pages){
    await page.locator(`a.nav-link[href="#${name}"]`).click();
    await page.getByRole('heading',{name:title,exact:true}).waitFor();
    const rail=await page.locator('.sidebar').boundingBox();
    assert.ok(rail.width<=80,'Collapsed sidebar did not release space');
    assert.ok(await page.locator('.sidebar nav').evaluate(nav=>nav.scrollHeight<=nav.clientHeight+1),'Collapsed icons require scrolling');
  }
  await page.reload();
  await unlock(page);
  await page.getByRole('heading',{name:'控制台设置',exact:true}).waitFor();
  assert.ok(await page.locator('.layout').evaluate(el=>el.classList.contains('sidebar-collapsed')),'Collapse preference lost on reload');
  await page.screenshot({path:join(output,'collapsed-1440x720.png')});
  await page.getByRole('button',{name:'展开左侧菜单',exact:true}).click();
  assert.ok(await page.locator('.sidebar').evaluate(el=>el.getBoundingClientRect().width>180));
  await page.locator('a.nav-link[href="#settings"]').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading',{name:'控制台设置',exact:true}).waitFor();
  console.log('PASS: collapse/expand, all icon links, remembered preference and keyboard access');
  for(const [width,height] of [[390,844],[760,600]]) {
    await page.setViewportSize({width,height});
    const menuToggle=page.locator('.topbar [data-action="toggle-mobile-nav"]');
    const sidebar=page.locator('.sidebar');
    const backdrop=page.locator('.nav-backdrop');
    await menuToggle.waitFor();
    assert.ok(await menuToggle.isVisible(),`${width}x${height}: mobile menu trigger missing`);
    const assertClosed=async label=>{
      await sidebar.waitFor({state:'hidden'});
      assert.equal(await menuToggle.getAttribute('aria-expanded'),'false',`${width}x${height}/${label}: menu trigger still expanded`);
      assert.equal(await page.locator('.layout').evaluate(el=>el.classList.contains('nav-open')),false,`${width}x${height}/${label}: drawer remained open`);
      assert.equal(await sidebar.isVisible(),false,`${width}x${height}/${label}: drawer still visible`);
      assert.equal(await backdrop.isVisible(),false,`${width}x${height}/${label}: backdrop still visible`);
      assert.equal(await page.locator('.main-wrap').evaluate(el=>el.inert||el.hasAttribute('inert')),false,`${width}x${height}/${label}: main content left inert`);
    };
    const openMenu=async (label,deep=false)=>{
      await menuToggle.click();
      await page.locator('.layout.nav-open').waitFor();
      await sidebar.waitFor({state:'visible'});
      assert.equal(await menuToggle.getAttribute('aria-expanded'),'true',`${width}x${height}/${label}: menu trigger not expanded`);
      assert.ok(await sidebar.isVisible(),`${width}x${height}/${label}: drawer not visible`);
      assert.ok(await backdrop.isVisible(),`${width}x${height}/${label}: backdrop not visible`);
      assert.equal(await page.locator('.sidebar .nav-link.active').count(),1,`${width}x${height}/${label}: selected navigation item missing`);
      assert.equal(await page.locator('.sidebar .nav-link.active').getAttribute('aria-current'),'page',`${width}x${height}/${label}: active item not marked aria-current`);
      assert.equal(await page.locator('.main-wrap').evaluate(el=>el.inert||el.hasAttribute('inert')),true,`${width}x${height}/${label}: main content must be inert while drawer is open`);
      await page.waitForFunction(()=>document.querySelector('.sidebar')?.contains(document.activeElement));
      if(deep){
        const items=await page.locator('.sidebar a[href], .sidebar button:not([disabled]), .sidebar summary').count();
        for(let i=0;i<=items;i++){
          await page.keyboard.press('Tab');
          assert.ok(await page.evaluate(()=>document.querySelector('.sidebar')?.contains(document.activeElement)),`${width}x${height}/${label}: Tab escaped drawer behind backdrop`);
        }
        await page.keyboard.press('Shift+Tab');
        assert.ok(await page.evaluate(()=>document.querySelector('.sidebar')?.contains(document.activeElement)),`${width}x${height}/${label}: Shift+Tab escaped drawer behind backdrop`);
      }
    };
    await assertClosed('initial');
    await openMenu('Esc close',true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('.layout')?.classList.contains('nav-open'));
    await assertClosed('Esc close');
    assert.ok(await menuToggle.evaluate(el=>el===document.activeElement),`${width}x${height}: Esc must return focus to menu trigger`);
    await openMenu('button close');
    await page.locator('.sidebar [data-action="close-mobile-nav"]').click();
    await page.waitForFunction(()=>!document.querySelector('.layout')?.classList.contains('nav-open'));
    await assertClosed('button close');
    for(const [name,title] of pages) {
      await openMenu(`open ${name}`);
      await page.locator(`a.nav-link[href="#${name}"]`).click();
      await page.getByRole('heading',{name:title,exact:true}).waitFor();
      await page.waitForFunction(()=>!document.querySelector('.layout')?.classList.contains('nav-open'));
      await assertClosed(`after ${name}`);
      assert.equal(await page.evaluate(()=>Boolean(document.querySelector('.sidebar')?.contains(document.activeElement))),false,`${width}x${height}/${name}: focus stayed behind closed drawer`);
      const selected=page.locator(`a.nav-link[href="#${name}"]`);
      assert.ok(await selected.evaluate(el=>el.classList.contains('active') && el.getAttribute('aria-current')==='page'),`${name}: clicked page is not selected in navigation`);
      assert.equal(await page.locator('.sidebar .nav-link.active').count(),1,`${name}: expected exactly one selected navigation item`);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${name}: mobile horizontal overflow`);
    }
    await openMenu('resize close');
    await page.setViewportSize({width:844,height:390});
    await page.waitForFunction(()=>!document.querySelector('.layout')?.classList.contains('nav-open'));
    assert.equal(await page.locator('.main-wrap').evaluate(el=>el.inert||el.hasAttribute('inert')),false,`${width}x${height}: main content left inert after desktop resize`);
    assert.equal(await page.locator('.topbar [data-action="toggle-mobile-nav"]').isVisible(),false,`${width}x${height}: mobile toggle visible after desktop resize`);
    await page.setViewportSize({width,height});
    await openMenu('orientation change close');
    await page.evaluate(()=>window.dispatchEvent(new Event('orientationchange')));
    await page.waitForFunction(()=>!document.querySelector('.layout')?.classList.contains('nav-open'));
    await assertClosed('orientation change close');
    await page.screenshot({path:join(output,`mobile-${width}x${height}.png`)});
    console.log(`PASS: ${width}x${height}, all ${pages.length} pages; drawer open/close, Esc, selected state and auto-close after navigation`);
  }
  assert.deepEqual(errors,[],'Browser exceptions');
} finally {
  await browser.close();
}
