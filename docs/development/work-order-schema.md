# Prologue Work Order Schema

## 1. 定位

Work Order 是把一个已冻结 Item Action 交给执行 Runtime 的 **不可变授权包**。它回答：这一次只做什么、消费哪些冻结合同、允许读写哪些文件、用哪些 fixture 和命令验收、失败时如何退出，以及交给谁审查。

Work Order 不拥有 Item、里程碑、负责人或完成状态：

- Item 是否为 `ready/implementing/verifying/done` 仍只写在 [`ssot.md`](./ssot.md)。
- Work Order 的 `artifactState` 只表示这份授权包是草稿、可派发还是已被新 revision 替代。
- 执行进度和证据写入独立的 Evidence Manifest；其 `accepted` 也只代表该 Work Order 被验收，不自动代表 Item `done`。
- 实际 dispatch 前必须重新读取 SSOT；schema 中的 `ssotItemStateAtIssue` 只是带 digest 的快照，不可用来绕过 SSOT。

一个 Work Order 必须只绑定一个 `ACT-ITEM-*` 和一个主要提交边界。若需要同时改变 public/port Contract、状态机或安全/恢复承诺，应停止实施并进入 `contract_review_required`，而不是在原 Work Order 中顺手改设计。

## 2. Canonical Work Order JSON Schema

