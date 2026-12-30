import type { PeerConfig } from "../types";

function withSlash(value: string): string {
  return value.endsWith("/") ? value : `${value}/`;
}

function originOf(base: string): string {
  return new URL(base).origin;
}

/**
 * The two demo desk origins.
 *
 * Local development uses loopback ports 8091 (SourceSuite) and 8092 (TargetSuite).
 * Production builds read VITE_SOURCE_DESK_URL and VITE_TARGET_DESK_URL at build time.
 */
export function getPeers(): { source: PeerConfig; target: PeerConfig; local: boolean } {
  const local = location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname);
  const env = import.meta.env as Record<string, string | undefined>;
  const sourceBase = withSlash(
    env.VITE_SOURCE_DESK_URL || (local ? "http://127.0.0.1:8091/" : "https://switchproof-source.onrender.com/"),
  );
  const targetBase = withSlash(
    env.VITE_TARGET_DESK_URL || (local ? "http://127.0.0.1:8092/" : "https://switchproof-target.onrender.com/"),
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
  };
}

export function hostLabel(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}
