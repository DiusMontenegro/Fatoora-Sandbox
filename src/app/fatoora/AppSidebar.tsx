import { ArrowUpRight, BookOpen, CircleHelp, Files, LayoutDashboard, Link2, PanelLeft, QrCode, ShieldCheck, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

function Brand() {
  return <div className="brand">
    <svg width="26" height="26" viewBox="0 0 34 34" fill="currentColor" aria-hidden="true">
      <path d="M2 3h30l-6 7H2zM2 14h21l-6 7H2z" />
      <path d="M2 25h12l-6 7H2z" fill="var(--verified)" />
    </svg>
    Fatoora Sandbox
  </div>;
}

// Dashboard 01's inset shell, with native navigation and a modal mobile drawer.
export default function AppSidebar({ children, action, readOnly }: {
  children: ReactNode; action: ReactNode; readOnly: boolean;
}) {
  const guide = useRef<HTMLDialogElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [current, setCurrent] = useState("#overview");
  const links = [
    { href: "#overview", label: "Dashboard", icon: LayoutDashboard },
    { href: "#history", label: "Invoice history", icon: Files },
    { href: "#integrity", label: "Chain integrity", icon: Link2 },
  ];
  const navigation = <nav aria-label="Sandbox">
    {links.map(({ href, label, icon: Icon }) =>
      <a key={href} href={href} aria-current={current === href ? "location" : undefined}
        onClick={() => { drawer.current?.close(); setCurrent(href); }}>
        <Icon size={17} />{label}
      </a>)}
    <p>Resources</p>
    <a href="https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf">
      <BookOpen size={17} />Technical guide<ArrowUpRight size={14} /></a>
    <a href="https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/Security-Requirements.aspx">
      <QrCode size={17} />QR standard<ArrowUpRight size={14} /></a>
    <button className="plain" onClick={() => { drawer.current?.close(); guide.current?.showModal(); }}>
      <CircleHelp size={17} />How it works</button>
  </nav>;

  return <main id="overview" className={"dashboard" + (collapsed ? " collapsed" : "")}>
    <div className="sidebar" id="desktop-nav">
      <Brand />
      {action}
      {navigation}
      <div className="sandbox-note"><ShieldCheck size={18} /><div>Sandbox environment<p>Shared synthetic data</p></div></div>
    </div>
    <dialog ref={drawer} className="drawer" aria-label="Navigation">
      <div className="split"><Brand /><button aria-label="Close navigation" onClick={() => drawer.current?.close()}><X size={18} /></button></div>
      {navigation}
    </dialog>
    <div className="inset" data-slot="sidebar-inset">
      <header>
        <button className="plain desktop-trigger" aria-label="Toggle sidebar" aria-controls="desktop-nav"
          aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><PanelLeft size={18} /></button>
        <button className="plain mobile-trigger" aria-label="Open navigation" aria-haspopup="dialog"
          onClick={() => drawer.current?.showModal()}><PanelLeft size={18} /></button>
        <span className="divider" />
        <h1 className="section-name">Invoice dashboard</h1><Brand />
        <span className="test-data">Test data only. No legal or tax effect.</span>
        <span className="disclosure">Sandbox · Synthetic invoices</span>
      </header>
      <div className="wrap workspace">
        {readOnly && <p className="demo-mode"><strong>Read-only demo</strong>{" "}
          Explore invoices and verify the chain. Sample generation is disabled.</p>}
        <div className="intro split">
          <div><h1>Invoice dashboard</h1><span className="disclosure">Sandbox · Synthetic invoices</span>
            <p>Test data only. No legal or tax effect.</p></div>
          <div className="inline-action">{action}</div>
        </div>
        {children}
      </div>
    </div>
    <dialog ref={guide} aria-label="How it works">
      <div className="split"><h2>How it works</h2>
        <button aria-label="Close guide" onClick={() => guide.current?.close()}><X /></button>
      </div>
      <ol>
        <li>{readOnly ? "This demo shows synthetic Saudi B2B invoices. Only the operator can enable generation." :
          "Generate a synthetic Saudi B2B invoice for sandbox clearance. Wait for its result before generating another."}</li>
        <li>Open a row to review VAT, validation and the stamped QR. Choose Inspect QR to scan it or read its fields.</li>
        <li>Compare the previous hash with the preceding invoice’s hash. The invoice counter (ICV) advances even on rejection.</li>
        <li>Verify chain checks the stored documents and links, not clearance or signature validity.</li>
      </ol>
      <p>Shared test data only. This independent demo does not establish production compliance.</p>
    </dialog>
  </main>;
}
