// Signing in: linking with a code an adult approves elsewhere, as every TV
// client signs in; a password is the way out where no other device is at hand.
import { ok } from "@rabbit-ears/core";
import { useEffect, useState } from "react";
import {
  linkAddress,
  linked,
  linkStatus,
  runLink,
  signInProblem,
  type LinkState,
} from "../../app/link";
import { checked, usableSignIn } from "../../app/mismatch";
import type { Server } from "../../app/model";
import { useAction } from "../input";
import { Keyboard } from "../keyboard";
import { useModel, useModelState } from "../model-context";
import type { Params } from "../nav";
import { Brand, useLanding } from "./connect";
import "./connect.css";
import "./sign-in.css";

export function SignIn(_: { params: Params }) {
  // Sign-in shows only once a server is chosen.
  const server = useModelState().server!;
  const [password, setPassword] = useState(false);
  useLanding();
  useAction((a) => {
    if (a !== "back" || !password) return false;
    setPassword(false);
    return true;
  });
  return password ? (
    <PasswordView server={server} back={() => setPassword(false)} />
  ) : (
    <LinkView server={server} password={() => setPassword(true)} />
  );
}

function LinkView({ server, password }: { server: Server; password: () => void }) {
  const model = useModel();
  const [state, setState] = useState<LinkState>({ kind: "starting" });
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  useEffect(
    () =>
      runLink({
        api: model.api,
        base: server.base,
        deviceName: model.platform.deviceName,
        platform: model.platform.platform,
        mismatch: (refusal) => model.mismatch(server.base, refusal),
        onState: (s) => {
          // An approval may come from a link already stopped, and this view gone with it.
          if (s.kind === "approved") return void linked(model, server.base, s.signIn);
          setNow(Date.now());
          setState(s);
        },
      }),
    [model, server.base, attempt],
  );
  const expires = state.kind === "waiting" ? Date.parse(state.link.expiresAt) : undefined;
  useEffect(() => {
    if (expires === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expires]);
  const code = state.kind === "waiting" ? state.link.code : undefined;
  const [head, ...tail] = code?.split("-") ?? [];
  return (
    <div className="screen page" data-layer data-testid="sign-in">
      <Brand name={server.health.serverName} />
      <div className="link-columns">
        <div className="link-steps">
          <h1 className="page-title large">Link this PlayStation</h1>
          <ol className="link-list">
            <li>
              <span className="link-number">1</span>
              <span>
                Scan the code, or open <b>{linkAddress(server.base, server.health.publicUrl)}</b>
              </span>
            </li>
            <li>
              <span className="link-number">2</span>
              <span>Sign in as an adult in your household</span>
            </li>
            <li>
              <span className="link-number">3</span>
              <span>Enter this code</span>
            </li>
          </ol>
          <div className="link-code-row">
            {code ? (
              <span className="link-code" data-testid="link-code" aria-label={`Code ${code}`}>
                {head}
                {tail.length ? <span className="link-dash">-</span> : null}
                {tail.join("-")}
              </span>
            ) : null}
          </div>
        </div>
        <div className={state.kind === "waiting" ? "link-qr" : "link-qr waiting"}>
          {state.kind === "waiting" && state.qr ? <img src={state.qr} alt="Code to scan" /> : null}
        </div>
      </div>
      <p className="link-status" role="status">
        {linkStatus(state, expires === undefined ? undefined : (expires - now) / 1000)}
      </p>
      <div className="page-row">
        <button className="button" data-focusable onClick={() => setAttempt((n) => n + 1)}>
          Get a new code
        </button>
        <button
          className="button"
          data-focusable
          data-autofocus
          data-testid="use-password"
          onClick={password}
        >
          Sign in with a password instead
        </button>
        <button className="button" data-focusable onClick={() => model.disconnect()}>
          Choose another server
        </button>
      </div>
    </div>
  );
}

function PasswordView({ server, back }: { server: Server; back: () => void }) {
  const model = useModel();
  const [email, setEmail] = useState("");
  const [secret, setSecret] = useState("");
  // The field the keyboard types into: the one last focused.
  const [field, setField] = useState<"email" | "password">("email");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const signIn = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await checked(
        () =>
          ok(
            model.api.POST("/auth/sign-in", {
              body: {
                email: email.trim(),
                password: secret,
                deviceName: model.platform.deviceName,
                platform: model.platform.platform,
              },
            }),
          ),
        usableSignIn,
        (refusal) => model.mismatch(server.base, refusal),
      );
      model.signedIn(result);
    } catch (e) {
      setError(signInProblem(e));
      setBusy(false);
    }
  };
  const name = server.health.serverName || "Rabbit Ears";
  return (
    <div className="screen page" data-layer data-testid="sign-in">
      <Brand name={server.health.serverName} />
      <div className="password-columns">
        <div className="password-form">
          <h1 className="page-title">{`Sign in to ${name}`}</h1>
          <p className="password-server">
            Server <b>{server.base.replace(/^https?:\/\//, "")}</b>
          </p>
          <span className="page-label">Email</span>
          <button
            className="entry field"
            data-focusable
            data-autofocus
            data-testid="email"
            data-placeholder="Email"
            aria-label="Email"
            aria-current={field === "email"}
            onFocus={() => setField("email")}
            onClick={() => setField("email")}
          >
            {email}
          </button>
          <span className="page-label">Password</span>
          <button
            className="entry field"
            data-focusable
            data-testid="password"
            data-placeholder="Password"
            aria-label="Password"
            aria-current={field === "password"}
            onFocus={() => setField("password")}
            onClick={() => setField("password")}
          >
            {"•".repeat(secret.length)}
          </button>
          {error ? (
            <p className="page-error error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="page-row">
            <button
              className="button primary"
              data-focusable
              data-testid="sign-in-submit"
              disabled={!email.trim() || !secret}
              onClick={signIn}
            >
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </div>
          <div className="page-row next">
            <button className="button" data-focusable onClick={back}>
              Link with a code instead
            </button>
          </div>
        </div>
        <Keyboard
          value={field === "email" ? email : secret}
          onChange={field === "email" ? setEmail : setSecret}
          label={field === "email" ? "Email" : "Password"}
        />
      </div>
    </div>
  );
}
