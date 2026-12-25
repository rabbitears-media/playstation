// Connecting to a server: the person types its address, tried over TLS first;
// one that answers only plain http is used once the person accepts it.
import { useEffect, useState } from "react";
import { findServer, type Found } from "../../app/server";
import { focusFirst } from "../focus";
import { useAction } from "../input";
import { Keyboard } from "../keyboard";
import { useModel } from "../model-context";
import type { Params } from "../nav";
import "./connect.css";

/** The server's name atop a signed-out screen; `plain` marks a server without TLS. */
export function Brand({ name, plain }: { name?: string; plain?: boolean }) {
  return (
    <header className="page-brand">
      {name || "Rabbit Ears"}
      {plain ? <span className="page-tag">Not encrypted</span> : null}
    </header>
  );
}

/** Focuses the screen's first focusable whenever focus has nowhere else to be, as a view changes. */
export function useLanding() {
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) focusFirst();
  });
}

export function Connect(_: { params: Params }) {
  const model = useModel();
  const [address, setAddress] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const [plain, setPlain] = useState<Found>();
  useLanding();
  useAction((a) => {
    if (a !== "back" || !plain) return false;
    setPlain(undefined);
    return true;
  });
  const connectTo = ({ base, health }: Found) => model.connect({ base, health });
  const check = async () => {
    if (checking) return;
    setChecking(true);
    setError(undefined);
    try {
      const found = await findServer(address, model.platform.fetch);
      if (found.encrypted) connectTo(found);
      else setPlain(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChecking(false);
    }
  };
  if (plain)
    return (
      <div className="screen page" data-layer data-testid="connect">
        <Brand name={plain.health.serverName} plain />
        <h1 className="page-title large">This connection isn’t encrypted</h1>
        <p className="page-body">
          {`${plain.base} answers only without encryption. Anyone on this network could read what this TV sends, your password among it.`}
        </p>
        <div className="page-row">
          <button
            className="button"
            data-focusable
            data-testid="accept-http"
            onClick={() => connectTo(plain)}
          >
            Use it anyway
          </button>
          <button
            className="button"
            data-focusable
            data-autofocus
            onClick={() => setPlain(undefined)}
          >
            Choose another server
          </button>
        </div>
      </div>
    );
  return (
    <div className="screen page" data-layer data-testid="connect">
      <Brand />
      <h1 className="page-title large">Choose your server</h1>
      <p className="page-body">
        This PlayStation can’t search the network. Enter your server’s address.
      </p>
      <div
        className="entry connect-entry"
        data-testid="entry"
        data-placeholder="media.example.com"
        aria-label="Server address"
      >
        {address}
      </div>
      <Keyboard value={address} onChange={setAddress} label="Server address" />
      <div className="page-row">
        <button
          className="button primary"
          data-focusable
          data-testid="connect-submit"
          disabled={!address.trim()}
          onClick={check}
        >
          {checking ? `Checking ${address.trim()}…` : "Check address"}
        </button>
      </div>
      {error ? (
        <p className="page-error error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
