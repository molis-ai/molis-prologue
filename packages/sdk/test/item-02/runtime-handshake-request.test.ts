import { describe, expect, it } from "vitest";

import { createRuntimeHostHandshakeRequest } from "../../src/host/manifest.js";

type MutableCapability = {
  id: string;
  minMajor: number;
  minMinor: number;
  required: boolean;
};

type MutableInput = {
  app: {
    appId: string;
    appVersion: string;
    dataCompatibilityVersion: number;
  };
  requiredCapabilities: MutableCapability[];
  optionalCapabilities: MutableCapability[];
};

type StableError = Error & {
  readonly code: string;
  readonly retry: string;
  readonly recovery: string;
};

function capability(id: string, required: boolean): MutableCapability {
  return { id, minMajor: 1, minMinor: 0, required };
}

function validInput(): MutableInput {
  return {
    app: {
      appId: "test.prologue",
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    },
    requiredCapabilities: [capability("storage.atomic@1", true)],
    optionalCapabilities: [capability("secure-content@1", false)],
  };
}

function unsafeBuilder(input: unknown): unknown {
  return (createRuntimeHostHandshakeRequest as (value: unknown) => unknown)(input);
}

function expectInvalid(operation: () => unknown): StableError {
  let failure: unknown;
  try {
    operation();
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(Error);
  const error = failure as StableError;
  expect(error.name).toBe("RuntimeHostError");
  expect(error.message).toBe("RUNTIME_OPTIONS_INVALID");
  expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  expect(error.retry).toBe("never");
  expect(error.recovery).toBe("fix_input");
  expect(error.stack).toBeUndefined();
  expect(Object.keys(error).sort()).toEqual(["code", "recovery", "retry"]);
  return error;
}

function expectDeepFrozen(value: unknown): void {
  if (typeof value !== "object" || value === null) {
    return;
  }
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      expectDeepFrozen(descriptor.value);
    }
  }
}

