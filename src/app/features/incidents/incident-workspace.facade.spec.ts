import { EnvironmentInjector, createEnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { IncidentWorkspaceFacade } from './incident-workspace.facade';
import { IncidentFacade } from './data-access/incident.facade';
import { BUILDING_GATEWAY } from '../buildings/data-access/building.gateway';
import { DEVICE_GATEWAY } from '../devices/data-access/device.gateway';
import { DetectionRuleRecord, RISK_DETECTION_GATEWAY } from '../risk-detection/data-access/risk-detection.gateway';
import { MONITORING_GATEWAY } from '../monitoring/data-access/monitoring.gateway';
import { CONNECTIVITY_GATEWAY } from '../connectivity/data-access/connectivity.gateway';
import { ALERT_RESPONSE_GATEWAY } from '../alerts/data-access/alert.gateway';
import { AlertFacade } from '../alerts/data-access/alert.facade';
import { UserFacade } from '../users/data-access/user.facade';

describe('IncidentWorkspaceFacade zone-specific detection rules', () => {
  const zoneId = '7f05274d-fea1-4e04-b26b-ecfdb03bed4f';
  const deviceId = 'b4dbe062-1236-4ff9-9ce4-eddd0e244f4d';

  afterEach(() => TestBed.resetTestingModule());

  function buildFacade(options: {
    detectionRuleId: string;
    effectiveZoneRules: DetectionRuleRecord[];
    historicalRule?: DetectionRuleRecord;
    currentTemperature?: number;
  }) {
    const monitoring = {
      getZoneProfile: vi.fn(() => of({ zoneId, source: 'ZONE_OVERRIDE' as const, rules: options.effectiveZoneRules })),
      getCurrentMeasurements: vi.fn(() => of([{
        measurementId: 'm-now',
        deviceId,
        buildingId: 'b-1',
        zoneId,
        variableType: 'TEMPERATURE_C',
        measurementValue: { value: options.currentTemperature ?? 21, unit: 'C' },
        measuredAt: new Date('2026-11-30T19:00:00Z'),
        recordedAt: new Date('2026-11-30T19:00:01Z'),
      }])),
    };
    const risk = {
      getRiskDetectionEvidence: vi.fn(() => of({
        riskDetectionId: 'det-1',
        ruleId: options.detectionRuleId,
        riskTypeCode: 'FIRE',
        currentSeverityCode: 'Critical',
        location: { buildingId: 'b-1', zoneId, resolutionStatus: 'RESOLVED' as const },
        detectedAt: new Date('2026-11-30T18:50:00Z'),
        evidence: [{
          measurementId: 'm-1',
          deviceId,
          variableType: 'TEMPERATURE_C',
          value: 24.5,
          measuredAt: new Date('2026-11-30T18:50:00Z'),
        }],
        severityChanges: [],
      })),
      getDetectionRuleById: vi.fn(() => of(options.historicalRule)),
      getDetectionRules: vi.fn(() => of([])),
    };

    const injector = createEnvironmentInjector(
      [
        IncidentWorkspaceFacade,
        {
          provide: IncidentFacade,
          useValue: {
            loadIncident: vi.fn(() => of({
              incidentId: 'inc-1',
              riskDetectionId: 'det-1',
              alertId: 'alert-1',
              zoneId,
              type: 'FIRE',
              level: 'CRITICAL',
              status: 'ACTIVE',
              safetyVerified: false,
              humanActions: [],
              safetyVerifications: [],
              createdAt: new Date('2026-11-30T18:50:05Z'),
            })),
          },
        },
        {
          provide: BUILDING_GATEWAY,
          useValue: {
            getBuildings: vi.fn(() => of({
              items: [{
                id: 'b-1',
                name: 'upche',
                zones: [{ id: zoneId, name: 'laboratorio2', floorLabel: 'Floor 3' }],
              }],
              page: 0,
              size: 100,
              totalElements: 1,
              totalPages: 1,
            })),
          },
        },
        {
          provide: DEVICE_GATEWAY,
          useValue: {
            getDevices: vi.fn(() => of({
              items: [{
                id: deviceId,
                deviceCode: 'ESP32_RESQ_01',
                name: 'ESP32_RESQ_01',
                capabilities: [{ id: 'c1', code: 'TEMPERATURE_C', kind: 'MEASUREMENT', unit: 'C' }],
              }],
              page: 0,
              size: 200,
              totalElements: 1,
              totalPages: 1,
            })),
          },
        },
        { provide: RISK_DETECTION_GATEWAY, useValue: risk },
        { provide: MONITORING_GATEWAY, useValue: monitoring },
        {
          provide: CONNECTIVITY_GATEWAY,
          useValue: {
            getDeviceConnectionStatus: vi.fn(() => of({
              deviceId,
              status: 'ONLINE',
              lastHeartbeatAt: new Date('2026-11-30T19:00:00Z'),
            })),
          },
        },
        { provide: ALERT_RESPONSE_GATEWAY, useValue: { getResponseExecutions: vi.fn(() => of([])), getAlerts: vi.fn(() => of([])) } },
        { provide: AlertFacade, useValue: { canDecideAuthorization: vi.fn(() => false) } },
        { provide: UserFacade, useValue: { profile: () => undefined, fullName: () => '' } },
      ],
      TestBed.inject(EnvironmentInjector),
    );

    const facade = runInInjectionContext(injector, () => injector.get(IncidentWorkspaceFacade));
    return { facade, monitoring, risk };
  }

  it('loads the effective zone profile to resolve active zone-override rule threshold, variable and operator', async () => {
    const activeCritical: DetectionRuleRecord = {
      ruleId: 'zone-rule-crit',
      riskTypeCode: 'FIRE',
      severityCode: 'Critical',
      condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 23 },
      status: 'ACTIVE',
    };
    const activeWarning: DetectionRuleRecord = {
      ruleId: 'zone-rule-warn',
      riskTypeCode: 'FIRE',
      severityCode: 'Warning',
      condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 20 },
      status: 'ACTIVE',
    };
    const { facade, monitoring, risk } = buildFacade({
      detectionRuleId: 'zone-rule-crit',
      effectiveZoneRules: [activeWarning, activeCritical],
      currentTemperature: 19,
    });

    const detail = await firstValueFrom(facade.loadDetail('inc-1'));

    expect(monitoring.getZoneProfile).toHaveBeenCalledWith(zoneId);
    expect(risk.getDetectionRules).not.toHaveBeenCalled();
    expect(detail?.evidence[0]).toMatchObject({
      variableType: 'TEMPERATURE_C',
      criticalThreshold: 23,
      ruleId: 'zone-rule-crit',
      operator: 'GREATER_THAN_OR_EQUAL',
      ruleHistorical: false,
    });
    expect(detail?.currentEvidence).toMatchObject({
      warningThreshold: 20,
      criticalThreshold: 23,
    });
    expect(detail?.currentCondition).toBe('Normal');
  });

  it('distinguishes a superseded historical rule from a later-modified effective zone threshold', async () => {
    const modifiedEffectiveRule: DetectionRuleRecord = {
      ruleId: 'zone-rule-new',
      riskTypeCode: 'FIRE',
      severityCode: 'Critical',
      condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 50 },
      status: 'ACTIVE',
    };
    const originalHistoricalRule: DetectionRuleRecord = {
      ruleId: 'zone-rule-old',
      riskTypeCode: 'FIRE',
      severityCode: 'Critical',
      condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 23 },
      status: 'INACTIVE',
    };
    const { facade, risk } = buildFacade({
      detectionRuleId: 'zone-rule-old',
      effectiveZoneRules: [modifiedEffectiveRule],
      historicalRule: originalHistoricalRule,
      currentTemperature: 30,
    });

    const detail = await firstValueFrom(facade.loadDetail('inc-1'));

    expect(risk.getDetectionRuleById).toHaveBeenCalledWith('zone-rule-old');
    expect(detail?.evidence[0]).toMatchObject({
      criticalThreshold: 23,
      ruleId: 'zone-rule-old',
      operator: 'GREATER_THAN_OR_EQUAL',
      ruleHistorical: true,
    });
    expect(detail?.currentEvidence?.criticalThreshold).toBe(50);
  });

  it('does not present a modified effective threshold as the original threshold when the historical rule cannot be retrieved', async () => {
    const modifiedEffectiveRule: DetectionRuleRecord = {
      ruleId: 'zone-rule-new',
      riskTypeCode: 'FIRE',
      severityCode: 'Critical',
      condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 50 },
      status: 'ACTIVE',
    };
    const { facade } = buildFacade({
      detectionRuleId: 'zone-rule-missing',
      effectiveZoneRules: [modifiedEffectiveRule],
      historicalRule: undefined,
      currentTemperature: 30,
    });

    const detail = await firstValueFrom(facade.loadDetail('inc-1'));

    expect(detail?.evidence[0].criticalThreshold).toBeUndefined();
    expect(detail?.evidence[0].ruleId).toBeUndefined();
    expect(detail?.currentEvidence?.criticalThreshold).toBe(50);
  });
});
