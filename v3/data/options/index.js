/* checkbox prefs and their defaults; keep in sync with data/inject/isolated.js (tested) */
const PREFS = {
  'aggressive': true,
  'blur': true,
  'focus': true,
  'redirect': true,
  'visibility': true,
  'pointercapture': true,
  'fullscreen': false,
  'lifecycle': true,
  'wakelock': true,
  'pip': true,
  'timers': false,
  'clipboard': false,
  'network': false,
  'iframes': true,
  'mouseleave': true,
  'mouseout': true,
  'log': false,
  'badge': true,
  'reload': false
};
/* the protections a policy can turn off for a hostname (PREF_KEYS in data/inject/isolated.js) */
const POLICY_KEYS = [
  'blur', 'focus', 'redirect', 'mouseleave', 'mouseout', 'visibility',
  'pointercapture', 'fullscreen', 'aggressive', 'lifecycle', 'wakelock', 'pip', 'timers',
  'clipboard', 'network', 'iframes'
];

const $ = id => document.getElementById(id);
const toast = $('toast');
const hostsBox = $('hosts');
const policiesBox = $('policies');
const allSites = $('all-sites');

/* commas, spaces and new lines all separate hostnames */
const splitHosts = value => value.split(/[\s,]+/)
  .map(h => h.toLowerCase())
  .filter((h, i, l) => h && l.indexOf(h) === i);

const syncAllSites = () => {
  allSites.checked = splitHosts(hostsBox.value).includes('*');
};

allSites.addEventListener('change', () => {
  const list = splitHosts(hostsBox.value).filter(h => h !== '*');
  if (allSites.checked) {
    list.push('*');
  }
  hostsBox.value = list.join(', ');
});
hostsBox.addEventListener('input', syncAllSites);

const notify = (message, timeout = 1000) => {
  toast.textContent = message;
  clearTimeout(notify.id);
  notify.id = setTimeout(() => toast.textContent = '', timeout);
};

chrome.storage.local.get({
  ...PREFS,
  'policies': {},
  'hosts': []
}, prefs => {
  for (const key of Object.keys(PREFS)) {
    $(key).checked = prefs[key];
  }
  policiesBox.value = prefs.policies && Object.keys(prefs.policies).length ?
    JSON.stringify(prefs.policies, null, '  ') : '';
  hostsBox.value = prefs.hosts.join(', ');
  syncAllSites();

  if (typeof navigation === 'undefined') {
    $('redirect').checked = false;
    $('redirect').disabled = true;
    $('redirect-container').classList.add('disabled');
  }
});

/* returns the policies object, or throws with a message for the user */
const readPolicies = () => {
  const raw = policiesBox.value.trim();
  if (!raw) {
    return {};
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error('JSON must be a plain object');
  }
  for (const [host, keys] of Object.entries(parsed)) {
    if (!Array.isArray(keys) || !keys.every(k => POLICY_KEYS.includes(k))) {
      throw Error(`"${host}" must map to an array of: ${POLICY_KEYS.join(', ')}`);
    }
  }
  return parsed;
};

const validate = hosts => chrome.runtime.sendMessage({
  method: 'validate',
  hosts
});

$('save').addEventListener('click', async () => {
  const prefs = {};
  for (const key of Object.keys(PREFS)) {
    prefs[key] = $(key).checked;
  }

  try {
    prefs.policies = readPolicies();
  }
  catch (e) {
    console.error(e);
    return notify('Policies Error: ' + e.message, 5000);
  }
  policiesBox.value = Object.keys(prefs.policies).length ? JSON.stringify(prefs.policies, null, '  ') : '';

  const hosts = [];
  const rejected = [];
  for (const h of splitHosts(hostsBox.value)) {
    const msg = await validate([h]);
    if (msg) {
      console.info('Host is not valid', h, msg);
      rejected.push(h);
    }
    else {
      hosts.push(h);
    }
  }
  // test all
  const msg = await validate(hosts);
  if (msg) {
    return notify(msg, 5000);
  }
  prefs.hosts = hosts;
  hostsBox.value = hosts.join(', ');
  syncAllSites();
  await chrome.storage.local.set(prefs);
  if (rejected.length) {
    notify('Options saved; ignored invalid hostnames: ' + rejected.join(', '), 5000);
  }
  else {
    notify('Options saved');
  }
});

// reset
$('reset').addEventListener('click', e => {
  if (e.detail === 1) {
    notify('Double-click to reset!');
  }
  else {
    chrome.storage.local.clear(() => {
      chrome.runtime.reload();
      window.close();
    });
  }
});

// test
$('test').addEventListener('click', () => chrome.tabs.create({
  url: 'https://webbrowsertools.com/test-always-active/'
}));
