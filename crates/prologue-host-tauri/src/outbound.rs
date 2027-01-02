//! Single HTTP transport for the native Host. Only the trusted proxy address
//! may need another name lookup. Targets are already checked and resolved.
use crate::HostNetworkConfig;
use base64::Engine;
use http_body_util::Full;
use hyper::{
    Method, Request,
    body::{Bytes, Incoming},
    client::conn::http1,
    header::{HOST, HeaderMap, HeaderValue, PROXY_AUTHORIZATION},
};
use hyper_util::rt::TokioIo;
use prologue_host_contract::{CertificateTrust, EgressProxy, EnterpriseNetworkDeclaration};
use std::{io, net::SocketAddr, sync::Arc};
use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpStream,
};
use tokio_rustls::{
    TlsConnector,
    rustls::{
        ClientConfig, RootCertStore,
        pki_types::{CertificateDer, ServerName, pem::PemObject},
    },
};
use url::{Position, Url};
use zeroize::Zeroizing;

pub type Response = hyper::Response<Incoming>;
pub(crate) trait Transport: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Transport for T {}
type Socket = Box<dyn Transport>;
type Body = Full<Bytes>;

fn invalid() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidInput,
        "Invalid Host network configuration.",
    )
}
fn failed<E>(_: E) -> io::Error {
    io::Error::other("The outbound connection failed.")
}

#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyConfig {
    url: String,
    #[serde(default)]
    no_proxy: Vec<String>,
}

struct Proxy {
    host: String,
    port: u16,
    auth: Option<HeaderValue>,
}
impl Proxy {
    fn parse(text: &str) -> io::Result<Self> {
        let url = Url::parse(text).map_err(|_| invalid())?;
        if url.scheme() != "http" {
            return Err(invalid());
        }
        let auth = if url.username().is_empty() {
            None
        } else {
            let decode = |v: &str| {
                percent_encoding::percent_decode_str(v)
                    .decode_utf8()
                    .map(|s| s.into_owned())
                    .map_err(|_| invalid())
            };
            let user = Zeroizing::new(decode(url.username())?);
            let password = Zeroizing::new(decode(url.password().unwrap_or_default())?);
            let pair = Zeroizing::new(format!("{}:{}", user.as_str(), password.as_str()));
            let token =
                Zeroizing::new(base64::engine::general_purpose::STANDARD.encode(pair.as_bytes()));
            let mut header = HeaderValue::from_str(&format!("Basic {}", token.as_str()))
                .map_err(|_| invalid())?;
            header.set_sensitive(true);
            Some(header)
        };
        Ok(Self {
            host: hostname(&url).to_owned(),
            port: url.port_or_known_default().ok_or_else(invalid)?,
            auth,
        })
    }
    fn from_env(value: Option<String>) -> Option<Self> {
        let text = value?;
        if text.contains("://") {
            Self::parse(&text).ok()
        } else {
            Self::parse(&format!("http://{text}")).ok()
        }
    }
    async fn stream(&self) -> io::Result<TcpStream> {
        TcpStream::connect((self.host.as_str(), self.port)).await
    }
    fn authorize(&self, headers: &mut HeaderMap) {
        if let Some(auth) = &self.auth {
            headers.insert(PROXY_AUTHORIZATION, auth.clone());
        }
    }
    async fn tunnel(&self, address: SocketAddr) -> io::Result<Socket> {
        let authority = address.to_string();
        let mut req = Request::connect(authority.as_str())
            .header(HOST, authority.as_str())
            .body(Body::default())
            .map_err(failed)?;
        self.authorize(req.headers_mut());
        let (mut sender, conn) = http1::handshake(TokioIo::new(self.stream().await?))
            .await
            .map_err(failed)?;
        let _driver = Driver(tokio::spawn(async move {
            let _ = conn.with_upgrades().await;
        }));
        let response = sender.send_request(req).await.map_err(failed)?;
        if !response.status().is_success() {
            return Err(failed(()));
        }
        Ok(Box::new(TokioIo::new(
            hyper::upgrade::on(response).await.map_err(failed)?,
        )))
    }
}

fn hostname(url: &Url) -> &str {
    url.host_str().unwrap_or_default().trim_matches(['[', ']'])
}
fn bypasses(host: &str, entry: &str) -> bool {
    let entry = entry.trim().to_lowercase();
    let name = if let Some(raw) = entry.strip_prefix('[') {
        raw.split(']').next().unwrap_or_default()
    } else if entry.matches(':').count() == 1 {
        entry.split(':').next().unwrap_or_default()
    } else {
        entry.as_str()
    };
    let name = if name.starts_with("*.") {
        name.trim_start_matches('*')
    } else {
        name
    };
    if name == "*" {
        return true;
    }
    let suffix = name.trim_start_matches('.');
    if suffix.is_empty() {
        return false;
    }
    host == name || host.strip_suffix(suffix).is_some_and(|s| s.ends_with('.'))
}

