import { Component } from '@angular/core';

@Component({
  selector: 'app-ui-skeleton',
  standalone: true,
  template: '',
  styles: [
    `
      :host {
        display: block;
        background: color-mix(in srgb, var(--color-surface-variant, #ebdeed) 75%, transparent);
        animation: ui-skeleton-pulse 1.5s ease-in-out infinite;
      }

      @keyframes ui-skeleton-pulse {
        0%,
        100% {
          opacity: 1;
        }
        50% {
          opacity: 0.45;
        }
      }
    `,
  ],
})
export class UiSkeletonComponent {}
