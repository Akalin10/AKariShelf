export interface PageTexture {canvas:HTMLCanvasElement;width:number;height:number;color:string;page:number;}
/** Freeze the actual HTML/CSS page into an origin-clean, supersampled GPU texture.
 * Only the temporary turning sheet is rasterized; the live reader stays native DOM. */
export async function pageTexture(source:Document,page:number,stride:number,signal?:AbortSignal):Promise<PageTexture> {
 const width=source.defaultView!.innerWidth,height=source.defaultView!.innerHeight;
 // Copy in short tasks so a large chapter cannot starve toolbar input. Avoid
 // cloning the same chapter a second time into an invisible mirror document.
 const yieldTask=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
 const check=()=>{if(signal?.aborted||!source.defaultView)throw new DOMException('Cancelled','AbortError');};
 const body=source.body.cloneNode(false) as HTMLElement;
 const pending:Array<[Node,Node]>= [[source.body,body]];let copied=0,started=performance.now();
 while(pending.length){check();const [original,copy]=pending.pop()!;
  for(const child of original.childNodes){const clone=child.cloneNode(false);copy.appendChild(clone);if(child.hasChildNodes())pending.push([child,clone]);}
  if(++copied%32===0&&performance.now()-started>5){await yieldTask();check();started=performance.now();}
 }
 body.style.transform=`translateX(${-page*stride}px)`;
 body.setAttribute('lang',source.documentElement.lang);body.setAttribute('dir',source.documentElement.dir||'ltr');
 // Links are inert in an SVG image and :any-link may stop matching there.
 // Freeze their source typography/colors rather than allowing image-context defaults.
 const originalLinks=source.body.querySelectorAll('a'),links=body.querySelectorAll<HTMLElement>('a');
 const properties=['color','font-family','font-size','font-weight','font-style','font-variant','font-stretch','font-feature-settings','font-kerning','line-height','letter-spacing','word-spacing','text-decoration','text-transform','vertical-align','white-space','background-color'];
 for(let index=0;index<originalLinks.length;index++){check();const style=source.defaultView!.getComputedStyle(originalLinks[index]);for(const name of properties)links[index]?.style.setProperty(name,style.getPropertyValue(name),'important');if(index%32===31){await yieldTask();check();}}
 await yieldTask();check();
 const rootStyle=source.defaultView!.getComputedStyle(source.documentElement),token=rootStyle.getPropertyValue('--reader-bg').trim();
 const color=/^#[0-9a-f]{6}$/i.test(token)?`rgb(${[1,3,5].map(at=>parseInt(token.slice(at,at+2),16)).join(', ')})`:rootStyle.backgroundColor;
 const css=Array.from(source.querySelectorAll('style')).map(style=>style.textContent??'').join('\n');
 const xml=new XMLSerializer().serializeToString(body);
 const escaped=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>${escaped(css)}</style><rect width="100%" height="100%" fill="${escaped(color)}"/><foreignObject width="${width}" height="${height}">${xml}</foreignObject></svg>`;
 const image=new Image(),abort=()=>image.removeAttribute('src');signal?.addEventListener('abort',abort,{once:true});
 try{check();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await image.decode();check();}
 catch(error){image.removeAttribute('src');throw error;}
 finally{signal?.removeEventListener('abort',abort);}
 const scale=Math.min(2,4096/Math.max(width,height));
 const canvas=source.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const context=canvas.getContext('2d');if(!context)throw new Error('Canvas unavailable');context.drawImage(image,0,0,canvas.width,canvas.height);
 // Blob-backed foreignObjects are tainted in WebKit. Self-contained data SVGs
 // are origin-clean; verify before uploading so fallback never draws a blank leaf.
 context.getImageData(0,0,1,1);image.removeAttribute('src');
 return {canvas,width,height,color,page};
}
