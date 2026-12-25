/**
 * Ends the commands of a Host process that was killed outright.
 *
 * `NodeProcesses` stops its commands when the process exits or gets a signal it can hear; `SIGKILL` and a crash leave no such moment.
 * One small shell per process, outside every command's group, holds the read end of a pipe whose only writer is this process. It is told
 * which process groups run; when the pipe ends, this process is gone, and after a moment for the ones already asked to stop it ends the
 * rest. Windows commands have their own companion, which watches this process itself.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { Socket } from "node:net";
import { createPrologueError } from "../../kernel/core/index.js";

const WATCH = `groups=
while read -r change group; do
  rest=
  for one in $groups; do [ "$one" = "$group" ] || rest="$rest $one"; done
  groups=$rest
  [ "$change" = + ] && groups="$groups $group"
done
[ -z "$groups" ] && exit
sleep 1
for one in $groups; do kill -9 "-$one"; done`;

let watcher: ChildProcess | undefined;
const watched = new Set<number>();

const say = (change: "+" | "-", group: number): void => { watcher?.stdin?.write(`${change} ${group}\n`); };

function start(): void {
  const child = spawn("/bin/sh", ["-c", WATCH], { cwd: "/", env: { PATH: "/usr/bin:/bin" }, stdio: ["pipe", "ignore", "ignore"], detached: true });
  watcher = child;
  const gone = (): void => { if (watcher === child) watcher = undefined; };
  child.on("error", gone);
  child.on("exit", gone);
  child.stdin?.on("error", gone);
  child.unref();
  if (child.stdin instanceof Socket) child.stdin.unref();
}

/**
 * From now on this process group ends when this process does, however it ends. `group`: the pid of a child started as the
 * leader of a group of its own (`detached: true`). Nothing else may be named here: the number goes to `kill -9 -<group>`.
 */
export function endWithHost(group: number): void {
  if (!Number.isSafeInteger(group) || group <= 1 || group === process.pid) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Name the process group of a child of this process.");
  }
  if (process.platform === "win32") return;
  watched.add(group);
  if (watcher) { say("+", group); return; }
  start();
  for (const one of watched) say("+", one);
}

/** The group has ended: its number may belong to someone else next. */
export function forgetGroup(group: number): void {
  if (watched.delete(group)) say("-", group);
}
