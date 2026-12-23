"use client";

import { ChevronLeft, ChevronRight, CircleAlert, FilePlus2, Link2, Plus, RefreshCw, ShieldCheck, Unlink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Throttled, generate, historyPage, readChain, verifyChain, type Chain, type History } from "./api";
import AppSidebar from "./AppSidebar";
import InvoiceOverview from "./InvoiceOverview";
import InvoiceRow, { riyadh } from "./InvoiceRow";

const uncertain = "Outcome uncertain. Generation paused for review.";
const unavailable = "Invoice history unavailable. Refresh to check for updates.";
const marker = "fatoora:unconfirmed";
const integrityMarker = "fatoora:integrity-hold";

type Operation = "loading" | "refreshing" | "generating" | "verifying";
type Verification = Chain & { at: number | null };

function chainText(result: Verification | null) {
  if (!result) return "Check the hashes and links between issued invoices.";
  const stamp = result.at === null ? "Previous check" : riyadh(result.at) + " Riyadh";
  if (!result.ok) return "First mismatch at ICV " + result.brokenIcv + " · " + result.checked + " checked · " + stamp;
  if (!result.checked) return "No invoices to verify · " + stamp;
  return result.checked + (result.checked === 1 ? " invoice checked" : " invoices checked") + " · " + stamp;
}