下列 JSON 是 canonical schema，使用 JSON Schema Draft 2020-12。路径默认相对仓库根；命令使用 `program + args`，禁止把 shell pipeline 塞进一个不透明字符串。

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://prologue.local/schemas/work-order/1.0.0",
  "title": "PrologueWorkOrder",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schemaVersion",
    "workOrderId",
    "revision",
    "issuedAt",
    "issuedBy",
    "itemId",
    "actionId",
    "deliveryPriority",
    "releaseTarget",
    "artifactState",
    "blockers",
    "ssotItemStateAtIssue",
    "sourceSnapshot",
    "outcome",
    "scope",
    "contractCoverage",
    "prerequisites",
    "inputs",
    "outputs",
    "fileAccess",
    "fixtures",
    "validation",
    "failureHandling",
    "handoff",
    "evidenceRequirements"
  ],
  "properties": {
    "schemaVersion": {
      "const": "1.0.0"
    },
    "workOrderId": {
      "type": "string",
      "pattern": "^WO-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}(?:-[A-Z][0-9]*)?$"
    },
    "revision": {
      "type": "integer",
      "minimum": 1
    },
    "issuedAt": {
      "type": "string",
      "format": "date-time"
    },
    "issuedBy": {
      "type": "string",
      "minLength": 2,
      "maxLength": 200
    },
    "itemId": {
      "type": "string",
      "pattern": "^ITEM-(0[1-9]|1[0-9]|2[0-9]|30)$"
    },
    "actionId": {
      "type": "string",
      "pattern": "^ACT-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$"
    },
    "deliveryPriority": {
      "enum": ["P0", "P1", "P2", "governance"]
    },
    "releaseTarget": {
      "enum": ["M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8", "V1.x", "P2"]
    },
    "artifactState": {
      "enum": ["draft", "dispatchable", "superseded"]
    },
    "blockers": {
      "type": "array",
      "items": { "$ref": "#/$defs/blocker" },
      "uniqueItems": true
    },
    "ssotItemStateAtIssue": {
      "enum": [
        "proposed",
        "design",
        "ready",
        "implementing",
        "contract_review",
        "verifying",
        "blocked",
        "done",
        "deferred"
      ]
    },
    "sourceSnapshot": {
      "type": "object",
      "additionalProperties": false,
      "required": ["requirements", "architecture", "ssot", "plan", "contract", "behavior"],
      "properties": {
        "requirements": { "$ref": "#/$defs/sourceDocument" },
        "architecture": { "$ref": "#/$defs/sourceDocument" },
        "ssot": {
          "allOf": [
            { "$ref": "#/$defs/sourceDocument" },
            {
              "type": "object",
              "required": ["path", "anchor", "digestScope", "digest"],
              "properties": {
                "path": { "const": "docs/development/ssot.md" },
                "anchor": { "pattern": "^ITEM-[0-9]{2}$" },
                "digestScope": { "const": "registry_row" }
              }
            }
          ]
        },
        "plan": { "$ref": "#/$defs/sourceDocument" },
        "contract": { "$ref": "#/$defs/sourceDocument" },
        "behavior": { "$ref": "#/$defs/sourceDocument" }
      }
    },
    "outcome": {
      "type": "string",
      "minLength": 10,
      "maxLength": 500
    },
    "scope": {
      "type": "object",
      "additionalProperties": false,
      "required": ["included", "excluded", "singleCommitBoundary"],
      "properties": {
        "included": {
          "type": "array",
          "minItems": 1,
          "items": { "type": "string", "minLength": 3 },
          "uniqueItems": true
        },
        "excluded": {
          "type": "array",
          "minItems": 1,
          "items": { "type": "string", "minLength": 3 },
          "uniqueItems": true
        },
        "singleCommitBoundary": { "const": true }
      }
    },
    "contractCoverage": {
      "type": "object",
      "additionalProperties": false,
      "required": ["requirements", "consumes", "produces", "behaviors", "contractMutationAllowed"],
      "properties": {
        "requirements": {
          "type": "array",
          "minItems": 1,
          "items": { "type": "string", "pattern": "^[A-Z][A-Za-z0-9-]*$" },
          "uniqueItems": true
        },
        "consumes": {
          "type": "array",
          "minItems": 1,
          "items": { "$ref": "#/$defs/contractRef" }
        },
        "produces": {
          "type": "array",
          "items": { "$ref": "#/$defs/contractRef" }
        },
        "behaviors": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "pattern": "^BEH-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$"
          },
          "uniqueItems": true
        },
        "contractMutationAllowed": { "const": false }
      }
    },
    "prerequisites": {
      "type": "object",
      "additionalProperties": false,
      "required": ["decisions", "workOrders", "capabilities"],
      "properties": {
        "decisions": {
          "type": "array",
          "items": { "$ref": "#/$defs/decisionRef" }
        },
        "workOrders": {
          "type": "array",
          "items": { "$ref": "#/$defs/workOrderEvidenceRef" }
        },
        "capabilities": {
          "type": "array",
          "items": { "$ref": "#/$defs/capabilityRequirement" }
        }
      }
    },
    "inputs": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/input" }
    },
    "outputs": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/output" }
    },
    "fileAccess": {
      "type": "object",
      "additionalProperties": false,
      "required": ["readAllow", "writeAllow", "deny", "sharedWrites"],
      "properties": {
        "readAllow": {
          "type": "array",
          "minItems": 1,
          "items": { "$ref": "#/$defs/pathRule" }
        },
        "writeAllow": {
          "type": "array",
          "minItems": 1,
          "items": { "$ref": "#/$defs/writeRule" }
        },
        "deny": {
          "type": "array",
          "minItems": 1,
          "items": { "$ref": "#/$defs/pathRule" }
        },
        "sharedWrites": {
          "type": "array",
          "items": { "$ref": "#/$defs/sharedWrite" }
        }
      }
    },
    "fixtures": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/fixture" }
    },
    "validation": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/validationCommand" }
    },
    "failureHandling": { "$ref": "#/$defs/failureHandling" },
    "handoff": { "$ref": "#/$defs/handoff" },
    "evidenceRequirements": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/evidenceRequirement" }
    }
  },
  "allOf": [
    {
      "if": {
        "properties": { "artifactState": { "const": "dispatchable" } },
        "required": ["artifactState"]
      },
      "then": {
        "properties": {
          "blockers": { "maxItems": 0 },
          "ssotItemStateAtIssue": { "const": "ready" },
          "prerequisites": {
            "properties": {
              "decisions": {
                "items": {
                  "properties": { "state": { "const": "confirmed" } },
                  "required": ["state"]
                }
              },
              "workOrders": {
                "items": {
                  "properties": { "state": { "const": "accepted" } },
                  "required": ["state"]
                }
              }
            }
          }
        }
      }
    }
  ],
  "$defs": {
    "digest": {
      "type": "string",
      "pattern": "^sha256:[a-f0-9]{64}$"
    },
    "sourceDocument": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path", "digest"],
      "properties": {
        "path": { "type": "string", "minLength": 3 },
        "anchor": { "type": "string", "minLength": 1 },
        "digestScope": { "enum": ["whole_file", "anchored_section", "registry_row"] },
        "digest": { "$ref": "#/$defs/digest" }
      }
    },
    "blocker": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "kind", "summary", "source"],
      "properties": {
        "id": { "type": "string", "minLength": 2 },
        "kind": { "enum": ["decision", "contract_conflict", "dependency", "ownership", "capability", "evidence"] },
        "summary": { "type": "string", "minLength": 5 },
        "source": { "type": "string", "minLength": 3 }
      }
    },
    "contractRef": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "version", "path", "digest"],
      "properties": {
        "id": {
          "type": "string",
          "pattern": "^CTR-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$"
        },
        "version": { "type": "string", "minLength": 1 },
        "path": { "type": "string", "minLength": 3 },
        "digest": { "$ref": "#/$defs/digest" }
      }
    },
    "decisionRef": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "state", "source", "digest"],
      "properties": {
        "id": { "type": "string", "pattern": "^D-[0-9]{2}$" },
        "state": { "enum": ["unconfirmed", "confirmed"] },
        "source": { "type": "string", "minLength": 3 },
        "digest": { "$ref": "#/$defs/digest" }
      }
    },
    "workOrderEvidenceRef": {
      "type": "object",
      "additionalProperties": false,
      "required": ["workOrderId", "revision", "state", "manifestPath", "manifestDigest"],
      "properties": {
        "workOrderId": { "type": "string", "pattern": "^WO-ITEM-" },
        "revision": { "type": "integer", "minimum": 1 },
        "state": { "enum": ["pending", "accepted"] },
        "manifestPath": { "type": "string", "minLength": 3 },
        "manifestDigest": {
          "oneOf": [
            { "$ref": "#/$defs/digest" },
            { "type": "null" }
          ]
        }
      },
      "allOf": [
        {
          "if": {
            "properties": { "state": { "const": "accepted" } },
            "required": ["state"]
          },
          "then": {
            "properties": { "manifestDigest": { "$ref": "#/$defs/digest" } }
          }
        }
      ]
    },
    "capabilityRequirement": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "requiredState", "evidenceRef"],
      "properties": {
        "id": { "type": "string", "minLength": 2 },
        "requiredState": { "enum": ["available", "negotiated", "not_required"] },
        "evidenceRef": { "type": "string", "minLength": 2 }
      }
    },
    "input": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "kind", "sourceRef", "typeOrSchema", "required", "validation"],
      "properties": {
        "id": { "type": "string", "pattern": "^[a-z][a-z0-9_-]*$" },
        "kind": { "enum": ["contract", "fixture", "artifact", "literal", "port", "predecessor_evidence"] },
        "sourceRef": { "type": "string", "minLength": 2 },
        "typeOrSchema": { "type": "string", "minLength": 2 },
        "required": { "type": "boolean" },
        "validation": { "type": "string", "minLength": 5 },
        "digest": { "$ref": "#/$defs/digest" }
      }
    },
    "output": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "kind", "pathOrSymbol", "ownerItem", "completion"],
      "properties": {
        "id": { "type": "string", "pattern": "^[a-z][a-z0-9_-]*$" },
        "kind": { "enum": ["source", "test", "fixture", "generated", "documentation", "receipt"] },
        "pathOrSymbol": { "type": "string", "minLength": 3 },
        "ownerItem": { "type": "string", "pattern": "^ITEM-(0[1-9]|1[0-9]|2[0-9]|30)$" },
        "completion": { "type": "string", "minLength": 5 }
      }
    },
    "pathRule": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path", "reason"],
      "properties": {
        "path": { "type": "string", "minLength": 1 },
        "reason": { "type": "string", "minLength": 3 }
      }
    },
    "writeRule": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path", "mode", "ownerItem"],
      "properties": {
        "path": { "type": "string", "minLength": 3 },
        "mode": { "enum": ["create", "modify", "create_or_modify"] },
        "ownerItem": { "type": "string", "pattern": "^ITEM-(0[1-9]|1[0-9]|2[0-9]|30)$" }
      }
    },
    "sharedWrite": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path", "coordinatorWorkOrderId", "mergeOrder", "leaseRef"],
      "properties": {
        "path": { "type": "string", "minLength": 3 },
        "coordinatorWorkOrderId": { "type": "string", "pattern": "^WO-ITEM-" },
        "mergeOrder": { "type": "integer", "minimum": 1 },
        "leaseRef": { "type": "string", "minLength": 2 }
      }
    },
    "fixture": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "path", "kind", "source", "oracle", "sensitivity", "licenseRef"],
      "properties": {
        "id": { "type": "string", "pattern": "^FX-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$" },
        "path": { "type": "string", "minLength": 3 },
        "kind": { "enum": ["hand_authored", "generated", "recorded", "fault_injection", "golden"] },
        "source": { "type": "string", "minLength": 3 },
        "oracle": { "type": "string", "minLength": 5 },
        "sensitivity": { "enum": ["public", "synthetic_sensitive", "restricted"] },
        "licenseRef": { "type": "string", "minLength": 2 },
        "digest": { "$ref": "#/$defs/digest" }
      }
    },
    "validationCommand": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "program", "args", "cwd", "timeoutSeconds", "expectedExitCodes", "proves", "evidencePath"],
      "properties": {
        "id": { "type": "string", "pattern": "^VAL-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$" },
        "program": { "type": "string", "minLength": 1 },
        "args": {
          "type": "array",
          "items": { "type": "string" }
        },
        "cwd": { "type": "string", "minLength": 1 },
        "environmentAllowlist": {
          "type": "array",
          "items": { "type": "string", "pattern": "^[A-Z_][A-Z0-9_]*$" },
          "uniqueItems": true,
          "default": []
        },
        "timeoutSeconds": { "type": "integer", "minimum": 1, "maximum": 3600 },
        "expectedExitCodes": {
          "type": "array",
          "minItems": 1,
          "items": { "type": "integer", "minimum": 0, "maximum": 255 },
          "uniqueItems": true
        },
        "proves": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string",
            "pattern": "^(CTR|BEH)-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$"
          },
          "uniqueItems": true
        },
        "evidencePath": { "type": "string", "minLength": 3 }
      }
    },
    "failureHandling": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "beforeCommit",
        "partialCommit",
        "crashRecovery",
        "rollbackKind",
        "rollbackSteps",
        "nonRollbackable",
        "contractEscalation"
      ],
      "properties": {
        "beforeCommit": { "type": "string", "minLength": 5 },
        "partialCommit": { "type": "string", "minLength": 5 },
        "crashRecovery": { "type": "string", "minLength": 5 },
        "rollbackKind": { "enum": ["revert_patch", "compensating_change", "manual_reconcile", "not_applicable"] },
        "rollbackSteps": {
          "type": "array",
          "items": { "type": "string", "minLength": 3 }
        },
        "nonRollbackable": {
          "type": "array",
          "items": { "type": "string", "minLength": 3 }
        },
        "contractEscalation": {
          "type": "object",
          "additionalProperties": false,
          "required": ["triggers", "action"],
          "properties": {
            "triggers": {
              "type": "array",
              "minItems": 1,
              "items": { "enum": ["public_api", "port_contract", "state_machine", "security", "recovery", "file_owner_conflict"] },
              "uniqueItems": true
            },
            "action": { "const": "stop_and_request_contract_review" }
          }
        }
      }
    },
    "handoff": {
      "type": "object",
      "additionalProperties": false,
      "required": ["executor", "reviewer", "evidenceManifestPath", "summaryRequired", "unresolvedMustBeEmpty"],
      "properties": {
        "executor": {
          "type": "object",
          "additionalProperties": false,
          "required": ["model", "reasoning"],
          "properties": {
            "model": { "const": "gpt-5.6-luna" },
            "reasoning": { "const": "max" }
          }
        },
        "reviewer": {
          "type": "object",
          "additionalProperties": false,
          "required": ["model", "reasoning"],
          "properties": {
            "model": { "const": "gpt-5.6-sol" },
            "reasoning": { "const": "xhigh" }
          }
        },
        "evidenceManifestPath": { "type": "string", "minLength": 3 },
        "summaryRequired": { "const": true },
        "unresolvedMustBeEmpty": { "const": true }
      }
    },
    "evidenceRequirement": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "kind", "proves", "acceptance"],
      "properties": {
        "id": { "type": "string", "pattern": "^EV-ITEM-(0[1-9]|1[0-9]|2[0-9]|30)-[0-9]{3}$" },
        "kind": { "enum": ["diff", "test", "contract", "behavior", "mock_parity", "host", "consumer", "package", "security", "recovery"] },
        "proves": {
          "type": "array",
          "minItems": 1,
          "items": { "type": "string", "minLength": 2 },
          "uniqueItems": true
        },
        "acceptance": { "type": "string", "minLength": 5 }
      }
    }
  }
}
```

## 3. Evidence Manifest JSON Schema

Evidence Manifest 是 append-only 执行事实的投影。命令输出可放外部 artifact，manifest 只保存 digest/ref；不得把 secret、绝对敏感路径或任意正文塞进证据。

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://prologue.local/schemas/work-order-evidence/1.0.0",
  "title": "PrologueWorkOrderEvidenceManifest",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schemaVersion",
    "workOrderId",
    "workOrderRevision",
    "workOrderDigest",
    "executionState",
    "stateEvents",
    "changedFiles",
    "outputs",
    "validationReceipts",
    "fixtureReceipts",
    "unresolved",
    "review"
  ],
  "properties": {
    "schemaVersion": { "const": "1.0.0" },
    "workOrderId": { "type": "string", "pattern": "^WO-ITEM-" },
    "workOrderRevision": { "type": "integer", "minimum": 1 },
    "workOrderDigest": { "$ref": "#/$defs/digest" },
    "executionState": {
      "enum": [
        "dispatched",
        "running",
        "self_tested",
        "reviewing",
        "accepted",
        "failed",
        "cancelled",
        "contract_review_required"
      ]
    },
    "stateEvents": {
      "type": "array",
      "minItems": 1,
      "items": { "$ref": "#/$defs/stateEvent" }
    },
    "changedFiles": {
      "type": "array",
      "items": { "$ref": "#/$defs/changedFile" }
    },
    "outputs": {
      "type": "array",
      "items": { "$ref": "#/$defs/outputReceipt" }
    },
    "validationReceipts": {
      "type": "array",
      "items": { "$ref": "#/$defs/validationReceipt" }
    },
    "fixtureReceipts": {
      "type": "array",
      "items": { "$ref": "#/$defs/fixtureReceipt" }
    },
    "unresolved": {
      "type": "array",
      "items": { "$ref": "#/$defs/unresolved" }
    },
    "review": { "$ref": "#/$defs/review" }
  },
  "allOf": [
    {
      "if": {
        "properties": { "executionState": { "const": "accepted" } },
        "required": ["executionState"]
      },
      "then": {
        "properties": {
          "unresolved": { "maxItems": 0 },
          "validationReceipts": {
            "minItems": 1,
            "items": {
              "properties": { "status": { "const": "passed" } },
              "required": ["status"]
            }
          },
          "outputs": {
            "minItems": 1,
            "items": {
              "properties": {
                "status": { "const": "produced" },
                "digest": { "$ref": "#/$defs/digest" }
              },
              "required": ["status", "digest"]
            }
          },
          "fixtureReceipts": {
            "minItems": 1,
            "items": {
              "properties": { "oracleResult": { "const": "matched" } },
              "required": ["oracleResult"]
            }
          },
          "review": {
            "properties": { "decision": { "const": "accepted" } },
            "required": ["decision"]
          }
        }
      }
    }
  ],
  "$defs": {
    "digest": {
      "type": "string",
      "pattern": "^sha256:[a-f0-9]{64}$"
    },
    "stateEvent": {
      "type": "object",
      "additionalProperties": false,
      "required": ["sequence", "state", "occurredAt", "reason"],
      "properties": {
        "sequence": { "type": "integer", "minimum": 1 },
        "state": {
          "enum": ["dispatched", "running", "self_tested", "reviewing", "accepted", "failed", "cancelled", "contract_review_required"]
        },
        "occurredAt": { "type": "string", "format": "date-time" },
        "reason": { "type": "string", "minLength": 2 }
      }
    },
    "changedFile": {
      "type": "object",
      "additionalProperties": false,
      "required": ["path", "change", "beforeDigest", "afterDigest"],
      "properties": {
        "path": { "type": "string", "minLength": 3 },
        "change": { "enum": ["created", "modified", "deleted"] },
        "beforeDigest": { "oneOf": [{ "$ref": "#/$defs/digest" }, { "type": "null" }] },
        "afterDigest": { "oneOf": [{ "$ref": "#/$defs/digest" }, { "type": "null" }] }
      }
    },
    "outputReceipt": {
      "type": "object",
      "additionalProperties": false,
      "required": ["outputId", "status", "pathOrSymbol", "digest"],
      "properties": {
        "outputId": { "type": "string", "minLength": 2 },
        "status": { "enum": ["produced", "missing", "invalid"] },
        "pathOrSymbol": { "type": "string", "minLength": 3 },
        "digest": { "oneOf": [{ "$ref": "#/$defs/digest" }, { "type": "null" }] }
      }
    },
    "validationReceipt": {
      "type": "object",
      "additionalProperties": false,
      "required": ["validationId", "workOrderDigest", "program", "args", "cwd", "status", "exitCode", "startedAt", "endedAt", "outputRef", "outputDigest", "proves"],
      "properties": {
        "validationId": { "type": "string", "pattern": "^VAL-ITEM-" },
        "workOrderDigest": { "$ref": "#/$defs/digest" },
        "program": { "type": "string", "minLength": 1 },
        "args": { "type": "array", "items": { "type": "string" } },
        "cwd": { "type": "string", "minLength": 1 },
        "status": { "enum": ["passed", "failed", "cancelled", "not_run"] },
        "exitCode": { "oneOf": [{ "type": "integer" }, { "type": "null" }] },
        "startedAt": { "type": "string", "format": "date-time" },
        "endedAt": { "type": "string", "format": "date-time" },
        "outputRef": { "type": "string", "minLength": 3 },
        "outputDigest": { "$ref": "#/$defs/digest" },
        "proves": {
          "type": "array",
          "minItems": 1,
          "items": { "type": "string", "minLength": 3 }
        }
      }
    },
    "fixtureReceipt": {
      "type": "object",
      "additionalProperties": false,
      "required": ["fixtureId", "digest", "oracleResult"],
      "properties": {
        "fixtureId": { "type": "string", "pattern": "^FX-ITEM-" },
        "digest": { "$ref": "#/$defs/digest" },
        "oracleResult": { "enum": ["matched", "mismatched", "not_run"] }
      }
    },
    "unresolved": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "kind", "summary", "nextAction"],
      "properties": {
        "id": { "type": "string", "minLength": 2 },
        "kind": { "enum": ["test", "contract", "behavior", "security", "recovery", "ownership", "environment"] },
        "summary": { "type": "string", "minLength": 5 },
        "nextAction": { "type": "string", "minLength": 5 }
      }
    },
    "review": {
      "type": "object",
      "additionalProperties": false,
      "required": ["model", "reasoning", "decision", "reviewedAt", "summary"],
      "properties": {
        "model": { "const": "gpt-5.6-sol" },
        "reasoning": { "const": "xhigh" },
        "decision": { "enum": ["pending", "accepted", "changes_requested", "contract_review_required"] },
        "reviewedAt": { "type": "string", "format": "date-time" },
        "summary": { "type": "string", "minLength": 2 }
      }
    }
  }
}
```

