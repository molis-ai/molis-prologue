//! 出网调用簿：在途与到头的模型网络调用（与 Node Host `NodeNetworkCalls` 同契约）。
//!
//! 在途记录握着请求体；到头（完成、失败、取消、过期清扫）立刻放掉请求体与一次性许可，
//! 只保留有界（`MAX_SETTLED_CALLS`）的终态元数据供 `inspect` 与重放拦截。

use std::collections::{HashMap, VecDeque};

use prologue_host_contract::{HostError, ModelNetworkInspect};
use tokio::sync::watch;

pub(crate) const MAX_SETTLED_CALLS: usize = 1024;

pub(crate) struct PreparedCall {
    pub endpoint: String,
    /// 签发许可时的来源。重定向换了来源就不能把认证头带过去。
    pub credential_origin: String,
    /// 一次性许可的 id，不是长期密钥的 id。用过即废。
    pub use_token_id: String,
    pub body: Vec<u8>,
    pub timeout_ms: u64,
    pub auth_scheme: String,
    pub extra_headers: HashMap<String, String>,
    pub method: String,
    pub channel: String,
    pub status: String,
    /// 确定没上线才是 false；其余保守 true。
    pub dispatched: bool,
    /// `execute` 已经进来过。之后的取消只打断它，收尾归 `execute`。
    pub executing: bool,
    pub cancel: watch::Sender<bool>,
}

/// 出网前签发的一次性许可。消费或取消即删，不能存成可重放的密钥。
pub(crate) struct UseToken {
    pub credential_id: String,
    pub expires_at_ms: f64,
}

/// 到头后的无体小记录。终态不可被迟到 `cancel` 改写。
struct SettledCall {
    status: String,
    dispatched: bool,
    executed: bool,
    expired: bool,
}

pub(crate) struct StartedLiveCall {
    pub endpoint: String,
    pub credential_origin: String,
    pub credential_id: String,
    pub body: Vec<u8>,
    pub timeout_ms: u64,
    pub auth_scheme: String,
    pub extra_headers: HashMap<String, String>,
    pub method: String,
    pub channel: String,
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
                credential_id: token.credential_id,
                body,
                timeout_ms: call.timeout_ms,
                auth_scheme: call.auth_scheme.clone(),
                extra_headers: call.extra_headers.clone(),
                method: call.method.clone(),
                channel: call.channel.clone(),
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

    pub(crate) fn mark_dispatched(&mut self, id: &str) {
        if let Some(call) = self.live.get_mut(id) {
            call.dispatched = true;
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

    pub(crate) fn inspect(&self, id: &str) -> ModelNetworkInspect {
        if let Some(call) = self.live.get(id) {
            return ModelNetworkInspect {
                status: call.status.clone(),
                dispatched: call.dispatched,
                retryable: false,
                retry_after_ms: None,
            };
        }
        if let Some(settled) = self.settled.get(id) {
            return ModelNetworkInspect {
                status: settled.status.clone(),
                dispatched: settled.dispatched,
                retryable: false,
                retry_after_ms: None,
            };
        }
        ModelNetworkInspect {
            status: "failed".to_string(),
            dispatched: true,
            retryable: false,
            retry_after_ms: None,
        }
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
            body: vec![b'x'; body_len],
            timeout_ms: 5_000,
            auth_scheme: "bearer".to_string(),
            extra_headers: HashMap::new(),
            method: "POST".to_string(),
            channel: "model".to_string(),
            status: "prepared".to_string(),
            dispatched: false,
            executing: false,
            cancel,
        }
    }

    fn sample_token(expires_at_ms: f64) -> UseToken {
        UseToken {
            credential_id: "cred-1".to_string(),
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
}
