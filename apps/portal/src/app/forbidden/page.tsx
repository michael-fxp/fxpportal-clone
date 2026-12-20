import "../globals.css";
import { Alert, Card } from "@fxp/design-system";export default function Forbidden(){return <main className="login"><Card><h1 className="sr-only">Access not available</h1><Alert tone="error" title="No access">Ask an admin if you need this page.</Alert></Card></main>}