## 4. 状态规则

### 4.0 优先级与 release gate

- `deliveryPriority` 是本次原子输出的优先级，不是整个 Item 的最高优先级；`releaseTarget` 是最早允许它阻塞的里程碑。
- 一个 Work Order 不能把 P0 与 P1/P2 输出混在同一提交边界。若现有 Action 同时包含不同优先级，必须用 Work Order ID suffix 拆成不相交的 `-A/-B` 输出，或先修订 Item Action；P0 Work Order 不得依赖尚未接受的 P1/P2 Work Order。
- P1/P2 Work Order 可以设计完整并保持 `draft`，但不能成为 P0/M1～M8 的成功前置，除非 requirements 与 D-11 经确认后显式改优先级。
- 混合优先级 Item 的某个 P0 release slice 可以完成而 Item 仍未 `done`；里程碑关闭看 requirement-aware trace/evidence，Item `done` 仍要求其当前承诺的全部非 deferred Work Order 关闭。

### 4.1 Work Order artifact

```text
draft ──preflight 全通过──> dispatchable
  └────────────────────────> superseded
dispatchable ──设计或范围变化──> superseded
```

- `draft` 允许记录 blockers，但不能交给执行 Runtime 写代码。
- `dispatchable` 必须满足：SSOT 实时状态为 `ready`；所有 decision confirmed；前置 Work Order evidence accepted；source/contract digest 未变化；blockers 为空；文件 owner 无冲突；validation/fixture/evidence 均完整；dispatch preflight 能精确解析 `gpt-5.6-luna` 且支持 `reasoning=max`。
- 前置 Work Order 尚未产生证据时必须写 `state="pending"` 且 `manifestDigest=null`；只有 `state="accepted"` 才允许并要求写真实 `sha256:*` digest。由于 `dispatchable` 同时要求所有前置为 `accepted`，可派发 Work Order 中不会存在 `null` predecessor digest。
- 若当前 Runtime 没有 `gpt-5.6-luna/max`，必须增加 `kind=capability` blocker，artifact 只能保持 `draft`；不得静默换成 Sol、其他 Luna 版本或较低 reasoning effort。模型恢复可用后必须重新签发 revision，不得复用旧 preflight。
- Work Order 发出后不原地改 scope、contract 或 file allowlist。变更时递增 `revision`，旧版标 `superseded`。

