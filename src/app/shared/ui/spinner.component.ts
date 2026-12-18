import { Component } from '@angular/core';

@Component({
  selector: 'app-ui-spinner',
  standalone: true,
  template: `
    <span
      class="block h-full w-full animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    ></span>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--color-primary, #402c53);
      }
    `,
  ],
})
export class UiSpinnerComponent {}
