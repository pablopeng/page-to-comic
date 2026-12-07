export function readPage(selectionOnly) {
  if (selectionOnly) {
    const selection = window.getSelection()?.toString().trim() ?? '';
    return {
      title: document.title, url: location.href,
      text: selection.slice(0, 60000),
      truncated: selection.length > 60000,
    };
  }
  const roots = [...document.querySelectorAll('article, main, [role="main"]')];
  const root = roots.reduce((best, item) =>
    item.innerText.length > (best?.innerText.length ?? 0) ? item : best, null);
  const fullText = (root?.innerText.trim() || document.body?.innerText || '')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { title: document.title, url: location.href, text: fullText.slice(0, 60000), truncated: fullText.length > 60000 };
}
