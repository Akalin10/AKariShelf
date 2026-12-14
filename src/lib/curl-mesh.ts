import {curlModel} from './curl-geometry';import type {CurlInput} from './curl-geometry';import type {PageTexture} from './page-texture';
const COLS=96,ROWS=32,COUNT=(COLS+1)*(ROWS+1);
const VERTEX=`attribute vec2 aUV;uniform vec2 uSize;uniform vec4 uCurl;uniform float uLift;varying vec3 vNormal;varying vec3 vPosition;varying vec2 vUV;
void main(){vec2 axis=uCurl.xy,tangent=vec2(-axis.y,axis.x),xy=aUV*uSize;float q=dot(axis,xy),v=dot(tangent,xy),d=q-uCurl.z,r=uCurl.w;
float angle=clamp(d/r,0.,3.14159265359),bent=d<=0.?d:(d>=3.14159265359*r?3.14159265359*r-d:r*sin(angle));
float z=r*(1.-cos(angle))*uLift;vec2 point=axis*(q+bent-d)+tangent*v;float sn=sin(angle)*uLift,cs=cos(angle);
vNormal=normalize(vec3(-axis*sn,cs));vPosition=vec3(point,z);vUV=aUV;float camera=1400.;gl_Position=vec4((point.x-uSize.x*.5)/(uSize.x*.5),-(point.y-uSize.y*.5)/(uSize.y*.5),-z/(camera*.5),1.-z/camera);}`;
const FRAGMENT=`precision highp float;uniform sampler2D uPage;uniform vec3 uPaper;uniform vec2 uSize;varying vec3 vNormal;varying vec3 vPosition;varying vec2 vUV;
void main(){vec4 ink=texture2D(uPage,vUV);vec3 raw=normalize(vNormal),view=normalize(vec3(uSize*.5,1400.)-vPosition);bool front=dot(raw,view)>=0.;vec3 n=front?raw:-raw;
vec3 light=normalize(vec3(-.35,-.15,1.));float diffuse=clamp(dot(n,light)/light.z,.25,1.1);float bend=1.-abs(raw.z);float shade=.82+.18*diffuse-.23*bend;
float shine=pow(max(dot(reflect(-light,n),view),0.),24.)*bend*.10;vec3 base=front?ink.rgb:mix(uPaper,ink.rgb,.10);
gl_FragColor=vec4(clamp(base*shade+shine,0.,1.),ink.a);}`;
export class CurlMesh {
 readonly root:HTMLDivElement;readonly canvas:HTMLCanvasElement;texture?:PageTexture;
 private gl:WebGLRenderingContext|null;private program?:WebGLProgram;private gpuTexture?:WebGLTexture;private vertices?:WebGLBuffer;private indices?:WebGLBuffer;
 private data=new Float32Array(COUNT*2);private uniforms:Record<string,WebGLUniformLocation|null>={};private indexCount=0;private lost=false;private destroyed=false;private last?:Omit<CurlInput,'width'|'height'>;
 constructor(parent:HTMLElement,private changed:()=>void=()=>{}){
  const doc=parent.ownerDocument;this.root=doc.createElement('div');this.root.className='curl-mesh';this.root.dataset.renderer='webgl';this.root.dataset.projection='1400';this.canvas=doc.createElement('canvas');this.canvas.setAttribute('aria-hidden','true');this.root.append(this.canvas);parent.append(this.root);
  this.gl=this.canvas.getContext('webgl',{alpha:true,depth:true,antialias:true,preserveDrawingBuffer:false});
  try{if(this.gl)this.initialize();else this.root.dataset.renderer='unavailable';}catch(error){this.gl=null;this.root.dataset.renderer='unavailable';this.root.dataset.failure=String(error);}
  this.canvas.addEventListener('webglcontextlost',this.contextLost);this.canvas.addEventListener('webglcontextrestored',this.contextRestored);
 }
 get supported(){return !!this.gl&&!!this.program;}
 get available(){return this.supported&&!this.lost&&!!this.texture;}
 private contextLost=(event:Event)=>{event.preventDefault();this.lost=true;this.root.dataset.context='lost';this.changed();};
 private contextRestored=()=>{if(this.destroyed||!this.gl)return;try{this.initialize();this.lost=false;if(this.texture)this.upload();if(this.last)this.draw(this.last);this.root.dataset.context='ready';this.changed();}catch{this.lost=true;this.changed();}};
 private initialize(){
  const gl=this.gl!;const shader=(type:number,source:string)=>{const value=gl.createShader(type)!;gl.shaderSource(value,source);gl.compileShader(value);if(!gl.getShaderParameter(value,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(value)||'Curl shader unavailable');return value;};
  const vertex=shader(gl.VERTEX_SHADER,VERTEX),fragment=shader(gl.FRAGMENT_SHADER,FRAGMENT),program=gl.createProgram()!;gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);gl.deleteShader(vertex);gl.deleteShader(fragment);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||'Curl program unavailable');
  this.program=program;gl.useProgram(program);this.vertices=gl.createBuffer()!;gl.bindBuffer(gl.ARRAY_BUFFER,this.vertices);
  for(let row=0;row<=ROWS;row++)for(let col=0;col<=COLS;col++){const at=(row*(COLS+1)+col)*2;this.data[at]=col/COLS;this.data[at+1]=row/ROWS;}
  gl.bufferData(gl.ARRAY_BUFFER,this.data,gl.STATIC_DRAW);const location=gl.getAttribLocation(program,'aUV');gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,2,gl.FLOAT,false,8,0);
  for(const name of ['uSize','uCurl','uLift','uPaper','uPage'])this.uniforms[name]=gl.getUniformLocation(program,name);
  const indices=new Uint16Array(COLS*ROWS*6);let at=0;for(let row=0;row<ROWS;row++)for(let col=0;col<COLS;col++){const a=row*(COLS+1)+col,b=a+1,c=a+COLS+1,d=c+1;indices.set([a,b,c,b,d,c],at);at+=6;}
  this.indexCount=indices.length;this.indices=gl.createBuffer()!;gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indices);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  this.gpuTexture=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,this.gpuTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.clearColor(0,0,0,0);
 }
 setTexture(texture:PageTexture){if(this.texture===texture)return;this.texture=texture;if(!this.lost&&this.supported)this.upload();}
 private upload(){const gl=this.gl!,texture=this.texture!;this.canvas.width=texture.canvas.width;this.canvas.height=texture.canvas.height;gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.bindTexture(gl.TEXTURE_2D,this.gpuTexture!);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,0);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texture.canvas);}
 draw(input:Omit<CurlInput,'width'|'height'>){
  this.last={...input};const texture=this.texture;if(!texture||!this.available)return;
  const started=performance.now(),gl=this.gl!,w=texture.width,h=texture.height,model=curlModel({...input,width:w,height:h});
  gl.useProgram(this.program!);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indices!);gl.bindTexture(gl.TEXTURE_2D,this.gpuTexture!);
  const color=texture.color.match(/[\d.]+/g)?.slice(0,3).map(value=>Number(value)/255)??[1,1,1];
  gl.uniform2f(this.uniforms.uSize,w,h);gl.uniform4f(this.uniforms.uCurl,model.nx,model.ny,model.crease,model.radius);gl.uniform1f(this.uniforms.uLift,model.lift);gl.uniform3f(this.uniforms.uPaper,color[0],color[1],color[2]);gl.uniform1i(this.uniforms.uPage,0);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.drawElements(gl.TRIANGLES,this.indexCount,gl.UNSIGNED_SHORT,0);
  const minAngle=Math.max(0,Math.min(Math.PI,(model.qMin-model.crease)/model.radius)),maxAngle=Math.max(0,Math.min(Math.PI,(model.qMax-model.crease)/model.radius)),maxDepth=model.radius*(1-Math.cos(maxAngle))*model.lift;
  Object.assign(this.root.dataset,{radius:model.radius.toFixed(2),crease:model.crease.toFixed(2),tilt:model.ny.toFixed(4),minAngle:minAngle.toFixed(4),maxAngle:maxAngle.toFixed(4),maxDepth:maxDepth.toFixed(2),vertices:String(COUNT),cpuMs:(performance.now()-started).toFixed(2),deformation:'vertex-shader'});
  return model;
 }
 destroy(){this.destroyed=true;this.canvas.removeEventListener('webglcontextlost',this.contextLost);this.canvas.removeEventListener('webglcontextrestored',this.contextRestored);if(this.gl){this.gl.deleteBuffer(this.vertices!);this.gl.deleteBuffer(this.indices!);this.gl.deleteTexture(this.gpuTexture!);this.gl.deleteProgram(this.program!);this.gl.getExtension('WEBGL_lose_context')?.loseContext();}if(this.texture){this.texture.canvas.width=0;this.texture.canvas.height=0;}this.texture=undefined;this.root.remove();}
}
