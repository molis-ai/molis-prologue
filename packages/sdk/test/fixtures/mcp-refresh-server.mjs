import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [statePath, logPath, holdPath] = process.argv.slice(2);
const log = value => appendFileSync(logPath, JSON.stringify(value) + '\n');
log({ method: 'process-start', pid: process.pid });
createInterface({ input: process.stdin }).on('line', async line => {
  const { id, method, params } = JSON.parse(line);
  log({ method, id, name: params?.name });
  if (id === undefined) return;
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  let result;
  if (method === 'initialize') result = { protocolVersion: '2024-11-05', serverInfo: { name: 'refresh', version: '1' }, capabilities: { tools: {}, resources: {}, prompts: {} } };
  else if (method === 'tools/list') result = { tools: state.tools };
  else if (method === 'resources/list') result = { resources: [{ uri: state.resource, name: 'resource' }] };
  else if (method === 'prompts/list') result = { prompts: [{ name: state.prompt }] };
  else if (method === 'tools/call') {
    if (params.name === 'slow') {
      // State is already read for this request: from here on the test may rewrite it.
      log({ method: 'holding', id, name: params.name });
      while (existsSync(holdPath)) await new Promise(resolve => setTimeout(resolve, 10));
    }
    result = { content: [{ type: 'text', text: 'received:' + JSON.stringify(params.arguments) }] };
  } else result = {};
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
});
