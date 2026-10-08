# Tool namespace policy for combined Skill and MCP use

2026-09-12. Status: Accepted and integrated. This is a confirmed consumer app Skill/MCP correction, not a new scenario. SDK completion level: functional through its public API and real Host; consumer app owns final Native/Provider acceptance.

## Evidence and goal

With MCP assembled, consumer app configures ask for every tool plus allow for invoke-skill. The existing policy correctly gives ask priority. Actual Reader + MiniMax-M3 invoke-skill therefore stops in Review with no file preview; cancellation leaves the project unchanged. Main independently reproduced it through the production adapter and real Node Host in skill-mcp-combined-before.log. No-schema Skill validation is no longer the blocker. Ordinary Reader diagnosis was correct and read-only, but chose no Skill; explicit invocation exposed this conflict.

RuleMatcher currently supports only an exact tool name. MCP names are dynamically discovered under the SDK-owned mcp: prefix, so a static application rule cannot select that namespace without also selecting unrelated system tools. No mutable rules, fake standing approvals, lowered effect classification, or duplicated execution machinery are acceptable.

## Behavior

Add optional namePrefix to the existing what=tool matcher. It is a nonempty literal prefix of the canonical tool name, not a glob, regex, path, URL, provider wire name, or inferred operation category. namePrefix=mcp: matches mcp:server/tool; it does not match invoke-skill, mcpfoo, or another subject kind. Existing exact name and inputGlob constraints remain conjunctive when present. Existing rules without namePrefix keep their behavior.

An invalid or empty prefix must not become a match-all rule: reject it with POLICY_RULE_INVALID at public policy evaluation/freezing boundaries. Use one small validation path consistent with the module; do not add a general schema or revalidate all existing policy fields. All policy precedence, hard-deny floors, unknown/escalation handling, narrowest approval writeback, RuleSource, snapshots and effect lifecycles remain unchanged. Prefix rules do not create approval or dispatch rights.

Consumer app will then replace its all-tools MCP ask matcher with namePrefix=mcp:, preserving its explicit invoke-skill allow. SDK Skill effect classification, validation, snapshot, tool allowlist and disabled subagents remain unchanged. File and command approvals remain their existing policy paths.

Four layers: policy precedence, typed subjects and exact approval are hard boundaries; Host/executor remain replaceable; App chooses the existing policy rules and literal tool prefix; the end user still approves each concrete external MCP operation in the consumer app. No new user setting or module.

## Scope and acceptance

Only packages/sdk/src/effect-policy/core/rules.ts and packages/sdk/test/tool-policy-prefix.test.ts may be changed by the Grok writer. Existing type reexports already expose RuleMatcher. Main owns docs, consumer wiring, independent tests, scope review and integration. No composition/Skill/MCP/Host/Native/model changes, dependencies, archive, exports, new registry or new matcher language.

Tests exercise public evaluate/dryRun/freezeRules and public createRuntime effects on a Host: MCP asks with no execution before approval, invoke-skill remains allowed under its exact rule, unrelated tools remain denied, deny floors still win, exact-name/input constraints are preserved, wrong subject/near-prefix do not match, and invalid prefix fails closed. Freeze/save/load a real policy snapshot and verify the recovered matcher makes the same decisions. Expectations must be independent from production matching helpers. Do not claim an actual Skill body was loaded merely by using invoke-skill as a fabricated effect name; Main verifies real adapter invocation separately.

Commands: ./node_modules/.bin/vitest run packages/sdk/test/tool-policy-prefix.test.ts packages/sdk/test/effect-policy.test.ts packages/sdk/test/policy-subject.test.ts packages/sdk/test/policy-snapshot.live.test.ts; ./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json --pretty false.

## Acceptance

Main reviewed the complete production diff and all new tests. Final Grok checks: 4 files / 65 tests and SDK build passed. Main public built-package checks passed canonical namespace and conjunctive behavior, invalid-prefix stable rejection, real Node disk operation refusal before approval and after denial, single dispatch after approval, and actual Run policy snapshot persistence across runtime restart with no model replay. Original source drift and outside-scope code differences were empty; two reviewed files integrated.

The first candidate did not reject non-string prefix values with the stable code; the final correction does. Main's first script accidentally used evaluate from the package root, which only exposes dryRun; this was corrected in the harness, with no export expansion. Real consumer app inline Skill loading and Native MCP coexistence remain consumer acceptance, not claimed by these policy-only tests.
