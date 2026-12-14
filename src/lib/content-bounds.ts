/** A body's border box omits negative-margin/positioned descendant overflow.
 * Include actual fragment boxes; never use iframe viewport height as content size. */
export function chapterContentHeight(root:HTMLElement) {
  const origin=root.getBoundingClientRect(),range=root.ownerDocument.createRange();range.selectNodeContents(root);
  const bottom=Math.max(origin.bottom,range.getBoundingClientRect().bottom);
  return Math.max(1,Math.ceil(bottom-origin.top)+2);
}

export function readingInsets(doc:Document) {
  const host=doc.defaultView?.parent.document.querySelector('.reader');
  const style=host?doc.defaultView!.parent.getComputedStyle(host):undefined;
  return {top:Math.max(0,parseFloat(style?.getPropertyValue('--reader-cutout-top')||'0')||0),
    bottom:Math.max(0,parseFloat(style?.getPropertyValue('--reader-cutout-bottom')||'0')||0)};
}
