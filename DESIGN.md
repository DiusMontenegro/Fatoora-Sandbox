# Fatoora Sandbox · DESIGN
UI activated • Rev 3 • proposed • PRD-08-001

## 1. Journey
A hiring manager should see a genuine clearance, inspect its QR and follow the hash link in under a minute on a warm instance. No sign-in, setup wizard, marketing hero or fabricated success. Keep a recording link available during outages.

## 2. Direction
Use the existing Design MAX tokens. White canvas, ink text, hairline dividers, restrained emerald for verified results. Leave the government logo out. Place “Sandbox · Synthetic invoices” beside the title. Say “Test data only. No legal or tax effect.”

## 3. Foundations
Base 16 px, title 28 px, 8 px spacing scale, 12 px corners, 44 px controls. Right-align money in tabular numerals. Monospace identifiers may wrap in details. Use SAR with two decimals and show Riyadh time with a timezone label.

## 4. Shell
At / use a 1120 px centered column. Header, disclosure, primary Generate sample invoice button, secondary Verify chain button, last verification result with time, newest-first history, then limits and source links. Below 720 px stack actions and use cards. No horizontal page overflow at 360 px.

## 5. Invoice details
Show ICV, issued time, amount, VAT and status. Expand inline for UUID, hash, PIH, readable validation codes and a locally rendered QR with quiet zone. Offer enlarged view and text equivalent. Arabic seller names use automatic text direction. No third-party QR service.

## 6. State contract

T10 · PRD-08-002: show “Read-only demo” beside the sandbox disclosure, with visible text explaining that sample generation is disabled. Disable generation wherever offered; do not suggest creating an invoice in the read-only empty state. Never flash an enabled action while loading. Keep existing rows, QR, paging, refresh and chain verification usable. Announce temporary throttling separately from the daily quota, do not silently retry and retain integrity and uncertain-outcome warnings. The controlled interactive experience remains available when explicitly enabled.
Empty → “Generate your first sample”. Busy → disable repeat clicks and announce progress. Show Cleared, Cleared with warnings, Rejected, Pending and Unknown with text and icons. Unknown → “Outcome uncertain. Generation paused for review.” 409 refreshes history, 429 shows next available time, 503 preserves existing rows. A broken chain names the first mismatch. A new issuance invalidates a prior OK badge. Distinguish integrity from clearance.

T09 P11 integrity hold: a failed check or server integrity refusal disables Generate and announces the hold, first known mismatch and operator next step. Refresh, paging, QR and details must remain usable. Do not dismiss the hold on navigation, refresh or a failed recheck; re-enable only after successful revalidation and clearance of other holds. Verify mobile, tablet and desktop. Review any changed broken-state images separately on both platforms; never replace approved references without explicit approval.

## 7. Accessibility
Native controls, visible focus, keyboard expansion with aria-expanded, polite live updates, error summary with focus, reduced motion, contrast ≥4.5:1 for normal text. No essential information conveyed by color. Verify 200% zoom and screen-reader labels.

## 8. Evidence

T10: test read-only populated and empty views, unavailable and throttled reads, keyboard, accessibility and 360 px reflow. Capture read-only states at 390, 768 and 1440 px on Windows and Ubuntu. Keep the 42 existing comparisons, assertions and 0.001 tolerance. Review candidates outside approved paths. Explicit human approval is required before including any new or changed image.
T09 Linux parity uses the same five dashboard states at 390×844, 768×1024 and 1440×900. Review typography, wrapping, status visibility and overflow independently on Linux. Preserve Windows references and the existing 0.1% pixel-difference limit.

T08 captures 390×844 and 1440×900 at fixed time with seeded offline responses. Check empty, success, expanded warning, broken chain and unknown states. Use axe plus keyboard walkthrough and phone scan. Approve screenshots outside gates. T09 records warm/cold timings including provider wake time. An upstream cold start may precede any app HTML.
