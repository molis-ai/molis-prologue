export interface SecretIngress {
  plaintext: Uint8Array;
}

export function takeSecretBytes(secret: SecretIngress): Uint8Array {
  const bytes = secret.plaintext;
  secret.plaintext = new Uint8Array(0);
  return bytes;
}

export function zeroize(bytes: Uint8Array): void {
  bytes.fill(0);
}
