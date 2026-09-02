# Slice：出网放行与每一跳复核

> 状态：done
> 完成等级：按完成门验收（两条前提见下；桌面 smoke 未跑）
> 队列位置：第 1 段 ·「[网络放行](../product/requirements/modules/host/network.md)」
> 落点：`host/`（原生侧 `crates/`）、`composition/`（App 声明放行）

## 用户结果

不声明就一次也出不去。声明了模型通道，Host 仍然独立挡住私网、明文和跨来源重定向——重定向到内网 IP 会失败，不会只看用户填的主机名就把密钥送出去。本机回环默认关，要显式打开（本地模型服务）。

## 当前问题与证据

1. **没有放行概念。** `prepareModelNetwork` 只查 `endpoint.startsWith("https://")`，任何公网地址都能出网。完成门第一条「未放行时模型与网页出网均为零」无从满足。
2. **重定向自动跟随，且带着密钥头。** Rust 用 `reqwest` 默认策略（最多 10 跳自动跟），Node 用 `fetch` 默认 `follow`。一个 302 就能把 `x-api-key` 送到别的主机，或引到 `169.254.169.254` 这类元数据地址。分册第 5 步明写「每一跳。不能『第一跳过了就算』」，完成门第三条「重定向到私网失败」现在是**假的**。
3. **私网与回环没挡。** `https://10.0.0.1/...`、`https://127.0.0.1/...` 都能过。
4. **Node Host 连 https 都不查。**
5. **没有密钥来源核对。** 分册第 3 步要求「重定向后的目标和签发许可时的来源必须对得上」。

## 调用链与 owner

```text
App → createRuntime({ ..., network: { model: true } })
→ Host.allowNetwork          （JS 声明用哪些通道；默认全关）
→ Host.prepareModelNetwork({ channel: "model", endpoint })
   → 通道是否放行             （没放行 → NETWORK_CHANNEL_DENIED，出网为零）
   → 地址闸                   （明文/私网/回环 → NETWORK_TARGET_DENIED）
→ Host.executeModelNetwork
   → 消费一次性许可
   → 每一跳：重新过地址闸 + 核来源
      （换来源 → NETWORK_CREDENTIAL_ORIGIN_MISMATCH，认证头不带过去）
```

- **Host 写**最后一道闸。JS 的声明只能**收紧**：声明了也照样过地址闸。
- 完整的规则求值与策略档位归第 6 段「规则求值 / 沙箱与审批」，本刀不做。

## 包含

- `NetworkChannel`（`model` / `web`）与 `NetworkAllowance`（含 `loopback`），默认全拒。
- `allowNetwork`：App 声明通道；`createRuntime({ network })` 转过去。
- 地址闸（JS 与 Rust 各一份，同一套判据）：要求 https；拒 IPv4 私网 / 链路本地 / CGNAT / `0.0.0.0` / 元数据地址、IPv6 ULA 与链路本地；回环默认拒，显式放行后才允许并才允许对回环用明文。
- **关掉自动重定向**，改手动跟：每一跳重新过地址闸，并核来源与签发许可时一致；上限 5 跳。
- `prepareModelNetwork` 增 `channel`。

## 不包含

- 规则求值、沙箱档位、审批姿态 → 第 6 段。
- DNS 层面的解析后地址复核（见下方前提）。
- 企业代理与自定义证书（分册标为「应有」）。

## 前提

1. **`web` 通道现在没有任何出网路径。** 分册完成门第二条「只放行模型后，网页抓取仍被拒」由「根本没有网页出网入口」满足，而不是靠一个假的抓取路径去被拒。网页抓取属于 `tool/system` 的「应有、默认关」档，等它真的进来时补通道检查——**届时这一项退回 `[~]`**。
2. **地址闸看的是 URL 里的主机名，不是 DNS 解析结果。** 分册第 2 步说「DNS / 重定向后的地址必须仍在允许范围」；重定向这一半本刀做到了，DNS 重绑定那一半需要在 Host 里接管解析（Rust 侧要自定义 resolver），**留到沙箱落地那一项一起做**，本刀在此明确不声称已覆盖。

## 行为

- **正常**：声明了 `model`，打公网 https，正常出网。
- **失败**：未声明 → `NETWORK_CHANNEL_DENIED`；明文/私网/回环 → `NETWORK_TARGET_DENIED`；重定向换来源 → `NETWORK_CREDENTIAL_ORIGIN_MISMATCH`；超跳数 → 失败。以上出网次数为零或停在失败那一跳，认证头不会带去新来源。
- **取消**：与既有取消语义一致，不因为多了跳数而改变。
- **恢复**：放行声明不落盘，进程退出即失效。

## 允许修改路径

`packages/sdk/src/{kernel,host,composition,session,agent,testing}/`、`packages/sdk/test/`、`crates/prologue-host-contract/`、`crates/prologue-host-tauri/`、`docs/slices/`。

## 验证

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

真实证据（Node Host）：未声明时出网为零；私网与明文地址被拒；本机起一个真的会 302 到私网的服务，请求在第二跳失败且认证头没送出去；回环默认拒、显式放行后可用。已有的两协议与只读 Agent live 测试不回退。

## 完成情况

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（67 passed）、`cargo check`（通过）。

真实证据（`host-network.live.test.ts`，真实 Node Host + 真实本机 HTTP 服务 + 真实 302）：

- 未声明放行时，打真实 Provider 地址得到 `NETWORK_CHANNEL_DENIED`，出网为零。
- 起一个真会 302 到 `169.254.169.254` 的服务：请求**停在第一跳**，服务端只收到 `/start` 一次，第二跳根本没发出去，错误里没有密钥。
- 同来源的 302 照常跟完两跳，两跳都带认证（同来源本就该带）。
- 回环默认关：同一个 `127.0.0.1` 地址不放行 `loopback` 就是 `NETWORK_TARGET_DENIED`。

地址闸单测 20 项（`host-network.test.ts`）：明文、IPv4 三段私网、链路本地与云元数据、CGNAT、全零、IPv6 ULA、回环 IP 与回环名字全部拒；公网 https 放行；回环显式打开后可用且此时才允许明文；回环放行不等于私网放行；重定向同来源可跟、私网拒、换来源报 `NETWORK_CREDENTIAL_ORIGIN_MISMATCH`、同主机换端口也算换来源。

Rust 侧实现同一套判据（`crates/prologue-host-tauri/src/network_guard.rs`，`redirect::Policy::none()` + 手动跟跳），**桌面 smoke 未跑**。

### 顺带修掉的

既有 11 处 `createRuntime` 都没声明出网，加闸之后全部被拒——这正说明闸真的在生效，不是摆设。已按各自需要补上 `network: { model: true }`。
