import { productosService, validarProducto } from '../../../src/modules/productos/productos.service';
import { productoRepository } from '../../../src/db/repositories/producto.repository';
import { catalogoRepository } from '../../../src/db/repositories/catalogo.repository';
import { pedidoRepository } from '../../../src/db/repositories/pedido.repository';
import { mermaRepository } from '../../../src/db/repositories/merma.repository';
import { ventaRepository } from '../../../src/db/repositories/venta.repository';
import { storageService } from '../../../src/services/storage.service';

describe('ProductosService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('validarProducto', () => {
    it('debe validar un producto completo correctamente', () => {
      const error = validarProducto({
        nombre: 'Galletas de Chocolate',
        precio: 25.5,
        existencia: 10,
        costo: 15.0,
        stockMinimo: 2,
        idMarca: 1,
        idCat: 2,
      });
      expect(error).toBeNull();
    });

    it('debe requerir nombre', () => {
      const error = validarProducto({ nombre: '', precio: 10, existencia: 5, idMarca: 1, idCat: 1 });
      expect(error).toBe('El nombre del producto es obligatorio');
    });

    it('debe validar que precio y existencia sean positivos/válidos', () => {
      expect(validarProducto({ nombre: 'Item', precio: -1, existencia: 5, idMarca: 1, idCat: 1 })).toBe(
        'El precio de venta debe ser un número mayor o igual a cero',
      );

      expect(validarProducto({ nombre: 'Item', precio: 10, existencia: -3, idMarca: 1, idCat: 1 })).toBe(
        'La existencia debe ser un entero mayor o igual a cero',
      );
    });

    it('debe validar costo y stock mínimo opcionales pero no negativos', () => {
      expect(
        validarProducto({
          nombre: 'Item',
          precio: 10,
          existencia: 5,
          costo: -5,
          idMarca: 1,
          idCat: 1,
        }),
      ).toBe('El costo debe ser un número mayor o igual a cero');

      expect(
        validarProducto({
          nombre: 'Item',
          precio: 10,
          existencia: 5,
          stockMinimo: -1,
          idMarca: 1,
          idCat: 1,
        }),
      ).toBe('El stock mínimo debe ser un entero mayor o igual a cero');
    });

    it('debe validar que idMarca e idCat sean válidos', () => {
      expect(validarProducto({ nombre: 'Item', precio: 10, existencia: 5, idMarca: 0, idCat: 1 })).toBe(
        'Selecciona una marca válida',
      );

      expect(validarProducto({ nombre: 'Item', precio: 10, existencia: 5, idMarca: 1, idCat: null })).toBe(
        'Selecciona una categoría válida',
      );
    });
  });

  describe('Consultas y Listados de Productos', () => {
    it('obtenerProducto con y sin resultado', async () => {
      jest.spyOn(productoRepository, 'getProductoById').mockResolvedValueOnce(null);
      expect(await productosService.obtenerProducto(999)).toBeNull();

      jest.spyOn(productoRepository, 'getProductoById').mockResolvedValueOnce({
        idPro: 1,
        nombrePro: 'Test',
        precioVentaPro: 10,
        costoPro: null,
        existenciaPro: 5,
        stockMinimoPro: 1,
        tamanoPro: null,
        presentacionPro: null,
        tipoPro: null,
        codigoQR: null,
        skuPro: null,
        imagenPro: null,
        idMarca: null,
        idCat: null,
        activoPro: true,
      } as any);
      const res = await productosService.obtenerProducto(1);
      expect(res?.id).toBeDefined();
    });

    it('listarAdmin debe formatear precios y catalogos', async () => {
      jest.spyOn(productoRepository, 'listProductos').mockResolvedValue([
        {
          idPro: 1,
          nombrePro: 'Leche Entera',
          precioVentaPro: 28.0,
          costoPro: 20.0,
          existenciaPro: 15,
          stockMinimoPro: 3,
          tamanoPro: '1L',
          presentacionPro: 'Tetrapack',
          tipoPro: 'Lácteo',
          codigoQR: '7501234567890',
          skuPro: 'SKU-001',
          imagenPro: null,
          idMarca: 1,
          idCat: 1,
          activoPro: true,
        } as any,
      ]);
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([{ idMarca: 1, nombreMarca: 'Lala' } as any]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 1, nombreCat: 'Lácteos' } as any]);

      const items = await productosService.listarAdmin();
      expect(items.length).toBe(1);
      expect(items[0]?.nombre).toBe('Leche Entera');
      expect(items[0]?.marca?.nombre || items[0]?.marca).toBe('Lala');
      expect(items[0]?.precioVenta).toBe(28);
    });

    it('listarPos y listarPublico deben retornar productos activos', async () => {
      jest.spyOn(productoRepository, 'listProductos').mockResolvedValue([
        {
          idPro: 1,
          nombrePro: 'Agua',
          precioVentaPro: 10,
          existenciaPro: 20,
          codigoQR: 'QR123',
          skuPro: 'SKU1',
          imagenPro: null,
          idMarca: null,
          idCat: null,
          activoPro: true,
        } as any,
      ]);
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([]);

      const pos = await productosService.listarPos();
      expect(pos.length).toBe(1);
      expect(pos[0]?.nombre).toBe('Agua');

      const pub = await productosService.listarPublico();
      expect(pub.length).toBe(1);
    });

    it('listarPublicoPaginado pagina en backend, resuelve catálogos y filtra búsqueda', async () => {
      const pageSpy = jest.spyOn(productoRepository, 'listProductosPage').mockResolvedValueOnce({
        items: [
          {
            idPro: 1,
            idSuc: 1,
            nombrePro: 'Jugo de Naranja',
            precioVentaPro: 25,
            costoPro: 10,
            existenciaPro: 8,
            stockMinimoPro: 2,
            idMarca: 1,
            idCat: 1,
            activoPro: true,
          },
          {
            idPro: 2,
            idSuc: 1,
            nombrePro: 'Jugo Inactivo',
            precioVentaPro: 25,
            costoPro: 10,
            existenciaPro: 0,
            stockMinimoPro: 2,
            idMarca: 1,
            idCat: 1,
            activoPro: false,
          },
        ],
        nextCursor: 'cursor-2',
        hasMore: true,
      });
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([{ idMarca: 1, nombreMarca: 'Del Valle' } as any]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 1, nombreCat: 'Bebidas' } as any]);

      const pagina = await productosService.listarPublicoPaginado({ limit: 1, q: '  NARANJA ' });

      expect(pageSpy).toHaveBeenCalledWith(1, expect.objectContaining({ limit: 1, cursor: null, soloActivos: true }));
      expect(pagina.items).toHaveLength(1);
      expect(pagina.items[0]?.nombre).toBe('Jugo de Naranja');
      expect(pagina.items[0]?.marca?.nombre).toBe('Del Valle');
      expect(pagina.items[0]?.categoria?.nombre).toBe('Bebidas');
      expect(pagina.nextCursor).toBe('cursor-2');
      expect(pagina.hasMore).toBe(true);
      expect(pagina.categorias?.[0]?.nombre).toBe('Bebidas');
    });

    it('listarPublicoPaginado continúa con el cursor hasta completar la página y respeta filtros', async () => {
      const pageSpy = jest
        .spyOn(productoRepository, 'listProductosPage')
        .mockResolvedValueOnce({
          items: [
            {
              idPro: 1,
              idSuc: 1,
              nombrePro: 'Sin coincidencia',
              precioVentaPro: 10,
              costoPro: 5,
              existenciaPro: 2,
              stockMinimoPro: 1,
              idMarca: 2,
              idCat: 1,
              activoPro: true,
            },
          ],
          nextCursor: 'cursor-2',
          hasMore: true,
        })
        .mockResolvedValueOnce({
          items: [
            {
              idPro: 2,
              idSuc: 1,
              nombrePro: 'Agua Natural',
              precioVentaPro: 12,
              costoPro: 5,
              existenciaPro: 5,
              stockMinimoPro: 1,
              idMarca: 1,
              idCat: 2,
              activoPro: true,
            },
          ],
          nextCursor: null,
          hasMore: false,
        });
      jest
        .spyOn(catalogoRepository, 'listMarcas')
        .mockResolvedValue([
          { idMarca: 1, nombreMarca: 'Bonafont' } as any,
          { idMarca: 2, nombreMarca: 'Otra' } as any,
        ]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 2, nombreCat: 'Bebidas' } as any]);

      const pagina = await productosService.listarPublicoPaginado({
        limit: 1,
        cursor: null,
        q: 'agua',
        idCat: 2,
        idMarca: 1,
      });

      expect(pageSpy).toHaveBeenNthCalledWith(
        1,
        1,
        expect.objectContaining({ limit: 1, cursor: null, idCat: 2, idMarca: 1 }),
      );
      expect(pageSpy).toHaveBeenNthCalledWith(
        2,
        1,
        expect.objectContaining({ limit: 1, cursor: 'cursor-2', idCat: 2, idMarca: 1 }),
      );
      expect(pagina.items).toHaveLength(1);
      expect(pagina.items[0]?.nombre).toBe('Agua Natural');
      expect(pagina.nextCursor).toBeNull();
      expect(pagina.hasMore).toBe(false);
    });

    it('listarPublicoPaginado busca sin distinguir acentos ni orden de palabras', async () => {
      const pageSpy = jest.spyOn(productoRepository, 'listProductosPage').mockResolvedValueOnce({
        items: [
          {
            idPro: 7,
            idSuc: 1,
            nombrePro: 'Café Molido Clásico',
            precioVentaPro: 55,
            costoPro: 40,
            existenciaPro: 4,
            stockMinimoPro: 1,
            idMarca: 3,
            idCat: 2,
            activoPro: true,
          },
        ],
        nextCursor: null,
        hasMore: false,
      });
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([{ idMarca: 3, nombreMarca: 'Nestlé' } as any]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 2, nombreCat: 'Desayuno' } as any]);

      const pagina = await productosService.listarPublicoPaginado({ limit: 5, q: '  MOLIDO   cafe  nestle ' });

      expect(pageSpy).toHaveBeenCalledWith(1, expect.objectContaining({ limit: 5, cursor: null }));
      expect(pagina.items).toHaveLength(1);
      expect(pagina.items[0]?.nombre).toBe('Café Molido Clásico');
    });

    it('listarPublicoPaginado devuelve categorías solo en la primera página', async () => {
      jest.spyOn(productoRepository, 'listProductosPage').mockResolvedValueOnce({
        items: [
          {
            idPro: 2,
            idSuc: 1,
            nombrePro: 'Agua Natural',
            precioVentaPro: 12,
            costoPro: 5,
            existenciaPro: 5,
            stockMinimoPro: 1,
            idMarca: 1,
            idCat: 2,
            activoPro: true,
          },
        ],
        nextCursor: null,
        hasMore: false,
      });
      jest.spyOn(catalogoRepository, 'listMarcas').mockResolvedValue([{ idMarca: 1, nombreMarca: 'Bonafont' } as any]);
      jest.spyOn(catalogoRepository, 'listCategorias').mockResolvedValue([{ idCat: 2, nombreCat: 'Bebidas' } as any]);

      const pagina = await productosService.listarPublicoPaginado({ limit: 4, cursor: 'cursor-pagina-2' });

      expect(pagina.categorias).toEqual([]);
      expect(pagina.items[0]?.marca?.nombre).toBe('Bonafont');
      expect(pagina.items[0]?.categoria?.nombre).toBe('Bebidas');
    });

    it('listarPublicoPaginado valida el límite máximo', async () => {
      await expect(productosService.listarPublicoPaginado({ limit: 51 })).rejects.toMatchObject({ status: 400 });
      await expect(productosService.listarPublicoPaginado({ limit: 0 })).rejects.toMatchObject({ status: 400 });
    });

    it('buscarPorQR debe retornar el producto si existe', async () => {
      jest.spyOn(productoRepository, 'findByCodigoQR').mockResolvedValue({
        idPro: 2,
        nombrePro: 'Agua Natural',
        precioVentaPro: 12.0,
        costoPro: 6.0,
        existenciaPro: 50,
        stockMinimoPro: 5,
        codigoQR: '1122334455',
        activoPro: true,
      } as any);

      const prod = await productosService.buscarPorQR('1122334455');
      expect(prod).not.toBeNull();
      expect(prod?.nombre).toBe('Agua Natural');
    });
  });

  describe('Creación, Actualización e Imágenes', () => {
    it('crear debe rechazar validaciones o código repetido', async () => {
      await expect(productosService.crear({ nombre: '' })).rejects.toMatchObject({ status: 400 });

      jest.spyOn(productoRepository, 'findByCodigoQR').mockResolvedValue({ idPro: 99 } as any);
      await expect(
        productosService.crear({
          nombre: 'Producto Repetido',
          precio: 20,
          existencia: 5,
          idMarca: 1,
          idCat: 1,
          codigoQR: 'EXISTE_123',
        }),
      ).rejects.toMatchObject({
        status: 409,
        message: 'El código de barras ya pertenece a otro producto',
      });
    });

    it('crear debe insertar y retornar el producto creado', async () => {
      jest.spyOn(productoRepository, 'findByCodigoQR').mockResolvedValue(null);
      jest.spyOn(productoRepository, 'createProducto').mockResolvedValue({ idPro: 10 } as any);
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValue({
        id: 'enc10',
        nombre: 'Nuevo Producto',
        precioVenta: 30,
      } as any);

      const creado = await productosService.crear({
        nombre: 'Nuevo Producto',
        precio: 30,
        existencia: 10,
        idMarca: 1,
        idCat: 1,
      });

      expect(creado?.id).toBeDefined();
    });

    it('actualizar validaciones y éxito', async () => {
      await expect(productosService.actualizar(1, { nombre: '' })).rejects.toMatchObject({ status: 400 });

      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce(null);
      await expect(
        productosService.actualizar(1, { nombre: 'P', precio: 10, existencia: 1, idMarca: 1, idCat: 1 }),
      ).rejects.toMatchObject({ status: 404 });

      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValue({ id: 'enc1', idPro: 1 } as any);
      jest.spyOn(productoRepository, 'findByCodigoQR').mockResolvedValue({ idPro: 99 } as any);
      await expect(
        productosService.actualizar(1, {
          nombre: 'P',
          precio: 10,
          existencia: 1,
          idMarca: 1,
          idCat: 1,
          codigoQR: '123',
        }),
      ).rejects.toMatchObject({ status: 409 });

      jest.spyOn(productoRepository, 'findByCodigoQR').mockResolvedValue(null);
      jest.spyOn(productoRepository, 'updateProducto').mockResolvedValue({ idPro: 1 } as any);
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValue({ id: 'enc1', idPro: 1 } as any);
      const act = await productosService.actualizar(1, {
        nombre: 'Producto Actualizado',
        precio: 35,
        existencia: 8,
        idMarca: 1,
        idCat: 1,
      });
      expect(act?.id).toBeDefined();
    });

    it('presignImagen valida existencia/MIME/tamaño y genera key bajo el producto', async () => {
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce(null);
      await expect(productosService.presignImagen(1, 'image/png', 100)).rejects.toMatchObject({ status: 404 });

      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({ idPro: 1, nombre: 'Galleta' } as any);
      await expect(productosService.presignImagen(1, 'application/pdf', 100)).rejects.toMatchObject({ status: 400 });

      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({ idPro: 1, nombre: 'Galleta' } as any);
      await expect(productosService.presignImagen(1, 'image/png', 0)).rejects.toMatchObject({ status: 400 });

      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({ idPro: 1, nombre: 'Galleta' } as any);
      const storageSpy = jest.spyOn(storageService, 'generarPresignedUpload').mockResolvedValue({
        uploadUrl: 'http://presigned',
        key: 'uploads/productos/1/foto.png',
        publicUrl: 'https://cdn.test.example.com/uploads/productos/1/foto.png',
        fileName: 'foto.png',
        expiresIn: 900,
        maxBytes: 10 * 1024 * 1024,
      });
      const presign = await productosService.presignImagen(1, 'image/png', 100);
      expect(presign.uploadUrl).toBeDefined();
      expect(storageSpy).toHaveBeenCalledWith({
        folder: 'productos',
        mimeType: 'image/png',
        contentLength: 100,
        ownerSegments: [1],
        nombreArchivoOriginal: 'Galleta',
      });
    });

    it('confirmarImagen valida propiedad/HeadObject, actualiza URL CDN y elimina imagen anterior', async () => {
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce(null);
      await expect(productosService.confirmarImagen(1, 'uploads/productos/1/a.png')).rejects.toMatchObject({
        status: 404,
      });

      jest
        .spyOn(productosService, 'obtenerProducto')
        .mockResolvedValueOnce({ id: 'enc10', idPro: 10, imagen: '/uploads/productos/antigua.jpg' } as any)
        .mockResolvedValueOnce({
          id: 'enc10',
          idPro: 10,
          imagen: 'https://cdn.test.example.com/uploads/productos/10/nueva.jpg',
        } as any);
      const updateSpy = jest.spyOn(productoRepository, 'updateProducto').mockResolvedValue({ idPro: 10 } as any);
      jest.spyOn(storageService, 'verificarSubida').mockResolvedValue({
        key: 'uploads/productos/10/nueva.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 100,
      });
      const deleteSpy = jest.spyOn(storageService, 'eliminarArchivo').mockResolvedValue();

      const res = await productosService.confirmarImagen(10, 'uploads/productos/10/nueva.jpg');
      expect(res?.imagen).toContain('/uploads/productos/10/nueva.jpg');
      expect(updateSpy).toHaveBeenCalledWith(
        10,
        {
          imagenPro: 'https://cdn.test.example.com/uploads/productos/10/nueva.jpg',
        },
        1,
      );
      expect(deleteSpy).toHaveBeenCalledWith('/uploads/productos/antigua.jpg');

      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({ idPro: 10 } as any);
      await expect(productosService.confirmarImagen(10, 'uploads/productos/11/nueva.jpg')).rejects.toMatchObject({
        status: 400,
      });
    });

    it('eliminar debe rechazar no encontrado o con existencias/ventas/mermas', async () => {
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce(null);
      await expect(productosService.eliminar(5)).rejects.toMatchObject({ status: 404 });

      // Rechazar si tiene existencias > 0
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({
        idPro: 5,
        nombre: 'Producto con stock',
        existencia: 10,
      } as any);
      await expect(productosService.eliminar(5)).rejects.toMatchObject({ status: 409 });

      // Rechazar si tiene mermas asociadas
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({
        idPro: 5,
        nombre: 'Producto con merma',
        existencia: 0,
      } as any);
      jest.spyOn(mermaRepository, 'listMermas').mockResolvedValueOnce([{ idPro: 5 } as any]);
      await expect(productosService.eliminar(5)).rejects.toMatchObject({ status: 409 });

      // Rechazar si tiene ventas asociadas
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({
        idPro: 5,
        nombre: 'Producto con venta',
        existencia: 0,
      } as any);
      jest.spyOn(mermaRepository, 'listMermas').mockResolvedValueOnce([]);
      jest.spyOn(ventaRepository, 'listVentas').mockResolvedValueOnce([{ detalles: [{ idPro: 5 }] } as any]);
      await expect(productosService.eliminar(5)).rejects.toMatchObject({ status: 409 });

      // Eliminar con éxito si no tiene existencias ni movimientos
      jest.spyOn(productosService, 'obtenerProducto').mockResolvedValueOnce({
        idPro: 5,
        nombre: 'Producto sin movimientos',
        existencia: 0,
        imagen: '/uploads/productos/foto.jpg',
      } as any);
      jest.spyOn(mermaRepository, 'listMermas').mockResolvedValueOnce([]);
      jest.spyOn(ventaRepository, 'listVentas').mockResolvedValueOnce([]);
      jest.spyOn(pedidoRepository, 'listPedidosAdmin').mockResolvedValueOnce([]);
      jest.spyOn(storageService, 'eliminarArchivo').mockResolvedValue(undefined as any);
      jest.spyOn(productoRepository, 'deleteProducto').mockResolvedValue(true as any);

      const res = await productosService.eliminar(5);
      expect(res.message).toBe('Producto eliminado correctamente');
    });
  });

  describe('consultarExterno (Open Food Facts)', () => {
    it('debe mapear respuesta de producto encontrado', async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          product: {
            product_name: 'Nutella 350g',
            brands: 'Ferrero',
            categories: 'Untables',
            quantity: '350g',
            image_front_url: 'https://images.openfoodfacts.org/nutella.jpg',
          },
        }),
      });
      global.fetch = mockFetch as any;

      const resultado = await productosService.consultarExterno('750101112233');
      expect(resultado.encontrado).toBe(true);
      expect(resultado.nombre).toBe('Nutella 350g');
      expect(resultado.marca).toBe('Ferrero');
    });

    it('debe manejar producto no encontrado con 404', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }) as any;

      const resultado = await productosService.consultarExterno('0000000000');
      expect(resultado.encontrado).toBe(false);
    });

    it('debe manejar error 500 del proveedor', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      }) as any;

      await expect(productosService.consultarExterno('0000000000')).rejects.toMatchObject({
        status: 502,
      });
    });
  });
});
