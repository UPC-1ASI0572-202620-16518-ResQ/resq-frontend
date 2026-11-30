import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { BaseChartDirective } from 'ng2-charts';
import { ChartConfiguration } from 'chart.js';

/**
 * Chart.js draws on canvas and cannot read CSS custom properties, so chart
 * colors given as `var(--token)` are resolved against the document here.
 */
export function resolveColor(value: string, fallback = '#4f46e5'): string {
  const match = /^var\((--[\w-]+)\)$/.exec(value.trim());
  if (!match) return value;
  if (typeof document === 'undefined') return fallback;
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(match[1]).trim();
  return resolved || fallback;
}

function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return hex;
  const a = Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `#${clean}${a}`;
}

const AXIS_TEXT = () => resolveColor('var(--rq-muted)', '#64748b');
const GRID = () => resolveColor('var(--rq-border)', '#e2e8f0');
const FONT = { family: "'Plus Jakarta Sans', Inter, sans-serif", size: 11 };

function tooltipBase() {
  return {
    backgroundColor: resolveColor('var(--rq-nav)', '#0b1024'),
    titleColor: '#fff',
    bodyColor: '#e2e8f0',
    padding: 10,
    cornerRadius: 8,
    displayColors: false,
    titleFont: { ...FONT, weight: 700 as const },
    bodyFont: FONT,
  };
}

@Component({
  selector: 'resq-status-badge',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [class]="'badge status-' + status.toLowerCase()"
    ><span class="dot"></span>{{ label || status }}</span
  >`,
  styles: [
    `
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px 4px 8px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 700;
        white-space: nowrap;
        border: 1px solid transparent;
      }
      .dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
      }
      .status-normal,
      .status-online,
      .status-resolved,
      .status-active,
      .status-powered,
      .status-available,
      .status-delivered,
      .status-succeeded,
      .status-authorized {
        color: var(--rq-ok-strong);
        background: var(--rq-ok-soft);
        border-color: color-mix(in srgb, var(--rq-ok) 22%, transparent);
      }
      .status-nodata {
        color: var(--rq-text-2);
        background: var(--rq-surface-2);
      }
      .status-warning,
      .status-moving,
      .status-acknowledged,
      .status-inprogress,
      .status-in_progress,
      .status-pending,
      .status-pending_authorization,
      .status-execution_requested,
      .status-pending_calibration,
      .status-calibration_required {
        color: var(--rq-warning-strong);
        background: var(--rq-warning-soft);
        border-color: color-mix(in srgb, var(--rq-warning) 22%, transparent);
      }
      .status-critical,
      .status-alert,
      .status-error,
      .status-new,
      .status-open,
      .status-failed,
      .status-rejected {
        color: var(--rq-critical-strong);
        background: var(--rq-critical-soft);
        border-color: color-mix(in srgb, var(--rq-critical) 22%, transparent);
      }
      .status-offline,
      .status-planned,
      .status-timeout,
      .status-unavailable,
      .status-unknown,
      .status-info,
      .status-inactive,
      .status-retired,
      .status-closed,
      .status-unpowered {
        color: var(--rq-text-2);
        background: var(--rq-surface-2);
        border-color: var(--rq-border);
      }
    `,
  ],
})
export class StatusBadgeComponent {
  @Input({ required: true }) status = 'Normal';
  @Input() label = '';
}

@Component({
  selector: 'resq-kpi-card', standalone: true, imports: [MatIconModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<article class="kpi" [class]="'kpi tone-' + (tone || 'blue')"><div class="icon"><mat-icon>{{ materialIcon }}</mat-icon></div><div class="txt"><span class="label">{{ label }}</span><strong>{{ value }}</strong>@if (hint) {<small>{{ hint }}</small>}</div>@if (trend) {<em [class.down]="trend.startsWith('↓')">{{ trend }}</em>}</article>`,
  styles: [`
    :host{display:block;min-width:0;container-type:inline-size}
    .kpi{position:relative;height:100%;min-height:88px;padding:16px;background:var(--rq-surface);border:1px solid var(--rq-border);border-radius:var(--rq-radius);display:grid;grid-template-columns:42px 1fr auto;align-items:center;gap:14px;box-shadow:var(--rq-shadow);overflow:hidden}
    .icon{width:42px;height:42px;border-radius:12px;background:var(--soft);color:var(--accent);display:grid;place-items:center}
    .icon mat-icon{width:22px;height:22px;font-size:22px;line-height:22px}
    .txt{min-width:0}
    .label{display:block;color:var(--rq-muted);font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    strong{display:block;color:var(--rq-ink);font-family:var(--rq-mono);font-variant-numeric:tabular-nums;font-size:26px;line-height:1.15;letter-spacing:-.03em;margin-top:2px}
    small{display:block;color:var(--rq-muted);font-size:11px;margin-top:2px}
    em{align-self:start;color:var(--rq-ok);font-size:12px;font-style:normal;font-weight:700}
    .down{color:var(--rq-critical)}
    .tone-blue{--accent:var(--rq-primary);--soft:var(--rq-primary-soft)}
    .tone-green{--accent:var(--rq-ok);--soft:var(--rq-ok-soft)}
    .tone-red{--accent:var(--rq-critical);--soft:var(--rq-critical-soft)}
    .tone-amber{--accent:var(--rq-warning);--soft:var(--rq-warning-soft)}
    .tone-cyan{--accent:var(--rq-live);--soft:var(--rq-live-soft)}
    @container (max-width: 210px){.kpi{grid-template-columns:1fr;gap:8px;padding:12px;align-items:start}.icon{width:32px;height:32px;border-radius:10px}.icon mat-icon{font-size:18px;width:18px;height:18px}strong{font-size:22px}.label{white-space:normal}em{display:none}}
  `]
})
export class KpiCardComponent {
  @Input() icon = 'grid_view';
  @Input() value: string | number = 0;
  @Input() label = '';
  @Input() trend = '';
  @Input() tone = '';
  @Input() hint = '';

