// Regenerate the Linux Host's filter with libseccomp-dev installed.
// cc scripts/linux-seccomp.c -lseccomp -o /tmp/prologue-seccomp
// /tmp/prologue-seccomp | base64 -w0
// The bytes below the JSON seccomp key are a classic BPF program, not a
// runtime library or a program supplied by any caller.
#include <errno.h>
#include <seccomp.h>
#include <stdio.h>
#include <unistd.h>

int main(void) {
    scmp_filter_ctx filter = seccomp_init(SCMP_ACT_ALLOW);
    if (!filter) return 1;
    uint32_t platforms[] = { SCMP_ARCH_X86_64, SCMP_ARCH_AARCH64 };
    for (unsigned i = 0; i < sizeof platforms / sizeof platforms[0]; ++i) {
        if (seccomp_arch_exist(filter, platforms[i]) &&
            seccomp_arch_add(filter, platforms[i])) return 1;
    }
    // Bubblewrap sets up namespaces before applying the filter. Commands can
    // use ordinary process and file APIs, never administer the mounts, move
    // namespaces, inspect the Host's memory, or reach its kernel key store.
    int calls[] = {
        SCMP_SYS(mount), SCMP_SYS(umount2), SCMP_SYS(pivot_root), SCMP_SYS(move_mount),
        SCMP_SYS(mount_setattr), SCMP_SYS(open_by_handle_at), SCMP_SYS(setns), SCMP_SYS(unshare),
        SCMP_SYS(ptrace), SCMP_SYS(process_vm_readv), SCMP_SYS(process_vm_writev),
        SCMP_SYS(keyctl), SCMP_SYS(request_key), SCMP_SYS(add_key), SCMP_SYS(bpf)
    };
    for (unsigned i = 0; i < sizeof calls / sizeof calls[0]; ++i) {
        if (seccomp_rule_add(filter, SCMP_ACT_ERRNO(EPERM), calls[i], 0)) return 1;
    }
    int result = seccomp_export_bpf(filter, STDOUT_FILENO);
    seccomp_release(filter);
    return result != 0;
}
