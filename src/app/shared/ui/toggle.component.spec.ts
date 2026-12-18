import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UiToggleComponent } from './toggle.component';

describe('UiToggleComponent', () => {
  let fixture: ComponentFixture<UiToggleComponent>;
  let component: UiToggleComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [UiToggleComponent] }).compileComponents();
    fixture = TestBed.createComponent(UiToggleComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('alterna el estado y emite el cambio', () => {
    spyOn(component.checkedChange, 'emit');
    component.toggle();
    expect(component.checked).toBeTrue();
    expect(component.checkedChange.emit).toHaveBeenCalledWith(true);
  });

  it('no cambia cuando está deshabilitado', () => {
    component.disabled = true;
    component.toggle();
    expect(component.checked).toBeFalse();
  });
});
