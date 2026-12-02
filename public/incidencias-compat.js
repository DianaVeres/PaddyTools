(function () {
  const originalApi = api;
  const text = (value) => String(value ?? '');
  const asLegacy = (row) => ({
    record_id: row.id,
    order_number: row.orderNumber,
    ticket_number: row.sourceType === 'tienda' ? row.ticketNumber || row.orderNumber : '',
    source_type: row.sourceType || 'order',
    customer_name: row.customerName,
    customer_email: row.customerEmail,
    customer_phone: row.customerPhone,
    incident_text: [
      row.incidentText,
      row.observations ? 'OBSERVACIONES:\n' + row.observations : '',
    ].filter(Boolean).join('\n\n'),
    incident_date: text(row.incidentDate).slice(0, 10),
    solved: row.solved ? 1 : 0,
    store_pickup: row.storePickup ? 1 : 0,
    shipping_required: row.shippingRequired ? 1 : 0,
    shipment_items: row.shipmentItems || [],
    shipment_school: row.shipmentSchool || '',
    shipment_notes: row.shipmentNotes || '',
    sent: row.sent ? 1 : 0,
    solved_at: row.solvedAt,
    updated_at: row.updatedAt,
    pickup_school: row.pickupSchool ? 1 : 0,
    pickup_school_name: row.pickupSchoolName,
    pickup_details: row.pickupDetails,
    pickup_received: row.pickupReceived ? 1 : 0,
    pickup_received_at: row.pickupReceivedAt,
    incident_school_name: row.school,
    amount: row.amount || '',
    order_total: row.amount || '',
    shipping_address: row.shippingAddress || '',
    ticket_file_id: row.ticketFileId || '',
    is_recurrence: row.isRecurrence ? 1 : 0,
    recurrence_count: row.recurrenceCount || 0,
    products_json: JSON.stringify(row.products || []),
    images: row.images || [],
    audit_log_json: JSON.stringify(row.auditLog || []),
  });

  const request = async (url, options) => {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Ha ocurrido un error');
    return data;
  };

  // Incidencias nuestras contiene el formulario interno. La interfaz lo
  // muestra únicamente a los dos usuarios autorizados; la API vuelve a
  // comprobar el permiso al guardar para que no pueda eludirse desde fuera.
  const ownAccessButton = document.getElementById('ownBtn');
  if (ownAccessButton) ownAccessButton.hidden = true;
  request('/api/auth/session')
    .then(({ user }) => {
      const identity = `${user?.email || ''} ${user?.displayName || ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9@. ]/g, '');
      const allowed =
        identity.includes('rociosaez') || identity.includes('administracion');
      if (allowed && ownAccessButton) ownAccessButton.hidden = false;
      else ownAccessButton?.remove();
    })
    .catch(() => ownAccessButton?.remove());

  api = async function (url, options) {
    const parsed = new URL(url, location.origin);
    if (parsed.pathname === '/api/order') {
      const entered = text(parsed.searchParams.get('number')).replace(/^#/, '');
      const supplied = entered.replace(/^I(?=(?:R|PA))/i, '');
      if (/^R/i.test(supplied)) {
        const monday = await request('/api/monday?number=' + encodeURIComponent(supplied));
        const rows = monday.records || [];
        if (!rows.length) throw new Error('No se encontró la reserva ' + supplied + ' en Monday.');
        const first = rows[0];
        const incidentResult = await request('/api/incidents?number=' + encodeURIComponent('I' + supplied));
        const incident = incidentResult.found ? asLegacy(incidentResult.incident) : {};
        return {
          order_number: first.reference || supplied,
          customer_name: first.customer || '',
          customer_email: first.customerEmail || '',
          customer_phone: first.phone || '',
          order_date: text(first.date).slice(0, 10).split('-').reverse().join('/'),
          order_status: first.status || 'Reserva Monday',
          order_total: '',
          shipping_address: [first.school, first.observations].filter(Boolean).join('\n'),
          incident_school_name: first.school || '',
          products_json: rows.map((row) => ({
            name: row.articleDescription || row.article || 'Artículo sin descripción',
            sku: row.code || '',
            quantity: row.units || 1,
            variation: row.size ? 'Talla: ' + row.size : '',
            unit_price: '',
            line_total: '',
            currency: '',
          })),
          ...incident,
        };
      }
      const order = await request('/api/search?number=' + encodeURIComponent(supplied));
      const incidentResult = await request('/api/incidents?number=' + encodeURIComponent('I' + supplied));
      const incident = incidentResult.found ? asLegacy(incidentResult.incident) : {};
      return {
        order_number: order.number,
        customer_name: order.customer?.name || '',
        customer_email: order.customer?.email || '',
        customer_phone: order.customer?.phone || '',
        order_date: text(order.dateCreated).slice(0, 10).split('-').reverse().join('/'),
        order_status: order.statusLabel || order.status || '',
        order_total: order.total || '',
        shipping_address: order.customer?.address || '',
        products_json: (order.items || []).map((item) => ({
          name: item.name,
          sku: item.sku,
          quantity: item.quantity,
          variation: item.size,
          unit_price: '',
          line_total: item.total,
          currency: '',
        })),
        ...incident,
      };
    }
    if (parsed.pathname === '/api/incidents') {
      const data = await request('/api/incidents?scope=all');
      const query = text(parsed.searchParams.get('q')).trim().toLowerCase();
      return (data.rows || []).map(asLegacy).filter((row) => !query || [row.order_number, row.customer_name, row.incident_text].some((value) => text(value).toLowerCase().includes(query)));
    }
    if (parsed.pathname === '/api/store-incident') {
      const ticket = text(parsed.searchParams.get('ticket')).trim().replace(/^#/, '');
      const data = await request('/api/incidents?number=' + encodeURIComponent(ticket));
      if (!data.found || data.incident?.sourceType !== 'tienda') {
        throw new Error('No se encontró la incidencia de tienda ' + ticket + '.');
      }
      return asLegacy(data.incident);
    }
    if (parsed.pathname === '/api/incident-record') {
      const reference = text(parsed.searchParams.get('number')).trim().replace(/^#/, '');
      const data = await request('/api/incidents?number=' + encodeURIComponent(reference));
      if (!data.found) throw new Error('No se encontró la incidencia ' + reference + '.');
      return asLegacy(data.incident);
    }
    if (parsed.pathname === '/api/pickups') {
      const data = await request('/api/incidents?scope=pickups');
      return (data.rows || []).map(asLegacy);
    }
    if (parsed.pathname === '/api/save' || parsed.pathname === '/api/store-save') {
      const body = JSON.parse(options?.body || '{}');
      const record = body.record || body;
      if (parsed.pathname === '/api/store-save') {
        record.order_number = record.order_number || record.ticket_number;
        record.ticket_number = record.ticket_number || record.order_number;
        record.source_type = 'tienda';
      }
      const data = await request('/api/incidents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(record),
      });
      return data.row;
    }
    if (parsed.pathname === '/api/solved' || parsed.pathname === '/api/pickup-received' || parsed.pathname === '/api/sent') {
      const body = JSON.parse(options?.body || '{}');
      const data = await request('/api/incidents', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          orderNumber: body.order_number,
          ...(parsed.pathname === '/api/solved' ? { solved: Boolean(body.solved) } : {}),
          ...(parsed.pathname === '/api/pickup-received' ? { received: Boolean(body.received) } : {}),
          ...(parsed.pathname === '/api/sent' ? { sent: Boolean(body.sent) } : {}),
        }),
      });
      return asLegacy(data.incident);
    }
    if (parsed.pathname === '/api/store-incidents') {
      const data = await request('/api/incidents?scope=all');
      return (data.rows || []).map(asLegacy).filter((row) => row.source_type === 'tienda');
    }
    if (parsed.pathname === '/api/metrics') {
      const data = await request('/api/incidents?scope=all');
      const rows = data.rows || [];
      const grouped = (key) => Object.entries(rows.reduce((acc, row) => {
        const label = key(row) || 'Sin indicar';
        acc[label] = (acc[label] || 0) + 1;
        return acc;
      }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
      return {
        total: rows.length,
        pending: rows.filter((row) => !row.solved).length,
        solved: rows.filter((row) => row.solved).length,
        recurrent_total: rows.filter((row) => row.recurrenceCount > 0).length,
        pickup: rows.filter((row) => row.pickupSchool).length,
        affected_amount: 0,
        average_resolution_days: 0,
        schools: grouped((row) => row.school || row.pickupSchoolName),
        products: grouped((row) => row.products?.[0]?.name),
        months: grouped((row) => text(row.incidentDate).slice(0, 7)),
        years: grouped((row) => text(row.incidentDate).slice(0, 4)),
        recurrent: rows.filter((row) => row.recurrenceCount > 0).map((row) => ({
          order_number: row.orderNumber,
          customer_name: row.customerName,
          school: row.school,
          recurrence_count: row.recurrenceCount,
          last_date: text(row.incidentDate).slice(0, 10),
        })),
      };
    }
    return originalApi(url, options);
  };

  function printableProducts(record) {
    try {
      const products = typeof record.products_json === 'string'
        ? JSON.parse(record.products_json || '[]')
        : record.products_json || [];
      return products.map((item) => `<tr><td>${esc(item.name || '')}</td><td>${esc(item.sku || '')}</td><td>${esc(item.variation || item.size || '')}</td><td>${esc(item.quantity || item.units || '')}</td></tr>`).join('');
    } catch {
      return '';
    }
  }

  function printableImages(record) {
    if (!record.record_id || !Array.isArray(record.images) || !record.images.length) return '';
    const images = record.images.map((image) => {
      const source = image.print_source || `/api/incidents/images?incidentId=${encodeURIComponent(record.record_id)}&key=${encodeURIComponent(image.key)}`;
      return `<figure><img src="${source}" alt="${esc(image.name || 'Imagen de la incidencia')}"><figcaption>${esc(image.name || 'Imagen')}</figcaption></figure>`;
    }).join('');
    return `<section class="print-images"><h2>Imágenes de la incidencia</h2><div>${images}</div></section>`;
  }

  async function preparePrintableRecord(record) {
    if (!record?.record_id || !Array.isArray(record.images) || !record.images.length) return record;
    const objectUrls = [];
    const images = await Promise.all(record.images.map(async (image) => {
      const source = `/api/incidents/images?incidentId=${encodeURIComponent(record.record_id)}&key=${encodeURIComponent(image.key)}`;
      const response = await fetch(source, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error(`No se pudo cargar la imagen ${image.name || ''} para imprimir.`);
      const printSource = URL.createObjectURL(await response.blob());
      objectUrls.push(printSource);
      return { ...image, print_source: printSource };
    }));
    return { ...record, images, print_object_urls: objectUrls };
  }

  function renderPrintWindow(target, record, label) {
    if (!target) {
      alert('El navegador ha bloqueado la ventana de impresión. Permite las ventanas emergentes para esta página.');
      return;
    }
    const reference = record.order_number || record.ticket_number || '';
    const products = printableProducts(record);
    const images = printableImages(record);
    const pickup = record.pickup_school
      ? `<section><h2>Recogida en colegio</h2><p><b>Colegio:</b> ${esc(record.pickup_school_name || '')}</p><p>${esc(record.pickup_details || '').replace(/\n/g, '<br>')}</p></section>`
      : '';
    const content = label
      ? `<main class="label"><h1>INCIDENCIA ${esc(reference)}</h1><p><b>${esc(record.customer_name || 'Sin nombre')}</b></p><p>${esc(record.customer_phone || '')}</p><p>${esc(record.incident_school_name || record.pickup_school_name || '')}</p><p>${esc(record.incident_text || '')}</p></main>`
      : `<main><header><div><h1>Paddy · Incidencia</h1><p>Documento de gestión</p></div><div class="reference">${esc(reference)}</div></header><section class="grid"><div><span>CLIENTE</span><b>${esc(record.customer_name || 'Sin nombre')}</b></div><div><span>FECHA</span><b>${esc(record.incident_date || '')}</b></div><div><span>TELÉFONO</span><b>${esc(record.customer_phone || '')}</b></div><div><span>COLEGIO</span><b>${esc(record.incident_school_name || '')}</b></div></section><section><h2>Descripción de la incidencia</h2><p>${esc(record.incident_text || '').replace(/\n/g, '<br>')}</p></section>${pickup}${products ? `<section><h2>Artículos</h2><table><thead><tr><th>Artículo</th><th>Código</th><th>Talla</th><th>Unidades</th></tr></thead><tbody>${products}</tbody></table></section>` : ''}${images}<footer>${record.solved ? 'INCIDENCIA SOLUCIONADA' : 'INCIDENCIA PENDIENTE'}</footer></main>`;
    const objectUrls = record.print_object_urls || [];
    target.addEventListener('afterprint', () => objectUrls.forEach((url) => URL.revokeObjectURL(url)), { once: true });
    target.document.open();
    target.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Incidencia ${esc(reference)}</title><style>@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#173c31;margin:0}main{max-width:780px;margin:auto}header{display:flex;justify-content:space-between;align-items:start;border-bottom:3px solid #285b43;padding-bottom:18px}.reference{font-size:24px;font-weight:800}h1{margin:0}h2{font-size:17px;margin:24px 0 10px}p{line-height:1.5}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:22px}.grid div{border:1px solid #d7e0db;border-radius:8px;padding:12px}.grid span{display:block;font-size:11px;color:#68766f}.grid b{display:block;margin-top:5px}table{width:100%;border-collapse:collapse}th,td{text-align:left;border-bottom:1px solid #dfe5e1;padding:9px}.print-images>div{display:grid;grid-template-columns:1fr 1fr;gap:10px}.print-images figure{margin:0;break-inside:avoid}.print-images img{display:block;width:100%;height:85mm;object-fit:contain;border:1px solid #d7e0db}.print-images figcaption{font-size:11px;margin-top:4px;color:#68766f}footer{margin-top:30px;border-top:1px solid #ccd7d1;padding-top:12px;font-weight:700}.label{border:3px solid #173c31;padding:18px;width:100%;max-width:100mm}.label h1{font-size:22px;border-bottom:2px solid #173c31;padding-bottom:10px}.label p{margin:8px 0;font-size:16px}@media print{button{display:none}}</style></head><body>${content}<script>window.addEventListener('load',async()=>{await Promise.all([...document.images].map((image)=>image.decode().catch(()=>undefined)));setTimeout(()=>window.print(),250)})<\/script></body></html>`);
    target.document.close();
  }

  function installPrintButton(id, getRecord, label) {
    const button = document.getElementById(id);
    if (!button) return;
    button.onclick = async () => {
      const target = window.open('', '_blank');
      try {
        const record = await getRecord();
        if (record) renderPrintWindow(target, await preparePrintableRecord(record), label);
        else target?.close();
      } catch (error) {
        target?.close();
        status(error instanceof Error ? error.message : 'No se pudo preparar la impresión.', 'error');
      }
    };
  }

  // Identificadores automáticos para incidencias sin pedido, reserva o ticket.
  // La numeración se reserva en D1, no en el navegador, para evitar duplicados.
  const automaticIdControl = (inputId, checkboxId, checked) => {
    const input = document.getElementById(inputId);
    if (!input || document.getElementById(checkboxId)) return;
    input.insertAdjacentHTML(
      'afterend',
      `<label class="check" style="margin-top:10px"><input type="checkbox" id="${checkboxId}" ${checked ? 'checked' : ''}> Crear ID automático al guardar</label>`,
    );
  };
  automaticIdControl('storeTicket', 'storeAutoId', false);
  automaticIdControl('ownReference', 'ownAutoId', true);

  async function reserveAutomaticIncidentId(sourceType) {
    const data = await request('/api/incidents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allocate_id_only: true, source_type: sourceType }),
    });
    if (!data.generatedId) throw new Error('No se pudo generar el ID automático.');
    return data.generatedId;
  }

  const saveStoreWithAutomaticId = saveStore;
  saveStore = async function () {
    const input = document.getElementById('storeTicket');
    const automatic = document.getElementById('storeAutoId');
    if (!input.value.trim() && automatic?.checked) {
      storeMessage('Generando un ID único…');
      input.value = await reserveAutomaticIncidentId('tienda');
    }
    return saveStoreWithAutomaticId();
  };
  const clearStoreWithAutomaticId = clearStore;
  clearStore = function () {
    clearStoreWithAutomaticId();
    document.getElementById('storeAutoId').checked = false;
  };
  const showStoreWithAutomaticId = showStore;
  showStore = function (row) {
    showStoreWithAutomaticId(row);
    document.getElementById('storeAutoId').checked = false;
  };

  const saveOwnWithAutomaticId = saveOwn;
  saveOwn = async function () {
    const input = document.getElementById('ownReference');
    const automatic = document.getElementById('ownAutoId');
    if (!input.value.trim() && !automatic?.checked) {
      ownMessage('Escribe una referencia o marca “Crear ID automático”.', 'error');
      return null;
    }
    if (!input.value.trim() && automatic?.checked) {
      ownMessage('Generando un ID único…');
      input.value = await reserveAutomaticIncidentId('manual');
    }
    return saveOwnWithAutomaticId();
  };
  const clearOwnWithAutomaticId = clearOwn;
  clearOwn = function () {
    clearOwnWithAutomaticId();
    document.getElementById('ownAutoId').checked = true;
  };
  const showOwnWithAutomaticId = showOwn;
  showOwn = function (row) {
    showOwnWithAutomaticId(row);
    document.getElementById('ownAutoId').checked = false;
  };

  // Imágenes privadas de incidencias. Los archivos se guardan en R2 y la
  // incidencia conserva solo sus referencias, para no cargar la base de datos.
  const imageDrafts = { order: [], store: [], own: [] };
  const imageRecords = { order: null, store: null, own: null };
  const imageField = (anchorId, kind) => {
    const anchor = document.getElementById(anchorId);
    if (!anchor || document.getElementById(kind + 'IncidentImages')) return;
    (anchor.closest('.actions') || anchor).insertAdjacentHTML('beforebegin', `<section class="incident-images" id="${kind}IncidentImageArea" tabindex="0"><label>IMÁGENES DE LA INCIDENCIA</label><small>Sube archivos o pega una captura con Ctrl + V · hasta 4 imágenes JPG, PNG o WebP · máximo 5 MB cada una</small><input id="${kind}IncidentImages" type="file" accept="image/jpeg,image/png,image/webp" multiple><div id="${kind}IncidentImageGrid" class="incident-image-grid"></div><p id="${kind}IncidentImageError" class="error"></p></section>`);
    const addIncidentImageFiles = (files) => {
      const current = imageRecords[kind]?.images?.length || 0;
      const invalid = files.find((file) => !['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024);
      const error = document.getElementById(kind + 'IncidentImageError');
      if (invalid) error.textContent = 'Usa imágenes JPG, PNG o WebP de 5 MB como máximo.';
      else if (current + imageDrafts[kind].length + files.length > 4) error.textContent = 'Puedes adjuntar un máximo de 4 imágenes.';
      else { error.textContent = ''; imageDrafts[kind].push(...files); }
      renderIncidentImages(kind);
    };
    document.getElementById(kind + 'IncidentImages').onchange = (event) => {
      addIncidentImageFiles(Array.from(event.target.files || []));
      event.target.value = '';
    };
    document.getElementById(kind + 'IncidentImageArea').onpaste = (event) => {
      const files = Array.from(event.clipboardData?.items || [])
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter(Boolean);
      if (!files.length) return;
      event.preventDefault();
      addIncidentImageFiles(files);
    };
  };
  const renderIncidentImages = (kind) => {
    const grid = document.getElementById(kind + 'IncidentImageGrid');
    if (!grid) return;
    const row = imageRecords[kind];
    const saved = (row?.images || []).map((image) => `<a href="/api/incidents/images?incidentId=${encodeURIComponent(row.record_id)}&key=${encodeURIComponent(image.key)}" target="_blank"><img src="/api/incidents/images?incidentId=${encodeURIComponent(row.record_id)}&key=${encodeURIComponent(image.key)}" alt="${esc(image.name)}"><span>${esc(image.name)}</span></a>`).join('');
    const pending = imageDrafts[kind].map((file, index) => `<div><img src="${URL.createObjectURL(file)}" alt="Vista previa"><span>${esc(file.name)}</span><button type="button" data-remove-image="${kind}:${index}">Quitar</button></div>`).join('');
    grid.innerHTML = saved + pending;
    grid.querySelectorAll('[data-remove-image]').forEach((button) => button.onclick = () => { const index = Number(button.dataset.removeImage.split(':')[1]); imageDrafts[kind].splice(index, 1); renderIncidentImages(kind); });
  };
  const resetIncidentImages = (kind, row = null) => { imageDrafts[kind] = []; imageRecords[kind] = row; renderIncidentImages(kind); };
  const uploadIncidentImages = async (kind, row, pendingFiles = imageDrafts[kind]) => {
    // El guardado base vuelve a cargar el formulario y limpia imageDrafts.
    // Conservamos una copia estable antes de guardar para que las imágenes
    // lleguen a R2 y el registro actualizado pueda imprimirse inmediatamente.
    const files = [...pendingFiles];
    if (!files.length) return row;
    const incidentId = row?.record_id;
    if (!incidentId) throw new Error('No se pudo identificar la incidencia para guardar las imágenes.');
    const form = new FormData();
    form.set('incidentId', incidentId);
    files.forEach((file) => form.append('images', file));
    const data = await request('/api/incidents/images', { method: 'POST', body: form });
    const updated = asLegacy(data.incident);
    resetIncidentImages(kind, updated);
    return updated;
  };
  imageField('solved', 'order');
  imageField('storeSolved', 'store');
  imageField('ownSolved', 'own');
  const ticketImageInput = document.getElementById('storeImage');
  if (ticketImageInput) ticketImageInput.onchange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const error = document.getElementById('storeIncidentImageError');
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      error.textContent = 'Usa una imagen JPG, PNG o WebP de 5 MB como máximo.';
      event.target.value = '';
      return;
    }
    if ((imageRecords.store?.images?.length || 0) + imageDrafts.store.length >= 4) {
      error.textContent = 'Puedes adjuntar un máximo de 4 imágenes.';
      event.target.value = '';
      return;
    }
    error.textContent = '';
    imageDrafts.store.push(file);
    document.getElementById('storePreview').src = URL.createObjectURL(file);
    document.getElementById('storePreview').classList.remove('hidden');
    renderIncidentImages('store');
  };
  const showWithImages = show; show = function (row) { showWithImages(row); resetIncidentImages('order', row); };
  const showStoreWithImages = showStore; showStore = function (row) { showStoreWithImages(row); resetIncidentImages('store', row); };
  const showOwnWithImages = showOwn; showOwn = function (row) { showOwnWithImages(row); resetIncidentImages('own', row); };
  const clearStoreWithImages = clearStore; clearStore = function () { clearStoreWithImages(); resetIncidentImages('store'); };
  const clearOwnWithImages = clearOwn; clearOwn = function () { clearOwnWithImages(); resetIncidentImages('own'); };
  const saveWithImages = save; save = async function (force = false) { const files = [...imageDrafts.order]; const row = await saveWithImages(force); return row ? await uploadIncidentImages('order', row, files) : row; };
  const saveStoreWithImages = saveStore; saveStore = async function () { const files = [...imageDrafts.store]; document.getElementById('storeImage').value = ''; const row = await saveStoreWithImages(); return row ? await uploadIncidentImages('store', row, files) : row; };
  const saveOwnWithImages = saveOwn; saveOwn = async function () { const files = [...imageDrafts.own]; const row = await saveOwnWithImages(); return row ? await uploadIncidentImages('own', row, files) : row; };

  // Permite abrir desde la ficha del pedido el formulario exacto de la
  // incidencia, incluida una incidencia de tienda o una incidencia nuestra.
  const incidentNavigationParams = new URLSearchParams(location.search);
  const requestedReference = incidentNavigationParams.get('openIncident')?.trim();
  if (requestedReference) {
    request('/api/incidents?number=' + encodeURIComponent(requestedReference))
      .then((data) => {
        if (!data.found || !data.incident)
          throw new Error('No se encontró la incidencia ' + requestedReference + '.');
        const row = asLegacy(data.incident);
        if (row.source_type === 'tienda') {
          showView('store');
          showStore(row);
        } else if (row.source_type === 'manual') {
          showView('own');
          showOwn(row);
        } else {
          show(row);
          showView('main');
        }
      })
      .catch((error) => status(error.message, 'error'));
  }

  // "Crear incidencia" desde la consulta global abre este módulo completo,
  // rellena la referencia visible y ejecuta la misma búsqueda que el usuario.
  const requestedCreationReference = incidentNavigationParams
    .get('createIncident')
    ?.trim();
  if (requestedCreationReference) {
    showView('main');
    document.getElementById('orderInput').value = requestedCreationReference;
    search();
  }

  document.getElementById('storeSaveBtn').onclick = saveStore;
  document.getElementById('storeNewBtn').onclick = clearStore;
  document.getElementById('ownSaveBtn').onclick = saveOwn;
  document.getElementById('ownNewBtn').onclick = clearOwn;
  document.getElementById('saveBtn').onclick = () => save(false);
  document.getElementById('solveBtn').onclick = () => save(true);
  clearOwn();

  installPrintButton('printBtn', async () => { await save(); return current; }, false);
  installPrintButton('labelBtn', async () => { await save(); return current; }, true);
  installPrintButton('storePrintBtn', async () => await saveStore(), false);
  installPrintButton('ownPrintBtn', async () => await saveOwn(), false);
  installPrintButton('ownLabelBtn', async () => await saveOwn(), true);

  // La resolución automática distingue una acción requerida de una acción ya
  // completada. Así una incidencia con recogida y envío espera a ambas.
  const addResolutionControls = (solvedId, requiredId, sentId, sentExists = false) => {
    const solvedInput = document.getElementById(solvedId);
    const actions = solvedInput?.closest('.actions');
    if (!actions || document.getElementById(requiredId)) return;
    const before = solvedId === 'solved' ? document.getElementById('incidentDescription') || actions : actions;
    const storePickupId = requiredId + 'StorePickup';
    before.insertAdjacentHTML('beforebegin', `<div class="actions"><label class="check"><input type="checkbox" id="${requiredId}"> Requiere envío</label><label class="check"><input type="checkbox" id="${storePickupId}"> Recogida en tienda</label>${sentExists ? '' : `<label class="check"><input type="checkbox" id="${sentId}"> Enviado</label>`}</div>`);
  };
  addResolutionControls('solved', 'shippingRequired', 'sent');
  addResolutionControls('storeSolved', 'storeShippingRequired', 'storeSent', true);
  addResolutionControls('ownSolved', 'ownShippingRequired', 'ownSent');
  const recordsForShipment = () => ({ '': current, store: currentStore, own: currentOwn });
  const shipmentSchoolIds = { '': 'incidentSchoolName', store: 'storeIncidentSchoolName', own: 'ownSchool' };
  const shipmentPanels = {};
  const schoolCatalogs = new Map();

  function shipmentRows(panel, products, selected = []) {
    const keyOf = (item) => item.name + '|' + item.code;
    const groups = new Map();
    for (const item of selected) {
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const catalog = new Map(products.map((item) => [keyOf(item), item]));
    for (const [key, items] of groups) if (!catalog.has(key)) catalog.set(key, items[0]);
    panel.products = [...catalog.values()];
    panel.rows.innerHTML = panel.products.length
      ? renderGarmentPickerRows(
        panel.products.map((item) => ({ ...item, sku: item.code })),
        (item) => (groups.get(keyOf(item)) || []).map((entry) => ({ size: entry.size, units: entry.quantity })),
      )
      : '<p class="muted">Selecciona un colegio para ver sus prendas.</p>';
    for (const line of panel.rows.querySelectorAll('.pick-product')) syncShipmentLine(line);
  }

  function syncShipmentLine(line) {
    const enabled = line.querySelector('.pick-check').checked;
    line.classList.toggle('disabled', !enabled);
    line.querySelectorAll('.pick-size,.pick-units,.add-size,.remove-size').forEach((input) => { input.disabled = !enabled; });
  }

  function readShipmentRows(panel) {
    return [...panel.rows.querySelectorAll('.pick-product')].flatMap((line) => {
      if (!line.querySelector('.pick-check').checked) return [];
      const groups = [line, ...line.querySelectorAll('.extra-size-row')];
      return groups.map((group) => ({
        name: line.dataset.name,
        code: line.dataset.code,
        size: group.querySelector('.pick-size').value.trim(),
        quantity: group.querySelector('.pick-units').value,
      }));
    });
  }

  function orderShipmentProducts(record) {
    try {
      const rows = typeof record?.products_json === 'string' ? JSON.parse(record.products_json) : record?.products_json;
      return Array.isArray(rows) ? rows.map((row) => {
        const code = text(row.sku || row.code);
        const parts = code.split('/');
        const size = text(row.size || (parts.length >= 4 ? parts[parts.length - 1] : row.variation));
        return { name: text(row.name), code, size };
      }).filter((row) => row.name) : [];
    } catch { return []; }
  }

  async function loadShipmentOptions(prefix) {
    const panel = shipmentPanels[prefix];
    if (!panel || panel.section.hidden) return;
    const record = recordsForShipment()[prefix];
    const school = panel.school.value;
    const loadId = ++panel.loadId;
    const orderProducts = orderShipmentProducts(record);
    if (!school) {
      shipmentRows(panel, orderProducts, readShipmentRows(panel));
      return;
    }
    if (!schoolCatalogs.has(school)) {
      schoolCatalogs.set(school, request('/api/school-products?school=' + encodeURIComponent(school)).catch(() => {
        schoolCatalogs.delete(school);
        return [];
      }));
    }
    const catalog = await schoolCatalogs.get(school);
    if (loadId !== panel.loadId || !Array.isArray(catalog)) return;
    const products = catalog.map((item) => ({ name: text(item.name), code: text(item.sku) }));
    const keys = new Set(products.map((item) => item.name + '|' + item.code));
    shipmentRows(panel, [...products, ...orderProducts.filter((item) => !keys.has(item.name + '|' + item.code))], readShipmentRows(panel));
  }

  for (const prefix of ['', 'store', 'own']) {
    const required = document.getElementById(prefix ? prefix + 'ShippingRequired' : 'shippingRequired');
    if (!required) continue;
    const section = document.createElement('section');
    section.hidden = true;
    section.style.marginBlock = '12px';
    const schoolId = (prefix || 'order') + 'ShipmentSchool';
    section.innerHTML = `<label for="${schoolId}">Colegio</label><select id="${schoolId}"></select>
      <label style="margin-top:12px">Productos para enviar</label><div class="product-picker"></div>
      ${prefix ? '<label style="margin-top:12px">Observaciones<textarea maxlength="1000"></textarea></label>' : ''}
      <details style="margin-top:8px"><summary>Añadir prenda a mano</summary>
        <label>Prenda<input type="text" maxlength="220"></label>
        <label>Código (opcional)<input type="text" maxlength="100"></label>
        <button type="button">Añadir a la lista</button></details>`;
    required.closest('.actions').after(section);
    const panel = { section, notes: section.querySelector('textarea'), school: section.querySelector('select'), rows: section.querySelector('.product-picker'),
      products: [], loadId: 0, schoolLoadId: 0, chosenSchool: '' };
    shipmentPanels[prefix] = panel;
    panel.school.onchange = () => {
      panel.chosenSchool = panel.school.value;
      void loadShipmentOptions(prefix);
    };
    panel.rows.onchange = (event) => {
      if (event.target.matches('.pick-check')) syncShipmentLine(event.target.closest('.pick-product'));
    };
    panel.rows.onclick = (event) => {
      const button = event.target.closest('button');
      if (button?.classList.contains('add-size')) button.insertAdjacentHTML('beforebegin', extraSizeHtml());
      if (button?.classList.contains('remove-size')) button.closest('.extra-size-row').remove();
    };
    section.querySelector('details button').onclick = () => {
      const [name, code] = section.querySelectorAll('details input');
      if (!name.value.trim()) { name.focus(); return; }
      shipmentRows(panel, panel.products, [...readShipmentRows(panel), {
        name: name.value.trim(), code: code.value.trim(), size: '', quantity: '1',
      }]);
      name.value = '';
      code.value = '';
    };
    document.getElementById(shipmentSchoolIds[prefix])?.addEventListener('change', () => {
      if (!panel.chosenSchool) void refreshShipmentSchool(prefix);
    });
  }

  async function refreshShipmentSchool(prefix) {
    const panel = shipmentPanels[prefix];
    if (!panel || panel.section.hidden) return;
    const id = ++panel.schoolLoadId;
    const school = panel.chosenSchool || document.getElementById(shipmentSchoolIds[prefix])?.value || '';
    await fillIncidentSchool(panel.school.id, school);
    if (id === panel.schoolLoadId) await loadShipmentOptions(prefix);
  }

  function showShipment(prefix, row) {
    const panel = shipmentPanels[prefix];
    if (!panel) return;
    panel.loadId++;
    panel.schoolLoadId++;
    panel.chosenSchool = text(row?.shipment_school);
    if (panel.notes) panel.notes.value = text(row?.shipment_notes);
    shipmentRows(panel, orderShipmentProducts(row), Array.isArray(row?.shipment_items) ? row.shipment_items : []);
  }

  function applyShipment(prefix, record, message) {
    const panel = shipmentPanels[prefix];
    if (!panel || !record.shipping_required) return true;
    const items = readShipmentRows(panel).map((item) => ({ ...item, quantity: Number(item.quantity) }));
    if (!items.length || items.length > 100 || items.some((item) => !item.name || !item.size || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000)) {
      message('Marca las prendas que hay que enviar e indica sus tallas y unidades.', 'error');
      return false;
    }
    record.shipment_school = panel.school.value;
    if (panel.notes) record.shipment_notes = panel.notes.value.trim();
    record.shipment_items = items;
    return true;
  }

  const storePickupInput = (prefix) => document.getElementById((prefix ? prefix + 'ShippingRequired' : 'shippingRequired') + 'StorePickup');
  const syncResolutionControls = (prefix = '') => {
    const pickup = prefix === 'own' ? false : Boolean(document.getElementById(prefix ? `${prefix}PickupSchool` : 'pickupSchool')?.checked);
    const required = Boolean(document.getElementById(prefix ? `${prefix}ShippingRequired` : 'shippingRequired')?.checked);
    const sentInput = document.getElementById(prefix ? `${prefix}Sent` : 'sent');
    const solvedInput = document.getElementById(prefix ? `${prefix}Solved` : 'solved');
    if (shipmentPanels[prefix]) {
      shipmentPanels[prefix].section.hidden = !required;
      if (required) void refreshShipmentSchool(prefix);
    }
    const storePickup = storePickupInput(prefix);
    const shippingInput = document.getElementById(prefix ? prefix + 'ShippingRequired' : 'shippingRequired');
    if (shippingInput) shippingInput.disabled = Boolean(storePickup?.checked);
    if (storePickup) storePickup.disabled = required;
    if (sentInput) sentInput.disabled = !required;
    if (solvedInput) solvedInput.disabled = pickup || required || Boolean(storePickup?.checked);
    if (!prefix) document.getElementById('solveBtn').disabled = pickup || required || Boolean(storePickup?.checked);
  };
  for (const prefix of ['', 'store', 'own']) {
    const required = document.getElementById(prefix ? `${prefix}ShippingRequired` : 'shippingRequired');
    const pickup = prefix === 'own' ? null : document.getElementById(prefix ? `${prefix}PickupSchool` : 'pickupSchool');
    const storePickup = storePickupInput(prefix);
    if (storePickup) storePickup.onchange = () => syncResolutionControls(prefix);
    if (required) required.onchange = () => {
      const sentInput = document.getElementById(prefix ? `${prefix}Sent` : 'sent');
      if (!required.checked && sentInput) sentInput.checked = false;
      syncResolutionControls(prefix);
    };
    if (pickup) {
      const previous = pickup.onchange;
      pickup.onchange = (event) => {
        if (previous) previous.call(pickup, event);
        syncResolutionControls(prefix);
      };
    }
  }
  const showWithResolution = show;
  show = function (row) {
    showWithResolution(row);
    showShipment('', row);
    document.getElementById('shippingRequired').checked = Boolean(row.shipping_required);
    storePickupInput('').checked = Boolean(row.store_pickup);
    document.getElementById('sent').checked = Boolean(row.sent);
    syncResolutionControls('');
  };
  const showStoreWithResolution = showStore;
  showStore = function (row) {
    showStoreWithResolution(row);
    showShipment('store', row);
    document.getElementById('storeShippingRequired').checked = Boolean(row.shipping_required);
    storePickupInput('store').checked = Boolean(row.store_pickup);
    syncResolutionControls('store');
  };
  const showOwnWithResolution = showOwn;
  showOwn = function (row) {
    showOwnWithResolution(row);
    showShipment('own', row);
    document.getElementById('ownShippingRequired').checked = Boolean(row.shipping_required);
    storePickupInput('own').checked = Boolean(row.store_pickup);
    document.getElementById('ownSent').checked = Boolean(row.sent);
    syncResolutionControls('own');
  };
  const clearStoreWithResolution = clearStore;
  clearStore = function () {
    clearStoreWithResolution();
    showShipment('store', null);
    document.getElementById('storeShippingRequired').checked = false;
    storePickupInput('store').checked = false;
    syncResolutionControls('store');
  };
  const clearOwnWithResolution = clearOwn;
  clearOwn = function () {
    clearOwnWithResolution();
    showShipment('own', null);
    document.getElementById('ownShippingRequired').checked = false;
    storePickupInput('own').checked = false;
    document.getElementById('ownSent').checked = false;
    syncResolutionControls('own');
  };
  const saveWithResolution = save;
  save = async function (force = false) {
    if (current) {
      current.store_pickup = storePickupInput('').checked ? 1 : 0;
      current.shipping_required = document.getElementById('shippingRequired').checked ? 1 : 0;
      current.sent = document.getElementById('sent').checked ? 1 : 0;
      if (!applyShipment('', current, status)) return null;
    }
    return saveWithResolution(force);
  };
  const saveStoreWithResolution = saveStore;
  saveStore = async function () {
    currentStore = currentStore || {};
    currentStore.store_pickup = storePickupInput('store').checked ? 1 : 0;
    currentStore.shipping_required = document.getElementById('storeShippingRequired').checked ? 1 : 0;
    if (!applyShipment('store', currentStore, storeMessage)) return null;
    return saveStoreWithResolution();
  };
  const saveOwnWithResolution = saveOwn;
  saveOwn = async function () {
    currentOwn = currentOwn || {};
    currentOwn.store_pickup = storePickupInput('own').checked ? 1 : 0;
    currentOwn.shipping_required = document.getElementById('ownShippingRequired').checked ? 1 : 0;
    currentOwn.sent = document.getElementById('ownSent').checked ? 1 : 0;
    if (!applyShipment('own', currentOwn, ownMessage)) return null;
    return saveOwnWithResolution();
  };
  setIncidentSolved = async function (input) {
    const tr = input.closest('tr');
    const pill = tr.querySelector('.incident-state');
    input.disabled = true;
    try {
      const row = await api('/api/solved', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_number: tr.dataset.id, source_type: tr.dataset.source, solved: input.checked }) });
      input.checked = Boolean(row.solved);
      pill.textContent = row.solved ? 'Solucionada' : 'Pendiente';
      pill.classList.toggle('solved', Boolean(row.solved));
      if (!row.solved && (row.pickup_school || row.shipping_required || row.store_pickup)) status('Esta incidencia se cerrará automáticamente cuando se completen todas sus acciones.','error');
    } catch (error) {
      input.checked = !input.checked;
      status(error.message, 'error');
    } finally {
      input.disabled = false;
    }
  };
  setIncidentSent = async function (input) {
    const tr = input.closest('tr');
    const sentLabel = tr.querySelector('.sent-state');
    const solvedInput = tr.querySelector('.incident-state-control input');
    const solvedLabel = tr.querySelector('.incident-state');
    input.disabled = true;
    try {
      const row = await api('/api/sent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order_number: tr.dataset.id, sent: input.checked }) });
      input.checked = Boolean(row.sent);
      sentLabel.textContent = row.sent ? 'ENVIADO' : 'Pendiente';
      sentLabel.classList.toggle('solved', Boolean(row.sent));
      if (solvedInput) solvedInput.checked = Boolean(row.solved);
      if (solvedLabel) {
        solvedLabel.textContent = row.solved ? 'Solucionada' : 'Pendiente';
        solvedLabel.classList.toggle('solved', Boolean(row.solved));
      }
    } catch (error) {
      input.checked = !input.checked;
      status(error.message, 'error');
    } finally {
      input.disabled = false;
    }
  };
  const registryWithResolution = registry;
  registry = async function () {
    await registryWithResolution();
    try {
      const rows = await api('/api/incidents?q=' + encodeURIComponent(document.getElementById('filter').value));
      const byReference = new Map(rows.map((row) => [String(row.order_number), row]));
      document.querySelectorAll('#rows tr[data-id]').forEach((tr) => {
        const row = byReference.get(String(tr.dataset.id));
        if (!row) return;
        const solvedInput = tr.querySelector('.incident-state-control input');
        const sentInput = tr.querySelector('.sent-state')?.closest('label')?.querySelector('input');
        if (solvedInput) solvedInput.disabled = Boolean(row.pickup_school || row.shipping_required || row.store_pickup);
        if (sentInput) sentInput.disabled = !row.shipping_required;
      });
    } catch {
      // El registro ya está visible; un fallo decorativo no debe ocultarlo.
    }
  };

  // El módulo de incidencias vive dentro de un iframe. Comunica el inicio y
  // el final al contador central de PaddyTools para compartir la misma lógica
  // de usuario, persistencia y Dashboard que el resto de la aplicación.
  const automaticKpiMessage = (action, counts = {}, context = '') => {
    if (window.parent === window) return;
    window.parent.postMessage({
      type: 'paddytools:kpi-automatic-work',
      action,
      key: 'incident-create',
      activity: 'incidencias',
      context,
      counts,
    }, window.location.origin);
  };
  const productUnits = (row) => {
    try {
      const products = typeof row?.products_json === 'string'
        ? JSON.parse(row.products_json)
        : row?.products_json || [];
      return products.reduce((total, product) => total + Math.max(1, Number(product.quantity) || 1), 0);
    } catch {
      return 0;
    }
  };
  const showWithAutomaticKpi = show;
  show = function (row) {
    showWithAutomaticKpi(row);
    automaticKpiMessage(row?.record_id ? 'cancel' : 'start', {}, row?.order_number || '');
  };
  const showStoreWithAutomaticKpi = showStore;
  showStore = function (row) {
    showStoreWithAutomaticKpi(row);
    automaticKpiMessage(row?.record_id ? 'cancel' : 'start', {}, row?.ticket_number || row?.order_number || '');
  };
  const showOwnWithAutomaticKpi = showOwn;
  showOwn = function (row) {
    showOwnWithAutomaticKpi(row);
    automaticKpiMessage(row?.record_id ? 'cancel' : 'start', {}, row?.order_number || '');
  };
  const clearStoreWithAutomaticKpi = clearStore;
  clearStore = function () {
    clearStoreWithAutomaticKpi();
    automaticKpiMessage('start');
  };
  const clearOwnWithAutomaticKpi = clearOwn;
  clearOwn = function () {
    clearOwnWithAutomaticKpi();
    automaticKpiMessage('start');
  };
  const saveWithAutomaticKpi = save;
  save = async function (force = false) {
    const row = await saveWithAutomaticKpi(force);
    if (row) automaticKpiMessage('complete', {
      orders: 1,
      products: productUnits(row),
      notes: `Incidencia ${row.order_number || ''}`,
    });
    return row;
  };
  const saveStoreWithAutomaticKpi = saveStore;
  saveStore = async function () {
    const row = await saveStoreWithAutomaticKpi();
    if (row) automaticKpiMessage('complete', {
      orders: 1,
      products: productUnits(row),
      notes: `Incidencia ${row.ticket_number || row.order_number || ''}`,
    });
    return row;
  };
  const saveOwnWithAutomaticKpi = saveOwn;
  saveOwn = async function () {
    const row = await saveOwnWithAutomaticKpi();
    if (row) automaticKpiMessage('complete', {
      orders: 1,
      products: productUnits(row),
      notes: `Incidencia ${row.order_number || ''}`,
    });
    return row;
  };

  // Muestra dentro del propio módulo quién realizó cada cambio. Los registros
  // anteriores a esta función siguen siendo válidos, aunque no puedan atribuirse.
  const incidentAuditEntries = (row) => {
    try {
      const parsed = typeof row?.audit_log_json === 'string'
        ? JSON.parse(row.audit_log_json)
        : row?.audit_log_json || [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const incidentAuditTime = (value) => {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return value || 'Sin fecha';
    return new Intl.DateTimeFormat('es-ES', {
      timeZone: 'Europe/Madrid',
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }).format(date);
  };
  const latestIncidentActor = (row, action) =>
    [...incidentAuditEntries(row)].reverse().find((entry) => entry.action === action);
  const pickupReceivedByHtml = (row) => {
    const entry = latestIncidentActor(row, 'Recogida marcada como recibida');
    return entry
      ? `<br><small>Por ${esc(entry.userName || entry.userEmail || 'Usuario no identificado')}</small>`
      : '';
  };
  const ensureIncidentAuditPanel = (kind) => {
    const solvedId = kind === 'store' ? 'storeSolved' : kind === 'own' ? 'ownSolved' : 'solved';
    const id = kind === 'store' ? 'storeAudit' : kind === 'own' ? 'ownAudit' : 'incidentAudit';
    let panel = document.getElementById(id);
    if (panel) return panel;
    const actions = document.getElementById(solvedId)?.closest('.actions');
    if (!actions) return null;
    panel = document.createElement('div');
    panel.id = id;
    panel.className = 'incident-audit-panel';
    actions.insertAdjacentElement('afterend', panel);
    return panel;
  };
  const renderIncidentAudit = (kind, row) => {
    const panel = ensureIncidentAuditPanel(kind);
    if (!panel) return;
    const entries = incidentAuditEntries(row).slice(-8).reverse();
    panel.innerHTML = `<b>HISTORIAL DE ACTIVIDAD</b>${entries.length
      ? `<ul>${entries.map((entry) => `<li><span>${esc(entry.action)}</span><small>${esc(incidentAuditTime(entry.at))} · ${esc(entry.userName || entry.userEmail || 'Usuario no identificado')}</small></li>`).join('')}</ul>`
      : '<p class="muted">Este registro es anterior al historial de usuarios. Las próximas acciones aparecerán aquí.</p>'}`;
  };
  const auditStyles = document.createElement('style');
  auditStyles.textContent = '.incident-audit-panel{margin:14px 0;padding:12px;border:1px solid #d8e3df;border-radius:10px;background:#f7faf8}.incident-audit-panel ul{list-style:none;margin:8px 0 0;padding:0}.incident-audit-panel li{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-top:1px solid #e1e9e5}.incident-audit-panel small{color:#687973;text-align:right}.incident-audit-panel p{margin:8px 0 0}@media(max-width:700px){.incident-audit-panel li{display:block}.incident-audit-panel small{display:block;margin-top:3px;text-align:left}}';
  document.head.appendChild(auditStyles);

  const renderPickupsWithAudit = renderPickups;
  renderPickups = function () {
    renderPickupsWithAudit();
    document.querySelectorAll('#pickupLists tbody tr').forEach((tableRow) => {
      const reference = tableRow.querySelector('td:first-child b')?.textContent?.replace(/^#/, '');
      const row = pickupRows.find((item) => String(item.order_number) === reference);
      if (!row?.pickup_received) return;
      const actor = latestIncidentActor(row, 'Recogida marcada como recibida');
      const statusCell = tableRow.querySelector('td:nth-child(6)');
      if (!statusCell || !actor) return;
      statusCell.insertAdjacentHTML(
        'beforeend',
        `<br><small>Por ${esc(actor.userName || actor.userEmail || 'Usuario no identificado')}</small>`,
      );
    });
  };

  const showWithAudit = show;
  show = function (row) { showWithAudit(row); renderIncidentAudit('order', row); };
  const showStoreWithAudit = showStore;
  showStore = function (row) { showStoreWithAudit(row); renderIncidentAudit('store', row); };
  const showOwnWithAudit = showOwn;
  showOwn = function (row) { showOwnWithAudit(row); renderIncidentAudit('own', row); };
  const saveWithAudit = save;
  save = async function (force = false) {
    const row = await saveWithAudit(force);
    if (row) renderIncidentAudit('order', row);
    return row;
  };
  const saveStoreWithAudit = saveStore;
  saveStore = async function () {
    const row = await saveStoreWithAudit();
    if (row) renderIncidentAudit('store', row);
    return row;
  };
  const saveOwnWithAudit = saveOwn;
  saveOwn = async function () {
    const row = await saveOwnWithAudit();
    if (row) renderIncidentAudit('own', row);
    return row;
  };
  document.getElementById('storeSaveBtn').onclick = saveStore;
  document.getElementById('storeNewBtn').onclick = clearStore;
  document.getElementById('ownSaveBtn').onclick = saveOwn;
  document.getElementById('ownNewBtn').onclick = clearOwn;
  document.getElementById('saveBtn').onclick = () => save(false);
  document.getElementById('solveBtn').onclick = () => save(true);
})();
