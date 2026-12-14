//! 真实两个进程争同一份租约。子进程走生产 `LeaseStore`，不是另一套实现。

use std::cell::Cell;
use std::fs;
#[cfg(unix)]
use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
#[cfg(unix)]
use std::process::Child;
use std::process::{Command, Stdio};
use std::sync::mpsc::sync_channel;
use std::thread;
use std::time::Duration;

use prologue_host_tauri::testing::LeaseStore;
use serde_json::json;

const OP: &str = "PROLOGUE_LEASE_OP";
const DIR: &str = "PROLOGUE_LEASE_DIR";
const RESOURCE: &str = "PROLOGUE_LEASE_RESOURCE";
const TTL: &str = "PROLOGUE_LEASE_TTL";
const ID: &str = "PROLOGUE_LEASE_ID";
const OUT: &str = "PROLOGUE_LEASE_OUT";
const CMD: &str = "PROLOGUE_LEASE_CMD";
const READY: &str = "PROLOGUE_LEASE_READY";
const TIMEOUT: &str = "PROLOGUE_LEASE_TIMEOUT";

#[test]
fn lease_worker() {
    let Ok(op) = std::env::var(OP) else {
        return;
    };
    match run_worker(&op) {
        Ok(()) => std::process::exit(0),
        Err(code) => std::process::exit(code),
    }
}

fn run_worker(op: &str) -> Result<(), i32> {
    let dir = PathBuf::from(std::env::var(DIR).map_err(|_| 3)?);
    let out = PathBuf::from(std::env::var(OUT).map_err(|_| 3)?);
    let store =
        LeaseStore::open(dir).map_err(|err| write_fail(&out, err.code(), err.to_string()))?;
    match op {
        "acquire" => {
            let resource = std::env::var(RESOURCE).map_err(|_| 3)?;
            let ttl: f64 = std::env::var(TTL)
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(60_000.0);
            if let Ok(ready) = std::env::var(READY) {
                let _ = fs::write(ready, b"ready");
            }
            match store.acquire(&resource, ttl) {
                Ok(lease) => write_ok(&out, serde_json::to_value(lease).unwrap()),
                Err(err) => Err(write_fail(&out, err.code(), err.to_string())),
            }
        }
        "renew" => {
            let id = std::env::var(ID).map_err(|_| 3)?;
            let ttl: f64 = std::env::var(TTL)
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(60_000.0);
            match store.renew(&id, ttl) {
                Ok(lease) => write_ok(&out, serde_json::to_value(lease).unwrap()),
                Err(err) => Err(write_fail(&out, err.code(), err.to_string())),
            }
        }
        "release" => {
            let id = std::env::var(ID).map_err(|_| 3)?;
            match store.release(&id) {
                Ok(()) => write_ok(&out, json!({ "released": true })),
                Err(err) => Err(write_fail(&out, err.code(), err.to_string())),
            }
        }
        "list" => match store.list() {
            Ok(rows) => write_ok(&out, serde_json::to_value(rows).unwrap()),
            Err(err) => Err(write_fail(&out, err.code(), err.to_string())),
        },
        "wait" => {
            // 真实的另一个进程在排队：票落盘、按间隔复核、拿到才返回。
            let resource = std::env::var(RESOURCE).map_err(|_| 3)?;
            let ttl: f64 = std::env::var(TTL)
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(60_000.0);
            let timeout: f64 = std::env::var(TIMEOUT)
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(5_000.0);
            let ready = std::env::var(READY).ok();
            let checks = Cell::new(0);
            match store.wait(&resource, ttl, timeout, &|| {
                checks.set(checks.get() + 1);
                if checks.get() == 2
                    && let Some(path) = &ready
                {
                    fs::write(path, b"waiting").expect("ready");
                }
                false
            }) {
                Ok(lease) => write_ok(&out, serde_json::to_value(lease).unwrap()),
                Err(err) => Err(write_fail(&out, err.code(), err.to_string())),
            }
        }
        "session" => run_session(&store, &out),
        _ => Err(3),
    }
}

