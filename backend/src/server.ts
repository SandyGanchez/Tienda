import { app } from './app';
import { env } from './config/env';
import { TABLE_NAME } from './db/dynamo.client';
import { logInfo } from './utils/logger';

logInfo('backend_iniciado', { tabla: TABLE_NAME });

const port = env.PORT;
app.listen(port, '0.0.0.0', () => {
  logInfo('servidor_disponible', { puerto: port });
});
