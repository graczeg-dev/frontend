import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, existsSync } from "node:fs";

/**
 * Single-user persistence using Node's built-in SQLite (node:sqlite, Node 22+).
 * No accounts by design — this is a private test build. Everything belongs to the
 * one operator. When you later add accounts, add a user_id column and scope queries.
 *
 * Stored: chats, their messages/exec-items (as JSON), activity log entries, and
 * enough execution state to RESUME an interrupted run.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", ".data");
if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(join(DATA_DIR, "engine.db"));
db.exec(`
  CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    project TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    data TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id TEXT NOT NULL,
    entry TEXT NOT NULL,
    at INTEGER NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    goal TEXT NOT NULL,
    model TEXT,
    plan TEXT,
    state TEXT NOT NULL,      -- 'running' | 'done' | 'failed' | 'interrupted'
    progress TEXT,            -- JSON: outputs/steps/artifacts/references so far
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const now = () => Date.now();

/* ---------- chats ---------- */
export function listChats() {
  return db.prepare("SELECT * FROM chats ORDER BY updated_at DESC").all().map(c => ({
    id: c.id, title: c.title, project: c.project || null,
    items: db.prepare("SELECT data FROM items WHERE chat_id=? ORDER BY seq ASC").all(c.id).map(r => JSON.parse(r.data)),
    log: db.prepare("SELECT entry FROM logs WHERE chat_id=? ORDER BY at ASC").all(c.id).map(r => JSON.parse(r.entry)),
  }));
}
export function upsertChat({ id, title, project }) {
  const ex = db.prepare("SELECT id FROM chats WHERE id=?").get(id);
  if (ex) db.prepare("UPDATE chats SET title=?, project=?, updated_at=? WHERE id=?").run(title, project ?? null, now(), id);
  else db.prepare("INSERT INTO chats (id,title,project,created_at,updated_at) VALUES (?,?,?,?,?)").run(id, title, project ?? null, now(), now());
}
export function renameChat(id, title) { db.prepare("UPDATE chats SET title=?, updated_at=? WHERE id=?").run(title, now(), id); }
export function setChatProject(id, project) { db.prepare("UPDATE chats SET project=?, updated_at=? WHERE id=?").run(project ?? null, now(), id); }
export function deleteChat(id) { db.prepare("DELETE FROM chats WHERE id=?").run(id); }

/* ---------- items (messages / exec panels) ---------- */
export function replaceItems(chatId, items) {
  db.prepare("DELETE FROM items WHERE chat_id=?").run(chatId);
  const ins = db.prepare("INSERT INTO items (chat_id,seq,data) VALUES (?,?,?)");
  items.forEach((it, i) => ins.run(chatId, i, JSON.stringify(it)));
  db.prepare("UPDATE chats SET updated_at=? WHERE id=?").run(now(), chatId);
}

/* ---------- logs ---------- */
export function addLog(chatId, entry) {
  db.prepare("INSERT INTO logs (chat_id,entry,at) VALUES (?,?,?)").run(chatId, JSON.stringify(entry), entry.at ? Date.parse(entry.at) || now() : now());
}

/* ---------- runs (for resume) ---------- */
export function createRun({ id, chatId, goal, model }) {
  db.prepare("INSERT INTO runs (id,chat_id,goal,model,plan,state,progress,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, chatId, goal, model || null, null, "running", JSON.stringify({ steps: {}, outputs: {}, artifacts: [], references: {} }), now(), now());
}
export function saveRunPlan(id, plan) { db.prepare("UPDATE runs SET plan=?, updated_at=? WHERE id=?").run(JSON.stringify(plan), now(), id); }
export function saveRunProgress(id, progress) { db.prepare("UPDATE runs SET progress=?, updated_at=? WHERE id=?").run(JSON.stringify(progress), now(), id); }
export function setRunState(id, state) { db.prepare("UPDATE runs SET state=?, updated_at=? WHERE id=?").run(state, now(), id); }
export function getRun(id) {
  const r = db.prepare("SELECT * FROM runs WHERE id=?").get(id);
  if (!r) return null;
  return { ...r, plan: r.plan ? JSON.parse(r.plan) : null, progress: r.progress ? JSON.parse(r.progress) : null };
}
/** Runs that were interrupted (server died mid-execution) so we can offer resume. */
export function interruptedRuns() {
  return db.prepare("SELECT id,chat_id,goal FROM runs WHERE state='running' OR state='interrupted' ORDER BY updated_at DESC").all();
}
/** On boot, any run still marked 'running' means the server stopped mid-way. */
export function markStaleRunsInterrupted() {
  db.prepare("UPDATE runs SET state='interrupted' WHERE state='running'").run();
}

export default db;
