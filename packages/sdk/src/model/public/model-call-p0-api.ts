import type {
  ModelCallStartResultV1,
  ModelCallV1,
} from "../application/call-model.js";

export type { ModelCallStartResultV1 };

export interface ModelCallP0ApiV1 {
  start(input: Parameters<ModelCallV1["start"]>[0]): Promise<ModelCallStartResultV1>;
}