describe("CTR-ITEM-02-002-B Runtime Host handshake request builder", () => {
  it("[CASE-01] builds a copied, recursively frozen minimum request at exact protocol 1.0", () => {
    const input = validInput();
    const output = createRuntimeHostHandshakeRequest(input);

    expect(output).toEqual({
      clientProtocol: {
        min: { major: 1, minor: 0 },
        max: { major: 1, minor: 0 },
      },
      app: input.app,
      requiredCapabilities: input.requiredCapabilities,
      optionalCapabilities: input.optionalCapabilities,
    });
    expect(output).not.toBe(input);
    expect(output.app).not.toBe(input.app);
    expect(output.requiredCapabilities).not.toBe(input.requiredCapabilities);
    expect(output.optionalCapabilities).not.toBe(input.optionalCapabilities);
    expect(output.requiredCapabilities[0]).not.toBe(input.requiredCapabilities[0]);
    expect(output.optionalCapabilities[0]).not.toBe(input.optionalCapabilities[0]);
    expectDeepFrozen(output);
  });

  it("[CASE-02] accepts exact empty capability arrays", () => {
    const input = validInput();
    input.requiredCapabilities = [];
    input.optionalCapabilities = [];

    const output = createRuntimeHostHandshakeRequest(input);
    expect(output.requiredCapabilities).toEqual([]);
    expect(output.optionalCapabilities).toEqual([]);
    expect(output.clientProtocol).toEqual({
      min: { major: 1, minor: 0 },
      max: { major: 1, minor: 0 },
    });
    expectDeepFrozen(output);
  });

  it("[CASE-03] rejects group duplicates and cross-group capability identity overlap", () => {
    const duplicateRequired = validInput();
    duplicateRequired.requiredCapabilities.push(capability("storage.atomic@1", true));
    expectInvalid(() => createRuntimeHostHandshakeRequest(duplicateRequired));

    const duplicateOptional = validInput();
    duplicateOptional.optionalCapabilities.push(capability("secure-content@1", false));
    expectInvalid(() => createRuntimeHostHandshakeRequest(duplicateOptional));

    const crossGroup = validInput();
    crossGroup.optionalCapabilities = [capability("storage.atomic@1", false)];
    expectInvalid(() => createRuntimeHostHandshakeRequest(crossGroup));
  });

  it("[CASE-04] rejects capability required flags that do not match their containing group", () => {
    const wrongRequired = validInput();
    wrongRequired.requiredCapabilities[0]!.required = false;
    expectInvalid(() => createRuntimeHostHandshakeRequest(wrongRequired));

    const wrongOptional = validInput();
    wrongOptional.optionalCapabilities[0]!.required = true;
    expectInvalid(() => createRuntimeHostHandshakeRequest(wrongOptional));
  });

  it("[CASE-05] does not retain any mutable source aliases", () => {
    const input = validInput();
    const output = createRuntimeHostHandshakeRequest(input);
    const before = JSON.stringify(output);

    input.app.appId = "test.mutated";
    input.app.appVersion = "9.9.9";
    input.app.dataCompatibilityVersion = 2;
    input.requiredCapabilities[0]!.id = "storage.journal@1";
    input.requiredCapabilities[0]!.minMinor = 99;
    input.requiredCapabilities.push(capability("storage.lease@1", true));
    input.optionalCapabilities[0]!.id = "storage.schema-migration@1";
    input.optionalCapabilities.reverse();

    expect(JSON.stringify(output)).toBe(before);
    expectDeepFrozen(output);
  });

  it("[CASE-06] canonicalizes each group using UTF-16 code-unit order, independent of caller order", () => {
    const first = validInput();
    first.requiredCapabilities = [
      capability("zeta@1", true),
      capability("a_1@1", true),
      capability("a.1@1", true),
      capability("a-1@1", true),
    ];
    first.optionalCapabilities = [
      capability("b_1@1", false),
      capability("b.1@1", false),
      capability("b-1@1", false),
    ];
    const second = validInput();
    second.requiredCapabilities = [...first.requiredCapabilities].reverse().map((row) => ({ ...row }));
    second.optionalCapabilities = [...first.optionalCapabilities].reverse().map((row) => ({ ...row }));

    const firstOutput = createRuntimeHostHandshakeRequest(first);
    const secondOutput = createRuntimeHostHandshakeRequest(second);
    expect(JSON.stringify(firstOutput)).toBe(JSON.stringify(secondOutput));
    expect(firstOutput.requiredCapabilities.map((row) => row.id)).toEqual([
      "a-1@1",
      "a.1@1",
      "a_1@1",
      "zeta@1",
    ]);
    expect(firstOutput.optionalCapabilities.map((row) => row.id)).toEqual([
      "b-1@1",
      "b.1@1",
      "b_1@1",
    ]);
  });

  it("[CASE-07] rejects closed-shape attacks without invoking outer or nested getters", () => {
    const outer = validInput();
    let outerReads = 0;
    Object.defineProperty(outer, "app", {
      configurable: true,
      enumerable: true,
      get() {
        outerReads += 1;
        throw new Error("raw-outer-secret");
      },
    });
    const outerError = expectInvalid(() => unsafeBuilder(outer));
    expect(outerReads).toBe(0);
    expect(outerError.message).not.toContain("raw-outer-secret");

    const outerSymbol = validInput();
    Object.defineProperty(outerSymbol, Symbol("injected"), { enumerable: true, value: true });
    expectInvalid(() => unsafeBuilder(outerSymbol));
    expectInvalid(() => unsafeBuilder(Object.create(validInput())));

    const appAccessor = validInput();
    let appReads = 0;
    Object.defineProperty(appAccessor.app, "appId", {
      configurable: true,
      enumerable: true,
      get() {
        appReads += 1;
        throw new Error("raw-app-secret");
      },
    });
    expectInvalid(() => unsafeBuilder(appAccessor));
    expect(appReads).toBe(0);

    const arrayAccessor = validInput();
    let arrayReads = 0;
    Object.defineProperty(arrayAccessor.requiredCapabilities, "0", {
      configurable: true,
      enumerable: true,
      get() {
        arrayReads += 1;
        throw new Error("raw-array-secret");
      },
    });
    expectInvalid(() => unsafeBuilder(arrayAccessor));
    expect(arrayReads).toBe(0);

    const rowAccessor = validInput();
    let rowReads = 0;
    Object.defineProperty(rowAccessor.requiredCapabilities[0]!, "id", {
      configurable: true,
      enumerable: true,
      get() {
        rowReads += 1;
        throw new Error("raw-row-secret");
      },
    });
    expectInvalid(() => unsafeBuilder(rowAccessor));
    expect(rowReads).toBe(0);

    const inheritedRow = validInput();
    inheritedRow.requiredCapabilities[0] = Object.create(inheritedRow.requiredCapabilities[0]!) as MutableCapability;
    expectInvalid(() => unsafeBuilder(inheritedRow));

    const proxy = new Proxy(validInput(), {
      ownKeys() {
        throw new Error("raw-proxy-secret");
      },
    });
    const proxyError = expectInvalid(() => unsafeBuilder(proxy));
    expect(proxyError.message).not.toContain("raw-proxy-secret");
  });
});
