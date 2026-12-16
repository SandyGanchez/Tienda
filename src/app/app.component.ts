import { Component, inject, OnInit } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SqliteService } from './services/sqlite.service';
import { SyncService } from './services/sync.service';
import { LiveUpdateService } from './services/live-update.service';
import { PushNotificationService } from './services/push-notification.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnInit {
  private readonly sqliteService = inject(SqliteService);
  private readonly syncService = inject(SyncService);
  readonly liveUpdate = inject(LiveUpdateService);
  private readonly pushService = inject(PushNotificationService);

  async ngOnInit(): Promise<void> {
    void this.liveUpdate.init();

    if (Capacitor.isNativePlatform()) {
      try {
        await StatusBar.setStyle({ style: Style.Light });
        await StatusBar.setBackgroundColor({ color: '#fff7fc' });
      } catch (e) {
        console.warn('No se pudo configurar StatusBar', e);
      }
    }

    // La restauración/hidratación de sesiones vive en StartupComponent/LoginPage
    // para respetar el bloqueo biométrico antes de leer tokens.
    void this.pushService.inicializar();
    void this.syncService.reintentar();
    try {
      await this.sqliteService.initDB();
    } catch (error: unknown) {
      console.error('No se pudo inicializar SQLite', error);
    }
  }
}
