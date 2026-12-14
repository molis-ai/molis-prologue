//! Workspace files stay native. One anonymous encrypted file and key per item.
//! Only publication changes visibility. Keys are dropped before file handles.
use crate::{ExactRef, HostError, workspace};
use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit, OsRng, Payload, rand_core::RngCore},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use prologue_host_contract::AttachmentSubstitution;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
};
use zeroize::Zeroizing;

const BLOCK: usize = 64 * 1024;
const TAG: usize = 16;
pub fn denied() -> HostError {
    HostError::new(
        "RESOURCE_INTAKE_DENIED",
        "The intake item is unavailable or changed.",
    )
}
fn unpublished() -> HostError {
    HostError::new(
        "RESOURCE_NOT_PUBLISHED",
        "No published content is available.",
    )
}
fn valid(source: &ExactRef) -> bool {
    source.kind == "intake-source" && source.revision == 1
}
fn network_error() -> HostError {
    HostError::new(
        "MODEL_NETWORK_FAILED",
        "Expected a unique attachment position.",
    )
}

fn media(bytes: &[u8]) -> &'static str {
    let b = &bytes[..bytes.len().min(4096)];
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        return "image/png";
    }
    if b.starts_with(b"\xff\xd8\xff") {
        return "image/jpeg";
    }
    if b.starts_with(b"GIF8") && b.len() >= 6 {
        return "image/gif";
    }
    if b.starts_with(b"RIFF") && b.len() >= 12 {
        match &b[8..12] {
            b"WEBP" => return "image/webp",
            b"WAVE" => return "audio/wav",
            _ => {}
        }
    }
    if b.starts_with(b"%PDF-") {
        return "application/pdf";
    }
    if b.starts_with(b"ID3") || matches!(b, [0xff, 0xe0..=0xff, ..]) {
        return "audio/mpeg";
    }
    if b.starts_with(b"OggS") {
        return "audio/ogg";
    }
    if b.get(4..8) == Some(b"ftyp") && b.len() >= 12 {
        return if matches!(&b[8..12], b"M4A " | b"M4B ") {
            "audio/mp4"
        } else {
            "video/mp4"
        };
    }
    if b.starts_with(b"fLaC") {
        return "audio/flac";
    }
    if b.starts_with(b"\x1a\x45\xdf\xa3") && b[..b.len().min(64)].windows(4).any(|s| s == b"webm") {
        return "video/webm";
    }
    if b.starts_with(b"PK\x03\x04") {
        return if b.windows(5).any(|s| s == b"word/") {
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        } else {
            "application/zip"
        };
    }
    let head = String::from_utf8_lossy(b);
    let mut s = head.trim_start_matches('\u{feff}').trim_start();
    while s.starts_with("<?") || s.starts_with("<!") {
        let end = if s.starts_with("<?") {
            "?>"
        } else if s.starts_with("<!--") {
            "-->"
        } else {
            ">"
        };
        let Some((_, tail)) = s.split_once(end) else {
            break;
        };
        s = tail.trim_start();
    }
    if s.strip_prefix("<svg")
        .and_then(|s| s.chars().next())
        .is_some_and(|c| c.is_whitespace() || matches!(c, '>' | '/'))
    {
        return "image/svg+xml";
    }
    "application/octet-stream"
}

#[derive(Clone)]
struct Source {
    root: PathBuf,
    path: String,
    length: u64,
    digest: String,
}
struct Item {
    key: Arc<Zeroizing<[u8; 32]>>,
    file: File,
    size: u64,
    source: Option<String>,
    published: bool,
}
#[derive(Default)]
struct Pending {
    sources: HashMap<String, Source>,
    items: HashMap<String, Item>,
}
pub struct Intake {
    directory: PathBuf,
    pending: Mutex<Pending>,
}

