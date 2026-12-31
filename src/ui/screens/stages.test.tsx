// Connect, sign in and Who's watching, each against a fake server at the fetch seam.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Model } from "../../app/model";
import {
  account,
  ADULT,
  BASE,
  failure,
  FakeServer,
  health,
  json,
  KID,
  me,
  none,
  OTHER,
  testModel,
  without,
  testPlatform,
} from "../../app/test-server";
import type { Action } from "../../platform/platform";
import { InputProvider } from "../input";
import { ModelContext } from "../model-context";
import { Connect } from "./connect";
import { SignIn } from "./sign-in";
import { Who } from "./who";

let listeners: ((a: Action) => void)[] = [];
const press = (a: Action) => act(() => listeners.forEach((fn) => fn(a)));

function show(model: Model, ui: ReactNode) {
  listeners = [];
  const input = {
    listen: (fn: (a: Action) => void) => {
      listeners.push(fn);
      return () => void (listeners = listeners.filter((l) => l !== fn));
    },
  };
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={queries}>
        <InputProvider input={input} back={() => {}}>
          {ui}
        </InputProvider>
      </QueryClientProvider>
    </ModelContext.Provider>,
  );
}

/** Types text on the on-screen keyboard, a key at a time. */
function type(text: string) {
  for (const c of text) fireEvent.click(document.querySelector(`[data-key="${c}"]`)!);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Connect", () => {
  it("connects to the address typed, over TLS when it answers", async () => {
    const server = new FakeServer().on("GET /health", health);
    const model = new Model(testPlatform(server.fetch));
    show(model, <Connect params={{}} />);
    expect(screen.getByTestId("connect-submit")).toHaveProperty("disabled", true);
    type("media.example.com");
    expect(screen.getByTestId("entry").textContent).toBe("media.example.com");
    fireEvent.click(screen.getByTestId("connect-submit"));
    await waitFor(() => expect(model.getState().server).toEqual({ base: BASE, health }));
    expect(server.sent.map((s) => s.url)).toEqual([`${BASE}/api/v2/health`]);
  });

  it("uses a server without TLS only once the person accepts it", async () => {
    const model = new Model(
      testPlatform(async (req) => {
        if (req.url.startsWith("https:")) throw new TypeError("Failed to fetch");
        return json(health);
      }),
    );
    show(model, <Connect params={{}} />);
    type("nas.local");
    fireEvent.click(screen.getByTestId("connect-submit"));
    expect(
      await screen.findByText(/http:\/\/nas.local:8477 answers only without encryption/),
    ).toBeTruthy();
    expect(model.getState().server).toBeUndefined();
    await press("back");
    expect(screen.getByTestId("entry").textContent).toBe("nas.local");
    fireEvent.click(screen.getByTestId("connect-submit"));
    fireEvent.click(await screen.findByTestId("accept-http"));
    expect(model.getState().server).toEqual({ base: "http://nas.local:8477", health });
  });

  it("says when no server answers", async () => {
    const model = new Model(
      testPlatform(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    show(model, <Connect params={{}} />);
    type("nas.local");
    fireEvent.click(screen.getByTestId("connect-submit"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "No Rabbit Ears server answered at nas.local.",
    );
    expect(model.getState().server).toBeUndefined();
  });
});

const LINK = "c0000000-0000-4000-8000-000000000005";
const created = (code: string, id = LINK) => ({
  id,
  code,
  link: `/link?code=${code}`,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  pollToken: "poll-token",
});
const signIn = { token: "device-token", me: me([account(ADULT, "Ana")]) };

describe("SignIn", () => {
  it("shows the server's code and QR image, and signs in once an adult approves", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = new FakeServer().on("POST /device-links", json(created("ABCD-EFGH"), 201)).on(
      `GET /device-links/${LINK}`,
      { status: "pending", expiresAt: "2026-12-25T06:10:00Z" },
      {
        status: "approved",
        expiresAt: "2026-12-25T06:10:00Z",
        signIn,
      },
    );
    const model = testModel(server);
    show(model, <SignIn params={{}} />);
    expect((await screen.findByTestId("link-code")).textContent).toBe("ABCD-EFGH");
    expect(screen.getByText("Link this PlayStation")).toBeTruthy();
    expect(screen.getByText("media.example.com/link")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Code to scan" }).getAttribute("src")).toBe(
      `${BASE}/api/v2/device-links/${LINK}/qr?token=poll-token`,
    );
    expect(screen.getByRole("status").textContent).toMatch(
      /^Waiting for approval\. This code expires in (10:00|9:5\d)\.$/,
    );
    expect(server.sent[0]).toMatchObject({
      key: "POST /device-links",
      body: { deviceName: "PlayStation", platform: "web" },
    });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    await waitFor(() => expect(model.getState().token).toBe("device-token"));
    expect(server.keys()).toEqual([
      "POST /device-links",
      `GET /device-links/${LINK}`,
      `GET /device-links/${LINK}`,
    ]);
  });

  it("signs in with an approval a poll brings after a new code was asked for", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const NEXT = "c0000000-0000-4000-8000-000000000006";
    let respond = (_: Response) => {};
    const server = new FakeServer()
      .on(
        "POST /device-links",
        json(created("ABCD-EFGH"), 201),
        json(created("WXYZ-2345", NEXT), 201),
      )
      .on(`GET /device-links/${LINK}`, () => new Promise<Response>((r) => (respond = r)));
    const model = testModel(server);
    show(model, <SignIn params={{}} />);
    await screen.findByTestId("link-code");
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() => expect(server.keys()).toContain(`GET /device-links/${LINK}`));
    fireEvent.click(screen.getByText("Get a new code"));
    expect((await screen.findByTestId("link-code")).textContent).toBe("WXYZ-2345");
    await act(async () =>
      respond(json({ status: "approved", expiresAt: "2026-12-25T06:10:00Z", signIn })),
    );
    await waitFor(() => expect(model.getState().token).toBe("device-token"));
    expect(server.keys()).not.toContain("POST /auth/sign-out");
  });

  it("says a code was turned down, and gets a new one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201), json(created("WXYZ-2345"), 201))
      .on(`GET /device-links/${LINK}`, { status: "denied", expiresAt: "2026-12-25T06:10:00Z" });
    const model = testModel(server);
    show(model, <SignIn params={{}} />);
    await screen.findByTestId("link-code");
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("This code was turned down."),
    );
    expect(screen.queryByTestId("link-code")).toBeNull();
    fireEvent.click(screen.getByText("Get a new code"));
    expect((await screen.findByTestId("link-code")).textContent).toBe("WXYZ-2345");
    expect(model.getState().token).toBeUndefined();
  });

  it("signs in with an email and a masked password typed on the keyboard", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on("POST /auth/sign-in", json(signIn, 201));
    const model = testModel(server);
    show(model, <SignIn params={{}} />);
    fireEvent.click(screen.getByTestId("use-password"));
    expect(screen.getByText("Sign in to Home Media")).toBeTruthy();
    type("ana@example.com");
    fireEvent.focus(screen.getByTestId("password"));
    type("secret");
    expect(screen.getByTestId("email").textContent).toBe("ana@example.com");
    expect(screen.getByTestId("password").textContent).toBe("••••••");
    fireEvent.click(screen.getByTestId("sign-in-submit"));
    await waitFor(() => expect(model.getState().token).toBe("device-token"));
    expect(server.sent.find((s) => s.key === "POST /auth/sign-in")?.body).toEqual({
      email: "ana@example.com",
      password: "secret",
      deviceName: "PlayStation",
      platform: "web",
    });
  });

  it("shows why a password sign-in was refused, and Back returns to the code", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on(
        "POST /auth/sign-in",
        failure(401, "unauthorized", "Wrong email or password."),
        failure(429, "rate_limited", "Slow down.", { "Retry-After": "90" }),
      );
    const model = testModel(server);
    show(model, <SignIn params={{}} />);
    fireEvent.click(screen.getByTestId("use-password"));
    type("ana@example.com");
    fireEvent.focus(screen.getByTestId("password"));
    type("wrong");
    fireEvent.click(screen.getByTestId("sign-in-submit"));
    expect((await screen.findByRole("alert")).textContent).toBe("Wrong email or password.");
    fireEvent.click(screen.getByTestId("sign-in-submit"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Too many attempts. Try again in 2 minutes.",
      ),
    );
    expect(model.getState().token).toBeUndefined();
    await press("back");
    expect(await screen.findByTestId("link-code")).toBeTruthy();
  });
});