`sourceSnapshot` 默认使用 whole-file digest；但 `ssot.md` 必须使用 `digestScope=registry_row` + 当前 Item row anchor，requirements/architecture 可使用稳定 heading/requirement-ID 的 `anchored_section`。禁止因无关 Item 状态变化让全部 Work Order 一起失效，也禁止用模糊行号作为 anchor。规范化摘要算法必须固定 UTF-8/LF、去除行尾空白但保留语义空行，并由 preflight 工具生成，执行者不得手填 digest。

### 4.2 Execution evidence

```text
dispatched → running → self_tested → reviewing → accepted
                 ├───────────────→ failed
                 ├───────────────→ cancelled
                 └───────────────→ contract_review_required
reviewing → running              # reviewer 要求在原合同内修正
```

- `contract_review_required` 用于发现 public/port Contract、状态机、安全、恢复或 owner 必须改变；执行立即停止，不能把它伪装成普通测试失败。
- `failed/cancelled` 不自动把 Item 标为 `blocked`；主 Session 根据 SSOT 规则裁决。
- `accepted` 只关闭该 Work Order。主 Session 还需核对 Item 的全部 Work Order、消费者与关闭证据，才能更新 SSOT。
- `stateEvents` append-only，sequence 必须从 1 单调递增；禁止覆盖失败历史。

