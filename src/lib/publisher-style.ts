/** Resolve genuinely unavailable publisher font faces without replacing working
 * embedded/system fonts or rewriting selectors. The native CSS parser owns syntax. */
export function resolvePublisherFonts(css:string,root?:HTMLElement):string {
  if(!css.trim())return '';
  const style=document.createElement('style');style.media='not all';style.textContent=css;
  document.head.append(style);
  try {
    const rules=style.sheet?.cssRules;if(!rules)return css;
    const missing=new Set<string>(),available=new Set<string>();
    const each=(list:CSSRuleList,visit:(rule:CSSRule)=>void)=>{
      for(const rule of Array.from(list)){visit(rule);const nested=(rule as CSSGroupingRule).cssRules;if(nested)each(nested,visit);}
    };
    const name=(value:string)=>value.trim().replace(/^['"]|['"]$/g,'').toLowerCase();
    each(rules,rule=>{
      if(rule.type!==CSSRule.FONT_FACE_RULE)return;
      const declarations=(rule as CSSFontFaceRule).style,src=declarations.getPropertyValue('src');
      if(/url\(["']?data:|local\(/i.test(src))available.add(name(declarations.fontFamily));
      else missing.add(name(declarations.fontFamily));
    });
    for(const family of available)missing.delete(family);
    if(!missing.size)return css;
    const resolveFamily=(declarations:CSSStyleDeclaration)=>{
      if(!declarations?.fontFamily)return;
      const family=declarations.fontFamily;
      const tokens=family.match(/(?:"[^"]*"|'[^']*'|[^,])+/g)??[];
      const resolved=tokens.map(token=>missing.has(name(token))?'var(--reader-font)':token.trim()).join(', ');
      if(resolved!==family)declarations.setProperty('font-family',resolved,declarations.getPropertyPriority('font-family'));
    };
    each(rules,rule=>{if(rule.type!==CSSRule.FONT_FACE_RULE)resolveFamily((rule as CSSStyleRule).style);});
    if(root)for(const element of [root,...Array.from(root.querySelectorAll<HTMLElement>('[style]'))])resolveFamily(element.style);
    return Array.from(rules).map(rule=>rule.cssText).join('\n').replace(/<\/style/gi,'<\\/style');
  } finally {style.remove();}
}
