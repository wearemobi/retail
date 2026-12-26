import { PinModal, type PinModalProps } from "@wearemobi/satellite";
import { loginWithPin, resolveTenantId } from "../../lib/api";
import { useAuthStore } from "../../store/auth";

export { PIN_MIN_LENGTH, PIN_MAX_LENGTH, isValidPinLength } from "@wearemobi/satellite";

export default function PosPinModal(
  props: Omit<PinModalProps, "tenantId" | "onLoginSuccess" | "loginWithPin" | "accentColor">,
) {
  const login = useAuthStore((state) => state.login);
  return (
    <PinModal
      {...props}
      tenantId={resolveTenantId()}
      accentColor="retail"
      loginWithPin={loginWithPin}
      onLoginSuccess={login}
    />
  );
}
