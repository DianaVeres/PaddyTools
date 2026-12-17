'use client';

import { isManufacturingOrderNumber, manufacturingCaptureFilename } from '@/lib/manufacturing-order-number';
import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Database,
  Factory,
  ImageDown,
  Plus,
  Save,
} from 'lucide-react';
import Image from 'next/image';
import { manufacturingGroup } from '@/lib/manufacturing-destination';
import './orden-fabricacion.css';

const sizes = [
  '0/1',
  '2',
  '3',
  '4',
  '6',
  '8',
  '10',
  '12',
  '14',
  '16',
  '18',
  '20',
  '22',
  '24/26',
  'ESP.',
];
type Data = Record<string, string> & { sizesJson: string };
type Options = Record<string, string[]>;
type FabricRecord = { id: string; garment: string; prefill: Partial<Data> };
const emptyOptions: Options = {
  article: [],
  garment: [],
  customer: [],
  customerOrder: [],
  description: [],
  markingNotes: [],
  observations: [],
  mainFabricRef: [],
  mainFabricMaker: [],
  coord1Ref: [],
  coord1Maker: [],
  coord2Ref: [],
  coord2Maker: [],
  references: [],
};
type Saved = {
  id: string;
  orderNumber: string;
  article: string;
  garment: string;
  customer: string;
  createdAt: string;
};
const empty = (): Data => ({
  orderNumber: '',
  article: '',
  garment: '',
  customer: '',
  description: '',
  creationDate: '',
  customerOrder: '',
  markingDate: '',
  cuttingStart: '',
  cuttingEnd: '',
  pleatingStart: '',
  pleatingEnd: '',
  sewingStart: '',
  sewingEnd: '',
  mainFabricRef: '',
  mainFabricMaker: '',
  coord1Ref: '',
  coord1Maker: '',
  coord2Ref: '',
  coord2Maker: '',
  observations: '',
  markingNotes: '',
  sizesJson: JSON.stringify(
    Object.fromEntries(sizes.map((size) => [size, ['', '', '']])),
  ),
});

