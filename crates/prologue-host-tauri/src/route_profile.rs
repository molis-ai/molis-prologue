//! Host-private P0 route profile table. No resolver, no socket, no send.

#![allow(dead_code)]

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RouteProfile {
    pub route_key: &'static str,
    pub profile_id: &'static str,
    pub origin: &'static str,
    pub path: &'static str,
    pub method: &'static str,
    pub auth_scheme: &'static str,
    pub extra_header_name: Option<&'static str>,
    pub extra_header_value: Option<&'static str>,
    pub redirect_policy: &'static str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RouteProfileFault {
    pub code: &'static str,
}

pub fn lookup_route_profile(route_key: &str) -> Result<RouteProfile, RouteProfileFault> {
    match route_key {
        "openai.chat-completions.v1" => Ok(RouteProfile {
            route_key: "openai.chat-completions.v1",
            profile_id: "mnrp:openai.chat-completions.v1",
            origin: "https://api.openai.com",
            path: "/v1/chat/completions",
            method: "POST",
            auth_scheme: "bearer",
            extra_header_name: None,
            extra_header_value: None,
            redirect_policy: "deny",
        }),
        "anthropic.messages.v1" => Ok(RouteProfile {
            route_key: "anthropic.messages.v1",
            profile_id: "mnrp:anthropic.messages.v1",
            origin: "https://api.anthropic.com",
            path: "/v1/messages",
            method: "POST",
            auth_scheme: "x-api-key",
            extra_header_name: Some("anthropic-version"),
            extra_header_value: Some("2023-06-01"),
            redirect_policy: "deny",
        }),
        _ => Err(RouteProfileFault {
            code: "MODEL_INPUT_INVALID",
        }),
    }
}
