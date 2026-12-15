import { mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { testNodeHost } from "./support/node-host.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let project: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-sandbox-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

// 真实 Host 证据：真实磁盘、真实符号链接。
// 分册明写「Mock 不能单独证明隔离」，所以这些只能在这里验。
describe("真实 Node Host 的解析后不再重解析", () => {
  it.runIf(process.platform === "darwin")("运行系统 Python 编译器并返回实际语法诊断", async () => {
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    try {
      const root = await runtime.workspace.authorize({ path: project });
      const compile = () => host.runCommand({ rootRef: root.ref, cwd: ".", executable: "python3", timeoutMs: 10000,
        envAllowlist: ["PATH"], argv: ["-m", "py_compile", "sample.py"] });
      writeFileSync(join(project, "sample.py"), "def broken(:\n");
      const failure = await compile();
      expect(failure.exitCode).not.toBe(0);
      expect(failure.stderr).toContain("SyntaxError");
      writeFileSync(join(project, "sample.py"), "value = 1\n");
      const success = await compile();
      expect(success.exitCode, success.stderr).toBe(0);
    } finally { await runtime.shutdown(); }
  });

  it("能力表与直接调用执行边界一致", async () => {
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    try {
      const root = await runtime.workspace.authorize({ path: project });
      const request = { rootRef: root.ref, executable: "node", cwd: ".", envAllowlist: ["PATH"], timeoutMs: 10000,
        argv: ["-e", "require('node:fs').writeFileSync('out','done')"] };
      if (runtime.capabilities.sandbox === "present") {
        expect((await host.runCommand(request)).exitCode).toBe(0);
        expect(readFileSync(join(project, "out"), "utf8")).toBe("done");
      } else {
        await expect(host.runCommand(request)).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
        expect(() => readFileSync(join(project, "out"))).toThrow();
        const second = testNodeHost({ sandboxUnavailable: "user-approved" });
        const resumed = await createRuntime({ app: APP, host: second, preset: "local-agent", posture: { sandbox: "workspace-write" } });
        try {
          const again = await resumed.workspace.authorize({ path: project });
          expect((await second.runCommand({ ...request, rootRef: again.ref })).exitCode).toBe(0);
          expect(readFileSync(join(project, "out"), "utf8")).toBe("done");
        } finally { await resumed.shutdown(); }
      }
    } finally { await runtime.shutdown(); }
  });

  it("读过的文件被换成指向系统文件的链接后，同一条相对路径必须失败", async () => {
    writeFileSync(join(project, "notes.md"), "project content");
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });

    // 第一次读到的是真内容。
    const first = await host.readFile({ rootRef: grant.ref, path: "notes.md" });
    expect(first.text).toBe("project content");

    // 现在把它换成指向根外系统文件的符号链接——就是「校验之后再换」。
    unlinkSync(join(project, "notes.md"));
    symlinkSync("/etc/passwd", join(project, "notes.md"));

    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "notes.md" }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    // 最要紧的一条：绝不能读到系统文件的内容。
    expect(error.safeMessage).not.toContain("root:");
    await runtime.shutdown();
  });

  it("**太大的文件报「太大」，不报「读不了」**", async () => {
    /*
     * 分册的原话是「二进制或过大走资源引用，或明确不支持」——过大和
     * 二进制是同一类：**换条路走**，不是这份文件坏了。上限要写进消息，
     * 不说的话调用方不知道该切多大，只能一次次试。
     */
    writeFileSync(join(project, "big.txt"), "x".repeat(70 * 1024));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    expect((await host.readFile({ rootRef: grant.ref, path: "big.txt" })).text).toBe("x".repeat(70 * 1024));
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "big.txt", maxBytes: 64 * 1024 }));
    expect(error.code).toBe("WORKSPACE_TOO_LARGE");
    expect(error.safeMessage).toContain("line window");
    // 上限说得出来。
    expect(error.safeMessage).toMatch(/\d+-byte limit/);
    await runtime.shutdown();
  });

  it("根内目录不能当文件读", async () => {
    mkdirSync(join(project, "src"));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "src" }));
    // **「换 list」和「读不了」分开报**：前者调用方换条路走就行，
    // 后者是真出了事（权限、坏盘、路径不对）。
    expect(error.code).toBe("WORKSPACE_IS_DIRECTORY");
    expect(error.safeMessage).toContain("list it instead");
    await runtime.shutdown();
  });

  it("指向根外的静态符号链接照旧拒绝，不回退", async () => {
    symlinkSync("/etc/hosts", join(project, "escape.txt"));
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const error = await asyncFailure(() => host.readFile({ rootRef: grant.ref, path: "escape.txt" }));
    expect(error.code).toBe("ROOT_PATH_DENIED");
    await runtime.shutdown();
  });

  it("根内的正常读取不受影响", async () => {
    mkdirSync(join(project, "src"));
    writeFileSync(join(project, "src", "a.ts"), "export const a = 1;\n");
    const host = testNodeHost();
    const runtime = await createRuntime({ app: APP, host, require: ["workspace.read"], preset: "local-agent" });
    const grant = await runtime.workspace.authorize({ path: project });
    const read = await host.readFile({ rootRef: grant.ref, path: "src/a.ts" });
    expect(read.text).toContain("export const a = 1;");
    const listed = await host.listDir({ rootRef: grant.ref, path: "." });
    expect(listed.entries.some((entry) => entry.path === "src" && entry.kind === "dir")).toBe(true);
    await runtime.shutdown();
  });

  /*
   * **每次执行前再核一遍，而且核的是 Host 自己那份档。**
   *
   * 判据要绕开 JS 侧的策略链——直接拿 Host 的公开入口打。JS 那边的
   * 求值器再严也不算数：需求写的是「JavaScript 不能自己宣布已隔离」。
   *
   * 这里先让 Host 处在 `read-only`，然后**直接调 `applyPatch`**。JS 侧
   * 的门一步都没走，Host 必须自己拒。
   */
  it("Host 处在只读档时，直接调写入入口也被它自己拒掉", async () => {
    const project = mkdtempSync(join(tmpdir(), "prologue-posture-"));
    writeFileSync(join(project, "a.txt"), "before\n");
    try {
      const host = createNodeHost({ storageRoot: join(project, "store") });
      // 只读档：这是 Host 自己的状态，不是 JS 侧那本账。
      await host.declareSandbox({ posture: "read-only" });
      const grant = await host.authorizeRoot({ path: project });

      let code: string | undefined;
      try {
        // **绕过 JS 的整条策略链**，直接打 Host 的写入口。
        await host.applyPatch({
          rootRef: grant.ref,
          path: "a.txt",
          baseExists: true,
          baseText: "before\n",
          nextText: "after\n",
        });
      } catch (error) {
        code = (error as PrologueError).code;
      }
      expect(code).toBe("COMMAND_DENIED");
      // 盘上一个字节都没动。
      expect(readFileSync(join(project, "a.txt"), "utf8")).toBe("before\n");

      // 声明成可写之后，同一个调用就成立了——说明拒的是档位，不是别的。
      await host.declareSandbox({ posture: "workspace-write" });
      await host.applyPatch({
        rootRef: grant.ref,
        path: "a.txt",
        baseExists: true,
        baseText: "before\n",
        nextText: "after\n",
      });
      expect(readFileSync(join(project, "a.txt"), "utf8")).toBe("after\n");
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });

  it("不声明档位时 Host 停在最严的默认——写入直接拒", async () => {
    const project = mkdtempSync(join(tmpdir(), "prologue-posture-default-"));
    writeFileSync(join(project, "a.txt"), "before\n");
    try {
      const host = testNodeHost();
      // 一次 declareSandbox 都没调。
      const grant = await host.authorizeRoot({ path: project });
      let code: string | undefined;
      try {
        await host.applyPatch({
          rootRef: grant.ref,
          path: "a.txt",
          baseExists: true,
          baseText: "before\n",
          nextText: "after\n",
        });
      } catch (error) {
        code = (error as PrologueError).code;
      }
      expect(code).toBe("COMMAND_DENIED");
      expect(readFileSync(join(project, "a.txt"), "utf8")).toBe("before\n");
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});

it.runIf(process.platform === "win32")("Windows 关闭已知情放行的 Job 后，后代不留迟到写入", async () => {
  const base = project;
  const work = join(base, "project");
  mkdirSync(work);
  const companion = process.env.PROLOGUE_WINDOWS_JOB_PATH;
  const host = createNodeHost({
    storageRoot: join(base, "state"),
    sandboxUnavailable: "user-approved",
    ...(companion && { windowsJobPath: companion }),
  });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  try {
    expect(runtime.capabilities.sandbox).toBe("absent");
    const rootRef = (await host.authorizeRoot({path:work})).ref;
    const childProgram = "const fs=require('node:fs');fs.writeFileSync('started','1');setTimeout(()=>fs.writeFileSync('late','1'),900)";
    const command = {rootRef,executable:"node",cwd:".",envAllowlist:["PATH","SystemRoot"],timeoutMs:10000,argv:["-e",
      "require('node:child_process').spawn(process.execPath,['-e',"+JSON.stringify(childProgram)+"], {stdio:'inherit'})"]};
    const missing={...command,executable:"prologue-fixture-does-not-exist.exe",argv:[]};
    await expect(host.runCommand(missing)).rejects.toMatchObject({code:"COMMAND_FAILED"});
    await expect(host.startBackgroundCommand(missing)).rejects.toMatchObject({code:"COMMAND_FAILED"});
    await expect(host.openInteractive(missing)).rejects.toMatchObject({code:"COMMAND_FAILED"});
    const failed=await host.runCommand({...command,argv:["-e","process.stderr.write(Buffer.from([1,65]));process.exitCode=1"]});
    expect(failed.exitCode).toBe(1);
    expect(failed.stderr).toBe(String.fromCharCode(1)+"A");
    const bg = await host.startBackgroundCommand(command);
    await vi.waitFor(()=>expect(readFileSync(join(work,"started"),"utf8")).toBe("1"),{timeout:5000,interval:20});
    expect(await host.cancelCommand(bg.commandId)).toBe(true);
    expect(await host.waitBackgroundCommand(bg.commandId)).toMatchObject({cancelled:true});
    await new Promise(r=>setTimeout(r,1000));
    expect(()=>readFileSync(join(work,"late"))).toThrow();
  } finally {
    await runtime.shutdown();
  }
});

it.runIf(process.platform === "darwin" || process.platform === "linux")("命令只经当次 CONNECT 访问已选主机，撤回后新派出拒绝且不影响无网命令", async () => {
  const { createServer } = await import("node:net");
  let contacts=0;
  const endpoint=createServer(socket => { contacts++; socket.end("synthetic"); });
  await new Promise<void>(resolve => endpoint.listen(0,"127.0.0.1",resolve));
  const address=endpoint.address();
  if (!address || typeof address==="string") throw new Error("missing local test listener");
  const target="127.0.0.1:"+address.port;
  const another="localhost:"+address.port;
  let allowed = [target];
  const host=createNodeHost({storageRoot:join(project,"state"),
    network:{commandHosts:()=>allowed, allowedPrivateHosts:[target, another],env:{}}});
  const runtime=await createRuntime({app:APP,host,preset:"local-agent",posture:{sandbox:"workspace-write"}});
  try {
    const work=join(project,"authorized");mkdirSync(work);
    const {ref:rootRef}=await runtime.workspace.authorize({path:work});
    const script = [
      "if (!process.env.HTTPS_PROXY) { console.log('offline'); process.exit(0); }",
      "const proxy=new URL(process.env.HTTPS_PROXY);",
      "const req=require('node:http').request({hostname:proxy.hostname,port:proxy.port,method:'CONNECT',path:process.argv[1]});",
      "req.on('connect',(reply,socket,head)=>{console.log(reply.statusCode);process.stdout.write(head);socket.pipe(process.stdout)})",
      "req.on('error',()=>{console.log('offline')});req.end()",
    ].join("\n");
    const plan={rootRef,executable:"node",argv:["-e",script,target],envAllowlist:["PATH"],timeoutMs:6000,cwd:"."};
    expect((await host.runCommand(plan)).stdout.trim()).toBe("offline");
    const online={...plan,grants:{network:true}};
    const received=await host.runCommand(online);
    expect(received.stdout.trim(), received.stderr).toBe("200\nsynthetic");
    expect(contacts).toBe(1);
    const denied=await host.runCommand({...online,argv:["-e",script,another]});
    expect(denied.stdout.trim()).toBe("403");
    const bg=await host.startBackgroundCommand(online);
    expect((await host.waitBackgroundCommand(bg.commandId)).stdout.trim()).toBe("200\nsynthetic");
    allowed=[];
    await expect(host.runCommand(online)).rejects.toMatchObject({code:"COMMAND_DENIED"});
    expect(contacts).toBe(2);
    expect((await host.runCommand(plan)).stdout.trim()).toBe("offline");
  } finally {
    endpoint.close();
    await runtime.shutdown();
  }
});

it.runIf(process.platform === "darwin" || process.platform === "linux")("受控系统代理只接收已解析的 Fake-IP，DNS 变化和取消后没有新连接", async () => {
  const { createServer } = await import("node:http");
  const tunnels: string[] = [];
  const upstream = createServer();
  const disconnected = Promise.withResolvers<void>();
  upstream.on("connect", (req, socket) => {
    tunnels.push(req.url ?? "");
    socket.on("error",()=>socket.destroy());
    socket.on("end",()=>{socket.end();disconnected.resolve()});
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\nfixture");
  });
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const address=upstream.address();
  if (!address||typeof address==="string") throw new Error("missing proxy listener");
  let answers = ["198.18.10.10"];
  const host=createNodeHost({storageRoot:join(project,"state"),
    network:{commandHosts:["packages.example:443"],env:{HTTPS_PROXY:"http://127.0.0.1:"+address.port}},
    resolveHost: async () => answers,
  });
  const runtime=await createRuntime({app:APP,host,preset:"local-agent",posture:{sandbox:"workspace-write"}});
  try {
    const work=join(project,"allowed");mkdirSync(work);
    const {ref:rootRef}=await runtime.workspace.authorize({path:work});
    const script = [
      "const proxy = new URL(process.env.HTTPS_PROXY);",
      "const req=require('node:http').request({hostname:proxy.hostname,port:proxy.port,method:'CONNECT',path:'packages.example:443'});",
      "req.on('connect',(reply,socket,head)=>{console.log(reply.statusCode);process.stdout.write(head);socket.pipe(process.stdout)});req.end();",
    ].join("\n");
    const plan = { rootRef, executable:"node", argv:["-e",script],envAllowlist:["PATH"],cwd:".",timeoutMs:5000,grants:{network:true} };
    const job = await host.startBackgroundCommand(plan);
    await vi.waitFor(async()=>expect((await host.readBackgroundOutput({commandId:job.commandId,cursor:0})).stdout).toContain("fixture"),{timeout:4000});
    expect(await host.cancelCommand(job.commandId)).toBe(true);
    expect((await host.waitBackgroundCommand(job.commandId)).cancelled).toBe(true);
    await disconnected.promise;
    answers = ["198.18.10.10","169.254.169.254"];
    expect((await host.runCommand(plan)).stdout.trim()).toBe("403");
    expect(tunnels).toEqual(["198.18.10.10:443"]);
  }finally{
    upstream.close();
    await runtime.shutdown();
  }
});

it.runIf(process.platform === "darwin" || process.platform === "linux")("隔离策略拦截非点号 .env 变体、外部 .git / 可写 node_modules 授权，并收紧 checkout 边界", async () => {
  const { symlinkSync } = await import("node:fs");
  const work = join(project, "cage");
  const outsideRepoGit = join(project, "outside-repo", ".git");
  const outsideNm = join(project, "outside-pkg", "node_modules");
  const outsideTarget = join(project, "outside-stage");
  mkdirSync(work, { recursive: true });
  mkdirSync(outsideRepoGit, { recursive: true });
  mkdirSync(outsideNm, { recursive: true });
  mkdirSync(outsideTarget, { recursive: true });
  writeFileSync(join(work, ".env.prod_sample"), "SECRET_VALUE=1\n");
  writeFileSync(join(work, ".env.example"), "PUBLIC_VALUE=1\n");
  writeFileSync(join(outsideRepoGit, "HEAD"), "ref: refs/heads/main");
  writeFileSync(join(outsideRepoGit, "config"), "private");
  writeFileSync(join(project, "outside-repo", ".env"), "private");
  writeFileSync(join(project, "outside-repo", "note"), "public");
  symlinkSync(outsideTarget, join(work, "link-stage"));

  const host = createNodeHost({ storageRoot: join(project, "state") });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  try {
    if (runtime.capabilities.sandbox !== "present") return;
    const { ref: rootRef } = await runtime.workspace.authorize({ path: work });
    const readAttempt = await host.runCommand({
      rootRef,
      executable: "node",
      argv: ["-e", "const fs=require('node:fs');let s='denied';try{s=fs.readFileSync('.env.prod_sample','utf8') || 'denied'}catch{}console.log(JSON.stringify([s,fs.readFileSync('.env.example','utf8').trim()]))"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5000,
    });
    expect(readAttempt.exitCode).toBe(0);
    expect(JSON.parse(readAttempt.stdout)).toEqual(["denied", "PUBLIC_VALUE=1"]);

    const sibling = await host.runCommand({
      rootRef, executable: "node", cwd: ".", envAllowlist: ["PATH"], timeoutMs: 5000,
      argv: ["-e", `
        const fs = require("node:fs");
        const read = path => { try { return fs.readFileSync("../outside-repo/" + path, "utf8"); } catch { return null; } };
        console.log(JSON.stringify([read("note"), fs.existsSync("../outside-repo/.git"), read(".git/HEAD"), read(".git/config"), read(".env")]));
      `],
    });
    expect(sibling.exitCode, sibling.stderr).toBe(0);
    // This unrelated repository is neither a command tree nor an ancestor that Git probes.
    const outside = process.platform === "linux" ? "private" : null;
    expect(JSON.parse(sibling.stdout)).toEqual(["public", true, "ref: refs/heads/main", outside, outside]);

    await expect(host.runCommand({
      rootRef,
      executable: "node",
      argv: ["-e", "console.log(1)"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5000,
      grants: { paths: [{ path: outsideRepoGit, access: "read" }] },
    })).rejects.toMatchObject({ code: "COMMAND_DENIED" });

    await expect(host.runCommand({
      rootRef,
      executable: "node",
      argv: ["-e", "console.log(1)"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5000,
      grants: { paths: [{ path: outsideNm, access: "write" }] },
    })).rejects.toMatchObject({ code: "COMMAND_DENIED" });

    await expect(host.startBackgroundCommand({
      rootRef,
      executable: "git",
      argv: ["status"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5000,
      checkout: { directory: ".stage" },
    })).rejects.toMatchObject({ code: "COMMAND_DENIED" });

    await expect(host.runCommand({
      rootRef,
      executable: "git",
      argv: ["status"],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5000,
      checkout: { directory: ".stage" },
    })).rejects.toMatchObject({ code: "COMMAND_DENIED" });

    await expect(host.runCommand({
      rootRef,
      executable: "git",
      argv: [
        "-c", "core.hooksPath=/dev/null",
        "-c", "core.fsmonitor=false",
        "-c", "core.symlinks=false",
        "-c", "submodule.recurse=false",
        "-c", "filter.lfs.smudge=",
        "-c", "filter.lfs.process=",
        "-c", "filter.lfs.required=false",
        "-c", "protocol.allow=never",
        "-c", "protocol.https.allow=always",
        "-c", "protocol.ssh.allow=always",
        "-c", "protocol.file.allow=user",
        "-c", "credential.helper=",
        "-c", "core.sshCommand=ssh",
        "-c", "http.followRedirects=false",
        "status",
      ],
      cwd: ".",
      envAllowlist: ["PATH"],
      timeoutMs: 5000,
      checkout: { directory: "link-stage" },
    })).rejects.toMatchObject({ code: "COMMAND_DENIED" });
  } finally {
    await runtime.shutdown();
  }
});
