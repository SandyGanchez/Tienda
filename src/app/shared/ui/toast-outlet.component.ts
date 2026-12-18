import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ToastButton, ToastPosition, ToastService } from './toast.service';

@Component({
  selector: 'app-toast-outlet',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (toast.current(); as actual) {
      <div
        class="fixed inset-x-0 z-[10000] flex justify-center px-4 pointer-events-none"
        [ngClass]="wrapperClasses(actual.options.position)"
      >
        <div
          class="pointer-events-auto w-full max-w-[520px] rounded-[20px] border border-l-4 px-4 py-3 shadow-2xl backdrop-blur-md font-sans"
          [ngClass]="colorClasses(actual.options.color)"
          role="alert"
          aria-live="polite"
        >
          <div class="min-w-0">
            <p *ngIf="actual.options.header" class="font-heading font-bold text-sm leading-snug mb-0.5">
              {{ actual.options.header }}
            </p>
            <p *ngIf="actual.options.message" class="text-sm font-semibold leading-relaxed whitespace-pre-line">
              {{ actual.options.message }}
            </p>
          </div>

          <div
            *ngIf="actual.options.buttons && actual.options.buttons.length > 0"
            class="mt-2.5 flex flex-wrap justify-end gap-2"
          >
            <button
              *ngFor="let button of actual.options.buttons"
              type="button"
              class="rounded-full border border-current/25 px-3 py-1 text-xs font-bold transition-opacity hover:opacity-80 active:scale-95"
              [ngClass]="button.role === 'cancel' ? 'opacity-80' : 'bg-white/70 text-primary'"
              (click)="toast.ejecutarBoton(actual.id, button)"
            >
              {{ textoBoton(button) }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ToastOutletComponent {
  readonly toast = inject(ToastService);

  wrapperClasses(position?: ToastPosition): string {
    if (position === 'bottom') return 'bottom-0 pb-[max(16px,var(--safe-area-bottom))] items-end';
    if (position === 'middle') return 'inset-y-0 items-center';
    return 'top-0 pt-[max(14px,var(--safe-area-top))] items-start';
  }

  colorClasses(color?: string): string {
    switch (color) {
      case 'success':
        return 'border-emerald-200 border-l-emerald-600 bg-emerald-50/95 text-emerald-900';
      case 'warning':
        return 'border-amber-200 border-l-amber-500 bg-amber-50/95 text-amber-900';
      case 'danger':
      case 'error':
        return 'border-red-200 border-l-red-600 bg-red-50/95 text-red-900';
      case 'primary':
        return 'border-primary/20 border-l-primary bg-surface-container-lowest/95 text-on-surface';
      default:
        return 'border-outline-variant/40 border-l-primary bg-surface-container-lowest/95 text-on-surface';
    }
  }

  textoBoton(button: ToastButton): string {
    return button.text || (button.role === 'cancel' ? 'Cerrar' : 'Aceptar');
  }
}
