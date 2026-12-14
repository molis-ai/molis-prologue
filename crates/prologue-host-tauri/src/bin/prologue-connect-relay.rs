//! This runs inside the command's private Linux network namespace. The Host
//! alone handles CONNECT, resolves the destination and makes the connection.
#[cfg(target_os = "linux")]
fn main() -> std::io::Result<()> {
    use std::{
        env,
        net::TcpListener,
        os::unix::{net::UnixStream, process::ExitStatusExt},
        process::Command,
        thread,
    };
    let mut args = env::args_os().skip(1);
    let mut command = Command::new(args.next().ok_or(std::io::ErrorKind::InvalidInput)?);
    command.args(args);
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let addr = format!("http://{}", listener.local_addr()?);
    for key in [
        "http_proxy",
        "https_proxy",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "all_proxy",
    ] {
        command.env(key, &addr);
    }
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(local) = stream else { break };
            let Ok(host) = UnixStream::connect("/run/prologue/host.sock") else {
                continue;
            };
            let (Ok(mut a), Ok(mut b)) = (local.try_clone(), host.try_clone()) else {
                continue;
            };
            thread::spawn(move || {
                let _ = std::io::copy(&mut a, &mut b);
                let _ = b.shutdown(std::net::Shutdown::Write);
            });
            thread::spawn(move || {
                let (mut from, mut to) = (host, local);
                let _ = std::io::copy(&mut from, &mut to);
                let _ = to.shutdown(std::net::Shutdown::Both);
            });
        }
    });
    let status = command.status()?;
    std::process::exit(
        status
            .code()
            .unwrap_or_else(|| 128 + status.signal().unwrap_or_default()),
    )
}

#[cfg(not(target_os = "linux"))]
fn main() {
    std::process::exit(1)
}
