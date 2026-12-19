import { ChevronDown, CircleCheck, CircleHelp, CircleX, Clock3, FileText, Maximize2, TriangleAlert, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useRef, useState } from "react";
import type { Invoice, VerifiedQr } from "./api";

const zone = { timeZone: "Asia/Riyadh" };
const date = new Intl.DateTimeFormat("en-GB", { ...zone, dateStyle: "medium" });
const time = new Intl.DateTimeFormat("en-GB", { ...zone, timeStyle: "medium" });

export function riyadh(value: string | number) {
  const instant = new Date(value);
  return date.format(instant) + ", " + time.format(instant);
}

export function halalas(value: string) {
  const [whole = "", fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(2, "0"));
}

export function money(value: bigint) {
  return (value / 100n).toLocaleString("en-US") + "." + String(value % 100n).padStart(2, "0");
}

const outcomes = {
  CLEARED: { name: "Cleared", icon: CircleCheck, tone: "positive" },
  WARNING: { name: "Cleared with warnings", icon: TriangleAlert, tone: "caution" },
  REJECTED: { name: "Rejected", icon: CircleX, tone: "negative" },
  UNKNOWN: { name: "Unknown", icon: CircleHelp, tone: "caution" },
  PENDING: { name: "Pending", icon: Clock3, tone: "neutral" },
};

function QrInspection({ qr, icv }: { qr: VerifiedQr; icv: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { seller, vatNumber, timestamp, total, vat, invoiceHash } = qr.fields;
  const tags = [
    ["signature", "Signature"], ["publicKey", "Public key"], ["stampCertificateSignature", "Stamp certificate signature"],
  ] as const;
  const code = <QRCodeSVG value={qr.payload} size={384} level="M" marginSize={4}
    role="img" aria-label={"Stamped QR for SBX-" + icv} />;
  return <div className="qr-inspection">
    <button className="qr-preview" onClick={() => dialog.current?.showModal()}>
      {code}<span><Maximize2 size={15} /> Inspect QR</span>
    </button>
    <dialog ref={dialog} aria-label={"QR inspection for SBX-" + icv}>
      <div className="split"><h2>Invoice QR · SBX-{icv}</h2>
        <button aria-label="Close QR" onClick={() => dialog.current?.close()}><X /></button>
      </div>
      <div className="qr-large">{code}</div>
      <h3>Decoded fields</h3>
      <dl className="pairs">
        <dt>Seller</dt><dd><bdi dir="auto">{seller}</bdi></dd>
        <dt>VAT number</dt><dd>{vatNumber}</dd>
        <dt>Timestamp</dt><dd>{timestamp}</dd>
        <dt>Total</dt><dd>SAR {money(halalas(total))}</dd>
        <dt>VAT</dt><dd>SAR {money(halalas(vat))}</dd>
      </dl>
      <p>Invoice hash</p><code>{invoiceHash}</code>
      <p>Additional fields: {tags.filter(([key]) => qr.cryptographicFields.includes(key)).map(([, name]) => name).join(", ") || "None"}.</p>
      <p>Fields match the stamped invoice. Signature and trust chain not validated.</p>
    </dialog>
  </div>;
}

const qrIssues = {
  MISSING: "QR missing from the cleared invoice.",
  MALFORMED: "Invalid QR. The data could not be decoded.",
  MISMATCH: "Invalid QR. Fields do not match the invoice.",
};

function Details({ row }: { row: Invoice }) {
  const { icv, uuid, invoiceHash, pih, total, vat, codes, status, qr } = row;
  return <div className="invoice-details">
    <div>
      <h3>Invoice chain · ICV {icv}</h3>
      <dl className="identifiers">
        <dt>UUID</dt><dd><code>{uuid}</code></dd>
        <dt>Invoice hash</dt><dd><code>{invoiceHash}</code></dd>
        <dt>Previous hash (PIH)</dt><dd><code>{pih}</code></dd>
      </dl>
    </div>
    <div>
      <h3>Amount breakdown</h3>
      <dl className="pairs">
        <dt>Net</dt><dd>SAR {money(halalas(total) - halalas(vat))}</dd>
        <dt>VAT (15%)</dt><dd>SAR {money(halalas(vat))}</dd>
        <dt>Total</dt><dd><strong>SAR {money(halalas(total))}</strong></dd>
      </dl>
      <h3>Validation</h3>
      <p>{status === "CLEARED" ? codes.length ? "Passed with warnings" : "Passed without warnings"
        : status === "UNKNOWN" ? "Outcome uncertain. Generation paused for review."
        : status === "PENDING" ? "Awaiting clearance." : "Clearance rejected."}</p>
      {codes.length > 0 && <ul>{codes.map((code, index) => <li key={index}><code>{code}</code></li>)}</ul>}
    </div>
    {qr?.status === "VERIFIED" ? <QrInspection icv={icv} qr={qr} /> :
      <p className="qr-note">{qr ? qrIssues[qr.status] : "QR available only after clearance."}</p>}
  </div>;
}

export default function InvoiceRow({ row }: { row: Invoice }) {
  const [open, setOpen] = useState(false);
  const { icv, total, vat, status, codes, issuedAt, qr } = row;
  const { name, icon: Icon, tone } = outcomes[status === "CLEARED" && codes.length ? "WARNING" : status];
  return <li>
    <button className="ledger-grid ledger-row" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="number"><FileText size={18} />SBX-{icv}</span>
      <time dateTime={issuedAt}>{riyadh(issuedAt)}<span className="sr-only"> Riyadh</span></time>
      <span className="clearance"><span className={"badge " + tone}><Icon size={15} />{name}</span>
        {qr && qr.status !== "VERIFIED" && <span className="qr-warning">QR {qr.status === "MISSING" ? "missing" : "invalid"}</span>}
      </span>
      <span className="vat"><span>VAT </span>SAR {money(halalas(vat))}</span>
      <strong className="total"><span className="sr-only">Total </span>SAR {money(halalas(total))}</strong>
      <ChevronDown className="chevron" size={18} />
    </button>
    {open && <Details row={row} />}
  </li>;
}
