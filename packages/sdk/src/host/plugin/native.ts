import { createPrologueError } from "../../kernel/core/index.js";
import type { PrologueHost } from "../core/index.js";

/** A scoped native transport. The native endpoint, not a message from JS,
 * supplies the allowed model, credential, URL and current image grants. */
export type NativeModelTransport = Pick<PrologueHost,
  "handshake" | "readClock" | "storage" | "allowNetwork" | "listCredentials" |
  "inspectCredential" | "prepareModelNetwork" | "executeModelNetwork" |
  "cancelModelNetwork" | "inspectModelNetwork" | "claimModelImage">;

async function absent(): Promise<never> {
  throw createPrologueError("HOST_CAPABILITY_MISSING", "This transport only supports model requests.");
}

/** A positive list, never a forwarding proxy for arbitrary native methods. */
export function createNativeModelHost(port: NativeModelTransport): PrologueHost {
  return {
    storage: port.storage,
    async handshake(request) {
      const receipt = await port.handshake(request);
      const flags = receipt.manifest.capabilities;
      const unsupported = ["sandbox", "workspace.read", "workspace.write", "workspace.command", "resource.intake"] as const;
      if (unsupported.some(key => flags[key] === "present") || receipt.manifest.commandEscalation) return absent();
      return receipt;
    },
    readClock: () => port.readClock(),
    async allowNetwork(input) {
      if (Object.entries(input).some(([key, enabled]) => key !== "model" && enabled)) return absent();
      await port.allowNetwork(input);
    },
    async declareSandbox() { /* this host has no workspace */ },
    listCredentials: () => port.listCredentials(),
    inspectCredential: input => port.inspectCredential(input),
    prepareModelNetwork(input) {
      if (input.channel !== "model") return absent();
      return port.prepareModelNetwork(input);
    },
    executeModelNetwork: input => port.executeModelNetwork(input),
    cancelModelNetwork: handle => port.cancelModelNetwork(handle),
    inspectModelNetwork: handle => port.inspectModelNetwork(handle),
    ...(port.claimModelImage ? { claimModelImage: port.claimModelImage.bind(port) } : {}),
    writeCredential: absent, replaceCredential: absent, deleteCredential: absent,
    openDispatch: absent, closeDispatch: absent, inspectDispatch: absent, settleDispatch: absent,
    authorizeRoot: absent, listDir: absent, readFile: absent, readBytes: absent,
    applyPatch: absent, changePath: absent, listCheckpoints: absent, previewRewind: absent, rewindToCheckpoint: absent,
    runCommand: absent, cancelCommand: absent, startBackgroundCommand: absent,
    readBackgroundOutput: absent, waitBackgroundCommand: absent, openInteractive: absent,
    writeInteractive: absent, readInteractive: absent, closeInteractive: absent,
    openLog: absent, acquireLease: absent, waitLease: absent, renewLease: absent,
    releaseLease: absent, listLeases: absent, watchWorkspace: absent,
  };
}
