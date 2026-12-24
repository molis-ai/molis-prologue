/** What a request tells the model, row by row, for the two Chat-style protocols. */
type Block = { type?: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown };
type Message = { role?: string; content?: unknown; tool_call_id?: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[] };

const messagesOf = (body: string | undefined): Message[] => body === undefined ? [] : (JSON.parse(body) as { messages?: Message[] }).messages ?? [];
const factRow = (source: string, fact: object) => ({ role: "user", content: `[historical ${source} step]\n${JSON.stringify(fact)}` });

/** The dialogue. A step written as the provider's own tool frames reads as the same two facts a step kept as data does. */
export function dialogue(body: string | undefined): { role: string; content: string }[] {
  const out: { role: string; content: string }[] = [], names = new Map<string, string>();
  const call = (callId: string, name: string, input: unknown) => { names.set(callId, name); out.push(factRow("context-data", { kind: "tool-call", name, callId, input })); };
  const result = (callId: string, text: unknown) => out.push(factRow("tool-result", { kind: "tool-result", name: names.get(callId), callId, text }));
  for (const { role, content, tool_calls: calls, tool_call_id: answers } of messagesOf(body)) {
    if (role === "tool") result(answers!, content);
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content === "string") out.push({ role, content });
    for (const block of Array.isArray(content) ? content as Block[] : []) {
      if (block.type === "tool_use") call(block.id!, block.name!, block.input);
      else if (block.type === "tool_result") result(block.tool_use_id!, block.content);
      else if (typeof block.text === "string") out.push({ role, content: block.text });
    }
    for (const one of calls ?? []) call(one.id, one.function.name, JSON.parse(one.function.arguments));
  }
  return out;
}

/** A tool frame without its other half right beside it: a provider would run it, wait for it, or refuse the request. */
export function pendingTools(body: string | undefined): boolean {
  let open: string[] = [];
  for (const { role, content, tool_calls: calls, tool_call_id: answers } of messagesOf(body)) {
    const blocks = Array.isArray(content) ? content as Block[] : [];
    const results = role === "tool" ? [answers!] : blocks.flatMap(block => block.type === "tool_result" ? [block.tool_use_id!] : []);
    if (results.some(id => !open.includes(id)) || (open.length > 0 && results.length < 1)) return true;
    open = open.filter(id => !results.includes(id));
    if (role !== "tool" && open.length > 0) return true;
    open.push(...(calls ?? []).map(one => one.id), ...blocks.flatMap(block => block.type === "tool_use" ? [block.id!] : []));
  }
  return open.length > 0;
}
