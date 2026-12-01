import { describe, expect, it } from "vitest";
import { mintRef } from "../src/kernel/core/index.js";
import { createSessionChildAccess } from "../src/session/core/child-access.js";
import { createSessionLifecycle } from "../src/session/core/lifecycle.js";

describe("会话的子任务效果准入：归档的照收，要开新一轮的不收", () => {
  it("归档的会话照样收回写与等待恢复这类子任务效果；`{ active: true }`（接续）拒 SESSION_NOT_ACTIVE；恢复之后收，清除之后两样都拒", async () => {
    const lifecycle = createSessionLifecycle();
    let state: "active" | "archived" | "purged" = "archived";
    const lease = lifecycle.bindEphemeral("s", () => state);
    const access = createSessionChildAccess({ get: async () => undefined } as never, lifecycle, () => undefined);
    const ref = mintRef("session", "s");

    // Unchanged: an archived session is still admitted for child effects.
    const current = await access.authorize(ref);
    expect(() => current()).not.toThrow();
    await expect(access.effect(ref, async () => "written back")).resolves.toBe("written back");
    expect(await access.present(ref)).toBe(true);
    // A new turn is not: the continuation's check refuses it before anything is asked or written.
    await expect(access.authorize(ref, { active: true })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE", message: expect.stringMatching(/archived/) });

    state = "active";
    await expect(access.authorize(ref, { active: true })).resolves.toBeTypeOf("function");

    state = "purged";
    await expect(access.authorize(ref)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(access.authorize(ref, { active: true })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(lease).toBeDefined();
  });
});
