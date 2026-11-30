import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, Code2, LockKeyhole, Play, Square } from "lucide-react";
import { missions } from "../../../shared/missions.mjs";
import { createRunner } from "../python/runner.js";
import { useApp } from "../App.jsx";
import { readProgress, saveProgress } from "../services/progress.js";
import { Modal, Button, Alert } from "./ui.jsx";

export function MissionDialog({ onChoose, onClose }) {
  return (
    <Modal title="Start small. Keep going." eyebrow="TEN BEGINNER MISSIONS" onClose={onClose} wide>
      <p className="cn-muted">Reviewed lessons, useful hints and a private check of your understanding.</p>
      <div className="cn-mission-list">
        {missions.map((mission) => (
          <button key={mission.id} onClick={() => onChoose(mission)}>
            <span className="cn-mission-number">{mission.id.padStart(2, "0")}</span>
            <div>
              <b>{mission.title}</b>
              <small>
                {mission.concept} · {mission.minutes} min
              </small>
              <p>{mission.brief}</p>
            </div>
            <ArrowRight size={16} />
          </button>
        ))}
      </div>
      <p className="cn-small cn-mission-warning">
        Opening a mission replaces main.py in this room. Export any work you want to keep first.
      </p>
    </Modal>
  );
}

export function IndividualDialog({ mission, onClose }) {
  const { data, refresh } = useApp(),
    [progress, setProgress] = useState(),
    [code, setCode] = useState(mission.check.starter),
    [output, setOutput] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const runner = useRef(),
    timer = useRef(),
    latest = useRef();
  useEffect(() => {
    runner.current = createRunner((event) => {
      if (event.type === "output") setOutput((text) => text + event.text);
      if (event.type === "error") setError(event.text);
    });
    readProgress(data.user, data.progress)
      .then((values) => {
        setProgress(values[mission.id]);
        setCode(values[mission.id].code || mission.check.starter);
      })
      .catch((error) => setError(error.message));
    return () => {
      runner.current.stop();
      clearTimeout(timer.current);
    };
  }, []);
  latest.current = { progress, code };
  async function save(next) {
    const saved = await saveProgress(data.user, mission.id, next);
    setProgress(saved);
    await refresh();
    return saved;
  }
  async function close() {
    clearTimeout(timer.current);
    runner.current.stop();
    try {
      if (latest.current.progress) await save({ ...latest.current.progress, code: latest.current.code });
    } catch {}
    onClose();
  }
  async function run() {
    if (!progress) return;
    setBusy(true);
    setError("");
    setOutput("");
    clearTimeout(timer.current);
    try {
      const result = await runner.current.run(code, mission.check.tests),
        passed =
          result.type === "done" && result.checks.length > 0 && result.checks.every((check) => check.passed);
      await save({
        ...progress,
        code,
        attempts: (progress.attempts || 0) + 1,
        checkPassed: !!(progress.checkPassed || passed),
      });
      setNotice(
        passed
          ? "You solved it. Your individual progress is saved."
          : "Some checks need attention. Read the output and try again.",
      );
      if (result.checks)
        setOutput(
          (text) =>
            text +
            "\n" +
            result.checks
              .map(
                (check, index) =>
                  `Check ${index + 1}: ${check.passed ? "passed" : `expected ${check.expected}; got ${check.actual}`}`,
              )
              .join("\n"),
        );
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  function change(value) {
    setCode(value);
    clearTimeout(timer.current);
    setNotice("Saving draft…");
    timer.current = setTimeout(async () => {
      try {
        await save({ ...latest.current.progress, code: value });
        setNotice("Draft saved to your account");
      } catch {
        setNotice("Could not sync this draft. Reconnect and try again.");
      }
    }, 900);
  }
  return (
    <Modal
      title="Your turn, on your own."
      eyebrow="INDIVIDUAL LEARNING CHECK"
      onClose={close}
      wide
      className="cn-individual-modal"
    >
      <div className="cn-individual-brief">
        <div>
          <span className="cn-section-label">{mission.concept.toUpperCase()}</span>
          <h3>{mission.title}</h3>
          <p>{mission.check.brief}</p>
        </div>
        <span>
          <LockKeyhole size={13} />
          Private to you
        </span>
      </div>
      <p className="cn-small">This individual check is not shared with your room.</p>
      <Alert>{error}</Alert>
      <div className="cn-individual-editor">
        <div className="cn-individual-editor-bar">
          <span>
            <Code2 size={14} />
            Your solution
          </span>
          <span>Python · UTF-8</span>
        </div>
        <textarea
          className="cn-private-code"
          aria-label="Individual Python code"
          spellCheck={false}
          value={code}
          onChange={(event) => change(event.target.value)}
        />
      </div>
      <div className="cn-individual-actions">
        <Button primary disabled={busy || !progress} onClick={run}>
          <Play size={14} />
          {busy ? "Checking…" : "Check my understanding"}
        </Button>
        {busy && (
          <Button
            onClick={() => {
              runner.current.stop();
              setBusy(false);
            }}
          >
            <Square size={13} />
            Stop
          </Button>
        )}
        <span>
          <Clock size={13} />
          {progress?.attempts || 0} previous attempts
        </span>
      </div>
      {output && (
        <div className="cn-individual-output">
          <div>
            <span>Output & checks</span>
            <span>Isolated Python runner</span>
          </div>
          <pre className="cn-check-output">{output}</pre>
        </div>
      )}
      <p role="status" className="cn-notice">
        {notice && <CheckCircle2 size={14} />}
        {notice}
      </p>
    </Modal>
  );
}