  get materialIcon(): string {
    const legacyIcons: Record<string, string> = {
      '!': 'warning_amber', '△': 'warning_amber', '✓': 'check_circle',
      '◷': 'schedule', '↻': 'autorenew', '◴': 'timer', '▥': 'apartment',
      '◉': 'sensors', '▦': 'grid_view',
    };
    return legacyIcons[this.icon] ?? this.icon;
  }
}

export interface ChartThreshold {
  label: string;
  value: number;
  tone: 'warning' | 'critical';
}

@Component({
  selector: 'resq-line-chart',
  standalone: true,
  imports: [BaseChartDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas baseChart [data]="data" [options]="options" type="line" [attr.aria-label]="datasetLabel + ' chart'" role="img"></canvas>`,
  styles: [
    `
      :host {
        display: block;
        height: var(--chart-height, 220px);
      }
      canvas {
        max-height: var(--chart-height, 220px);
      }
    `,
  ],
})
export class LineChartComponent {
  @Input() labels: string[] = [];
  @Input() values: number[] = [];
  @Input() datasetLabel = 'Measurement';
  @Input() unit = '';
  @Input() color = 'var(--rq-primary)';
  @Input() thresholds: ChartThreshold[] = [];
  @Input() stepped = false;

  get data(): ChartConfiguration<'line'>['data'] {
    const color = resolveColor(this.color);
    const thresholdSets = this.thresholds.map((threshold) => {
      const tone = resolveColor(threshold.tone === 'critical' ? 'var(--rq-critical)' : 'var(--rq-warning)');
      return {
        label: threshold.label,
        data: this.labels.map(() => threshold.value),
        borderColor: tone,
        borderWidth: 1.5,
        borderDash: [5, 4],
        pointRadius: 0,
        pointHoverRadius: 0,
        fill: false,
      };
    });
    return {
      labels: this.labels,
      datasets: [{
        label: `${this.datasetLabel}${this.unit ? ` (${this.unit})` : ''}`,
        data: this.values,
        borderColor: color,
        backgroundColor: withAlpha(color, 0.1),
        borderWidth: 2,
        fill: true,
        stepped: this.stepped,
        tension: this.stepped ? 0 : 0.35,
        pointRadius: this.values.length > 24 ? 0 : 3,
        pointBackgroundColor: color,
        pointBorderColor: '#fff',
        pointBorderWidth: 2,
        pointHoverRadius: 5,
      }, ...thresholdSets],
    };
  }
  get options(): ChartConfiguration<'line'>['options'] {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: {
          display: this.thresholds.length > 0,
          position: 'bottom',
          labels: { color: AXIS_TEXT(), font: FONT, boxWidth: 14, boxHeight: 2, usePointStyle: false },
        },
        tooltip: {
          ...tooltipBase(),
          displayColors: this.thresholds.length > 0,
          callbacks: {
            label: (context) => context.datasetIndex === 0
              ? `${this.datasetLabel}: ${context.parsed.y}${this.unit ? ` ${this.unit}` : ''}`
              : `${context.dataset.label}: ${context.parsed.y}${this.unit ? ` ${this.unit}` : ''}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: GRID() },
          ticks: { color: AXIS_TEXT(), font: FONT, maxRotation: 0, autoSkip: true, maxTicksLimit: 7 },
        },
        y: {
          border: { display: false },
          grid: { color: GRID() },
          title: { display: !!this.unit, text: this.unit, color: AXIS_TEXT(), font: FONT },
          ticks: { color: AXIS_TEXT(), font: FONT, maxTicksLimit: 6 },
        },
      },
    };
  }
}

