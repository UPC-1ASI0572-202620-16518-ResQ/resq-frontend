import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import {
  BarChartComponent,
  ChartThreshold,
  DoughnutChartComponent,
  EmptyStateComponent,
  KpiCardComponent,
  LineChartComponent,
  LoadingStateComponent,
  StatusBadgeComponent,
} from '../../shared/ui/ui.components';
import { AnalyticsWorkspaceFacade } from './analytics-workspace.facade';
import { ZoneThresholdsService } from '../../shared/sensors/zone-thresholds.service';
import {
  SensorThresholds,
  levelFor,
  normalizeVariable,
  thresholdsFor,
} from '../../shared/sensors/sensor-insight';
import { monitoringUnitLabel, monitoringValueLabel, monitoringVariableLabel } from '../monitoring/monitoring-presentation';
import { MonitoringMeasurement } from '../monitoring/data-access/monitoring.gateway';

export type AnalyticsPeriod = '1h' | '24h' | '7d' | '30d' | 'custom';

const PERIOD_HOURS: Record<Exclude<AnalyticsPeriod, 'custom'>, number> = {
  '1h': 1,
  '24h': 24,
  '7d': 168,
  '30d': 720,
};

const VARIABLE_ORDER = ['TEMPERATURE_C', 'HUMIDITY', 'GAS_ADC', 'MOTION', 'WIFI_RSSI', 'ALERT_FLAG'];

