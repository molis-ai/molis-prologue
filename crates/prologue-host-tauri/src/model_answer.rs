//! 从服务商的答复里只读 App 点了名的那几个字段（与 Node Host `host/core/model-answer.ts` 同一口径）。
//!
//! 对方原文不出 Host：响应头按名字读，拒绝正文只取点了名的标量，超长的不截、当没有。

use std::collections::BTreeMap;

use hyper::header::{HeaderMap, HeaderName};
use prologue_host_contract::{HostError, ModelAnswer, ModelAnswerFields};

const MAX_ANSWER_FIELDS: usize = 16;
const MAX_ANSWER_FIELD_CHARS: usize = 256;
/// 带着钥匙、会话或质询的头。点它们是拒绝，不是略过。
const PRIVATE_HEADERS: [&str; 10] = [
    "authorization",
    "www-authenticate",
    "authentication-info",
    "set-cookie",
    "set-cookie2",
    "cookie",
    "x-api-key",
    "api-key",
    "x-goog-api-key",
    "x-subscription-token",
];

fn within_limit(text: &str) -> bool {
    text.encode_utf16().count() <= MAX_ANSWER_FIELD_CHARS
}

fn is_header(name: &str) -> bool {
    HeaderName::from_bytes(name.as_bytes()).is_ok()
        && !PRIVATE_HEADERS.contains(&name)
        && !name.starts_with("proxy-")
}

fn is_path(path: &str) -> bool {
    path.split('.').count() <= 3
        && path.split('.').all(|key| {
            !key.is_empty()
                && key
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
        })
}

/// App 交来的名字先核一遍。头一律按小写比。
pub(crate) fn checked(mut asked: ModelAnswerFields) -> Result<ModelAnswerFields, HostError> {
    for name in &mut asked.headers {
        name.make_ascii_lowercase();
    }
    let holds = asked.headers.len() <= MAX_ANSWER_FIELDS
        && asked.rejection.len() <= MAX_ANSWER_FIELDS
        && asked
            .headers
            .iter()
            .all(|name| within_limit(name) && is_header(name))
        && asked
            .rejection
            .iter()
            .all(|path| within_limit(path) && is_path(path));
    if holds {
        Ok(asked)
    } else {
        Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "The model answer fields name something that cannot be read.",
        ))
    }
}

