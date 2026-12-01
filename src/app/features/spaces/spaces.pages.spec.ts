import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { SpaceDetailPage } from './spaces.pages';
import { BuildingStoreService } from '../../core/services/building-store.service';
import { SpaceService } from '../../core/services/data.services';
import { LanguageService } from '../../core/services/language.service';
import { TranslatePageDirective } from '../../shared/directives/translate-page.directive';
import { AlertWorkspaceFacade } from '../alerts/alert-workspace.facade';
import { MONITORING_GATEWAY, ZoneMonitoringProfile, ZoneMonitoringRuleInput } from '../monitoring/data-access/monitoring.gateway';
import { Building, Device } from '../../core/models/resq.models';

@Component({
  standalone: true,
  imports: [SpaceDetailPage, TranslatePageDirective],
  template: `<div resqTranslatePage><resq-space-detail /></div>`,
})
class TranslatedSpaceDetailHost {}

describe('SpaceDetailPage monitoring configuration', () => {
  const zoneId = '7f05274d-fea1-4e04-b26b-ecfdb03bed4f';

  afterEach(() => {
    localStorage.removeItem('resq-language');
    TestBed.resetTestingModule();
  });

  function setup(options: {
    language?: 'en' | 'es';
    profile?: ZoneMonitoringProfile;
    devices?: Device[];
  } = {}) {
    localStorage.setItem('resq-language', options.language ?? 'en');
    const savedCalls: Array<{ zoneId: string; rules: ZoneMonitoringRuleInput[] }> = [];
    const currentProfile: ZoneMonitoringProfile = options.profile ?? {
      zoneId,
      source: 'GLOBAL_FALLBACK',
      rules: [],
    };
    const monitoringGateway = {
      getZoneProfile: vi.fn(() => of(currentProfile)),
      saveZoneProfile: vi.fn((id: string, rules: ZoneMonitoringRuleInput[]) => {
        savedCalls.push({ zoneId: id, rules });
        const next: ZoneMonitoringProfile = {
          zoneId: id,
          source: 'ZONE_OVERRIDE',
          rules: rules.map((item, index) => ({
            ruleId: `rule-${index + 1}`,
            riskTypeCode: item.riskTypeCode,
            severityCode: item.severityCode,
            condition: {
              variableType: item.variableType,
              operator: item.operator,
              threshold: item.threshold,
            },
            status: 'ACTIVE',
          })),
        };
        currentProfile.source = next.source;
        currentProfile.rules = next.rules;
        return of(next);
      }),
    };

    TestBed.configureTestingModule({
      imports: [TranslatedSpaceDetailHost],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ spaceId: zoneId }) } } },
        { provide: MONITORING_GATEWAY, useValue: monitoringGateway },
        { provide: SpaceService, useValue: { updateConfiguration: vi.fn() } },
        { provide: AlertWorkspaceFacade, useValue: { rows: signal([]).asReadonly(), loadAlerts: vi.fn(() => of([])) } },
        { provide: MatSnackBar, useValue: { open: vi.fn() } },
      ],
    });

    const store = TestBed.inject(BuildingStoreService);
    store.replaceBuildings([sampleBuilding(zoneId)]);
    store.replaceDevices(options.devices ?? [sampleEsp32Device(zoneId)]);

    const fixture = TestBed.createComponent(TranslatedSpaceDetailHost);
    const page = fixture.debugElement.children[0].children[0].componentInstance as SpaceDetailPage;
    fixture.detectChanges();
    page.tab.set('Monitoring Configuration');
    page.showRuleForm.set(true);
    fixture.detectChanges();

    return { fixture, page, monitoringGateway, savedCalls, language: TestBed.inject(LanguageService) };
  }

  it.each([
    ['en', 'Info', 'Info'],
    ['en', 'Warning', 'Warning'],
    ['en', 'Critical', 'Critical'],
    ['es', 'Info', 'Información'],
    ['es', 'Warning', 'Advertencia'],
    ['es', 'Critical', 'Crítico'],
  ] as const)(
    'preserves canonical severity %s -> %s even when option label renders as %s',
    async (lang, expectedCode, expectedLabel) => {
      const { fixture, page, savedCalls } = setup({ language: lang });
      await Promise.resolve();
      fixture.detectChanges();

      const select = fixture.nativeElement.querySelector('select[name="severityCode"]') as HTMLSelectElement;
      const option = Array.from(select.options).find((item) => item.value === expectedCode);
      expect(option).toBeDefined();
      expect(option!.textContent?.trim()).toBe(expectedLabel);

      select.value = expectedCode;
      select.dispatchEvent(new Event('change'));
      page.ruleRiskType = 'FIRE';
      page.ruleVariableType = 'TEMPERATURE_C';
      page.ruleThreshold = 23.5;
      fixture.detectChanges();

      page.createRule();

      expect(savedCalls).toHaveLength(1);
      expect(savedCalls[0].rules[0]).toMatchObject({
        riskTypeCode: 'FIRE',
        severityCode: expectedCode,
        variableType: 'TEMPERATURE_C',
        threshold: 23.5,
      });
    },
  );
});