@Component({
  selector: 'resq-analytics-page',
  standalone: true,
  imports: [
    FormsModule,
    RouterLink,
    MatIconModule,
    KpiCardComponent,
    LineChartComponent,
    DoughnutChartComponent,
    BarChartComponent,
    LoadingStateComponent,
    EmptyStateComponent,
    StatusBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './analytics.page.html',
  styleUrls: ['./analytics.page.scss'],
})
export class AnalyticsPage implements OnInit {
  readonly workspace = inject(AnalyticsWorkspaceFacade);
  private readonly zoneThresholds = inject(ZoneThresholdsService);

  /* ---------- Filters ---------- */
  readonly period = signal<AnalyticsPeriod>('24h');
  readonly customFrom = signal(this.toInputValue(new Date(Date.now() - 7 * 86_400_000)));
  readonly customTo = signal(this.toInputValue(new Date()));
  readonly buildingId = signal('');
  readonly deviceId = signal('');
  readonly variable = signal('TEMPERATURE_C');
  readonly tablePage = signal(0);
  readonly pageSize = 12;

  readonly periods: Array<{ value: AnalyticsPeriod; label: string }> = [
    { value: '1h', label: 'Last hour' },
    { value: '24h', label: '24 hours' },
    { value: '7d', label: '7 days' },
    { value: '30d', label: '30 days' },
    { value: 'custom', label: 'Custom' },
  ];

  readonly range = computed(() => {
    const period = this.period();
    if (period === 'custom') {
      const from = new Date(this.customFrom());
      const to = new Date(this.customTo());
      return {
        from: Number.isFinite(from.getTime()) ? from : new Date(0),
        to: Number.isFinite(to.getTime()) ? to : new Date(),
      };
    }
    return { from: new Date(Date.now() - PERIOD_HOURS[period] * 3_600_000), to: new Date() };
  });

  readonly buildings = computed(() => this.workspace.buildings());
  readonly devices = computed(() => this.workspace.devices()
    .filter((row) => !this.buildingId() || row.location.buildingId === this.buildingId()));
  readonly variables = computed(() => {
    const present = new Set(this.workspace.measurements().map((item) => normalizeVariable(item.variableType)));
    VARIABLE_ORDER.slice(0, 5).forEach((item) => present.add(item));
    return [...present]
      .sort((a, b) => (VARIABLE_ORDER.indexOf(a) + 1 || 99) - (VARIABLE_ORDER.indexOf(b) + 1 || 99))
      .map((value) => ({ value, label: monitoringVariableLabel(value) }));
  });

  readonly variableLabel = computed(() => monitoringVariableLabel(this.variable()));

  private readonly deviceIds = computed(() => new Set(this.devices().map((row) => row.catalog.id)));

  /**
   * Mixing several devices in one line hides what each space is doing, so the
   * time series always follows one device: the chosen one, or the in-scope
   * device with the most recent reading of the selected variable.
   */
  readonly effectiveDeviceId = computed(() => {
    if (this.deviceId()) return this.deviceId();
    const variable = normalizeVariable(this.variable());
    let best: MonitoringMeasurement | undefined;
    for (const item of this.workspace.measurements()) {
      if (normalizeVariable(item.variableType) !== variable || !this.deviceIds().has(item.deviceId)) continue;
      if (!best || item.measuredAt > best.measuredAt) best = item;
    }
    return best?.deviceId ?? '';
  });

  /** Measurements matching device, variable and time range. */
  readonly series = computed(() => {
    const { from, to } = this.range();
    const variable = normalizeVariable(this.variable());
    return this.workspace.measurements()
      .filter((item) =>
        normalizeVariable(item.variableType) === variable
        && item.measuredAt >= from && item.measuredAt <= to
        && item.deviceId === this.effectiveDeviceId())
      .sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
  });

  readonly isBinary = computed(() => ['MOTION', 'ALERT_FLAG'].includes(normalizeVariable(this.variable())));

  readonly selectedDevice = computed(() => this.workspace.devices().find((row) => row.catalog.id === this.effectiveDeviceId()));

  readonly thresholds = computed<SensorThresholds>(() => thresholdsFor(
    this.variable(),
    this.zoneThresholds.rulesFor(this.selectedDevice()?.location.zoneId),
  ));

  readonly chartThresholds = computed<ChartThreshold[]>(() => {
    const thresholds = this.thresholds();
    const items: ChartThreshold[] = [];
    if (thresholds.warning !== undefined) items.push({ label: 'Caution', value: thresholds.warning, tone: 'warning' });
    if (thresholds.critical !== undefined) items.push({ label: 'Danger', value: thresholds.critical, tone: 'critical' });
    return items;
  });

  readonly unit = computed(() => {
    const item = this.series().at(-1);
    return item ? monitoringUnitLabel(item.variableType, item.measurementValue.unit) : '';
  });

  readonly chartLabels = computed(() => {
    const long = this.range().to.getTime() - this.range().from.getTime() > 36 * 3_600_000;
    return this.series().map((item) => long
      ? item.measuredAt.toLocaleString([], { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : item.measuredAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
  });
  readonly chartValues = computed(() => this.series().map((item) => item.measurementValue.value));

  readonly stats = computed(() => {
    const values = this.chartValues();
    if (!values.length) return undefined;
    const digits = normalizeVariable(this.variable()) === 'GAS_ADC' || this.isBinary() ? 0 : 1;
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    const thresholds = this.thresholds();
    const above = thresholds.warning === undefined ? undefined : values.filter((value) => value >= thresholds.warning!).length;
    return {
      last: values.at(-1)!.toFixed(digits),
      min: Math.min(...values).toFixed(digits),
      avg: avg.toFixed(digits),
      max: Math.max(...values).toFixed(digits),
      count: values.length,
      abovePercent: above === undefined ? undefined : Math.round(above / values.length * 100),
      events: this.isBinary() ? values.filter((value) => value === 1).length : undefined,
    };
  });

  /** Latest value of the selected variable per device, to compare zones. */
  readonly comparison = computed(() => {
    const { from, to } = this.range();
    const variable = normalizeVariable(this.variable());
    const latest = new Map<string, MonitoringMeasurement>();
    for (const item of this.workspace.measurements()) {
      if (normalizeVariable(item.variableType) !== variable || item.measuredAt < from || item.measuredAt > to) continue;
      if (!this.deviceIds().has(item.deviceId)) continue;
      const current = latest.get(item.deviceId);
      if (!current || item.measuredAt > current.measuredAt) latest.set(item.deviceId, item);
    }
    return [...latest.entries()].map(([deviceId, item]) => {
      const row = this.workspace.devices().find((device) => device.catalog.id === deviceId);
      return {
        label: row ? `${row.location.zoneName ?? row.location.buildingName} · ${row.catalog.name}` : deviceId,
        value: item.measurementValue.value,
      };
    }).sort((a, b) => b.value - a.value).slice(0, 8);
  });

  readonly comparisonLabels = computed(() => this.comparison().map((item) => item.label));
  readonly comparisonValues = computed(() => this.comparison().map((item) => item.value));

  readonly tableRows = computed(() => {
    const rows = [...this.series()].reverse();
    const start = this.tablePage() * this.pageSize;
    return rows.slice(start, start + this.pageSize).map((item) => {
      const device = this.workspace.devices().find((row) => row.catalog.id === item.deviceId);
      const level = this.isBinary()
        ? (item.measurementValue.value === 1 ? 'warning' : 'normal')
        : levelFor(item.measurementValue.value, this.thresholds());
      return {
        id: item.measurementId,
        at: item.measuredAt,
        device: device?.catalog.name ?? item.deviceId,
        deviceId: item.deviceId,
        location: device ? [device.location.buildingName, device.location.zoneName].filter(Boolean).join(' · ') : '—',
        value: monitoringValueLabel(item.variableType, item.measurementValue.value),
        unit: this.isBinary() ? '' : monitoringUnitLabel(item.variableType, item.measurementValue.unit),
        level,
      };
    });
  });
  readonly pageCount = computed(() => Math.max(1, Math.ceil(this.series().length / this.pageSize)));

  /* ---------- Alerts & incidents ---------- */
  readonly filteredAlerts = computed(() => {
    const { from, to } = this.range();
    return this.workspace.alerts().filter((item) => item.generatedAt >= from && item.generatedAt <= to
      && (!this.buildingId() || item.location.buildingId === this.buildingId()));
  });
  readonly filteredIncidents = computed(() => {
    const { from, to } = this.range();
    return this.workspace.incidents().filter((row) => row.incident.createdAt >= from && row.incident.createdAt <= to);
  });
  readonly activeAlerts = computed(() => this.filteredAlerts().filter((item) => item.status === 'ACTIVE').length);
  readonly clearedAlerts = computed(() => this.filteredAlerts().filter((item) => item.status === 'CLEARED').length);
  readonly severityValues = computed(() => ['CRITICAL', 'WARNING', 'INFO']
    .map((severity) => this.filteredAlerts().filter((item) => item.severity.toUpperCase() === severity).length));
  readonly zoneDistribution = computed(() => {
    const map = new Map<string, number>();
    this.filteredAlerts().forEach((item) => map.set(item.location.zoneName, (map.get(item.location.zoneName) ?? 0) + 1));
    return [...map].sort((a, b) => b[1] - a[1]).slice(0, 6);
  });
  readonly zoneLabels = computed(() => this.zoneDistribution().map((item) => item[0]));
  readonly zoneValues = computed(() => this.zoneDistribution().map((item) => item[1]));
  readonly alertBuckets = computed(() => this.timeBuckets(this.filteredAlerts().map((item) => item.generatedAt)));
  readonly resolvedCount = computed(() => this.filteredIncidents().filter((row) => row.incident.status === 'RESOLVED' || row.incident.status === 'CLOSED').length);
  readonly inProgressCount = computed(() => this.filteredIncidents().filter((row) => row.incident.status === 'IN_PROGRESS').length);
  readonly openCount = computed(() => this.filteredIncidents().filter((row) => row.incident.status === 'ACTIVE').length);
  readonly averageResolution = computed(() => {
    const values = this.filteredIncidents()
      .filter((row) => row.incident.resolvedAt)
      .map((row) => row.incident.resolvedAt!.getTime() - row.incident.createdAt.getTime());
    if (!values.length) return '—';
    const minutes = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length / 60_000);
    return minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${minutes} min`;
  });
  readonly onlineRate = computed(() => {
    const total = this.workspace.devices().length;
    const online = this.workspace.devices().filter((row) => row.connection?.status === 'ONLINE').length;
    return total ? `${Math.round(online / total * 100)}%` : '—';
  });

  ngOnInit(): void {
    this.workspace.load().subscribe({ error: () => undefined });
  }

  setPeriod(value: AnalyticsPeriod): void { this.period.set(value); this.tablePage.set(0); }
  setBuilding(value: string): void { this.buildingId.set(value); this.deviceId.set(''); this.tablePage.set(0); }
  setDevice(value: string): void { this.deviceId.set(value); this.tablePage.set(0); }
  setVariable(value: string): void { this.variable.set(value); this.tablePage.set(0); }
  resetFilters(): void { this.period.set('24h'); this.buildingId.set(''); this.deviceId.set(''); this.variable.set('TEMPERATURE_C'); this.tablePage.set(0); }

  barWidth(value: number): string {
    return `${Math.round(value / Math.max(1, this.filteredIncidents().length) * 100)}%`;
  }

  rangeLabel(): string {
    const { from, to } = this.range();
    const format: Intl.DateTimeFormatOptions = { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' };
    return `${from.toLocaleString([], format)} – ${to.toLocaleString([], format)}`;
  }

  exportCsv(): void {
    const header = 'measured_at,device_id,variable,value,unit';
    const lines = this.series().map((item) => [
      item.measuredAt.toISOString(),
      item.deviceId,
      item.variableType,
      item.measurementValue.value,
      item.measurementValue.unit,
    ].join(','));
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `resq-${this.variable().toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  private timeBuckets(dates: Date[]): { labels: string[]; values: number[] } {
    const { from, to } = this.range();
    const hourly = to.getTime() - from.getTime() <= 48 * 3_600_000;
    const map = new Map<string, number>();
    [...dates].sort((a, b) => a.getTime() - b.getTime()).forEach((date) => {
      const key = hourly
        ? date.toLocaleString([], { day: '2-digit', hour: '2-digit' })
        : date.toLocaleDateString([], { month: 'short', day: '2-digit' });
      map.set(key, (map.get(key) ?? 0) + 1);
    });
    return { labels: [...map.keys()], values: [...map.values()] };
  }

  private toInputValue(date: Date): string {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
  }
}
