// The app's stages, in the order a first launch meets them: connect to a
// server, sign in, choose who's watching, browse.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo } from "react";
import { Model } from "../app/model";
import type { Platform } from "../platform/platform";
import { InputProvider } from "./input";
import { ModelContext, useModel, useModelState } from "./model-context";
import { Connect } from "./screens/connect";
import { SignIn } from "./screens/sign-in";
import { Who } from "./screens/who";
import { Shell } from "./shell";
import { revokeRemovedArt } from "./tiles";

export function App({ platform }: { platform: Platform }) {
  const model = useMemo(() => new Model(platform), [platform]);
  const queries = useMemo(() => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
    });
    revokeRemovedArt(client);
    return client;
  }, []);
  return (
    <ModelContext.Provider value={model}>
      <QueryClientProvider client={queries}>
        <Stages />
      </QueryClientProvider>
    </ModelContext.Provider>
  );
}

function Stages() {
  const model = useModel();
  const { server, token, profileId } = useModelState();
  // Back before browsing: from sign-in to connecting, else out of the app. Browsing takes its own.
  const back = () => (server && !token ? model.disconnect() : model.platform.lifecycle.exit());
  return (
    <InputProvider input={model.platform.input} back={back}>
      {!server ? (
        <Connect params={{}} />
      ) : !token ? (
        <SignIn params={{}} />
      ) : !profileId ? (
        <Who params={{}} />
      ) : (
        <Shell key={profileId} />
      )}
    </InputProvider>
  );
}
