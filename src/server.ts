import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { QUICKSTART, reference, TOPIC_NAMES } from "./docs/reference.js";
import { ScoreStore } from "./model/store.js";
import { registerTools } from "./tools.js";

export function createServer(store = new ScoreStore()): McpServer {
  const server = new McpServer({ name: "musicxml-mcp", version: "1.0.0" }, { instructions: QUICKSTART });
  registerTools(server, store);
  for (const topic of ["all", ...TOPIC_NAMES]) {
    server.registerResource(
      `reference-${topic}`,
      `musicxml-mcp://reference/${topic}`,
      { title: `Notation reference: ${topic}`, mimeType: "text/markdown" },
      async (uri) => ({ contents: [{ uri: uri.href, text: reference(topic) }] }),
    );
  }
  return server;
}
