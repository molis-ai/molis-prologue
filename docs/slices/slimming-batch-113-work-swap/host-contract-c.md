# host-contract-c（R5 Host 合同 1:1 · PR-C：`HP-30` 的凭据标签与可执行位两项）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

无。公开导出、错误码和类型形状都没变。

## B. 行为变了

只有 Tauri Host 变了；Node Host 原本就是这样，Work 只用 Node Host，不需要改代码。

1. **Tauri `credential_replace` 交回写入时的标签**（原为空串）。替换成功（`ready`）和空字节清除（`missing`）两种回执都带原标签，和 Node Host 一致；回执里仍然只有引用、标签、状态和版本，没有明文。标签和版本一起存在钥匙串那一条里；本改动之前写进钥匙串的旧条目没记标签，替换后标签仍是空串。
2. **Tauri 写补丁 / 回退保留原文件的权限**：可执行的脚本改完、回退后仍可执行；新文件按普通文件的默认权限（0666 减去 umask）。原文件权限按不跟链接的方式读，目标是链接时按新文件处理。路径地板不变。

## C. 新增

无。

## D. 注意事项

- `HP-30` 其余几项（Windows 抽象、`list_dir` 不藏 `dist`/`target`、`lease.rs`）不在这一刀。
