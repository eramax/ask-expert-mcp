# ask-expert-mcp

`ask-expert-mcp` is an MCP stdio server that exposes a single `askExpert` tool for escalating hard debugging or design problems from a local model to an OpenAI-compatible frontier model.

## Setup

```bash
npm install
cp ask-expert.config.example.json ask-expert.config.json
npm run build
npm start
```

## Scripts

- `npm run build` - compile TypeScript to `dist/`
- `npm start` - run the compiled MCP server
- `npm run dev` - run the server in watch mode
- `npm test` - run the Node test suite through `tsx`

## Configuration

The server reads `ask-expert.config.json` from the current working directory at startup.

