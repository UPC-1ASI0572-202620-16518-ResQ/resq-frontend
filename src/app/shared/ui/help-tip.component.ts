import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/**
 * Small "?" button that opens a short explanation next to a field or action.
 * It works on click and keyboard (unlike a native title tooltip), so the help
 * is also reachable on phones. Text content is translated by resqTranslatePage.
 */
@Component({
  selector: 'resq-help-tip',
  standalone: true,
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="tip-trigger"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="label()"
      [attr.title]="label()"
      (click)="toggle($event)"
    >
      <mat-icon aria-hidden="true">help_outline</mat-icon>
    </button>
    @if (open()) {
      <span class="tip-bubble" role="note" [class.align-end]="align() === 'end'">
        <ng-content />
      </span>
    }
  `,
  styles: [`
    :host { position: relative; display: inline-flex; vertical-align: middle; }
    .tip-trigger {
      display: inline-grid; place-items: center; width: 22px; height: 22px; padding: 0;
      border: 0; border-radius: 50%; background: var(--rq-primary-soft); color: var(--rq-primary);
      cursor: pointer;
    }
    .tip-trigger:hover, .tip-trigger[aria-expanded='true'] { background: var(--rq-primary-100); color: var(--rq-primary-strong); }
    .tip-trigger:focus-visible { outline: 2px solid var(--rq-primary); outline-offset: 2px; }
    .tip-trigger mat-icon { width: 16px; height: 16px; font-size: 16px; line-height: 16px; }
    .tip-bubble {
      position: absolute; z-index: 30; top: calc(100% + 6px); left: -8px;
      width: max-content; max-width: min(300px, 78vw); padding: 10px 12px;
      border-radius: 10px; background: var(--rq-nav); color: #fff;
      font-size: 12px; font-weight: 500; line-height: 1.45; text-align: left; white-space: normal;
      box-shadow: 0 10px 30px -10px rgb(11 16 36 / 55%);
    }
    .tip-bubble.align-end { left: auto; right: -8px; }
  `],
})
export class HelpTipComponent {
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  readonly label = input('More information');
  readonly align = input<'start' | 'end'>('start');
  readonly open = signal(false);

  toggle(event: Event): void {
    event.stopPropagation();
    this.open.update((value) => !value);
  }

  @HostListener('document:click', ['$event'])
  closeOnOutsideClick(event: Event): void {
    if (this.open() && !this.host.contains(event.target as Node)) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  closeOnEscape(): void {
    this.open.set(false);
  }
}
