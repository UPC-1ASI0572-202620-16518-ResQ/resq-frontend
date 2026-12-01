import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { signal } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { SpaceDetailPage } from './spaces.pages';
import { BuildingStoreService } from '../../core/services/building-store.service';
import { SpaceService } from '../../core/services/data.services';
import { LanguageService } from '../../core/services/language.service';
import { TranslatePageDirective } from '../../shared/directives/translate-page.directive';
import { ZoneThresholdsService } from '../../shared/sensors/zone-thresholds.service';
import { AlertWorkspaceFacade } from '../alerts/alert-workspace.facade';
import { DEVICE_GATEWAY, DeviceCatalogRecord } from '../devices/data-access/device.gateway';
import { MONITORING_GATEWAY, ZoneMonitoringProfile, ZoneMonitoringRuleInput } from '../monitoring/data-access/monitoring.gateway';
import { mapZoneMonitoringProfileRequest } from '../monitoring/data-access/monitoring-profile.mapper';
import { DetectionRuleRecord } from '../risk-detection/data-access/risk-detection.gateway';
import { Building, Device } from '../../core/models/resq.models';

@Component({
  standalone: true,
  imports: [SpaceDetailPage, TranslatePageDirective],
  template: `<div resqTranslatePage><resq-space-detail /></div>`,
})
class TranslatedSpaceDetailHost {}

