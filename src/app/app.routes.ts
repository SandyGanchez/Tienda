import { Routes } from '@angular/router';
import { RoleGuard } from './services/auth.guard';
import { ClienteGuard } from './services/cliente.guard';
import { StartupComponent } from './startup/startup.component';

export const routes: Routes = [
  {
    path: '',
    component: StartupComponent,
    pathMatch: 'full',
  },
  { path: 'login', loadComponent: () => import('./login/login.page').then((m) => m.LoginPage) },
  { path: 'catalogo', loadComponent: () => import('./catalogo/catalogo.page').then((m) => m.CatalogoPage) },
  { path: 'catalogos', redirectTo: 'catalogo', pathMatch: 'full' },
  { path: 'carrito', loadComponent: () => import('./carrito/carrito.page').then((m) => m.CarritoPage) },
  {
    path: 'checkout',
    canActivate: [ClienteGuard],
    loadComponent: () => import('./checkout/checkout.page').then((m) => m.CheckoutPage),
  },
  {
    path: 'mis-pedidos',
    canActivate: [ClienteGuard],
    loadComponent: () => import('./mis-pedidos/mis-pedidos.page').then((m) => m.MisPedidosPage),
  },
  {
    path: 'mis-pedidos/:id',
    canActivate: [ClienteGuard],
    loadComponent: () => import('./mis-pedidos/pedido-detalle.page').then((m) => m.PedidoDetallePage),
  },
  {
    path: 'perfil',
    canActivate: [ClienteGuard],
    loadComponent: () => import('./perfil/perfil.page').then((m) => m.PerfilPage),
  },
  {
    path: 'home',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR'] },
    loadComponent: () => import('./home/home.page').then((m) => m.HomePage),
  },
  {
    path: 'empleados',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR'] },
    loadComponent: () => import('./empleados/empleados.page').then((m) => m.EmpleadosPage),
  },
  {
    path: 'clientes',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR'] },
    loadComponent: () => import('./clientes/clientes.page').then((m) => m.ClientesPage),
  },
  {
    path: 'cajero',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR', 'CAJERO'] },
    loadComponent: () => import('./cajero/cajero.page').then((m) => m.CajeroPage),
  },
  {
    path: 'ventas',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR', 'CAJERO'] },
    loadComponent: () => import('./ventas/historial-ventas.page').then((m) => m.HistorialVentasPage),
  },
  {
    path: 'ventas/:id',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR', 'CAJERO'] },
    loadComponent: () => import('./ventas/detalle-venta.page').then((m) => m.DetalleVentaPage),
  },
  {
    path: 'caja',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR', 'CAJERO'] },
    loadComponent: () => import('./caja/caja.page').then((m) => m.CajaPage),
  },
  {
    path: 'pedidos-online',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR'] },
    loadComponent: () => import('./pedidos-online/pedidos-online.page').then((m) => m.PedidosOnlinePage),
  },
  {
    path: 'pedidos-online/:id',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR'] },
    loadComponent: () => import('./pedidos-online/pedido-online-detalle.page').then((m) => m.PedidoOnlineDetallePage),
  },
  { path: 'categorias', loadComponent: () => import('./categorias/categorias.page').then((m) => m.CategoriasPage) },
  {
    path: 'configuracion',
    loadComponent: () => import('./configuracion/configuracion.page').then((m) => m.ConfiguracionPage),
  },
  { path: 'marcas', loadComponent: () => import('./marcas/marcas.page').then((m) => m.MarcasPage) },
  { path: 'productos', loadComponent: () => import('./productos/productos.page').then((m) => m.ProductosPage) },
  {
    path: 'mermas',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR', 'CAJERO'] },
    loadComponent: () => import('./mermas/mermas.page').then((m) => m.MermasPage),
  },
  {
    path: 'fiados',
    canActivate: [RoleGuard],
    data: { roles: ['ADMINISTRADOR', 'CAJERO'] },
    loadComponent: () => import('./fiados/fiados.page').then((m) => m.FiadosPage),
  },
  { path: '**', redirectTo: 'login' },
];