function makeImage(data: Data) {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1131;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = '#222';
  c.lineWidth = 1.4;
  c.fillStyle = '#111';
  c.font = '18px Arial';
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  };
  const box = (x: number, y: number, w: number, h: number) =>
    c.strokeRect(x, y, w, h);
  const text = (
    label: string,
    value: string,
    x: number,
    y: number,
    max = 500,
  ) => {
    c.font = '15px Arial';
    c.fillText(label, x, y);
    c.font = 'bold 20px Arial';
    c.fillText(value || '', x, y + 27, max);
  };
  c.font = 'bold 60px Arial';
  c.fillText('paddy', 45, 75);
  c.font = 'bold 30px Arial';
  c.fillText(`Nº ${data.orderNumber}`, 1280, 65);
  box(45, 95, 1510, 960);
  line(45, 160, 1555, 160);
  line(45, 225, 1555, 225);
  line(45, 270, 1555, 270);
  line(45, 430, 1555, 430);
  line(495, 95, 495, 160);
  line(875, 95, 875, 160);
  line(705, 160, 705, 225);
  line(1130, 160, 1130, 225);
  line(885, 225, 885, 430);
  text('ARTÍCULO', data.article, 55, 115, 400);
  text('PRENDA', data.garment, 505, 115, 330);
  text('CLIENTE', data.customer, 885, 115, 620);
  text('DESCRIPCIÓN', data.description, 55, 180, 600);
  text('FECHA CREACIÓN', data.creationDate, 715, 180, 360);
  text('Nº PEDIDO', data.customerOrder, 1140, 180, 360);
  c.font = 'bold 20px Arial';
  c.fillText('PRODUCCIÓN', 400, 255);
  c.fillText('TEJIDO', 1170, 255);
  const prod = [
    ['MARCAJE', `F.M. ${data.markingDate}`],
    ['CORTE', `F.I. ${data.cuttingStart}\nF.E. ${data.cuttingEnd}`],
    ['PLISADO/BORDADO', `F.E. ${data.pleatingStart}\nF.R. ${data.pleatingEnd}`],
    ['COSIDO', `F.I. ${data.sewingStart}\nF.F. ${data.sewingEnd}`],
  ];
  prod.forEach((v, i) => {
    const x = 45 + i * 210;
    if (i) line(x, 270, x, 430);
    c.font = 'bold 16px Arial';
    c.fillText(v[0], x + 8, 297);
    c.font = '16px Arial';
    v[1].split('\n').forEach((t, j) => c.fillText(t, x + 8, 335 + j * 45));
  });
  const fabrics = [
    ['T. PRINCIPAL', data.mainFabricRef, data.mainFabricMaker],
    ['T. COORDINADO', data.coord1Ref, data.coord1Maker],
    ['T. COORDINADO', data.coord2Ref, data.coord2Maker],
  ];
  fabrics.forEach((v, i) => {
    const x = 885 + i * 223;
    if (i) line(x, 270, x, 430);
    c.font = 'bold 16px Arial';
    c.fillText(v[0], x + 8, 297);
    c.font = '16px Arial';
    c.fillText(`REF. ${v[1]}`, x + 8, 335);
    c.fillText(`FAB. ${v[2]}`, x + 8, 385);
  });
  const table = JSON.parse(data.sizesJson || '{}') as Record<string, string[]>;
  line(695, 430, 695, 1055);
  line(185, 430, 185, 1055);
  line(185, 465, 695, 465);
  [355, 525].forEach((x) => line(x, 465, x, 1055));
  c.font = 'bold 18px Arial';
  c.fillText('TALLA', 75, 470);
  c.fillText('REFERENCIAS', 360, 455);
  c.font = '15px Arial';
  (table.references ?? []).forEach((value, col) =>
    c.fillText(value, 195 + col * 170, 489, 150),
  );
  const rowHeight = (1055 - 500) / sizes.length;
  sizes.forEach((size, index) => {
    const y = 500 + index * rowHeight;
    line(45, y, 695, y);
    c.font = 'bold 16px Arial';
    c.fillText(size, 85, y + 25);
    c.font = '15px Arial';
    (table[size] ?? []).forEach((value, col) =>
      c.fillText(value, 195 + col * 170, y + 25, 150),
    );
  });
  line(695, 620, 1555, 620);
  c.font = '18px Arial';
  c.fillText('OBSERVACIONES:', 705, 460);
  c.font = '16px Arial';
  wrap(c, data.observations, 705, 492, 820, 23);
  c.font = '18px Arial';
  c.fillText('MARCAJE:', 705, 650);
  c.font = '16px Arial';
  wrap(c, data.markingNotes, 705, 682, 820, 23);
  return canvas.toDataURL('image/png');
}
function wrap(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  max: number,
  step: number,
) {
  let line = '';
  for (const word of value.split(/\s+/)) {
    const next = `${line} ${word}`.trim();
    if (c.measureText(next).width > max) {
      c.fillText(line, x, y);
      line = word;
      y += step;
    } else line = next;
  }
  c.fillText(line, x, y);
}