function sampleBuilding(zoneId: string): Building {
  return {
    id: 'building-1',
    name: 'upche',
    address: 'Av. Test',
    description: '',
    status: 'Normal',
    floors: [
      {
        id: 'floor-3',
        buildingId: 'building-1',
        name: 'Floor 3',
        level: 3,
        status: 'Normal',
        planConfigured: false,
        planElements: [],
        spaces: [
          {
            id: zoneId,
            buildingId: 'building-1',
            floorId: 'floor-3',
            name: 'laboratorio2',
            roomNumber: 'LAB_03',
            type: 'Laboratory',
            sensitivity: 'Normal',
            status: 'Normal',
            polygon: [],
            devices: [],
            thresholds: {
              Temperature: { warning: 28, critical: 35 },
              Smoke: { warning: 80, critical: 120 },
              Gas: { warning: 200, critical: 300 },
              Humidity: { warning: 70, critical: 85 },
              Motion: { warning: 1, critical: 2 },
            },
          },
        ],
      },
    ],
  };
}

function sampleEsp32Device(zoneId: string): Device {
  return {
    id: 'b4dbe062-1236-4ff9-9ce4-eddd0e244f4d',
    organizationId: 'org-1',
    deviceCode: 'ESP32_RESQ_01',
    code: 'ESP32_RESQ_01',
    name: 'ESP32_RESQ_01',
    displayName: 'ESP32_RESQ_01',
    description: '',
    specifications: {
      manufacturer: 'Espressif',
      model: 'ESP32',
      serialNumber: 'N/A',
      firmware: 'N/A',
      protocol: 'ThingSpeak',
      samplingIntervalSeconds: 20,
    },
    assignment: { buildingId: 'building-1', floorId: 'floor-3', zoneId, spaceId: zoneId },
    spaceId: zoneId,
    administrativeStatus: 'ACTIVE',
    connectivityStatus: 'UNKNOWN',
    healthStatus: 'UNKNOWN',
    capabilities: [
      { id: 'c1', code: 'TEMPERATURE_C', name: 'Temperature', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'DHT22', unit: 'C' },
      { id: 'c2', code: 'HUMIDITY', name: 'Humidity', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'DHT22', unit: 'PERCENT' },
      { id: 'c3', code: 'GAS_ADC', name: 'Gas MQ-2', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'MQ-2', unit: 'ADC' },
      { id: 'c4', code: 'MOTION', name: 'PIR Motion', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'PIR', unit: 'BOOLEAN' },
      { id: 'c5', code: 'WIFI_RSSI', name: 'Wi-Fi Signal Strength', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'Wi-Fi', unit: 'DBM' },
      { id: 'c6', code: 'ALERT_FLAG', name: 'Firmware Alert Flag', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'ESP32', unit: 'BOOLEAN' },
    ],
    power: { source: 'USB', status: 'UNKNOWN' },
    lastSeen: new Date(0),
    readings: [],
    hardwareComponents: [],
    createdAt: new Date(0),
    updatedAt: new Date(0),
    version: 1,
    type: 'Temperature',
    status: 'Unknown',
    firmware: 'N/A',
    signal: 0,
  };
}
