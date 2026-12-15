// Moje bilety — panel klienta: aktywne bilety z licznikiem, aktywacja, historia.
// Korzysta z: GET /api/tickets/me, GET /api/tickets/me?status=..., POST /api/tickets/:id/activate
// Wspólne funkcje (api, el, formatowanie, komunikaty) są w js/common.js.

const ENDING_SOON_MS = 5 * 60 * 1000; // ostatnie 5 minut ważności — licznik na pomarańczowo

const state = {
  historyStatus: '',       // aktywna zakładka historii ('' = wszystkie)
  ticketToActivate: null,  // bilet wybrany w oknie potwierdzenia
  refreshScheduled: false, // odświeżenie po wygaśnięciu biletu (żeby nie wołać API co sekundę)
};

// ---------------------------------------------------------------------------
// Licznik pozostałego czasu
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');

// 754000 ms -> "12:34", 4 h -> "04:00:00", 3 dni -> "3 dni 04:12:10"
function formatRemaining(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const clock = hours > 0 || days > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
  if (days === 0) return clock;
  return `${days} ${days === 1 ? 'dzień' : 'dni'} ${clock}`;
}

// Wywoływane co sekundę: aktualizuje liczniki i paski postępu wszystkich aktywnych biletów
function tick() {
  const now = serverNow();
  document.querySelectorAll('[data-expires]').forEach((card) => {
    const expires = Number(card.dataset.expires);
    const activated = Number(card.dataset.activated);
    const remaining = expires - now;
    const counter = card.querySelector('.countdown');
    const bar = card.querySelector('.bar');

    if (remaining <= 0) {
      counter.textContent = 'Wygasł';
      counter.className = 'countdown done';
      bar.firstChild.style.width = '0%';
      scheduleRefresh();
      return;
    }

    counter.textContent = formatRemaining(remaining);
    const ending = remaining <= ENDING_SOON_MS;
    counter.className = ending ? 'countdown ending' : 'countdown';
    bar.className = ending ? 'bar bar-amber' : 'bar bar-green';
    bar.firstChild.style.width = `${Math.min(100, (remaining / (expires - activated)) * 100)}%`;
  });
}

// Po wygaśnięciu biletu pobieramy listę ponownie — serwer zmieni jego status na 'expired'
function scheduleRefresh() {
  if (state.refreshScheduled) return;
  state.refreshScheduled = true;
  setTimeout(() => {
    state.refreshScheduled = false;
    refresh().catch((err) => showAlert(err.message));
  }, 1500);
}

// ---------------------------------------------------------------------------
// Karty biletów
// ---------------------------------------------------------------------------

function ticketBadges(ticket) {
  return el('div', { className: 'ticket-badges' },
    ticket.ticketType.isReduced ? badge('ulgowy', 'amber') : null,
    badge(STATUS_LABELS[ticket.status], STATUS_BADGES[ticket.status]));
}

function activeTicketCard(ticket) {
  const activated = parseApiDate(ticket.activatedAt).getTime();
  const expires = parseApiDate(ticket.expiresAt).getTime();

  return el('div', { className: 'card ticket-card is-active', 'data-expires': expires, 'data-activated': activated },
    el('div', { className: 'ticket-head' }, el('div', { className: 'ticket-name' }, ticket.ticketType.name), ticketBadges(ticket)),
    el('div', { className: 'countdown' }, formatRemaining(expires - serverNow())),
    el('div', { className: 'countdown-label' }, 'pozostało'),
    el('div', { className: 'bar bar-green' }, el('span', {})),
    el('div', { className: 'ticket-meta' }, `Ważny do ${formatDate(ticket.expiresAt)}`),
    el('div', { className: 'ticket-meta' }, `Bilet nr ${ticket.id} · aktywowany ${formatDate(ticket.activatedAt)}`),
  );
}

function purchasedTicketCard(ticket) {
  return el('div', { className: 'card ticket-card' },
    el('div', { className: 'ticket-head' }, el('div', { className: 'ticket-name' }, ticket.ticketType.name), ticketBadges(ticket)),
    el('div', { className: 'ticket-meta' }, `Ważność po aktywacji: ${formatDuration(ticket.ticketType.durationMinutes)}`),
    el('div', { className: 'ticket-meta' }, `Kupiony ${formatDate(ticket.purchasedAt)} · ${formatMoney(ticket.pricePaidGrosze)}`),
    el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openActivateDialog(ticket) }, 'Aktywuj'),
  );
}

