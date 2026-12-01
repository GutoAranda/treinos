import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readAppleSleep } from './apple-health.js';

/** Monta um zip mínimo válido (cabeçalho local, diretório central e fim) com os arquivos dados. */
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content, store] of files) {
    const raw = Buffer.from(content);
    const data = store ? raw : deflateRawSync(raw);
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(store ? 0 : 8, 10);
    cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    central.push(cd, n);
    offset += 30 + n.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
}
const file = (name, buf) => Object.assign(new Blob([buf]), { name });
const rec = (start, end, value) => `<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Relógio" startDate="${start} +0000" endDate="${end} +0000" value="HKCategoryValueSleepAnalysis${value}"/>\n`;
// Muito conteúdo irrelevante em volta, para o arquivo ser lido em vários pedaços.
const filler = '<Record type="HKQuantityTypeIdentifierHeartRate" startDate="2026-11-29 10:00:00 +0000" endDate="2026-11-29 10:00:05 +0000" value="61"/>\n'.repeat(20000);
const xml = `<?xml version="1.0"?>\n<HealthData>\n${filler}${rec('2026-11-28 23:00:00', '2026-11-29 06:30:00', 'AsleepCore')}${filler}${rec('2026-11-29 23:30:00', '2026-11-30 07:00:00', 'AsleepDeep')}${rec('2025-01-01 23:00:00', '2025-01-02 07:00:00', 'AsleepCore')}</HealthData>`;
const expected = [
  { date: '2026-11-29', hours: 7.5, bed_time: '23:00', wake_time: '06:30' },
  { date: '2026-11-30', hours: 7.5, bed_time: '23:30', wake_time: '07:00' },
];

test('Apple Saúde: lê o export.xml em pedaços e respeita a data inicial', async () => {
  let progress = 0;
  const nights = await readAppleSleep(file('export.xml', xml), { since: '2026-01-01', onProgress: (n) => { progress = n; } });
  assert.deepEqual(nights, expected);
  assert.equal(progress, xml.length);
  assert.equal((await readAppleSleep(file('export.xml', xml))).length, 3, 'sem data inicial, traz tudo');
});

test('Apple Saúde: encontra e descompacta o XML dentro do zip', async () => {
  const z = zip([['apple_health_export/export_cda.xml', '<ClinicalDocument/>'.repeat(5)], ['apple_health_export/exportar.xml', xml], ['apple_health_export/workout-routes/rota.gpx', '<gpx/>']]);
  assert.ok(z.length < xml.length / 10, 'o zip de teste está realmente compactado');
  assert.deepEqual(await readAppleSleep(file('exportar.zip', z), { since: '2026-01-01' }), expected);
  const stored = zip([['export.xml', xml, true]]);
  assert.deepEqual(await readAppleSleep(file('export.zip', stored), { since: '2026-01-01' }), expected, 'também lê zip sem compactação');
  await assert.rejects(readAppleSleep(file('fotos.zip', zip([['a.txt', 'oi']]))), /Não encontrei/);
  await assert.rejects(readAppleSleep(file('quebrado.zip', Buffer.from('isto não é um zip'))), /inválido/);
});

test('passos, frequência cardíaca e peso do export: totais por dia, sem somar duas fontes', async () => {
  const { activityAggregator } = await import('./logic.js');
  const agg = activityAggregator();
  const rec = (type, date, value, extra = '') => `<Record type="HKQuantityTypeIdentifier${type}" sourceName="x" ${extra} startDate="${date} 08:00:00 -0300" endDate="${date} 08:10:00 -0300" value="${value}"/>`;
  // dois pedaços, como no arquivo lido em partes
  agg.add([rec('StepCount', '2026-11-29', 3000, 'sourceName="iPhone"'), rec('StepCount', '2026-11-29', 2500, 'sourceName="iPhone"'), rec('StepCount', '2026-11-29', 7000, 'sourceName="VeryFit"')].join('\n').replace(/sourceName="x" /g, ''));
  agg.add([rec('HeartRate', '2026-11-29', 60), rec('HeartRate', '2026-11-29', 80), rec('RestingHeartRate', '2026-11-30', 55), rec('BodyMass', '2026-11-30', 176.37, 'unit="lb"'), rec('BodyMass', '2026-10-01', 82, 'unit="kg"'), rec('StepCount', '2026-10-01', 100)].join('\n'));
  const r = agg.result('2026-11-01');
  assert.deepEqual(r.days, [{ date: '2026-11-29', steps: 7000, resting_hr: null, avg_hr: 70 }, { date: '2026-11-30', steps: null, resting_hr: 55, avg_hr: null }]);
  assert.deepEqual(r.weights, [{ date: '2026-11-30', weight_kg: 80 }]);
  assert.equal(agg.result().days.length, 3, 'sem data inicial, traz tudo');
});
