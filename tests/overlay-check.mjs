import {chromium,webkit} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const engine=process.argv.includes('--webkit')?'webkit':'chromium';
const browser=await(engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{channel:'msedge'}:{})});
const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));const ok=x=>{checks.push(x);console.log('PASS',x);};
const frame=()=>page.frameLocator('iframe[title="EPUB 正文"]');
try{
 await page.goto('http://127.0.0.1:5173/');await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('semantics.epub',import.meta.url)));await page.locator('.book-card-main').click();await frame().locator('#start').waitFor();await page.waitForTimeout(550);
 const snapshot=()=>frame().locator('body').evaluate(body=>({rect:body.getBoundingClientRect().toJSON(),transform:body.style.transform,html:body.innerHTML}));
 const base=await snapshot(),box=await page.locator('.reading-surface > iframe').boundingBox();
 for(const x of [.45,.55,.5,.6]){await page.mouse.click(box.x+box.width*x,box.y+box.height*.5);await page.waitForTimeout(250);assert.deepEqual(await snapshot(),base);}
 ok('Central taps only toggle overlays: text DOM, page transform and complete geometry remain identical');
 const swipe=direction=>frame().locator('body').evaluate((body,direction)=>{const doc=body.ownerDocument;doc.getSelection()?.removeAllRanges();body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:direction>0?300:80,clientY:400,pointerType:'touch',isPrimary:true,pointerId:7}));body.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:direction>0?80:300,clientY:400,pointerType:'touch',isPrimary:true,pointerId:7}));body.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:direction>0?80:300,clientY:400,pointerType:'touch',isPrimary:true,pointerId:7}));},direction);
 await swipe(1);await page.waitForTimeout(550);const next=await snapshot();assert.notEqual(next.transform,base.transform);
 await swipe(-1);await page.waitForTimeout(550);assert.equal((await snapshot()).transform,base.transform);ok('Touch pointer swipes left and right advance and return one native page');
 const result=await page.evaluate(async()=>{
  const {translateBlock,restoreTranslation}=await import('/src/lib/translation-dom.ts');const {SourceMap}=await import('/src/lib/reading-location.ts');
  const d=document.querySelector('.reading-surface > iframe').contentDocument,root=d.querySelector('#start');
  root.style.cssText='color:rgb(120,20,60);font-size:21px;line-height:1.8;text-align:left';root.querySelector('em').style.cssText='color:rgb(25,80,160);font-size:24px';
  const html=root.innerHTML,nodes=[...root.childNodes],em=root.querySelector('em'),map=new SourceMap(d.body);
  const style=el=>{const s=d.defaultView.getComputedStyle(el);return [s.color,s.fontSize,s.fontFamily,s.fontWeight,s.fontStyle,s.lineHeight,s.textAlign,s.textIndent]};
  const before=[style(root),style(em)];translateBlock(root,'这是用于验证字体颜色与强调样式保持不变的测试译文。',false);
  const after=[style(root),style(em)],identity=nodes.every((node,i)=>node===root.childNodes[i]),text=root.textContent;
  const location=map.capture(0,'a.xhtml');const restoredRange=map.find(location);translateBlock(root,'好',false);const emptyIndex=map.nodes.findIndex(node=>root.contains(node)&&node.length===0);const shortRect=emptyIndex>=0?map.range(emptyIndex,0).getBoundingClientRect():null;const shortVisible=shortRect&&shortRect.width>0&&shortRect.height>0;restoreTranslation(root);const restored=root.innerHTML===html;
  const unicode='😀e\u0301👩‍💻𠮷';translateBlock(root,unicode,false);const walker=d.createTreeWalker(root,NodeFilter.SHOW_TEXT),runs=[];let run;while((run=walker.nextNode()))runs.push(run.data);const intactUnicode=root.textContent===unicode&&runs.every(text=>!/[\uD800-\uDBFF]$/.test(text)&&!/^([\uDC00-\uDFFF]|\p{Mark}|\u200d)/u.test(text));restoreTranslation(root);
  translateBlock(root,'双语测试译文保持原始样式。',true);const copy=root.nextElementSibling,bilingual=[style(copy),style(copy.querySelector('em'))],bilingualText=copy.textContent;restoreTranslation(root);
  return {before,after,bilingual,bilingualText,identity,text,restored,range:!!restoredRange,shortVisible,intactUnicode,emptyIndex,shortRect:shortRect?.toJSON(),original:root.innerHTML===html};
 });
 assert.deepEqual(result.after,result.before);assert.deepEqual(result.bilingual,result.before);assert(result.identity&&result.restored&&result.original&&result.range&&result.shortVisible&&result.intactUnicode,JSON.stringify(result));assert(result.text.startsWith('这是'));assert.equal(result.bilingualText,'双语测试译文保持原始样式。');ok('Translated text keeps original nodes and computed author typography/color, bilingual inherits the same styles, source restoration is exact');
 const safe=await page.evaluate(async()=>{
  const {applyReadingStyle}=await import('/src/lib/reading-document.ts'),{DEFAULT_SETTINGS}=await import('/src/lib/settings.ts');
  const host=document.querySelector('.reader'),d=document.querySelector('.reading-surface > iframe').contentDocument;
  host.style.setProperty('--reader-cutout-top','47px');host.style.setProperty('--reader-cutout-bottom','34px');
  const padding=()=>[d.defaultView.getComputedStyle(d.body).paddingTop,d.defaultView.getComputedStyle(d.body).paddingBottom];
  applyReadingStyle(d,{...DEFAULT_SETTINGS,layout:'page'},false,312,844);const page=padding();
  applyReadingStyle(d,{...DEFAULT_SETTINGS,layout:'scroll'},false,312,844);const note=padding();
  applyReadingStyle(d,{...DEFAULT_SETTINGS,layout:'scroll'},false,312,844,true);const continuous=padding();
  host.style.removeProperty('--reader-cutout-top');host.style.removeProperty('--reader-cutout-bottom');return {page,note,continuous};
 });
 assert.deepEqual(safe,{page:['57px','44px'],note:['47px','34px'],continuous:['0px','0px']});ok('Notch/home-indicator insets live inside paginated content and standalone scroll notes; continuous documents avoid double insets');
 await page.screenshot({path:fileURLToPath(new URL(`overlay-${engine}.png`,import.meta.url))});assert.deepEqual(errors,[]);
}finally{await fs.writeFile(new URL(`overlay-${engine}-results.json`,import.meta.url),JSON.stringify({engine,checks,errors},null,2));await browser.close();}
