use crate::{HostError, workspace};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

pub fn unavailable() -> HostError {
    HostError::new(
        "WORKSPACE_WATCH_UNAVAILABLE",
        "This directory could not be watched.",
    )
}

// The native listener is dropped before we wait for the worker.
// The channel closes even when the folder remains completely idle.
pub struct Subscription {
    watcher: Option<RecommendedWatcher>,
    worker: Option<thread::JoinHandle<()>>,
    cancel: mpsc::Sender<Option<Event>>,
}
impl Drop for Subscription {
    fn drop(&mut self) {
        let _ = self.cancel.send(None);
        self.watcher.take();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
pub fn subscribe(root: PathBuf, channel: Channel<Value>) -> Result<Subscription, HostError> {
    let (send, receive) = mpsc::channel();
    let cancel = send.clone();
    let mut watcher = RecommendedWatcher::new(
        move |result: notify::Result<Event>| {
            if let Ok(event) = result
                && !matches!(event.kind, EventKind::Access(_))
            {
                let _ = send.send(Some(event));
            }
        },
        Config::default().with_follow_symlinks(false),
    )
    .map_err(|_| unavailable())?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|_| unavailable())?;
    let worker = thread::Builder::new()
        .spawn(move || {
            let mut changed = HashMap::new();
            while let Ok(Some(event)) = receive.recv() {
                // Group bursts over the same interval as the Node adapter. No idle polling.
                let until = Instant::now() + Duration::from_millis(60);
                let mut next = event;
                loop {
                    for path in next.paths {
                        if path != root && path.starts_with(&root) {
                            *changed.entry(path).or_insert(0usize) += 1;
                        }
                    }
                    let now = Instant::now();
                    if now >= until {
                        break;
                    }
                    match receive.recv_timeout(until - now) {
                        Ok(Some(event)) => next = event,
                        Err(mpsc::RecvTimeoutError::Timeout) => break,
                        _ => return,
                    }
                }
                for (path, count) in changed.drain() {
                    let Some(relative) = workspace::change_path(&root, &path) else {
                        continue;
                    };
                    let kind = if path.exists() { "changed" } else { "removed" };
                    if channel
                        .send(json!({"path":relative,"kind":kind,"coalesced":count-1}))
                        .is_err()
                    {
                        return;
                    }
                }
            }
        })
        .map_err(|_| unavailable())?;
    Ok(Subscription {
        watcher: Some(watcher),
        worker: Some(worker),
        cancel,
    })
}

#[test]
fn native_watch_delivers_relative_changes_and_stops() {
    use tauri::ipc::InvokeResponseBody;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let (send, recv) = mpsc::channel();
    let watch = subscribe(
        root.clone(),
        Channel::new(move |body| {
            if let InvokeResponseBody::Json(value) = body {
                send.send(serde_json::from_str::<Value>(&value).unwrap())
                    .unwrap();
            }
            Ok(())
        }),
    )
    .unwrap();
    let file = root.join("test.txt");
    let expect = |kind: &str| {
        let end = Instant::now() + Duration::from_secs(5);
        loop {
            let event = recv
                .recv_timeout(end.saturating_duration_since(Instant::now()))
                .unwrap();
            assert_eq!(event["path"], "test.txt");
            if event["kind"] == kind {
                break;
            }
        }
    };
    std::fs::write(&file, b"a").unwrap();
    expect("changed");
    std::fs::write(&file, b"b").unwrap();
    expect("changed");
    std::fs::remove_file(&file).unwrap();
    expect("removed");
    drop(watch);
    std::fs::write(&file, b"c").unwrap();
    assert!(recv.try_iter().all(|event| event["kind"] != "changed"));
}
