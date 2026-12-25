// ---- config ---------------------------------------------------------
const API = 'https://api.buildskil.com/api'; 
//const API = 'http://localhost:5000/api';              // change for production
const getToken = () => localStorage.getItem("cb_token"); // use the key your login page saves

// true  = "Pay with UPI" shows only UPI apps and "Pay with QR code" shows only the QR code (use in LIVE mode).
// false = both buttons open the normal Razorpay checkout with every method enabled on your account.
// In TEST mode (key starts with rzp_test_) the filter is skipped automatically, because UPI apps and QR
// work only in live mode and would give "No appropriate payment method found".
const RESTRICT_METHODS = true;

// UPI apps shown by the "Pay with UPI" button (Razorpay shortcodes). Add more, e.g. 'bhim', 'cred', 'amazonpay'.
const UPI_APPS = ['google_pay', 'phonepe', 'paytm'];

function checkoutFilter(mode) {
  if (!RESTRICT_METHODS) return {};
  const qr = mode === 'qr';
  return { config: { display: {
    blocks: { upi: { name: qr ? 'Scan QR code' : 'Pay with UPI app', instruments: [{ method: 'upi', flows: [qr ? 'qr' : 'intent'], ...(qr ? {} : { apps: UPI_APPS }) }] } },
    sequence: ['block.upi'],
    preferences: { show_default_blocks: false },
  } } };
}

// ---- helpers --------------------------------------------------------
const $ = (s, r = document) => r.querySelector(s);

function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  });
  children.forEach(c => c && n.append(c));
  return n;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { code: data.code, status: res.status });
  return data;
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
}

const fmtDate = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const rupees = n => '\u20B9' + n.toLocaleString('en-IN');

function deviceId() {
  let id = localStorage.getItem('deviceId');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    localStorage.setItem('deviceId', id);
  }
  return id;
}

// ---- state ----------------------------------------------------------
let plans = [];
let me = null;
let selected = null;
let terms = null;

// ---- render ---------------------------------------------------------
function renderMeters() {
  const set = (id, used, limit) => {
    const m = $(id);
    m.querySelector('b').textContent = `${used} of ${limit}`;
    m.querySelector('i').style.width = Math.min(100, (used / limit) * 100) + '%';
    m.classList.toggle('full', used >= limit);
  };
  set('#m-calls',   me.usage.callsToday, me.limits.callsPerDay);
  set('#m-tables',  me.usage.tables,     me.limits.tables);
  set('#m-devices', me.usage.devices,    me.limits.devices);

  const md = $('#m-days');
  if (me.membership) {
    const { daysLeft, totalDays } = me.membership;
    md.hidden = false;
    md.querySelector('b').textContent = `${daysLeft}/${totalDays}`;
    md.querySelector('i').style.width = Math.min(100, (daysLeft / totalDays) * 100) + '%';
    md.classList.toggle('low', daysLeft <= 3);   // turns red in the last 3 days
  } else {
    md.hidden = true;
  }

  $('#manage').hidden = !me.membership;   // cancel button only for paid plans

  const line = $('#current-line');
  line.textContent = '';
  line.append('You are on the ', el('strong', { text: me.label }), ' plan');
  line.append(me.expiresAt ? `, active until ${fmtDate(me.expiresAt)}.` : '.');
}

function renderPlans() {
  const wrap = $('#plans');
  wrap.querySelectorAll('.row:not(.head)').forEach(r => r.remove());

  plans.forEach(p => {
    const isFree = p.price === 0;
    const isCurrent = me && me.plan === p.key;

    const input = el('input', { type: 'radio', name: 'plan', value: p.key });
    if (isFree) input.disabled = true;
    input.addEventListener('change', () => select(p.key));

    const name = el('span', { class: 'plan-name', text: p.label });
    if (isCurrent) name.append(el('span', { class: 'tag', text: 'Current' }));

    const price = isFree
      ? el('span', { class: 'price', text: 'Free' })
      : el('span', { class: 'price', 'data-label': 'Price' },
          el('b', { text: rupees(p.price) }), el('small', { text: `for ${p.days} days` }));

    const row = el('label', { class: 'row' + (isFree ? ' disabled' : ''), 'data-key': p.key },
      input, name,
      el('span', { 'data-label': 'Calls a day', text: p.callsPerDay }),
      el('span', { 'data-label': 'Tables', text: p.tables }),
      el('span', { 'data-label': 'Devices', text: p.devices }),
      price
    );
    wrap.append(row);
  });

  if (selected) markSelected();
}

function markSelected() {
  document.querySelectorAll('#plans label.row').forEach(r =>
    r.classList.toggle('selected', r.dataset.key === selected));
}

function select(key) {
  selected = key;
  markSelected();
  const p = plans.find(x => x.key === key);
  const renew = me && me.plan === key;
  $('#pay-summary').replaceChildren(
    el('strong', { text: `${p.label} - ${rupees(p.price)}` }),
    ` for ${p.days} days`
  );
  if (renew) $('#pay-summary').append(' (renewal)');
  document.querySelectorAll('.pay-btn').forEach(b => { b.disabled = false; });
}

async function renderDevices() {
  const list = $('#devices');
  const items = await api('/devices');
  list.replaceChildren();
  if (!items.length) { list.append(el('li', {}, el('span', { class: 'empty', text: 'No devices yet.' }))); return; }

  const mine = deviceId();
  items.forEach(d => {
    const meta = el('div', { class: 'meta' },
      el('span', { text: d.name || 'Unnamed device' }),
      el('small', { text: (d.deviceId === mine ? 'This device - ' : '') + 'last used ' + fmtDate(d.lastSeen) })
    );
    const btn = el('button', { class: 'link-btn', text: 'Remove', onclick: () => removeDevice(d._id) });
    list.append(el('li', {}, meta, d.deviceId === mine ? null : btn));
  });
}

