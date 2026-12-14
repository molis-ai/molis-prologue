import type { Server } from "node:http";

export type McpHttpServerOptions = {
  resourcesOnly?: boolean;
  readonly session?: boolean;
  readonly deleteStatus?: number;
  readonly jsonNewline?: boolean;
  readonly holdOpenMs?: number;
  readonly expireAfter?: boolean;
  readonly serverName?: string;
  readonly pulseMs?: number;
  readonly pauseMs?: number;
  readonly endDelay?: number;
  readonly slowMs?: number;
  readonly notifyFirst?: boolean;
  readonly protocolVersion?: string;
};

export type McpHttpServerSeen = {
  readonly methods: string[];
  readonly accept: Array<string | undefined>;
  readonly versions: Array<string | string[] | undefined>;
  readonly sessions: Array<string | string[] | undefined>;
  readonly login: boolean[];
  readonly auth: Array<string | undefined>;
  readonly httpMethods: string[];
  readonly cancelledIds: number[];
  deleted: boolean;
  deleteSession: string | string[] | undefined;
  deleteVersion: string | string[] | undefined;
  deleteRejected: boolean;
  readonly issuedSessions: string[];
  readonly elicitReplies: Array<{ readonly id: unknown; readonly result: unknown }>;
  readonly initializeParams: Array<Record<string, unknown>>;
};

export function startMcpHttpServer(options?: McpHttpServerOptions): Promise<{
  readonly server: Server;
  readonly port: number;
  readonly seen: McpHttpServerSeen;
}>;
