# 企业网络：代理与额外信任只经 Host，握手时照实报

> 状态：done（2026-09-30）。队列项：[网络放行](../product/requirements/modules/host/network.md)（第 1 段）的「企业网络」由应有落地；来源是 2026-09-30 对照别家 harness 的第 5 项。

## 完成后能做什么

嵌在企业桌面里的 App 把出网交给 Host：Node Host 建的时候给一台代理（HTTP 代理，可带 `noProxy`）和一份额外信任的 CA 文件路径；之后模型、网页、MCP 三条通道的每一跳都走这台代理、认这份 CA。**证书字节和代理口令都留在 Host 里**，不进任何回执、事件或错误。握手回执的清单上多一项 `enterpriseNetwork`，照实说这台 Host 出网走不走代理、信任谁签的证书；桌面 Host 那侧报的是它真实的行为（系统代理、内置根）。

## 当前问题与证据

- [network.md](../product/requirements/modules/host/network.md) 标应有：「代理只经 Host 配置，证书不进 JavaScript。不支持的代理、自定义证书或地址族，能力表写不可用，不静默降级。」
- 立项时 Node Host 用全局 `fetch` 直连，没有任何配置口；`undici` 不在依赖里，`fetch` 的 `dispatcher` 因此接不上。企业代理下的 App 一次也发不出去，而且错误说不清是网络还是策略。（现状：Node Host 的出网全部走 `node:http(s)` 这一条传输，全局 `fetch` 那条路已撤。）
- 桌面 Host 走 `reqwest`（`rustls-tls`，webpki 内置根）：默认跟系统 / 环境变量里的代理，不认操作系统信任库里加装的 CA。它没有「不支持」这句话——握手清单上没有这一项。

## 调用链与写主人

```text
App → createNodeHost({ network: { proxy: { url, noProxy }, extraCaFile } })
    → Host 建的时候读 CA 文件（字节只在 Host 闭包里）、解析代理地址
    → 每一次出网：策略 / 地址闸 / 解析核对一个字不变
      → 一条 Host 自己的传输（`node:http(s)`，钉住地址闸解析出的地址；全局 fetch 那条路已撤）：
        直连，或经代理——http 目标发指向钉住地址的绝对 URL，https 目标对钉住地址 CONNECT 再在隧道里按目标名做 TLS（带额外 CA）；
        不在 noProxy 里的才走代理；没显式配时跟环境变量（见 BLIND-17，`docs/slices/slimming-batch-113.md`）
    → 包成 Response 交回同一条流式 / 超时 / 重定向 / 取消处理
握手 → manifest.enterpriseNetwork = { proxy: "none" | "configured" | "system", trust: "bundled" | "bundled+extra" | "system" }
```

- 配置、传输、清单声明都归 Host 插件（`host/plugin/node.ts`）；合同里只多一个可选字段（`host/core/contract.ts`），老 Host 不报就是 `undefined`，读的一侧不猜。
- 桌面 Host 的 TS 侧按 Rust 那边的真实行为填 `{ proxy: "system", trust: "bundled" }`；Rust 不改。

## 四层

- **硬边界：** 地址闸、解析核对、每一跳重核、密钥来源核对，走不走代理都一样；证书字节与代理口令不进 JS 域代码、不进回执；不支持的形态（SOCKS、按地址族选路）不静默降级——Node Host 建的时候就拒。
- **可替换：** 这就是 Host 插件自己的事，换 Host 就换实现。
- **App 可配：** Node Host 的 `network.proxy` / `network.extraCaFile`。**是 Host 的选项，不是 Runtime 的 `config`**——它描述这台机器，不描述这个场景。
- **用户可调：** 无；企业网络是 IT 定的。

## 包含

- `NodeHostOptions.network`；Node Host 的代理传输（CONNECT 隧道 + 绝对 URL）与额外 CA；`noProxy` 名单（精确或后缀匹配）。
- `HostCapabilityManifest.enterpriseNetwork?`；Node 与 Tauri 两侧的声明。
- 只支持 `http://` 代理；`https://` 代理与 SOCKS 在建 Host 时拒（`RUNTIME_OPTIONS_INVALID`），不静默直连。

## 不包含

- Rust 那侧新的代理 / CA 配置（reqwest 跟系统代理，信任内置根；清单如实报）。
- 代理的 NTLM / Kerberos 认证；只支持代理地址里的基本认证。
- PAC 文件、按地址族选路。

## 允许修改路径

`packages/sdk/src/host/plugin/node.ts`、`host/plugin/node-headless.ts`（若它复用 Node 握手）、`host/plugin/tauri.ts`、`host/core/contract.ts`、`src/node.ts`（若需再导出类型）；`packages/sdk/test/host-enterprise-network.live.test.ts`；`docs/product/requirements/modules/host/network.md`、`packages/sdk/src/host/README.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：配了代理，http 目标的请求出现在代理上（绝对 URL）、https 目标在代理上是一次 CONNECT，目标服务收到的是原请求；额外 CA 让自签的本机 HTTPS 服务能连上；`noProxy` 里的直连。
- 失败：不支持的代理形态建 Host 就失败；没给额外 CA 时自签证书连不上（`MODEL_NETWORK_FAILED`，出网前就断）；代理拒绝 CONNECT 是失败不是成功。
- 取消 / 恢复：和直连一样——同一条取消信号，同一套派出 / 未派出判定。

## 验证与完成标准

1. `tsc` 两份；结构测试。
2. 真实 Node Host 证据（本机真代理、本机真 HTTPS、openssl 现签证书）：`host-enterprise-network.live.test.ts` 覆盖上面「正常」三条与「失败」两条，以及握手清单的声明。
3. `host-network.live.test.ts` 与 `model-timeout.live.test.ts` 照旧通过（没配就是原路）。
4. 变异测试：去掉 `noProxy` 判断、去掉额外 CA 的注入，对应用例变红。
