export const PBKDF2_ALGORITMO = 'PBKDF2-SHA256' as const;

export interface CredencialKdf {
  algoritmo: typeof PBKDF2_ALGORITMO;
  version: number;
  iteraciones: number;
  saltHex: string;
  hashHex: string;
}

export interface CredentialVerifier {
  derivar(password: string, saltHex?: string): Promise<CredencialKdf>;
  verificar(password: string, credencial: CredencialKdf): Promise<boolean>;
  requiereRehash(credencial: CredencialKdf): boolean;
}
