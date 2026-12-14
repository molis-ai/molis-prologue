//! 生产进程主人在真实进程与管道上的回归。
use prologue_host_tauri::testing::{
    CommandGrants, GrantAccess, PathGrant, Processes, SpawnOptions,
};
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
            .read_background(id, 0, None)
            .expect("read output without poisoning the owner");
        if output.done || std::time::Instant::now() >= until {
            return output;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[test]
fn background_drains_both_pipes_before_the_process_exits() {
    // `HP-27`：窗口只留最新的字节，旧的滑出去并报丢了多少；子进程从不因为没人读而卡住。
    let dir = temp_dir("background-pipes");
    let mutation = Processes::new().with_output_window(65536);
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
            &SpawnOptions::default(),
        )
        .unwrap();
    let result = poll_background(&mutation, "both");
    mutation.cancel_command("both").unwrap();
    fs::remove_dir_all(dir).ok();
    assert!(result.done, "stderr must drain while stdout is still open");
    assert_eq!(result.stdout, "done");
    assert_eq!(result.exit_code, Some(0));
    assert_eq!(result.stderr.len(), 65536);
    assert_eq!(result.stderr_dropped_bytes, Some(262144 - 65536));
    assert_eq!(result.dropped_bytes, None);
    assert!(result.truncated);
}

#[test]
fn background_output_past_the_old_64_kib_cap_keeps_the_newest_bytes() {
    // 原来后台输出一辈子只留前 64 KiB，之后的全丢。现在窗口滑动：最后那几行（报错多半在那儿）一定在。
    let dir = temp_dir("background-tail");
    let processes = Processes::new();
    processes
        .start_background(
            "python3",
            &[
                "-c".into(),
                "import sys\nfor n in range(40000): print(f'line {n:06d}')".into(),
            ],
            &dir,
            &["PATH".into()],
            "tail",
            &SpawnOptions::default(),
        )
        .unwrap();
    let receipt = processes.wait_background("tail").unwrap();
    fs::remove_dir_all(dir).ok();
    assert_eq!(receipt.exit_code, Some(0));
    assert!(
        !receipt.truncated,
        "{} bytes fit the default window",
        receipt.stdout.len()
    );
    assert!(receipt.stdout.len() > 64 * 1024);
    assert!(receipt.stdout.ends_with("line 039999\n"));

    let dir = temp_dir("background-tail-small");
    let small = Processes::new().with_output_window(4096);
    small
        .start_background(
            "python3",
            &[
                "-c".into(),
                "import sys\nfor n in range(40000): print(f'line {n:06d}')".into(),
            ],
            &dir,
            &["PATH".into()],
            "tail",
            &SpawnOptions::default(),
        )
        .unwrap();
    let receipt = small.wait_background("tail").unwrap();
    fs::remove_dir_all(dir).ok();
    assert!(receipt.truncated);
    assert!(
        receipt.stdout.starts_with("…["),
        "{}",
        &receipt.stdout[..40]
    );
    assert!(receipt.stdout.ends_with("line 039999\n"));
}

#[test]
fn user_retention_is_respected() {
    let dir = temp_dir("configured-output");
    let host = Processes::new()
        .with_output_window(5)
        .with_finished_retention(Some(8), Some(4));
    for id in ["one", "two"] {
        host.start_background(
            "python3",
            &["-c".into(), "print('abcdef')".into()],
            &dir,
            &["PATH".into()],
            id,
            &SpawnOptions::default(),
        )
        .unwrap();
        let output = poll_background(&host, id);
        assert_eq!(output.stdout, "cdef\n");
        assert_eq!(output.dropped_bytes, Some(2));
    }
    let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while host.read_background("one", 0, None).is_ok() {
        assert!(std::time::Instant::now() < until);
        std::thread::yield_now();
    }
    assert!(host.read_background("two", 0, None).is_ok());
}

