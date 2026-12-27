//! 出网调用簿：在途与到头的模型网络调用（与 Node Host `NodeNetworkCalls` 同契约）。
//!
//! 在途记录握着请求体；到头（完成、失败、取消、过期清扫）立刻放掉请求体与一次性许可，
//! 只保留有界（`MAX_SETTLED_CALLS`）的终态元数据供 `inspect` 与重放拦截。

use std::collections::{HashMap, VecDeque};

use prologue_host_contract::{
    HostError, ModelAnswer, ModelAnswerFields, ModelAuthScheme, ModelNetworkInspect,
    ModelNetworkMethod, NetworkChannel,
};
use tokio::sync::watch;
use zeroize::Zeroizing;

pub(crate) const MAX_SETTLED_CALLS: usize = 1024;

pub(crate) struct PreparedCall {
    pub endpoint: String,
    /// 签发许可时的来源。重定向换了来源就不能把认证头带过去。
    pub credential_origin: String,
    /// 一次性许可的 id，不是长期密钥的 id。用过即废。
    pub use_token_id: String,
    pub body: Vec<u8>,
    pub attachments: Vec<prologue_host_contract::AttachmentSubstitution>,
    /// 发出到拿到最终响应头的上限。拿到头就撤。
    pub connect_timeout_ms: u64,
    /// 拿到头之后两块正文之间最长静默多久。
    pub idle_timeout_ms: u64,
    pub auth_scheme: ModelAuthScheme,
    pub extra_headers: HashMap<String, String>,
    pub method: ModelNetworkMethod,
    pub channel: NetworkChannel,
    /// 声明的和收到的正文字节上限。
    pub max_response_bytes: Option<u64>,
    /// 改图下载：不带钥匙，重定向逐跳复核地址但不要求同源。
    pub image_download: bool,
    /// 这一次允不允许落到回环（改图下载只许回到原模型来源那个回环）。
    pub loopback_allowed: bool,
    pub private_allowed: bool,
    pub status: String,
    /// 确定没上线才是 false；其余保守 true。
    pub dispatched: bool,
    /// 见 `ModelNetworkInspect`。**默认是不许重发的那一边。**
    pub retry: RetryVerdict,
    pub answer_fields: Option<ModelAnswerFields>,
    pub seen: AnswerSeen,
    /// `execute` 已经进来过。之后的取消只打断它，收尾归 `execute`。
    pub executing: bool,
    pub cancel: watch::Sender<bool>,
}

/// 这一次看到了什么：等到没人说话掐断的，和点了名的那几个字段。
#[derive(Debug, Clone, Default)]
pub(crate) struct AnswerSeen {
    pub idle_timed_out: bool,
    pub answer: Option<ModelAnswer>,
}

/// 对方说能不能再发一次。默认不许。
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub(crate) struct RetryVerdict {
    pub retryable: bool,
    pub retry_after_ms: Option<f64>,
    /// 断时一个回答字节都没收到。
    pub unanswered: bool,
}

/// 对方明说可以再来一次的状态码。**不猜幂等**，只认这几个（与 Node Host 同一张表）。
const PROVIDER_SAYS_RETRY: [u16; 7] = [408, 429, 500, 502, 503, 504, 529];

impl RetryVerdict {
    /// 非 2xx 的答复：只认对方自己说的。`Retry-After` 只在可以重发时才读。
    pub(crate) fn from_response(status: u16, retry_after: Option<&str>) -> Self {
        let retryable = PROVIDER_SAYS_RETRY.contains(&status);
        Self {
            retryable,
            retry_after_ms: if retryable {
                retry_after.and_then(parse_retry_after)
            } else {
                None
            },
            unanswered: false,
        }
    }

    /// 收了头、一个回答字节都没到就断。对方可能已收下并计费：重试按小上限算。
    pub(crate) fn unanswered() -> Self {
        Self {
            retryable: true,
            retry_after_ms: None,
            unanswered: true,
        }
    }
}

