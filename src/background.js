const schemes = { urls: ['http://*/*', 'https://*/*'] };
const pending = new Map();
const session = chrome.storage.session;

function updateTab(tabId, operation) {
  const task = (pending.get(tabId) ?? Promise.resolve())
    .catch(() => {})
    .then(() => operation(`tab:${tabId}`));
  pending.set(tabId, task);
  task.catch(console.error).finally(() => {
    if (pending.get(tabId) === task) pending.delete(tabId);
  });
}

chrome.webRequest.onBeforeRequest.addListener(({ tabId, type }) => {
  if (tabId >= 0 && type === 'main_frame') {
    updateTab(tabId, async key => {
      await session.remove(key);
      await chrome.action.setBadgeText({ tabId, text: '' });
    });
  }
}, { ...schemes, types: ['main_frame'] });

chrome.webRequest.onHeadersReceived.addListener(({ tabId, url, statusCode, responseHeaders }) => {
  if (tabId < 0 || statusCode < 200 || statusCode >= 300) return;
  const isPlaylist = /\.m3u8?$/i.test(new URL(url).pathname) ||
    responseHeaders?.some(({ name, value }) =>
      name.toLowerCase() === 'content-type' && /(?:vnd\.apple|x)-mpegurl/i.test(value ?? ''));
  if (!isPlaylist) return;

  updateTab(tabId, async key => {
    const { [key]: urls = [] } = await session.get(key);
    await session.set({ [key]: [...new Set([...urls, url])].slice(0, 20) });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#145a52' });
    await chrome.action.setBadgeText({ tabId, text: 'HLS' });
  });
}, schemes, ['responseHeaders']);

chrome.tabs.onRemoved.addListener(tabId => updateTab(tabId, key => session.remove(key)));
