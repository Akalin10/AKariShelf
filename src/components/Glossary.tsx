import {useState} from 'react';
import {mergeTerms,parseTerms} from '../lib/glossary';
import type {Settings} from '../lib/settings';

export default function Glossary({settings:s,set,back}:{settings:Settings;set:(patch:Partial<Settings>)=>void;back:()=>void}){
 const terms=s.glossary??[];
 const [source,setSource]=useState(''),[target,setTarget]=useState(''),[query,search]=useState(''),[limit,show]=useState(50),[status,report]=useState('');
 const visible=terms.filter(pair=>pair.some(word=>word.toLowerCase().includes(query.trim().toLowerCase())));
 return <section className="sheet-page glossary">
  <div className="sheet-title"><button className="back-btn" aria-label="返回设置" onClick={back}>‹</button>术语表</div>
  <label className="stat-row">启用术语表<input type="checkbox" role="switch" checked={!!s.glossaryEnabled} onChange={e=>set({glossaryEnabled:e.target.checked})}/></label>
  <form onSubmit={e=>{e.preventDefault();set({glossary:mergeTerms(terms,[[source,target]])});setSource('');setTarget('');report('已保存');}}>
   <label className="field"><span>原文</span><input required value={source} onChange={e=>setSource(e.target.value)}/></label>
   <label className="field"><span>译名</span><input required value={target} onChange={e=>setTarget(e.target.value)}/></label>
   <button className="action-row" disabled={!source.trim()||!target.trim()}>{terms.some(t=>t[0]===source.trim())?'更新术语':'添加术语'}</button>
  </form>
  <label className="action-row import-terms">导入 CSV / JSON / TXT<input type="file" accept=".csv,.json,.txt" onChange={async e=>{
   const file=e.target.files?.[0];e.target.value='';if(!file)return;
   try{const rows=parseTerms(await file.text(),file.name);set({glossary:mergeTerms(terms,rows)});report('已导入 '+rows.length+' 条');}
   catch{report('导入失败，请检查文件格式');}
  }}/></label>
  <div role="status">{status}</div>
  <label className="field"><span>搜索 · {terms.length}</span><input type="search" value={query} onChange={e=>search(e.target.value)}/></label>
  {visible.slice(0,limit).map(([a,b])=><div key={a} className="stat-row"><button onClick={()=>{setSource(a);setTarget(b);document.querySelector<HTMLInputElement>('.glossary form input')?.focus();}}>{a} → {b}</button><button aria-label={'删除 '+a} onClick={()=>{set({glossary:terms.filter(t=>t[0]!==a)});report('已删除');}}>删除</button></div>)}
  {visible.length>limit&&<button className="action-row" onClick={()=>show(limit+50)}>显示更多</button>}
 </section>;
}
