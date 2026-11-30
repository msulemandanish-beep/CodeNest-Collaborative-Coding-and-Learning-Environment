import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { api } from "./services/api.js";
import { RoomsPage } from "./pages/RoomsPage.jsx";
import { RoomPage } from "./pages/RoomPage.jsx";
import { SetupPage } from "./pages/SetupPage.jsx";
import { ProgressPage } from "./pages/ProgressPage.jsx";
import { PrivacyPage } from "./pages/PrivacyPage.jsx";
import { AuthPage } from "./pages/AuthPage.jsx";
import { Brand, PageHeader, Button, Alert } from "./components/ui.jsx";
import { useTheme } from "./services/theme-state.js";
import "./styles/theme.css";

const AppContext = createContext();
export const useApp = () => useContext(AppContext);

export default function App() {
  const [data, setData] = useState(null),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState("");
  const [theme] = useTheme(),
    location = useLocation(),
    navigate = useNavigate();
  const refresh = useCallback(async () => {
    try {
      const next = await api("/me");
      setData(next);
      setError("");
      return next;
    } catch (error) {
      if (error.status === 401) setData(null);
      else setError(error.message);
      return null;
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    if (!data && /^\/room\//.test(location.pathname) && location.hash)
      sessionStorage.setItem("cn-pending-invite", location.pathname + location.hash);
    if (data) {
      const pending = sessionStorage.getItem("cn-pending-invite");
      if (pending) {
        sessionStorage.removeItem("cn-pending-invite");
        if (/^\/room\/[a-f0-9-]{36}#/.test(pending)) navigate(pending, { replace: true });
      }
    }
  }, [data, location.pathname, location.hash, navigate]);
  useEffect(() => {
    document.title =
      location.pathname === "/privacy"
        ? "Privacy · CodeNest"
        : location.pathname.startsWith("/room/")
          ? "Workspace · CodeNest"
          : location.pathname === "/progress"
            ? "Learning progress · CodeNest"
            : "CodeNest · Learn Python together";
  }, [location.pathname]);
  const logout = async (all = false) => {
    await api(all ? "/auth/logout-all" : "/auth/logout", {});
    setData(null);
    navigate("/login");
  };
  return (
    <AppContext.Provider value={{ data, refresh, logout }}>
      <div className="cn-app" data-theme={theme}>
        {location.pathname === "/privacy" ? (
          <PrivacyPage />
        ) : !loaded ? (
          <div className="cn-loading-screen">
            <Brand />
            <span className="cn-loading-orbit">
              <i />
              <i />
              <i />
            </span>
            <p role="status">Opening your workspace…</p>
          </div>
        ) : error ? (
          <>
            <PageHeader />
            <main className="cn-page">
              <Alert>{error}</Alert>
              <Button primary onClick={refresh}>
                Try again
              </Button>
            </main>
          </>
        ) : !data ? (
          <AuthPage />
        ) : (
          <Routes>
            <Route path="/rooms" element={<RoomsPage />} />
            <Route path="/room/:roomId/setup" element={<SetupPage />} />
            <Route path="/room/:roomId/learn" element={<RoomPage learning />} />
            <Route path="/room/:roomId" element={<RoomPage />} />
            <Route path="/progress" element={<ProgressPage />} />
            <Route path="*" element={<RoomsPage />} />
          </Routes>
        )}
      </div>
    </AppContext.Provider>
  );
}
