import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  ChartNoAxesColumnIncreasing,
  CheckCircle2,
  Clock,
  Code2,
  Compass,
  Download,
  FileCode2,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  LockKeyhole,
  Maximize2,
  Minimize2,
  Minus,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  SquareCode,
  Sprout,
  Terminal,
  Trash2,
  Users,
  UsersRound,
  WrapText,
} from "lucide-react";
import { getMission } from "../../../shared/missions.mjs";
import { createRunner } from "../python/runner.js";
import PlainEditor from "../editor/PlainEditor.jsx";
import { useApp } from "../App.jsx";
import { FILES, joinRoom, connectPrivateRoom } from "../services/rooms.js";
import { useAI, aiPreference, restoreAI, stopAI } from "../ai/ai.js";
import { readProgress, saveProgress } from "../services/progress.js";
import { evaluateTask } from "../ai/learning.js";
import {
  Avatar,
  Brand,
  Button,
  Alert,
  Modal,
  IconButton,
  ThemeToggle,
  StatusDot,
  download,
} from "../components/ui.jsx";
import Tooltip from "../components/Tooltip.jsx";
import { TutorPanel } from "../components/TutorPanel.jsx";
import { LearningDialog, ReportDialog } from "../components/LearningDialog.jsx";
import { MissionDialog, IndividualDialog } from "../components/MissionDialog.jsx";
import { AccountDialog } from "../components/AccountDialog.jsx";
import { useTheme } from "../services/theme-state.js";

const CodeEditor = lazy(() => import("../editor/CodeEditor.jsx"));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
function stored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function RoomPage({ learning = false }) {
  const { roomId } = useParams();
  return <Workspace key={roomId} roomId={roomId} learning={learning} />;
}

