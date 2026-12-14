import {webkit,chromium,expect} from '@playwright/test';
import JSZip from 'jszip';import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';
const engine=process.argv.includes('--webkit')?'webkit':'chromium',browser=await(engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{channel:'msedge'}:{})});
const page=await browser.newPage({viewport:{width:390,height:844}}),checks=[],errors=[];page.on('pageerror',e=>errors.push(e.message));const ok=x=>{checks.push(x);console.log('PASS',x);};
const zip=new JSZip();zip.file('META-INF/container.xml','<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>');zip.file('content.opf','<package><metadata><title>Translation stability fixture</title><language>en</language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>');
zip.file('a.xhtml',`<html lang="en"><body><h1>Stability</h1>${Array.from({length:28},(_,i)=>`<p id="p${i}">Paragraph ${i}. ${'A long English paragraph with enough words to occupy many lines, retaining the reading position while short translations arrive asynchronously. '.repeat(7)}</p>`).join('')}</body></html>`);
const fixture=fileURLToPath(new URL('translation-stability.epub',import.meta.url));await fs.writeFile(fixture,await zip.generateAsync({type:'nodebuffer'}));
try{
 await page.goto('http://127.0.0.1:5173/');await page.evaluate(()=>localStorage.setItem('akarishelf-settings-v1',JSON.stringify({layout:'scroll'})));await page.reload();await page.locator('input[type=file]').setInputFiles(fixture);await page.locator('.book-card-main').click();const frame=page.frameLocator('iframe[title="EPUB 正文 1"]');await frame.locator('#p0').waitFor();await page.waitForTimeout(450);
 const bounds=await page.evaluate(async()=>{const {translateBlock}=await import('/src/lib/translation-dom.ts');const d=document.querySelector('iframe[title="EPUB 正文 1"]').contentDocument,p=d.querySelector('#p0'),next=d.querySelector('#p1');const before=next.getBoundingClientRect().top;translateBlock(p,'短译文。',false);return {before,after:next.getBoundingClientRect().top};});
 assert(Math.abs(bounds.after-bounds.before)<1,JSON.stringify(bounds));ok('A short translation cannot collapse source height or move the next paragraph');
 await page.evaluate(async()=>{const {restoreTranslation}=await import('/src/lib/translation-dom.ts');const d=document.querySelector('iframe[title="EPUB 正文 1"]').contentDocument;restoreTranslation(d.querySelector('#p0'));});await page.waitForTimeout(250);
 let release;const gate=new Promise(resolve=>release=resolve);let calls=0;
 await page.route('https://reader-test.invalid/chat/completions',async route=>{calls++;await gate;const input=JSON.parse(JSON.parse(route.request().postData()).messages[1].content);await route.fulfill({json:{choices:[{message:{content:JSON.stringify(input.map(()=> '短译文。'))}}]}});});
 // Configure a disposable intercepted endpoint, never a real provider or user key.
 await page.getByRole('button',{name:'返回书架'}).click();await page.getByRole('tab',{name:'设置',exact:true}).click();await page.getByRole('button',{name:/翻译设置/}).click();
 await page.evaluate(()=>{
  window.__storageWrites=0;
  const write=Storage.prototype.setItem;Storage.prototype.setItem=function(...args){window.__storageWrites++;return write.apply(this,args);};
 });
 await page.getByLabel('API 地址',{exact:true}).fill('https://reader-test.invalid');await page.getByLabel('API 密钥',{exact:true}).fill('test-only-intercepted-key');
 await page.getByLabel('模型',{exact:true}).fill('test-model');await page.waitForTimeout(400);
 assert.equal(await page.locator('.reading-surface,.continuous-surface').count(),0);assert.equal(await page.evaluate(()=>window.__storageWrites),0);ok('Editing API settings performs no synchronous storage writes or reading-style reapplication');
 await page.getByRole('tab',{name:'书架',exact:true}).click();await page.locator('.book-card-main').click();await frame.locator('#p0').waitFor();await page.waitForTimeout(300);
 await page.getByRole('button',{name:'译文',exact:true}).click();await expect.poll(()=>calls).toBeGreaterThan(0);
 await page.locator('.continuous-surface').evaluate(el=>{const f=el.querySelector('iframe');el.scrollTop=f.contentDocument.querySelector('#p5').getBoundingClientRect().top-120;});await page.waitForTimeout(250);
 const position=()=>page.evaluate(()=>{const el=document.querySelector('.continuous-surface'),f=el.querySelector('iframe');return {scroll:el.scrollTop,y:f.getBoundingClientRect().top+f.contentDocument.querySelector('#p5').getBoundingClientRect().top};});
 const before=await position();release();await expect.poll(()=>frame.locator('#p0').getAttribute('data-reader-translation-status')).toBe('done');await expect.poll(()=>frame.locator('#p4').getAttribute('data-reader-translation-status')).toBe('done');await page.waitForTimeout(350);const after=await position();
 assert(Math.abs(before.y-after.y)<2&&Math.abs(before.scroll-after.scroll)<2,JSON.stringify({before,after}));ok('Delayed out-of-order short translations leave scrollTop and the current paragraph fixed');
 const translated=await frame.locator('#p0').textContent();await page.locator('.continuous-surface').evaluate(el=>el.dispatchEvent(new Event('scroll')));await page.waitForTimeout(400);assert.equal(await frame.locator('#p0').textContent(),translated);ok('Repeated position notifications never reset completed translations to English');
 // Old selection must not permanently swallow chrome taps.
 await frame.locator('#p5').evaluate(p=>{const r=p.ownerDocument.createRange();r.selectNodeContents(p);const selection=p.ownerDocument.getSelection();selection.removeAllRanges();selection.addRange(r);});
 const viewport=await page.locator('.continuous-surface').boundingBox();
 assert.equal(viewport.x+viewport.width,390);const textBox=await page.locator('.continuous-chapter').first().boundingBox();assert(textBox.x>15&&textBox.x+textBox.width<viewport.width);
 await page.mouse.click(textBox.x+textBox.width*.9,viewport.y+300);await expect.poll(()=>page.locator('.reader').evaluate(el=>el.classList.contains('immersive'))).toBe(true);
 await page.mouse.click(viewport.x+viewport.width*.9,viewport.y+300);await page.getByRole('button',{name:'阅读设置',exact:true}).click();await page.getByRole('dialog',{name:'阅读设置面板'}).waitFor();
 await frame.locator('body').evaluate(body=>body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await page.locator('.sheet').waitFor({state:'detached'});ok('Stale text selection cannot deadlock toolbar activation; iframe Escape dismisses the portal');
 for(let i=0;i<4;i++){await page.getByRole('button',{name:'阅读设置',exact:true}).click();await page.getByRole('dialog',{name:'阅读设置面板'}).waitFor();await page.locator('.sheet-backdrop').click({position:{x:2,y:2}});await page.locator('.sheet').waitFor({state:'detached'});}
 ok('Repeated open/close leaves no inert overlay or dead mask');
 const preferences=await page.evaluate(async()=>{const {loadSettingsAsync}=await import('/src/lib/settings.ts');return loadSettingsAsync();});assert.equal(preferences.apiModel,'test-model');ok('Debounced IndexedDB settings persist the latest edit');
 const race=await page.evaluate(async()=>{
  const {TranslationEngine}=await import('/src/lib/translate.ts'),{DEFAULT_SETTINGS}=await import('/src/lib/settings.ts');
  const translator=new TranslationEngine({...DEFAULT_SETTINGS,apiKey:'test-only-no-network'}),events=[];let calls=0;
  translator.callApi=async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,30));return ['测试完成'];};translator.onUpdate((key,status)=>events.push({key,status}));
  translator.setPaused(true);const ref={bookId:crypto.randomUUID(),chapterIndex:0,blockIndex:0,text:'English text used only for testing a racing cache lookup.'};
  const pending=translator.request(ref,0);translator.updateSettings({...DEFAULT_SETTINGS,targetLang:'ja'});await pending;
  translator.updateSettings(DEFAULT_SETTINGS);translator.setPaused(false);
  for(let i=0;i<100&&!events.some(event=>event.status==='done');i++)await new Promise(resolve=>setTimeout(resolve,10));
  await Promise.all(Array.from({length:25},()=>translator.request(ref,0)));await new Promise(resolve=>setTimeout(resolve,80));
  return {calls,events};
 });
 assert.equal(race.calls,1);assert(race.events.every(event=>event.key.endsWith(':zh')));const firstDone=race.events.findIndex(event=>event.status==='done');assert(firstDone>=0);assert(race.events.slice(firstDone).every(event=>event.status==='done'));ok('Cache lookup keeps its original language snapshot and repeated requests never enqueue or roll back a completed job');
 assert.deepEqual(errors,[]);
}finally{await fs.writeFile(new URL(`translation-stability-${engine}-results.json`,import.meta.url),JSON.stringify({engine,checks,errors},null,2));await browser.close();}
