import {CurlMesh} from './curl-mesh';
import {pageTexture} from './page-texture';
import type {PageTexture} from './page-texture';
export interface PendingTurn {direction:number;x?:number;y:number;fingerY:number;progress:number;commit?:boolean;}
interface Options {
 carry?:(gesture:PendingTurn)=>void;host:HTMLElement;source:HTMLIFrameElement;canInteract:()=>boolean;page:()=>number;count:()=>number;stride:()=>number;
 canTurn:(direction:number)=>boolean;commit:(direction:number)=>void;restore:()=>void;
 preview:(direction:number)=>void;settled:()=>void;neighbor:(frame:HTMLIFrameElement,direction:number)=>Promise<boolean>;
}
/** Native pages remain live DOM; only the temporary sheet uses a GPU texture.
 * A bounded adjacent-page cache keeps consecutive gestures animated. */
export class PaperTurn {
 private scene:HTMLDivElement;private leaf:HTMLDivElement;private shadow:HTMLDivElement;private under?:HTMLIFrameElement;private mesh:CurlMesh;
 private cache=new Map<number,PageTexture>();private jobs=new Map<number,Promise<PageTexture>>();private controller=new AbortController();private revision=0;
 private invalidated=false;private queued?:PendingTurn;
 private direction=1;private progress=0;private gripX=0;private gripY=0;private fingerY=0;
 private dragging=false;private settling=false;private holding=false;private prepared=false;private animated=false;private destroyed=false;
 private cross=false;private targetReady=true;private awaiting?:boolean;private token=0;private raf=0;private drawRaf=0;private idle=0;private idleCallback=0;private snapshots=0;
 constructor(private options:Options){
  const doc=options.host.ownerDocument;this.scene=doc.createElement('div');this.scene.className='paper-turn';this.scene.setAttribute('aria-hidden','true');this.scene.setAttribute('inert','');
  this.leaf=doc.createElement('div');this.leaf.className='paper-leaf';this.shadow=doc.createElement('div');this.shadow.className='paper-cast-shadow';this.scene.append(this.shadow,this.leaf);
  this.mesh=new CurlMesh(this.leaf,()=>{if(this.active&&!this.holding){if(this.mesh.available&&!this.cross&&this.prepared)this.options.preview(this.direction);this.draw(this.progress);}});options.host.append(this.scene);this.warm();
 }
 get acceptsInput(){return this.settling&&!this.queued&&!this.holding;}
 get active(){return this.dragging||this.settling||this.holding;}
 private get reduced(){return !this.mesh.supported||this.options.host.ownerDocument.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches;}
 private frame(){const frame=this.options.host.ownerDocument.createElement('iframe');frame.title='相邻章节预览';frame.className='paper-under';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');frame.sandbox.add('allow-same-origin');return frame;}
 private stopIdle(){clearTimeout(this.idle);if(this.idleCallback)window.cancelIdleCallback(this.idleCallback);this.idleCallback=0;}
 invalidate(){
  if(this.active){this.invalidated=true;return;}
  this.invalidated=false;this.revision++;this.controller.abort();this.controller=new AbortController();this.jobs.clear();
  for(const texture of this.cache.values())if(texture!==this.mesh.texture){texture.canvas.width=0;texture.canvas.height=0;}this.cache.clear();
  this.scene.dataset.curl='loading';this.warm();
 }
 pause(){this.cancel();this.stopIdle();this.controller.abort();this.controller=new AbortController();this.jobs.clear();}
 warm(){
  this.stopIdle();if(this.destroyed||this.reduced)return;
  const work=()=>{this.idleCallback=0;if(this.destroyed||!this.options.canInteract())return;
   const page=this.options.page();void this.ensure(page).then(texture=>{if(!this.active&&this.options.page()===page)this.use(texture);return this.ensure(page+1);}).then(()=>this.ensure(page-1)).catch(()=>{});
  };
  this.idle=window.setTimeout(()=>{if('requestIdleCallback' in window)this.idleCallback=window.requestIdleCallback(work,{timeout:500});else work();},0);
 }
 private ensure(page:number):Promise<PageTexture|undefined>{
  if(page<0||page>=this.options.count()||this.destroyed)return Promise.resolve(undefined);
  const cached=this.cache.get(page);if(cached)return Promise.resolve(cached);
  const pending=this.jobs.get(page);if(pending)return pending;
  const doc=this.options.source.contentDocument;if(!doc)return Promise.resolve(undefined);
  const revision=this.revision,signal=this.controller.signal;
  if(page===this.options.page())this.scene.dataset.snapshots=String(++this.snapshots);
  // Even an urgent missing page starts in a separate task, never inside input.
  const job=new Promise<void>(resolve=>setTimeout(resolve,0)).then(()=>pageTexture(doc,page,this.options.stride(),signal)).then(texture=>{
   if(this.destroyed||signal.aborted||revision!==this.revision){texture.canvas.width=0;texture.canvas.height=0;throw new DOMException('Cancelled','AbortError');}
   this.cache.set(page,texture);this.trim();return texture;
  }).finally(()=>{if(this.jobs.get(page)===job)this.jobs.delete(page);});
  this.jobs.set(page,job);return job;
 }
 private use(texture?:PageTexture){if(!texture)return;const old=this.mesh.texture;this.mesh.setTexture(texture);if(old&&old!==texture&&![...this.cache.values()].includes(old)){old.canvas.width=0;old.canvas.height=0;}this.scene.style.setProperty('--paper-color',texture.color);this.scene.dataset.curl='ready';this.trim();}
 private trim(){const current=this.options.page();for(const [page,texture] of this.cache){if(Math.abs(page-current)>1&&texture!==this.mesh.texture){texture.canvas.width=0;texture.canvas.height=0;this.cache.delete(page);}}}
 begin(direction:number,y:number,x?:number){
  if(this.acceptsInput){this.queued={direction,x,y,fingerY:y,progress:0};return true;}
  if(this.active||this.destroyed||!this.options.canInteract()||!this.options.canTurn(direction))return false;
  this.gripX=x??(direction>0?(this.options.source.contentWindow?.innerWidth??1):0);this.gripY=y;this.fingerY=y;this.direction=direction;this.progress=0;
  this.scene.dataset.gripX=String(this.gripX);this.scene.dataset.gripY=String(y);this.scene.dataset.direction=direction>0?'next':'previous';this.scene.style.visibility='';this.leaf.style.display='';
  this.cross=this.options.page()+direction<0||this.options.page()+direction>=this.options.count();this.targetReady=!this.cross;this.awaiting=undefined;this.dragging=true;this.prepared=false;this.animated=!this.reduced;
  if(!this.animated)return true;
  const token=++this.token,texture=this.cache.get(this.options.page());
  if(texture)this.activate(texture,token);
  else void this.ensure(this.options.page()).then(value=>{if(value&&this.active&&token===this.token)this.activate(value,token);}).catch(()=>{if(!this.destroyed&&token===this.token){this.animated=false;this.prepared=true;if(this.awaiting!==undefined)this.release(this.awaiting);}});
  // Preload the next physical page while this sheet is being manipulated.
  void this.ensure(this.options.page()+direction).catch(()=>{});return true;
 }
 private activate(texture:PageTexture,token:number){
  if(this.destroyed||token!==this.token)return;
  this.use(texture);this.prepared=true;this.scene.classList.add('active');this.scene.dataset.plays=String(Number(this.scene.dataset.plays??0)+1);
  if(this.cross){this.under=this.frame();this.scene.prepend(this.under);void this.options.neighbor(this.under,this.direction).then(ok=>{
   if(this.destroyed||token!==this.token||!this.active)return;if(!ok){this.releaseCurrent(false);return;}this.targetReady=true;this.resume();
  }).catch(()=>{if(token===this.token)this.releaseCurrent(false);});}else this.options.preview(this.direction);
  this.draw(this.progress);this.resume();
 }
 private resume(){if(this.awaiting!==undefined&&this.prepared&&this.targetReady){const commit=this.awaiting;this.awaiting=undefined;this.release(commit);}}
 move(progress:number,y=this.fingerY){if(this.queued){this.queued.progress=progress;this.queued.fingerY=y;return;}this.fingerY=y;if(!this.dragging||this.settling)return;this.progress=Math.max(0,Math.min(1,progress));if(this.animated&&this.prepared&&!this.drawRaf)this.drawRaf=requestAnimationFrame(()=>{this.drawRaf=0;if(this.dragging&&!this.destroyed)this.draw(this.progress);});}
 private draw(progress:number){
  if(!this.prepared)return;
  const visible=this.cross&&!this.targetReady?Math.min(.12,progress):progress;
  if(!this.mesh.available){this.options.restore();this.scene.style.visibility='hidden';return;}
  this.scene.style.visibility='';this.scene.classList.add('curled');
  this.scene.style.setProperty('--turn-progress',String(visible/2));this.scene.style.setProperty('--fold-light',String(Math.sin(Math.min(2,visible)*Math.PI/2)));
  const model=this.mesh.draw({progress:visible,direction:this.direction,gripX:this.gripX,gripY:this.gripY,fingerY:this.fingerY});
  if(model){const width=model.radius*3;this.shadow.style.width=`${width}px`;this.shadow.style.left=`${model.crease/model.nx-width/2}px`;this.shadow.style.transform=`skewX(${Math.atan(-model.ny/model.nx)}rad)`;}
 }
 release(commit:boolean){if(this.queued){this.queued.commit=commit;return;}this.releaseCurrent(commit);}
 private releaseCurrent(commit:boolean){
  if(!this.active||this.settling||this.holding)return;
  if(this.animated&&(!this.prepared||(commit&&this.cross&&!this.targetReady))){if(commit){this.awaiting=true;return;}this.finish(false);return;}
  this.awaiting=undefined;cancelAnimationFrame(this.drawRaf);this.drawRaf=0;this.dragging=false;this.settling=true;
  if(!this.animated){this.finish(commit);return;}
  const heldY=this.fingerY,start=this.progress,end=commit?2.08:0,started=performance.now(),duration=commit?360:200;
  const tick=(time:number)=>{if(this.destroyed)return;const t=Math.min(1,(time-started)/duration),eased=1-Math.pow(1-t,3);this.progress=start+(end-start)*eased;if(!commit)this.fingerY=heldY+(this.gripY-heldY)*eased;this.draw(this.progress);if(t<1)this.raf=requestAnimationFrame(tick);else this.finish(commit);};
  this.raf=requestAnimationFrame(tick);
 }
 tap(direction:number,y:number){if(this.begin(direction,y))this.release(true);}
 private finish(commit:boolean){
  if(this.destroyed)return;this.token++;this.awaiting=undefined;
  if(commit&&this.cross&&this.animated&&this.targetReady){if(this.queued?.commit)this.options.carry?.(this.queued);this.queued=undefined;this.holding=true;this.scene.classList.add('holding');this.leaf.style.display='none';}
  else{this.scene.classList.remove('active');this.under?.remove();this.under=undefined;}
  this.dragging=false;this.settling=false;this.prepared=false;
  if(commit)this.options.commit(this.direction);else this.options.restore();this.options.settled();if(!this.holding){if(this.invalidated)this.invalidate();else this.warm();const queued=this.queued;this.queued=undefined;if(queued)requestAnimationFrame(()=>{if(this.begin(queued.direction,queued.y,queued.x)){this.move(queued.progress,queued.fingerY);if(queued.commit!==undefined)this.release(queued.commit);}});}
 }
 cancel(){this.queued=undefined;if(this.holding)return;cancelAnimationFrame(this.raf);this.settling=false;this.awaiting=undefined;if(this.dragging||this.scene.classList.contains('active')){this.dragging=true;this.release(false);}}
 destroy(){this.destroyed=true;this.token++;this.controller.abort();this.stopIdle();cancelAnimationFrame(this.raf);cancelAnimationFrame(this.drawRaf);this.mesh.destroy();for(const texture of this.cache.values()){texture.canvas.width=0;texture.canvas.height=0;}this.cache.clear();this.jobs.clear();if(!this.holding)this.scene.remove();}
}
