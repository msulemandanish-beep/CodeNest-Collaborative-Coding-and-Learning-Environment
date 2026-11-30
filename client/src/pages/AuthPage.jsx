import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Code2,
  Eye,
  EyeOff,
  LockKeyhole,
  Play,
  ShieldCheck,
  Terminal,
  Users,
} from "lucide-react";
import { useApp } from "../App.jsx";
import { api } from "../services/api.js";
import { Avatar, Brand, Button, Alert, PrivacyNote, ThemeToggle } from "../components/ui.jsx";
import Tooltip from "../components/Tooltip.jsx";

export function AuthPage() {
  const { refresh } = useApp(),
    navigate = useNavigate(),
    location = useLocation();
  const [signup, setSignup] = useState(false),
    [config, setConfig] = useState(),
    [error, setError] = useState(() =>
      new URLSearchParams(location.search).get("signin") === "failed"
        ? "Google sign-in could not be completed. Try again with a Google or Google Workspace account."
        : "",
    ),
    [busy, setBusy] = useState(false),
    [showPassword, setShowPassword] = useState(false);
  const mfa = new URLSearchParams(location.search).has("mfa");
  useEffect(() => {
    api("/auth/config")
      .then(setConfig)
      .catch((error) => setError(error.message));
  }, []);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(
        signup ? "/auth/password/register" : mfa ? "/auth/mfa/login" : "/auth/password/login",
        fields,
      );
      await refresh();
      navigate("/rooms");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  const passwordField = (label, autocomplete) => (
    <label>
      {label}
      <span className="cn-password-field">
        <input
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete={autocomplete}
          required
          minLength={signup ? 8 : undefined}
          maxLength={128}
          placeholder={signup ? "At least 8 characters" : "Your CodeNest password"}
        />
        <Tooltip content={showPassword ? "Hide password" : "Show password"}>
          <button
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            onClick={() => setShowPassword((value) => !value)}
          >
            {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </Tooltip>
      </span>
    </label>
  );
  return (
    <div className="cn-auth">
      <header>
        <Brand />
        <div className="cn-auth-header-actions">
          <a className="cn-muted-link" href="/privacy">
            Privacy
          </a>
          <ThemeToggle compact />
        </div>
      </header>
      <main className="cn-auth-layout">
        <section className="cn-auth-story">
          <div className="cn-auth-kicker">
            <span>
              <Code2 size={15} />
            </span>
            CODENEST WORKSPACE
          </div>
          <h1>
            Learn Python.
            <br />
            <em>Build together.</em>
          </h1>
          <p>
            A focused shared editor, a thoughtful tutor, and reviewed missions that turn practice into
            progress.
          </p>
          <div className="cn-auth-promises">
            <span>
              <Users />
              Up to three learners in one private room
            </span>
            <span>
              <ShieldCheck />
              Optional AI runs on your device
            </span>
            <span>
              <Check />
              Reviewed missions work without AI
            </span>
          </div>
          <div className="cn-auth-preview" aria-label="Preview of the CodeNest Python workspace">
            <div className="cn-preview-bar">
              <span className="cn-preview-dots">
                <i />
                <i />
                <i />
              </span>
              <span>
                <LockKeyhole size={11} />
                Python practice
              </span>
              <span className="cn-preview-live">
                <i />
                Live room
              </span>
            </div>
            <div className="cn-preview-file">
              <Code2 size={13} />
              main.py<span>Shared</span>
            </div>
            <pre>
              <span className="code-muted"># A warm welcome for your team</span>
              {"\n"}
              <span className="code-keyword">def</span> <span className="code-function">greet</span>(name):
              {"\n    "}
              <span className="code-keyword">return</span>{" "}
              <span className="code-string">f"Hello, {"{name}"}!"</span>
              {"\n\n"}team = [<span className="code-string">"Waqar"</span>,{" "}
              <span className="code-string">"Suleman"</span>]{"\n"}
              <span className="code-keyword">for</span> name <span className="code-keyword">in</span> team:
              {"\n    "}
              <span className="code-function">print</span>(greet(name))
            </pre>
            <div className="cn-preview-console">
              <Terminal size={13} />
              <span>Hello, Waqar!</span>
              <Play size={12} />
            </div>
            <div className="cn-preview-footer">
              <div>
                <Avatar name="Waqar" index={0} online />
                <Avatar name="Suleman" index={1} online />
                <Avatar name="You" index={2} online />
              </div>
              <span>3 learners · all changes saved</span>
            </div>
          </div>
        </section>
        <section className="cn-auth-form">
          <div className="cn-auth-form-heading">
            <div className="cn-eyebrow">
              {mfa ? "ACCOUNT SECURITY" : signup ? "CREATE ACCOUNT" : "ACCOUNT SIGN IN"}
            </div>
            <h2>{mfa ? "Verify it’s you" : signup ? "Create your account" : "Sign in to CodeNest"}</h2>
            <p className="cn-muted">
              {mfa
                ? "Enter an authenticator code or an unused two-step recovery code."
                : signup
                  ? "Use Google or create an account with your name, email and password."
                  : "Continue to your rooms and learning progress."}
            </p>
          </div>
          <Alert>{error}</Alert>
          {!mfa && (
            <>
              <a
                className={`cn-google ${config?.googleConfigured ? "" : "disabled"}`}
                href={config?.googleConfigured ? "/api/v2/auth/google/start" : undefined}
                aria-disabled={!config?.googleConfigured}
              >
                <span aria-hidden="true" className="cn-google-g">
                  G
                </span>
                Continue with Google
              </a>
              {config && !config.googleConfigured && (
                <p className="cn-small">Google sign-in is not configured on this deployment yet.</p>
              )}
            </>
          )}
          {(!signup || mfa) && (
            <>
              <div className="cn-divider">{mfa ? "TWO-STEP VERIFICATION" : "OR USE YOUR PASSWORD"}</div>
              <form onSubmit={submit}>
                {!mfa && (
                  <>
                    <label>
                      Email address
                      <input
                        name="email"
                        type="email"
                        autoComplete="username"
                        required
                        placeholder="you@example.com"
                      />
                    </label>
                    {passwordField("Password", "current-password")}
                  </>
                )}
                <label>
                  {mfa ? "Authenticator or recovery code" : "Authenticator or recovery code (if enabled)"}
                  <input
                    name="code"
                    autoComplete="one-time-code"
                    required={mfa}
                    maxLength={32}
                    placeholder="Authenticator or recovery code"
                  />
                </label>
                <Button type="submit" primary className="cn-full" disabled={busy}>
                  {busy ? "Signing in…" : mfa ? "Verify & continue" : "Sign in"}
                  <ArrowRight size={16} />
                </Button>
              </form>
            </>
          )}
          {signup && (
            <>
              <div className="cn-divider">OR SIGN UP WITH EMAIL</div>
              <form onSubmit={submit}>
                <label>
                  Your name
                  <input
                    name="name"
                    autoComplete="name"
                    required
                    maxLength={32}
                    placeholder="How should we greet you?"
                  />
                </label>
                <label>
                  Email address
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    placeholder="you@example.com"
                  />
                </label>
                {passwordField("Create password", "new-password")}
                <p className="cn-small">Email verification is not available for password-only signup.</p>
                <Button type="submit" primary className="cn-full" disabled={busy}>
                  {busy ? "Creating account…" : "Create account"}
                  <ArrowRight size={16} />
                </Button>
              </form>
            </>
          )}
          {!mfa && (
            <>
              <p className="cn-auth-switch">
                {signup ? "Already learning here?" : "New to CodeNest?"}{" "}
                <button
                  onClick={() => {
                    setSignup(!signup);
                    setError("");
                  }}
                >
                  {signup ? "Sign in" : "Create an account"}
                </button>
              </p>
              {!signup && (
                <p className="cn-small">
                  New accounts can use Google or create a password. If you signed up with Google, sign in with
                  Google.
                </p>
              )}
            </>
          )}
          <PrivacyNote />
        </section>
      </main>
    </div>
  );
}
