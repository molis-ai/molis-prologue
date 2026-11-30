//! 生产进程主人在真实进程与管道上的回归。
use prologue_host_tauri::testing::{CommandGrants, GrantAccess, PathGrant, Processes};
use std::fs;
use std::path::PathBuf;

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("prologue-rs-{name}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

fn poll_background(
    mutation: &Processes,
    id: &str,
) -> prologue_host_tauri::testing::BackgroundOutput {
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    loop {
        let output = mutation
            .read_background(id, 0)
            .expect("read output without poisoning the owner");
        if output.done || std::time::Instant::now() >= until {
            return output;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[test]
fn background_drains_both_pipes_before_the_process_exits() {
    let dir = temp_dir("background-pipes");
    let mutation = Processes::new();
    mutation
        .start_background(
            "python3",
            &[
                "-c".into(),
                "import os; os.write(2,b'e'*262144); os.write(1,b'done')".into(),
            ],
            &dir,
            &["PATH".into()],
            "both",
        )
        .unwrap();
    let result = poll_background(&mutation, "both");
    mutation.cancel_command("both").unwrap();
    fs::remove_dir_all(dir).ok();
    assert!(result.done, "stderr must drain while stdout is still open");
    assert_eq!(result.stdout, "done");
    assert_eq!(result.exit_code, Some(0));
    assert_eq!(result.stderr.len(), 65536);
    assert!(result.truncated);
}

#[test]
fn background_multibyte_limit_and_cursor_never_panic() {
    let dir = temp_dir("background-utf8");
    let mutation = Processes::new();
    mutation
        .start_background(
            "python3",
            &[
                "-c".into(),
                "import os; os.write(1,('汉'*22000).encode())".into(),
            ],
            &dir,
            &["PATH".into()],
            "utf8",
        )
        .unwrap();
    let result = poll_background(&mutation, "utf8");
    assert!(result.done);
    assert_eq!(result.exit_code, Some(0));
    assert!(result.stdout.len() <= 65536);
    assert!(result.stdout.chars().all(|one| one == '汉'));
    assert!(result.truncated);
    assert!(
        mutation.read_background("utf8", 1).is_err(),
        "a cursor inside a codepoint must fail safely"
    );
    assert!(
        mutation
            .read_background("utf8", result.cursor)
            .unwrap()
            .stdout
            .is_empty()
    );
    fs::remove_dir_all(dir).ok();
}

#[test]
fn interactive_drains_stderr_and_reports_the_actual_exit() {
    let dir = temp_dir("interactive-pipes");
    let mutation = Processes::new();
    mutation.open_interactive("python3", &["-c".into(), "import os,sys; sys.stdin.readline(); os.write(2,b'e'*262144); os.write(1,b'answer'); sys.exit(7)".into()], &dir, &["PATH".into()], "interactive").unwrap();
    mutation.write_interactive("interactive", "go\n").unwrap();
    let result = poll_background(&mutation, "interactive");
    mutation.close_interactive("interactive").unwrap();
    fs::remove_dir_all(dir).ok();
    assert!(result.done, "interactive stderr must not block the child");
    assert_eq!(result.stdout, "answer");
    assert_eq!(result.exit_code, Some(7));
    assert!(result.truncated);
}

#[test]
fn a_closed_interactive_session_reads_done_once_and_is_then_gone() {
    // `HP-23`：关掉就结束了，再读拿得到 `done`、不报错；交出 `done` 的那一次读之后这一条不再留着。
    let dir = temp_dir("interactive-close");
    let processes = Processes::new();
    processes
        .open_interactive("cat", &[], &dir, &["PATH".into()], "closing")
        .expect("open");
    processes.close_interactive("closing").expect("close");
    processes.close_interactive("closing").expect("close twice");
    let last = processes
        .read_background("closing", 0)
        .expect("read after close");
    assert!(last.done);
    let gone = processes
        .read_background("closing", last.cursor)
        .expect_err("observed done, then gone");
    assert_eq!(gone.code(), "COMMAND_FAILED");
    fs::remove_dir_all(dir).ok();
}

#[test]
fn runs_a_real_process_and_reports_the_exit_code() {
    let dir = temp_dir("cmd");
    let mutation = Processes::new();

    let receipt = mutation
        .run_command(
            "echo",
            &["hello".into(), "prologue".into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout.trim(), "hello prologue");
    assert!(!receipt.timed_out);

    // 失败也是执行事实，不是异常。
    let failed = mutation
        .run_command("false", &[], &dir, &["PATH".into()], 5_000, None, None)
        .expect("run");
    assert_ne!(failed.exit_code, Some(0));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn background_exposes_progress_and_cancels_the_process_tree() {
    let dir = temp_dir("background-cancel");
    let processes = Processes::new();
    processes.start_background("python3", &["-c".into(),
        "import os,subprocess,time; subprocess.Popen(['python3','-c',\"import time; time.sleep(.6); open('late','w').write('escaped')\"]); os.write(1,b'ready'); time.sleep(10)".into()], &dir, &["PATH".into()], "tree").unwrap();
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    loop {
        let held = processes.read_background("tree", 0).unwrap();
        if held.stdout == "ready" {
            assert!(!held.done);
            break;
        }
        assert!(
            std::time::Instant::now() < until,
            "output must be readable before EOF"
        );
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert!(processes.cancel_command("tree").unwrap());
    let receipt = processes.wait_background("tree").unwrap();
    assert!(receipt.cancelled);
    assert_eq!(receipt.exit_code, None);
    assert!(!processes.cancel_command("tree").unwrap());
    std::thread::sleep(std::time::Duration::from_millis(700));
    assert!(
        !dir.join("late").exists(),
        "cancel must stop descendants too"
    );
    fs::remove_dir_all(dir).ok();
}

#[test]
fn partial_utf8_waits_for_the_next_chunk_and_keeps_the_cursor() {
    let dir = temp_dir("interactive-utf8");
    let processes = Processes::new();
    processes.open_interactive("python3", &["-c".into(),
        "import os,sys; os.write(1,b'a\\xe6\\xb1'); sys.stdin.readline(); os.write(1,b'\\x89b')".into()], &dir, &["PATH".into()], "chunks").unwrap();
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    let prefix = loop {
        let held = processes.read_background("chunks", 0).unwrap();
        if held.stdout == "a" {
            break held;
        }
        assert!(std::time::Instant::now() < until);
        std::thread::sleep(std::time::Duration::from_millis(10));
    };
    assert_eq!(prefix.cursor, 1);
    assert!(!prefix.done);
    processes.write_interactive("chunks", "continue\n").unwrap();
    let end = poll_background(&processes, "chunks");
    assert!(end.done);
    assert_eq!(
        processes
            .read_background("chunks", prefix.cursor)
            .unwrap()
            .stdout,
        "汉b"
    );
    assert_eq!(end.exit_code, Some(0));
    fs::remove_dir_all(dir).ok();
}

#[test]
fn denies_dangerous_executables_and_paths() {
    let dir = temp_dir("deny");
    let mutation = Processes::new();

    for bad in ["sudo", "mkfs", "chown", "dd"] {
        let error = mutation
            .run_command(bad, &[], &dir, &[], 1_000, None, None)
            .expect_err("should deny");
        assert_eq!(error.code(), "COMMAND_DENIED", "{bad}");
    }
    // `rm` 不再一律拒（`D-20`），但没有授权根包着工作目录时它哪儿也删不了。
    let error = mutation
        .run_command("rm", &["x".into()], &dir, &[], 1_000, None, None)
        .expect_err("should deny");
    assert_eq!(error.code(), "COMMAND_DENIED");
    // 根外的绝对路径也拒——只接受裸名或根里的本地脚本。
    let error = mutation
        .run_command("/bin/echo", &[], &dir, &[], 1_000, None, None)
        .expect_err("should deny");
    assert_eq!(error.code(), "COMMAND_DENIED");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn does_not_pass_environment_outside_the_allowlist() {
    let dir = temp_dir("env");
    // SAFETY: 单线程测试内设置探针变量。
    unsafe { std::env::set_var("PROLOGUE_RS_PROBE", "must-not-leak") };

    let mutation = Processes::new();
    let receipt = mutation
        .run_command("env", &[], &dir, &["PATH".into()], 5_000, None, None)
        .expect("run");
    // 白名单里只有 PATH——探针变量不该出现。
    assert!(
        !receipt.stdout.contains("must-not-leak"),
        "{}",
        receipt.stdout
    );

    unsafe { std::env::remove_var("PROLOGUE_RS_PROBE") };
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn times_out_without_pretending_to_succeed_or_fail() {
    let dir = temp_dir("timeout");
    let mutation = Processes::new();

    let receipt = mutation
        .run_command(
            "sleep",
            &["5".into()],
            &dir,
            &["PATH".into()],
            150,
            None,
            None,
        )
        .expect("run");
    assert!(receipt.timed_out);
    // 超时**不是退出码 0，也不是某个失败码**——它没有退出码。
    assert_eq!(receipt.exit_code, None);
    assert!(!receipt.cancelled);

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn drains_stdout_and_stderr_together_and_flags_truncation() {
    let dir = temp_dir("dual");
    let mutation = Processes::new();
    let script = "process.stdout.write('O'.repeat(512 * 1024)); process.stderr.write('E'.repeat(128 * 1024));";
    let started = std::time::Instant::now();
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    // 双管道同时排空：不能被满管道堵住再等到超时。
    assert!(!receipt.timed_out, "dual-stream drain timed out");
    assert!(!receipt.cancelled);
    assert_eq!(receipt.exit_code, Some(0));
    assert!(receipt.truncated);
    // 留头也留尾（`D-20`）：各约 32 KiB，中间丢了多少写在正文里，整份不过 64 KiB。
    for (text, fill) in [(&receipt.stdout, 'O'), (&receipt.stderr, 'E')] {
        assert!(text.len() <= 64 * 1024);
        let (head, tail) = text
            .split_once("\n…[")
            .and_then(|(head, rest)| rest.split_once("]…\n").map(|(_, tail)| (head, tail)))
            .expect("omission marker");
        assert!(head.len() > 30 * 1024 && head.chars().all(|one| one == fill));
        assert!(tail.len() > 30 * 1024 && tail.chars().all(|one| one == fill));
    }
    assert!(started.elapsed() < std::time::Duration::from_secs(4));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn cancel_kills_the_process_tree_and_does_not_claim_success() {
    let dir = temp_dir("cancel");
    let after = dir.join("after-cancel.txt");
    let started = dir.join("started.txt");
    let mutation = std::sync::Arc::new(Processes::new());
    let worker = std::sync::Arc::clone(&mutation);
    let handle = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(250));
        worker.cancel_command("c1").expect("cancel")
    });
    let script = format!(
        "const fs = require('fs'); fs.writeFileSync({:?}, '1'); setTimeout(() => fs.writeFileSync({:?}, '1'), 4000);",
        started, after
    );
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script],
            &dir,
            &["PATH".into()],
            20_000,
            Some("c1"),
            None,
        )
        .expect("run");
    let did = handle.join().expect("join");
    assert!(did);
    assert!(receipt.cancelled);
    assert!(!receipt.timed_out);
    assert_eq!(receipt.exit_code, None);
    std::thread::sleep(std::time::Duration::from_millis(500));
    assert!(
        !after.exists(),
        "grandchild/late write must not land after cancel"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn timeout_covers_descendants_after_the_parent_exits() {
    let dir = temp_dir("orphan");
    let late = dir.join("late.txt");
    let mutation = Processes::new();
    let inner = "setTimeout(()=>require('fs').writeFileSync('late.txt','1'),800); setTimeout(()=>process.exit(0),1200);";
    let script = format!(
        "const {{spawn}}=require('child_process'); const child=spawn(process.execPath,['-e',{}],{{stdio:'inherit'}}); child.unref();",
        serde_json::to_string(inner).unwrap()
    );
    let started = std::time::Instant::now();
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script],
            &dir,
            &["PATH".into()],
            150,
            None,
            None,
        )
        .expect("run");
    assert!(receipt.timed_out);
    assert!(!receipt.cancelled);
    assert_eq!(receipt.exit_code, None);
    assert!(started.elapsed() < std::time::Duration::from_millis(800));
    std::thread::sleep(std::time::Duration::from_millis(1200));
    assert!(
        !late.exists(),
        "descendant write must not land after timeout"
    );

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn caps_output_in_bytes_and_keeps_valid_utf8() {
    let dir = temp_dir("utf8");
    let mutation = Processes::new();
    let script =
        "process.stdout.write('汉'.repeat(40000)); process.stderr.write('界'.repeat(40000));";
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    assert!(!receipt.timed_out);
    assert!(receipt.truncated);
    for (text, fill) in [(&receipt.stdout, '汉'), (&receipt.stderr, '界')] {
        // 留头也留尾，两头都切在完整字符上：除了中间那行说明，全是原字。
        let (head, tail) = text
            .split_once("\n…[")
            .and_then(|(head, rest)| rest.split_once("]…\n").map(|(_, tail)| (head, tail)))
            .expect("omission marker");
        assert!(!text.contains('\u{FFFD}'));
        assert!(text.len() <= 64 * 1024);
        assert!(head.chars().all(|one| one == fill));
        assert!(tail.chars().all(|one| one == fill));
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn caps_decoded_replacement_text_not_just_raw_bytes() {
    let dir = temp_dir("invalid-utf8");
    let mutation = Processes::new();
    let script = "process.stdout.write(Buffer.alloc(30000, 255)); process.stderr.write(Buffer.alloc(30000, 254));";
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    assert!(!receipt.timed_out);
    assert!(receipt.truncated);
    assert!(receipt.stdout.len() <= 64 * 1024);
    assert!(receipt.stderr.len() <= 64 * 1024);
    assert!(receipt.stdout.contains('\u{FFFD}'));
    assert!(receipt.stderr.contains('\u{FFFD}'));
    assert!(receipt.stdout.is_char_boundary(receipt.stdout.len()));
    assert!(receipt.stderr.is_char_boundary(receipt.stderr.len()));

    fs::remove_dir_all(&dir).ok();
}

/// 修订身份：**读取和写入两头都要说得出「是哪一版」，而且对得上**。
///
/// 这一条守的是三件事：摘要真的是那些字节的 SHA-256（用一份写死的已知
/// 值比，不用被测代码验自己）；写入回执给的是**写完之后**那一版；写完
/// 再读一次两边对得上。
#[test]
fn grants_are_rechecked_at_the_host_and_a_bad_one_spawns_nothing() {
    let dir = temp_dir("grants");
    let marker = dir.join("ran.txt");
    let mutation = Processes::new();

    // 相对路径不是一份点名：这台 Host 自己拒，进程一个都不起。
    let relative = CommandGrants {
        paths: vec![PathGrant {
            path: "../.npmrc".into(),
            access: GrantAccess::Read,
        }],
        network: false,
    };
    let error = mutation
        .run_command(
            "touch",
            &[marker.to_string_lossy().into_owned()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            Some(&relative),
        )
        .expect_err("relative grant must be denied");
    assert_eq!(error.code(), "COMMAND_DENIED");
    assert!(
        !marker.exists(),
        "a denied grant must not start the process"
    );

    // 什么都没点名也不是一份点名。
    let empty = CommandGrants {
        paths: vec![],
        network: false,
    };
    let error = mutation
        .run_command(
            "touch",
            &[marker.to_string_lossy().into_owned()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            Some(&empty),
        )
        .expect_err("empty grant must be denied");
    assert_eq!(error.code(), "COMMAND_DENIED");
    assert!(!marker.exists());

    // 点得清楚的照跑——这台报 `absent`，核过形状之后没有可放开的东西。
    let named = CommandGrants {
        paths: vec![PathGrant {
            path: dir.to_string_lossy().into_owned(),
            access: GrantAccess::Write,
        }],
        network: true,
    };
    let receipt = mutation
        .run_command(
            "touch",
            &[marker.to_string_lossy().into_owned()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            Some(&named),
        )
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert!(marker.exists());
}
