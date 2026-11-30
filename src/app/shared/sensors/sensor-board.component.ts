import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MonitoringMeasurement } from '../../features/monitoring/data-access/monitoring.gateway';
import { DeviceConnectionState } from '../../features/connectivity/data-access/connectivity.gateway';
import {
  GasGaugeComponent,
  HumidityGaugeComponent,
  MotionIndicatorComponent,
  SignalIndicatorComponent,
  ThermometerComponent,
} from './sensor-widgets';
import { freshnessOf, latestByVariable, normalizeVariable, relativeTime, seriesFor, thresholdsFor } from './sensor-insight';
import { ZoneThresholdsService } from './zone-thresholds.service';

/**
 * Renders one visual widget per environmental variable a device reports.
 * Variables the device cannot measure are omitted; variables it can
 * measure but has not reported yet render an explicit "No data" state.
 */
@Component({
  selector: 'resq-sensor-board',
  standalone: true,
  imports: [ThermometerComponent, HumidityGaugeComponent, GasGaugeComponent, MotionIndicatorComponent, SignalIndicatorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (firmwareAlert() !== undefined) {
      <p class="flag" [class.on]="firmwareAlert()" role="status">
        <span aria-hidden="true"></span>
        {{ firmwareAlert() ? 'The device firmware is signalling a local alarm (buzzer/LED).' : 'Device firmware reports no local alarm.' }}
        @if (flagAge(); as age) { <small>Last report {{ age }}</small> }
      </p>
    }
    <div class="board" [class.compact]="compact()">
      @if (shows('TEMPERATURE_C')) { <resq-thermometer [measurement]="latest().get('TEMPERATURE_C')" [thresholds]="thresholds('TEMPERATURE_C')" /> }
      @if (shows('HUMIDITY')) { <resq-humidity-gauge [measurement]="latest().get('HUMIDITY')" [thresholds]="thresholds('HUMIDITY')" /> }
      @if (shows('GAS_ADC')) { <resq-gas-gauge [measurement]="latest().get('GAS_ADC')" [thresholds]="thresholds('GAS_ADC')" /> }
      @if (shows('MOTION')) { <resq-motion-indicator [history]="motion()" /> }
      @if (shows('WIFI_RSSI') || connection()) {
        <resq-signal-indicator [measurement]="latest().get('WIFI_RSSI')" [status]="connection()?.status"
          [lastHeartbeat]="connection()?.lastHeartbeatAt" [signalStrength]="connection()?.signalStrength" />
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .board { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
    .board.compact { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
    .flag { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; padding: 8px 12px; border-radius: 10px; font-size: 12px; color: var(--rq-text-2); background: var(--rq-surface-2); border: 1px solid var(--rq-border); }
    .flag small { margin-left: auto; font-weight: 500; opacity: .8; }
    .flag span { width: 8px; height: 8px; border-radius: 50%; background: var(--rq-ok); }
    .flag.on { color: var(--rq-critical-strong); background: var(--rq-critical-soft); border-color: var(--rq-critical-200); font-weight: 600; }
    .flag.on span { background: var(--rq-critical); }
  `],
})
export class SensorBoardComponent {
  private readonly zoneThresholds = inject(ZoneThresholdsService);

  readonly measurements = input<MonitoringMeasurement[]>([]);
  readonly connection = input<DeviceConnectionState | undefined>();
  readonly zoneId = input<string | undefined>();
  /** Variable types declared by the device capabilities (MEASUREMENT). */
  readonly variables = input<string[]>([]);
  readonly compact = input(false);

  readonly latest = computed(() => latestByVariable(this.measurements()));
  readonly motion = computed(() => seriesFor(this.measurements(), 'MOTION'));
  private readonly rules = computed(() => this.zoneThresholds.rulesFor(this.zoneId()));
  private readonly declared = computed(() => new Set(this.variables().map(normalizeVariable)));
  readonly firmwareAlert = computed(() => {
    const flag = this.latest().get('ALERT_FLAG');
    return flag ? flag.measurementValue.value === 1 : undefined;
  });

  readonly flagAge = computed(() => {
    const flag = this.latest().get('ALERT_FLAG');
    return flag && freshnessOf(flag.measuredAt) === 'stale' ? relativeTime(flag.measuredAt) : '';
  });

  shows(variable: string): boolean {
    return this.declared().has(variable) || this.latest().has(variable);
  }

  thresholds(variable: string) {
    return thresholdsFor(variable, this.rules());
  }
}
