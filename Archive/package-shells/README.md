# 旧包壳（RETIRED）

> **这不是待办清单。**

这里是曾经按 `Archive/packages/sdk/src` 的旧分包，在现役树里预先建出来的空模块壳：每个只有一份 README 和空的 `core/` `api/` `plugin/`，没有实现。

移出现役树的原因：

- 空目录和占位文件会把下一个开发者引向尚未开工的模块，是「执行跑偏」的主要来源之一。
- 每份 README 都是从旧实现提取的功能清单，构成第二份需求，和 `docs/product/requirements/` 冲突。
- 现役架构规定现役树只反映做过的切片。

还包括：

- `crate-prologue-storage/`：只有一行注释的存储 crate 壳。落盘真的进入切片时重新建。
- `package-adeptify-compat/`：迁移期临时包壳，没有源码，也没有现役消费者。

需要其中某个模块时，由带来它的切片重新建目录并写实现，不从这里整树迁回。功能定义看 `docs/product/requirements/`，不看这里的 README。
