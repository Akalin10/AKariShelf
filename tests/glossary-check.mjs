import {webkit,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const browser=await webkit.launch(),page=await browser.newPage({viewport:{width:390,height:844}});
const checks=[],errors=[],ok=name=>{checks.push(name);console.log(name)};
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(8000);
try{
 await page.goto('http://127.0.0.1:5173/');
 await page.getByRole('tab',{name:'设置'}).click();
 assert.equal(await page.locator('.global-settings small,.field-note,.settings-header p').count(),0);
 await page.getByRole('button',{name:/术语表/}).click();
 await page.getByRole('switch').check();
 for(const [name,data] of [['a.csv','source,target\r\nNew York,纽约\r\nYork,约克'],['a.json','{"Mimi":"咪咪"}'],['a.txt','Ram=拉姆']]){
  await page.locator('.glossary input[type=file]').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(data)});
  await page.getByText(/已导入/).waitFor();
  await page.waitForTimeout(100);
 }
 await page.getByText('Ram → 拉姆').waitFor();await page.waitForTimeout(300);
 await page.reload();await page.getByRole('tab',{name:'设置'}).click();await page.getByRole('button',{name:/术语表/}).click();
 await expect(page.getByRole('switch')).toBeChecked();await page.getByText('Mimi → 咪咪').waitFor();
 ok('CSV JSON TXT merge and switch persist after reload');
 const result=await page.evaluate(async()=>{
  const {TranslationEngine}=await import('/src/lib/translate.ts'),{protect,cacheSource}=await import('/src/lib/glossary.ts'),{loadSettingsAsync}=await import('/src/lib/settings.ts');
  const s=await loadSettingsAsync(),text='Mimi in New York with Ram and Ramsey',t=protect(text,s);
  const calls=[];window.fetch=async(_,opts)=>{const input=JSON.parse(JSON.parse(opts.body).messages[1].content);calls.push(input[0]);return Response.json({choices:[{message:{content:JSON.stringify([calls.length===1?'缺词':input[0]])}}]});};
  const engine=new TranslationEngine({...s,apiKey:'mock',apiBase:'https://example.invalid'});
  const value=await new Promise(resolve=>{engine.onUpdate((_,status,out)=>{if(status==='done'||status==='error')resolve(out??'failed')});engine.request({bookId:'fake',chapterIndex:1,blockIndex:0,text},0)});
  return {value,calls,off:protect(text,{...s,glossaryEnabled:false}).input,changed:cacheSource(text,s)!==cacheSource(text,{...s,glossary:[['Mimi','替换']]})};
 });
 assert.equal(result.calls.length,2);assert.equal(result.value,'咪咪 in 纽约 with 拉姆 and Ramsey');assert(result.changed&&result.off.startsWith('Mimi'));ok('Missing placeholders retry, longest names win, cache isolates edits and disabled terms');
 const rich=await page.evaluate(async()=>{
  const {translateBlock,restoreTranslation,sourceMarkup}=await import('/src/lib/translation-dom.ts');
  const p=document.createElement('p');p.innerHTML='First <em>phrase</em> <strong>second</strong>';document.body.append(p);
  const original=p.innerHTML,markup=sourceMarkup(p);
  translateBlock(p,'咪 咪\n**你好**与<em>世界</em> <script>bad()</script>*未闭合',false);
  const result={markup,text:p.textContent,bold:'',italic:''};
  for(const el of p.querySelectorAll('[data-tr-run] span')){if(el.style.fontWeight==='700')result.bold+=el.textContent;if(el.style.fontStyle==='italic')result.italic+=el.textContent;}
  restoreTranslation(p);return {...result,restored:p.innerHTML===original};
 });
 assert.equal(rich.bold,'你好');assert.equal(rich.italic,'世界');assert(rich.restored&&rich.text.startsWith('咪咪')&&!rich.text.includes('*')&&!rich.text.includes('bad')&&rich.markup.includes('<em>phrase</em>'));ok('Safe Markdown and HTML emphasis, malformed marker cleanup, exact restoration');
 assert.deepEqual(errors,[]);
}finally{await fs.writeFile(new URL('glossary-webkit-results.json',import.meta.url),JSON.stringify({checks,errors}));await browser.close();}
