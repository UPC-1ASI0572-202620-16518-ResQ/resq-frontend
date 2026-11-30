import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

// Run against the Angular development server. Every API request is fulfilled or blocked.
const url = 'http://127.0.0.1:4308';
const api = 'http://localhost:5058';
const browserModule = process.env.RESQ_PLAYWRIGHT_MODULE;
const { chromium } = await import(browserModule ? pathToFileURL(browserModule).href : 'playwright');
const evidence = process.env.RESQ_EVIDENCE_DIR ? resolve(process.env.RESQ_EVIDENCE_DIR) : undefined;
if (evidence) {
  const pathFromRepo = relative(process.cwd(), evidence);
  assert(pathFromRepo === '..' || pathFromRepo.startsWith('..' + sep) || isAbsolute(pathFromRepo),
    'Write evidence outside the repository.');
  await mkdir(evidence, { recursive: true });
}

const IDs = {
  organization: '00000000-0000-4000-8000-000000000001',
  building: '00000000-0000-4000-8000-000000000002',
  floor: '00000000-0000-4000-8000-000000000003',
  zone: '00000000-0000-4000-8000-000000000004',
  device: '00000000-0000-4000-8000-000000000005',
  other: '00000000-0000-4000-8000-000000000006',
};
const now = new Date().toISOString();
const channel = '12345678';
const label = 'Level 1';
const buildingPath = '/api/v1/buildings/' + IDs.building;
const planPath = buildingPath + '/floors/' + encodeURIComponent(label) + '/plan';
const editorPath = '/buildings/' + IDs.building + '/floors/' + IDs.floor + '/editor';
const monitoringPath = '/monitoring/' + IDs.building + '/floors/' + IDs.floor;
const devicePath = '/api/v1/devices';
const expectedCapabilities = [
  ['TEMPERATURE_C', 'C'], ['HUMIDITY', 'PERCENT'], ['GAS_ADC', 'ADC'],
  ['MOTION', 'BOOLEAN'], ['WIFI_RSSI', 'DBM'], ['ALERT_FLAG', 'BOOLEAN'],
].map(([code, unit]) => ({ code, kind: 'measurement', unit }));
const building = {
  id: IDs.building, organizationId: IDs.organization, buildingCode: 'LOCAL_TEST',
  name: 'Local test building', administrativeStatus: 'active', version: 1, createdAt: now, updatedAt: now,
  address: { streetAddress: 'Mock address', district: 'Test district', city: 'Test city', countryCode: 'PE' },
  floors: [{ id: IDs.floor, buildingId: IDs.building, label, level: 1, createdAt: now, updatedAt: now }],
  zones: [{
    id: IDs.zone, buildingId: IDs.building, zoneCode: 'TECH', name: 'Technical room', floorLabel: label,
    administrativeStatus: 'active', availableForAssignment: true, createdAt: now, updatedAt: now,
  }],
};
const existing = {
  id: IDs.other, organizationId: IDs.organization, name: 'Existing sensor — ' + 'LONGNAME'.repeat(10), deviceCode: 'EXISTING',
  administrativeStatus: 'active', assignment: { buildingId: IDs.building, zoneId: IDs.zone },
  capabilities: [{ id: 'existing-cap', code: 'HUMIDITY', kind: 'measurement', unit: 'PERCENT' }],
  specifications: {}, createdAt: now, updatedAt: now, version: 1,
};
let revision = 1;
let layout = {
  version: 1, buildingId: IDs.building, floorLabel: label, updatedAt: now,
  elements: [{ id: 'area', type: 'Space', spaceId: IDs.zone, label: 'Technical room', x: 180, y: 130, width: 350, height: 210 }],
  spaces: [{ spaceId: IDs.zone, polygon: [{ x: 180, y: 130 }, { x: 530, y: 130 }, { x: 530, y: 340 }, { x: 180, y: 340 }] }],
  devices: [{ deviceId: IDs.other, spaceId: IDs.zone, position: { x: 245, y: 170 } }],
};
let device;
let lookups = 0;
let creates = 0;
let activations = 0;
let planWrites = 0;
let noZones = false;
let zoneDisabled = false;
let otherZone = false;
let readingsMode = 'empty';
const genericDevices = [];
const genericCapabilities = ['TEMPERATURE', 'AUDIBLE_ALARM', 'LOCAL_STATUS_DISPLAY'];
const unexpectedWrites = [];
const pageOf = items => ({ items, page: 0, size: 100, totalElements: items.length, totalPages: items.length ? 1 : 0 });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.RESQ_CHROMIUM_EXECUTABLE,
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  await context.addInitScript(() => {
    if (!localStorage.getItem('resq.auth.session')) {
      const token = 'mock.' + btoa(JSON.stringify({ exp: 4102444800 })) + '.fixture';
      localStorage.setItem('resq.auth.session', JSON.stringify({ userId: 1, username: 'local-test', token, role: 'Citizen' }));
    }
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const endpoint = new URL(request.url());
    if (endpoint.origin === url ||
        (request.method() === 'GET' && ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(endpoint.hostname))) {
      return route.continue();
    }
    if (endpoint.origin !== api) return route.abort();
    const path = endpoint.pathname;
    const method = request.method();
    const fulfill = (json, status = 200, etag) => route.fulfill({
      status, json, headers: etag ? { ETag: etag, 'Access-Control-Expose-Headers': 'ETag' } : undefined,
    });
    const location = noZones ? { ...building, zones: [] } : zoneDisabled
      ? { ...building, zones: building.zones.map(zone => ({ ...zone, availableForAssignment: false })) }
      : building;
    if (path === '/api/v1/buildings' && method === 'GET') return fulfill(pageOf([location]));
    if (path === buildingPath && method === 'GET') return fulfill(location);
    if (path === planPath && method === 'GET') return fulfill({ layout }, 200, '"' + revision + '"');
    if (path === planPath && method === 'PUT') {
      planWrites++;
      assert.equal(request.headers()['if-match'], '"' + revision + '"');
      if (planWrites === 1) return fulfill({ message: 'Mock write failure' }, 500);
      layout = request.postDataJSON().layout;
      revision++;
      return fulfill({ layout }, 200, '"' + revision + '"');
    }
    if (path === devicePath + '/by-external-reference' && method === 'GET') {
      lookups++;
      assert.equal(endpoint.searchParams.get('sourceSystem'), 'thingspeak');
      assert.equal(endpoint.searchParams.get('externalDeviceId'), channel);
      return device ? fulfill(otherZone
        ? { ...device, assignment: { ...device.assignment, zoneId: 'not-the-selected-zone' } }
        : device) : fulfill({}, 404);
    }
    if (path === devicePath && method === 'GET') {
      return fulfill(pageOf([existing, ...genericDevices, ...(device ? [device] : [])]));
    }
    if (path === devicePath && method === 'POST') {
      const payload = request.postDataJSON();
      if (!payload.externalReference) {
        assert.deepEqual(payload.capabilities.map(capability => capability.code),
          [genericCapabilities[genericDevices.length]]);
        const generic = {
          ...existing, ...payload, id: crypto.randomUUID(), administrativeStatus: 'inactive',
          capabilities: payload.capabilities.map(capability => ({ ...capability, id: crypto.randomUUID() })),
        };
        genericDevices.push(generic);
        return fulfill(generic, 201);
      }
      if (payload.deviceCode === 'ESP32_DUPLICATE_TEST') return fulfill({ message: 'Duplicate device code' }, 409);
      creates++;
      assert.equal(lookups, 3);
      assert.deepEqual(payload.capabilities, expectedCapabilities);
      assert.deepEqual(payload.assignment, { buildingId: IDs.building, zoneId: IDs.zone });
      assert.deepEqual(payload.externalReference, { sourceSystem: 'thingspeak', externalDeviceId: channel });
      assert.deepEqual(payload.specifications, { manufacturer: 'Espressif', model: 'ESP32' });
      assert.equal(payload.organizationId, undefined);
      device = {
        ...payload, id: IDs.device, organizationId: IDs.organization, administrativeStatus: 'inactive',
        createdAt: now, updatedAt: now, version: 1,
        capabilities: payload.capabilities.map(capability => ({ ...capability, id: 'mock-' + capability.code })),
      };
      return fulfill(device, 201);
    }
    if (path === devicePath + '/' + IDs.device && method === 'GET') return fulfill(device);
    if (path === devicePath + '/' + IDs.device + '/administrative-status' && method === 'PUT') {
      activations++;
      assert.equal(request.postDataJSON().administrativeStatus, 'ACTIVE');
      if (activations === 1) return fulfill({ message: 'Mock activation failure' }, 500);
      device = { ...device, administrativeStatus: 'active', version: 2 };
      return fulfill(device);
    }
    if (method !== 'GET') {
      unexpectedWrites.push(method + ' ' + path);
      return route.abort();
    }
    if (path.endsWith('/measurements/current')) {
      if (readingsMode === 'error') return fulfill({ message: 'Mock monitoring failure' }, 500);
      return fulfill(readingsMode === 'available' && path.includes(IDs.device) ? [{
        measurementId: 'fixture-reading', deviceId: IDs.device, buildingId: IDs.building, zoneId: IDs.zone,
        variableType: 'TEMPERATURE_C', measurementValue: { value: 23, unit: 'C' }, measuredAt: now, recordedAt: now,
      }] : []);
    }
    if (/\/(alerts|incidents|risk-detections|risk-detection\/rules)$/.test(path)) return fulfill([]);
    return fulfill({}, 404);
  });

  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const expectedMockFailure = message.location().url.startsWith(api + '/api/v1/') &&
      /Failed to load resource.*(404|409|500)/.test(message.text());
    if (!expectedMockFailure) consoleErrors.push(message.text());
  });
  async function screenshot(name) {
    if (evidence) await page.screenshot({ path: resolve(evidence, name + '.png'), animations: 'disabled' });
  }
  const button = name => page.getByRole('button', { name, exact: true });
  const text = value => page.getByText(value, { exact: true });
  const dialog = () => page.getByRole('dialog').filter({ has: button('ESP32 / IoT') });
  const channelField = () => dialog().getByRole('textbox', { name: /ThingSpeak Channel ID/ });

  await page.goto(url + editorPath, { waitUntil: 'domcontentloaded' });
  await text('Floor plan synchronized with the server.').waitFor();
  await button('Pan').waitFor();
  await page.getByRole('checkbox', { name: 'Snap', exact: true }).waitFor();
  await button('Areas').click();
  await button('Add ESP32').waitFor();
  await screenshot('01-add-esp32');
  await button('Add ESP32').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.id === 'device-dialog-title');
  assert.equal(await button('ESP32 / IoT').getAttribute('aria-pressed'), 'true');
  assert.equal(await dialog().locator('.esp32-capabilities li').count(), 6);
  assert.deepEqual(await dialog().locator('.esp32-capabilities code').allTextContents(), expectedCapabilities.map(cap => cap.code));
  await text(/In ThingSpeak, open Channels/).waitFor();
  await screenshot('02-template');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.textContent?.includes('Add ESP32'));

  await button('Add ESP32').click();
  await channelField().fill('bad');
  await dialog().getByRole('button', { name: 'Register device', exact: true }).click();
  await text('Enter a valid positive ThingSpeak Channel ID.').waitFor();
  assert.equal(await channelField().getAttribute('aria-invalid'), 'true');
  assert.equal(await channelField().evaluate(field => field === document.activeElement), true);
  assert.equal(lookups, 0);
  await channelField().fill(channel);
  const code = dialog().getByRole('textbox', { name: /Device code/ });
  const suggestion = await code.inputValue();
  await code.fill('ESP32_DUPLICATE_TEST');
  await dialog().getByRole('button', { name: 'Register device', exact: true }).click();
  await text('Registration conflict. Check the code and confirm that the zone is active.').waitFor();
  assert.equal(lookups, 2);
  await code.fill(suggestion);
  await screenshot('03-thingspeak-reference');
  await dialog().getByRole('button', { name: 'Register device', exact: true }).click();
  await text('Device registered').waitFor();
  await text('No current measurements').waitFor();
  await text('Connectivity unknown').waitFor();
  await screenshot('04-registered');
  await button('Activate device').click();
  await button('Retry activation').waitFor();
  assert.equal(creates, 1);
  await button('Retry activation').click();
  await text('Device active').waitFor();
  await screenshot('05-active-telemetry-states');
  await button('Place on floor plan').click();
  await button('Close properties').click();
  const esp32Card = page.locator('.plan-device-item').filter({ hasText: 'ESP32 · Technical room' });
  assert.equal(await esp32Card.count(), 1);
  assert.equal(await esp32Card.locator('.plan-device-capabilities li').count(), 6);
  assert(await page.locator('.device-list').evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1));
  const marker = page.locator('svg [aria-label="ESP32 · Technical room"]');
  await marker.waitFor();
  assert.equal(await marker.locator('.esp32-marker-glyph mat-icon').textContent(), 'memory');
  assert.equal(await marker.getAttribute('aria-pressed'), 'true');
  const center = await marker.boundingBox();
  await page.mouse.move(center.x + center.width / 2, center.y + center.height / 2);
  await page.mouse.down();
  await page.mouse.move(center.x + center.width / 2 + 50, center.y + center.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  const position = await marker.getAttribute('transform');
  assert.notEqual(position, 'translate(355 235)');
  await button('Undo').click();
  await page.waitForFunction(() => document.querySelector('svg [aria-label="ESP32 · Technical room"]')
    ?.getAttribute('transform') === 'translate(355 235)');
  assert.match(await marker.getAttribute('class'), /\bunknown\b/);
  await button('Redo').click();
  await page.waitForFunction(expected => document.querySelector('svg [aria-label="ESP32 · Technical room"]')
    ?.getAttribute('transform') === expected, position);
  assert.match(await marker.getAttribute('class'), /\bunknown\b/);
  await screenshot('06-positioned');
  await button('Save Floor Plan').click();
  await button('Retry plan sync').waitFor();
  await page.goto(url + monitoringPath, { waitUntil: 'domcontentloaded' });
  await text('Showing a local draft with changes pending synchronization.').waitFor();
  await page.goto(url + editorPath, { waitUntil: 'domcontentloaded' });
  await button('Retry plan sync').click();
  await text('Floor plan synchronized with the server.').waitFor();
  assert.equal(planWrites, 2);
  assert.deepEqual(layout.devices.find(item => item.deviceId === IDs.other)?.position, { x: 245, y: 170 });
  assert(layout.devices.some(item => item.deviceId === IDs.device));

  await page.evaluate(() => {
    Object.keys(localStorage).filter(key => key.startsWith('resq.floor-plan.v1:')).forEach(key => localStorage.removeItem(key));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await marker.waitFor();
  assert.equal(await marker.getAttribute('transform'), position);
  assert.equal(await marker.count(), 1);
  assert.equal(await marker.locator('.esp32-marker-glyph mat-icon').count(), 1);
  await screenshot('07-reloaded-position');

  await marker.focus();
  await page.keyboard.press('Space');
  await text('Connectivity unknown').waitFor();
  readingsMode = 'error';
  await button('Refresh telemetry status').click();
  await text('Unable to query telemetry').waitFor();
  await screenshot('08-telemetry-error');
  readingsMode = 'available';
  await button('Refresh telemetry status').click();
  await text('Telemetry available').waitFor();
  await screenshot('09-telemetry-available');
  await button('Close properties').click();

  await button('Add ESP32').click();
  await button('Use existing').click();
  await channelField().fill(channel);
  await button('Find device').click();
  await text('Existing reference found').waitFor();
  await button('Place on floor plan').click();
  await button('Close properties').click();
  assert.equal(await marker.getAttribute('transform'), position);
  assert.equal(creates, 1);
  assert.equal(activations, 2);
  otherZone = true;
  await button('Add ESP32').click();
  await button('Use existing').click();
  await channelField().fill(channel);
  await button('Find device').click();
  await text('This device is not eligible for placement in the selected zone. Its catalog record was left unchanged.').waitFor();
  assert.equal(await button('Place on floor plan').isDisabled(), true);
  assert.equal(await button('Activate device').count(), 0);
  await page.keyboard.press('Escape');
  otherZone = false;
  await button('Devices').first().click();
  for (const [index, [category, expected]] of [
    ['Sensor', 'Measurement variable'], ['Actuator', 'Actuation capability'], ['Display / OLED', 'The OLED is registered as a local status display.'],
  ].entries()) {
    await button('Add device').click();
    await button(category).click();
    await dialog().getByText(expected, { exact: false }).waitFor();
    await dialog().getByRole('textbox', { name: /Device name/ }).fill('Generic test ' + index);
    await dialog().getByRole('textbox', { name: /Device code/ }).fill('GENERIC_TEST_' + index);
    await dialog().getByRole('button', { name: 'Register device', exact: true }).click();
    await dialog().waitFor({ state: 'hidden' });
    await button('Close properties').click();
  }
  assert.equal(genericDevices.length, 3);
  await page.evaluate(() => localStorage.setItem('resq-language', 'es'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Editor de planos', exact: true }).waitFor();
  await button('Desplazar').waitFor();
  await button('Borrar plano').waitFor();
  await page.getByRole('checkbox', { name: 'Cuadrícula', exact: true }).waitFor();
  await page.getByRole('checkbox', { name: 'Ajustar a la cuadrícula', exact: true }).waitFor();
  await button('Agregar ESP32').click();
  await text('Capacidades de medición').waitFor();
  await button('Actuador').waitFor();
  await button('Pantalla / OLED').waitFor();
  assert(await page.evaluate(() => document.querySelector('.device-registration-dialog').getBoundingClientRect().right <= innerWidth));
  await screenshot('10-mobile-es');
  await page.keyboard.press('Escape');
  await page.locator('.panel-tabs').getByRole('button', { name: 'Dispositivos', exact: true }).click();
  assert(await page.locator('.spaces-panel').evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1));

  zoneDisabled = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button('Agregar ESP32').click();
  await text('Este piso no tiene zonas activas. Crea y guarda una zona desde Áreas y luego vuelve aquí.').waitFor();
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Registrar dispositivo' }).isDisabled(), true);
  noZones = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button('Agregar ESP32').click();
  await text('Este piso no tiene zonas activas. Crea y guarda una zona desde Áreas y luego vuelve aquí.').waitFor();
  assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Registrar dispositivo' }).isDisabled(), true);
  noZones = false;
  zoneDisabled = false;
  await page.goto(url + monitoringPath, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Monitoreo de pisos', exact: true }).waitFor();
  await page.evaluate(() => localStorage.setItem('resq-language', 'en'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Floor Monitoring', exact: true }).waitFor();
  assert.deepEqual(unexpectedWrites, []);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log('ESP32 browser scenario passed (all API responses mocked).');
} finally {
  await browser.close();
}
