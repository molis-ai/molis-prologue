//! 凭证的钥匙串往返：**真实钥匙串**，不是替身。
//!
//! 这一条一直缺着。钥匙串这条路和 Node 的密钥文件是两条独立实现，
//! 没有证据的那一条迟早各说各话——尤其是「空字节清除」和「按版本
//! 换钥匙」这两处，Node 侧就曾经是个空转。
//!
//! 钥匙串开不出来时写入明确失败，测试跟着失败，不跳过、不降级成别的存法。
//! 条目落在测试专用的服务名下（`testing` 只给这个），每把都由 [`Written`]
//! 在测试结束时删掉，断言失败也删。

use std::sync::Mutex;

use prologue_host_contract::{CredentialSnapshot, ExactRef};
use prologue_host_tauri::testing::{credential_delete, credential_replace, credential_write};

fn ingress(text: &str) -> Vec<u8> {
    text.as_bytes().to_vec()
}

/// 这个测试写下的那一把，连同它自己那把串行锁（命令层用的是 `HostState` 那把）。
/// 测试怎么结束都在 drop 时删掉——panic 展开时同样会跑。
struct Written {
    lock: Mutex<()>,
    snapshot: CredentialSnapshot,
}

impl Written {
    fn new(label: &str, secret: &str) -> Self {
        let lock = Mutex::new(());
        let snapshot =
            credential_write(label.to_string(), ingress(secret), &lock).expect("真实钥匙串写入");
        Self { lock, snapshot }
    }

    fn credential_ref(&self) -> ExactRef {
        self.snapshot.credential_ref.clone()
    }

    fn replace(
        &self,
        secret: Vec<u8>,
        expected_version: u64,
    ) -> Result<CredentialSnapshot, prologue_host_contract::HostError> {
        credential_replace(
            self.credential_ref(),
            secret,
            Some(expected_version),
            &self.lock,
        )
    }
}

impl Drop for Written {
    fn drop(&mut self) {
        let _ = credential_delete(self.credential_ref(), &self.lock);
    }
}

#[test]
fn writes_then_reports_ready_without_ever_returning_the_secret() {
    let written = Written::new("live-key", "sk-abcdefgh");
    assert_eq!(written.snapshot.state, "ready");
    assert_eq!(written.snapshot.label, "live-key");
    assert_eq!(written.snapshot.version, 1);
    // **回执里永远没有那串字符。**
    let shown = format!("{:?}", written.snapshot);
    assert!(!shown.contains("sk-abcdefgh"), "回执里漏出了明文：{shown}");
}

#[test]
fn replacing_bumps_the_version_and_refuses_a_stale_expectation() {
    let first = Written::new("rotating", "sk-first");

    let second = first
        .replace(ingress("sk-second"), 1)
        .expect("按对版本换钥匙应当成功");
    assert_eq!(second.version, 2);

    // 拿过期的版本号再换一次：**不能覆盖**，否则两个写者会互相踩。
    let stale = first.replace(ingress("sk-third"), 1);
    assert!(stale.is_err(), "过期版本号竟然换成功了");
}

/// 替换和清除都原样交回写入时的标签（和 Node Host 一致），回执里永远没有明文。
#[test]
fn replacing_and_clearing_keep_the_label_and_never_return_the_secret() {
    let label = "work key\nsecond line";
    let first = Written::new(label, "sk-label-first");

    let replaced = first
        .replace(ingress("sk-label-second"), 1)
        .expect("按对版本换钥匙应当成功");
    assert_eq!(replaced.label, label);
    assert_eq!(replaced.state, "ready");
    let shown = format!("{replaced:?}");
    assert!(
        !shown.contains("sk-label-first") && !shown.contains("sk-label-second"),
        "回执里漏出了明文：{shown}"
    );

    // 再换一次：标签跟着钥匙走，不是只活一轮。
    let again = first
        .replace(ingress("sk-label-third"), 2)
        .expect("按对版本换钥匙应当成功");
    assert_eq!(again.label, label);
    assert_eq!(again.version, 3);

    let cleared = first
        .replace(Vec::new(), 3)
        .expect("空字节清除这一把应当成功");
    assert_eq!(cleared.state, "missing");
    assert_eq!(cleared.label, label);
}

#[test]
fn empty_bytes_never_create_a_key_and_never_silently_clear_one() {
    let live = Written::new("kept", "sk-kept");

    /*
     * **空字节在「写新的」这条路上是错误。**
     *
     * 上一版当成「清除」：它 mint 一个全新的 id、给那个新 id 建条目再
     * 删掉，然后回 `missing`——原来那把钥匙一点没动。测试只核返回值
     * 的话，那个空转是绿的。所以这里核的是**原来那把还在**。
     */
    let empty = credential_write("kept".to_string(), Vec::new(), &live.lock);
    assert!(empty.is_err(), "空字节竟然建出了一把钥匙");

    let still = live
        .replace(ingress("sk-kept-2"), 1)
        .expect("原来那把应当还在，还能按版本换");
    assert_eq!(still.version, 2);
}

#[test]
fn deleting_destroys_the_key_material_and_says_so() {
    let written = Written::new("doomed", "sk-doomed");

    let destroyed =
        credential_delete(written.credential_ref(), &written.lock).expect("清除应当成功");
    assert!(destroyed.destroyed, "清除回执没说真的删了");

    // 删过之后按版本换要失败——**那把钥匙真的不在了**，不是「看起来不在」。
    let after = written.replace(ingress("sk-again"), 1);
    assert!(after.is_err(), "删掉的钥匙竟然还能换");
}