/// `Retry-After` 可以是秒数，也可以是 HTTP 日期。两种都读，读不动就当没给——
/// **读错一个数比没有更糟**，会让引擎等一个凭空来的时长。
fn parse_retry_after(header: &str) -> Option<f64> {
    let text = header.trim_matches([' ', '\t']);
    // 与 Node 同收十进制秒和小数秒；返回值是 JS 能精确表示的整数毫秒。
    if text.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
        let ms = (text.parse::<f64>().ok()? * 1000.0).round();
        return (ms < (1_u64 << f64::MANTISSA_DIGITS) as f64).then_some(ms);
    }
    let at = http_date_ms(text)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis() as f64;
    Some((at - now).max(0.0))
}

/// IMF-fixdate（`Sun, 06 Nov 1994 08:49:37 GMT`）→ 纪元毫秒。别的写法读不动就是 `None`。
fn http_date_ms(text: &str) -> Option<f64> {
    if text.len() != 29 {
        return None;
    }
    let (weekday, rest) = text.split_once(", ")?;
    let fields: Vec<&str> = rest.split(' ').collect();
    let [day, month, year, clock, "GMT"] = fields.as_slice() else {
        return None;
    };
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let month = MONTHS.iter().position(|one| one == month)? as i64 + 1;
    let number = |s: &str, width| -> Option<i64> {
        (s.len() == width && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse().ok())?
    };
    let day = number(day, 2)?;
    let year = number(year, 4)?;
    let mut hms = clock.split(':').map(|s| number(s, 2));
    let (hour, minute, second) = (hms.next()??, hms.next()??, hms.next()??);
    let last = match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    if year == 0
        || !(1..=last).contains(&day)
        || hour > 23
        || minute > 59
        || (second > 59 && *clock != "23:59:60")
    {
        return None;
    }
    // 公历日期 → 自 1970-01-01 的天数（Howard Hinnant 的 days_from_civil）。
    let shifted = if month <= 2 { year - 1 } else { year };
    let era = shifted.div_euclid(400);
    let year_of_era = shifted - era * 400;
    let day_of_year = (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    let weekdays = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
    if weekdays[days.rem_euclid(7) as usize] != weekday {
        return None;
    }
    Some(((days * 86_400 + hour * 3_600 + minute * 60 + second) * 1000) as f64)
}

/// 改图下载回看的父调用：它到头之后留下的那三样。
pub(crate) struct ParentCall {
    pub status: String,
    pub channel: NetworkChannel,
    pub image_download: bool,
    pub origin: String,
}

/// 出网前签发的一次性许可。握着准备阶段拍下的凭据快照（`Zeroizing`），消费、取消或过期移除时随 `Drop` 自动清零；
/// 准备后的轮换或删除不影响已签发的在途许可（与 Node Host / `contract.ts` 同契约）。
pub(crate) struct UseToken {
    pub secret: Zeroizing<String>,
    pub expires_at_ms: f64,
}

/// 到头后的无体小记录。终态不可被迟到 `cancel` 改写。
struct SettledCall {
    status: String,
    dispatched: bool,
    retry: RetryVerdict,
    seen: AnswerSeen,
    channel: NetworkChannel,
    image_download: bool,
    origin: String,
    executed: bool,
    expired: bool,
}

pub(crate) struct StartedLiveCall {
    pub endpoint: String,
    pub credential_origin: String,
    pub secret: Zeroizing<String>,
    pub body: Vec<u8>,
    pub attachments: Vec<prologue_host_contract::AttachmentSubstitution>,
    pub connect_timeout_ms: u64,
    pub idle_timeout_ms: u64,
    pub auth_scheme: ModelAuthScheme,
    pub extra_headers: HashMap<String, String>,
    pub method: ModelNetworkMethod,
    pub channel: NetworkChannel,
    pub max_response_bytes: Option<u64>,
    pub answer_fields: Option<ModelAnswerFields>,
    pub image_download: bool,
    pub loopback_allowed: bool,
    pub private_allowed: bool,
    pub cancel_rx: watch::Receiver<bool>,
}

pub(crate) enum StartOutcome {
    Execute(Box<StartedLiveCall>),
    Cancelled,
}

fn spent_permit() -> HostError {
    HostError::new(
        "CREDENTIAL_USE_TOKEN_SPENT",
        "This request's one-time credential permit was already used or never issued.",
    )
}

fn expired_permit() -> HostError {
    HostError::new(
        "CREDENTIAL_USE_TOKEN_EXPIRED",
        "This request's one-time credential permit expired before dispatch.",
    )
}

fn normalize_terminal_status(status: &str) -> String {
    match status {
        "completed" | "cancelled" | "failed" => status.to_string(),
        _ => "failed".to_string(),
    }
}

pub(crate) struct NetworkCalls {
    live: HashMap<String, PreparedCall>,
    settled: HashMap<String, SettledCall>,
    settled_order: VecDeque<String>,
    use_tokens: HashMap<String, UseToken>,
}

impl NetworkCalls {
    pub(crate) fn new() -> Self {
        Self {
            live: HashMap::new(),
            settled: HashMap::new(),
            settled_order: VecDeque::new(),
            use_tokens: HashMap::new(),
        }
    }

    /// 登记一次已准备好的调用，并顺手清扫已过期且从未执行的孤儿准备记录与过期许可。
    pub(crate) fn prepare(
        &mut self,
        id: String,
        call: PreparedCall,
        use_token_id: String,
        token: UseToken,
        now_ms: f64,
    ) {
        self.sweep_expired(now_ms);
        self.use_tokens.insert(use_token_id, token);
        self.live.insert(id, call);
    }

    pub(crate) fn sweep_expired(&mut self, now_ms: f64) {
        let expired_ids: Vec<String> = self
            .live
            .iter()
            .filter_map(|(id, call)| {
                if call.executing {
                    return None;
                }
                let expired = self
                    .use_tokens
                    .get(&call.use_token_id)
                    .is_some_and(|token| now_ms >= token.expires_at_ms);
                expired.then(|| id.clone())
            })
            .collect();
        for id in expired_ids {
            self.settle_inner(&id, true);
        }
        self.use_tokens
            .retain(|_, token| now_ms < token.expires_at_ms);
    }

    /// `execute` 进门：消费一次性许可、移出请求体所有权并标记 `running`。
    pub(crate) fn start(&mut self, id: &str, now_ms: f64) -> Result<StartOutcome, HostError> {
        if let Some(call) = self.live.get_mut(id) {
            if call.executing {
                return Err(spent_permit());
            }
            call.executing = true;
            let use_token_id = call.use_token_id.clone();
            let already_cancelled = call.status == "cancelled" || *call.cancel.borrow();
            let token = self.use_tokens.remove(&use_token_id);
            let Some(token) = token else {
                self.settle_inner(id, false);
                return Err(spent_permit());
            };
            if now_ms >= token.expires_at_ms {
                self.settle_inner(id, true);
                return Err(expired_permit());
            }
            if already_cancelled {
                if let Some(live) = self.live.get_mut(id) {
                    live.status = "cancelled".to_string();
                }
                self.settle_inner(id, false);
                return Ok(StartOutcome::Cancelled);
            }
            let call = self.live.get_mut(id).expect("live call exists");
            call.status = "running".to_string();
            let body = std::mem::take(&mut call.body);
            return Ok(StartOutcome::Execute(Box::new(StartedLiveCall {
                endpoint: call.endpoint.clone(),
                credential_origin: call.credential_origin.clone(),
                secret: token.secret,
                attachments: std::mem::take(&mut call.attachments),
                body,
                connect_timeout_ms: call.connect_timeout_ms,
                idle_timeout_ms: call.idle_timeout_ms,
                auth_scheme: call.auth_scheme.clone(),
                extra_headers: call.extra_headers.clone(),
                method: call.method,
                channel: call.channel,
                max_response_bytes: call.max_response_bytes,
                answer_fields: call.answer_fields.clone(),
                image_download: call.image_download,
                loopback_allowed: call.loopback_allowed,
                private_allowed: call.private_allowed,
                cancel_rx: call.cancel.subscribe(),
            })));
        }

        let Some(settled) = self.settled.get_mut(id) else {
            return Err(HostError::new(
                "MODEL_NETWORK_FAILED",
                "Unknown model network handle.",
            ));
        };
        if settled.status == "cancelled" && !settled.executed {
            settled.executed = true;
            return Ok(StartOutcome::Cancelled);
        }
        if settled.expired {
            return Err(expired_permit());
        }
        Err(spent_permit())
    }

    pub(crate) fn set_status(&mut self, id: &str, status: &str) {
        if let Some(call) = self.live.get_mut(id)
            && (call.status != "cancelled" || status == "cancelled")
        {
            call.status = status.to_string();
        }
    }

    /// 记下对方说的能不能再发。只有在途的才记——到头的终态不改写。
    pub(crate) fn set_retry(&mut self, id: &str, retry: RetryVerdict) {
        if let Some(call) = self.live.get_mut(id) {
            call.retry = retry;
        }
    }

    /// 在途调用这一刻看到的事实。到头之后不再改。
    pub(crate) fn note(&mut self, id: &str, change: impl FnOnce(&mut AnswerSeen)) {
        if let Some(call) = self.live.get_mut(id) {
            change(&mut call.seen);
        }
    }

    /// 改图下载要回看的父调用。父调用必须已完成，所以只可能在到头的那本里。
    pub(crate) fn parent(&self, id: &str) -> Option<ParentCall> {
        self.settled.get(id).map(|settled| ParentCall {
            status: settled.status.clone(),
            channel: settled.channel,
            image_download: settled.image_download,
            origin: settled.origin.clone(),
        })
    }

    #[cfg(test)]
    pub(crate) fn mark_dispatched(&mut self, id: &str) {
        self.set_dispatched(id, true);
    }

    pub(crate) fn set_dispatched(&mut self, id: &str, dispatched: bool) {
        if let Some(call) = self.live.get_mut(id) {
            call.dispatched = dispatched;
        }
    }

    /// 结算一次在途调用：释放请求体与任何残留许可，终态归为有界 `settled`。
    pub(crate) fn settle(&mut self, id: &str) {
        self.settle_inner(id, false);
    }

    fn settle_inner(&mut self, id: &str, expired: bool) {
        let Some(call) = self.live.remove(id) else {
            return;
        };
        self.use_tokens.remove(&call.use_token_id);
        let status = normalize_terminal_status(&call.status);
        let key = id.to_string();
        if self
            .settled
            .insert(
                key.clone(),
                SettledCall {
                    status,
                    dispatched: call.dispatched,
                    retry: call.retry,
                    seen: call.seen,
                    channel: call.channel,
                    image_download: call.image_download,
                    origin: call.credential_origin,
                    executed: call.executing,
                    expired,
                },
            )
            .is_none()
        {
            self.settled_order.push_back(key);
        }
        while self.settled.len() > MAX_SETTLED_CALLS {
            if let Some(oldest) = self.settled_order.pop_front() {
                self.settled.remove(&oldest);
            } else {
                break;
            }
        }
    }

    /// 取消调用：未执行者立即释放体与许可并落终态；在途者只发取消信号；已终态者保持原终态。
    pub(crate) fn cancel(&mut self, id: &str) {
        let should_settle = if let Some(call) = self.live.get_mut(id) {
            if call.status != "completed" && call.status != "failed" {
                call.status = "cancelled".to_string();
            }
            let _ = call.cancel.send(true);
            !call.executing
        } else {
            false
        };
        if should_settle {
            self.settle_inner(id, false);
        }
    }

    /// 派发前拒权（JS 侧 `beforeDispatch` / 围栏失败）：释放体并消费一次性许可、落 `failed` 终态且标记已执行，
    /// 使 `inspect` 报 `"failed"` 且重放句柄报 `CREDENTIAL_USE_TOKEN_SPENT`（与 Node Host 一致）。
    /// 若已进入 `execute`（在途）或已落终态则不改写。
    pub(crate) fn fail_before_dispatch(&mut self, id: &str) {
        let should_settle = if let Some(call) = self.live.get_mut(id) {
            if call.executing {
                false
            } else {
                call.executing = true;
                if call.status != "completed" && call.status != "cancelled" {
                    call.status = "failed".to_string();
                }
                let _ = call.cancel.send(true);
                true
            }
        } else {
            false
        };
        if should_settle {
            self.settle_inner(id, false);
        }
    }

    pub(crate) fn inspect(&self, id: &str) -> ModelNetworkInspect {
        let answer = |status: &str, dispatched: bool, retry: RetryVerdict, seen: &AnswerSeen| {
            ModelNetworkInspect {
                status: status.to_string(),
                dispatched,
                retryable: retry.retryable,
                retry_after_ms: retry.retry_after_ms,
                unanswered: retry.unanswered.then_some(true),
                idle_timed_out: seen.idle_timed_out.then_some(true),
                answer: seen.answer.clone(),
            }
        };
        if let Some(call) = self.live.get(id) {
            return answer(&call.status, call.dispatched, call.retry, &call.seen);
        }
        if let Some(settled) = self.settled.get(id) {
            return answer(
                &settled.status,
                settled.dispatched,
                settled.retry,
                &settled.seen,
            );
        }
        // 连这次调用都不认得（或它早已被忘掉），就更说不出它有没有出去过。按不许重发算。
        answer(
            "failed",
            true,
            RetryVerdict::default(),
            &AnswerSeen::default(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_call(use_token_id: &str, body_len: usize) -> PreparedCall {
        let (cancel, _) = watch::channel(false);
        PreparedCall {
            endpoint: "https://api.example.com/v1/messages".to_string(),
            credential_origin: "https://api.example.com".to_string(),
            use_token_id: use_token_id.to_string(),
            attachments: Vec::new(),
            body: vec![b'x'; body_len],
            connect_timeout_ms: 5_000,
            idle_timeout_ms: 5_000,
            auth_scheme: ModelAuthScheme::Bearer,
            extra_headers: HashMap::new(),
            method: ModelNetworkMethod::Post,
            channel: NetworkChannel::Model,
            max_response_bytes: None,
            image_download: false,
            loopback_allowed: false,
            private_allowed: false,
            status: "prepared".to_string(),
            dispatched: false,
            retry: RetryVerdict::default(),
            answer_fields: None,
            seen: AnswerSeen::default(),
            executing: false,
            cancel,
        }
    }

    fn sample_token(expires_at_ms: f64) -> UseToken {
        UseToken {
            secret: Zeroizing::new("sk-test-secret".to_string()),
            expires_at_ms,
        }
    }

    #[test]
    fn settle_drops_live_body_normalizes_status_and_blocks_late_cancel() {
        let mut calls = NetworkCalls::new();
        calls.prepare(
            "c1".to_string(),
            sample_call("u1", 4096),
            "u1".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        let started = calls.start("c1", 10.0).expect("first start succeeds");
        assert!(matches!(started, StartOutcome::Execute(live) if live.body.len() == 4096));
        assert!(calls.live.get("c1").unwrap().body.is_empty());
        assert!(calls.use_tokens.is_empty());

        calls.mark_dispatched("c1");
        calls.set_status("c1", "completed");
        calls.settle("c1");
        assert!(!calls.live.contains_key("c1"));
        assert_eq!(calls.inspect("c1").status, "completed");
        assert!(calls.inspect("c1").dispatched);

        // Late cancel after terminal settlement must not overwrite "completed".
        calls.cancel("c1");
        assert_eq!(calls.inspect("c1").status, "completed");

        // Settling a call whose status is still "running" normalizes to "failed".
        calls.prepare(
            "c2".to_string(),
            sample_call("u2", 128),
            "u2".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        let _ = calls.start("c2", 10.0).expect("start c2");
        calls.settle("c2");
        assert_eq!(calls.inspect("c2").status, "failed");
        calls.cancel("c2");
        assert_eq!(calls.inspect("c2").status, "failed");
    }

    #[test]
    fn pre_dispatch_cancel_frees_body_and_use_token_immediately() {
        let mut calls = NetworkCalls::new();
        calls.prepare(
            "c-cancel".to_string(),
            sample_call("u-cancel", 2048),
            "u-cancel".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        assert_eq!(calls.live.len(), 1);
        assert_eq!(calls.use_tokens.len(), 1);

        calls.cancel("c-cancel");
        assert!(calls.live.is_empty());
        assert!(calls.use_tokens.is_empty());
        let inspected = calls.inspect("c-cancel");
        assert_eq!(inspected.status, "cancelled");
        assert!(!inspected.dispatched);

        // First execute after pre-dispatch cancel returns Cancelled; second fails SPENT.
        assert!(matches!(
            calls.start("c-cancel", 10.0),
            Ok(StartOutcome::Cancelled)
        ));
        let err = calls
            .start("c-cancel", 10.0)
            .err()
            .expect("second start fails");
        assert_eq!(err.code(), "CREDENTIAL_USE_TOKEN_SPENT");
    }

    #[test]
    fn fail_before_dispatch_marks_failed_consumes_token_and_preserves_inflight() {
        let mut calls = NetworkCalls::new();
        calls.prepare(
            "c-deny".to_string(),
            sample_call("u-deny", 2048),
            "u-deny".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        calls.fail_before_dispatch("c-deny");
        assert!(calls.live.is_empty());
        assert!(calls.use_tokens.is_empty());
        let inspected = calls.inspect("c-deny");
        assert_eq!(inspected.status, "failed");
        assert!(!inspected.dispatched);
        // Replay immediately fails SPENT (matches Node Host), never returns Cancelled.
        let err = calls
            .start("c-deny", 10.0)
            .err()
            .expect("replay after pre-dispatch failure must fail");
        assert_eq!(err.code(), "CREDENTIAL_USE_TOKEN_SPENT");
        // Late cancel does not overwrite terminal failed status.
        calls.cancel("c-deny");
        assert_eq!(calls.inspect("c-deny").status, "failed");

        // An already-executing call must not be disrupted by a spurious fail_before_dispatch.
        calls.prepare(
            "c-live".to_string(),
            sample_call("u-live", 64),
            "u-live".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        let started = calls.start("c-live", 10.0).expect("start c-live");
        let cancel_rx = match started {
            StartOutcome::Execute(live) => live.cancel_rx,
            StartOutcome::Cancelled => panic!("expected execute"),
        };
        calls.fail_before_dispatch("c-live");
        assert_eq!(calls.inspect("c-live").status, "running");
        assert!(!*cancel_rx.borrow());
    }

    #[test]
    fn settled_history_is_bounded_and_evicted_handles_inspect_as_dispatched_failed() {
        let mut calls = NetworkCalls::new();
        for i in 0..=(MAX_SETTLED_CALLS + 10) {
            let id = format!("c-{i}");
            let token_id = format!("u-{i}");
            calls.prepare(
                id.clone(),
                sample_call(&token_id, 64),
                token_id,
                sample_token(60_000.0),
                0.0,
            );
            let _ = calls.start(&id, 1.0).expect("start");
            calls.set_status(&id, "completed");
            calls.settle(&id);
        }
        assert_eq!(calls.live.len(), 0);
        assert_eq!(calls.settled.len(), MAX_SETTLED_CALLS);
        let evicted = calls.inspect("c-0");
        assert_eq!(evicted.status, "failed");
        assert!(evicted.dispatched);
        let newest = calls.inspect(&format!("c-{}", MAX_SETTLED_CALLS + 10));
        assert_eq!(newest.status, "completed");
    }

    #[test]
    fn prepare_sweeps_expired_orphaned_calls_and_permits() {
        let mut calls = NetworkCalls::new();
        calls.prepare(
            "orphan".to_string(),
            sample_call("u-orphan", 1024),
            "u-orphan".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        // After TTL expires, preparing a fresh call sweeps the orphan out of live and use_tokens.
        calls.prepare(
            "fresh".to_string(),
            sample_call("u-fresh", 64),
            "u-fresh".to_string(),
            sample_token(120_000.0),
            60_001.0,
        );
        assert!(!calls.live.contains_key("orphan"));
        assert!(!calls.use_tokens.contains_key("u-orphan"));
        let inspected = calls.inspect("orphan");
        assert_eq!(inspected.status, "failed");
        assert!(!inspected.dispatched);
        let err = calls
            .start("orphan", 60_002.0)
            .err()
            .expect("expired start fails");
        assert_eq!(err.code(), "CREDENTIAL_USE_TOKEN_EXPIRED");
    }

    #[test]
    fn retry_verdict_outlives_settlement_and_parents_keep_their_origin() {
        let mut calls = NetworkCalls::new();
        calls.prepare(
            "c1".to_string(),
            sample_call("u1", 8),
            "u1".to_string(),
            sample_token(60_000.0),
            0.0,
        );
        let _ = calls.start("c1", 1.0).expect("start");
        calls.set_retry("c1", RetryVerdict::from_response(429, Some("2")));
        calls.set_status("c1", "failed");
        calls.settle("c1");
        let inspected = calls.inspect("c1");
        assert!(inspected.retryable);
        assert_eq!(inspected.retry_after_ms, Some(2000.0));
        assert_eq!(inspected.unanswered, None);
        // 到头之后再记不改写终态。
        calls.set_retry("c1", RetryVerdict::unanswered());
        assert_eq!(calls.inspect("c1").unanswered, None);
        let parent = calls.parent("c1").expect("settled parent");
        assert_eq!(parent.origin, "https://api.example.com");
        assert_eq!(parent.channel, NetworkChannel::Model);
        assert!(calls.parent("never").is_none());
    }

    #[test]
    fn only_the_providers_own_retry_answers_count() {
        for status in [408, 429, 500, 502, 503, 504, 529] {
            assert!(
                RetryVerdict::from_response(status, None).retryable,
                "{status}"
            );
        }
        for status in [400, 401, 403, 404, 413, 422, 501] {
            let verdict = RetryVerdict::from_response(status, Some("5"));
            assert!(!verdict.retryable, "{status}");
            assert_eq!(verdict.retry_after_ms, None);
        }
        assert_eq!(parse_retry_after("0"), Some(0.0));
        assert_eq!(parse_retry_after(" 1.5 "), Some(1500.0));
        assert_eq!(parse_retry_after("soon"), None);
        // 过去的日期就是不用等。
        assert_eq!(
            parse_retry_after("Sun, 06 Nov 1994 08:49:37 GMT"),
            Some(0.0)
        );
        assert_eq!(
            http_date_ms("Sun, 06 Nov 1994 08:49:37 GMT"),
            Some(784_111_777_000.0)
        );
        assert_eq!(http_date_ms("Sunday, 06-Nov-94 08:49:37 GMT"), None);
        // 夸张的年份读不动，不溢出。
        assert_eq!(
            http_date_ms("Sun, 06 Nov 9223372036854775807 08:49:37 GMT"),
            None
        );
        assert_eq!(parse_retry_after("Sun, 06 Nov 99999 08:49:37 GMT"), None);
    }
}
