// Shared by the K1–K5 examples: connect with the official MCP SDK and call a
// tool. Configuration comes from the environment only:
//   KSG_MCP_URL     the MCP endpoint (default https://api.knowshowgo.com/mcp)
//   KSG_API_TOKEN   your ksg_… token (account A)
//   KSG_API_TOKEN_B a token of a second account (K5 only)
//   KSG_EXAMPLE_TAG a word that makes this run's subjects unique (default: random)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export const MCP_URL = process.env.KSG_MCP_URL || 'https://api.knowshowgo.com/mcp';
export const TAG = process.env.KSG_EXAMPLE_TAG || Math.random().toString(36).slice(2, 7);

export function token(name = 'KSG_API_TOKEN') {
  const value = process.env[name];
  if (!value) {
    console.error(`Set ${name} to a ksg_… token first.`);
    process.exit(2);
  }
  return value;
}

/** A new connection: what a fresh agent session would open. */
export async function connect(bearer, name = 'ksg-example') {
  const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
    requestInit: { headers: { Authorization: `Bearer ${bearer}` } }
  });
  const client = new Client({ name, version: '1.0.0' });
  await client.connect(transport);
  return client;
}

/** Call a tool and return its JSON result (a tool error throws). */
export async function call(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  const data = result.structuredContent ?? JSON.parse(result.content[0].text);
  if (result.isError) throw new Error(`${name}: ${JSON.stringify(data)}`);
  return data;
}

export const show = (label, value) => console.log(`${label}: ${JSON.stringify(value)}`);
