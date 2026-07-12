import { useEffect, useRef, useState } from "react";
import * as api from "./lib/api.js";
import ModelPicker from "./components/ModelPicker.jsx";
import ExecPanel from "./components/ExecPanel.jsx";
import Preview from "./components/Preview.jsx";
import ErrorModal from "./components/ErrorModal.jsx";
import BudgetPanel from "./components/BudgetPanel.jsx";
import ChatLog from "./components/ChatLog.jsx";
import Working from "./components/Working.jsx";
import { burstConfetti, sounds, haptics } from "./lib/delight.js";
import { PromptModal } from "./components/Modals.jsx";

const CHIPS = ["Explain quantum mechanics simply", "Write a cinematic short film", "Build a multiplayer survival game", "Design a 4-layer PCB", "Launch my startup landing page"];
const SPARKS = [
  "Turn a childhood memory into a one-minute story",
  "Write a poem for someone you miss",
  "Design a landing page for an idea you keep postponing",
  "Make a short film about your morning coffee",
  "Explain something you love as if to a curious kid",
  "Draft the first page of the book you keep meaning to write",
  "Build a tiny game about your pet",
];
const ENCOURAGE = [
  "No wrong answers here.",
  "Rough ideas welcome — that's what the engine is for.",
  "Type it like you'd say it to a friend.",
  "One sentence is plenty to start.",
  "You bring the idea. It does the rest.",
];
function timeGreeting() {
  const h = new Date().getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
function dailySpark() {
  const day = Math.floor(Date.now() / 86400000);
  return SPARKS[day % SPARKS.length];
}
function dailyEncourage() {
  const day = Math.floor(Date.now() / 86400000);
  return ENCOURAGE[day % ENCOURAGE.length];
}
const DEFAULT_LIMITS = { maxTokensPerMessage: null, maxStepsPerExecution: null, maxVideoPerExecution: null, allowVideo: true, allowImage: true, costConfirmUsd: 0.25 }; // null = Auto (AI decides)

// Fallback only. Real routing is done by the AI (see api.routeIntent), which
// reads conversation context so follow-ups ("make the book", "add images too")
// and typos route correctly. This local check is used only if that call fails.
function isExecutionFallback(text) {
  const t = text.toLowerCase();
  const verbs = ["build", "create", "make", "design", "launch", "generate", "develop", "produce", "write", "draw", "illustrate", "film", "movie", "game", "app", "website", "book", "video", "song", "add image"];
  return verbs.some(v => t.includes(v));
}

export default function App() {
  const [name, setName] = useState("");
  const [entered, setEntered] = useState(false);
  const [model, setModel] = useState("auto");
  const [models, setModels] = useState([
    { id: "anthropic/claude-opus-4.8", name: "Claude Opus 4.8", context: 200000 },
    { id: "anthropic/claude-3.5-sonnet", name: "Claude 3.5 Sonnet", context: 200000 },
    { id: "openai/gpt-4o", name: "GPT-4o", context: 128000 },
    { id: "google/gemini-2.5-flash", name: "Gemini 2.5 Flash", context: 1000000 },
    { id: "deepseek/deepseek-chat", name: "DeepSeek Chat", context: 64000 },
  ]);
  const [modelsStale, setModelsStale] = useState(false);
  const [theme, setTheme] = useState("light");
  const [providers, setProviders] = useState([]);
  const [chats, setChats] = useState([]);          // {id,title,project,items:[],log:[]}
  const [activeId, setActiveId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [previewId, setPreviewId] = useState(null);
  const [error, setError] = useState(null);
  const [sideTab, setSideTab] = useState(null);    // null | "budget" | "log"
  const [limits, setLimits] = useState(DEFAULT_LIMITS);
  const [menuFor, setMenuFor] = useState(null);    // chat id with open ⋯ menu
  const [resumable, setResumable] = useState([]);  // interrupted runs
  const [muted, setMuted] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [polished, setPolished] = useState(null);   // { original, improved }
  const [pendingRun, setPendingRun] = useState(null); // { runId, plan, chatId } awaiting cost confirm
  const [undoChat, setUndoChat] = useState(null);   // recently deleted chat, 10s window
  const [modal, setModal] = useState(null);         // in-app prompt modal config
  const [toast, setToast] = useState(null);         // brief confirmation toast
  const [healthOk, setHealthOk] = useState(true);
  const [healthSlow, setHealthSlow] = useState(false);
  const [cost, setCost] = useState({ usd: 0, metered: false });
  const scrollRef = useRef(null);
  const abortRef = useRef(null);
  const [paused, setPaused] = useState(false);

  const active = chats.find(c => c.id === activeId) || null;
  const items = active?.items || [];

  // Persist the active chat to the server DB whenever it changes and we're idle.
  useEffect(() => {
    if (!entered || !active || busy) return;
    const t = setTimeout(() => api.saveChat(active), 400);
    return () => clearTimeout(t);
  }, [active, busy, entered]);

  // Recompute total cost from the active chat's log.
  useEffect(() => {
    if (!active?.log?.length) { setCost({ usd: 0, metered: false }); return; }
    const entries = active.log.filter(e => e.usage).map(e => ({ model: e.model, usage: e.usage }));
    if (entries.length) api.computeCost(entries).then(setCost);
  }, [active?.log]);

  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);
  useEffect(() => {
    if (!entered) return;
    const ping = async () => {
      const t0 = Date.now();
      try {
        const h = await api.health();
        const ms = Date.now() - t0;
        setProviders(h.providers || []);
        setHealthOk(!!h.ok);
        setHealthSlow(ms > 4000);
      } catch {
        setHealthOk(false); // reachability problem — never claim "needs key"
      }
    };
    ping();
    const iv = setInterval(ping, 60000);
    return () => clearInterval(iv);
  }, [entered]);
  useEffect(() => {
    if (!entered) return;
    api.getModels().then(r => {
      if (r.models && r.models.length) {
        setModels(prev => {
          const seen = new Set();
          const merged = [...r.models, ...prev].filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true; });
          return merged;
        });
      }
      setModelsStale(!!r.stale);
    }).catch(() => {});
    api.loadChats().then(cs => { if (cs.length) setChats(cs); });
    api.interruptedRuns().then(rs => { if (rs.length) setResumable(rs); });
  }, [entered]);
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, [items]);
  useEffect(() => {
    const h = () => setMenuFor(null);
    document.addEventListener("click", h);
    return () => document.removeEventListener("click", h);
  }, []);

  const orConfigured = providers.find(p => p.id?.startsWith("openrouter"))?.available;

  function enter() { if (name.trim()) setEntered(true); }
  function newChat() { if (busy) return; setActiveId(null); }

  function mutateChat(id, fn) {
    setChats(prev => prev.map(c => c.id === id ? fn(c) : c));
  }
  function pushItem(id, it) { mutateChat(id, c => ({ ...c, items: [...c.items, it] })); }
  function updateLastItem(id, fn) {
    mutateChat(id, c => {
      const items = [...c.items];
      items[items.length - 1] = fn(items[items.length - 1]);
      return { ...c, items };
    });
  }
  function logEvent(id, entry) { mutateChat(id, c => ({ ...c, log: [...c.log, entry] })); }

  function ensureChat(firstText) {
    if (activeId) return activeId;
    const id = "c" + Date.now();
    const title = firstText.slice(0, 44) + (firstText.length > 44 ? "…" : "");
    setChats(prev => [{ id, title, project: null, items: [], log: [] }, ...prev]);
    setActiveId(id);
    return id;
  }

  async function send(textArg) {
    const text = (textArg ?? draft).trim();
    if (!text) return;
    // If a response is mid-stream, block. But if it's PAUSED, allow sending a new
    // message: finalize the paused reply in place and start a fresh turn.
    if (busy && !paused) return;
    if (paused) {
      if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
      if (activeId) updateLastItem(activeId, it => (it && it.kind === "ai") ? { ...it, paused: false, status: null } : it);
      setPaused(false);
    }
    const id = ensureChat(text);
    pushItem(id, { kind: "user", text });
    setDraft("");
    setPolished(null);
    haptics.tap();
    setBusy(true);

    // Let the AI decide chat vs. build, using the conversation for context.
    const chat = chats.find(c => c.id === id);
    const history = (chat?.items || []).filter(i => i.kind === "user" || i.kind === "ai")
      .map(i => ({ role: i.kind === "user" ? "user" : "assistant", content: i.text })).slice(-6);
    const routed = await api.routeIntent(text, history);
    const wantsBuild = routed ? routed.intent === "execute" : isExecutionFallback(text);
    const goal = routed?.goal || text;

    if (wantsBuild) await runExecution(id, goal);
    else await runChat(id, text);
    setBusy(false);
  }

  async function runChat(id, text, resume = false) {
    const chat = chats.find(c => c.id === id);
    // COST GUARD: send only the recent window of the conversation. Resending an
    // entire long transcript every message is the biggest silent cost in chat
    // apps; the last 12 turns keep coherent context at a fraction of the price.
    const history = (chat?.items || []).filter(i => i.kind === "user" || i.kind === "ai")
      .map(i => ({ role: i.kind === "user" ? "user" : "assistant", content: i.text }))
      .slice(-12);
    if (resume) {
      // Continue from the partial text already on screen — a clean fresh request,
      // not a resurrected stream. This is what makes resume reliable.
      const partial = chat?.items?.[chat.items.length - 1]?.text || "";
      history.push({ role: "user", content: text });
      if (partial) { history.push({ role: "assistant", content: partial }); history.push({ role: "user", content: "Continue exactly where you left off. Do not repeat what you already wrote." }); }
      updateLastItem(id, it => ({ ...it, status: "Resuming…" }));
    } else {
      history.push({ role: "user", content: text });
      pushItem(id, { kind: "ai", text: "", status: "Thinking…" });
    }
    const ac = new AbortController();
    abortRef.current = ac;
    setPaused(false);
    const basePartial = resume ? (chat?.items?.[chat.items.length - 1]?.text || "") : "";
    await api.chat(history, model, limits, ev => {
      if (ev.type === "delta") updateLastItem(id, it => ({ ...it, text: basePartial + ev.text, status: "Responding…" }));
      else if (ev.type === "done") {
        updateLastItem(id, it => ({ ...it, text: basePartial + ev.text, status: null, model: ev.model, usage: ev.usage }));
        logEvent(id, { task: "chat reply", model: ev.model, usage: ev.usage, at: ev.at || new Date().toISOString() });
        abortRef.current = null;
        haptics.tap();
        // Smart title after the first exchange — judged from the precise local
        // history (not a possibly-stale chats snapshot), and never on resume.
        const priorAssistantTurns = history.filter(mm => mm.role === "assistant").length - (resume ? 1 : 0);
        if (!resume && priorAssistantTurns === 0) {
          api.smartTitle(text, ev.text).then(t => { if (t) { mutateChat(id, cc => ({ ...cc, title: t })); api.renameChatApi(id, t); } });
        }
      }
      else if (ev.type === "aborted") {
        // Keep whatever we have; mark as pausable-to-resume.
        updateLastItem(id, it => ({ ...it, status: null, paused: true }));
        setPaused(true);
      }
      else if (ev.type === "error") {
        if (!resume) mutateChat(id, c => ({ ...c, items: c.items.slice(0, -1) }));
        else updateLastItem(id, it => ({ ...it, status: null }));
        setError(ev.error);
        abortRef.current = null;
      }
    }, ac.signal);
  }

  function pauseResponse() {
    if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
  }
  async function resumeResponse() {
    if (!active) return;
    const lastUser = [...active.items].reverse().find(i => i.kind === "user");
    if (!lastUser) return;
    setBusy(true);
    updateLastItem(activeId, it => ({ ...it, paused: false }));
    await runChat(activeId, lastUser.text, true);
    setBusy(false);
    setPaused(false);
  }

  async function runExecution(id, goal) {
    // 1) Plan first so we can preview cost before spending on execution.
    pushItem(id, { kind: "exec", run: { phase: "planning", plan: null, steps: {}, qa: null, artifacts: [], error: null }, headline: "Planning & self-reviewing…", feed: [], working: true });
    const planRes = await api.planOnly(goal, model, id);
    if (planRes.error) {
      mutateChat(id, c => ({ ...c, items: c.items.slice(0, -1) }));
      setError(planRes.error);
      return;
    }
    const { runId, plan, planningUsage } = planRes;
    (planningUsage || []).forEach(u => logEvent(id, { task: u.task, model: u.model, usage: u.usage, at: u.at }));
    updateLastItem(id, it => ({ ...it, run: { ...it.run, plan }, feed: [...it.feed, { text: `Planned "${plan.title || "execution"}"`, detail: `${plan.steps?.length || 0} steps`, icon: "+" }] }));

    // 2) Cost preview: if the plan's estimate exceeds the user's threshold, ask first.
    const est = Number(plan.estimate_cost_usd || 0);
    const threshold = limits.costConfirmUsd;
    if (threshold != null && est > threshold) {
      updateLastItem(id, it => ({ ...it, working: false, headline: null }));
      setPendingRun({ runId, plan, chatId: id, goal, est });
      return; // waits for user confirm
    }
    await executeRun(id, goal, runId, plan);
  }

  async function executeRun(id, goal, runId, plan) {
    updateLastItem(id, it => ({ ...it, working: true, headline: "Executing plan…" }));
    const idsToLabels = {}; const idsToNarration = {};
    (plan?.steps || []).forEach(st => { idsToLabels[st.id] = st.label; idsToNarration[st.id] = st.narration || st.label; });
    const patch = fn => updateLastItem(id, it => ({ ...it, run: fn(it.run) }));
    const setStatus = st => updateLastItem(id, it => ({ ...it, headline: st, working: st != null }));
    const addFeed = (text, detail, icon) => updateLastItem(id, it => ({ ...it, feed: [...it.feed, { text, detail, icon }] }));

    let qaPassedFinal = false;
    await api.executePlan(runId, model, limits, id, ev => {
      switch (ev.type) {
        case "phase": {
          patch(r => ({ ...r, phase: ev.phase }));
          const labels = { running: "Executing plan…", revising: "Making it better — regenerating weak spots…", qa: "Checking it against what you asked for…" };
          if (labels[ev.phase]) { setStatus(labels[ev.phase]); addFeed(labels[ev.phase].replace("…", ""), null, "+"); }
          break;
        }
        case "plan": patch(r => ({ ...r, plan: ev.plan })); break;
        case "step": {
          patch(r => ({ ...r, steps: { ...r.steps, [ev.id]: { status: ev.status, artifactId: ev.artifactId, error: ev.error, reason: ev.reason, note: ev.note, meta: ev.meta } } }));
          const narr = idsToNarration[ev.id] || idsToLabels[ev.id] || ev.id;
          if (ev.status === "running") {
            setStatus(ev.note ? `${narr} — ${ev.note}` : narr);
            if (!ev.note) addFeed(narr, null, ">");
          }
          if (ev.status === "done") {
            sounds.tick(muted);
            addFeed(`Done: ${idsToLabels[ev.id] || ev.id}`, ev.meta?.model ? `${ev.meta.model.split("/").pop()}${ev.meta?.usage?.total_tokens != null ? ` · ${ev.meta.usage.total_tokens} tok` : ""}${ev.meta?.cost?.usd ? ` · ~$${ev.meta.cost.usd.toFixed(4)}` : ""}` : null, "*");
            if (ev.meta) logEvent(id, { task: `step ${ev.id}`, model: ev.meta.model, usage: ev.meta.usage, cost: ev.meta.cost, at: ev.meta.finishedAt });
          }
          if (ev.status === "blocked") addFeed(`Skipped: ${idsToLabels[ev.id] || ev.id}`, ev.reason, "-");
          if (ev.status === "error") addFeed(`Problem in ${idsToLabels[ev.id] || ev.id}`, ev.error?.kind, "!");
          break;
        }
        case "stepText": patch(r => ({ ...r, streamingText: { id: ev.id, text: ev.text } })); break;
        case "note": logEvent(id, { task: "budget", note: ev.note, at: new Date().toISOString() }); break;
        case "artifacts": patch(r => ({ ...r, artifacts: ev.artifacts, runId })); break;
        case "qa": {
          patch(r => ({ ...r, qa: ev.qa }));
          qaPassedFinal = !!ev.qa?.passed;
          addFeed(ev.qa?.passed ? `Quality check passed (${ev.qa.score}/100)` : `Quality check flagged gaps (${ev.qa?.score ?? "?"}/100)`, null, ev.qa?.passed ? "*" : "!");
          if (ev.qa?._usage) logEvent(id, ev.qa._usage);
          break;
        }
        case "error": patch(r => ({ ...r, error: ev.error, phase: "stopped" })); setStatus(null); setError(ev.error); break;
        case "done": {
          setStatus(null);
          if (qaPassedFinal) { burstConfetti(); sounds.chime(muted); haptics.success(); }
          else sounds.soft(muted);
          // Suggested next steps
          api.suggestNext(goal, plan?.title || "").then(sug => {
            if (sug.length) updateLastItem(id, it => ({ ...it, suggestions: sug }));
          });
          break;
        }
        default: break;
      }
    });
    // Persist run id on the exec item for edit-and-rerun
    updateLastItem(id, it => ({ ...it, run: { ...it.run, runId } }));
  }

  function confirmPendingRun() {
    const p = pendingRun; setPendingRun(null);
    if (p) { setBusy(true); executeRun(p.chatId, p.goal, p.runId, p.plan).finally(() => setBusy(false)); }
  }
  function cancelPendingRun() {
    const p = pendingRun; setPendingRun(null);
    if (p) updateLastItem(p.chatId, it => ({ ...it, headline: null, working: false, feed: [...it.feed, { text: "Cancelled before running — nothing was spent on execution", icon: "-" }] }));
  }

  async function rerunOneStep(chatIdArg, runId, stepId, instruction) {
    setBusy(true);
    const patch = fn => updateLastItem(chatIdArg, it => ({ ...it, run: fn(it.run) }));
    await api.rerunStep(runId, stepId, instruction, limits, ev => {
      if (ev.type === "step") {
        patch(r => {
          const prev = r.steps[ev.id] || {};
          const versions = prev.versions || (prev.artifactId ? [prev.artifactId] : []);
          const next = { ...prev, status: ev.status, note: ev.note, meta: ev.meta ?? prev.meta };
          if (ev.status === "done" && ev.artifactId) {
            next.artifactId = ev.artifactId;
            next.versions = [...versions, ev.artifactId];
          }
          return { ...r, steps: { ...r.steps, [ev.id]: next } };
        });
        if (ev.status === "done") { sounds.tick(muted); if (ev.meta) logEvent(chatIdArg, { task: `rerun ${ev.id}`, model: ev.meta.model, usage: ev.meta.usage, cost: ev.meta.cost, at: ev.meta.finishedAt }); }
      }
      if (ev.type === "artifacts") patch(r => ({ ...r, artifacts: ev.artifacts }));
      if (ev.type === "error") setError(ev.error);
    });
    setBusy(false);
  }

  // ---- chat menu actions ----
  function showToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(t => (t === msg ? null : t)), 2600);
  }

  function renameChat(id) {
    const c = chats.find(x => x.id === id);
    setMenuFor(null);
    setModal({
      title: "Rename chat",
      label: "Chat name",
      defaultValue: c?.title || "",
      submitText: "Rename",
      onSubmit: (t) => {
        const v = (t || "").trim();
        if (v) { mutateChat(id, cc => ({ ...cc, title: v })); api.renameChatApi(id, v); showToast("Chat renamed"); }
        setModal(null);
      },
    });
  }
  function assignProject(id) {
    const cur = chats.find(x => x.id === id)?.project || "";
    setMenuFor(null);
    setModal({
      title: "Add to project",
      message: "Group this chat under a project. Leave blank to remove it from its project.",
      label: "Project name",
      defaultValue: cur,
      placeholder: "e.g. Rainy Morning Book",
      submitText: "Save",
      onSubmit: (p) => {
        const proj = (p || "").trim() ? p.trim() : null;
        mutateChat(id, c => ({ ...c, project: proj }));
        api.projectChatApi(id, proj);
        showToast(proj ? `Added to "${proj}"` : "Removed from project");
        setModal(null);
      },
    });
  }
  function deleteChat(id) {
    const c = chats.find(x => x.id === id);
    setChats(prev => prev.filter(x => x.id !== id));
    if (activeId === id) setActiveId(null);
    setMenuFor(null);
    // 10-second undo window before it's truly gone
    if (undoChat?.timer) clearTimeout(undoChat.timer);
    const timer = setTimeout(() => { api.deleteChatApi(id); setUndoChat(null); }, 10000);
    setUndoChat({ chat: c, timer });
  }
  function undoDelete() {
    if (!undoChat) return;
    clearTimeout(undoChat.timer);
    setChats(prev => [undoChat.chat, ...prev]);
    setUndoChat(null);
  }
  function viewLog(id) { setActiveId(id); setSideTab("log"); setMenuFor(null); }

  // ---- render ----
  if (!entered) {
    return (
      <div className="scrim">
        <div className="modal">
          <h3>Welcome to the <span className="em">Engine</span></h3>
          <p>What should we call you?</p>
          <input autoFocus value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === "Enter" && enter()} placeholder="Your name" maxLength={40} />
          <div className="row"><button className="btn primary" style={{ flex: 1 }} disabled={!name.trim()} onClick={enter}>Continue</button></div>
        </div>
      </div>
    );
  }

  const grouped = {};
  for (const c of chats) {
    const k = c.project || "";
    (grouped[k] = grouped[k] || []).push(c);
  }

  return (
    <div className={`app ${previewId || sideTab ? "with-preview" : ""}`}>
      <aside className="sidebar">
        <div className="brand">Engine<span className="dot">.</span></div>
        <button className="newchat" onClick={newChat}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg> New chat
        </button>
        <button className="newchat" onClick={() => setSideTab(t => t === "budget" ? null : "budget")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 8v8m-4-4h8"/><circle cx="12" cy="12" r="9"/></svg> Budget & safety
        </button>

        <div className="side-label">Recents</div>
        <div className="recents">
          {chats.length === 0 && <div className="empty-recents">No conversations yet.</div>}
          {Object.entries(grouped).map(([proj, list]) => (
            <div key={proj || "_none"}>
              {proj && <div className="proj-label">{proj}</div>}
              {list.map(c => (
                <div key={c.id} className={`recent ${c.id === activeId ? "active" : ""}`} onClick={() => { if (!busy) setActiveId(c.id); }}>
                  <span className="t">{c.title}</span>
                  <button className="dots" aria-label="Chat options" onClick={e => { e.stopPropagation(); setMenuFor(menuFor === c.id ? null : c.id); }}>⋯</button>
                  {menuFor === c.id && (
                    <div className="chat-menu" onClick={e => e.stopPropagation()}>
                      <button onClick={() => renameChat(c.id)}>Rename</button>
                      <button onClick={() => assignProject(c.id)}>Add to project…</button>
                      <button onClick={() => viewLog(c.id)}>View activity log</button>
                      <a className="menu-link" href={api.exportChatUrl(c.id)} download onClick={() => setMenuFor(null)}>Export everything</a>
                      <button className="danger" onClick={() => deleteChat(c.id)}>Delete</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="side-foot">
          <div className="avatar">{name[0]?.toUpperCase()}</div>
          <div className="who"><b>{name}</b><small className={orConfigured && healthOk ? "live" : ""}>{!healthOk ? "Engine unreachable" : healthSlow ? "Provider is being slow right now" : orConfigured ? (cost.usd > 0 ? `~$${cost.usd.toFixed(4)} this chat` : "Connected") : "OpenRouter not set"}</small></div>
          <button className="foot-btn" title={muted ? "Unmute sounds" : "Mute sounds"} onClick={() => setMuted(m => !m)}>
            {muted
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14"/></svg>}
          </button>
          <button className="foot-btn" title="Toggle theme" onClick={() => {
            document.documentElement.classList.add("theme-sweep");
            setTimeout(() => setTheme(t => t === "dark" ? "light" : "dark"), 120);
            setTimeout(() => document.documentElement.classList.remove("theme-sweep"), 700);
          }}>
            {theme === "dark"
              ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/></svg>
              : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>}
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">{active?.title || "New conversation"}</div>
        {resumable.length > 0 && (
          <div className="resume-banner">
            <span>An earlier run was interrupted{resumable[0].goal ? `: "${resumable[0].goal.slice(0,60)}"` : ""}. It stopped mid-way.</span>
            <span className="resume-actions">
              <button onClick={() => { const g = resumable[0].goal; setResumable(r => r.slice(1)); if (g) { setActiveId(resumable[0].chat_id); setDraft(g); } }}>Re-run it</button>
              <button className="ghost" onClick={() => setResumable(r => r.slice(1))}>Dismiss</button>
            </span>
          </div>
        )}
        <div className="scroll" ref={scrollRef}>
          <div className="thread">
            {items.length === 0 && chats.length === 0 && (
              <div className="hero">
                <h1>{timeGreeting()}, {name}. Let's make your <span className="em">first thing</span>.</h1>
                <p>This takes about thirty seconds, and it can't go wrong. Pick one below — the engine will plan it, build it, and check its own work while you watch.</p>
                <div className="firstwin">
                  <button className="firstwin-card" onClick={() => send("Write a short, warm poem about a rainy morning")}>A tiny poem<small>about a rainy morning</small></button>
                  <button className="firstwin-card" onClick={() => send("Write a one-paragraph story about a lighthouse keeper who finds a message in a bottle")}>A tiny story<small>a lighthouse and a bottle</small></button>
                  <button className="firstwin-card" onClick={() => send("Explain how rainbows work in three friendly sentences")}>A tiny explainer<small>how rainbows work</small></button>
                </div>
                <div className="gate">{dailyEncourage()} Or just type anything below.</div>
              </div>
            )}
            {items.length === 0 && chats.length > 0 && (
              <div className="hero">
                <h1>{timeGreeting()}, {name}. What should we <span className="em">make</span>?</h1>
                <p>{dailyEncourage()}</p>
                <div className="spark">Today's spark: <button className="spark-btn" onClick={() => { setDraft(dailySpark()); }}>{dailySpark()}</button></div>
                <div className="gate">{!healthOk ? "Can't reach the engine server right now — this is a connection issue, not a key or credit problem. Check CORS_ORIGIN on Render matches this site's exact address." : orConfigured ? "Ready when you are." : "Almost ready — the server still needs its OpenRouter key added before it can run real work."}</div>
                <div className="chips">{CHIPS.map(c => <button key={c} className="chip" onClick={() => send(c)}>{c}</button>)}</div>
              </div>
            )}
            {items.map((it, i) => {
              if (it.kind === "user") return <Msg key={i} role="user" badge={name[0]?.toUpperCase()}>{it.text}</Msg>;
              if (it.kind === "ai") return (
                <div className="msg ai" key={i}>
                  <div className="badge">E</div>
                  <div className="body">
                    {it.status && !it.text && <Working headline={it.status} />}
                    {it.text ? formatText(it.text) : (!it.status && <span className="cursor" />)}
                    {it.paused && (
                      <button className="resume-btn" onClick={resumeResponse} disabled={busy}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Continue response
                      </button>
                    )}
                    {it.model && <div className="attribution">via {it.model}{it.usage?.total_tokens != null ? ` · ${it.usage.total_tokens} tokens` : ""}</div>}
                  </div>
                </div>
              );
              if (it.kind === "exec") return (
                <div className="msg ai" key={i}>
                  <div className="badge">E</div>
                  <div className="body">
                    <Working headline={it.headline} feed={it.feed} done={!it.working} />
                    <ExecPanel run={it.run} onOpenArtifact={setPreviewId}
                      onRerunStep={(stepId, stepLabel) => {
                        if (!it.run.runId) return;
                        const rid = it.run.runId, cid = activeId;
                        setModal({
                          title: "Redo this step",
                          message: `Regenerate "${stepLabel}". Tell it what to change, or leave blank to simply try again.`,
                          label: "What should change? (optional)",
                          defaultValue: "",
                          placeholder: "e.g. make it warmer and shorter",
                          submitText: "Regenerate",
                          onSubmit: (ins) => { setModal(null); rerunOneStep(cid, rid, stepId, (ins || "").trim()); },
                        });
                      }} />
                    {it.run?.qa && !it.working && (
                      <button className="mkproject" onClick={() => setModal({
                        title: "Make this a project",
                        message: "This groups the chat and everything it produced under a project name in your sidebar.",
                        label: "Project name",
                        defaultValue: it.run.plan?.title || "",
                        placeholder: "Name this project",
                        submitText: "Create project",
                        onSubmit: (p) => {
                          const v = (p || "").trim();
                          if (!v) { setModal(null); return; }
                          const cid = activeId;
                          mutateChat(cid, c => ({ ...c, project: v }));
                          api.projectChatApi(cid, v);
                          // persist immediately so it survives a refresh
                          const updated = chats.find(c => c.id === cid);
                          if (updated) api.saveChat({ ...updated, project: v });
                          showToast(`Project "${v}" created`);
                          setModal(null);
                        },
                      })}>Make this a project</button>
                    )}
                    {it.suggestions?.length > 0 && (
                      <div className="next-steps">
                        {it.suggestions.map((sg, k) => <button key={k} className="chip" onClick={() => send(sg)}>{sg}</button>)}
                      </div>
                    )}
                  </div>
                </div>
              );
              return null;
            })}
          </div>
        </div>

        <div className="composer-wrap">
          <div className="composer">
            <textarea rows={1} value={draft} placeholder="Describe what you want. The engine works out the rest…"
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!(busy && !paused)) send(); } }} />
            <div className="cbar">
              <ModelPicker model={model} setModel={setModel} models={models} stale={modelsStale} />
              <button className="polish-btn" disabled={!draft.trim() || polishing || busy} title="Improve my ask"
                onClick={async () => {
                  setPolishing(true);
                  const orig = draft;
                  const r = await api.polishPrompt(orig).catch(() => null);
                  setPolishing(false);
                  if (r?.improved) { setPolished({ original: orig, improved: r.improved }); setDraft(r.improved); }
                  else if (r?.error) setError(r.error);
                }}>
                {polishing ? "Improving…" : "Improve my ask"}
              </button>
              {busy && !paused && abortRef.current ? (
                <button className="send stop" onClick={pauseResponse} aria-label="Stop">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
                </button>
              ) : (
                <button className="send" disabled={!draft.trim() || (busy && !paused)} onClick={() => send()} aria-label="Send">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
                </button>
              )}
            </div>
          </div>
          {polished && (
            <div className="polish-note">
              <b>Improved.</b> Your original: <span className="polish-orig">{polished.original.slice(0, 140)}</span>
              <button onClick={() => { setDraft(polished.original); setPolished(null); }}>Use original instead</button>
            </div>
          )}
          <div className="disclaim">The engine routes across live OpenRouter models and can make mistakes. Check important results.</div>
        </div>
      </main>

      {previewId && !sideTab && <Preview artifactId={previewId} onClose={() => setPreviewId(null)} />}
      {sideTab === "budget" && <aside className="preview"><BudgetPanel limits={limits} setLimits={setLimits} onClose={() => setSideTab(null)} /></aside>}
      {sideTab === "log" && <aside className="preview"><ChatLog chat={active} onClose={() => setSideTab(null)} /></aside>}
      {pendingRun && (
        <div className="scrim">
          <div className="modal">
            <h3>Quick cost check</h3>
            <p>This plan ("{pendingRun.plan?.title}") is estimated at about <b>${Number(pendingRun.est).toFixed(2)}</b>, which is above your ${Number(limits.costConfirmUsd).toFixed(2)} check-with-me threshold. Run it?</p>
            <div className="row">
              <button className="btn primary" style={{ flex: 1 }} onClick={confirmPendingRun}>Run it</button>
              <button className="btn" onClick={cancelPendingRun}>Not now</button>
            </div>
            <div className="note">Estimates come from the plan, not a guarantee. You can change the threshold in Budget & safety.</div>
          </div>
        </div>
      )}
      <PromptModal
        open={!!modal}
        title={modal?.title}
        message={modal?.message}
        label={modal?.label}
        defaultValue={modal?.defaultValue || ""}
        placeholder={modal?.placeholder || ""}
        submitText={modal?.submitText || "Save"}
        onSubmit={(v) => modal?.onSubmit?.(v)}
        onCancel={() => setModal(null)}
      />
      {toast && <div className="mini-toast">{toast}</div>}
      {undoChat && (
        <div className="undo-toast">
          <span>Chat deleted.</span>
          <button onClick={undoDelete}>Undo</button>
        </div>
      )}
      <ErrorModal error={error} onClose={() => setError(null)} onOpenKeys={() => setError(null)} />
    </div>
  );
}

function Msg({ role, badge, children }) {
  return (
    <div className={`msg ${role}`}>
      <div className="badge">{badge}</div>
      <div className="body">{typeof children === "string" ? formatText(children) : children}</div>
    </div>
  );
}
function formatText(t) {
  return t.split("\n\n").map((para, i) => (
    <p key={i} dangerouslySetInnerHTML={{ __html: para
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br/>") }} />
  ));
}
