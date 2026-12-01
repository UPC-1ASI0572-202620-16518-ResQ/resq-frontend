import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';
import { AlertDetailPage } from './alerts.pages';
import { AlertWorkspaceDetail, AlertWorkspaceFacade } from './alert-workspace.facade';
import { ZoneThresholdsService } from '../../shared/sensors/zone-thresholds.service';
import { TranslatePageDirective } from '../../shared/directives/translate-page.directive';
import { mapAlertResourceDto } from './data-access/alert.mapper';

@Component({ standalone: true, imports: [AlertDetailPage, TranslatePageDirective],
  template: '<div resqTranslatePage><resq-alert-detail /></div>' })
class TranslatedAlertHost {}

describe('Alert detail severity from the API', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });

  it.each([
    ['Critical', 'en', 'Critical'], ['Warning', 'en', 'Warning'], ['Info', 'en', 'Info'],
    ['Critical', 'es', 'Crítico'], ['Warning', 'es', 'Advertencia'], ['Info', 'es', 'Información'],
  ])('renders %s in %s without a fixed warning description', async (severity, language, label) => {
    localStorage.setItem('resq-language', language);
    const alert = mapAlertResourceDto({ alertId: 'fixture-alert', organizationId: 'fixture-org',
      context: { riskDetectionId: 'fixture-risk', riskTypeCode: 'FIRE', severityCode: severity,
        detectedAt: '2026-12-01T12:00:00Z' },
      generatedAt: '2026-12-01T12:00:00Z', deliveries: [], status: 'ACTIVE' });
    const detail: AlertWorkspaceDetail = { id: alert.alertId, alert, riskDetectionId: 'fixture-risk',
      riskTypeCode: 'FIRE', riskTypeLabel: 'Fire', title: `Fire ${severity.toLowerCase()} alert`,
      description: `${severity} risk threshold matched according to Risk Detection.`,
      severity: alert.context.severityCode, status: 'ACTIVE', detectedAt: alert.context.detectedAt,
      generatedAt: alert.generatedAt, location: { buildingName: 'Test building', zoneName: 'Test zone', available: true },
      delivery: { status: 'PENDING', delivered: 0, pending: 0, failed: 0, label: 'No deliveries' },
      evidence: [], responseExecutions: [] };
    TestBed.configureTestingModule({ imports: [TranslatedAlertHost], providers: [provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ alertId: alert.alertId }) } } },
      { provide: MatSnackBar, useValue: { open: vi.fn() } },
      { provide: ZoneThresholdsService, useValue: { rulesFor: () => [] } },
      { provide: AlertWorkspaceFacade, useValue: { detail: signal(detail), loading: signal(false),
        error: signal(undefined), loadDetail: () => of(detail) } },
    ] });
    const fixture = TestBed.createComponent(TranslatedAlertHost);
    fixture.detectChanges();
    await fixture.whenStable();
    const context = fixture.nativeElement.querySelector('.context-card p') as HTMLElement;
    expect(context.textContent).toContain(label);
    const aside = fixture.nativeElement.querySelector('.incident-card .inline-empty') as HTMLElement;
    expect(aside.textContent).not.toContain('warning threshold was exceeded');
    expect(fixture.nativeElement.textContent).not.toContain('Warning Alert. Actor: SYSTEM.');
  });
});
