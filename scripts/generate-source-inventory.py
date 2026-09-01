#!/usr/bin/env python3
"""Regenerate docs/product/end-to-end-source-map.md from Archive or live src."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path("/Users/yijunwang/code/prologue")
OUT = ROOT / "docs/product/end-to-end-source-map.md"
REQ = ROOT / "docs/product/requirements.md"

TREES = [
    (ROOT / "Archive/packages/sdk/src", "packages/sdk/src"),
    (ROOT / "Archive/packages/adeptify-compat/src", "packages/adeptify-compat/src"),
    (ROOT / "Archive/crates/prologue-host-contract/src", "crates/prologue-host-contract/src"),
    (ROOT / "Archive/crates/prologue-host-tauri/src", "crates/prologue-host-tauri/src"),
    (ROOT / "Archive/crates/prologue-storage/src", "crates/prologue-storage/src"),
    (ROOT / "packages/sdk/src", "packages/sdk/src"),
    (ROOT / "packages/adeptify-compat/src", "packages/adeptify-compat/src"),
    (ROOT / "crates/prologue-host-contract/src", "crates/prologue-host-contract/src"),
    (ROOT / "crates/prologue-host-tauri/src", "crates/prologue-host-tauri/src"),
    (ROOT / "crates/prologue-storage/src", "crates/prologue-storage/src"),
]

LAYERS = ("Public facade", "Domain", "Application", "Port", "Adapter/Host", "composition", "testing")

ZH = {
    "create": "创建", "runtime": "Runtime", "factory": "工厂", "decode": "解码", "encode": "编码",
    "validate": "校验", "assert": "断言", "compile": "编译", "persist": "落盘", "commit": "提交",
    "write": "写入", "save": "保存", "inspect": "查看", "get": "读取", "read": "读取", "load": "加载",
    "list": "列出", "query": "查询", "prepare": "准备", "execute": "执行", "run": "跑", "dispatch": "派出",
    "settle": "收口", "finalize": "封口", "complete": "完成", "reconcile": "对账", "recover": "恢复",
    "recovery": "恢复", "revoke": "收回", "cancel": "取消", "abort": "中止", "delete": "删除",
    "purge": "清除", "destroy": "销毁", "bind": "绑定", "attach": "挂上", "register": "登记",
    "project": "投影", "map": "映射", "fingerprint": "指纹", "hash": "哈希", "digest": "摘要",
    "freeze": "冻结", "issue": "签发", "grant": "授权", "authorize": "授权", "mock": "测试替身",
    "model": "模型", "session": "会话", "function": "Function", "agent": "Agent", "host": "Host",
    "policy": "策略", "sandbox": "沙箱", "credential": "凭证", "clock": "时钟", "error": "错误",
    "contract": "合同", "port": "端口", "adapter": "对接器", "source": "入口", "store": "仓库",
    "identity": "身份", "receipt": "回执", "fence": "围栏", "lease": "租约", "schema": "结构",
    "event": "事件", "operation": "操作", "attempt": "尝试", "resource": "大结果", "tool": "工具",
    "skill": "Skill", "memory": "记忆", "character": "角色", "checkpoint": "检查点", "hook": "钩子",
    "hooks": "钩子", "plugin": "插件", "artifact": "产物", "delivery": "传话", "openai": "OpenAI",
    "anthropic": "Anthropic", "tauri": "Tauri", "sqlite": "SQLite", "secure": "加密", "content": "正文",
    "handshake": "握手", "command": "命令", "file": "文件", "patch": "补丁", "root": "授权根",
    "network": "网络", "prompt": "提示词", "builder": "拼装器", "validator": "校验器", "usage": "用量",
    "cost": "费用", "stream": "流式", "input": "输入", "output": "输出", "snapshot": "快照",
    "journal": "流水账", "atomic": "原子", "batch": "批量", "lock": "锁", "queue": "队列",
    "mutation": "改动", "permission": "权限", "rule": "规则", "approval": "审批", "pending": "待决",
    "effect": "副作用", "terminal": "终态", "replay": "回放", "export": "导出", "import": "导入",
    "migrate": "迁移", "migration": "迁移", "ref": "引用", "exact": "精确", "opaque": "不透明",
    "capability": "能力", "truth": "实情", "preset": "预设", "strategy": "策略", "gate": "门",
    "lifecycle": "生命周期", "attachment": "挂接", "registry": "登记表", "service": "服务",
    "binding": "绑定", "purpose": "用途", "provider": "供应商", "route": "路由", "profile": "档案",
    "guard": "护栏", "canonical": "标准", "integer": "整数", "json": "JSON", "compiled": "已编译",
    "physical": "真实", "inspection": "查看", "value": "值", "info": "信息", "package": "包装",
    "resolution": "选定", "catalog": "目录", "admin": "管理", "wire": "线路", "request": "请求",
    "validation": "校验", "repository": "存放处", "registration": "登记", "compatible": "兼容口",
    "chat": "对话", "completions": "补全", "messages": "消息", "block": "块", "accumulator": "累加器",
    "state": "状态", "frame": "帧", "channel": "通道", "secret": "秘密", "scan": "扫描",
    "staged": "暂存", "proposal": "提案", "seal": "封口", "swap": "切换", "heave": "搬动",
    "held": "占用", "preflight": "开工前检查", "planted": "预埋", "resolver": "解析器",
    "authorization": "授权", "authorized": "已授权", "relation": "关系", "capture": "采集",
    "lookup": "查找", "crypto": "加密算法", "reference": "引用", "authority": "权威",
    "transaction": "事务", "promote": "晋升", "claim": "领取", "result": "结果", "program": "外部命令",
    "path": "路径", "key": "密钥", "scope": "范围", "owner": "所有者", "module": "模块",
    "plan": "计划", "board": "看板", "task": "任务", "turn": "一轮", "loop": "循环", "steer": "中途改口",
    "spawn": "拉起子任务", "wait": "等待", "fork": "分叉", "handoff": "交接", "notify": "通知",
    "envelope": "信封", "cursor": "游标", "page": "分页", "collection": "集合", "record": "记录",
    "metadata": "元数据", "migrator": "迁移器", "structured": "结构化", "observation": "观察结果",
    "broker": "调度", "scheduler": "排序", "compaction": "压缩", "pack": "打包", "context": "上下文",
    "ignore": "忽略规则", "budget": "预算", "timeout": "超时", "retry": "重试", "idempotency": "只生效一次",
    "cas": "比较后提交", "keychain": "钥匙串", "tls": "加密传输", "dns": "域名", "http": "HTTP",
    "shutdown": "关闭", "ready": "就绪", "unavailable": "不可用", "fault": "故障", "virtual": "虚拟",
    "fixture": "样本", "conformance": "对齐检查", "kit": "工具箱", "suite": "一套检查", "core": "核心",
    "index": "出口", "public": "公开门面", "testing": "测试替身", "domain": "规则", "application": "编排",
    "extensions": "扩展", "start": "开始", "continue": "继续", "control": "控制", "activate": "激活",
    "consume": "消费", "default": "默认", "executor": "执行者", "lineage": "血缘", "view": "视图",
    "session": "会话", "index": "索引", "status": "状态", "partial": "半套", "directory": "目录",
    "preparation": "准备", "receipts": "回执们", "api": "接口", "p0": "公开入口", "bridge": "桥",
    "manifest": "清单", "errors": "错误表", "files": "文件", "storage": "存储", "sandbox": "沙箱",
    "network": "网络", "address": "地址", "item04": "会话大结果", "item02": "Host 存储",
    "item03": "模型网络", "lib": "入口", "next": "下一步", "bind": "绑定", "match": "匹配",
    "text": "文本", "pointer": "指针", "navigate": "导航", "kind": "种类", "intent": "意图",
    "action": "动作", "observe": "观察", "observation": "观察", "expiry": "过期", "join": "拼接",
    "effect": "副作用", "button": "按钮", "commit": "提交", "apply": "应用", "preview": "预览",
    "confirm": "确认", "revert": "回滚", "rewind": "倒回", "node": "节点", "graph": "图",
    "ingest": "摄入", "hash": "哈希", "policy": "策略", "revision": "版本", "limit": "上限",
    "filter": "过滤", "subscribe": "订阅", "buffer": "缓冲", "draft": "草稿", "codec": "编解码",
    "from": "来源", "availability": "是否可用", "options": "选项", "multipart": "图文",
    "fallback": "备用", "endpoint": "接入点", "diagnostics": "诊断", "query": "查询",
    "budget": "预算", "ledger": "台账", "accounting": "记账", "call": "调用", "model": "模型",
    "openai": "OpenAI", "compatible": "兼容", "usage": "用量", "terminal": "终态",
    "schema": "结构", "resolution": "选定", "freeze": "冻结", "catalog": "目录",
    "credential": "凭证", "tauri": "Tauri", "host": "Host", "network": "网络",
    "preparation": "准备", "result": "结果", "resource": "资源", "provider": "供应商",
    "wire": "线路", "request": "请求", "validation": "校验", "repository": "存放处",
    "product": "产品", "prompt": "提示词", "builder": "拼装器", "validator": "校验器",
    "admin": "管理", "registry": "登记表", "attachment": "挂接", "lifecycle": "生命周期",
    "m2": "", "m3": "", "v1": "", "ts": "", "rs": "", "js": "", "p0": "公开",
    "begin": "开始", "fail": "失败", "deadline": "截止", "check": "检查", "context": "上下文",
    "signal": "信号", "assemble": "拼起来", "recover": "恢复", "cancel": "取消",
    "compiled": "已编译", "json": "JSON", "schema": "结构", "no": "没有", "active": "仍被引用",
    "reference": "引用", "queries": "查询", "mutation": "改动", "tombstone": "墓碑",
    "snapshot": "快照", "stored": "已存", "record": "记录", "errors": "错误", "exact": "精确",
    "ref": "引用", "delete": "删除", "capability": "能力", "kind": "种类", "commands": "命令",
    "conformance": "对齐", "data": "数据", "fixtures": "样本", "memory": "内存", "fault": "故障",
    "virtual": "虚拟", "clock": "时钟", "coordinator": "协调", "hitl": "等人决定",
    "controller": "控制器", "pair": "一对", "kit": "工具箱", "builder": "建造器",
    "resolution": "选定", "fixtures": "样本", "suite": "套件", "item": "条目",
    "sha256": "SHA-256", "canonical": "标准写法", "integer": "整数", "model": "模型",
    "input": "输入", "lifecycle": "生命周期", "scheduler": "调度", "effect": "副作用",
    "identity": "身份", "runtime": "Runtime", "error": "错误", "store": "存储口",
    "atomic": "原子提交", "fingerprint": "指纹", "package": "包", "info": "信息",
    "permissions": "权限", "testing": "测试", "agent": "Agent", "app": "App",
    "data": "数据", "function": "Function", "session": "会话", "tool": "工具",
    "host": "Host", "tauri": "Tauri", "value": "值", "surface": "对外面",
    "inventory": "清单", "target": "目标", "set": "集合", "migration": "迁移",
    "domain": "规则", "lib": "入口", "authorization": "授权", "grant": "令牌",
    "root": "根", "guard": "看守", "sandbox": "沙箱", "secret": "密钥", "scan": "扫描",
    "secure": "加密", "content": "正文", "staged": "暂存", "patch": "补丁",
    "proposal": "提案", "seal": "封口", "swap": "换入", "heave": "搬出", "held": "占用中",
    "path": "路径", "lease": "租约", "capture": "采集", "lock": "锁", "next": "下一条",
    "preflight": "预检", "queue": "队列", "match": "对上", "result": "结果",
    "snapshot": "快照", "write": "写入", "read": "读", "list": "列出", "find": "查找",
    "grep": "搜正文", "files": "文件们", "file": "文件", "mutation": "改文件",
    "checkpoint": "检查点", "lookup": "查找", "journal": "流水", "schema": "表结构",
    "transaction": "事务", "sqlite": "SQLite", "crypto": "加密", "reference": "引用",
    "authority": "谁说了算", "batch": "批量", "relation": "关系", "permission": "权限",
    "dispatch": "派出", "claim": "领取", "promote": "晋升", "model": "模型",
    "network": "网络", "address": "地址", "planted": "测试预埋", "resolver": "解析",
    "route": "路由", "profile": "档案", "policy": "策略", "receipt": "回执",
    "fence": "围栏", "handshake": "握手", "command": "命令", "clock": "时钟",
    "session": "会话", "resource": "资源", "item04": "会话大结果",
    "u64": "无符号64位整数", "base64": "Base64", "full": "完整", "bootstrap": "启动最小集",
    "nested": "嵌套", "version": "版本", "renew": "续期", "release": "释放", "publish": "发布",
    "inject": "注入", "inconsistent": "不一致", "destroyed": "已销毁", "orphan": "孤儿",
    "use": "使用", "token": "令牌", "stage": "暂存台", "cleanup": "清理", "put": "放入",
    "surface": "对外面", "inventory": "清单", "adeptify": "Adeptify", "close": "收口",
    "target": "目标", "set": "集合", "detached": "脱离", "deep": "深", "copy": "拷贝",
    "derive": "派生", "scenario": "场景", "seed": "种子", "descriptor": "说明书",
    "durable": "可持久", "projection": "投影", "frozen": "已冻结", "driver": "驱动",
    "synthetic": "合成", "callback": "回调", "script": "脚本", "step": "步骤",
    "prepared": "已准备好的", "entry": "一条", "executable": "可执行文件", "spec": "规格",
    "argv": "参数列表", "arg": "单个参数", "utf8": "UTF-8字节", "env": "环境变量",
    "display": "展示", "mtime": "修改时间", "intersect": "求交", "resolve": "解析出",
    "clip": "收紧", "owners": "所有者们", "equal": "相等", "update": "更新",
    "quarantine": "隔离", "repair": "修复", "base": "基底", "unpaired": "不成对",
    "surrogate": "代理对", "child": "子路径", "extra": "多余", "remap": "改写",
    "issue": "问题", "own": "自有", "string": "字符串", "keys": "键", "reject": "拒绝",
    "closed": "封闭", "live": "仍有效", "quarantined": "已隔离", "instr": "指令正文",
    "mpol": "记忆策略", "perm": "权限", "verdict": "判定", "support": "支持范围",
    "equals": "相等", "owner": "所有者",
    "cover": "覆盖", "line": "行", "parent": "父级", "skip": "跳过", "link": "链接",
    "shape": "形状", "ttl": "存活时间", "reply": "回复", "timed": "带时间",
    "failed": "失败", "cancelled": "已取消", "recon": "对账", "completed": "已完成",
    "callable": "可调用", "timeouts": "超时", "reconciliation": "对账中",
    "selection": "选定", "verify": "核验", "fingerprints": "指纹们", "subkey": "子键",
    "halt": "停下", "outcome": "结果", "resume": "接着跑", "build": "建造",
    "fact": "事实", "handle": "句柄", "failure": "失败结果", "binding": "绑定",
    "core": "核心", "data": "数据",
    "execution": "执行", "mode": "模式", "connection": "连接", "transition": "转换",
    "reasoning": "推理", "effort": "力度", "audit": "审计", "sink": "出口",
    "telemetry": "遥测", "hard": "硬", "deny": "拒绝", "security": "安全",
    "posture": "姿态", "finite": "有限", "unregister": "注销", "meta": "元信息",
    "clear": "清空", "goal": "目标", "tracker": "跟踪器", "terminalize": "收成终态",
    "load": "装入", "record": "记录", "state": "状态", "recovery": "恢复",
    "attest": "作证", "stamp": "盖章", "stitch": "缝上", "stop": "停下", "tack": "钉上",
    "tear": "撕开", "tie": "系上", "twine": "缠上", "weld": "焊上", "wrap": "包上",
    "yank": "拽出", "seize": "抓住", "fuse": "熔上", "belay": "扣住", "cleat": "栓上",
    "dock": "靠上", "moor": "泊上", "heave": "搬出", "haul": "拉出", "lash": "捆上",
    "reef": "收帆", "splice": "接上", "auth": "认证", "header": "头", "route": "路由",
    "definition": "定义", "events": "事件列表", "handler": "处理函数", "keep": "保留",
    "refs": "引用列表", "tags": "标签", "time": "时间", "expires": "过期", "age": "时长",
    "days": "天数", "max": "最大", "at": "时刻", "process": "进程", "local": "本地",
    "transport": "运输", "server": "服务器", "config": "配置", "limits": "上限",
    "cancellation": "取消", "reason": "原因", "message": "消息", "code": "码",
    "retry": "重试", "recovery": "恢复", "partial": "半套", "value": "值",
    "dependencies": "依赖", "dependency": "依赖", "profile": "档案", "intent": "意图",
    "web": "网页", "fetch": "抓取", "search": "搜索", "user": "用户", "ask": "提问",
    "builtin": "内置", "read": "读", "write": "写", "edit": "改", "bash": "命令",
    "script": "脚本", "wave": "同一波", "schedule": "排序", "sibling": "兄弟",
    "completion": "完成", "order": "顺序", "placement": "放哪", "freshness": "新鲜度",
    "manifest": "说明书", "call": "调用", "execute": "执行", "attachment": "挂接",
    "snapshot": "快照", "ports": "端口", "browser": "浏览器", "desktop": "桌面",
    "pointer": "指针", "key": "按键", "text": "文字", "wait": "等待", "navigate": "跳转",
    "observe": "观察", "receipt": "回执", "join": "拼起来", "view": "给人看的",
    "expiry": "过期", "prepare": "准备", "apply": "应用", "intent": "意图",
    "kind": "种类", "kinds": "种类们", "button": "按钮", "action": "动作",
    "disable": "关掉", "enable": "打开", "band": "箍上", "bound": "缚上",
    "cast": "抛出", "cite": "点名", "clamp": "夹住", "crack": "裂开",
    "drop": "放下", "face": "正面", "fold": "折上", "grip": "握住",
    "hold": "按住", "knot": "打结", "lace": "穿上", "look": "看一眼",
    "note": "记下", "peek": "偷看", "peg": "钉住", "pin": "别住",
    "rend": "扯开", "rivet": "铆上", "seat": "坐下", "slide": "滑过",
    "slip": "滑脱", "snap": "扣上", "snag": "钩住", "split": "劈开",
    "scheme": "方案", "binding": "绑定关系",
    "fray": "磨散", "hem": "锁边", "loose": "松开", "prep": "预备",
    "prime": "打底", "proof": "校对", "quit": "退出", "rip": "撕掉",
    "reduce": "收成", "idle": "空闲", "total": "总计", "connect": "连接",
    "min": "最小", "max": "最大", "ms": "毫秒", "published": "已发布",
    "verified": "已核验", "classify": "分类", "option": "选项",
}

FILLER = {"m2", "m3", "v1", "ts", "rs", "js", "util", "utils", "helper", "impl"}

WHO = {
    "admin": "要给角色、技能、工具这些资源做增删改查的人",
    "agent": "要跑 Agent 循环的人",
    "app-data": "要把 App 自己的业务数据交给 SDK 存的人",
    "artifact": "要把工作产物登记起来的人",
    "character": "要定义或选用角色的人",
    "checkpoint": "要在改文件前后打检查点的人",
    "composition": "正在创建 Runtime 的 App",
    "context-source": "要把本地文件或网页资料接进上下文的人",
    "data-source": "要把数据库查询接到 SDK 的人",
    "delivery": "要让同一个 App 里两个会话传话的人",
    "function": "要跑输入输出都定好的 Function 的 App",
    "headless": "没有窗口也要把 Runtime 跑在后台的人",
    "hooks": "要在固定时机插入自己逻辑的人",
    "host": "SDK 里负责跟电脑上 Host 说话的那一层",
    "kernel": "任何模块都要用身份、错误、时间、摘要的人",
    "mcp": "要接 MCP 服务器当工具的人",
    "memory": "要写入或召回长期记忆的人",
    "model": "要注册模型、保存凭证或发起一次模型调用的人",
    "observability": "要记审计或对外报稳定错误的人",
    "plugin": "要安装或启用插件包的人",
    "policy": "要判断这次动作允不允许、要不要问人的人",
    "scenario-pack": "要按场景一次装好默认组合的 App",
    "session": "要开会话、记一次操作或存大结果的人",
    "skill": "要登记或调用 Skill 的人",
    "storage": "JS 这边要按合同读写原子存储的人",
    "subagent": "主 Agent 要派一个权限更窄的子 Agent 的人",
    "taskboard": "要把任务拆成有依赖看板的人",
    "testing": "写测试、需要假 Host 或假时钟的人",
    "tool": "要注册或执行工具的人",
    "ui-control": "Agent 要操作浏览器或桌面的人",
    "adeptify-compat": "把旧 Adeptify App 迁过来的人",
    "host-contract": "Host 和存储必须认同一份协议的人",
    "host-tauri": "桌面壳里真正碰操作系统的 Host",
    "prologue-storage": "Host 要把数据安全写进本地库的人",
}

LAYER_LINE = {
    "Public facade": "App 只通过这扇门进来，不翻内部文件。",
    "Domain": "这里只放规则，不发网、不读写磁盘、不直接问时钟。",
    "Application": "这里把校验、端口和回执串成一次用例。",
    "Port": "这里只规定外部必须提供什么，不写死 Tauri 或 SQLite。",
    "Adapter/Host": "这里对接真实外部系统，密钥和路径不回到 App。",
    "composition": "这里只装配，自己不当这份数据的写手。",
    "testing": "这是测试替身，不能拿来证明真电脑安全已经有了。",
}

FILE_OVERLAY: dict[str, tuple[str, str, list[str]]] = {}
SYMBOL_OVERLAY: dict[tuple[str, str], str] = {}

REQ_RULES: list[tuple[str, list[str]]] = [
    (r"composition/create-runtime", ["R-01", "R-06"]),
    (r"composition/m2-runtime", ["R-01", "KIT-01"]),
    (r"composition/m3-runtime", ["R-01", "A-01"]),
    (r"capability-presets", ["R-10", "KIT-01"]),
    (r"capability-truth", ["KIT-01"]),
    (r"capability-requirements", ["R-02"]),
    (r"standard-preset", ["R-10", "R-11"]),
    (r"strategy-registry", ["R-10"]),
    (r"strategy-resolution-port", ["R-10"]),
    (r"strategy-resolution", ["R-10"]),
    (r"strategy-core-gate", ["R-10"]),
    (r"runtime-lifecycle", ["R-01"]),
    (r"runtime-contract", ["R-01"]),
    (r"item04-result-resource", ["S-06"]),
    (r"item04-session|item04_session", ["S-01"]),
    (r"/openai", ["M-01"]),
    (r"/anthropic", ["M-01"]),
    (r"credential", ["M-03", "M-04"]),
    (r"model-catalog|model-admin|bind-purpose|model-resolution", ["M-02"]),
    (r"m2-model-call|model-call|call-model", ["M-05"]),
    (r"usage|cost", ["M-06"]),
    (r"structured", ["M-08"]),
    (r"multipart", ["M-07"]),
    (r"provider-adapter", ["M-01"]),
    (r"tauri-model-network|model_network|model-network", ["M-05", "H-08"]),
    (r"function-p0|function/public", ["F-02"]),
    (r"prompt-builder", ["F-02"]),
    (r"product-function", ["F-02"]),
    (r"contract-admin|contract-schema|compiled-schema", ["F-01"]),
    (r"validator", ["F-03"]),
    (r"m2-function-source", ["F-02"]),
    (r"provider-wire-request", ["F-02"]),
    (r"function/core/application/prepare", ["F-02"]),
    (r"function/core/application/m2-function", ["F-02"]),
    (r"session-p0|session/public/session", ["S-01"]),
    (r"session-directory", ["S-01"]),
    (r"create-session|session-source|m2-session", ["S-01"]),
    (r"purge", ["S-03"]),
    (r"operation", ["S-04"]),
    (r"result-resource", ["S-06"]),
    (r"/event", ["S-08"]),
    (r"replay", ["S-05"]),
    (r"recovery-status|session-recover", ["S-04"]),
    (r"encrypted|ephemeral", ["S-02"]),
    (r"/clock\.(ts|rs)$|/clock\.ts", ["R-02"]),
    (r"handshake", ["R-02"]),
    (r"secure-content|secure_content|secure-content", ["R-04"]),
    (r"atomic|sqlite|storage\.rs|atomic-store|journal-store", ["R-03"]),
    (r"file_write|file-write|patch_", ["H-03"]),
    (r"/files\.(ts|rs)$|file-read|file_read", ["H-02"]),
    (r"authorized-root|authorized_root|root_guard|root-guard", ["H-01"]),
    (r"execute_program|execute-program|cancel_program", ["H-04", "H-05"]),
    (r"sandbox", ["H-07", "P-02"]),
    (r"policy.receipt|policy_receipt|policy-receipt", ["P-01"]),
    (r"dispatch.fence|dispatch_fence|dispatch-fence", ["A-12"]),
    (r"authorization.grant|authorization_grant", ["A-12"]),
    (r"permission.snapshot|permission_snapshot", ["A-17"]),
    (r"memory-host|mock-|fault-host|virtual-clock|/testing/", ["R-07"]),
    (r"adeptify-compat", ["MIG-01", "MIG-02"]),
    (r"host-contract", ["R-02"]),
    (r"host/contract\.ts", ["R-02", "R-03", "R-04"]),
    (r"host/tauri\.ts|host/tauri/adapter", ["R-02"]),
    (r"host/errors", ["R-05"]),
    (r"host/manifest", ["R-02"]),
    (r"kernel/identity", ["R-01"]),
    (r"kernel/runtime-error", ["R-05", "O-02"]),
    (r"kernel/clock", ["R-02"]),
    (r"kernel/store", ["R-03"]),
    (r"app-data", ["APP-01", "APP-02"]),
    (r"character", ["C-01"]),
    (r"/memory/", ["MEM-01"]),
    (r"/skill/", ["SK-01"]),
    (r"/tool/", ["T-01"]),
    (r"/mcp/", ["MCP-01"]),
    (r"/artifact/", ["AR-01"]),
    (r"/hooks/", ["HK-01"]),
    (r"/checkpoint/", ["CP-01"]),
    (r"/plugin/", ["PL-01"]),
    (r"/delivery/", ["DLV-01"]),
    (r"/data-source/", ["DS-01"]),
    (r"/ui-control/", ["H-13"]),
    (r"/taskboard/", ["A-04"]),
    (r"/subagent/", ["A-18"]),
    (r"agent/.*start", ["A-02"]),
    (r"agent/.*continue", ["A-02"]),
    (r"agent/.*steer", ["A-02b"]),
    (r"agent/.*pending", ["A-10"]),
    (r"agent/.*effect", ["A-13"]),
    (r"agent/.*budget", ["A-23"]),
    (r"agent/.*context-pack|compaction", ["A-14", "A-25"]),
    (r"agent/.*loop|agent/.*turn", ["A-01"]),
    (r"/policy/", ["P-01"]),
    (r"admin/core/application/delete", ["ADM-01"]),
    (r"admin/core/application/freeze", ["ADM-01"]),
    (r"admin/core/application/mutation", ["ADM-01"]),
    (r"admin/core/application/queries", ["ADM-01"]),
    (r"admin/core/application/attachment", ["ADM-01"]),
    (r"/observability/", ["O-01"]),
    (r"/headless/", ["R-08"]),
    (r"scenario-pack", ["SCEN-01"]),
    (r"context-source", ["SRC-01"]),
    (r"package-info", ["O-03"]),
]


def load_allowed_ids() -> set[str]:
    text = REQ.read_text(encoding="utf-8")
    section = re.search(r"^## 5\..*?\n([\s\S]*?)(?=^## 6\.)", text, re.M)
    if not section:
        raise SystemExit("missing §5")
    ids = set(re.findall(r"^\| ([A-Z]+-\d+[a-z]?) \|", section.group(1), re.M))
    if "R-01" not in ids:
        raise SystemExit("R-01 missing")
    return ids


def split_ident(name: str) -> list[str]:
    name = re.sub(r"(?i)(?:m2|m3|v1)", "", name)
    name = name.replace("-", "_").replace(".", "_")
    parts = re.findall(r"[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|[0-9]+", name)
    out: list[str] = []
    for part in parts:
        for bit in part.split("_"):
            if bit and not bit.isdigit() and bit.lower() not in FILLER:
                out.append(bit)
    return out


def zh_token(token: str) -> str:
    low = token.lower()
    if low in FILLER:
        return ""
    if low in ZH:
        return ZH[low]
    if token in {"OpenAI", "Anthropic", "Tauri", "SQLite", "Runtime", "Host", "App", "SDK", "MCP", "JSON", "HTTP"}:
        return token
    return ""


def zh_phrase(tokens: list[str]) -> str:
    bits = [zh_token(t) for t in tokens]
    bits = [b for b in bits if b]
    out = ""
    for bit in bits:
        if out and out[-1].isascii() and bit[0].isascii():
            out += " "
        out += bit
    return out


def module_of(rel: str) -> str:
    if rel.startswith("packages/sdk/src/"):
        top = rel[len("packages/sdk/src/") :].split("/", 1)[0]
        return top.replace("-p0.ts", "").replace(".ts", "") if top.endswith(".ts") else top
    if "adeptify-compat" in rel:
        return "adeptify-compat"
    if "prologue-host-contract" in rel:
        return "host-contract"
    if "prologue-host-tauri" in rel:
        return "host-tauri"
    if "prologue-storage" in rel:
        return "prologue-storage"
    return "unknown"


def classify_layer(rel: str) -> str:
    if "/testing/" in rel or rel.startswith("packages/sdk/src/testing/") or "/src/testing/" in rel:
        return "testing"
    if "/composition/" in rel:
        return "composition"
    if rel.endswith("-p0.ts") or "/public/" in rel:
        return "Public facade"
    if "/adapters/" in rel or "/host/tauri/" in rel or rel.endswith("/host/tauri.ts"):
        return "Adapter/Host"
    if "crates/prologue-host-tauri/" in rel or "crates/prologue-storage/" in rel:
        return "Adapter/Host"
    if "crates/prologue-host-contract/" in rel:
        return "Port"
    if rel.endswith("/host/contract.ts") or "/ports/" in rel or "/core/ports/" in rel:
        return "Port"
    if "/core/domain/" in rel or "/domain/" in rel:
        return "Domain"
    if "/core/application/" in rel:
        return "Application"
    if "/extensions/" in rel:
        return "Application"
    if "/src/kernel/" in rel:
        name = Path(rel).name
        if name in {"store.ts", "clock.ts"}:
            return "Port"
        if name == "lifecycle-scheduler.ts":
            return "Application"
        return "Domain"
    if "/src/host/" in rel:
        name = Path(rel).name
        if name in {"contract.ts", "physical-capability.ts", "recovery-inspection.ts", "secure-content.ts"}:
            return "Port"
        if name == "manifest.ts":
            return "Application"
        if name == "errors.ts":
            return "Domain"
        return "Adapter/Host"
    if "/src/storage/" in rel:
        return "Adapter/Host"
    if rel.endswith("package-info.ts") or rel.endswith("host-tauri-value.ts"):
        return "Public facade"
    if "/core/" in rel:
        return "Application"
    return "Application"


STEM_REQ = {
    "dispatch_fence": ["A-12"],
    "clock": ["R-02"],
    "handshake": ["R-02"],
    "command": ["R-02"],
    "file_write": ["H-03"],
    "files": ["H-02"],
    "file_mutation_queue": ["T-05b"],
    "sandbox": ["H-07", "P-02"],
    "model_network": ["M-05", "H-08"],
    "model_network_dispatch": ["M-05"],
    "network_address": ["H-08"],
    "secure_content": ["R-04"],
    "storage": ["R-03"],
    "sqlite": ["R-03"],
    "atomic": ["R-03"],
    "atomic_batch": ["R-03"],
    "journal": ["R-03"],
    "lease": ["R-03"],
    "transaction": ["R-03"],
    "schema": ["REL-01"],
    "authorization_grant": ["A-12"],
    "policy_receipt": ["P-01"],
    "authorized_root": ["H-01"],
    "root_guard": ["H-01"],
    "permission_snapshot_relation": ["A-17"],
    "permission_relation": ["A-17"],
    "checkpoint": ["CP-01"],
    "checkpoint_capture": ["CP-01"],
    "item04_session": ["S-01"],
    "item04_result_resource": ["S-06"],
    "item04": ["S-06"],
    "resource_key_authority": ["R-04"],
    "resource_content_authority": ["S-06"],
    "resource_crypto": ["R-04"],
    "resource_reference": ["S-06"],
    "route_profile": ["M-05"],
    "planted_resolver": ["R-07"],
    "secret_scan": ["O-07"],
    "staged_patch": ["H-03"],
    "openai": ["M-01"],
    "anthropic": ["M-01"],
    "openai_compatible": ["M-01", "M-09"],
    "openai_chat_completions_core": ["M-01"],
    "create_runtime": ["R-01", "R-06"],
    "m2_runtime": ["R-01", "KIT-01"],
    "m3_runtime": ["R-01", "A-01"],
}

PATH_REQ = [
    ("/model/adapters/credential", ["M-03", "M-04"]),
    ("/model/adapters/tauri-model-network", ["M-05", "H-08"]),
    ("/model/adapters/usage", ["M-06"]),
    ("/model/adapters/provider", ["M-01"]),
    ("/model/core/", ["M-02"]),
    ("/function/", ["F-02"]),
    ("/session/", ["S-01"]),
    ("/composition/", ["R-01"]),
    ("/host/", ["R-02"]),
    ("/testing/", ["R-07"]),
    ("/app-data/", ["APP-01"]),
    ("/character/", ["C-01"]),
    ("/memory/", ["MEM-01"]),
    ("/skill/", ["SK-01"]),
    ("/tool/", ["T-01"]),
    ("/mcp/", ["MCP-01"]),
    ("/artifact/", ["AR-01"]),
    ("/hooks/", ["HK-01"]),
    ("/checkpoint/", ["CP-01"]),
    ("/plugin/", ["PL-01"]),
    ("/delivery/", ["DLV-01"]),
    ("/data-source/", ["DS-01"]),
    ("/ui-control/", ["H-13"]),
    ("/taskboard/", ["A-04"]),
    ("/subagent/", ["A-18"]),
    ("/agent/", ["A-01"]),
    ("/policy/", ["P-01"]),
    ("/admin/", ["ADM-01"]),
    ("/observability/", ["O-01"]),
    ("/headless/", ["R-08"]),
    ("/scenario-pack/", ["SCEN-01"]),
    ("/context-source/", ["SRC-01"]),
    ("/kernel/", ["R-01"]),
    ("adeptify-compat", ["MIG-01", "MIG-02"]),
    ("prologue-host-contract", ["R-02"]),
]


def reqs_for(rel: str, allowed: set[str]) -> list[str]:
    if rel in FILE_OVERLAY:
        return [i for i in FILE_OVERLAY[rel][2] if i in allowed]
    stem = Path(rel).stem.lower().replace("-", "_")
    if stem in STEM_REQ:
        return [i for i in STEM_REQ[stem] if i in allowed]
    if stem.startswith("patch_"):
        return [i for i in ["H-03"] if i in allowed]
    if stem == "lib":
        if "host-contract" in rel:
            return [i for i in ["R-02"] if i in allowed]
        if "host-tauri" in rel:
            return [i for i in ["R-02"] if i in allowed]
        if "prologue-storage" in rel:
            return [i for i in ["R-03", "R-04"] if i in allowed]
    for needle, ids in PATH_REQ:
        if needle in rel:
            return [i for i in ids if i in allowed][:3]
    return []


def seed_overlays() -> None:
    FILE_OVERLAY.update({
        "packages/sdk/src/composition/create-runtime.ts": (
            "App 创建 Runtime 时走这里：先核对 App 是谁，再跟 Host 握手，打开这份 App 自己的数据空间，然后把模块装上。装完之前不调模型、不跑工具。",
            "composition",
            ["R-01", "R-06"],
        ),
        "packages/sdk/src/composition/m2-runtime.ts": (
            "创建 Runtime 时把模型、会话、Function、AppData 接到同一份实例上。文件名带着里程碑编号，实际是装配，不是单独模块。现在还调不通真实模型。",
            "composition",
            ["R-01", "KIT-01"],
        ),
        "packages/sdk/src/composition/m3-runtime.ts": (
            "创建 Runtime 时把 Agent 相关模块接上去。文件名是里程碑残留，实际只做装配。",
            "composition",
            ["R-01", "A-01"],
        ),
        "packages/sdk/src/composition/runtime-contract.ts": (
            "写明 Runtime 对外长什么样：有哪些门面、现在是否就绪、怎么关机。App 和装配层都按这份合同说话。",
            "composition",
            ["R-01"],
        ),
        "packages/sdk/src/composition/capability-presets.ts": (
            "规定 Runtime 能装哪些模块、默认套餐叫什么。没装上的模块必须对外说不可用。",
            "composition",
            ["R-10", "KIT-01"],
        ),
        "packages/sdk/src/composition/capability-requirements.ts": (
            "某个模块要跑起来，Host 必须先具备哪些能力。缺了就失败，不偷偷降级。",
            "composition",
            ["R-02"],
        ),
        "packages/sdk/src/composition/capability-truth.ts": (
            "装配完成后，对外老实报告哪些能力真的可用。App 拿这份回执决定能不能点下一步。",
            "composition",
            ["KIT-01"],
        ),
        "packages/sdk/src/composition/standard-preset.ts": (
            "零配置时用的默认策略槽。不让每个 App 从零点菜，但安全边界不能被这套预设关掉。",
            "composition",
            ["R-10", "R-11"],
        ),
        "packages/sdk/src/composition/strategy-registry.ts": (
            "登记可替换的策略实现。策略只能换执行方式，不能换安全边界和状态机。",
            "composition",
            ["R-10"],
        ),
        "packages/sdk/src/composition/strategy-resolution.ts": (
            "启动时选定用哪套策略，并把版本和指纹冻住，之后不能偷偷换。",
            "composition",
            ["R-10"],
        ),
        "packages/sdk/src/composition/strategy-resolution-port.ts": (
            "策略解析口的合同。装配层按这个口问现在用哪套策略，不直接翻内部表。",
            "Port",
            ["R-10"],
        ),
        "packages/sdk/src/composition/strategy-core-gate.ts": (
            "卡住不能当策略替换的硬核：Effect、Policy、Host、单写 owner。想换这些直接失败。",
            "composition",
            ["R-10"],
        ),
        "packages/sdk/src/composition/strategy-core-gate-input.ts": (
            "给硬核门准备输入形状，避免门还没判就开始干活。",
            "composition",
            ["R-10"],
        ),
        "packages/sdk/src/composition/strategy-core-gate-conformance.ts": (
            "检查一份策略实现有没有漏报合同字段。漏了就不能当合法策略装上。",
            "composition",
            ["R-10"],
        ),
        "packages/sdk/src/composition/core/runtime-lifecycle.ts": (
            "Runtime 从创建、就绪到关闭。关机时把没写完的事情说清楚，不假装已经收干净。",
            "Application",
            ["R-01"],
        ),
        "packages/sdk/src/composition/item04-result-resource-application.ts": (
            "装配时把会话那侧存大结果的能力交给模型或 Agent 用。composition 自己不当写手，只做交接。",
            "composition",
            ["S-06"],
        ),
        "packages/sdk/src/composition/item04-result-resource-store.ts": (
            "大结果存储在装配层的接缝。真正怎么分块、过期，仍归会话模块。",
            "composition",
            ["S-06"],
        ),
        "packages/sdk/src/model/adapters/anthropic.ts": (
            "要调 Claude 这类模型时，用它把内部统一请求翻成 Anthropic 消息格式，再把流式回复收成 SDK 内部事件。API key 不进这个文件。",
            "Adapter/Host",
            ["M-01"],
        ),
        "packages/sdk/src/model/adapters/openai.ts": (
            "要调 OpenAI 官方对话接口时，用它把内部请求翻成 Chat Completions 线路，再把流式帧收成统一事件。密钥留在 Host。",
            "Adapter/Host",
            ["M-01"],
        ),
        "packages/sdk/src/model/adapters/openai-compatible.ts": (
            "要调本地或任意 OpenAI 兼容口时，用它走同一套内部合同，但按兼容口的差异收结果。默认不静默换供应商。",
            "Adapter/Host",
            ["M-01", "M-09"],
        ),
        "packages/sdk/src/model/adapters/openai-chat-completions-core.ts": (
            "OpenAI 对话补全的共用翻译核。官方口和兼容口都用它，避免两套请求拼法。",
            "Adapter/Host",
            ["M-01"],
        ),
        "packages/sdk/src/function/adapters/m2-function-source.ts": (
            "创建 Runtime 之后，App 跑 Product Function 时走这里接到真正的 Function 核心。它是装配入口，不是另一套执行器。",
            "Adapter/Host",
            ["F-02"],
        ),
        "packages/sdk/src/function/adapters/provider-wire-request-validation.ts": (
            "Function 把提示词交给模型前，用它检查即将发出的线路请求合不合法。不合法就停，避免带错请求出门。",
            "Adapter/Host",
            ["F-02"],
        ),
        "packages/sdk/src/function/adapters/contract-admin-repository.ts": (
            "Function 的输入输出合同要存起来时，用它按管理面规则读写合同记录。App 不直接碰存储。",
            "Adapter/Host",
            ["F-01"],
        ),
        "packages/sdk/src/function/adapters/product-function-admin-repository.ts": (
            "Product Function 定义要登记、更新、查询时，用它把记录写进管理存储。",
            "Adapter/Host",
            ["F-02"],
        ),
        "packages/sdk/src/function/adapters/prompt-builder-admin-registry.ts": (
            "App 提供的提示词拼装器要挂到 Runtime 上时，用它登记并在跑 Function 时找回。拼装器代码仍归 App。",
            "Adapter/Host",
            ["F-02"],
        ),
        "packages/sdk/src/function/adapters/validator-admin-registry.ts": (
            "App 提供的结果校验器要挂上时，用它登记。跑 Function 结束时按这份校验器检查输出。",
            "Adapter/Host",
            ["F-03"],
        ),
        "packages/sdk/src/admin/core/application/delete-service.ts": (
            "管理面要删掉一条已登记资源时，走这里：核对精确引用和版本，写下墓碑，不装成从没存在过。",
            "Application",
            ["ADM-01"],
        ),
        "packages/sdk/src/host/contract.ts": (
            "JS 跟 Host 之间的合同：能握手、能存、能读钟、能管加密体。没有这份合同，SDK 不许直接碰操作系统。",
            "Port",
            ["R-02", "R-03", "R-04"],
        ),
        "packages/sdk/src/host/tauri.ts": (
            "桌面壳里用它创建 Tauri Host。密钥仍留在原生侧，JS 只拿不透明引用。",
            "Adapter/Host",
            ["R-02"],
        ),
        "packages/sdk/src/testing/memory-host.ts": (
            "测试用内存 Host 走状态机。不能拿它当钥匙串或真沙箱已经存在的证据。",
            "testing",
            ["R-07"],
        ),
        "packages/adeptify-compat/src/domain/surface-inventory.ts": (
            "迁旧 Adeptify App 时，用它数清旧 SDK 对外到底有哪些符号、有没有漏迁。新产品不该当 API 依赖它。",
            "Domain",
            ["MIG-01", "MIG-02"],
        ),
        "packages/adeptify-compat/src/domain/target-contract-set.ts": (
            "把旧符号对到 Prologue 现在的合同集合。对不上就明确说未覆盖，不准当成已经迁完。",
            "Domain",
            ["MIG-01", "MIG-02"],
        ),
        "crates/prologue-host-contract/src/lib.rs": (
            "Host 协议的闭集：命令名、握手、版本。Tauri 插件和存储都认这一份。这里没有操作系统代码。",
            "Port",
            ["R-02"],
        ),
        "crates/prologue-host-tauri/src/clock.rs": (
            "桌面上的 Host 用它读墙上时间和从进程启动算起的单调时间，并给这次取样一个指纹。租约和超时只能用单调时间。",
            "Adapter/Host",
            ["R-02"],
        ),
        "crates/prologue-host-tauri/src/handshake.rs": (
            "App 创建 Runtime 时，Host 用它完成协议握手并报自己有哪些能力。缺能力就失败。",
            "Adapter/Host",
            ["R-02"],
        ),
        "crates/prologue-host-tauri/src/lib.rs": (
            "Tauri 插件入口。把握手、存储、文件、命令这些原生能力登记成 Host 命令给 JS 调。",
            "Adapter/Host",
            ["R-02"],
        ),
        "crates/prologue-storage/src/sqlite.rs": (
            "Host 把原子存储落到 SQLite。App 看不到 SQL，也看不到数据库路径。",
            "Adapter/Host",
            ["R-03"],
        ),
        "crates/prologue-storage/src/lib.rs": (
            "本地库的入口。把原子提交、加密正文、会话大结果这些存储能力收口给 Host 用。",
            "Adapter/Host",
            ["R-03", "R-04"],
        ),
        "packages/sdk/src/app-data/adapters/atomic-m2-app-data-recovery-tracker.ts": (
            "AppData 写入中途崩溃时，用它记住哪些记录还没对上账，重启后接着查，不把不确定的写成成功。",
            "Adapter/Host",
            ["APP-05", "REL-01"],
        ),
        "packages/sdk/src/app-data/adapters/m2-app-data-recovery-tracker-port.ts": (
            "AppData 恢复跟踪的合同。编排层按这个口问哪些记录还悬着，不直接翻内部表。",
            "Port",
            ["APP-05"],
        ),
        "packages/sdk/src/agent/core/domain/execution-mode.ts": (
            "要跑 Agent 的人用它区分这次是只规划、真执行、只问还是诊断。选错模式就不能偷偷去改文件。",
            "Domain",
            ["A-08", "A-09"],
        ),
        "packages/sdk/src/taskboard/core/domain/execution-mode.ts": (
            "看板规划时用它标明这个节点是计划还是可写执行。计划节点不能当成已经获准改世界。",
            "Domain",
            ["A-08"],
        ),
        "packages/sdk/src/model/adapters/credential-admin-registration.ts": (
            "保存模型凭证时，把凭证登记接到管理存储。JS 只能拿不透明引用，读不到密钥。",
            "Adapter/Host",
            ["M-03", "M-04"],
        ),
        "packages/sdk/src/session/adapters/m2-session-recovery.ts": (
            "进程重启后，查看会话能不能恢复、还是必须对账。不把不确定的写成成功。",
            "Adapter/Host",
            ["S-04"],
        ),
    })
    SYMBOL_OVERLAY.update({
        ("packages/sdk/src/composition/create-runtime.ts", "createRuntime"): (
            "App 调用它创建 Runtime：核对身份、跟 Host 握手、装上模块。创建完成前不调模型、不跑工具。"
        ),
        ("packages/sdk/src/composition/create-runtime.ts", "createRuntimeFactory"): (
            "装配层用它先注入校验、握手、生命周期这些依赖，再交出 App 真正调用的 createRuntime 入口。App 不直接调这个工厂。"
        ),
    })


def verb_and_object(tokens: list[str], rel: str, module: str) -> tuple[str, str]:
    cleaned = [t for t in tokens if t.lower() not in FILLER]
    if not cleaned:
        return "收口", "本目录已经公开的能力"
    t0 = cleaned[0].lower()
    verbs = {
        "create": "创建", "decode": "解开并检查", "encode": "写成标准格式", "validate": "校验",
        "assert": "拦住不合法输入", "compile": "编译成封闭输入", "persist": "把结果存下来",
        "inspect": "查看", "get": "读取", "list": "列出", "query": "查询", "prepare": "先准备",
        "execute": "真正执行", "run": "跑", "dispatch": "派出", "settle": "收口成最终结果",
        "reconcile": "对账", "recover": "恢复", "revoke": "收回", "cancel": "取消",
        "delete": "删掉", "purge": "清除", "bind": "绑定", "attach": "挂上", "register": "登记",
        "project": "投影成安全摘要", "freeze": "冻结", "issue": "签发", "authorize": "授权",
        "apply": "应用", "observe": "观察", "activate": "激活", "consume": "消费",
        "start": "启动", "continue": "继续", "control": "控制", "spawn": "拉起",
        "wait": "等待", "notify": "通知", "migrate": "迁移", "export": "导出", "import": "导入",
        "scan": "扫描", "handshake": "完成握手", "clock": "取样时钟",
        "anthropic": "对接", "openai": "对接",
    }
    rest = cleaned[1:]
    obj = zh_phrase(rest) if rest else ""
    if t0 in {"anthropic", "openai"}:
        return "对接", f"{ZH.get(t0, cleaned[0])} 的官方模型接口"
    if t0 in verbs:
        if not obj:
            if t0 == "delete" and module == "admin":
                obj = "已经登记的资源"
            elif t0 == "clock":
                obj = "墙上时间和单调时间"
            elif t0 == "index":
                return "汇总导出", "本目录已经公开的能力"
            else:
                obj = "这件事"
        if cleaned[-1].lower() in {"service", "port", "adapter", "registry", "source"} and len(cleaned) > 1:
            obj = zh_phrase(cleaned[1:-1]) or obj
            if cleaned[-1].lower() == "source":
                return verbs[t0] if t0 in verbs else "接上", f"{obj}并接到 Runtime"
        return verbs[t0], obj
    if "/adapters/" in rel:
        return "对接", zh_phrase(cleaned) or "外部系统"
    if Path(rel).stem == "index":
        return "汇总导出", "本目录已经公开的能力"
    phrase = zh_phrase(cleaned)
    if phrase:
        return "处理", phrase
    return "处理", "这件事"


WHEN = {
    "admin": "要给角色、技能、工具做增删改查时",
    "agent": "要跑 Agent 循环时",
    "app-data": "App 要存自己的业务数据时",
    "artifact": "要把工作产物登记起来时",
    "character": "要定义或选用角色时",
    "checkpoint": "改文件前要打检查点时",
    "composition": "App 正在创建 Runtime 时",
    "context-source": "要把本地文件或网页资料接进上下文时",
    "data-source": "要把数据库查询接到 SDK 时",
    "delivery": "同一个 App 里两个会话要传话时",
    "function": "App 要跑输入输出都定好的 Function 时",
    "headless": "没有窗口也要把 Runtime 跑在后台时",
    "hooks": "要在固定时机插入自己的逻辑时",
    "host": "SDK 要跟电脑上的 Host 说话时",
    "kernel": "任何模块都要用身份、错误、时间或摘要时",
    "mcp": "要接 MCP 服务器当工具时",
    "memory": "要写入或召回长期记忆时",
    "model": "要注册模型、保存凭证或发起一次模型调用时",
    "observability": "要记审计或对外报稳定错误时",
    "plugin": "要安装或启用插件包时",
    "policy": "要判断这次动作允不允许、要不要问人时",
    "scenario-pack": "要按场景一次装好默认组合时",
    "session": "要开会话、记一次操作或存大结果时",
    "skill": "要登记或调用 Skill 时",
    "storage": "JS 要按合同读写原子存储时",
    "subagent": "主 Agent 要派一个权限更窄的子 Agent 时",
    "taskboard": "要把任务拆成有依赖的看板时",
    "testing": "写测试、需要假 Host 或假时钟时",
    "tool": "要注册或执行工具时",
    "ui-control": "Agent 要操作浏览器或桌面时",
    "adeptify-compat": "把旧 Adeptify App 迁过来时",
    "host-contract": "Host 和存储必须认同一份协议时",
    "host-tauri": "桌面 Host 真正碰操作系统时",
    "prologue-storage": "Host 要把数据安全写进本地库时",
}

CRATE_TALK = {
    "prologue-host-tauri/dispatch_fence": "桌面 Host 在真正发网或跑命令前，先签发并核验派出围栏。没有有效围栏就不能往下执行。",
    "prologue-host-tauri/clock": "桌面 Host 读墙上时间和从启动算起的单调时间，并给这次取样一个指纹。租约和超时只用单调时间。",
    "prologue-host-tauri/command": "桌面 Host 接收 JS 发来的命令，核对是不是闭集里的那一条、有没有权限，再交给真正干活的模块。",
    "prologue-host-tauri/handshake": "App 创建 Runtime 时，Host 完成协议握手并报自己有哪些能力。缺能力就失败。",
    "prologue-host-tauri/lib": "Tauri 插件入口。把握手、存储、文件、命令这些原生能力登记成 Host 命令给 JS 调。",
    "prologue-host-tauri/file_write": "桌面 Host 按已批准的补丁改文本文件。没有批准就不能写。",
    "prologue-host-tauri/files": "桌面 Host 在授权根里列目录、搜正文、按指纹读文本。路径不进 WebView。",
    "prologue-host-tauri/file_mutation_queue": "桌面 Host 把改文件的请求排成队，避免两笔写入互相覆盖。",
    "prologue-host-tauri/sandbox": "桌面 Host 落实沙箱档位：只读、工作区可写、或危险全开。SDK 软开关不能冒充这一层。",
    "prologue-host-tauri/model_network": "桌面 Host 准备并执行模型供应商网络请求。默认拒绝外网，放行才写。",
    "prologue-host-tauri/network_address": "桌面 Host 核对这些要连的地址合不合法，阻止随便打到内网。",
    "prologue-host-tauri/secure_content": "桌面 Host 把敏感正文加密写入，JS 只拿不透明引用。",
    "prologue-host-tauri/storage": "桌面 Host 把原子存储请求交给本地库，不把 SQL 暴露给 JS。",
    "prologue-host-tauri/authorization_grant": "桌面 Host 签发、查看、收回一次副作用授权。过期或对不上就作废。",
    "prologue-host-tauri/policy_receipt": "桌面 Host 签发策略回执，证明这次动作已经过沙箱和审批求交。",
    "prologue-host-tauri/authorized_root": "桌面 Host 管本机授权根：选目录、收回授权。路径不进 WebView。",
    "prologue-host-tauri/root_guard": "桌面 Host 每次碰文件前确认仍在授权根里，越界就停。",
    "prologue-host-tauri/checkpoint": "桌面 Host 在改文件前打检查点，出问题可以回到那一版工作区。",
    "prologue-host-tauri/checkpoint_capture": "桌面 Host 把这一批文件快照采下来，绑到这次检查点上。",
    "prologue-host-tauri/item04_session": "桌面 Host 持久化会话记录，给 JS 按精确引用读写。",
    "prologue-host-tauri/item04_result_resource": "桌面 Host 把大结果分块写入、发布、再按块读回。未发布的块不可读。",
    "prologue-host-tauri/permission_snapshot_relation": "桌面 Host 记下这条权限快照和谁有关，后面按这份关系核验。",
    "prologue-host-tauri/planted_resolver": "测试里预埋域名解析，用来证明发网前的检查，不是生产 DNS。",
    "prologue-host-tauri/resource_key_authority": "桌面 Host 掌管加密资源的钥匙，JS 碰不到原始密钥。",
    "prologue-host-tauri/route_profile": "桌面 Host 记下这次模型网络要走的路由档案，后面按这份档案发。",
    "prologue-host-tauri/secret_scan": "桌面 Host 在写文件前扫有没有密钥模样的内容，扫到就拦住或告警。",
    "prologue-host-tauri/staged_patch": "桌面 Host 把还没提交的文件补丁暂存起来，确认后才落盘。",
    "prologue-host-contract/lib": "Host 协议的闭集：命令名、握手、版本。Tauri 插件和存储都认这一份。这里没有操作系统代码。",
    "prologue-storage/lib": "本地库入口。把原子提交、加密正文、会话大结果收口给 Host 用。",
    "prologue-storage/sqlite": "Host 把原子存储落到 SQLite。App 看不到 SQL，也看不到数据库路径。",
    "prologue-storage/atomic": "本地库按版本号比较后再提交。冲突就失败，不准最后写入者获胜。",
    "prologue-storage/atomic_batch": "本地库一次提交多条改动，要么全成要么全不成。",
    "prologue-storage/journal": "本地库追加不可改的流水，给会话事件当唯一顺序。",
    "prologue-storage/lease": "本地库签发、续期、释放租约，过期就不能再写。",
    "prologue-storage/secure_content": "本地库把敏感正文加密存放，发布前不可读。",
    "prologue-storage/transaction": "本地库打开一段事务，读快照或立即写入，不把句柄交给 JS。",
    "prologue-storage/schema": "本地库按版本迁表。未知新版本失败，坏记录隔离。",
    "prologue-storage/item04": "本地库给会话模块挂上存储句柄，只开会话这张表，不是随便跑 SQL。",
    "prologue-storage/item04_result_resource": "本地库存大结果的分块和发布索引。未发布的块不可读。",
    "prologue-storage/authorization_grant": "本地库记住一次副作用授权，供 Host 核验。",
    "prologue-storage/file_mutation_queue": "本地库给改文件排队，避免两笔写入乱序。",
    "prologue-storage/model_network_dispatch": "本地库记住这次模型网络派出，避免同一请求被发出两次。",
    "prologue-storage/permission_relation": "本地库记下权限快照和对象的关系。",
    "prologue-storage/resource_content_authority": "本地库决定谁能读已发布的大结果块，孤儿块清掉。",
    "prologue-storage/resource_crypto": "本地库做资源正文的加密和解密，密钥不回 JS。",
    "prologue-storage/resource_reference": "本地库按精确引用找到大结果，找不到就失败。",
}


def crate_key(rel: str) -> str | None:
    if "prologue-host-tauri" in rel:
        return f"prologue-host-tauri/{Path(rel).stem}"
    if "prologue-host-contract" in rel:
        return f"prologue-host-contract/{Path(rel).stem}"
    if "prologue-storage" in rel:
        return f"prologue-storage/{Path(rel).stem}"
    return None


def file_talk(rel: str, layer: str, module: str) -> str:
    if rel in FILE_OVERLAY:
        return FILE_OVERLAY[rel][0]
    ck = crate_key(rel)
    if ck and ck in CRATE_TALK:
        return CRATE_TALK[ck]
    if ck and Path(rel).stem.startswith("patch_"):
        return "桌面 Host 处理还没落盘的文件补丁：预检、占用路径、上锁、封口、再换入。确认前不改用户文件。"
    when = WHEN.get(module, "SDK 内部协作时")
    verb, obj = verb_and_object(split_ident(Path(rel).stem), rel, module)
    constraint = LAYER_LINE[layer]
    if "/core/domain/" in rel or "/domain/" in rel:
        return f"{when}，规则层处理{obj}。{constraint}"
    if "/core/application/" in rel:
        return f"{when}，编排到{verb}{obj}这一步。{constraint}"
    if "/adapters/" in rel:
        return f"{when}，对接外部时{verb}{obj}。{constraint}"
    if "/public/" in rel or rel.endswith("-p0.ts"):
        return f"{when}，从公开入口{verb}{obj}。{constraint}"
    if "/ports/" in rel:
        return f"{when}，端口合同规定如何{verb}{obj}。{constraint}"
    if Path(rel).stem == "index":
        return f"{when}，从本目录出口拿出已经公开的能力。{constraint}"
    return f"{when}，{verb}{obj}。{constraint}"


def symbol_talk(name: str, kind: str, rel: str, module: str) -> str:
    overlay = SYMBOL_OVERLAY.get((rel, name))
    if overlay:
        return overlay
    when = WHEN.get(module, "调用方需要时")
    tokens = split_ident(name)
    if name == "*":
        return f"{when}，从本模块出口拿已经公开的能力，不必翻内部文件。"
    low = [t.lower() for t in tokens]
    tail = low[-1] if low else ""
    head = zh_phrase(tokens[:-1]) if len(tokens) > 1 else (zh_phrase(tokens) or "这件事")
    if low[:1] == ["create"] and tail == "factory":
        mid = zh_phrase(tokens[1:-1]) or "对象"
        return f"{when}，先把依赖备齐，再交出能做出{mid}的入口。"
    if low[:1] == ["create"]:
        mid = zh_phrase(tokens[1:]) or "对象"
        return f"{when}，做出可用的{mid}，按合同装配。"
    tails = {
        "accumulator": f"{when}，把{head}一点点累加，凑齐才能往下用。",
        "state": f"{when}，记住{head}已经走到哪，好把后续接上。",
        "adapter": f"{when}，对接{head}，外部协议差异留在这一层。",
        "port": f"{when}，按它规定{head}必须提供什么，不写死具体 Host。",
        "registry": f"{when}，把{head}登记进去，用的时候再按引用找回。",
        "snapshot": f"{when}，冻住{head}当前这一份，后面按这份对账。",
        "receipt": f"{when}，用回执证明{head}已经发生，只带安全摘要。",
        "error": f"{when}，用稳定码说明{head}失败了，不把路径和密钥带出去。",
        "input": f"{when}，按它核对这些{head}进来的数据，不合法就停。",
        "output": f"{when}，按它读{head}出去的结果。",
        "result": f"{when}，按它读{head}的结果，不把内部结构漏出去。",
        "ref": f"{when}，精确指向这一份{head}，不许改成同名最新。",
        "digest": f"{when}，用{head}的指纹认是不是同一份。",
        "fingerprint": f"{when}，用{head}的指纹认是不是同一份。",
        "schema": f"{when}，按{head}的结构说明检查数据。",
        "command": f"{when}，按{head}发出或接收这一条命令。",
        "event": f"{when}，按{head}这条事件更新或对账，事件里没有密钥。",
        "lease": f"{when}，拿着{head}这份租约才能继续碰资源，过期作废。",
        "fence": f"{when}，先拿到{head}围栏证明这次派出被批准了，才能往下执行。",
        "token": f"{when}，拿{head}令牌用一次，用完作废，读不到密钥。",
        "binding": f"{when}，把{head}绑到这次调用上，后面按这份绑定走。",
        "config": f"{when}，按{head}这份配置来，缺项就失败。",
        "limits": f"{when}，用{head}这些上限拦住过大的输入。",
        "handler": f"{when}，在{head}触发时跑这段逻辑。",
        "callable": f"{when}，真正去调{head}，代码仍归提供方。",
        "source": f"{when}，从{head}这个入口拿到生产实现。",
        "store": f"{when}，按合同读写{head}，看不到 SQL。",
        "clock": f"{when}，读{head}的时间，租约只用单调时间。",
        "service": f"{when}，通过{head}完成这一步管理或编排。",
        "tracker": f"{when}，跟踪{head}哪些还没对上账，重启后接着查。",
        "manifest": f"{when}，按{head}这份清单核对应有的能力。",
        "descriptor": f"{when}，按{head}这份说明书认出实现是哪一个。",
        "intent": f"{when}，按{head}这份意图去准备，还不动真格。",
        "profile": f"{when}，按{head}这份档案收紧或展开能力。",
        "policy": f"{when}，按{head}这些规则判断允不允许。",
        "grant": f"{when}，拿着{head}这份授权才能做副作用，过期作废。",
        "root": f"{when}，只在{head}这个授权根里碰文件。",
        "queue": f"{when}，让{head}排队，避免两笔改动互相覆盖。",
        "patch": f"{when}，按{head}这份补丁改文件，确认前不落盘。",
        "code": f"{when}，用{head}这个稳定码区分失败原因。",
        "kind": f"{when}，用{head}区分这是哪一类。",
        "status": f"{when}，看{head}现在处于哪一步。",
        "value": f"{when}，读{head}这份已经核对过的值。",
        "type": f"{when}，按{head}这个类型对齐数据。",
        "id": f"{when}，用{head}这个身份认出是哪一份。",
        "api": f"{when}，从公开入口调用{head}。",
        "runtime": f"{when}，拿到{head}这份 Runtime 再往下用。",
        "host": f"{when}，跟{head}这台 Host 说话。",
        "error": f"{when}，用稳定码说明{head}失败了。",
    }
    if tail in tails:
        return tails[tail]
    if low[:1] == ["decode"]:
        return f"{when}，解开{head}的原始输入，合法才变成内部值。"
    if low[:1] == ["encode"]:
        return f"{when}，把已经核对过的{head}写成固定格式。"
    if low[:1] in (["validate"], ["assert"]):
        return f"{when}，检查{head}合不合法。不合法就停。"
    if low[:1] == ["prepare"]:
        return f"{when}，先把{head}准备好并冻住输入，这一步还不动真格。"
    if low[:1] in (["execute"], ["run"], ["dispatch"]):
        return f"{when}，真正执行{head}。结果不确定就对账，不自动重放。"
    if low[:1] in (["inspect"], ["get"], ["list"], ["query"], ["read"]):
        return f"{when}，查看{head}的当前状态，不改世界。"
    if low[:1] in (["persist"], ["commit"], ["write"], ["save"]):
        return f"{when}，把{head}按合同存下来。版本冲突要拦住。"
    if low[:1] in (["bind"], ["attach"], ["register"]):
        return f"{when}，把{head}挂到 Runtime 或登记表上。"
    if low[:1] == ["project"]:
        return f"{when}，把{head}收成能看的安全摘要。"
    if low[:1] == ["freeze"]:
        return f"{when}，把{head}钉死，后面不能改成同名最新。"
    if low[:1] in (["cancel"], ["revoke"], ["delete"], ["purge"], ["destroy"]):
        return f"{when}，作废或删除{head}，按规则留下可审计结果。"
    if low[:1] in (["settle"], ["finalize"]):
        return f"{when}，把{head}收成最终结果。"
    if low[:1] in (["recover"], ["reconcile"]):
        return f"{when}，对{head}对账或恢复。没拿到确定结果时先看事实。"
    phrase = zh_phrase(tokens) or "这件事"
    if kind == "enum":
        return f"{when}，只能从{phrase}这组写死的取值里选。"
    if kind == "const":
        return f"{when}，用{phrase}这份固定上限或名字，运行中不能改。"
    if kind == "reexport":
        return f"{when}，从本模块出口拿到{phrase}，不必翻内部文件。"
    if kind == "class":
        return f"{when}，拿着{phrase}这个对象做事。"
    if kind in {"type", "interface"}:
        return f"{when}，按{phrase}对齐这次要用的数据，对不上就失败。"
    return f"{when}，完成{phrase}。"


TS_FN = re.compile(r"^export\s+(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
TS_CLASS = re.compile(r"^export\s+(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
TS_TYPE = re.compile(r"^export\s+type\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
TS_IFACE = re.compile(r"^export\s+interface\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
TS_ENUM = re.compile(r"^export\s+enum\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
TS_CONST = re.compile(r"^export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
TS_BRACE = re.compile(r"^export\s+(?:type\s+)?\{([^}]+)\}", re.M)
TS_STAR = re.compile(r"^export\s+\*\s+from", re.M)
RS_FN = re.compile(r"^pub\s+(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_STRUCT = re.compile(r"^pub\s+struct\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_ENUM = re.compile(r"^pub\s+enum\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_TRAIT = re.compile(r"^pub\s+trait\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_TYPE = re.compile(r"^pub\s+type\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_CONST = re.compile(r"^pub\s+const\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_STATIC = re.compile(r"^pub\s+static\s+([A-Za-z_][A-Za-z0-9_]*)", re.M)
RS_USE = re.compile(r"^pub\s+use\s+[^;]*?([A-Za-z_][A-Za-z0-9_]*);", re.M)


def parse_brace(inner: str) -> list[tuple[str, str]]:
    out = []
    for raw in inner.split(","):
        item = raw.strip().rstrip(",")
        if not item or item == "...":
            continue
        item = re.sub(r"^type\s+", "", item)
        item = re.sub(r"^default\s+", "", item)
        if " as " in item:
            item = item.split(" as ")[-1].strip()
        name = item.split()[-1] if item.split() else ""
        name = name.strip("{} ")
        if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", name):
            out.append((name, "reexport"))
    return out


def extract(path: Path) -> list[tuple[str, str]]:
    text = path.read_text(encoding="utf-8")
    found: list[tuple[str, str]] = []
    if path.suffix == ".ts":
        for rx, kind in (
            (TS_FN, "function"),
            (TS_CLASS, "class"),
            (TS_TYPE, "type"),
            (TS_IFACE, "interface"),
            (TS_ENUM, "enum"),
            (TS_CONST, "const"),
        ):
            found.extend((m.group(1), kind) for m in rx.finditer(text))
        for m in TS_BRACE.finditer(text):
            found.extend(parse_brace(m.group(1)))
        if TS_STAR.search(text) and not found:
            found.append(("*", "reexport"))
    else:
        for rx, kind in (
            (RS_FN, "function"),
            (RS_STRUCT, "class"),
            (RS_ENUM, "enum"),
            (RS_TRAIT, "interface"),
            (RS_TYPE, "type"),
            (RS_CONST, "const"),
            (RS_STATIC, "const"),
        ):
            found.extend((m.group(1), kind) for m in rx.finditer(text))
        found.extend((m.group(1), "reexport") for m in RS_USE.finditer(text))
    seen = set()
    uniq = []
    for item in found:
        if item in seen:
            continue
        seen.add(item)
        uniq.append(item)
    return uniq


def collect() -> list[tuple[str, Path]]:
    seen: dict[str, Path] = {}
    for abs_root, prefix in TREES:
        if not abs_root.exists():
            continue
        for path in sorted(abs_root.rglob("*")):
            if not path.is_file() or path.suffix not in {".ts", ".rs"}:
                continue
            if "node_modules" in path.parts:
                continue
            rel = f"{prefix}/{path.relative_to(abs_root).as_posix()}"
            seen.setdefault(rel, path)
    return sorted(seen.items())


def fmt_req(ids: list[str]) -> str:
    return "、".join(ids) if ids else "未对应"


PACKAGES = [
    ("packages/sdk", "App 要嵌入的那一份 TypeScript SDK。创建 Runtime、调模型、跑 Function、管会话和 App 自己的数据，都从这里进。它规定合同和状态机，但不自己保管密钥、不自己发 HTTP、不自己读写磁盘。"),
    ("packages/adeptify-compat", "给还在从 Adeptify 迁过来的人用的临时包。它数清旧公开符号、对到现在的合同。新产品不该依赖它，迁完要删。"),
    ("crates/prologue-host-contract", "Host 协议说明书。命令叫什么、握手长什么样，JS 和原生都认这一份。这里没有操作系统实现。"),
    ("crates/prologue-host-tauri", "真正跑在电脑上的 Host。握手、钥匙串、文件、命令、沙箱、模型网络，都在这里落地。JS 只能拿不透明引用和回执。"),
    ("crates/prologue-storage", "Host 背后的本地库。原子提交、加密正文、会话大结果都写在这里。App 看不到 SQL，也看不到文件路径。"),
]


def pkg_of(rel: str) -> str:
    if rel.startswith("packages/sdk/"):
        return "packages/sdk"
    if rel.startswith("packages/adeptify-compat/"):
        return "packages/adeptify-compat"
    if "prologue-host-contract" in rel:
        return "crates/prologue-host-contract"
    if "prologue-host-tauri" in rel:
        return "crates/prologue-host-tauri"
    return "crates/prologue-storage"


def main() -> None:
    seed_overlays()
    allowed = load_allowed_ids()
    files = collect()
    lines = [
        "# 现役实现端到端梳理",
        "",
        "这份文档用人话说明：每个生产包、每个生产源文件、每个对外类型或工厂是干什么的，落在哪一层，对上哪条需求。",
        "",
        "对照源只有 `docs/product/requirements.md` 的 §5 ID，以及 `docs/product/architecture.md` 的分层。分层只用：Public facade、Domain、Application、Port、Adapter/Host、composition、testing。对不上需求就写「未对应」，不新造 ID。",
        "",
        "「从头做」不在这里开工。路径按原生产位置写；实现源码已在 Archive。",
        "",
        "## 每个包在干什么",
        "",
    ]
    for name, talk in PACKAGES:
        lines += [f"### `{name}`", "", talk, ""]
    lines += [
        "## 文件和对外符号",
        "",
        "每个文件先说谁用它干什么，再标层和需求。文件下面每条对外符号单独说这个符号帮谁完成哪一步。",
        "",
    ]
    unmapped = 0
    symbols = 0
    current_pkg = None
    for rel, path in files:
        pkg = pkg_of(rel)
        if pkg != current_pkg:
            current_pkg = pkg
            lines += [f"### 包 `{pkg}` 的文件", ""]
        module = module_of(rel)
        if rel in FILE_OVERLAY:
            talk, layer, req_ids = FILE_OVERLAY[rel]
            req_ids = [i for i in req_ids if i in allowed]
        else:
            layer = classify_layer(rel)
            req_ids = reqs_for(rel, allowed)
            talk = file_talk(rel, layer, module)
        if not req_ids:
            unmapped += 1
        req_txt = fmt_req(req_ids)
        lines += [
            f"#### 文件 `{rel}`",
            "",
            f"- 作用：{talk}",
            f"- 架构层：{layer}",
            f"- 需求：{req_txt}",
            "",
        ]
        exported = extract(path)
        if not exported:
            lines += ["这个文件没有对外类型或工厂。它给同目录其它文件用。", ""]
            continue
        used_talks: set[str] = set()
        for name, kind in exported:
            symbols += 1
            st = symbol_talk(name, kind, rel, module)
            if st in used_talks:
                skip_last = {"result", "value", "port", "input", "output", "type", "error", "code", "api", "ref"}
                bits = [b for b in split_ident(name) if b.lower() not in skip_last]
                last = bits[-1] if bits else ""
                last_zh = zh_token(last) if last else ""
                if last_zh:
                    st = f"{st}其中{last_zh}这一截不同。"
                elif re.search(r"V1$", name):
                    st = f"{st}这是带版本号的那一份。"
                n = 2
                base = st
                while st in used_talks:
                    st = f"{base}同文件里第{n}个。"
                    n += 1
            used_talks.add(st)
            lines += [
                f"##### 符号 `{name}`（{kind}）",
                "",
                f"- 作用：{st}",
                f"- 架构层：{layer}",
                f"- 需求：{req_txt}",
                "",
            ]
    lines += [
        "## 统计",
        "",
        f"- 生产源文件：{len(files)}",
        f"- 对外符号：{symbols}",
        f"- 整文件标未对应：{unmapped}",
        "",
    ]
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"wrote {OUT} files={len(files)} symbols={symbols} unmapped={unmapped}")


if __name__ == "__main__":
    main()
