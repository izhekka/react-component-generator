# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run setup      # First-time setup: install deps + prisma generate + migrate
npm run dev        # Start dev server (Next.js + Turbopack)
npm run test       # Run all tests with Vitest
npm run lint       # ESLint via next lint
npm run db:reset   # Reset SQLite database (destructive)
```

Run a single test file:
```bash
npx vitest src/components/chat/__tests__/ChatInterface.test.tsx
```

## Code Style

Use comments sparingly. Only comment complex code.

## Architecture

UIGen is a Next.js 15 app (App Router) where users describe React components in a chat, and Claude generates/edits them in real time. The output is previewed live in a sandboxed iframe — no files are ever written to disk.

### Request Flow

1. User sends a message via `ChatInterface` → `ChatContext` (wraps Vercel AI SDK `useChat`)
2. `useChat` POSTs to `/api/chat/route.ts` with the message and serialized VFS state
3. The API calls Claude (`claude-haiku-4-5`) via Vercel AI SDK with two tools: `str_replace_editor` and `file_manager`
4. Streaming tool calls return to the client and are handled by `FileSystemContext.handleToolCall`, which applies them to the in-memory `VirtualFileSystem`
5. `PreviewFrame` watches the VFS, transpiles JSX with Babel in the browser, builds an ES import map with blob URLs, and injects everything into an iframe via `srcdoc`

### Key Abstractions

- **`VirtualFileSystem`** (`src/lib/file-system.ts`) — in-memory CRUD file system. All generated code lives here, never on disk. Serialized to JSON and sent with every AI request so Claude sees the current state.
- **`FileSystemContext`** (`src/lib/contexts/file-system-context.tsx`) — React context wrapping the VFS. `handleToolCall` bridges AI streaming tool calls to VFS mutations.
- **`ChatContext`** (`src/lib/contexts/chat-context.tsx`) — wraps `useChat` from Vercel AI SDK; serializes and attaches VFS state to each message body.
- **`jsx-transformer.ts`** (`src/lib/transform/`) — Babel-based in-browser JSX → JS transform + import map builder. Creates blob URLs for each virtual file, resolves `@/` aliases. Used by `PreviewFrame`.
- **`PreviewFrame`** (`src/components/preview/PreviewFrame.tsx`) — renders generated components in a sandboxed iframe. Tailwind CSS loaded from CDN inside the iframe.
- **`provider.ts`** (`src/lib/provider.ts`) — returns real Claude if `ANTHROPIC_API_KEY` is set in `.env`; otherwise returns `MockLanguageModel` with canned responses. The mock lets the app run fully without an API key.

### Auth & Persistence

- JWT sessions via `jose`, stored in httpOnly cookies. Session management in `src/lib/auth.ts`.
- Server Actions in `src/actions/` handle `signUp`, `signIn`, `signOut`, `getUser`.
- SQLite via Prisma. The schema is defined in `prisma/schema.prisma` — reference it to understand the database structure. Two models: `User` and `Project`. `Project.data` stores serialized VFS JSON; `Project.messages` stores chat history JSON.
- Anonymous users can work freely — their session is tracked in `sessionStorage` via `anon-work-tracker.ts` and migrated to a real project on sign-in.

### AI Tools & System Prompt

- `str_replace_editor` (`src/lib/tools/str-replace.ts`) — view, create, str_replace, and insert operations on virtual files
- `file_manager` (`src/lib/tools/file-manager.ts`) — rename and delete virtual files

The system prompt (`src/lib/prompts/generation.tsx`) instructs Claude to build React + Tailwind components with `/App.jsx` as the entry point, with a max of 40 tool-call steps and 10k output tokens per generation.
