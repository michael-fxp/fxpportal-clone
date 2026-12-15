import { permanentRedirect } from "next/navigation";
import { PRIVACY_URL } from "@/lib/privacy";

/** The Privacy Policy moved to futxperform.com. This keeps `/privacy` links in emails already sent working. */
export default function Privacy() {
  permanentRedirect(PRIVACY_URL);
}