describe('SpaceDetailPage monitoring configuration', () => {
  const zoneId = '7f05274d-fea1-4e04-b26b-ecfdb03bed4f';
  const temperatureRule: DetectionRuleRecord = {
    ruleId: 'original-temperature-rule',
    riskTypeCode: 'FIRE',
    severityCode: 'Critical',
    condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN', threshold: 12 },
    status: 'ACTIVE',
  };

  afterEach(() => {
    localStorage.removeItem('resq-language');
    TestBed.resetTestingModule();
  });

  function setup(options: {
    language?: 'en' | 'es';
    profile?: ZoneMonitoringProfile;
    devices?: Device[];
    catalogDevices?: DeviceCatalogRecord[];
  } = {}) {
    localStorage.setItem('resq-language', options.language ?? 'en');
    const savedCalls: Array<{ zoneId: string; rules: ZoneMonitoringRuleInput[] }> = [];
    const currentProfile: ZoneMonitoringProfile = options.profile ?? {
      zoneId,
      source: 'GLOBAL_FALLBACK',
      rules: [],
    };
    const deviceGateway = {
      getDevices: vi.fn(() =>
        of({
          items: options.catalogDevices ?? [],
          page: 0,
          size: 100,
          totalElements: (options.catalogDevices ?? []).length,
          totalPages: 1,
        }),
      ),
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

    const snackBar = { open: vi.fn() };
    TestBed.configureTestingModule({
      imports: [TranslatedSpaceDetailHost],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ spaceId: zoneId }) } } },
        { provide: MONITORING_GATEWAY, useValue: monitoringGateway },
        { provide: DEVICE_GATEWAY, useValue: deviceGateway },
        { provide: SpaceService, useValue: { updateConfiguration: vi.fn() } },
        { provide: AlertWorkspaceFacade, useValue: { rows: signal([]).asReadonly(), loadAlerts: vi.fn(() => of([])) } },
        { provide: MatSnackBar, useValue: snackBar },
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

    return {
      fixture,
      page,
      monitoringGateway,
      deviceGateway,
      savedCalls,
      snackBar,
      zoneThresholds: TestBed.inject(ZoneThresholdsService),
      language: TestBed.inject(LanguageService),
    };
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

  it('lists only MEASUREMENT capabilities with labels and units, avoids ALERT_FLAG default, and supports non-ESP32 devices', async () => {
    const customDevice = sampleEsp32Device(zoneId);
    customDevice.capabilities.push(
      { id: 'c7', code: 'CO2_PPM', name: 'CO2', kind: 'MEASUREMENT', category: 'SENSOR', hardware: 'MH-Z19', unit: 'PPM' },
      { id: 'c8', code: 'ALARM_BUZZER', name: 'Buzzer', kind: 'ACTUATION', category: 'ACTUATOR', hardware: 'Buzzer' },
    );
    const { fixture, page } = setup({ language: 'es', devices: [customDevice] });
    await Promise.resolve();
    fixture.detectChanges();

    expect(page.availableVariableTypes()).toEqual([
      'TEMPERATURE_C',
      'HUMIDITY',
      'GAS_ADC',
      'MOTION',
      'WIFI_RSSI',
      'CO2_PPM',
      'ALERT_FLAG',
    ]);
    expect(page.ruleVariableType).toBe('TEMPERATURE_C');

    const select = fixture.nativeElement.querySelector('select[name="variableType"]') as HTMLSelectElement;
    const labels = Array.from(select.options).map((option) => option.textContent?.trim());
    expect(labels).toEqual([
      'Temperatura — TEMPERATURE_C — °C',
      'Humedad — HUMIDITY — %',
      'Nivel de gas — GAS_ADC — ADC',
      'Movimiento — MOTION — Boolean',
      'Señal Wi-Fi — WIFI_RSSI — dBm',
      'CO2 PPM — CO2_PPM — PPM',
      'Bandera de alerta — ALERT_FLAG — Boolean',
    ]);
  });

  it('hydrates real zone capabilities via DeviceGateway on direct zone URL entry', async () => {
    const { fixture, page, deviceGateway } = setup({
      language: 'en',
      devices: [],
      catalogDevices: [sampleCatalogDevice(zoneId)],
    });
    await Promise.resolve();
    fixture.detectChanges();

    expect(deviceGateway.getDevices).toHaveBeenCalledWith({ zoneId }, { page: 0, size: 100 });
    expect(page.availableVariableTypes()).toEqual([
      'TEMPERATURE_C',
      'HUMIDITY',
      'GAS_ADC',
      'MOTION',
      'WIFI_RSSI',
      'ALERT_FLAG',
    ]);
    expect(page.ruleVariableType).toBe('TEMPERATURE_C');
  });

  it('offers known risk types, supports custom codes, does not classify MOTION as GAS_LEAK, and explains ALERT_FLAG', async () => {
    const { fixture, page, savedCalls } = setup({
      language: 'es',
      profile: {
        zoneId,
        source: 'ZONE_OVERRIDE',
        rules: [
          {
            ruleId: 'existing-custom',
            riskTypeCode: 'HIGH_TEMPERATURE',
            severityCode: 'Warning',
            condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 35 },
            status: 'ACTIVE',
          },
        ],
      },
    });
    await Promise.resolve();
    fixture.detectChanges();

    expect(page.availableRiskTypes()).toEqual(['FIRE', 'GAS_LEAK', 'EARTHQUAKE', 'HIGH_TEMPERATURE']);
    const variableSelect = fixture.nativeElement.querySelector('select[name="variableType"]') as HTMLSelectElement;
    variableSelect.value = 'MOTION';
    variableSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(page.ruleRiskType).toBe('');

    variableSelect.value = 'ALERT_FLAG';
    variableSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('bandera agregada');

    const riskSelect = fixture.nativeElement.querySelector('select[name="riskTypePreset"]') as HTMLSelectElement;
    riskSelect.value = '__CUSTOM__';
    riskSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[name="riskTypeCode"]')).not.toBeNull();
    page.ruleRiskType = 'INTRUSION_CHECK';
    page.ruleVariableType = 'MOTION';
    page.ruleSeverity = 'Warning';
    page.ruleThreshold = 1;
    page.createRule();

    expect(savedCalls).toHaveLength(1);
    expect(savedCalls[0].rules).toEqual([
      {
        riskTypeCode: 'HIGH_TEMPERATURE',
        severityCode: 'Warning',
        variableType: 'TEMPERATURE_C',
        operator: 'GREATER_THAN_OR_EQUAL',
        threshold: 35,
      },
      {
        riskTypeCode: 'INTRUSION_CHECK',
        severityCode: 'Warning',
        variableType: 'MOTION',
        operator: 'GREATER_THAN_OR_EQUAL',
        threshold: 1,
      },
    ]);
  });

  it('prefills all fields and cancels without saving', async () => {
    const { fixture, page, savedCalls } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] },
    });
    page.closeRuleForm();
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const edit = root.querySelector<HTMLButtonElement>('.rule-list button.rule-secondary')!;
    edit.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const form = root.querySelector<HTMLFormElement>('.rule-form')!;
    const value = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value;
    expect(value('riskTypePreset')).toBe('FIRE');
    expect(value('severityCode')).toBe('Critical');
    expect(value('variableType')).toBe('TEMPERATURE_C');
    expect(value('operator')).toBe('GREATER_THAN');
    expect(value('threshold')).toBe('12');
    expect(form.querySelector('[type="submit"]')?.textContent).toContain('Save changes');
    expect(form.getAttribute('aria-describedby')).toBe('zone-rule-history-note');
    expect(root.querySelector('#zone-rule-history-note')?.textContent).toContain('Earlier incidents retain the rule and evidence');

    form.querySelector<HTMLButtonElement>('[type="button"]')!.click();
    fixture.detectChanges();
    expect(root.querySelector('.rule-form')).toBeNull();
    expect(root.querySelector('#zone-rule-history-note')).toBeNull();
    expect(page.rules()).toEqual([temperatureRule]);
    expect(savedCalls).toEqual([]);
  });

  it.each([false, true])('replaces the selected rule and preserves other definitions (multiple rules: %s)', (multiple) => {
    const other: DetectionRuleRecord = {
      ruleId: 'humidity-rule',
      riskTypeCode: 'CUSTOM_HUMIDITY_RISK',
      severityCode: 'Warning',
      condition: { variableType: 'HUMIDITY', operator: 'GREATER_THAN_OR_EQUAL', threshold: 90 },
      status: 'ACTIVE',
    };
    const { page, savedCalls, zoneThresholds } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: multiple ? [other, temperatureRule] : [temperatureRule] },
    });
    page.editRule(temperatureRule);
    page.ruleSeverity = 'Warning';
    page.ruleOperator = 'GREATER_THAN_OR_EQUAL';
    page.ruleThreshold = 40.25;
    page.createRule();

    expect(savedCalls).toEqual([{
      zoneId,
      rules: [
        ...(multiple ? [{ riskTypeCode: other.riskTypeCode, severityCode: other.severityCode, ...other.condition }] : []),
        {
          riskTypeCode: 'FIRE', severityCode: 'Warning', variableType: 'TEMPERATURE_C',
          operator: 'GREATER_THAN_OR_EQUAL', threshold: 40.25,
        },
      ],
    }]);
    expect(page.rules().at(-1)?.ruleId).not.toBe(temperatureRule.ruleId);
    expect(zoneThresholds.rulesFor(zoneId)).toEqual(page.rules());
    expect(page.showRuleForm()).toBe(false);
  });

  it('blocks concurrent saves until PUT confirms, preserves two rules for TEMPERATURE_C, and updates ZoneThresholdsService cache', () => {
    const firstPut$ = new Subject<ZoneMonitoringProfile>();
    const secondPut$ = new Subject<ZoneMonitoringProfile>();
    const thirdPut$ = new Subject<ZoneMonitoringProfile>();
    const { page, monitoringGateway, zoneThresholds } = setup({ language: 'en' });
    monitoringGateway.saveZoneProfile
      .mockReturnValueOnce(firstPut$)
      .mockReturnValueOnce(secondPut$)
      .mockReturnValueOnce(thirdPut$);

    // 1) Start saving Warning 20 and verify a concurrent save is blocked until PUT resolves.
    page.ruleRiskType = 'FIRE';
    page.ruleSeverity = 'Warning';
    page.ruleVariableType = 'TEMPERATURE_C';
    page.ruleThreshold = 20;
    page.createRule();
    expect(page.ruleBusy()).toBe(true);

    page.ruleSeverity = 'Critical';
    page.ruleThreshold = 23;
    page.createRule();
    expect(monitoringGateway.saveZoneProfile).toHaveBeenCalledTimes(1);

    const afterWarning: ZoneMonitoringProfile = {
      zoneId,
      source: 'ZONE_OVERRIDE',
      rules: [{
        ruleId: 'r-warn',
        riskTypeCode: 'FIRE',
        severityCode: 'Warning',
        condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 20 },
        status: 'ACTIVE',
      }],
    };
    firstPut$.next(afterWarning);
    firstPut$.complete();

    expect(page.ruleBusy()).toBe(false);
    expect(page.profileSource()).toBe('ZONE_OVERRIDE');
    expect(page.rules()).toHaveLength(1);
    expect(zoneThresholds.rulesFor(zoneId)).toHaveLength(1);
    expect(monitoringGateway.getZoneProfile).toHaveBeenCalledTimes(1);

    // 2) Add Critical 23 and verify both rules are preserved.
    page.ruleRiskType = 'FIRE';
    page.ruleSeverity = 'Critical';
    page.ruleVariableType = 'TEMPERATURE_C';
    page.ruleThreshold = 23;
    page.createRule();
    expect(monitoringGateway.saveZoneProfile).toHaveBeenLastCalledWith(zoneId, [
      { riskTypeCode: 'FIRE', severityCode: 'Warning', variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 20 },
      { riskTypeCode: 'FIRE', severityCode: 'Critical', variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 23 },
    ]);

    const afterCritical: ZoneMonitoringProfile = {
      zoneId,
      source: 'ZONE_OVERRIDE',
      rules: [
        afterWarning.rules[0],
        {
          ruleId: 'r-crit',
          riskTypeCode: 'FIRE',
          severityCode: 'Critical',
          condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 23 },
          status: 'ACTIVE',
        },
      ],
    };
    secondPut$.next(afterCritical);
    secondPut$.complete();

    expect(page.rules()).toHaveLength(2);
    expect(zoneThresholds.rulesFor(zoneId)).toHaveLength(2);

    // 3) Removing one rule updates cached thresholds as well.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    page.toggleRule(afterCritical.rules[0]);
    thirdPut$.next({ zoneId, source: 'ZONE_OVERRIDE', rules: [afterCritical.rules[1]] });
    thirdPut$.complete();

    expect(page.rules()).toHaveLength(1);
    expect(zoneThresholds.rulesFor(zoneId).map((r) => r.ruleId)).toEqual(['r-crit']);

    // Explicit cache invalidation clears entry and forces a fresh GET on next read.
    zoneThresholds.invalidate(zoneId);
    expect(zoneThresholds.rulesFor(zoneId)).toEqual([]);
  });

  it('recovers cleanly on HTTP save errors without discarding existing rules', () => {
    const existingRule = {
      ruleId: 'r-existing',
      riskTypeCode: 'FIRE',
      severityCode: 'Warning',
      condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL' as const, threshold: 20 },
      status: 'ACTIVE' as const,
    };
    const { page, monitoringGateway, snackBar } = setup({
      language: 'en',
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [existingRule] },
    });
    monitoringGateway.saveZoneProfile.mockReturnValueOnce(
      throwError(() => ({ status: 400, message: 'Invalid threshold rule.' })),
    );

    page.editRule(existingRule);
    page.ruleSeverity = 'Critical';
    page.ruleVariableType = 'TEMPERATURE_C';
    page.ruleThreshold = 23;
    page.createRule();

    expect(page.ruleBusy()).toBe(false);
    expect(page.rules()).toEqual([existingRule]);
    expect(page.ruleError()).toBe('The server rejected the rule. Check the codes, operator and threshold.');
    expect(page.showRuleForm()).toBe(true);
    expect(page.editingRuleId()).toBe(existingRule.ruleId);
    expect(page.ruleThreshold).toBe(23);
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it.each([
    { ruleThreshold: Infinity },
    { ruleRiskType: 'INVALID-CODE' },
    { ruleVariableType: 'ALARM_BUZZER' },
    { ruleOperator: 'UNKNOWN' },
    { ruleSeverity: 'Severe' },
  ])('keeps invalid edits in the form without saving (%j)', (change) => {
    const { page, savedCalls } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] },
    });
    page.editRule(temperatureRule);
    Object.assign(page, change);
    page.createRule();
    expect(savedCalls).toEqual([]);
    expect(page.showRuleForm()).toBe(true);
    expect(page.ruleError()).toBeTruthy();
  });

  it('prevents removal of the last rule and keeps editing available', () => {
    const { fixture, page, savedCalls } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] },
    });
    page.closeRuleForm();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLButtonElement>('.rule-list button.rule-danger')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('.rule-list button.rule-secondary')?.disabled).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('A zone profile must keep at least one rule.');
    page.toggleRule(temperatureRule);
    expect(savedCalls).toEqual([]);
  });

  it('shows an actual unit and leaves an unknown measurement without a unit', () => {
    const unknownRule: DetectionRuleRecord = {
      ...temperatureRule,
      ruleId: 'unknown-variable-rule',
      condition: { variableType: 'CUSTOM_LEVEL', operator: 'LESS_THAN_OR_EQUAL', threshold: -3.5 },
    };
    const { fixture } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule, unknownRule] },
    });
    const cards = fixture.nativeElement.querySelectorAll('.rule-list article') as NodeListOf<HTMLElement>;
    expect(cards[0].querySelector('.rule-measurement b span')?.textContent?.trim()).toBe('> 12 °C');
    expect(cards[0].querySelector('.rule-trace code')?.textContent).toBe(temperatureRule.ruleId);
    expect(cards[1].querySelector('.rule-measurement b span')?.textContent?.trim()).toBe('≤ -3.5');
    expect(cards[1].querySelector('.rule-measurement code')?.textContent).toBe('CUSTOM_LEVEL');
  });

  it('requires a profile reload after an unconfirmed replacement and preserves the edit', () => {
    const { page, monitoringGateway, snackBar } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] },
    });
    monitoringGateway.saveZoneProfile.mockReturnValueOnce(of({ zoneId, source: 'ZONE_OVERRIDE', rules: [] }));
    page.editRule(temperatureRule);
    page.ruleThreshold = 40;
    page.createRule();
    expect(page.profileUnconfirmed()).toBe(true);
    expect(page.rules()).toEqual([temperatureRule]);
    expect(page.ruleThreshold).toBe(40);
    expect(snackBar.open).not.toHaveBeenCalled();
    page.createRule();
    expect(monitoringGateway.saveZoneProfile).toHaveBeenCalledTimes(1);
    page.loadRules();
    expect(page.profileUnconfirmed()).toBe(false);
    expect(page.ruleThreshold).toBe(40);
  });

  it('keeps the confirmed edit when an older cache request responds afterward', async () => {
    const { page, monitoringGateway, zoneThresholds } = setup({
      profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] },
    });
    const stale$ = new Subject<ZoneMonitoringProfile>();
    monitoringGateway.getZoneProfile.mockReturnValueOnce(stale$);
    zoneThresholds.invalidate(zoneId);
    zoneThresholds.rulesFor(zoneId);
    await Promise.resolve();
    expect(monitoringGateway.getZoneProfile).toHaveBeenCalledTimes(2);

    page.editRule(temperatureRule);
    page.ruleThreshold = 40;
    page.createRule();
    stale$.next({ zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] });
    stale$.complete();
    expect(zoneThresholds.rulesFor(zoneId)[0].condition.threshold).toBe(40);
  });

  it('renders complete professional Spanish terminology and distinguishes ZONE_OVERRIDE from GLOBAL_FALLBACK', async () => {
    const { fixture, page } = setup({
      language: 'es',
      profile: {
        zoneId,
        source: 'ZONE_OVERRIDE',
        rules: [{
          ruleId: 'r-1',
          riskTypeCode: 'FIRE',
          severityCode: 'Warning',
          condition: { variableType: 'TEMPERATURE_C', operator: 'GREATER_THAN_OR_EQUAL', threshold: 20 },
          status: 'ACTIVE',
        }],
      },
    });
    page.showRuleForm.set(false);
    fixture.detectChanges();
    await Promise.resolve();

    let text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Agregar regla');
    expect(text).toContain('Reglas específicas de la zona activas para laboratorio2 (ZONE_OVERRIDE).');
    expect(text).toContain('Eliminar regla');
    expect(text).not.toContain('No global detection rules');

    page.showRuleForm.set(true);
    fixture.detectChanges();
    await Promise.resolve();
    text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Tipo de riesgo');
    expect(text).toContain('Severidad');
    expect(text).toContain('Variable de medición');
    expect(text).toContain('Operador');
    expect(text).toContain('Umbral (°C)');
    expect(text).toContain('Guardar perfil de monitoreo');
  });

  it.each([
    ['en', 'Edit rule', 'Save changes', 'Operator'],
    ['es', 'Editar regla', 'Guardar cambios', 'Operador'],
  ] as const)('renders rule editing in %s and sends canonical wire values', async (language, edit, save, operator) => {
    const { fixture, page, savedCalls } = setup({
      language, profile: { zoneId, source: 'ZONE_OVERRIDE', rules: [temperatureRule] },
    });
    page.editRule(temperatureRule);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const form = fixture.nativeElement.querySelector('.rule-form') as HTMLFormElement;
    expect(fixture.nativeElement.querySelector('#zone-rule-form-title').textContent).toBe(edit);
    expect(form.querySelector('[type="submit"]')?.textContent).toBe(save);
    expect(form.querySelector('select[name="operator"]')?.parentElement?.textContent).toContain(operator);
    if (language === 'es') {
      expect(fixture.nativeElement.querySelector('#zone-rule-history-note').textContent).toBe(
        'Los cambios se aplican al perfil vigente. Los incidentes anteriores conservan la regla y evidencia que originaron su detección.',
      );
    }

    page.ruleSeverity = 'Warning';
    page.ruleOperator = 'LESS_THAN_OR_EQUAL';
    page.ruleThreshold = 23.75;
    page.createRule();
    expect(mapZoneMonitoringProfileRequest(savedCalls[0].rules)).toEqual({ rules: [{
      riskTypeCode: 'FIRE',
      severityCode: 'Warning',
      variableType: 'TEMPERATURE_C',
      operator: 'LessThanOrEqual',
      threshold: 23.75,
    }] });
  });
});