@Component({
  selector: 'resq-doughnut-chart',
  standalone: true,
  imports: [BaseChartDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="wrap">
    <canvas baseChart [data]="data" [options]="options" type="doughnut" role="img" [attr.aria-label]="centerLabel + ' distribution'"></canvas>
    <div class="center"><b>{{ centerValue }}</b><span>{{ centerLabel }}</span></div>
  </div>`,
  styles: [
    `
      .wrap { height: 154px; position: relative; }
      .center { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; pointer-events: none; }
      .center b { font-size: 24px; font-family: var(--rq-mono); color: var(--rq-ink); letter-spacing: -.03em; }
      .center span { font-size: 11px; color: var(--rq-muted); font-weight: 600; }
    `,
  ],
})
export class DoughnutChartComponent {
  @Input() labels = ['Online', 'Warning', 'Critical', 'Offline'];
  @Input() values: number[] = [];
  @Input() centerValue: string | number = 0;
  @Input() centerLabel = 'Devices';
  @Input() colors = ['var(--rq-ok)', 'var(--rq-warning)', 'var(--rq-critical)', 'var(--rq-offline)', 'var(--rq-primary)'];
  get data(): ChartConfiguration<'doughnut'>['data'] {
    const total = this.values.reduce((sum, value) => sum + value, 0);
    return {
      labels: total ? this.labels : ['No data'],
      datasets: [
        {
          data: total ? this.values : [1],
          backgroundColor: total ? this.colors.map((color) => resolveColor(color)) : [resolveColor('var(--rq-border)')],
          borderColor: resolveColor('var(--rq-surface)', '#fff'),
          borderWidth: 2,
          hoverOffset: 3,
        },
      ],
    };
  }
  get options(): ChartConfiguration<'doughnut'>['options'] {
    return {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '74%',
      plugins: { legend: { display: false }, tooltip: tooltipBase() },
    };
  }
}

@Component({
  selector: 'resq-bar-chart',
  standalone: true,
  imports: [BaseChartDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas baseChart [data]="data" [options]="options" type="bar" role="img" [attr.aria-label]="datasetLabel + ' chart'"></canvas>`,
  styles: [
    `
      :host {
        display: block;
        height: var(--chart-height, 220px);
      }
      canvas {
        max-height: var(--chart-height, 220px);
      }
    `,
  ],
})
export class BarChartComponent {
  @Input() labels: string[] = [];
  @Input() values: number[] = [];
  @Input() color = 'var(--rq-primary)';
  @Input() datasetLabel = 'Alerts';
  @Input() horizontal = false;
  get data(): ChartConfiguration<'bar'>['data'] {
    return {
      labels: this.labels,
      datasets: [
        {
          label: this.datasetLabel,
          data: this.values,
          backgroundColor: resolveColor(this.color),
          borderRadius: 4,
          borderSkipped: 'start',
          maxBarThickness: 22,
        },
      ],
    };
  }
  get options(): ChartConfiguration<'bar'>['options'] {
    return {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: this.horizontal ? 'y' : 'x',
      plugins: { legend: { display: false }, tooltip: tooltipBase() },
      scales: {
        x: { grid: { display: this.horizontal, color: GRID() }, border: { color: GRID() }, ticks: { font: FONT, color: AXIS_TEXT(), precision: 0 } },
        y: {
          border: { display: false },
          grid: { display: !this.horizontal, color: GRID() },
          ticks: { font: FONT, color: AXIS_TEXT(), precision: 0 },
        },
      },
    };
  }
}

@Component({
  selector: 'resq-empty-state',
  standalone: true,
  imports: [MatIconModule],
  template: `<div class="empty">
    <span class="ico"><mat-icon>{{ icon }}</mat-icon></span><b>{{ title }}</b>
    <p>{{ message }}</p>
  </div>`,
  styles: [
    `
      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: 32px 20px;
        color: var(--rq-muted);
      }
      .ico {
        width: 46px;
        height: 46px;
        border-radius: 14px;
        display: grid;
        place-items: center;
        background: var(--rq-primary-soft);
        color: var(--rq-primary);
      }
      .empty b {
        display: block;
        color: var(--rq-ink);
        margin: 12px 0 4px;
        font-size: 14px;
      }
      .empty p {
        margin: 0;
        max-width: 360px;
        font-size: 13px;
        line-height: 1.5;
      }
    `,
  ],
})
export class EmptyStateComponent {
  @Input() title = 'Nothing here yet';
  @Input() message = 'Try adjusting your filters.';
  @Input() icon = 'inbox';
}

@Component({
  selector: 'resq-loading-state',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="loading" role="status">
    <span aria-hidden="true"></span><b>{{ message }}</b>
  </div>`,
  styles: [
    `
      .loading {
        min-height: 180px;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        color: var(--rq-text-2);
        font-size: 13px;
      }
      .loading span {
        width: 22px;
        height: 22px;
        border: 3px solid var(--rq-primary-100);
        border-top-color: var(--rq-primary);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
    `,
  ],
})
export class LoadingStateComponent {
  @Input() message = 'Loading...';
}