// Each key is unique to one file. Block numbers bind the position and never repeat under that key.
fn nonce(index: u64) -> [u8; 12] {
    let mut nonce = [0; 12];
    nonce[4..].copy_from_slice(&index.to_be_bytes());
    nonce
}
fn copy(
    mut from: impl Read,
    length: u64,
    mut to: Option<&mut Item>,
) -> Result<(String, &'static str), HostError> {
    let mut buf = Zeroizing::new(vec![0u8; BLOCK]);
    let mut hash = Sha256::new();
    let mut kind = "application/octet-stream";
    let mut at = 0;
    while at < length {
        let part = &mut buf[..(length - at).min(BLOCK as u64) as usize];
        from.read_exact(part).map_err(|_| denied())?;
        if at == 0 {
            kind = media(part);
        }
        hash.update(&*part);
        if let Some(item) = to.as_deref_mut() {
            let cipher = Aes256Gcm::new_from_slice(item.key.as_slice()).map_err(|_| denied())?;
            let encoded = cipher
                .encrypt(
                    Nonce::from_slice(&nonce(at / BLOCK as u64)),
                    Payload {
                        msg: part,
                        aad: &length.to_be_bytes(),
                    },
                )
                .map_err(|_| denied())?;
            item.file.write_all(&encoded).map_err(|_| denied())?;
        }
        at += part.len() as u64;
    }
    if from.read(&mut buf[..1]).map_err(|_| denied())? != 0 {
        return Err(denied());
    }
    Ok((format!("{:x}", hash.finalize()), kind))
}
impl Item {
    fn chunk(&mut self, at: u64) -> Result<Zeroizing<Vec<u8>>, HostError> {
        let mut bytes = Zeroizing::new(vec![]);
        if at >= self.size {
            return Ok(bytes);
        }
        let index = at / BLOCK as u64;
        let start = index * BLOCK as u64;
        bytes.resize((self.size - start).min(BLOCK as u64) as usize + TAG, 0);
        self.file
            .seek(SeekFrom::Start(index * (BLOCK + TAG) as u64))
            .and_then(|_| self.file.read_exact(&mut bytes))
            .map_err(|_| denied())?;
        let cipher = Aes256Gcm::new_from_slice(self.key.as_slice()).map_err(|_| denied())?;
        cipher
            .decrypt(
                Nonce::from_slice(&nonce(index)),
                Payload {
                    msg: &bytes,
                    aad: &self.size.to_be_bytes(),
                },
            )
            .map(Zeroizing::new)
            .map_err(|_| denied())
    }
}
impl Intake {
    pub fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            pending: Mutex::default(),
        }
    }
    fn lock(&self) -> Result<MutexGuard<'_, Pending>, HostError> {
        self.pending.lock().map_err(|_| denied())
    }
    fn item(&self, size: u64, source: Option<String>) -> Result<Item, HostError> {
        std::fs::create_dir_all(&self.directory).map_err(|_| denied())?;
        let mut key = Zeroizing::new([0u8; 32]);
        OsRng.try_fill_bytes(key.as_mut()).map_err(|_| denied())?;
        let file = tempfile::tempfile_in(&self.directory).map_err(|_| denied())?;
        Ok(Item {
            key: Arc::new(key),
            file,
            size,
            published: source.is_none(),
            source,
        })
    }
    pub fn open(&self, root: PathBuf, path: String, max: Option<u64>) -> Result<Value, HostError> {
        let (file, length) = workspace::open_intake(&root, &path)?;
        if max.is_some_and(|n| length > n) {
            return Err(HostError::new(
                "RESOURCE_LIMIT_EXCEEDED",
                "The file exceeds the intake limit.",
            ));
        }
        let (digest, kind) = copy(file, length, None)?;
        let id = format!("src-{}", uuid::Uuid::new_v4());
        self.lock()?.sources.insert(
            id.clone(),
            Source {
                root,
                path,
                length,
                digest: digest.clone(),
            },
        );
        Ok(
            json!({"ref":{"kind":"intake-source","id":id,"revision":1},"byteLength":length,"digest":digest,"mediaType":kind}),
        )
    }
    pub fn stage(&self, source: ExactRef, id: String) -> Result<Value, HostError> {
        if !valid(&source) || id.is_empty() {
            return Err(denied());
        }
        let origin = self
            .lock()?
            .sources
            .get(&source.id)
            .cloned()
            .ok_or_else(denied)?;
        let (reader, len) = workspace::open_intake(&origin.root, &origin.path)?;
        if len != origin.length {
            return Err(denied());
        }
        let mut item = self.item(len, Some(source.id.clone()))?;
        let (digest, kind) = copy(reader, len, Some(&mut item))?;
        if origin.digest != digest {
            return Err(denied());
        }
        let mut state = self.lock()?;
        if state.items.contains_key(&id) || state.sources.remove(&source.id).is_none() {
            return Err(denied());
        }
        state.items.insert(id, item);
        Ok(json!({"byteLength":len,"digest":digest,"mediaType":kind}))
    }
    pub fn hold(&self, id: String, body: String) -> Result<Value, HostError> {
        let data = Zeroizing::new(STANDARD.decode(body).map_err(|_| denied())?);
        if id.is_empty() || media(&data[..data.len().min(4096)]) == "application/octet-stream" {
            return Err(HostError::new(
                "RESOURCE_PARSE_FAILED",
                "Unknown media type.",
            ));
        }
        let len = data.len() as u64;
        let mut item = self.item(len, None)?;
        let (digest, kind) = copy(data.as_slice(), len, Some(&mut item))?;
        let mut state = self.lock()?;
        if state.items.contains_key(&id) {
            return Err(denied());
        }
        state.items.insert(id, item);
        Ok(json!({"byteLength":len,"digest":digest,"mediaType":kind}))
    }
    pub fn publish(&self, ids: Vec<String>) -> Result<(), HostError> {
        let mut state = self.lock()?;
        if !ids
            .iter()
            .all(|id| state.items.get(id).is_some_and(|item| !item.published))
        {
            return Err(HostError::new(
                "RESOURCE_BATCH_FAILED",
                "One or more staged items are missing.",
            ));
        }
        for id in ids {
            if let Some(item) = state.items.get_mut(&id) {
                item.published = true;
            }
        }
        Ok(())
    }
    pub fn retire(
        &self,
        ids: Vec<String>,
        sources: Option<Vec<ExactRef>>,
        destroy: bool,
    ) -> Result<Value, HostError> {
        let mut state = self.lock()?;
        if !destroy && let Some(ref refs) = sources {
            for source in refs.iter().filter(|s| valid(s)) {
                state.sources.remove(&source.id);
            }
        }
        let mut destroyed = Vec::new();
        for id in ids {
            if let Some(item) = state.items.get(&id) {
                if !destroy && item.published {
                    continue;
                }
                if sources.as_ref().is_some_and(|refs| {
                    !refs
                        .iter()
                        .any(|s| valid(s) && Some(&s.id) == item.source.as_ref())
                }) {
                    continue;
                }
                state.items.remove(&id);
            } else if sources.is_some() {
                continue;
            }
            destroyed.push(id);
        }
        Ok(json!({"destroyed":destroyed}))
    }
    pub fn read(&self, id: &str, at: u64, length: u64) -> Result<Value, HostError> {
        let mut state = self.lock()?;
        let item = state
            .items
            .get_mut(id)
            .filter(|i| i.published)
            .ok_or_else(unpublished)?;
        let bytes = item.chunk(at)?;
        let from = (at % BLOCK as u64) as usize;
        let slice = bytes.get(from..).unwrap_or_default();
        let slice = &slice[..slice.len().min(length as usize)];
        Ok(
            json!({"bytes":STANDARD.encode(slice),"done":at.saturating_add(slice.len() as u64)>=item.size}),
        )
    }
    pub fn splice(
        &self,
        body: Vec<u8>,
        attachments: Vec<AttachmentSubstitution>,
        mut cancelled: impl FnMut() -> bool,
    ) -> Result<Vec<u8>, HostError> {
        let text = String::from_utf8(body).map_err(|_| network_error())?;
        let mut ranges = Vec::new();
        for a in attachments {
            let mut matches = text.match_indices(&a.placeholder);
            let (at, mark) = matches.next().ok_or_else(network_error)?;
            if mark.is_empty() || matches.next().is_some() {
                return Err(network_error());
            }
            ranges.push((at, at + mark.len(), a.stage_id));
        }
        ranges.sort_unstable();
        let mut out = Vec::with_capacity(text.len());
        let mut pos = 0;
        for (start, end, id) in ranges {
            out.extend_from_slice(text.get(pos..start).ok_or_else(network_error)?.as_bytes());
            let (size, identity) = {
                let state = self.lock()?;
                let item = state
                    .items
                    .get(&id)
                    .filter(|item| item.published)
                    .ok_or_else(unpublished)?;
                (item.size, Arc::downgrade(&item.key))
            };
            let mut encoder = base64::write::EncoderWriter::new(&mut out, &STANDARD);
            let mut offset = 0;
            while offset < size {
                if cancelled() {
                    return Err(denied());
                }
                // A weak identity never extends the lifetime of a retired key. Reusing an id
                // during assembly must not concatenate pieces of two different files.
                let bytes = {
                    let mut state = self.lock()?;
                    let item = state
                        .items
                        .get_mut(&id)
                        .filter(|item| {
                            item.published && identity.ptr_eq(&Arc::downgrade(&item.key))
                        })
                        .ok_or_else(unpublished)?;
                    item.chunk(offset)?
                };
                encoder.write_all(&bytes).map_err(|_| denied())?;
                offset += bytes.len() as u64;
            }
            encoder.finish().map_err(|_| denied())?;
            pos = end;
        }
        out.extend_from_slice(&text.as_bytes()[pos..]);
        Ok(out)
    }
}

