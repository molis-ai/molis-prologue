//! Bounded authorized-root list/find/grep/readText. No public facade, no
//! symlink follow, no ResultResource, no Effect.

use std::{
    collections::HashMap,
    fs,
    path::Path,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value, json};

use super::{
    HostState, WireFault,
    authorized_root::RootAuthority,
    policy_receipt::ReceiptCapability,
    root_guard::{
        CallbackGrantSnapshot, GuardedPath, HostPrivateGrant, OpaquePathKind, PathAssertMode,
        RootCapability, assert_path,
    },
};

const MAX_SEGMENTS: usize = 256;
const MAX_SEGMENT_BYTES: usize = 255;
const MAX_SEGMENT_TOTAL_BYTES: usize = 4096;
const WALK_CAP: usize = 1024;
const LIST_LIMIT_MAX: u64 = 256;
const SEARCH_LIMIT_MAX: u64 = 200;
const LIST_BUDGET_MAX: u64 = 65_536;
const SEARCH_BUDGET_MAX: u64 = 8_388_608;
const READ_BUDGET_MAX: u64 = 1_048_576;
const HARD_READ_CAP: u64 = 1_048_576;
const EXCERPT_MAX: usize = 200;
const POLICY_TARGET_PREFIX: &str = "prologue-policy-target-v1\0";
const CURSOR_BIND_PREFIX: &str = "prologue-file-cursor-v1\0";

pub(crate) struct FileReadState {
    cursors: Mutex<HashMap<String, CursorRecord>>,
    io_ops: AtomicU64,
}

#[derive(Clone)]
struct CursorRecord {
    binding: String,
    after_display: String,
    match_skip: u32,
}

struct FileFault {
    code: &'static str,
    current_revision: Option<u32>,
}

impl FileFault {
    fn new(code: &'static str) -> Self {
        Self {
            code,
            current_revision: None,
        }
    }

    fn revision(current_revision: u32) -> Self {
        Self {
            code: "ROOT_REVISION_CONFLICT",
            current_revision: Some(current_revision),
        }
    }
}

#[derive(Clone, Copy)]
enum Method {
    List,
    Find,
    Grep,
    ReadText,
}

impl Method {
    fn as_str(self) -> &'static str {
        match self {
            Self::List => "list",
            Self::Find => "find",
            Self::Grep => "grep",
            Self::ReadText => "readText",
        }
    }

    fn receipt_operation(self) -> &'static str {
        match self {
            Self::List => "list",
            Self::Find | Self::Grep => "search",
            Self::ReadText => "read",
        }
    }
}

struct ClosedInput {
    root_id: String,
    root_revision: u32,
    relative_segments: Vec<String>,
    target_fingerprint: String,
    receipt_id: String,
    limit: u64,
    byte_budget: u64,
    cursor: Option<String>,
    expected_fingerprint: Option<String>,
    query: Option<String>,
}

struct ProjectedPath {
    value: Value,
    display: String,
    id: String,
}

struct GrepHit {
    path: ProjectedPath,
    line: u64,
    column: u64,
    excerpt: String,
}

impl FileReadState {
    pub(crate) fn new() -> Self {
        Self {
            cursors: Mutex::new(HashMap::new()),
            io_ops: AtomicU64::new(0),
        }
    }

    pub(crate) fn io_ops(&self) -> u64 {
        self.io_ops.load(Ordering::SeqCst)
    }

    pub(crate) fn restart(&self) {
        if let Ok(mut cursors) = self.cursors.lock() {
            cursors.clear();
        }
        self.io_ops.store(0, Ordering::SeqCst);
    }

    fn note_io(&self) {
        self.io_ops.fetch_add(1, Ordering::SeqCst);
    }
}

pub(crate) fn handle(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    method: &'static str,
) -> Result<Value, WireFault> {
    let kind = match method {
        "list" => Method::List,
        "find" => Method::Find,
        "grep" => Method::Grep,
        "readText" => Method::ReadText,
        _ => return Err(to_wire(FileFault::new("FILE_INPUT_INVALID"))),
    };
    dispatch(state, transport_id, payload, kind).map_err(to_wire)
}