describe("SignIn across versions", () => {
  const signInWith = async (server: FakeServer) => {
    const model = testModel(server);
    show(model, <SignIn params={{}} />);
    fireEvent.click(screen.getByTestId("use-password"));
    type("ana@example.com");
    fireEvent.focus(screen.getByTestId("password"));
    type("secret");
    fireEvent.click(screen.getByTestId("sign-in-submit"));
    return model;
  };

  it("says an older server needs an update when its sign-in can't be used", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on("POST /auth/sign-in", { token: "tok" })
      .on("GET /health", { ...health, version: "0.59.1" });
    const model = await signInWith(server);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This server needs an update. media.example.com runs Rabbit Ears 0.59.1. This app needs 0.60.0 or later.",
    );
    expect(model.getState().token).toBeUndefined();
  });

  it("says the app needs an update when the server refuses it as too old", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on("POST /auth/sign-in", failure(426, "client_too_old", "Update the app."));
    const model = await signInWith(server);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This app needs an update. media.example.com no longer supports this version. Update Rabbit Ears to continue.",
    );
    expect(model.getState().token).toBeUndefined();
  });

  it("says a wrong password, asking no health", async () => {
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on("POST /auth/sign-in", failure(401, "unauthorized", "Wrong email or password."));
    await signInWith(server);
    expect((await screen.findByRole("alert")).textContent).toBe("Wrong email or password.");
    expect(server.keys()).not.toContain("GET /health");
  });

  it("signs in when a profile of its Me can't be read", async () => {
    const broken = { ...account(KID, "Kit"), pending: undefined as unknown as boolean };
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on("POST /auth/sign-in", { token: "tok", me: me([account(ADULT, "Ana"), broken]) });
    const model = await signInWith(server);
    await waitFor(() => expect(model.getState().token).toBe("tok"));
  });

  it("signs in with an older server's Me, which has no skipSegments", async () => {
    const older = without(me([account(ADULT, "Ana")]), "skipSegments");
    const server = new FakeServer()
      .on("POST /device-links", json(created("ABCD-EFGH"), 201))
      .on("POST /auth/sign-in", { token: "tok", me: older });
    const model = await signInWith(server);
    await waitFor(() => expect(model.getState().token).toBe("tok"));
    expect(model.getState().me).toEqual(older);
  });
});

