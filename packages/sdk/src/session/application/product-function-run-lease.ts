export interface ProductFunctionRunLeaseRegistry {
  hold(operationId: string, runCommandFingerprint: string): boolean;
  isHeld(operationId: string): boolean;
  release(operationId: string): boolean;
}

export function createProductFunctionRunLeaseRegistry(): ProductFunctionRunLeaseRegistry {
  const held = new Map<string, string>();
  const hold = (operationId: string, runCommandFingerprint: string): boolean => {
    const current = held.get(operationId);
    if (current !== undefined) return false;
    held.set(operationId, runCommandFingerprint);
    return true;
  };
  const isHeld = (operationId: string): boolean => held.has(operationId);
  const release = (operationId: string): boolean => held.delete(operationId);
  return Object.freeze({ hold, isHeld, release });
}