fn dispatch(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    method: Method,
) -> Result<Value, FileFault> {
    let input = parse_input(payload, method)?;
    let authority = state
        .roots
        .authority_for_transport(transport_id)
        .map_err(root_to_file)?;
    let receipt_authority = state
        .policy_receipts
        .authority_for(transport_id)
        .map_err(|_| FileFault::new("FILE_POLICY_DENIED"))?;
    let now_ms = state
        .clock
        .sample()
        .map_err(|_| FileFault::new("FILE_POLICY_DENIED"))?
        .monotonic_ms;
    let computed = policy_target_fingerprint(&input.root_id, input.root_revision, &input.relative_segments)?;
    if computed != input.target_fingerprint {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    state
        .policy_receipts
        .assert_active(
            &receipt_authority,
            &input.receipt_id,
            &ReceiptCapability {
                kind: "path".to_owned(),
                operation: method.receipt_operation().to_owned(),
            },
            &input.target_fingerprint,
            now_ms,
        )
        .map_err(|_| FileFault::new("FILE_POLICY_DENIED"))?;

    let grant = host_grant(
        state
            .roots
            .current_grant(&authority, &input.root_id)
            .map_err(root_to_file)?,
    );
    verify_grant(&grant, input.root_revision, RootCapability::Read)?;

    match method {
        Method::ReadText => read_text(state, &authority, &grant, &input),
        Method::List => list_page(state, &authority, &grant, &input),
        Method::Find => search_page(state, &authority, &grant, &input, method, false),
        Method::Grep => search_page(state, &authority, &grant, &input, method, true),
    }
}

fn verify_grant(
    grant: &HostPrivateGrant,
    expected_revision: u32,
    required: RootCapability,
) -> Result<(), FileFault> {
    if grant.revoked {
        return Err(FileFault::new("ROOT_GRANT_REVOKED"));
    }
    if grant.revision != expected_revision {
        return Err(FileFault::revision(grant.revision));
    }
    if !grant.capabilities.contains(&required) {
        return Err(FileFault::new("ROOT_GRANT_REQUIRED"));
    }
    Ok(())
}

fn host_grant(snapshot: super::authorized_root::GrantSnapshot) -> HostPrivateGrant {
    let purpose = if snapshot.capabilities.iter().any(|value| value == "write") {
        super::root_guard::RootPurpose::AgentWorkspace
    } else {
        super::root_guard::RootPurpose::ReadContext
    };
    HostPrivateGrant {
        id: snapshot.id,
        revision: snapshot.revision,
        purpose,
        capabilities: snapshot
            .capabilities
            .iter()
            .filter_map(|value| match value.as_str() {
                "read" => Some(RootCapability::Read),
                "write" => Some(RootCapability::Write),
                "execute" => Some(RootCapability::Execute),
                _ => None,
            })
            .collect(),
        canonical_root: snapshot.canonical_root,
        revoked: snapshot.revoked,
    }
}

fn live_provider<'a>(
    state: &'a HostState,
    authority: &'a RootAuthority,
    root_id: &'a str,
) -> CallbackGrantSnapshot<impl Fn() -> Option<HostPrivateGrant> + 'a> {
    CallbackGrantSnapshot::new(move || {
        state
            .roots
            .current_grant(authority, root_id)
            .ok()
            .map(host_grant)
    })
}