#[test]
fn attachment_assembly_releases_each_block_and_checks_cancellation() {
    let temp = tempfile::tempdir().unwrap();
    let store = Intake::new(temp.path().to_owned());
    let data = STANDARD.encode([&b"\x89PNG\r\n\x1a\n"[..], &[1; BLOCK]].concat());
    store.hold("x".into(), data.clone()).unwrap();
    store.hold("y".into(), data.clone()).unwrap();
    let position = || {
        vec![AttachmentSubstitution {
            placeholder: "_".into(),
            stage_id: "x".into(),
        }]
    };
    let mut checked = 0;
    let result = store.splice(b"_".to_vec(), position(), || {
        checked += 1;
        assert!(store.pending.try_lock().is_ok());
        assert!(store.read("y", 0, 8).is_ok());
        checked == 2
    });
    assert!(result.is_err());
    assert_eq!(checked, 2);
    checked = 0;
    let changed = store.splice(b"_".to_vec(), position(), || {
        checked += 1;
        if checked == 2 {
            store.retire(vec!["x".into()], None, true).unwrap();
            store.hold("x".into(), data.clone()).unwrap();
        }
        false
    });
    assert!(changed.is_err());
}

#[test]
fn hold_sniffs_beyond_first_16_bytes_for_webm_xml_svg_and_docx() {
    let temp = tempfile::tempdir().unwrap();
    let store = Intake::new(temp.path().to_owned());

    let svg = b"<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!-- comment --><svg xmlns=\"http://www.w3.org/2000/svg\"/>";
    let svg_receipt = store.hold("svg".into(), STANDARD.encode(svg)).unwrap();
    assert_eq!(svg_receipt["mediaType"], "image/svg+xml");

    let mut webm = vec![0x1a, 0x45, 0xdf, 0xa3];
    webm.extend_from_slice(&[0x9f; 24]);
    webm.extend_from_slice(b"webm");
    let webm_receipt = store.hold("webm".into(), STANDARD.encode(&webm)).unwrap();
    assert_eq!(webm_receipt["mediaType"], "video/webm");

    let mut docx = b"PK\x03\x04".to_vec();
    docx.extend_from_slice(&[0u8; 26]);
    docx.extend_from_slice(b"word/document.xml");
    let docx_receipt = store.hold("docx".into(), STANDARD.encode(&docx)).unwrap();
    assert_eq!(
        docx_receipt["mediaType"],
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );

    let unknown = store
        .hold("raw".into(), STANDARD.encode(b"plain text"))
        .unwrap_err();
    assert_eq!(unknown.code(), "RESOURCE_PARSE_FAILED");
}
