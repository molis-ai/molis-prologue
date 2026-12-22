//! 出网的最后一道闸。判据必须和 JS 侧 `host/core/network-guard.ts` 一致：
//! 两边都挡，不是一边挡一边信另一边。

use prologue_host_contract::{HostError, NetworkChannel};
use std::net::{IpAddr, SocketAddr};
use url::{Host, Url};

/// App 声明的放行。默认全拒——不声明就一次也出不去。
#[derive(Debug, Clone, Copy, Default)]
pub struct NetworkAllowance {
    pub model: bool,
    pub web: bool,
    /// 连外部 MCP 服务。**和 `web` 分开**：放行了网页不等于放行了 MCP
    /// ——前者是读一页公开内容，后者是让一个外部服务往这台机器上挂
    /// 一批能被模型点名的工具。
    pub mcp: bool,
    /// 让钩子往外发。**和上面几条都分开**：放行了网页不等于放行了把这台机器上
    /// 正在发生的事（哪个工具、什么输入）送出去。地址闸和别的通道同一道。
    pub hook: bool,
    /// 本机回环要显式打开。开了才允许 loopback 地址，也才允许对回环用明文。
    pub loopback: bool,
    /// Calculated for a single URL. Never accepted from the IPC caller.
    pub named_lan: bool,
}

impl NetworkAllowance {
    /// 通道是闭集（线上解不出来的通道名在反序列化时就失败），每一条都要显式放行。
    pub fn allows(&self, channel: NetworkChannel) -> bool {
        match channel {
            NetworkChannel::Model => self.model,
            NetworkChannel::Web => self.web,
            NetworkChannel::Mcp => self.mcp,
            NetworkChannel::Hook => self.hook,
        }
    }

