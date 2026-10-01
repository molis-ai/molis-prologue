# Slice：研究

> 状态：done（2026-09-30）
> 需求：[研究](../product/requirements/scenarios/research.md)
> 队列位置：第 16 段
> 落点：**没有新功能项，不新增包**。只加验收：`packages/sdk/test/research-scenario.live.test.ts`、`packages/sdk/test/fixtures/research-recovery-child.mjs`。

## 完成后能做什么

一次研究任务可以走完：App 起一次只读 Agent（或自己摄入页面再抽取），模型搜、抓、读；每一次外部抓取都先过审批；回来的证据有界、带出处；证据只是数据，不会自己变成任何决定；进程被杀后，抓完的不重抓、没抓完的不偷偷重放、进对账。

## 调用链和写主人

```text
App
→ startAgentRun（build 模式、只读沙箱、posture.network 打开；工具只点 web-search / fetch-page）
→ 工具调用器 → 副作用链（准备 → 策略 / 审批 → 执行 → 回执）
→ Host `web` 通道（只认 https；回环、私网要显式放行；重定向换来源要拒）
→ 抓回的正文按 `config.tool.observation` 截断 → tool-result 事件（有界一截 + 整份在资源里）→ Session 账

App 自己驱动的那条：ingestWebPage → sources.search → SourceCitation → extractFromSource（extractor 槽）
带研究包的那条：sessions.create({ pack: OFFICIAL_RESEARCH_PACK, executors }) → app 模式只有包里的抽取工具
```

写主人不变：Host 拥有网络与密钥；Effect 链拥有回执；Session 拥有账；**App 拥有主张和决定**——SDK 里没有「决定」这种对象，也没有任何路径替它写。

## §3.7 这一刀怎么分

- **硬边界**：外部抓取过副作用链；`fetch-page` 只认 https 且地址闸只有一份；放行了模型不等于放行了网页；证据以工具结果的身份进上下文，不是系统或用户消息；模型点不了搜索的 provider / 端点 / 钥匙；越权调用（工具不在这次名单里）不执行；结果未知的抓取不自动重放，只有人带着理由才能收口。
- **插件**：搜索服务 adapter（`webSearchAdapters`）；抽取小模型（`extractor` 槽）；研究包的抽取执行器由 App 提供。
- **App 可配**：`config.tool.observation`（证据上限）、`network`（模型 / 网页 / 回环放行）、`posture`、`rules`（哪些外部动作问人）、`webSearch.useDefaults`（搜哪家）。
- **终端用户在 App 里调**：批不批每一次抓取、把证据整理成主张、改主张或撤回。

## 四句验收，各怎么验

| 验收句 | 证据 |
|---|---|
| 一次研究任务产出有界证据引用，App 能据此形成结论 | 抓一页：事件里有界一截 + 资源引用，整份读回来也有界且明说页面更长；上限归 App 配；摄入→搜→抽取得到带出处的一句，出处就是那一版那几块；研究包只给抽取工具，回来的是带出处的有界一句 |
| 关掉 App 再开，已完成的不重抓 | 重开后按原引用回放出同一份证据，站点上无新请求、模型一次没调；同键同内容再起：配方读得回来、是新的一次 Run、想再抓照样先问人、问之前零请求；**真实进程在第二次抓取进行中被 SIGKILL**：第一页 `completed` 且证据在持久前缀里，第二页 `unknown`、收口被拒、站点上各一次不再增加，人带理由标成没拿到才能收口，收口后仍无重放；再重开一次状态不变 |
| 未确认前外部抓取次数符合审批 | 点头之前零请求、点一次抓一次；拒绝零抓取且工具结果是失败；两页各问各抓，次数与批准一一对应；先搜再抓两步各自点头；只放行模型的 Runtime 搜不了也抓不了；没设搜索默认配置时工具调用照实报不可用；没开 `web` 通道时摄入零请求 |
| 没有把证据写成产品决策 | 页面里的「指令」只作为 tool 消息进上下文；Run 之后没有任何作用域的记忆候选、没有别的副作用；**模型照着页面去写「决定」**：越权调用没执行、盘上没多文件、只有那一次抓取问过人；研究包 app 模式点进 `fetch-page` / `web-search` 开跑就被拒 |

## 发现的边界（不是缺陷，但 App 要知道）

1. **资料源登记表是进程内的。** 重开之后旧引用在花任何一次模型之前就失败，不会拿过时的内容继续用；App 要自己留着抽取出来的那一句和它的出处。资料源持久化若要做，是 `source/` 自己的一刀，不在这里。
2. **整份输出的资源是进程内的。** 账里持久的是有界的那一截正文；重开后按整份引用去读，明确报 `RESOURCE_NOT_PUBLISHED`，不回旧的或空的。
3. **幂等键提交的是解析结果，不是 Run。** 同键同内容重开后再起是新的一次 Run；想再抓照样先问人。这不是漏洞，是合同：Run 活在内存里，重启复活不了。
4. 研究包的抽取工具在模型线上的名字是 `research_extract-page`（点号换成下划线）。
5. `fetch-page` 只认 https，所以研究站点是本机现签证书的真实 HTTPS 服务，用 Host 的 `network.extraCaFile` 信任它，回环要显式放行。

## 包含 / 不包含

包含：上面四句验收的真实 Host 证据；先搜再抓；研究包路径；强杀恢复。

不包含：搜索与抓取的产品 UI；主张 / 方向 / 决定对象（归 App）；定时刷新与订阅；资料源持久化；真实公网搜索服务与公网页面（见「未跑」）。

## 验证

```bash
pnpm build        # 强杀那两条起的子进程读 dist，先构建
pnpm exec vitest run packages/sdk/test/research-scenario.live.test.ts
pnpm exec tsc -p tsconfig.typecheck.json
```

**22 条**，真实 Node Host、真实磁盘、真实 HTTPS 出网（本机现签证书）、真实进程强杀；模型是脚本化的回环服务，所以不依赖任何 Key 或公网。

**变异验证**（每条改动后至少一条测试变红，随后还原）：

- `fetch-page` 不再是外部副作用 → 6 条红
- 抓取层不截断 → 2 条红；抓取层忽略 App 配的上限 → 1 条红
- app 模式放行 `fetch-page` → 1 条红
- 收口不看未知结果：去掉检查层的「未知就不能收口」→ 强杀那条红；只去掉最底层的存储层拒绝 → 仍被上面两层挡住（有意的纵深，不算缺口）
- 工具结果当用户消息发给模型 → 1 条红
- `web` 通道恒放行 → 1 条红；搜索走 `model` 通道 → 1 条红
- 等价变异（不是缺口）：模型参数盖掉搜索 provider——工具 schema 与执行器已先挡住，源码注释写明这是免费的第四道，不改变任何行为。

**未跑**：真实公网搜索服务（Tavily Key）与真实公网页面——不依赖外网是这批验收的取舍；搜索 adapter 的真实 provider 形状由 `web-search.test.ts` 与其他切片的 Provider 证据覆盖。Windows 未跑。

## 完成标准

上面三条命令全绿；四句验收各有对应证据；发现的边界写进了这里。