#[test]
fn both_offsets_follow_pipe_bytes_after_invalid_utf8_and_clipping() {
    let dir = temp_dir("two-offsets");
    let host = Processes::new().with_output_window(65536);
    host.start_background(
        "python3",
        &[
            "-c".into(),
            "import os;os.write(1,b'ok');os.write(2,b'x'*65536+b'\\xff'+bytes([0xe4,0xb8]))".into(),
        ],
        &dir,
        &["PATH".into()],
        "pipes",
        &SpawnOptions::default(),
    )
    .unwrap();
    let all = poll_background(&host, "pipes");
    assert!(all.done);
    assert_eq!((all.cursor, all.stderr_cursor), (2, 65539));
    assert_eq!(all.stderr_dropped_bytes, Some(3));
    let last = host.read_background("pipes", 2, Some(65536)).unwrap();
    assert!(last.stdout.is_empty());
    assert_eq!(last.stderr, "��");
    assert_eq!(last.stderr_cursor, 65539);
    assert!(
        host.read_background("pipes", 0, Some(last.stderr_cursor))
            .unwrap()
            .stderr
            .is_empty()
    );
    assert_eq!(
        host.read_background("pipes", 0, Some(65536))
            .unwrap()
            .stdout,
        "ok"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn background_multibyte_limit_and_cursor_never_panic() {
    let dir = temp_dir("background-utf8");
    let mutation = Processes::new().with_output_window(65536);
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
            &SpawnOptions::default(),
        )
        .unwrap();
    let result = poll_background(&mutation, "utf8");
    assert!(result.done);
    assert_eq!(result.exit_code, Some(0));
    assert!(result.stdout.len() <= 65536);
    assert!(result.stdout.chars().all(|one| one == '汉'));
    assert!(result.truncated);
    // 窗口起点切在半个字符上：那半个算丢掉的，交出来的仍然全是完整字符。
    assert_eq!(result.dropped_bytes, Some(66000 - result.stdout.len()));
    // 游标落在早已滑出去、又在字符中间的位置：照读，不报错。
    let late = mutation.read_background("utf8", 1, None).unwrap();
    assert!(late.truncated);
    assert_eq!(late.stdout, result.stdout);
    assert!(
        mutation
            .read_background("utf8", result.cursor, None)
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
    mutation.open_interactive("python3", &["-c".into(), "import os,sys; sys.stdin.readline(); os.write(2,b'e'*262144); os.write(1,b'answer'); sys.exit(7)".into()], &dir, &["PATH".into()], "interactive", &[]).unwrap();
    mutation.write_interactive("interactive", "go\n").unwrap();
    let result = poll_background(&mutation, "interactive");
    mutation.close_interactive("interactive").unwrap();
    fs::remove_dir_all(dir).ok();
    assert!(result.done, "interactive stderr must not block the child");
    assert_eq!(result.stdout, "answer");
    assert_eq!(result.exit_code, Some(7));
    // 256 KiB 的 stderr 越过了原来 64 KiB 的一辈子上限，照样交得出来、没丢（`HP-27`）。
    assert!(!result.truncated);
}

#[test]
fn a_closed_interactive_session_reads_done_once_and_is_then_gone() {
    // `HP-23`：关掉就结束了，再读拿得到 `done`、不报错；交出 `done` 的那一次读之后这一条不再留着。
    let dir = temp_dir("interactive-close");
    let processes = Processes::new();
    processes
        .open_interactive("cat", &[], &dir, &["PATH".into()], "closing", &[])
        .expect("open");
    processes.close_interactive("closing").expect("close");
    processes.close_interactive("closing").expect("close twice");
    let last = processes
        .read_background("closing", 0, None)
        .expect("read after close");
    assert!(last.done);
    let gone = processes
        .read_background("closing", last.cursor, None)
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
            &SpawnOptions::default(),
        )
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout.trim(), "hello prologue");
    assert!(!receipt.timed_out);

    // 失败也是执行事实，不是异常。
    let failed = mutation
        .run_command(
            "false",
            &[],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
            &SpawnOptions::default(),
        )
        .expect("run");
    assert_ne!(failed.exit_code, Some(0));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn background_exposes_progress_and_cancels_the_process_tree() {
    let dir = temp_dir("background-cancel");
    let processes = Processes::new();
    processes.start_background("python3", &["-c".into(),
        "import os,subprocess,time; subprocess.Popen(['python3','-c',\"import time; time.sleep(.6); open('late','w').write('escaped')\"]); os.write(1,b'ready'); time.sleep(10)".into()], &dir, &["PATH".into()], "tree", &SpawnOptions::default()).unwrap();
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    loop {
        let held = processes.read_background("tree", 0, None).unwrap();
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
        "import os,sys; os.write(1,b'a\\xe6\\xb1'); sys.stdin.readline(); os.write(1,b'\\x89b')".into()], &dir, &["PATH".into()], "chunks", &[]).unwrap();
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    let prefix = loop {
        let held = processes.read_background("chunks", 0, None).unwrap();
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
            .read_background("chunks", prefix.cursor, None)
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
            .run_command(
                bad,
                &[],
                &dir,
                &[],
                1_000,
                None,
                None,
                &SpawnOptions::default(),
            )
            .expect_err("should deny");
        assert_eq!(error.code(), "COMMAND_DENIED", "{bad}");
    }
    // `rm` 不再一律拒（`D-20`），但没有授权根包着工作目录时它哪儿也删不了。
    let error = mutation
        .run_command(
            "rm",
            &["x".into()],
            &dir,
            &[],
            1_000,
            None,
            None,
            &SpawnOptions::default(),
        )
        .expect_err("should deny");
    assert_eq!(error.code(), "COMMAND_DENIED");
    // 根外的绝对路径也拒——只接受裸名或根里的本地脚本。
    let error = mutation
        .run_command(
            "/bin/echo",
            &[],
            &dir,
            &[],
            1_000,
            None,
            None,
            &SpawnOptions::default(),
        )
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
        .run_command(
            "env",
            &[],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
            &SpawnOptions::default(),
        )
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
            &SpawnOptions::default(),
        )
        .expect("run");
    assert!(receipt.timed_out);
    // 超时**不是退出码 0，也不是某个失败码**——它没有退出码。
    assert_eq!(receipt.exit_code, None);
    assert!(!receipt.cancelled);

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn foreground_keeps_full_text_until_each_stream_exceeds_app_budget() {
    let dir = temp_dir("foreground");
    for limit in [None, Some(196608), Some(65536), Some(127), Some(3), Some(0)] {
        let size = limit.filter(|n| *n >= 65536).unwrap_or(196608);
        let script = format!(
            "process.stdout.write('A'.repeat({size}/2)+'MID'+'B'.repeat({size}/2-3));process.stderr.write('HEAD'+'汉'.repeat(60000)+'TAIL');"
        );
        let receipt = Processes::new()
            .with_foreground_output_bytes(limit)
            .run_command(
                "node",
                &["-e".into(), script],
                &dir,
                &["PATH".into()],
                5000,
                None,
                None,
                &SpawnOptions::default(),
            )
            .expect("run");
        assert_eq!(receipt.exit_code, Some(0));
        let budget = limit.unwrap_or(usize::MAX);
        if budget >= size {
            assert!(
                receipt.stdout
                    == format!("{}MID{}", "A".repeat(size / 2), "B".repeat(size / 2 - 3))
            );
        }
        assert!(receipt.stdout.len() <= budget && receipt.stderr.len() <= budget);
        assert_eq!(receipt.truncated, budget < 180008);
        assert!(!receipt.stderr.contains('\u{fffd}'));
        if budget >= 180008 {
            assert!(receipt.stderr == format!("HEAD{}TAIL", "汉".repeat(60000)));
        } else if budget >= 127 {
            let (start, rest) = receipt.stderr.split_once("\n…[").expect("start");
            let (omitted, end) = rest
                .split_once(" bytes of output omitted]…\n")
                .expect("end");
            assert!(start.starts_with("HEAD") && end.ends_with("TAIL"));
            assert_eq!(
                start.len() + end.len() + omitted.parse::<usize>().unwrap(),
                180008
            );
        }
    }
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn drains_stdout_and_stderr_together_and_flags_truncation() {
    let dir = temp_dir("dual");
    let mutation = Processes::new().with_foreground_output_bytes(Some(64 * 1024));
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
            &SpawnOptions::default(),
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
            &SpawnOptions::default(),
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
            &SpawnOptions::default(),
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
    let mutation = Processes::new().with_foreground_output_bytes(Some(64 * 1024));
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
            &SpawnOptions::default(),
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
    let mutation = Processes::new().with_foreground_output_bytes(Some(64 * 1024));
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
            &SpawnOptions::default(),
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
            &SpawnOptions::default(),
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
            &SpawnOptions::default(),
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
            &SpawnOptions::default(),
        )
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert!(marker.exists());
}

