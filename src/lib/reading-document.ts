import {refreshTranslationStyles} from './translation-dom';
import type { ParsedChapter } from './db';
import type { Settings } from './settings';
import { effectiveLineHeight, effectiveMargin } from './settings';
import { getPreset } from './themes';
import {readingInsets} from './content-bounds';

export const LAYOUT_VERSION = 9;
const themeTimers=new WeakMap<Document,ReturnType<typeof setTimeout>>();
export function documentHTML(chapter: ParsedChapter): string {
  const esc = (s: string) => s.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  const attrs = Object.entries(chapter.bodyAttributes ?? {}).filter(([k])=>['class','id','lang','dir','style'].includes(k))
    .map(([k,v])=>`${k}="${esc(v)}"`).join(' ');
  return `<!doctype html><html data-reader-content="${contentHash(chapter.html+(chapter.css??''))}" lang="${esc(chapter.language || 'en')}" dir="${esc(chapter.direction || 'ltr')}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'">
    <style id="publisher">${chapter.css ?? ''}</style><style id="reader-style"></style></head>
    <body ${attrs}>${chapter.html}</body></html>`;
}

export function applyReadingStyle(doc: Document, settings: Settings, dark: boolean, width: number, height: number, continuous=false) {
  doc.documentElement.dataset.readerLayout=settings.layout;
  const colors = dark ? getPreset(settings.preset).dark : getPreset(settings.preset).light;
  const margin = effectiveMargin(settings), size = settings.fontSize;
  const support = doc.defaultView!.CSS;
  const features = {
    autospace:support.supports('text-autospace','normal'),
    punctuation:support.supports('text-spacing-trim','trim-start'),
    hyphens:support.supports('hyphens','auto') || support.supports('-webkit-hyphens','auto'),
  };
  doc.documentElement.dataset.features = JSON.stringify(features);
  const lang = doc.documentElement.lang;
  const cjk=/^(zh|ja|ko)([-_]|$)/i.test(lang);
  const font=cjk?"-apple-system,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif":"'Iowan Old Style','Times New Roman','Noto Serif CJK SC','Songti SC',serif";
  const western = /^(en|de|fr|es|it|pt|nl|sv|da|no|fi|pl|ru)(-|$)/i.test(lang);
  const page = settings.layout === 'page';
  const inset=!continuous?Math.min(width/3,margin+width*.05):0,contentWidth=width-2*inset;
  const safe=readingInsets(doc),top=safe.top+10,bottom=safe.bottom+10;
  const css = `
    :root {color-scheme:${dark?'dark':'light'}; --reader-bg:${colors.bg}; --reader-text:${colors.text};
      --reader-link:${dark?colors.accent:'#0000ee'}; --reader-muted:${colors.secondary}; --reader-quote:${colors.text};--reader-font:${font};}
    html {overflow-anchor:none; margin:0!important;padding:0!important;width:${width}px!important;height:${height}px!important;
      overflow:${page?'hidden':'auto'}!important;touch-action:${page?'pinch-zoom':'auto'}; background:var(--reader-bg)!important;}
    html,body {transition:background-color 280ms cubic-bezier(.22,.61,.36,1),color 280ms cubic-bezier(.22,.61,.36,1);}
    html[data-reader-theme-changing] body :not(img):not(svg):not(svg *) {transition:color 280ms cubic-bezier(.22,.61,.36,1),background-color 280ms cubic-bezier(.22,.61,.36,1);}
    .reader-translated {font-synthesis:none;letter-spacing:normal!important;word-spacing:normal!important;white-space:normal!important;}
    p.reader-translated {text-align:left;text-align-last:start;word-break:normal;}
    p.reader-translated:not([style*="min-height"]) {margin-block:.65em;}
    .reader-translated [data-tr-run] {letter-spacing:normal!important;word-spacing:normal!important;}
    .reader-translated * {font-weight:inherit!important;font-family:inherit!important;font-synthesis:none;}
    :where(body) {font-family:var(--reader-font);font-weight:${cjk?300:400};color:var(--reader-text);background:var(--reader-bg);}
    body {margin:0!important;padding:0!important; min-width:0!important;width:${contentWidth}px!important;
      ${dark||settings.preset!=='original'?'background:var(--reader-bg)!important;color:var(--reader-text)!important;':''}
      font-size:${size}px!important;line-height:${effectiveLineHeight(settings)}!important;
      ${getPreset(settings.preset).boldBody?'font-weight:600!important;':''}
      -webkit-text-size-adjust:100%;text-size-adjust:100%;font-kerning:normal;
      font-variant-ligatures:common-ligatures contextual; font-feature-settings:'kern' 1,'liga' 1,'clig' 1;
      line-break:strict;word-break:normal;overflow-wrap:break-word;letter-spacing:normal;
      ${features.autospace?'text-autospace:normal;':''}
      ${features.punctuation?'text-spacing-trim:trim-start;':"font-feature-settings:'kern' 1,'liga' 1,'clig' 1,'chws' 1;"}
      -webkit-hyphens:${western?'auto':'manual'};hyphens:${western?'auto':'manual'};
      -webkit-hyphenate-limit-before:3;-webkit-hyphenate-limit-after:3;hyphenate-limit-chars:6 3 3;
    }
    body {box-sizing:border-box!important; margin:0!important;padding:${page?`${top}px 0 ${bottom}px`:continuous?'0':`${safe.top}px 0 ${safe.bottom}px`}!important;
      width:${contentWidth}px!important;margin-left:${page?0:inset}px!important;${page?`position:relative;left:${inset}px!important;height:${height}px!important;column-width:${contentWidth}px!important;column-gap:${inset*2}px!important;column-fill:auto!important;`:''}}
    :where(p) {text-align:justify;text-align-last:start;text-justify:auto;}
    p {orphans:2;widows:2;}
    :where(h1,h2,h3,h4,h5,h6) {line-height:1.4;break-after:avoid;page-break-after:avoid;break-inside:avoid;}
    :where(h1){font-size:1.6em;text-align:center;margin:1em 0;}
    :where(h2){font-size:1.15em;margin:.83em 0;}
    :where(.reader-cjk) {text-indent:2em;}
    :where(strong,b) {font-weight:700;}
    :where(img,svg,figure,table,pre) {max-width:100%;}
    img,svg {height:auto;max-height:${Math.max(1,height-(page?top+bottom:0))}px;object-fit:contain;break-inside:avoid;}
    figure {margin:1em 0;break-inside:avoid;}
    figcaption {color:var(--reader-muted);font-size:.9em;break-before:avoid;}
    blockquote {color:var(--reader-quote);margin-inline:1.5em;}
    pre {white-space:pre-wrap;} code,pre,kbd,samp {font-family:ui-monospace,monospace;}
    :where(a:any-link) {color:var(--reader-link);text-decoration:none;} small,.note {color:var(--reader-muted);}
    img[data-reader-unavailable] {width:1em!important;height:1em!important;}
    /* Theme foreground overrides publisher colors, never image pixels. */
    ${dark?`body, body :not(img):not(svg):not(svg *) {background-color:transparent!important;}
    body :not(a):not(a *):not(svg):not(svg *):not(.translation-line):not(small):not(.note):not(figcaption) {color:inherit!important;}`:''}
    html[data-page-dragging] * {user-select:none!important;-webkit-user-select:none!important;}
    .reader-autospace {margin-inline-end:.125em;}
    .tr-spinner {display:inline-block;width:.7em;height:.7em;margin-inline-start:.3em;border:2px solid var(--reader-muted);border-top-color:var(--reader-link);border-radius:50%;}
    @media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important;animation:none!important;}}
  `;
  const theme=`${settings.preset}:${dark}`;const previousTheme=doc.documentElement.dataset.readerTheme;
  if(previousTheme&&previousTheme!==theme&&!doc.defaultView!.matchMedia('(prefers-reduced-motion: reduce)').matches){
    clearTimeout(themeTimers.get(doc));doc.documentElement.setAttribute('data-reader-theme-changing','');
    themeTimers.set(doc,setTimeout(()=>doc.documentElement.removeAttribute('data-reader-theme-changing'),310));

  }
  doc.documentElement.dataset.readerTheme=theme;
  const sheet=doc.getElementById('reader-style')!;if(sheet.textContent!==css)sheet.textContent=css;
  refreshTranslationStyles(doc.body);
  return {stride:page?width:width+margin*2,features};
}