function Workspace({ roomId, learning }) {
  const { data, refresh } = useApp(),
    navigate = useNavigate(),
    location = useLocation(),
    ai = useAI(),
    [theme] = useTheme();
  const [room, setRoom] = useState(),
    [connection, setConnection] = useState("Connecting…"),
    [saved, setSaved] = useState("Synchronizing…"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [plain, setPlain] = useState(() =>
      stored("cn-editor-plain", matchMedia("(max-width:700px)").matches),
    ),
    [modal, setModal] = useState(""),
    [invite, setInvite] = useState(""),
    [remove, setRemove] = useState(null);
  const [explorerOpen, setExplorerOpen] = useState(() => stored("cn-explorer-open", innerWidth >= 1200)),
    [inspectorOpen, setInspectorOpen] = useState(() => stored("cn-inspector-open", false)),
    [inspectorTab, setInspectorTab] = useState(learning ? "task" : "tutor");
  const [consoleOpen, setConsoleOpen] = useState(() => stored("cn-console-open", true)),
    [consoleHeight, setConsoleHeight] = useState(() => stored("cn-console-height", 210)),
    [sidebarWidth, setSidebarWidth] = useState(() => stored("cn-sidebar-width", 228)),
    [inspectorWidth, setInspectorWidth] = useState(() => stored("cn-inspector-width", 320));
  const [fontSize, setFontSize] = useState(() => stored("cn-editor-font", 15)),
    [wordWrap, setWordWrap] = useState(() => stored("cn-editor-wrap", true)),
    [minimap, setMinimap] = useState(() => stored("cn-editor-minimap", false)),
    [zenMode, setZenMode] = useState(false);
  const [output, setOutput] = useState([]),
    [runtime, setRuntime] = useState("idle"),
    [task, setTask] = useState(null),
    [submission, setSubmission] = useState(null),
    [report, setReport] = useState(null),
    [missionId, setMissionId] = useState(null),
    [clock, setClock] = useState(Date.now()),
    [reviewing, setReviewing] = useState(false),
    [reviewStatus, setReviewStatus] = useState(""),
    [reviewStarted, setReviewStarted] = useState(0),
    [quickHint, setQuickHint] = useState(0);
  const collab = useRef(),
    runner = useRef(),
    reviewAbort = useRef(),
    focusSnapshot = useRef();
  const mission = getMission(missionId),
    owner = room?.members.find((member) => member.id === data.user.id)?.role === "owner",
    frozen = task?.status === "submitted",
    editorLocked = learning && frozen;
  const onlineCount = room?.members.filter((member) => member.online).length || 0;

  useEffect(() => {
    Object.entries({
      "cn-explorer-open": explorerOpen,
      "cn-inspector-open": inspectorOpen,
      "cn-console-open": consoleOpen,
      "cn-console-height": consoleHeight,
      "cn-sidebar-width": sidebarWidth,
      "cn-inspector-width": inspectorWidth,
      "cn-editor-font": fontSize,
      "cn-editor-wrap": wordWrap,
      "cn-editor-minimap": minimap,
      "cn-editor-plain": plain,
    }).forEach(([key, value]) => {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    });
  }, [
    explorerOpen,
    inspectorOpen,
    consoleOpen,
    consoleHeight,
    sidebarWidth,
    inspectorWidth,
    fontSize,
    wordWrap,
    minimap,
    plain,
  ]);
  useEffect(() => {
    runner.current = createRunner((event) => {
      if (event.type === "loading") setRuntime("loading");
      if (event.type === "ready") setRuntime("running");
      if (event.type === "output") setOutput((lines) => [...lines, event]);
      if (event.type === "error") {
        setOutput((lines) => [...lines, { kind: "err", text: event.text }]);
        setRuntime("idle");
      }
      if (["done", "stopped"].includes(event.type)) setRuntime("idle");
    });
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      runner.current.stop();
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    let active = true,
      client;
    (async () => {
      try {
        const joined = await joinRoom(roomId, data.user, location.hash.slice(1));
        if (!active) return;
        if (!aiPreference() && !sessionStorage.getItem("cn-ai-choice:" + roomId)) {
          navigate(`/room/${roomId}/setup${learning ? "?next=learn" : ""}${location.hash}`, {
            replace: true,
          });
          return;
        }
        client = connectPrivateRoom(
          roomId,
          data.user,
          (event) => {
            if (!active) return;
            if (event.type === "connection") setConnection(event.state);
            if (event.type === "save-state") setSaved(event.state);
            if (event.type === "sync") setRoom({ ...event.state, docs: event.docs });
            if (event.type === "presence")
              setRoom((current) => (current ? { ...current, members: event.members } : current));
            if (event.type === "task") {
              setTask(event.task);
              setSubmission(event.submission);
              setReport(event.report);
            }
            if (event.type === "error") setError(event.error);
          },
          joined,
        );
        collab.current = client;
        await client.ready;
        await refresh();
      } catch (error) {
        if (active) setError(error.message);
      }
    })();
    return () => {
      active = false;
      client?.close();
    };
  }, [roomId, data.user.id]);
  useEffect(() => {
    restoreAI();
  }, []);
  useEffect(() => {
    const compact = matchMedia("(max-width:1120px)"),
      closePanels = () => {
        if (compact.matches) {
          setExplorerOpen(false);
          setInspectorOpen(false);
        }
      };
    closePanels();
    compact.addEventListener("change", closePanels);
    return () => compact.removeEventListener("change", closePanels);
  }, []);
  useEffect(() => setQuickHint(0), [missionId]);
  useEffect(() => {
    const shortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        run(false);
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  useEffect(() => {
    if (
      !learning ||
      aiPreference() === "enabled" ||
      ["ready", "thinking", "checking", "downloading", "loading"].includes(ai.status)
    )
      return;
    navigate(`/room/${roomId}/setup?next=learn${location.hash}`, { replace: true });
  }, [learning, ai.status]);
  useEffect(() => {
    if (learning) runner.current?.warmup?.();
  }, [learning]);
  useEffect(() => {
    if (!room?.docs) return;
    const lesson = room.docs[0].getMap("lesson"),
      pending = sessionStorage.getItem("cn-mission:" + roomId);
    if (pending && !lesson.get("missionId")) {
      lesson.set("missionId", pending);
      sessionStorage.removeItem("cn-mission:" + roomId);
    }
    const update = () => setMissionId(lesson.get("missionId") || null);
    lesson.observe(update);
    update();
    return () => lesson.unobserve(update);
  }, [room?.docs]);

  function replaceMain(code, lessonId = null) {
    const doc = collab.current.docs[0],
      text = doc.getText("code");
    doc.transact(() => {
      text.delete(0, text.length);
      text.insert(0, code);
      doc.getMap("lesson").set("missionId", lessonId);
    });
  }
  async function safely(work) {
    setError("");
    try {
      return await work();
    } catch (error) {
      setError(error.message);
      return null;
    }
  }
  async function run(testing = false) {
    if (!collab.current || runtime !== "idle") return;
    setError("");
    setOutput([]);
    setNotice("");
    await safely(async () => {
      const files = collab.current.getFiles(),
        result = await runner.current.run(
          files,
          testing ? mission?.tests || task?.tests || [] : [],
          "main.py",
        );
      if (result.type === "done") {
        setOutput((lines) => [
          ...lines,
          { kind: "success", text: `Finished in ${result.ms} ms.` },
          ...(result.checks || []).map((check, index) => ({
            kind: check.passed ? "success" : "err",
            text: `Check ${index + 1}: ${check.passed ? "passed" : `expected ${check.expected}; got ${check.actual}`}`,
          })),
        ]);
        if (testing && mission) {
          const values = await readProgress(data.user, data.progress),
            previous = values[mission.id],
            passed = result.checks.length > 0 && result.checks.every((check) => check.passed);
          await saveProgress(data.user, mission.id, {
            ...previous,
            teamPassed: !!(previous.teamPassed || passed),
            attempts: (previous.attempts || 0) + 1,
          });
          await refresh();
          setNotice(
            passed
              ? "Your shared fix passes. Each learner can try the individual check."
              : "Some checks need attention. Compare expected and actual results.",
          );
        }
      }
    });
  }
  async function waitSaved() {
    for (let index = 0; index < 50; index++) {
      if (collab.current.saved()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error("Wait for the room to reconnect and all changes to save.");
  }
  function applyTaskState(res) {
    if (res && Object.hasOwn(res, "task")) {
      setTask(res.task);
      setSubmission(res.submission ?? null);
      setReport(res.report ?? null);
    }
  }
  async function prepare(next) {
    replaceMain(next.starter);
    applyTaskState(
      await collab.current.task("prepare", {
        task: next,
        minutes: next.minutes,
        update: collab.current.snapshot(),
      }),
    );
    setModal("");
    setNotice("Your challenge is prepared. The host can start the timer when everyone is ready.");
  }
  async function submitTask() {
    if (Object.values(collab.current.getFiles()).reduce((total, code) => total + code.length, 0) > 6000)
      throw Error("For local AI evaluation, shorten your file to 6,000 characters before submitting.");
    await waitSaved();
    applyTaskState(await collab.current.task("submit"));
    setNotice("The exact saved file is frozen. Evaluate the submission to create your report.");
  }
  async function evaluate() {
    if (!submission || !task) return;
    setReviewing(true);
    setReviewStarted(Date.now());
    setReviewStatus("AI tutor started reading the frozen code…");
    reviewAbort.current = new AbortController();
    await safely(async () => {
      const files = await collab.current.frozenFiles(submission),
        value = await evaluateTask(
          task,
          files,
          runner.current,
          (msg) => {
            setReviewStatus(msg);
            setNotice(msg);
          },
          reviewAbort.current.signal,
        );
      applyTaskState(await collab.current.task("report", { report: value, submissionId: submission.id }));
      setModal("report");
    });
    setReviewing(false);
    setReviewStatus("");
  }
  const seconds = task?.deadline ? Math.max(0, Math.ceil((task.deadline - clock) / 1000)) : 0;
  const timerText =
    task?.status === "running"
      ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
      : task?.status === "draft"
        ? `${task.minutes} min`
        : "";
  const connectionState =
    connection === "Connected" ? "online" : /Offline|ended/i.test(connection) ? "offline" : "connecting";
  const saveState = saved === "Saved" ? "online" : saved === "Saving…" ? "busy" : "idle";

  function openInspector(tab) {
    setInspectorTab(tab);
    setInspectorOpen(true);
    if (innerWidth <= 1120) setExplorerOpen(false);
  }
  function toggleExplorer() {
    setExplorerOpen((value) => !value);
    if (innerWidth <= 1120) setInspectorOpen(false);
  }
  function toggleInspector() {
    setInspectorOpen((value) => !value);
    if (innerWidth <= 1120) setExplorerOpen(false);
  }
  function toggleFocus() {
    if (!zenMode) {
      focusSnapshot.current = { explorerOpen, inspectorOpen, consoleOpen };
      setZenMode(true);
      setExplorerOpen(false);
      setInspectorOpen(false);
      setConsoleOpen(false);
    } else {
      setZenMode(false);
      if (focusSnapshot.current) {
        setExplorerOpen(focusSnapshot.current.explorerOpen);
        setInspectorOpen(focusSnapshot.current.inspectorOpen);
        setConsoleOpen(focusSnapshot.current.consoleOpen);
      }
    }
  }
  function resetLayout() {
    setZenMode(false);
    setExplorerOpen(innerWidth >= 1200);
    setInspectorOpen(false);
    setConsoleOpen(true);
    setConsoleHeight(210);
    setSidebarWidth(228);
    setInspectorWidth(320);
    setFontSize(15);
    setWordWrap(true);
    setMinimap(false);
  }
  function resizeSidebar(event) {
    if (event.buttons) setSidebarWidth(clamp(event.clientX - 56, 190, 310));
  }
  function resizeInspector(event) {
    if (event.buttons) setInspectorWidth(clamp(innerWidth - event.clientX, 280, 390));
  }
  function resizeConsole(event) {
    if (event.buttons)
      setConsoleHeight(clamp(innerHeight - event.clientY, 120, Math.round(innerHeight * 0.48)));
  }
  function separatorKeys(event, setter, value, min, max, step) {
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      setter(clamp(value - step, min, max));
    }
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      setter(clamp(value + step, min, max));
    }
  }

  if (!room)
    return (
      <>
        <header className="cn-page-header">
          <Brand />
          <Link className="cn-muted-link" to="/rooms">
            <ArrowLeft size={14} />
            Back to rooms
          </Link>
        </header>
        <main className="cn-page cn-room-loading">
          <span className="cn-loading-orbit">
            <i />
            <i />
            <i />
          </span>
          <h1>Opening your room.</h1>
          <p role="status">Verifying access and loading your workspace…</p>
          <Alert>{error}</Alert>
        </main>
      </>
    );

  return (
    <div
      className={`cn-dashboard ${explorerOpen ? "explorer-open" : ""} ${inspectorOpen ? "inspector-open" : ""} ${zenMode ? "zen-mode" : ""}`}
      style={{ "--cn-sidebar-width": `${sidebarWidth}px`, "--cn-inspector-width": `${inspectorWidth}px` }}
    >
      <header className="cn-topbar">
        <Brand />
        <IconButton
          className="cn-explorer-toggle"
          aria-label={explorerOpen ? "Collapse explorer" : "Open explorer"}
          title={explorerOpen ? "Collapse explorer" : "Open explorer"}
          onClick={toggleExplorer}
        >
          {explorerOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        </IconButton>
        <div className="cn-room-name">
          <div>
            <span>Rooms</span>
            <i>/</i>
            <strong>{room.title}</strong>
          </div>
          <small>
            <LockKeyhole size={11} />
            Private room · {learning ? "Learning mode" : "Practice mode"}
          </small>
        </div>
        <div className="cn-topbar-presence">
          <div className="cn-team-avatars" aria-label={`${room.members.length} room members`}>
            {room.members.map((member, index) => (
              <Avatar
                key={member.id}
                name={member.name}
                index={index}
                color={member.color}
                online={member.online}
              />
            ))}
          </div>
          <span className="cn-presence-label">{onlineCount} online</span>
        </div>
        <Button className="cn-team-button" onClick={() => setModal("team")}>
          <Users size={15} />
          <span>Team {room.members.length}/3</span>
        </Button>
        {learning ? (
          <Button
            className="cn-mode-button"
            aria-label="Practice mode"
            title="Return to Practice Mode"
            onClick={() => navigate("/room/" + roomId)}
          >
            <ArrowLeft size={15} />
            <span>Practice</span>
          </Button>
        ) : (
          <Button
            primary
            className="cn-learning-button"
            aria-label="Start Learning Mode"
            title="Start Learning Mode"
            onClick={() => navigate("/room/" + roomId + "/learn")}
          >
            <GraduationCap size={17} />
            <span>Start Learning Mode</span>
          </Button>
        )}
        <ThemeToggle compact />
      </header>
      {error && (
        <div className="cn-room-alert">
          <Alert>{error}</Alert>
          <IconButton aria-label="Dismiss error" tooltip="Dismiss error" onClick={() => setError("")}>
            ×
          </IconButton>
        </div>
      )}
      {(explorerOpen || inspectorOpen) && (
        <button
          className="cn-panel-scrim"
          aria-label="Close side panel"
          onClick={() => {
            setExplorerOpen(false);
            setInspectorOpen(false);
          }}
        />
      )}
      <div className="cn-dashboard-body">
        <nav className="cn-activity" aria-label="Workspace navigation">
          <Tooltip content="Code workspace" placement="right">
            <button
              className={!inspectorOpen ? "active" : ""}
              aria-label="Code workspace"
              onClick={toggleExplorer}
            >
              <SquareCode size={18} />
            </button>
          </Tooltip>
          <Tooltip content="AI tutor" placement="right">
            <button
              className={inspectorOpen && inspectorTab === "tutor" ? "active" : ""}
              aria-label="AI tutor"
              onClick={() => openInspector("tutor")}
            >
              <Bot size={18} />
            </button>
          </Tooltip>
          <Tooltip content="Beginner missions" placement="right">
            <button aria-label="Beginner missions" onClick={() => setModal("missions")}>
              <Compass size={18} />
            </button>
          </Tooltip>
          <Tooltip content="Current task" placement="right">
            <button
              className={inspectorOpen && inspectorTab === "task" ? "active" : ""}
              aria-label="Current task"
              onClick={() => openInspector("task")}
            >
              <BookOpen size={18} />
            </button>
          </Tooltip>
          <Tooltip content="My learning progress" placement="right">
            <Link aria-label="My learning progress" to="/progress">
              <ChartNoAxesColumnIncreasing size={18} />
            </Link>
          </Tooltip>
          <div className="cn-activity-spacer" />
          <Tooltip content="Account and security" placement="right">
            <button
              className="cn-bottom-action"
              aria-label="Account and security"
              onClick={() => setModal("account")}
            >
              <ShieldCheck size={18} />
            </button>
          </Tooltip>
          <Tooltip content="Getting started" placement="right">
            <button aria-label="Getting started" onClick={() => setModal("help")}>
              <HelpCircle size={18} />
            </button>
          </Tooltip>
        </nav>
        {explorerOpen && (
          <>
            <aside className="cn-explorer">
              <div className="cn-explorer-heading">
                <span>WORKSPACE</span>
                <IconButton
                  aria-label="Collapse explorer"
                  tooltip="Collapse explorer"
                  onClick={() => setExplorerOpen(false)}
                >
                  <PanelLeftClose size={14} />
                </IconButton>
              </div>
              <div className="cn-workspace-identity">
                <span>
                  <SquareCode size={17} />
                </span>
                <div>
                  <strong>{room.title}</strong>
                  <small>Private Python room</small>
                </div>
              </div>
              <div className="cn-explorer-section">
                <span className="cn-section-label">FILES</span>
                <button className="cn-explorer-file active" aria-current="page">
                  <span className="cn-python-file-icon">Py</span>
                  <span>main.py</span>
                  <StatusDot state={saveState} />
                </button>
                <p className="cn-explorer-note">One shared Python file for your team.</p>
              </div>
              <div className="cn-explorer-section">
                <span className="cn-section-label">LEARN</span>
                <button className="cn-explorer-action" onClick={() => setModal("missions")}>
                  <BookOpen size={14} />
                  <span>Beginner missions</span>
                  <ArrowRight size={13} />
                </button>
                <Link className="cn-explorer-action" to="/progress">
                  <ChartNoAxesColumnIncreasing size={14} />
                  <span>Your progress</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
              <div className="cn-explorer-section cn-explorer-members">
                <span className="cn-section-label">TEAM · {room.members.length}/3</span>
                {room.members.map((member, index) => (
                  <div className="cn-explorer-member" key={member.id}>
                    <Avatar name={member.name} index={index} color={member.color} online={member.online} />
                    <span>
                      {member.name}
                      {member.id === data.user.id ? " (you)" : ""}
                      <small>
                        {member.role === "owner" ? "Host" : "Member"} · {member.online ? "online" : "offline"}
                      </small>
                    </span>
                  </div>
                ))}
                <button className="cn-explorer-invite" onClick={() => setModal("team")}>
                  <UsersRound size={14} />
                  {owner ? "Manage team" : "Team details"}
                </button>
              </div>
              <div className="cn-explorer-spacer" />
              <div className="cn-explorer-session">
                <span className="cn-section-label">SESSION</span>
                <div>
                  <StatusDot state={connectionState} />
                  <span>{connection}</span>
                </div>
                <div>
                  <StatusDot state={saveState} />
                  <span>{saved === "Saved" ? "Saved to room" : saved}</span>
                </div>
              </div>
              <button className="cn-explorer-account" onClick={() => setModal("account")}>
                <Avatar name={data.user.name} />
                <span>
                  {data.user.name}
                  <small>Account & security</small>
                </span>
                <Settings2 size={14} />
              </button>
            </aside>
            <button
              className="cn-panel-resizer vertical"
              role="separator"
              aria-label="Resize workspace panel"
              aria-orientation="vertical"
              aria-valuemin={190}
              aria-valuemax={310}
              aria-valuenow={sidebarWidth}
              tabIndex={0}
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={resizeSidebar}
              onKeyDown={(event) => separatorKeys(event, setSidebarWidth, sidebarWidth, 190, 310, 10)}
            />
          </>
        )}
        <main className="cn-editor-column">
          <div className="cn-editor-toolbar">
            <div className="cn-file-tabs">
              <button
                className="active"
                aria-current="page"
                onDoubleClick={toggleFocus}
                title="Double-click to focus the editor"
              >
                <span className="cn-python-file-icon">Py</span>main.py{saved !== "Saved" && <i />}
              </button>
            </div>
            <div className="cn-run-actions">
              <Tooltip content="Switch editor implementation" placement="bottom">
                <button className="cn-editor-choice" onClick={() => setPlain((value) => !value)}>
                  {plain ? "Monaco editor" : "Plain editor"}
                </button>
              </Tooltip>
              <details className="cn-editor-settings">
                <summary aria-label="Editor settings">
                  <Tooltip content="Editor settings">
                    <Settings2 size={14} />
                  </Tooltip>
                </summary>
                <div className="cn-editor-menu">
                  <span className="cn-section-label">EDITOR</span>
                  <div>
                    <Tooltip content="Decrease editor font size">
                      <button
                        onClick={() => setFontSize((value) => clamp(value - 1, 11, 20))}
                        aria-label="Decrease editor font size"
                      >
                        <Minus size={13} />
                      </button>
                    </Tooltip>
                    <span>{fontSize}px</span>
                    <Tooltip content="Increase editor font size">
                      <button
                        onClick={() => setFontSize((value) => clamp(value + 1, 11, 20))}
                        aria-label="Increase editor font size"
                      >
                        <Plus size={13} />
                      </button>
                    </Tooltip>
                  </div>
                  <button
                    className={wordWrap ? "selected" : ""}
                    aria-pressed={wordWrap}
                    onClick={() => setWordWrap((value) => !value)}
                  >
                    <WrapText size={14} />
                    Word wrap
                  </button>
                  <button
                    className={minimap ? "selected" : ""}
                    aria-pressed={minimap}
                    onClick={() => setMinimap((value) => !value)}
                  >
                    <PanelBottomOpen size={14} />
                    Minimap
                  </button>
                  <button onClick={resetLayout}>
                    <Settings2 size={14} />
                    Reset layout
                  </button>
                  <button onClick={toggleFocus}>
                    <Maximize2 size={14} />
                    Focus editor
                  </button>
                </div>
              </details>
              <IconButton
                className="cn-toolbar-icon"
                aria-label={inspectorOpen ? "Hide inspector" : "Show inspector"}
                title={inspectorOpen ? "Hide inspector" : "Show inspector"}
                onClick={toggleInspector}
              >
                {inspectorOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
              </IconButton>
              <IconButton
                className="cn-toolbar-icon"
                aria-label={consoleOpen ? "Hide output" : "Show output"}
                title={consoleOpen ? "Hide output" : "Show output"}
                onClick={() => setConsoleOpen((value) => !value)}
              >
                {consoleOpen ? <PanelBottomClose size={15} /> : <PanelBottomOpen size={15} />}
              </IconButton>
              <IconButton
                className={`cn-toolbar-icon ${zenMode ? "selected" : ""}`}
                aria-label={zenMode ? "Exit editor focus" : "Maximize editor"}
                title={zenMode ? "Exit editor focus" : "Maximize editor"}
                onClick={toggleFocus}
              >
                {zenMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </IconButton>
              <Button
                className="cn-run"
                disabled={runtime !== "idle" || reviewing}
                onClick={() => run(false)}
              >
                <Play size={13} fill="currentColor" />
                Run<kbd>Ctrl ↵</kbd>
              </Button>
              {runtime !== "idle" && (
                <Button className="cn-stop" onClick={() => runner.current.stop()}>
                  <Square size={11} fill="currentColor" />
                  Stop
                </Button>
              )}
            </div>
          </div>
          <section className={`cn-context-strip ${learning ? "learning" : ""}`}>
            <span className="cn-context-icon">
              {learning ? <GraduationCap size={18} /> : <Sprout size={18} />}
            </span>
            <div>
              <span className="cn-section-label">
                {learning
                  ? "TEAM CHALLENGE"
                  : mission
                    ? `MISSION ${mission.id.padStart(2, "0")}`
                    : "PRACTICE MODE"}
              </span>
              <strong>
                {learning
                  ? task?.title || "A new challenge starts with curiosity."
                  : mission?.title || "Small steps. Real skills."}
              </strong>
              <p
                title={
                  learning
                    ? task?.brief || "Choose a topic and let your local tutor build a task for your team."
                    : mission?.brief || "Try changing a name below, then press Run."
                }
              >
                {learning
                  ? task?.brief || "Choose a topic and let your local tutor build a task for your team."
                  : mission?.brief || "Try changing a name below, then press Run."}
              </p>
            </div>
            {learning && timerText ? (
              <span className={`cn-timer ${task?.status === "running" && seconds < 60 ? "urgent" : ""}`}>
                <Clock size={14} />
                {timerText}
              </span>
            ) : (
              !learning && (
                <button className="cn-context-action" onClick={() => setModal("missions")}>
                  {mission ? "Browse missions" : "Choose a mission"}
                  <ArrowRight size={13} />
                </button>
              )
            )}
          </section>
          {learning && (
            <div className="cn-challenge-actions">
              {owner && !task && (
                <Button primary onClick={() => setModal("learning")} disabled={ai.status !== "ready"}>
                  <GraduationCap size={15} />
                  Generate task
                </Button>
              )}
              {owner && task?.status === "draft" && (
                <Button
                  primary
                  onClick={() =>
                    safely(async () => {
                      await waitSaved();
                      applyTaskState(await collab.current.task("start"));
                    })
                  }
                >
                  <Play size={14} />
                  Start {task.minutes}-minute challenge
                </Button>
              )}
              {owner && task?.status === "running" && (
                <Button primary onClick={() => safely(submitTask)}>
                  <CheckCircle2 size={14} />
                  Submit team work
                </Button>
              )}
              {owner && frozen && !report && (
                <Button primary disabled={reviewing || ai.status !== "ready"} onClick={evaluate}>
                  <Sparkles size={14} />
                  {reviewing ? "Evaluating on your device…" : "Evaluate frozen submission"}
                </Button>
              )}
              {reviewing && (
                <Button
                  onClick={() => {
                    reviewAbort.current?.abort(Error("Evaluation stopped. Your frozen submission is safe."));
                    runner.current.stop();
                    stopAI("Local AI review stopped. Your frozen submission is safe.");
                    setReviewing(false);
                    setReviewStatus("");
                    setNotice("Evaluation stopped. Reload the saved tutor when you are ready to retry.");
                  }}
                >
                  <Square size={12} />
                  Stop review
                </Button>
              )}
              {report && (
                <Button primary onClick={() => setModal("report")}>
                  View report · {report.score}/10
                </Button>
              )}
              {owner && frozen && (
                <Button
                  disabled={reviewing}
                  onClick={() =>
                    safely(async () => {
                      applyTaskState(await collab.current.task("practice"));
                      navigate("/room/" + roomId);
                      setNotice("Practice Mode is ready. Your editor is unlocked.");
                    })
                  }
                >
                  Finish & return to practice
                </Button>
              )}
              {!owner && !task && <p className="cn-small">The host can generate your next team challenge.</p>}
              {!owner && frozen && !report && (
                <p className="cn-small">Submitted. Your host can generate the local evaluation report.</p>
              )}
              {task && (
                <span className={`cn-challenge-state ${task.status}`}>
                  <StatusDot state={task.status === "running" ? "online" : "idle"} />
                  {task.status === "submitted"
                    ? "Submission frozen"
                    : task.status === "running"
                      ? "Everyone can edit & run"
                      : "Ready when your team is"}
                </span>
              )}
            </div>
          )}
          {!learning && frozen && (
            <p className="cn-practice-draft" role="status">
              <CheckCircle2 size={15} />
              Practice Mode is editable. Your submitted challenge remains frozen for its report.
            </p>
          )}
          {mission && !learning && (
            <div className="cn-mission-actions">
              <Button disabled={runtime !== "idle"} onClick={() => run(true)}>
                <Play size={13} />
                Test the fix
              </Button>
              <Button onClick={() => setModal("individual")}>Individual check</Button>
              <details>
                <summary>Predict before running</summary>
                <p>{mission.prediction.question}</p>
                <div>
                  {mission.prediction.choices.map((choice, index) => (
                    <Button
                      key={index}
                      onClick={() =>
                        setNotice(
                          `${index === mission.prediction.answer ? "Correct. " : "Trace it again. "}${mission.prediction.why}`,
                        )
                      }
                    >
                      {choice}
                    </Button>
                  ))}
                </div>
              </details>
              <details className="cn-reviewed cn-quick-hints">
                <summary>
                  <span>
                    <Lightbulb size={14} />
                    Reviewed hints <small>· no AI needed</small>
                  </span>
                </summary>
                <p>{mission.notes}</p>
                {mission.hints.slice(0, quickHint).map((text, index) => (
                  <p key={index}>
                    {index + 1}. {text}
                  </p>
                ))}
                <Button
                  disabled={quickHint >= mission.hints.length}
                  onClick={() => setQuickHint((value) => value + 1)}
                >
                  {quickHint >= mission.hints.length ? "All hints shown" : "Show a reviewed hint"}
                </Button>
              </details>
            </div>
          )}
          <div className="cn-editor-surface" style={{ "--cn-code-size": `${fontSize}px` }}>
            {plain ? (
              <PlainEditor
                doc={room.docs[0]}
                awareness={collab.current.awareness}
                user={data.user}
                readOnly={editorLocked}
                fontSize={fontSize}
                wordWrap={wordWrap}
              />
            ) : (
              <Suspense
                fallback={
                  <div className="cn-editor-loading">
                    <span className="cn-spinner" />
                    Opening the editor…
                  </div>
                }
              >
                <CodeEditor
                  height="100%"
                  doc={room.docs[0]}
                  awareness={collab.current.awareness}
                  user={data.user}
                  readOnly={editorLocked}
                  fontSize={fontSize}
                  wordWrap={wordWrap}
                  minimap={minimap}
                  theme={theme}
                />
              </Suspense>
            )}
          </div>
          <div className="cn-editor-status">
            <span>
              <StatusDot state={saveState} />
              {saved === "Saved" ? "All changes saved" : saved}
            </span>
            <span>{plain ? "Plain editor · live positions above" : "Python 3 · UTF-8"}</span>
          </div>
          {consoleOpen && (
            <>
              <button
                className="cn-dock-resize"
                role="separator"
                aria-label="Resize output panel"
                aria-orientation="horizontal"
                aria-valuemin={120}
                aria-valuemax={Math.round(innerHeight * 0.48)}
                aria-valuenow={consoleHeight}
                tabIndex={0}
                onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={resizeConsole}
                onKeyDown={(event) =>
                  separatorKeys(
                    event,
                    setConsoleHeight,
                    consoleHeight,
                    120,
                    Math.round(innerHeight * 0.48),
                    20,
                  )
                }
              />
              <section className="cn-terminal" style={{ height: consoleHeight }}>
                <div className="cn-terminal-heading">
                  <div className="cn-dock-tabs">
                    <span className="active">
                      <Terminal size={14} />
                      Output{output.length > 0 && <small>{output.length}</small>}
                    </span>
                  </div>
                  <span className={`cn-runtime-state ${runtime}`}>
                    <StatusDot state={runtime === "running" || runtime === "loading" ? "busy" : "online"} />
                    {runtime === "loading" ? "Loading Python" : runtime === "running" ? "Running" : "Ready"}
                  </span>
                  <div>
                    <IconButton
                      aria-label="Export Python file"
                      title="Export Python file"
                      onClick={() => download(FILES[0], collab.current.getFiles()[FILES[0]])}
                    >
                      <Download size={14} />
                    </IconButton>
                    <IconButton aria-label="Clear output" title="Clear output" onClick={() => setOutput([])}>
                      <Trash2 size={14} />
                    </IconButton>
                    <IconButton
                      aria-label="Hide output panel"
                      title="Hide output"
                      onClick={() => setConsoleOpen(false)}
                    >
                      <PanelBottomClose size={14} />
                    </IconButton>
                  </div>
                </div>
                <div className="cn-terminal-output" role="log" aria-label="Python output">
                  {output.length ? (
                    output.map((line, index) => (
                      <pre
                        className={line.kind === "err" ? "error" : line.kind === "success" ? "success" : ""}
                        key={index}
                      >
                        {line.text}
                      </pre>
                    ))
                  ) : (
                    <div className="cn-console-empty">
                      <span>
                        <Terminal size={20} />
                      </span>
                      <div>
                        <strong>Your output will appear here</strong>
                        <p>Run main.py to see the result. Python executes in an isolated browser runner.</p>
                      </div>
                      <kbd>Ctrl ↵</kbd>
                    </div>
                  )}
                </div>
                {notice && (
                  <p className="cn-run-notice" role="status">
                    <Lightbulb size={13} />
                    {notice}
                  </p>
                )}
              </section>
            </>
          )}
        </main>
        {inspectorOpen && (
          <>
            <button
              className="cn-panel-resizer vertical inspector"
              role="separator"
              aria-label="Resize inspector panel"
              aria-orientation="vertical"
              aria-valuemin={280}
              aria-valuemax={390}
              aria-valuenow={inspectorWidth}
              tabIndex={0}
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={resizeInspector}
              onKeyDown={(event) => separatorKeys(event, setInspectorWidth, inspectorWidth, 280, 390, 10)}
            />
            <aside className="cn-right-column">
              <div className="cn-inspector-header">
                <span>INSPECTOR</span>
                <IconButton
                  aria-label="Hide inspector"
                  tooltip="Hide inspector"
                  onClick={() => setInspectorOpen(false)}
                >
                  <PanelRightClose size={15} />
                </IconButton>
              </div>
              <div className="cn-inspector-tabs" role="tablist" aria-label="Workspace inspector">
                <button
                  role="tab"
                  aria-selected={inspectorTab === "tutor"}
                  onClick={() => setInspectorTab("tutor")}
                >
                  <Bot size={14} />
                  Tutor
                </button>
                <button
                  role="tab"
                  aria-selected={inspectorTab === "task"}
                  onClick={() => setInspectorTab("task")}
                >
                  <BookOpen size={14} />
                  Task
                </button>
                <button
                  role="tab"
                  aria-selected={inspectorTab === "team"}
                  onClick={() => setInspectorTab("team")}
                >
                  <Users size={14} />
                  Team
                </button>
              </div>
              {inspectorTab === "tutor" ? (
                <TutorPanel roomId={roomId} mission={mission} getFiles={() => collab.current.getFiles()} />
              ) : inspectorTab === "task" ? (
                <section className="cn-inspector-content">
                  <span className="cn-section-label">{learning ? "LEARNING MODE" : "CURRENT MISSION"}</span>
                  <h2>
                    {learning ? task?.title || "Team challenge" : mission?.title || "Practice workspace"}
                  </h2>
                  <p>
                    {learning
                      ? task?.brief || "Choose a topic and let your local tutor prepare a shared challenge."
                      : mission?.brief ||
                        "Start with a small change in main.py, then run it to see what happens."}
                  </p>
                  {mission?.notes && (
                    <div className="cn-inspector-note">
                      <strong>
                        <Lightbulb size={13} />
                        What to learn
                      </strong>
                      <p>{mission.notes}</p>
                    </div>
                  )}
                  <div className="cn-inspector-facts">
                    <div>
                      <span>Mode</span>
                      <strong>{learning ? "Learning" : "Practice"}</strong>
                    </div>
                    <div>
                      <span>Shared file</span>
                      <strong>main.py</strong>
                    </div>
                    <div>
                      <span>Runner</span>
                      <strong>
                        {runtime === "idle" ? "Ready" : runtime === "loading" ? "Loading" : "Running"}
                      </strong>
                    </div>
                    <div>
                      <span>Team</span>
                      <strong>{onlineCount} online</strong>
                    </div>
                  </div>
                  {learning && task?.status === "running" && (
                    <p className="cn-inspector-state">
                      <Clock size={14} />
                      Time remaining · {timerText}
                    </p>
                  )}
                  {learning && !task && owner && (
                    <Button
                      primary
                      className="cn-full"
                      onClick={() => setModal("learning")}
                      disabled={ai.status !== "ready"}
                    >
                      <GraduationCap size={15} />
                      Prepare a challenge
                    </Button>
                  )}
                  {!learning && !mission && (
                    <Button className="cn-full" onClick={() => setModal("missions")}>
                      <Compass size={15} />
                      Choose a beginner mission
                    </Button>
                  )}
                </section>
              ) : (
                <section className="cn-inspector-content">
                  <span className="cn-section-label">ROOM MEMBERS</span>
                  <h2>Your learning circle</h2>
                  <p>Up to three people can work together in this private room.</p>
                  <div className="cn-inspector-team">
                    {room.members.map((member, index) => (
                      <div className="cn-explorer-member" key={member.id}>
                        <Avatar
                          name={member.name}
                          index={index}
                          color={member.color}
                          online={member.online}
                        />
                        <span>
                          {member.name}
                          {member.id === data.user.id ? " (you)" : ""}
                          <small>
                            {member.role === "owner" ? "Host" : "Member"} ·{" "}
                            {member.online ? "online" : "offline"}
                          </small>
                        </span>
                      </div>
                    ))}
                  </div>
                  <Button className="cn-full" onClick={() => setModal("team")}>
                    <Users size={15} />
                    {owner ? "Manage team" : "Room details"}
                  </Button>
                  <div className="cn-inspector-note">
                    <strong>
                      <LockKeyhole size={13} />
                      Invite-only access
                    </strong>
                    <p>Share invitations only with people you want in this room.</p>
                  </div>
                </section>
              )}
            </aside>
          </>
        )}
      </div>
      <footer className="cn-bottom-bar">
        <div>
          <span>
            <StatusDot state={connectionState} />
            {connection}
          </span>
          <i />
          <span>
            <StatusDot state={saveState} />
            {saved === "Saved" ? "Saved" : saved}
          </span>
          <i />
          <span>
            <FileCode2 size={11} />
            main.py
          </span>
        </div>
        <div>
          <span>
            <Code2 size={11} />
            Python 3
          </span>
          <i />
          <span>
            <Bot size={11} />
            {ai.status === "ready" ? "Local AI ready" : "Local AI optional"}
          </span>
          <i />
          <Link to="/privacy">Privacy</Link>
        </div>
      </footer>
      {modal === "learning" && (
        <LearningDialog runner={runner.current} onPrepared={prepare} onClose={() => setModal("")} />
      )}{" "}
      {modal === "report" && report && <ReportDialog report={report} onClose={() => setModal("")} />}{" "}
      {reviewing && (
        <Modal title="Evaluating your submission" eyebrow="LOCAL AI REVIEW" onClose={() => {}}>
          <p className="cn-muted">
            Your local AI tutor is checking your team’s frozen code and preparing a report.
          </p>
          <p className="cn-notice" role="status">
            <span className="cn-spinner" />
            {reviewStatus || "AI tutor started reading the frozen code…"} ·{" "}
            {Math.max(0, Math.floor((clock - reviewStarted) / 1000))}s
          </p>
          <Button
            className="cn-full"
            onClick={() => {
              reviewAbort.current?.abort(Error("Evaluation stopped. Your frozen submission is safe."));
              runner.current.stop();
              stopAI("Local AI review stopped. Your frozen submission is safe.");
              setReviewing(false);
              setReviewStatus("");
              setNotice("Evaluation stopped. Reload the saved tutor when you are ready to retry.");
            }}
          >
            <Square size={12} />
            Stop review
          </Button>
        </Modal>
      )}{" "}
      {modal === "missions" && (
        <MissionDialog
          onChoose={(selected) => {
            if (editorLocked) {
              setError("Return to Practice Mode before opening another mission.");
              return;
            }
            replaceMain(selected.starter, selected.id);
            setModal("");
            navigate("/room/" + roomId);
          }}
          onClose={() => setModal("")}
        />
      )}{" "}
      {modal === "individual" && mission && (
        <IndividualDialog mission={mission} onClose={() => setModal("")} />
      )}{" "}
      {modal === "account" && <AccountDialog onClose={() => setModal("")} />}
      {modal === "team" && (
        <Modal
          title="Your learning circle"
          eyebrow="PRIVATE ROOM · THREE MEMBERS MAXIMUM"
          onClose={() => {
            setModal("");
            setRemove(null);
          }}
        >
          <p className="cn-muted">
            Everyone in this room can edit and run main.py. The host manages invitations and challenges.
          </p>
          <div className="cn-member-list">
            {room.members.map((member, index) => (
              <div key={member.id}>
                <Avatar name={member.name} index={index} color={member.color} online={member.online} />
                <span>
                  <b>
                    {member.name}
                    {member.id === data.user.id ? " (you)" : ""}
                  </b>
                  <small>
                    {member.role === "owner" ? "Host" : "Member"} · {member.online ? "online" : "offline"}
                  </small>
                </span>
                {owner && member.id !== data.user.id && (
                  <Button onClick={() => setRemove(member)}>Remove</Button>
                )}
              </div>
            ))}
          </div>
          {remove && (
            <div className="cn-remove-warning">
              <p>
                Remove {remove.name}? They will lose room access, but may retain copies of work they already
                saw.
              </p>
              <Button
                onClick={() =>
                  safely(async () => {
                    await collab.current.remove(remove.id, room.members, room.title);
                    setRemove(null);
                    setInvite("");
                  })
                }
              >
                Remove member
              </Button>
            </div>
          )}
          {owner && (
            <>
              <div className="cn-invite-section">
                <div>
                  <h3>Invite a learner</h3>
                  <p>Create a private, revocable invitation link.</p>
                </div>
                <Button
                  primary
                  onClick={() => safely(async () => setInvite(await collab.current.invitation()))}
                >
                  {invite ? "Create new invitation" : "Create invitation"}
                </Button>
              </div>
              {invite && (
                <>
                  <label>
                    Invitation link
                    <input readOnly value={invite} onFocus={(event) => event.target.select()} />
                  </label>
                  <Button
                    onClick={() =>
                      navigator.clipboard
                        .writeText(invite)
                        .then(() => setNotice("Invitation copied."))
                        .catch(() => setNotice("Select the invitation and copy it."))
                    }
                  >
                    Copy invitation
                  </Button>
                </>
              )}
              <p className="cn-small">
                Share this link only with people you want to invite. Creating a new invitation replaces
                previous unused invitations.
              </p>
            </>
          )}
        </Modal>
      )}
      {modal === "help" && (
        <Modal title="Your first minute, sorted." eyebrow="WELCOME TO CODENEST" onClose={() => setModal("")}>
          <ol className="cn-tour">
            <li>
              <b>Make a small change.</b> Start in main.py. Try changing one of the names.
            </li>
            <li>
              <b>Run your code.</b> Use the Run button or Ctrl+Enter. The output panel shows the result.
            </li>
            <li>
              <b>Ask for a hint.</b> Open the tutor from the activity rail. Reviewed mission hints work
              without AI.
            </li>
            <li>
              <b>Learn together.</b> Start Learning Mode for a timed team challenge, then try your individual
              learning checks.
            </li>
          </ol>
          <div className="cn-shortcut-list">
            <span>
              Run Python<kbd>Ctrl ↵</kbd>
            </span>
            <span>
              Focus editor<kbd>Toolbar</kbd>
            </span>
            <span>
              Resize panels<kbd>Drag</kbd>
            </span>
          </div>
          <Button primary className="cn-full" onClick={() => setModal("")}>
            Let’s try it
          </Button>
        </Modal>
      )}
    </div>
  );
}