#[test]
fn stdin_is_delivered_and_then_closed() {
    // 命令型钩子的载荷走 stdin（`PL-18`）：写完就关，读到 EOF 的子进程才会退出。
    let dir = temp_dir("stdin");
    let processes = Processes::new();
    let payload = format!(
        "{{\"event\":\"tool-before\",\"input\":\"{}\"}}",
        "x".repeat(300_000)
    );
    let receipt = processes
        .run_command(
            "python3",
            &[
                "-c".into(),
                "import sys; data = sys.stdin.read(); print(len(data), data[:10])".into(),
            ],
            &dir,
            &["PATH".into()],
            10_000,
            None,
            None,
            &SpawnOptions {
                progress: None,
                stdin: Some(payload.clone()),
                env_without_userinfo: Vec::new(),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(receipt.exit_code, Some(0), "{}", receipt.stderr);
    assert!(!receipt.timed_out, "stdin must reach EOF");
    assert_eq!(
        receipt.stdout.trim(),
        format!("{} {}", payload.len(), &payload[..10])
    );

    // 不给 stdin 时子进程的 stdin 是空的：读一下就是 EOF，不挂住。
    let empty = processes
        .run_command(
            "python3",
            &[
                "-c".into(),
                "import sys; print(len(sys.stdin.read()))".into(),
            ],
            &dir,
            &["PATH".into()],
            10_000,
            None,
            None,
            &SpawnOptions::default(),
        )
        .unwrap();
    assert_eq!(empty.stdout.trim(), "0");

    // 后台命令同一条。
    processes
        .start_background(
            "cat",
            &[],
            &dir,
            &["PATH".into()],
            "fed",
            &SpawnOptions {
                progress: None,
                stdin: Some("piped in".into()),
                env_without_userinfo: Vec::new(),
                ..Default::default()
            },
        )
        .unwrap();
    let fed = processes.wait_background("fed").unwrap();
    assert_eq!(fed.stdout, "piped in");
    assert_eq!(fed.exit_code, Some(0));
    fs::remove_dir_all(dir).ok();
}

#[test]
fn a_long_interactive_session_streams_well_past_64_kib() {
    // 桌面 stdio MCP 的那条命（`HP-27`）：原来交互输出一辈子 64 KiB，之后的字节全丢，会话就此读不到答复。
    let dir = temp_dir("interactive-long");
    let processes = Processes::new();
    processes
        .open_interactive(
            "python3",
            &[
                "-c".into(),
                "import sys\nfor line in sys.stdin:\n    sys.stdout.write(line.strip() * 1000 + '\\n'); sys.stdout.flush()"
                    .into(),
            ],
            &dir,
            &["PATH".into()],
            "long",
            &[],
        )
        .unwrap();
    let mut cursor = 0;
    let mut total = 0;
    for round in 0..300 {
        let word = format!("{:03}", round % 1000);
        processes
            .write_interactive("long", &format!("{word}\n"))
            .unwrap();
        let mut line = String::new();
        while !line.ends_with('\n') {
            let page = processes
                .read_interactive("long", cursor, None, Some(5_000))
                .unwrap();
            assert!(!page.truncated, "round {round}");
            assert!(!page.done, "round {round}");
            cursor = page.cursor;
            line.push_str(&page.stdout);
        }
        assert_eq!(line, format!("{}\n", word.repeat(1000)));
        total += line.len();
    }
    processes.close_interactive("long").unwrap();
    fs::remove_dir_all(dir).ok();
    assert!(total > 600 * 1024, "{total}");
}

#[test]
fn wait_ms_returns_on_new_bytes_on_exit_on_close_and_at_the_deadline() {
    use std::time::{Duration, Instant};
    let dir = temp_dir("interactive-wait");
    let processes = Processes::new();
    processes
        .open_interactive(
            "python3",
            &[
                "-c".into(),
                "import sys\nfor line in sys.stdin:\n    sys.stdout.write(line); sys.stdout.flush()\n    if line.strip() == 'bye': break"
                    .into(),
            ],
            &dir,
            &["PATH".into()],
            "waiting",
            &[],
        )
        .unwrap();

    // 到点：没有输出，等满就回，空手。
    let started = Instant::now();
    let idle = processes
        .read_interactive("waiting", 0, None, Some(300))
        .unwrap();
    let waited = started.elapsed();
    assert!(idle.stdout.is_empty() && !idle.done);
    assert!(waited >= Duration::from_millis(280), "{waited:?}");
    assert!(waited < Duration::from_secs(3), "{waited:?}");

    // 新字节：写进去之后，等着的读马上回，不等满 10 秒。
    let started = Instant::now();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            std::thread::sleep(Duration::from_millis(200));
            processes.write_interactive("waiting", "ping\n").unwrap();
        });
        let page = processes
            .read_interactive("waiting", 0, None, Some(10_000))
            .unwrap();
        assert_eq!(page.stdout, "ping\n");
    });
    assert!(started.elapsed() < Duration::from_secs(5));

    // 退出：进程自己结束，等着的读马上回 `done`。
    let cursor = "ping\n".len();
    let started = Instant::now();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            std::thread::sleep(Duration::from_millis(200));
            processes.write_interactive("waiting", "bye\n").unwrap();
        });
        let mut page = processes
            .read_interactive("waiting", cursor, None, Some(10_000))
            .unwrap();
        let mut seen = page.stdout.clone();
        while !page.done {
            page = processes
                .read_interactive("waiting", page.cursor, None, Some(10_000))
                .unwrap();
            seen.push_str(&page.stdout);
        }
        assert_eq!(seen, "bye\n");
        assert_eq!(page.exit_code, Some(0));
    });
    assert!(started.elapsed() < Duration::from_secs(5));
    processes.close_interactive("waiting").unwrap();

    // 关掉（取消）：等着的读当场醒，交出 `done`，不等到点。
    processes
        .open_interactive("cat", &[], &dir, &["PATH".into()], "closing", &[])
        .unwrap();
    let started = Instant::now();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            std::thread::sleep(Duration::from_millis(200));
            processes.close_interactive("closing").unwrap();
        });
        let page = processes
            .read_interactive("closing", 0, None, Some(10_000))
            .unwrap();
        assert!(page.done);
        assert_eq!(page.exit_code, None);
    });
    assert!(started.elapsed() < Duration::from_secs(5));
    fs::remove_dir_all(dir).ok();
}

