export type ProductFunctionPreparationLiveSignalReceipt = Readonly<{
  readonly signal: AbortSignal;
}>;

export interface PreparationLiveSignalRegistry {
  read(operationId: string): ProductFunctionPreparationLiveSignalReceipt;
  abort(operationId: string): void;
}

export function createPreparationLiveSignalRegistry(): PreparationLiveSignalRegistry {
  const controllers = new Map<string, AbortController>();
  const read = (operationId: string): ProductFunctionPreparationLiveSignalReceipt => {
    let controller = controllers.get(operationId);
    if (controller === undefined || controller.signal.aborted) {
      controller = new AbortController();
      controllers.set(operationId, controller);
    }
    return Object.freeze({
      signal: controller.signal,
    });
  };
  const abort = (operationId: string): void => {
    const controller = controllers.get(operationId);
    if (controller === undefined || controller.signal.aborted) return;
    controller.abort();
  };
  return Object.freeze({ read, abort });
}