fn run_session(store: &LeaseStore, out: &Path) -> Result<(), i32> {
    let resource = std::env::var(RESOURCE).map_err(|_| 3)?;
    let ttl: f64 = std::env::var(TTL)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(60_000.0);
    let cmd_path = PathBuf::from(std::env::var(CMD).map_err(|_| 3)?);
    let lease = store
        .acquire(&resource, ttl)
        .map_err(|err| write_fail(out, err.code(), err.to_string()))?;
    write_ok(out, serde_json::to_value(&lease).unwrap())?;
    loop {
        let text = fs::read_to_string(&cmd_path).unwrap_or_default();
        let text = text.trim();
        if text == "exit" {
            return Ok(());
        }
        if text == "renew" {
            let _ = fs::write(&cmd_path, "");
            match store.renew(&lease.id, ttl) {
                Ok(next) => write_ok(out, serde_json::to_value(next).unwrap())?,
                Err(err) => {
                    let _ = write_fail(out, err.code(), err.to_string());
                }
            }
        } else if text == "release" {
            let _ = fs::write(&cmd_path, "");
            match store.release(&lease.id) {
                Ok(()) => write_ok(out, json!({ "released": true }))?,
                Err(err) => {
                    let _ = write_fail(out, err.code(), err.to_string());
                }
            }
        }
        thread::sleep(Duration::from_millis(10));
    }
}

fn write_ok(path: &Path, value: serde_json::Value) -> Result<(), i32> {
    let body = json!({ "ok": true, "value": value });
    fs::write(path, body.to_string()).map_err(|_| 4)?;
    Ok(())
}

fn write_fail(path: &Path, code: &str, message: String) -> i32 {
    let body = json!({ "ok": false, "code": code, "message": message });
    let _ = fs::write(path, body.to_string());
    2
}

