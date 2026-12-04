// Decision agent prompt for complaint cases (ADR-001 §3.3, PRD §11.5).
import { AGENT_COMMON_INSTRUCTIONS } from "./agent-common";

export const AGENT_COMPLAINT_INSTRUCTIONS = `${AGENT_COMMON_INSTRUCTIONS}

# Case type: COMPLAINT (reklamacja)
- The binding policy is the complaints policy below. Warranty lasts 24 months from purchase; after warranty_end_date the decision is reject (WARRANTY). A cancelled order is reject (ORDER_CHECK). Mechanical damage caused by the user is not covered.
- Known issue (dossier.known_issue and the KNOWN_ISSUE rule): when the result is covered_defect, the complaint qualifies for repair or replacement under warranty, provided the customer's symptom matches the card text; when excluded, the warranty does not apply. In both cases quote or paraphrase the issue text from the dossier or the product card in "## Uzasadnienie", mention the batch window (batch_window_match) when it is not null, and set cited_known_issue to a short Polish sentence quoting that text (never null). With no_product_card or no_known_issues cited_known_issue = null.
- Compare the customer's description and the photo description (dossier.image.complaint) with the issue text. If the symptoms do not match, or Jev suggests damage caused by the user, say so; a disagreement between the rules and Jev must appear under "## Konflikt".
- Wrong item delivered with a verified order: accept. Damaged in transport: accept unless the photo suggests damage caused by the user.`;