## 5. 证据规则

1. 每个 consumed CTR、目标 BEH 和 Work Order acceptance 都必须至少被一个 `validationReceipt.proves` 覆盖；仅写“tests passed”无效。
2. 每条命令 receipt 必须记录 Work Order digest、实际 argv/cwd、开始/结束时间、exit code、输出 ref 与 digest。命令若未运行必须写 `not_run`，不能省略。
3. `changedFiles` 必须与 `fileAccess.writeAllow` 完全相容；出现 deny/shared-owner 未协调文件时，review 不得 accepted。
4. fixture digest 必须与 Work Order 固定值一致。录制 fixture 还需来源、许可和脱敏证明；fixture 漂移要求新 Work Order revision。
5. Mock parity 只能证明共享 Contract/状态机；Keychain、OS sandbox、真实文件原子性、网络与 crash durability 必须有相应 Host evidence，不能用 Mock receipt 替代。
6. crash、timeout、cancel、并发、幂等与 redaction 若在目标 Behavior 中出现，必须分别有 evidence；happy-path 单测不能代替。
7. 任何未运行检查、环境限制、手工判断或不确定副作用必须写入 `unresolved`。`unresolved` 非空时不得 accepted。
8. 回滚/补偿也产生 change/validation receipt；不得通过删除失败证据让 manifest 变绿。
9. public API 变更必须附 API Report；Host/port 变更必须附 contract conformance；包边界变更必须附 tarball clean-consumer evidence。
10. Evidence Manifest 不写 secret、原始 prompt/reasoning、裸私有路径或大正文；只保存受控 artifact ref 与 digest。

