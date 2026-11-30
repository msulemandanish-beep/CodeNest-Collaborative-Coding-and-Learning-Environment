import { useState } from "react";
import { KeyRound, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { useApp } from "../App.jsx";
import { api } from "../services/api.js";
import { random, unbase64 } from "../../../shared/crypto.mjs";
import { Avatar, Modal, Button, Alert, download } from "./ui.jsx";

function base32(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0,
    value = 0,
    out = "";
  for (const byte of unbase64(secret)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

export function AccountDialog({ onClose }) {
  const { data, refresh, logout } = useApp(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [mfa, setMfa] = useState(""),
    [recovery, setRecovery] = useState([]);
  async function submit(event, path) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api(path, {
        ...Object.fromEntries(new FormData(event.currentTarget)),
        ...(path === "/account/mfa" ? { secret: mfa } : {}),
      });
      if (result.recoveryCodes) setRecovery(result.recoveryCodes);
      if (path.endsWith("/disable")) setRecovery([]);
      await refresh();
      setNotice("Your account settings were saved. Reopen any room after changing sign-in security.");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Your account" eyebrow="ACCOUNT SETTINGS" onClose={onClose}>
      <div className="cn-account-profile">
        <Avatar name={data.user.name} online />
        <div>
          <strong>{data.user.name}</strong>
          <span>{data.user.email}</span>
        </div>
        <span className="cn-account-secure">
          <ShieldCheck size={12} />
          Secured
        </span>
      </div>
      <Alert>{error}</Alert>
      {notice && (
        <p role="status" className="cn-success">
          {notice}
        </p>
      )}
      <section className="cn-settings-section">
        <div className="cn-settings-title">
          <UserRound size={16} />
          <div>
            <h3>Profile</h3>
            <p>How your name appears to your team.</p>
          </div>
        </div>
        <form onSubmit={(event) => submit(event, "/account/profile")}>
          <label>
            Display name
            <input name="name" required maxLength={32} defaultValue={data.user.name} />
          </label>
          <Button type="submit" disabled={busy}>
            Save name
          </Button>
        </form>
      </section>
      <details className="cn-settings-section">
        <summary>
          <KeyRound size={16} />
          <span>{data.user.hasPassword ? "Change password" : "Add a password"}</span>
          <i />
        </summary>
        <p className="cn-small">
          Choose a password of 8 to 128 characters. Sign in again first if your last authentication was more
          than ten minutes ago. This signs out other sessions.
        </p>
        <form onSubmit={(event) => submit(event, "/account/password")}>
          <label>
            New password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
            />
          </label>
          <Button type="submit" disabled={busy}>
            Save password
          </Button>
        </form>
      </details>
      <details className="cn-settings-section">
        <summary>
          <ShieldCheck size={16} />
          <span>Two-step verification {data.user.hasMfa ? "· enabled" : ""}</span>
          <i />
        </summary>
        {data.user.hasMfa ? (
          <p className="cn-small">
            Your authenticator is required for password and Google sign-in. Keep its backup safe.
          </p>
        ) : (
          <>
            <p className="cn-small">
              Add an authenticator such as Google Authenticator. This requires a recent sign-in.
            </p>
            {!mfa ? (
              <Button onClick={() => setMfa(random(20))}>Set up authenticator</Button>
            ) : (
              <>
                <label>
                  Authenticator setup key
                  <input readOnly value={base32(mfa)} aria-label="Authenticator setup key" />
                </label>
                <p className="cn-small">
                  Add this key to your authenticator as a time-based account named CodeNest. Keep an
                  authenticator backup before enabling.
                </p>
                <form onSubmit={(event) => submit(event, "/account/mfa")}>
                  <label>
                    Authenticator code
                    <input
                      name="code"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      required
                      maxLength={6}
                    />
                  </label>
                  <Button type="submit" disabled={busy}>
                    Enable two-step verification
                  </Button>
                </form>
              </>
            )}
          </>
        )}
      </details>
      {recovery.length > 0 && (
        <section className="cn-settings-section cn-recovery-section">
          <h3>Save your recovery codes</h3>
          <p className="cn-small">
            Each code replaces your authenticator once. Save these now; CodeNest cannot show them again.
          </p>
          <textarea aria-label="Two-step recovery codes" readOnly rows={8} value={recovery.join("\n")} />
          <Button
            onClick={() =>
              download(
                "codenest-two-step-recovery.txt",
                `CodeNest two-step recovery codes\n${data.user.email}\n\n${recovery.join("\n")}\n\nEach code works once. Keep private.`,
              )
            }
          >
            Save recovery codes
          </Button>
        </section>
      )}
      {data.user.hasMfa && (
        <details className="cn-settings-section">
          <summary>
            <ShieldCheck size={16} />
            <span>Turn off two-step verification</span>
            <i />
          </summary>
          <p className="cn-small">
            Requires a recent sign-in and a fresh authenticator code or unused recovery code. Other sessions
            will be signed out.
          </p>
          <form onSubmit={(event) => submit(event, "/account/mfa/disable")}>
            <label>
              Authenticator or recovery code
              <input name="code" autoComplete="one-time-code" required maxLength={32} />
            </label>
            <Button type="submit" disabled={busy}>
              Turn off two-step verification
            </Button>
          </form>
        </details>
      )}
      <div className="cn-settings-section cn-signout-section">
        <Button onClick={() => logout(true)}>
          <LogOut size={15} />
          Sign out all devices
        </Button>
        <p className="cn-small">Your room data is stored by CodeNest so it can sync with your team.</p>
      </div>
    </Modal>
  );
}
