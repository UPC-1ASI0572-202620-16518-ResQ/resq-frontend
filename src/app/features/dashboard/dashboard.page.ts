import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { EMPTY, catchError, exhaustMap, timer } from 'rxjs';
import {
  ChartThreshold,
  DoughnutChartComponent,
  EmptyStateComponent,
  KpiCardComponent,
  LineChartComponent,
  StatusBadgeComponent,
} from '../../shared/ui/ui.components';
import { AnalyticsWorkspaceFacade } from '../analytics/analytics-workspace.facade';
import { SensorBoardComponent } from '../../shared/sensors/sensor-board.component';
import { ZoneThresholdsService } from '../../shared/sensors/zone-thresholds.service';
import {
  latestByVariable,
  normalizeVariable,
  relativeTime,
  seriesFor,
  thresholdsFor,
} from '../../shared/sensors/sensor-insight';
import { monitoringUnitLabel, monitoringVariableLabel } from '../monitoring/monitoring-presentation';
import { DeviceWorkspaceRow } from '../devices/device-workspace.facade';

type TrendWindow = '1h' | '24h' | '7d';
type TrendVariable = 'TEMPERATURE_C' | 'HUMIDITY' | 'GAS_ADC';

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };

@Component({
  selector: 'resq-dashboard-page',
  standalone: true,
  imports: [RouterLink, MatIconModule, KpiCardComponent, DoughnutChartComponent, LineChartComponent, StatusBadgeComponent, EmptyStateComponent, SensorBoardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss'],
})
export class DashboardPage implements OnInit {
  readonly analytics = inject(AnalyticsWorkspaceFacade);
  private readonly zoneThresholds = inject(ZoneThresholdsService);
  private readonly destroyRef = inject(DestroyRef);

  /** Re-evaluated on every refresh so "x min ago" labels stay honest. */
  readonly now = signal(Date.now());
  readonly lastSync = signal<Date | undefined>(undefined);

  /* ---------- Headline state ---------- */
  readonly activeAlerts = computed(() => this.analytics.alerts()
    .filter((item) => item.status === 'ACTIVE')
    .sort((a, b) =>
      (SEVERITY_RANK[a.severity.toUpperCase()] ?? 3) - (SEVERITY_RANK[b.severity.toUpperCase()] ?? 3)
      || b.generatedAt.getTime() - a.generatedAt.getTime()));
  readonly criticalAlerts = computed(() => this.activeAlerts().filter((item) => item.severity.toUpperCase() === 'CRITICAL').length);
  readonly openIncidents = computed(() => this.analytics.incidents()
    .filter((row) => row.incident.status === 'ACTIVE' || row.incident.status === 'IN_PROGRESS'));
  readonly onlineDevices = computed(() => this.analytics.devices().filter((row) => row.connection?.status === 'ONLINE').length);
  readonly offlineDevices = computed(() => this.analytics.devices().filter((row) => row.connection && row.connection.status !== 'ONLINE').length);
  readonly weakSignalDevices = computed(() => this.analytics.devices()
    .filter((row) => row.connection?.status === 'ONLINE' && row.connection.signalStrength !== undefined && row.connection.signalStrength < -75).length);
  readonly unknownDevices = computed(() => this.analytics.devices().filter((row) => !row.connection).length);
  readonly totalZones = computed(() => this.analytics.buildings().reduce((total, building) => total + building.zones.length, 0));

  readonly overall = computed<'critical' | 'warning' | 'normal' | 'empty'>(() => {
    if (!this.analytics.buildings().length && !this.analytics.devices().length) return 'empty';
    if (this.criticalAlerts() > 0) return 'critical';
    if (this.activeAlerts().length > 0 || this.openIncidents().length > 0 || this.offlineDevices() > 0) return 'warning';
    return 'normal';
  });

  readonly headline = computed(() => {
    switch (this.overall()) {
      case 'critical': return 'Critical situation in progress';
      case 'warning': return 'Some situations need attention';
      case 'empty': return 'Your workspace is ready';
      default: return 'All monitored spaces are normal';
    }
  });

  readonly summary = computed(() => {
    if (this.overall() === 'empty') return 'Register a building and its IoT devices to start monitoring.';
    const parts: string[] = [];
    if (this.activeAlerts().length) parts.push(`${this.activeAlerts().length} active alerts`);
    if (this.openIncidents().length) parts.push(`${this.openIncidents().length} open incidents`);
    if (this.offlineDevices()) parts.push(`${this.offlineDevices()} devices offline`);
    return parts.length ? parts.join(' · ') : 'No active alerts, no open incidents and every reporting device is online.';
  });

  /* ---------- Live conditions ---------- */
  readonly sensorDevices = computed(() => {
    const latest = new Map<string, number>();
    for (const item of this.analytics.measurements()) {
      latest.set(item.deviceId, Math.max(latest.get(item.deviceId) ?? 0, item.measuredAt.getTime()));
    }
    return this.analytics.devices()
      .filter((row) => latest.has(row.catalog.id) || this.measurementVariables(row).length)
      .sort((a, b) => (latest.get(b.catalog.id) ?? 0) - (latest.get(a.catalog.id) ?? 0));
  });
  private readonly pickedDeviceId = signal<string | undefined>(undefined);
  readonly selectedDevice = computed<DeviceWorkspaceRow | undefined>(() => {
    const rows = this.sensorDevices();
    return rows.find((row) => row.catalog.id === this.pickedDeviceId()) ?? rows[0];
  });
  readonly selectedMeasurements = computed(() => {
    const id = this.selectedDevice()?.catalog.id;
    return id ? this.analytics.measurements().filter((item) => item.deviceId === id) : [];
  });
  readonly selectedVariables = computed(() => {
    const row = this.selectedDevice();
    return row ? this.measurementVariables(row) : [];
  });
  readonly selectedLastReading = computed(() => {
    const values = [...latestByVariable(this.selectedMeasurements()).values()];
    return values.sort((a, b) => b.measuredAt.getTime() - a.measuredAt.getTime())[0]?.measuredAt;
  });

  /* ---------- Trend ---------- */
  readonly trendWindow = signal<TrendWindow>('24h');
  readonly trendVariable = signal<TrendVariable>('TEMPERATURE_C');
  readonly trendWindows: Array<{ value: TrendWindow; label: string }> = [
    { value: '1h', label: '1 h' },
    { value: '24h', label: '24 h' },
    { value: '7d', label: '7 d' },
  ];
  readonly trendVariables: Array<{ value: TrendVariable; label: string; icon: string }> = [
    { value: 'TEMPERATURE_C', label: 'Temperature', icon: 'thermostat' },
    { value: 'HUMIDITY', label: 'Humidity', icon: 'water_drop' },
    { value: 'GAS_ADC', label: 'Gas', icon: 'air' },
  ];
  readonly trendSeries = computed(() => {
    const hours = this.trendWindow() === '1h' ? 1 : this.trendWindow() === '24h' ? 24 : 168;
    const from = new Date(this.now() - hours * 3_600_000);
    return seriesFor(this.selectedMeasurements(), this.trendVariable(), from);
  });
  readonly trendLabels = computed(() => this.trendSeries().map((item) => this.trendWindow() === '7d'
    ? item.measuredAt.toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit' })
    : item.measuredAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
  readonly trendValues = computed(() => this.trendSeries().map((item) => item.measurementValue.value));
  readonly trendUnit = computed(() => {
    const item = this.trendSeries().at(-1);
    return item ? monitoringUnitLabel(item.variableType, item.measurementValue.unit) : '';
  });
  readonly trendLabel = computed(() => monitoringVariableLabel(this.trendVariable()));
  readonly trendThresholds = computed<ChartThreshold[]>(() => {
    const thresholds = thresholdsFor(this.trendVariable(), this.zoneThresholds.rulesFor(this.selectedDevice()?.location.zoneId));
    const items: ChartThreshold[] = [];
    if (thresholds.warning !== undefined) items.push({ label: 'Caution', value: thresholds.warning, tone: 'warning' });
    if (thresholds.critical !== undefined) items.push({ label: 'Danger', value: thresholds.critical, tone: 'critical' });
    return items;
  });
  readonly trendStats = computed(() => {
    const values = this.trendValues();
    if (!values.length) return undefined;
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    const digits = this.trendVariable() === 'GAS_ADC' ? 0 : 1;
    return {
      min: Math.min(...values).toFixed(digits),
      avg: avg.toFixed(digits),
      max: Math.max(...values).toFixed(digits),
      count: values.length,
    };
  });

  /* ---------- Buildings & incidents ---------- */
  readonly buildingHealth = computed(() => this.analytics.buildings().map((building) => {
    const alerts = this.activeAlerts().filter((alert) => alert.location.buildingId === building.id);
    const devices = this.analytics.devices().filter((row) => row.location.buildingId === building.id);
    const online = devices.filter((row) => row.connection?.status === 'ONLINE').length;
    const critical = alerts.some((alert) => alert.severity.toUpperCase() === 'CRITICAL');
    const status = critical ? 'Critical' : alerts.length ? 'Warning' : 'Normal';
    return {
      id: building.id,
      name: building.name,
      code: building.buildingCode,
      zones: building.zones.length,
      alerts: alerts.length,
      devices: devices.length,
      online,
      status,
    };
  }).sort((a, b) => b.alerts - a.alerts));

  readonly recentIncidents = computed(() => [...this.analytics.incidents()]
    .sort((a, b) => b.incident.createdAt.getTime() - a.incident.createdAt.getTime())
    .slice(0, 4));

  readonly fleetValues = computed(() => [
    this.onlineDevices() - this.weakSignalDevices(),
    this.weakSignalDevices(),
    this.offlineDevices(),
    this.unknownDevices(),
  ]);

  ngOnInit(): void {
    timer(0, 30_000).pipe(
      exhaustMap(() => this.analytics.load().pipe(catchError(() => EMPTY))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => {
      this.now.set(Date.now());
      this.lastSync.set(new Date());
    });
  }

  selectDevice(id: string): void { this.pickedDeviceId.set(id); }

  ago(date: Date | undefined): string { return relativeTime(date, this.now()); }

  partialErrorMessage(): string { return this.analytics.partialErrors().map((issue) => issue.message).join(' '); }

  severityIcon(severity: string): string {
    const value = severity.toUpperCase();
    return value === 'CRITICAL' ? 'error' : value === 'WARNING' ? 'warning' : 'info';
  }

  deviceLocation(row: DeviceWorkspaceRow | undefined): string {
    if (!row) return '';
    return [row.location.buildingName, row.location.floorLabel, row.location.zoneName].filter(Boolean).join(' · ');
  }

  private measurementVariables(row: DeviceWorkspaceRow): string[] {
    return row.catalog.capabilities
      .filter((capability) => capability.kind === 'MEASUREMENT')
      .map((capability) => normalizeVariable(capability.code));
  }
}
