export type PrologueErrorCode =
  | "RUNTIME_OPTIONS_INVALID"
  | "RUNTIME_NOT_READY"
  | "RUNTIME_IDEMPOTENCY_CONFLICT"
  | "RUNTIME_MODULE_UNAVAILABLE"
  | "RUNTIME_HARD_BOUNDARY_LOCKED"
  | "HOST_TRANSPORT_UNAVAILABLE"
  | "HOST_RESPONSE_INVALID"
  | "HOST_PROTOCOL_MISMATCH"
  | "HOST_CAPABILITY_MISSING"
  | "CREDENTIAL_WRITE_FAILED"
  | "CREDENTIAL_USE_TOKEN_SPENT"
  | "CREDENTIAL_USE_TOKEN_EXPIRED"
  | "MODEL_PROTOCOL_UNSUPPORTED"
  | "MODEL_PARAM_UNSUPPORTED"
  | "MODEL_REQUEST_TOO_LARGE"
  | "MODEL_REQUEST_INVALID"
  | "MODEL_RESPONSE_INVALID"
  | "MODEL_TOOL_NOT_DECLARED"
  | "MODEL_PURPOSE_AMBIGUOUS"
  | "MODEL_NOT_FOUND"
  /**
   * 对方拒绝回答，或者它的内容过滤把这一次拦下了。
   *
   * **是失败，不是成功**——当成完成会让调用方以为拿到了答案，而它
   * 手里其实是一段空的。
   */
  | "MODEL_REFUSED"
  /**
   * 回答一直撞输出上限：续写到上界仍没写完，或者还没写出正文就用完了上限。
   *
   * **是失败，不是成功**——半截回答当成完成，人会以为拿到了完整的答案。
   */
  | "MODEL_OUTPUT_TRUNCATED"
  | "MODEL_STRUCTURED_INVALID"
  /** 这份 schema 用了这个构建核不动的关键字。**当场失败**，不是「先跑起来，核不动的那几条就算过」。 */
  | "MODEL_STRUCTURED_UNSUPPORTED"
  | "MODEL_HTTP_ERROR"
  | "MODEL_NETWORK_FAILED"
  | "NETWORK_TARGET_DENIED"
  | "NETWORK_CHANNEL_DENIED"
  | "NETWORK_CREDENTIAL_ORIGIN_MISMATCH"
  | "STORAGE_KEY_INVALID"
  | "STORAGE_CONFLICT"
  | "STORAGE_ENCRYPTION_UNAVAILABLE"
  | "STORAGE_QUOTA_EXCEEDED"
  | "STORAGE_RECONCILE_REQUIRED"
  /** 这个资源被别人占着。**是「等一等」**，不是「不安全」——见 `LEASE_LOST`。 */
  | "LEASE_HELD"
  /** 自己的租约没了。**这一笔已经不安全**：它护着的东西可能已经被别人动过。和 `LEASE_HELD` 要分开处理。 */
  | "LEASE_LOST"
  /** 登记排队等到超时还没轮到。**票已经撤掉**；和 `LEASE_HELD` 一样是「等一等」，只是这次已经等过了。 */
  | "LEASE_WAIT_TIMEOUT"
  | "STORAGE_UNAVAILABLE"
  /** 复用了一个已经停用的版本号。**版本是形状指纹**——顶着旧号发新定义，会让冻住那一版的 Run 指向别的东西，而它完全看不出来。 */
  | "REGISTRY_VERSION_RETIRED"
  /** 这一行比当前构建还新。**不当新行改**：拿旧假设去写一份按新假设存下来的数据，写出来两边都读不对。 */
  | "REGISTRY_SHAPE_AHEAD"
  | "STORAGE_NOT_FOUND"
  | "RUN_NOT_RUNNING"
  /** 这一跑的某个上限到了：轮次、token、费用、墙钟或工具次数。**发出去之前判**，所以到了就是零副作用。 */
  | "AGENT_BUDGET_EXCEEDED"
  /**
   * 一条护栏没能跑完（现在只有超时这一种）。
   *
   * **它到不了调用方手里。** 构造出来是给 `Promise.race` 当拒因，
   * 紧接着就被同一个 `try` 接住，转成 `railFailed: true` 的 `tripped`
   * 事件——App 看到的是那条事件，不是这个码。留着它是因为那句
   * `safeMessage` 会跟着事件走。
   */
  | "GUARDRAIL_FAILED"
  | "AGENT_CONTROL_INVALID"
  /** 要撤回的那条补充，这一跑里没有。 */
  | "AGENT_STEER_NOT_FOUND"
  /**
   * 那条补充已经放进了模型上下文，撤不回来了。
   *
   * 和「没有这一条」分开报：前者该发一条更正，后者多半是 App 拿错了编号。
   */
  | "AGENT_STEER_ALREADY_APPLIED"
  /** 说明点名的输入不是这一跑已读到的：不在这一跑、还没读到、已撤回。**零落账。** */
  | "AGENT_INPUT_NOT_READ"
  /** 说明里的 `app-ref` 目标被拒：这台 Runtime 没接解析器，或 App 不认这个引用。**零落账。** */
  | "AGENT_INPUT_REF_REJECTED"
  | "AGENT_TOOL_NOT_ALLOWED"
  | "AGENT_START_WIDENS_ACCESS"
  | "AGENT_START_INVALID"
  | "AGENT_LEAVE_PLAN_STALE"
  | "AGENT_MODE_UNAVAILABLE"
  | "AGENT_MODE_UNKNOWN"
  | "SESSION_NOT_ACTIVE"
  | "SESSION_METADATA_INVALID"
  /** App 条目不合法：键、体积、条数、或指向的 Run 不是这条会话的。**零写入。** */
  | "SESSION_ENTRY_INVALID"
  /** 交给会话排队的那一句不合法：正文空、键或指向不是一个寻址片段、来源不认识。**零写入。** */
  | "SESSION_INPUT_INVALID"
  /**
   * 那一条不在会话排队里：已经被一跑带走了，或者这条会话没有它。**零写入。**
   *
   * 已撤回的再撤回不报这个——原样成功。
   */
  | "SESSION_INPUT_NOT_QUEUED"
  /** App 直接交来、还排着的已经到上限。一跑结束时留下的不受它挡。**零写入。** */
  | "SESSION_INPUT_QUEUE_FULL"
  /** Queued work of a kind the Runtime keeps for itself (`prologue:`); the App's queue does not take it. */
  | "QUEUE_KIND_RESERVED"
  | "SESSION_OBJECTIVE_INVALID"
  | "SESSION_OBJECTIVE_STALLED"
  | "SESSION_REWIND_TARGET_INVALID"
  | "SESSION_SEARCH_QUERY_INVALID"
  | "SESSION_PURGE_PREVIEW_STALE"
  /**
   * 事件账已经开始提交，但没写成功。
   *
   * **不能当成空历史接着聊**：终态通知和落盘有时序差，提交失败时账上
   * 没有那一轮，装成「没说过」会让下一轮在缺前文的情况下出网。
   */
  | "SESSION_LEDGER_COMMIT_FAILED"
  /**
   * 目录里有这一次 Run，账却读不出来。
   *
   * **不是空对话。** 空是「这条会话还没跑过」；缺账是「跑过但正文没了」，
   * 两者在排查时是两件事。
   */
  | "SESSION_HISTORY_UNAVAILABLE"
  /** 这条会话有一跑停放在一道没回答的题上：先回答它（`answerInterrupted`）或关掉那一跑，才能开新的一跑。 */
  | "SESSION_RUN_PARKED"
  /** 这条会话正在恢复（另一处正在回答或关掉中断的一跑）：稍后再试，什么都没写。 */
  | "SESSION_RECOVERY_BUSY"
  | "RUN_INTERRUPTED"
  | "RUN_NOT_REPLAYABLE"
  | "RESOURCE_DECLARATION_INVALID"
  | "EFFECT_RECONCILE_REQUIRED"
  | "EFFECT_ALREADY_DISPATCHED"
  | "EFFECT_NOT_AUTHORIZED"
  /**
   * 一笔副作用或一个等待的归属里，有一栏在、却不合规（例如空的 `toolCall`、代次小于 1 的 `step`）。
   * 收的时候和从存储读回来用同一个判据，所以**当场拒绝，零写入**——不收一个重启后自己读不回来的值。
   */
  | "EFFECT_ORIGIN_INVALID"
  | "PENDING_EXPIRED"
  | "PENDING_ALREADY_SETTLED"
  | "PENDING_KIND_MISMATCH"
  | "POLICY_SNAPSHOT_NOT_FOUND"
  | "POLICY_DENIED"
  | "POLICY_RULE_INVALID"
  | "POSTURE_COMBINATION_INVALID"
  /** 没有认得这种文件的解析器。**没装就明确不可用**，解析次数为零。 */
  | "RESOURCE_PARSER_UNAVAILABLE"
  | "RESOURCE_PARSE_FAILED"
  | "RESOURCE_LIMIT_EXCEEDED"
  | "RESOURCE_NOT_PUBLISHED"
  | "RESOURCE_INTAKE_DENIED"
  | "RESOURCE_BATCH_FAILED"
  | "RESOURCE_HOST_BACKED"
  | "RESOURCE_LINEAGE_MISMATCH"
  | "RESOURCE_LINEAGE_BROKEN"
  | "RESOURCE_EXPIRED"
  | "FUNCTION_CONTRACT_NOT_FOUND"
  | "FUNCTION_CONTRACT_NOT_ATTACHED"
  | "FUNCTION_CONTRACT_CONFLICT"
  | "FUNCTION_INPUT_INVALID"
  | "FUNCTION_OUTPUT_INVALID"
  | "FUNCTION_IDEMPOTENCY_CONFLICT"
  | "FUNCTION_RUN_FAILED"
  | "FUNCTION_RUN_NOT_REPLAYABLE"
  | "OBSERVABILITY_CURSOR_INVALID"
  | "APPDATA_COLLECTION_NOT_FOUND"
  | "APPDATA_COLLECTION_CONFLICT"
  | "APPDATA_HEADER_UNSAFE"
  | "APPDATA_ROW_UNREADABLE"
  | "APPDATA_SHAPE_UNKNOWN"
  | "APPDATA_IMPORT_UNSUPPORTED"
  | "APPDATA_SHAPE_STALE"
  | "APPDATA_PAGE_STALE"
  | "APPDATA_MIGRATION_INVALID"
  | "SESSION_FORK_INVALID"
  | "SESSION_EXPORT_INVALID"
  | "CONTEXT_COMPACTION_INVALID"
  | "MODEL_PROMPT_CACHE_UNAVAILABLE"
  | "MODEL_BUDGET_EXCEEDED"
  | "FIXTURE_NOT_USABLE"
  | "HOOK_REGISTRATION_CONFLICT"
  | "HOOK_TIMED_OUT"
  | "HOOK_DEFERRED"
  | "SKILL_NOT_FOUND"
  | "SKILL_VERSION_REQUIRED"
  | "SKILL_BODY_MISSING"
  | "SKILL_PARAMETERS_INVALID"
  | "SKILL_FINGERPRINT_CHANGED"
  | "SKILL_CREDENTIAL_MISSING"
  | "SKILL_PERMISSION_ESCALATION"
  | "SKILL_DISCOVERY_INVALID"
  /** 来源写的是分支、标签或短 SHA。**只收钉死的那一次提交。** */
  | "SKILL_SOURCE_NOT_PINNED"
  /** 同名已经装过了。**装不覆盖**——让人先决定。 */
  | "SKILL_ALREADY_INSTALLED"
  /** 命中危险模式或包里嵌了凭据。**没有强制安装。** */
  | "SKILL_SCAN_REJECTED"
  /** 包超界。**不截断**：半份 Skill 比装不上更难查。 */
  | "SKILL_PACKAGE_TOO_LARGE"
  /** 取包这一步就没成。**取不到不是「装了个空的」。** */
  | "SKILL_FETCH_FAILED"
  /** 配方本身不合规：空、超界、步骤 id 重名。 */
  | "RECIPE_INVALID"
  /** 配方点了这次 Run 不开放的工具。**整份拒绝,零执行。** */
  | "RECIPE_TOOL_NOT_ALLOWED"
  /** 有限配方想扩张：派子 Agent、加步骤、要新工具。 */
  | "RECIPE_NO_EXPANSION"
  /** 钩子那一头没回来、非零退出、或被闸挡住。**失败,不是放行。** */
  | "HOOK_TRANSPORT_FAILED"
  /** 钩子回了话，但读不成一个裁决。**读不懂也是失败。** */
  | "HOOK_VERDICT_UNREADABLE"
  /** HTTP 钩子点了一个没登记过的目的地。**不接受任意网址。** */
  | "HOOK_DESTINATION_UNKNOWN"
  /**
   * 这一次调用没成：对方拒了，或者没在期限内回话。
   *
   * **和 `MCP_NOT_CONNECTED` 分开**：那个是「管子没了」，这个是
   * 「管子在、这一笔不行」。调用方对两者该做的事不同——前者要重连，
   * 后者重连也没用。
   */
  | "MCP_CALL_FAILED"
  | "MCP_NOT_CONNECTED"
  | "MCP_PROTOCOL_UNSUPPORTED"
  | "MCP_SHAPE_DRIFTED"
  | "MCP_NOT_REATTACHED"
  /** 对方没有这一样能力。**不支持就是不支持**，不回空列表。 */
  | "MCP_CAPABILITY_UNSUPPORTED"
  /** 一份资源超界。**不返回半份**——截断的看起来和完整的一样。 */
  | "MCP_RESOURCE_TOO_LARGE"
  /** 提示模板的参数对不上它自己声明的形状。 */
  | "MCP_PROMPT_ARGUMENTS_INVALID"
  /** 对方发来的征求读不成一份有界表单。**整份拒绝,不返回半份。** */
  | "MCP_ELICIT_INVALID"
  /** 在一条握手时没声明征求能力的连接上发起。**拒绝。** */
  | "MCP_ELICIT_UNSUPPORTED"
  /** 重定向地址不是本机回环。**授权码不经别人的服务器。** */
  | "MCP_AUTH_REDIRECT_DENIED"
  /** 回调带回来的 `state` 对不上。**一个字节都不换。** */
  | "MCP_AUTH_STATE_MISMATCH"
  /** 授权流程失败：回调超时、对方拒绝、没拿到码。**连接不建立。** */
  | "MCP_AUTH_FAILED"
  /** 脚本本身不合规：空、步骤重名、嵌套太深、循环体为空。 */
  | "CODE_MODE_INVALID"
  /** 脚本点了这次 Run 不开放的工具。**整段拒绝,零执行。** */
  | "CODE_MODE_TOOL_NOT_ALLOWED"
  /** 交回去的那份太大。**走资源引用**，不截断。 */
  | "CODE_MODE_RESULT_TOO_LARGE"
  | "SUBAGENT_NOT_FOUND"
  | "SUBAGENT_NOT_RUNNING"
  | "SUBAGENT_LIMIT_EXCEEDED"
  | "SUBAGENT_ESCALATION"
  /** 同一个已分配根被另一个活跃子运行占着。**先预占再 await**，失败不漏占位。 */
  | "SUBAGENT_ROOT_OCCUPIED"
  | "GOAL_NOT_FOUND"
  | "GOAL_INVALID"
  /** 提案本身不合规：空、超界、成环、悬空父节点、编出来的未覆盖项。 */
  | "PLAN_INVALID"
  /** 对一个没确认（或不是叶子）的 Goal 要任务图。**连提案都不出。** */
  | "PLAN_NOT_CONFIRMED"
  /** 租约过期了，但这个任务没声明「接得下去」。**进对账，不自动接手。** */
  | "CLAIM_NOT_REENTRANT"
  /** 锚点不存在、越过太远、轨迹已终态，或正文超界。**零变更。** */
  | "INTERVENTION_ANCHOR_INVALID"
  /** 这一条干预不在。 */
  | "INTERVENTION_NOT_FOUND"
  /** 已经织进历史了。**要撤走回退**，不是把回执改成「取消」。 */
  | "INTERVENTION_ALREADY_APPLIED"
  /** 没有子结果可合。 */
  | "COLLABORATION_NO_RESULTS"
  /** 策略自己出错。**和「策略说都不行」分开报。** */
  | "COLLABORATION_STRATEGY_FAILED"
  /** 接管目标不存在、已停用，或就是当前这个角色。**原角色继续。** */
  | "HANDOFF_TARGET_UNAVAILABLE"
  /** 历史过滤规则不在闭集里。 */
  | "HANDOFF_FILTER_INVALID"
  /** 卡片类型不在闭集里。**不发。** */
  | "CARD_KIND_UNKNOWN"
  /** 动作指向不存在的卡片或不存在的条目。**不收。** */
  | "CARD_NOT_FOUND"
  /** 通知目的地不是有类型的那种。**不收网址，也不收令牌。** */
  | "NOTIFY_SINK_UNTYPED"
  | "GOAL_NOT_EXECUTABLE"
  | "TASKBOARD_NOT_FOUND"
  | "TASKBOARD_PROPOSAL_INVALID"
  | "TASKBOARD_STALE_GENERATION"
  /** 接续的 CAS 没对上：它已经不在那一档（别人先占了、已经起来了、作废了），或 revision 变了。什么都没动。 */
  | "TASKBOARD_CONTINUATION_CONFLICT"
  /** 没有绑定任务图节点的跑直接调了协作工具（`dispatch-subagent`、`board-plan` / `board-revise` / `board-report`）：零派出、零改图。 */
  | "TASKBOARD_NOT_BOUND"
  /** 派出前 App 的协作口没有同意（含它抛错或答复不合规矩）：零派出，步骤原样退回，那次尝试记 `refused`。 */
  | "TASKBOARD_DISPATCH_REFUSED"
  | "TASKBOARD_CONFLICT"
  /** 图已经到终态。**终态图拒绝一切新的改图。** */
  | "TASKBOARD_TERMINAL"
  /**
   * 这活写着别人的名字。**只有负责人报得了自己那个节点。**
   *
   * 和冲突分开报：冲突的补救是「重读一遍再试」，这一条重试多少次都
   * 一样——该去找那个负责人，或者先把节点改派给自己。
   */
  | "TASKBOARD_NOT_ASSIGNED"
  | "DELIVERY_NOT_FOUND"
  /** 位置缺失：agents 受众的 request / notice / reply / handoff 必须带它所在的任务图位置。 */
  | "DELIVERY_SCOPE_REQUIRED"
  /** 位置不合规矩：跨图、越级、收件人不是那一步的负责人、伪造身份或伪回信；信不入队。 */
  | "DELIVERY_SCOPE_REFUSED"
  | "DELIVERY_RECIPIENT_INVALID"
  | "DELIVERY_CONFLICT"
  | "DELIVERY_LIMIT_EXCEEDED"
  | "DELIVERY_BODY_UNSAFE"
  | "CHARACTER_NOT_FOUND"
  | "CHARACTER_ESCALATION"
  /** 档案绑的 Skill / MCP / 模型 / 提示词有一样用不了。**整次拒绝。** */
  | "CHARACTER_BINDING_UNAVAILABLE"
  | "MEMORY_NOT_FOUND"
  /** 预览之后范围里的东西变了。**整批不删**，让人重看一次。 */
  | "MEMORY_SCOPE_CHANGED"
  /** 条目的结构化信息不合形状或超界。**整条不写**，不修剪。 */
  | "MEMORY_META_INVALID"
  /** 导出超界。**整份不导**，不静默截断。 */
  | "MEMORY_EXPORT_TOO_LARGE"
  /** 包的版本不认识，或包坏了。**拒绝，不半导入。** */
  | "MEMORY_PACKAGE_UNREADABLE"
  /**
   * **声明早于实现。** 留给场景包声明的记忆写入范围（第 20 段）。
   * 现在没有任何地方抛它。
   */
  | "MEMORY_SCOPE_DENIED"
  | "MEMORY_NOT_ACCEPTED"
  /** 候选自身期限已到，不能发起新的正式写入。已提交事实仍可依法对账。 */
  | "MEMORY_CANDIDATE_EXPIRED"
  | "ARTIFACT_TYPE_UNKNOWN"
  | "ARTIFACT_NOT_FOUND"
  | "ARTIFACT_PREVIEW_STALE"
  | "ARTIFACT_NOT_REVERTIBLE"
  | "SOURCE_NOT_FOUND"
  | "SOURCE_INGEST_DENIED"
  | "SOURCE_INDEX_NOT_READY"
  | "SOURCE_REVISION_REVOKED"
  | "SOURCE_CURSOR_STALE"
  /** 一份来源切出来的块超界。**整份不索引**，不静默丢后面的。 */
  | "SOURCE_LIMIT_EXCEEDED"
  /** 抽取没做成：引用不能用、没提示、原文超界、抽出来超界。 */
  | "SOURCE_EXTRACT_FAILED"
  /** 抽不到。**明确失败**，不回落成整页注入。 */
  | "SOURCE_EXTRACT_EMPTY"
  /** 这台构建上没有这家搜索服务。**不静默换一家**——账会记在另一家。 */
  | "SOURCE_SEARCH_UNSUPPORTED"
  /** 这一次搜的东西不成立：空查询、条数不是整数或超了这家的上限。 */
  | "SOURCE_SEARCH_INVALID"
  /** 对方回了，但回的东西解不出结果。**不当成「没搜到」。** */
  | "SOURCE_SEARCH_FAILED"
  /** 这套数据源没登记过。 */
  | "DATA_SOURCE_NOT_FOUND"
  /** 要的读写能力或方言驱动给不出。**不静默换一个。** */
  | "DATA_SOURCE_CAPABILITY_MISSING"
  /** 读结构没做成，或被取消。**不留半份。** */
  | "DATA_SOURCE_INSPECT_FAILED"
  /** 结构变了：旧游标、旧预览都不能再用。 */
  | "DATA_SOURCE_SCHEMA_DRIFTED"
  /** 语句形状不对：多条挤一次、坑和参数对不上、参数不是标量。**出库前失败。** */
  | "DATA_SOURCE_STATEMENT_INVALID"
  /** 这条游标指不到那一块。**不是结构变了**，是根本没有那一块。 */
  | "DATA_SOURCE_CURSOR_INVALID"
  /** 库明确拒了这一句改写，**一行没动**。不是「结果未知」。 */
  | "DATA_SOURCE_MUTATE_FAILED"
  /** 那台界面没挂上，或者已经关了。**关了之后动作次数为零。** */
  | "UI_TARGET_UNAVAILABLE"
  /** 观察过期了，或者那一页已经不是那一页。**照着它点等于点别的东西。** */
  | "UI_OBSERVATION_STALE"
  /** 这一次观察不给：截图没脱敏器、正文超界。**不给半份。** */
  | "UI_OBSERVATION_DENIED"
  /** 动作本身不成立：坐标不是数、等待是负数、这一笔不是界面动作。 */
  | "UI_ACTION_INVALID"
  /** 驱动报的 scope 形状不对：浏览器不是纯 origin，桌面给了一条路径。 */
  | "UI_SCOPE_INVALID"
  /** 这一笔界面动作撞在任何姿态都拒的那张表上。**零传输。** */
  | "UI_ACTION_DENIED"
  /**
   * 驱动说「现在不行」：驱动不可用、人在用、锁屏、落在目标应用之外。理由在 `reason` 上，机器可读。
   *
   * **不是失败的一种，也不是成功**：不自动重试；中途拒、可能已落了一部分的那一笔进对账。
   */
  | "UI_SURFACE_REFUSED"
  /** 清单不合法：形状不对、声明和贡献不符、想关硬边界、占系统工具的名字。 */
  | "PLUGIN_MANIFEST_INVALID"
  /** 装不上：来源不固定、摘要对不上、扫描器拦住、启用时整包回滚。**不留半包。** */
  | "PLUGIN_INSTALL_FAILED"
  /** 目录源不成立：来源写了分支名、某一项没钉死、来源重名。**零草稿。** */
  | "PLUGIN_CATALOG_INVALID"
  /** 场景包不成立：形状不对、规划者不在舰队里、想占系统工具的名字、想关硬边界。 */
  | "SCENARIO_PACK_INVALID"
  /** 隔离评审这一档没打开，或者轮数配得不成立。**次数为零。** */
  | "REFINE_UNAVAILABLE"
  /** 评审者想给自己盖章。**盖章的和被审的不能是同一个。** */
  | "REFINE_SELF_ACCEPTED"
  | "CANCELLED"
  | "ROOT_PATH_DENIED"
  | "ROOT_PATH_PROTECTED"
  | "ROOT_COPY_INVALID"
  | "ROOT_NOT_FOUND"
  /** 改一个还没读过的文件。挡的是「凭记忆改文件」——记忆可能来自上一次会话、另一个分支，或者干脆是编的。 */
  /**
   * 这一份根还没有人信任过。
   *
   * **和「没找到」分开报**：后者会让人以为自己配错了，然后去改一个
   * 根本没问题的配置。未信任是「列得出、跑不起来」，不是「不存在」。
   */
  /**
   * 这是一个目录，不是文件。
   *
   * **和「读不了」分开**：调用方该换 `list`，而不是去查一个根本没坏的
   * 路径。和 `WORKSPACE_NOT_TEXT` 同一类——「换条路走」，不是「出事了」。
   */
  | "WORKSPACE_IS_DIRECTORY"
  /**
   * 这份文件超过一次整读的上限。
   *
   * **和「读不了」分开**：调用方该取行窗或按字节读。分册的原话是
   * 「二进制或过大走资源引用，或明确不支持」——过大和二进制是同一类。
   * 错误里带着上限，否则调用方不知道该切多大。
   */
  | "WORKSPACE_TOO_LARGE"
  | "WORKSPACE_NOT_TRUSTED"
  | "WORKSPACE_NOT_OBSERVED"
  /** 这不是一份文本。**和「读不了」分开**：前者调用方该换一条路走（按资源吸入、走 `read-image`），后者是真出了事。 */
  | "WORKSPACE_NOT_TEXT"
  /** 这条路径被忽略规则挡住了。**点名也读不到**，而且说得出为什么。 */
  | "WORKSPACE_PATH_HIDDEN"
  /** 这台机器或这个句柄上限盯不了这个目录。**说出来**，不是假装盯上了。 */
  | "WORKSPACE_WATCH_UNAVAILABLE"
  | "WORKSPACE_READ_FAILED"
  /** 这一笔新加的行里有一把看得出形状的密钥。**零提案、零写入**；消息带路径、种类、行号，**不带内容**。 */
  | "WORKSPACE_SECRET_DETECTED"
  /** 预览之后外面又改过。人是照着预览按的确认，那次确认针对的是一份已经不存在的现状——**零写入**。 */
  | "CHECKPOINT_STALE"
  | "CHECKPOINT_NOT_FOUND"
  | "COMMAND_FAILED"
  | "COMMAND_DENIED"
  | "PATCH_APPLY_FAILED"
  | "PATCH_BASE_CHANGED"
  | "TOOL_UNKNOWN"
  | "CONTEXT_PROJECT_UNTRUSTED"
  | "CONTEXT_RULE_CONFLICT"
  | "CONTEXT_BUDGET_EXCEEDED"
  | "CONTEXT_IGNORE_INVALID"
  /** 一段外来内容想以系统身份说话。**扣在门外**——它是数据，不是指令。 */
  | "CONTEXT_INBOUND_HELD"
  | "CONTEXT_SOURCE_MISSING"
  | "TOOL_OBSERVATION_LATE"
  | "TOOL_PARALLEL_LIMIT"
  /** A session already runs as many background commands as it may. */
  | "BACKGROUND_LIMIT"
  /** Registering this wait would make steps wait on each other in a circle. */
  | "WAIT_CYCLE"
  /** The step already has a wait that is still open; cancel it before arming another. */
  | "WAIT_ALREADY_ARMED"
  /** A wait names a condition that does not exist, is not one a wait may rest on, or is malformed. */
  | "WAIT_CONDITION_INVALID"
  /** A wait names a checker the App did not register, or not at that version. */
  | "WAIT_CHECKER_UNKNOWN"
  | "TOOL_ARGUMENTS_INVALID"
  | "TOOL_TIMEOUT"
  | "TOOL_UNAVAILABLE"
  | "TOOL_REGISTRATION_INVALID"
  | "TOOL_FAILED";

