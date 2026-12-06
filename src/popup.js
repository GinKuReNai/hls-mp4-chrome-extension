const endpoint = 'http://127.0.0.1:18765';
const settings = document.querySelector('#settings');
const keyInput = document.querySelector('#key');
const connectionStatus = document.querySelector('#connection-status');
const sources = document.querySelector('#sources');
const startButton = document.querySelector('#start');
const notice = document.querySelector('#notice');
const jobsList = document.querySelector('#jobs');
const stateLabels = {
  queued: '待機中', running: '保存中', finalizing: 'ファイル確定中', complete: '保存済み',
  cancelled: '中止済み', cancelling: '中止中', error: '失敗',
};
let tab;
let key;
let connected = false;
let submitting = false;
let refreshingKey;

async function api(path, options = {}) {
  const response = await fetch(endpoint + path, {
    ...options,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${key}`, ...options.headers },
    signal: AbortSignal.timeout(5000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function updateStartButton() {
  startButton.disabled = !connected || !sources.value || submitting;
}

function renderJobs(jobs) {
  const oldRows = new Map([...jobsList.children].map(row => [row.dataset.id, row]));
  for (const [index, job] of jobs.entries()) {
    let row = oldRows.get(job.id);
    if (!row) {
      row = document.createElement('li');
      row.dataset.id = job.id;
      const name = document.createElement('strong');
      name.textContent = job.filename;
      const state = document.createElement('span');
      const button = document.createElement('button');
      button.textContent = '中止';
      button.onclick = async () => {
        button.disabled = true;
        try {
          await api(`/jobs/${job.id}`, { method: 'DELETE' });
          await refresh();
        } catch (error) {
          notice.textContent = error.message;
        } finally {
          button.disabled = false;
        }
      };
      row.append(name, state, button);
    }
    oldRows.delete(job.id);
    const [, state, button] = row.children;
    const size = job.bytes ? ` · ${(job.bytes / 1048576).toFixed(1)} MiB` : '';
    state.textContent = job.error ?? `${stateLabels[job.state] ?? job.state}${size}`;
    button.hidden = !['running', 'queued'].includes(job.state);
    if (jobsList.children[index] !== row) jobsList.insertBefore(row, jobsList.children[index] ?? null);
  }
  for (const row of oldRows.values()) row.remove();
}

async function refresh() {
  if (!key || refreshingKey === key) return;
  const checkedKey = key;
  refreshingKey = checkedKey;
  try {
    const { jobs } = await api('/jobs');
    if (key !== checkedKey) return;
    connected = true;
    connectionStatus.textContent = '';
    renderJobs(jobs);
  } catch (error) {
    if (key !== checkedKey) return;
    connected = false;
    connectionStatus.textContent = error.name === 'TypeError' || error.name === 'TimeoutError'
      ? '保存サービスに接続できません。端末で npm start が実行されているか確認してください。' : error.message;
  } finally {
    if (refreshingKey === checkedKey) refreshingKey = undefined;
    updateStartButton();
  }
}

function updateSources(urls) {
  const selected = sources.value;
  sources.replaceChildren();
  if (!urls.length) sources.add(new Option('再生すると候補が表示されます', ''));
  for (const url of urls) {
    const { host, pathname } = new URL(url);
    sources.add(new Option(host + pathname, url));
  }
  if (urls.includes(selected)) sources.value = selected;
  updateStartButton();
}

document.querySelector('#connection').addEventListener('submit', async event => {
  event.preventDefault();
  const submittedKey = keyInput.value.trim();
  if (!/^[a-f0-9]{48}$/.test(submittedKey)) {
    connectionStatus.textContent = '保存サービスを起動した端末に表示された接続キーを入力してください。';
    return;
  }
  key = submittedKey;
  connected = false;
  updateStartButton();
  try {
    await chrome.storage.local.set({ connectionKey: key });
    await refresh();
    if (connected) settings.open = false;
  } catch (error) {
    connectionStatus.textContent = error.message;
  }
});

document.querySelector('#capture').addEventListener('submit', async event => {
  event.preventDefault();
  if (startButton.disabled) return;
  submitting = true;
  updateStartButton();
  try {
    await api('/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: sources.value, title: tab?.title }),
    });
    notice.textContent = 'ダウンロードを受け付けました。';
    await refresh();
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    submitting = false;
    updateStartButton();
  }
});

async function initialize() {
  const [{ connectionKey }, [activeTab]] = await Promise.all([
    chrome.storage.local.get('connectionKey'),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  key = connectionKey;
  keyInput.value = key ?? '';
  settings.open = !key;
  if (!key) connectionStatus.textContent = '保存サービスを起動した端末に表示された接続キーを入力してください。';
  tab = activeTab;
  const tabKey = `tab:${tab?.id}`;
  chrome.storage.session.onChanged.addListener(changes => {
    if (changes[tabKey]) updateSources(changes[tabKey].newValue ?? []);
  });
  const { [tabKey]: urls = [] } = await chrome.storage.session.get(tabKey);
  updateSources(urls);
  await refresh();
  if (!connected) settings.open = true;
  setInterval(refresh, 750);
}

initialize().catch(error => { connectionStatus.textContent = error.message; });
