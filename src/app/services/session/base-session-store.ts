import { BehaviorSubject, Observable } from 'rxjs';
import { StorageDriver } from '../storage/storage-driver.interface';

export interface SessionPrincipal {
  token?: string | null;
}

export type SessionNormalizer<T> = (raw: unknown) => T | null;

/**
 * =========================================================================
 * Liskov Substitution Principle (LSP) - Base Session Store
 * =========================================================================
 * Contrato y comportamiento base para almacenamiento en memoria de sesiones.
 * La persistencia (web síncrona / nativa segura asíncrona) la aportan los
 * subtipos PersistentSessionStore; cualquier implementación respeta las
 * invariantes de lectura/escritura/limpieza.
 */
export abstract class BaseSessionStore<T extends object> {
  protected readonly subject: BehaviorSubject<T | null>;
  readonly sesion$: Observable<T | null>;
  private readonly normalizador?: SessionNormalizer<T>;

  constructor(
    protected readonly clave: string,
    protected readonly storage: StorageDriver,
    autoCargar = true,
    normalizador?: SessionNormalizer<T>,
  ) {
    this.normalizador = normalizador;
    this.subject = new BehaviorSubject<T | null>(autoCargar ? this.leer() : null);
    this.sesion$ = this.subject.asObservable();
  }

  get sesion(): T | null {
    return this.subject.value;
  }

  get token(): string | null {
    const actual = this.sesion as { token?: unknown } | null;
    return typeof actual?.token === 'string' ? actual.token : null;
  }

  guardar(sesion: T): void {
    try {
      this.storage.setItem(this.clave, JSON.stringify(sesion));
    } catch {
      // El estado en memoria se conserva aunque falle el almacenamiento
    }
    this.subject.next(sesion);
  }

  limpiar(): void {
    try {
      this.storage.removeItem(this.clave);
    } catch {
      // Ignorar errores de almacenamiento
    }
    this.subject.next(null);
  }

  protected hidratar(sesion: T | null): void {
    this.subject.next(sesion);
  }

  protected parsearSesion(raw: string | null): T | null {
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (this.normalizador) return this.normalizador(parsed);
      return typeof parsed === 'object' && parsed !== null ? (parsed as T) : null;
    } catch {
      return null;
    }
  }

  protected leer(): T | null {
    try {
      const raw = this.storage.getItem(this.clave);
      if (!raw) return null;
      const sesion = this.parsearSesion(raw);
      if (!sesion) {
        // Limpia sesiones legacy inválidas (p. ej. offline-token-* o formato corrupto)
        try {
          this.storage.removeItem(this.clave);
        } catch {
          // Ignorar
        }
      }
      return sesion;
    } catch {
      return null;
    }
  }
}