/// `body`：拒绝正文有界的那一截，只在这里解析。`secret`：这次用的钥匙——对方在「钥匙不对」那类答复里会把它
/// 重复一遍，带着它的值一律当没有。
pub(crate) fn read(
    asked: &ModelAnswerFields,
    status: u16,
    headers: &HeaderMap,
    secret: &str,
    body: Option<&[u8]>,
) -> ModelAnswer {
    let mut answer = ModelAnswer {
        status,
        headers: BTreeMap::new(),
        rejection: BTreeMap::new(),
    };
    // 粘贴时带上的首尾空白不会发出去，对方回显的是去掉之后的那一把。
    let secret = secret.trim();
    let holds = |text: &str| within_limit(text) && (secret.is_empty() || !text.contains(secret));
    for name in &asked.headers {
        // 重复的头拼成一条；有一条读不成文字，就整条当没有。
        let values: Option<Vec<&str>> = headers
            .get_all(name.as_str())
            .iter()
            .map(|value| value.to_str().ok())
            .collect();
        if let Some(values) = values.filter(|values| !values.is_empty()) {
            let value = values.join(", ");
            if holds(&value) {
                answer.headers.insert(name.clone(), value);
            }
        }
    }
    // 截断了的、不是 JSON 的：哪个字段都说不出来。
    let parsed = body
        .filter(|_| !asked.rejection.is_empty())
        .map(|bytes| bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
        .and_then(|bytes| {
            serde_json::from_str::<serde_json::Value>(&String::from_utf8_lossy(bytes)).ok()
        });
    for path in &asked.rejection {
        let found = path
            .split('.')
            .try_fold(parsed.as_ref(), |at, key| {
                at.and_then(|value| value.as_object())
                    .map(|object| object.get(key))
            })
            .flatten();
        let Some(value) = found else { continue };
        let scalar = match value {
            serde_json::Value::Bool(_) | serde_json::Value::Number(_) => true,
            serde_json::Value::String(text) => holds(text),
            _ => false,
        };
        if scalar {
            answer.rejection.insert(path.clone(), value.clone());
        }
    }
    answer
}

#[cfg(test)]
mod tests {
    use super::*;
    use hyper::header::HeaderValue;

    fn fields(headers: &[&str], rejection: &[&str]) -> ModelAnswerFields {
        ModelAnswerFields {
            headers: headers.iter().map(|one| one.to_string()).collect(),
            rejection: rejection.iter().map(|one| one.to_string()).collect(),
        }
    }

    #[test]
    fn reads_only_the_named_fields() {
        let mut headers = HeaderMap::new();
        headers.insert("x-gateway-max", HeaderValue::from_static("4096"));
        headers.insert("x-gateway-trace", HeaderValue::from_static("private"));
        let asked = checked(fields(
            &["X-Gateway-Max", "x-absent"],
            &["code", "retryable", "error.kind", "error", "long", "list"],
        ))
        .expect("names hold");
        let body = format!(
            r#"{{"code":"busy","retryable":true,"detail":"private","error":{{"kind":7,"message":"private"}},"long":"{}","list":[1]}}"#,
            "x".repeat(300)
        );
        let answer = read(&asked, 429, &headers, "", Some(body.as_bytes()));
        assert_eq!(
            serde_json::to_value(&answer).unwrap(),
            serde_json::json!({ "status": 429, "headers": { "x-gateway-max": "4096" },
                "rejection": { "code": "busy", "retryable": true, "error.kind": 7 } })
        );
        assert!(
            read(&asked, 429, &headers, "", Some(&body.as_bytes()[..40]))
                .rejection
                .is_empty()
        );
        assert!(read(&asked, 200, &headers, "", None).rejection.is_empty());
    }

    #[test]
    fn a_value_that_repeats_the_key_never_leaves() {
        let mut headers = HeaderMap::new();
        headers.insert("x-debug", HeaderValue::from_static("9f8a7b6c5d4e"));
        let asked = checked(fields(&["x-debug"], &["error.message", "code"])).expect("names hold");
        let body = br#"{"code":"bad_key","error":{"message":"Incorrect key: 9f8a7b6c5d4e"}}"#;
        let answer = read(&asked, 401, &headers, " 9f8a7b6c5d4e ", Some(body));
        assert!(answer.headers.is_empty());
        assert_eq!(
            serde_json::to_value(&answer.rejection).unwrap(),
            serde_json::json!({ "code": "bad_key" })
        );
    }

    #[test]
    fn a_body_with_a_mark_or_a_broken_byte_is_still_read() {
        let asked = checked(fields(&[], &["code"])).expect("names hold");
        for body in [
            b"\xef\xbb\xbf{\"code\":\"busy\"}".as_slice(),
            b"{\"code\":\"busy\",\"detail\":\"\xff\"}".as_slice(),
        ] {
            let answer = read(&asked, 429, &HeaderMap::new(), "", Some(body));
            assert_eq!(answer.rejection["code"], "busy");
        }
    }

    #[test]
    fn refuses_names_that_carry_a_key_or_are_no_field() {
        for asked in [
            fields(&["Authorization"], &[]),
            fields(&["set-cookie"], &[]),
            fields(&["X-Goog-Api-Key"], &[]),
            fields(&["proxy-authenticate"], &[]),
            fields(&["two words"], &[]),
            fields(&["x-one"; 17], &[]),
            fields(&[], &["a.b.c.d"]),
            fields(&[], &["a..b"]),
        ] {
            assert_eq!(
                checked(asked).unwrap_err().code(),
                "RUNTIME_OPTIONS_INVALID"
            );
        }
    }
}
