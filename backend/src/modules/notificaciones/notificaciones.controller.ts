import { Request, Response, NextFunction } from 'express';
import { IFcmService, FcmService } from './fcm.service';
import { texto } from '../../utils/formatters';

export class NotificacionesController {
  constructor(private readonly fcmService: IFcmService = new FcmService()) {}

  registrarToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const token = texto(body.token);

      if (!token) {
        res.status(400).json({ message: 'El token FCM es requerido' });
        return;
      }

      const plataformaNormalizada = texto(body.plataforma).toUpperCase() === 'ANDROID' ? 'ANDROID' : 'WEB';

      const usuarioId = req.cliente?.idCliente || req.empleado?.idEmp;
      const tipoUsuario = req.cliente ? 'CLIENTE' : 'EMPLEADO';

      if (!usuarioId) {
        res.status(401).json({ message: 'No autenticado' });
        return;
      }

      await this.fcmService.registrarToken({
        usuarioId,
        tipoUsuario,
        token,
        plataforma: plataformaNormalizada,
        dispositivo: texto(body.dispositivo) || 'Dispositivo Desconocido',
      });

      res.status(200).json({ success: true, message: 'Token FCM registrado exitosamente' });
    } catch (error) {
      next(error);
    }
  };

  eliminarToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = texto(req.params.token) || texto(req.body?.token);
      const usuarioId = req.cliente?.idCliente || req.empleado?.idEmp;
      const tipoUsuario = req.cliente ? 'CLIENTE' : 'EMPLEADO';

      if (!token) {
        res.status(400).json({ message: 'El token FCM es requerido' });
        return;
      }

      if (!usuarioId) {
        res.status(401).json({ message: 'No autenticado' });
        return;
      }

      await this.fcmService.eliminarToken(usuarioId, tipoUsuario, token);
      res.status(200).json({ success: true, message: 'Token FCM desregistrado exitosamente' });
    } catch (error) {
      next(error);
    }
  };

  enviarPrueba = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const usuarioId = req.cliente?.idCliente || req.empleado?.idEmp;
      const tipoUsuario = req.cliente ? 'CLIENTE' : 'EMPLEADO';

      if (!usuarioId) {
        res.status(401).json({ message: 'No autenticado' });
        return;
      }

      const urlDestino = tipoUsuario === 'CLIENTE' ? '/catalogo' : '/pedidos-online';
      const payload = {
        titulo: '🔔 Notificación de Prueba DonaPaty',
        cuerpo: '¡Las notificaciones push están configuradas y funcionando correctamente!',
        data: { url: urlDestino, fecha: new Date().toISOString() },
      };

      const resultado =
        tipoUsuario === 'CLIENTE'
          ? await this.fcmService.enviarACliente(usuarioId, payload)
          : await this.fcmService.enviarAEmpleados(payload);

      res.status(200).json({
        success: true,
        message:
          resultado.exitosos > 0
            ? `Notificación enviada exitosamente a ${resultado.exitosos} dispositivo(s).`
            : 'No se encontraron tokens registrados para este usuario o falló el despacho.',
        ...resultado,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const notificacionesController = new NotificacionesController();