fn guard_path(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    segments: &[String],
) -> Result<GuardedPath, FileFault> {
    let fingerprint = policy_target_fingerprint(&grant.id, grant.revision, segments)?;
    let live = live_provider(state, authority, &grant.id);
    assert_path(
        Some(grant),
        grant.revision,
        RootCapability::Read,
        segments,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .map_err(path_to_file)
}

fn list_page(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    input: &ClosedInput,
) -> Result<Value, FileFault> {
    let resume = resume_cursor(state, input, Method::List, "")?;
    let _ = resume.1;
    if !input.relative_segments.is_empty() {
        let start = guard_path(state, authority, grant, &input.relative_segments)?;
        check_expected(input, &start)?;
        if start.kind != OpaquePathKind::Directory {
            return Err(FileFault::new("PATH_UNSUPPORTED_TYPE"));
        }
        collect_list(state, authority, grant, input, start.host_path(), resume)
    } else {
        assert_live_directory(&grant.canonical_root)?;
        collect_list(
            state,
            authority,
            grant,
            input,
            &grant.canonical_root,
            resume,
        )
    }
}

fn collect_list(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    input: &ClosedInput,
    directory: &Path,
    resume: (String, u32),
) -> Result<Value, FileFault> {
    assert_live_directory(directory)?;
    state.files.note_io();
    let mut names = read_child_names(directory)?;
    names.sort();
    if !resume.0.is_empty() {
        names.retain(|name| child_display(&input.relative_segments, name) > resume.0);
    }
    let mut items = Vec::new();
    let mut scanned_bytes = 0u64;
    let mut last_display = resume.0;
    for name in &names {
        let mut segments = input.relative_segments.clone();
        segments.push(name.clone());
        let guarded = guard_path(state, authority, grant, &segments)?;
        let projected = project_path(&guarded, &grant.id, grant.revision)?;
        let charge = utf8_len(&projected.display) as u64;
        if !items.is_empty()
            && (items.len() as u64 >= input.limit || scanned_bytes.saturating_add(charge) > input.byte_budget)
        {
            return page_paths(state, input, Method::List, items, last_display, 0, false, scanned_bytes);
        }
        scanned_bytes = scanned_bytes.saturating_add(charge);
        last_display = projected.display.clone();
        items.push(projected);
    }
    page_paths(
        state,
        input,
        Method::List,
        items,
        last_display,
        0,
        true,
        scanned_bytes,
    )
}

fn search_page(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    input: &ClosedInput,
    method: Method,
    grep: bool,
) -> Result<Value, FileFault> {
    let query = input
        .query
        .as_deref()
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    let resume = resume_cursor(state, input, method, query)?;
    if !input.relative_segments.is_empty() {
        let start = guard_path(state, authority, grant, &input.relative_segments)?;
        check_expected(input, &start)?;
        if start.kind != OpaquePathKind::Directory && !(grep && start.kind == OpaquePathKind::File) {
            return Err(FileFault::new("PATH_UNSUPPORTED_TYPE"));
        }
    }
    let mut walked = Vec::new();
    let mut more_nodes = false;
    let mut metadata_bytes = 0u64;
    let mut content_bytes = 0u64;
    walk_nodes(
        state,
        authority,
        grant,
        &input.relative_segments,
        &resume.0,
        &mut walked,
        &mut more_nodes,
        &mut metadata_bytes,
        input.byte_budget,
        grep,
    )?;
    if grep {
        let mut hits = Vec::new();
        let mut budget_exhausted = false;
        for node in &walked {
            if node.kind != OpaquePathKind::File {
                continue;
            }
            if content_bytes >= input.byte_budget && !hits.is_empty() {
                budget_exhausted = true;
                break;
            }
            state.files.note_io();
            let bytes = read_bytes_no_follow(node.host_path())?;
            content_bytes = content_bytes.saturating_add(bytes.len() as u64);
            if let Some(text) = utf8_text(&bytes) {
                collect_grep_hits(node, &text, query, grant, &mut hits)?;
            }
            if content_bytes >= input.byte_budget {
                budget_exhausted = true;
                break;
            }
        }
        hits.sort_by(|left, right| {
            left.path
                .display
                .cmp(&right.path.display)
                .then(left.path.id.cmp(&right.path.id))
                .then(left.line.cmp(&right.line))
                .then(left.column.cmp(&right.column))
        });
        let remaining = hits.split_off(hits.len().min(resume.1 as usize));
        let mut items = Vec::new();
        let mut leftover = false;
        for hit in remaining {
            if items.len() as u64 >= input.limit {
                leftover = true;
                break;
            }
            items.push(hit);
        }
        let emitted = items.len() as u32;
        if leftover || budget_exhausted {
            page_grep(
                state,
                input,
                method,
                query,
                items,
                resume.0,
                resume.1 + emitted,
                false,
                walked.len() as u64,
                content_bytes,
            )
        } else {
            page_grep(
                state,
                input,
                method,
                query,
                items,
                last_walked_display(&walked, &resume.0),
                0,
                !more_nodes,
                walked.len() as u64,
                content_bytes,
            )
        }
    } else {
        let mut matches = Vec::new();
        for node in &walked {
            if node.safe_relative_display.contains(query) {
                matches.push(project_path(node, &grant.id, grant.revision)?);
            }
        }
        matches.sort_by(|left, right| left.display.cmp(&right.display).then(left.id.cmp(&right.id)));
        let remaining = matches.split_off(matches.len().min(resume.1 as usize));
        let mut items = Vec::new();
        let mut charged = 0u64;
        let mut leftover = false;
        for item in remaining {
            let charge = utf8_len(&item.display) as u64;
            if !items.is_empty()
                && (items.len() as u64 >= input.limit || charged.saturating_add(charge) > input.byte_budget)
            {
                leftover = true;
                break;
            }
            charged = charged.saturating_add(charge);
            items.push(item);
        }
        let emitted = items.len() as u32;
        if leftover {
            page_paths(
                state,
                input,
                method,
                items,
                resume.0,
                resume.1 + emitted,
                false,
                metadata_bytes,
            )
        } else {
            page_paths(
                state,
                input,
                method,
                items,
                last_walked_display(&walked, &resume.0),
                0,
                !more_nodes,
                metadata_bytes,
            )
        }
    }
}

fn walk_nodes(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    start: &[String],
    after_display: &str,
    walked: &mut Vec<GuardedPath>,
    more: &mut bool,
    metadata_bytes: &mut u64,
    budget: u64,
    include_start_file: bool,
) -> Result<(), FileFault> {
    if start.is_empty() {
        walk_directory(
            state,
            authority,
            grant,
            &[],
            &grant.canonical_root,
            after_display,
            walked,
            more,
            metadata_bytes,
            budget,
        )
    } else {
        let guarded = guard_path(state, authority, grant, start)?;
        let display = guarded.safe_relative_display.clone();
        let past = after_display.is_empty() || display.as_str() > after_display;
        let is_directory = guarded.kind == OpaquePathKind::Directory;
        if past {
            if walked.len() >= WALK_CAP {
                *more = true;
                return Ok(());
            }
            *metadata_bytes = metadata_bytes.saturating_add(utf8_len(&display) as u64);
            if is_directory || include_start_file {
                walked.push(guarded);
                if is_directory {
                    let directory = walked
                        .last()
                        .expect("directory just pushed")
                        .host_path()
                        .to_path_buf();
                    walk_directory(
                        state,
                        authority,
                        grant,
                        start,
                        &directory,
                        after_display,
                        walked,
                        more,
                        metadata_bytes,
                        budget,
                    )?;
                }
                return Ok(());
            }
        }
        if is_directory {
            walk_directory(
                state,
                authority,
                grant,
                start,
                guarded.host_path(),
                after_display,
                walked,
                more,
                metadata_bytes,
                budget,
            )?;
        }
        Ok(())
    }
}

fn walk_directory(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    prefix: &[String],
    directory: &Path,
    after_display: &str,
    walked: &mut Vec<GuardedPath>,
    more: &mut bool,
    metadata_bytes: &mut u64,
    budget: u64,
) -> Result<(), FileFault> {
    if *more {
        return Ok(());
    }
    assert_live_directory(directory)?;
    state.files.note_io();
    let mut names = read_child_names(directory)?;
    names.sort();
    for name in names {
        if walked.len() >= WALK_CAP {
            *more = true;
            return Ok(());
        }
        if *metadata_bytes >= budget && !walked.is_empty() {
            *more = true;
            return Ok(());
        }
        let mut segments = prefix.to_vec();
        segments.push(name);
        let display = segments.join("/");
        if !after_display.is_empty()
            && display.as_str() <= after_display
            && !after_display.starts_with(&(display.clone() + "/"))
        {
            continue;
        }
        let guarded = guard_path(state, authority, grant, &segments)?;
        let past = after_display.is_empty() || display.as_str() > after_display;
        let is_directory = guarded.kind == OpaquePathKind::Directory;
        if past {
            *metadata_bytes = metadata_bytes.saturating_add(utf8_len(&display) as u64);
            walked.push(guarded);
            if is_directory {
                let directory = walked
                    .last()
                    .expect("node just pushed")
                    .host_path()
                    .to_path_buf();
                walk_directory(
                    state,
                    authority,
                    grant,
                    &segments,
                    &directory,
                    after_display,
                    walked,
                    more,
                    metadata_bytes,
                    budget,
                )?;
            }
            continue;
        }
        if is_directory {
            walk_directory(
                state,
                authority,
                grant,
                &segments,
                guarded.host_path(),
                after_display,
                walked,
                more,
                metadata_bytes,
                budget,
            )?;
        }
    }
    Ok(())
}

fn read_text(
    state: &HostState,
    authority: &RootAuthority,
    grant: &HostPrivateGrant,
    input: &ClosedInput,
) -> Result<Value, FileFault> {
    let guarded = guard_path(state, authority, grant, &input.relative_segments)?;
    check_expected(input, &guarded)?;
    if guarded.kind != OpaquePathKind::File {
        return Err(FileFault::new("PATH_UNSUPPORTED_TYPE"));
    }
    state.files.note_io();
    let metadata = fs::symlink_metadata(guarded.host_path()).map_err(|_| FileFault::new("PATH_STALE"))?;
    if metadata.file_type().is_symlink() {
        return Err(FileFault::new("PATH_OUTSIDE_ROOT"));
    }
    let size = metadata.len();
    if size > input.byte_budget || size > HARD_READ_CAP {
        return Err(FileFault::new("FILE_TOO_LARGE"));
    }
    state.files.note_io();
    let bytes = read_bytes_no_follow(guarded.host_path())?;
    let text = utf8_text(&bytes).ok_or_else(|| FileFault::new("PATH_UNSUPPORTED_TYPE"))?;
    let projected = project_path(&guarded, &grant.id, grant.revision)?;
    Ok(json!({
        "kind": "text",
        "schemaVersion": 1,
        "path": projected.value,
        "text": text,
        "byteLength": bytes.len() as u64,
        "truncated": false,
    }))
}

fn collect_grep_hits(
    path: &GuardedPath,
    text: &str,
    pattern: &str,
    grant: &HostPrivateGrant,
    hits: &mut Vec<GrepHit>,
) -> Result<(), FileFault> {
    for (index, line) in text.split('\n').enumerate() {
        if let Some(byte_at) = line.find(pattern) {
            let column = line[..byte_at].chars().count() as u64 + 1;
            let excerpt = make_excerpt(line, byte_at, pattern.len());
            hits.push(GrepHit {
                path: project_path(path, &grant.id, grant.revision)?,
                line: index as u64 + 1,
                column,
                excerpt,
            });
        }
    }
    Ok(())
}

fn make_excerpt(line: &str, match_at: usize, pattern_bytes: usize) -> String {
    let match_end = (match_at + pattern_bytes).min(line.len());
    let matched = &line[match_at..match_end];
    if utf8_len(matched) >= EXCERPT_MAX {
        return take_utf8(matched, EXCERPT_MAX);
    }
    let mut start = match_at;
    let mut end = match_end;
    let mut budget = EXCERPT_MAX - utf8_len(matched);
    while start > 0 && budget > 0 {
        let previous = line[..start].char_indices().next_back().map(|(index, _)| index);
        let Some(index) = previous else { break };
        let width = start - index;
        if width > budget {
            break;
        }
        start = index;
        budget -= width;
    }
    while end < line.len() && budget > 0 {
        let next = line[end..].char_indices().nth(1).map(|(index, _)| end + index).unwrap_or(line.len());
        let width = next - end;
        if width > budget {
            break;
        }
        end = next;
        budget -= width;
    }
    let excerpt = &line[start..end];
    if excerpt.is_empty() {
        take_utf8(matched, EXCERPT_MAX)
    } else {
        excerpt.to_owned()
    }
}

fn take_utf8(value: &str, maximum: usize) -> String {
    let mut taken = 0;
    let mut end = 0;
    for (index, character) in value.char_indices() {
        let width = character.len_utf8();
        if taken + width > maximum {
            break;
        }
        taken += width;
        end = index + width;
    }
    value[..end].to_owned()
}

fn check_expected(input: &ClosedInput, guarded: &GuardedPath) -> Result<(), FileFault> {
    if let Some(expected) = &input.expected_fingerprint {
        if expected != &guarded.identity_fingerprint {
            return Err(FileFault::new("PATH_STALE"));
        }
    }
    Ok(())
}

fn project_path(guarded: &GuardedPath, root_id: &str, revision: u32) -> Result<ProjectedPath, FileFault> {
    let id = random_id("path")?;
    Ok(ProjectedPath {
        display: guarded.safe_relative_display.clone(),
        id: id.clone(),
        value: json!({
            "schemaVersion": 1,
            "ref": { "kind": "opaque-path", "id": id, "revision": 1 },
            "rootRef": { "kind": "authorized-root", "id": root_id, "revision": revision },
            "grantRevision": guarded.grant_revision,
            "kind": guarded.kind.as_str(),
            "sizeClass": guarded.size_class.as_str(),
            "mtimeMs": guarded.mtime_ms,
            "identityFingerprint": guarded.identity_fingerprint,
            "safeRelativeDisplay": guarded.safe_relative_display,
        }),
    })
}

fn page_paths(
    state: &HostState,
    input: &ClosedInput,
    method: Method,
    items: Vec<ProjectedPath>,
    after_display: String,
    match_skip: u32,
    walk_exhausted: bool,
    scanned_bytes: u64,
) -> Result<Value, FileFault> {
    let scanned = items.len() as u64;
    let next = if walk_exhausted {
        None
    } else {
        Some(store_cursor(
            state,
            input,
            method,
            input.query.as_deref().unwrap_or(""),
            after_display,
            match_skip,
        )?)
    };
    Ok(json!({
        "schemaVersion": 1,
        "items": items.into_iter().map(|item| item.value).collect::<Vec<_>>(),
        "nextCursor": next,
        "exhausted": next.is_none(),
        "scannedFileCount": scanned,
        "scannedByteCount": scanned_bytes,
    }))
}

fn page_grep(
    state: &HostState,
    input: &ClosedInput,
    method: Method,
    query: &str,
    items: Vec<GrepHit>,
    after_display: String,
    match_skip: u32,
    walk_exhausted: bool,
    scanned_files: u64,
    scanned_bytes: u64,
) -> Result<Value, FileFault> {
    let next = if walk_exhausted {
        None
    } else {
        Some(store_cursor(state, input, method, query, after_display, match_skip)?)
    };
    Ok(json!({
        "schemaVersion": 1,
        "items": items.into_iter().map(|hit| json!({
            "schemaVersion": 1,
            "path": hit.path.value,
            "line": hit.line,
            "column": hit.column,
            "excerpt": hit.excerpt,
        })).collect::<Vec<_>>(),
        "nextCursor": next,
        "exhausted": next.is_none(),
        "scannedFileCount": scanned_files,
        "scannedByteCount": scanned_bytes,
    }))
}

fn last_walked_display(walked: &[GuardedPath], fallback: &str) -> String {
    walked
        .last()
        .map(|path| path.safe_relative_display.clone())
        .unwrap_or_else(|| fallback.to_owned())
}

fn child_display(prefix: &[String], name: &str) -> String {
    if prefix.is_empty() {
        name.to_owned()
    } else {
        format!("{}/{}", prefix.join("/"), name)
    }
}

fn resume_cursor(
    state: &HostState,
    input: &ClosedInput,
    method: Method,
    query: &str,
) -> Result<(String, u32), FileFault> {
    let Some(token) = &input.cursor else {
        return Ok((String::new(), 0));
    };
    let binding = cursor_binding(method, query, input);
    let cursors = state
        .files
        .cursors
        .lock()
        .map_err(|_| FileFault::new("FILE_CURSOR_INVALID"))?;
    let record = cursors
        .get(token)
        .ok_or_else(|| FileFault::new("FILE_CURSOR_INVALID"))?;
    if record.binding != binding {
        return Err(FileFault::new("FILE_CURSOR_INVALID"));
    }
    Ok((record.after_display.clone(), record.match_skip))
}

fn store_cursor(
    state: &HostState,
    input: &ClosedInput,
    method: Method,
    query: &str,
    after_display: String,
    match_skip: u32,
) -> Result<Value, FileFault> {
    let token = random_id("cur")?;
    let record = CursorRecord {
        binding: cursor_binding(method, query, input),
        after_display,
        match_skip,
    };
    state
        .files
        .cursors
        .lock()
        .map_err(|_| FileFault::new("FILE_CURSOR_INVALID"))?
        .insert(token.clone(), record);
    Ok(json!({ "schemaVersion": 1, "token": token }))
}

fn cursor_binding(method: Method, query: &str, input: &ClosedInput) -> String {
    sha256_digest(
        format!(
            "{CURSOR_BIND_PREFIX}{}\0{}\0{}\0{}\0{}",
            method.as_str(),
            query,
            input.root_id,
            input.root_revision,
            input.relative_segments.join("/")
        )
        .as_bytes(),
    )
}

fn parse_input(payload: &Value, method: Method) -> Result<ClosedInput, FileFault> {
    let (required, optional) = match method {
        Method::List => (
            &[
                "schemaVersion",
                "rootRef",
                "relativeSegments",
                "targetFingerprint",
                "policyReceiptRef",
                "sandboxLeaseRef",
                "limit",
                "byteBudget",
                "cursor",
            ][..],
            &["expectedFingerprint"][..],
        ),
        Method::Find | Method::Grep => (
            &[
                "schemaVersion",
                "rootRef",
                "relativeSegments",
                "targetFingerprint",
                "policyReceiptRef",
                "sandboxLeaseRef",
                "query",
                "limit",
                "byteBudget",
                "cursor",
            ][..],
            &["expectedFingerprint"][..],
        ),
        Method::ReadText => (
            &[
                "schemaVersion",
                "rootRef",
                "relativeSegments",
                "targetFingerprint",
                "policyReceiptRef",
                "sandboxLeaseRef",
                "byteBudget",
            ][..],
            &["expectedFingerprint"][..],
        ),
    };
    let mut allowed = required.to_vec();
    allowed.extend_from_slice(optional);
    let object = exact_allowed(payload, required, &allowed)?;
    if object.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    let (root_id, root_revision) = parse_ref(object.get("rootRef"), "authorized-root")?;
    let relative_segments = parse_segments(
        object.get("relativeSegments"),
        matches!(method, Method::ReadText),
    )?;
    let target_fingerprint = digest(object.get("targetFingerprint"))?;
    let (receipt_id, _) = parse_ref(object.get("policyReceiptRef"), "policy-receipt")?;
    let (_, _) = parse_ref(object.get("sandboxLeaseRef"), "sandbox-lease")?;
    if relative_segments.is_empty() && object.contains_key("expectedFingerprint") {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    let expected_fingerprint = if object.contains_key("expectedFingerprint") {
        Some(digest(object.get("expectedFingerprint"))?)
    } else {
        None
    };
    let (limit, byte_budget, cursor, query) = match method {
        Method::ReadText => (1, bound_u64(object.get("byteBudget"), 1, READ_BUDGET_MAX)?, None, None),
        Method::List => (
            bound_u64(object.get("limit"), 1, LIST_LIMIT_MAX)?,
            bound_u64(object.get("byteBudget"), 1, LIST_BUDGET_MAX)?,
            parse_cursor(object.get("cursor"))?,
            None,
        ),
        Method::Find | Method::Grep => (
            bound_u64(object.get("limit"), 1, SEARCH_LIMIT_MAX)?,
            bound_u64(object.get("byteBudget"), 1, SEARCH_BUDGET_MAX)?,
            parse_cursor(object.get("cursor"))?,
            Some(parse_query(object.get("query"))?),
        ),
    };
    Ok(ClosedInput {
        root_id,
        root_revision,
        relative_segments,
        target_fingerprint,
        receipt_id,
        limit,
        byte_budget,
        cursor,
        expected_fingerprint,
        query,
    })
}

fn parse_segments(value: Option<&Value>, require_one: bool) -> Result<Vec<String>, FileFault> {
    let array = value
        .and_then(Value::as_array)
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if array.len() > MAX_SEGMENTS || (require_one && array.is_empty()) {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    let mut total = 0usize;
    let mut segments = Vec::with_capacity(array.len());
    for entry in array {
        let segment = entry
            .as_str()
            .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
        if !valid_segment(segment) {
            return Err(FileFault::new("FILE_INPUT_INVALID"));
        }
        total = total.saturating_add(segment.len());
        if total > MAX_SEGMENT_TOTAL_BYTES {
            return Err(FileFault::new("FILE_INPUT_INVALID"));
        }
        segments.push(segment.to_owned());
    }
    Ok(segments)
}

fn valid_segment(segment: &str) -> bool {
    let bytes = segment.len();
    if !(1..=MAX_SEGMENT_BYTES).contains(&bytes) {
        return false;
    }
    if segment == "." || segment == ".." {
        return false;
    }
    if segment.contains('/') || segment.contains('\\') || segment.contains('\0') {
        return false;
    }
    if segment.chars().any(char::is_control) {
        return false;
    }
    is_nfc(segment)
}

fn parse_query(value: Option<&Value>) -> Result<String, FileFault> {
    let object = exact(value.ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?, &["grammar", "pattern"])?;
    if object.get("grammar").and_then(Value::as_str) != Some("literal-utf8-v1") {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    let pattern = object
        .get("pattern")
        .and_then(Value::as_str)
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if !valid_query_pattern(pattern) {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    Ok(pattern.to_owned())
}

fn valid_query_pattern(pattern: &str) -> bool {
    let bytes = pattern.len();
    (1..=256).contains(&bytes)
        && !pattern.contains('\0')
        && !pattern.chars().any(char::is_control)
        && is_nfc(pattern)
}

fn parse_cursor(value: Option<&Value>) -> Result<Option<String>, FileFault> {
    match value {
        Some(Value::Null) => Ok(None),
        Some(other) => {
            let object = exact(other, &["schemaVersion", "token"])?;
            if object.get("schemaVersion") != Some(&Value::from(1)) {
                return Err(FileFault::new("FILE_INPUT_INVALID"));
            }
            let token = object
                .get("token")
                .and_then(Value::as_str)
                .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
            if !valid_cursor_token(token) {
                return Err(FileFault::new("FILE_INPUT_INVALID"));
            }
            Ok(Some(token.to_owned()))
        }
        None => Err(FileFault::new("FILE_INPUT_INVALID")),
    }
}

fn valid_cursor_token(token: &str) -> bool {
    let bytes = token.as_bytes();
    (1..=512).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

fn parse_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), FileFault> {
    let object = exact(value.ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?, &["kind", "id", "revision"])?;
    if object.get("kind").and_then(Value::as_str) != Some(kind) {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    let id = object
        .get("id")
        .and_then(Value::as_str)
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if !valid_cursor_token(id) || id.len() > 256 {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| (1..=2_147_483_647).contains(value))
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    Ok((id.to_owned(), revision))
}

fn digest(value: Option<&Value>) -> Result<String, FileFault> {
    let value = value
        .and_then(Value::as_str)
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
    {
        Ok(value.to_owned())
    } else {
        Err(FileFault::new("FILE_INPUT_INVALID"))
    }
}

fn bound_u64(value: Option<&Value>, minimum: u64, maximum: u64) -> Result<u64, FileFault> {
    let number = value
        .and_then(Value::as_u64)
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if (minimum..=maximum).contains(&number) {
        Ok(number)
    } else {
        Err(FileFault::new("FILE_INPUT_INVALID"))
    }
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, FileFault> {
    let object = value
        .as_object()
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    Ok(object)
}

fn exact_allowed<'a>(
    value: &'a Value,
    required: &[&str],
    allowed: &[&str],
) -> Result<&'a Map<String, Value>, FileFault> {
    let object = value
        .as_object()
        .ok_or_else(|| FileFault::new("FILE_INPUT_INVALID"))?;
    if required.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !allowed.contains(&key.as_str()))
    {
        return Err(FileFault::new("FILE_INPUT_INVALID"));
    }
    Ok(object)
}

fn assert_live_directory(path: &Path) -> Result<(), FileFault> {
    let metadata = fs::symlink_metadata(path).map_err(|_| FileFault::new("PATH_STALE"))?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(FileFault::new("PATH_STALE"));
    }
    Ok(())
}

fn read_bytes_no_follow(path: &Path) -> Result<Vec<u8>, FileFault> {
    let metadata = fs::symlink_metadata(path).map_err(|_| FileFault::new("PATH_STALE"))?;
    if metadata.file_type().is_symlink() {
        return Err(FileFault::new("PATH_OUTSIDE_ROOT"));
    }
    if !metadata.is_file() {
        return Err(FileFault::new("PATH_UNSUPPORTED_TYPE"));
    }
    #[cfg(unix)]
    {
        use std::io::Read;
        use std::os::unix::fs::OpenOptionsExt;
        let no_follow = if cfg!(target_os = "macos") { 0x0100 } else { 0x20000 };
        let mut file = fs::OpenOptions::new()
            .read(true)
            .custom_flags(no_follow)
            .open(path)
            .map_err(|_| FileFault::new("PATH_STALE"))?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).map_err(|_| FileFault::new("PATH_STALE"))?;
        Ok(bytes)
    }
    #[cfg(not(unix))]
    {
        fs::read(path).map_err(|_| FileFault::new("PATH_STALE"))
    }
}

fn read_child_names(directory: &Path) -> Result<Vec<String>, FileFault> {
    let entries = fs::read_dir(directory).map_err(|_| FileFault::new("PATH_STALE"))?;
    let mut names = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|_| FileFault::new("PATH_STALE"))?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| FileFault::new("PATH_UNSUPPORTED_TYPE"))?;
        if name == "." || name == ".." {
            continue;
        }
        names.push(name);
    }
    Ok(names)
}

