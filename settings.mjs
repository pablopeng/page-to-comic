import { endpoint, supportsInlineImage, supportsThinkingSwitch, testTextModel } from './providers.mjs';

const element = (id) => document.getElementById(id);
const defaults = {
  text: { base: '', model: '', key: '' },
  image: { base: '', model: '', key: '', group: false },
};
const providers = ['text', 'image'];

function refreshThinkingSwitch() {
  const supported = supportsThinkingSwitch({
    base: element('text-base').value.trim(),
    model: element('text-model').value.trim(),
  });
  element('text-disable-thinking').disabled = !supported;
  element('text-advanced').hidden = !supported;
}

function refreshInlineImageSwitch() {
  const supported = supportsInlineImage({
    base: element('image-base').value.trim(),
    model: element('image-model').value.trim(),
  });
  element('image-inline').disabled = !supported;
  element('inline-option').hidden = !supported;
}

function fillForm(values) {
  for (const provider of providers) {
    for (const field of ['base', 'model', 'key']) {
      element(provider + '-' + field).value = values[provider][field];
    }
  }
  element('text-disable-thinking').checked = values.text.disableThinking === true;
  refreshThinkingSwitch();
  element('image-group').checked = values.image.group;
  element('image-inline').checked = values.image.inlineImage === true;
  refreshInlineImageSwitch();
}

fillForm((await chrome.storage.local.get('config')).config ?? defaults);

for (const id of ['text-base', 'text-model']) {
  element(id).addEventListener('input', refreshThinkingSwitch);
}

for (const id of ['image-base', 'image-model']) {
  element(id).addEventListener('input', refreshInlineImageSwitch);
}

element('config').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = element('config-status');
  try {
    const next = {};
    const origins = [];
    for (const provider of providers) {
      next[provider] = Object.fromEntries(['base', 'model', 'key'].map((field) =>
        [field, element(provider + '-' + field).value.trim()]));
      if (!next[provider].model || !next[provider].key) throw new Error('请填写模型 ID 和密钥。');
      origins.push(endpoint(next[provider].base, '').origin + '/*');
    }
    next.text.disableThinking = supportsThinkingSwitch(next.text) && element('text-disable-thinking').checked;
    next.image.group = element('image-group').checked;
    next.image.inlineImage = supportsInlineImage(next.image) && element('image-inline').checked;
    const granted = await chrome.permissions.request({ origins: [...new Set(origins)] });
    if (!granted) throw new Error('需要允许访问刚配置的 API 站点。');
    await chrome.storage.local.set({ config: next });
    status.textContent = '设置已保存。';
  } catch (error) {
    status.textContent = error.message;
  }
});

element('clear').addEventListener('click', async () => {
  await chrome.storage.local.remove('config');
  fillForm(defaults);
  element('config-status').textContent = '已清除本机保存的模型设置。';
});


element('test-text').addEventListener('click', async () => {
  const button = element('test-text');
  const status = element('test-text-status');
  const config = Object.fromEntries(['base', 'model', 'key'].map((field) =>
    [field, element('text-' + field).value.trim()]));
  config.disableThinking = element('text-disable-thinking').checked;
  button.disabled = true;
  try {
    if (!config.model || !config.key) throw new Error('请填写模型 ID 和密钥。');
    const origin = endpoint(config.base, '').origin + '/*';
    if (!(await chrome.permissions.request({ origins: [origin] }))) {
      throw new Error('需要允许访问文字模型的 API 站点。');
    }
    status.textContent = '正在测试文字模型…';
    const startedAt = performance.now();
    await testTextModel(config);
    status.textContent = '文字模型连接成功，用时 ' + ((performance.now() - startedAt) / 1000).toFixed(1) + ' 秒。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
