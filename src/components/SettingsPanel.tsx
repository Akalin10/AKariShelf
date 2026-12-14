import {useRef,useState} from 'react';
import type {Settings} from '../lib/settings';
import {PRESETS,type Appearance} from '../lib/themes';
interface Props {settings:Settings;onSettings:(settings:Settings)=>void;onClose:()=>void;dark:boolean;}
export default function SettingsPanel(p:Props) {
 const [dragY,setDragY]=useState(0),dragStart=useRef<number|null>(null);
 const s=p.settings,set=(patch:Partial<Settings>)=>p.onSettings({...s,...patch});
  const onGrabberDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientY;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onGrabberMove = (e: React.PointerEvent) => {
    if (dragStart.current === null) return;
    setDragY(Math.max(0, e.clientY - dragStart.current));
  };
  const onGrabberUp = () => {
    if (dragY > 90) p.onClose();
    setDragY(0);
    dragStart.current = null;
  };

 return <div className="sheet-backdrop" onClick={p.onClose}><div className={`sheet${dragY>0?' dragging':''}`} role="dialog" aria-modal="true" aria-label="阅读设置面板" style={{transform:`translateY(${dragY}px)`}} onClick={event=>event.stopPropagation()}>
 <div className="sheet-grabber-zone" onPointerDown={onGrabberDown} onPointerMove={onGrabberMove} onPointerUp={onGrabberUp} onPointerCancel={()=>{dragStart.current=null;setDragY(0);}} onLostPointerCapture={()=>{dragStart.current=null;setDragY(0);}}><div className="sheet-grabber"/></div>
 <div className="sheet-page"><div className="sheet-title">阅读设置</div>
            <div className="font-row">
              <span className="font-a small">A</span>
              <input
                type="range" min={15} max={26} step={1} value={s.fontSize}
                onChange={(e) => set({ fontSize: Number(e.target.value) })}
                aria-label="字号"
              />
              <span className="font-a large">A</span>
              <span className="font-size-val">{s.fontSize}px</span>
            </div>

            <div className="preset-grid">
              {PRESETS.map((preset) => {
                const pv = p.dark ? preset.previewDark : preset.previewLight;
                const selected = s.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    className={`preset-card${selected ? ' selected' : ''}`}
                    style={{ backgroundColor: pv.bg, color: pv.fg }}
                    onClick={() => set({ preset: preset.id })}
                  >
                    <span className="preset-aa" style={{ fontWeight: preset.boldBody ? 700 : 400 }}>Aa</span>
                    <span className="preset-name">{preset.name}</span>
                    {selected && <span className="preset-check">✓</span>}
                  </button>
                );
              })}
            </div>

            <div className="seg-group">
              <span className="seg-label">行距</span>
              <div className="seg">
                {([['compact', '紧凑'], ['standard', '标准'], ['loose', '宽松']] as const).map(([v, label]) => (
                  <button key={v} className={!s.useExactLineHeight && s.lineHeightPreset === v ? 'on' : ''}
                    onClick={() => set({ lineHeightPreset: v, useExactLineHeight: false })}>{label}</button>
                ))}
              </div>
            </div>
            <div className="seg-group">
              <span className="seg-label">页边距</span>
              <div className="seg">
                {([['narrow', '窄'], ['standard', '标准'], ['wide', '宽']] as const).map(([v, label]) => (
                  <button key={v} className={s.marginPreset === v ? 'on' : ''}
                    onClick={() => set({ marginPreset: v })}>{label}</button>
                ))}
              </div>
            </div>
            <div className="seg-group">
              <span className="seg-label">版式</span>
              <div className="seg">
                {([['page', '分页'], ['scroll', '滚动']] as const).map(([v, label]) => (
                  <button key={v} className={s.layout === v ? 'on' : ''}
                    onClick={() => set({ layout: v })}>{label}</button>
                ))}
              </div>
            </div>
            <div className="seg-group">
              <span className="seg-label">外观</span>
              <div className="seg">
                {([['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']] as const).map(([v, label]) => (
                  <button key={v} className={s.appearance === v ? 'on' : ''}
                    onClick={() => set({ appearance: v as Appearance })}>{label}</button>
                ))}
              </div>
            </div>

</div></div></div>;
}