    /// 这一条通道的地址闸按哪份放行算。**网页通道不吃回环开关**：App 为本机模型 / MCP
    /// 开的 `loopback` 是整台 Runtime 的，网页抓取是模型能点名任意网址的那条路——吃了
    /// 这个开关，一页被注入的网页就能让模型去读本机服务。与 JS 侧 `channelAllowance` 一致。
    pub fn for_channel(self, channel: NetworkChannel) -> Self {
        if matches!(channel, NetworkChannel::Web) {
            Self {
                loopback: false,
                ..self
            }
        } else {
            self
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

fn normalized(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(ip),
        _ => ip,
    }
}

/// Trusted configuration is matched against the URL, never a DNS alias.
pub(crate) fn listed(url: &Url, hosts: &[String], require_port: bool) -> bool {
    let (Some(host), Some(port)) = (url.host_str(), url.port_or_known_default()) else {
        return false;
    };
    let authority = format!("{host}:{port}");
    hosts.iter().map(|s| s.trim()).any(|s| {
        authority.eq_ignore_ascii_case(s) || (!require_port && host.eq_ignore_ascii_case(s))
    })
}

impl NetworkAllowance {
    pub(crate) fn at_url(
        mut self,
        url: &Url,
        hosts: &[String],
        local: bool,
        private: bool,
    ) -> Self {
        let loopback = is_loopback_url(url);
        let named = listed(url, hosts, loopback);
        self.loopback = local && loopback && (self.loopback || named);
        self.named_lan = private && named && !loopback;
        self
    }
}

fn lan(ip: IpAddr) -> bool {
    match normalized(ip) {
        IpAddr::V4(v) => {
            let [a, b, _, _] = v.octets();
            (v.is_private() || (a == 100 && (64..=127).contains(&b)))
                && v.octets() != [100, 100, 100, 200]
        }
        IpAddr::V6(v) => {
            v.is_unique_local() && v.segments() != [0xfd00, 0x0ec2, 0, 0, 0, 0, 0, 0x254]
        }
    }
}

/// Public unicast only: private, shared, loopback, link-local, protocol, documentation, 6to4 relay, multicast and reserved ranges are not.
/// The Node Host's `network-guard.ts` is the same rule; both read one set of verdicts in their tests.
fn is_public_v4(ip: std::net::Ipv4Addr) -> bool {
    match ip.octets() {
        [0 | 10 | 127 | 224..=255, ..] => false,
        [100, b, ..] => !(64..=127).contains(&b),
        [169, b, ..] => b != 254,
        [172, b, ..] => !(16..=31).contains(&b),
        [192, 168, ..] | [192, 0, 0 | 2, _] | [192, 88, 99, _] => false,
        [198, 51, 100, _] | [203, 0, 113, _] => false,
        _ => true,
    }
}

/// `2000::/3` without documentation and the blocks that carry an IPv4 address inside (6to4 `2002::/16`, Teredo's `2001::/23`).
fn is_public_v6(ip: std::net::Ipv6Addr) -> bool {
    match ip.segments() {
        [0x2002 | 0x3fff, ..] | [0x2001, 0..=0x1ff | 0xdb8, ..] => false,
        [head, ..] => (0x2000..=0x3fff).contains(&head),
    }
}

fn check_ip(ip: IpAddr, allowance: &NetworkAllowance) -> Result<(), HostError> {
    let ip = normalized(ip);
    if ip.is_loopback() {
        return if allowance.loopback {
            Ok(())
        } else {
            Err(denied("Loopback egress is off by default."))
        };
    }
    if allowance.named_lan && lan(ip) {
        return Ok(());
    }
    let private = match ip {
        IpAddr::V4(ip) => !is_public_v4(ip),
        IpAddr::V6(ip) => !is_public_v6(ip),
    };
    // 198.18/15 remains usable for VPN fake-IP routing, as in the Node Host.
    if private {
        return Err(denied(
            "The request target resolves into a private or link-local range.",
        ));
    }
    Ok(())
}

fn loopback_name(host: &str) -> bool {
    host == "localhost" || host.ends_with(".localhost")
}

/// 这个地址写出来就是本机回环（名字或字面 IP）。纯分类，不放行任何东西。
pub fn is_loopback_url(url: &Url) -> bool {
    match url.host() {
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => normalized(ip.into()).is_loopback(),
        Some(Host::Domain(host)) => loopback_name(host),
        None => false,
    }
}

fn checked_addresses(
    addresses: Vec<SocketAddr>,
    allowance: &NetworkAllowance,
    plaintext_http: bool,
) -> Result<Vec<SocketAddr>, HostError> {
    if addresses.is_empty() {
        return Err(denied("The request target did not resolve to any address."));
    }
    for address in &addresses {
        check_ip(address.ip(), allowance)?;
        if plaintext_http
            && !normalized(address.ip()).is_loopback()
            && !(allowance.named_lan && lan(address.ip()))
        {
            return Err(denied(
                "Plaintext HTTP requires authorized loopback or named LAN addresses.",
            ));
        }
    }
    Ok(addresses)
}

/// Resolve once per hop; the HTTP client must use these exact addresses.
/// Cancellation and the call's remaining deadline wrap this future at dispatch.
pub async fn resolve_target(
    target: &CheckedTarget,
    allowance: &NetworkAllowance,
) -> Result<Vec<SocketAddr>, HostError> {
    let port = target
        .url
        .port_or_known_default()
        .ok_or_else(|| denied("The request target has no port."))?;
    let addresses = match target
        .url
        .host()
        .ok_or_else(|| denied("The request target had no host."))?
    {
        Host::Ipv4(ip) => vec![SocketAddr::new(ip.into(), port)],
        Host::Ipv6(ip) => vec![SocketAddr::new(ip.into(), port)],
        Host::Domain(host) => tokio::net::lookup_host((host, port))
            .await
            // 解析失败不是地址闸的拒绝：可以再试、可以换备选（与 Node 侧同一个码）。
            .map_err(|_| {
                HostError::new(
                    "NETWORK_RESOLVE_FAILED",
                    "The request target could not be resolved.",
                )
            })?
            .collect(),
    };
    checked_addresses(addresses, allowance, target.url.scheme() == "http")
}

/// 改图下载某一跳的放行口径。回环只许回到准备时核过的那一个来源（原模型来源，
/// `loopback_at_prepare` 说准备时是否核过回环）——**按来源判，不按名字**：同一台机器上
/// 别的端口、解析到 127.0.0.1 的公网写法名字都不是它。其余通道和放行照当前声明。
pub fn image_hop_allowance(
    current: NetworkAllowance,
    loopback_at_prepare: bool,
    model_origin: &str,
    hop_origin: &str,
) -> NetworkAllowance {
    NetworkAllowance {
        loopback: loopback_at_prepare && hop_origin == model_origin,
        ..current
    }
}

/// 一跳的地址闸。默认拒绝：明文、私网、回环都过不去，
/// 除非调用方显式打开了回环。
pub fn check_target(raw: &str, allowance: &NetworkAllowance) -> Result<CheckedTarget, HostError> {
    let url = Url::parse(raw).map_err(|_| denied("The request target was not a usable URL."))?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err(denied("Credentials cannot be embedded in a request URL."));
    }
    let loopback = match url
        .host()
        .ok_or_else(|| denied("The request target had no host."))?
    {
        Host::Ipv4(ip) => {
            check_ip(ip.into(), allowance)?;
            ip.is_loopback()
        }
        Host::Ipv6(ip) => {
            check_ip(ip.into(), allowance)?;
            normalized(ip.into()).is_loopback()
        }
        Host::Domain(host) => loopback_name(host),
    };

    if url.scheme() != "https" {
        let local = loopback && allowance.loopback;
        let private = allowance.named_lan
            && match url.host() {
                Some(Host::Ipv4(ip)) => lan(ip.into()),
                Some(Host::Ipv6(ip)) => lan(ip.into()),
                Some(Host::Domain(_)) => true,
                None => false,
            };
        if !(url.scheme() == "http" && (local || private)) {
            return Err(denied(
                "Plaintext HTTP requires authorized loopback or named LAN addresses.",
            ));
        }
    }

    if loopback && !allowance.loopback {
        return Err(denied(
            "Loopback egress is off by default; turn it on explicitly to reach a local service.",
        ));
    }

    let origin = url.origin().ascii_serialization();
    Ok(CheckedTarget { url, origin })
}

/// 重定向之后的目标要重新过闸，而且**来源必须和签发许可时一致**。
/// 换了来源就不能把认证头带过去——那等于把密钥送给另一个主机。
///
/// `credential_origin` 是 `None` 只给改图下载：那一次一个头都不带，换来源（图床、CDN）
/// 没有东西可泄，但每一跳照样过地址闸——一个 302 不能把它引到元数据地址。
pub fn check_redirect(
    location: &str,
    previous: &CheckedTarget,
    credential_origin: Option<&str>,
    allowance: &NetworkAllowance,
) -> Result<CheckedTarget, HostError> {
    let resolved = previous
        .url
        .join(location)
        .map_err(|_| denied("The redirect target was not a usable URL."))?;
    let next = check_target(resolved.as_str(), allowance)?;
    let Some(credential_origin) = credential_origin else {
        return Ok(next);
    };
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

    /// The same verdicts the Node Host's `host-network.test.ts` reads: either side answering differently turns red.
    #[test]
    fn public_address_verdicts_match_the_node_host() {
        let verdicts: serde_json::Value =
            serde_json::from_str(include_str!("../tests/fixtures/host-floor-verdicts.json"))
                .unwrap();
        let addresses = |kind: &str| -> Vec<IpAddr> {
            serde_json::from_value::<Vec<String>>(verdicts["addresses"][kind].clone())
                .unwrap()
                .iter()
                .map(|raw| raw.parse().unwrap())
                .collect()
        };
        let allowance = NetworkAllowance::default();
        for ip in addresses("refused") {
            assert!(check_ip(ip, &allowance).is_err(), "{ip} must be refused");
        }
        for ip in addresses("accepted") {
            assert!(check_ip(ip, &allowance).is_ok(), "{ip} must be accepted");
        }
    }

    #[test]
    fn sys16_parses_ips_and_checks_every_resolved_address() {
        let allowance = NetworkAllowance::default();
        for raw in [
            "https://[fd00::1]",
            "https://[fe80::1]",
            "https://[::ffff:10.0.0.1]",
            "https://[::ffff:127.0.0.1]",
            "https://[::]",
            "https://100.64.0.1",
            "https://169.254.169.254",
            "https://0.1.2.3",
            "https://240.0.0.1",
            "https://[64:ff9b::127.0.0.1]",
        ] {
            assert!(check_target(raw, &allowance).is_err(), "{raw}");
        }
        for raw in [
            "https://fc.example.com",
            "https://fe80.example.com",
            "https://[2606:4700:4700::1111]",
            "https://198.18.0.58",
        ] {
            assert!(check_target(raw, &allowance).is_ok(), "{raw}");
        }
        assert!(checked_addresses(vec![], &allowance, false).is_err());
        assert!(
            checked_addresses(
                vec![
                    "1.1.1.1:443".parse().unwrap(),
                    "[::ffff:192.168.1.2]:443".parse().unwrap()
                ],
                &allowance,
                false
            )
            .is_err()
        );
        let with_loopback = NetworkAllowance {
            loopback: true,
            ..allowance
        };
        assert!(
            checked_addresses(
                vec!["[::ffff:127.0.0.1]:80".parse().unwrap()],
                &with_loopback,
                true
            )
            .is_ok()
        );
        // Plaintext HTTP (e.g. http://evil.localhost) must never resolve to a public IP.
        assert!(
            checked_addresses(vec!["1.1.1.1:80".parse().unwrap()], &with_loopback, true).is_err()
        );
    }

    #[test]
    fn named_lan_requires_every_resolved_address_and_the_requested_port() {
        let url = Url::parse("http://docs.example:8111/").unwrap();
        let allow = NetworkAllowance {
            loopback: true,
            ..Default::default()
        };
        let named = allow.at_url(&url, &["docs.example:8111".into()], true, true);
        assert!(check_target(url.as_str(), &named).is_ok());
        let addr = "10.0.0.7:8111".parse().unwrap();
        assert!(checked_addresses(vec![addr], &named, true).is_ok());
        for other in [
            "127.0.0.1:8111",
            "169.254.169.254:8111",
            "100.100.100.200:8111",
            "[fd00:ec2::254]:8111",
            "1.1.1.1:8111",
        ] {
            assert!(checked_addresses(vec![addr, other.parse().unwrap()], &named, true).is_err());
        }
        let other = allow.at_url(&url, &["docs.example:8112".into()], true, true);
        assert!(check_target(url.as_str(), &other).is_err());
    }

    #[test]
    fn web_channel_never_takes_the_loopback_allowance() {
        let allowance = NetworkAllowance {
            model: true,
            web: true,
            mcp: false,
            hook: false,
            loopback: true,
            named_lan: false,
        };
        assert!(
            check_target(
                "http://127.0.0.1:8080/x",
                &allowance.for_channel(NetworkChannel::Model)
            )
            .is_ok()
        );
        for url in [
            "http://127.0.0.1:8080/x",
            "https://127.0.0.1/x",
            "https://localhost/x",
            "https://169.254.169.254/latest",
            "https://10.0.0.5/x",
        ] {
            assert!(
                check_target(url, &allowance.for_channel(NetworkChannel::Web)).is_err(),
                "{url}"
            );
        }
    }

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

    #[test]
    fn every_channel_needs_its_own_allowance() {
        let only_web = NetworkAllowance {
            web: true,
            ..Default::default()
        };
        assert!(only_web.allows(NetworkChannel::Web));
        assert!(!only_web.allows(NetworkChannel::Hook));
        assert!(!only_web.allows(NetworkChannel::Mcp));
        let hook = NetworkAllowance {
            hook: true,
            ..Default::default()
        };
        assert!(hook.allows(NetworkChannel::Hook));
        assert!(!hook.allows(NetworkChannel::Model));
    }

    #[test]
    fn credential_free_redirects_still_pass_the_address_gate() {
        let allowance = NetworkAllowance::default();
        let first = check_target("https://images.example.com/a.png", &allowance).unwrap();
        // 换来源可以（没有头可泄），换到元数据地址不行。
        assert!(check_redirect("https://cdn.example.net/a.png", &first, None, &allowance).is_ok());
        for bad in [
            "https://169.254.169.254/latest/meta-data",
            "http://cdn.example.net/a.png",
            "https://127.0.0.1/a.png",
            "https://10.0.0.8/a.png",
        ] {
            assert!(
                check_redirect(bad, &first, None, &allowance).is_err(),
                "{bad}"
            );
        }
        // 带钥匙的那一次换来源照旧失败。
        assert_eq!(
            check_redirect(
                "https://cdn.example.net/a.png",
                &first,
                Some(&first.origin),
                &allowance
            )
            .unwrap_err()
            .code(),
            "NETWORK_CREDENTIAL_ORIGIN_MISMATCH"
        );
    }

    #[test]
    fn image_hops_take_loopback_only_back_to_the_model_origin() {
        let current = NetworkAllowance {
            model: true,
            loopback: true,
            ..Default::default()
        };
        let model = "http://127.0.0.1:11434";
        // 一个公网写法的名字解析进回环：这一跳不是原模型来源，回环不放。
        let hop = check_target(
            "https://loop.example/x.png",
            &image_hop_allowance(current, true, model, "https://loop.example"),
        )
        .unwrap();
        let elsewhere = image_hop_allowance(current, true, model, &hop.origin);
        assert!(!elsewhere.loopback);
        assert!(
            checked_addresses(vec!["127.0.0.1:443".parse().unwrap()], &elsewhere, false).is_err()
        );
        // 同一台机器上别的端口也不是它。
        assert!(
            check_target(
                "http://127.0.0.1:8080/x.png",
                &image_hop_allowance(current, true, model, "http://127.0.0.1:8080")
            )
            .is_err()
        );
        // 回到原模型来源：照准备时核过的放行。
        let back = image_hop_allowance(current, true, model, model);
        assert!(back.loopback);
        assert!(checked_addresses(vec!["127.0.0.1:11434".parse().unwrap()], &back, true).is_ok());
        // 准备时没核过回环（图片在公网）：哪一跳都不放回环。
        assert!(!image_hop_allowance(current, false, model, model).loopback);
    }
}
