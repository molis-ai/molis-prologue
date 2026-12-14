# Artifact 变更

> 集合：通用模块 / Artifact 的逻辑说明
> 主人：[Artifact](../artifact.md)
> 不拥有：工作区文件检查点、类型登记。

## 用户结果

App 调用 `get` 展示当前内容，自行决定是否预览、何时确认以及如何取消。SDK 不设置批准时限，未提交不写。原 `preview` 和 `commit` 合并到已有 `update`。

```ts
runtime.artifacts.registerType({ name: "score", revertible: true })
const score = await runtime.artifacts.create({ type: "score", title: "Prelude" })
await runtime.artifacts.update({ ref: score.ref, title: "Op. 1", expectedVersion: score.version })
```

## 怎样才算这块可用

- 每次重开由 App 重新声明类型。需要按展示版本确认时携带 `expectedVersion`，不匹配报 `STORAGE_CONFLICT`，零写入。省略时修改当前实例看到的一版，存储仍检查真实并发。
- 只回退最近一次可回退的内容更新。单独更改标题不重新读取历史正文。恢复或替换正文需重新核对权限。不能回退的类型应明确拒绝。
- 写入前关闭或撤权不得继续写。写入回执丢失时先从同一存储读取确认，无法确认报 `STORAGE_RECONCILE_REQUIRED`，重开核实后再决定。回退不改变工作区文件或远程系统。
