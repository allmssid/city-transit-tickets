// Wspólny kod paneli: administratora (admin.html) i klienta (my-tickets.html).
// Ładowany przed skryptem strony: <script src="js/common.js" defer></script>
// Wymaga na stronie elementów: #app (treść strony), #accessMessage, #alertBox.

// Ten sam adres API i klucz tokena co na ekranie logowania (index.html)
const API_BASE = window.location.port === '3000' ? '/api' : 'http://localhost:3000/api';
const TOKEN_KEY = 'mpk_jwt_token';

const STATUS_LABELS = { purchased: 'Kupiony', active: 'Aktywny', expired: 'Wygasły' };
const STATUS_BADGES = { purchased: '', active: 'green', expired: 'gray' };
const PAYMENT_LABELS = { blik: 'BLIK', card: 'Karta', transfer: 'Przelew' };

const $ = (id) => document.getElementById(id);

// Różnica między zegarem serwera a zegarem komputera (ms) — z nagłówka Date odpowiedzi.
// Dzięki niej licznik ważności biletu jest dokładny nawet przy źle ustawionym zegarze w komputerze.
let serverTimeOffset = 0;
const serverNow = () => Date.now() + serverTimeOffset;

// ---------------------------------------------------------------------------
// Komunikacja z API
// ---------------------------------------------------------------------------

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Nie udało się połączyć z serwerem API (sprawdź, czy działa npm run dev).');
  }

  const serverDate = Date.parse(res.headers.get('Date'));
  if (!Number.isNaN(serverDate)) serverTimeOffset = serverDate - Date.now();

  const data = await res.json().catch(() => ({}));

  if (res.status === 401) {
    // Token wygasł lub jest nieprawidłowy — wracamy do logowania
    localStorage.removeItem(TOKEN_KEY);
    showAccessMessage('Sesja wygasła. Zaloguj się ponownie.', true);
    throw new Error(data.error || 'Sesja wygasła.');
  }
  if (!res.ok) {
    throw new Error(data.error || `Błąd serwera (${res.status}).`);
  }
  return data;
}

// Sprawdza token przez GET /api/auth/me. Zwraca użytkownika albo null (i pokazuje komunikat).
async function requireLoggedInUser({ adminOnly = false } = {}) {
  if (!localStorage.getItem(TOKEN_KEY)) {
    showAccessMessage('Ta strona wymaga zalogowania.', true);
    return null;
  }
  try {
    const { user } = await api('/auth/me');
    if (adminOnly && user.role !== 'admin') {
      showAccessMessage('Ta strona jest dostępna tylko dla administratora.', true);
      return null;
    }
    $('accessMessage').classList.add('hidden');
    $('app').classList.remove('hidden');
    return user;
  } catch (err) {
    showAccessMessage(err.message, true);
    return null;
  }
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  window.location.href = 'index.html';
}

// ---------------------------------------------------------------------------
// Tworzenie elementów (tekst zawsze przez textContent — bez XSS) i formatowanie
// ---------------------------------------------------------------------------

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'number' ? String(child) : child);
  }
  return node;
}

const moneyFormat = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
const formatMoney = (grosze) => moneyFormat.format(grosze / 100);

function formatDuration(minutes) {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '1 dzień' : `${days} dni`;
  }
  if (minutes % 60 === 0) return `${minutes / 60} godz.`;
  return `${minutes} min`;
}

// API zwraca czas UTC w ISO ("2026-11-24T10:31:32Z"); obsługujemy też stary format SQLite bez strefy
function parseApiDate(value) {
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = parseApiDate(value);
  return date
    ? date.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
}

function badge(text, color = '') {
  return el('span', { className: `badge ${color}`.trim() }, text);
}

function emptyRow(colspan, text) {
  return el('tr', {}, el('td', { colspan, className: 'empty' }, text));
}

// ---------------------------------------------------------------------------
// Komunikaty
// ---------------------------------------------------------------------------

let alertTimer;
function showAlert(message, type = 'error') {
  const box = $('alertBox');
  box.textContent = message;
  box.className = `alert ${type}`;
  clearTimeout(alertTimer);
  if (type === 'success') alertTimer = setTimeout(clearAlert, 4000);
}

function clearAlert() {
  $('alertBox').className = 'alert';
  $('alertBox').textContent = '';
}

function showAccessMessage(message, withLoginLink = false) {
  $('app').classList.add('hidden');
  const box = $('accessMessage');
  box.replaceChildren(
    el('p', {}, message),
    withLoginLink ? el('p', {}, el('a', { href: 'index.html' }, 'Przejdź do logowania')) : null,
  );
  box.classList.remove('hidden');
}
