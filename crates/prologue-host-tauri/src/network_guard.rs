//! 出网的最后一道闸。判据必须和 JS 侧 `host/core/network-guard.ts` 一致：
//! 两边都挡，不是一边挡一边信另一边。

use prologue_host_contract::HostError;
use url::Url;

/// App 声明的放行。默认全拒——不声明就一次也出不去。
#[derive(Debug, Clone, Copy, Default)]
pub struct NetworkAllowance {
    pub model: bool,
    pub web: bool,
    /// 连外部 MCP 服务。**和 `web` 分开**：放行了网页不等于放行了 MCP
    /// ——前者是读一页公开内容，后者是让一个外部服务往这台机器上挂
    /// 一批能被模型点名的工具。
    pub mcp: bool,
    /// 本机回环要显式打开。开了才允许 loopback 地址，也才允许对回环用明文。
    pub loopback: bool,
}

impl NetworkAllowance {
    pub fn allows(&self, channel: &str) -> bool {
        match channel {
            "model" => self.model,
            "web" => self.web,
            "mcp" => self.mcp,
            // 认不出来的通道一律拒。**不给一个「默认放行」的兜底**——
            // 那样新加一条通道会在这一侧自动开着，而它该不该开是要当场
            // 想清楚的事。
            _ => false,
        }
    }
}

/// 过闸之后的目标。`origin` 用来核「密钥只能送给签发许可时那个来源」。
#[derive(Debug, Clone)]
pub struct CheckedTarget {
    pub url: Url,
    pub origin: String,
}

/// 重定向最多跟这么多跳。跟不完就失败，不无限跟。
pub const MAX_REDIRECTS: usize = 5;

fn denied(message: &'static str) -> HostError {
    HostError::new("NETWORK_TARGET_DENIED", message)
}

fn is_loopback_host(host: &str) -> bool {
    host == "localhost"
        || host == "::1"
        || host == "[::1]"
        || host.ends_with(".localhost")
        || host
            .parse::<std::net::Ipv4Addr>()
            .is_ok_and(|ip| ip.is_loopback())
}

/// 不该让请求打到的地址段。挡的是「用一个能过闸的名字把流量引到内网」，
/// 所以每一跳都要重新过——第一跳干净不代表重定向之后还干净。
fn is_private_host(host: &str) -> bool {
    if is_loopback_host(host) {
        return true;
    }
    if host == "0.0.0.0" {
        return true;
    }
    // IPv4 私网、链路本地（含云元数据地址）、CGNAT。
    if host.starts_with("10.") || host.starts_with("192.168.") || host.starts_with("169.254.") {
        return true;
    }
    let octets: Vec<&str> = host.split('.').collect();
    if octets.len() == 4 {
        if let (Ok(first), Ok(second)) = (octets[0].parse::<u8>(), octets[1].parse::<u8>()) {
            if first == 172 && (16..=31).contains(&second) {
                return true;
            }
            if first == 100 && (64..=127).contains(&second) {
                return true;
            }
        }
    }
    // IPv6 唯一本地地址（fc00::/7）与链路本地（fe80::/10）。
    let lower = host.to_ascii_lowercase();
    if lower.starts_with("fc") || lower.starts_with("fd") {
        return true;
    }
    if lower.starts_with("fe8")
        || lower.starts_with("fe9")
        || lower.starts_with("fea")
        || lower.starts_with("feb")
    {
        return true;
    }
    false
}

/// 一跳的地址闸。默认拒绝：明文、私网、回环都过不去，
/// 除非调用方显式打开了回环。
pub fn check_target(raw: &str, allowance: &NetworkAllowance) -> Result<CheckedTarget, HostError> {
    let url = Url::parse(raw).map_err(|_| denied("The request target was not a usable URL."))?;
    let host = url
        .host_str()
        .ok_or_else(|| denied("The request target had no host."))?
        .to_string();

    let loopback = is_loopback_host(&host);

    if url.scheme() != "https" {
        // 带着凭证的明文 HTTP 一律不行。唯一例外是显式放行的本机回环：
        // 本地模型服务通常没有证书，而流量不出这台机器。
        if !(url.scheme() == "http" && loopback && allowance.loopback) {
            return Err(denied(
                "Requests must use https; plaintext http is only allowed to explicitly enabled loopback.",
            ));
        }
    }

    if loopback && !allowance.loopback {
        return Err(denied(
            "Loopback egress is off by default; turn it on explicitly to reach a local service.",
        ));
    }

    if !loopback && is_private_host(&host) {
        return Err(denied(
            "The request target resolves into a private or link-local range.",
        ));
    }

    let origin = url.origin().ascii_serialization();
    Ok(CheckedTarget { url, origin })
}

/// 重定向之后的目标要重新过闸，而且**来源必须和签发许可时一致**。
/// 换了来源就不能把认证头带过去——那等于把密钥送给另一个主机。
pub fn check_redirect(
    location: &str,
    previous: &CheckedTarget,
    credential_origin: &str,
    allowance: &NetworkAllowance,
) -> Result<CheckedTarget, HostError> {
    let resolved = previous
        .url
        .join(location)
        .map_err(|_| denied("The redirect target was not a usable URL."))?;
    let next = check_target(resolved.as_str(), allowance)?;
    if next.origin != credential_origin {
        return Err(HostError::new(
            "NETWORK_CREDENTIAL_ORIGIN_MISMATCH",
            "The redirect points at a different origin than the one this credential permit was issued for.",
        ));
    }
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_loopback_does_not_allow_hostname_lookalikes() {
        let allowance = NetworkAllowance {
            model: true,
            loopback: true,
            ..Default::default()
        };
        for url in [
            "http://localhost:11434/v1",
            "http://model.localhost/v1",
            "http://127.0.0.1/v1",
            "http://127.2.3.4/v1",
            "http://[::1]/v1",
        ] {
            assert!(check_target(url, &allowance).is_ok(), "{url}");
            assert!(
                check_target(
                    url,
                    &NetworkAllowance {
                        model: true,
                        ..Default::default()
                    }
                )
                .is_err(),
                "{url}"
            );
        }
        for url in [
            "http://localhost.example.com/v1",
            "http://127.example.com/v1",
            "http://127.0.0.1.example.com/v1",
            "http://localhost@api.example.com/v1",
            "http://192.168.0.1/v1",
        ] {
            assert!(check_target(url, &allowance).is_err(), "{url}");
        }
    }
}
