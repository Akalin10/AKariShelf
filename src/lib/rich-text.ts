// Parse a deliberately small inline vocabulary. No API HTML enters the document.
export function inlineRuns(input:string){
 const value=input.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'')
  .replace(/<br\s*\/?>|<\/p>/gi,' ').replace(/<[^<>]*>/g,tag=>{
   const m=tag.match(/^<(\/?)(b|strong|i|em)(?:\s[^>]*)?>$/i);
   return m?'<'+m[1]+(/^(b|strong)$/i.test(m[2])?'strong':'em')+'>':/^<\/?[a-z]/i.test(tag)?'':tag;
  }).replace(/&nbsp;|[\s\u200b\ufeff]+/gi,' ').replace(/ +/g,' ')
  .replace(/([\p{Script=Han}，。！？、；：“”「」]) +(?=[\p{Script=Han}，。！？、；：“”「」])/gu,'$1').trim();
 const compact=value.replace(/([\p{Script=Han}，。！？、；：“”「」])((?:(?:<\/?(?:strong|em)>|[ *]))+)(?=[\p{Script=Han}，。！？、；：“”「」])/gu,(_,left:string,gap:string)=>left+gap.replace(/ /g,''));
 const chunks=compact.split(/(<\/?(?:strong|em)>|\*{1,3})/g);
 const stack:{mark:string;at:number}[]=[],ranges:{start:number;end:number;bold:boolean;italic:boolean}[]=[];
 let text='';
 chunks.forEach((token,i)=>{
  if(i%2===0){text+=token.replace(/&(amp|lt|gt|quot|apos);/g,(_,k:string)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[k]??''));return;}
  if(token==='*'&&/\d\s*$/.test(chunks[i-1])&&/^\s*\d/.test(chunks[i+1])){text+=token;return;}
  const mark=token.replace('</','<'),prev=stack[stack.length-1];
  if(prev?.mark===mark&&(token.startsWith('</')||token.startsWith('*'))){
   stack.pop();ranges.push({start:prev.at,end:text.length,bold:mark==='<strong>'||mark.length===2||mark==='***',italic:mark==='<em>'||mark==='*'||mark==='***'});
  }else if(!token.startsWith('</'))stack.push({mark,at:text.length});
 });
 const points=[...new Set([0,text.length,...ranges.flatMap(r=>[r.start,r.end])])].sort((a,b)=>a-b);
 return {text,runs:points.slice(1).map((end,i)=>{
  const start=points[i],active=ranges.filter(r=>r.start<=start&&r.end>=end);
  return {start,end,bold:active.some(r=>r.bold),italic:active.some(r=>r.italic)};
 })};
}
