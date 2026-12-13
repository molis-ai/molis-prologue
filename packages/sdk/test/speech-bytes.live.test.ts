import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const stores: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server !== undefined) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
  while (stores.length > 0) {
    const dir = stores.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

/**
 * 一段**每个字节都出现过**的音频：0x00 到 0xFF 各一次。
 *
 * 这一段是这个文件的全部要点。0x80–0xFF 里没有一个是合法的 UTF-8 起始
 * 序列，走文本那条路它们会**全部**变成 U+FFFD——而一份解码过的音频不是
 * 一份坏掉的音频，它是一份别的东西，坏在哪要到播放的时候才看得出来。
 */
const EVERY_BYTE = Uint8Array.from({ length: 256 }, (_, at) => at);

/**
 * 起一个真的回二进制的本机服务。
 *
 * **分两块、中间隔一拍**。不隔的话内核会把两次 `write` 并进同一个包，
 * 客户端只看到一块——于是「只留第一块」那种 bug 照样能过。
 */
function audioServer(body: Uint8Array): Promise<{ port: number }> {
  const server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "audio/mpeg" });
    response.write(Buffer.from(body.subarray(0, 100)));
    setTimeout(() => {
      response.end(Buffer.from(body.subarray(100)));
    }, 25);
  });
  servers.push(server);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ port: typeof address === "object" && address !== null ? address.port : 0 });
    });
  });
}

async function ready(): Promise<{ runtime: Runtime; credentialRef: string }> {
  const storageRoot = mkdtempSync(join(tmpdir(), "speech-"));
  stores.push(storageRoot);
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot }),
    // 回环要显式打开：本机服务用的是明文 http。
    network: { model: true, loopback: true },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-live-speech-0123456789") },
  });
  return { runtime, credentialRef: cred.ref as unknown as string };
}

// 真实 Host 证据：真实 HTTP 服务、真实分块响应、真实磁盘上的资源库。
describe("真实 Node Host 上的二进制出网", () => {
  it("**二进制正文一个字节不差地走完整条路**", async () => {
    const { port } = await audioServer(EVERY_BYTE);
    const { runtime, credentialRef } = await ready();
    const made = await runtime.speech.speak({
      protocol: "openai-speech",
      endpoint: `http://127.0.0.1:${String(port)}/v1/audio/speech`,
      model: "gpt-4o-mini-tts",
      text: "every byte",
      credentialRef: credentialRef as never,
    });
    expect(runtime.usageEntries({ sinceMs: 1 })).toHaveLength(1);
    expect(made.byteLength).toBe(256);
    const chunk = await runtime.resources.readChunk(made.audio, 0);
    expect([...chunk.bytes]).toEqual([...EVERY_BYTE]);
    await runtime.shutdown();
  }, 20_000);

  it("类型**信对方的响应头**", async () => {
    // 上面那段头两个字节是 0x00 0x01，魔数嗅不出来——所以这一条真的只能
    // 靠响应头。
    const { port } = await audioServer(EVERY_BYTE);
    const { runtime, credentialRef } = await ready();
    const made = await runtime.speech.speak({
      protocol: "openai-speech",
      endpoint: `http://127.0.0.1:${String(port)}/v1/audio/speech`,
      model: "gpt-4o-mini-tts",
      text: "every byte",
      credentialRef: credentialRef as never,
    });
    expect(made.mediaType).toBe("audio/mpeg");
    await runtime.shutdown();
  }, 20_000);

  it("同一台 Host 上**文本那条路一点没变**", async () => {
    /*
     * 这一条是那道改动的另一半：加了按字节交之后，没要字节的调用必须还
     * 是原来那个样子。不验的话，一个「顺手把所有响应都改成字节」的实现
     * 也能让上面两条通过。
     */
    const server = createServer((request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ text: "读回来的还是文字" }));
    });
    servers.push(server);
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
    const { runtime, credentialRef } = await ready();
    const staged = runtime.resources.stage({
      mediaKind: "binary",
      byteLength: 4,
      label: "note",
    });
    staged.write(Uint8Array.from([0xff, 0xfb, 0x90, 0x00]));
    const heard = await runtime.speech.transcribe({
      protocol: "openai-transcriptions",
      endpoint: `http://127.0.0.1:${String(port)}/v1/audio/transcriptions`,
      model: "whisper-1",
      audio: staged.publish().ref,
      credentialRef: credentialRef as never,
    });
    // 非 ASCII 也完整——文本那条路仍然是按 UTF-8 收的。
    expect(runtime.usageEntries({ sinceMs: 1 })).toHaveLength(1);
    expect(heard.text).toBe("读回来的还是文字");
    await runtime.shutdown();
  }, 20_000);
});
