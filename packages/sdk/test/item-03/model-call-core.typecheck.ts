import type { bindUsageReceiptCommitV2 } from "../../src/model/core/application/commit-usage.js";
import type {
  ModelCallResultResourceCreateInputV1,
  ModelCallResultResourceCreateReceiptV1,
  ModelCallResultResourcePort,
  ModelCallUsageCommitInputV1,
  ModelCallUsageCommitPort,
  ModelCallUsageCommitReceiptV1,
} from "../../src/model/core/index.js";
import type { ResultResourceApi } from "../../src/session/core/index.js";

type Assert<T extends true> = T;
type IsAssignable<Source, Target> = [Source] extends [Target] ? true : false;

type PositiveResultResourcePort = Readonly<{
  create(
    input: ModelCallResultResourceCreateInputV1,
  ): Promise<ModelCallResultResourceCreateReceiptV1>;
}>;

type PositiveUsagePort = Readonly<{
  readonly contract: "model-call-usage-commit-v1";
  commit(input: ModelCallUsageCommitInputV1): Promise<ModelCallUsageCommitReceiptV1>;
}>;

type UsageOwnerService = ReturnType<typeof bindUsageReceiptCommitV2>;

type RESULT_RESOURCE_ADAPTER_POSITIVE = Assert<
  IsAssignable<PositiveResultResourcePort, ModelCallResultResourcePort>
>;
type USAGE_ADAPTER_POSITIVE = Assert<
  IsAssignable<PositiveUsagePort, ModelCallUsageCommitPort>
>;
type RESULT_RESOURCE_DIRECT_OWNER_NEGATIVE = Assert<
  IsAssignable<ResultResourceApi, ModelCallResultResourcePort> extends false ? true : false
>;
type USAGE_DIRECT_OWNER_NEGATIVE = Assert<
  IsAssignable<UsageOwnerService, ModelCallUsageCommitPort> extends false ? true : false
>;