export default function Dashboard({ generationEnabled }: { generationEnabled: boolean }) {
  const [history, setHistory] = useState<History>();
  const [pages, setPages] = useState([""]);
  const [busy, setBusy] = useState<Operation | null>("loading");
  const [chain, setChain] = useState<Verification | null>(null);
  const [unchecked, setUnchecked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [hold, setHold] = useState("");
  const [unconfirmed, setUnconfirmed] = useState(false);
  const summary = useRef<HTMLParagraphElement>(null);
  const chainPanel = useRef<HTMLDivElement>(null);
  const ledger = useRef<HTMLHeadingElement>(null);
  const locked = useRef(false);

  useEffect(() => {
    let active = true;
    // Defer the initial read so Strict Mode's discarded mount never dispatches it.
    void Promise.resolve().then(async () => {
      if (!active) return;
      // Restore only a refusal, never a cached permission to generate.
      try {
        const saved = sessionStorage.getItem(integrityMarker);
        if (saved) {
          const report = readChain(JSON.parse(saved));
          if (!report.ok) setChain({ ...report, at: null });
          else setUnchecked(true);
        }
      } catch { setUnchecked(true); }
      try {
        const data = await historyPage();
        if (active) {
          setHistory(data);
          setHold(issuanceHold(data));
          if (sessionStorage.getItem(marker)) setUnconfirmed(true);
        }
      } catch (failure) {
        if (active) setError(failure instanceof Throttled ? failure.message : unavailable);
      } finally {
        if (active) setBusy(null);
      }
    });
    return () => { active = false; };
  }, []);

  const broken = chain?.ok === false;
  const paused = broken || unchecked;
  const problem = [error, unconfirmed ? "Service unavailable. Check history before starting a new request. Do not resubmit." : "", hold]
    .filter(Boolean).join(" ");
  useEffect(() => {
    if (!busy && (problem || paused)) (problem ? summary : chainPanel).current?.focus();
  }, [busy, problem, paused]);

  function recordCheck(result: Chain | null) {
    setUnchecked(!result);
    if (result) setChain({ ...result, at: Date.now() });
    try {
      if (result?.ok) sessionStorage.removeItem(integrityMarker);
      else if (result || !broken) sessionStorage.setItem(integrityMarker, JSON.stringify(result));
    } catch {
      // A storage policy must not clear a refusal or break read-only controls.
      setUnchecked(true);
    }
  }

  async function run(operation: Operation, action: () => Promise<void>) {
    if (busy || locked.current || (operation === "generating" && (!generationEnabled || paused))) return;
    locked.current = true;
    setBusy(operation);
    setNotice("");
    setError("");
    if (!broken) setChain(null);
    try {
      await action();
    } catch (failure) {
      if (operation === "verifying") recordCheck(null);
      if (failure instanceof Throttled) setError(failure.message);
      else if (operation !== "verifying") setError(previous => [previous, unavailable].filter(Boolean).join(" "));
    } finally {
      locked.current = false;
      setBusy(null);
    }
  }

  async function read(stack: string[]) {
    const data = await historyPage(stack.at(-1));
    setHistory(data);
    setPages(stack);
    if (stack.length === 1) setHold(issuanceHold(data));
    return data;
  }

  function refresh(stack = [""]) {
    void run("refreshing", async () => {
      await read(stack);
      if (stack.length === 1 && unconfirmed) {
        sessionStorage.removeItem(marker);
        setUnconfirmed(false);
        setNotice("History refreshed. Review the latest outcome before generating a different invoice.");
      } else setNotice("History refreshed.");
      if (stack.length !== pages.length) ledger.current?.focus();
    });
  }

  async function issue() {
    let result;
    try {
      sessionStorage.setItem(marker, "pending");
      result = await generate();
      sessionStorage.removeItem(marker);
    } catch {
      setUnconfirmed(true);
      await read([""]);
      return;
    }
    if (result instanceof Throttled) {
      setError(result.message);
      return;
    }
    if (typeof result === "object" && "integrity" in result) {
      recordCheck(result.integrity);
      return;
    }
    if (result === "disabled") {
      setError("Generation unavailable on this server. You can still inspect invoice history.");
      return;
    }
    if (result === "quota") {
      setError("Daily quota exhausted. The shared limit is 100 invoices per rolling 24 hours.");
      // The endpoint supplies no Retry-After. Read the boundary record only on 429.
      const boundary = (await historyPage("", 100)).invoices[99];
      if (boundary) setError("Daily quota exhausted. Next slot expected " +
        riyadh(Date.parse(boundary.issuedAt) + 86400000) + " Riyadh.");
      return;
    }
    if (result === "conflict") {
      setError("Another request is active or awaiting review. Check the latest invoice first.");
    } else {
      if (result.status === "UNKNOWN") setHold(uncertain);
      if (result.status === "PENDING") setHold("Clearance pending. Refresh history before generating another sample.");
      setNotice("SBX-" + result.icv + " · " + result.status.toLowerCase());
    }
    await read([""]);
  }

  const ChainIcon = paused ? Unlink : chain?.checked ? ShieldCheck : Link2;
  const next = history?.nextCursor;
  const pending = busy !== null;
  return <AppSidebar readOnly={!generationEnabled} action={
        <button className="primary" disabled={!generationEnabled || pending || !history || !!hold || unconfirmed || paused}
          onClick={() => void run("generating", issue)}>
          <Plus size={20} />{busy === "generating" ? "Generating invoice…" : "Generate sample invoice"}
        </button>
      }>
      <div className="sr-only" role="status">{busy ? busy + "…" : notice}</div>
      <div>
        {problem && <p ref={summary} tabIndex={-1} className="problem" role="alert"><CircleAlert size={18} />{problem}</p>}
        <div id="integrity" ref={chainPanel} tabIndex={-1} className={"chain split " + (paused ? "negative" : chain?.checked ? "positive" : "neutral")}>
          <div className="chain-info" aria-live="polite"><ChainIcon size={23} />
            <div><h2>{unchecked ? "Chain verification unavailable" : broken ? "Chain integrity failed" : chain?.checked ? "Chain verified" : "Chain integrity"}</h2>
              {(!unchecked || broken) && <p>{busy === "verifying" ? "Checking stored invoices…" : chainText(chain)}</p>}
              {paused && <p>Generation paused. Contact the operator, then verify again.</p>}</div>
          </div>
          <button disabled={pending} onClick={() => void run("verifying", async () => {
            recordCheck(await verifyChain());
          })}><ShieldCheck size={17} />{busy === "verifying" ? "Verifying…" : "Verify chain"}</button>
        </div>
      </div>
      {history && <InvoiceOverview rows={history.invoices} page={pages.length} />}
      <section aria-labelledby="history">
        <div className="split history-tools">
          <h2 ref={ledger} id="history" tabIndex={-1}>Invoice history</h2>
          <button disabled={pending} onClick={() => refresh()}><RefreshCw size={16} />
            {busy === "refreshing" ? "Refreshing…" : "Refresh"}</button>
        </div>
        <div className="ledger" aria-busy={pending}>
          {history?.invoices.length ? <>
            <div className="ledger-grid columns" aria-hidden="true">
              <span>Invoice</span><span>Issued (Riyadh)</span><span>Clearance</span><span>VAT</span><span>Total incl. VAT</span>
            </div>
            <ul>{history.invoices.map(row => <InvoiceRow key={row.uuid} row={row} />)}</ul>
            <div className="split pagination">
              <span>Page {pages.length} · Newest first</span>
              <div>
                <button aria-label="Previous page" disabled={pending || pages.length === 1}
                  onClick={() => refresh(pages.slice(0, -1))}><ChevronLeft size={18} /></button>
                <button aria-label="Next page" disabled={pending || !next}
                  onClick={() => next && refresh([...pages, next])}><ChevronRight size={18} /></button>
              </div>
            </div>
          </> : <div className="empty">
            <FilePlus2 size={32} strokeWidth={1.5} />
            <h3>{history ? (generationEnabled ? "Generate your first sample" : "No sample invoices yet") : pending ? "Loading invoices…" : "History unavailable"}</h3>
            <p>{history ? (generationEnabled ? "Open an invoice to inspect its clearance, hashes and QR." :
              "Refresh to check for new invoices from the sandbox operator.") :
              pending ? "Reading shared sandbox history." : "Use Refresh to load invoices again."}</p>
          </div>}
        </div>
      </section>
      <footer className="split">
        <p>Shared limit: 100 invoices per rolling 24 hours · All times in Riyadh (UTC+3)</p>
      </footer>
    </AppSidebar>;
}

function issuanceHold(data: History) {
  const latest = data.invoices[0];
  if (latest?.status === "UNKNOWN") return uncertain;
  if (latest?.status === "PENDING") return "Clearance pending. Refresh history before generating another sample.";
  return "";
}
