import { CircleCheck, Files, ReceiptText, Percent } from "lucide-react";
import { useState, type ComponentProps } from "react";
import type { Invoice } from "./api";
import { halalas, money } from "./InvoiceRow";

// Adapted from shadcn/ui Dashboard 01's Card slots. Colors and spacing use Design MAX.
function Card(props: ComponentProps<"div">) {
  return <div data-slot="card" {...props} />;
}

function runningTotals(rows: Invoice[], amounts: boolean) {
  let issued = 0n;
  let cleared = 0n;
  return rows.toReversed().map(row => {
    const value = amounts ? halalas(row.total) : 1n;
    issued += value;
    if (row.status === "CLEARED") cleared += value;
    return { uuid: row.uuid, icv: row.icv, issued, cleared };
  });
}

function Activity({ rows }: { rows: Invoice[] }) {
  const [amounts, setAmounts] = useState(true);
  const [hover, setHover] = useState<number>();
  const points = runningTotals(rows, amounts);
  const latest = points.at(-1);
  if (!latest) return null;
  const selected = points[hover ?? -1] ?? latest;
  const format = (value: bigint) => amounts ? "SAR " + money(value) : String(value);
  const x = (index: number) => 1000 * index / (points.length - 1);
  const y = (value: bigint) => 142 - 130 * Number(value) / Number(latest.issued || 1n);
  const series = (key: "issued" | "cleared") => {
    const path = points.map((point, i) => (i ? "L" : "M") + x(i) + "," + y(point[key])).join(" ");
    return <g className={key}>
      <path d={path + " V142 H0 Z"} fill={"url(#" + key + "-fill)"} />
      <path d={path} stroke="currentColor" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
    </g>;
  };
  return <Card className="activity">
    <div className="split">
      <div><h2>Invoice activity</h2><p>Running totals on this page, oldest to newest</p></div>
      <div className="switcher" role="group" aria-label="Chart measure">
        <button aria-pressed={amounts} onClick={() => setAmounts(true)}>Amount</button>
        <button aria-pressed={!amounts} onClick={() => setAmounts(false)}>Count</button>
      </div>
    </div>
    <div className="legend" aria-live="polite">
      <span>Through SBX-{selected.icv}</span>
      <span className="issued">Issued <strong>{format(selected.issued)}</strong></span>
      <span className="cleared">Cleared <strong>{format(selected.cleared)}</strong></span>
    </div>
    <div className="plot" onPointerLeave={() => setHover(undefined)}
      onPointerMove={event => {
        const box = event.currentTarget.getBoundingClientRect();
        setHover(Math.round((event.clientX - box.left) / box.width * (points.length - 1)));
      }}>
      <svg viewBox="0 0 1000 144" preserveAspectRatio="none" aria-hidden="true">
        <defs>{["issued", "cleared"].map(key =>
          <linearGradient key={key} id={key + "-fill"} className={key} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".24" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
          </linearGradient>)}</defs>
        {[12, 55, 98, 142].map(top => <path key={top} d={"M0," + top + " h1000"} stroke="var(--color-border)" strokeDasharray="4 4" />)}
        {series("issued")}{series("cleared")}
        {hover !== undefined && <path d={"M" + x(hover) + ",0 v142"} stroke="var(--color-muted)" strokeDasharray="3 3" />}
      </svg>
      <input type="range" aria-label="Inspect invoice activity" min={0} max={points.length - 1}
        value={hover ?? points.length - 1} aria-valuetext={"Through SBX-" + selected.icv}
        onChange={event => setHover(event.target.valueAsNumber)} onBlur={() => setHover(undefined)} />
    </div>
    <div className="axis">{points.map((point, index) =>
      <span key={point.uuid} style={{ left: x(index) / 10 + "%" }}
        hidden={index !== 0 && index !== points.length - 1 && (index % Math.ceil(points.length / 5) !== 0 ||
          points.length - 1 - index < Math.ceil(points.length / 5))}>SBX-{point.icv}</span>)}</div>
  </Card>;
}

export default function InvoiceOverview({ rows, page }: { rows: Invoice[]; page: number }) {
  const first = rows[0];
  if (!first) return null;
  const gross = rows.reduce((sum, row) => sum + halalas(row.total), 0n);
  const vat = rows.reduce((sum, row) => sum + halalas(row.vat), 0n);
  const cleared = rows.filter(row => row.status === "CLEARED");
  const warnings = cleared.filter(row => row.codes.length).length;
  const cards = [
    { title: "Invoices", value: rows.length, icon: Files, caption: "Page " + page + " · All outcomes" },
    { title: "Cleared", value: cleared.length, icon: CircleCheck, caption: warnings + " with warnings" },
    { title: "Total incl. VAT", value: money(gross), icon: ReceiptText, caption: "SAR · This page" },
    { title: "VAT", value: money(vat), icon: Percent, caption: "SAR · 15% rate" },
  ];
  return <section className="overview" aria-label={"Invoice summary for page " + page}>
    <div className="section-cards">
      {cards.map(({ title, value, icon: Icon, caption }) => <Card key={title}>
        <div className="split" data-slot="card-header">{title}<Icon size={17} /></div>
        <strong data-slot="card-title">{value}</strong>
        <p data-slot="card-footer">{caption}</p>
      </Card>)}
    </div>
    {rows.length > 1 ? <Activity rows={rows} /> : <Card className="composition">
      <h2>Amount breakdown · SBX-{first.icv}</h2>
      <div className="allocation" aria-hidden="true">
        <span style={{ width: Number(vat) / Number(gross || 1n) * 100 + "%" }} />
      </div>
      <div className="legend"><span className="issued">Net <strong>SAR {money(gross - vat)}</strong></span>
        <span className="tax">VAT <strong>SAR {money(vat)}</strong></span></div>
    </Card>}
  </section>;
}
