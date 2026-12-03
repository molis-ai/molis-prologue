//! 对方拒绝的原因：闭集标签，和在本机把一小截拒绝正文归进去的那张短语表。
//!
//! 与 JS 侧 `host/core/network-guard.ts` 的 `classifyProviderRejection` 同一张表、同一个顺序。
//! 交出去的只有标签——对方原文不进错误消息、事件或日志。

use serde::{Deserialize, Serialize};

/// 读对方拒绝正文的上限：只够归类，不够搬运。
pub const PROVIDER_REJECTION_READ_BYTES: usize = 4096;

/// 这几种拒绝的正文说得出「为什么」（窗口装不下、额度用完、模型不存在、鉴权失败……），值得读一小截归类。
pub const REASON_READ_STATUSES: [u16; 7] = [400, 401, 403, 404, 413, 422, 429];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderReason {
    ContextOverflow,
    QuotaExceeded,
    ModelNotFound,
    ParamUnsupported,
    AuthInvalid,
}

impl ProviderReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ContextOverflow => "context-overflow",
            Self::QuotaExceeded => "quota-exceeded",
            Self::ModelNotFound => "model-not-found",
            Self::ParamUnsupported => "param-unsupported",
            Self::AuthInvalid => "auth-invalid",
        }
    }
}

/// 先排的先判：溢出最具体，`is not supported` 这类最泛，放在最后。
const PHRASES: &[(ProviderReason, &[&str])] = &[
    (
        ProviderReason::ContextOverflow,
        &[
            "context_length_exceeded",
            "context length",
            "context window",
            "maximum context",
            "prompt is too long",
            "input is too long",
            "too many tokens",
            "maximum number of tokens",
        ],
    ),
    (
        ProviderReason::ModelNotFound,
        &[
            "model_not_found",
            "model not found",
            "unknown model",
            "no such model",
            "invalid model",
        ],
    ),
    (
        ProviderReason::QuotaExceeded,
        &[
            "insufficient_quota",
            "exceeded your current quota",
            "quota exceeded",
            "credit balance",
            "billing_hard_limit",
            "billing hard limit",
            "billing_not_active",
            "billing_disabled",
            "billing limit",
        ],
    ),
    (
        ProviderReason::AuthInvalid,
        &[
            "invalid_api_key",
            "invalid api key",
            "incorrect api key",
            "api key not valid",
            "authentication_error",
            "permission_denied",
            "unauthorized",
        ],
    ),
    (
        ProviderReason::ParamUnsupported,
        &[
            "unsupported_parameter",
            "unsupported parameter",
            "unsupported_value",
            "unknown parameter",
            "unrecognized request argument",
            "extra inputs are not permitted",
            "is not supported",
        ],
    ),
];

fn is_word(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

/// OpenAI 那句「The model `x` does not exist」：模型名夹在中间，单靠短语对不上。
/// 与 JS 的 `/\bmodel\b[^.]{0,120}\bdoes not exist\b/` 同义。
fn names_a_missing_model(said: &[char]) -> bool {
    const MODEL: [char; 5] = ['m', 'o', 'd', 'e', 'l'];
    let tail: Vec<char> = "does not exist".chars().collect();
    let boundary =
        |at: usize| at == 0 || at >= said.len() || !is_word(said[at - 1]) || !is_word(said[at]);
    for start in 0..said.len().saturating_sub(MODEL.len() - 1) {
        let end = start + MODEL.len();
        if said[start..end] != MODEL || !boundary(start) || !boundary(end) {
            continue;
        }
        for gap in 0..=120 {
            let at = end + gap;
            if at > said.len() {
                break;
            }
            if gap > 0 && said[at - 1] == '.' {
                break;
            }
            let stop = at + tail.len();
            if stop <= said.len() && said[at..stop] == tail[..] && boundary(at) && boundary(stop) {
                return true;
            }
        }
    }
    false
}

/// 把对方一小截拒绝文字归进闭集。**只在本机判**，交出去的只有标签；归不进来就是 `None`——
/// 不把一次普通的 400 猜成溢出，否则一次抖动就会压掉半段历史。
pub fn classify_provider_rejection(text: &str) -> Option<ProviderReason> {
    let said: String = text
        .chars()
        .take(PROVIDER_REJECTION_READ_BYTES)
        .collect::<String>()
        .to_lowercase();
    for (reason, phrases) in PHRASES {
        if phrases.iter().any(|phrase| said.contains(phrase)) {
            return Some(*reason);
        }
    }
    let chars: Vec<char> = said.chars().collect();
    names_a_missing_model(&chars).then_some(ProviderReason::ModelNotFound)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_like_the_js_table() {
        assert_eq!(
            classify_provider_rejection(r#"{"error":{"code":"context_length_exceeded"}}"#),
            Some(ProviderReason::ContextOverflow)
        );
        assert_eq!(
            classify_provider_rejection(
                "The model `gpt-9` does not exist or you do not have access"
            ),
            Some(ProviderReason::ModelNotFound)
        );
        assert_eq!(
            classify_provider_rejection("The model. It does not exist"),
            None
        );
        assert_eq!(
            classify_provider_rejection("Parameter `foo` is not supported"),
            Some(ProviderReason::ParamUnsupported)
        );
        // Transient 429 rate limits linking to a billing settings URL must not be misclassified as quota-exceeded.
        assert_eq!(
            classify_provider_rejection(
                "Rate limit reached; visit https://platform.example.com/settings/billing to upgrade."
            ),
            None
        );
        assert_eq!(
            classify_provider_rejection(r#"{"error":{"code":"billing_hard_limit_reached"}}"#),
            Some(ProviderReason::QuotaExceeded)
        );
        assert_eq!(classify_provider_rejection("bad request"), None);
    }
}
