import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { UiSpinnerComponent } from '../shared/ui/spinner.component';

@Component({
  selector: 'app-caja',
  template: `
    <div class="flex h-screen items-center justify-center">
      <app-ui-spinner class="w-8 h-8"></app-ui-spinner>
    </div>
  `,
  standalone: true,
  imports: [UiSpinnerComponent],
})
export class CajaPage implements OnInit {
  private readonly router = inject(Router);

  ngOnInit(): void {
    void this.router.navigate(['/ventas'], { queryParams: { tab: 'cortes' }, replaceUrl: true });
  }
}