export interface PrologueError extends Error {
  readonly name: "PrologueError";
  readonly code: PrologueErrorCode;
  readonly safeMessage: string;
  /** Safe HTTP status only, never provider response content. */
  readonly status?: number;
}

const CODES: ReadonlySet<string> = new Set([
  "RUNTIME_OPTIONS_INVALID",
  "RUNTIME_NOT_READY",
  "RUNTIME_IDEMPOTENCY_CONFLICT",
  "RUNTIME_MODULE_UNAVAILABLE",
  "RUNTIME_HARD_BOUNDARY_LOCKED",
  "HOST_TRANSPORT_UNAVAILABLE",
  "HOST_RESPONSE_INVALID",
  "HOST_PROTOCOL_MISMATCH",
  "HOST_CAPABILITY_MISSING",
  "CREDENTIAL_WRITE_FAILED",
  "CREDENTIAL_USE_TOKEN_SPENT",
  "CREDENTIAL_USE_TOKEN_EXPIRED",
  "MODEL_PROTOCOL_UNSUPPORTED",
  "MODEL_PARAM_UNSUPPORTED",
  "MODEL_REQUEST_TOO_LARGE",
  "MODEL_REQUEST_INVALID",
  "MODEL_RESPONSE_INVALID",
  "MODEL_TOOL_NOT_DECLARED",
  "MODEL_PURPOSE_AMBIGUOUS",
  "MODEL_NOT_FOUND",
  "MODEL_REFUSED",
  "MODEL_OUTPUT_TRUNCATED",
  "MODEL_STRUCTURED_INVALID",
  "MODEL_STRUCTURED_UNSUPPORTED",
  "MODEL_HTTP_ERROR",
  "MODEL_NETWORK_FAILED",
  "NETWORK_TARGET_DENIED",
  "NETWORK_CHANNEL_DENIED",
  "NETWORK_CREDENTIAL_ORIGIN_MISMATCH",
  "STORAGE_KEY_INVALID",
  "STORAGE_CONFLICT",
  "STORAGE_ENCRYPTION_UNAVAILABLE",
  "STORAGE_QUOTA_EXCEEDED",
  "STORAGE_RECONCILE_REQUIRED",
  "LEASE_HELD",
  "LEASE_LOST",
  "LEASE_WAIT_TIMEOUT",
  "STORAGE_UNAVAILABLE",
  "REGISTRY_VERSION_RETIRED",
  "REGISTRY_SHAPE_AHEAD",
  "STORAGE_NOT_FOUND",
  "RUN_NOT_RUNNING",
  "AGENT_BUDGET_EXCEEDED",
  "GUARDRAIL_FAILED",
  "AGENT_CONTROL_INVALID",
  "AGENT_STEER_NOT_FOUND",
  "AGENT_STEER_ALREADY_APPLIED",
  "AGENT_INPUT_NOT_READ",
  "AGENT_INPUT_REF_REJECTED",
  "AGENT_TOOL_NOT_ALLOWED",
  "AGENT_START_WIDENS_ACCESS",
  "AGENT_START_INVALID",
  "AGENT_LEAVE_PLAN_STALE",
  "AGENT_MODE_UNAVAILABLE",
  "AGENT_MODE_UNKNOWN",
  "SESSION_NOT_ACTIVE",
  "SESSION_METADATA_INVALID",
  "SESSION_ENTRY_INVALID",
  "SESSION_INPUT_INVALID",
  "SESSION_INPUT_NOT_QUEUED",
  "SESSION_INPUT_QUEUE_FULL",
  "QUEUE_KIND_RESERVED",
  "SESSION_OBJECTIVE_INVALID",
  "SESSION_OBJECTIVE_STALLED",
  "SESSION_REWIND_TARGET_INVALID",
  "SESSION_SEARCH_QUERY_INVALID",
  "SESSION_PURGE_PREVIEW_STALE",
  "SESSION_LEDGER_COMMIT_FAILED",
  "SESSION_HISTORY_UNAVAILABLE",
  "SESSION_RUN_PARKED",
  "SESSION_RECOVERY_BUSY",
  "RUN_INTERRUPTED",
  "RUN_NOT_REPLAYABLE",
  "RESOURCE_DECLARATION_INVALID",
  "EFFECT_RECONCILE_REQUIRED",
  "EFFECT_ALREADY_DISPATCHED",
  "EFFECT_NOT_AUTHORIZED",
  "EFFECT_ORIGIN_INVALID",
  "PENDING_EXPIRED",
  "PENDING_ALREADY_SETTLED",
  "PENDING_KIND_MISMATCH",
  "POLICY_SNAPSHOT_NOT_FOUND",
  "POLICY_DENIED",
  "POLICY_RULE_INVALID",
  "POSTURE_COMBINATION_INVALID",
  "RESOURCE_PARSER_UNAVAILABLE",
  "RESOURCE_PARSE_FAILED",
  "RESOURCE_LIMIT_EXCEEDED",
  "RESOURCE_NOT_PUBLISHED",
  "RESOURCE_INTAKE_DENIED",
  "RESOURCE_BATCH_FAILED",
  "RESOURCE_HOST_BACKED",
  "RESOURCE_LINEAGE_MISMATCH",
  "RESOURCE_LINEAGE_BROKEN",
  "RESOURCE_EXPIRED",
  "FUNCTION_CONTRACT_NOT_FOUND",
  "FUNCTION_CONTRACT_NOT_ATTACHED",
  "FUNCTION_CONTRACT_CONFLICT",
  "FUNCTION_INPUT_INVALID",
  "FUNCTION_OUTPUT_INVALID",
  "FUNCTION_IDEMPOTENCY_CONFLICT",
  "FUNCTION_RUN_FAILED",
  "FUNCTION_RUN_NOT_REPLAYABLE",
  "OBSERVABILITY_CURSOR_INVALID",
  "APPDATA_COLLECTION_NOT_FOUND",
  "APPDATA_COLLECTION_CONFLICT",
  "APPDATA_HEADER_UNSAFE",
  "APPDATA_ROW_UNREADABLE",
  "APPDATA_SHAPE_UNKNOWN",
  "APPDATA_IMPORT_UNSUPPORTED",
  "APPDATA_SHAPE_STALE",
  "APPDATA_PAGE_STALE",
  "APPDATA_MIGRATION_INVALID",
  "SESSION_FORK_INVALID",
  "SESSION_EXPORT_INVALID",
  "CONTEXT_COMPACTION_INVALID",
  "MODEL_PROMPT_CACHE_UNAVAILABLE",
  "MODEL_BUDGET_EXCEEDED",
  "FIXTURE_NOT_USABLE",
  "HOOK_REGISTRATION_CONFLICT",
  "HOOK_TIMED_OUT",
  "HOOK_DEFERRED",
  "SKILL_NOT_FOUND",
  "SKILL_VERSION_REQUIRED",
  "SKILL_BODY_MISSING",
  "SKILL_PARAMETERS_INVALID",
  "SKILL_FINGERPRINT_CHANGED",
  "SKILL_CREDENTIAL_MISSING",
  "SKILL_PERMISSION_ESCALATION",
  "SKILL_DISCOVERY_INVALID",
  "SKILL_SOURCE_NOT_PINNED",
  "SKILL_ALREADY_INSTALLED",
  "SKILL_SCAN_REJECTED",
  "SKILL_PACKAGE_TOO_LARGE",
  "SKILL_FETCH_FAILED",
  "RECIPE_INVALID",
  "RECIPE_TOOL_NOT_ALLOWED",
  "RECIPE_NO_EXPANSION",
  "HOOK_TRANSPORT_FAILED",
  "HOOK_VERDICT_UNREADABLE",
  "HOOK_DESTINATION_UNKNOWN",
  "MCP_CALL_FAILED",
  "MCP_NOT_CONNECTED",
  "MCP_PROTOCOL_UNSUPPORTED",
  "MCP_SHAPE_DRIFTED",
  "MCP_NOT_REATTACHED",
  "MCP_CAPABILITY_UNSUPPORTED",
  "MCP_RESOURCE_TOO_LARGE",
  "MCP_PROMPT_ARGUMENTS_INVALID",
  "MCP_ELICIT_INVALID",
  "MCP_ELICIT_UNSUPPORTED",
  "MCP_AUTH_REDIRECT_DENIED",
  "MCP_AUTH_STATE_MISMATCH",
  "MCP_AUTH_FAILED",
  "CODE_MODE_INVALID",
  "CODE_MODE_TOOL_NOT_ALLOWED",
  "CODE_MODE_RESULT_TOO_LARGE",
  "SUBAGENT_NOT_FOUND",
  "SUBAGENT_NOT_RUNNING",
  "SUBAGENT_LIMIT_EXCEEDED",
  "SUBAGENT_ESCALATION",
  "SUBAGENT_ROOT_OCCUPIED",
  "GOAL_NOT_FOUND",
  "GOAL_INVALID",
  "PLAN_INVALID",
  "PLAN_NOT_CONFIRMED",
  "CLAIM_NOT_REENTRANT",
  "INTERVENTION_ANCHOR_INVALID",
  "INTERVENTION_NOT_FOUND",
  "INTERVENTION_ALREADY_APPLIED",
  "COLLABORATION_NO_RESULTS",
  "COLLABORATION_STRATEGY_FAILED",
  "HANDOFF_TARGET_UNAVAILABLE",
  "HANDOFF_FILTER_INVALID",
  "CARD_KIND_UNKNOWN",
  "CARD_NOT_FOUND",
  "NOTIFY_SINK_UNTYPED",
  "GOAL_NOT_EXECUTABLE",
  "TASKBOARD_NOT_FOUND",
  "TASKBOARD_PROPOSAL_INVALID",
  "TASKBOARD_STALE_GENERATION",
  "TASKBOARD_CONTINUATION_CONFLICT",
  "TASKBOARD_NOT_BOUND",
  "TASKBOARD_DISPATCH_REFUSED",
  "TASKBOARD_CONFLICT",
  "TASKBOARD_TERMINAL",
  "TASKBOARD_NOT_ASSIGNED",
  "DELIVERY_NOT_FOUND",
  "DELIVERY_SCOPE_REQUIRED",
  "DELIVERY_SCOPE_REFUSED",
  "DELIVERY_RECIPIENT_INVALID",
  "DELIVERY_CONFLICT",
  "DELIVERY_LIMIT_EXCEEDED",
  "DELIVERY_BODY_UNSAFE",
  "CHARACTER_NOT_FOUND",
  "CHARACTER_ESCALATION",
  "CHARACTER_BINDING_UNAVAILABLE",
  "MEMORY_NOT_FOUND",
  "MEMORY_SCOPE_CHANGED",
  "MEMORY_META_INVALID",
  "MEMORY_EXPORT_TOO_LARGE",
  "MEMORY_PACKAGE_UNREADABLE",
  "MEMORY_SCOPE_DENIED",
  "MEMORY_NOT_ACCEPTED",
  "MEMORY_CANDIDATE_EXPIRED",
  "ARTIFACT_TYPE_UNKNOWN",
  "ARTIFACT_NOT_FOUND",
  "ARTIFACT_PREVIEW_STALE",
  "ARTIFACT_NOT_REVERTIBLE",
  "SOURCE_NOT_FOUND",
  "SOURCE_INGEST_DENIED",
  "SOURCE_INDEX_NOT_READY",
  "SOURCE_REVISION_REVOKED",
  "SOURCE_CURSOR_STALE",
  "SOURCE_LIMIT_EXCEEDED",
  "SOURCE_EXTRACT_FAILED",
  "SOURCE_EXTRACT_EMPTY",
  "SOURCE_SEARCH_UNSUPPORTED",
  "SOURCE_SEARCH_INVALID",
  "SOURCE_SEARCH_FAILED",
  "DATA_SOURCE_NOT_FOUND",
  "DATA_SOURCE_CAPABILITY_MISSING",
  "DATA_SOURCE_INSPECT_FAILED",
  "DATA_SOURCE_SCHEMA_DRIFTED",
  "DATA_SOURCE_STATEMENT_INVALID",
  "DATA_SOURCE_CURSOR_INVALID",
  "DATA_SOURCE_MUTATE_FAILED",
  "UI_TARGET_UNAVAILABLE",
  "UI_OBSERVATION_STALE",
  "UI_OBSERVATION_DENIED",
  "UI_ACTION_INVALID",
  "UI_SCOPE_INVALID",
  "UI_ACTION_DENIED",
  "UI_SURFACE_REFUSED",
  "PLUGIN_MANIFEST_INVALID",
  "PLUGIN_INSTALL_FAILED",
  "PLUGIN_CATALOG_INVALID",
  "SCENARIO_PACK_INVALID",
  "REFINE_UNAVAILABLE",
  "REFINE_SELF_ACCEPTED",
  "CANCELLED",
  "ROOT_PATH_DENIED",
  "ROOT_PATH_PROTECTED",
  "ROOT_COPY_INVALID",
  "ROOT_NOT_FOUND",
  "WORKSPACE_IS_DIRECTORY",
  "WORKSPACE_TOO_LARGE",
  "WORKSPACE_NOT_TRUSTED",
  "WORKSPACE_NOT_OBSERVED",
  "WORKSPACE_NOT_TEXT",
  "WORKSPACE_PATH_HIDDEN",
  "WORKSPACE_WATCH_UNAVAILABLE",
  "WORKSPACE_READ_FAILED",
  "WORKSPACE_SECRET_DETECTED",
  "CHECKPOINT_STALE",
  "CHECKPOINT_NOT_FOUND",
  "COMMAND_FAILED",
  "COMMAND_DENIED",
  "PATCH_APPLY_FAILED",
  "PATCH_BASE_CHANGED",
  "TOOL_UNKNOWN",
  "CONTEXT_PROJECT_UNTRUSTED",
  "CONTEXT_RULE_CONFLICT",
  "CONTEXT_BUDGET_EXCEEDED",
  "CONTEXT_IGNORE_INVALID",
  "CONTEXT_INBOUND_HELD",
  "CONTEXT_SOURCE_MISSING",
  "TOOL_OBSERVATION_LATE",
  "TOOL_PARALLEL_LIMIT",
  "BACKGROUND_LIMIT",
  "WAIT_CYCLE",
  "WAIT_ALREADY_ARMED",
  "WAIT_CHECKER_UNKNOWN",
  "WAIT_CONDITION_INVALID",
  "TOOL_ARGUMENTS_INVALID",
  "TOOL_TIMEOUT",
  "TOOL_UNAVAILABLE",
  "TOOL_REGISTRATION_INVALID",
  "TOOL_FAILED",
]);

