# 硬敏感判据从包入口导出（换包前补做）

2026-12-01：App 若自己镜像了一份硬敏感名单与判据（例如凭据路径提示那一侧），换包时改成从 `@prologue/sdk` 直接导入，不再各抄一份。`HARD_SENSITIVE` 原本就导出；这一刀补上判据 `hitsHardSensitive`。

## A. 必须改

无。只多一个导出。

## B. 行为变了

无。判据本身没动：忽略规则、`effect-policy` 的硬拒绝表、Host 按真实路径的复核原来就共用这一份。

## C. 新增

- `hitsHardSensitive(relativePath: string): boolean`：这条相对路径有没有一段撞在硬敏感名单上。大小写不论，`\` 当 `/`，开头的 `./` 忽略。
  - 撞上：真实 `.env`、`.env.<环境>`、以 `.env` 结尾的文件（`prod.env`）、`.ssh`、`.aws`、`.npmrc`、`.netrc`、`.git-credentials`、`.pypirc`、`.pgpass`、私钥本体（`id_rsa` 等）、`.pem`（公开证书名与名字带 `pub` 的除外）、`.p12` / `.pfx`。
  - 不撞：`.env.example` / `.env.sample` / `.env.template`、`.pub` 公钥、`cert.pem` / `ca.pem` / `chain.pem` / `fullchain.pem`、名字带 `credentials` 的源码目录。

## D. 注意事项

- **换包时 App 那一份镜像删掉，改成导入。** 镜像的测试换成：`import { HARD_SENSITIVE, hitsHardSensitive } from "@prologue/sdk"`，加一张样例路径表，对每条路径断言 App 自己那一侧的判法与 `hitsHardSensitive` 同判。上游的样例表在 `packages/sdk/test/context.test.ts`「入口导出的硬敏感判据」，可以照抄起步。
- 名单是硬边界，不可配：App 只能在它之上再加自己的提示，不能用它去放开 SDK 那一侧的拒绝。
- 这份清单从此先改上游，再改 Work。
