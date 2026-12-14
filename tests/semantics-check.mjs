import {chromium,webkit} from '@playwright/test';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../package.json',import.meta.url));
const JSZip=require('jszip');const z=new JSZip();
z.file('mimetype','application/epub+zip');
z.file('META-INF/container.xml','<container><rootfiles><rootfile full-path="EPUB/content.opf"/></rootfiles></container>');
z.file('EPUB/content.opf','<package><metadata><title>Semantic fixture</title><creator>Test</creator><language>en</language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>');
z.file('EPUB/css/main.css','@import "more.css";body{font-family:sans-serif} body > h1{border-top:2px solid green} .center{text-align:center}');
z.file('EPUB/css/more.css','@media screen {em{font-style:italic}}');
const prose='A sentence with enough words to occupy several lines, keeping semantic emphasis and native line breaking through pagination. '.repeat(5);
z.file('EPUB/a.xhtml',`<html lang="en"><head><link rel="stylesheet" href="css/main.css"/></head><body><h1>Chapter one</h1><p id="start">English <em>emphasis</em> and <strong>bold</strong>, <a href="#note">footnote</a>.</p><p class="center">Publisher alignment</p><p lang="zh">中文排版，测试标点（不能出现在错误位置）与English混排。${'中文自然换行。'.repeat(35)}</p>${Array.from({length:15},(_,i)=>`<p id="p${i}">${prose}</p>`).join('')}<figure><img src="art.svg"/><figcaption>Caption stays with illustration</figcaption></figure><aside id="note" epub:type="footnote"><p>Footnote retained. <a href="#start">Return</a></p></aside><a href="b.xhtml#target">Next chapter</a><script>parent.hacked=true</script><img src="https://invalid.example/track.png"/></body></html>`);
z.file('EPUB/art.svg','<svg xmlns="http://www.w3.org/2000/svg" width="180" height="2000"><rect width="180" height="2000" fill="red"/></svg>');
z.file('EPUB/b.xhtml','<html lang="en"><body><h1 id="target">Chapter two</h1><p>Final short chapter.</p></body></html>');
z.file('EPUB/notes.xhtml','<html lang="en"><body><aside id="aux"><p>Non-spine footnote content.</p><p style="margin-top:4em"><a href="a.xhtml#start">Return to source</a></p></aside></body></html>');
z.file('EPUB/content.opf',(await z.file('EPUB/content.opf').async('text')).replace('</manifest>','<item id="css" href="css/main.css" media-type="text/css"/><item id="css-import" href="css/more.css" media-type="text/css"/><item id="art" href="art.svg" media-type="image/svg+xml"/><item id="notes" href="notes.xhtml" media-type="application/xhtml+xml"/></manifest>'));
z.file('EPUB/a.xhtml',(await z.file('EPUB/a.xhtml').async('text')).replace('<p class="center">','<p><a href="notes.xhtml#aux">Auxiliary note</a></p><p class="center">').replace('<figure>','<figure><picture><source srcset="art.svg"/><img alt="srcset-only illustration"/></picture>'));
const fixture=fileURLToPath(new URL('./semantics.epub',import.meta.url));await fs.writeFile(fixture,await z.generateAsync({type:'nodebuffer'}));
const engine=process.argv.includes('--webkit')?'webkit':'chromium';
const b=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{channel:'msedge'}:{})});
const page=await b.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
if(process.argv.includes('--fallback'))await page.addInitScript(()=>{const original=CSS.supports.bind(CSS);CSS.supports=(...args)=>args[0]==='text-autospace'?false:original(...args);});
const results=[];const ok=x=>{results.push(x);console.log('PASS',x);};
const frame=()=>page.frameLocator('iframe[title="EPUB 正文"]');
const settings=async(label)=>{await page.getByRole('button',{name:'阅读设置',exact:true}).click();await page.getByRole('button',{name:label,exact:true}).click();await page.locator('.sheet-backdrop').click({position:{x:2,y:2}});await page.waitForTimeout(200);};
try {
 await page.goto('http://127.0.0.1:5173/');await page.locator('input[type=file]').setInputFiles(fixture);await page.locator('.book-card-main').click();await frame().locator('#start').waitFor();await page.waitForTimeout(500);
 const semantic=await frame().locator('body').evaluate(body=>({em:body.querySelector('em').textContent,strong:body.querySelector('strong').textContent,script:!!body.querySelector('script'),css:body.ownerDocument.getElementById('publisher').textContent,align:getComputedStyle(body.querySelector('.center')).textAlign,indent:getComputedStyle(body.querySelector('p[lang=zh]')).textIndent,hacked:parent.hacked}));
 assert.equal(semantic.script,false);assert(!semantic.hacked);assert.equal(semantic.align,'center');assert.equal(semantic.indent,'38px');assert(semantic.css.includes('@media screen'));ok('Nested CSS imports, publisher alignment, emphasis and CJK indent retained; active content blocked');
 assert.equal(await frame().locator('h1').evaluate(el=>getComputedStyle(el).borderTopWidth),'2px');ok('Publisher body-child selectors survive document isolation without wrapper changes');
 const img=await frame().locator('figure img').last().evaluate(im=>({loaded:im.complete&&im.naturalWidth>0,height:im.getBoundingClientRect().height,max:innerHeight,src:im.src}));
 assert(img.loaded);assert(img.src.startsWith('data:image/svg+xml'));assert(img.height<=img.max);ok('Local SVG image resolves and oversized illustration fits a page without inversion');
 assert(await frame().locator('picture img').evaluate(im=>im.complete&&im.naturalWidth>0));ok('Picture srcset-only illustration resolves a local resource');
 await frame().getByRole('link',{name:'Auxiliary note',exact:true}).click();await frame().getByText('Non-spine footnote content.').waitFor();
 await frame().getByRole('link',{name:'Return to source',exact:true}).click();await frame().locator('#start').waitFor();await page.waitForTimeout(200);ok('Non-spine footnote document opens and returns to the original chapter');
 await frame().getByRole('link',{name:'footnote',exact:true}).click();await page.waitForTimeout(250);
 assert((await page.locator('.page-indicator').innerText()).split('/')[0].trim()!=='1');
 await frame().getByRole('link',{name:'Return',exact:true}).click();await page.waitForTimeout(250);assert((await page.locator('.page-indicator').innerText()).startsWith('1 /'));ok('Same-document footnote and return link navigate native pages');
 const anchor=await page.evaluate(async()=>{const d=await import('/src/lib/db.ts');return d.getLocation((await d.listBooks())[0].id)});
 for(const label of ['宽','宽松'])await settings(label);
 const after=await page.evaluate(async()=>{const d=await import('/src/lib/db.ts');return d.getLocation((await d.listBooks())[0].id)});assert.equal(after.node,anchor.node);assert.equal(after.offset,anchor.offset);ok('Margin and line-height changes retain the same persisted source anchor');
 for(const appearance of ['浅色','深色']) {
  await page.getByRole('button',{name:'阅读设置',exact:true}).click();await page.getByRole('button',{name:appearance,exact:true}).click();
  for(const name of ['原始','安静','纸张','粗体','平静','专注']){await page.locator('.preset-card').filter({hasText:name}).click();await page.waitForTimeout(70);assert.notEqual(await frame().locator('html').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');}
  await page.locator('.sheet-backdrop').click({position:{x:2,y:2}});
 }
 ok('All six presets in light and dark update isolated semantic colors');
 // Seed only a disposable cached translation, never simulate an installed provider/key.
 const sourceText=await frame().locator('#start').textContent();
 await page.evaluate(async(sourceText)=>{const d=await import('/src/lib/db.ts');const book=(await d.listBooks())[0];await d.saveTranslation(d.translationKey(book.id,0,1,'zh',sourceText.trim()),'用于验证布局的测试译文。');},sourceText);
 const original=await frame().locator('#start').innerText();
 await page.getByRole('button',{name:'双语',exact:true}).click();await frame().locator('#start + .translation-line').waitFor();
 assert((await frame().locator('#start').innerText()).includes(original));
 await page.getByRole('button',{name:'译文',exact:true}).click();await page.waitForTimeout(250);assert.notEqual(await frame().locator('#start').textContent(),original);assert.equal(await frame().locator('#start em').count(),1);
 await page.getByRole('button',{name:'原文',exact:true}).click();await page.waitForTimeout(200);assert.equal(await frame().locator('#start').innerText(),original);ok('Bilingual/translation/original switching preserves original DOM emphasis and source text');
 await settings('滚动');
 await page.frameLocator('iframe[title="EPUB 正文 2"]').getByRole('heading',{name:'Chapter two'}).waitFor();await page.waitForTimeout(500);
 await page.locator('.continuous-surface').evaluate(el=>{el.scrollTop=el.querySelector('[data-chapter="1"]').offsetTop;});await page.waitForTimeout(300);
 assert(await page.locator('.continuous-surface').evaluate(el=>el.scrollTop)>0);ok('Scroll mode keeps both chapters in a continuous container without resetting position');
 await page.locator('.continuous-surface').evaluate(el=>{el.scrollTop=el.scrollHeight;});await page.waitForTimeout(200);assert.equal(await page.locator('.continuous-chapter').count(),2);ok('Final short chapter remains mounted with its preceding chapter');
 await settings('分页');await page.waitForTimeout(1500);
 const cache=await page.evaluate(async()=>{const request=indexedDB.open('akarishelf');const db=await new Promise(r=>request.onsuccess=()=>r(request.result));return new Promise(r=>{const q=db.transaction('chapters').objectStore('chapters').getAllKeys();q.onsuccess=()=>r(q.result.filter(x=>String(x).startsWith('layout:')).length);});});
 assert(cache>0);ok('Progressive page-count cache is persisted independently of reading position');
 const pure=await page.evaluate(async()=>{
   const {SourceMap}=await import('/src/lib/reading-location.ts');const {readingBlocks}=await import('/src/lib/reading-blocks.ts');
   const {translationKey}=await import('/src/lib/db.ts');
   const temp=document.createElement('div');temp.innerHTML='<blockquote><p>A</p></blockquote><p>B</p>';
   const blocks=readingBlocks(temp).map(el=>el.textContent);
   const f=document.createElement('iframe');document.body.append(f);const d=f.contentDocument;
   d.body.innerHTML='<img width="100" height="100"/><img width="100" height="100"/>';
   d.body.style.cssText='width:100px;height:100px;column-width:100px;column-gap:20px;column-fill:auto;margin:0;';
   d.querySelectorAll('img').forEach(im=>im.style.display='block');f.style.cssText='width:100px;height:100px;';
   const map=new SourceMap(d.body);d.body.style.transform='translateX(-120px)';const location=map.capture(0,'art.xhtml');
   const rect=map.find(location).getBoundingClientRect();f.remove();
   return {blocks,location,x:rect.x,keysDiffer:translationKey('book',0,1,'zh','A')!==translationKey('book',0,1,'zh','B')};
 });
 assert.deepEqual(pure.blocks,['A','B']);assert(pure.keysDiffer);assert.equal(pure.location.element,1);assert(pure.x>=-1);ok('Nested translation block indexing/content hashes and pure illustration element anchors are stable');
 const cascade=await page.evaluate(async()=>{
   const {resolvePublisherFonts}=await import('/src/lib/publisher-style.ts');
   const mixed=resolvePublisherFonts('@font-face{font-family:Mixed;src:url("data:font/woff2;base64,d09GMg==");font-weight:400}@font-face{font-family:Mixed;src:url("");font-weight:700}body{font-family:Mixed,serif}');
   const missing=resolvePublisherFonts('@font-face{font-family:Missing;src:url("")}body{font-family:Missing,serif}');
   return {mixed,missing};
 });
 assert(!cascade.mixed.includes('var(--reader-font)'));assert(cascade.missing.includes('var(--reader-font)'));ok('A usable embedded face remains selected when another weight is unavailable; wholly missing families get language-aware fallback');
 assert.deepEqual(errors,[]);ok('Semantic fixture produced no runtime errors');
}finally{await fs.writeFile(new URL(`./semantics-${engine}${process.argv.includes('--fallback')?'-fallback':''}-results.json`,import.meta.url),JSON.stringify({engine,results,errors},null,2));await b.close();}
