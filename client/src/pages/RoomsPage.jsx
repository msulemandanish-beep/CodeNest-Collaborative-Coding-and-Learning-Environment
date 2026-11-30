import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  LockKeyhole,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useApp } from "../App.jsx";
import { createRoom, joinRoom } from "../services/rooms.js";
import { AppSidebar, AppTopbar, Avatar, Button, Alert } from "../components/ui.jsx";
import { AccountDialog } from "../components/AccountDialog.jsx";

export function RoomsPage() {
  const { data, refresh, logout } = useApp(),
    navigate = useNavigate();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [settings, setSettings] = useState(false);
  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const room = await createRoom(data.user, new FormData(event.currentTarget).get("title"));
      await refresh();
      navigate(`/room/${room.roomId}#${room.fragment}`);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function join(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const url = new URL(new FormData(event.currentTarget).get("invite").trim(), location.origin);
      if (url.origin !== location.origin || !/^\/room\/[a-f0-9-]{36}$/.test(url.pathname))
        throw Error("Paste a full CodeNest invitation from this site.");
      await joinRoom(url.pathname.split("/")[2], data.user, url.hash.slice(1));
      await refresh();
      navigate(url.pathname + url.hash);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="cn-app-layout">
      <AppSidebar user={data.user} onAccount={() => setSettings(true)} onLogout={() => logout()} />
      <div className="cn-app-main">
        <AppTopbar title="Rooms">
          <Link className="cn-topbar-link" to="/progress">
            <BookOpen size={14} />
            Progress
          </Link>
          <span className="cn-environment-pill">
            <i />
            Private workspace
          </span>
        </AppTopbar>
        <main className="cn-room-home">
          <header className="cn-home-intro">
            <div>
              <div className="cn-eyebrow">YOUR WORKSPACES</div>
              <h1>Welcome, {data.user.name}.</h1>
              <p>Pick up where you left off, or make space for your next learning session.</p>
            </div>
            <div className="cn-home-stats">
              <div>
                <strong>{data.rooms.length}</strong>
                <span>{data.rooms.length === 1 ? "room" : "rooms"}</span>
              </div>
              <div>
                <strong>3</strong>
                <span>learners max</span>
              </div>
            </div>
          </header>
          <Alert>{error}</Alert>
          <div className="cn-room-choices">
            <section className="cn-room-choice-create">
              <div className="cn-choice-heading">
                <span className="cn-symbol">
                  <Plus size={19} />
                </span>
                <div>
                  <div className="cn-eyebrow">NEW WORKSPACE</div>
                  <h2>Create a room</h2>
                </div>
                <span className="cn-choice-number">01</span>
              </div>
              <p>
                A shared Python editor for you and up to two other learners. One file, one focused session.
              </p>
              <form onSubmit={create}>
                <label>
                  Room name
                  <input
                    name="title"
                    required
                    maxLength={50}
                    defaultValue="Python practice"
                    placeholder="e.g. Friday Python club"
                  />
                </label>
                <Button type="submit" primary disabled={busy}>
                  {busy ? "Creating…" : "Create room"}
                  <ArrowRight size={16} />
                </Button>
              </form>
              <div className="cn-choice-foot">
                <LockKeyhole size={12} />
                Invite-only · you control access
              </div>
            </section>
            <section>
              <div className="cn-choice-heading">
                <span className="cn-symbol secondary">
                  <Users size={19} />
                </span>
                <div>
                  <div className="cn-eyebrow">JOIN EXISTING</div>
                  <h2>Use an invitation</h2>
                </div>
                <span className="cn-choice-number">02</span>
              </div>
              <p>Paste a private invitation from your host to join their shared Python workspace.</p>
              <form onSubmit={join}>
                <label>
                  Invitation link
                  <input
                    name="invite"
                    required
                    type="text"
                    autoComplete="off"
                    placeholder="https://…/room/…#…"
                  />
                </label>
                <Button type="submit" disabled={busy}>
                  {busy ? "Joining…" : "Join room"}
                  <ArrowRight size={16} />
                </Button>
              </form>
              <div className="cn-choice-foot">
                <ShieldCheck size={12} />
                Only people with the link can request access
              </div>
            </section>
          </div>
          <section className="cn-recent">
            <div className="cn-recent-heading">
              <div>
                <div className="cn-eyebrow">RECENT</div>
                <h2>Your rooms</h2>
              </div>
              <span className="cn-small">
                {data.rooms.length} {data.rooms.length === 1 ? "workspace" : "workspaces"}
              </span>
            </div>
            {data.rooms.length ? (
              <div className="cn-room-list">
                <div className="cn-room-list-head">
                  <span>Workspace</span>
                  <span>Created</span>
                  <span>Access</span>
                  <span />
                </div>
                {data.rooms.slice(0, 8).map((room) => (
                  <Link className="cn-room-row" key={room.room_id} to={"/room/" + room.room_id}>
                    <span className="cn-room-row-icon">
                      <LockKeyhole size={16} />
                    </span>
                    <span className="cn-room-row-copy">
                      <b>Python workspace</b>
                      <small>Room {room.room_id.slice(0, 8)}</small>
                    </span>
                    <span className="cn-room-date">
                      <CalendarDays size={13} />
                      {new Date(room.created_at).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                    <span className="cn-room-access">
                      <i />
                      Private
                    </span>
                    <ArrowUpRight size={16} />
                  </Link>
                ))}
              </div>
            ) : (
              <div className="cn-empty-rooms">
                <span className="cn-empty-mark">
                  <LockKeyhole size={18} />
                </span>
                <div>
                  <b>No rooms yet</b>
                  <p>Create a room or ask your host for an invitation.</p>
                </div>
              </div>
            )}
          </section>
          <footer className="cn-home-footer">
            <div>
              <Avatar name={data.user.name} online />
              <span>
                Signed in as <strong>{data.user.email}</strong>
              </span>
            </div>
            <p>
              <ShieldCheck size={13} />
              Your room content is stored by CodeNest, not end-to-end encrypted.
            </p>
          </footer>
        </main>
      </div>
      {settings && <AccountDialog onClose={() => setSettings(false)} />}
    </div>
  );
}
