import { Link } from "react-router-dom";
import { ArrowRight, Code2, Database, LockKeyhole, ShieldCheck } from "lucide-react";
import { Page } from "../components/ui.jsx";

export function PrivacyPage() {
  return (
    <Page
      wide
      back={null}
      eyebrow="PRIVACY & DATA"
      title="What CodeNest stores"
      intro="A plain-language overview of account, room, and local AI data. This page describes the current pilot and its limits."
    >
      <div className="cn-privacy-layout">
        <aside className="cn-privacy-index">
          <span className="cn-section-label">ON THIS PAGE</span>
          <a href="#account">Account & sign-in</a>
          <a href="#rooms">Rooms & shared code</a>
          <a href="#ai">Optional local AI</a>
          <a href="#limits">Storage & limits</a>
          <div className="cn-privacy-index-note">
            <ShieldCheck size={17} />
            <p>Privacy choices should be understandable before you create a room.</p>
          </div>
        </aside>
        <div className="cn-privacy-document">
          <div className="cn-privacy-callout">
            <ShieldCheck size={18} />
            <p>
              <b>Room content is not end-to-end encrypted.</b> CodeNest and authorized room members can read
              room content stored by the service. HTTPS protects it in transit.
            </p>
          </div>
          <section id="account">
            <div className="cn-privacy-section-icon">
              <LockKeyhole size={18} />
            </div>
            <div>
              <span className="cn-privacy-number">01</span>
              <h2>Account and sign-in</h2>
              <p>
                Google verifies your email when you choose Google sign-in. Email and profile details are
                encrypted by the application before they are stored in the account database. Passwords are
                processed with Argon2id; the password itself is never saved.
              </p>
              <p>
                Session cookies expire after seven days. Optional two-step verification includes single-use
                recovery codes. Signing out all devices revokes your other sessions.
              </p>
            </div>
          </section>
          <section id="rooms">
            <div className="cn-privacy-section-icon">
              <Code2 size={18} />
            </div>
            <div>
              <span className="cn-privacy-number">02</span>
              <h2>Rooms and shared code</h2>
              <p>
                Room names, Python code, challenges, reports and learning progress are stored as readable data
                in Cloudflare storage. Authorized room members and CodeNest’s service can read room content.
                Invitations are secret links; anyone who has a current invitation can join if a room has
                space.
              </p>
              <p>
                The service stores room membership, roles, timestamps, deadlines and connection details.
                Removing a member ends their room access but cannot erase copies they already viewed or
                downloaded.
              </p>
            </div>
          </section>
          <section id="ai">
            <div className="cn-privacy-section-icon">
              <ShieldCheck size={18} />
            </div>
            <div>
              <span className="cn-privacy-number">03</span>
              <h2>Optional local AI</h2>
              <p>
                The optional tutor model runs in your browser. Code used for local task generation and
                evaluation stays on your device. The model files are downloaded from their published hosting
                providers only after you choose to enable local AI. The shared room itself continues to sync
                with CodeNest.
              </p>
              <p>
                AI suggestions can be wrong. CodeNest validates generated reference solutions with isolated
                Python and labels reports as practice feedback, not certified assessments.
              </p>
            </div>
          </section>
          <section id="limits">
            <div className="cn-privacy-section-icon">
              <Database size={18} />
            </div>
            <div>
              <span className="cn-privacy-number">04</span>
              <h2>Storage and product limits</h2>
              <p>
                Rooms support one shared Python file. A new challenge replaces the previous submission and
                report. Export important code and save reports you need. Self-service account deletion and
                full room restore are not currently available.
              </p>
              <p>
                CodeNest does not include advertising or third-party analytics. Browser extensions,
                compromised devices, changed application code and authorized room members can expose content.
              </p>
            </div>
          </section>
          <Link className="cn-button" to="/rooms">
            Back to CodeNest
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </Page>
  );
}
