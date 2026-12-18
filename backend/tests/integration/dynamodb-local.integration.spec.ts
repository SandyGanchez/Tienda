import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../src/db/dynamo.client';
import { BaseDynamoRepository } from '../../src/db/base.repository';
import { productoRepository } from '../../src/db/repositories/producto.repository';
import { ventaRepository } from '../../src/db/repositories/venta.repository';
import { pedidoRepository } from '../../src/db/repositories/pedido.repository';

class PaginacionRepository extends BaseDynamoRepository<{ id: number; nombre: string }> {
  constructor() {
    super(TABLE_NAME);
  }
}

const endpoint = process.env.DYNAMODB_ENDPOINT || 'http://127.0.0.1:8000';
const credenciales = { accessKeyId: 'local', secretAccessKey: 'local' };
const adminClient = new DynamoDBClient({ region: 'us-east-1', endpoint, credentials: credenciales });

async function crearTabla(): Promise<void> {
  try {
    await adminClient.send(new DeleteTableCommand({ TableName: TABLE_NAME }));
  } catch {
    // La tabla aún no existe
  }

  await adminClient.send(
    new CreateTableCommand({
      TableName: TABLE_NAME,
      BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      AttributeDefinitions: [
        { AttributeName: 'PK', AttributeType: 'S' },
        { AttributeName: 'SK', AttributeType: 'S' },
        { AttributeName: 'GSI1PK', AttributeType: 'S' },
        { AttributeName: 'GSI1SK', AttributeType: 'S' },
        { AttributeName: 'GSI2PK', AttributeType: 'S' },
        { AttributeName: 'GSI2SK', AttributeType: 'S' },
      ],
      GlobalSecondaryIndexes: [
        {
          IndexName: 'GSI1',
          KeySchema: [
            { AttributeName: 'GSI1PK', KeyType: 'HASH' },
            { AttributeName: 'GSI1SK', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
        {
          IndexName: 'GSI2',
          KeySchema: [
            { AttributeName: 'GSI2PK', KeyType: 'HASH' },
            { AttributeName: 'GSI2SK', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ],
    }),
  );
}

async function seedProducto(idPro: number, existencia: number, precio = 10, costo = 4): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: `SUC#1`,
        SK: `PROD#${idPro}`,
        idPro,
        idSuc: 1,
        nombrePro: `Producto ${idPro}`,
        precioVentaPro: precio,
        costoPro: costo,
        existenciaPro: existencia,
        stockMinimoPro: 1,
        activoPro: true,
        GSI1PK: 'CAT#1#PRODS',
        GSI1SK: String(precio).padStart(8, '0'),
      },
    }),
  );
}

async function seedCaja(idSesionCaja: number): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: {
        PK: 'SUC#1',
        SK: `SESION#${idSesionCaja}`,
        idSesionCaja,
        idSuc: 1,
        idEmp: 1,
        estado: 'ABIERTA',
        fondoInicial: 100,
        totalVentas: 0,
        totalEfectivo: 0,
        totalTarjeta: 0,
        totalTransferencia: 0,
        totalFiado: 0,
        numeroVentas: 0,
        totalIngresos: 0,
        totalRetiros: 0,
        fechaApertura: '2026-09-19T10:00:00.000Z',
      },
    }),
  );
}

async function obtenerItem(key: Record<string, string>) {
  const res = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: key, ConsistentRead: true }));
  return res.Item as Record<string, unknown> | undefined;
}