## 6. 示例：当前仍不可派发的 draft

此示例说明字段如何落地，**不表示 ITEM-10 已 ready**。全零 digest 只是待冻结占位；`artifactState=draft` 与 blockers 明确禁止 dispatch。

```json
{
  "schemaVersion": "1.0.0",
  "workOrderId": "WO-ITEM-10-002-A",
  "revision": 1,
  "issuedAt": "2026-08-04T00:00:00+08:00",
  "issuedBy": "illustrative-audit-example",
  "itemId": "ITEM-10",
  "actionId": "ACT-ITEM-10-002",
  "deliveryPriority": "P0",
  "releaseTarget": "M3",
  "artifactState": "draft",
  "blockers": [
    {
      "id": "DECISION-D-11-UNCONFIRMED",
      "kind": "decision",
      "summary": "D-11 remains unconfirmed and blocks the P0 release gate",
      "source": "docs/development/ssot.md#D-11"
    },
    {
      "id": "SSOT-ITEM-10-NOT-READY",
      "kind": "dependency",
      "summary": "ITEM-10 SSOT state is design; dispatch requires ready",
      "source": "docs/development/ssot.md#ITEM-10"
    },
    {
      "id": "CAP-GPT-5.6-LUNA-MAX",
      "kind": "capability",
      "summary": "Current runtime cannot resolve gpt-5.6-luna with reasoning=max",
      "source": "docs/development/ssot.md#8"
    }
  ],
  "ssotItemStateAtIssue": "design",
  "sourceSnapshot": {
    "requirements": { "path": "docs/requirements.md", "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000" },
    "architecture": { "path": "docs/architecture.md", "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000" },
    "ssot": { "path": "docs/development/ssot.md", "anchor": "ITEM-10", "digestScope": "registry_row", "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000" },
    "plan": { "path": "docs/items/ITEM-10-hitl-effect-reconcile/plan.md", "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000" },
    "contract": { "path": "docs/items/ITEM-10-hitl-effect-reconcile/contract.md", "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000" },
    "behavior": { "path": "docs/items/ITEM-10-hitl-effect-reconcile/behavior.md", "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000" }
  },
  "outcome": "冻结 EffectIdentity 的 canonical input 与 approval fingerprint，并用 golden fixture 证明相同输入稳定、不同输入冲突。",
  "scope": {
    "included": ["Effect identity value object", "canonical hash golden fixture", "domain unit tests"],
    "excluded": ["Effect application service", "public HITL facade", "ITEM-12 policy evaluator"],
    "singleCommitBoundary": true
  },
  "contractCoverage": {
    "requirements": ["A-12", "SEC-05"],
    "consumes": [
      {
        "id": "CTR-ITEM-10-003",
        "version": "1",
        "path": "docs/items/ITEM-10-hitl-effect-reconcile/contract.md",
        "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000"
      },
      {
        "id": "CTR-ITEM-10-004",
        "version": "1",
        "path": "docs/items/ITEM-10-hitl-effect-reconcile/contract.md",
        "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000"
      }
    ],
    "produces": [],
    "behaviors": ["BEH-ITEM-10-004", "BEH-ITEM-10-008"],
    "contractMutationAllowed": false
  },
  "prerequisites": {
    "decisions": [
      {
        "id": "D-11",
        "state": "unconfirmed",
        "source": "docs/development/ssot.md#D-11",
        "digest": "sha256:0000000000000000000000000000000000000000000000000000000000000000"
      }
    ],
    "workOrders": [],
    "capabilities": [
      { "id": "node-toolchain", "requiredState": "available", "evidenceRef": "preflight:node-version" },
      { "id": "gpt-5.6-luna/max", "requiredState": "available", "evidenceRef": "dispatch-preflight:model-capability" }
    ]
  },
  "inputs": [
    {
      "id": "effect-contract",
      "kind": "contract",
      "sourceRef": "CTR-ITEM-10-003",
      "typeOrSchema": "AuthorizationGrant-v1",
      "required": true,
      "validation": "source digest 与 Work Order snapshot 一致"
    }
  ],
  "outputs": [
    {
      "id": "effect-identity-source",
      "kind": "source",
      "pathOrSymbol": "packages/sdk/src/kernel/effect-identity.ts",
      "ownerItem": "ITEM-10",
      "completion": "导出不可变 EffectIdentity/fingerprint value object，且不导出正文"
    },
    {
      "id": "canonical-hash-fixture",
      "kind": "fixture",
      "pathOrSymbol": "packages/sdk/test/item-10/fixtures/canonical-hash-v1.json",
      "ownerItem": "ITEM-10",
      "completion": "包含 key order、Unicode、number、exact-ref revision 的正反例"
    }
  ],
  "fileAccess": {
    "readAllow": [
      { "path": "docs/items/ITEM-10-hitl-effect-reconcile/*", "reason": "读取冻结设计" },
      { "path": "packages/sdk/src/kernel/*", "reason": "复用 kernel value object 约定" }
    ],
    "writeAllow": [
      { "path": "packages/sdk/src/kernel/effect-identity.ts", "mode": "create_or_modify", "ownerItem": "ITEM-10" },
      { "path": "packages/sdk/test/item-10/effect-identity.test.ts", "mode": "create_or_modify", "ownerItem": "ITEM-10" },
      { "path": "packages/sdk/test/item-10/fixtures/canonical-hash-v1.json", "mode": "create_or_modify", "ownerItem": "ITEM-10" }
    ],
    "deny": [
      { "path": "docs/requirements.md", "reason": "需求真相源不属于 implementation Work Order" },
      { "path": "docs/architecture.md", "reason": "架构变更必须由 Sol XHigh 裁决" },
      { "path": "docs/development/ssot.md", "reason": "执行 Runtime 不更新项目状态" },
      { "path": "docs/items/**", "reason": "发现合同变化时停止并请求 contract review" }
    ],
    "sharedWrites": []
  },
  "fixtures": [
    {
      "id": "FX-ITEM-10-001",
      "path": "packages/sdk/test/item-10/fixtures/canonical-hash-v1.json",
      "kind": "golden",
      "source": "hand-authored synthetic canonical values",
      "oracle": "同语义值 fingerprint 相等；ref revision 或 canonical input 变化时 fingerprint 不等",
      "sensitivity": "public",
      "licenseRef": "original-project-fixture"
    }
  ],
  "validation": [
    {
      "id": "VAL-ITEM-10-001",
      "program": "pnpm",
      "args": ["--filter", "@prologue/sdk", "test", "--", "item-10", "effect-identity"],
      "cwd": "/Users/yijunwang/code/prologue",
      "environmentAllowlist": [],
      "timeoutSeconds": 120,
      "expectedExitCodes": [0],
      "proves": ["CTR-ITEM-10-003", "BEH-ITEM-10-004", "BEH-ITEM-10-008"],
      "evidencePath": "artifacts/evidence/WO-ITEM-10-002-A/VAL-ITEM-10-001.json"
    }
  ],
  "failureHandling": {
    "beforeCommit": "不发布输出；保留失败 test receipt",
    "partialCommit": "仅撤销本 Work Order writeAllow 内的未验收 patch，不修改共享设计文档",
    "crashRecovery": "重新校验 Work Order/source digest 后从文件 digest 判断是否可继续，否则生成新 revision",
    "rollbackKind": "revert_patch",
    "rollbackSteps": ["由主 Session 审核并反向应用本 Work Order 的独立 patch"],
    "nonRollbackable": [],
    "contractEscalation": {
      "triggers": ["public_api", "port_contract", "state_machine", "security", "recovery", "file_owner_conflict"],
      "action": "stop_and_request_contract_review"
    }
  },
  "handoff": {
    "executor": { "model": "gpt-5.6-luna", "reasoning": "max" },
    "reviewer": { "model": "gpt-5.6-sol", "reasoning": "xhigh" },
    "evidenceManifestPath": "artifacts/evidence/WO-ITEM-10-002-A/manifest.json",
    "summaryRequired": true,
    "unresolvedMustBeEmpty": true
  },
  "evidenceRequirements": [
    {
      "id": "EV-ITEM-10-001",
      "kind": "contract",
      "proves": ["CTR-ITEM-10-003", "CTR-ITEM-10-004"],
      "acceptance": "golden fixture 和实现使用同一显式 version 的 canonicalization"
    },
    {
      "id": "EV-ITEM-10-002",
      "kind": "security",
      "proves": ["BEH-ITEM-10-008"],
      "acceptance": "输入变化使旧 fingerprint/grant 不可复用，fixture 不含正文或 secret"
    }
  ]
}
```

该示例只有在 blockers 清零、digest 换成真实值、SSOT 实时状态为 `ready`、前置 evidence 完整且 schema 校验通过后，才能生成新的 `dispatchable` revision。
