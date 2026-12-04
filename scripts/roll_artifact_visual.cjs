'use strict';
// Exact built before/after roll UI; never deployed.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {chromium,firefox,webkit}=require(path.join(process.cwd(),'node_modules','playwright'));
const engine=process.env.BROWSER;
const root=process.env.PROOF_OUT;
const arms=[
  {name:'before',origin:'http://127.0.0.1:4300',sha:'209ca4b7f2663ad3bed0322a53629d1471f06380',html:'9c8458befbcbe45b1f82addf58beacac8a65eb75fa4c1545ed113bbdf90323ba'},
  {name:'after',origin:'http://127.0.0.1:4301',sha:'e0642806d3bf6bb23997c8948e717686e17f7c2c',html:'a81a46ee4d0aa4485de74fedd3533ab898b20a9d9bc3f88ea86821b8974861e3'}
];
const views=[[360,740],[390,844],[414,896],[561,900],[600,900],[768,1024],[900,1000],[1024,900],[1440,900]];
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const rows=[];
fs.mkdirSync(root,{recursive:true});
async function capture(browser,arm,width,height,theme){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,
   locale:'ru-RU',colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block',
   hasTouch:width<=768});
 const prefix=path.join(root,engine+'-'+width+'-'+theme+'-'+arm.name);
 try {
   // Preserve the site's actual theme initialization and consent behavior.
   await context.addInitScript(value=>localStorage.setItem('mc_theme',value),theme);
   await context.route('**/*',route=>{
     const url=new URL(route.request().url());
     return url.origin===arm.origin||['data:','blob:'].includes(url.protocol)
       ?route.continue():route.abort();
   });
   const page=await context.newPage();
   const errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   const release=await context.request.get(arm.origin+'/release.json');
   assert.equal((await release.json()).sha,arm.sha);
   const response=await page.goto(arm.origin+'/meringue-roll/',{waitUntil:'load'});
   assert.equal(response.status(),200);
   assert.equal(digest(await response.body()),arm.html);
   await page.locator('#loader').waitFor({state:'hidden',timeout:15000});
   await page.evaluate(async()=>{await document.fonts.ready;await document.querySelector('.hero-photo img').decode()});
   await page.waitForFunction(()=>document.documentElement.dataset.theme===localStorage.getItem('mc_theme'));
   assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
   await page.locator('.mc-consent-overlay.is-open #mc-consent-dialog').waitFor({state:'visible',timeout:15000});
   await page.evaluate(()=>document.fonts.ready);
   await page.screenshot({path:prefix+'-consent.png',animations:'disabled'});
   await page.locator('#mc-consent-dialog [data-choice="denied"]').click();
   await page.locator('.mc-consent-overlay').waitFor({state:'hidden'});
   assert.equal(await page.evaluate(()=>window.MiloviConsent.getChoice()),'denied');
   await page.evaluate(()=>window.scrollTo(0,0));
   await page.screenshot({path:prefix+'-hero.png',animations:'disabled'});
   const hero=await page.evaluate(()=>{
     const box=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100)};
     const img=document.querySelector('.hero-photo img');
     const cta=[...document.querySelectorAll('.hero-cta-group a')].map(e=>({text:e.innerText,href:e.getAttribute('href'),w:e.clientWidth,scroll:e.scrollWidth}));
     return {width:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,
       heading:box('.hero-title'),photo:box('.hero-photo'),price:box('.hero-price-block'),
       image:new URL(img.currentSrc).pathname,cta,heroText:document.querySelector('h1').innerText};
   });
   assert.equal(hero.width,width);assert.equal(hero.cta.length,3);
   assert(hero.image.includes('/img/meringue_roll'));
   const storage=page.locator('.ingredient').filter({has:page.locator('.ingredient-name',{hasText:'Хранение'})});
   assert.equal(await storage.count(),1);
   await storage.scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>{const e=[...document.querySelectorAll('.ingredient')].find(e=>e.querySelector('.ingredient-name')?.textContent.includes('Хранение'));return e&&Number(getComputedStyle(e.closest('.reveal')).opacity)>.99});
   const storageBox=await storage.evaluate(e=>{const a=e.querySelector('.ingredient-name').getBoundingClientRect(),b=e.querySelector('.ingredient-desc'),r=b.getBoundingClientRect();return {text:b.innerText,titleRight:a.right,left:r.left,right:r.right,client:b.clientWidth,scroll:b.scrollWidth}});
   // A storage screenshot without decoded lazy media is not visual proof.
   // Native lazy loading may not have selected a source for an offscreen image.
   // Scroll each displayed image into its load range and wait for actual decode.
   const originalScroll=await page.evaluate(()=>({x:scrollX,y:scrollY}));
   const images=storage.locator('xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," split ")][1]').locator('img');
   for(const image of await images.all()){
     if(!await image.isVisible())continue;
     await image.scrollIntoViewIfNeeded();
     const deadline=Date.now()+15000;
     let decoded=false,last=null;
     while(Date.now()<deadline){
       last=await image.evaluate(async i=>{
         const src=i.currentSrc;
         if(!src||!i.complete||!i.naturalWidth)return {src,complete:i.complete,natural:i.naturalWidth};
         try{
           await Promise.race([i.decode(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('decode timeout')),1000))]);
           return {src,current:i.currentSrc,complete:i.complete,natural:i.naturalWidth,decoded:src===i.currentSrc&&i.complete&&i.naturalWidth>0};
         }catch(e){return {src,current:i.currentSrc,complete:i.complete,natural:i.naturalWidth,error:String(e)}}
       });
       if(last.decoded){decoded=true;break}
       await page.waitForTimeout(100);
     }
     console.log('DETAILS DECODE',JSON.stringify({arm:arm.name,width,theme,...last}));
     assert(decoded,'Displayed lazy image did not decode: '+JSON.stringify(last));
   }
   await page.evaluate(({x,y})=>window.scrollTo({left:x,top:y,behavior:'instant'}),originalScroll);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const detailsImages=await storage.evaluate(el=>{
     const images=[...el.closest('.split').querySelectorAll('img')].filter(i=>{
       const r=i.getBoundingClientRect();return r.width>0&&r.height>0;
     });
     return images.map(i=>{
       if(!i.currentSrc||!i.complete||!i.naturalWidth)throw Error('Displayed image not loaded after scroll: '+i.outerHTML);
       const result={url:new URL(i.currentSrc).pathname,complete:i.complete,natural:[i.naturalWidth,i.naturalHeight]};
       if(i.matches('.roll-float,.box-float,.box-float-mobile')){
         const canvas=document.createElement('canvas');
         canvas.width=canvas.height=100;
         const ctx=canvas.getContext('2d',{willReadFrequently:true});
         ctx.drawImage(i,0,0,100,100);
         const rgba=ctx.getImageData(0,0,100,100).data;
         let clear=0,solid=0;
         for(let p=3;p<rgba.length;p+=4){if(rgba[p]<=8)clear++;if(rgba[p]>=247)solid++}
         result.clear=clear/10000;result.solid=solid/10000;
       }
       return result;
     });
   });
   assert(detailsImages.length>=1);
   assert(detailsImages.every(i=>i.complete&&i.natural[0]>0));
   if(arm.name==='after'){
     const cutouts=detailsImages.filter(i=>i.clear!==undefined);
     assert(cutouts.length>=1,'no displayed cutout checked');
     for(const i of cutouts)assert(i.clear>.1&&i.solid>.1,'alpha lost: '+JSON.stringify(i));
   }
   await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
   if(width===390||width===1440)await page.screenshot({path:prefix+'-storage.png',animations:'disabled'});
   const faq=page.locator('details.mr-faq-item');
   assert.equal(await faq.count(),5);
   await faq.first().locator('summary').click();
   await faq.first().locator('.mr-faq-answer p').waitFor({state:'visible'});
   await page.waitForFunction(()=>{
     const d=document.querySelector('details.mr-faq-item');
     const w=d?.querySelector('.mr-faq-answer'),p=w?.querySelector('p');
     return d?.open&&w&&p&&Number(getComputedStyle(w).opacity)>.99&&w.getBoundingClientRect().bottom>=p.getBoundingClientRect().bottom-1;
   },null,{timeout:3000});
   assert.notEqual(await faq.first().getAttribute('open'),null);
   if(width===390||width===1440)await page.screenshot({path:prefix+'-faq.png',animations:'disabled'});
   await faq.first().locator('summary').click();
   // v20-faq-fix removes open only after its 380 ms closing animation.
   await page.waitForFunction(()=>!document.querySelector('details.mr-faq-item')?.open,null,{timeout:3000});
   assert.equal(await faq.first().getAttribute('open'),null);
   await faq.first().locator('.mr-faq-answer p').waitFor({state:'hidden',timeout:3000});
   const row={arm:arm.name,width,height,theme,hero,storage:storageBox,detailsImages,errors};
   rows.push(row);
   fs.writeFileSync(path.join(root,'report.json'),JSON.stringify(rows,null,2));
   console.log(JSON.stringify({arm:arm.name,width,theme,overflow:hero.overflow,errors}));
 } finally {await context.close()}
}
(async()=>{
 const browser=await ({chromium,firefox,webkit})[engine].launch();
 try {
  for(const [width,height] of views)for(const theme of ['light','dark']){
   for(const arm of arms)await capture(browser,arm,width,height,theme);
   const [a,b]=rows.slice(-2);
   assert.equal(b.hero.image,a.hero.image);
   assert.equal(b.hero.heroText,a.hero.heroText);
   assert.deepEqual(b.hero.cta.map(x=>[x.text,x.href]),a.hero.cta.map(x=>[x.text,x.href]));
   assert(b.hero.overflow<=Math.max(1,a.hero.overflow),'new horizontal overflow');
   for(const key of ['heading','photo','price'])
     for(let i=0;i<4;i++)assert(Math.abs(a.hero[key][i]-b.hero[key][i])<=1,key+' geometry changed');
   assert.equal(b.storage.text,a.storage.text);
   assert(b.storage.scroll-b.storage.client<=Math.max(1,a.storage.scroll-a.storage.client),'storage clipping regression');
   assert(b.storage.right<=Math.max(width+1,a.storage.right),'storage viewport regression');
   assert(b.errors.every(e=>a.errors.includes(e)),JSON.stringify(b.errors));
  }
  assert.equal(rows.length,views.length*4);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
