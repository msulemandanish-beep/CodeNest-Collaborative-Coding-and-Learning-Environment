import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useAI, manifest, restoreAI, enableAI, stopAI, setAIPreference, aiPreference } from "../ai/ai.js";
import { Page, Button, Alert } from "../components/ui.jsx";

export function SetupPage() {
  const { roomId } = useParams(),
    navigate = useNavigate(),
    location = useLocation(),
    ai = useAI();
  const [checked, setChecked] = useState(false),
    [inspecting, setInspecting] = useState(true);
  const learning = new URLSearchParams(location.search).get("next") === "learn";
  useEffect(() => {
    let active = true;
    restoreAI().finally(() => {
      if (active) setInspecting(false);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!inspecting && aiPreference() === "enabled" && ai.cached && ai.status === "ready")
      navigate(`/room/${roomId}${learning ? "/learn" : ""}${location.hash}`, { replace: true });
  }, [inspecting, ai.cached, ai.status, roomId, learning, location.hash, navigate]);
  const proceed = () => {
    setAIPreference("enabled");
    sessionStorage.setItem("cn-ai-choice:" + roomId, "yes");
    navigate(`/room/${roomId}${learning ? "/learn" : ""}${location.hash}`);
  };
  const skip = () => {
    if (["checking", "downloading", "loading", "thinking"].includes(ai.status)) stopAI();
    setAIPreference("skipped");
    sessionStorage.setItem("cn-ai-choice:" + roomId, "yes");
    navigate(`/room/${roomId}${location.hash}`);
  };
  const busy = inspecting || ["checking", "downloading", "loading", "thinking"].includes(ai.status),
    percent = Math.floor((ai.progress ?? ai.bytes / ai.total) * 100);
  const statusLabel =
    ai.status === "ready"
      ? "Ready to learn"
      : ai.status === "checking"
        ? "Checking saved files"
        : ai.status === "loading"
          ? "Preparing the tutor"
          : ai.status === "downloading"
            ? "Downloading verified files"
            : ai.cached
              ? "Model saved in this browser"
              : "Download paused · saved portions kept";
  return (
    <Page
      eyebrow="ROOM SETUP · OPTIONAL LOCAL AI"
      title="A tutor that stays with you."
      intro="The tutor is optional. Your shared editor, Python runner, reviewed missions, and hints work without it."
    >
      <div className="cn-setup-layout">
        <section className="cn-setup-card">
          <div className="cn-setup-step">
            <span>01</span>
            <div>
              <div className="cn-eyebrow">LOCAL TUTOR</div>
              <h2>Run the model in this browser</h2>
              <p>Download once, then reuse the verified files stored by this browser.</p>
            </div>
            <span className="cn-model-size">~{Math.ceil(ai.total / 1000000)} MB</span>
          </div>
          <div className="cn-model-heading">
            <span className="cn-symbol">
              <Cpu size={20} />
            </span>
            <div>
              <h2>CodeNest coding tutor</h2>
              <p>
                {ai.model === "Compatible local model"
                  ? "Qwen2.5-Coder 0.5B · compatible 4-bit version chosen automatically"
                  : ai.model}
              </p>
            </div>
            <span className={`cn-model-status ${ai.status === "ready" ? "ready" : ""}`}>
              <i />
              {ai.status === "ready" ? "Ready" : "Optional"}
            </span>
          </div>
          <ul className="cn-requirements">
            <li>
              <Cpu />
              <span>
                A compatible WebGPU device
                <small>
                  {ai.gpuMB
                    ? `About ${Math.ceil(ai.gpuMB)} MB of GPU memory plus browser overhead for this model.`
                    : "Uses Qwen q4f16 when shader-f16 is available, otherwise Qwen q4f32. Desktop Chrome or Edge recommended."}
                </small>
              </span>
            </li>
            <li>
              <HardDrive />
              <span>
                Browser storage for model files
                <small>
                  About {Math.ceil(ai.total / 1000000)} MB is downloaded once and reused. Clearing browser
                  storage or using another device requires another download.
                </small>
              </span>
            </li>
            <li>
              <ShieldCheck />
              <span>
                AI stays on your device
                <small>
                  Model files come from Hugging Face and MLC’s GitHub repository. No API key or subscription.
                  Room content is still stored by CodeNest.
                </small>
              </span>
            </li>
          </ul>
          <Alert>{ai.status === "error" ? ai.message : null}</Alert>
          {busy || ai.cached || ai.bytes > 0 ? (
            <div className="cn-download-progress">
              <div>
                <span>{statusLabel}</span>
                <strong>
                  {ai.status === "downloading" && percent === 0 ? "Downloading…" : `${percent}%`}
                </strong>
              </div>
              <progress max={ai.total} value={ai.progress ? ai.bytes : undefined} />
              <p className="cn-small" role="status">
                {ai.progress
                  ? `${Math.floor(ai.bytes / 1000000)} / ${Math.ceil(ai.total / 1000000)} MB`
                  : "Connecting to the model host…"}{" "}
                · {ai.message}
              </p>
            </div>
          ) : null}
          {!ai.cached && !busy && (
            <label className="cn-check">
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => setChecked(event.target.checked)}
              />
              I’m ready to download {Math.ceil(manifest.total / 1000000)} MB to this browser.
            </label>
          )}
          {ai.status === "ready" ? (
            <Button primary className="cn-full" onClick={proceed}>
              <CheckCircle2 size={17} />
              Continue {learning ? "to Learning Mode" : "to my room"}
              <ArrowRight size={16} />
            </Button>
          ) : (
            <Button
              primary
              className="cn-full"
              disabled={busy || (!ai.cached && !checked)}
              onClick={() => enableAI({ download: !ai.cached })}
            >
              <Download size={17} />
              {inspecting && ai.status === "off"
                ? "Checking saved tutor…"
                : busy
                  ? "Preparing your tutor…"
                  : ai.cached
                    ? "Load saved tutor"
                    : ai.bytes
                      ? "Resume local AI download"
                      : "Download local AI"}
            </Button>
          )}
          {busy && !inspecting && (
            <Button className="cn-full" onClick={() => stopAI()}>
              Cancel · keep completed files
            </Button>
          )}
          <button className="cn-skip" onClick={skip}>
            Continue without AI
            <ArrowRight size={14} />
          </button>
          <p className="cn-small">
            {learning ? "Learning Mode needs a working local tutor." : "AI is optional for practice."}{" "}
            Reviewed beginner missions and hints work without it. The tutor can make mistakes; check its
            advice by running your code.
          </p>
        </section>
        <aside className="cn-setup-aside">
          <div className="cn-eyebrow">WHAT TO EXPECT</div>
          <h2>Helpful, not mysterious.</h2>
          <p>
            The local tutor can explain code, offer a hint, and prepare team challenges. It never replaces
            running your program.
          </p>
          <div className="cn-setup-fact">
            <Sparkles size={17} />
            <div>
              <strong>Guidance, not a grade</strong>
              <p>
                AI feedback is fallible practice advice. Measured Python checks remain the source of truth.
              </p>
            </div>
          </div>
          <div className="cn-setup-fact">
            <LockKeyhole size={17} />
            <div>
              <strong>Your code stays local for AI</strong>
              <p>Prompts are processed in this browser. Your shared room still syncs with CodeNest.</p>
            </div>
          </div>
          <div className="cn-setup-fact">
            <ShieldCheck size={17} />
            <div>
              <strong>You can stop at any time</strong>
              <p>Cancelling keeps completed model files and never changes your submitted work.</p>
            </div>
          </div>
          <Link className="cn-text-link" to="/privacy">
            Read the privacy details
            <ArrowRight size={14} />
          </Link>
        </aside>
      </div>
    </Page>
  );
}