#[test]
fn proxy_values_with_userinfo_are_not_passed() {
    // `C-02`：点名「值里不许带凭据」的变量，值里带用户名 / 密码就不给子进程；干净的照给；没点名的是 App 的决定，照给。
    let dir = temp_dir("proxy-userinfo");
    // SAFETY: 这几个变量名只在这一个测试里用。
    unsafe {
        std::env::set_var(
            "PROLOGUE_RS_PROXY_CRED",
            "http://user:secret@proxy.example:8080",
        );
        std::env::set_var("PROLOGUE_RS_PROXY_BARE", "user:secret@proxy.example:8080");
        std::env::set_var(
            "PROLOGUE_RS_PROXY_SLASH",
            "http:/user:secret@proxy.example:8080",
        );
        std::env::set_var("PROLOGUE_RS_PROXY_CLEAN", "http://proxy.example:8080");
        std::env::set_var(
            "PROLOGUE_RS_PROXY_NAMED",
            "http://app:chosen@proxy.example:8080",
        );
    }
    let processes = Processes::new();
    let names: Vec<String> = [
        "PATH",
        "PROLOGUE_RS_PROXY_CRED",
        "PROLOGUE_RS_PROXY_BARE",
        "PROLOGUE_RS_PROXY_SLASH",
        "PROLOGUE_RS_PROXY_CLEAN",
        "PROLOGUE_RS_PROXY_NAMED",
    ]
    .iter()
    .map(|one| one.to_string())
    .collect();
    let checked: Vec<String> = [
        "PROLOGUE_RS_PROXY_CRED",
        "PROLOGUE_RS_PROXY_BARE",
        "PROLOGUE_RS_PROXY_SLASH",
        "PROLOGUE_RS_PROXY_CLEAN",
    ]
    .iter()
    .map(|one| one.to_string())
    .collect();
    let receipt = processes
        .run_command(
            "env",
            &[],
            &dir,
            &names,
            5_000,
            None,
            None,
            &SpawnOptions {
                progress: None,
                stdin: None,
                env_without_userinfo: checked.clone(),
                ..Default::default()
            },
        )
        .unwrap();
    assert!(
        !receipt.stdout.contains("PROLOGUE_RS_PROXY_CRED"),
        "{}",
        receipt.stdout
    );
    assert!(
        !receipt.stdout.contains("PROLOGUE_RS_PROXY_SLASH"),
        "{}",
        receipt.stdout
    );
    assert!(
        !receipt.stdout.contains("PROLOGUE_RS_PROXY_BARE"),
        "{}",
        receipt.stdout
    );
    assert!(
        receipt
            .stdout
            .contains("PROLOGUE_RS_PROXY_CLEAN=http://proxy.example:8080")
    );
    assert!(
        receipt
            .stdout
            .contains("PROLOGUE_RS_PROXY_NAMED=http://app:chosen@proxy.example:8080")
    );

    // 交互进程（stdio MCP 走的那一条）同一条。
    processes
        .open_interactive("env", &[], &dir, &names, "proxy-env", &checked)
        .unwrap();
    let mut page = processes
        .read_interactive("proxy-env", 0, None, Some(5_000))
        .unwrap();
    let mut seen = page.stdout.clone();
    while !page.done {
        page = processes
            .read_interactive("proxy-env", page.cursor, None, Some(5_000))
            .unwrap();
        seen.push_str(&page.stdout);
    }
    processes.close_interactive("proxy-env").unwrap();
    assert!(!seen.contains("PROLOGUE_RS_PROXY_CRED"), "{seen}");
    assert!(
        seen.contains("PROLOGUE_RS_PROXY_CLEAN=http://proxy.example:8080"),
        "{seen}"
    );
    unsafe {
        for name in [
            "PROLOGUE_RS_PROXY_CRED",
            "PROLOGUE_RS_PROXY_BARE",
            "PROLOGUE_RS_PROXY_SLASH",
            "PROLOGUE_RS_PROXY_CLEAN",
            "PROLOGUE_RS_PROXY_NAMED",
        ] {
            std::env::remove_var(name);
        }
    }
    fs::remove_dir_all(dir).ok();
}