export default function ManufacturingOrderPage() {
  const [tab, setTab] = useState<'new' | 'archive'>('new');
  const [data, setData] = useState<Data>(empty);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [options, setOptions] = useState<Options>(emptyOptions);
  const [fabrics, setFabrics] = useState<FabricRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const table = useMemo(
    () => JSON.parse(data.sizesJson || '{}') as Record<string, string[]>,
    [data.sizesJson],
  );
  const change = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => setData({ ...data, [e.target.name]: e.target.value });
  const changeGarment = (
    e: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const garment = e.target.value;
    const record = fabrics.find((candidate) => candidate.garment === garment);
    setData((current) => ({
      ...current,
      ...(record?.prefill || {}),
      garment,
      orderNumber: current.orderNumber,
      customer: current.customer,
      customerOrder: current.customerOrder,
      creationDate: current.creationDate,
      sizesJson: current.sizesJson,
    }));
  };
  const updateSize = (size: string, col: number, value: string) => {
    const next = { ...table, [size]: [...(table[size] || ['', '', ''])] };
    next[size][col] = value;
    setData({ ...data, sizesJson: JSON.stringify(next) });
  };
  const load = async () => {
    const [r, mondayResponse, schoolsResponse] = await Promise.all([
      fetch('/api/manufacturing-orders?summary=1', { cache: 'no-store' }),
      fetch('/api/manufacturing-orders?options=1', { cache: 'no-store' }),
      fetch('/api/schools', { cache: 'no-store' }),
    ]);
    if (r.status === 401) {
      location.assign('/login');
      return;
    }
    const j = (await r.json()) as { orders?: Saved[] };
    if (r.ok) setSaved(j.orders || []);
    const monday = (await mondayResponse.json()) as {
      orderNumber?: string;
      options?: Options;
      fabrics?: FabricRecord[];
      fabricsError?: string;
      error?: string;
    };
    const schools = schoolsResponse.ok
      ? ((await schoolsResponse.json()) as unknown)
      : [];
    const schoolOptions = Array.isArray(schools)
      ? schools.filter((school): school is string => typeof school === 'string')
      : [];
    if (mondayResponse.ok) {
      setFabrics(monday.fabrics || []);
      setOptions({
        ...emptyOptions,
        ...(monday.options || {}),
        customer: schoolOptions,
      });
      setData((current) => ({
        ...current,
        orderNumber: current.orderNumber || monday.orderNumber || '',
        creationDate:
          current.creationDate || new Date().toISOString().slice(0, 10),
      }));
      if (monday.fabricsError) {
        setMessage(
          `La ficha está disponible, pero Maestro Tejidos no respondió: ${monday.fabricsError}`,
        );
      }
    } else {
      setOptions((current) => ({ ...current, customer: schoolOptions }));
      setMessage(
        monday.error || 'No se pudieron cargar las opciones de Monday.',
      );
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const [downloading, setDownloading] = useState('');
  const [archiveNotice, setArchiveNotice] = useState('');
  const saving = useRef(false);
  const pendingOrder = useRef<{ id: string; number?: string } | null>(null);
  async function submit() {
    if (saving.current) return;
    if (!data.article.trim()) {
      setMessage('El artículo es obligatorio.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setMessage('');
    try {
      const request = pendingOrder.current ??= { id: crypto.randomUUID() };
      let orderNumber = request.number;
      if (!orderNumber) {
        const next = await fetch('/api/manufacturing-orders?nextNumber=1', { cache: 'no-store' });
        const suggestion = await next.json() as { orderNumber?: string; error?: string };
        if (!next.ok || !isManufacturingOrderNumber(suggestion.orderNumber))
          throw new Error(suggestion.error || 'No se pudo obtener el número de orden.');
        orderNumber = suggestion.orderNumber;
      }
      for (let attempt = 0; attempt < 5; attempt++) {
        request.number = orderNumber;
        const order = { ...data, orderNumber };
        const response = await fetch('/api/manufacturing-orders', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ data: order, imageData: makeImage(order), requestId: request.id }),
        });
        const result = await response.json() as {
          error?: string; orderNumber?: string; mondayItemId?: string; mondayError?: string; alreadySaved?: boolean;
        };
        if (response.status === 409 && isManufacturingOrderNumber(result.orderNumber) && result.orderNumber !== orderNumber) {
          orderNumber = result.orderNumber;
          continue;
        }
        if (!response.ok || !isManufacturingOrderNumber(result.orderNumber))
          throw new Error(result.error || 'No se pudo guardar.');

        const message = result.mondayError
          ? `Orden ${result.orderNumber} guardada en el registro. Monday: ${result.mondayError}`
          : result.alreadySaved && !result.mondayItemId
            ? `La orden ${result.orderNumber} ya estaba guardada. Sincronización con Monday pendiente de confirmar.`
            : `Orden ${result.orderNumber} guardada y sincronizada con Monday.`;
        setMessage(message);
        pendingOrder.current = null;
        setData(empty());
        await load();
        return;
      }
      throw new Error('Se están creando varias órdenes a la vez. Pulsa Guardar y enviar de nuevo.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function downloadCapture(source: Data, imageData?: string | null) {
    const link = document.createElement('a');
    link.href = imageData || makeImage(source);
    link.download = manufacturingCaptureFilename(source.orderNumber);
    link.click();
  }

  async function downloadSavedOrder(id: string) {
    setDownloading(id);
    setArchiveNotice('');
    try {
      const response = await fetch(`/api/manufacturing-orders?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (response.status === 401) { location.assign('/login'); return; }
      const result = await response.json() as { order?: { data: Data; imageData: string | null }; error?: string };
      if (!response.ok || !result.order) throw new Error(result.error || 'No se pudo abrir la orden.');
      downloadCapture(result.order.data, result.order.imageData);
    } catch (error) {
      setArchiveNotice(error instanceof Error ? error.message : 'No se pudo descargar la captura.');
    } finally { setDownloading(''); }
  }
  return (
    <main className="of-page">
      <header className="of-top">
        <a href="/">
          <ArrowLeft /> Volver a Detalle
        </a>
        <div>
          <Image
            src="/paddy-logo-granate.png"
            alt="Paddy"
            width={45}
            height={45}
          />
          <span>
            <b>ORDEN DE FABRICACIÓN</b>
            <small>Producción 2027 · {manufacturingGroup}</small>
          </span>
        </div>
      </header>
      <nav className="of-tabs">
        <button
          className={tab === 'new' ? 'active' : ''}
          onClick={() => setTab('new')}
        >
          <Factory />
          Nueva orden
        </button>
        <button
          className={tab === 'archive' ? 'active' : ''}
          onClick={() => setTab('archive')}
        >
          <Archive />
          Registro de Ordenes <em>{saved.length}</em>
        </button>
      </nav>
      {tab === 'archive' ? (
        <section className="of-archive">
          <div className="of-heading">
            <div>
              <p>HISTÓRICO</p>
              <h1>Registro de Ordenes</h1>
            </div>
            <button
              onClick={() => {
                setData(empty());
                setTab('new');
                void load();
              }}
            >
              <Plus /> Nueva orden
            </button>
          </div>
          <div className="of-list">
            {archiveNotice && <p role="alert">{archiveNotice}</p>}
            {saved.map((row) => (
              <article key={row.id}>
                <div>
                  <span>{row.orderNumber}</span>
                  <b>
                    {row.article} · {row.garment}
                  </b>
                  <small>
                    {row.customer || 'Sin cliente'} ·{' '}
                    {new Date(row.createdAt).toLocaleString('es-ES')}
                  </small>
                </div>
                <button disabled={!!downloading} onClick={() => void downloadSavedOrder(row.id)}>
                  <ImageDown /> Captura
                </button>
              </article>
            ))}
            {!saved.length && (
              <p className="of-empty">Todavía no hay órdenes archivadas.</p>
            )}
          </div>
        </section>
      ) : (
        <section className="of-work">
          <div className="of-heading">
            <div>
              <p>NUEVA ORDEN</p>
              <h1>Completa la plantilla</h1>
              <span>
                Al guardar, se actualizará Monday y se adjuntará la captura a la
                orden.
              </span>
            </div>
            <div>
              <button
                className="secondary"
                onClick={() => location.assign('/maestros-fabricacion')}
              >
                <Database /> Maestro
              </button>
              <button className="secondary" onClick={() => downloadCapture(data)}>
                <ImageDown /> Vista PNG
              </button>
              <button onClick={submit} disabled={busy}>
                <Save />
                {busy ? 'Guardando…' : 'Guardar y enviar'}
              </button>
            </div>
          </div>
          {message && (
            <div
              className={
                message.includes('sincronizada') ||
                message.includes('cargados desde Monday')
                  ? 'of-message ok'
                  : 'of-message'
              }
            >
              {message}
            </div>
          )}
          <div className="of-sheet">
            <div className="of-sheet-head">
              <b>paddy</b>
              <label>
                Nº{' '}
                <input
                  name="orderNumber"
                  value={data.orderNumber}
                  readOnly
                  aria-label="Número de orden automático"
                  required
                />
              </label>
            </div>
            <div className="of-grid three">
              <Field
                label="ARTÍCULO"
                name="article"
                value={data.article}
                onChange={change}
                options={options.article}
              />
              <Field
                label="PRENDA"
                name="garment"
                value={data.garment}
                onChange={changeGarment}
                options={options.garment}
              />
              <Field
                label="CLIENTE"
                name="customer"
                value={data.customer}
                onChange={change}
                options={options.customer}
              />
            </div>
            <div className="of-grid desc">
              <Field
                label="DESCRIPCIÓN"
                name="description"
                value={data.description}
                onChange={change}
                options={options.description}
              />
              <Field
                label="FECHA CREACIÓN"
                name="creationDate"
                type="date"
                value={data.creationDate}
                onChange={change}
              />
              <Field
                label="Nº PEDIDO"
                name="customerOrder"
                value={data.customerOrder}
                onChange={change}
                options={options.customerOrder}
              />
            </div>
            <div className="of-section-titles">
              <b>PRODUCCIÓN</b>
              <b>TEJIDO</b>
            </div>
            <div className="of-production">
              <Phase
                title="MARCAJE"
                fields={[['F.M.', 'markingDate', 'date']]}
                data={data}
                change={change}
                options={options}
              />
              <Phase
                title="CORTE"
                fields={[
                  ['F.I.', 'cuttingStart', 'date'],
                  ['F.E.', 'cuttingEnd', 'date'],
                ]}
                data={data}
                change={change}
                options={options}
              />
              <Phase
                title="PLISADO/BORDADO"
                fields={[
                  ['F.E.', 'pleatingStart', 'date'],
                  ['F.R.', 'pleatingEnd', 'date'],
                ]}
                data={data}
                change={change}
                options={options}
              />
              <Phase
                title="COSIDO"
                fields={[
                  ['F.I.', 'sewingStart', 'date'],
                  ['F.F.', 'sewingEnd', 'date'],
                ]}
                data={data}
                change={change}
                options={options}
              />
              <Phase
                title="T. PRINCIPAL"
                fields={[
                  ['REF.', 'mainFabricRef', 'text'],
                  ['FAB.', 'mainFabricMaker', 'text'],
                ]}
                data={data}
                change={change}
                options={options}
              />
              <Phase
                title="T. COORDINADO"
                fields={[
                  ['REF.', 'coord1Ref', 'text'],
                  ['FAB.', 'coord1Maker', 'text'],
                ]}
                data={data}
                change={change}
                options={options}
              />
              <Phase
                title="T. COORDINADO"
                fields={[
                  ['REF.', 'coord2Ref', 'text'],
                  ['FAB.', 'coord2Maker', 'text'],
                ]}
                data={data}
                change={change}
                options={options}
              />
            </div>
            <div className="of-bottom">
              <table>
                <thead>
                  <tr>
                    <th rowSpan={2}>TALLA</th>
                    <th colSpan={3}>REFERENCIAS</th>
                  </tr>
                  <tr>
                    {[0, 1, 2].map((col) => (
                      <td key={col}>
                        <SelectOrInput
                          aria-label={`Referencia de columna ${col + 1}`}
                          value={table.references?.[col] ?? ''}
                          options={options.references}
                          onChange={(event) =>
                            updateSize('references', col, event.target.value)
                          }
                        />
                      </td>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sizes.map((size) => (
                    <tr key={size}>
                      <th>{size}</th>
                      {[0, 1, 2].map((col) => (
                        <td key={col}>
                          <SelectOrInput
                            aria-label={`Referencia ${col + 1}, talla ${size}`}
                            value={table[size]?.[col] || ''}
                            options={options.references}
                            onChange={(e) =>
                              updateSize(size, col, e.target.value)
                            }
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="of-notes">
                <label>
                  OBSERVACIONES:
                  <SelectOrTextarea
                    name="observations"
                    value={data.observations}
                    onChange={change}
                    options={options.observations}
                  />
                </label>
                <label>
                  MARCAJE:
                  <SelectOrTextarea
                    name="markingNotes"
                    value={data.markingNotes}
                    onChange={change}
                    options={options.markingNotes}
                  />
                </label>
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
function Field(props: {
  label: string;
  name: string;
  value: string;
  type?: string;
  options?: string[];
  onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
}) {
  return (
    <label className="of-field">
      <span>{props.label}</span>
      <SelectOrInput {...props} />
    </label>
  );
}
function Phase({
  title,
  fields,
  data,
  change,
  options,
}: {
  title: string;
  fields: string[][];
  data: Data;
  change: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  options: Options;
}) {
  return (
    <div className="of-phase">
      <b>{title}</b>
      {fields.map(([label, name, type]) => (
        <label key={name}>
          <span>{label}</span>
          <SelectOrInput
            name={name}
            type={type}
            value={data[name]}
            onChange={change}
            options={options[name]}
          />
        </label>
      ))}
    </div>
  );
}

function SelectOrInput(props: {
  name?: string;
  value: string;
  type?: string;
  options?: string[];
  'aria-label'?: string;
  onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
}) {
  const { options, type, ...controlProps } = props;
  if (type !== 'date' && options !== undefined) {
    return (
      <select {...controlProps}>
        <option value="">
          {options.length ? 'Seleccionar…' : 'Sin opciones en Monday'}
        </option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  return <input {...controlProps} type={type} />;
}

function SelectOrTextarea(props: {
  name: string;
  value: string;
  options?: string[];
  onChange: (e: ChangeEvent<HTMLTextAreaElement | HTMLSelectElement>) => void;
}) {
  const { options, ...controlProps } = props;
  if (options !== undefined) {
    return (
      <select {...controlProps}>
        <option value="">
          {options.length ? 'Seleccionar…' : 'Sin opciones en Monday'}
        </option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  return <textarea {...controlProps} />;
}
