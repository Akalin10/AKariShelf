/** Cylindrical paper in material coordinates. The curl axis may tilt with the grip.
 * Each strip is tangent to the SAME developable surface, not a rotating full page. */
export interface CurlInput {width:number;height:number;progress:number;direction:number;gripX:number;gripY:number;fingerY:number;}
export function curlModel(input:CurlInput) {
 const {width:w,height:h,direction,gripX,gripY}=input,p=Math.max(0,Math.min(2.08,input.progress));
 const smooth=(t:number)=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
 const relax=1-smooth((p-1)/1.08);
 const radius=w*(.045+.09*Math.sqrt(Math.min(1,p)))*(1-.88*smooth((p-1)/1.08))+w*.5*Math.pow(Math.max(0,1-p/.06),2);
 const lift=smooth(p/.055),camera=1400,cx=w/2,cy=h/2,targetX=gripX-direction*p*w,targetY=gripY+(input.fingerY-gripY)*relax;
 const bend=(d:number)=>{if(d<=0)return {q:d,z:0,angle:0};if(d>=Math.PI*radius)return {q:Math.PI*radius-d,z:2*radius*lift,angle:Math.PI};const angle=d/radius;return {q:radius*Math.sin(angle),z:radius*(1-Math.cos(angle))*lift,angle};};
 let nx=direction,ny=0,distance=0;
 const solve=()=>{let lo=0,hi=w*5+radius*Math.PI;for(let i=0;i<28;i++){const mid=(lo+hi)/2,b=bend(mid),x=gripX+nx*(b.q-mid),projected=cx+(x-cx)*camera/(camera-b.z);if(direction*(projected-targetX)>0)lo=mid;else hi=mid;}return (lo+hi)/2;};
 // Solve the axis and crease together so the material point under the finger
 // follows BOTH pointer coordinates after perspective projection.
 for(let i=0;i<8;i++){distance=solve();const z=bend(distance).z,dx=gripX-targetX+(targetX-cx)*z/camera,dy=gripY-targetY+(targetY-cy)*z/camera,length=Math.hypot(dx,dy);if(length<1e-7){nx=direction;ny=0;}else{nx=dx/length;ny=dy/length;}if(direction*nx<.12){nx=direction*.12;ny=Math.sign(ny)*Math.sqrt(1-nx*nx);}}
 distance=solve();const tx=-ny,ty=nx,gripQ=nx*gripX+ny*gripY;
 const crease=p<1e-7?Math.max(0,nx*w,ny*h,nx*w+ny*h)+1:gripQ-distance;
 const qs=[0,nx*w,ny*h,nx*w+ny*h],vs=[0,tx*w,ty*h,tx*w+ty*h];
 return {nx,ny,tx,ty,radius,lift,crease,qMin:Math.min(...qs),qMax:Math.max(...qs),vMin:Math.min(...vs),vMax:Math.max(...vs),bend,
  sample(q:number,v:number){const d=q-crease,b=bend(d),normal=q+(b.q-d);return {x:nx*normal+tx*v,y:ny*normal+ty*v,z:b.z,angle:b.angle};},
  project(x:number,z:number){return cx+(x-cx)*camera/(camera-z);},projectY(y:number,z:number){return cy+(y-cy)*camera/(camera-z);}};
}
