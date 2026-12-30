import type { NotaryConfig, PeerConfig } from "../types";

function withSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function originOf(base: string): string {
  return new URL(base).origin;
}

/**
 * The two demo desk origins and the optional notary origin.
 *
 * Local development uses loopback ports 8091 (SourceSuite), 8092 (TargetSuite) and
 * 8093 (notary). Production builds read VITE_SOURCE_DESK_URL, VITE_TARGET_DESK_URL
 * and VITE_NOTARY_URL at build time.
 */
export function getPeers(): {
  source: PeerConfig;
  target: PeerConfig;
  notary: NotaryConfig;
  local: boolean;
} {
  const local = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
  const env = import.meta.env as Record<string, string | undefined>;
  const sourceBase = withSlash(
    env.VITE_SOURCE_DESK_URL || (local ? "http://127.0.0.1:8091/" : "https://switchproof-source.onrender.com/"),
  );
  const targetBase = withSlash(
    env.VITE_TARGET_DESK_URL || (local ? "http://127.0.0.1:8092/" : "https://switchproof-target.onrender.com/"),
  );
  const notaryBase = withSlash(
    env.VITE_NOTARY_URL || (local ? "http://127.0.0.1:8093/" : "https://switchproof-notary.onrender.com/"),
  );
  return {
    local,
    source: {
      key: "source",
      label: "SourceSuite (demo source desk)",
      brand: "SourceSuite (demo platform)",
      origin: originOf(sourceBase),
      base: sourceBase,
      local,
    },
    target: {
      key: "target",
      label: "TargetSuite (demo destination desk)",
      brand: "TargetSuite (demo platform)",
      origin: originOf(targetBase),
      base: targetBase,
      local,
    },
    notary: {
      label: "SwitchProof notary",
      origin: originOf(notaryBase),
      base: notaryBase,
      local,
    },
  };
}

export function hostLabel(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}
