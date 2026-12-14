import {useState} from 'react';
import type {Settings} from '../lib/settings';
import {TARGET_LANGS,effectiveLineHeight,effectiveMargin} from '../lib/settings';
import type {BookMeta} from '../lib/db';
import Glossary from './Glossary';
import {formatDuration,formatStopwatch} from '../lib/time';
import {testConnection} from '../lib/translate';
interface Props {settings:Settings;onSettings:(value:Settings)=>void;books:BookMeta[];secondsByBook:Map<string,number>;totalSeconds:number;lastSession?:{bookId:string;seconds:number};}
export default function GlobalSettings(p:Props) {
 const [page,setPage]=useState<'main'|'translate'|'stats'|'advanced'|'glossary'|'about'>('main');
 const [testState,setTestState]=useState<'idle'|'busy'|'ok'|'fail'>('idle'),[testMsg,setTestMsg]=useState('');
 const s=p.settings,set=(patch:Partial<Settings>)=>p.onSettings({...s,...patch});
 const doTest=async()=>{setTestState('busy');setTestMsg('');try{setTestMsg(await testConnection(s));setTestState('ok');}catch(error){setTestMsg(error instanceof Error?error.message:String(error));setTestState('fail');}};
 return <main className="global-settings"><header className="settings-header"><h1>设置</h1></header><div className="global-settings-content">
 {page==='main'&&<section className="settings-menu" aria-label="全局设置">
 {([['translate','翻译设置','文'],['glossary','术语表','词'],['stats','阅读统计','◷'],['advanced','高级设置','Aa'],['about','关于与隐私','i']] as const).map(([id,title,icon])=><button key={id} className="settings-destination" onClick={()=>setPage(id)}><span className={`destination-icon ${id}`}>{icon}</span><span className="destination-copy"><strong>{title}</strong></span><span className="nav-arrow">›</span></button>)}
 </section>}
 {page==='glossary'&&<Glossary settings={s} set={set} back={()=>setPage('main')}/>}
        {page === 'translate' && (
          <div className="sheet-page" key={page}>
            <div className="sheet-title">
              <button className="back-btn" aria-label="返回设置" onClick={() => setPage('main')}>‹</button> 翻译设置
            </div>
            <div className="seg-group">
              <span className="seg-label">译文语言</span>
              <div className="seg wrap">
                {TARGET_LANGS.map((l) => (
                  <button key={l.code} className={s.targetLang === l.code ? 'on' : ''}
                    onClick={() => set({ targetLang: l.code })}>{l.name}</button>
                ))}
              </div>
            </div>

            <div className="field-label">翻译引擎（OpenAI 兼容接口）</div>
            <p className="field-note">
              翻译为可选功能，需使用您自己的 OpenAI 兼容接口与密钥。所有配置与译文缓存仅保存在本机，不会上传到任何第三方统计或中转服务器；远程接口须使用 HTTPS。
            </p>

            <label className="field">
              <span>API 地址</span>
              <input value={s.apiBase} onChange={(e) => set({ apiBase: e.target.value })}
                placeholder="https://api.deepseek.com" />
            </label>
            <label className="field">
              <span>模型</span>
              <input value={s.apiModel} onChange={(e) => set({ apiModel: e.target.value })}
                placeholder="deepseek-v4-flash" />
            </label>
            <label className="field">
              <span>API 密钥</span>
              <input type="password" value={s.apiKey} onChange={(e) => set({ apiKey: e.target.value })}
                placeholder="sk-…" autoComplete="off" />
            </label>

            <button className="action-row" onClick={doTest} disabled={testState === 'busy'}>
              {testState === 'busy' ? '测试中…' : '测试连接'}
            </button>
            {testMsg && <p className={testState === 'ok' ? 'test-ok' : 'test-fail'}>{testMsg}</p>}
          </div>
        )}

        {page === 'stats' && (
          <div className="sheet-page" key={page}>
            <div className="sheet-title">
              <button className="back-btn" aria-label="返回设置" onClick={() => setPage('main')}>‹</button> 阅读统计
            </div>
            <div className="stat-rows">
              <div className="stat-row"><span>已阅读书籍</span><strong>{p.books.filter(book=>(p.secondsByBook.get(book.id)??0)>0).length} 本</strong></div>
              <div className="stat-row">
                <span>上次阅读</span>
                <strong className="mono">{p.lastSession?formatStopwatch(p.lastSession.seconds):'—'}</strong>
              </div>
              <div className="stat-row"><span>全部累计</span><strong>{formatDuration(p.totalSeconds)}</strong></div>
            </div>
            <div className="field-label">各书阅读时长</div><div className="stat-rows">{p.books.length?p.books.map(book=><div className="stat-row" key={book.id}><span>{book.title}</span><strong>{formatDuration(p.secondsByBook.get(book.id)??0)}</strong></div>):null}</div>
          </div>
        )}

        {page === 'advanced' && (
          <div className="sheet-page" key={page}>
            <div className="sheet-title">
              <button className="back-btn" aria-label="返回设置" onClick={() => setPage('main')}>‹</button> 高级设置
            </div>
            <div className="font-row">
              <span className="seg-label">行距 {effectiveLineHeight(s).toFixed(2)}</span>
              <input
                type="range" min={1.5} max={2.6} step={0.01}
                value={effectiveLineHeight(s)}
                onChange={(e) => set({ lineHeightExact: Number(e.target.value), useExactLineHeight: true })}
                aria-label="行距精确值"
              />
            </div>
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
            <div className="seg-group">
              <span className="seg-label">页边距 {effectiveMargin(s)}px</span>
            </div>


          </div>
        )}

        {page === 'about' && (
          <div className="sheet-page" key={page}>
            <div className="sheet-title">
              <button className="back-btn" aria-label="返回设置" onClick={() => setPage('main')}>‹</button> 关于与隐私
            </div>
            <div className="stat-rows">
              <div className="stat-row"><span>应用名称</span><strong>AKariShelf</strong></div>
              <div className="stat-row"><span>当前版本</span><strong>v{__APP_VERSION__}</strong></div>
              <div className="stat-row"><span>支持格式</span><strong>EPUB / TXT</strong></div>
              <div className="stat-row"><span>代码协议</span><strong>MIT License</strong></div>
            </div>
            <p className="field-note about-note">
              本地优先、零遥测：所有导入书籍、阅读进度、术语表、阅读时长与翻译配置均仅保存在当前设备的本地存储中。仅当您主动启用 AI 翻译或测试连接时，应用才会向您自行填写的 API 地址发送请求。
            </p>
            <p className="field-note about-note">
              开源代码仓库：Akalin10/AKariShelf。源代码按 MIT 协议开源，品牌图标与美术素材版权归原权利人所有。
            </p>
          </div>
        )}</div></main>;
}