fn big_stdin() -> SpawnOptions {
    SpawnOptions {
        progress: None,
        stdin: Some("x".repeat(8 * 1024 * 1024)),
        env_without_userinfo: Vec::new(),
        ..Default::default()
    }
}

#[test]
fn a_child_that_exits_without_reading_a_large_stdin_does_not_hang() {
    let dir = temp_dir("stdin-early-exit");
    let processes = Processes::new();
    let started = std::time::Instant::now();
    let receipt = processes
        .run_command(
            "python3",
            &["-c".into(), "import sys; sys.exit(3)".into()],
            &dir,
            &["PATH".into()],
            20_000,
            None,
            None,
            &big_stdin(),
        )
        .unwrap();
    assert_eq!(receipt.exit_code, Some(3));
    assert!(!receipt.timed_out);
    processes
        .start_background(
            "python3",
            &["-c".into(), "import sys; sys.exit(4)".into()],
            &dir,
            &["PATH".into()],
            "early",
            &big_stdin(),
        )
        .unwrap();
    assert_eq!(
        processes.wait_background("early").unwrap().exit_code,
        Some(4)
    );
    assert!(started.elapsed() < std::time::Duration::from_secs(15));
    fs::remove_dir_all(dir).ok();
}

#[test]
fn a_large_stdin_while_the_child_floods_stdout_does_not_deadlock() {
    let dir = temp_dir("stdin-flood");
    let processes = Processes::new();
    let flood = "import sys\nn = 0\nwhile True:\n    c = sys.stdin.buffer.read(65536)\n    if not c: break\n    n += len(c)\n    sys.stdout.buffer.write(b'y' * len(c)); sys.stdout.flush()\nsys.stderr.write(str(n))";
    let receipt = processes
        .run_command(
            "python3",
            &["-c".into(), flood.into()],
            &dir,
            &["PATH".into()],
            30_000,
            None,
            None,
            &big_stdin(),
        )
        .unwrap();
    assert!(!receipt.timed_out);
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stderr, (8 * 1024 * 1024).to_string());
    processes
        .start_background(
            "python3",
            &["-c".into(), flood.into()],
            &dir,
            &["PATH".into()],
            "flood",
            &big_stdin(),
        )
        .unwrap();
    let receipt = processes.wait_background("flood").unwrap();
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stderr, (8 * 1024 * 1024).to_string());
    fs::remove_dir_all(dir).ok();
}

