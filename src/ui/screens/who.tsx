// Who's watching: the household's profiles, a PIN pad for one that has a PIN.
import { color } from "@rabbit-ears/core/data";
import { householdLabel, possessive } from "@rabbit-ears/core/format";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { MismatchError, mismatchDetail, mismatchTitle } from "../../app/mismatch";
import {
  choose,
  openWho,
  pinProblem,
  pinRequired,
  profilesOf,
  signOut,
  type Profile,
} from "../../app/profiles";
import { useAction } from "../input";
import { useModel, useModelState } from "../model-context";
import type { Params } from "../nav";
import { Brand, useLanding } from "./connect";
import "./connect.css";
import "./who.css";

export function Who(_: { params: Params }) {
  const model = useModel();
  const { server } = useModelState();
  // Read afresh at every visit; a refetch while a profile is picked could lock the device after it.
  const who = useQuery({
    queryKey: ["who"],
    queryFn: () => openWho(model),
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [pinFor, setPinFor] = useState<Profile>();
  const [error, setError] = useState<string>();
  useLanding();
  useAction((a) => {
    if (a !== "back" || !pinFor) return false;
    setPinFor(undefined);
    setError(undefined);
    return true;
  });
  const pick = async (p: Profile, pin?: string) => {
    setError(undefined);
    try {
      await choose(model, p, pin);
    } catch (e) {
      if (pinRequired(e)) return setPinFor(p);
      setError(pin !== undefined ? pinProblem(e) : e instanceof Error ? e.message : String(e));
    }
  };
  if (pinFor)
    return (
      <div className="screen who-pin" data-layer data-testid="who">
        <div className="who-card">
          <Face p={pinFor} size={120} />
          <h1 className="who-pin-title">{`Enter ${possessive(pinFor.name)} PIN`}</h1>
          <PinPad onDone={(pin) => pick(pinFor, pin)} />
          <p className={error ? "who-hint error" : "who-hint"} role="status">
            {error ?? "Forgot it? An adult in your household can reset it."}
          </p>
          <button
            className="button"
            data-focusable
            onClick={() => {
              setPinFor(undefined);
              setError(undefined);
            }}
          >
            Back
          </button>
        </div>
      </div>
    );
  if (who.error instanceof MismatchError)
    return (
      <div className="screen page" data-layer data-testid="mismatch">
        <Brand name={server?.health.serverName} />
        <h1 className="page-title large">{mismatchTitle(who.error.mismatch)}</h1>
        <p className="page-body">{mismatchDetail(who.error.mismatch)}</p>
        <div className="page-row">
          <button className="button" data-focusable data-autofocus onClick={() => who.refetch()}>
            Try again
          </button>
          <button className="button" data-focusable onClick={() => signOut(model)}>
            Sign out
          </button>
        </div>
      </div>
    );
  const me = who.data;
  const owner = me?.profiles.find((p) => p.id === me.household?.adultId) ?? me?.account;
  return (
    <div className="screen page who" data-layer data-testid="who">
      <Brand name={server?.health.serverName} />
      <div className="who-center">
        <h1 className="page-title large">Who’s watching?</h1>
        {me ? (
          <>
            <div className="who-faces" data-section>
              {profilesOf(me).map((p, i) => (
                <button
                  key={p.id}
                  className="who-face"
                  data-focusable
                  data-autofocus={i === 0 || undefined}
                  data-testid={`profile-${p.id}`}
                  aria-label={`Watch as ${p.name}`}
                  onClick={() => (p.hasPin ? setPinFor(p) : pick(p))}
                >
                  <Face p={p} size={200} locked={p.hasPin} />
                  <span className="who-name">{p.name}</span>
                </button>
              ))}
            </div>
            {error ? <p className="error who-error">{error}</p> : null}
            <div className="who-household">
              {`This PlayStation is in ${householdLabel(me.household, owner?.name ?? "")}.`}
              <button className="button" data-focusable onClick={() => signOut(model)}>
                Sign in as someone else
              </button>
            </div>
          </>
        ) : who.isError ? (
          <>
            <p className="error who-error">{who.error.message}</p>
            <button className="button" data-focusable onClick={() => who.refetch()}>
              Try again
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

/** A profile's monogram in its color; `locked` badges one with a PIN. */
function Face({ p, size, locked }: { p: Profile; size: number; locked?: boolean }) {
  return (
    <span
      className="face"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: p.color ?? color(p.id),
      }}
      aria-hidden="true"
    >
      {p.name.slice(0, 1).toUpperCase()}
      {locked ? (
        <span className="face-lock">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor">
            <path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 0 1 6 0v3Z" />
          </svg>
        </span>
      ) : null}
    </span>
  );
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫"];

/** Four digits, sent on the fourth. */
function PinPad({ onDone }: { onDone: (pin: string) => void }) {
  const [pin, setPin] = useState("");
  const press = (k: string) => {
    if (k === "⌫") return setPin((p) => p.slice(0, -1));
    const next = (pin + k).slice(0, 4);
    setPin(next.length === 4 ? "" : next);
    if (next.length === 4) onDone(next);
  };
  return (
    <>
      <div className="who-dots" role="img" aria-label={`${pin.length} of 4 digits entered`}>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < pin.length ? "on" : undefined} />
        ))}
      </div>
      <div className="who-keys" data-section>
        {KEYS.map((k) => (
          <button
            key={k}
            className="who-key"
            data-focusable
            data-autofocus={k === "1" || undefined}
            data-testid={`pin-${k === "⌫" ? "delete" : k}`}
            aria-label={k === "⌫" ? "Delete" : k}
            onClick={() => press(k)}
          >
            {k}
          </button>
        ))}
      </div>
    </>
  );
}
