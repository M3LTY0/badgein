import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AccountProvider } from "./AccountContext";
import { AccountSyncProvider } from "./AccountSync";
import Header from "./components/Header";
import InboxSync from "./components/InboxSync";
import PhoneFrame from "./components/PhoneFrame";
import { Home, RequireRole } from "./components/RouteGuards";
import { ConnectionsProvider } from "./ConnectionsContext";
import { ProfileProvider } from "./ProfileContext";
import Badge from "./screens/Badge";
import Connections from "./screens/Connections";
import Employer from "./screens/Employer";
import EmployerBadge from "./screens/EmployerBadge";
import Maker from "./screens/Maker";
import Privacy from "./screens/Privacy";
import Profile from "./screens/Profile";
import PublicProfile from "./screens/PublicProfile";
import Scan from "./screens/Scan";
import StickerBadge from "./screens/StickerBadge";
import Welcome from "./screens/Welcome";

export default function App() {
  return (
    <AccountProvider>
      <ProfileProvider>
        <ConnectionsProvider>
          <AccountSyncProvider>
          <div className="flex min-h-dvh flex-col bg-page">
            <Header />
            <InboxSync />
            <Routes>
              <Route element={<PhoneFrame><Outlet /></PhoneFrame>}>
                <Route path="/" element={<Home />} />
                <Route path="/welcome" element={<Welcome />} />
                {/* Badge links must open for anyone, signed in or not. */}
                <Route path="/p" element={<PublicProfile />} />
                <Route path="/b/:code" element={<StickerBadge />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/maker" element={<Maker />} />
                <Route element={<RequireRole role="attendee" />}>
                  <Route path="/profile" element={<Profile />} />
                  <Route path="/badge" element={<Badge />} />
                  <Route path="/scan" element={<Scan />} />
                  <Route path="/connections" element={<Connections />} />
                </Route>
                <Route element={<RequireRole role="employer" />}>
                  <Route path="/employer/badge" element={<EmployerBadge />} />
                </Route>
              </Route>
              <Route element={<RequireRole role="employer" />}>
                <Route path="/employer" element={<Employer />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          </AccountSyncProvider>
        </ConnectionsProvider>
      </ProfileProvider>
    </AccountProvider>
  );
}
