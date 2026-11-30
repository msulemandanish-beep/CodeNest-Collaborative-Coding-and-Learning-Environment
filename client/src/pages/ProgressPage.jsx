import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, CircleDashed, Clock, LockKeyhole, Target, Users } from "lucide-react";
import { missions } from "../../../shared/missions.mjs";
import { useApp } from "../App.jsx";
import { readProgress } from "../services/progress.js";
import { createRoom } from "../services/rooms.js";
import { AppSidebar, AppTopbar, Button, Alert } from "../components/ui.jsx";
import { IndividualDialog } from "../components/MissionDialog.jsx";
import { AccountDialog } from "../components/AccountDialog.jsx";

export function ProgressPage() {
  const { data, refresh, logout } = useApp(),
    navigate = useNavigate();
  const [progress, setProgress] = useState({}),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [individual, setIndividual] = useState(),
    [settings, setSettings] = useState(false);
  useEffect(() => {
    readProgress(data.user, data.progress)
      .then(setProgress)
      .catch((error) => setError(error.message));
  }, [data.progress]);
  async function start(mission) {
    setBusy(true);
    setError("");
    try {
      const room = await createRoom(data.user, mission.title, [mission.starter]);
      await refresh();
      sessionStorage.setItem("cn-mission:" + room.roomId, mission.id);
      navigate(`/room/${room.roomId}#${room.fragment}`);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  const values = Object.values(progress),
    complete = values.filter((value) => value.checkPassed).length,
    teamPassed = values.filter((value) => value.teamPassed).length,
    attempts = values.reduce((total, value) => total + (value.attempts || 0), 0);
  return (
    <div className="cn-app-layout">
      <AppSidebar
        active="progress"
        user={data.user}
        onAccount={() => setSettings(true)}
        onLogout={() => logout()}
      />
      <div className="cn-app-main">
        <AppTopbar title="Learning progress">
          <span className="cn-environment-pill">
            <LockKeyhole size={12} />
            Private to your account
          </span>
        </AppTopbar>
        <main className="cn-progress-page">
          <header className="cn-progress-hero">
            <div>
              <div className="cn-eyebrow">LEARNING PROGRESS</div>
              <h1>Your Python learning</h1>
              <p>Small, reviewed missions. Visible progress. Your own pace.</p>
            </div>
            <div className="cn-progress-ring" style={{ "--progress": `${complete * 10}%` }}>
              <div>
                <strong>{complete}</strong>
                <span>of 10 passed</span>
              </div>
            </div>
          </header>
          <Alert>{error}</Alert>
          <div className="cn-progress-metrics">
            <article>
              <span className="cn-metric-icon">
                <Target size={18} />
              </span>
              <div>
                <span>Individual checks</span>
                <strong>
                  {complete}
                  <small> / 10</small>
                </strong>
              </div>
              <progress value={complete} max={10} />
            </article>
            <article>
              <span className="cn-metric-icon">
                <Users size={18} />
              </span>
              <div>
                <span>Shared fixes</span>
                <strong>
                  {teamPassed}
                  <small> / 10</small>
                </strong>
              </div>
              <p>Completed with a team</p>
            </article>
            <article>
              <span className="cn-metric-icon">
                <CircleDashed size={18} />
              </span>
              <div>
                <span>Practice attempts</span>
                <strong>{attempts}</strong>
              </div>
              <p>Every run is useful practice</p>
            </article>
          </div>
          <div className="cn-curriculum-heading">
            <div>
              <div className="cn-eyebrow">REVIEWED CURRICULUM</div>
              <h2>Python foundations</h2>
              <p>Start with a mission, test your shared fix, then try the private individual check.</p>
            </div>
            <span className="cn-small">10 short missions</span>
          </div>
          <div className="cn-curriculum">
            {missions.map((mission) => {
              const value = progress[mission.id],
                passed = value?.checkPassed;
              return (
                <article
                  className={`${passed ? "passed" : value?.teamPassed ? "started" : ""}`}
                  key={mission.id}
                >
                  <div className="cn-mission-top">
                    <span>{mission.id.padStart(2, "0")}</span>
                    <span>
                      <Clock size={12} />
                      {mission.minutes} min
                    </span>
                  </div>
                  <div className="cn-eyebrow">{mission.concept}</div>
                  <h2>{mission.title}</h2>
                  <p>{mission.brief}</p>
                  <div className={`cn-mission-result ${passed ? "passed" : ""}`}>
                    {passed ? (
                      <>
                        <CheckCircle2 size={15} />
                        Individual check passed
                      </>
                    ) : value?.teamPassed ? (
                      <>
                        <CircleDashed size={15} />
                        Shared fix passed · try your check
                      </>
                    ) : (
                      <>
                        <CircleDashed size={15} />
                        Not checked yet
                      </>
                    )}
                  </div>
                  <div className="cn-mission-card-actions">
                    <Button primary disabled={busy} onClick={() => start(mission)}>
                      Practise
                      <ArrowRight size={14} />
                    </Button>
                    <Button onClick={() => setIndividual(mission)}>Individual check</Button>
                  </div>
                </article>
              );
            })}
          </div>
        </main>
      </div>
      {individual && <IndividualDialog mission={individual} onClose={() => setIndividual(null)} />}
      {settings && <AccountDialog onClose={() => setSettings(false)} />}
    </div>
  );
}
