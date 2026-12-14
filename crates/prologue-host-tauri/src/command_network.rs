//! A command's CONNECT server owns its live connections. A closed dispatch
//! drops the task and its JoinSet, including pending resolution and I/O.
#[cfg(any(target_os = "macos", target_os = "linux"))]
use crate::network_guard::{self, NetworkAllowance};
use crate::{HostNetworkConfig, outbound::Outbound};
use prologue_host_contract::HostError;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
};
#[cfg(any(target_os = "macos", target_os = "linux"))]
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};

fn denied() -> HostError {
    HostError::new(
        "COMMAND_DENIED",
        "The configured command network is unavailable.",
    )
}

#[derive(Default, Clone)]
pub(crate) struct CommandNetwork {
    initial: Arc<[String]>,
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    private: Arc<[String]>,
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    outbound: Option<Arc<Outbound>>,
    overrides: Arc<RwLock<HashMap<PathBuf, Arc<[String]>>>>,
}
impl CommandNetwork {
    pub fn new(config: &HostNetworkConfig, _outbound: Arc<Outbound>) -> Self {
        Self {
            initial: config.command_hosts.clone().into(),
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            private: config.allowed_private_hosts.clone().into(),
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            outbound: Some(_outbound),
            ..Self::default()
        }
    }
    pub fn replace(&self, root: PathBuf, hosts: Vec<String>) -> Result<(), HostError> {
        self.overrides
            .write()
            .map_err(|_| denied())?
            .insert(root, hosts.into());
        Ok(())
    }
    fn current(&self, root: &Path) -> Result<Arc<[String]>, HostError> {
        let by_root = self.overrides.read().map_err(|_| denied())?;
        Ok(by_root
            .get(root)
            .cloned()
            .unwrap_or_else(|| self.initial.clone()))
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    pub fn open(&self, root: &Path) -> Result<Endpoint, HostError> {
        let _ = self.current(root)?;
        Err(denied())
    }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    pub fn open(&self, root: &Path) -> Result<Endpoint, HostError> {
        let initial = self.current(root)?;
        if initial.is_empty() {
            return Err(denied());
        }
        let scope = Arc::new(Scope {
            network: self.clone(),
            root: root.to_owned(),
            initial,
        });
        #[cfg(target_os = "macos")]
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).map_err(|_| denied())?;
        #[cfg(target_os = "macos")]
        let port = listener.local_addr().map_err(|_| denied())?.port();
        #[cfg(target_os = "linux")]
        let socket = PrivateSocket::create()?;
        #[cfg(target_os = "linux")]
        let listener =
            std::os::unix::net::UnixListener::bind(&socket.path).map_err(|_| denied())?;
        listener.set_nonblocking(true).map_err(|_| denied())?;
        let (tx, rx) = tokio::sync::oneshot::channel();
        let running = scope.clone();
        let server = tauri::async_runtime::spawn(async move {
            if rx.await.is_err() {
                return;
            }
            #[cfg(target_os = "macos")]
            let Ok(listener) = tokio::net::TcpListener::from_std(listener) else {
                return;
            };
            #[cfg(target_os = "linux")]
            let Ok(listener) = tokio::net::UnixListener::from_std(listener) else {
                return;
            };
            let mut clients = tokio::task::JoinSet::new();
            loop {
                tokio::select! {
                    _=clients.join_next(),if !clients.is_empty()=>{},
                    accepted=listener.accept()=>{
                        let Ok((socket,_))=accepted else{break;};
                        clients.spawn(serve(socket,running.clone()));
                    }
                }
            }
        });
        Ok(Endpoint {
            server,
            scope,
            start: Some(tx),
            #[cfg(target_os = "macos")]
            port,
            #[cfg(target_os = "linux")]
            socket,
        })
    }
}

#[cfg(target_os = "linux")]
pub(crate) struct PrivateSocket {
    pub path: PathBuf,
}
#[cfg(target_os = "linux")]
impl PrivateSocket {
    fn create() -> Result<Self, HostError> {
        use std::os::unix::fs::DirBuilderExt;
        let dir = std::env::temp_dir().join(format!("prologue-{}", uuid::Uuid::new_v4()));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&dir)
            .map_err(|_| denied())?;
        Ok(Self {
            path: dir.join("host.sock"),
        })
    }
}
#[cfg(target_os = "linux")]
impl Drop for PrivateSocket {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
        if let Some(dir) = self.path.parent() {
            let _ = std::fs::remove_dir(dir);
        }
    }
}

struct Scope {
    network: CommandNetwork,
    root: PathBuf,
    initial: Arc<[String]>,
}

