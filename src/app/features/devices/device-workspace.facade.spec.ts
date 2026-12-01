import { Observable, firstValueFrom, of, throwError } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import { BuildingStoreService } from '../../core/services/building-store.service';
import { DeviceMonitoringState, MonitoringMeasurement } from '../monitoring/data-access/monitoring.gateway';
import { DeviceCatalogRecord, VersionedDeviceCatalogRecord } from './data-access/device.gateway';
import { DeviceWorkspaceFacade } from './device-workspace.facade';

describe('DeviceWorkspaceFacade resilient composition', () => {
  it('keeps a registered device when its Monitoring status fails', async () => {
    const device = catalogDevice();
    const facade = createFacade({
      getDeviceStatus: () => throwError(() => apiError(500, 'Monitoring unavailable')),
    });

    const rows = await firstValueFrom(facade.loadFleet());

    expect(rows).toHaveLength(1);
    expect(rows[0].catalog).toEqual(device);
    expect(rows[0].monitoring).toBeUndefined();
    expect(facade.partialErrors()).toContain('No se pudo consultar el estado de Monitoring de ESP32 ResQ.');
  });

  it('returns real history even when related alerts fail', async () => {
    const oldReading = measurement('old', '2026-11-12T10:00:00Z');
    const newReading = measurement('new', '2026-11-12T10:01:00Z');
    const facade = createFacade({
      history: [newReading, oldReading],
      alertsFail: true,
    });

    const detail = await firstValueFrom(facade.loadDetail('device-1'));

    expect(detail?.measurements.map((item) => item.measurementId)).toEqual(['old', 'new']);
    expect(detail?.alerts).toEqual([]);
    expect(facade.partialErrors()).toContain('No se pudieron actualizar las alertas relacionadas.');
  });
});

describe('DeviceWorkspaceFacade ESP32 onboarding', () => {
  const resource = {
    deviceCode: 'ESP32_TEST', name: 'ESP32 Test', specifications: {},
    assignment: { buildingId: 'building-1', zoneId: 'zone-1' },
    externalReference: { sourceSystem: 'thingspeak', externalDeviceId: '12345' },
    capabilities: [],
  };
  const record: VersionedDeviceCatalogRecord = {
    device: { ...catalogDevice(), administrativeStatus: 'INACTIVE' }, etag: '"1"',
  };

  it('does not register an existing external reference', async () => {
    const registerDevice = vi.fn();
    const loadByExternalReference = vi.fn(() => of(record));
    const facade = createFacade({}, { loadByExternalReference, registerDevice });
    await expect(firstValueFrom(facade.registerReferencedDevice(resource)))
      .resolves.toEqual({ record, source: 'existing' });
    expect(loadByExternalReference).toHaveBeenCalledWith(resource.externalReference);
    expect(registerDevice).not.toHaveBeenCalled();
  });

  it('uses the identifier returned by the registration response', async () => {
    const registerDevice = vi.fn(() => of(record));
    const facade = createFacade({}, { loadByExternalReference: () => of(undefined), registerDevice });
    await expect(firstValueFrom(facade.registerReferencedDevice(resource)))
      .resolves.toEqual({ record, source: 'created' });
    expect(registerDevice).toHaveBeenCalledExactlyOnceWith(resource);
  });

  it.each([0, 409, 500])('reconciles HTTP %s without repeating POST', async status => {
    const loadByExternalReference = vi.fn()
      .mockReturnValueOnce(of(undefined)).mockReturnValueOnce(of(record));
    const registerDevice = vi.fn(() => throwError(() => apiError(status, 'Uncertain')));
    const facade = createFacade({}, { loadByExternalReference, registerDevice });
    await expect(firstValueFrom(facade.registerReferencedDevice(resource)))
      .resolves.toEqual({ record, source: 'recovered' });
    expect(loadByExternalReference).toHaveBeenCalledTimes(2);
    expect(registerDevice).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403, 409, 500])('reports HTTP %s if no registration is found', async status => {
    const loadByExternalReference = vi.fn(() => of(undefined));
    const registerDevice = vi.fn(() => throwError(() => apiError(status, 'Registration failed')));
    const facade = createFacade({}, { loadByExternalReference, registerDevice });
    await expect(firstValueFrom(facade.registerReferencedDevice(resource))).rejects.toMatchObject({ status });
    expect(registerDevice).toHaveBeenCalledTimes(1);
  });

  it('never posts when the preliminary lookup fails', async () => {
    const registerDevice = vi.fn();
    const facade = createFacade({}, {
      registerDevice,
      loadByExternalReference: () => throwError(() => apiError(403, 'Forbidden')),
    });
    await expect(firstValueFrom(facade.registerReferencedDevice(resource))).rejects.toMatchObject({ status: 403 });
    expect(registerDevice).not.toHaveBeenCalled();
  });

  it('reconciles activation against the same UUID without another write', async () => {
    const active = { ...record, device: { ...record.device, administrativeStatus: 'ACTIVE' } };
    const setAdministrativeStatus = vi.fn(() => throwError(() => apiError(500, 'Activation timeout')));
    const loadDevice = vi.fn(() => of(active));
    const facade = createFacade({}, { setAdministrativeStatus, loadDevice });
    await expect(firstValueFrom(facade.activateRegisteredDevice(record))).resolves.toEqual(active);
    expect(setAdministrativeStatus).toHaveBeenCalledExactlyOnceWith(record, { administrativeStatus: 'ACTIVE' });
    expect(loadDevice).toHaveBeenCalledExactlyOnceWith(record.device.id);
  });

  it('loads all catalog pages for a building before restoring device positions', async () => {
    const loadDevices = vi.fn().mockReturnValueOnce(of({ ...page([record.device]), totalPages: 2 }))
      .mockReturnValueOnce(of({ ...page([{ ...record.device, id: 'page-two' }]), page: 1, totalPages: 2 }));
    const projection = new BuildingStoreService();
    const facade = createFacade({}, { loadDevices }, projection);
    await firstValueFrom(facade.loadPlanDevices('building-1'));
    expect(loadDevices).toHaveBeenNthCalledWith(2, { buildingId: 'building-1' }, { page: 1, size: 100 });
    expect(projection.devices().map(device => device.id)).toEqual([record.device.id, 'page-two']);
  });

  it('reports no current readings separately from an unknown network connection', async () => {
    const facade = createFacade({});
    await expect(firstValueFrom(facade.getOnboardingTelemetry('device-1')))
      .resolves.toEqual({ measurements: 'empty', connection: 'unknown' });
  });

  it('reports a telemetry query error without simulating connectivity', async () => {
    const facade = createFacade({
      current: throwError(() => apiError(500, 'Service unavailable')),
      connection: of({ deviceId: 'device-1', status: 'ONLINE', lastHeartbeatAt: new Date() }),
    });
    await expect(firstValueFrom(facade.getOnboardingTelemetry('device-1')))
      .resolves.toEqual({ measurements: 'error', connection: 'ONLINE' });
  });

  it('preserves available telemetry when the connectivity query fails', async () => {
    const facade = createFacade({
      current: of([measurement('one', '2026-11-12T10:00:00Z')]),
      connection: throwError(() => apiError(503, 'Service unavailable')),
    });
    await expect(firstValueFrom(facade.getOnboardingTelemetry('device-1')))
      .resolves.toEqual({ measurements: 'available', connection: 'error' });
  });
});

