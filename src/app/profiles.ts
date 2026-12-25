// Who's watching: the household's profiles, and making one the device's
// active profile on the server, which checks its PIN when it has one.
import { ApiError, ok, type Schemas } from "@rabbit-ears/core";
import type { Model } from "./model";

export type Profile = Schemas["Account"];

/** The profiles Who's watching offers: an invited adult once joined, none revoked. */
export const profilesOf = (me: Schemas["Me"]): Profile[] =>
  me.profiles.filter((p) => !p.pending && !p.revokedAt);

const unauthorized = (e: unknown) => e instanceof ApiError && e.status === 401;

/** p's outcome; a 401 means the server no longer takes the device's token, which signs it out here. */
async function signingOutOn401<T>(model: Model, p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (unauthorized(e)) model.signedOut();
    throw e;
  }
}

/**
 * Locks the device at Who's watching, as the server asks as it shows, then reads who the device
 * may switch to. The lock is answered before any profile can be picked, so it never lands after
 * an unlock; one refused otherwise than 401 leaves the device as it was.
 */
export async function openWho(model: Model): Promise<Schemas["Me"]> {
  await signingOutOn401(model, ok(model.api.POST("/me/lock"))).catch((e) => {
    if (unauthorized(e)) throw e;
  });
  const me = await signingOutOn401(model, ok(model.api.GET("/me")));
  model.setMe(me);
  return me;
}

/** Makes profile the device's active one, with its PIN when it has one, and browses as it. */
export async function choose(model: Model, profile: Profile, pin?: string) {
  await signingOutOn401(
    model,
    ok(
      model.api.POST("/profiles/{profileId}/unlock", {
        params: { path: { profileId: profile.id } },
        body: pin ? { pin } : {},
      }),
    ),
  );
  model.chooseProfile(profile.id);
}

/** Signs this device out on the server, if it answers, and here. */
export async function signOut(model: Model) {
  await ok(model.api.POST("/auth/sign-out")).catch(() => {});
  model.signedOut();
}

/** The profile needs a PIN the person has not entered. */
export const pinRequired = (e: unknown) => e instanceof ApiError && e.code === "pin_required";

/** What the PIN pad says of a refused PIN. */
export function pinProblem(e: unknown): string {
  if (e instanceof ApiError && e.code === "pin_locked")
    return "Too many tries. Try again in 15 minutes.";
  if (e instanceof ApiError && e.status === 403) return "That PIN isn’t right.";
  return e instanceof Error ? e.message : String(e);
}
