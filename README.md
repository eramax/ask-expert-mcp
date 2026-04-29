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
- `npm run ask-expert -- --review` - send the current repo files to the expert for review
- `npm test` - run the Node test suite through `tsx`

## Local Review Helper

To ask the expert to review this repository from the terminal:

```bash
npm run ask-expert -- --review
```

To review specific files:

```bash
npm run ask-expert -- --goal "Review this refactor" --blocker "I want bugs and regressions called out" src/index.ts src/config.ts
```

## Configuration

The server reads `ask-expert.config.json` from the current working directory at startup.
