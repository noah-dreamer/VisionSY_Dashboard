/** Play the first-party login game using its normal keyboard controls. No token injection. */
export async function solveCaptcha(page) {
 const trigger=page.getByRole('checkbox',{name:'点击进行人机验证'});
 if(!await trigger.count())return;
 let challengeStatus;
 const observe=response=>{if(new URL(response.url()).pathname==='/captcha/challenge')challengeStatus=response.status();};page.on('response',observe);
 await trigger.click();
 try{await page.locator('.clawcap').waitFor({timeout:10000});}
 catch{throw new Error(`CAPTCHA did not open: HTTP ${challengeStatus}; ${await page.locator('#claw-captcha-root').innerText()}; modal count ${await page.locator('#claw-captcha-modal').count()}`);}
 finally{page.off('response',observe);}
 await page.waitForTimeout(2800);
 async function moveTo(x) {
  await page.locator('.clawcap').focus();
  for(let i=0;i<60;i++) {
   const box=await page.locator('.cc-rig').boundingBox();const delta=x-box.x-box.width/2;
   if(Math.abs(delta)<5)return;
   const key=delta>0?'ArrowRight':'ArrowLeft';await page.keyboard.down(key);await page.waitForTimeout(Math.min(250,Math.max(20,Math.abs(delta)*4)));await page.keyboard.up(key);await page.waitForTimeout(350);
  }throw new Error('Could not align the claw using keyboard controls');
 }
 const target=await page.locator('.clawcap-sub-toy').getAttribute('src');
 const box=await page.locator(`.cc-toy[src="${target}"]`).boundingBox();
 await moveTo(box.x+box.width/2);await page.getByRole('button',{name:'Grab',exact:true}).click();
 await page.locator('.cc-action').filter({hasText:'Drop'}).waitFor({timeout:10000});
 const tray=await page.locator('.cc-tray').boundingBox();await moveTo(tray.x+tray.width/2);
 await page.locator('.cc-action').filter({hasText:'Drop'}).click();await page.getByRole('checkbox',{name:'人机验证已通过',exact:true}).waitFor({timeout:10000});
}
export async function nativeLogin(page,email,password) {
 await page.goto(new URL('/login',page.url()).href);await page.locator('[name=email]').fill(email);await page.locator('[name=password]').fill(password);await solveCaptcha(page);await page.getByRole('button',{name:'登录',exact:true}).click();
}

/** Enter tags through the visible editor; retain support for unenhanced forms. */
export async function setTags(root, tags) {
 const draft=root.locator('.tag-draft');
 if(!await draft.count())return root.locator('[name=tags]').fill(tags.join(', '));
 while(await root.locator('.tag-remove').count())await root.locator('.tag-remove').last().click();
 for(const tag of tags){await draft.fill(tag);await draft.press('Enter');}
}
