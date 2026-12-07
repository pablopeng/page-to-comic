import { endpoint, generateImages, planImage } from './providers.mjs';
import { readPage } from './page.mjs';

const element = (id) => document.getElementById(id);
let busy = false;
let { config } = await chrome.storage.local.get('config');

function showConfig() {
  element('run').disabled = busy || !config;
  element('run-selection').disabled = busy || !config;
  if (!config) {
    element('notice').textContent = '请先在配置台填写模型信息。';
    return;
  }
  const textHost = endpoint(config.text.base, '').hostname;
  const imageHost = endpoint(config.image.base, '').hostname;
  element('notice').textContent = textHost === imageHost
    ? '生成时，网页正文和分镜会发送给 ' + textHost + '。'
    : '生成时，网页正文发送给 ' + textHost + '，分镜发送给 ' + imageHost + '。';
}

async function capturePage(selectionOnly) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('找不到当前网页。');
  try {
    const [capture] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPage,
      args: [selectionOnly],
    });
    return capture?.result;
  } catch {
    throw new Error('无法读取当前页。请在普通网页上点击工具栏的扩展图标，再点击生成。');
  }
}

const viewer = element('viewer');
const viewerImage = element('viewer-image');
const viewport = element('viewer-scroll');
const zoomOut = element('zoom-out');
const zoomReset = element('zoom-reset');
const zoomIn = element('zoom-in');
const maxZoom = 8;
let zoom = 1;

function setZoom(value, event) {
  const previousWidth = viewerImage.getBoundingClientRect().width;
  const bounds = viewport.getBoundingClientRect();
  const x = event ? event.clientX - bounds.left : viewport.clientWidth / 2;
  const y = event ? event.clientY - bounds.top : viewport.clientHeight / 2;
  const left = viewport.scrollLeft + x;
  const top = viewport.scrollTop + y;

  zoom = Math.min(maxZoom, Math.max(1, value));
  viewerImage.style.width = viewerImage.naturalWidth
    ? 'min(' + (viewerImage.naturalWidth * zoom) + 'px, ' + (zoom * 100) + '%)'
    : '';
  zoomReset.textContent = Math.round(zoom * 100) + '%';
  zoomOut.disabled = zoom === 1;
  zoomIn.disabled = zoom === maxZoom;
  if (zoom === 1) {
    viewport.scrollLeft = 0;
  }
  if (previousWidth && zoom !== 1) {
    const ratio = viewerImage.getBoundingClientRect().width / previousWidth;
    viewport.scrollLeft = left * ratio - x;
    viewport.scrollTop = top * ratio - y;
  } else if (previousWidth && value <= 1) {
    viewport.scrollTop = top * viewerImage.getBoundingClientRect().width / previousWidth - y;
  }
}

zoomOut.addEventListener('click', () => setZoom(zoom / 1.25));
zoomIn.addEventListener('click', () => setZoom(zoom * 1.25));
zoomReset.addEventListener('click', () => setZoom(1));
viewport.addEventListener('wheel', (event) => {
  if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return;
  event.preventDefault();
  setZoom(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event);
}, { passive: false });
viewerImage.addEventListener('load', () => setZoom(zoom));
viewer.addEventListener('close', () => viewerImage.removeAttribute('src'));

element('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.config) {
    config = changes.config.newValue;
    showConfig();
  }
});
showConfig();