export async function settleDocument(doc: Document) {
  await doc.fonts.ready;
  await Promise.all(Array.from(doc.images).map(img => img.complete ? Promise.resolve() :
    new Promise<void>(resolve=>{img.addEventListener('load',()=>resolve(),{once:true});img.addEventListener('error',()=>resolve(),{once:true});})));
  // Adjacent/offscreen chapter frames may have their own rAF throttled by WebKit.
  // Use the visible host's frame clock after resources settle instead.
  await new Promise<void>(resolve=>{const win=doc.defaultView?.parent;if(win)win.requestAnimationFrame(()=>resolve());else resolve();});
}

export function contentHash(s: string) {
  let h=2166136261;for(let i=0;i<s.length;i++) h=Math.imul(h^s.charCodeAt(i),16777619);
  return (h>>>0).toString(36);
}
export function layoutKey(chapter: ParsedChapter, settings: Settings, width: number, height: number, font: string) {
  return [LAYOUT_VERSION,contentHash(chapter.html+(chapter.css??'')),chapter.language,settings.fontSize,
    effectiveLineHeight(settings),effectiveMargin(settings),getPreset(settings.preset).boldBody||false,width,height,font].join(':');
}
export function pageCount(doc: Document, width: number, stride: number) {
  const flow=doc.body!;
  return Math.max(1,Math.ceil((flow.scrollWidth-Math.min(width,flow.clientWidth)-1)/stride)+1);
}
