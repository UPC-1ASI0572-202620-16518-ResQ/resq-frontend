import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AnalyticsWorkspaceFacade } from '../../features/analytics/analytics-workspace.facade';
import { FreshnessBadgeComponent } from './sensor-widgets';
import { latestByVariable, levelFor, thresholdsFor } from './sensor-insight';
import { ZoneThresholdsService } from './zone-thresholds.service';

type ZoneState = 'critical' | 'warning' | 'normal' | 'nodata';

/**
 * Risk map of a building: one tile per zone, grouped by floor, coloured by the
 * active alerts of that zone and showing the latest real readings reported there.
 */
@Component({
  selector: 'resq-zone-risk-grid',
  standalone: true,
  imports: [RouterLink, MatIconModule, DecimalPipe, FreshnessBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="head">
      <div>
        <h2>Spaces at a glance</h2>
        <p>Risk map of every zone: colour shows active alerts, values are the latest readings reported there.</p>
      </div>
      <ul class="legend" aria-label="Legend">
        <li><i class="critical"></i>Critical</li>
        <li><i class="warning"></i>Warning</li>
        <li><i class="normal"></i>Normal</li>
        <li><i class="nodata"></i>No data</li>
      </ul>
    </header>
    @for (floor of floors(); track floor.label) {
      <h3 class="floor"><mat-icon aria-hidden="true">layers</mat-icon>{{ floor.label }}</h3>
      <div class="grid">
        @for (zone of floor.zones; track zone.id) {
          <a class="tile" [class]="'tile ' + zone.state" [routerLink]="['/spaces', zone.id]">
            <div class="top">
              <b>{{ zone.name }}</b>
              <span class="state">
                <mat-icon aria-hidden="true">{{ zone.state === 'critical' ? 'error' : zone.state === 'warning' ? 'warning' : zone.state === 'normal' ? 'check_circle' : 'help_outline' }}</mat-icon>
                {{ zone.state === 'critical' ? 'Critical' : zone.state === 'warning' ? 'Warning' : zone.state === 'normal' ? 'Normal' : 'No data' }}
              </span>
            </div>
            <div class="vals">
              <span [class]="'v ' + zone.tempLevel"><mat-icon aria-hidden="true">thermostat</mat-icon>{{ zone.temp === undefined ? '—' : (zone.temp | number:'1.1-1') + ' °C' }}</span>
              <span class="v"><mat-icon aria-hidden="true">water_drop</mat-icon>{{ zone.humidity === undefined ? '—' : (zone.humidity | number:'1.0-0') + ' %' }}</span>
              <span [class]="'v ' + zone.gasLevel"><mat-icon aria-hidden="true">air</mat-icon>{{ zone.gas === undefined ? '—' : zone.gas + ' ADC' }}</span>
            </div>
            <div class="foot">
              <small>{{ zone.devices }} devices · {{ zone.alerts }} active alerts</small>
              <resq-freshness-badge [measuredAt]="zone.lastAt" />
            </div>
          </a>
        }
      </div>
    } @empty {
      <p class="empty">This building has no zones yet.</p>
    }
  `,
  styles: [`
    :host { display: block; padding: 18px; background: var(--rq-surface); border: 1px solid var(--rq-border); border-radius: var(--rq-radius); box-shadow: var(--rq-shadow); margin-top: 14px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .head h2 { margin: 0; font-size: 16px; font-weight: 800; color: var(--rq-ink); }
    .head p { margin: 3px 0 0; font-size: 12.5px; color: var(--rq-muted); }
    .legend { display: flex; flex-wrap: wrap; gap: 12px; list-style: none; margin: 0; padding: 0; font-size: 12px; color: var(--rq-text-2); }
    .legend li { display: inline-flex; align-items: center; gap: 5px; }
    .legend i { width: 10px; height: 10px; border-radius: 3px; }
    .legend .critical { background: var(--rq-critical); } .legend .warning { background: var(--rq-warning); }
    .legend .normal { background: var(--rq-ok); } .legend .nodata { background: var(--rq-offline); }
    .floor { display: flex; align-items: center; gap: 6px; margin: 16px 0 8px; font-size: 12px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--rq-muted); }
    .floor mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px; }
    .tile { --c: var(--rq-offline); --s: var(--rq-surface-2); display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 12px; border: 1px solid var(--rq-border); border-left: 4px solid var(--c); background: var(--rq-surface); color: var(--rq-ink); text-decoration: none; transition: transform .15s, box-shadow .15s; }
    .tile:hover { transform: translateY(-1px); box-shadow: 0 8px 20px -12px rgb(15 23 42 / 35%); }
    .tile.critical { --c: var(--rq-critical); --s: var(--rq-critical-soft); background: var(--s); }
    .tile.warning { --c: var(--rq-warning); --s: var(--rq-warning-soft); background: var(--s); }
    .tile.normal { --c: var(--rq-ok); --s: var(--rq-ok-soft); }
    .top { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
    .top b { font-size: 13.5px; }
    .state { display: inline-flex; align-items: center; gap: 3px; font-size: 11.5px; font-weight: 700; color: var(--c); white-space: nowrap; }
    .state mat-icon { font-size: 15px; width: 15px; height: 15px; }
    .vals { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .v { display: flex; align-items: center; gap: 3px; font-family: var(--rq-mono); font-size: 12px; font-weight: 600; color: var(--rq-text-2); white-space: nowrap; }
    .v mat-icon { font-size: 14px; width: 14px; height: 14px; color: var(--rq-subtle); }
    .v.warning { color: var(--rq-warning-strong); } .v.critical { color: var(--rq-critical-strong); }
    .foot { display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; }
    .foot small { font-size: 11.5px; color: var(--rq-muted); }
    .empty { color: var(--rq-muted); font-size: 13px; }
  `],
})
export class ZoneRiskGridComponent {
  private readonly analytics = inject(AnalyticsWorkspaceFacade);
  private readonly zoneThresholds = inject(ZoneThresholdsService);

  readonly buildingId = input.required<string>();

  readonly floors = computed(() => {
    const building = this.analytics.buildings().find((item) => item.id === this.buildingId());
    if (!building) return [];
    const zones = building.zones.map((zone) => {
      const devices = this.analytics.devices().filter((row) => row.location.zoneId === zone.id);
      const deviceIds = new Set(devices.map((row) => row.catalog.id));
      const latest = latestByVariable(this.analytics.measurements()
        .filter((item) => item.zoneId === zone.id || deviceIds.has(item.deviceId)));
      const alerts = this.analytics.alerts().filter((alert) => alert.status === 'ACTIVE' && alert.location.zoneId === zone.id);
      const rules = this.zoneThresholds.rulesFor(zone.id);
      const temp = latest.get('TEMPERATURE_C')?.measurementValue.value;
      const gas = latest.get('GAS_ADC')?.measurementValue.value;
      const lastAt = [...latest.values()].sort((a, b) => b.measuredAt.getTime() - a.measuredAt.getTime())[0]?.measuredAt;
      const state: ZoneState = alerts.some((alert) => alert.severity.toUpperCase() === 'CRITICAL')
        ? 'critical'
        : alerts.length ? 'warning' : latest.size ? 'normal' : 'nodata';
      return {
        id: zone.id,
        name: zone.name,
        floorLabel: zone.floorLabel || 'No floor label',
        state,
        devices: devices.length,
        alerts: alerts.length,
        temp,
        tempLevel: levelFor(temp, thresholdsFor('TEMPERATURE_C', rules)),
        humidity: latest.get('HUMIDITY')?.measurementValue.value,
        gas: gas === undefined ? undefined : Math.round(gas),
        gasLevel: levelFor(gas, thresholdsFor('GAS_ADC', rules)),
        lastAt,
      };
    });
    const byFloor = new Map<string, typeof zones>();
    zones.forEach((zone) => byFloor.set(zone.floorLabel, [...(byFloor.get(zone.floorLabel) ?? []), zone]));
    return [...byFloor.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([label, items]) => ({ label, zones: items }));
  });
}
