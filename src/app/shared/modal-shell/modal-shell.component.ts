import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, OnChanges, Output, SimpleChanges } from '@angular/core';

export type ModalSize = 'sm' | 'md' | 'lg' | 'full' | 'sheet';

@Component({
  selector: 'app-modal-shell',
  templateUrl: './modal-shell.component.html',
  styleUrls: ['./modal-shell.component.scss'],
  standalone: true,
  imports: [CommonModule],
})
export class ModalShellComponent implements OnChanges {
  @Input() isOpen = false;
  @Input() title = '';
  @Input() subtitle = '';
  @Input() showHeader = true;
  @Input() showFooter = false;
  @Input() showCloseButton = true;
  @Input() closeButtonPosition: 'start' | 'end' = 'start';
  @Input() size: ModalSize = 'md';
  @Input() initialBreakpoint?: number;
  @Input() breakpoints?: number[];
  @Input() backdropDismiss = true;
  @Input() useIonContent = true;
  @Input() focusTrap = true;
  @Input() customClass = '';

  @Output() closed = new EventEmitter<void>();
  @Output() didDismiss = new EventEmitter<void>();
  @Output() didPresent = new EventEmitter<void>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['isOpen']?.currentValue === true) {
      setTimeout(() => this.didPresent.emit(), 0);
    }
  }

  get computedClass(): string {
    const sizeClass = `modal-shell-${this.size}`;
    return [sizeClass, this.customClass].filter(Boolean).join(' ');
  }

  get overlayClasses(): string {
    if (this.size === 'sheet') return 'items-end justify-center p-0';
    if (this.size === 'full') return 'items-stretch justify-stretch p-0';
    return 'items-center justify-center p-4';
  }

  get panelClasses(): string {
    switch (this.size) {
      case 'sm':
        return 'w-[92%] max-w-[440px] max-h-[85vh] rounded-[24px]';
      case 'lg':
        return 'w-[94%] max-w-[860px] max-h-[92vh] rounded-[24px]';
      case 'sheet':
        return 'w-full max-w-3xl max-h-[92vh] rounded-t-[24px]';
      case 'full':
        return 'w-full h-full rounded-none';
      default:
        return 'w-[92%] max-w-[620px] max-h-[90vh] rounded-[24px]';
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.isOpen) return;
    if (this.backdropDismiss) this.onDismiss();
    else this.onClose();
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    if (this.backdropDismiss) this.onDismiss();
  }

  onClose(): void {
    this.closed.emit();
  }

  onDismiss(): void {
    this.didDismiss.emit();
    this.closed.emit();
  }

  onDidPresent(): void {
    this.didPresent.emit();
  }
}
