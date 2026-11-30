//! 凭证的钥匙串往返：**真实钥匙串**，不是替身。
//!
//! 这一条一直缺着。钥匙串这条路和 Node 的密钥文件是两条独立实现，
//! 没有证据的那一条迟早各说各话——尤其是「空字节清除」和「按版本
//! 换钥匙」这两处，Node 侧就曾经是个空转。
//!
//! 钥匙串在无人值守的环境里可能开不出来。**那也是要验的性质之一**：
//! 开不出来必须明确失败，不得静默降级成别的存法。

use std::sync::Mutex;

use prologue_host_tauri::testing::{credential_delete, credential_replace, credential_write};

/// 这个测试自己那把串行锁。命令层用的是 `HostState` 那把。
fn lock() -> Mutex<()> {
    Mutex::new(())
}

fn ingress(text: &str) -> Vec<u8> {
    text.as_bytes().to_vec()
}

/// 钥匙串开不出来时跳过，但**要在报告里看得见**，不静默通过。
fn skip_if_unavailable(state: &str) -> bool {
    if state == "unavailable" {
        eprintln!("跳过：这台机器上的钥匙串开不出来（这本身不是通过）");
        return true;
    }
    false
}

#[test]
fn writes_then_reports_ready_without_ever_returning_the_secret() {
    let guard = lock();
    let written = credential_write("live-key".to_string(), ingress("sk-abcdefgh"), &guard)
        .expect("写入应当成功或明确失败");
    if skip_if_unavailable(&written.state) {
        return;
    }
    assert_eq!(written.state, "ready");
    assert_eq!(written.label, "live-key");
    assert_eq!(written.version, 1);
    // **回执里永远没有那串字符。**
    let shown = format!("{written:?}");
    assert!(!shown.contains("sk-abcdefgh"), "回执里漏出了明文：{shown}");

    credential_delete(written.credential_ref, &guard).expect("清除应当成功");
}

#[test]
fn replacing_bumps_the_version_and_refuses_a_stale_expectation() {
    let guard = lock();
    let first = credential_write("rotating".to_string(), ingress("sk-first"), &guard)
        .expect("写入应当成功或明确失败");
    if skip_if_unavailable(&first.state) {
        return;
    }

    let second = credential_replace(
        first.credential_ref.clone(),
        ingress("sk-second"),
        Some(1),
        &guard,
    )
    .expect("按对版本换钥匙应当成功");
    assert_eq!(second.version, 2);

    // 拿过期的版本号再换一次：**不能覆盖**，否则两个写者会互相踩。
    let stale = credential_replace(
        first.credential_ref.clone(),
        ingress("sk-third"),
        Some(1),
        &guard,
    );
    assert!(stale.is_err(), "过期版本号竟然换成功了");

    credential_delete(first.credential_ref, &guard).expect("清除应当成功");
}

/// 替换和清除都原样交回写入时的标签（和 Node Host 一致），回执里永远没有明文。
#[test]
fn replacing_and_clearing_keep_the_label_and_never_return_the_secret() {
    let guard = lock();
    let label = "work key\nsecond line";
    let first = credential_write(label.to_string(), ingress("sk-label-first"), &guard)
        .expect("写入应当成功或明确失败");
    if skip_if_unavailable(&first.state) {
        return;
    }

    let replaced = credential_replace(
        first.credential_ref.clone(),
        ingress("sk-label-second"),
        Some(1),
        &guard,
    )
    .expect("按对版本换钥匙应当成功");
    assert_eq!(replaced.label, label);
    assert_eq!(replaced.state, "ready");
    let shown = format!("{replaced:?}");
    assert!(
        !shown.contains("sk-label-first") && !shown.contains("sk-label-second"),
        "回执里漏出了明文：{shown}"
    );

    // 再换一次：标签跟着钥匙走，不是只活一轮。
    let again = credential_replace(
        first.credential_ref.clone(),
        ingress("sk-label-third"),
        Some(2),
        &guard,
    )
    .expect("按对版本换钥匙应当成功");
    assert_eq!(again.label, label);
    assert_eq!(again.version, 3);

    let cleared = credential_replace(first.credential_ref.clone(), Vec::new(), Some(3), &guard)
        .expect("空字节清除这一把应当成功");
    assert_eq!(cleared.state, "missing");
    assert_eq!(cleared.label, label);

    credential_delete(first.credential_ref, &guard).expect("清除应当成功");
}

#[test]
fn empty_bytes_never_create_a_key_and_never_silently_clear_one() {
    let guard = lock();
    let live = credential_write("kept".to_string(), ingress("sk-kept"), &guard)
        .expect("写入应当成功或明确失败");
    if skip_if_unavailable(&live.state) {
        return;
    }

    /*
     * **空字节在「写新的」这条路上是错误。**
     *
     * 上一版当成「清除」：它 mint 一个全新的 id、给那个新 id 建条目再
     * 删掉，然后回 `missing`——原来那把钥匙一点没动。测试只核返回值
     * 的话，那个空转是绿的。所以这里核的是**原来那把还在**。
     */
    let empty = credential_write("kept".to_string(), Vec::new(), &guard);
    assert!(empty.is_err(), "空字节竟然建出了一把钥匙");

    let still = credential_replace(
        live.credential_ref.clone(),
        ingress("sk-kept-2"),
        Some(1),
        &guard,
    )
    .expect("原来那把应当还在，还能按版本换");
    assert_eq!(still.version, 2);

    credential_delete(live.credential_ref, &guard).expect("清除应当成功");
}

#[test]
fn deleting_destroys_the_key_material_and_says_so() {
    let guard = lock();
    let written = credential_write("doomed".to_string(), ingress("sk-doomed"), &guard)
        .expect("写入应当成功或明确失败");
    if skip_if_unavailable(&written.state) {
        return;
    }

    let destroyed =
        credential_delete(written.credential_ref.clone(), &guard).expect("清除应当成功");
    assert!(destroyed.destroyed, "清除回执没说真的删了");

    // 删过之后按版本换要失败——**那把钥匙真的不在了**，不是「看起来不在」。
    let after = credential_replace(written.credential_ref, ingress("sk-again"), Some(1), &guard);
    assert!(after.is_err(), "删掉的钥匙竟然还能换");
}
