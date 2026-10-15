// The signed-in account: the studio snapshot from /v1/studio (credits, rights, styles, reels, files), the
// sign-in dialog (email → code, behind Turnstile) and the credits dialog (packs through Stripe Checkout).
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, ApiError, type PublicConfig, storedKey, storeKey, type Studio } from "../api.ts";
import { Close, Coins } from "./icons.tsx";

type Account = { studio: Studio | null; config: PublicConfig | null; signedIn: boolean; refresh: () => Promise<void>; signOut: () => void; setKey: (key: string) => void };
const AccountContext = createContext<Account>(null as unknown as Account);
export const useAccount = () => useContext(AccountContext);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [studio, setStudio] = useState<Studio | null>(null);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [key, setKeyState] = useState(storedKey());
  const refresh = useCallback(async () => {
    if (!storedKey()) return setStudio(null);
    try {
      setStudio(await api<Studio>("GET", "/v1/studio"));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        storeKey(null);
        setKeyState(null);
        setStudio(null);
      } else throw error;
    }
  }, []);
  useEffect(() => { void api<PublicConfig>("GET", "/v1/public").then(setConfig).catch(() => undefined); }, []);
  useEffect(() => { void refresh(); }, [key, refresh]);
  const signOut = useCallback(() => { storeKey(null); setKeyState(null); setStudio(null); }, []);
  const setKey = useCallback((next: string) => { storeKey(next); setKeyState(next); }, []);
  return <AccountContext.Provider value={{ studio, config, signedIn: Boolean(key), refresh, signOut, setKey }}>{children}</AccountContext.Provider>;
}

declare global {
  interface Window { turnstile?: { render: (el: HTMLElement, options: Record<string, unknown>) => string; reset: (id?: string) => void } }
}

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("the bot check could not load"));
    document.head.append(script);
  });
}

function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (token: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    void loadTurnstile().then(() => {
      if (cancelled || !box.current || !window.turnstile) return;
      window.turnstile.render(box.current, { sitekey: siteKey, action: "signin", theme: "dark", callback: onToken, "expired-callback": () => onToken(null), "error-callback": () => onToken(null) });
    });
    return () => { cancelled = true; };
  }, [siteKey, onToken]);
  return <div ref={box} className="turnstile" />;
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog${wide ? " wide" : ""}`} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close"><Close /></button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function AccessDialog({ onClose }: { onClose: () => void }) {
  const { studio, config, signedIn, refresh, signOut, setKey } = useAccount();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onToken = useCallback((t: string | null) => setToken(t), []);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  if (!signedIn) {
    if (config && !config.signupsOpen) {
      return <Dialog title="Sign in" onClose={onClose}><p className="muted">slopacc opens soon. Sign-in is not open yet.</p></Dialog>;
    }
    return (
      <Dialog title="Sign in" onClose={onClose}>
        {!sent ? (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("POST", "/v1/auth/code", { email, turnstile: token }); setSent(true); }); }}>
            <p className="muted">We email you a six-digit code. No password.</p>
            <input className="field" type="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            {config?.turnstileSiteKey ? <Turnstile siteKey={config.turnstileSiteKey} onToken={onToken} /> : null}
            <button className="primary" disabled={busy || !email || (Boolean(config?.turnstileSiteKey) && !token)}>{busy ? "Sending…" : "Email me a code"}</button>
          </form>
        ) : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await api<{ apiKey: string }>("POST", "/v1/auth/verify", { email, code }); setKey(r.apiKey); onClose(); }); }}>
            <p className="muted">Enter the code we sent to <strong>{email}</strong>. It works for 15 minutes.</p>
            <input className="field code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus />
            <button className="primary" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Sign in"}</button>
            <button type="button" className="link" onClick={() => { setSent(false); setCode(""); }}>Use another email</button>
          </form>
        )}
        {error ? <p className="error">{error}</p> : null}
      </Dialog>
    );
  }

  const packs = studio?.billing.packs ?? config?.billing.packs ?? [];
  return (
    <Dialog title="Your account" onClose={onClose}>
      <div className="balance"><Coins size={20} /><strong>{studio?.credits.balance ?? "…"}</strong><span className="muted">credits</span></div>
      <p className="muted small">A 5-second scene costs about {studio ? Math.round(studio.credits.perSecond * 5) : "…"} credits. 100 credits = $1.</p>
      {studio?.billing.available ? (
        <div className="packs">
          {packs.map((pack) => (
            <button key={pack.id} className="pack" disabled={busy} onClick={() => void run(async () => { const r = await api<{ url: string }>("POST", "/v1/billing/checkout", { pack: pack.id }); location.href = r.url; })}>
              <span className="pack-name">{pack.name}</span>
              <span className="pack-credits">{pack.credits.toLocaleString()} credits</span>
              <span className="pack-price">${(pack.priceCents / 100).toFixed(0)}</span>
            </button>
          ))}
        </div>
      ) : <p className="muted small">Buying credits opens soon.</p>}
      {error ? <p className="error">{error}</p> : null}
      <div className="row end">
        <button className="ghost" onClick={() => void refresh()}>Refresh</button>
        <button className="ghost" onClick={() => { signOut(); onClose(); }}>Sign out</button>
      </div>
    </Dialog>
  );
}