async function generateComic(selectionOnly) {
  const current = config;
  if (busy || !current) return;
  busy = true;
  const status = element('status');
  showConfig();
  element('images').replaceChildren();
  element('page-title').textContent = '';
  element('scope').textContent = '';
  const timing = element('timing');
  const measurements = [];
  timing.textContent = '';

  function record(label, startedAt) {
    const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
    measurements.push(label + ' ' + seconds + ' 秒');
    timing.textContent = measurements.join(' · ');
  }
  try {
    const origins = [...new Set([current.text, current.image].map(({ base }) =>
      endpoint(base, '').origin + '/*'))];
    const granted = await chrome.permissions.request({ origins });
    if (!granted) throw new Error('浏览器未授权访问模型站点。请再点一次生成，并在授权提示中选「允许」。');
    status.textContent = '正在读取当前网页…';
    const captureStartedAt = performance.now();
    const job = await capturePage(selectionOnly);
    record('读网页', captureStartedAt);
    if (!job?.text) {
      throw new Error(selectionOnly ? '请先在网页上选中要生成漫画的文字。' : '当前网页没有可提取的文字。');
    }
    element('page-title').textContent = job.title || '当前网页';
    element('scope').textContent = [
      selectionOnly ? '仅使用选中文字。' : '',
      job.truncated ? '已保留前 60,000 字符。' : '',
    ].join('');
    status.textContent = '正在提炼网页重点…';
    const textStartedAt = performance.now();
    const prompt = await planImage(current.text, {
      title: job.title,
      text: job.text,
      truncated: job.truncated,
    });
    record('文字模型', textStartedAt);
    status.textContent = '正在生成漫画…';
    const imageStartedAt = performance.now();
    const images = await generateImages(current.image, prompt);
    const remoteImages = images.some((src) => src.startsWith('https://'));
    record(remoteImages ? '生图接口' : '生图接口（含图片传输）', imageStartedAt);

    status.textContent = remoteImages ? '正在下载并显示漫画…' : '正在解码漫画图片…';
    const displayStartedAt = performance.now();
    const pendingImages = [];
    for (const [index, src] of images.entries()) {
      const figure = document.createElement('figure');
      const image = document.createElement('img');
      image.alt = '漫画 ' + (index + 1);
      image.referrerPolicy = 'no-referrer';
      image.decoding = 'async';
      if (index === 0) image.fetchPriority = 'high';
      image.src = src;
      pendingImages.push(image.decode());
      const preview = document.createElement('button');
      preview.type = 'button';
      preview.className = 'image-preview';
      preview.setAttribute('aria-label', '放大查看' + image.alt);
      preview.addEventListener('click', () => {
        viewerImage.alt = image.alt;
        viewerImage.src = src;
        viewer.showModal();
        setZoom(1);
        viewport.scrollTop = 0;
      });
      preview.append(image);
      figure.append(preview);
      const link = document.createElement('a');
      link.href = src;
      link.textContent = src.startsWith('data:') ? '下载图片' : '打开原图';
      if (src.startsWith('data:')) link.download = 'comic-' + (index + 1);
      else {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      figure.append(link);
      element('images').append(figure);
    }
    const results = await Promise.allSettled(pendingImages);
    const remoteTimings = images.filter((src) => src.startsWith('https://')).map((src) =>
      performance.getEntriesByName(src, 'resource').findLast((entry) =>
        entry.initiatorType === 'img' && entry.startTime >= displayStartedAt && entry.responseEnd > 0));
    if (remoteTimings.length && remoteTimings.every(Boolean)) {
      const lastResponse = Math.max(...remoteTimings.map(({ responseEnd }) => responseEnd));
      const transfer = ((lastResponse - displayStartedAt) / 1000).toFixed(1);
      const display = (Math.max(0, performance.now() - lastResponse) / 1000).toFixed(1);
      measurements.push('图片请求至收完 ' + transfer + ' 秒', '收完至可显示 ' + display + ' 秒');
      timing.textContent = measurements.join(' · ');
    } else {
      record(remoteImages ? '图片下载与解码' : '本地图片解码', displayStartedAt);
    }
    const displayed = results.filter(({ status }) => status === 'fulfilled').length;
    status.textContent = displayed === images.length
      ? '已显示 ' + displayed + ' 张漫画。'
      : '已显示 ' + displayed + '/' + images.length + ' 张漫画。部分图片加载失败，可尝试打开原图。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    busy = false;
    showConfig();
  }
}

element('run').addEventListener('click', () => generateComic(false));
element('run-selection').addEventListener('click', () => generateComic(true));