fn temp_dir(name: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let dir = std::env::temp_dir().join(format!(
        "prologue-lease-{name}-{}-{nanos}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

fn spawn(dir: &Path, op: &str, out: &Path) -> Command {
    let mut cmd = Command::new(std::env::current_exe().expect("exe"));
    cmd.arg("--exact")
        .arg("lease_worker")
        .arg("--nocapture")
        .env(OP, op)
        .env(DIR, dir)
        .env(OUT, out)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd
}

fn read_out(path: &Path) -> serde_json::Value {
    let text = fs::read_to_string(path).expect("out");
    serde_json::from_str(&text).expect("json")
}

fn wait_out(path: &Path) -> serde_json::Value {
    for _ in 0..200 {
        if path.exists()
            && let Ok(value) = serde_json::from_str::<serde_json::Value>(
                &fs::read_to_string(path).unwrap_or_default(),
            )
            && value.get("ok").is_some()
        {
            return value;
        }
        thread::sleep(Duration::from_millis(10));
    }
    panic!("worker did not write a result to {}", path.display());
}

#[test]
fn two_processes_one_wins() {
    let dir = temp_dir("race");
    let a_out = dir.join("a.json");
    let b_out = dir.join("b.json");
    let mut a = spawn(&dir, "acquire", &a_out);
    a.env(RESOURCE, "patch:/a.ts").env(TTL, "60000");
    let mut b = spawn(&dir, "acquire", &b_out);
    b.env(RESOURCE, "patch:/a.ts").env(TTL, "60000");
    let a = a.spawn().expect("a");
    let b = b.spawn().expect("b");
    let a = a.wait_with_output().expect("a wait");
    let b = b.wait_with_output().expect("b wait");
    let first = read_out(&a_out);
    let second = read_out(&b_out);
    let wins = [&first, &second]
        .iter()
        .filter(|row| row["ok"] == true)
        .count();
    let held = [&first, &second]
        .iter()
        .filter(|row| row["ok"] == false && row["code"] == "LEASE_HELD")
        .count();
    assert_eq!(
        wins, 1,
        "a={first} b={second} status={:?} {:?}",
        a.status, b.status
    );
    assert_eq!(held, 1, "a={first} b={second}");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn expiry_allows_reacquire() {
    let dir = temp_dir("expiry");
    let first_out = dir.join("first.json");
    let mut first = spawn(&dir, "acquire", &first_out);
    first.env(RESOURCE, "patch:/a.ts").env(TTL, "1");
    assert!(first.status().expect("first").success());
    let held = read_out(&first_out);
    assert_eq!(held["ok"], true);
    thread::sleep(Duration::from_millis(30));
    let parent = LeaseStore::open(dir.clone()).expect("parent");
    let listed = parent.list().expect("list");
    let one = listed
        .iter()
        .find(|row| row.resource == "patch:/a.ts")
        .expect("crash record");
    assert!(one.expired);
    let second_out = dir.join("second.json");
    let mut second = spawn(&dir, "acquire", &second_out);
    second.env(RESOURCE, "patch:/a.ts").env(TTL, "60000");
    assert!(second.status().expect("second").success());
    let now = read_out(&second_out);
    assert_eq!(now["ok"], true);
    assert_ne!(now["value"]["id"], held["value"]["id"]);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn stale_renew_and_release_cannot_affect_successor() {
    let dir = temp_dir("stale");
    let cmd = dir.join("cmd");
    let a_out = dir.join("a.json");
    fs::write(&cmd, "").unwrap();
    let mut session = spawn(&dir, "session", &a_out);
    session
        .env(RESOURCE, "patch:/a.ts")
        .env(TTL, "1")
        .env(CMD, &cmd);
    let mut child = session.spawn().expect("session");
    let first = wait_out(&a_out);
    assert_eq!(first["ok"], true);
    let old_id = first["value"]["id"].as_str().unwrap().to_string();
    thread::sleep(Duration::from_millis(30));
    let b_out = dir.join("b.json");
    let mut b = spawn(&dir, "acquire", &b_out);
    b.env(RESOURCE, "patch:/a.ts").env(TTL, "60000");
    assert!(b.status().expect("b").success());
    let successor = read_out(&b_out);
    assert_eq!(successor["ok"], true);
    let successor_id = successor["value"]["id"].as_str().unwrap().to_string();
    assert_ne!(successor_id, old_id);

    let _ = fs::remove_file(&a_out);
    fs::write(&cmd, "renew").unwrap();
    let renewed = wait_out(&a_out);
    assert_eq!(renewed["ok"], false);
    assert_eq!(renewed["code"], "LEASE_LOST");

    let _ = fs::remove_file(&a_out);
    fs::write(&cmd, "release").unwrap();
    let released = wait_out(&a_out);
    assert_eq!(released["ok"], true);

    let listed = LeaseStore::open(dir.clone())
        .expect("list store")
        .list()
        .expect("list");
    let current = listed
        .iter()
        .find(|row| row.resource == "patch:/a.ts")
        .expect("still held");
    assert_eq!(current.id, successor_id);
    assert!(!current.expired);

    fs::write(&cmd, "exit").unwrap();
    let _ = child.wait();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn distinct_names_are_isolated() {
    let dir = temp_dir("names");
    let a_out = dir.join("slash.json");
    let b_out = dir.join("colon.json");
    let mut a = spawn(&dir, "acquire", &a_out);
    a.env(RESOURCE, "patch:/a/b.ts").env(TTL, "60000");
    let mut b = spawn(&dir, "acquire", &b_out);
    b.env(RESOURCE, "patch:/a:b.ts").env(TTL, "60000");
    assert!(a.status().expect("a").success());
    assert!(b.status().expect("b").success());
    assert_eq!(read_out(&a_out)["ok"], true);
    assert_eq!(read_out(&b_out)["ok"], true);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn storage_failure_is_fail_closed() {
    let dir = temp_dir("fail");
    let blocked = dir.join("not-a-dir");
    fs::write(&blocked, b"nope").unwrap();
    let err = match LeaseStore::open(blocked) {
        Err(err) => err,
        Ok(_) => panic!("file is not a store"),
    };
    assert_eq!(err.code(), "STORAGE_UNAVAILABLE");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn opaque_names_stay_distinct_across_unicode_and_case() {
    let dir = temp_dir("identity");
    let store = match LeaseStore::open(dir.clone()) {
        Ok(store) => store,
        Err(err) => panic!("open failed: {}", err.code()),
    };

    let colon = match store.acquire(":a", 60_000.0) {
        Ok(lease) => lease,
        Err(err) => panic!(":a: {}", err.code()),
    };
    let iota = match store.acquire("\u{03aa}", 60_000.0) {
        Ok(lease) => lease,
        Err(err) => panic!("U+03AA: {}", err.code()),
    };
    assert_eq!(colon.resource, ":a");
    assert_eq!(iota.resource, "\u{03aa}");
    assert_ne!(colon.id, iota.id);
    match store.release(&colon.id) {
        Ok(()) => {}
        Err(err) => panic!("release :a: {}", err.code()),
    }
    match store.acquire("\u{03aa}", 60_000.0) {
        Err(err) => assert_eq!(err.code(), "LEASE_HELD"),
        Ok(_) => panic!("U+03AA should still be held after releasing :a"),
    }

    let upper = match store.acquire("Name-A", 60_000.0) {
        Ok(lease) => lease,
        Err(err) => panic!("Name-A: {}", err.code()),
    };
    let lower = match store.acquire("name-a", 60_000.0) {
        Ok(lease) => lease,
        Err(err) => panic!("name-a: {}", err.code()),
    };
    assert_eq!(upper.resource, "Name-A");
    assert_eq!(lower.resource, "name-a");
    assert_ne!(upper.id, lower.id);
    match store.release(&upper.id) {
        Ok(()) => {}
        Err(err) => panic!("release Name-A: {}", err.code()),
    }
    match store.acquire("name-a", 60_000.0) {
        Err(err) => assert_eq!(err.code(), "LEASE_HELD"),
        Ok(_) => panic!("name-a should still be held after releasing Name-A"),
    }

    let _ = fs::remove_dir_all(&dir);
}

#[cfg(unix)]
struct Reap(Option<Child>);

#[cfg(unix)]
impl Drop for Reap {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn wait_exists(path: &Path) -> bool {
    for _ in 0..200 {
        if path.is_file() {
            return true;
        }
        thread::sleep(Duration::from_millis(10));
    }
    false
}

#[cfg(unix)]
fn existing_guard(dir: &Path) -> PathBuf {
    let mut guards: Vec<PathBuf> = fs::read_dir(dir)
        .expect("list")
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("guard"))
        .collect();
    assert_eq!(guards.len(), 1, "expected the expired lease's guard inode");
    guards.pop().expect("guard")
}

#[cfg(unix)]
struct HeldGuard {
    file: std::fs::File,
}

#[cfg(unix)]
impl HeldGuard {
    fn acquire(path: &Path) -> Self {
        use std::os::unix::io::AsRawFd;
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .expect("open existing guard");
        let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) };
        assert_eq!(rc, 0, "parent flock");
        Self { file }
    }
}

#[cfg(unix)]
impl Drop for HeldGuard {
    fn drop(&mut self) {
        use std::os::unix::io::AsRawFd;
        unsafe {
            libc::flock(self.file.as_raw_fd(), libc::LOCK_UN);
        }
    }
}

#[cfg(unix)]
#[test]
fn expiry_reacquire_waits_on_the_existing_guard() {
    let dir = temp_dir("guard-race");
    let store = match LeaseStore::open(dir.clone()) {
        Ok(store) => store,
        Err(err) => panic!("open failed: {}", err.code()),
    };
    match store.acquire("patch:/contested.ts", 1.0) {
        Ok(_) => {}
        Err(err) => panic!("seed acquire: {}", err.code()),
    }
    thread::sleep(Duration::from_millis(30));
    let listed = store.list().expect("list");
    let seed = listed
        .iter()
        .find(|row| row.resource == "patch:/contested.ts")
        .expect("crash record");
    assert!(seed.expired);

    let guard_path = existing_guard(&dir);
    let held = HeldGuard::acquire(&guard_path);

    let a_out = dir.join("a.json");
    let b_out = dir.join("b.json");
    let a_ready = dir.join("a.ready");
    let b_ready = dir.join("b.ready");
    let mut a = spawn(&dir, "acquire", &a_out);
    a.env(RESOURCE, "patch:/contested.ts")
        .env(TTL, "60000")
        .env(READY, &a_ready);
    let mut b = spawn(&dir, "acquire", &b_out);
    b.env(RESOURCE, "patch:/contested.ts")
        .env(TTL, "60000")
        .env(READY, &b_ready);
    let mut a_child = Reap(Some(a.spawn().expect("a")));
    let mut b_child = Reap(Some(b.spawn().expect("b")));

    assert!(
        wait_exists(&a_ready),
        "a did not signal ready before acquire"
    );
    assert!(
        wait_exists(&b_ready),
        "b did not signal ready before acquire"
    );
    for _ in 0..20 {
        assert!(
            !a_out.exists() && !b_out.exists(),
            "a child finished while the parent still held the guard"
        );
        thread::sleep(Duration::from_millis(10));
    }

    drop(held);
    let first = wait_out(&a_out);
    let second = wait_out(&b_out);
    let wins = [&first, &second]
        .iter()
        .filter(|row| row["ok"] == true)
        .count();
    let blocked = [&first, &second]
        .iter()
        .filter(|row| row["ok"] == false && row["code"] == "LEASE_HELD")
        .count();
    assert_eq!(wins, 1, "a={first} b={second}");
    assert_eq!(blocked, 1, "a={first} b={second}");

    if let Some(mut child) = a_child.0.take() {
        let _ = child.wait();
    }
    if let Some(mut child) = b_child.0.take() {
        let _ = child.wait();
    }
    let _ = fs::remove_dir_all(&dir);
}

// ---- 排队：拿不到可登记「轮到我叫我」 ----

#[test]
fn waiter_gets_the_lease_only_after_release() {
    let dir = temp_dir("queue-release");
    let holder = LeaseStore::open(dir.clone()).expect("holder");
    let held = holder.acquire("patch:/q.ts", 60_000.0).expect("held");
    let waiter_dir = dir.clone();
    let (waiting, ready) = sync_channel(0);
    let waiter = thread::spawn(move || {
        let store = LeaseStore::open(waiter_dir).expect("waiter");
        let checks = Cell::new(0);
        store.wait("patch:/q.ts", 60_000.0, 5_000.0, &|| {
            checks.set(checks.get() + 1);
            // 第二次复核证明第一次确实没拿到。
            if checks.get() == 2 {
                waiting.send(()).expect("waiting");
            }
            false
        })
    });
    ready.recv_timeout(Duration::from_secs(5)).expect("blocked");
    holder.release(&held.id).expect("release");
    let got = waiter.join().expect("join").expect("waited lease");
    assert_eq!(got.resource, "patch:/q.ts");
    assert_ne!(got.id, held.id);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn wait_times_out_and_withdraws_the_ticket() {
    let dir = temp_dir("queue-timeout");
    let holder = LeaseStore::open(dir.clone()).expect("holder");
    let held = holder.acquire("patch:/t.ts", 60_000.0).expect("held");
    let waiter = LeaseStore::open(dir.clone()).expect("waiter");
    let err = waiter
        .wait("patch:/t.ts", 60_000.0, 150.0, &|| false)
        .expect_err("still held");
    assert_eq!(err.code(), "LEASE_WAIT_TIMEOUT");
    holder.release(&held.id).expect("release");
    // 票撤掉了：后来的人直接拿得到，不被一张过期的票挡住。
    let later = LeaseStore::open(dir.clone()).expect("later");
    assert!(later.acquire("patch:/t.ts", 60_000.0).is_ok());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn acquire_does_not_jump_a_queued_waiter() {
    let dir = temp_dir("queue-no-barge");
    let holder = LeaseStore::open(dir.clone()).expect("holder");
    let held = holder.acquire("patch:/b.ts", 60_000.0).expect("held");
    let waiter_dir = dir.clone();
    let (queued, ready) = sync_channel(0);
    let (resume, proceed) = sync_channel(0);
    let waiter = thread::spawn(move || {
        let store = LeaseStore::open(waiter_dir).expect("waiter");
        let first = Cell::new(true);
        store.wait("patch:/b.ts", 60_000.0, 5_000.0, &|| {
            // 已落票，锁也已放开。把第一次复核留到后来者申请之后。
            if first.replace(false) {
                queued.send(()).expect("queued");
                proceed
                    .recv_timeout(Duration::from_secs(5))
                    .expect("resume");
            }
            false
        })
    });
    ready.recv_timeout(Duration::from_secs(5)).expect("ticket");
    holder.release(&held.id).expect("release");
    // 刚放开、队首还没复核到——后来者直接申请也拿不到，说的是「有人在等」。
    let barger = LeaseStore::open(dir.clone()).expect("barger");
    let attempt = barger.acquire("patch:/b.ts", 60_000.0);
    resume.send(()).expect("resume");
    let err = attempt.expect_err("queued ahead");
    assert_eq!(err.code(), "LEASE_HELD");
    assert!(err.to_string().contains("queued ahead"), "{err}");
    let got = waiter.join().expect("join").expect("waiter wins");
    assert_eq!(got.resource, "patch:/b.ts");
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn cancel_withdraws_the_ticket() {
    let dir = temp_dir("queue-cancel");
    let holder = LeaseStore::open(dir.clone()).expect("holder");
    let held = holder.acquire("patch:/c.ts", 60_000.0).expect("held");
    let (cancel, cancelled) = sync_channel(0);
    let waiter_dir = dir.clone();
    let waiter = thread::spawn(move || {
        let store = LeaseStore::open(waiter_dir).expect("waiter");
        store.wait("patch:/c.ts", 60_000.0, 5_000.0, &|| {
            cancelled
                .recv_timeout(Duration::from_secs(5))
                .expect("cancel")
        })
    });
    cancel.send(true).expect("waiting");
    let err = waiter.join().expect("join").expect_err("cancelled");
    assert_eq!(err.code(), "CANCELLED");
    holder.release(&held.id).expect("release");
    // 票撤掉了，别人拿得到。
    let later = LeaseStore::open(dir.clone()).expect("later");
    assert!(later.acquire("patch:/c.ts", 60_000.0).is_ok());
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn another_process_waits_its_turn() {
    // 真实两个进程：父进程占着，子进程排队；父放开之后子进程才拿到。
    let dir = temp_dir("queue-process");
    let holder = LeaseStore::open(dir.clone()).expect("holder");
    let held = holder.acquire("patch:/p.ts", 60_000.0).expect("held");
    let out = dir.join("waiter.json");
    let ready = dir.join("ready");
    let mut child = spawn(&dir, "wait", &out);
    child
        .env(RESOURCE, "patch:/p.ts")
        .env(TTL, "60000")
        .env(TIMEOUT, "10000")
        .env(READY, &ready);
    let child = child.spawn().expect("child");
    assert!(wait_exists(&ready), "child never started waiting");
    assert!(
        !out.exists(),
        "the child must not get the lease while it is held"
    );
    holder.release(&held.id).expect("release");
    let child = child.wait_with_output().expect("child wait");
    let got = wait_out(&out);
    assert_eq!(got["ok"], true, "child={got} status={:?}", child.status);
    assert_eq!(got["value"]["resource"], "patch:/p.ts");
    assert_ne!(
        got["value"]["id"],
        serde_json::Value::String(held.id.clone())
    );
    let _ = fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn a_long_resource_name_still_gets_a_lease_and_lists_back_verbatim() {
    // `HP-25`：原来逐字节转义，八十来个字符的路径就撑过了文件名上限。
    let dir = temp_dir("long-resource");
    let store = LeaseStore::open(dir.clone()).expect("open");
    let resource = format!(
        "patch:/Users/Someone/Projects/{}/Index.TS",
        "Deep/Path".repeat(40)
    );
    let lease = store.acquire(&resource, 60_000.0).expect("acquire");
    assert_eq!(lease.resource, resource);
    let held = store
        .acquire(&resource, 60_000.0)
        .expect_err("second holder");
    assert_eq!(held.code(), "LEASE_HELD");
    let listed = store.list().expect("list");
    assert!(listed.iter().any(|one| one.resource == resource));
    store.release(&lease.id).expect("release");
    fs::remove_dir_all(dir).ok();
}
