//! Windows command lifetime shared by the Node and desktop Hosts.
//! Only the Host selects this executable and the invocation it wraps.
//! A Job controls lifetime. It does not provide workspace/network isolation.
#[cfg(windows)]
fn run() -> std::io::Result<()> {
    use std::io::{Error, ErrorKind};
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::ptr::null;
    use windows_sys::Win32::System::{JobObjects::*, Threading::*};

    let mut args = std::env::args_os().skip(1);
    let parent_id = args
        .next()
        .and_then(|v| v.to_str()?.parse::<u32>().ok())
        .ok_or(ErrorKind::InvalidInput)?;
    let program = args.next().ok_or(ErrorKind::InvalidInput)?;

    // SAFETY: no name, no inherited job handle. Only this supervisor owns it.
    let raw = unsafe { CreateJobObjectW(null(), null()) };
    if raw.is_null() {
        return Err(Error::last_os_error());
    }
    let job = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // Join before creating the child, so even its earliest descendants belong
    // to the same job. Do not run any command if Windows denies this operation.
    unsafe {
        if SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            std::mem::size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(job.as_raw_handle(), GetCurrentProcess()) == 0
        {
            return Err(Error::last_os_error());
        }
    }
    // Observe only the lifetime of the calling Host, with no write rights.
    let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, parent_id) };
    if handle.is_null() {
        return Err(Error::last_os_error());
    }
    let parent = unsafe { OwnedHandle::from_raw_handle(handle) };
    if unsafe { WaitForSingleObject(parent.as_raw_handle(), 0) }
        != windows_sys::Win32::Foundation::WAIT_TIMEOUT
    {
        std::process::exit(1);
    }
    std::thread::spawn(move || {
        unsafe {
            WaitForSingleObject(parent.as_raw_handle(), INFINITE);
        }
        std::process::exit(1);
    });
    use std::io::Write;
    let mut child = std::process::Command::new(program)
        .args(args)
        .stderr(std::process::Stdio::piped())
        .spawn()?;
    let mut errors = child.stderr.take().ok_or(ErrorKind::BrokenPipe)?;
    // No child byte can precede this frame. Both Hosts consume exactly the
    // first byte, then count raw target bytes, including an initial control byte.
    std::io::stderr().write_all(&[1])?;
    let (send, drain) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = std::io::copy(&mut errors, &mut std::io::stderr().lock());
        let _ = send.send(());
    });
    let result = child.wait();
    // Same post-exit pipe grace as the desktop and Node Hosts.
    let _ = drain.recv_timeout(std::time::Duration::from_secs(1));
    // Process exit closes the non-inherited job handle after setting our exit
    // status. Return the actual command status without running a shell.
    std::process::exit(result.ok().and_then(|status| status.code()).unwrap_or(1));
}
#[cfg(windows)]
fn main() {
    if run().is_err() {
        std::process::exit(1);
    }
}
#[cfg(not(windows))]
fn main() {
    eprintln!("This companion is only used on Windows.");
    std::process::exit(1);
}
