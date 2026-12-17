import { logError, logInfo, logWarn, sanitizarContexto } from '../../src/utils/logger';

describe('logger estructurado', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('redacta claves sensibles y resume errores sin stack ni credenciales', () => {
    const contexto = sanitizarContexto({
      requestId: 'req-123',
      authorization: 'Bearer secreto',
      nested: {
        token: 'abc',
        password: '123',
        apikey: 'xyz',
        ok: true,
      },
      error: new Error('fallo controlado'),
      cookie: 'session=abc',
      large: 'x'.repeat(600),
    });

    expect(contexto.requestId).toBe('req-123');
    expect(contexto.authorization).toBe('[redactado]');
    expect(contexto.cookie).toBe('[redactado]');
    expect(contexto.nested).toEqual({
      token: '[redactado]',
      password: '[redactado]',
      apikey: '[redactado]',
      ok: true,
    });
    expect(contexto.error).toEqual({ name: 'Error', message: 'fallo controlado' });
    expect(String(contexto.large).length).toBeLessThan(510);
  });

  it('emite una sola línea JSON al método de consola según nivel', () => {
    const info = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});

    logInfo('peticion_ok', { requestId: 'r1', status: 200 });
    logWarn('aviso', { detalle: 'algo' });
    logError('fallo', { error: new Error('boom') });

    expect(info).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);

    const entrada = JSON.parse(info.mock.calls[0][0] as string);
    expect(entrada).toEqual(
      expect.objectContaining({
        level: 'info',
        message: 'peticion_ok',
        requestId: 'r1',
        status: 200,
      }),
    );
    expect(JSON.parse(error.mock.calls[0][0] as string)).toEqual(
      expect.objectContaining({
        level: 'error',
        message: 'fallo',
        error: { name: 'Error', message: 'boom' },
      }),
    );
  });
});
