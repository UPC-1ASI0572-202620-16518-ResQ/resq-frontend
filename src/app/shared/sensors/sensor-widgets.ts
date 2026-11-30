import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MonitoringMeasurement } from '../../features/monitoring/data-access/monitoring.gateway';
import { ConnectionStatus } from '../../features/connectivity/data-access/connectivity.gateway';
import {
  DataFreshness,
  GAS_ADC_MAX,
  SensorLevel,
  SensorThresholds,
  freshnessOf,
  interpretation,
  levelFor,
  relativeTime,
  signalQuality,
} from './sensor-insight';

/* ------------------------------------------------------------------ */
/* Freshness badge: tells the operator whether a value is live or old  */
/* ------------------------------------------------------------------ */

@Component({
  selector: 'resq-freshness-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="fresh" [class]="'fresh ' + state()" [attr.title]="title()">
      <i aria-hidden="true"></i>
      @switch (state()) {
        @case ('live') { <span>Live</span> }
        @case ('stale') { <span>Stale</span> }
        @default { <span>No data</span> }
      }
      @if (state() !== 'none') { <small>{{ ago() }}</small> }
    </span>
  `,
  styles: [`
    .fresh { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px 3px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; line-height: 1.4; white-space: nowrap; }
    .fresh i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
    .fresh small { font-weight: 500; opacity: .8; font-size: 11px; }
    .live { color: var(--rq-live); background: var(--rq-live-soft); }
    .live i { box-shadow: 0 0 0 0 currentColor; animation: pulse 1.8s ease-out infinite; }
    .stale { color: var(--rq-warning-strong); background: var(--rq-warning-soft); }
    .none { color: var(--rq-muted); background: var(--rq-surface-2); }
    @keyframes pulse { 0% { box-shadow: 0 0 0 0 rgb(8 145 178 / 45%); } 100% { box-shadow: 0 0 0 7px rgb(8 145 178 / 0%); } }
  `],
})
export class FreshnessBadgeComponent {
  readonly measuredAt = input<Date | undefined>();
  readonly state = computed<DataFreshness>(() => freshnessOf(this.measuredAt()));
  readonly ago = computed(() => relativeTime(this.measuredAt()));
  readonly title = computed(() => this.measuredAt()?.toLocaleString() ?? '');
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                          */
/* ------------------------------------------------------------------ */

const LEVEL_LABEL: Record<SensorLevel, string> = {
  normal: 'Normal',
  warning: 'Caution',
  critical: 'Danger',
  unknown: 'No data',
};

const LEVEL_ICON: Record<SensorLevel, string> = {
  normal: 'check_circle',
  warning: 'warning',
  critical: 'error',
  unknown: 'help_outline',
};

const WIDGET_STYLES = `
  :host { display: block; min-width: 0; }
  .widget { height: 100%; display: flex; flex-direction: column; gap: 12px; padding: 16px; background: var(--rq-surface); border: 1px solid var(--rq-border); border-radius: var(--rq-radius); position: relative; overflow: hidden; }
  .widget::before { content: ''; position: absolute; inset: 0 0 auto; height: 3px; background: var(--level-color, var(--rq-border)); }
  .head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: 6px 8px; }
  .title { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .title .ico { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: var(--rq-primary-soft); color: var(--rq-primary); flex: none; }
  .title .ico mat-icon { font-size: 18px; width: 18px; height: 18px; }
  .title b { display: block; font-size: 13px; color: var(--rq-ink); }
  .title small { display: block; font-size: 11px; color: var(--rq-muted); }
  .body { display: flex; align-items: center; gap: 16px; flex: 1; min-height: 0; }
  .readout { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .value { font-family: var(--rq-mono); font-variant-numeric: tabular-nums; font-size: 32px; font-weight: 700; color: var(--rq-ink); letter-spacing: -.03em; line-height: 1; }
  .value small { font-size: 14px; font-weight: 600; color: var(--rq-muted); margin-left: 3px; letter-spacing: 0; }
  .level { display: inline-flex; align-items: center; gap: 5px; width: fit-content; padding: 3px 9px 3px 6px; border-radius: 999px; font-size: 12px; font-weight: 700; color: var(--level-color); background: var(--level-soft); }
  .level mat-icon { font-size: 15px; width: 15px; height: 15px; }
  .hint { margin: 0; font-size: 12px; color: var(--rq-text-2); line-height: 1.45; }
  .meta { margin: 0; font-size: 11px; color: var(--rq-muted); line-height: 1.45; }
  .meta b { color: var(--rq-text-2); font-weight: 600; }
  .lvl-normal { --level-color: var(--rq-ok); --level-soft: var(--rq-ok-soft); }
  .lvl-warning { --level-color: var(--rq-warning); --level-soft: var(--rq-warning-soft); }
  .lvl-critical { --level-color: var(--rq-critical); --level-soft: var(--rq-critical-soft); }
  .lvl-unknown { --level-color: var(--rq-subtle); --level-soft: var(--rq-surface-2); }
  svg { flex: none; overflow: visible; }
`;

function thresholdNote(thresholds: SensorThresholds, unit: string): string {
  const parts: string[] = [];
  if (thresholds.warning !== undefined) parts.push(`caution ≥ ${thresholds.warning}${unit}`);
  if (thresholds.critical !== undefined) parts.push(`danger ≥ ${thresholds.critical}${unit}`);
  return parts.join(' · ');
}

function sourceLabel(thresholds: SensorThresholds): string {
  if (thresholds.source === 'ZONE_PROFILE') return 'Zone monitoring profile';
  if (thresholds.source === 'FIRMWARE_REFERENCE') return 'Firmware reference';
  return 'No thresholds configured';
}

/* ------------------------------------------------------------------ */
/* Thermometer                                                          */
/* ------------------------------------------------------------------ */

@Component({
  selector: 'resq-thermometer',
  standalone: true,
  imports: [MatIconModule, DecimalPipe, FreshnessBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="widget" [class]="'widget lvl-' + level()">
      <header class="head">
        <div class="title"><span class="ico"><mat-icon>thermostat</mat-icon></span><div><b>Temperature</b><small>DHT22 · °C</small></div></div>
        <resq-freshness-badge [measuredAt]="measurement()?.measuredAt" />
      </header>
      <div class="body">
        <svg [attr.viewBox]="'0 0 74 196'" width="64" height="170" role="img" [attr.aria-label]="ariaLabel()">
          <rect x="24" y="8" width="20" height="150" rx="10" fill="var(--rq-surface-2)" stroke="var(--rq-border-strong)" />
          <rect x="29" [attr.y]="fillY()" width="10" [attr.height]="156 - fillY()" rx="5" fill="var(--level-color)" class="mercury" />
          <circle cx="34" cy="170" r="20" fill="var(--rq-surface-2)" stroke="var(--rq-border-strong)" />
          <circle cx="34" cy="170" r="14" fill="var(--level-color)" />
          @for (tick of ticks(); track tick.value) {
            <line x1="46" [attr.x2]="tick.major ? 54 : 50" [attr.y1]="tick.y" [attr.y2]="tick.y" stroke="var(--rq-subtle)" stroke-width="1" />
            @if (tick.major) { <text x="57" [attr.y]="tick.y + 3" font-size="8" fill="var(--rq-muted)">{{ tick.value }}</text> }
          }
          @if (warningY() !== null) { <line x1="16" x2="52" [attr.y1]="warningY()" [attr.y2]="warningY()" stroke="var(--rq-warning)" stroke-width="2" stroke-dasharray="3 2" /> }
          @if (criticalY() !== null) { <line x1="16" x2="52" [attr.y1]="criticalY()" [attr.y2]="criticalY()" stroke="var(--rq-critical)" stroke-width="2" stroke-dasharray="3 2" /> }
        </svg>
        <div class="readout">
          <span class="value">{{ value() === null ? '—' : (value()! | number:'1.1-1') }}<small>°C</small></span>
          <span class="level"><mat-icon>{{ icon() }}</mat-icon>{{ levelLabel() }}</span>
          <p class="hint">{{ hint() }}</p>
          @if (note()) { <p class="meta"><b>{{ source() }}:</b> {{ note() }}</p> } @else { <p class="meta">{{ source() }}</p> }
        </div>
      </div>
    </article>
  `,
  styles: [WIDGET_STYLES, `.mercury { transition: y .6s ease, height .6s ease; }`],
})
export class ThermometerComponent {
  readonly measurement = input<MonitoringMeasurement | undefined>();
  readonly thresholds = input<SensorThresholds>({ source: 'NONE' });

  readonly value = computed(() => this.measurement()?.measurementValue.value ?? null);
  readonly level = computed(() => levelFor(this.value(), this.thresholds()));
  readonly levelLabel = computed(() => LEVEL_LABEL[this.level()]);
  readonly icon = computed(() => LEVEL_ICON[this.level()]);
  readonly hint = computed(() => interpretation('TEMPERATURE_C', this.level()));
  readonly note = computed(() => thresholdNote(this.thresholds(), ' °C'));
  readonly source = computed(() => sourceLabel(this.thresholds()));

  private readonly range = computed(() => {
    const value = this.value() ?? 20;
    const critical = this.thresholds().critical ?? 50;
    const min = Math.min(0, Math.floor((value - 5) / 10) * 10);
    const max = Math.max(60, Math.ceil((Math.max(value, critical) + 5) / 10) * 10);
    return { min, max };
  });

  readonly fillY = computed(() => this.toY(this.value() ?? this.range().min));
  readonly warningY = computed(() => this.thresholds().warning === undefined ? null : this.toY(this.thresholds().warning!));
  readonly criticalY = computed(() => this.thresholds().critical === undefined ? null : this.toY(this.thresholds().critical!));
  readonly ticks = computed(() => {
    const { min, max } = this.range();
    const items: Array<{ value: number; y: number; major: boolean }> = [];
    for (let value = min; value <= max; value += 5) items.push({ value, y: this.toY(value), major: value % 10 === 0 });
    return items;
  });
  readonly ariaLabel = computed(() => this.value() === null
    ? 'Temperature: no reading'
    : `Temperature ${this.value()!.toFixed(1)} degrees Celsius, ${this.levelLabel()}`);

  private toY(value: number): number {
    const { min, max } = this.range();
    const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
    return 150 - ratio * 138;
  }
}

/* ------------------------------------------------------------------ */
/* Humidity ring                                                        */
/* ------------------------------------------------------------------ */

@Component({
  selector: 'resq-humidity-gauge',
  standalone: true,
  imports: [MatIconModule, DecimalPipe, FreshnessBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="widget" [class]="'widget lvl-' + level()">
      <header class="head">
        <div class="title"><span class="ico"><mat-icon>water_drop</mat-icon></span><div><b>Humidity</b><small>DHT22 · relative %</small></div></div>
        <resq-freshness-badge [measuredAt]="measurement()?.measuredAt" />
      </header>
      <div class="body">
        <svg viewBox="0 0 120 120" width="118" height="118" role="img" [attr.aria-label]="ariaLabel()">
          <circle cx="60" cy="60" r="48" fill="none" stroke="var(--rq-surface-2)" stroke-width="12" />
          <circle cx="60" cy="60" r="48" fill="none" stroke="var(--rq-primary-100)" stroke-width="12"
            [attr.stroke-dasharray]="comfortDash()" [attr.stroke-dashoffset]="comfortOffset()" transform="rotate(-90 60 60)" />
          <circle cx="60" cy="60" r="48" fill="none" stroke="var(--level-color)" stroke-width="12" stroke-linecap="round"
            [attr.stroke-dasharray]="progressDash()" transform="rotate(-90 60 60)" class="arc" />
          <text x="60" y="64" text-anchor="middle" font-size="24" font-weight="700" fill="var(--rq-ink)" font-family="var(--rq-mono)">{{ value() === null ? '—' : (value()! | number:'1.0-0') }}</text>
          <text x="60" y="80" text-anchor="middle" font-size="10" fill="var(--rq-muted)">%</text>
        </svg>
        <div class="readout">
          <span class="level"><mat-icon>{{ icon() }}</mat-icon>{{ levelLabel() }}</span>
          <p class="hint">{{ comfort() }}</p>
          <p class="meta"><span class="band"></span> Typical indoor range 30–60 %</p>
          @if (note()) { <p class="meta"><b>{{ source() }}:</b> {{ note() }}</p> }
        </div>
      </div>
    </article>
  `,
  styles: [WIDGET_STYLES, `
    .arc { transition: stroke-dasharray .6s ease; }
    .band { display: inline-block; width: 10px; height: 6px; border-radius: 3px; background: var(--rq-primary-100); margin-right: 4px; vertical-align: middle; }
  `],
})
export class HumidityGaugeComponent {
  readonly measurement = input<MonitoringMeasurement | undefined>();
  readonly thresholds = input<SensorThresholds>({ source: 'NONE' });

  private readonly circumference = 2 * Math.PI * 48;
  readonly value = computed(() => this.measurement()?.measurementValue.value ?? null);
  readonly level = computed(() => levelFor(this.value(), this.thresholds()));
  readonly levelLabel = computed(() => LEVEL_LABEL[this.level()]);
  readonly icon = computed(() => LEVEL_ICON[this.level()]);
  readonly note = computed(() => thresholdNote(this.thresholds(), ' %'));
  readonly source = computed(() => sourceLabel(this.thresholds()));
  readonly progressDash = computed(() => {
    const ratio = Math.min(1, Math.max(0, (this.value() ?? 0) / 100));
    return `${ratio * this.circumference} ${this.circumference}`;
  });
  readonly comfortDash = computed(() => `${0.3 * this.circumference} ${this.circumference}`);
  readonly comfortOffset = computed(() => -0.3 * this.circumference);
  readonly comfort = computed(() => {
    const value = this.value();
    if (value === null) return 'No reading available yet';
    if (this.level() !== 'normal') return interpretation('HUMIDITY', this.level());
    if (value < 30) return 'Dry air';
    if (value > 60) return 'Humid air';
    return 'Comfortable humidity';
  });
  readonly ariaLabel = computed(() => this.value() === null
    ? 'Humidity: no reading'
    : `Humidity ${this.value()!.toFixed(0)} percent, ${this.levelLabel()}`);
}

/* ------------------------------------------------------------------ */
/* Gas gauge (raw ADC, never ppm)                                       */
/* ------------------------------------------------------------------ */

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const radians = (angleDeg * Math.PI) / 180;
  return { x: 100 + radius * Math.cos(radians), y: 100 - radius * Math.sin(radians) };
}

function arcPath(fromRatio: number, toRatio: number, radius: number): string {
  const start = polar(180 - fromRatio * 180, radius);
  const end = polar(180 - toRatio * 180, radius);
  const large = toRatio - fromRatio > 1 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

@Component({
  selector: 'resq-gas-gauge',
  standalone: true,
  imports: [MatIconModule, FreshnessBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="widget" [class]="'widget lvl-' + level()">
      <header class="head">
        <div class="title"><span class="ico"><mat-icon>air</mat-icon></span><div><b>Gas / smoke</b><small>MQ-2 · raw ADC 0–4095</small></div></div>
        <resq-freshness-badge [measuredAt]="measurement()?.measuredAt" />
      </header>
      <div class="gauge">
        <svg viewBox="0 0 200 118" role="img" [attr.aria-label]="ariaLabel()">
          @for (segment of segments(); track segment.key) {
            <path [attr.d]="segment.path" fill="none" [attr.stroke]="segment.color" stroke-width="14" stroke-opacity=".22" />
          }
          @if (value() !== null) {
            <path [attr.d]="valuePath()" fill="none" stroke="var(--level-color)" stroke-width="14" stroke-linecap="round" />
            <line x1="100" y1="100" [attr.x2]="needle().x" [attr.y2]="needle().y" stroke="var(--rq-ink)" stroke-width="3" stroke-linecap="round" />
          }
          <circle cx="100" cy="100" r="6" fill="var(--rq-ink)" />
          <text x="14" y="116" font-size="9" fill="var(--rq-muted)">0</text>
          <text x="186" y="116" font-size="9" text-anchor="end" fill="var(--rq-muted)">4095</text>
        </svg>
        <div class="center">
          <span class="value">{{ value() === null ? '—' : value() }}<small>ADC</small></span>
        </div>
      </div>
      <div class="foot">
        <span class="level"><mat-icon>{{ icon() }}</mat-icon>{{ levelLabel() }}</span>
        <p class="hint">{{ hint() }}</p>
        <ul class="scale" aria-label="Gas levels">
          <li><i class="n"></i>Normal <b>&lt; {{ thresholds().warning ?? '—' }}</b></li>
          <li><i class="w"></i>Caution <b>≥ {{ thresholds().warning ?? '—' }}</b></li>
          <li><i class="c"></i>Danger <b>≥ {{ thresholds().critical ?? '—' }}</b></li>
        </ul>
        <p class="meta">Uncalibrated analog reading: it measures relative concentration, not ppm. Thresholds: {{ source() }}.</p>
      </div>
    </article>
  `,
  styles: [WIDGET_STYLES, `
    .gauge { position: relative; max-width: 260px; width: 100%; margin: 0 auto; }
    .gauge svg { width: 100%; height: auto; display: block; }
    .center { margin-top: -4px; text-align: center; }
    .center .value { font-size: 26px; }
    .center .value small { font-size: 12px; }
    .foot { display: flex; flex-direction: column; gap: 8px; }
    .scale { list-style: none; display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 0; padding: 0; font-size: 11px; color: var(--rq-text-2); }
    .scale li { display: inline-flex; align-items: center; gap: 5px; }
    .scale b { font-family: var(--rq-mono); font-weight: 600; }
    .scale i { width: 9px; height: 9px; border-radius: 3px; }
    .scale .n { background: var(--rq-ok); } .scale .w { background: var(--rq-warning); } .scale .c { background: var(--rq-critical); }
  `],
})
export class GasGaugeComponent {
  readonly measurement = input<MonitoringMeasurement | undefined>();
  readonly thresholds = input<SensorThresholds>({ source: 'NONE' });

  readonly value = computed(() => {
    const value = this.measurement()?.measurementValue.value;
    return value === undefined || !Number.isFinite(value) ? null : Math.round(value);
  });
  readonly level = computed(() => levelFor(this.value(), this.thresholds()));
  readonly levelLabel = computed(() => LEVEL_LABEL[this.level()]);
  readonly icon = computed(() => LEVEL_ICON[this.level()]);
  readonly hint = computed(() => interpretation('GAS_ADC', this.level()));
  readonly source = computed(() => sourceLabel(this.thresholds()).toLowerCase());
  readonly segments = computed(() => {
    const warning = (this.thresholds().warning ?? GAS_ADC_MAX) / GAS_ADC_MAX;
    const critical = (this.thresholds().critical ?? GAS_ADC_MAX) / GAS_ADC_MAX;
    return [
      { key: 'n', path: arcPath(0, Math.min(1, warning), 80), color: 'var(--rq-ok)' },
      { key: 'w', path: arcPath(Math.min(1, warning), Math.min(1, critical), 80), color: 'var(--rq-warning)' },
      { key: 'c', path: arcPath(Math.min(1, critical), 1, 80), color: 'var(--rq-critical)' },
    ].filter((segment) => !segment.path.includes('NaN'));
  });
  private readonly ratio = computed(() => Math.min(1, Math.max(0, (this.value() ?? 0) / GAS_ADC_MAX)));
  readonly valuePath = computed(() => arcPath(0, Math.max(0.005, this.ratio()), 80));
  readonly needle = computed(() => polar(180 - this.ratio() * 180, 58));
  readonly ariaLabel = computed(() => this.value() === null
    ? 'Gas: no reading'
    : `Gas sensor raw value ${this.value()} of 4095, ${this.levelLabel()}`);
}

/* ------------------------------------------------------------------ */
/* Motion activity                                                      */
/* ------------------------------------------------------------------ */

@Component({
  selector: 'resq-motion-indicator',
  standalone: true,
  imports: [MatIconModule, FreshnessBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="widget" [class]="'widget ' + (detected() ? 'lvl-warning' : latest() ? 'lvl-normal' : 'lvl-unknown')">
      <header class="head">
        <div class="title"><span class="ico"><mat-icon>directions_walk</mat-icon></span><div><b>Motion</b><small>PIR sensor</small></div></div>
        <resq-freshness-badge [measuredAt]="latest()?.measuredAt" />
      </header>
      <div class="body">
        <div class="radar" [class.on]="detected()" aria-hidden="true"><span></span><mat-icon>{{ detected() ? 'directions_run' : 'accessibility_new' }}</mat-icon></div>
        <div class="readout">
          <span class="state">{{ latest() ? (detected() ? 'Motion detected' : 'No motion') : 'No reading' }}</span>
          <p class="meta">Last detection: <b>{{ lastDetection() }}</b></p>
          <p class="meta">{{ detections() }} detections in the last 24 h</p>
        </div>
      </div>
      <div class="timeline" role="img" [attr.aria-label]="'Motion activity over the last 24 hours: ' + detections() + ' detections'">
        @for (bin of bins(); track $index) { <i [class]="bin"></i> }
      </div>
      <div class="axis"><span>24 h ago</span><span>now</span></div>
    </article>
  `,
  styles: [WIDGET_STYLES, `
    .radar { position: relative; width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; background: var(--level-soft); color: var(--level-color); flex: none; }
    .radar span { position: absolute; inset: 0; border-radius: 50%; border: 2px solid var(--level-color); opacity: 0; }
    .radar.on span { animation: ping 1.6s ease-out infinite; }
    .radar mat-icon { font-size: 30px; width: 30px; height: 30px; }
    .state { font-size: 18px; font-weight: 700; color: var(--rq-ink); }
    .timeline { display: grid; grid-template-columns: repeat(24, 1fr); gap: 2px; height: 22px; }
    .timeline i { border-radius: 3px; background: var(--rq-surface-2); }
    .timeline i.quiet { background: var(--rq-primary-100); }
    .timeline i.active { background: var(--rq-warning); }
    .axis { display: flex; justify-content: space-between; font-size: 10px; color: var(--rq-muted); margin-top: -6px; }
    @keyframes ping { 0% { transform: scale(.8); opacity: .8; } 100% { transform: scale(1.5); opacity: 0; } }
  `],
})
export class MotionIndicatorComponent {
  /** All MOTION readings available for the device (any order). */
  readonly history = input<MonitoringMeasurement[]>([]);

  private readonly sorted = computed(() => [...this.history()].sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime()));
  readonly latest = computed(() => this.sorted().at(-1));
  readonly detected = computed(() => this.latest()?.measurementValue.value === 1);
  readonly lastDetection = computed(() => {
    const last = [...this.sorted()].reverse().find((item) => item.measurementValue.value === 1);
    return last ? `${relativeTime(last.measuredAt)} · ${last.measuredAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'none recorded';
  });
  private readonly dayStart = computed(() => Date.now() - 24 * 3_600_000);
  readonly detections = computed(() => this.sorted().filter((item) => item.measurementValue.value === 1 && item.measuredAt.getTime() >= this.dayStart()).length);
  readonly bins = computed(() => {
    const start = this.dayStart();
    const bins: Array<'empty' | 'quiet' | 'active'> = Array.from({ length: 24 }, () => 'empty');
    for (const item of this.sorted()) {
      const index = Math.floor((item.measuredAt.getTime() - start) / 3_600_000);
      if (index < 0 || index > 23) continue;
      if (item.measurementValue.value === 1) bins[index] = 'active';
      else if (bins[index] === 'empty') bins[index] = 'quiet';
    }
    return bins;
  });
}

/* ------------------------------------------------------------------ */
/* Connectivity / Wi-Fi                                                 */
/* ------------------------------------------------------------------ */

@Component({
  selector: 'resq-signal-indicator',
  standalone: true,
  imports: [MatIconModule, FreshnessBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="widget" [class]="'widget ' + tone()">
      <header class="head">
        <div class="title"><span class="ico"><mat-icon>{{ online() ? 'wifi' : 'wifi_off' }}</mat-icon></span><div><b>Connectivity</b><small>Wi-Fi RSSI · dBm</small></div></div>
        <resq-freshness-badge [measuredAt]="measurement()?.measuredAt ?? lastHeartbeat()" />
      </header>
      <div class="body">
        <svg viewBox="0 0 64 48" width="76" height="57" role="img" [attr.aria-label]="ariaLabel()">
          @for (bar of [1, 2, 3, 4]; track bar) {
            <rect [attr.x]="(bar - 1) * 16" [attr.y]="48 - bar * 11" width="11" [attr.height]="bar * 11" rx="2"
              [attr.fill]="bar <= quality().bars ? 'var(--level-color)' : 'var(--rq-surface-2)'" />
          }
        </svg>
        <div class="readout">
          <span class="value">{{ rssi() ?? '—' }}<small>dBm</small></span>
          <span class="level"><mat-icon>{{ online() ? 'link' : 'link_off' }}</mat-icon>{{ statusLabel() }}</span>
          <p class="meta">Signal quality: <b>{{ quality().label }}</b></p>
          @if (lastHeartbeat()) { <p class="meta">Last heartbeat: <b>{{ heartbeat() }}</b></p> }
        </div>
      </div>
    </article>
  `,
  styles: [WIDGET_STYLES],
})
export class SignalIndicatorComponent {
  readonly measurement = input<MonitoringMeasurement | undefined>();
  readonly status = input<ConnectionStatus | undefined>();
  readonly lastHeartbeat = input<Date | undefined>();
  readonly signalStrength = input<number | undefined>();

  readonly rssi = computed(() => {
    const value = this.measurement()?.measurementValue.value ?? this.signalStrength();
    return value === undefined || !Number.isFinite(value) ? null : Math.round(value);
  });
  readonly quality = computed(() => signalQuality(this.rssi()));
  readonly online = computed(() => this.status() ? this.status() === 'ONLINE' : freshnessOf(this.measurement()?.measuredAt) === 'live');
  readonly statusLabel = computed(() => {
    const status = this.status();
    if (status === 'ONLINE') return 'Online';
    if (status === 'TIMEOUT') return 'Timeout';
    if (status === 'OFFLINE') return 'Offline';
    return this.online() ? 'Reporting' : 'Status unknown';
  });
  readonly tone = computed(() => {
    if (!this.online()) return this.status() ? 'lvl-critical' : 'lvl-unknown';
    return this.quality().bars <= 1 ? 'lvl-warning' : 'lvl-normal';
  });
  readonly heartbeat = computed(() => relativeTime(this.lastHeartbeat()));
  readonly ariaLabel = computed(() => `Wi-Fi signal ${this.quality().bars} of 4 bars, ${this.quality().label}`);
}

/** Compact inline Wi-Fi bars for tables and lists. */
@Component({
  selector: 'resq-signal-bars',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="bars" [class]="'bars q' + quality().bars" [attr.title]="quality().label">
      <svg viewBox="0 0 20 14" width="20" height="14" aria-hidden="true">
        @for (bar of [1, 2, 3, 4]; track bar) {
          <rect [attr.x]="(bar - 1) * 5" [attr.y]="14 - bar * 3.5" width="3.5" [attr.height]="bar * 3.5" rx="1"
            [attr.fill]="bar <= quality().bars ? 'currentColor' : 'var(--rq-border-strong)'" />
        }
      </svg>
      <span>{{ rssi() === undefined ? '—' : rssi() + ' dBm' }}</span>
    </span>
  `,
  styles: [`
    .bars { display: inline-flex; align-items: center; gap: 6px; font-family: var(--rq-mono); font-size: 12px; white-space: nowrap; color: var(--rq-muted); }
    .q4, .q3 { color: var(--rq-ok); } .q2 { color: var(--rq-primary); } .q1 { color: var(--rq-warning); }
    .bars span { color: var(--rq-text-2); }
  `],
})
export class SignalBarsComponent {
  readonly rssi = input<number | undefined>();
  readonly quality = computed(() => signalQuality(this.rssi()));
}

/** Horizontal scale that places a measured value against its thresholds. */
@Component({
  selector: 'resq-threshold-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tb" role="img" [attr.aria-label]="aria()">
      <div class="track">
        <span class="zone n" [class.none]="warning() === undefined && critical() === undefined" [style.width.%]="pos(warning() ?? critical() ?? max())"></span>
        @if (warning() !== undefined) { <span class="zone w" [style.left.%]="pos(warning()!)" [style.width.%]="pos(critical() ?? max()) - pos(warning()!)"></span> }
        @if (critical() !== undefined) { <span class="zone c" [style.left.%]="pos(critical()!)" [style.width.%]="100 - pos(critical()!)"></span> }
        <span class="marker" [style.left.%]="pos(value())"><b>{{ value() }} {{ unit() }}</b></span>
      </div>
      <div class="ticks">
        <span>{{ min() }}</span>
        @if (warning() !== undefined) { <span class="t" [style.left.%]="pos(warning()!)">Caution {{ warning() }}</span> }
        @if (critical() !== undefined) { <span class="t" [style.left.%]="pos(critical()!)">Danger {{ critical() }}</span> }
      </div>
    </div>
  `,
  styles: [`
    .tb { padding-top: 26px; }
    .track { position: relative; height: 10px; border-radius: 999px; background: var(--rq-surface-2); }
    .zone { position: absolute; top: 0; bottom: 0; left: 0; }
    .zone.n { background: color-mix(in srgb, var(--rq-ok) 35%, transparent); border-radius: 999px 0 0 999px; }
    .zone.n.none { background: var(--rq-border-strong); border-radius: 999px; }
    .zone.w { background: color-mix(in srgb, var(--rq-warning) 45%, transparent); }
    .zone.c { background: color-mix(in srgb, var(--rq-critical) 50%, transparent); border-radius: 0 999px 999px 0; }
    .marker { position: absolute; top: -5px; width: 4px; height: 20px; margin-left: -2px; border-radius: 2px; background: var(--rq-ink); box-shadow: 0 0 0 2px var(--rq-surface); }
    .marker b { position: absolute; bottom: 24px; left: 50%; transform: translateX(-50%); white-space: nowrap; padding: 2px 7px; border-radius: 6px; background: var(--rq-ink); color: #fff; font-family: var(--rq-mono); font-size: 11px; }
    .ticks { position: relative; height: 18px; margin-top: 6px; font-size: 10.5px; color: var(--rq-muted); }
    .ticks .t { position: absolute; transform: translateX(-50%); white-space: nowrap; }
  `],
})
export class ThresholdBarComponent {
  readonly value = input.required<number>();
  readonly warning = input<number | undefined>();
  readonly critical = input<number | undefined>();
  readonly unit = input('');
  readonly min = computed(() => Math.min(0, this.value()));
  readonly max = computed(() => {
    const top = Math.max(this.value(), this.critical() ?? 0, this.warning() ?? 0);
    return top <= 0 ? 1 : top * 1.2;
  });
  readonly aria = computed(() => `Measured ${this.value()} ${this.unit()}; caution ${this.warning() ?? 'not set'}; danger ${this.critical() ?? 'not set'}`);
  pos(value: number): number {
    const span = this.max() - this.min();
    return Math.min(100, Math.max(0, ((value - this.min()) / span) * 100));
  }
}

export const SENSOR_WIDGETS = [
  ThresholdBarComponent,
  SignalBarsComponent,
  FreshnessBadgeComponent,
  ThermometerComponent,
  HumidityGaugeComponent,
  GasGaugeComponent,
  MotionIndicatorComponent,
  SignalIndicatorComponent,
] as const;