pub struct Outbound {
    http: Option<Proxy>,
    https: Option<Proxy>,
    excluded: Vec<String>,
    pub declaration: EnterpriseNetworkDeclaration,
    tls: TlsConnector,
}

impl Outbound {
    pub fn new(config: &HostNetworkConfig) -> io::Result<Self> {
        Self::from_env(config, |key| std::env::var(key).ok())
    }
    fn from_env(
        config: &HostNetworkConfig,
        env: impl Fn(&str) -> Option<String>,
    ) -> io::Result<Self> {
        let read = |keys: &[&str]| {
            keys.iter().find_map(|k| {
                env(k)
                    .map(|v| v.trim().to_owned())
                    .filter(|v| !v.is_empty())
            })
        };
        let (http, https, excluded, source) = if let Some(proxy) = &config.proxy {
            (
                Some(Proxy::parse(&proxy.url)?),
                Some(Proxy::parse(&proxy.url)?),
                proxy.no_proxy.clone(),
                EgressProxy::Configured,
            )
        } else {
            let all = read(&["all_proxy", "ALL_PROXY"]);
            let http = Proxy::from_env(read(&["http_proxy"]).or_else(|| all.clone()));
            let https = Proxy::from_env(read(&["https_proxy", "HTTPS_PROXY"]).or(all));
            let source = if http.is_some() || https.is_some() {
                EgressProxy::System
            } else {
                EgressProxy::None
            };
            let excluded = read(&["no_proxy", "NO_PROXY"])
                .unwrap_or_default()
                .split(',')
                .map(str::trim)
                .filter(|entry| !entry.is_empty())
                .map(str::to_owned)
                .collect();
            (http, https, excluded, source)
        };
        let mut roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let bundled = roots.len();
        let mut load = |file: &str| -> io::Result<()> {
            let pem = std::fs::read(file).map_err(|_| invalid())?;
            let before = roots.len();
            for cert in CertificateDer::pem_slice_iter(&pem) {
                roots
                    .add(cert.map_err(|_| invalid())?)
                    .map_err(|_| invalid())?;
            }
            if roots.len() == before {
                return Err(invalid());
            }
            Ok(())
        };
        if let Some(path) = &config.extra_ca_file {
            load(path)?
        } else {
            for var in ["SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"] {
                if let Some(path) = read(&[var]) {
                    let _ = load(&path);
                }
            }
        }
        let trust = if roots.len() > bundled {
            CertificateTrust::BundledExtra
        } else {
            CertificateTrust::Bundled
        };
        let tls = ClientConfig::builder_with_provider(Arc::new(
            tokio_rustls::rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .map_err(failed)?
        .with_root_certificates(roots)
        .with_no_client_auth();
        Ok(Self {
            http,
            https,
            excluded,
            declaration: EnterpriseNetworkDeclaration {
                proxy: source,
                trust,
            },
            tls: TlsConnector::from(Arc::new(tls)),
        })
    }
    fn route(&self, url: &Url, pinned: SocketAddr, authenticated: bool) -> Option<&Proxy> {
        let secure = url.scheme() == "https";
        if self.declaration.proxy == EgressProxy::System
            && (crate::network_guard::is_loopback_url(url)
                || pinned.ip().to_canonical().is_loopback()
                || (!secure && authenticated))
        {
            return None;
        }
        if self
            .excluded
            .iter()
            .any(|entry| bypasses(hostname(url), entry))
        {
            return None;
        }
        if secure {
            self.https.as_ref()
        } else {
            self.http.as_ref()
        }
    }
    pub async fn tunnel(&self, url: &Url, addresses: &[SocketAddr]) -> io::Result<Socket> {
        match self.route(url, addresses[0], false) {
            Some(proxy) => proxy.tunnel(addresses[0]).await,
            None => Ok(Box::new(TcpStream::connect(addresses).await?)),
        }
    }
    pub async fn prepare(
        &self,
        url: &Url,
        addresses: &[SocketAddr],
        method: Method,
        mut headers: HeaderMap,
        body: Bytes,
    ) -> io::Result<Prepared> {
        let mut uri = url[Position::BeforePath..Position::AfterQuery].to_owned();
        headers.insert(
            HOST,
            HeaderValue::from_str(&url[Position::BeforeHost..Position::AfterPort])
                .map_err(failed)?,
        );
        let socket: Socket = if url.scheme() == "https" {
            let name = ServerName::try_from(hostname(url).to_owned()).map_err(failed)?;
            Box::new(
                self.tls
                    .connect(name, self.tunnel(url, addresses).await?)
                    .await
                    .map_err(failed)?,
            )
        } else if let Some(proxy) = self.route(
            url,
            addresses[0],
            headers.values().any(|value| value.is_sensitive())
                || [
                    "authorization",
                    "x-api-key",
                    "x-goog-api-key",
                    "x-subscription-token",
                ]
                .iter()
                .any(|k| headers.contains_key(*k)),
        ) {
            let mut numeric = url.clone();
            numeric.set_ip_host(addresses[0].ip()).map_err(failed)?;
            numeric.set_fragment(None);
            uri = numeric.to_string();
            proxy.authorize(&mut headers);
            Box::new(proxy.stream().await?)
        } else {
            Box::new(TcpStream::connect(addresses).await?)
        };
        let mut request = Request::builder()
            .method(method)
            .uri(uri)
            .body(Full::new(body))
            .map_err(failed)?;
        *request.headers_mut() = headers;
        let (sender, conn) = http1::handshake(TokioIo::new(socket))
            .await
            .map_err(failed)?;
        let driver = Driver(tokio::spawn(async move {
            let _ = conn.await;
        }));
        Ok(Prepared {
            sender,
            request,
            driver,
        })
    }
}

pub struct Driver(tokio::task::JoinHandle<()>);
impl Drop for Driver {
    fn drop(&mut self) {
        self.0.abort();
    }
}
pub struct Prepared {
    sender: http1::SendRequest<Body>,
    request: Request<Body>,
    driver: Driver,
}
impl Prepared {
    pub async fn send(mut self) -> io::Result<(Response, Driver)> {
        let response = self
            .sender
            .send_request(self.request)
            .await
            .map_err(failed)?;
        Ok((response, self.driver))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_selection_keeps_environment_and_explicit_settings_separate() {
        let settings = HostNetworkConfig::default();
        let system = Outbound::from_env(&settings, |key| match key {
            "HTTPS_PROXY" => Some("127.0.0.1:4444".into()),
            "http_proxy" => Some("127.0.0.1:4445".into()),
            "NO_PROXY" => Some("*.dev.example:8080,internal".into()),
            _ => None,
        })
        .unwrap();
        let pinned = "198.18.0.11:443".parse().unwrap();
        let route = |url: &str, auth| {
            system
                .route(&Url::parse(url).unwrap(), pinned, auth)
                .map(|p| p.port)
        };
        assert_eq!(route("https://docs.example", true), Some(4444));
        assert_eq!(route("http://docs.example", true), None);
        assert_eq!(route("http://docs.example", false), Some(4445));
        assert_eq!(route("https://api.dev.example", false), None);
        assert_eq!(route("https://internal", false), None);
        assert_eq!(route("https://localhost", false), None);
        assert!(
            system
                .route(
                    &Url::parse("https://docs.example").unwrap(),
                    "127.0.0.1:443".parse().unwrap(),
                    false
                )
                .is_none()
        );
        assert!(
            Outbound::new(&HostNetworkConfig {
                proxy: Some(ProxyConfig {
                    url: "socks://localhost:8989".into(),
                    no_proxy: vec![]
                }),
                ..Default::default()
            })
            .is_err()
        );
    }

    #[test]
    fn empty_or_unset_no_proxy_never_bypasses_trailing_dot_fqdns() {
        let settings = HostNetworkConfig::default();
        let unset = Outbound::from_env(&settings, |key| match key {
            "HTTPS_PROXY" => Some("127.0.0.1:4444".into()),
            _ => None,
        })
        .unwrap();
        let trailing_comma = Outbound::from_env(&settings, |key| match key {
            "HTTPS_PROXY" => Some("127.0.0.1:4444".into()),
            "NO_PROXY" => Some("internal.example, , .,".into()),
            _ => None,
        })
        .unwrap();
        let pinned = "198.18.0.11:443".parse().unwrap();
        let fqdn = Url::parse("https://api.example.com.").unwrap();
        assert_eq!(
            unset.route(&fqdn, pinned, false).map(|p| p.port),
            Some(4444)
        );
        assert_eq!(
            trailing_comma.route(&fqdn, pinned, false).map(|p| p.port),
            Some(4444)
        );
        assert!(
            trailing_comma
                .route(
                    &Url::parse("https://internal.example").unwrap(),
                    pinned,
                    false
                )
                .is_none()
        );
    }
}
