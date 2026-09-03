import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";

/**
 * 一次校验的结果。
 *
 * **「不合法」必须说得出哪里不合法**——只回一个 `false` 会让 App 只能
 * 把「模型输出不对」原样丢给用户看。
 */
export type ValidationResult = { readonly ok: true } | { readonly ok: false; readonly why: string };

/**
 * App 注入的校验器。
 *
 * **这是本段的插件缝**：形状是什么、怎么算合法，全是 App 的事，Prologue
 * 不认识「改写函数的输出要有 title」这种业务。
 */
export interface FunctionValidators {
  validateInput(input: unknown): ValidationResult;
  /**
   * 输出要**对照这次的输入**验。同一段输出对 A 输入合法、对 B 不合法，
   * 是完全正常的事——只验形状会漏掉这一类。
   */
  validateOutput(output: unknown, input: unknown): ValidationResult;
}

export interface FunctionContract {
  readonly ref: ExactRef<"function-contract">;
  readonly id: string;
  /** 形状版本。改形状**只产生新版本**，不改旧的。 */
  readonly version: number;
  /** 人能看的说明。不是提示词。 */
  readonly label: string;
  /** 校验器挂上了没有。**没挂上执行入口就不可用。** */
  readonly attached: boolean;
}

export interface FunctionContractInput {
  readonly id: string;
  readonly version: number;
  readonly label: string;
}

export interface FunctionRegistry {
  /** 登记一份约定。同一 `id` 的同一 `version` 只能登记一次。 */
  register(input: FunctionContractInput): FunctionContract;
  /**
   * 把可执行校验挂上。**每次启动都要重挂**——
   * 校验器是代码，不落盘。把可执行对象存进用户盘再读回来执行，
   * 等于把代码当数据信。
   */
  attach(ref: ExactRef<"function-contract">, validators: FunctionValidators): void;
  /** 按精确引用取。取不到、或没挂校验器，都要说得清是哪一种。 */
  resolve(ref: ExactRef<"function-contract">): FunctionContract;
  /** 拿这次要用的校验器。没挂上就是不可用。 */
  validatorsOf(ref: ExactRef<"function-contract">): FunctionValidators;
  list(): readonly FunctionContract[];
}

interface Entry {
  readonly contract: FunctionContractInput;
  readonly ref: ExactRef<"function-contract">;
  validators: FunctionValidators | undefined;
}

/** `id@version` 就是约定的身份。同 id 不同版本是两份约定。 */
function keyOf(id: string, version: number): string {
  return `${id}@${version}`;
}

export function createFunctionRegistry(): FunctionRegistry {
  const entries = new Map<string, Entry>();
  const byRefId = new Map<string, Entry>();

  const shape = (entry: Entry): FunctionContract => ({
    ref: entry.ref,
    id: entry.contract.id,
    version: entry.contract.version,
    label: entry.contract.label,
    attached: entry.validators !== undefined,
  });

  const entryOf = (ref: ExactRef<"function-contract">): Entry => {
    const held = byRefId.get(ref.id);
    if (held === undefined) {
      throw createPrologueError(
        "FUNCTION_CONTRACT_NOT_FOUND",
        "That function contract version is not registered.",
      );
    }
    return held;
  };

  return {
    register(input): FunctionContract {
      if (!Number.isInteger(input.version) || input.version < 1) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "A function contract version must be a positive integer.",
        );
      }
      const key = keyOf(input.id, input.version);
      if (entries.has(key)) {
        // 同一版本登记两次，取到哪一份要看顺序——那是不确定的。
        // 改形状请发新版本。
        throw createPrologueError(
          "FUNCTION_CONTRACT_CONFLICT",
          `Contract "${input.id}" version ${input.version} is already registered; publish a new version instead.`,
        );
      }
      const entry: Entry = {
        contract: input,
        ref: mintRef("function-contract", key),
        validators: undefined,
      };
      entries.set(key, entry);
      byRefId.set(entry.ref.id, entry);
      return shape(entry);
    },

    attach(ref, validators): void {
      const entry = entryOf(ref);
      if (typeof validators.validateInput !== "function" || typeof validators.validateOutput !== "function") {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "A function contract needs both validateInput and validateOutput.",
        );
      }
      entry.validators = validators;
    },

    resolve(ref): FunctionContract {
      return shape(entryOf(ref));
    },

    validatorsOf(ref): FunctionValidators {
      const entry = entryOf(ref);
      if (entry.validators === undefined) {
        // 分得清「没登记」和「登记了但没挂代码」——两件事的修法不一样。
        throw createPrologueError(
          "FUNCTION_CONTRACT_NOT_ATTACHED",
          `Contract "${entry.contract.id}" version ${entry.contract.version} has no validators attached; ` +
            "attach them at startup before running it.",
        );
      }
      return entry.validators;
    },

    list(): readonly FunctionContract[] {
      return [...entries.values()].map(shape);
    },
  };
}
