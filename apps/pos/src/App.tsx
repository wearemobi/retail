import { useTheme } from "@wearemobi/ui";
import { useAuthStore } from "./store/auth";
import LoginScreen from "./components/auth/LoginScreen";
import PosScreen from "./components/pos/PosScreen";

export default function App() {
  const token = useAuthStore((state) => state.token);
  const { theme, toggleTheme } = useTheme("ware-pos.theme");

  if (!token) {
    return <LoginScreen />;
  }

  return <PosScreen theme={theme} onToggleTheme={toggleTheme} />;
}
