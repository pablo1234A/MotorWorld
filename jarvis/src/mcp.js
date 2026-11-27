// Servidor MCP local: así Claude Code (el cerebro) puede usar las herramientas de Jarvis.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { SESSION_TOKEN } from './config.js';
import { definiciones, ejecutarHerramienta, herramientasModoVendedor } from './tools/index.js';

export function montarMcp(app) {
  app.all('/mcp/:perfil', async (req, res) => {
    if (req.headers.authorization !== `Bearer ${SESSION_TOKEN}`) return res.status(401).json({ error: 'no autorizado' });
    if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').end();

    const permitidas = req.params.perfil === 'vendedor' ? herramientasModoVendedor : undefined;
    const server = new Server({ name: 'jarvis', version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: definiciones(permitidas).map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters })),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (r) => {
      const out = await ejecutarHerramienta(r.params.name, r.params.arguments, { permitidas });
      return { content: [{ type: 'text', text: out.texto }], isError: !out.ok };
    });

    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error('[mcp]', e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Error interno' }, id: null });
    }
  });
}
