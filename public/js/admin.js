// Panel administratora — korzysta z /api/admin/* (tylko rola admin).
// Wspólne funkcje (api, el, formatowanie, komunikaty) są w js/common.js.
// Uwaga: sprawdzenie roli na froncie to tylko wygoda; dostęp naprawdę blokuje API (requireAdmin).

const SALES_PAGE_SIZE = 20;

const state = {
  ticketTypes: [],   // ostatnio pobrany cennik (do edycji)
  editingId: null,   // id edytowanego rodzaju biletu, null = nowy
  salesOffset: 0,
  salesTotal: 0,
};

// ---------------------------------------------------------------------------
// Zakładki
// ---------------------------------------------------------------------------

const TAB_LOADERS = {
  stats: loadStats,
  'ticket-types': loadTicketTypes,
  sales: loadSales,
};

function showTab(name) {
  clearAlert();
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${name}`;
  });
  // Dane pobierane przy każdym wejściu w zakładkę — zawsze aktualne
  TAB_LOADERS[name]().catch((err) => showAlert(err.message));
}

// ---------------------------------------------------------------------------
// Podsumowanie — GET /api/admin/stats
// ---------------------------------------------------------------------------

async function loadStats() {
  const stats = await api('/admin/stats');

  const tiles = [
    ['Sprzedane bilety', stats.ticketsSold],
    ['Przychód', formatMoney(stats.revenueGrosze)],
    ['Aktywne teraz', stats.ticketsByStatus.active],
    ['Zarejestrowani użytkownicy', stats.registeredUsers],
  ];
  $('statTiles').replaceChildren(
    ...tiles.map(([label, value]) =>
      el('div', { className: 'card tile' }, el('div', { className: 'tile-label' }, label), el('div', { className: 'tile-value' }, value)),
    ),
  );

  const maxRevenue = Math.max(0, ...stats.byTicketType.map((t) => t.revenueGrosze));
  const rows = stats.byTicketType.map((t) =>
    el('tr', {},
      el('td', {}, t.name, t.isReduced ? ' ' : null, t.isReduced ? badge('ulgowy', 'amber') : null),
      el('td', { className: 'num' }, t.ticketsSold),
      el('td', { className: 'num' }, formatMoney(t.revenueGrosze)),
      el('td', { className: 'bar-col' },
        el('div', { className: 'bar' }, el('span', { style: `width: ${maxRevenue ? (t.revenueGrosze / maxRevenue) * 100 : 0}%` }))),
    ),
  );
  $('statsByTypeBody').replaceChildren(...(rows.length ? rows : [emptyRow(4, 'Brak rodzajów biletów.')]));
}

// ---------------------------------------------------------------------------
// Cennik — GET/POST/PATCH /api/admin/ticket-types
// ---------------------------------------------------------------------------

async function loadTicketTypes() {
  const { ticketTypes } = await api('/admin/ticket-types');
  state.ticketTypes = ticketTypes;

  const rows = ticketTypes.map((t) =>
    el('tr', { className: t.isActive ? null : 'inactive' },
      el('td', {},
        el('div', {}, t.name, t.isReduced ? ' ' : null, t.isReduced ? badge('ulgowy', 'amber') : null),
        t.description ? el('div', { className: 'muted small' }, t.description) : null),
      el('td', {}, formatDuration(t.durationMinutes)),
      el('td', { className: 'num' }, formatMoney(t.priceGrosze)),
      el('td', { className: 'num' }, t.ticketsSold),
      el('td', {}, t.isActive ? badge('W sprzedaży', 'green') : badge('Wycofany', 'gray')),
      el('td', { className: 'actions' },
        el('button', { type: 'button', className: 'btn btn-ghost btn-sm', onClick: () => openTicketTypeDialog(t) }, 'Edytuj'),
        t.isActive
          ? el('button', { type: 'button', className: 'btn btn-danger btn-sm', onClick: () => setTicketTypeActive(t, false) }, 'Wycofaj')
          : el('button', { type: 'button', className: 'btn btn-ghost btn-sm', onClick: () => setTicketTypeActive(t, true) }, 'Przywróć')),
    ),
  );
  $('ticketTypesBody').replaceChildren(...(rows.length ? rows : [emptyRow(6, 'Brak rodzajów biletów.')]));
}

async function setTicketTypeActive(ticketType, isActive) {
  if (!isActive && !confirm(`Wycofać „${ticketType.name}” ze sprzedaży? Kupione bilety pozostaną ważne.`)) {
    return;
  }
  try {
    await api(`/admin/ticket-types/${ticketType.id}/status`, { method: 'PATCH', body: { isActive } });
    showAlert(isActive ? `„${ticketType.name}” wrócił do sprzedaży.` : `„${ticketType.name}” wycofano ze sprzedaży.`, 'success');
    await loadTicketTypes();
  } catch (err) {
    showAlert(err.message);
  }
}

// Czas ważności w formularzu: największa jednostka, która dzieli się bez reszty
function splitDuration(minutes) {
  if (minutes % 1440 === 0) return { value: minutes / 1440, unit: 1440 };
  if (minutes % 60 === 0) return { value: minutes / 60, unit: 60 };
  return { value: minutes, unit: 1 };
}

// "4,80" / "4.8" / "12" -> grosze (liczba całkowita); null gdy format niepoprawny
function parsePriceToGrosze(text) {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

function showFormError(message) {
  $('formError').textContent = message;
  $('formError').className = message ? 'alert error' : 'alert';
}

function openTicketTypeDialog(ticketType = null) {
  state.editingId = ticketType ? ticketType.id : null;
  $('dialogTitle').textContent = ticketType ? `Edycja: ${ticketType.name}` : 'Nowy rodzaj biletu';
  showFormError('');

  const duration = ticketType ? splitDuration(ticketType.durationMinutes) : { value: '', unit: 1 };
  $('ttName').value = ticketType ? ticketType.name : '';
  $('ttDescription').value = ticketType?.description ?? '';
  $('ttPrice').value = ticketType ? (ticketType.priceGrosze / 100).toFixed(2).replace('.', ',') : '';
  $('ttDuration').value = duration.value;
  $('ttDurationUnit').value = String(duration.unit);
  $('ttReduced').checked = ticketType ? ticketType.isReduced : false;

  $('ticketTypeDialog').showModal();
  $('ttName').focus();
}

async function saveTicketType(event) {
  event.preventDefault();
  showFormError('');

  const name = $('ttName').value.trim();
  const priceGrosze = parsePriceToGrosze($('ttPrice').value);
  const durationValue = Number($('ttDuration').value);
  const durationMinutes = durationValue * Number($('ttDurationUnit').value);

  // Walidacja po stronie przeglądarki — dla wygody; API sprawdza to samo
  if (!name) return showFormError('Podaj nazwę biletu.');
  if (priceGrosze === null) return showFormError('Podaj cenę w złotych, np. 4,80.');
  if (!Number.isInteger(durationValue) || durationValue <= 0) return showFormError('Czas ważności musi być dodatnią liczbą całkowitą.');

  const body = {
    name,
    description: $('ttDescription').value.trim() || null,
    priceGrosze,
    durationMinutes,
    isReduced: $('ttReduced').checked,
  };

  const button = $('saveTicketTypeBtn');
  button.disabled = true;
  try {
    if (state.editingId === null) {
      await api('/admin/ticket-types', { method: 'POST', body });
      showAlert(`Dodano „${name}”.`, 'success');
    } else {
      await api(`/admin/ticket-types/${state.editingId}`, { method: 'PATCH', body });
      showAlert(`Zapisano zmiany w „${name}”.`, 'success');
    }
    $('ticketTypeDialog').close();
    await loadTicketTypes();
  } catch (err) {
    showFormError(err.message);
  } finally {
    button.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Sprzedaż — GET /api/admin/tickets
// ---------------------------------------------------------------------------

async function loadSales() {
  const params = new URLSearchParams({ limit: SALES_PAGE_SIZE, offset: state.salesOffset });
  const status = $('salesStatusFilter').value;
  if (status) params.set('status', status);

  const { tickets, total } = await api(`/admin/tickets?${params}`);
  state.salesTotal = total;

  const rows = tickets.map((t) => {
    const fullName = [t.user.firstName, t.user.lastName].filter(Boolean).join(' ');
    return el('tr', {},
      el('td', {}, formatDate(t.purchasedAt)),
      el('td', {}, el('div', {}, t.user.email), fullName ? el('div', { className: 'muted small' }, fullName) : null),
      el('td', {}, t.ticketType.name),
      el('td', { className: 'num' }, formatMoney(t.pricePaidGrosze)),
      el('td', {}, t.payment ? PAYMENT_LABELS[t.payment.method] ?? t.payment.method : '—'),
      el('td', {}, badge(STATUS_LABELS[t.status] ?? t.status, STATUS_BADGES[t.status])),
      el('td', {}, formatDate(t.expiresAt)),
    );
  });
  $('salesBody').replaceChildren(...(rows.length ? rows : [emptyRow(7, 'Brak biletów dla wybranego filtra.')]));

  const from = total === 0 ? 0 : state.salesOffset + 1;
  const to = Math.min(state.salesOffset + SALES_PAGE_SIZE, total);
  $('pageInfo').textContent = `${from}–${to} z ${total}`;
  $('prevPageBtn').disabled = state.salesOffset === 0;
  $('nextPageBtn').disabled = state.salesOffset + SALES_PAGE_SIZE >= total;
}

function changeSalesPage(direction) {
  state.salesOffset = Math.max(0, state.salesOffset + direction * SALES_PAGE_SIZE);
  loadSales().catch((err) => showAlert(err.message));
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function init() {
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
  $('addTicketTypeBtn').addEventListener('click', () => openTicketTypeDialog());
  $('ticketTypeForm').addEventListener('submit', saveTicketType);
  $('cancelDialogBtn').addEventListener('click', () => $('ticketTypeDialog').close());
  $('salesStatusFilter').addEventListener('change', () => {
    state.salesOffset = 0;
    loadSales().catch((err) => showAlert(err.message));
  });
  $('prevPageBtn').addEventListener('click', () => changeSalesPage(-1));
  $('nextPageBtn').addEventListener('click', () => changeSalesPage(1));
  $('logoutBtn').addEventListener('click', logout);

  const user = await requireLoggedInUser({ adminOnly: true });
  if (!user) return;
  $('adminEmail').textContent = user.email;
  showTab('stats');
}

init();