// ---- actions --------------------------------------------------------
async function removeDevice(id) {
  try {
    await api('/devices/' + id, { method: 'DELETE' });
    toast('Device removed.');
    await refresh();
  } catch (e) { toast(e.message, true); }
}

// ---- terms & conditions ----
function renderTerms() {
  $('#terms-meta').textContent = `Version ${terms.version}, last updated ${terms.lastUpdated}`;
  const list = $('#terms-list');
  list.replaceChildren();
  terms.items.forEach(t => list.append(el('li', {}, el('strong', { text: t.title }), el('p', { text: t.text }))));
}

function showTermsError(on) {
  $('#terms-error').hidden = !on;
  $('#terms-check').setAttribute('aria-invalid', on ? 'true' : 'false');
}

async function loadTerms() {
  terms = await fetch(API + '/subscription/terms').then(r => r.json());
  renderTerms();
}

async function cancelMembership() {
  const left = me && me.membership ? me.membership.daysLeft : 0;
  const ok = confirm(`Cancel your ${me.label} membership?\n\nYou will lose the ${left} days left and move to the Free plan right away. This does not refund your payment.`);
  if (!ok) return;
  try {
    await api('/subscription/cancel', { method: 'POST' });
    selected = null;
    $('#pay-summary').textContent = 'Select a plan to continue';
    document.querySelectorAll('.pay-btn').forEach(b => { b.disabled = true; });
    await refresh();
    toast('Membership cancelled. You are on the Free plan.');
  } catch (e) { toast(e.message, true); }
}

async function refresh() {
  me = await api('/subscription/me');
  renderMeters();
  renderPlans();
  await renderDevices();
}

async function waitForActivation(planKey) {
  // The webhook can land a moment after checkout closes
  for (let i = 0; i < 10; i++) {
    await refresh();
    if (me.plan === planKey) return true;
    await new Promise(r => setTimeout(r, 2000));
  }
  return false;
}

async function pay(mode) {            // mode: 'upi' (UPI app) or 'qr' (QR code)
  if (!selected) { toast('Please select a plan first.', true); return; }
  if (!terms) { toast('Terms could not be loaded. Refresh the page and try again.', true); return; }
  const agree = $('#terms-check');
  if (!agree.checked) { showTermsError(true); agree.focus(); return; }   // must accept before paying
  const btns = document.querySelectorAll('.pay-btn');
  const setBusy = busy => btns.forEach(b => { b.disabled = busy; });
  setBusy(true);

  try {
    const order = await api('/payments/create-order', { method: 'POST', body: { plan: selected, acceptTerms: true, termsVersion: terms.version } });
    const planKey = selected;
    const testMode = String(order.keyId).startsWith('rzp_test_');
    if (testMode && RESTRICT_METHODS) toast('Test mode: UPI apps and QR appear only in live mode, so all test methods are shown.');

    const rzp = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: 'Site Toolkit',
      description: `${order.planLabel} membership`,
      theme: { color: '#1D2730' },
      ...(testMode ? {} : checkoutFilter(mode)),
      handler: async (resp) => {
        try {
          await api('/payments/verify', { method: 'POST', body: resp });
          await refresh();
          toast('Payment received. Your plan is active.');
          $('#terms-check').checked = false;   // ask again for the next purchase
        } catch {
          toast('Payment received. Activating your plan...');
          const ok = await waitForActivation(planKey);
          if (!ok) toast('Your payment is confirmed but the plan is still updating. Check again in a minute.', true);
        }
        setBusy(false);
      },
      modal: { ondismiss: () => { setBusy(false); } },
    });

    rzp.on('payment.failed', r => {
      toast(r.error && r.error.description ? r.error.description : 'Payment failed. Try again.', true);
      setBusy(false);
    });
    rzp.open();
  } catch (e) {
    if (e.code === 'TERMS_OUTDATED') { await loadTerms(); $('#terms-check').checked = false; }
    toast(e.message, true);
    setBusy(false);
  }
}

// ---- start ----------------------------------------------------------
async function init() {
  if (!getToken()) { location.href = 'login.html'; return; }  // your login page

  $('#pay-upi').addEventListener('click', () => pay('upi'));
  $('#cancel-btn').addEventListener('click', cancelMembership);

  const dlg = $('#terms-dialog');
  $('#terms-open').addEventListener('click', () => { if (terms) dlg.showModal(); });
  $('#terms-close').addEventListener('click', () => dlg.close());
  $('#terms-agree').addEventListener('click', () => { $('#terms-check').checked = true; showTermsError(false); dlg.close(); });
  $('#terms-check').addEventListener('change', e => { if (e.target.checked) showTermsError(false); });
  $('#pay-qr').addEventListener('click', () => pay('qr'));

  try {
    await api('/devices/register', {
      method: 'POST',
      body: { deviceId: deviceId(), name: `${navigator.platform || 'Browser'} browser` },
    });
  } catch (e) {
    if (e.code === 'DEVICE_LIMIT') toast(e.message, true); // user can free a slot below
  }

  try {
    plans = await fetch(API + '/subscription/plans').then(r => r.json());
    await loadTerms();
    await refresh();
  } catch (e) {
    toast('Could not load your membership. Check your connection.', true);
  }
}

init();
