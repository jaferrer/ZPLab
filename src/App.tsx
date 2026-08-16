import { AppShell } from "./components/AppShell";
import { OdooBridge } from "./integrations/odooBridge";

export default function App() {
  return (
    <>
      <OdooBridge />
      <AppShell />
    </>
  );
}
