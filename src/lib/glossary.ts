import type {Settings} from './settings';
export type Term=[string,string];
export function mergeTerms(old:Term[],rows:unknown[]):Term[]{
 const map=new Map(old);
 for(const row of rows){
  const pair=Array.isArray(row)?row:row&&typeof row==='object'?[(row as any).source,(row as any).target]:[];
  if(pair.length!==2||!pair.every(v=>typeof v==='string'&&v.trim()&&!/[\r\n]/.test(v)))throw Error('术语需包含原文和译名');
  map.set(pair[0].trim(),pair[1].trim());
 }
 return [...map];
}
export function parseTerms(input:string,name:string){
 const raw=input.replace(/^\uFEFF/,'').trim();
 if(!raw)throw Error('文件为空');
 let rows:unknown[];
 if(/\.json$/i.test(name)){
  const obj=JSON.parse(raw);
  if(!obj||typeof obj!=='object')throw Error('JSON 格式错误');
  rows=Array.isArray(obj)?obj:Object.entries(obj);
 }else{
  rows=raw.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
   if(/\.csv$/i.test(name)){
    const cells=[''];let quoted=false;
    for(let i=0;i<line.length;i++){
     if(line[i]==='"'){if(quoted&&line[i+1]==='"'){cells[cells.length-1]+='"';i++;}else quoted=!quoted;}
     else if(line[i]===','&&!quoted)cells.push('');
     else cells[cells.length-1]+=line[i];
    }
    if(quoted)throw Error('CSV 引号未闭合');return cells;
   }
   const m=line.match(/^(.+?)(?:\t|=>|=|:|：|,)(.+)$/);return m?.slice(1);
  });
  if(Array.isArray(rows[0])&&/^(source|原文|术语)$/i.test(rows[0][0].trim())&&/^(target|译名|译文)$/i.test(rows[0][1]?.trim()))rows.shift();
 }
 if(!rows.length)throw Error('没有有效术语');
 return mergeTerms([],rows);
}
type Trie={next:Map<string,Trie>;term?:Term};
const indexes=new WeakMap<Term[],Trie>();
const branch=():Trie=>({next:new Map()});
const letter=(s:string)=>!!s&&/[a-zA-Z0-9_]/.test(s);
export function protect(text:string,s:Settings){
 const terms=s.glossaryEnabled?s.glossary:undefined;
 const hits:Term[]=[];let out='';
 if(terms?.length){
  let root=indexes.get(terms);
  if(!root){root=branch();indexes.set(terms,root);for(const term of terms){
   let node:Trie=root;for(const c of term[0].split('')){if(!node.next.has(c))node.next.set(c,branch());node=node.next.get(c)!;}node.term=term;
  }}
  for(let i=0;i<text.length;){
   const tag=text[i]==='<'?text.slice(i,i+10).match(/^<\/?(?:em|strong)>/)?.[0]:undefined;
   if(tag){out+=tag;i+=tag.length;continue;}
   let n:Trie|undefined=root,best:Term|undefined;
   if(!letter(text[i])||!letter(text[i-1]))for(let j=i;j<text.length;j++){
    n=n.next.get(text[j]);if(!n)break;
    if(n.term&&!(letter(text[j])&&letter(text[j+1])))best=n.term;
   }
   if(!best){out+=text[i++];continue;}
   out+='⟦G'+hits.length+'⟧';hits.push(best);i+=best[0].length;
  }
 }
 return {input:hits.length?out:text,hits,restore(value:string){
  if(!hits.length)return value;
  const seen=new Set<number>();
  const restored=value.replace(/⟦G(\d+)⟧/g,(_,id)=>{
   const i=Number(id);if(!hits[i]||seen.has(i))throw Error('术语标记不匹配');seen.add(i);return hits[i][1];
  });
  if(seen.size!==hits.length)throw Error('缺少术语');return restored;
 }};
}
export function cacheSource(text:string,s:Settings){
 const hits=protect(text,s).hits;
 return hits.length?JSON.stringify([text,hits]):text;
}
