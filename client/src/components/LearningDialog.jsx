import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Play, Sparkles, Users, XCircle } from "lucide-react";
import { Modal, Button, Alert } from "./ui.jsx";
import { generateTask } from "../ai/learning.js";
import { stopAI } from "../ai/ai.js";

const TOPIC_OPTIONS = [
  "Python functions and loops",
  "Strings and text formatting",
  "Lists and filtering",
  "Dictionaries and counting",
  "Conditions and edge cases",
  "Numbers and math",
  "Recursion",
];

export function LearningDialog({ runner, onPrepared, onClose }) {
  const generation = useRef(),
    recentTitles = useRef([]);
  const [topic, setTopic] = useState(TOPIC_OPTIONS[0]),
    [difficulty, setDifficulty] = useState("Beginner"),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [task, setTask] = useState(),
    [validation, setValidation] = useState(),
    [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!busy || task) {
      setSeconds(0);
      return;
    }
    const started = Date.now(),
      timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [busy, task]);
  async function generate(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setValidation(null);
    generation.current = new AbortController();
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const next = await generateTask(
        { ...values, topic, minutes: Number(values.minutes), difficulty, avoidTitles: recentTitles.current },
        runner,
        setStatus,
        generation.current.signal,
      );
      if (next?.title && !recentTitles.current.includes(next.title))
        recentTitles.current = [...recentTitles.current.slice(-7), next.title];
      setTask(next);
    } catch (error) {
      setError(error.message);
      setValidation(error.validation);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={task ? "Ready for a challenge?" : "One challenge. One shared file."}
      eyebrow="LEARNING MODE"
      onClose={() => {
        if (!busy) onClose();
      }}
      wide
    >
      <div className="cn-dialog-steps">
        <span className="complete">
          <i>1</i>Configure
        </span>
        <b />
        <span className={task ? "complete" : ""}>
          <i>2</i>Review & prepare
        </span>
      </div>
      <p className="cn-muted">
        {task
          ? "The reference solution passed the generated checks. Review the task before your team begins."
          : "Choose a topic, difficulty and time. Your local AI will create a task for your team."}
      </p>
      <Alert>{error}</Alert>
      {validation && (
        <details className="cn-validation">
          <summary>Why was this task rejected?</summary>
          <p className="cn-small">
            These checks ran on your device. This task has not been shared with your team.
          </p>
          <pre>{JSON.stringify(validation, null, 2)}</pre>
        </details>
      )}
      {task ? (
        <>
          <article className="cn-task-preview">
            <div className="cn-task-preview-heading">
              <span>
                <Sparkles size={15} />
                Generated locally
              </span>
              <span>
                {task.difficulty} · {task.minutes} min · {task.topic}
              </span>
            </div>
            <h3>{task.title}</h3>
            <p>{task.brief}</p>
            <pre>{task.starter}</pre>
            <div className="cn-task-validated">
              <CheckCircle2 size={14} />
              Reference solution passed {task.tests.length} isolated checks
            </div>
          </article>
          <Button
            primary
            className="cn-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onPrepared(task);
              } catch (error) {
                setError(error.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Play size={16} />
            Prepare challenge in the room
          </Button>
          <Button
            className="cn-full"
            disabled={busy}
            onClick={() => {
              setTask(null);
              setError("");
              setValidation(null);
            }}
          >
            Generate a different task
          </Button>
        </>
      ) : (
        <form onSubmit={generate}>
          <label>
            What would you like to learn?
            <input
              name="topic"
              required
              maxLength={100}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
              placeholder="e.g. lists, strings or dictionaries"
            />
          </label>
          <div className="cn-tutor-prompts" style={{ marginTop: 0 }}>
            {TOPIC_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                style={
                  topic === option ? { borderColor: "var(--cn-accent)", color: "var(--cn-text)" } : undefined
                }
                onClick={() => setTopic(option)}
              >
                {option}
              </button>
            ))}
          </div>
          <fieldset>
            <legend>Difficulty</legend>
            <div className="cn-segments">
              {["Beginner", "Intermediate", "Advanced"].map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={level === difficulty}
                  onClick={() => setDifficulty(level)}
                >
                  {level}
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            Time for your team
            <select name="minutes" defaultValue="30">
              {[5, 15, 30, 45, 60].map((minutes) => (
                <option value={minutes} key={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </label>
          <p className="cn-small cn-inline">
            <Users size={15} />
            Everyone can edit and run. The host starts and submits. Local review supports 6,000 code
            characters in the shared file.
          </p>
          <Button type="submit" primary className="cn-full" disabled={busy}>
            <Sparkles size={16} />
            {busy ? "Preparing your challenge…" : "Generate task"}
          </Button>
        </form>
      )}
      {busy && (
        <p className="cn-notice" role="status">
          <span className="cn-spinner" />
          {status} {task ? "" : `· ${seconds}s`}
        </p>
      )}
      {busy && !task && (
        <Button
          type="button"
          className="cn-full"
          onClick={() => {
            generation.current?.abort(Error("Generation stopped. Your saved model files are safe."));
            runner.stop();
            stopAI("Local AI generation stopped. Your saved model files are safe.");
          }}
        >
          Stop generation
        </Button>
      )}
      <p className="cn-small">
        AI-generated tasks can still contain mistakes. Reports are learning feedback, not certified grades.
      </p>
    </Modal>
  );
}

export function ReportDialog({ report, onClose }) {
  const checks = report.checks || [];
  return (
    <Modal title="A look at your team’s work" eyebrow="LEARNING REPORT" onClose={onClose} wide>
      <div className="cn-report-top">
        <div className="cn-score-ring" style={{ "--score": `${report.score * 10}%` }}>
          <strong>
            {report.score}
            <span>/10</span>
          </strong>
        </div>
        <div>
          <span className="cn-section-label">FROZEN SUBMISSION</span>
          <h3>
            {report.passed} of {report.total} checks passed
          </h3>
          <p>Measured Python results, with local AI style feedback.</p>
        </div>
        <span className={`cn-report-verdict ${report.passed === report.total ? "passed" : ""}`}>
          {report.passed === report.total ? "All checks passed" : "Keep refining"}
        </span>
      </div>
      <div className="cn-report-breakdown">
        <div>
          <span>Correctness</span>
          <strong>
            {report.correctness}
            <small>/6</small>
          </strong>
          <progress value={report.correctness} max={6} />
        </div>
        <div>
          <span>Readability</span>
          <strong>
            {report.readability}
            <small>/2</small>
          </strong>
          <progress value={report.readability} max={2} />
        </div>
        <div>
          <span>Robustness</span>
          <strong>
            {report.robustness}
            <small>/2</small>
          </strong>
          <progress value={report.robustness} max={2} />
        </div>
      </div>
      <p className="cn-report-summary">{report.summary}</p>
      {report.error && <Alert>{report.error}</Alert>}
      {checks.length > 0 && (
        <section className="cn-report-checks">
          <h3>Checked examples</h3>
          {checks.map((check, index) => (
            <div key={index}>
              {check.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
              <span>Check {index + 1}</span>
              <strong>{check.passed ? "Passed" : `Expected ${check.expected}; got ${check.actual}`}</strong>
            </div>
          ))}
        </section>
      )}
      {report.comments.length > 0 && (
        <section className="cn-report-comments">
          <h3>Style suggestions</h3>
          {report.comments.map((comment, index) => (
            <article key={index}>
              <span>
                {comment.file} · line {comment.line}
              </span>
              <p>{comment.comment}</p>
              <p className="cn-muted">Try: {comment.improvement}</p>
            </article>
          ))}
        </section>
      )}
      <p className="cn-small cn-report-disclaimer">
        <Clock size={13} />
        {report.assessment} The report reviews the exact file frozen at submission.
      </p>
    </Modal>
  );
}