export function createPrologueError(
  code: PrologueErrorCode,
  safeMessage: string,
  detail?: { readonly status?: number },
): PrologueError {
  const error = new Error(safeMessage) as PrologueError;
  Object.defineProperties(error, {
    name: { value: "PrologueError", enumerable: true },
    code: { value: code, enumerable: true },
    safeMessage: { value: safeMessage, enumerable: true },
  });
  if (detail?.status !== undefined && Number.isInteger(detail.status) && detail.status >= 400 && detail.status <= 599) Object.defineProperty(error, "status", { value: detail.status, enumerable: true });
  return error;
}

export function isPrologueError(value: unknown): value is PrologueError {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { name?: unknown }).name === "PrologueError" &&
    typeof (value as { code?: unknown }).code === "string" &&
    CODES.has((value as { code: string }).code)
  );
}

export function errorFromUnknown(value: unknown): PrologueError {
  if (isPrologueError(value)) {
    return value;
  }
  if (value instanceof Error && typeof (value as unknown as { code?: unknown }).code === "string") {
    const code = (value as unknown as { code: string }).code;
    if (CODES.has(code)) {
      return createPrologueError(code as PrologueErrorCode, publicMessage(value.message));
    }
  }
  if (typeof value === "object" && value !== null && "code" in value) {
    const code = (value as { code: unknown }).code;
    const message = (value as { message?: unknown }).message;
    if (typeof code === "string" && CODES.has(code)) {
      return createPrologueError(
        code as PrologueErrorCode,
        publicMessage(typeof message === "string" ? message : code),
      );
    }
  }
  return createPrologueError("HOST_RESPONSE_INVALID", describeUnknown(value));
}

function describeUnknown(value: unknown): string {
  if (typeof value === "string" && value.length > 0) {
    return publicMessage(redact(value));
  }
  if (value instanceof Error && value.message.length > 0) {
    return publicMessage(redact(value.message));
  }
  if (typeof value === "object" && value !== null) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) {
      return publicMessage(redact(message));
    }
  }
  return "Host returned an unusable response.";
}

function redact(message: string): string {
  return message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/sk-[A-Za-z0-9._-]+/g, "[redacted]");
}

function publicMessage(message: string): string {
  if (message.length > 240) {
    return `${message.slice(0, 240)}…`;
  }
  return message;
}