pub(crate) struct Endpoint {
    start: Option<tokio::sync::oneshot::Sender<()>>,
    server: tauri::async_runtime::JoinHandle<()>,
    scope: Arc<Scope>,
    #[cfg(target_os = "macos")]
    pub port: u16,
    #[cfg(target_os = "linux")]
    pub socket: PrivateSocket,
}
impl Endpoint {
    pub fn activate(&mut self) -> Result<(), HostError> {
        let current = self.scope.network.current(&self.scope.root)?;
        let matches = |a: &str, b: &str| a.trim().eq_ignore_ascii_case(b.trim());
        if !self
            .scope
            .initial
            .iter()
            .any(|entry| current.iter().any(|now| matches(entry, now)))
        {
            return Err(denied());
        }
        self.start
            .take()
            .ok_or_else(denied)?
            .send(())
            .map_err(|_| denied())
    }
}
impl Drop for Endpoint {
    fn drop(&mut self) {
        self.server.abort()
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
async fn serve<T: AsyncRead + AsyncWrite + Unpin>(stream: T, scope: Arc<Scope>) {
    let mut client = BufReader::new(stream);
    let Ok(mut remote) = connect(&mut client, &scope).await else {
        let _ = client
            .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            .await;
        return;
    };
    if client
        .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        .await
        .is_ok()
    {
        let _ = tokio::io::copy_bidirectional(&mut client, &mut remote).await;
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
async fn connect<T: AsyncRead + Unpin>(
    input: &mut T,
    scope: &Scope,
) -> Result<Box<dyn crate::outbound::Transport>, HostError> {
    use network_guard::{check_target, listed, resolve_target};
    let mut prefix = [0; 8];
    input.read_exact(&mut prefix).await.map_err(|_| denied())?;
    if &prefix != b"CONNECT " {
        return Err(denied());
    }
    // Only keep the authority. DNS names take at most 255 octets on the wire,
    // plus colon and the decimal port. Ignore headers without buffering them.
    let mut raw = String::new();
    loop {
        let b = input.read_u8().await.map_err(|_| denied())?;
        if b == b' ' {
            break;
        }
        if !b.is_ascii_graphic() || b"/@?#\\%".contains(&b) || raw.len() >= 255 + 1 + 5 {
            return Err(denied());
        }
        raw.push(b as char);
    }
    let port = raw
        .rsplit_once(':')
        .and_then(|(_, p)| p.parse::<u16>().ok())
        .filter(|p| *p > 0)
        .ok_or_else(denied)?;
    let url = url::Url::parse(&format!("https://{raw}")).map_err(|_| denied())?;
    if url.port_or_known_default() != Some(port) || !listed(&url, &scope.initial, false) {
        return Err(denied());
    }
    let check = || -> Result<(), HostError> {
        let current = scope.network.current(&scope.root)?;
        if !listed(&url, &current, false) {
            return Err(denied());
        }
        Ok(())
    };
    let mut version = [0; 10];
    input.read_exact(&mut version).await.map_err(|_| denied())?;
    if &version != b"HTTP/1.1\r\n" && &version != b"HTTP/1.0\r\n" {
        return Err(denied());
    }
    let mut tail = u16::from_be_bytes(*b"\r\n") as u32;
    while tail != u32::from_be_bytes(*b"\r\n\r\n") {
        tail = (tail << 8) | u32::from(input.read_u8().await.map_err(|_| denied())?);
    }
    check()?;
    let allowance = NetworkAllowance::default().at_url(&url, &scope.network.private, true, true);
    let target = check_target(url.as_str(), &allowance)?;
    let addresses = resolve_target(&target, &allowance).await?;
    check()?;
    let remote = scope
        .network
        .outbound
        .as_ref()
        .ok_or_else(denied)?
        .tunnel(&url, &addresses)
        .await
        .map_err(|_| denied())?;
    check()?;
    Ok(remote)
}

#[cfg(all(test, any(target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn endpoint_activate_matches_hosts_case_insensitively_and_trimmed() {
        let outbound = Arc::new(Outbound::new(&HostNetworkConfig::default()).unwrap());
        let network = CommandNetwork::new(
            &HostNetworkConfig {
                command_hosts: vec!["GitHub.com".into()],
                ..Default::default()
            },
            outbound,
        );
        let root = PathBuf::from("/tmp/prologue-net-case");
        let mut endpoint = network.open(&root).unwrap();
        network
            .replace(root.clone(), vec![" github.com ".into()])
            .unwrap();
        assert!(endpoint.activate().is_ok());
    }
}