fn utf8_text(bytes: &[u8]) -> Option<String> {
    if bytes.contains(&0) {
        return None;
    }
    String::from_utf8(bytes.to_vec()).ok()
}

fn utf8_len(value: &str) -> usize {
    value.len()
}

fn policy_target_fingerprint(
    root_id: &str,
    revision: u32,
    segments: &[String],
) -> Result<String, FileFault> {
    let id_json = serde_json::to_string(root_id).map_err(|_| FileFault::new("FILE_INPUT_INVALID"))?;
    let segments_json =
        serde_json::to_string(segments).map_err(|_| FileFault::new("FILE_INPUT_INVALID"))?;
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = Vec::with_capacity(POLICY_TARGET_PREFIX.len() + json.len());
    preimage.extend_from_slice(POLICY_TARGET_PREFIX.as_bytes());
    preimage.extend_from_slice(json.as_bytes());
    Ok(sha256_digest(&preimage))
}

fn random_id(prefix: &str) -> Result<String, FileFault> {
    let mut bytes = [0_u8; 24];
    fill(&mut bytes).map_err(|_| FileFault::new("FILE_INPUT_INVALID"))?;
    Ok(format!("{prefix}:{}", URL_SAFE_NO_PAD.encode(bytes)))
}

fn root_to_file(fault: super::authorized_root::RootFault) -> FileFault {
    FileFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn path_to_file(error: super::root_guard::PathGuardError) -> FileFault {
    FileFault {
        code: error.code,
        current_revision: error.actual_revision,
    }
}

fn to_wire(fault: FileFault) -> WireFault {
    WireFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn is_nfc(value: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        macos_is_nfc(value)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = value;
        true
    }
}

#[cfg(target_os = "macos")]
fn macos_is_nfc(value: &str) -> bool {
    use std::ffi::c_void;

    #[repr(C)]
    struct CfString(c_void);
    type CfStringRef = *const CfString;
    type CfMutableStringRef = *mut CfString;
    type CfIndex = isize;
    const UTF8: u32 = 0x0800_0100;
    const FORM_C: isize = 2;

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFStringCreateWithBytes(
            alloc: *const c_void,
            bytes: *const u8,
            num_bytes: CfIndex,
            encoding: u32,
            is_external: u8,
        ) -> CfStringRef;
        fn CFStringCreateMutableCopy(
            alloc: *const c_void,
            max_length: CfIndex,
            the_string: CfStringRef,
        ) -> CfMutableStringRef;
        fn CFStringNormalize(the_string: CfMutableStringRef, the_form: isize);
        fn CFStringCompare(left: CfStringRef, right: CfStringRef, flags: usize) -> i32;
        fn CFRelease(cf: *const c_void);
    }

    unsafe {
        let source = CFStringCreateWithBytes(
            std::ptr::null(),
            value.as_ptr(),
            value.len() as CfIndex,
            UTF8,
            0,
        );
        if source.is_null() {
            return false;
        }
        let mutable = CFStringCreateMutableCopy(std::ptr::null(), 0, source);
        if mutable.is_null() {
            CFRelease(source.cast());
            return false;
        }
        CFStringNormalize(mutable, FORM_C);
        let equal = CFStringCompare(source, mutable as CfStringRef, 0) == 0;
        CFRelease(mutable.cast());
        CFRelease(source.cast());
        equal
    }
}

