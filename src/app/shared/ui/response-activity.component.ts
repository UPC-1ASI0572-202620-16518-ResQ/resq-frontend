import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StatusBadgeComponent } from './ui.components';
import { AnalyticsWorkspaceFacade } from '../../features/analytics/analytics-workspace.facade';
import { MonitoringMeasurement } from '../../features/monitoring/data-access/monitoring.gateway';
import {
  isMeasurementFresh,
  monitoringUnitLabel,
  monitoringValueLabel,
  monitoringVariableLabel,
} from '../../features/monitoring/monitoring-presentation';

@Component({
  selector: 'resq-response-activity',
  standalone: true,
  imports: [DatePipe, RouterLink, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<section class="activity">
    <header>
      <h3>Response activity</h3>
      <small>Current measurements reported by Monitoring</small>
    </header>
    @for (event of events(); track event.id) {
      <a [routerLink]="['/devices', event.deviceId]"
        ><div>
          <b>{{ event.sensor }} · {{ event.value }}{{ event.unit ? ' ' + event.unit : '' }}</b
          ><small
            >{{ event.device }} · Medición almacenada · {{ event.createdAt | date: 'short' }}</small
          >
        </div>
        <resq-status-badge [status]="event.risk"
      /></a>
    } @empty {
      <p>No current measurements are available.</p>
    }
  </section>`,
  styles: [
    `
      .activity {
        background: white;
        border: 1px solid var(--rq-border);
        border-radius: 12px;
        padding: 18px;
        margin: 16px 0;
        color: var(--rq-text-2);
      }
      .activity h3 {
        margin: 0;
        font-size: 16px;
      }
      .activity small {
        display: block;
        color: var(--rq-muted);
        font-size: 12px;
      }
      .activity a {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 0;
        border-bottom: 1px solid var(--rq-border);
        text-decoration: none;
        color: inherit;
      }
      .activity a:last-child {
        border: 0;
      }
      .activity b {
        font-size: 13px;
      }
      .activity p {
        font-size: 12px;
        color: var(--rq-muted);
      }
    `,
  ],
})
export class ResponseActivityComponent {
  readonly spaceId = input('');
  readonly deviceId = input('');
  readonly deviceName = input('');
  readonly measurements = input<readonly MonitoringMeasurement[] | undefined>(undefined);
  readonly analytics = inject(AnalyticsWorkspaceFacade);
  readonly events = computed(() =>
    [...(this.measurements() ?? this.analytics.measurements())]
      .filter((measurement) =>
        (!this.spaceId() || measurement.zoneId === this.spaceId()) &&
        (!this.deviceId() || measurement.deviceId === this.deviceId()),
      )
      .sort((a, b) => b.measuredAt.getTime() - a.measuredAt.getTime())
      .map((measurement) => ({
        id: measurement.measurementId,
        deviceId: measurement.deviceId,
        device: this.analytics.devices().find((row) => row.catalog.id === measurement.deviceId)?.catalog.name
          ?? (this.deviceName() || measurement.deviceId),
        sensor: monitoringVariableLabel(measurement.variableType),
        value: monitoringValueLabel(measurement.variableType, measurement.measurementValue.value),
        unit: monitoringUnitLabel(measurement.variableType, measurement.measurementValue.unit),
        createdAt: measurement.measuredAt,
        risk: isMeasurementFresh(measurement) ? 'RECENT' : 'STORED',
      }))
      .slice(0, 10),
  );
}