describe('Integración DynamoDB Local (Docker)', () => {
  beforeAll(async () => {
    await crearTabla();
  });

  afterAll(async () => {
    try {
      await adminClient.send(new DeleteTableCommand({ TableName: TABLE_NAME }));
    } catch {
      // limpieza best-effort
    }
    adminClient.destroy();
  });

  describe('Paginación real con ExclusiveStartKey', () => {
    it('queryItems/queryAll devuelve todos los elementos a través de múltiples páginas', async () => {
      const repo = new PaginacionRepository();
      for (let i = 1; i <= 120; i += 1) {
        await repo.putItem({
          PK: 'PAGE#1',
          SK: `ITEM#${String(i).padStart(4, '0')}`,
          id: i,
          nombre: `Item ${i}`,
        });
      }

      const primera = await repo.queryPage(
        'PK = :pk AND begins_with(SK, :sk)',
        { ':pk': 'PAGE#1', ':sk': 'ITEM#' },
        { limit: 25, consistentRead: true },
      );
      expect(primera.items).toHaveLength(25);
      expect(primera.hasMore).toBe(true);
      expect(primera.nextCursor).toBeTruthy();

      const ids: number[] = [];
      let cursor: string | null | undefined;
      let paginas = 0;
      do {
        const pagina = await repo.queryPage(
          'PK = :pk AND begins_with(SK, :sk)',
          { ':pk': 'PAGE#1', ':sk': 'ITEM#' },
          { limit: 25, cursor, consistentRead: true },
        );
        ids.push(...pagina.items.map((i) => i.id));
        cursor = pagina.nextCursor;
        paginas += 1;
      } while (cursor && paginas < 20);

      expect(paginas).toBe(5);
      expect(ids).toHaveLength(120);
      expect(new Set(ids).size).toBe(120);

      const todos = await repo.queryAll(
        'PK = :pk AND begins_with(SK, :sk)',
        { ':pk': 'PAGE#1', ':sk': 'ITEM#' },
        { consistentRead: true },
      );
      expect(todos).toHaveLength(120);
    });
  });

  describe('Ventas: BatchGet, stock atómico, idempotencia y cancelación', () => {
    it('BatchGet devuelve productos y rechaza más de 100 claves', async () => {
      await seedProducto(1, 5);
      await seedProducto(2, 2);
      const productos = await productoRepository.getProductosByIds([1, 2], 1);
      expect(productos.map((p) => p.idPro).sort()).toEqual([1, 2]);
      const demasiados = Array.from({ length: 101 }, (_, i) => i + 1);
      await expect(productoRepository.getProductosByIds(demasiados, 1)).rejects.toMatchObject({ status: 400 });
    });

    it('crea venta descontando stock/caja e idempotencia; rechaza sobreventa sin efectos parciales', async () => {
      await seedProducto(10, 5);
      await seedProducto(11, 2);
      await seedCaja(50);
      const uuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

      const venta = await ventaRepository.createVenta({
        idSuc: 1,
        idEmp: 1,
        idSesionCaja: 50,
        uuidVenta: uuid,
        totalVenta: 30,
        metodoPago: 'EFECTIVO',
        items: [
          { idPro: 10, cantidad: 2, precioUnitario: 10, costoUnitario: 4 },
          { idPro: 11, cantidad: 1, precioUnitario: 10, costoUnitario: 4 },
        ],
      });

      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#10' }))?.existenciaPro).toBe(3);
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#11' }))?.existenciaPro).toBe(1);
      const caja = await obtenerItem({ PK: 'SUC#1', SK: 'SESION#50' });
      expect(caja?.totalVentas).toBe(30);
      expect(caja?.totalEfectivo).toBe(30);
      expect(caja?.numeroVentas).toBe(1);
      expect(await obtenerItem({ PK: `IDEMP#${uuid}`, SK: 'VENTA' })).toBeDefined();

      // Misma uuid no duplica ni vuelve a descontar stock
      const repetida = await ventaRepository.createVenta({
        idSuc: 1,
        idEmp: 1,
        idSesionCaja: 50,
        uuidVenta: uuid,
        totalVenta: 30,
        metodoPago: 'EFECTIVO',
        items: [{ idPro: 10, cantidad: 2, precioUnitario: 10, costoUnitario: 4 }],
      });
      expect(repetida.idVenta).toBe(venta.idVenta);
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#10' }))?.existenciaPro).toBe(3);

      // Concurrencia con el mismo uuid: ambos responden la misma venta y solo descuenta una vez
      const uuidConcurrente = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const [r1, r2] = await Promise.all([
        ventaRepository.createVenta({
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 50,
          uuidVenta: uuidConcurrente,
          totalVenta: 10,
          metodoPago: 'EFECTIVO',
          items: [{ idPro: 10, cantidad: 1, precioUnitario: 10, costoUnitario: 4 }],
        }),
        ventaRepository.createVenta({
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 50,
          uuidVenta: uuidConcurrente,
          totalVenta: 10,
          metodoPago: 'EFECTIVO',
          items: [{ idPro: 10, cantidad: 1, precioUnitario: 10, costoUnitario: 4 }],
        }),
      ]);
      expect(r1.idVenta).toBe(r2.idVenta);
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#10' }))?.existenciaPro).toBe(2);

      // Stock insuficiente: toda la transacción se cancela sin tocar otros productos ni caja
      const uuidFallida = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      await expect(
        ventaRepository.createVenta({
          idSuc: 1,
          idEmp: 1,
          idSesionCaja: 50,
          uuidVenta: uuidFallida,
          totalVenta: 100,
          metodoPago: 'EFECTIVO',
          items: [
            { idPro: 10, cantidad: 1, precioUnitario: 10, costoUnitario: 4 },
            { idPro: 11, cantidad: 5, precioUnitario: 18, costoUnitario: 4 },
          ],
        }),
      ).rejects.toMatchObject({ status: 400 });
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#10' }))?.existenciaPro).toBe(2);
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#11' }))?.existenciaPro).toBe(1);
      expect(await obtenerItem({ PK: `IDEMP#${uuidFallida}`, SK: 'VENTA' })).toBeUndefined();
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'SESION#50' }))?.totalVentas).toBe(40);
    });

    it('cancelar venta restaura stock/caja una sola vez y rechaza doble cancelación', async () => {
      await seedProducto(20, 4);
      await seedCaja(51);
      const uuid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const venta = await ventaRepository.createVenta({
        idSuc: 1,
        idEmp: 1,
        idSesionCaja: 51,
        uuidVenta: uuid,
        totalVenta: 20,
        metodoPago: 'TARJETA',
        items: [{ idPro: 20, cantidad: 2, precioUnitario: 10, costoUnitario: 4 }],
      });
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#20' }))?.existenciaPro).toBe(2);

      const cancelada = await ventaRepository.cancelarVenta(venta.idVenta, 1, 1, 'Error de cobro');
      expect(cancelada.estado).toBe('CANCELADA');
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#20' }))?.existenciaPro).toBe(4);
      const caja = await obtenerItem({ PK: 'SUC#1', SK: 'SESION#51' });
      expect(caja?.totalVentas).toBe(0);
      expect(caja?.totalTarjeta).toBe(0);
      expect(caja?.numeroVentas).toBe(0);

      await expect(ventaRepository.cancelarVenta(venta.idVenta, 1, 1, 'Error de cobro')).rejects.toMatchObject({
        status: 409,
      });
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#20' }))?.existenciaPro).toBe(4);

      // Cancelación concurrente sobre una venta nueva: solo una transacción restaura
      const uuid2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
      const venta2 = await ventaRepository.createVenta({
        idSuc: 1,
        idEmp: 1,
        idSesionCaja: 51,
        uuidVenta: uuid2,
        totalVenta: 10,
        metodoPago: 'EFECTIVO',
        items: [{ idPro: 20, cantidad: 1, precioUnitario: 10, costoUnitario: 4 }],
      });
      const resultados = await Promise.allSettled([
        ventaRepository.cancelarVenta(venta2.idVenta, 1, 1, 'Concurrente'),
        ventaRepository.cancelarVenta(venta2.idVenta, 1, 1, 'Concurrente'),
      ]);
      expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(resultados.filter((r) => r.status === 'rejected')).toHaveLength(1);
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#20' }))?.existenciaPro).toBe(4);
    });
  });

  describe('Pedidos expirados (limpieza local atómica e idempotente)', () => {
    it('expirarPedido restaura stock una vez y es idempotente ante concurrencia', async () => {
      await seedProducto(30, 5);
      const fechaLimitePago = '2020-01-01T00:00:00.000Z';
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: 'CLI#3',
            SK: 'PEDIDO#7',
            GSI1PK: 'SUC#1#PEDIDOS',
            GSI1SK: `PENDIENTE_PAGO#2026-09-19T10:00:00.000Z`,
            idPedido: 7,
            idCliente: 3,
            idSuc: 1,
            totalPedido: 20,
            estado: 'PENDIENTE_PAGO',
            metodoPago: 'TRANSFERENCIA',
            fechaCreacion: '2026-09-19T10:00:00.000Z',
            fechaLimitePago,
            detalles: [{ idPro: 30, nombrePro: 'Producto 30', cantidad: 2, precioUnitario: 10, subtotal: 20 }],
          },
        }),
      );

      const candidatos = await pedidoRepository.listPedidosExpirados(1, new Date().toISOString(), 25);
      expect(candidatos.map((c) => c.idPedido)).toContain(7);

      const [a, b] = await Promise.all([pedidoRepository.expirarPedido(3, 7), pedidoRepository.expirarPedido(3, 7)]);
      expect([a?.estado, b?.estado]).toEqual(['EXPIRADO', 'EXPIRADO']);
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#30' }))?.existenciaPro).toBe(7);

      const tercera = await pedidoRepository.expirarPedido(3, 7);
      expect(tercera?.estado).toBe('EXPIRADO');
      expect((await obtenerItem({ PK: 'SUC#1', SK: 'PROD#30' }))?.existenciaPro).toBe(7);
      const pedidoItem = await obtenerItem({ PK: 'CLI#3', SK: 'PEDIDO#7' });
      expect(pedidoItem?.estado).toBe('EXPIRADO');
      const query = await docClient.send(
        new QueryCommand({
          TableName: TABLE_NAME,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk',
          ExpressionAttributeValues: { ':pk': 'SUC#1#PEDIDOS' },
          ConsistentRead: false,
        }),
      );
      expect(query.Items?.some((i) => i.idPedido === 7 && i.GSI1SK === `EXPIRADO#2026-09-19T10:00:00.000Z`)).toBe(true);
    });
  });
});