function createFacade(options: {
  getDeviceStatus?: () => Observable<DeviceMonitoringState | undefined>;
  history?: MonitoringMeasurement[];
  alertsFail?: boolean;
  current?: Observable<MonitoringMeasurement[]>;
  connection?: Observable<import('../connectivity/data-access/connectivity.gateway').DeviceConnectionState | undefined>;
}, overrides: Record<string, unknown> = {}, projection = new BuildingStoreService()): DeviceWorkspaceFacade {
  const device = catalogDevice();
  const devices = {
    loadDevices: vi.fn(() => of(page([device]))),
    loadDevice: vi.fn(() => of({ device })),
    ...overrides,
  };
  const buildings = { getBuildings: vi.fn(() => of(page([]))) };
  const monitoring = {
    getDeviceStatus: vi.fn(() => options.getDeviceStatus?.() ?? of(undefined)),
    getCurrentMeasurements: vi.fn(() => options.current ?? of([])),
    getDeviceMeasurements: vi.fn(() => of(options.history ?? [])),
  };
  const connectivity = { getDeviceConnectionStatus: vi.fn(() => options.connection ?? of(undefined)) };
  const alerts = {
    getAlerts: vi.fn(() => options.alertsFail
      ? throwError(() => apiError(503, 'Alerts unavailable'))
      : of([])),
  };
  const risk = { getRiskDetectionEvidence: vi.fn(() => of(undefined)) };
  return new DeviceWorkspaceFacade(
    devices as never,
    buildings as never,
    monitoring as never,
    connectivity as never,
    alerts as never,
    risk as never,
    projection,
  );
}

function catalogDevice(): DeviceCatalogRecord {
  return {
    id: 'device-1',
    organizationId: 'organization-1',
    deviceCode: 'ESP32-RESQ-01',
    name: 'ESP32 ResQ',
    specifications: { manufacturer: 'Espressif', model: 'ESP32' },
    assignment: { buildingId: 'building-1' },
    administrativeStatus: 'ACTIVE',
    capabilities: [{ id: 'capability-1', code: 'TEMPERATURE_C', kind: 'MEASUREMENT', unit: 'C' }],
    createdAt: new Date('2026-11-12T10:00:00Z'),
    updatedAt: new Date('2026-11-12T10:00:00Z'),
    version: 1,
  };
}

function measurement(id: string, measuredAt: string): MonitoringMeasurement {
  return {
    measurementId: id,
    deviceId: 'device-1',
    buildingId: 'building-1',
    variableType: 'TEMPERATURE_C',
    measurementValue: { value: 0, unit: 'C' },
    measuredAt: new Date(measuredAt),
    recordedAt: new Date(measuredAt),
  };
}

function page<T>(items: T[]) {
  return { items, page: 0, size: 100, totalElements: items.length, totalPages: items.length ? 1 : 0 };
}

function apiError(status: number, message: string): ApiError {
  return { status, code: `HTTP_${status}`, message, fieldErrors: [] };
}