#[test]
fn cancelling_mid_write_does_not_hang_and_says_cancelled() {
    let dir = temp_dir("stdin-cancel");
    let processes = Processes::new();
    let sleeper = ["-c".to_string(), "import time; time.sleep(60)".to_string()];
    std::thread::scope(|scope| {
        scope.spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(300));
            assert!(processes.cancel_command("fg-cancel").unwrap());
        });
        let receipt = processes
            .run_command(
                "python3",
                &sleeper,
                &dir,
                &["PATH".into()],
                30_000,
                Some("fg-cancel"),
                None,
                &big_stdin(),
            )
            .unwrap();
        assert!(receipt.cancelled);
        assert_eq!(receipt.exit_code, None);
    });
    processes
        .start_background(
            "python3",
            &sleeper,
            &dir,
            &["PATH".into()],
            "bg-cancel",
            &big_stdin(),
        )
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(processes.cancel_command("bg-cancel").unwrap());
    let receipt = processes.wait_background("bg-cancel").unwrap();
    assert!(receipt.cancelled);
    assert_eq!(receipt.exit_code, None);
    fs::remove_dir_all(dir).ok();
}

#[test]
fn finished_background_output_is_bounded_oldest_first() {
    // `L5`：已经结束的后台命令输出合起来不超过 8 扇窗口，从最早结束的那一条起放掉。
    let dir = temp_dir("background-reap");
    let processes = Processes::new().with_output_window(4096);
    for n in 0..12 {
        let id = format!("done-{n}");
        processes
            .start_background(
                "python3",
                &[
                    "-c".into(),
                    format!("import sys; sys.stdout.write('{}' * 8192)", n % 10),
                ],
                &dir,
                &["PATH".into()],
                &id,
                &SpawnOptions::default(),
            )
            .unwrap();
        let receipt = processes.wait_background(&id).unwrap();
        assert!(receipt.stdout.ends_with(&(n % 10).to_string().repeat(4096)));
    }
    // 回收在等待线程里，紧跟在「结束」之后：给它一点时间。
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    while processes.read_background("done-0", 0, None).is_ok() {
        assert!(
            std::time::Instant::now() < until,
            "the oldest is never released"
        );
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let gone = processes.read_background("done-0", 0, None).unwrap_err();
    assert_eq!(gone.code(), "COMMAND_FAILED");
    assert!(
        format!("{gone:?}").contains("finished and its output was released"),
        "{gone:?}"
    );
    let never = processes
        .read_background("never-started", 0, None)
        .unwrap_err();
    assert!(
        format!("{never:?}").contains("no background command"),
        "{never:?}"
    );
    let last = processes.read_background("done-11", 0, None).unwrap();
    assert!(last.done);
    assert_eq!(last.stdout, "1".repeat(4096));
    fs::remove_dir_all(dir).ok();
}

#[test]
fn half_a_character_is_not_new_output_and_stray_bytes_are_not_dropped() {
    use std::time::{Duration, Instant};
    let dir = temp_dir("interactive-half");
    let processes = Processes::new();
    processes
        .open_interactive(
            "python3",
            &[
                "-c".into(),
                "import os,time; os.write(1, b'\\xe6\\xb1'); time.sleep(5)".into(),
            ],
            &dir,
            &["PATH".into()],
            "half",
            &[],
        )
        .unwrap();
    std::thread::sleep(Duration::from_millis(300));
    let started = Instant::now();
    let page = processes
        .read_interactive("half", 0, None, Some(400))
        .unwrap();
    assert!(page.stdout.is_empty() && !page.done);
    assert!(
        started.elapsed() >= Duration::from_millis(380),
        "{:?}",
        started.elapsed()
    );
    processes.close_interactive("half").unwrap();

    processes
        .open_interactive(
            "python3",
            &["-c".into(), "import os; os.write(1, b'\\x80ab')".into()],
            &dir,
            &["PATH".into()],
            "stray",
            &[],
        )
        .unwrap();
    let mut page = processes
        .read_interactive("stray", 0, None, Some(5_000))
        .unwrap();
    let mut seen = page.stdout.clone();
    assert_eq!(page.dropped_bytes, None);
    while !page.done {
        page = processes
            .read_interactive("stray", page.cursor, None, Some(5_000))
            .unwrap();
        assert_eq!(page.dropped_bytes, None);
        seen.push_str(&page.stdout);
    }
    assert_eq!(seen, "\u{fffd}ab");
    processes.close_interactive("stray").unwrap();
    fs::remove_dir_all(dir).ok();
}

#[cfg(unix)]
#[test]
fn foreground_progress_is_bounded_and_counts_split_output_on_both_pipes() {
    use std::sync::{Arc, Mutex};
    let dir = temp_dir("progress");
    let seen = dir.join("seen");
    let captured = Arc::new(Mutex::new(Vec::new()));
    let sink = captured.clone();
    let receipt = Processes::new().run_command(
        "sh",
        &["-c".into(), r#"printf '\344\270'; sleep 0.25; printf '\255\n'; i=0; while [ ! -f seen ] && [ "$i" -lt 250 ]; do sleep .02; i=$((i+1)); done; test -f seen || exit 9; printf 'one\ntwo\nthree\nfour\n' >&2"#.into()],
        &dir, &["PATH".into()], 10000, Some("progress"), None,
        &SpawnOptions { progress: Some(Arc::new(move |frame| { if frame.tail.iter().any(|one| one == "中") { fs::write(&seen, b"ok").unwrap(); } sink.lock().unwrap().push(frame); })), ..Default::default() },
    ).expect("process completed");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout, "中\n");
    let frames = captured.lock().unwrap();
    assert_eq!(frames.first().unwrap().bytes, 0);
    assert!(
        frames
            .iter()
            .all(|frame| frame.tail.len() <= 3 && !frame.tail.join("").contains('�'))
    );
    assert!(frames.windows(2).all(|w| w[0].bytes < w[1].bytes));
    let last = frames.last().unwrap();
    assert_eq!(
        last.bytes,
        (receipt.stdout.len() + receipt.stderr.len()) as u64
    );
    assert_eq!(last.tail, ["two", "three", "four"]);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn foreground_progress_omits_private_blocks_before_tail_sampling() {
    use std::sync::{Arc, Mutex};
    let dir = temp_dir("private-block");
    let captured = Arc::new(Mutex::new(Vec::new()));
    let sink = captured.clone();
    let receipt = Processes::new().run_command(
        "sh",
        &["-c".into(), r"printf '%16384s' x; printf '%s\n' '-----BEGIN PRIVATE KEY-----' a b c d sample-hidden-marker; printf 'on-stderr\n' >&2; sleep .4; printf '%s\n' late-hidden-marker '-----END PRIVATE KEY-----' after".into()],
        &dir, &["PATH".into()], 10000, Some("private"), None,
        &SpawnOptions { progress: Some(Arc::new(move |frame| sink.lock().unwrap().extend(frame.tail))), ..Default::default() },
    ).expect("process completed");
    assert_eq!(receipt.exit_code, Some(0));
    assert!(receipt.stdout.contains("sample-hidden-marker"));
    let lines = captured.lock().unwrap();
    assert!(lines.iter().any(|l| l == "on-stderr"));
    assert!(lines.iter().any(|l| l == "after"));
    assert!(!lines.join(" ").contains("hidden-marker"));
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn background_cancellation_after_leader_exit_reaches_the_child() {
    let dir = temp_dir("post-leader");
    let processes = Processes::new();
    let script = "const child=require('node:child_process').spawn(process.execPath,['-e',\"const f=require('node:fs');f.writeFileSync('started','1');setTimeout(()=>f.writeFileSync('late','1'),550);setTimeout(()=>process.exit(0),800)\"], {stdio:'inherit'});child.unref();";
    let id = processes
        .start_background(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            "late",
            &SpawnOptions::default(),
        )
        .unwrap();
    let until = std::time::Instant::now() + std::time::Duration::from_secs(4);
    while !dir.join("started").exists() && std::time::Instant::now() < until {
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert!(dir.join("started").exists());
    let stopped = processes.cancel_command(&id).unwrap();
    let receipt = processes.wait_background(&id).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(650));
    assert!(!dir.join("late").exists());
    assert!(stopped && receipt.cancelled && receipt.exit_code.is_none());
    assert!(!processes.cancel_command(&id).unwrap());
    std::fs::remove_dir_all(dir).unwrap();
}