describe("Who", () => {
  const ana = account(ADULT, "Ana", { color: "#2E6B5B" });
  const kit = account(KID, "Jess", { kind: "kid", hasPin: true });
  const household = me([ana, kit]);

  it("locks the device, lists the household's profiles, and browses as the one chosen", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", household)
      .on(`POST /profiles/${ADULT}/unlock`, none());
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    const face = await screen.findByRole("button", { name: "Watch as Ana" });
    expect(face.dataset.testid).toBe(`profile-${ADULT}`);
    expect(screen.getByRole("button", { name: "Watch as Jess" }).dataset.testid).toBe(
      `profile-${KID}`,
    );
    expect(screen.getByText("This PlayStation is in Rivera.")).toBeTruthy();
    expect(model.getState().me).toEqual(household);
    fireEvent.click(face);
    await waitFor(() => expect(model.getState().profileId).toBe(ADULT));
    expect(server.keys()).toEqual(["POST /me/lock", "GET /me", `POST /profiles/${ADULT}/unlock`]);
    expect(server.sent[2].body).toEqual({});
  });

  it("names the household by its owner when the server does not say which it is", async () => {
    const unnamed = { ...me([account(OTHER, "Chris"), ana, kit]), household: undefined };
    const server = new FakeServer().on("POST /me/lock", none()).on("GET /me", unnamed);
    show(testModel(server, "tok"), <Who params={{}} />);
    expect(await screen.findByText("This PlayStation is in Chris’ household.")).toBeTruthy();
  });

  it("asks a profile's PIN on a keypad, and says when it is wrong", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", household)
      .on(`POST /profiles/${KID}/unlock`, failure(403, "forbidden", "Wrong PIN."), none());
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    fireEvent.click(await screen.findByTestId(`profile-${KID}`));
    expect(screen.getByText("Enter Jess’ PIN")).toBeTruthy();
    for (const k of ["1", "2", "3", "4"]) fireEvent.click(screen.getByTestId(`pin-${k}`));
    expect(await screen.findByText("That PIN isn’t right.")).toBeTruthy();
    expect(model.getState().profileId).toBeUndefined();
    for (const k of ["9", "delete", "0", "4", "2", "0"])
      fireEvent.click(screen.getByTestId(`pin-${k}`));
    await waitFor(() => expect(model.getState().profileId).toBe(KID));
    expect(server.sent.filter((s) => s.key.endsWith("/unlock")).map((s) => s.body)).toEqual([
      { pin: "1234" },
      { pin: "0420" },
    ]);
  });

  it("Back leaves the PIN pad for the profiles", async () => {
    const server = new FakeServer().on("POST /me/lock", none()).on("GET /me", household);
    show(testModel(server, "tok"), <Who params={{}} />);
    fireEvent.click(await screen.findByTestId(`profile-${KID}`));
    await press("back");
    expect(screen.getByTestId(`profile-${ADULT}`)).toBeTruthy();
  });

  it("signs out when the server no longer takes the token", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", failure(401, "unauthorized", "Signed out."));
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    await waitFor(() => expect(model.getState().token).toBeUndefined());
  });

  it("says an older server needs an update when its Me can't be used, keeping the sign-in", async () => {
    const older = without(household, "profiles");
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", older, household)
      .on("GET /health", { ...health, version: "0.59.1" })
      .on("POST /auth/sign-out", none());
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    expect(await screen.findByText("This server needs an update")).toBeTruthy();
    expect(
      screen.getByText(
        "media.example.com runs Rabbit Ears 0.59.1. This app needs 0.60.0 or later.",
      ),
    ).toBeTruthy();
    expect(model.getState().token).toBe("tok");
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByRole("button", { name: "Watch as Ana" })).toBeTruthy();
  });

  it("says the app needs an update when the server refuses it as too old, keeping the sign-in", async () => {
    const tooOld = failure(426, "client_too_old", "Update the app.");
    const server = new FakeServer().on("POST /me/lock", tooOld).on("GET /me", tooOld);
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    expect(await screen.findByText("This app needs an update")).toBeTruthy();
    expect(
      screen.getByText(
        "media.example.com no longer supports this version. Update Rabbit Ears to continue.",
      ),
    ).toBeTruthy();
    expect(model.getState().token).toBe("tok");
  });

  it("says the app and server don't match, and signs out from there", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", failure(404, "not_found", "No such route."))
      .on("GET /health", { ...health, version: "0.99.0" })
      .on("POST /auth/sign-out", none());
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    expect(await screen.findByText("This app and the server don’t match")).toBeTruthy();
    expect(
      screen.getByText(
        "media.example.com runs Rabbit Ears 0.99.0; this app was built for 0.63.0. Update whichever is older.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("Sign out"));
    await waitFor(() => expect(model.getState().token).toBeUndefined());
  });

  it("keeps the sign-in through a proxy's 401, showing the server out of reach", async () => {
    const page = new Response("<html>Sign in to the proxy</html>", {
      status: 401,
      statusText: "Unauthorized",
      headers: { "Content-Type": "text/html" },
    });
    const server = new FakeServer().on("POST /me/lock", page).on("GET /me", page);
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByText("Sign out")).toBeNull();
    expect(model.getState().token).toBe("tok");
    expect(server.keys()).not.toContain("GET /health");
  });

  it("signs in as someone else", async () => {
    const server = new FakeServer()
      .on("POST /me/lock", none())
      .on("GET /me", household)
      .on("POST /auth/sign-out", none());
    const model = testModel(server, "tok");
    show(model, <Who params={{}} />);
    fireEvent.click(await screen.findByText("Sign in as someone else"));
    await waitFor(() => expect(model.getState().token).toBeUndefined());
    expect(server.sent.at(-1)).toMatchObject({ key: "POST /auth/sign-out", auth: "Bearer tok" });
    expect(model.getState().server).toBeDefined();
  });
});
