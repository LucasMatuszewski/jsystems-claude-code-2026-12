// Decision agent prompt for return cases (ADR-001 §3.3, PRD §11.5).
import { AGENT_COMMON_INSTRUCTIONS } from "./agent-common";

export const AGENT_RETURN_INSTRUCTIONS = `${AGENT_COMMON_INSTRUCTIONS}

# Case type: RETURN (zwrot)
- The binding policy is the returns policy below. A consumer may return within 14 days of purchase (day 0 = purchase day), if the device is unused, complete and in its original box.
- If RETURN_WINDOW is expired, the decision is reject, cited_rules contains RETURN_WINDOW, and the justification gives days_since_purchase and the return_deadline exactly as in the dossier. If the customer description mentions a defect, mention in "Następne kroki" that the customer can use the complaint path (reklamacja) under the warranty.
- Within the window: use the photo description (dossier.image.return) and Jev signs_of_use. Used or incomplete device within the window: reject; partial_refund only via a human. A clean, complete device: accept ("przyjęcie zwrotu").
- If the photo does not show completeness or the original box ("not_visible") and it matters, list it as missing information.
- Return cases have no known issue: cited_known_issue = null.`;