function emptyState(...content) {
  return el('div', { className: 'card empty-state' }, ...content);
}

function renderCards(tickets) {
  const active = tickets.filter((t) => t.status === 'active');
  const purchased = tickets.filter((t) => t.status === 'purchased');

  $('activeTickets').replaceChildren(
    ...(active.length ? active.map(activeTicketCard) : [emptyState('Nie masz teraz aktywnego biletu.')]),
  );
  $('purchasedTickets').replaceChildren(
    ...(purchased.length
      ? purchased.map(purchasedTicketCard)
      : [emptyState('Brak biletów do aktywacji. ', el('a', { href: 'index.html' }, 'Kup bilet'))]),
  );
  tick();
}

// ---------------------------------------------------------------------------
// Historia
// ---------------------------------------------------------------------------

async function loadHistory() {
  const query = state.historyStatus ? `?status=${state.historyStatus}` : '';
  const { tickets } = await api(`/tickets/me${query}`);

  const rows = tickets.map((t) =>
    el('tr', {},
      el('td', {}, formatDate(t.purchasedAt)),
      el('td', {}, t.ticketType.name),
      el('td', { className: 'num' }, formatMoney(t.pricePaidGrosze)),
      el('td', {}, badge(STATUS_LABELS[t.status], STATUS_BADGES[t.status])),
      el('td', {}, formatDate(t.activatedAt)),
      el('td', {}, formatDate(t.expiresAt)),
    ),
  );
  $('historyBody').replaceChildren(...(rows.length ? rows : [emptyRow(6, 'Brak biletów w tej kategorii.')]));
}

function showHistoryTab(status) {
  state.historyStatus = status;
  document.querySelectorAll('[data-status]').forEach((btn) => {
    const active = btn.dataset.status === status;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  loadHistory().catch((err) => showAlert(err.message));
}

// Pobiera bilety i odświeża karty oraz historię
async function refresh() {
  const { tickets } = await api('/tickets/me');
  renderCards(tickets);
  await loadHistory();
}

// ---------------------------------------------------------------------------
// Aktywacja
// ---------------------------------------------------------------------------

function openActivateDialog(ticket) {
  state.ticketToActivate = ticket;
  const minutes = ticket.ticketType.durationMinutes;
  const expectedEnd = new Date(serverNow() + minutes * 60 * 1000).toISOString();

  $('activateTitle').textContent = `Aktywować „${ticket.ticketType.name}”?`;
  $('activateText').textContent =
    `Bilet zacznie obowiązywać od razu i będzie ważny przez ${formatDuration(minutes)}, ` +
    `czyli do ok. ${formatDate(expectedEnd)}. Aktywacji nie można cofnąć.`;
  $('activateDialog').showModal();
}

async function confirmActivate(event) {
  event.preventDefault();
  const ticket = state.ticketToActivate;
  const button = $('confirmActivateBtn');
  button.disabled = true;

  try {
    const { ticket: activated } = await api(`/tickets/${ticket.id}/activate`, { method: 'POST' });
    $('activateDialog').close();
    showAlert(`Bilet aktywowany — ważny do ${formatDate(activated.expiresAt)}.`, 'success');
  } catch (err) {
    $('activateDialog').close();
    showAlert(err.message);
  } finally {
    button.disabled = false;
    await refresh().catch((err) => showAlert(err.message));
  }
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function init() {
  document.querySelectorAll('[data-status]').forEach((btn) =>
    btn.addEventListener('click', () => showHistoryTab(btn.dataset.status)));
  $('activateForm').addEventListener('submit', confirmActivate);
  $('cancelActivateBtn').addEventListener('click', () => $('activateDialog').close());
  $('logoutBtn').addEventListener('click', logout);

  const user = await requireLoggedInUser();
  if (!user) return;

  $('userEmail').textContent = user.email;
  $('adminLink').classList.toggle('hidden', user.role !== 'admin');

  try {
    await refresh();
  } catch (err) {
    showAlert(err.message);
  }
  setInterval(tick, 1000);
}

init();