function sampleCatalogDevice(zoneId: string): DeviceCatalogRecord {
  return {
    id: 'b4dbe062-1236-4ff9-9ce4-eddd0e244f4d',
    organizationId: 'org-1',
    deviceCode: 'ESP32_RESQ_01',
    name: 'ESP32_RESQ_01',
    specifications: { manufacturer: 'Espressif', model: 'ESP32' },
    assignment: { buildingId: 'building-1', zoneId },
    administrativeStatus: 'ACTIVE',
    capabilities: [
      { id: 'c1', code: 'ALERT_FLAG', kind: 'MEASUREMENT', unit: 'BOOLEAN' },
      { id: 'c2', code: 'TEMPERATURE_C', kind: 'MEASUREMENT', unit: 'C' },
      { id: 'c3', code: 'HUMIDITY', kind: 'MEASUREMENT', unit: 'PERCENT' },
      { id: 'c4', code: 'GAS_ADC', kind: 'MEASUREMENT', unit: 'ADC' },
      { id: 'c5', code: 'MOTION', kind: 'MEASUREMENT', unit: 'BOOLEAN' },
      { id: 'c6', code: 'WIFI_RSSI', kind: 'MEASUREMENT', unit: 'DBM' },
      { id: 'c7', code: 'SIREN', kind: 'ACTUATION' },
    ],
    createdAt: new Date(0),
    updatedAt: new Date(0),
    version: 1,
  };
}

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
